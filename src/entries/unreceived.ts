// "안 받은 인계" 판정 하나(리포트 #2211 파일-3 · 결정 ③ · 11-16 묶음 L) — Flow "지금 기다리는 것"(src/flow/now.ts)과 REST `GET /agents` 의
// 배지(handoffActive)가 같이 쓴다. 정의 = 역할(to_role)마다 **가장 새 handoff** 가 active 인가.
// 왜: 정의가 셋이었다 — Flow = 가장 새 것이 active · /agents 배지 = 그 역할 앞 active 를 **전부** 셈(새 인계가 받혀도 옛 active 가 남으면
//   배지가 남고 · 같은 역할에 둘이면 2) · get_latest = 가장 새 **active**(옛 active 를 준다). 화면 둘이 같은 질문에 다른 답을 했다.
// ⛔ get_latest 는 그대로(받을 것을 찾는 툴이지 "안 받았나" 판정이 아니다 · 결정 ③). 읽기만 · 색인 entries(workspace_id, to_role, kind, status) 안 MAX(id).
import { sqlite } from '../db';

export const HANDOFF_SQL = {
  newestPerRole: "SELECT to_role AS role, MAX(id) AS id FROM entries WHERE workspace_id = ? AND kind = 'handoff' GROUP BY to_role",
  head: 'SELECT id, to_role AS role, from_agent_id AS fromAgent, status, created_at AS at FROM entries WHERE id = ?',
} as const;

export interface NewestHandoff {
  id: number;
  role: string;
  fromAgent: string | null;
  status: string | null;
  at: string | null;
}

/** 그 워크스페이스의 역할마다 가장 새 handoff 한 줄(역할 이름 순서는 SQL 그대로) */
export function newestHandoffs(ws: string): NewestHandoff[] {
  const newest = sqlite.prepare(HANDOFF_SQL.newestPerRole).all(ws) as Array<{ role: string; id: number }>;
  const head = sqlite.prepare(HANDOFF_SQL.head);
  const out: NewestHandoff[] = [];
  for (const n of newest) {
    const e = head.get(n.id) as NewestHandoff | undefined;
    if (e) out.push(e);
  }
  return out;
}

/** 안 받은 인계 = 가장 새 handoff 가 active(acked · superseded 면 받은 것) */
export const isUnreceived = (h: Pick<NewestHandoff, 'status'>): boolean => h.status === 'active';

/** 역할마다 안 받은 인계가 있나 — 그 워크스페이스에서 가장 새 handoff 가 active 인 역할들 */
export function unreceivedRoles(ws: string): Set<string> {
  return new Set(newestHandoffs(ws).filter(isUnreceived).map((h) => h.role));
}
