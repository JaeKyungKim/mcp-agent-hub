// scripts/apply-sql.ts — DB 파일이 있어야 한다 · 새 DB 는 --create 로만(2026-11-12 · 리포트 #2211 03 절 · 묶음 E).
//   ① DB_PATH · HUB_DATA_DIR 가 가리키는 파일이 없으면 1 · 파일을 만들지 않는다 — 옛 판은 빈 DB 를 만들어 거기에 "applied" 하고 0 이었다
//      (worktree 에서 적용하고 deploy-live.sh --migrated 로 배포하면 라이브 DB 에 표가 없던 함정 — 그쪽은 원장 확인이 막는다)
//   ② --create 면 만들고 원장에 적는다(init.sh ③) · 자리를 알 수 없는 인자(--x)는 사용법 1
//   ③ 있는 DB 는 --create 없이 그대로 · 두 번째는 원장으로 건너뛴다
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const REPO = resolve(__dirname, '..');
const T = mkdtempSync(join(tmpdir(), 'apply-sql-'));
after(() => rmSync(T, { recursive: true, force: true }));
const SQL = 'drizzle/0000_loud_echo.sql';

function apply(args: string[], env: Record<string, string>) {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ['DB_PATH', 'HUB_DATA_DIR', 'NODE_TEST_CONTEXT']) delete e[k];
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/apply-sql.ts', ...args], {
    cwd: REPO,
    env: { ...e, ...env },
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const ledger = (p: string) => {
  const d = new Database(p, { readonly: true, fileMustExist: true });
  try {
    return (d.prepare('select name from _migrations').all() as { name: string }[]).map(
      (x) => x.name,
    );
  } finally {
    d.close();
  }
};

test('① 없는 DB 는 만들지 않고 1 — DB_PATH · HUB_DATA_DIR 둘 다', () => {
  const p = join(T, 'missing.db');
  const r = apply([SQL], { DB_PATH: p });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /does not exist/);
  assert.equal(existsSync(p), false, '빈 DB 를 만들었다');
  const data = join(T, 'no-data-dir');
  const r2 = apply([SQL], { HUB_DATA_DIR: data });
  assert.equal(r2.status, 1, r2.out);
  assert.equal(existsSync(join(data, 'hub.db')), false);
});

test('② --create 면 만들고 원장에 적는다 · 모르는 인자는 사용법 1', () => {
  const p = join(T, 'new.db');
  const r = apply(['--create', SQL], { DB_PATH: p });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(ledger(p), ['0000_loud_echo']);
  assert.equal(apply(['--nope', SQL], { DB_PATH: p }).status, 1);
  assert.equal(apply(['--create'], { DB_PATH: p }).status, 1, '파일 없이 --create 만');
});

test('③ 있는 DB 는 --create 없이 그대로 · 두 번째는 건너뛴다', () => {
  const p = join(T, 'have.db');
  new Database(p).close();
  const r = apply([SQL], { DB_PATH: p });
  assert.equal(r.status, 0, r.out);
  const again = apply([SQL], { DB_PATH: p });
  assert.equal(again.status, 0, again.out);
  assert.match(again.out, /already applied/);
  assert.deepEqual(ledger(p), ['0000_loud_echo']);
});
