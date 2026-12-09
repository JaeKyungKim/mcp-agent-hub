// 쓰기 트랜잭션은 **immediate** 여야 한다 — 배포 창에서 조용히 실패하지 않도록.
//
// drizzle 의 db.transaction() 기본은 BEGIN DEFERRED 다. deferred 는 읽기로 시작해 쓰기로
// 승격할 때 SQLite 가 **busy handler 를 부르지 않고 즉시 SQLITE_BUSY** 를 낸다(읽기 스냅샷이
// 낡았을 수 있어 안전하게 재시도할 수 없기 때문). 그래서 트랜잭션을 씌우는 것만으로
// "기다렸다 성공하던 쓰기"가 "즉시 실패하는 쓰기"가 된다.
//
// 실측(2026-08-12 · 경쟁 프로세스가 700ms 락 보유 · busy_timeout=5000):
//   auto-commit(트랜잭션 도입 전)  560ms 대기 후 성공
//   deferred 트랜잭션                7ms 만에 'database is locked'
//   immediate 트랜잭션             641ms 대기 후 성공
// 트리거는 두 번째 프로세스(scripts/apply-sql.ts·백필)가 도는 배포 창이다.
//
// ■ 이 테스트가 판별하는 방법
// 락을 **놓지 않고** 잡아둔 채 호출하면 immediate/deferred 둘 다 결국 실패한다. 갈리는 것은
// **얼마나 기다렸는가**다 — immediate 는 busy_timeout 만큼 버티고, deferred 는 즉시 포기한다.
// 그래서 "실패했는가"가 아니라 "충분히 기다렸는가"를 단언한다(타이밍 의존이지만 두 값이
// 2자릿수 차이라 경계가 넓다).
import './setup-testdb';
import { TEST_DB_PATH } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerDeleteContext } from '../src/tools/delete-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerDeleteContext,
  registerPatchContext,
]);

const WS = 'bws';
/** busy handler 가 도는지만 보면 되므로 짧게 — 테스트가 느려지지 않도록. */
const TIMEOUT_MS = 400;
/** deferred(≈2~7ms) 와 immediate(≈TIMEOUT_MS) 사이의 넉넉한 경계. */
const WAITED_ENOUGH = 250;

let blocker: Database.Database | null = null;
let originalTimeout = 5000;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
  await call('set_context', { key: 'busy/k', value: 'aaa', workspace: WS });
  const cur = sqlite.pragma('busy_timeout') as { timeout: number }[];
  originalTimeout = cur?.[0]?.timeout ?? 5000;
  sqlite.pragma(`busy_timeout = ${TIMEOUT_MS}`);
});

after(() => {
  try { blocker?.exec('ROLLBACK'); blocker?.close(); } catch { /* best effort */ }
  try { sqlite.pragma(`busy_timeout = ${originalTimeout}`); } catch { /* best effort */ }
});

/** 다른 연결(= 다른 프로세스 흉내)이 쓰기 락을 쥔다. */
const holdWriteLock = () => {
  blocker = new Database(TEST_DB_PATH);
  blocker.pragma('journal_mode = WAL');
  blocker.exec('BEGIN IMMEDIATE');
  blocker.prepare("UPDATE shared_context SET value = value WHERE key = 'busy/k'").run();
};
const releaseWriteLock = () => {
  try { blocker?.exec('ROLLBACK'); } finally { blocker?.close(); blocker = null; }
};

describe('컨텍스트 쓰기는 락 경합에서 즉시 포기하지 않는다 (immediate 트랜잭션)', () => {
  const cases: { name: string; run: () => Promise<unknown> }[] = [
    { name: 'set_context', run: () => call('set_context', { key: 'busy/k', value: 'bbb', workspace: WS }) },
    { name: 'patch_context', run: () => call('patch_context', { key: 'busy/k', workspace: WS, old_text: 'aaa', new_text: 'ccc', expected_count: 1 }) },
    { name: 'delete_context', run: () => call('delete_context', { key: 'busy/k', workspace: WS }) },
  ];

  for (const c of cases) {
    test(`${c.name} — 락이 잡혀 있으면 busy_timeout 만큼 기다린다`, async () => {
      holdWriteLock();
      const t0 = Date.now();
      try {
        await c.run();
      } catch {
        // 락이 안 풀리므로 결국 실패한다 — 이 테스트가 보는 것은 **기다린 시간**이다.
      }
      const elapsed = Date.now() - t0;
      releaseWriteLock();

      assert.ok(
        elapsed >= WAITED_ENOUGH,
        `${c.name}: ${elapsed}ms 만에 포기했다 — deferred 트랜잭션이면 즉시 실패한다. ` +
          `busy_timeout=${TIMEOUT_MS}ms 를 버텨야 한다(behavior: 'immediate' 확인).`,
      );
    });
  }

  test('락이 없으면 평소처럼 즉시 성공한다 (오탐 0)', async () => {
    // 세 번 중 가장 빠른 것으로 본다(10-28) — 전체 시험(여러 파일이 함께 돈다)에서 한 번이 250ms 를 넘겨 빨개졌다(따로 돌리면 3/3 통과).
    // 이 시험은 "기다린 시간"을 재는 위 시험들의 대조군이다 — 잡을 것은 늘 느린 길(쓰기마다 대기 등)이지 부하로 한 번 튄 것이 아니다
    // (돌연변이 write-busy-control).
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const res = await call('set_context', { key: `busy/free${i}`, value: 'ok', workspace: WS });
      best = Math.min(best, Date.now() - t0);
      assert.equal(res.action, 'created');
    }
    assert.ok(best < WAITED_ENOUGH, `경합이 없으면 기다리지 않는다(세 번 중 가장 빠른 것 ${best}ms)`);
  });
});
