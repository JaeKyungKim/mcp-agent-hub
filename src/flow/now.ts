// 지금 기다리는 것 — Flow 탭 가운데 위(기획 #2196 §02 · D2 · 소유자 11-07 "추천대로"). 읽기만 · 본문 없음.
//
//   · 질문에 답 없음 — 최근 7일 질문 중 그 번호를 답 대상으로 단 메시지가 없는 것. **30분 거르기는 화면**이 한다(QUESTION_AFTER_MIN 을
//     응답에 싣는다) — 응답이 시계를 안 읽어야 변경 토큰을 건다(src/api/routes/flow.ts · 7일 경계는 시 단위로 내려 identity 에 싣는다).
//   · 안 받은 인계 — 역할(to_role)마다 가장 새 인계(handoff)가 active 인 것 · 7일 넘은 것은 접어 수만.
//   · 꺼진 에이전트에 쌓인 메시지 — offline 에이전트가 아직 안 읽은 것 중 최근 7일 메시지(다른 워크스페이스에서 온 DM · 허브 알림 포함).
//   · 결정 대기 리포트 — 상태가 결정 대기이고 그 상태가 지금 판에 살아 있는 것(새 판이 오면 풀린다 · src/reports/status-sql.ts 의 규칙).
//   머신 잠금은 여기 없다 — 화면이 GET /machines 를 15초마다(Machines 탭과 같다 · machine_* 는 감시 표가 아니다 · 판정은 서버 rules.ts).
import { sqlite } from '../db';
import { firstMessageIdAtOrAfter } from '../messaging/session-counts';
import { scopeMessages } from './scope';
import { titleHead } from './history';
import { isUnreceived, newestHandoffs } from '../entries/unreceived';

/** 질문을 몇 분 뒤부터 "답 없음"으로 보이나(D2 — 72시간 질문의 첫 답까지 중앙 16분 · 바로 띄우면 곧 답이 올 질문까지 뜬다) */
export const QUESTION_AFTER_MIN = 30;

// 인계 줄의 SQL 은 src/entries/unreceived.ts(HANDOFF_SQL · "안 받은 인계" 판정 하나 — /agents 배지와 같이 · 리포트 #2211 파일-3)
export const NOW_SQL = {
  awaiting:
    "SELECT st.name, st.set_at AS setAt, st.set_by AS setBy, st.decider, st.status_report_id AS atId, (SELECT MAX(r.id) FROM reports r WHERE r.workspace_id = st.workspace_id AND r.name = st.name) AS latestId FROM report_status st WHERE st.workspace_id = ? AND st.state = 'awaiting_decision'",
  reportTitle: 'SELECT title FROM reports WHERE id = ?',
} as const;

export interface NowQuestion {
  id: number;
  from: string | null;
  to: string[];
  at: string | null;
  /** 다른 워크스페이스에서 온 DM 이면 그 워크스페이스 */
  fromWorkspace: string | null;
  cross: boolean;
}
export interface NowHandoff {
  id: number;
  toRole: string;
  from: string | null;
  at: string | null;
}
export interface NowOffline {
  agentId: string;
  pending: number;
  lastSeen: string | null;
}
export interface NowReport {
  name: string;
  title: string | null;
  reportId: number;
  setAt: string;
  setBy: string;
  decider: string | null;
}
export interface NowView {
  workspace: string;
  /** 7일 경계(ISO+Z · 시 단위로 내린 지금 − 7일) */
  since: string;
  questionAfterMinutes: number;
  questions: NowQuestion[];
  handoffs: NowHandoff[];
  /** 7일 넘은 안 받은 인계 — 수만(D2) */
  handoffsFolded: number;
  offline: { agents: number; messages: number; top: NowOffline[] };
  reports: NowReport[];
}

/** sinceMs = 7일 경계(day.ts weekSince) — 부르는 쪽이 정해 변경 토큰 identity 에도 싣는다. */
export function nowView(ws: string, sinceMs: number): NowView {
  const since = new Date(sinceMs).toISOString();
  const lo = firstMessageIdAtOrAfter(sinceMs).id;
  const scope = lo === null ? null : scopeMessages(ws, lo, null);
  const msgs = scope?.messages ?? [];
  const refs = new Set<number>();
  for (const m of msgs) if (m.ref !== null) refs.add(m.ref);
  const questions: NowQuestion[] = msgs
    .filter((m) => !m.system && m.type === 'question' && !refs.has(m.id))
    .map((m) => ({ id: m.id, from: m.from, to: m.to.map((t) => t.agent), at: m.at, fromWorkspace: m.foreign ? m.ws : null, cross: m.cross }));

  // 꺼진 에이전트 — 그 기간 메시지 중 아직 안 읽은 것(받는 쪽 행의 status)
  const agents = scope?.agents ?? new Map();
  const pendingBy = new Map<string, number>();
  for (const m of msgs)
    for (const t of m.to) {
      const a = agents.get(t.agent);
      if (t.status === 'pending' && a && a.status === 'offline') pendingBy.set(t.agent, (pendingBy.get(t.agent) ?? 0) + 1);
    }
  const top = [...pendingBy]
    .map(([agentId, pending]) => ({ agentId, pending, lastSeen: agents.get(agentId)?.lastSeen ?? null }))
    .sort((a, b) => b.pending - a.pending || a.agentId.localeCompare(b.agentId));

  // 인계 — 역할마다 가장 새 것이 active(판정 = src/entries/unreceived.ts · /agents 배지와 같은 함수 · 리포트 #2211 파일-3)
  const handoffs: NowHandoff[] = [];
  let handoffsFolded = 0;
  for (const e of newestHandoffs(ws)) {
    if (!isUnreceived(e)) continue;
    const t = Date.parse(e.at ?? '');
    if (Number.isFinite(t) && t < sinceMs) handoffsFolded++;
    else handoffs.push({ id: e.id, toRole: e.role, from: e.fromAgent, at: e.at });
  }
  handoffs.sort((a, b) => a.id - b.id);

  // 결정 대기 — 상태가 지금 판에 살아 있는 것만(status_report_id >= 그 이름의 최신 id)
  const title = sqlite.prepare(NOW_SQL.reportTitle);
  const reports: NowReport[] = (
    sqlite.prepare(NOW_SQL.awaiting).all(ws) as Array<{
      name: string;
      setAt: string;
      setBy: string;
      decider: string | null;
      atId: number;
      latestId: number | null;
    }>
  )
    .filter((r) => r.latestId !== null && r.atId >= r.latestId)
    .map((r) => ({
      name: r.name,
      title: ((t) => (t === undefined ? null : titleHead(t)))((title.get(r.latestId) as { title: string } | undefined)?.title),
      reportId: r.latestId!,
      setAt: r.setAt,
      setBy: r.setBy,
      decider: r.decider,
    }))
    .sort((a, b) => a.setAt.localeCompare(b.setAt));

  return {
    workspace: ws,
    since,
    questionAfterMinutes: QUESTION_AFTER_MIN,
    questions,
    handoffs,
    handoffsFolded,
    offline: { agents: top.length, messages: top.reduce((s, x) => s + x.pending, 0), top },
    reports,
  };
}
