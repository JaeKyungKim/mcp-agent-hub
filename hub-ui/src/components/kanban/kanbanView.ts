// Kanban tab — pure view helpers (no React · no fetch). Decisions about a move stay on the server (src/kanban/rules.ts);
// this only decides which buttons to draw for a card the server sent, how to filter and group the board, and texts.
// Types mirror src/kanban/store.ts (CardSummary · CardView · CardEventView · BoardInfo · BoardView) — test/kanban-view.test.ts compares the keys.
import { t } from '../../i18n';

export const LANES = ['todo', 'doing', 'review', 'done', 'dropped'] as const;
export type Lane = (typeof LANES)[number];

export interface CardSummary {
  id: number;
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
  silentHours: number | null;
}

export interface CardView extends CardSummary {
  workspace: string;
  why: string;
  body: string | null;
  checklist: { text: string; done: boolean }[];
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

export interface WipWarnings {
  doingOver: { agent: string; count: number }[];
  reviewOver: number | null;
}

/** A board of the workspace (plan v4) — the tab reads one board or every board; the board list comes with step 2d */
export interface BoardInfo {
  id: number;
  workspace: string;
  name: string;
  purpose: string | null;
  owner: string;
  isDefault: boolean;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  participants: string[];
}

export interface BoardView {
  workspace: string;
  /** null = every board of the workspace */
  board: BoardInfo | null;
  at: string;
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  wip: WipWarnings;
  stalledCount: number;
  cards: CardSummary[];
  truncated: boolean;
}

export interface CardDetail {
  ok: true;
  card: CardView;
  board: BoardInfo | null;
  events: CardEventView[];
  eventsTruncated: boolean;
}

/** Soft limits shown in the WIP line — the same numbers as src/kanban/rules.ts (WIP_DOING_PER_AGENT · WIP_REVIEW_BOARD) */
export const WIP_DOING_PER_AGENT = 3;
export const WIP_REVIEW_BOARD = 10;

// ─── Filters ─────────────────────────────

export type Mode = 'all' | 'review' | 'stalled';

export interface Filter {
  mode: Mode;
  query: string;
  /** '' = every agent */
  agent: string;
}

export const NO_FILTER: Filter = { mode: 'all', query: '', agent: '' };

/** A card matches the text query by number (`12` · `#12` · `k-12`), title or the agents on it. */
export function matchesQuery(c: CardSummary, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const num = /^(?:#|k-)?(\d+)$/.exec(q);
  if (num) return c.id === Number(num[1]);
  return [c.title, c.holder ?? '', c.createdBy].some((s) => s.toLowerCase().includes(q));
}

export function matches(c: CardSummary, f: Filter): boolean {
  if (f.mode === 'review' && c.lane !== 'review') return false;
  if (f.mode === 'stalled' && !c.stalled) return false;
  if (f.agent && c.holder !== f.agent && c.createdBy !== f.agent) return false;
  return matchesQuery(c, f.query);
}

/** Cards per lane, in the server's order (oldest first in each lane). */
export function lanesOf(cards: readonly CardSummary[], f: Filter): Record<Lane, CardSummary[]> {
  const out = Object.fromEntries(LANES.map((l) => [l, [] as CardSummary[]])) as Record<Lane, CardSummary[]>;
  for (const c of cards) if (matches(c, f)) out[c.lane].push(c);
  return out;
}

/** Agents for the filter menu — holders and agent makers, sorted. */
export function agentsOf(cards: readonly CardSummary[]): string[] {
  const s = new Set<string>();
  for (const c of cards) {
    if (c.holder) s.add(c.holder);
    if (c.origin === 'agent') s.add(c.createdBy);
  }
  return [...s].sort();
}

// ─── What a person can do with a card ─────────────────────────────

export interface CardActions {
  /** approve · reject (review only) */
  decide: boolean;
  /** drop with a reason — any lane but dropped */
  drop: boolean;
  /** reopen with a reason — done → review · dropped → todo */
  reopen: Lane | null;
  /** unstall — a stalled doing card → todo */
  unstall: boolean;
}

export function actionsFor(c: Pick<CardSummary, 'lane' | 'stalled'>): CardActions {
  return {
    decide: c.lane === 'review',
    drop: c.lane !== 'dropped',
    reopen: c.lane === 'done' ? 'review' : c.lane === 'dropped' ? 'todo' : null,
    unstall: c.lane === 'doing' && c.stalled,
  };
}

export type PersonAction = 'approve' | 'reject' | 'drop' | 'reopen' | 'unstall';

/** Reject · drop · reopen need a written note (src/kanban/rules.ts NOTE_REQUIRED) — the button stays off until there is one. */
export const needsNote = (action: PersonAction): boolean =>
  action === 'reject' || action === 'drop' || action === 'reopen';

/** The panel's text boxes. An approved card shows two at once (reopen · drop), so each keeps its own text. */
export type NoteBox = 'decide' | 'reopen' | 'drop';
export type Notes = Record<NoteBox, string>;
export const NO_NOTES: Notes = { decide: '', reopen: '', drop: '' };

/** The box whose text goes with a move: in review one box serves approve, reject and drop; unstall sends none. */
export function noteBoxOf(action: PersonAction, lane: Lane): NoteBox | null {
  if (action === 'unstall') return null;
  if (action === 'reopen') return 'reopen';
  return lane === 'review' ? 'decide' : 'drop';
}

// ─── Addresses ─────────────────────────────

/** `#/kanban/<id>` opens that card on its board (the tab finds the board — Flow's waiting list links here). */
export const hashForCard = (id: number): string => `#/kanban/${id}`;

/** The card number in `#/kanban/<id>`, or null. */
export function cardIdFromHash(hash: string): number | null {
  const m = /^#\/kanban\/([1-9]\d{0,15})(?:[/?#]|$)/.exec(hash);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

// ─── Boards (kanban plan v4 · step 2d) ─────────────────────────────

/** One board of GET /kanban/boards or GET /workspaces/:ws/kanban/boards — mirrors src/kanban/store.ts BoardSummary */
export interface BoardSummary extends BoardInfo {
  counts: Record<Lane, number>;
  progress: { done: number; total: number; percent: number | null };
  stalledCount: number;
}

/** GET /kanban/boards — every workspace (mirrors src/kanban/store.ts HubBoardList) */
export interface HubBoardList {
  at: string;
  boards: BoardSummary[];
  truncated: boolean;
  archivedCount: number;
}

/** The name people read — the board 0051 made for the old cards is named 'default' in the data. */
export const boardName = (b: Pick<BoardInfo, 'name' | 'isDefault'>): string =>
  b.isDefault && b.name === 'default' ? t().kanban.boards.defaultName : b.name;

/** 'user' = a person (a board made on the dashboard) */
export const ownerName = (owner: string): string => (owner === 'user' ? t().kanban.boards.ownerUser : owner);

/** Boards of the list: one workspace or every workspace (grouped, in the server's order), archived ones apart. */
export function boardGroups(
  boards: readonly BoardSummary[],
  workspace: string | null,
): { groups: { workspace: string; boards: BoardSummary[] }[]; archived: BoardSummary[] } {
  const scoped = workspace === null ? boards : boards.filter((b) => b.workspace === workspace);
  const groups = new Map<string, BoardSummary[]>();
  const archived: BoardSummary[] = [];
  for (const b of scoped) {
    if (b.archived) {
      archived.push(b);
      continue;
    }
    groups.set(b.workspace, [...(groups.get(b.workspace) ?? []), b]);
  }
  return { groups: [...groups].map(([ws, list]) => ({ workspace: ws, boards: list })), archived };
}

/** The lane bar of a board card — every lane with its share of the cards (0 when the board is empty). */
export function laneShares(counts: Record<Lane, number>): { lane: Lane; n: number; pct: number }[] {
  const total = LANES.reduce((n, l) => n + counts[l], 0);
  return LANES.map((lane) => ({ lane, n: counts[lane], pct: total ? (counts[lane] / total) * 100 : 0 }));
}

/** Participant changes for PATCH: who to add and remove — the owner agent always stays. */
export function memberDiff(current: readonly string[], chosen: readonly string[], owner: string): { add: string[]; remove: string[] } {
  const want = new Set(chosen);
  if (owner !== 'user') want.add(owner);
  const have = new Set(current);
  return { add: [...want].filter((a) => !have.has(a)).sort(), remove: [...have].filter((a) => !want.has(a)).sort() };
}

// ─── Kanban tab addresses (step 2d) ─────────────────────────────

export type KanbanRoute =
  | { kind: 'list' }
  | { kind: 'board'; workspace: string; board: number; card: number | null }
  /** `#/kanban/<card>` — a card whose board is not known yet (Flow's waiting list links here) */
  | { kind: 'card'; card: number };

/** `#/kanban/board/<workspace>/<board>` · `…/<card>` — a board, and a card open on it */
export const hashForBoard = (workspace: string, board: number, card?: number | null): string =>
  `#/kanban/board/${encodeURIComponent(workspace)}/${board}${card ? `/${card}` : ''}`;

const positive = (s: string | undefined): number | null => {
  if (!s || !/^[1-9]\d{0,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
};

export function kanbanRoute(hash: string): KanbanRoute {
  const m = /^#\/kanban\/board\/([^/?#]+)\/([^/?#]+)(?:\/([^/?#]+))?(?:[?#]|$)/.exec(hash);
  if (m) {
    let workspace: string;
    try {
      workspace = decodeURIComponent(m[1]);
    } catch {
      return { kind: 'list' };
    }
    const board = positive(m[2]);
    if (board === null) return { kind: 'list' };
    return { kind: 'board', workspace, board, card: positive(m[3]) };
  }
  const card = cardIdFromHash(hash);
  return card === null ? { kind: 'list' } : { kind: 'card', card };
}

// ─── Texts ─────────────────────────────

export const laneName = (l: string): string => {
  const names = t().kanban.lane as Record<string, string>;
  return names[l] ?? l;
};

/** "12" → "K-12" — the card number as people say it. */
export const cardNo = (id: number): string => `K-${id}`;

/** The WIP line, or '' when nothing is over. */
export function wipText(w: WipWarnings): string {
  const L = t().kanban.page;
  const parts = w.doingOver.map((d) => L.wipDoing(d.agent, d.count, WIP_DOING_PER_AGENT));
  if (w.reviewOver !== null) parts.push(L.wipReview(w.reviewOver, WIP_REVIEW_BOARD));
  return parts.join(' · ');
}

export function progressText(p: BoardView['progress']): string {
  const L = t().kanban.page;
  return p.percent === null ? L.progressNone : L.progress(p.done, p.total, p.percent);
}

/** The refusal message the server sent (it is in the dashboard's language), or the fallback. */
export function serverMessage(e: unknown, fallback: string): string {
  const data = (e as { response?: { data?: { message?: unknown } } } | null)?.response?.data;
  return typeof data?.message === 'string' && data.message ? data.message : fallback;
}
