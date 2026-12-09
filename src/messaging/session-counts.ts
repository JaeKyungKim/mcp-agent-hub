// 세션 요약의 수(⑧ · 설계 docs/DESIGN-anchor-requests-1019.md ⑧ · anchor #7610) — 에이전트의 **전체** 보낸 · 받은 · 미읽 수와
// 어떤 시각 뒤의 수. 읽기만 한다(쓰기 · 트랜잭션 없음).
//   · ⛔ messages 의 content 뒤 칸(created_at 등)을 줄마다 읽지 않는다(루트 규칙 — 넘침 페이지를 끝까지 따라간다).
//     수는 **덮는 색인만**으로 센다: 보낸 = idx_messages_from_agent_id(+ rowid) · 받은 · 미읽 = idx_message_targets_to_agent_status.
//   · "그 시각 뒤" = 그 시각 이후 첫 메시지 id(경계)를 **id 이분 탐색**으로 찾고(행 몇 개만 읽는다 · id 는 시각 순 —
//     10-19 라이브 7,677 건에서 어긋남 0) 보낸 쪽은 id ≥ 경계 · 받은 쪽은 message_id ≥ 경계(message_targets 행은 작다).
//   · 시각은 글자가 아니라 Date.parse 로 견준다 — 옛 행(id ≤ 757)은 밀리초 없는 꼴(…:55Z)이라 같은 초 안에서 글자 순서가 어긋난다.
import { sqlite } from '../db';

/** 쓰는 SQL — 시험이 실행 계획(덮는 색인 · messages 를 훑지 않음)을 이 글로 본다 */
export const SESSION_COUNT_SQL = {
  sent: 'SELECT COUNT(*) AS n FROM messages WHERE from_agent_id = ?',
  sentSince: 'SELECT COUNT(*) AS n FROM messages WHERE from_agent_id = ? AND id >= ?',
  received: 'SELECT COUNT(*) AS n FROM message_targets WHERE to_agent_id = ?',
  pending: "SELECT COUNT(*) AS n FROM message_targets WHERE to_agent_id = ? AND status = 'pending'",
  receivedSince: 'SELECT COUNT(*) AS n FROM message_targets WHERE to_agent_id = ? AND message_id >= ?',
  // 양끝도 rowid 탐색으로 — MIN(id), MAX(id) 를 한 문장에 쓰면 색인 전체를 훑는다(SCAN … COVERING INDEX · 10-19 실행 계획)
  probe: 'SELECT id, created_at AS at FROM messages WHERE id >= ? ORDER BY id LIMIT 1',
  probeDown: 'SELECT id, created_at AS at FROM messages WHERE id <= ? ORDER BY id DESC LIMIT 1',
} as const;

export interface SessionTotals {
  sent: number;
  received: number;
  pending: number;
}
export interface SinceTotals extends SessionTotals {
  /** 받은 since(ISO+Z 로 맞춘 것) */
  since: string;
  /** 그 시각 이후 첫 메시지 id — 없으면 null(그 뒤 메시지가 없다) */
  from_msg_id: number | null;
  sent_since: number;
  received_since: number;
}

/** since 글 → 시각. 못 읽으면 null */
export function parseSince(s: string): { iso: string; ms: number } | null {
  if (typeof s !== 'string' || !s.trim()) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? { iso: new Date(ms).toISOString(), ms } : null;
}

/**
 * 시각 sinceMs 이후(같거나 뒤) 첫 메시지 id — id 이분 탐색. 읽는 행 = probes(대략 2·log2(id 범위)).
 * id 사이에 빈 곳이 있어도 된다(그 자리의 "다음 있는 id" 를 읽는다).
 */
export function firstMessageIdAtOrAfter(sinceMs: number): { id: number | null; probes: number } {
  const stmt = sqlite.prepare(SESSION_COUNT_SQL.probe);
  let probes = 0;
  const firstFrom = (id: number) => {
    probes++;
    return stmt.get(id) as { id: number; at: string | null } | undefined;
  };
  const timeOf = (r: { at: string | null }) => (r.at ? Date.parse(r.at) : Number.NaN);
  probes++;
  const last = sqlite.prepare(SESSION_COUNT_SQL.probeDown).get(Number.MAX_SAFE_INTEGER) as { id: number; at: string | null } | undefined;
  if (!last || !(timeOf(last) >= sinceMs)) return { id: null, probes };
  const first = firstFrom(0)!;
  let ans = last.id;
  let lo = first.id;
  let hi = last.id;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const r = firstFrom(mid);
    if (!r || r.id > hi) {
      hi = mid - 1; // [mid, hi] 에 있는 id 가 없다
    } else if (timeOf(r) >= sinceMs) {
      ans = r.id;
      hi = mid - 1;
    } else {
      lo = r.id + 1;
    }
  }
  return { id: ans, probes };
}

const count = (sql: string, ...args: unknown[]) => (sqlite.prepare(sql).get(...args) as { n: number }).n;

/** 에이전트 하나의 전체 수 — since 를 주면 그 뒤 수도 */
export function sessionTotals(agentId: string): SessionTotals;
export function sessionTotals(agentId: string, since: { iso: string; ms: number }): SinceTotals;
export function sessionTotals(agentId: string, since?: { iso: string; ms: number }): SessionTotals | SinceTotals {
  const totals: SessionTotals = {
    sent: count(SESSION_COUNT_SQL.sent, agentId),
    received: count(SESSION_COUNT_SQL.received, agentId),
    pending: count(SESSION_COUNT_SQL.pending, agentId),
  };
  if (!since) return totals;
  const b = firstMessageIdAtOrAfter(since.ms);
  return {
    ...totals,
    since: since.iso,
    from_msg_id: b.id,
    sent_since: b.id == null ? 0 : count(SESSION_COUNT_SQL.sentSince, agentId, b.id),
    received_since: b.id == null ? 0 : count(SESSION_COUNT_SQL.receivedSince, agentId, b.id),
  };
}
