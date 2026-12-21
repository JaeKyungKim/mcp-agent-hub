// Kanban service — the one set of functions the MCP tools (src/tools/kanban.ts) and the dashboard REST
// (src/api/routes/kanban.ts) both call. Decisions come from ./rules.ts; this file reads and writes the DB.
//
// ⛔ Every write is one immediate transaction: the card row, its event row and (on reject) the hub notice to the holder
//    commit together — never "moved but not recorded" or "notice sent but rolled back".
// Output keys are camelCase here; the MCP side turns them into snake_case.
import { and, asc, eq, gt, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../db';
import { agents, hubBoots, kanbanCardEvents, kanbanCards, workspaces } from '../db/schema';
import { inHubLang, tr } from '../i18n';
import { deliverSystem, KANBAN_SENDER } from '../messaging/system';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { HOUR_MS } from '../util/time-units';
import { buildKanbanReport, type AgentLoad, type BoardFacts, type KanbanReportData } from './report';
import {
  LANES,
  LIMITS,
  NOTE_REQUIRED,
  checkChecklist,
  checkList,
  checkText,
  countLanes,
  dailyFlow,
  decideMove,
  holderAfter,
  isLane,
  progressOf,
  stallOf,
  wipOf,
  type Actor,
  type ChecklistItem,
  type FlowEvent,
  type Lane,
  type MoveAction,
  type Outage,
  type UserAction,
} from './rules';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CardRow = typeof kanbanCards.$inferSelect;

/** `status` = the HTTP status REST uses. MCP uses error · message · extra. */
export interface Refusal {
  ok: false;
  status: number;
  error: string;
  message: string;
  extra?: Record<string, unknown>;
}
const no = (status: number, error: string, message: string, extra?: Record<string, unknown>): Refusal => ({
  ok: false,
  status,
  error,
  message,
  ...(extra ? { extra } : {}),
});

const iso = (ms: number) => new Date(ms).toISOString();
/** agents.last_seen may be SQLite's `YYYY-MM-DD HH:MM:SS` (UTC, from the column default) or ISO. */
function msOf(s: string | null | undefined): number {
  if (!s) return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? `${s.replace(' ', 'T')}Z` : s);
}
const parseJson = <T>(s: string | null, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

// ─── Views ─────────────────────────────

export interface CardSummary {
  id: number;
  title: string;
  lane: Lane;
  origin: string;
  createdBy: string;
  holder: string | null;
  checklistDone: number;
  checklistTotal: number;
  laneAt: string;
  updatedAt: string;
  stalled: boolean;
  /** Hours of hub uptime since the holder last showed up — doing cards only */
  silentHours: number | null;
}

export interface CardView extends CardSummary {
  workspace: string;
  why: string;
  body: string | null;
  checklist: ChecklistItem[];
  summary: string | null;
  evidence: string[];
  links: string[];
  createdAt: string;
  touchedAt: string;
}

export interface CardEventView {
  at: string;
  actor: string;
  via: string;
  action: string;
  fromLane: string | null;
  toLane: string | null;
  note: string | null;
}

/** Hub outages from hub_boots (the old process's last alive mark → the next start). */
function outagesSince(tx: Tx | typeof db, since: number): Outage[] {
  const rows = tx
    .select({ startedAt: hubBoots.startedAt, prevAliveAt: hubBoots.prevAliveAt })
    .from(hubBoots)
    .where(and(isNotNull(hubBoots.prevAliveAt), gt(hubBoots.startedAt, Number.isFinite(since) ? iso(since) : '')))
    .all();
  return rows.map((r) => ({ downAt: msOf(r.prevAliveAt), upAt: msOf(r.startedAt) })).filter((o) => o.upAt > o.downAt);
}

function lastSeenOf(tx: Tx | typeof db, agentIds: string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!agentIds.length) return out;
  for (const id of new Set(agentIds)) {
    const r = tx.select({ lastSeen: agents.lastSeen }).from(agents).where(eq(agents.id, id)).get();
    if (r) out.set(id, msOf(r.lastSeen));
  }
  return out;
}

/** Stall marks for many cards at once — one outage read, one last-seen read per holder. */
function stallMarks(tx: Tx | typeof db, rows: CardRow[], now: number): Map<number, { stalled: boolean; silentMs: number }> {
  const doing = rows.filter((r) => r.lane === 'doing' && r.holder);
  const out = new Map<number, { stalled: boolean; silentMs: number }>();
  if (!doing.length) return out;
  const seen = lastSeenOf(tx, doing.map((r) => r.holder as string));
  const signals = doing.map((r) => Math.max(msOf(r.touchedAt), seen.get(r.holder as string) ?? -Infinity));
  const outages = outagesSince(tx, Math.min(...signals));
  doing.forEach((r, i) => out.set(r.id, stallOf({ lane: 'doing', holder: r.holder }, signals[i], now, outages)));
  return out;
}

function summaryOf(r: CardRow, mark: { stalled: boolean; silentMs: number } | undefined): CardSummary {
  const checklist = parseJson<ChecklistItem[]>(r.checklist, []);
  return {
    id: r.id,
    title: r.title,
    lane: r.lane as Lane,
    origin: r.origin,
    createdBy: r.createdBy,
    holder: r.holder,
    checklistDone: checklist.filter((c) => c.done).length,
    checklistTotal: checklist.length,
    laneAt: r.laneAt,
    updatedAt: r.updatedAt,
    stalled: mark?.stalled ?? false,
    silentHours: mark ? Math.floor((mark.silentMs / HOUR_MS) * 10) / 10 : null,
  };
}

function viewOf(r: CardRow, mark: { stalled: boolean; silentMs: number } | undefined): CardView {
  return {
    ...summaryOf(r, mark),
    workspace: r.workspaceId,
    why: r.why,
    body: r.body,
    checklist: parseJson<ChecklistItem[]>(r.checklist, []),
    summary: r.summary,
    evidence: parseJson<string[]>(r.evidence, []),
    links: parseJson<string[]>(r.links, []),
    createdAt: r.createdAt,
    touchedAt: r.touchedAt,
  };
}

const workspaceExists = (tx: Tx | typeof db, ws: string) =>
  !!tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, ws)).get();

const noWorkspace = (ws: string) => no(404, 'workspace_not_found', tr`워크스페이스 ${ws} 가 없습니다.`);
const noCard = (ws: string, id: number) =>
  no(404, 'card_not_found', tr`워크스페이스 ${ws} 에 카드 #${id} 가 없습니다.`, { cardId: id });

// ─── Reads ─────────────────────────────

export interface BoardOptions {
  lane?: string;
  holder?: string;
  /** Most cards to return (default 200, at most 500). Counts, progress and WIP always cover the whole board. */
  limit?: number;
}

export interface BoardView {
  workspace: string;
  at: string;
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  wip: ReturnType<typeof wipOf>;
  stalledCount: number;
  cards: CardSummary[];
  truncated: boolean;
}

/** Every card of one workspace with its stall mark and the whole-board numbers — the one place the board, its
 *  report and the tools' summaries count from (one service function per job · AGENTS.md). Oldest in each lane first. */
function loadBoard(ws: string, now: number) {
  const rows = db
    .select()
    .from(kanbanCards)
    .where(eq(kanbanCards.workspaceId, ws))
    .orderBy(asc(kanbanCards.laneAt), asc(kanbanCards.id))
    .all();
  const marks = stallMarks(db, rows, now);
  const states = rows.map((r) => ({ lane: r.lane as Lane, holder: r.holder }));
  const counts = countLanes(states);
  return {
    rows,
    marks,
    counts,
    progress: progressOf(counts),
    wip: wipOf(states),
    stalledCount: [...marks.values()].filter((m) => m.stalled).length,
  };
}

/** The board of one workspace — lanes in order, oldest in each lane first (the longest wait on top). */
export function boardOf(ws: string, opts: BoardOptions = {}, now = Date.now()): BoardView | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  if (opts.lane !== undefined && !isLane(opts.lane))
    return no(400, 'invalid_lane', tr`lane 은 ${LANES.join(' · ')} 중 하나입니다.`);
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit) || 200), 1), 500);
  const b = loadBoard(ws, now);
  const picked = b.rows
    .filter((r) => (opts.lane ? r.lane === opts.lane : true) && (opts.holder ? r.holder === opts.holder : true))
    .sort((a, b) => LANES.indexOf(a.lane as Lane) - LANES.indexOf(b.lane as Lane));
  return {
    workspace: ws,
    at: iso(now),
    counts: b.counts,
    progress: b.progress,
    wip: b.wip,
    stalledCount: b.stalledCount,
    cards: picked.slice(0, limit).map((r) => summaryOf(r, b.marks.get(r.id))),
    truncated: picked.length > limit,
  };
}

const EVENT_CHUNK = 500;

/** The card moves of these cards, through the card index (the events table has no workspace index). */
function flowEventsOf(cardIds: number[]): FlowEvent[] {
  const out: FlowEvent[] = [];
  for (let i = 0; i < cardIds.length; i += EVENT_CHUNK) {
    const part = cardIds.slice(i, i + EVENT_CHUNK);
    for (const e of db
      .select({ cardId: kanbanCardEvents.cardId, at: kanbanCardEvents.at, from: kanbanCardEvents.fromLane, to: kanbanCardEvents.toLane })
      .from(kanbanCardEvents)
      .where(inArray(kanbanCardEvents.cardId, part))
      .all())
      out.push({ cardId: e.cardId, at: Date.parse(e.at), from: isLane(e.from) ? e.from : null, to: isLane(e.to) ? e.to : null });
  }
  return out;
}

export function boardFacts(ws: string, now = Date.now()): BoardFacts | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  const b = loadBoard(ws, now);
  const cards = b.rows.map((r) => summaryOf(r, b.marks.get(r.id)));
  const load = new Map<string, AgentLoad>();
  for (const c of cards) {
    if (!c.holder || (c.lane !== 'doing' && c.lane !== 'review' && c.lane !== 'done')) continue;
    const a = load.get(c.holder) ?? { agent: c.holder, doing: 0, review: 0, done: 0 };
    a[c.lane] += 1;
    load.set(c.holder, a);
  }
  const total = (a: AgentLoad) => a.doing + a.review + a.done;
  return {
    workspace: ws,
    at: iso(now),
    counts: b.counts,
    progress: b.progress,
    wip: b.wip,
    stalledCount: b.stalledCount,
    byAgent: [...load.values()].sort((x, y) => total(y) - total(x) || x.agent.localeCompare(y.agent)),
    doing: cards.filter((c) => c.lane === 'doing'),
    review: cards.filter((c) => c.lane === 'review'),
    stalled: cards.filter((c) => c.stalled).sort((x, y) => (y.silentHours ?? 0) - (x.silentHours ?? 0) || x.id - y.id),
    days: dailyFlow(flowEventsOf(b.rows.map((r) => r.id)), now),
  };
}

/** The kanban report (plan K1): built from the board each time it is read — never stored, so no report tool can
 *  reach it and it cannot be edited; the cards change only on the Kanban tab. */
export function kanbanReport(ws: string, now = Date.now()): ({ ok: true } & KanbanReportData) | Refusal {
  const f = boardFacts(ws, now);
  if ('ok' in f) return f;
  return { ok: true, ...buildKanbanReport(f, now) };
}

/** One card with its history (newest last, at most the last 100 moves). */
export function cardDetail(
  ws: string,
  id: number,
  now = Date.now(),
): { ok: true; card: CardView; events: CardEventView[]; eventsTruncated: boolean } | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  const r = db.select().from(kanbanCards).where(and(eq(kanbanCards.workspaceId, ws), eq(kanbanCards.id, id))).get();
  if (!r) return noCard(ws, id);
  const events = db
    .select()
    .from(kanbanCardEvents)
    .where(eq(kanbanCardEvents.cardId, id))
    .orderBy(asc(kanbanCardEvents.id))
    .all();
  const last = events.slice(-100);
  return {
    ok: true,
    card: viewOf(r, stallMarks(db, [r], now).get(r.id)),
    events: last.map((e) => ({
      at: e.at,
      actor: e.actor,
      via: e.via,
      action: e.action,
      fromLane: e.fromLane,
      toLane: e.toLane,
      note: e.note,
    })),
    eventsTruncated: events.length > last.length,
  };
}

// ─── Writes ─────────────────────────────

type Via = 'mcp' | 'dashboard';

function addEvent(
  tx: Tx,
  e: { cardId: number; ws: string; at: string; actor: Actor; via: Via; action: string; from: Lane | null; to: Lane | null; note?: string | null; who?: string | null },
): void {
  tx.insert(kanbanCardEvents)
    .values({
      cardId: e.cardId,
      workspaceId: e.ws,
      at: e.at,
      actor: e.actor.id,
      via: e.via,
      action: e.action,
      fromLane: e.from,
      toLane: e.to,
      note: e.note ?? null,
      who: e.who ?? null,
    })
    .run();
}

export interface CreateInput {
  ws: string;
  actor: Actor;
  via: Via;
  title: unknown;
  why: unknown;
  body?: unknown;
  checklist?: unknown;
  who?: string;
}

/** A new card in todo — raised by an agent (MCP) or an instruction card from a person (dashboard). */
export function createCard(input: CreateInput, now = Date.now()): { ok: true; card: CardView } | Refusal {
  const title = checkText('title', input.title, LIMITS.title, true);
  if (!title.ok) return title;
  const why = checkText('why', input.why, LIMITS.why, true);
  if (!why.ok) return why;
  const body = checkText('body', input.body, LIMITS.body, false);
  if (!body.ok) return body;
  const checklist = checkChecklist(input.checklist);
  if (!checklist.ok) return checklist;
  const at = iso(now);
  return db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const row = tx
        .insert(kanbanCards)
        .values({
          workspaceId: input.ws,
          title: title.value as string,
          why: why.value as string,
          body: body.value,
          lane: 'todo',
          origin: input.actor.kind === 'user' ? 'user' : 'agent',
          createdBy: input.actor.id,
          holder: null,
          checklist: JSON.stringify(checklist.value),
          createdAt: at,
          updatedAt: at,
          laneAt: at,
          touchedAt: at,
        })
        .returning()
        .get();
      addEvent(tx, { cardId: row.id, ws: input.ws, at, actor: input.actor, via: input.via, action: 'create', from: null, to: 'todo', who: input.who });
      return { ok: true as const, card: viewOf(row, undefined) };
    },
    { behavior: 'immediate' },
  );
}

export interface MoveInput {
  ws: string;
  cardId: number;
  actor: Actor;
  via: Via;
  note?: unknown;
  who?: string;
  /** update: replace the checklist and/or body */
  checklist?: unknown;
  body?: unknown;
  /** submit */
  summary?: unknown;
  evidence?: unknown;
  links?: unknown;
}

/** Every move goes through here: load → decide (rules) → write the card and one event → notify on reject. */
export function moveCard(action: MoveAction, input: MoveInput, now = Date.now()): { ok: true; card: CardView } | Refusal {
  const note = checkText('note', input.note, LIMITS.note, NOTE_REQUIRED.has(action));
  if (!note.ok) return note.error === 'field_required' ? no(400, 'note_required', noteRequiredText(action)) : note;
  const patch: Partial<typeof kanbanCards.$inferInsert> = {};
  if (action === 'update') {
    if (input.checklist === undefined && input.body === undefined)
      return no(400, 'nothing_to_update', tr`checklist 나 body 중 하나는 있어야 합니다.`);
    if (input.checklist !== undefined) {
      const c = checkChecklist(input.checklist);
      if (!c.ok) return c;
      patch.checklist = JSON.stringify(c.value);
    }
    if (input.body !== undefined) {
      const b = checkText('body', input.body, LIMITS.body, false);
      if (!b.ok) return b;
      patch.body = b.value;
    }
  }
  if (action === 'submit') {
    const s = checkText('summary', input.summary, LIMITS.summary, true);
    if (!s.ok) return s;
    const ev = checkList('evidence', input.evidence);
    if (!ev.ok) return ev;
    const ln = checkList('links', input.links);
    if (!ln.ok) return ln;
    patch.summary = s.value;
    patch.evidence = JSON.stringify(ev.value);
    patch.links = JSON.stringify(ln.value);
  }
  const at = iso(now);
  const out = db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const r = tx
        .select()
        .from(kanbanCards)
        .where(and(eq(kanbanCards.workspaceId, input.ws), eq(kanbanCards.id, input.cardId)))
        .get();
      if (!r) return noCard(input.ws, input.cardId);
      const state = { lane: r.lane as Lane, holder: r.holder };
      const mark = action === 'unstall' ? stallMarks(tx, [r], now).get(r.id) : undefined;
      const v = decideMove(action, input.actor, state, mark?.stalled ?? false);
      if (!v.ok) return { ...v, extra: { cardId: r.id, lane: r.lane, holder: r.holder } } satisfies Refusal;
      const agentWork = input.actor.kind === 'agent';
      const row = tx
        .update(kanbanCards)
        .set({
          ...patch,
          lane: v.to,
          holder: holderAfter(action, input.actor, state),
          updatedAt: at,
          ...(v.to !== r.lane ? { laneAt: at } : {}),
          ...(agentWork ? { touchedAt: at } : {}),
        })
        .where(and(eq(kanbanCards.id, r.id), eq(kanbanCards.lane, r.lane)))
        .returning()
        .get();
      if (!row) return no(409, 'card_changed', tr`카드 #${r.id} 가 방금 바뀌었습니다 — 다시 읽고 하세요.`, { cardId: r.id });
      addEvent(tx, {
        cardId: r.id,
        ws: input.ws,
        at,
        actor: input.actor,
        via: input.via,
        action,
        from: r.lane as Lane,
        to: v.to,
        note: note.value,
        who: input.who,
      });
      if (action === 'reject' && r.holder) {
        const n = inHubLang(() => rejectNotice(r, note.value as string));
        const noticeId = deliverSystem(tx, { sender: KANBAN_SENDER, to: r.holder, title: n.title, body: n.body, todo: n.todo }, at);
        log(EV.kanban.rejectNotice, { ws: input.ws, card: r.id, to: r.holder, sent: noticeId !== null });
      }
      return { ok: true as const, card: viewOf(row, undefined) };
    },
    { behavior: 'immediate' },
  );
  if (out.ok && input.actor.kind === 'user')
    log(EV.kanban.decided, { ws: input.ws, card: input.cardId, action, to: out.card.lane, who: input.who ?? '-' });
  return out;
}

/** The notice the holder gets when a person rejects its card (plan Q2: back to doing, to the same agent). */
function rejectNotice(r: CardRow, comment: string): { title: string; body: string; todo: string } {
  return {
    title: tr`카드 #${r.id} 반려 — ${r.title}`,
    body: tr`사람이 결정 대기에서 반려했습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: ${comment}`,
    todo: tr`코멘트대로 고친 뒤 submit_kanban_card 로 다시 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).`,
  };
}

function noteRequiredText(action: MoveAction): string {
  if (action === 'reject') return tr`반려에는 코멘트(note)가 필요합니다 — 맡은 에이전트가 무엇을 고칠지 읽습니다.`;
  if (action === 'drop') return tr`폐기에는 까닭(note)이 필요합니다 — 기록에 남습니다.`;
  return tr`다시 열기에는 까닭(note)이 필요합니다 — 기록에 남습니다.`;
}

/** A person's decision on a card in review (approve · reject) or any open card (drop). */
export const decideCard = (
  verdict: Extract<UserAction, 'approve' | 'reject' | 'drop'>,
  input: Omit<MoveInput, 'actor' | 'via'>,
  now = Date.now(),
) => moveCard(verdict, { ...input, actor: { kind: 'user', id: 'user' }, via: 'dashboard' }, now);
