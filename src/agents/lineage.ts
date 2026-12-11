// 에이전트 계보 — `parent_agent_id` 로 이어진 부모·자식. 파일 보관소의 `agent`(자신만) 범위 권한이 이 계보를 따른다.
//
// 왜 계보인가: 인계로 에이전트 id 가 바뀌어도 일이 이어져야 한다. 실측(2026-10-01 · 라이브 읽기 전용 ·
// scratchpad q-ownership.cjs / q-lineage.cjs): ack 된 인계 243건 중 같은 id 가 이어받은 것 195 · id 가 바뀐 48건 중
// 42건이 부모·자식이었다(자식이 이어받음 35 · 부모에게 돌려줌 7). 이것이 CLAUDE.md 의 인수 시나리오 (b)
// "신규 id + parent_agent_id 링크" 와 같은 길이다. 나머지(형제 2 · 무관 4)는 사용자가 대시보드에서 소유자를 바꾼다.
//
// ⛔ 형제(같은 부모의 다른 자식)는 계보가 **아니다** — 뿌리가 같은 가족 전체로 넓히면 가장 큰 가족이 39명이라
//    한 에이전트의 "자신만" 파일을 39명이 보게 된다(같은 측정).
// ⚠️ `parent_agent_id` 는 등록 때 에이전트가 밝히는 값이고 update_agent 로 바꿀 수도 있다 — 인증 전엔 남의 자식으로
//    등록하는 의도적 위장을 못 막는다(agents 표에 기록은 남는다).
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { agents } from '../db/schema';
import { judgeParent, type ParentProblem } from './register-identity';

/**
 * 사슬을 걷는 상한 — **보호용**(리포트 #2211 메시지-7 · 11-14). 끝남은 방문 집합이 보장한다(망가진 순환은 다시 만나는 순간 멈춘다) ·
 * 이 수는 순환 없는 비정상적으로 긴 사슬(손으로 고친 DB · 의도적 위장)에서 요청 길의 조회 수(칸마다 PK 한 번)를 묶을 뿐이다.
 * 그 전엔 64 가 판정 자체였다 — 64 보다 깊은 사이클을 못 잡았고(update_agent 가 받았다) 64 보다 먼 조상은 계보 밖으로 보였다(신원 대조 ·
 * 자신만 파일 · 라이브 사슬 11-07 최대 13 · 깊이 10 이상 31명 — 인계마다 자란다). 닿으면 닫힌 쪽: 조상 목록은 거기까지(먼 조상 = 아니다) ·
 * 사이클 검사는 "있다"(부모 지정을 거절).
 */
export const LINEAGE_MAX_DEPTH = 4096;
const MAX_DEPTH = LINEAGE_MAX_DEPTH;

/** 위로 거슬러 오른 조상 id 들(가까운 순). 순환(방문 집합) · 끊긴 사슬 · 보호 상한에서 멈춘다. */
export function ancestorIds(agentId: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([agentId]);
  let cur: string | null | undefined = agentId;
  for (let i = 0; i < MAX_DEPTH && cur; i++) {
    const row: { p: string | null } | undefined = db
      .select({ p: agents.parentAgentId })
      .from(agents)
      .where(eq(agents.id, cur))
      .get();
    cur = row?.p;
    if (!cur || seen.has(cur)) break;
    seen.add(cur);
    out.push(cur);
  }
  return out;
}

/** `ancestor` 가 `of` 의 조상(부모·조부모…)인가. 자기 자신은 조상이 아니다. */
export function isAncestor(ancestor: string, of: string): boolean {
  return ancestor !== of && ancestorIds(of).includes(ancestor);
}

/** 같은 계보인가 — 같은 에이전트이거나, 한쪽이 다른 쪽의 조상. 형제는 아니다. */
export function inLineage(a: string, b: string): boolean {
  return a === b || isAncestor(a, b) || isAncestor(b, a);
}

/**
 * Follow parent_agent_id chain starting from `startId`. Returns true if
 * `targetId` is found anywhere in the chain (i.e., setting `targetId` as
 * parent of `startId` would create a cycle).
 *
 * 끝남 = 방문 집합(이미 있던 순환을 다시 만나면 대상 밖의 순환이라 새 사이클이 아니다 → false) · 보호 상한(MAX_DEPTH)에 닿으면
 * true(끝까지 못 봤으면 "사이클 없음"이라 말하지 않는다 — 닫힌 쪽) — 리포트 #2211 메시지-7(그 전엔 깊이 64 에서 멈춰 false = 깊은 사이클을 받았다).
 * (2026-11-12 #2211 M3 — update-agent.ts 에서 그대로 옮겼다 · 부모 검사를 register_agent 와 나눈다)
 */
export function chainContains(startId: string, targetId: string): boolean {
  const seen = new Set<string>();
  let current: string | null = startId;
  while (current) {
    if (current === targetId) return true;
    if (seen.has(current)) return false;
    if (seen.size >= MAX_DEPTH) return true;
    seen.add(current);
    const row: { parentAgentId: string | null } | undefined = db
      .select({ parentAgentId: agents.parentAgentId })
      .from(agents)
      .where(eq(agents.id, current))
      .get();
    if (!row) return false;
    current = row.parentAgentId;
  }
  return false;
}

/**
 * 부모 검사 — **update_agent 와 register_agent 가 같이 부른다**(2026-11-12 · 리포트 #2211 M3 · 판정 = register-identity.ts 의 judgeParent).
 * 그 전엔 update_agent 에만 있어 다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클이 등록으론 통과했다. update_agent 는 결과를 422 로
 * 거절하고(응답 그대로) · register_agent 도 2단계(11-20)부터 부모 문제를 모두 아무것도 쓰기 전에 거절한다(register-agent.ts 1-3).
 */
export function parentProblem(
  childId: string,
  childWorkspaceId: string,
  parentId: string,
): ParentProblem | null {
  const parentRow = db
    .select({ workspaceId: agents.workspaceId, status: agents.status })
    .from(agents)
    .where(eq(agents.id, parentId))
    .get();
  return judgeParent({
    childId,
    childWorkspaceId,
    parentId,
    parentRow,
    chainHasChild: () => chainContains(parentId, childId),
  });
}
