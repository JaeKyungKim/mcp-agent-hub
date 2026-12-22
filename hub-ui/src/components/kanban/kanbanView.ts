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

/** Reject · drop · reopen need a written note (src/kanban/rules.ts NOTE_REQUIRED) — the button stays off until there is one. */
export const needsNote = (action: 'approve' | 'reject' | 'drop' | 'reopen' | 'unstall'): boolean =>
  action === 'reject' || action === 'drop' || action === 'reopen';

// ─── Addresses ─────────────────────────────

/** `#/kanban/<id>` opens the tab with that card's panel. */
export const hashForCard = (id: number): string => `#/kanban/${id}`;

/** The card number in `#/kanban/<id>`, or null. */
export function cardIdFromHash(hash: string): number | null {
  const m = /^#\/kanban\/([1-9]\d{0,15})(?:[/?#]|$)/.exec(hash);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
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
