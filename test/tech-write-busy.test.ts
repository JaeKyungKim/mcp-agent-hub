// tech 쓰기 트랜잭션도 **immediate** 여야 한다 — context 쪽과 같은 버그가 여기 남아 있었다.
//
// drizzle 의 db.transaction() 기본은 BEGIN DEFERRED 다. deferred 는 **읽기로 시작해 쓰기로
// 승격**할 때 SQLite 가 busy handler 를 부르지 않고 즉시 SQLITE_BUSY 를 낸다(읽기 스냅샷이
// 낡았을 수 있어 안전하게 재시도할 수 없기 때문). WAL 에서 읽기는 안 막히므로 트랜잭션은
// 열리고 SELECT 도 성공한 뒤 **첫 쓰기에서** 터진다 — 그래서 겉보기엔 멀쩡하다.
//
// 실측(2026-08-12 · 경쟁 프로세스가 700ms 락 보유 · busy_timeout=5000):
//   auto-commit(트랜잭션 없음)  560ms 대기 후 성공
//   deferred 트랜잭션             7ms 만에 'database is locked'
//   immediate 트랜잭션          641ms 대기 후 성공
// 트리거는 두 번째 프로세스(scripts/apply-sql.ts·백필)가 도는 배포 창이다.
//
// ■ 왜 이 두 곳인가
// **트랜잭션 안에서 select 로 시작하는 것**만 고른다:
//   · src/tools/tech.ts          set_tech                (기존 노드 조회 후 upsert)
//   · src/tech/category-nodes.ts deleteCategory reassign (멤버십 조회 후 이동·삭제)
// 두 곳 다 이 커밋에서 immediate 를 붙였고, 이 테스트가 그것을 고정한다.
//
// ⚠️ **이 테스트가 덮지 않는 곳** — 이름이 비슷해 오해하기 쉬우니 명시한다.
// immediate 가 **없는** 3곳은 여기서 하나도 검증하지 않는다(전부 쓰기로 시작해 현재 무해):
//   · src/tech/category-nodes.ts:263  delete_tech_category **cascade**  (여기서 쓰는 reassign 이 아님)
//   · src/tools/tech.ts:273           **delete_tech** 스크럽             (여기서 쓰는 set_tech 가 아님)
//   · src/tools/feature-guide.ts:726  delete_feature_guide 삭제
// 즉 이 테스트가 부르는 두 툴은 immediate 가 **있는** 자리이고, 없는 자리는 미검증이다.
// (최초 주석은 "9곳 중 5곳"이라 적었다 — 이 브랜치가 갈라진 c017a05 기준으론 맞았지만
//  머지 후엔 12곳/9/3 이라 낡는다. 그래서 개수를 안 적고 CLAUDE.md 한 곳에서만 센다.)
//
// ■ 판별 방법 (context-write-busy 와 동일)
// 락을 **놓지 않고** 잡아둔 채 호출하면 immediate/deferred 둘 다 결국 실패한다. 갈리는 것은
// **얼마나 기다렸는가**다 — immediate 는 busy_timeout 만큼 버티고 deferred 는 즉시 포기한다.
// 그래서 "실패했는가"가 아니라 "충분히 기다렸는가"를 단언한다(두 값이 2자릿수 차이라 경계가 넓다).
import './setup-testdb';
import { TEST_DB_PATH } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetTech } from '../src/tools/tech/curate';
import { registerGetTech } from '../src/tools/tech/read';
import { registerSetTechCategory, registerDeleteTechCategory } from '../src/tools/tech/categories';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetTech,
  registerGetTech,
  registerSetTechCategory,
  registerDeleteTechCategory,
]);

/** busy handler 가 도는지만 보면 되므로 짧게 — 테스트가 느려지지 않도록. */
const TIMEOUT_MS = 400;
/** deferred(≈2~7ms) 와 immediate(≈TIMEOUT_MS) 사이의 넉넉한 경계. */
const WAITED_ENOUGH = 250;

let blocker: Database.Database | null = null;
let originalTimeout = 5000;

before(async () => {
  await call('register_agent', { workspace: 'tbw', project: 'a', laptop: 'x' }); // -> tbw-a-x

  // ⚠️ 셋업 결과를 **단언한다.** 처음엔 안 했다가 카테고리 루트가 미등록이라 set_tech 가 조용히
  // 거부됐고, 그러면 delete_tech_category 가 category_not_found 로 1ms 만에 돌아와 트랜잭션에
  // 도달조차 못 한다 — 테스트는 "즉시 포기했다"고 빨개지지만 원인은 가드가 아니라 셋업이다.
  // 셋업이 조용히 실패하면 그 테스트는 아무것도 재지 않는다.
  const cat = await call('set_tech_category', { path: 'busycat/one' });
  assert.ok(!cat.error, `셋업: 카테고리 생성 실패 (${JSON.stringify(cat).slice(0, 160)})`);
  await call('set_tech_category', { path: 'busymove' }); // reassign 대상

  // set_tech 대상: 이미 존재하는 노드(= update 경로도 select 로 시작한다).
  const seeded = await call('set_tech', {
    tech_key: 'busytech', title: 'Busy',
    categories: ['busycat/one'], from_agent_id: 'tbw-a-x',
  });
  assert.equal(seeded.action, 'created', `셋업: set_tech 실패 (${JSON.stringify(seeded).slice(0, 160)})`);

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
  blocker.prepare("UPDATE tech_nodes SET title = title WHERE tech_key = 'busytech'").run();
};
const releaseWriteLock = () => {
  try { blocker?.exec('ROLLBACK'); } finally { blocker?.close(); blocker = null; }
};

describe('tech 쓰기는 락 경합에서 즉시 포기하지 않는다 (immediate 트랜잭션)', () => {
  const cases: { name: string; where: string; run: () => Promise<unknown> }[] = [
    {
      name: 'set_tech',
      where: 'src/tools/tech.ts — 기존 노드 select 후 upsert',
      // ⚠️ from_agent_id 를 **넘기지 않는다.** 넘기면 핸들러가 트랜잭션에 들어가기 전에
      // touchAgent() 로 쓰기를 하고, 그 auto-commit 쓰기가 busy handler 로 busy_timeout 을
      // 통째로 버틴다 → 트랜잭션이 deferred 라도 경과 시간이 커져 **테스트가 초록**이 된다.
      // 실제로 그렇게 짰다가 immediate 를 제거한 주입에도 3/3 통과하는 것을 보고 잡았다.
      // 트랜잭션을 재려면 그 앞에 다른 쓰기가 없어야 한다(categories 도 생략 — ensureCategoryPath 가 쓴다).
      run: () => call('set_tech', { tech_key: 'busytech', title: 'Busy v2' }),
    },
    {
      name: 'delete_tech_category(reassign)',
      where: 'src/tech/category-nodes.ts — 멤버십 select 후 이동·삭제',
      run: () => call('delete_tech_category', { path: 'busycat/one', mode: 'reassign', reassign_to: 'busymove' }),
    },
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
          `busy_timeout=${TIMEOUT_MS}ms 를 버텨야 한다 (${c.where} 에 behavior: 'immediate' 확인).`,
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
      const res = await call('set_tech', { tech_key: `busyfree${i}`, title: 'Free', from_agent_id: 'tbw-a-x' });
      best = Math.min(best, Date.now() - t0);
      assert.equal(res.action, 'created');
    }
    assert.ok(best < WAITED_ENOUGH, `경합이 없으면 기다리지 않는다(세 번 중 가장 빠른 것 ${best}ms)`);
  });
});
