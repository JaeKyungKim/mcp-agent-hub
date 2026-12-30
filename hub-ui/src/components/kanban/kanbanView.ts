// Kanban tab — pure view helpers (no React · no fetch). Decisions about a move stay on the server (src/kanban/rules.ts);
// this only decides which buttons to draw for a card the server sent, how to filter and group the board, and texts.
// Types mirror src/kanban/store.ts (CardSummary · CardView · CardEventView · BoardInfo · BoardView) — test/kanban-view.test.ts compares the keys.
import { t } from '../../i18n';

export const LANES = ['todo', 'doing', 'review', 'done', 'dropped'] as const;
export type Lane = (typeof LANES)[number];

/** An image on a card — what a list draws */
export interface CardImageRef {
  /** the hub's image store id */
  id: string;
  caption: string | null;
  width: number;
  height: number;
}
export interface CardImage extends CardImageRef {
  by: string;
  at: string;
  mime: string;
}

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
  /** a card in review that proposes a drop: the lane it came from · null = it asks to accept its work */
  dropFrom: Lane | null;
  /** in the order they were added */
  images: CardImageRef[];
}

export interface CardView extends CardSummary {
  workspace: string;
  why: string;
  body: string | null;
  checklist: { text: string; done: boolean }[];
  summary: string | null;
  evidence: string[];
  links: string[];
  images: (CardImage & { path: string })[];
  createdAt: string;
  touchedAt: string;
}

/** A board as a line of the history names it */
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

// ─── Titles ─────────────────────────────

/** Tags that name a person: work the reader of the dashboard does. Drawn in the colour of a person's to-do. */
const PERSON_TAGS = new Set(['사용자', '사람', '소유자', 'user', 'owner', 'person', 'human']);
export const isPersonTag = (tag: string): boolean => PERSON_TAGS.has(tag.toLowerCase());

/**
 * Agents write who does a card in front of its title: `[web · user] Title`. The board shows that part as tags. It is only text —
 * the card has no such field, and some boards put other words there.
 */
export function splitTitle(title: string): { tags: string[]; text: string } {
  const m = /^\s*\[([^[\]]{1,60})\]\s*(\S[\s\S]*)$/.exec(title);
  const tags = m ? [...new Set(m[1].split(/\s*[·,]\s*/).map((s) => s.trim()).filter(Boolean))] : [];
  return m && tags.length ? { tags, text: m[2] } : { tags: [], text: title };
}

/** `shop-app-api-a` → `api-a` inside workspace `shop-app` … the part of an agent id that tells agents of one workspace apart. */
export const shortAgent = (id: string, workspace: string): string =>
  id.startsWith(`${workspace}-`) && id.length > workspace.length + 1 ? id.slice(workspace.length + 1) : id;

// ─── Filters ─────────────────────────────

export interface Filter {
  query: string;
  /** '' = everyone · `tag:<tag in the title>` · `agent:<holder or maker>` */
  who: string;
}

export const NO_FILTER: Filter = { query: '', who: '' };

/** The card number a person typed — `12` · `#12` · `K-12` · `k12` — or null when it is another text. */
export const cardNoIn = (query: string): number | null => positive(/^(?:#|k-?)?(\d+)$/i.exec(query.trim())?.[1]);

/** A card matches the text query by number (cardNoIn), title or the agents on it. */
export function matchesQuery(c: CardSummary, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const no = cardNoIn(q);
  if (no !== null) return c.id === no;
  return [c.title, c.holder ?? '', c.createdBy].some((s) => s.toLowerCase().includes(q));
}

export function matches(c: CardSummary, f: Filter): boolean {
  if (f.who.startsWith('tag:') && !splitTitle(c.title).tags.includes(f.who.slice(4))) return false;
  if (f.who.startsWith('agent:') && c.holder !== f.who.slice(6) && c.createdBy !== f.who.slice(6)) return false;
  return matchesQuery(c, f.query);
}

/** What the tabs over the cards pick: a lane, or the stalled cards (they are in doing). */
export type LaneTab = Lane | 'stalled';
export const LANE_TABS: readonly LaneTab[] = [...LANES, 'stalled'];

/** Cards per tab, in the server's order (oldest first in each lane). */
export function tabsOf(cards: readonly CardSummary[], f: Filter): Record<LaneTab, CardSummary[]> {
  const out = Object.fromEntries(LANE_TABS.map((l) => [l, [] as CardSummary[]])) as Record<LaneTab, CardSummary[]>;
  for (const c of cards) {
    if (!matches(c, f)) continue;
    out[c.lane].push(c);
    if (c.stalled) out.stalled.push(c);
  }
  return out;
}

/** The tab a board opens on: the lane of the card in the address, else what waits for a person, else the first lane with cards. */
export function firstTab(view: Pick<BoardView, 'cards' | 'counts'>, card: number | null): LaneTab {
  const open = card === null ? undefined : view.cards.find((c) => c.id === card);
  if (open) return open.lane;
  return (['review', 'todo', 'doing', 'done'] as const).find((l) => view.counts[l] > 0) ?? 'todo';
}

/** The next card waiting for a person after `current` — the one that waited longest. */
export const waitingAfter = (cards: readonly CardSummary[], current: number): CardSummary[] => cards.filter((c) => c.lane === 'review' && c.id !== current);

/** Agents for the filter menu — holders and agent makers, sorted. */
export function agentsOf(cards: readonly CardSummary[]): string[] {
  const s = new Set<string>();
  for (const c of cards) {
    if (c.holder) s.add(c.holder);
    if (c.origin === 'agent') s.add(c.createdBy);
  }
  return [...s].sort();
}

/** Tags for the filter menu, the most used first. */
export function tagsOf(cards: readonly CardSummary[]): string[] {
  const n = new Map<string, number>();
  for (const c of cards) for (const tag of splitTitle(c.title).tags) n.set(tag, (n.get(tag) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

// ─── What a person can do with a card ─────────────────────────────

/** A card in review whose agent proposes dropping it (src/kanban/rules.ts isDropProposal). */
export const isProposal = (c: Pick<CardSummary, 'lane' | 'dropFrom'>): boolean => c.lane === 'review' && !!c.dropFrom;

/** What a card in review asks a person for — to accept its result, or to drop it. null = it asks for nothing. */
export type Ask = 'approve' | 'drop';
export const askOf = (c: Pick<CardSummary, 'lane' | 'dropFrom'>): Ask | null => (c.lane !== 'review' ? null : c.dropFrom ? 'drop' : 'approve');

/** Is the card's summary the reason of a drop proposal? The last thing its agent submitted says so. */
export const summaryIsDropReason = (events: readonly Pick<CardEventView, 'action'>[]): boolean =>
  events.filter((e) => e.action === 'submit' || e.action === 'propose_drop').at(-1)?.action === 'propose_drop';

/** The name of a history line — a "reject" right after a drop proposal kept the card, it did not send work back. */
export const eventKey = (events: readonly Pick<CardEventView, 'action'>[], i: number): string => {
  // an image added while the card waits does not come between the proposal and its answer
  const before = events.slice(0, i).filter((e) => !e.action.startsWith('image_')).at(-1);
  return events[i].action === 'reject' && before?.action === 'propose_drop' ? 'keep' : events[i].action;
};

export interface CardActions {
  /** approve · reject (review only) */
  decide: boolean;
  /** the agent proposes a drop: drop it, or keep it (= reject) — never approve */
  proposal: boolean;
  /** drop with a reason — any lane but dropped */
  drop: boolean;
  /** reopen with a reason — done → review · dropped → todo */
  reopen: Lane | null;
  /** unstall — a stalled doing card → todo */
  unstall: boolean;
}

export function actionsFor(c: Pick<CardSummary, 'lane' | 'stalled' | 'dropFrom'>): CardActions {
  return {
    decide: c.lane === 'review' && !c.dropFrom,
    proposal: isProposal(c),
    drop: c.lane !== 'dropped',
    reopen: c.lane === 'done' ? 'review' : c.lane === 'dropped' ? 'todo' : null,
    unstall: c.lane === 'doing' && c.stalled,
  };
}

export type PersonAction = 'approve' | 'reject' | 'drop' | 'reopen' | 'unstall';

/** Reject · drop · reopen need a written note (src/kanban/rules.ts NOTE_REQUIRED) — dropping a card its agent proposed to drop
 *  does not (needsNote there): the panel sends that one without a text box. */
export const needsNote = (action: PersonAction): boolean =>
  action === 'reject' || action === 'drop' || action === 'reopen';

/** The moves with a text of their own. The panel opens one form at a time, and what was typed for one never goes with another. */
export type NoteAction = 'reject' | 'drop' | 'reopen';
export type Notes = Record<NoteAction, string>;
export const NO_NOTES: Notes = { reject: '', drop: '', reopen: '' };

/** The text sent with a move — approve and unstall send none. */
export const noteOf = (action: PersonAction, notes: Notes): string => (action === 'approve' || action === 'unstall' ? '' : notes[action].trim());

// ─── Taking cards to another board ─────────────────────────────

/** POST /workspaces/:ws/kanban/cards/move — with `dry`, what would happen (mirrors src/kanban/store.ts TransferResult) */
export interface TransferResult {
  ok: true;
  board: BoardInfo;
  moved: { id: number; title: string; lane: Lane; fromBoard: number | null }[];
  already: number[];
  /** agents that become participants of the board with their card */
  joined: string[];
}

/** The boards a card of `current` can go to: the other open ones of the workspace, by name (2 before 10). */
export const boardsToMoveTo = (boards: readonly BoardSummary[], current: number): BoardSummary[] =>
  boards.filter((b) => !b.archived && b.id !== current).sort((a, b) => boardName(a).localeCompare(boardName(b), undefined, { numeric: true }));

/** The board an open card is on, when that is not the board on the screen: it was moved, or the address is an old one. */
export const boardElsewhere = (detail: Pick<CardDetail, 'board'>, onScreen: number): BoardInfo | null =>
  detail.board && detail.board.id !== onScreen ? detail.board : null;

/** "Goal 1 → Goal 2" — the boards of a transfer in the history, or null for every other line. */
export const transferText = (e: CardEventView): string | null =>
  e.toBoard ? [e.fromBoard, e.toBoard].flatMap((b) => (b ? [boardName(b)] : [])).join(' → ') : null;

// ─── Images on a card ─────────────────────────────

/** The same numbers as the server: src/kanban/rules.ts IMAGE_LIMITS.perCard · src/api/routes/images.ts MAX_RAW_BYTES */
export const IMAGES_PER_CARD = 10;
export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export const imageUrl = (id: string): string => `/api/images/${encodeURIComponent(id)}`;
/** A small version for tiles and lists — a board may show dozens */
export const thumbUrl = (id: string): string => `${imageUrl(id)}/thumb`;

/** The image after (d = 1) or before (d = -1) the one shown — around the ends. */
export const stepImage = (i: number, count: number, d: 1 | -1): number => (count > 0 ? (i + d + count) % count : 0);

/** Thumbnails a tile has room for; when there are more, the last one says how many are behind it. */
export const TILE_THUMBS = 3;
export const thumbsOf = <A>(images: readonly A[]): { shown: A[]; more: number } => ({ shown: images.slice(0, TILE_THUMBS), more: Math.max(0, images.length - TILE_THUMBS) });

/** Which of the chosen files can go on a card with `have` images — and why the others cannot (the server checks again). */
export function pickImages<F extends { name: string; type: string; size: number }>(files: readonly F[], have: number): { take: F[]; refused: string[] } {
  const L = t().kanban.images;
  const take: F[] = [];
  const refused: string[] = [];
  let over = false;
  for (const f of files) {
    if (!(IMAGE_TYPES as readonly string[]).includes(f.type)) refused.push(L.badType(f.name));
    else if (f.size > IMAGE_MAX_BYTES) refused.push(L.tooBig(f.name));
    else if (have + take.length >= IMAGES_PER_CARD) over = true;
    else take.push(f);
  }
  if (over) refused.push(L.full(IMAGES_PER_CARD));
  return { take, refused };
}

// ─── A card found by its number ─────────────────────────────

/** GET /kanban/cards/:id — a card number is hub-wide, so the number alone names the card (mirrors src/kanban/store.ts CardPlace) */
export interface CardPlace {
  workspace: string;
  card: CardSummary;
  board: BoardInfo | null;
}

/** The search for one number: still asking · found · no such card · could not ask */
export type CardLookup = { no: number } & ({ state: 'asking' | 'none' | 'failed' } | { state: 'found'; place: CardPlace });

/** Where the found card opens — its board with the card's panel. */
export const hashForPlace = (p: CardPlace): string | null => (p.board ? hashForBoard(p.workspace, p.board.id, p.card.id) : null);

/** The number a board's own search has to look for elsewhere — null when the number is a card of this board (or no number). */
export const elsewhere = (cards: readonly Pick<CardSummary, 'id'>[], query: string): number | null => {
  const no = cardNoIn(query);
  return no !== null && !cards.some((c) => c.id === no) ? no : null;
};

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

/**
 * The list of a tab that shows one workspace or every one (null): grouped by workspace, in the order the hub sends — the group
 * whose first item comes first is the first — and the archived ones apart. Boards here, scenarios on their own tab.
 */
export function byWorkspace<T extends { workspace: string }>(
  all: readonly T[],
  workspace: string | null,
  isArchived: (item: T) => boolean,
): { groups: { workspace: string; items: T[] }[]; archived: T[] } {
  const groups = new Map<string, T[]>();
  const archived: T[] = [];
  for (const item of all) {
    if (workspace !== null && item.workspace !== workspace) continue;
    if (isArchived(item)) archived.push(item);
    else groups.set(item.workspace, [...(groups.get(item.workspace) ?? []), item]);
  }
  return { groups: [...groups].map(([ws, items]) => ({ workspace: ws, items })), archived };
}

/** Boards of the list: one workspace or every workspace (grouped, in the server's order), archived ones apart. */
export function boardGroups(
  boards: readonly BoardSummary[],
  workspace: string | null,
): { groups: { workspace: string; boards: BoardSummary[] }[]; archived: BoardSummary[] } {
  const { groups, archived } = byWorkspace(boards, workspace, (b) => b.archived);
  return { groups: groups.map((g) => ({ workspace: g.workspace, boards: g.items })), archived };
}

/** Lanes of the progress bar, finished first. Dropped cards are not in the progress, so they are not in the bar. */
export const METER_LANES = ['done', 'review', 'doing', 'todo'] as const;
export const meterText = (counts: Record<Lane, number>): string => METER_LANES.map((l) => `${laneName(l)} ${counts[l]}`).join(' · ');

/** run = a card in doing or review · rest = some done, nothing going on · new = nothing done yet · end = every card done */
export type BoardState = 'run' | 'rest' | 'new' | 'end';
export function boardState(b: Pick<BoardSummary, 'counts' | 'progress'>): BoardState {
  if (b.progress.total > 0 && b.progress.done === b.progress.total) return 'end';
  if (b.counts.doing + b.counts.review > 0) return 'run';
  return b.progress.done > 0 ? 'rest' : 'new';
}

/** The chips over the board list */
export const BOARD_PICKS = ['all', 'review', 'stalled', 'run', 'rest', 'new', 'end'] as const;
export type BoardPick = (typeof BOARD_PICKS)[number];
export function inPick(b: BoardSummary, pick: BoardPick): boolean {
  if (pick === 'all') return true;
  if (pick === 'review') return b.counts.review > 0;
  if (pick === 'stalled') return b.stalledCount > 0;
  return boardState(b) === pick;
}

export const BOARD_SORTS = ['waiting', 'progress', 'name'] as const;
export type BoardSort = (typeof BOARD_SORTS)[number];
const RANK: Record<BoardState, number> = { run: 1, rest: 2, new: 3, end: 4 };
const waitingOf = (b: BoardSummary) => b.counts.review + b.stalledCount;
/** waiting = what a person has to look at first, then boards at work, resting, not started, finished */
export function sortBoards(boards: readonly BoardSummary[], sort: BoardSort): BoardSummary[] {
  const rank = (b: BoardSummary) => (waitingOf(b) > 0 ? 0 : RANK[boardState(b)]);
  const by: Record<BoardSort, (a: BoardSummary, b: BoardSummary) => number> = {
    waiting: (a, b) => rank(a) - rank(b) || waitingOf(b) - waitingOf(a),
    progress: (a, b) => (b.progress.percent ?? -1) - (a.progress.percent ?? -1),
    name: (a, b) => boardName(a).localeCompare(boardName(b)),
  };
  return [...boards].sort(by[sort]);
}

/** What a person set on the board list */
export interface ListView {
  query: string;
  pick: BoardPick;
  sort: BoardSort;
  /** one line per board instead of cards */
  rows: boolean;
  /** folded workspaces */
  folded: string[];
}
export const LIST_VIEW: ListView = { query: '', pick: 'all', sort: 'waiting', rows: false, folded: [] };

export interface BoardListing {
  /** open boards before any filter, and their workspaces */
  total: number;
  workspaces: number;
  shown: number;
  picks: Record<BoardPick, number>;
  groups: { workspace: string; boards: BoardSummary[]; review: number }[];
  archived: BoardSummary[];
}

/** The list a person sees. The chips count what the search leaves; archived boards follow the search and show under "all" only. */
export function boardListing(boards: readonly BoardSummary[], workspace: string | null, view: ListView): BoardListing {
  const { groups, archived } = boardGroups(boards, workspace);
  const q = view.query.trim().toLowerCase();
  const found = (b: BoardSummary) => !q || [b.workspace, boardName(b), b.purpose ?? '', b.owner].some((s) => s.toLowerCase().includes(q));
  const open = groups.flatMap((g) => g.boards);
  const pool = open.filter(found);
  const shown = groups
    .map((g) => {
      const list = sortBoards(g.boards.filter((b) => found(b) && inPick(b, view.pick)), view.sort);
      return { workspace: g.workspace, boards: list, review: list.reduce((n, b) => n + b.counts.review, 0) };
    })
    .filter((g) => g.boards.length > 0);
  return {
    total: open.length,
    workspaces: groups.length,
    shown: shown.reduce((n, g) => n + g.boards.length, 0),
    picks: Object.fromEntries(BOARD_PICKS.map((k) => [k, pool.filter((b) => inPick(b, k)).length])) as Record<BoardPick, number>,
    groups: shown,
    archived: view.pick === 'all' ? archived.filter(found) : [],
  };
}

/** Card columns that fit in `width` pixels */
export const BOARD_GAP = 12;
export const columnsFor = (width: number): number => Math.max(1, Math.floor((width + BOARD_GAP) / (320 + BOARD_GAP)));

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
  return p.percent === null ? L.progressNone : L.progress(p.done, p.total);
}

/** The refusal message the server sent (it is in the dashboard's language), or the fallback. */
export function serverMessage(e: unknown, fallback: string): string {
  const data = (e as { response?: { data?: { message?: unknown } } } | null)?.response?.data;
  return typeof data?.message === 'string' && data.message ? data.message : fallback;
}
