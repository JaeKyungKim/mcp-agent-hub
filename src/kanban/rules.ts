// Kanban rules — the only place that decides a card move, a board change, a stall mark, WIP warnings and progress (dev plan
// hub-kanban-plan v3 section 05 · v4 section 10 for boards). Pure: no DB, the clock comes in as an argument. The dashboard shows what these return; it does not
// re-implement them (same principle as src/machines/rules.ts).
//
// Who may do what:
//   agent (MCP)      — create a board (and own it), manage or archive a board it owns; raise and claim cards on a board it
//                      takes part in, update / release / submit a card it holds; propose dropping a card it holds, or one
//                      nobody claimed on a board it takes part in (a person then drops it or sends it back); take a card
//                      nobody claimed, or one it holds, to another board it takes part in
//   person (REST)    — create and manage any board, archive and unarchive it; create (an instruction card), approve / reject /
//                      drop, reopen a closed card, unstall a stalled card, take any card to another board
// ⛔ An agent can never approve, reject or drop: there is no MCP tool for it, and these rules refuse it as well.
import { tr } from '../i18n';
import { HOUR_MS } from '../util/time-units';
import { localDate } from '../util/local-time';

export const LANES = ['todo', 'doing', 'review', 'done', 'dropped'] as const;
export type Lane = (typeof LANES)[number];
export const isLane = (v: unknown): v is Lane => typeof v === 'string' && (LANES as readonly string[]).includes(v);

export type AgentAction = 'claim' | 'update' | 'release' | 'submit' | 'propose_drop';
export type UserAction = 'approve' | 'reject' | 'drop' | 'reopen' | 'unstall';
export type MoveAction = AgentAction | UserAction;
export const USER_ACTIONS: readonly UserAction[] = ['approve', 'reject', 'drop', 'reopen', 'unstall'];
const AGENT_ACTIONS: readonly AgentAction[] = ['claim', 'update', 'release', 'submit', 'propose_drop'];

export type Actor = { kind: 'agent'; id: string } | { kind: 'user'; id: string };

/** `status` = the HTTP status the REST side uses; MCP uses error · message only. */
export interface RuleRefusal {
  ok: false;
  status: number;
  error: string;
  message: string;
}
const no = (status: number, error: string, message: string): RuleRefusal => ({ ok: false, status, error, message });

// ─── Limits ─────────────────────────────

export const LIMITS = {
  title: 200,
  why: 2000,
  body: 20000,
  checklistItems: 50,
  checklistText: 300,
  summary: 4_000, // written with _ so the port gate (test/ports.test.ts) does not read it as the REST port
  listItems: 20,
  listText: 300,
  note: 2000,
} as const;

export interface ChecklistItem {
  text: string;
  done: boolean;
}

type Checked<T> = { ok: true; value: T } | RuleRefusal;

/** A required or optional text field — trimmed, length-checked. `null` = absent (optional only). */
export function checkText(
  field: string,
  v: unknown,
  max: number,
  required: boolean,
): Checked<string | null> {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    return required ? no(400, 'field_required', tr`${field} 가 비었습니다 — 꼭 적어야 합니다.`) : { ok: true, value: null };
  }
  if (typeof v !== 'string') return no(400, 'invalid_field', tr`${field} 는 글이어야 합니다.`);
  const s = v.trim();
  if (s.length > max) return no(400, 'field_too_long', tr`${field} 가 너무 깁니다(${s.length}자 · 한도 ${max}자).`);
  return { ok: true, value: s };
}

/** A list of short strings (evidence · links). */
export function checkList(field: string, v: unknown): Checked<string[]> {
  if (v === undefined || v === null) return { ok: true, value: [] };
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))
    return no(400, 'invalid_field', tr`${field} 는 글의 배열이어야 합니다.`);
  const items = (v as string[]).map((x) => x.trim()).filter(Boolean);
  if (items.length > LIMITS.listItems)
    return no(400, 'field_too_long', tr`${field} 는 ${LIMITS.listItems}개까지입니다(${items.length}개).`);
  const long = items.find((x) => x.length > LIMITS.listText);
  if (long) return no(400, 'field_too_long', tr`${field} 한 줄은 ${LIMITS.listText}자까지입니다.`);
  return { ok: true, value: items };
}

/**
 * A checklist — from plain strings (new card: all open) or from `{text, done}` items (an update replaces the whole list).
 */
export function checkChecklist(v: unknown): Checked<ChecklistItem[]> {
  if (v === undefined || v === null) return { ok: true, value: [] };
  if (!Array.isArray(v)) return no(400, 'invalid_field', tr`checklist 는 배열이어야 합니다.`);
  const out: ChecklistItem[] = [];
  for (const x of v as unknown[]) {
    const item =
      typeof x === 'string'
        ? { text: x, done: false }
        : x && typeof x === 'object' && typeof (x as ChecklistItem).text === 'string'
          ? { text: (x as ChecklistItem).text, done: (x as ChecklistItem).done === true }
          : null;
    if (!item) return no(400, 'invalid_field', tr`checklist 의 한 줄은 글이거나 {text, done} 이어야 합니다.`);
    const text = item.text.trim();
    if (!text) continue;
    if (text.length > LIMITS.checklistText)
      return no(400, 'field_too_long', tr`checklist 한 줄은 ${LIMITS.checklistText}자까지입니다.`);
    out.push({ text, done: item.done });
  }
  if (out.length > LIMITS.checklistItems)
    return no(400, 'field_too_long', tr`checklist 는 ${LIMITS.checklistItems}줄까지입니다(${out.length}줄).`);
  return { ok: true, value: out };
}

// ─── Images on a card (0053) ─────────────────────────────

export const IMAGE_LIMITS = { perCard: 10, caption: 200 } as const;

/** What a list draws: which image, what it shows, and its size (so the page keeps room for it) */
export interface CardImageRef {
  /** report_images.id */
  id: string;
  caption: string | null;
  width: number;
  height: number;
}
export interface CardImage extends CardImageRef {
  /** agent ID, or 'user' */
  by: string;
  at: string;
  mime: string;
}

/** `images` may be left out, or say this: there is no picture to show. Attaching one is advice (src/tools/kanban.ts), never a rule: many
 *  cards — servers, tests, documents — have nothing to look at. */
export const NO_IMAGES = 'none';

/** The images a caller wants on a card — `{ image_id, caption? }` each. Whether they are in the hub is checked by the store. */
export function checkImages(v: unknown): Checked<{ id: string; caption: string | null }[]> {
  if (v === undefined || v === null || v === NO_IMAGES) return { ok: true, value: [] };
  if (!Array.isArray(v)) return no(400, 'invalid_field', tr`images 는 배열이어야 합니다.`);
  const out: { id: string; caption: string | null }[] = [];
  for (const x of v as unknown[]) {
    const id = x && typeof x === 'object' ? (x as { image_id?: unknown }).image_id : undefined;
    if (typeof id !== 'string' || !id.trim()) return no(400, 'invalid_field', tr`images 의 한 줄은 {image_id, caption} 이어야 합니다.`);
    const caption = checkText('caption', (x as { caption?: unknown }).caption, IMAGE_LIMITS.caption, false);
    if (!caption.ok) return caption;
    out.push({ id: id.trim(), caption: caption.value });
  }
  return { ok: true, value: out };
}

/**
 * Adding to and removing from a card's images. An image already on the card is not added again. An agent removes only the
 * images it added itself — a person's screenshot and another agent's evidence stay; a person removes any.
 */
export function planImages<A extends { id: string }>(
  current: readonly CardImage[],
  add: readonly A[],
  remove: readonly string[],
  actor: Actor,
): { ok: true; keep: CardImage[]; add: A[]; removed: CardImage[] } | RuleRefusal {
  for (const id of remove) {
    const img = current.find((c) => c.id === id);
    if (!img) return no(404, 'image_not_on_card', tr`이 카드에 없는 이미지입니다: ${id}`);
    if (actor.kind === 'agent' && img.by !== actor.id)
      return no(403, 'not_image_owner', tr`${img.by === 'user' ? tr`사람` : img.by} 이(가) 붙인 이미지입니다 — 에이전트는 자기가 붙인 이미지만 뗄 수 있습니다.`);
  }
  const keep = current.filter((c) => !remove.includes(c.id));
  const fresh = add.filter((a, i) => !keep.some((c) => c.id === a.id) && add.findIndex((b) => b.id === a.id) === i);
  if (keep.length + fresh.length > IMAGE_LIMITS.perCard)
    return no(409, 'too_many_images', tr`한 카드에 이미지는 ${IMAGE_LIMITS.perCard}장까지입니다(${keep.length + fresh.length}장이 됩니다).`);
  return { ok: true, keep, add: fresh, removed: current.filter((c) => remove.includes(c.id)) };
}

// ─── Moves ─────────────────────────────

export interface CardState {
  lane: Lane;
  holder: string | null;
  /** set on a card in review that proposes a drop: the lane it came from, where it goes back when a person says no */
  dropFrom?: Lane | null;
}

/** A card in review that asks a person to drop it, not to accept its work. */
export const isDropProposal = (card: CardState): boolean => card.lane === 'review' && !!card.dropFrom;

export type MoveVerdict = { ok: true; to: Lane } | RuleRefusal;

/**
 * Can `actor` do `action` on a card in `card`? Returns the lane it goes to.
 * `stalled` matters only for unstall (the caller computes it with stallOf).
 */
export function decideMove(action: MoveAction, actor: Actor, card: CardState, stalled = false): MoveVerdict {
  const forUser = (USER_ACTIONS as readonly string[]).includes(action);
  if (forUser && actor.kind !== 'user')
    return no(403, 'person_only', tr`승인 · 반려 · 폐기 · 다시 열기 · 풀기는 사람만 대시보드에서 합니다 — 에이전트는 결정 대기로 내는 데까지입니다.`);
  if (!forUser && (AGENT_ACTIONS as readonly string[]).includes(action) && actor.kind !== 'agent')
    return no(403, 'agent_only', tr`카드를 집고 · 고치고 · 내려놓고 · 내는 것은 에이전트가 합니다.`);

  switch (action) {
    case 'claim':
      if (card.lane === 'todo') return { ok: true, to: 'doing' };
      if (card.lane === 'doing')
        return no(409, 'card_already_claimed', tr`이미 ${card.holder ?? '-'} 가 집은 카드입니다.`);
      return no(409, 'card_not_open', tr`등록/대기에 있는 카드만 집을 수 있습니다(지금 ${card.lane}).`);
    case 'update':
    case 'release':
    case 'submit':
    case 'propose_drop': {
      if (action === 'propose_drop' && card.lane === 'todo') return { ok: true, to: 'review' };
      if (card.lane !== 'doing')
        return no(
          409,
          'card_not_in_progress',
          action === 'propose_drop'
            ? tr`등록/대기나 실행 중인 카드만 폐기를 제안할 수 있습니다(지금 ${card.lane}).`
            : tr`실행 중인 카드만 고치거나 내려놓거나 낼 수 있습니다(지금 ${card.lane}).`,
        );
      if (card.holder !== actor.id)
        return no(403, 'not_card_holder', tr`이 카드를 집은 에이전트(${card.holder ?? '-'})만 할 수 있습니다.`);
      return { ok: true, to: action === 'update' ? 'doing' : action === 'release' ? 'todo' : 'review' };
    }
    case 'approve':
    case 'reject':
      if (card.lane !== 'review')
        return no(409, 'card_not_in_review', tr`결정 대기에 있는 카드만 승인 · 반려할 수 있습니다(지금 ${card.lane}).`);
      if (card.dropFrom) {
        // approving would count a card nobody finished as done
        if (action === 'approve')
          return no(409, 'card_is_drop_proposal', tr`폐기를 요청한 카드입니다 — 승인이 아니라 폐기하거나 계속하게(반려) 하세요.`);
        return { ok: true, to: card.dropFrom };
      }
      return { ok: true, to: action === 'approve' ? 'done' : 'doing' };
    case 'drop':
      if (card.lane === 'dropped') return no(409, 'card_already_dropped', tr`이미 폐기된 카드입니다.`);
      return { ok: true, to: 'dropped' };
    case 'reopen':
      if (card.lane === 'done') return { ok: true, to: 'review' };
      if (card.lane === 'dropped') return { ok: true, to: 'todo' };
      return no(409, 'card_not_closed', tr`승인 완료나 폐기된 카드만 다시 열 수 있습니다(지금 ${card.lane}).`);
    case 'unstall':
      if (card.lane !== 'doing' || !stalled)
        return no(409, 'card_not_stalled', tr`멈춘 카드만 풀 수 있습니다 — 실행 중이고 맡은 에이전트가 ${STALL_AFTER_HOURS}시간 넘게 소식이 없는 카드.`);
      return { ok: true, to: 'todo' };
  }
}

/** Actions that need a written note (a reject comment, a drop or reopen reason). */
export const NOTE_REQUIRED: ReadonlySet<MoveAction> = new Set(['reject', 'drop', 'reopen']);

/** Does this move of this card need a note? Dropping a card its agent proposed to drop does not — the reason is already there. */
export const needsNote = (action: MoveAction, card: CardState): boolean =>
  NOTE_REQUIRED.has(action) && !(action === 'drop' && isDropProposal(card));

/** The drop proposal mark after the move (0052): the lane it was proposed from — any other move takes the mark off. */
export const dropFromAfter = (action: MoveAction, card: CardState): Lane | null => (action === 'propose_drop' ? card.lane : null);

/** Who holds the card after the move: a release, an unstall and reopening a dropped card free it; others keep it. A drop
 *  proposal of a card nobody had claimed names its proposer only while it waits — it never worked on the card. */
export function holderAfter(action: MoveAction | 'create', actor: Actor, card: CardState): string | null {
  if (action === 'claim' || action === 'propose_drop') return actor.id;
  if (isDropProposal(card) && card.dropFrom === 'todo') return null;
  if (action === 'release' || action === 'unstall') return null;
  if (action === 'reopen' && card.lane === 'dropped') return null;
  return card.holder;
}

// ─── Stall ─────────────────────────────

export const STALL_AFTER_HOURS = 24;
export const STALL_AFTER_MS = STALL_AFTER_HOURS * HOUR_MS;

/** A hub outage: from the last "alive" mark of the old process to the start of the next one (hub_boots). */
export interface Outage {
  downAt: number;
  upAt: number;
}

/** Milliseconds the hub was up between `since` and `now` — outages do not count (an agent cannot talk to a hub that is down). */
export function upMsBetween(since: number, now: number, outages: readonly Outage[]): number {
  if (!Number.isFinite(since) || now <= since) return 0;
  let down = 0;
  for (const o of outages) {
    const a = Math.max(o.downAt, since);
    const b = Math.min(o.upAt, now);
    if (b > a) down += b - a;
  }
  return Math.max(0, now - since - down);
}

/**
 * A doing card is stalled when its holder has sent nothing for STALL_AFTER_MS of hub uptime.
 * `signalAt` = the later of the card's last agent work and the holder's last hub activity. Nothing is released automatically —
 * a person unstalls it.
 */
export function stallOf(
  card: CardState,
  signalAt: number,
  now: number,
  outages: readonly Outage[],
): { stalled: boolean; silentMs: number } {
  if (card.lane !== 'doing' || !card.holder) return { stalled: false, silentMs: 0 };
  const silentMs = upMsBetween(signalAt, now, outages);
  return { stalled: silentMs > STALL_AFTER_MS, silentMs };
}

// ─── WIP and progress ─────────────────────────────

/** Soft limits — a yellow mark only, never a refusal (plan Q8). */
export const WIP_DOING_PER_AGENT = 3;
export const WIP_REVIEW_BOARD = 10;

export interface WipWarnings {
  doingOver: { agent: string; count: number }[];
  reviewOver: number | null;
}

export function wipOf(cards: readonly CardState[]): WipWarnings {
  const doing = new Map<string, number>();
  let review = 0;
  for (const c of cards) {
    if (c.lane === 'doing' && c.holder) doing.set(c.holder, (doing.get(c.holder) ?? 0) + 1);
    if (c.lane === 'review') review += 1;
  }
  const doingOver = [...doing]
    .filter(([, n]) => n > WIP_DOING_PER_AGENT)
    .map(([agent, count]) => ({ agent, count }))
    .sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent));
  return { doingOver, reviewOver: review > WIP_REVIEW_BOARD ? review : null };
}

export type LaneCounts = Record<Lane, number>;

export function countLanes(cards: readonly CardState[]): LaneCounts {
  const out = Object.fromEntries(LANES.map((l) => [l, 0])) as LaneCounts;
  for (const c of cards) out[c.lane] += 1;
  return out;
}

/** Progress = done ÷ (all − dropped) (plan K2). An empty board is 0 of 0 → percent null, not 0 or 100. */
export function progressOf(counts: LaneCounts): { done: number; total: number; percent: number | null } {
  const total = LANES.reduce((n, l) => n + counts[l], 0) - counts.dropped;
  return { done: counts.done, total, percent: total > 0 ? Math.round((counts.done / total) * 100) : null };
}

// ─── Daily flow (the kanban report's 14-day charts) ─────────────────────────────

/** How many days the kanban report looks back, today included (plan K3). */
export const REPORT_DAYS = 14;

/** One card event as the daily flow reads it: when, which card, from which lane to which (create = from null). */
export interface FlowEvent {
  cardId: number;
  at: number;
  from: Lane | null;
  to: Lane | null;
  /** The card came onto the board (from = null) or left it (to = null) — it did not change lanes */
  transfer?: true;
}

/** A card event with the boards of a transfer — null on every other event. */
export interface BoardFlowEvent extends FlowEvent {
  fromBoard: number | null;
  toBoard: number | null;
}

/**
 * The events of one board: what happened to its cards while they were on it, with their coming and leaving. `events` holds, in the
 * order they were written, all events of the cards that are or were on the board. So a day that has passed keeps its numbers when a
 * card is moved later.
 */
export function eventsOnBoard(events: readonly BoardFlowEvent[], board: number): FlowEvent[] {
  // the board a card was on before its first transfer; a card that was never moved is on this one
  const here = new Map<number, boolean>();
  for (const e of events) if (e.toBoard !== null && !here.has(e.cardId)) here.set(e.cardId, e.fromBoard === board);
  const out: FlowEvent[] = [];
  for (const { fromBoard: _from, toBoard, ...e } of events) {
    const was = here.get(e.cardId) ?? true;
    if (toBoard === null) {
      if (was) out.push(e);
      continue;
    }
    const comes = toBoard === board;
    if (comes) out.push({ ...e, from: null, transfer: true });
    else if (was) out.push({ ...e, to: null, transfer: true });
    here.set(e.cardId, comes);
  }
  return out;
}

export interface DayPoint {
  /** Local date YYYY-MM-DD */
  day: string;
  /** Moves into done that day (approvals) — a finished card that came from another board is not one */
  approved: number;
  /** Cards in each lane when that day ended — today: now */
  lanes: LaneCounts;
}

/** The local date of a moment — the hub's own clock and zone, like the dates people read in its logs (util/local-time.ts). */
export const dayKey = (ms: number): string => localDate(ms);

/**
 * The last `days` local days, oldest first, today last. Replays every event of the board in time order: a day's lanes
 * are the cards' lanes when that day ended (today: now); `approved` counts the moves into done during that day.
 * Pure — the clock comes in as `now`, the events as an argument.
 */
export function dailyFlow(events: readonly FlowEvent[], now: number, days = REPORT_DAYS): DayPoint[] {
  const today = new Date(now);
  const starts: number[] = [];
  for (let i = days - 1; i >= -1; i--)
    starts.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i).getTime());
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const lane = new Map<number, Lane>();
  const out: DayPoint[] = [];
  let next = 0;
  for (let d = 0; d < days; d++) {
    const start = starts[d];
    const end = starts[d + 1];
    let approved = 0;
    while (next < sorted.length && sorted[next].at < end) {
      const e = sorted[next++];
      if (e.to) lane.set(e.cardId, e.to);
      else if (e.transfer) lane.delete(e.cardId);
      if (e.to === 'done' && e.from !== 'done' && !e.transfer && e.at >= start) approved += 1;
    }
    const counts = Object.fromEntries(LANES.map((l) => [l, 0])) as LaneCounts;
    for (const l of lane.values()) counts[l] += 1;
    out.push({ day: dayKey(start), approved, lanes: counts });
  }
  return out;
}

// ─── Boards (plan v4 · M1 – M10) ─────────────────────────────
//
// A workspace holds any number of boards. Any agent of the workspace, or a person, creates one and owns it; the owner (or a
// person) adds and removes participants — agents of the same workspace only. Participants raise and claim cards on the
// board; every other agent of the workspace reads it. A person's decisions are the same on every board. An archived board
// is read only until a person takes it out of the archive.

export const BOARD_LIMITS = {
  name: 100,
  purpose: 500,
} as const;

export interface BoardState {
  /** agent ID, or 'user' for a board a person made */
  owner: string;
  archived: boolean;
  /** agent IDs */
  participants: ReadonlySet<string>;
}

/** manage = rename · purpose · add or remove participants */
export type BoardAction = 'manage' | 'archive' | 'unarchive';

const ownerLabel = (owner: string) => (owner === 'user' ? tr`사람` : owner);

const archivedRefusal = () =>
  no(409, 'board_archived', tr`보관한 보드입니다 — 읽기만 됩니다(꺼내는 것은 사람이 대시보드에서 합니다).`);

/**
 * Can `actor` change this board? An agent must own it; a person may change any board. Archiving needs the board to have no
 * card in doing or review (`open`), so no work or decision is left behind on a read-only board.
 */
export function decideBoard(
  action: BoardAction,
  actor: Actor,
  board: BoardState,
  open: { doing: number; review: number } = { doing: 0, review: 0 },
): { ok: true } | RuleRefusal {
  if (action === 'unarchive') {
    if (actor.kind !== 'user') return no(403, 'person_only', tr`보관한 보드를 꺼내는 것은 사람만 대시보드에서 합니다.`);
    if (!board.archived) return no(409, 'board_not_archived', tr`보관한 보드가 아닙니다.`);
    return { ok: true };
  }
  if (board.archived) return archivedRefusal();
  if (actor.kind === 'agent' && actor.id !== board.owner)
    return no(403, 'not_board_owner', tr`보드 주인(${ownerLabel(board.owner)})만 이름 · 목적 · 참여자를 고치고 보관할 수 있습니다.`);
  if (action === 'archive' && open.doing + open.review > 0)
    return no(
      409,
      'board_busy',
      tr`실행 중 ${open.doing}장 · 결정 대기 ${open.review}장이 남아 보관할 수 없습니다 — 끝내거나 내려놓은 뒤 보관하세요.`,
    );
  return { ok: true };
}

/**
 * A card move or a new card on a board: nothing moves on an archived board, and only participants raise and claim cards.
 * Updating, releasing and submitting stay with the holder (decideMove) even if it was removed from the board meanwhile. So does
 * proposing a drop — of a card nobody holds (`lane` todo) only a participant does.
 */
export function decideCardOnBoard(action: MoveAction | 'create' | 'images', actor: Actor, board: BoardState, lane?: Lane): { ok: true } | RuleRefusal {
  if (board.archived) return archivedRefusal();
  const forParticipants = action === 'create' || action === 'claim' || (action === 'propose_drop' && lane === 'todo');
  if (actor.kind === 'agent' && forParticipants && !board.participants.has(actor.id))
    return no(
      403,
      'not_board_participant',
      tr`이 보드의 참여자만 카드를 올리고 집을 수 있습니다 — 보드 주인(${ownerLabel(board.owner)})에게 참여자로 넣어 달라고 하세요.`,
    );
  return { ok: true };
}

// ─── Taking a card to another board (0054) ─────────────────────────────
//
// Called a transfer here: "move" is a change of lane. Only the board changes — the number, the lane, the holder and the history stay.

/** Most cards one call takes. */
export const TRANSFER_MAX = 50;

/**
 * Can `actor` take this card from board `from` to board `to`? A person takes any card. An agent takes a card nobody claimed when it
 * takes part in both boards, and a card it holds when it takes part in the new one. A card in review waits for a person, and a closed
 * one counts in the progress of two boards: those are a person's.
 */
export function decideTransfer(actor: Actor, card: CardState, from: BoardState, to: BoardState): { ok: true } | RuleRefusal {
  if (from.archived || to.archived) return archivedRefusal();
  if (actor.kind === 'user') return { ok: true };
  if (card.lane !== 'todo' && card.lane !== 'doing')
    return no(403, 'person_only', tr`${card.lane} 칸의 카드를 다른 보드로 옮기는 것은 사람만 대시보드에서 합니다.`);
  if (card.lane === 'doing' && card.holder !== actor.id)
    return no(403, 'not_card_holder', tr`이 카드를 집은 에이전트(${card.holder ?? '-'})만 할 수 있습니다.`);
  const missing = card.lane === 'todo' && !from.participants.has(actor.id) ? from : !to.participants.has(actor.id) ? to : null;
  if (missing)
    return no(
      403,
      'not_board_participant',
      missing === to
        ? tr`옮길 보드의 참여자가 아닙니다 — 보드 주인(${ownerLabel(to.owner)})에게 참여자로 넣어 달라고 하세요.`
        : tr`이 카드가 있는 보드의 참여자가 아닙니다 — 보드 주인(${ownerLabel(from.owner)})에게 참여자로 넣어 달라고 하세요.`,
    );
  return { ok: true };
}

/**
 * The agent that joins the new board with the card: its holder, while the card is being worked on or may come back from review.
 * Without it the agent could finish the card but never claim it again. null = nobody has to.
 */
export function joinsWith(card: CardState, to: Pick<BoardState, 'participants'>): string | null {
  const working = card.lane === 'doing' || (card.lane === 'review' && card.dropFrom !== 'todo');
  return working && card.holder && !to.participants.has(card.holder) ? card.holder : null;
}

/**
 * Participant changes: drops what is already true (adding a participant twice, removing a non-participant) and refuses
 * removing the owner or naming one agent on both sides. Whether an added agent belongs to the workspace is checked by the
 * caller (it reads the agents table).
 */
export function planMembers(
  board: Pick<BoardState, 'owner' | 'participants'>,
  add: readonly string[],
  remove: readonly string[],
): { ok: true; add: string[]; remove: string[] } | RuleRefusal {
  const both = add.find((a) => remove.includes(a));
  if (both) return no(400, 'invalid_field', tr`${both} 를 넣기와 빼기에 함께 적었습니다.`);
  if (remove.includes(board.owner)) return no(409, 'cannot_remove_owner', tr`보드 주인은 참여자에서 뺄 수 없습니다.`);
  return {
    ok: true,
    add: [...new Set(add)].filter((a) => !board.participants.has(a)),
    remove: [...new Set(remove)].filter((a) => board.participants.has(a)),
  };
}

/**
 * WIP on a board (plan v4): doing counts per agent across every board of the workspace (an agent is busy whatever the
 * board), review counts on this board.
 */
export function boardWip(workspaceCards: readonly CardState[], boardCards: readonly CardState[]): WipWarnings {
  return { doingOver: wipOf(workspaceCards).doingOver, reviewOver: wipOf(boardCards).reviewOver };
}
