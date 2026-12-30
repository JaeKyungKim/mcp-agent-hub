// The rules of an app: what is on the screen, and what a tap, a typed text and time change. Nothing moves by itself: whoever shows the app lets
// the time go by (`pass`).
//
// `see` works out everything that depends on a value — which parts are there, what their words are, which can be pressed. The drawing takes it
// from here and decides nothing, so what a person sees is what the demo and the hub saw.
import { comesTrue } from './chance';
import { MOST_WAITS } from './steps';
import { copyRow, fill, from, holds, MOST_CHARS, onlyNumber, placeOn, pressedAt, product, slotName, suits, sum, worth } from './values';
import type { Act, AppDoc, AppState, AppWaiting, HubTab, LogLine, Part, Row, Screen, Spot, Value } from './types';
import type { Note } from './words';

/** A list stops growing here, so that a moment stays small enough to store */
export const MOST_ROWS = 200;
const LOG_LINES = 300;

/** A part as it stands now */
export interface Seen {
  part: Part;
  /** what a tap and the demo call it — in a repeated part with the number of the item: "card-2" */
  id?: string;
  /** the words of a text, button, tag or image, and the hint of an input, with the values filled in */
  text?: string;
  /** what has been typed into an input */
  value?: string;
  /** drawn faint, cannot be pressed or typed into */
  dim: boolean;
  /** can be pressed now */
  live: boolean;
  /** of a part that has `picked`: shown as the one that has been chosen */
  picked?: boolean;
  /** of a pin: where its middle is on the picture */
  at?: Spot;
  /** what stands inside a row or col, and the pins on a picture */
  kids: Seen[];
  /** the item it was repeated for, its list, and which one it is, counted from 1 */
  row?: Row;
  item?: [list: string, n: number];
}

export interface View {
  screen: Screen;
  body: Seen | null;
  foot: Seen | null;
  /** the window in front — while there is one, only its parts can be pressed */
  over: Seen | null;
  toast: string | null;
  /** badge numbers of the hub's menu */
  badges: Partial<Record<HubTab, number>>;
}

/** `demo` = it is going to be worked by the orders of its demo: nothing is left to chance. Whoever takes it over sets `st.demo` to false. */
export function newApp(doc: AppDoc, seed = 7, demo = false): AppState {
  const data = Object.fromEntries(Object.entries(doc.data ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(copyRow) : v]));
  return { screen: doc.start, seen: [doc.start], data, toast: null, taps: 0, log: [], seed, demo, miss: 0, waits: [] };
}

export const screenOf = (doc: AppDoc, st: AppState): Screen => {
  const s = doc.screens.find((x) => x.id === st.screen);
  if (!s) throw new Error(`no screen "${st.screen}"`);
  return s;
};

const listOf = (st: AppState, name: string): Row[] => {
  const v = Object.hasOwn(st.data, name) ? st.data[name] : undefined;
  return Array.isArray(v) ? v : [];
};

/** The part, or one copy for every item of its list, or nothing. Inside a copy the values of the item come before those of the app; inside
 *  something faint everything is faint. */
function seeAll(st: AppState, p: Part, faint = false, item?: { row: Row; list: string; n: number }): Seen[] {
  const get = from(item?.row, st.data);
  if (!suits(p, get)) return [];
  const dim = faint || (p.dim !== undefined && holds(p.dim, get));
  const { each } = p;
  if (each !== undefined) return listOf(st, each).flatMap((row, i) => (p.show ? seeAll(st, p.show, dim, { row, list: each, n: i + 1 }) : []));
  const words = p.text ?? p.button ?? p.tag ?? p.image ?? p.input;
  return [
    {
      part: p,
      ...(p.id === undefined ? {} : { id: item ? `${p.id}-${item.n}` : p.id }),
      ...(words === undefined ? {} : { text: fill(words, get) }),
      ...(p.input === undefined ? {} : { value: fill(p.value ?? '', get) }),
      dim,
      live: Boolean(p.tap && p.id) && !dim,
      ...(p.picked === undefined ? {} : { picked: holds(p.picked, get) }),
      ...(p.at === undefined ? {} : { at: [placeOn(p.at[0], get), placeOn(p.at[1], get)] as Spot }),
      kids: (p.row ?? p.col ?? p.pins ?? []).flatMap((k) => seeAll(st, k, dim, item)),
      ...(item ? { row: item.row, item: [item.list, item.n] as [string, number] } : {}),
    },
  ];
}

/** The window that is in front of the screen now */
export const frontOf = (doc: AppDoc, st: AppState): Part | undefined => screenOf(doc, st).over?.find((o) => suits(o, from(st.data)));

/** The screen as it stands now */
export function see(doc: AppDoc, st: AppState): View {
  const screen = screenOf(doc, st);
  const one = (p: Part | undefined) => (p ? (seeAll(st, p)[0] ?? null) : null);
  const get = from(st.data);
  const badges: View['badges'] = {};
  for (const [tab, name] of Object.entries(doc.badges ?? {})) badges[tab as HubTab] = Number(worth(`{${name}}`, get)) || 0;
  return { screen, body: one(screen.body), foot: one(screen.foot), over: one(frontOf(doc, st)), toast: st.toast, badges };
}

/** Every part of a view that can be reached now, in drawing order */
export function* reach(v: View): Generator<Seen> {
  const walk = function* (s: Seen | null): Generator<Seen> {
    if (!s) return;
    yield s;
    for (const k of s.kids) yield* walk(k);
  };
  if (v.over) yield* walk(v.over);
  else {
    yield* walk(v.body);
    yield* walk(v.foot);
  }
}

const log = (st: AppState, line: LogLine): void => {
  st.log.push(line);
  if (st.log.length > LOG_LINES) st.log.shift();
};
const nameOf = (s: Screen): string => s.name ?? s.id;

function goTo(doc: AppDoc, st: AppState, id: string): void {
  st.screen = id;
  if (!st.seen.includes(id)) st.seen.push(id);
  log(st, { note: ['screen', nameOf(screenOf(doc, st))] });
}

export type Outcome = { ok: true } | { ok: false; why: Note };

/** What has been pressed in an app that is being worked: "<screen> <part>", a repeated part once for all its items. For the hub, which tells what a
 *  demo has never pressed (./review). No part of the moment: it changes nothing. */
const pressed = new WeakMap<AppState, Set<string>>();
export const pressedIn = (st: AppState): ReadonlySet<string> => pressed.get(st) ?? new Set();

/** Presses the part called `id`, or a menu of the hub's frame ("nav-kanban"). `spot` = where, on a picture: in its middle unless it is said. */
export function tap(doc: AppDoc, st: AppState, id: string, spot: Readonly<Spot> = [50, 50]): Outcome {
  const v = see(doc, st);
  const menu = doc.device === 'hub' && !v.over && id.startsWith('nav-') ? doc.screens.find((s) => s.tab === id.slice(4)) : undefined;
  const hit = menu ? undefined : [...reach(v)].filter((s) => s.id === id && s.part.tap).at(-1);
  if (!menu && !hit) return { ok: false, why: ['notOnScreen', nameOf(v.screen), id] };
  if (hit && !hit.live) return { ok: false, why: ['faint', id] };
  st.taps += 1;
  st.toast = null;
  if (menu) goTo(doc, st, menu.id);
  if (hit?.part.id !== undefined) pressed.set(st, (pressed.get(st) ?? new Set()).add(`${v.screen.id} ${hit.part.id}`));
  if (hit) act(doc, st, hit.part.tap ?? [], { ...(hit.item && { item: hit.item }), ...(hit.part.image !== undefined && { at: [pressedAt(spot[0]), pressedAt(spot[1])] }) });
  judge(st);
  return { ok: true };
}

/** What was pressed, for the steps that come of it — also for those that come later */
type By = Pick<AppWaiting, 'item' | 'at'>;
const rowOf = (st: AppState, by: By): Row | undefined => (by.item ? listOf(st, by.item[0])[by.item[1] - 1] : undefined);

function act(doc: AppDoc, st: AppState, steps: Act[], by: By): void {
  const row = rowOf(st, by);
  const get = from(by.at && { '@x': by.at[0], '@y': by.at[1] }, row, st.data);
  // inside a repeated part a name of the item is the item's, for writing as for reading
  const home = (k: string): Record<string, Value | Row[]> => (row && Object.hasOwn(row, k) ? row : st.data);
  for (const e of steps) {
    if ('go' in e) goTo(doc, st, e.go);
    else if ('set' in e) {
      const next = Object.entries(e.set).map(([k, x]): [string, Value] => [k, worth(x, get)]);
      for (const [k, x] of next) home(k)[k] = x;
    } else if ('add' in e) {
      for (const [k, x] of Object.entries(e.add)) {
        if (typeof x !== 'object') home(k)[k] = sum(home(k)[k], typeof x === 'number' ? x : product(x, get));
        else if (listOf(st, k).length < MOST_ROWS) listOf(st, k).push(Object.fromEntries(Object.entries(x).map(([n, y]) => [n, worth(y, get)])));
        else log(st, { note: ['listFull', k, MOST_ROWS] });
      }
    } else if ('toast' in e) {
      st.toast = fill(e.toast, get);
      log(st, { note: ['told', st.toast] });
    } else if ('chance' in e) {
      const hit = comesTrue(st, e.chance);
      log(st, { note: [hit ? 'cameTrue' : 'cameNot', Math.round(e.chance * 1000) / 10] });
      act(doc, st, hit ? e.do : (e.else ?? []), by);
    } else if ('wait' in e) putOff(st, e, by);
  }
}

// ─── later ─────────────────────────────────────────────

function putOff(st: AppState, { wait, if: only, unless, do: steps }: Extract<Act, { wait: number }>, by: By): void {
  st.waits ??= [];
  if (st.waits.length >= MOST_WAITS) return log(st, { note: ['waitsFull', MOST_WAITS] });
  // of what was pressed only this: `by` may be another wait, with a time and steps of its own
  const { item, at } = by;
  st.waits.push({ left: wait, secs: wait, ...(only === undefined ? {} : { if: only }), ...(unless === undefined ? {} : { unless }), do: steps, ...(item && { item }), ...(at && { at }) });
}

/** The moment its condition does not hold any more, nothing comes of a wait */
function judge(st: AppState): void {
  if (st.waits?.length) st.waits = st.waits.filter((w) => suits(w, from(rowOf(st, w), st.data)));
}

/** Time is counted in thousandths of a second, so that it adds up however it is cut */
const ms = (secs: number): number => Math.round(secs * 1000) / 1000;

/** Seconds until something that was put off happens — null while nothing waits */
export const dueIn = (st: AppState): number | null => (st.waits?.length ? Math.max(0, st.waits.reduce((a, w) => Math.min(a, w.left), Infinity)) : null);

/** Lets `secs` seconds go by, in one piece or in many: it comes to the same. What was put off happens when it is due, in the order it is due;
 *  of two that are due together the one that was put off first. */
export function pass(doc: AppDoc, st: AppState, secs: number): AppState {
  for (let left = ms(secs > 0 ? secs : 0); ; ) {
    const by = Math.min(left, dueIn(st) ?? left);
    for (const w of st.waits ?? []) w.left = ms(w.left - by);
    left = ms(left - by);
    const w = st.waits?.find((x) => x.left <= 0);
    if (!w) return st;
    st.waits = st.waits?.filter((x) => x !== w);
    act(doc, st, w.do, w);
    judge(st);
  }
}

/** Puts a text into the input called `id`. Called for every letter a person types: the log keeps one line for one input. */
export function type(doc: AppDoc, st: AppState, id: string, text: string): Outcome {
  const v = see(doc, st);
  const hit = [...reach(v)].find((s) => s.id === id && s.part.input !== undefined);
  if (!hit) return { ok: false, why: ['noInput', nameOf(v.screen), id] };
  if (hit.dim) return { ok: false, why: ['faint', id] };
  const name = slotName(hit.part.value);
  if (!name) return { ok: false, why: ['inputUntied'] };
  const kept = (hit.part.number ? onlyNumber(text) : text).slice(0, MOST_CHARS);
  (hit.row && Object.hasOwn(hit.row, name) ? hit.row : st.data)[name] = kept;
  if (st.log.at(-1)?.id === id) st.log.pop();
  log(st, { id, note: ['typed', kept] });
  judge(st);
  return { ok: true };
}
