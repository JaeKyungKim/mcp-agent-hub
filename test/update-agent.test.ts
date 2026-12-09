// update_agent — **방어 로직이 가장 촘촘한데 테스트가 0이던 자리.**
//
// 이 핸들러는 거부 사유가 7종(404/410/400/422×4)이고 그중 넷은 **부모 관계**를 지킨다.
// 부모 관계가 깨지는 방식은 조용하다: 사이클이 생기면 그 사이클을 **읽는 쪽**이 나중에 멈추고,
// 크로스 워크스페이스 부모는 격리를 우회해도 아무도 예외를 못 본다. 즉 결함이 쓰기 시점이
// 아니라 **한참 뒤 남의 코드에서** 터진다 — 그래서 쓰기 시점 게이트를 테스트로 고정한다.
//
// 관찰 대상은 응답 코드만이 아니다. **거부됐으면 아무것도 안 써야 한다**(부분 적용 금지)와
// **생략한 필드는 안 변한다**(PATCH 의미)를 매번 DB 로 확인한다.
import './setup-testdb';

import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { eq, and } from 'drizzle-orm';

import { db } from '../src/db';
import { agents, flowNodes } from '../src/db/schema';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerUpdateAgent } from '../src/tools/update-agent';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { makeToolHarness } from './helpers';
import { ancestorIds, inLineage, isAncestor, LINEAGE_MAX_DEPTH } from '../src/agents/lineage';

const { call } = makeToolHarness([registerRegisterAgent, registerUpdateAgent, registerDeleteAgent]);

const WS = 'uaws';
const OTHER_WS = 'uaws-other';

/** 등록하고 **결과를 단언한다** — 조용히 거부되면 아래 시험이 전부 공허해진다. */
async function reg(workspace: string, laptop: string): Promise<string> {
  const r = await call('register_agent', { workspace, project: 'p', laptop });
  assert.ok(r.agent_id, `register_agent(${workspace},${laptop}) 실패: ${JSON.stringify(r)}`);
  return r.agent_id as string;
}

const rowOf = (id: string) => db.select().from(agents).where(eq(agents.id, id)).get();
const labelOf = (id: string, ws: string) =>
  db.select({ l: flowNodes.label }).from(flowNodes)
    .where(and(eq(flowNodes.agentId, id), eq(flowNodes.workspaceId, ws))).get()?.l ?? null;

let A: string;  // 주 대상
let B: string;  // 같은 워크스페이스의 다른 에이전트
let C: string;  // 사슬 시험용
let FOREIGN: string; // 다른 워크스페이스
let GONE: string;    // soft delete 된 에이전트

before(async () => {
  A = await reg(WS, 'a');
  B = await reg(WS, 'b');
  C = await reg(WS, 'c');
  FOREIGN = await reg(OTHER_WS, 'a');
  GONE = await reg(WS, 'gone');
  const d = await call('delete_agent', { agent_id: GONE });
  assert.equal(rowOf(GONE)?.status, 'deleted', `delete_agent 셋업 실패: ${JSON.stringify(d)}`);
});

beforeEach(() => {
  // 부모 관계를 매번 초기화한다 — 사슬 시험이 서로의 상태를 물려받으면 판정이 흐려진다.
  db.update(agents).set({ parentAgentId: null }).run();
});

describe('§1 대상 자체를 거부하는 경우', () => {
  test('없는 에이전트 → 404 agent_not_found', async () => {
    const r = await call('update_agent', { agent_id: 'nope-nope', role_desc: 'x' });
    assert.equal(r.error, 'agent_not_found');
    assert.equal(r.status, 404);
  });

  test('⭐ 삭제된 에이전트 → 410 (부활 경로를 막는다)', async () => {
    const before = rowOf(GONE)!;
    const r = await call('update_agent', { agent_id: GONE, role_desc: '되살리기' });
    assert.equal(r.error, 'agent_deleted');
    assert.equal(r.status, 410);
    assert.equal(rowOf(GONE)!.roleDesc, before.roleDesc, '거부했는데 role_desc 가 바뀌었다');
    assert.equal(rowOf(GONE)!.status, 'deleted', 'soft delete 가 풀렸다');
  });

  test('mutable 필드를 하나도 안 주면 → 400 nothing_to_update (빈 쓰기로 last_seen 만 갱신되지 않게)', async () => {
    const r = await call('update_agent', { agent_id: A });
    assert.equal(r.error, 'nothing_to_update');
    assert.equal(r.status, 400);
  });

  test('role_desc 10KB 초과 → 422, 그리고 **아무것도 안 쓴다**', async () => {
    await call('update_agent', { agent_id: A, role_desc: 'keep' });
    const r = await call('update_agent', { agent_id: A, role_desc: 'x'.repeat(10 * 1024 + 1) });
    assert.equal(r.error, 'role_desc_too_long');
    assert.equal(r.status, 422);
    assert.equal(rowOf(A)!.roleDesc, 'keep', '한도 초과를 거부하고도 값이 덮였다');
  });
});

describe('§2 부모 관계 게이트 — 넷 다 422 이고, 넷 다 아무것도 안 쓴다', () => {
  test('⭐ 자기 자신을 부모로 → parent_cycle_detected', async () => {
    const r = await call('update_agent', { agent_id: A, parent_agent_id: A });
    assert.equal(r.error, 'parent_cycle_detected');
    assert.equal(r.status, 422);
    assert.equal(rowOf(A)!.parentAgentId, null, '거부했는데 parent 가 박혔다');
  });

  test('⭐ 다른 워크스페이스의 부모 → parent_workspace_mismatch (격리)', async () => {
    const r = await call('update_agent', { agent_id: A, parent_agent_id: FOREIGN });
    assert.equal(r.error, 'parent_workspace_mismatch');
    assert.equal(r.status, 422);
    assert.equal(
      rowOf(A)!.parentAgentId, null,
      '크로스 워크스페이스 부모가 박혔다 — 워크스페이스 격리를 부모 링크로 우회하게 된다',
    );
  });

  test('삭제된 에이전트를 부모로 → parent_deleted', async () => {
    const r = await call('update_agent', { agent_id: A, parent_agent_id: GONE });
    assert.equal(r.error, 'parent_deleted');
    assert.equal(rowOf(A)!.parentAgentId, null);
  });

  test('없는 에이전트를 부모로 → parent_not_found', async () => {
    const r = await call('update_agent', { agent_id: A, parent_agent_id: 'ghost' });
    assert.equal(r.error, 'parent_not_found');
    assert.equal(rowOf(A)!.parentAgentId, null);
  });

  test('⭐ 조상 사슬 사이클 (B의 부모가 A인데 A의 부모를 B로) → parent_cycle_detected', async () => {
    const set = await call('update_agent', { agent_id: B, parent_agent_id: A });
    assert.deepEqual(set.updated_fields, ['parent_agent_id'], `셋업 실패: ${JSON.stringify(set)}`);

    const r = await call('update_agent', { agent_id: A, parent_agent_id: B });
    assert.equal(r.error, 'parent_cycle_detected');
    assert.equal(rowOf(A)!.parentAgentId, null, 'A→B→A 사이클이 만들어졌다');
  });

  test('⭐ 3단계 사슬도 잡는다 (C→B→A 인데 A의 부모를 C로)', async () => {
    await call('update_agent', { agent_id: B, parent_agent_id: A });
    await call('update_agent', { agent_id: C, parent_agent_id: B });
    assert.equal(rowOf(C)!.parentAgentId, B, '셋업 실패');

    const r = await call('update_agent', { agent_id: A, parent_agent_id: C });
    assert.equal(r.error, 'parent_cycle_detected', '한 단계만 보고 통과시켰다 — 사슬을 끝까지 안 걷는다');
    assert.equal(rowOf(A)!.parentAgentId, null);
  });

  test('⭐ 이미 망가진 사이클이 DB 에 있어도 **끝난다** (깊이 상한 64의 존재 이유)', async () => {
    // 게이트를 우회해 DB 를 직접 오염시킨다 — 과거 데이터·수동 수정으로 실제로 생길 수 있는 상태.
    db.update(agents).set({ parentAgentId: C }).where(eq(agents.id, B)).run();
    db.update(agents).set({ parentAgentId: B }).where(eq(agents.id, C)).run();

    // 이 시험의 계약은 **"끝난다"** 지 "거부한다"가 아니다. A 는 기존 사이클 밖이라
    // A→B 를 더해도 새 사이클이 생기지 않는다(오염은 이미 있던 것이다). 상한이 없으면
    // 여기서 영원히 돌아 테스트가 타임아웃으로 죽는다 — 그게 유일한 판정 축이다.
    // ⚠️ 처음엔 "거부해야 한다"고 단언했다가 빨개졌다. 코드가 아니라 내 단언이 틀렸다.
    const r = await call('update_agent', { agent_id: A, parent_agent_id: B });
    assert.deepEqual(r.updated_fields, ['parent_agent_id'], `판정하고 돌아오지 못했다: ${JSON.stringify(r)}`);
    assert.equal(rowOf(A)!.parentAgentId, B);
  });

  test('⭐ 사슬이 64보다 깊어도 사이클을 잡고 먼 조상도 조상이다 — 끝남은 방문 집합 · 상한은 보호용(리포트 #2211 메시지-7)', async () => {
    // 옛 판: 깊이 상한 64 가 판정 자체였다 — 64 보다 깊은 사이클이 새어나갔고(이 시험이 그것을 "알려진 한계"로 고정했다) 64 보다 먼 조상은
    // 계보 밖으로 보였다(신원 대조 mismatch · 자신만 파일 안 보임). 라이브 사슬은 11-07 최대 13 · 깊이 10 이상 31명(리포트 #2211)이라
    // 아직 닿지 않았지만 인계마다 자란다. 이제 끝남은 방문 집합이 보장하고 상한은 순환 없는 비정상적으로 긴 사슬의 조회 수만 묶는다.
    const DEPTH = 70;
    const ids = Array.from({ length: DEPTH }, (_, i) => `deep-${i}`);
    // ⚠️ 부모를 **가리키며** 삽입하면 FK 위반이다(참조 대상이 아직 없다, foreign_keys=ON).
    //    전부 넣고 나서 사슬을 잇는다.
    for (let i = 0; i < DEPTH; i++) {
      db.insert(agents).values({
        id: ids[i]!, projectId: 'p', workspaceId: WS, laptop: 'x',
        status: 'online', sessionId: `s-${i}`, role: 'default',
      }).onConflictDoNothing().run();
    }
    // deep-0 → deep-1 → ... → deep-69 (deep-i 의 부모가 deep-(i+1))
    for (let i = 0; i + 1 < DEPTH; i++) {
      db.update(agents).set({ parentAgentId: ids[i + 1]! }).where(eq(agents.id, ids[i]!)).run();
    }
    try {
      assert.equal(isAncestor(ids[DEPTH - 1]!, ids[0]!), true, '69단계 위의 조상도 조상이다');
      assert.equal(ancestorIds(ids[0]!).length, DEPTH - 1);
      assert.equal(inLineage(ids[0]!, ids[DEPTH - 1]!), true);
      // deep-69 의 부모를 deep-0 으로 → 사슬을 70단계 걸어야 자기 자신을 만난다(옛 상한 64 밖 · 옛 판은 받았다)
      const r = await call('update_agent', { agent_id: ids[DEPTH - 1]!, parent_agent_id: ids[0]! });
      assert.equal(r.error, 'parent_cycle_detected', JSON.stringify(r));
      assert.equal(rowOf(ids[DEPTH - 1]!)!.parentAgentId, null, '거절됐으면 아무것도 안 쓴다');
    } finally {
      // 정리: 다음 시험에 새지 않게 끊는다(beforeEach 도 걷지만 명시적으로).
      for (const id of ids) db.update(agents).set({ parentAgentId: null }).where(eq(agents.id, id)).run();
    }
  });

  test('보호 상한을 넘는 사슬은 닫힌 쪽 — 사이클 검사는 "있다"(부모 지정 거절) · 상한 너머 조상은 "아니다"(리포트 #2211 메시지-7)', async () => {
    // 순환 없는 비정상적으로 긴 사슬(손으로 고친 DB · 의도적 위장) — 끝까지 못 봤으면 "사이클 없음" · "조상이다" 라고 말하지 않는다
    const N = LINEAGE_MAX_DEPTH + 2;
    const ids = Array.from({ length: N }, (_, i) => `cap-${i}`);
    db.transaction(
      (tx) => {
        for (let i = 0; i < N; i++) {
          tx.insert(agents).values({
            id: ids[i]!, projectId: 'p', workspaceId: WS, laptop: 'x',
            status: 'online', sessionId: `cap-s-${i}`, role: 'default',
          }).onConflictDoNothing().run();
        }
        for (let i = 0; i + 1 < N; i++) tx.update(agents).set({ parentAgentId: ids[i + 1]! }).where(eq(agents.id, ids[i]!)).run();
      },
      { behavior: 'immediate' },
    );
    try {
      assert.equal(isAncestor(ids[N - 1]!, ids[0]!), false, '상한 너머의 조상은 계보로 치지 않는다');
      assert.equal(ancestorIds(ids[0]!).length, LINEAGE_MAX_DEPTH);
      // 사슬 끝의 부모를 사슬 첫째로 = 진짜 사이클이지만 상한 너머라 끝까지 못 본다 → 거절(닫힌 쪽)
      const r = await call('update_agent', { agent_id: ids[N - 1]!, parent_agent_id: ids[0]! });
      assert.equal(r.error, 'parent_cycle_detected', JSON.stringify(r));
    } finally {
      db.transaction(
        (tx) => {
          for (const id of ids) tx.update(agents).set({ parentAgentId: null }).where(eq(agents.id, id)).run();
          for (const id of ids) tx.delete(agents).where(eq(agents.id, id)).run();
        },
        { behavior: 'immediate' },
      );
    }
  });

  test('parent_agent_id: null 은 부모를 **제거**한다 (생략과 다르다)', async () => {
    await call('update_agent', { agent_id: A, parent_agent_id: B });
    assert.equal(rowOf(A)!.parentAgentId, B, '셋업 실패');

    const r = await call('update_agent', { agent_id: A, parent_agent_id: null });
    assert.deepEqual(r.updated_fields, ['parent_agent_id']);
    assert.equal(rowOf(A)!.parentAgentId, null, 'null 을 줬는데 부모가 남았다');
  });
});

describe('§3 PATCH 의미 — 생략한 필드는 안 변한다', () => {
  test('⭐ role_desc 만 주면 parent 와 name 은 그대로다', async () => {
    await call('update_agent', { agent_id: A, parent_agent_id: B, name: '표시명', role_desc: '최초' });
    const parentBefore = rowOf(A)!.parentAgentId;
    const labelBefore = labelOf(A, WS);

    const r = await call('update_agent', { agent_id: A, role_desc: '수정' });

    assert.deepEqual(r.updated_fields, ['role_desc']);
    assert.deepEqual(r.unchanged_fields.sort(), ['name', 'parent_agent_id']);
    assert.equal(rowOf(A)!.roleDesc, '수정');
    assert.equal(rowOf(A)!.parentAgentId, parentBefore, 'PATCH 인데 생략한 parent 가 지워졌다');
    assert.equal(labelOf(A, WS), labelBefore, 'PATCH 인데 생략한 name 이 바뀌었다');
  });

  test('identity 와 session 은 어떤 갱신에도 안 바뀐다', async () => {
    const before = rowOf(A)!;
    await call('update_agent', { agent_id: A, role_desc: 'r', name: 'n', parent_agent_id: B });
    const after = rowOf(A)!;
    for (const f of ['id', 'workspaceId', 'projectId', 'laptop', 'sessionId', 'registeredAt', 'role'] as const) {
      assert.equal(after[f], before[f], `${f} 가 바뀌었다 — immutable 이어야 한다`);
    }
  });

  test('빈 문자열 role_desc 는 "생략"이 아니라 "빈 값으로 설정"이다', async () => {
    await call('update_agent', { agent_id: A, role_desc: '뭔가' });
    const r = await call('update_agent', { agent_id: A, role_desc: '' });
    assert.deepEqual(r.updated_fields, ['role_desc'], '빈 문자열이 생략으로 처리됐다');
    assert.equal(rowOf(A)!.roleDesc, '');
  });
});

describe('§4 name → flow_nodes.label 매핑', () => {
  test('⭐ name 은 agents 가 아니라 flow_nodes.label 에 쓰인다', async () => {
    const r = await call('update_agent', { agent_id: A, name: '새 표시명' });
    assert.deepEqual(r.updated_fields, ['name']);
    assert.equal(labelOf(A, WS), '새 표시명', 'flow_node label 이 안 바뀌었다');
  });

  test('flow_node 는 재사용된다 (행이 늘지 않는다 — Flow 그래프에 유령 노드가 안 생긴다)', async () => {
    const count = () => db.select().from(flowNodes).where(eq(flowNodes.agentId, A)).all().length;
    const before = count();
    await call('update_agent', { agent_id: A, name: 'n1' });
    await call('update_agent', { agent_id: A, name: 'n2' });
    assert.equal(count(), before, 'name 갱신이 flow_node 를 새로 만들었다');
  });

  test('⭐ flow_node 가 없으면 name 은 updated 가 아니라 unchanged 로 돌아온다 (거짓 성공 금지)', async () => {
    // register_agent 가 flow_node 를 만들어 주므로 정상 경로에선 안 걸린다. 노드가 사라진
    // 상태(수동 정리·과거 데이터)에서 예전엔 **거짓 성공**이었다 — 아무것도 안 쓰고 성공을
    // 보고해서 호출자는 이름이 바뀐 줄 알았다. 이름을 쓸 다른 자리는 없다(agents 에 컬럼이
    // 없다). 그래서 "적용 안 됨"이 정답이고, 호출자는 자기가 name 을 보냈다는 걸 아니까
    // unchanged_fields 에 name 이 있는 것만으로 "요청했는데 안 바뀌었다"가 명확하다.
    db.delete(flowNodes).where(eq(flowNodes.agentId, C)).run();
    assert.equal(labelOf(C, WS), null, '셋업 실패: flow_node 가 안 지워졌다');

    const r = await call('update_agent', { agent_id: C, name: '어디에도 안 쓰임' });

    assert.deepEqual(r.updated_fields, [], 'flow_node 가 없는데 name 을 적용했다고 보고했다');
    assert.ok(r.unchanged_fields.includes('name'), 'name 이 unchanged_fields 에도 없다 — 호출자가 결과를 알 길이 없다');
    assert.equal(labelOf(C, WS), null, '노드가 없는데 생겼다');
  });

  test('⭐ 노드가 있으면 같은 호출이 name 을 적용한다 — 위 테스트가 "항상 빈 배열"로 통과하지 않게', async () => {
    // 판별력 하한: 위 테스트만 있으면 name 을 **영구히** 무시하는 구현도 초록이다.
    const r = await call('update_agent', { agent_id: A, name: '적용됨' });
    assert.deepEqual(r.updated_fields, ['name']);
    assert.equal(labelOf(A, WS), '적용됨');
  });

  test('⭐ 부분 적용이 없다: role_desc 와 name 이 한 트랜잭션이라 name 실패가 role_desc 를 남기지 않는다', async () => {
    // flow_nodes 쓰기를 실패시키는 것은 스키마상 어렵다. 대신 **관측 가능한 계약**을 고정한다:
    // 노드가 없어 name 이 적용되지 않은 호출에서도 role_desc 는 정확히 적용되고,
    // 응답의 updated_fields 가 실제 DB 상태와 **한 글자도 어긋나지 않는다**.
    db.delete(flowNodes).where(eq(flowNodes.agentId, C)).run();
    const r = await call('update_agent', { agent_id: C, role_desc: '적용', name: '미적용' });

    assert.deepEqual(r.updated_fields, ['role_desc'], '응답이 실제 쓰기와 어긋난다');
    assert.equal(rowOf(C)!.roleDesc, '적용');
    assert.equal(labelOf(C, WS), null);
  });
});
