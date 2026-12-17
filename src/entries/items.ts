// Items of an entry (decided · pending · next_actions) and their numbers — one entry carries on the items of the one before it
// without writing them again.
//
// Why (measured on 117 handoffs, 2026-12-07 ~ 12-17): 27% of the text in these fields was the previous entry's text word for word and
// another 34% the same text with a changed status (about 10% of it newly written). A warning about it (repeat.ts) changed nothing,
// so there is now a way not to write it at all.
//
// Rules:
//   ① An item is a string, as before, or an object. An entry with strings only is stored and returned byte for byte as before.
//   ② The number of an item is the place where it was first written: `1569.p3` = 3rd item of `pending` in entry #1569 (d = decided ·
//      p = pending · n = next_actions · from 1). Entries can be neither deleted nor edited (drizzle/0027), so a number never moves and
//      items of older entries have one too. An item keeps its number however many entries carry it.
//   ③ `{same}` carries an item on · `{id, text}` writes its text anew under the same number · `now` = its status in one line.
//      now · turn · ask that are not given continue from the item's newest state; an empty string removes one.
//   ④ What is stored is resolved: `{same: <number>, at?: <place of the text when it was rewritten later>, now?, turn?, ask?}` — so reading
//      never walks a chain, and the size checked before storing (fit.ts) stays true: the text it points to cannot change.
//   ⑤ A wrong number is refused before anything is written. A right-looking number of another item cannot be caught here — the response
//      shows the beginning of every carried item instead.
// Pure: entries are read through ItemStore (read.ts).
import { tr } from '../i18n';
import { similarity, REPEAT_SIMILAR } from './repeat';
import { ROW_TEXT_HEAD } from '../tools/response-budget';

export const ITEM_FIELDS = ['decided', 'pending', 'next_actions'] as const;
export type ItemField = (typeof ITEM_FIELDS)[number];
/** Items that stay open until an entry closes them */
const OPEN_FIELDS = ['pending', 'next_actions'] as const;
const LETTER: Record<ItemField, string> = { decided: 'd', pending: 'p', next_actions: 'n' };
const FIELD_OF: Record<string, ItemField> = { d: 'decided', p: 'pending', n: 'next_actions' };

/** Longest `now` and `ask` — one or two lines, not a second body */
export const ITEM_LINE_MAX = 500;
/** Longest `turn` — a role name */
export const ITEM_TURN_MAX = 64;
/** How much of a carried item's text the receiver gets with the entry; the rest through get_entry(items) */
export const ITEM_HEAD = ROW_TEXT_HEAD;
/** Most numbers listed in changes.missing */
const MISSING_MAX = 50;
/** Most text pairs compared when counting changes against items written as plain text */
const MATCH_PAIR_CAP = 1_000;

/** An item as an agent writes it */
export type ItemInput =
  | string
  | { text?: string; same?: string; id?: string; now?: string; turn?: string; ask?: string; closes?: string[] };
/** An item as it is stored (rule ④) */
export type StoredItem =
  | string
  | { text?: string; same?: string; at?: string; id?: string; now?: string; turn?: string; ask?: string; closes?: string[] };

/** The columns of an entry this file needs */
export interface ItemEntry {
  id: number;
  workspaceId: string;
  kind: string;
  toRole: string;
  decided: string | null;
  pending: string | null;
  nextActions: string | null;
}
export interface ItemStore {
  load(id: number): ItemEntry | undefined;
  /** The entry just before this one for the same workspace · kind · to_role */
  previousOf(e: Pick<ItemEntry, 'id' | 'workspaceId' | 'kind' | 'toRole'>): ItemEntry | undefined;
  /** Entries of the workspace newer than `afterId`, newest first — stops after a bounded number */
  newerThan(workspace: string, afterId: number): Iterable<ItemEntry>;
}

export interface ItemRef {
  entry: number;
  field: ItemField;
  index: number;
  /** Canonical form, without '#' */
  ref: string;
}

const REF = /^#?([1-9]\d{0,14})\.([dpn])([1-9]\d{0,4})$/;
export function parseRef(s: unknown): ItemRef | null {
  const m = typeof s === 'string' ? REF.exec(s.trim()) : null;
  return m ? { entry: Number(m[1]), field: FIELD_OF[m[2]], index: Number(m[3]), ref: `${m[1]}.${m[2]}${m[3]}` } : null;
}
export const refOf = (entry: number, field: ItemField, index: number): string => `${entry}.${LETTER[field]}${index}`;

/** Lists already parsed, per entry row — an entry is looked at item by item, and its JSON can be tens of kilobytes */
const parsed = new WeakMap<ItemEntry, Partial<Record<ItemField, unknown[] | null>>>();
/** The stored items of one field — null when the field is empty or is not a list */
function listOf(e: ItemEntry, field: ItemField): unknown[] | null {
  let lists = parsed.get(e);
  if (!lists) parsed.set(e, (lists = {}));
  const known = lists[field];
  if (known !== undefined) return known;
  const raw = field === 'decided' ? e.decided : field === 'pending' ? e.pending : e.nextActions;
  let list: unknown[] | null = null;
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(v)) list = v;
  } catch {
    /* not a list — as if empty */
  }
  return (lists[field] = list);
}
type ItemObject = Exclude<StoredItem, string>;
const asObject = (v: unknown): ItemObject | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as ItemObject) : null);

/** Does this entry use numbered items? — if not, it is returned exactly as before (rule ①) */
export const usesNumbers = (e: ItemEntry): boolean => ITEM_FIELDS.some((f) => (listOf(e, f) ?? []).some((x) => asObject(x) !== null));

/** The newest known state of an item — `at` = the place that holds its text */
interface ItemState {
  id: string;
  at: string;
  now?: string;
  turn?: string;
  ask?: string;
}

/** The state written at one place — null when there is no item with a text there */
function stateAt(e: ItemEntry, field: ItemField, index: number): ItemState | null {
  const raw = listOf(e, field)?.[index - 1];
  const slot = refOf(e.id, field, index);
  if (typeof raw === 'string') return { id: slot, at: slot };
  const o = asObject(raw);
  if (!o || (o.same === undefined && typeof o.text !== 'string')) return null;
  const line = { ...(o.now ? { now: o.now } : {}), ...(o.turn ? { turn: o.turn } : {}), ...(o.ask ? { ask: o.ask } : {}) };
  return o.same !== undefined ? { id: o.same, at: o.at ?? o.same, ...line } : { id: o.id ?? slot, at: slot, ...line };
}

/** Every item of an entry by number (an item number can stand only once in an entry) */
function statesOf(e: ItemEntry, fields: readonly ItemField[]): Map<string, ItemState> {
  const out = new Map<string, ItemState>();
  for (const f of fields) {
    (listOf(e, f) ?? []).forEach((_, i) => {
      const s = stateAt(e, f, i + 1);
      if (s) out.set(s.id, s);
    });
  }
  return out;
}

/** The text an item points to */
function textAt(at: string, store: Pick<ItemStore, 'load'>): string {
  const r = parseRef(at);
  const e = r && store.load(r.entry);
  const raw = r && e ? listOf(e, r.field)?.[r.index - 1] : undefined;
  return typeof raw === 'string' ? raw : (asObject(raw)?.text ?? '');
}

// ─── writing ────────────────────────────────────────────────

export interface ItemError {
  code: 'item_invalid' | 'item_not_found' | 'item_duplicate' | 'entry_workspace_mismatch';
  message: string;
  /** Where it was written, e.g. pending[2] */
  where: string;
}
export type ResolvedItems =
  | { ok: true; items: Partial<Record<ItemField, StoredItem[]>> }
  | { ok: false; error: ItemError };

/** Checks what an agent wrote and resolves the numbers — writes nothing (rule ⑤) */
export function resolveItems(
  input: Partial<Record<ItemField, readonly ItemInput[] | undefined>>,
  workspace: string,
  store: ItemStore,
): ResolvedItems {
  const fail = (code: ItemError['code'], at: string, message: string): ResolvedItems => ({ ok: false, error: { code, message, where: at } });
  const carried: { field: ItemField; i: number; o: Exclude<ItemInput, string>; birth: ItemRef; found: ItemState }[] = [];
  const closes = new Map<string, string>(); // number → where
  const seen = new Set<string>();
  const out: Partial<Record<ItemField, StoredItem[]>> = {};

  /** The number an agent wrote → the item it names */
  const lookUp = (written: string, at: string): { ok: true; state: ItemState; birth: ItemRef } | { ok: false; result: ResolvedItems } => {
    const r = parseRef(written);
    if (!r) return { ok: false, result: fail('item_invalid', at, tr`${at}: 항목 번호 "${written.slice(0, 40)}" 의 꼴이 틀립니다 — <entry_id>.<칸><순서> (예 1569.p3 · p=pending · d=decided · n=next_actions).`) };
    const e = store.load(r.entry);
    if (e && e.workspaceId !== workspace) {
      return { ok: false, result: fail('entry_workspace_mismatch', at, tr`${at}: 항목 ${r.ref} 는 워크스페이스 ${workspace} 의 엔트리가 아닙니다.`) };
    }
    const state = e ? stateAt(e, r.field, r.index) : null;
    if (!state) return { ok: false, result: fail('item_not_found', at, tr`${at}: 항목 ${r.ref} 가 없습니다.`) };
    return { ok: true, state, birth: parseRef(state.id) ?? r };
  };

  for (const field of ITEM_FIELDS) {
    const list = input[field];
    if (!list) continue;
    out[field] = [];
    for (const [i, x] of list.entries()) {
      const at = `${field}[${i}]`;
      if (typeof x === 'string') {
        out[field].push(x);
        continue;
      }
      const open = field !== 'decided';
      const bad = shapeError(x, open);
      if (bad) return fail('item_invalid', at, `${at}: ${bad}`);

      const written = x.same ?? x.id;
      if (written === undefined) {
        out[field].push({ ...(x.text !== undefined ? { text: x.text } : {}), ...lines(x) });
      } else {
        const got = lookUp(written, at);
        if (!got.ok) return got.result;
        if ((got.birth.field !== 'decided') !== open) {
          return fail('item_invalid', at, open
            ? tr`${at}: ${got.state.id} 는 decided 항목입니다 — pending · next_actions 에는 p · n 번호만 잇습니다.`
            : tr`${at}: ${got.state.id} 는 열린 항목입니다 — decided 에는 d 번호만 잇습니다(끝난 항목은 closes).`);
        }
        if (seen.has(got.state.id)) return fail('item_duplicate', at, tr`${at}: 항목 ${got.state.id} 가 이 엔트리에 두 번 나옵니다.`);
        seen.add(got.state.id);
        out[field].push({}); // filled below, once the newest state of every carried item is known
        carried.push({ field, i, o: x, birth: got.birth, found: got.state });
      }
      if (x.closes?.length) {
        const ids: string[] = [];
        for (const c of x.closes) {
          const got = lookUp(c, at);
          if (!got.ok) return got.result;
          if (got.birth.field === 'decided') return fail('item_invalid', at, tr`${at}: closes 에는 pending · next_actions 항목(p · n)만 적습니다 — ${got.state.id}.`);
          if (closes.has(got.state.id)) return fail('item_duplicate', at, tr`${at}: 항목 ${got.state.id} 가 이 엔트리에 두 번 나옵니다.`);
          closes.set(got.state.id, at);
          ids.push(got.state.id);
        }
        const last = out[field][out[field].length - 1] as ItemObject;
        last.closes = ids;
      }
    }
  }
  for (const [id, at] of closes) if (seen.has(id)) return fail('item_duplicate', at, tr`${at}: 항목 ${id} 를 잇기도 하고 닫기도 했습니다.`);

  const newest = newestStates(carried, workspace, store);
  for (const c of carried) {
    const s = newest.get(c.found.id) ?? c.found;
    const line = lines({ now: c.o.now ?? s.now, turn: c.o.turn ?? s.turn, ask: c.o.ask ?? s.ask });
    const closed = (out[c.field]![c.i] as ItemObject).closes;
    out[c.field]![c.i] = {
      ...(c.o.same !== undefined ? { same: s.id, ...(s.at !== s.id ? { at: s.at } : {}) } : { id: s.id, text: c.o.text }),
      ...line,
      ...(closed ? { closes: closed } : {}),
    };
  }
  return { ok: true, items: out };
}

/** What is wrong with an object item — null when nothing is */
function shapeError(x: Exclude<ItemInput, string>, open: boolean): string | null {
  if (x.same !== undefined && (x.id !== undefined || x.text !== undefined)) return tr`same 은 글 없이 적습니다 — 글을 바꾸려면 {id, text}.`;
  if (x.id !== undefined && x.text === undefined) return tr`id 에는 바꿀 글(text)이 있어야 합니다 — 그대로 이으려면 {same}.`;
  if (x.text !== undefined && !x.text.trim()) return tr`text 가 비었습니다.`;
  if (!open && (x.turn !== undefined || x.ask !== undefined)) return tr`turn · ask 는 pending · next_actions 에만 적습니다.`;
  if (open && x.closes !== undefined) return tr`closes 는 decided 에만 적습니다.`;
  if (x.same === undefined && x.text === undefined && !x.closes?.length) return tr`text · same · id 가운데 하나가 있어야 합니다.`;
  for (const [k, max] of [['now', ITEM_LINE_MAX], ['ask', ITEM_LINE_MAX], ['turn', ITEM_TURN_MAX]] as const) {
    if ((x[k]?.length ?? 0) > max) return tr`${k} 는 ${max}자까지입니다(지금 ${x[k]!.length}자).`;
  }
  return null;
}

/** now · turn · ask that say something (an empty string removes one — rule ③) */
function lines(x: { now?: string; turn?: string; ask?: string }): { now?: string; turn?: string; ask?: string } {
  const out: { now?: string; turn?: string; ask?: string } = {};
  for (const k of ['now', 'turn', 'ask'] as const) {
    const v = x[k]?.trim();
    if (v) out[k] = v;
  }
  return out;
}

/** The newest state of each carried item in the workspace — the state at its number when no newer entry has it */
function newestStates(carried: ReadonlyArray<{ birth: ItemRef; found: ItemState }>, workspace: string, store: ItemStore): Map<string, ItemState> {
  const out = new Map<string, ItemState>();
  const left = new Map(carried.map((c) => [c.found.id, c.birth.entry]));
  if (!left.size) return out;
  for (const e of store.newerThan(workspace, Math.min(...left.values()))) {
    const states = statesOf(e, ITEM_FIELDS);
    for (const id of left.keys()) {
      const s = states.get(id);
      if (!s) continue;
      out.set(id, s);
      left.delete(id);
    }
    if (!left.size) break;
  }
  return out;
}

// ─── reading ────────────────────────────────────────────────

/** An item as it is returned */
export interface ItemView {
  id: string;
  text?: string;
  /** Length of the whole text — only when `text` is cut */
  chars?: number;
  now?: string;
  turn?: string;
  ask?: string;
  closes?: string[];
  /** The entry that holds the text, when it is another one (dashboard only) */
  from?: number;
}

function cut(text: string): { text: string; chars?: number } {
  const cps = [...text];
  return cps.length > ITEM_HEAD ? { text: cps.slice(0, ITEM_HEAD).join('') + '…', chars: text.length } : { text };
}

/** Items with their numbers and texts. A carried item has the beginning of its text (`full` = all of it). */
export function viewItems(e: ItemEntry, field: ItemField, store: Pick<ItemStore, 'load'>, full = false): ItemView[] | null {
  const list = listOf(e, field);
  if (!list) return null;
  return list.map((raw, i): ItemView => {
    const slot = refOf(e.id, field, i + 1);
    if (typeof raw === 'string') return { id: slot, text: raw };
    const o = asObject(raw);
    if (!o) return { id: slot, text: JSON.stringify(raw) };
    const rest = lines(o);
    const closes = o.closes ? { closes: o.closes } : {};
    if (o.same === undefined) return { id: o.id ?? slot, ...(o.text !== undefined ? { text: o.text } : {}), ...rest, ...closes };
    const at = o.at ?? o.same;
    const text = textAt(at, store);
    return { id: o.same, ...(full ? { text, from: parseRef(at)?.entry } : cut(text)), ...rest, ...closes };
  });
}

/** Nearly the same text, as the repeat warning sees it — lengths too far apart cannot be, so they are not compared */
const nearlySame = (a: string, b: string): boolean =>
  (2 * Math.min(a.length, b.length)) / (a.length + b.length || 1) >= REPEAT_SIMILAR && similarity(a, b) >= REPEAT_SIMILAR;

/** Full text of every item of one field — what the repeat warning compares with */
export const itemTexts = (e: ItemEntry, field: ItemField, store: Pick<ItemStore, 'load'>): string[] =>
  (viewItems(e, field, store, true) ?? []).flatMap((x) => (x.text === undefined ? [] : [x.text]));

/** What changed since the previous entry of the same role — open items (pending · next_actions) only */
export interface ItemChanges {
  previous: number | null;
  new: number;
  updated: number;
  same: number;
  closed: number;
  /** Open items of the previous entry that this one neither carries on nor closes */
  missing: string[];
  /** How many more there are than `missing` lists */
  missing_more?: number;
}

export function itemChanges(e: ItemEntry, store: ItemStore): ItemChanges {
  const prev = store.previousOf(e);
  const before = prev ? statesOf(prev, OPEN_FIELDS) : new Map<string, ItemState>();
  const now = statesOf(e, OPEN_FIELDS);
  const closed = new Set((listOf(e, 'decided') ?? []).flatMap((x) => asObject(x)?.closes ?? []));
  const out: ItemChanges = { previous: prev?.id ?? null, new: 0, updated: 0, same: 0, closed: closed.size, missing: [] };

  const fresh: ItemState[] = [];
  for (const s of now.values()) {
    const b = before.get(s.id);
    if (!b) fresh.push(s);
    else if (b.at === s.at && b.now === s.now && b.turn === s.turn && b.ask === s.ask) out.same++;
    else out.updated++;
  }
  // An entry may carry some items by number and write others out again — the same text is not a new item, nor is the old one missing
  const left = new Map([...before.values()].filter((b) => !now.has(b.id) && !closed.has(b.id)).map((b) => [b.id, textAt(b.at, store)]));
  const fuzzy = fresh.length * left.size <= MATCH_PAIR_CAP;
  for (const s of fresh) {
    const text = textAt(s.at, { load: (id) => (id === e.id ? e : store.load(id)) });
    const hit = [...left].find(([, t]) => t === text) ?? (fuzzy ? [...left].find(([, t]) => nearlySame(t, text)) : undefined);
    if (!hit) {
      out.new++;
      continue;
    }
    left.delete(hit[0]);
    if (hit[1] === text && !s.now && !s.turn && !s.ask) out.same++;
    else out.updated++;
  }
  const missing = [...left.keys()];
  out.missing = missing.slice(0, MISSING_MAX);
  if (missing.length > MISSING_MAX) out.missing_more = missing.length - MISSING_MAX;
  return out;
}

/** Chosen items in full — by number, or by place in this entry (`p3`). `unmatched` is always there, even when empty. */
export function pickItems(e: ItemEntry, wanted: readonly string[], store: Pick<ItemStore, 'load'>): { items: ItemView[]; unmatched: string[] } {
  const byRef = new Map<string, ItemView>();
  for (const f of ITEM_FIELDS) {
    (viewItems(e, f, store, true) ?? []).forEach((v, i) => {
      const { from: _from, ...item } = v;
      byRef.set(v.id, item);
      byRef.set(refOf(e.id, f, i + 1), item);
    });
  }
  const items = new Set<ItemView>();
  const unmatched: string[] = [];
  for (const w of wanted) {
    const t = w.trim();
    const hit = byRef.get(parseRef(t)?.ref ?? `${e.id}.${t}`);
    if (hit) items.add(hit);
    else unmatched.push(w);
  }
  return { items: [...items], unmatched };
}
