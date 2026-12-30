// The rules of an app: what is on the screen, and what a tap or a typed text changes. Nothing moves by itself.
//
// `see` works out everything that depends on a value — which parts are there, what their words are, which can be pressed. The drawing takes it
// from here and decides nothing, so what a person sees is what the demo and the hub saw.
import { copyRow, fill, from, holds, MOST_CHARS, slotName, sum, worth, type Get } from './values';
import type { AppDoc, AppState, HubTab, LogLine, Part, Row, Screen, Value } from './types';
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
  kids: Seen[];
  /** the item it was repeated for */
  row?: Row;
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

export function newApp(doc: AppDoc): AppState {
  const data = Object.fromEntries(Object.entries(doc.data ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(copyRow) : v]));
  return { screen: doc.start, seen: [doc.start], data, toast: null, taps: 0, log: [] };
}

export const screenOf = (doc: AppDoc, st: AppState): Screen => {
  const s = doc.screens.find((x) => x.id === st.screen);
  if (!s) throw new Error(`no screen "${st.screen}"`);
  return s;
};

const shown = (p: Part, get: Get): boolean => holds(p.if, get) && !(p.unless !== undefined && holds(p.unless, get));
const listOf = (st: AppState, name: string): Row[] => {
  const v = Object.hasOwn(st.data, name) ? st.data[name] : undefined;
  return Array.isArray(v) ? v : [];
};

/** The part, or one copy for every item of its list, or nothing. Inside a copy the values of the item come before those of the app; inside
 *  something faint everything is faint. */
function seeAll(st: AppState, p: Part, faint = false, item?: { row: Row; n: number }): Seen[] {
  const get = from(item?.row, st.data);
  if (!shown(p, get)) return [];
  const dim = faint || (p.dim !== undefined && holds(p.dim, get));
  if (p.each !== undefined) return listOf(st, p.each).flatMap((row, i) => (p.show ? seeAll(st, p.show, dim, { row, n: i + 1 }) : []));
  const words = p.text ?? p.button ?? p.tag ?? p.image ?? p.input;
  return [
    {
      part: p,
      ...(p.id === undefined ? {} : { id: item ? `${p.id}-${item.n}` : p.id }),
      ...(words === undefined ? {} : { text: fill(words, get) }),
      ...(p.input === undefined ? {} : { value: fill(p.value ?? '', get) }),
      dim,
      live: Boolean(p.tap && p.id) && !dim,
      kids: (p.row ?? p.col ?? []).flatMap((k) => seeAll(st, k, dim, item)),
      ...(item ? { row: item.row } : {}),
    },
  ];
}

/** The window that is in front of the screen now */
export const frontOf = (doc: AppDoc, st: AppState): Part | undefined => screenOf(doc, st).over?.find((o) => shown(o, from(st.data)));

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

/** Presses the part called `id`, or a menu of the hub's frame ("nav-kanban") */
export function tap(doc: AppDoc, st: AppState, id: string): Outcome {
  const v = see(doc, st);
  const menu = doc.device === 'hub' && !v.over && id.startsWith('nav-') ? doc.screens.find((s) => s.tab === id.slice(4)) : undefined;
  const hit = menu ? undefined : [...reach(v)].filter((s) => s.id === id && s.part.tap).at(-1);
  if (!menu && !hit) return { ok: false, why: ['notOnScreen', nameOf(v.screen), id] };
  if (hit && !hit.live) return { ok: false, why: ['faint', id] };
  st.taps += 1;
  st.toast = null;
  if (menu) goTo(doc, st, menu.id);
  for (const e of hit?.part.tap ?? []) {
    const row = hit?.row;
    const get = from(row, st.data);
    // inside a repeated part a name of the item is the item's, for writing as for reading
    const home = (k: string): Record<string, Value | Row[]> => (row && Object.hasOwn(row, k) ? row : st.data);
    if ('go' in e) goTo(doc, st, e.go);
    else if ('set' in e) {
      const next = Object.entries(e.set).map(([k, x]): [string, Value] => [k, worth(x, get)]);
      for (const [k, x] of next) home(k)[k] = x;
    } else if ('add' in e) {
      for (const [k, x] of Object.entries(e.add)) {
        if (typeof x === 'number') home(k)[k] = sum(home(k)[k], x);
        else if (listOf(st, k).length < MOST_ROWS) listOf(st, k).push(Object.fromEntries(Object.entries(x).map(([n, y]) => [n, worth(y, get)])));
        else log(st, { note: ['listFull', k, MOST_ROWS] });
      }
    } else if ('toast' in e) {
      st.toast = fill(e.toast, get);
      log(st, { note: ['told', st.toast] });
    }
  }
  return { ok: true };
}

/** Puts a text into the input called `id`. Called for every letter a person types: the log keeps one line for one input. */
export function type(doc: AppDoc, st: AppState, id: string, text: string): Outcome {
  const v = see(doc, st);
  const hit = [...reach(v)].find((s) => s.id === id && s.part.input !== undefined);
  if (!hit) return { ok: false, why: ['noInput', nameOf(v.screen), id] };
  if (hit.dim) return { ok: false, why: ['faint', id] };
  const name = slotName(hit.part.value);
  if (!name) return { ok: false, why: ['inputUntied'] };
  const kept = text.slice(0, MOST_CHARS);
  (hit.row && Object.hasOwn(hit.row, name) ? hit.row : st.data)[name] = kept;
  if (st.log.at(-1)?.id === id) st.log.pop();
  log(st, { id, note: ['typed', kept] });
  return { ok: true };
}
