// What waits for the user, in every workspace — the top of the Flow tab. Read only, no report bodies.
//
// "Waiting now" (now.ts) shows one workspace, so a decision asked for in another one stayed unseen until the user picked it.
// Today: reports whose status is "awaiting decision" with decider = user and still belongs to the newest version (a new version lapses
// it — the rule of src/reports/status-sql.ts). Open handoff items whose turn is the user's (src/entries/items.ts) are to join them here.
// Kanban cards submitted for review (lane = review) join them too. Stalled cards do not: a stall mark reads the clock, and this
// response has a change token (AGENTS.md) — they show on the Kanban tab.
import { sqlite } from '../db';
import { headText } from '../tools/response-budget';

export const WAITING_SQL = `SELECT st.workspace_id AS workspace, st.name, r.title, r.id AS reportId, st.set_at AS setAt, st.set_by AS setBy, st.reason
  FROM report_status st
  JOIN reports r ON r.id = (SELECT MAX(x.id) FROM reports x WHERE x.workspace_id = st.workspace_id AND x.name = st.name)
  WHERE st.state = 'awaiting_decision' AND st.decider = 'user' AND st.status_report_id >= r.id
  ORDER BY st.set_at, r.id`;

export interface WaitingReport {
  workspace: string;
  name: string;
  title: string;
  reportId: number;
  setAt: string;
  setBy: string;
  reason: string | null;
}
export const WAITING_CARDS_SQL = `SELECT workspace_id AS workspace, id AS cardId, title, holder, lane_at AS laneAt, drop_from AS dropFrom
  FROM kanban_cards
  WHERE lane = 'review'
  ORDER BY lane_at, id`;

export interface WaitingCard {
  workspace: string;
  cardId: number;
  title: string;
  holder: string | null;
  /** when it was submitted for review */
  laneAt: string;
  /** set = the card proposes a drop (the lane it came from) */
  dropFrom: string | null;
}
export interface UserWaiting {
  reports: WaitingReport[];
  cards: WaitingCard[];
}

/** Oldest first */
export function userWaiting(): UserWaiting {
  const rows = sqlite.prepare(WAITING_SQL).all() as WaitingReport[];
  const cards = sqlite.prepare(WAITING_CARDS_SQL).all() as WaitingCard[];
  return {
    reports: rows.map((r) => ({ ...r, title: headText(r.title) ?? r.name, reason: headText(r.reason) })),
    cards: cards.map((c) => ({ ...c, title: headText(c.title) ?? `#${c.cardId}` })),
  };
}
