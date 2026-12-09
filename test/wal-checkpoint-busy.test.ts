// WAL 체크포인트 루프가 **다른 프로세스가 읽는 동안** 이벤트 루프를 막지 않는다(리포트 #2211 중-12 · 11-13).
//
// 옛 판: 5분 루프가 wal_checkpoint(TRUNCATE) 를 기본 busy_timeout(5초 — better-sqlite3 기본)으로 불렀다. TRUNCATE(= RESTART)는 WAL 을
// 읽는 다른 연결이 끝나기를 busy handler 로 기다리므로, 배포 전 백업(VACUUM INTO) · apply-sql · 검증 · bench 처럼 다른 프로세스가 라이브 DB 를
// 읽는 동안 그 회차가 걸리면 허브 프로세스 전체(MCP · REST · 대시보드)가 동기로 약 5초 멈췄다(격리 실측 5,845ms · 라이브 busy 0 = 잠복).
// 고친 판: 그 호출만 busy_timeout 0 — 기다리지 않고 옮길 수 있는 만큼만 옮기고(PASSIVE 와 같다) busy=1 로 돌아온다 · 다음 회차에 접는다.
// 지키는 것: ① 막지 않는다(시간 상한) · busy 로 알린다 · busy_timeout 은 원래 값으로 ② 읽기가 끝난 뒤 다음 회차에 WAL 이 0 바이트 ·
//   파일 사본이 최신 — 주기 체크포인트를 둔 까닭(사본이 낡지 않게 · WAL 이 끝없이 크지 않게)은 그대로(test/wal-checkpoint.test.ts).
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(test/test-db-guard.test.ts)
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import Database from 'better-sqlite3';
import { checkpointOnce } from '../src/db/checkpoint';

let dir = '';
let dbPath = '';
let db: Database.Database;
let reader: ChildProcess | null = null;

const walSize = () => (existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0);
const rowsInFileCopy = () => {
  const copy = path.join(dir, `copy-${Date.now()}.db`);
  copyFileSync(dbPath, copy); // -wal 은 일부러 안 가져간다(cp 사고 재현)
  const h = new Database(copy, { readonly: true });
  try {
    return (h.prepare('SELECT count(*) AS n FROM note').get() as { n: number }).n;
  } finally {
    h.close();
    rmSync(copy, { force: true });
  }
};

/** 다른 프로세스가 읽기 트랜잭션을 쥔다(그 순간의 WAL 스냅샷) — 'ready' 를 찍고, stdin 한 줄을 받으면 끝내고 나간다. */
function holdRead(): Promise<ChildProcess> {
  const code =
    'const D = require(process.argv[1]); const d = new D(process.argv[2]);' +
    "d.exec('BEGIN'); d.prepare('SELECT count(*) AS n FROM note').get();" +
    "process.stdout.write('ready\\n');" +
    "process.stdin.once('data', () => { d.exec('COMMIT'); d.close(); process.exit(0); });";
  const child = spawn(process.execPath, ['-e', code, require.resolve('better-sqlite3'), dbPath], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('읽는 프로세스가 ready 를 안 찍었다')), 15_000);
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (s: string) => {
      if (s.includes('ready')) {
        clearTimeout(t);
        resolve(child);
      }
    });
    child.on('error', reject);
  });
}
function endRead(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.stdin!.write('end\n');
  });
}

describe('WAL 체크포인트 루프 — 다른 프로세스의 읽기 동안(리포트 #2211 중-12)', () => {
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'wal-busy-'));
    dbPath = path.join(dir, 't.db');
    db = new Database(dbPath); // 기본 busy_timeout 5000 — 허브의 src/db/index.ts 와 같다
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE note (k INTEGER PRIMARY KEY, v TEXT)');
    db.pragma('wal_checkpoint(TRUNCATE)');
    const put = db.prepare('INSERT INTO note (v) VALUES (?)');
    for (let i = 0; i < 20; i++) put.run(`v${i}`);
  });
  after(async () => {
    if (reader && reader.exitCode === null) reader.kill();
    try {
      db.close();
    } catch {
      /* 이미 닫힘 */
    }
    rmSync(dir, { recursive: true, force: true });
  });

  test('⭐ ① 읽는 쪽이 WAL 을 쥔 동안 — 루프 한 회가 기다리지 않는다(옛 판 = busy_timeout 5초 동기 정지) · busy 로 알린다 · busy_timeout 은 그대로', async () => {
    assert.equal(db.pragma('busy_timeout', { simple: true }), 5000, '셋업: 허브와 같은 기본값');
    reader = await holdRead();
    db.prepare('INSERT INTO note (v) VALUES (?)').run('읽기 시작 뒤 쓰기');
    assert.ok(walSize() > 0, '셋업: WAL 에 쓴 것이 있다');
    const t0 = performance.now();
    const r = checkpointOnce(db);
    const ms = performance.now() - t0;
    assert.ok(
      ms < 1_000,
      `체크포인트 한 회가 ${Math.round(ms)}ms 막았다 — 다른 프로세스의 읽기를 busy_timeout 만큼 기다렸다`,
    );
    assert.ok(r, 'pragma 가 실패했다');
    assert.equal(r.busy, 1, '다 못 접었으면 busy — 루프가 [WAL] checkpoint busy 로 알린다');
    assert.ok(walSize() > 0, '읽는 쪽이 있는 동안은 WAL 을 0 으로 못 만든다');
    assert.equal(
      db.pragma('busy_timeout', { simple: true }),
      5000,
      '그 호출만 0 — 다른 쓰기는 예전처럼 기다린다',
    );
  });

  test('⭐ ② 읽기가 끝난 다음 회차 — WAL 0 바이트 · 파일 사본이 최신(주기 체크포인트의 까닭 그대로)', async () => {
    assert.ok(reader, '①이 읽는 쪽을 띄웠다');
    await endRead(reader);
    const r = checkpointOnce(db);
    assert.ok(r);
    assert.equal(r.busy, 0);
    assert.equal(walSize(), 0, 'TRUNCATE 로 접혔다');
    assert.equal(rowsInFileCopy(), 21, '본 파일만 복사해도 마지막 쓰기까지 보인다');
  });
});
