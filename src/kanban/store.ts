// Kanban service — the one set of functions the MCP tools (src/tools/kanban.ts) and the dashboard REST
// (src/api/routes/kanban.ts) both call. Decisions come from ./rules.ts; this file reads and writes the DB.
//
// ⛔ Every write is one immediate transaction: the card or board row, its event rows and (on reject) the hub notice to the
//    holder commit together — never "moved but not recorded" or "notice sent but rolled back".
// Boards (0051 · plan v4): a workspace has any number of boards and every card sits on one. A card list without a board covers
//    the whole workspace (the "Kanban" chip on the Reports tab counts it); the kanban report is always about one board.
// Output keys are camelCase here; the MCP side turns them into snake_case.
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { db } from '../db';
import {
  agents,
  hubBoots,
  kanbanBoardEvents,
  kanbanBoardMembers,
  kanbanBoards,
  kanbanCardEvents,
  kanbanCards,
  reportImages,
  workspaces,
} from '../db/schema';
import { inHubLang, tr } from '../i18n';
import { deliverSystem, KANBAN_SENDER } from '../messaging/system';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { HOUR_MS } from '../util/time-units';
import { buildKanbanReport, type AgentLoad, type BoardFacts, type KanbanReportData } from './report';
import {
  BOARD_LIMITS,
  LANES,
  LIMITS,
  boardWip,
  checkChecklist,
  NO_IMAGES,
  checkImages,
  checkList,
  checkText,
  countLanes,
  dailyFlow,
  decideBoard,
  decideCardOnBoard,
  decideMove,
  decideTransfer,
  dropFromAfter,
  eventsOnBoard,
  holderAfter,
  isDropProposal,
  isLane,
  joinsWith,
  needsNote,
  planImages,
  planMembers,
  progressOf,
  stallOf,
  TRANSFER_MAX,
  type WipWarnings,
  type Actor,
  type BoardFlowEvent,
  type BoardState,
  type CardImage,
  type CardImageRef,
  type CardState,
  type ChecklistItem,
  type FlowEvent,
  type Lane,
  type MoveAction,
  type Outage,
  type UserAction,
} from './rules';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CardRow = typeof kanbanCards.$inferSelect;
type BoardRow = typeof kanbanBoards.$inferSelect;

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
  /** null only for a card written before boards existed and not moved by 0051 */
  boardId: number | null;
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
  /** A card in review that proposes a drop: the lane it came from (todo · doing); null = it asks to accept its work */
  dropFrom: Lane | null;
  /** In the order they were added */
  images: CardImageRef[];
}

/** An image as the card itself lists it — `path` is where the hub's REST serves it */
export type CardImageView = CardImage & { path: string };

export interface CardView extends CardSummary {
  workspace: string;
  why: string;
  body: string | null;
  checklist: ChecklistItem[];
  summary: string | null;
  evidence: string[];
  links: string[];
  images: CardImageView[];
  createdAt: string;
  touchedAt: string;
}

/** A board as a line of the card's history names it */
export interface BoardRef {
  id: number;
  name: string;
  isDefault: boolean;
}

export interface CardEventView {
  at: string;
  actor: string;
  via: string;
  action: string;
  fromLane: string | null;
  toLane: string | null;
  note: string | null;
  /** only on a transfer: the boards the card went between */
  fromBoard?: BoardRef | null;
  toBoard?: BoardRef | null;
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
function stallMarks(
  tx: Tx | typeof db,
  rows: Pick<CardRow, 'id' | 'lane' | 'holder' | 'touchedAt'>[],
  now: number,
): Map<number, { stalled: boolean; silentMs: number }> {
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
    boardId: r.boardId,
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
    dropFrom: isLane(r.dropFrom) ? r.dropFrom : null,
    images: imagesOf(r).map(({ id, caption, width, height }) => ({ id, caption, width, height })),
  };
}

const imagesOf = (r: Pick<CardRow, 'images'>): CardImage[] => parseJson<CardImage[]>(r.images, []);
/** Where the hub's REST (port 4001) serves an image of a card — a signed-in device's token or a dashboard session reads it */
const imagePath = (r: Pick<CardRow, 'id' | 'workspaceId'>, id: string) =>
  `/workspaces/${encodeURIComponent(r.workspaceId)}/kanban/cards/${r.id}/images/${id}`;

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
    images: imagesOf(r).map((i) => ({ ...i, path: imagePath(r, i.id) })),
    createdAt: r.createdAt,
    touchedAt: r.touchedAt,
  };
}

const workspaceExists = (tx: Tx | typeof db, ws: string) =>
  !!tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, ws)).get();

const noWorkspace = (ws: string) => no(404, 'workspace_not_found', tr`워크스페이스 ${ws} 가 없습니다.`);
const noBoard = (ws: string, id: unknown) =>
  no(404, 'board_not_found', tr`워크스페이스 ${ws} 에 보드 ${String(id)} 가 없습니다(list_kanban_boards).`, { boardId: id });

export interface BoardInfo {
  id: number;
  workspace: string;
  name: string;
  purpose: string | null;
  /** agent ID, or 'user' for a board a person made */
  owner: string;
  /** the board 0051 made for the cards that existed before boards */
  isDefault: boolean;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** agent IDs, the owner agent included */
  participants: string[];
}

const CHUNK = 500;

/** Participants of these boards, sorted — one read per chunk of boards. */
function membersByBoard(tx: Tx | typeof db, boardIds: number[]): Map<number, string[]> {
  const out = new Map<number, string[]>(boardIds.map((id) => [id, []]));
  for (let i = 0; i < boardIds.length; i += CHUNK)
    for (const m of tx
      .select({ boardId: kanbanBoardMembers.boardId, agentId: kanbanBoardMembers.agentId })
      .from(kanbanBoardMembers)
      .where(inArray(kanbanBoardMembers.boardId, boardIds.slice(i, i + CHUNK)))
      .all())
      out.get(m.boardId)?.push(m.agentId);
  for (const list of out.values()) list.sort();
  return out;
}

function infoOf(r: BoardRow, participants: string[]): BoardInfo {
  return {
    id: r.id,
    workspace: r.workspaceId,
    name: r.name,
    purpose: r.purpose,
    owner: r.owner,
    isDefault: r.isDefault === 1,
    archived: r.archivedAt !== null,
    archivedAt: r.archivedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    participants,
  };
}

const stateOfBoard = (r: BoardRow, participants: string[]): BoardState => ({
  owner: r.owner,
  archived: r.archivedAt !== null,
  participants: new Set(participants),
});
const stateOfCard = (r: CardRow): CardState => ({
  lane: r.lane as Lane,
  holder: r.holder,
  dropFrom: isLane(r.dropFrom) ? r.dropFrom : null,
});

/** A board id from a tool or route argument: absent → undefined · a positive integer → it · anything else → null. */
function boardArg(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const boardRowOf = (tx: Tx | typeof db, ws: string, id: number): BoardRow | undefined =>
  tx.select().from(kanbanBoards).where(and(eq(kanbanBoards.workspaceId, ws), eq(kanbanBoards.id, id))).get();

/** The board an argument names — it must be a board of this workspace. */
function boardFromArg(tx: Tx | typeof db, ws: string, v: unknown): BoardRow | Refusal {
  const id = boardArg(v);
  if (id === undefined) return no(400, 'board_required', tr`board_id 가 필요합니다(list_kanban_boards).`);
  if (id === null) return noBoard(ws, v);
  return boardRowOf(tx, ws, id) ?? noBoard(ws, id);
}

/**
 * The board a new card goes to: the one named, or — when none is named — the only open board of the workspace. With several
 * open boards an agent must name one; a person's card from a screen that does not know boards yet goes to the default board.
 */
function boardForNewCard(tx: Tx, ws: string, given: unknown, actor: Actor): BoardRow | Refusal {
  if (boardArg(given) !== undefined) return boardFromArg(tx, ws, given);
  const open = tx
    .select()
    .from(kanbanBoards)
    .where(and(eq(kanbanBoards.workspaceId, ws), isNull(kanbanBoards.archivedAt)))
    .orderBy(asc(kanbanBoards.id))
    .all();
  if (open.length === 1) return open[0];
  if (open.length === 0)
    return no(409, 'no_board', tr`워크스페이스 ${ws} 에 열린 보드가 없습니다 — create_kanban_board 로 먼저 만드세요.`);
  const fallback = actor.kind === 'user' ? open.find((b) => b.isDefault === 1) : undefined;
  if (fallback) return fallback;
  return no(
    400,
    'board_required',
    tr`워크스페이스 ${ws} 에 열린 보드가 ${open.length}개 있습니다 — board_id 로 하나를 고르세요(list_kanban_boards).`,
    { boards: open.slice(0, 50).map((b) => ({ id: b.id, name: b.name })) },
  );
}
const noCard = (ws: string, id: number) =>
  no(404, 'card_not_found', tr`워크스페이스 ${ws} 에 카드 #${id} 가 없습니다.`, { cardId: id });

// ─── Reads ─────────────────────────────

export interface BoardOptions {
  /** one board of the workspace (its id); absent = every board of the workspace */
  board?: unknown;
  lane?: string;
  holder?: string;
  /** Most cards to return (default 200, at most 500). Counts, progress and WIP always cover the whole board. */
  limit?: number;
}

export interface BoardView {
  workspace: string;
  /** the board read, or null when the whole workspace was read */
  board: BoardInfo | null;
  at: string;
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  wip: WipWarnings;
  stalledCount: number;
  cards: CardSummary[];
  truncated: boolean;
}

/** The cards of one workspace — or of one of its boards — with their stall marks and the numbers of that scope: the one
 *  place the board, its report and the tools' summaries count from (one service function per job · AGENTS.md). Oldest in
 *  each lane first. WIP doing counts across every board of the workspace (rules boardWip). */
function loadBoard(ws: string, now: number, boardId?: number) {
  const all = db
    .select()
    .from(kanbanCards)
    .where(eq(kanbanCards.workspaceId, ws))
    .orderBy(asc(kanbanCards.laneAt), asc(kanbanCards.id))
    .all();
  const rows = boardId === undefined ? all : all.filter((r) => r.boardId === boardId);
  const marks = stallMarks(db, rows, now);
  const states = rows.map(stateOfCard);
  const counts = countLanes(states);
  return {
    rows,
    marks,
    counts,
    progress: progressOf(counts),
    wip: boardWip(boardId === undefined ? states : all.map(stateOfCard), states),
    stalledCount: [...marks.values()].filter((m) => m.stalled).length,
  };
}

/** One board — or every board of the workspace — lanes in order, oldest in each lane first (the longest wait on top). */
export function boardOf(ws: string, opts: BoardOptions = {}, now = Date.now()): BoardView | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  if (opts.lane !== undefined && !isLane(opts.lane))
    return no(400, 'invalid_lane', tr`lane 은 ${LANES.join(' · ')} 중 하나입니다.`);
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit) || 200), 1), 500);
  let board: BoardInfo | null = null;
  if (boardArg(opts.board) !== undefined) {
    const row = boardFromArg(db, ws, opts.board);
    if ('ok' in row) return row;
    board = infoOf(row, membersByBoard(db, [row.id]).get(row.id) ?? []);
  }
  const b = loadBoard(ws, now, board?.id);
  const picked = b.rows
    .filter((r) => (opts.lane ? r.lane === opts.lane : true) && (opts.holder ? r.holder === opts.holder : true))
    .sort((a, b) => LANES.indexOf(a.lane as Lane) - LANES.indexOf(b.lane as Lane));
  return {
    workspace: ws,
    board,
    at: iso(now),
    counts: b.counts,
    progress: b.progress,
    wip: b.wip,
    stalledCount: b.stalledCount,
    cards: picked.slice(0, limit).map((r) => summaryOf(r, b.marks.get(r.id))),
    truncated: picked.length > limit,
  };
}

/** What happened on a board: the moves of the cards on it and of those that left it, while they were there (rules eventsOnBoard).
 *  Read through the card index — the events table has no workspace index. */
function flowEventsOf(boardId: number, cardIds: number[]): FlowEvent[] {
  const left = db.selectDistinct({ id: kanbanCardEvents.cardId }).from(kanbanCardEvents).where(eq(kanbanCardEvents.fromBoard, boardId)).all();
  const ids = [...new Set([...cardIds, ...left.map((r) => r.id)])];
  const all: BoardFlowEvent[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    for (const e of db
      .select({
        cardId: kanbanCardEvents.cardId,
        at: kanbanCardEvents.at,
        from: kanbanCardEvents.fromLane,
        to: kanbanCardEvents.toLane,
        fromBoard: kanbanCardEvents.fromBoard,
        toBoard: kanbanCardEvents.toBoard,
      })
      .from(kanbanCardEvents)
      .where(inArray(kanbanCardEvents.cardId, part))
      .orderBy(asc(kanbanCardEvents.id)) // one call may leave two rows with the same time (images, then the move)
      .all())
      all.push({ ...e, at: Date.parse(e.at), from: isLane(e.from) ? e.from : null, to: isLane(e.to) ? e.to : null });
  }
  return eventsOnBoard(all, boardId);
}

/** The numbers and cards one board's report draws (archived boards too — they stay readable). */
export function boardFacts(ws: string, board: unknown, now = Date.now()): BoardFacts | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  const row = boardFromArg(db, ws, board);
  if ('ok' in row) return row;
  const b = loadBoard(ws, now, row.id);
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
    board: { id: row.id, name: row.name, isDefault: row.isDefault === 1, archived: row.archivedAt !== null },
    at: iso(now),
    counts: b.counts,
    progress: b.progress,
    wip: b.wip,
    stalledCount: b.stalledCount,
    byAgent: [...load.values()].sort((x, y) => total(y) - total(x) || x.agent.localeCompare(y.agent)),
    doing: cards.filter((c) => c.lane === 'doing'),
    review: cards.filter((c) => c.lane === 'review'),
    stalled: cards.filter((c) => c.stalled).sort((x, y) => (y.silentHours ?? 0) - (x.silentHours ?? 0) || x.id - y.id),
    days: dailyFlow(flowEventsOf(row.id, b.rows.map((r) => r.id)), now),
  };
}

/** The kanban report of one board (plan K1 · M6): built from the board each time it is read — never stored, so no report
 *  tool can reach it and it cannot be edited; the cards change only on the Kanban tab. */
export function kanbanReport(ws: string, board: unknown, now = Date.now()): ({ ok: true } & KanbanReportData) | Refusal {
  const f = boardFacts(ws, board, now);
  if ('ok' in f) return f;
  return { ok: true, ...buildKanbanReport(f, now) };
}

/** Boards as the history names them — with the name they have now (a board is never deleted). */
function boardRefs(ids: (number | null)[]): Map<number, BoardRef> {
  const want = [...new Set(ids.filter((i): i is number => i !== null))];
  if (!want.length) return new Map();
  const rows = db.select({ id: kanbanBoards.id, name: kanbanBoards.name, isDefault: kanbanBoards.isDefault }).from(kanbanBoards).where(inArray(kanbanBoards.id, want)).all();
  return new Map(rows.map((r) => [r.id, { ...r, isDefault: r.isDefault === 1 }]));
}

/** One card with its history (newest last, at most the last 100 moves). */
export function cardDetail(
  ws: string,
  id: number,
  now = Date.now(),
): { ok: true; card: CardView; board: BoardInfo | null; events: CardEventView[]; eventsTruncated: boolean } | Refusal {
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
  const brow = r.boardId !== null ? boardRowOf(db, ws, r.boardId) : undefined;
  const refs = boardRefs(last.flatMap((e) => [e.fromBoard, e.toBoard]));
  return {
    ok: true,
    card: viewOf(r, stallMarks(db, [r], now).get(r.id)),
    board: brow ? infoOf(brow, membersByBoard(db, [brow.id]).get(brow.id) ?? []) : null,
    events: last.map((e) => ({
      at: e.at,
      actor: e.actor,
      via: e.via,
      action: e.action,
      fromLane: e.fromLane,
      toLane: e.toLane,
      note: e.note,
      ...(e.toBoard !== null ? { fromBoard: refs.get(e.fromBoard ?? 0) ?? null, toBoard: refs.get(e.toBoard) ?? null } : {}),
    })),
    eventsTruncated: events.length > last.length,
  };
}

/** Where a card is — found by its number alone. Card numbers are hub-wide (one table), so a number names one card. */
export interface CardPlace {
  workspace: string;
  card: CardSummary;
  board: BoardInfo | null;
}

/** The card with this number, in whichever workspace it is — for a person (dashboard REST) only: agents read their own workspace. */
export function findCard(id: number, now = Date.now()): ({ ok: true } & CardPlace) | Refusal {
  const r = db.select().from(kanbanCards).where(eq(kanbanCards.id, id)).get();
  if (!r) return no(404, 'card_not_found', tr`카드 #${id} 가 없습니다.`, { cardId: id });
  const brow = r.boardId !== null ? boardRowOf(db, r.workspaceId, r.boardId) : undefined;
  return {
    ok: true,
    workspace: r.workspaceId,
    card: summaryOf(r, stallMarks(db, [r], now).get(r.id)),
    board: brow ? infoOf(brow, membersByBoard(db, [brow.id]).get(brow.id) ?? []) : null,
  };
}

// ─── Writes ─────────────────────────────

type Via = 'mcp' | 'dashboard';

function addEvent(
  tx: Tx,
  e: {
    cardId: number;
    ws: string;
    at: string;
    actor: Actor;
    via: Via;
    action: string;
    from: Lane | null;
    to: Lane | null;
    note?: string | null;
    who?: string | null;
    /** a transfer only */
    boards?: { from: number | null; to: number };
  },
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
      fromBoard: e.boards?.from ?? null,
      toBoard: e.boards?.to ?? null,
    })
    .run();
}

/**
 * What a call changes on a card's images: the rules (planImages), then every added image must be in the hub's image store.
 * `json` is absent when nothing changes. The caller writes the card and the event rows (imageEvents) in the same transaction.
 */
function changeImages(
  tx: Tx | typeof db,
  current: CardImage[],
  input: { add?: unknown; remove?: unknown; actor: Actor; at: string },
): { ok: true; json?: string; added: CardImage[]; removed: CardImage[] } | Refusal {
  const add = checkImages(input.add);
  if (!add.ok) return add;
  const remove = checkList('remove_images', input.remove);
  if (!remove.ok) return remove;
  const plan = planImages(current, add.value, remove.value, input.actor);
  if (!plan.ok) return plan;
  const added: CardImage[] = [];
  for (const a of plan.add) {
    const row = tx
      .select({ width: reportImages.width, height: reportImages.height, mime: reportImages.mime })
      .from(reportImages)
      .where(eq(reportImages.id, a.id))
      .get();
    if (!row) return no(404, 'image_not_found', tr`허브에 없는 이미지입니다: ${a.id} — 먼저 REST POST /images 로 올리고 받은 image_id 를 적으세요.`, { imageId: a.id });
    added.push({ id: a.id, caption: a.caption, by: input.actor.id, at: input.at, ...row });
  }
  if (!added.length && !plan.removed.length) return { ok: true, added, removed: [] };
  return { ok: true, json: JSON.stringify([...plan.keep, ...added]), added, removed: plan.removed };
}

/** One event row for the images added and one for those taken off — the note lists their captions. */
function imageEvents(tx: Tx, e: Omit<Parameters<typeof addEvent>[1], 'action' | 'note'>, c: { added: CardImage[]; removed: CardImage[] }): void {
  const captions = (l: CardImage[]) => l.map((i) => i.caption).filter(Boolean).join(' · ') || null;
  if (c.removed.length) addEvent(tx, { ...e, action: 'image_remove', note: captions(c.removed) });
  if (c.added.length) addEvent(tx, { ...e, action: 'image_add', note: captions(c.added) });
}

export interface CreateInput {
  ws: string;
  /** the board's id; absent = the only open board (see boardForNewCard) */
  board?: unknown;
  actor: Actor;
  via: Via;
  title: unknown;
  why: unknown;
  body?: unknown;
  checklist?: unknown;
  /** `{ image_id, caption? }` each — already in the hub's image store, or 'none' (the same as leaving it out) */
  images?: unknown;
  who?: string;
}

/** A new card in todo on a board — raised by a participant agent (MCP) or an instruction card from a person (dashboard). */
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
      const board = boardForNewCard(tx, input.ws, input.board, input.actor);
      if ('ok' in board) return board;
      const bv = decideCardOnBoard('create', input.actor, stateOfBoard(board, membersByBoard(tx, [board.id]).get(board.id) ?? []));
      if (!bv.ok) return { ...bv, extra: { boardId: board.id, owner: board.owner } } satisfies Refusal;
      const images = changeImages(tx, [], { add: input.images, actor: input.actor, at });
      if (!images.ok) return images;
      const row = tx
        .insert(kanbanCards)
        .values({
          workspaceId: input.ws,
          boardId: board.id,
          title: title.value as string,
          why: why.value as string,
          body: body.value,
          lane: 'todo',
          origin: input.actor.kind === 'user' ? 'user' : 'agent',
          createdBy: input.actor.id,
          holder: null,
          checklist: JSON.stringify(checklist.value),
          ...(images.json ? { images: images.json } : {}),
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
  /** submit · propose_drop (there: the reason to drop it) */
  summary?: unknown;
  evidence?: unknown;
  links?: unknown;
  /** update · submit · propose_drop: images to add — `{ image_id, caption? }` each, or 'none' */
  images?: unknown;
  /** update: ids of images to take off */
  removeImages?: unknown;
}

/** Every move goes through here: load → decide (rules) → write the card and one event → notify on reject. */
export function moveCard(action: MoveAction, input: MoveInput, now = Date.now()): { ok: true; card: CardView } | Refusal {
  const note = checkText('note', input.note, LIMITS.note, false);
  if (!note.ok) return note;
  const patch: Partial<typeof kanbanCards.$inferInsert> = {};
  if (action === 'update') {
    const noImages = input.images === undefined || input.images === NO_IMAGES;
    if (input.checklist === undefined && input.body === undefined && noImages && input.removeImages === undefined)
      return no(400, 'nothing_to_update', tr`checklist · body · images · remove_images 중 하나는 있어야 합니다.`);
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
  if (action === 'submit' || action === 'propose_drop') {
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
      const state = stateOfCard(r);
      if (note.value === null && needsNote(action, state)) return no(400, 'note_required', noteRequiredText(action));
      const brow = r.boardId !== null ? boardRowOf(tx, input.ws, r.boardId) : undefined;
      if (brow) {
        const bv = decideCardOnBoard(action, input.actor, stateOfBoard(brow, membersByBoard(tx, [brow.id]).get(brow.id) ?? []), state.lane);
        if (!bv.ok)
          return { ...bv, extra: { cardId: r.id, boardId: brow.id, owner: brow.owner, lane: r.lane, holder: r.holder } } satisfies Refusal;
      }
      const mark = action === 'unstall' ? stallMarks(tx, [r], now).get(r.id) : undefined;
      const v = decideMove(action, input.actor, state, mark?.stalled ?? false);
      if (!v.ok) return { ...v, extra: { cardId: r.id, lane: r.lane, holder: r.holder } } satisfies Refusal;
      const agentWork = input.actor.kind === 'agent';
      const images = changeImages(tx, imagesOf(r), { add: input.images, remove: input.removeImages, actor: input.actor, at });
      if (!images.ok) return images;
      const row = tx
        .update(kanbanCards)
        .set({
          ...patch,
          ...(images.json ? { images: images.json } : {}),
          lane: v.to,
          holder: holderAfter(action, input.actor, state),
          dropFrom: dropFromAfter(action, state),
          updatedAt: at,
          ...(v.to !== r.lane ? { laneAt: at } : {}),
          ...(agentWork ? { touchedAt: at } : {}),
        })
        .where(and(eq(kanbanCards.id, r.id), eq(kanbanCards.lane, r.lane)))
        .returning()
        .get();
      if (!row) return no(409, 'card_changed', tr`카드 #${r.id} 가 방금 바뀌었습니다 — 다시 읽고 하세요.`, { cardId: r.id });
      imageEvents(tx, { cardId: r.id, ws: input.ws, at, actor: input.actor, via: input.via, from: r.lane as Lane, to: r.lane as Lane, who: input.who }, images);
      addEvent(tx, {
        cardId: r.id,
        ws: input.ws,
        at,
        actor: input.actor,
        via: input.via,
        action,
        from: r.lane as Lane,
        to: v.to,
        // the reason of a drop proposal is kept in the history too: a later submit writes a new summary
        note: action === 'propose_drop' ? (patch.summary ?? null) : note.value,
        who: input.who,
      });
      if (action === 'reject' && r.holder) {
        const n = inHubLang(() => (isDropProposal(state) ? keepNotice(r, v.to, note.value as string) : rejectNotice(r, note.value as string)));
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

/**
 * A person adds an image to a card, or takes one off, on the dashboard — in any lane, not on an archived board. An agent does it
 * with its own moves (create · update · submit). `dry` only says whether one more image could be added, before the upload is processed.
 */
export function changeCardImages(
  input: { ws: string; cardId: number; who?: string; add?: unknown; remove?: unknown; dry?: boolean },
  now = Date.now(),
): { ok: true; card: CardView } | Refusal {
  const actor: Actor = { kind: 'user', id: 'user' };
  const at = iso(now);
  return db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const r = tx.select().from(kanbanCards).where(and(eq(kanbanCards.workspaceId, input.ws), eq(kanbanCards.id, input.cardId))).get();
      if (!r) return noCard(input.ws, input.cardId);
      const brow = r.boardId !== null ? boardRowOf(tx, input.ws, r.boardId) : undefined;
      if (brow) {
        const bv = decideCardOnBoard('images', actor, stateOfBoard(brow, []));
        if (!bv.ok) return { ...bv, extra: { cardId: r.id, boardId: brow.id } } satisfies Refusal;
      }
      const current = imagesOf(r);
      if (input.dry) {
        const room = planImages(current, [{ id: '' }], [], actor);
        return room.ok ? { ok: true as const, card: viewOf(r, undefined) } : room;
      }
      const c = changeImages(tx, current, { add: input.add, remove: input.remove, actor, at });
      if (!c.ok) return c;
      if (!c.json) return { ok: true as const, card: viewOf(r, undefined) };
      const row = tx.update(kanbanCards).set({ images: c.json, updatedAt: at }).where(eq(kanbanCards.id, r.id)).returning().get();
      imageEvents(tx, { cardId: r.id, ws: input.ws, at, actor, via: 'dashboard', from: r.lane as Lane, to: r.lane as Lane, who: input.who }, c);
      return { ok: true as const, card: viewOf(row, undefined) };
    },
    { behavior: 'immediate' },
  );
}

/** The bytes of an image that is on this card — null when the card is not in the workspace or the image is not on it. */
export function cardImageBytes(ws: string, cardId: number, imageId: string): { id: string; mime: string; bytes: Buffer } | null {
  const r = db
    .select({ images: kanbanCards.images })
    .from(kanbanCards)
    .where(and(eq(kanbanCards.workspaceId, ws), eq(kanbanCards.id, cardId)))
    .get();
  if (!r || !imagesOf(r).some((i) => i.id === imageId)) return null;
  const img = db.select().from(reportImages).where(eq(reportImages.id, imageId)).get();
  return img ? { id: img.id, mime: img.mime, bytes: img.bytes as Buffer } : null;
}

export interface TransferInput {
  ws: string;
  /** card numbers — 1 to TRANSFER_MAX */
  cards: unknown;
  /** the board they go to */
  board: unknown;
  actor: Actor;
  via: Via;
  /** why — an agent has to say it */
  note?: unknown;
  who?: string;
  /** only say what would happen (the window in which a person picks the board) */
  dry?: boolean;
}

export interface TransferResult {
  ok: true;
  /** the board the cards are on now */
  board: BoardInfo;
  moved: { id: number; title: string; lane: Lane; fromBoard: number | null }[];
  /** cards that were on the board already — left as they are */
  already: number[];
  /** agents that became participants with their card */
  joined: string[];
}

/** Card numbers from a tool or route argument — each once, in the order given. */
function cardIdsArg(v: unknown): { ok: true; value: number[] } | Refusal {
  const bad = !Array.isArray(v) || !v.length || v.some((x) => typeof x !== 'number' || !Number.isSafeInteger(x) || x <= 0);
  if (bad) return no(400, 'invalid_field', tr`옮길 카드의 번호를 배열로 적어야 합니다.`);
  const ids = [...new Set(v as number[])];
  if (ids.length > TRANSFER_MAX) return no(400, 'too_many_cards', tr`한 번에 ${TRANSFER_MAX}장까지 옮깁니다(${ids.length}장).`);
  return { ok: true, value: ids };
}

/**
 * Takes cards to another board of the workspace (0054): only the board changes — number, lane, holder, checklist and history stay. All
 * of them or none: one card that may not go keeps the others too, and the refusal names each. Cards already there are skipped, so the
 * same call again writes nothing.
 */
export function transferCards(input: TransferInput, now = Date.now()): TransferResult | Refusal {
  const ids = cardIdsArg(input.cards);
  if (!ids.ok) return ids;
  const note = checkText('note', input.note, LIMITS.note, input.actor.kind === 'agent');
  if (!note.ok) return note;
  const at = iso(now);
  const out = db.transaction(
    (tx): TransferResult | Refusal => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const target = boardFromArg(tx, input.ws, input.board);
      if ('ok' in target) return target;
      const rows = tx.select().from(kanbanCards).where(and(eq(kanbanCards.workspaceId, input.ws), inArray(kanbanCards.id, ids.value))).all();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const boardIds = [...new Set([target.id, ...rows.flatMap((r) => (r.boardId === null ? [] : [r.boardId]))])];
      const members = membersByBoard(tx, boardIds);
      const boards = new Map(tx.select().from(kanbanBoards).where(inArray(kanbanBoards.id, boardIds)).all().map((b) => [b.id, b]));
      const stateOf = (id: number) => stateOfBoard(boards.get(id) as BoardRow, members.get(id) ?? []);
      const to = stateOf(target.id);
      const refused: { cardId: number; error: string; message: string }[] = [];
      const already: number[] = [];
      const moving: CardRow[] = [];
      for (const id of ids.value) {
        const r = byId.get(id);
        if (!r) {
          refused.push({ cardId: id, error: 'card_not_found', message: noCard(input.ws, id).message });
          continue;
        }
        if (r.boardId === target.id) {
          already.push(id);
          continue;
        }
        const v = decideTransfer(input.actor, stateOfCard(r), r.boardId === null ? to : stateOf(r.boardId), to);
        if (v.ok) moving.push(r);
        else refused.push({ cardId: id, error: v.error, message: v.message });
      }
      if (refused.length)
        return no(
          409,
          'cards_not_moved',
          tr`옮길 수 없는 카드가 있어 아무것도 옮기지 않았습니다.` + refused.map((f) => `\n#${f.cardId} — ${f.message}`).join(''),
          { boardId: target.id, refused },
        );
      const joining = [...new Set(moving.flatMap((r) => joinsWith(stateOfCard(r), to) ?? []))];
      const gone = notInWorkspace(tx, input.ws, joining);
      const joined = joining.filter((a) => !gone.includes(a)).sort();
      const result = (b: BoardInfo): TransferResult => ({
        ok: true,
        board: b,
        moved: moving.map((r) => ({ id: r.id, title: r.title, lane: r.lane as Lane, fromBoard: r.boardId })),
        already,
        joined,
      });
      if (input.dry) return result(infoOf(target, members.get(target.id) ?? []));
      for (const agentId of joined) {
        tx.insert(kanbanBoardMembers).values({ boardId: target.id, agentId, addedBy: input.actor.id, addedAt: at }).run();
        addBoardEvent(tx, { boardId: target.id, ws: input.ws, at, actor: input.actor, via: input.via, action: 'add', agent: agentId, who: input.who });
      }
      if (joined.length) tx.update(kanbanBoards).set({ updatedAt: at }).where(eq(kanbanBoards.id, target.id)).run();
      for (const r of moving) {
        tx.update(kanbanCards)
          .set({ boardId: target.id, updatedAt: at, ...(input.actor.kind === 'agent' ? { touchedAt: at } : {}) })
          .where(eq(kanbanCards.id, r.id))
          .run();
        const lane = r.lane as Lane;
        addEvent(tx, { cardId: r.id, ws: input.ws, at, actor: input.actor, via: input.via, action: 'transfer', from: lane, to: lane, note: note.value, who: input.who, boards: { from: r.boardId, to: target.id } });
      }
      if (input.actor.kind === 'user') {
        const working = new Map<string, CardRow[]>();
        for (const r of moving) if (r.lane === 'doing' && r.holder) working.set(r.holder, [...(working.get(r.holder) ?? []), r]);
        for (const [holder, cards] of working) {
          const n = inHubLang(() => transferNotice(cards, target, note.value));
          deliverSystem(tx, { sender: KANBAN_SENDER, to: holder, title: n.title, body: n.body, todo: n.todo }, at);
        }
      }
      return result(infoOf(joined.length ? { ...target, updatedAt: at } : target, [...(members.get(target.id) ?? []), ...joined].sort()));
    },
    { behavior: 'immediate' },
  );
  if (out.ok && !input.dry && out.moved.length && input.actor.kind === 'user')
    log(EV.kanban.transferred, { ws: input.ws, cards: out.moved.map((m) => `#${m.id}`).join(' '), board: out.board.id, joined: out.joined.join(' ') || '-', who: input.who ?? '-' });
  return out;
}

/** Cards a notice lists by name; the rest are counted. */
const NOTICE_CARDS = 10;

/** The notice the holder gets when a person takes the cards it is working on to another board. */
function transferNotice(cards: CardRow[], to: BoardRow, why: string | null): { title: string; body: string; todo: string } {
  const name = to.isDefault === 1 && to.name === 'default' ? tr`기본 보드` : to.name;
  const list = cards.slice(0, NOTICE_CARDS).map((c) => `#${c.id} ${c.title}`).join('\n');
  const more = cards.length > NOTICE_CARDS ? `\n${tr`그 밖에 ${cards.length - NOTICE_CARDS}장`}` : '';
  return {
    title: tr`맡은 카드 ${cards.length}장을 사람이 다른 보드로 옮겼습니다 — ${name}`,
    body: `${list}${more}${why ? `\n${tr`까닭: ${why}`}` : ''}`,
    todo: tr`하던 대로 이어서 하기 — 카드 번호 · 칸 · 체크리스트 · 맡은 에이전트는 그대로이고 낼 때도 같은 번호를 씁니다.`,
  };
}

/** The notice the holder gets when a person rejects its card (plan Q2: back to doing, to the same agent). */
function rejectNotice(r: CardRow, comment: string): { title: string; body: string; todo: string } {
  return {
    title: tr`카드 #${r.id} 반려 — ${r.title}`,
    body: tr`사람이 결정 대기에서 반려했습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: ${comment}`,
    todo: tr`코멘트대로 고친 뒤 submit_kanban_card 로 다시 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).`,
  };
}

/** The notice the proposer of a drop gets when a person keeps the card: it goes back to the lane it came from. */
function keepNotice(r: CardRow, to: Lane, comment: string): { title: string; body: string; todo: string } {
  return {
    title: tr`카드 #${r.id} 계속하기 — ${r.title}`,
    body:
      to === 'todo'
        ? tr`사람이 폐기 제안을 받아들이지 않았습니다. 카드는 등록/대기로 돌아갔고 맡은 에이전트가 없습니다.\n코멘트: ${comment}`
        : tr`사람이 폐기 제안을 받아들이지 않았습니다. 카드는 다시 실행 중이고 지금도 맡은 에이전트입니다.\n코멘트: ${comment}`,
    todo:
      to === 'todo'
        ? tr`이 일을 하려면 claim_kanban_card 로 집기(get_kanban_card 로 기록 보기).`
        : tr`코멘트대로 이어서 한 뒤 submit_kanban_card 로 내거나, 못 하면 release_kanban_card 로 내려놓기(get_kanban_card 로 기록 보기).`,
  };
}

function noteRequiredText(action: MoveAction): string {
  if (action === 'reject') return tr`반려에는 코멘트(note)가 필요합니다 — 맡은 에이전트가 무엇을 고칠지 읽습니다.`;
  if (action === 'drop') return tr`폐기에는 까닭(note)이 필요합니다 — 기록에 남습니다.`;
  return tr`다시 열기에는 까닭(note)이 필요합니다 — 기록에 남습니다.`;
}

/** A person's decision on a card in review (approve · reject — a drop proposal: drop · reject) or any open card (drop). */
export const decideCard = (
  verdict: Extract<UserAction, 'approve' | 'reject' | 'drop'>,
  input: Omit<MoveInput, 'actor' | 'via'>,
  now = Date.now(),
) => moveCard(verdict, { ...input, actor: { kind: 'user', id: 'user' }, via: 'dashboard' }, now);

// ─── Boards (0051 · plan v4) ─────────────────────────────

export interface BoardListOptions {
  /** Archived boards too (default false — they are read only) */
  includeArchived?: boolean;
  /** Most boards to return (default 100, at most 500) */
  limit?: number;
}

export interface BoardSummary extends BoardInfo {
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  stalledCount: number;
}

export interface BoardList {
  workspace: string;
  at: string;
  boards: BoardSummary[];
  truncated: boolean;
  archivedCount: number;
}

/** The card columns a board list counts from (no bodies). */
const LIST_CARD_COLUMNS = {
  id: kanbanCards.id,
  boardId: kanbanCards.boardId,
  lane: kanbanCards.lane,
  holder: kanbanCards.holder,
  touchedAt: kanbanCards.touchedAt,
};
type ListCard = { id: number; boardId: number | null; lane: string; holder: string | null; touchedAt: string };

/**
 * Board rows with their numbers, in list order — boards with cards waiting for a person (review) or stalled first, archived
 * boards last (plan v4 · M5). One place for a workspace's list and the hub-wide one.
 */
function listBoards(rows: BoardRow[], cards: ListCard[], opts: BoardListOptions, now: number, maxLimit: number) {
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit) || 100), 1), maxLimit);
  const marks = stallMarks(db, cards, now);
  const members = membersByBoard(db, rows.map((r) => r.id));
  const byBoard = new Map<number, ListCard[]>();
  for (const c of cards) if (c.boardId !== null) byBoard.set(c.boardId, [...(byBoard.get(c.boardId) ?? []), c]);
  const all: BoardSummary[] = rows.map((r) => {
    const cs = byBoard.get(r.id) ?? [];
    const counts = countLanes(cs.map((c) => ({ lane: c.lane as Lane, holder: c.holder })));
    return {
      ...infoOf(r, members.get(r.id) ?? []),
      counts,
      progress: progressOf(counts),
      stalledCount: cs.filter((c) => marks.get(c.id)?.stalled).length,
    };
  });
  const waiting = (b: BoardSummary) => b.counts.review + b.stalledCount;
  all.sort(
    (a, b) => Number(a.archived) - Number(b.archived) || waiting(b) - waiting(a) || a.workspace.localeCompare(b.workspace) || a.id - b.id,
  );
  const shown = opts.includeArchived ? all : all.filter((b) => !b.archived);
  return {
    at: iso(now),
    boards: shown.slice(0, limit),
    truncated: shown.length > limit,
    archivedCount: all.filter((b) => b.archived).length,
  };
}

/** The boards of a workspace with their numbers (default 100, at most 500). */
export function boardsOf(ws: string, opts: BoardListOptions = {}, now = Date.now()): BoardList | Refusal {
  if (!workspaceExists(db, ws)) return noWorkspace(ws);
  const rows = db.select().from(kanbanBoards).where(eq(kanbanBoards.workspaceId, ws)).all();
  const cards = db.select(LIST_CARD_COLUMNS).from(kanbanCards).where(eq(kanbanCards.workspaceId, ws)).all();
  return { workspace: ws, ...listBoards(rows, cards, opts, now, 500) };
}

export interface HubBoardList {
  at: string;
  boards: BoardSummary[];
  truncated: boolean;
  archivedCount: number;
}

/**
 * The boards of every workspace (each names its workspace) — the dashboard's workspace picker counts boards and cards in
 * review per workspace from it, and the Kanban tab lists every board with it (default 500, at most 2000).
 */
export function hubBoards(opts: BoardListOptions = {}, now = Date.now()): HubBoardList {
  const rows = db.select().from(kanbanBoards).all();
  const cards = db.select(LIST_CARD_COLUMNS).from(kanbanCards).where(isNotNull(kanbanCards.boardId)).all();
  return listBoards(rows, cards, { ...opts, limit: opts.limit ?? 500 }, now, 2000);
}

function addBoardEvent(
  tx: Tx,
  e: { boardId: number; ws: string; at: string; actor: Actor; via: Via; action: string; agent?: string | null; note?: string | null; who?: string | null },
): void {
  tx.insert(kanbanBoardEvents)
    .values({
      boardId: e.boardId,
      workspaceId: e.ws,
      at: e.at,
      actor: e.actor.id,
      via: e.via,
      action: e.action,
      agent: e.agent ?? null,
      note: e.note ?? null,
      who: e.who ?? null,
    })
    .run();
}

const nameTaken = (tx: Tx, ws: string, name: string) =>
  !!tx.select({ id: kanbanBoards.id }).from(kanbanBoards).where(and(eq(kanbanBoards.workspaceId, ws), eq(kanbanBoards.name, name))).get();
const nameTakenRefusal = (ws: string, name: string) =>
  no(409, 'board_name_taken', tr`워크스페이스 ${ws} 에 이름이 ${name} 인 보드가 이미 있습니다(보관한 보드 포함).`);

/** The ids that are not live agents of this workspace — participants come from the same workspace only (plan v4 · M2). */
function notInWorkspace(tx: Tx, ws: string, ids: readonly string[]): string[] {
  if (!ids.length) return [];
  const found = new Set(
    tx
      .select({ id: agents.id })
      .from(agents)
      .where(and(eq(agents.workspaceId, ws), inArray(agents.id, [...ids]), or(isNull(agents.status), ne(agents.status, 'deleted'))))
      .all()
      .map((r) => r.id),
  );
  return ids.filter((i) => !found.has(i));
}
const outsidersRefusal = (ws: string, ids: string[]) =>
  no(400, 'agent_not_in_workspace', tr`워크스페이스 ${ws} 의 에이전트가 아닙니다: ${ids.join(', ')} — 참여자는 같은 워크스페이스의 에이전트만 넣습니다.`, { agents: ids });

export interface BoardCreateInput {
  ws: string;
  actor: Actor;
  via: Via;
  name: unknown;
  purpose?: unknown;
  /** agent IDs to add besides the creator */
  participants?: unknown;
  who?: string;
}

/** A new board — the creator owns it (an agent also takes part in it); more participants may come with it (plan v4 · M1 · M2). */
export function createBoard(input: BoardCreateInput, now = Date.now()): { ok: true; board: BoardInfo } | Refusal {
  const name = checkText('name', input.name, BOARD_LIMITS.name, true);
  if (!name.ok) return name;
  const purpose = checkText('purpose', input.purpose, BOARD_LIMITS.purpose, false);
  if (!purpose.ok) return purpose;
  const extra = checkList('participants', input.participants);
  if (!extra.ok) return extra;
  const at = iso(now);
  return db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      if (nameTaken(tx, input.ws, name.value as string)) return nameTakenRefusal(input.ws, name.value as string);
      const outsiders = notInWorkspace(tx, input.ws, extra.value);
      if (outsiders.length) return outsidersRefusal(input.ws, outsiders);
      const row = tx
        .insert(kanbanBoards)
        .values({
          workspaceId: input.ws,
          name: name.value as string,
          purpose: purpose.value,
          owner: input.actor.id,
          isDefault: 0,
          createdAt: at,
          updatedAt: at,
          archivedAt: null,
        })
        .returning()
        .get();
      addBoardEvent(tx, { boardId: row.id, ws: input.ws, at, actor: input.actor, via: input.via, action: 'create', who: input.who });
      const members = [...new Set([...(input.actor.kind === 'agent' ? [input.actor.id] : []), ...extra.value])];
      for (const a of members) {
        tx.insert(kanbanBoardMembers).values({ boardId: row.id, agentId: a, addedBy: input.actor.id, addedAt: at }).run();
        addBoardEvent(tx, { boardId: row.id, ws: input.ws, at, actor: input.actor, via: input.via, action: 'add', agent: a, who: input.who });
      }
      return { ok: true as const, board: infoOf(row, members.sort()) };
    },
    { behavior: 'immediate' },
  );
}

export interface BoardUpdateInput {
  ws: string;
  boardId: unknown;
  actor: Actor;
  via: Via;
  name?: unknown;
  /** '' clears it */
  purpose?: unknown;
  add?: unknown;
  remove?: unknown;
  who?: string;
}

export interface BoardChanges {
  renamed: boolean;
  purpose: boolean;
  added: string[];
  removed: string[];
}

/** Rename, change the purpose, add or remove participants — the owner agent or a person (plan v4 · M2). */
export function updateBoard(input: BoardUpdateInput, now = Date.now()): { ok: true; board: BoardInfo; changed: BoardChanges } | Refusal {
  if (input.name === undefined && input.purpose === undefined && input.add === undefined && input.remove === undefined)
    return no(400, 'nothing_to_update', tr`name · purpose · add · remove 중 하나는 있어야 합니다.`);
  let newName: string | undefined;
  if (input.name !== undefined) {
    const c = checkText('name', input.name, BOARD_LIMITS.name, true);
    if (!c.ok) return c;
    newName = c.value as string;
  }
  let newPurpose: string | null | undefined;
  if (input.purpose !== undefined) {
    const c = checkText('purpose', input.purpose, BOARD_LIMITS.purpose, false);
    if (!c.ok) return c;
    newPurpose = c.value;
  }
  const add = checkList('add', input.add);
  if (!add.ok) return add;
  const remove = checkList('remove', input.remove);
  if (!remove.ok) return remove;
  const at = iso(now);
  return db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const row = boardFromArg(tx, input.ws, input.boardId);
      if ('ok' in row) return row;
      const members = membersByBoard(tx, [row.id]).get(row.id) ?? [];
      const state = stateOfBoard(row, members);
      const v = decideBoard('manage', input.actor, state);
      if (!v.ok) return { ...v, extra: { boardId: row.id, owner: row.owner } } satisfies Refusal;
      const plan = planMembers(state, add.value, remove.value);
      if (!plan.ok) return plan;
      const outsiders = notInWorkspace(tx, input.ws, plan.add);
      if (outsiders.length) return outsidersRefusal(input.ws, outsiders);
      const renamed = newName !== undefined && newName !== row.name;
      if (renamed && nameTaken(tx, input.ws, newName as string)) return nameTakenRefusal(input.ws, newName as string);
      const purposeChanged = newPurpose !== undefined && newPurpose !== row.purpose;
      const changed: BoardChanges = { renamed, purpose: purposeChanged, added: plan.add, removed: plan.remove };
      if (!renamed && !purposeChanged && !plan.add.length && !plan.remove.length)
        return { ok: true as const, board: infoOf(row, members), changed };
      const updated = tx
        .update(kanbanBoards)
        .set({ ...(renamed ? { name: newName } : {}), ...(purposeChanged ? { purpose: newPurpose } : {}), updatedAt: at })
        .where(eq(kanbanBoards.id, row.id))
        .returning()
        .get();
      const ev = { boardId: row.id, ws: input.ws, at, actor: input.actor, via: input.via, who: input.who };
      if (renamed) addBoardEvent(tx, { ...ev, action: 'rename', note: row.name });
      if (purposeChanged) addBoardEvent(tx, { ...ev, action: 'purpose', note: row.purpose });
      for (const a of plan.add) {
        tx.insert(kanbanBoardMembers).values({ boardId: row.id, agentId: a, addedBy: input.actor.id, addedAt: at }).run();
        addBoardEvent(tx, { ...ev, action: 'add', agent: a });
      }
      for (const a of plan.remove) {
        tx.delete(kanbanBoardMembers).where(and(eq(kanbanBoardMembers.boardId, row.id), eq(kanbanBoardMembers.agentId, a))).run();
        addBoardEvent(tx, { ...ev, action: 'remove', agent: a });
      }
      const after = [...members.filter((m) => !plan.remove.includes(m)), ...plan.add].sort();
      return { ok: true as const, board: infoOf(updated, after), changed };
    },
    { behavior: 'immediate' },
  );
}

export interface BoardArchiveInput {
  ws: string;
  boardId: unknown;
  actor: Actor;
  via: Via;
  note?: unknown;
  who?: string;
}

/**
 * Archive (the owner agent or a person) or take out of the archive (a person) — boards are never deleted (plan v4 · M7).
 * Archiving needs no card left in doing or review.
 */
export function setBoardArchived(archive: boolean, input: BoardArchiveInput, now = Date.now()): { ok: true; board: BoardInfo } | Refusal {
  const note = checkText('note', input.note, LIMITS.note, false);
  if (!note.ok) return note;
  const at = iso(now);
  return db.transaction(
    (tx) => {
      if (!workspaceExists(tx, input.ws)) return noWorkspace(input.ws);
      const row = boardFromArg(tx, input.ws, input.boardId);
      if ('ok' in row) return row;
      const members = membersByBoard(tx, [row.id]).get(row.id) ?? [];
      const lanes = tx
        .select({ lane: kanbanCards.lane })
        .from(kanbanCards)
        .where(and(eq(kanbanCards.boardId, row.id), inArray(kanbanCards.lane, ['doing', 'review'])))
        .all();
      const open = { doing: lanes.filter((l) => l.lane === 'doing').length, review: lanes.filter((l) => l.lane === 'review').length };
      const v = decideBoard(archive ? 'archive' : 'unarchive', input.actor, stateOfBoard(row, members), open);
      if (!v.ok) return { ...v, extra: { boardId: row.id, owner: row.owner } } satisfies Refusal;
      const updated = tx
        .update(kanbanBoards)
        .set({ archivedAt: archive ? at : null, updatedAt: at })
        .where(eq(kanbanBoards.id, row.id))
        .returning()
        .get();
      addBoardEvent(tx, {
        boardId: row.id,
        ws: input.ws,
        at,
        actor: input.actor,
        via: input.via,
        action: archive ? 'archive' : 'unarchive',
        note: note.value,
        who: input.who,
      });
      return { ok: true as const, board: infoOf(updated, members) };
    },
    { behavior: 'immediate' },
  );
}
