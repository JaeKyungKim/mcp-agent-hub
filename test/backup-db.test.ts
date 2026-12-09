// 배포 전 백업 검증(src/db/backup.ts · scripts/backup-db.ts) — 계약을 고정한다:
//   ① judgeCount — 앞 = 뒤면 사본도 같아야 · 앞 ≠ 뒤면 사이에 있어야(늘거나 줄거나) · 벗어나면 실패
//   ② 백업 중 라이브 쓰기(사본 만든 직후 삽입) — 옛 판정이면 거짓 "행 수 불일치"였던 것이 통과(moved 표시)
//   ③ integrity_check 가 ok 가 아니면 실패
//   ④ 스크립트 그대로 — 출력 · 종료 코드 · 덮어쓰기 거부
//   ⑤ 원본 = 허브와 같은 규칙(DB_PATH › HUB_DATA_DIR/hub.db › ./hub.db · 11-12 리포트 #2211 03 절) — 배포가 실행 폴더 설정의 DB 를 DB_PATH 로 준다
//      · 원본이 없으면 1 이고 아무것도 만들지 않는다(옛 판은 ./hub.db 를 글자로 봤다)
//   ⑥ 함수를 직접 불러도 원본은 읽기 전용 — 없는 원본 자리에 빈 DB 를 만들지 않고 던진다 ⑦ 검증 표 = 허브의 핵심 표 · 이름이 drizzle 에 있다
//   (①-경계 · ② 크기 · ④ 표마다 줄 · ⑥ · ⑦ = 리포트 #2211 판별력 · 11-14 묶음 M — 돌연변이 audit3-m-backup 이 옛 시험으로는 놓쳤다)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, openSync, writeSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

import { BACKUP_TABLES, backupDb, judgeCount } from '../src/db/backup';

const root = mkdtempSync(join(tmpdir(), 'backup-db-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const makeDb = (path: string, tables: readonly string[], rows = 3) => {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  for (const t of tables) {
    db.exec(`CREATE TABLE "${t}" (id INTEGER PRIMARY KEY, v TEXT)`);
    const ins = db.prepare(`INSERT INTO "${t}" (v) VALUES (?)`);
    for (let k = 0; k < rows; k++) ins.run('x'.repeat(200));
  }
  return db;
};

test('① judgeCount — 같음 · 사이 · 사이 밖 · 줄어듦', () => {
  assert.deepEqual(judgeCount('t', 5, 5, 5), { table: 't', before: 5, after: 5, copy: 5, moved: false, ok: true });
  assert.equal(judgeCount('t', 5, 5, 4).ok, false, '쓰기가 없었는데 다르면 실패');
  assert.equal(judgeCount('t', 5, 8, 6).ok, true, '늘어나는 중 — 사이');
  assert.equal(judgeCount('t', 5, 8, 5).ok, true);
  assert.equal(judgeCount('t', 5, 8, 9).ok, false, '사이 밖');
  assert.equal(judgeCount('t', 8, 5, 6).ok, true, '줄어드는 중(지우기)도 사이면');
  assert.equal(judgeCount('t', 8, 5, 4).ok, false);
  // 경계 — 쓰기가 없었는데 사본이 **더 많아도** 실패(같아야 한다) · 사이의 양 끝은 들어간다(백업 중 쓰기가 사본 앞 · 뒤 어느 쪽이든)
  assert.equal(judgeCount('t', 5, 5, 6).ok, false, '쓰기가 없었는데 사본이 더 많다');
  assert.equal(judgeCount('t', 5, 8, 8).ok, true, '늘어나는 중 — 뒤 값(위 끝)');
  assert.equal(judgeCount('t', 8, 5, 8).ok, true, '줄어드는 중 — 앞 값(위 끝)');
});

test('② 백업 중 쓰기 — 사본 만든 직후 삽입해도 통과(moved) · 사본은 그 시점 값', () => {
  const src = join(root, 'race.db');
  const live = makeDb(src, ['a', 'b']);
  const out = join(root, 'race.copy');
  const r = backupDb(src, out, {
    tables: ['a', 'b'],
    afterVacuum: () => live.prepare('INSERT INTO a (v) VALUES (?), (?)').run('new', 'new'),
  });
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  assert.deepEqual(r.checks.find((c) => c.table === 'a'), { table: 'a', before: 3, after: 5, copy: 3, moved: true, ok: true });
  assert.equal(r.checks.find((c) => c.table === 'b')!.moved, false);
  // 옛 판정(사본 뒤에 센 원본 = 5 vs 사본 3)이면 실패였다
  assert.notEqual(r.checks.find((c) => c.table === 'a')!.after, r.checks.find((c) => c.table === 'a')!.copy);
  // 크기 줄(스크립트가 찍는다) = 그 파일의 크기 — 원본은 WAL 이 아직 안 접혀 사본과 크기가 다르다(그래서 둘을 바꿔 적으면 드러난다)
  assert.notEqual(statSync(src).size, statSync(out).size, '시험 전제 — 원본 · 사본 크기가 같으면 아래 대조가 헛돈다');
  assert.deepEqual(r.sizes, { src: statSync(src).size, copy: statSync(out).size });
  live.close();
});

test('③ integrity_check 가 ok 가 아니면 실패', () => {
  const src = join(root, 'corrupt.db');
  const live = makeDb(src, ['a'], 400);
  live.close();
  const out = join(root, 'corrupt.copy');
  const r = backupDb(src, out, {
    tables: [],
    afterVacuum: () => {
      // 사본의 둘째 · 셋째 페이지 머리(페이지 종류 바이트 · 셀 수)를 망가뜨린다 — 파일은 열리지만 B-트리가 깨진다
      const page = 4096;
      const fd = openSync(out, 'r+');
      for (const p of [1, 2]) writeSync(fd, Buffer.alloc(8, 0xff), 0, 8, p * page);
      closeSync(fd);
    },
  });
  assert.notEqual(r.integrity, 'ok');
  assert.equal(r.ok, false);
});

const tsx = join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const script = join(__dirname, '..', 'scripts', 'backup-db.ts');
/** 자리 변수를 지운 env — 부르는 쪽 DB_PATH · HUB_DATA_DIR 가 원본을 바꾸지 않게 */
const cliEnv = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => {
  const e: NodeJS.ProcessEnv = { ...process.env };
  delete e.DB_PATH;
  delete e.HUB_DATA_DIR;
  return { ...e, ...extra };
};

test('④ 스크립트 — 통과 출력 · 종료 0 · 같은 이름이면 덮어쓰지 않고 종료 1', () => {
  const dir = mkdtempSync(join(root, 'cli-'));
  makeDb(join(dir, 'hub.db'), BACKUP_TABLES).close();
  const outText = execFileSync(process.execPath, [tsx, script, 'hub.db.pre-test'], { cwd: dir, encoding: 'utf8', env: cliEnv() });
  assert.match(outText, /✅ 백업 검증 통과 — hub\.db\.pre-test/);
  assert.match(outText, /integrity_check: \{"integrity_check":"ok"\}/);
  // 표마다 행 수 줄 — 셀 표가 비면(기본 목록이 빠지면) "통과"만 남고 아무것도 안 센다
  for (const t of BACKUP_TABLES) assert.match(outText, new RegExp(`✅ ${t} +원본 3 · 사본 3\\n`), `${t} 행 수 줄이 없다`);
  assert.ok(statSync(join(dir, 'hub.db.pre-test')).size > 0);
  const again = spawnSync(process.execPath, [tsx, script, 'hub.db.pre-test'], { cwd: dir, encoding: 'utf8', env: cliEnv() });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /이미 있다/);
});

test('⑤ 원본 = DB_PATH › HUB_DATA_DIR/hub.db › ./hub.db(허브와 같은 규칙) · 원본이 없으면 1 · 아무것도 안 만든다', () => {
  const dir = mkdtempSync(join(root, 'src-'));
  makeDb(join(dir, 'hub.db'), BACKUP_TABLES, 1).close(); // 지금 폴더의 hub.db — 배포 대상이 아닐 때 옛 판이 백업하던 것
  const live = join(dir, 'live.db');
  makeDb(live, BACKUP_TABLES, 4).close();
  const rows = (p: string) => {
    const d = new Database(p, { readonly: true });
    try {
      return (d.prepare('select count(*) c from messages').get() as { c: number }).c;
    } finally {
      d.close();
    }
  };
  const a = spawnSync(process.execPath, [tsx, script, 'pre-a'], { cwd: dir, encoding: 'utf8', env: cliEnv({ DB_PATH: live }) });
  assert.equal(a.status, 0, a.stdout + a.stderr);
  assert.equal(rows(join(dir, 'pre-a')), 4, 'DB_PATH 가 아닌 ./hub.db 를 백업했다');
  const data = mkdtempSync(join(root, 'data-'));
  makeDb(join(data, 'hub.db'), BACKUP_TABLES, 2).close();
  const b = spawnSync(process.execPath, [tsx, script, 'pre-b'], { cwd: dir, encoding: 'utf8', env: cliEnv({ HUB_DATA_DIR: data }) });
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.equal(rows(join(dir, 'pre-b')), 2, 'HUB_DATA_DIR/hub.db 를 안 봤다');
  const empty = mkdtempSync(join(root, 'empty-'));
  const c = spawnSync(process.execPath, [tsx, script, 'pre-c'], { cwd: dir, encoding: 'utf8', env: cliEnv({ HUB_DATA_DIR: empty }) });
  assert.equal(c.status, 1, c.stdout + c.stderr);
  assert.match(c.stderr, /원본 DB .* 가 없다/);
  assert.equal(existsSync(join(dir, 'pre-c')), false);
  assert.equal(existsSync(join(empty, 'hub.db')), false, '빈 DB 를 만들었다');
});

test('⑥ 함수를 직접 불러도 원본은 읽기 전용 — 없는 원본이면 던지고 그 자리에 빈 DB 를 만들지 않는다', () => {
  const missing = join(root, 'missing.db');
  const out = join(root, 'missing.copy');
  assert.throws(() => backupDb(missing, out, { tables: [] }));
  assert.equal(existsSync(missing), false, '원본 자리에 빈 DB 를 만들었다(읽기 전용으로 안 열었다)');
  assert.equal(existsSync(out), false, '빈 원본의 사본을 만들었다');
});

test('⑦ 검증 표 = 허브의 핵심 표(빠지면 백업이 그 표의 행 수를 안 본다) · 이름이 drizzle 에 있다(낡으면 배포 백업이 no such table 로 멈춘다)', () => {
  for (const t of ['shared_context', 'messages', 'entries', 'reports'])
    assert.ok((BACKUP_TABLES as readonly string[]).includes(t), `${t} 를 검증하지 않는다`);
  const dir = join(__dirname, '..', 'drizzle');
  const sql = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
  for (const t of BACKUP_TABLES) assert.match(sql, new RegExp(`CREATE TABLE (IF NOT EXISTS )?\`${t}\``), `${t} 표를 만드는 drizzle 이 없다`);
});
