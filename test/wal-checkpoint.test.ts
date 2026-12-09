// WAL 체크포인트 — **파일 하나만 복사한 사본이 낡지 않는가**를 단언한다.
//
// 왜 이 테스트인가: 실제 피해가 "cp 한 hub.db 에 messages 36건 누락"이었고, 최악은
// `PRAGMA integrity_check` 가 그 사본에 **ok 를 리턴**한다는 것이다 — 손상이 아니라 '덜 최신'이라
// 무결성 검사로는 절대 안 잡힌다. 그래서 검사 대상은 무결성이 아니라 **최신성**이어야 한다.
//
// ⚠️ 종료 시그널로 테스트하지 않는다 — Windows 에서 SIGINT/SIGTERM 은 핸들러를 안 부르므로
// (2026-08-14 실측) 그 축은 이 플랫폼에서 시험 자체가 불가능하다. 보장은 주기 체크포인트가
// 하므로 **그 함수**를 직접 시험한다(타이머 없이 도는 것이 checkpointOnce 를 뺀 이유다).
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, rmSync, existsSync, statSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { checkpointOnce } from '../src/db/checkpoint';

let dir: string;
let dbPath: string;
let db: Database.Database;

// ⚠️ **프로덕션 함수를 직접 부른다.** 처음엔 pragma 를 여기서 재구현했는데, 그러면
// checkpointOnce 를 통째로 no-op 으로 바꿔도 5/5 초록이었다(고장 주입으로 발각).
// 테스트가 재구현하는 순간 그건 SQLite 를 시험하는 것이지 우리 코드를 시험하는 게 아니다.
function checkpoint(handle: Database.Database) {
  const r = checkpointOnce(handle);
  assert.ok(r, 'checkpointOnce 가 null 을 돌려줬다 — pragma 자체가 실패했다');
  return r;
}

/** 본 파일만 복사해서(=사고 재현) 읽는다. -wal / -shm 은 일부러 안 가져간다. */
function readThroughFileCopy<T>(fn: (h: Database.Database) => T): T {
  const copy = path.join(dir, `copy-${Math.abs(Number(process.hrtime.bigint() % 1000000n))}.db`);
  copyFileSync(dbPath, copy);
  const h = new Database(copy, { readonly: true });
  try {
    return fn(h);
  } finally {
    h.close();
    rmSync(copy, { force: true });
  }
}

describe('WAL 체크포인트 — 파일 사본의 최신성', () => {
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'wal-ckpt-'));
    dbPath = path.join(dir, 't.db');
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE note (k TEXT PRIMARY KEY, v TEXT)');
    checkpoint(db); // 스키마까지 본 파일로 접어두고 시작
  });

  after(() => {
    try { db.close(); } catch { /* 이미 닫힘 */ }
    rmSync(dir, { recursive: true, force: true });
  });

  test('체크포인트 전에는 파일 사본이 낡아 있다 (= 지켜야 할 대상이 실재한다)', () => {
    db.prepare('INSERT OR REPLACE INTO note VALUES (?,?)').run('a', 'first');
    const seen = readThroughFileCopy((h) => h.prepare('SELECT v FROM note WHERE k=?').get('a'));
    // 이 단언이 실패하면 WAL 이 이미 접혀 있다는 뜻 → 아래 테스트들이 아무것도 증명하지 못한다.
    assert.equal(seen, undefined, '체크포인트 전인데 사본에 보인다 — 이 시험은 판별력이 없다');
  });

  test('무결성 검사는 낡은 사본을 잡지 못한다 (그래서 최신성을 봐야 한다)', () => {
    const r = readThroughFileCopy((h) => h.pragma('integrity_check', { simple: true }));
    assert.equal(r, 'ok', 'integrity_check 는 낡은 사본에도 ok 를 준다 — 이게 이 결함이 조용한 이유다');
  });

  test('체크포인트 후에는 파일 사본에 마지막 쓰기가 보인다', () => {
    const res = checkpoint(db);
    assert.equal(res.busy, 0, '리더가 없는데 busy — 시험 환경이 오염됐다');
    const seen = readThroughFileCopy((h) => h.prepare('SELECT v FROM note WHERE k=?').get('a')) as { v: string } | undefined;
    assert.equal(seen?.v, 'first');
  });

  test('TRUNCATE 는 WAL 을 0바이트로 되돌린다', () => {
    db.prepare('INSERT OR REPLACE INTO note VALUES (?,?)').run('b', 'second');
    assert.ok(statSync(`${dbPath}-wal`).size > 0, '쓰기 후인데 WAL 이 비었다 — 시험 전제가 깨졌다');
    checkpoint(db);
    const size = existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0;
    assert.equal(size, 0, `TRUNCATE 후 WAL 이 ${size}B — 접히지 않았다`);
  });

  test('반복 쓰기 → 체크포인트를 여러 번 해도 데이터가 온전하다', () => {
    for (let i = 0; i < 50; i++) {
      db.prepare('INSERT OR REPLACE INTO note VALUES (?,?)').run(`k${i}`, `v${i}`);
      if (i % 10 === 0) checkpoint(db);
    }
    checkpoint(db);
    const n = readThroughFileCopy((h) => h.prepare('SELECT COUNT(*) c FROM note').get()) as { c: number };
    assert.equal(n.c, 52, '사본의 행 수가 다르다 — 체크포인트가 일부만 옮겼다');
  });
});
