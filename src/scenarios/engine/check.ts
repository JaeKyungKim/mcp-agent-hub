// The checks before a scenario is saved: is it well formed, and does everything it names exist. An agent cannot see the screen, so every answer
// says where and why, and how to put it right when that is not obvious.
//
// Two passes, and every mistake is told at once. The shape first (types, unknown words, sizes): what is wrong there is said, and the document
// goes on as far as it is right (`Rough`). Then the meaning, which looks at all that is left. What could not be read is unknown, not missing:
// a complaint that may only be the consequence of another one is not made. After both the engine may play the document without looking at it
// again: the test throws broken documents at this file and lets the engine play whatever it accepts.
import { MOST_ROWS } from './app';
import { cellsFrom, idOf, MOST_HELD, SIDE_DIR } from './game';
import { partsIn, placesOf, startOf } from './map';
import { orderOf } from './orders';
import { eachStep, everyStep } from './steps';
import { contrast, LEAST_CONTRAST, toneOn } from './tones';
import { isSpot, PRODUCT, slotName, SLOT } from './values';
import { DEVICES, HUB_TABS, ICONS, TONES } from './types';
import type { Act, AppDoc, Cell, Cond, Effect, GameDoc, Part, Row, ScenarioDoc, Scene, Screen, Side, Thing, Tone } from './types';
import type { Note } from './words';

export interface Problem {
  /** the place, the way the document writes it: "scenes.hall.doors[0].at" */
  at: string;
  note: Note;
}

/** What one scenario may take. The hub plays every demo when it is saved, so everything it has to loop over has an end. */
export const MOST = {
  /** enemies in one scene, with those a rule can put there */
  foes: 20,
  /** cells across and down: at 390 points, the width of a phone, a cell is still as large as its drawing */
  across: 24,
  down: 16,
  /** characters of a document, and of the objects sent with it */
  chars: 200_000,
  objectChars: 400_000,
  /** how deep parts may stand inside each other, counted in JSON levels */
  depth: 60,
  orders: 300,
  /** scenes or screens */
  places: 60,
  /** letters for the maps */
  letters: 100,
  /** items a list starts with */
  rows: 100,
  /** what one screen has to look up to be drawn: parts, conditions and values, an item of a list as often as the list can get long */
  drawn: 50_000,
  /** values that one tap changes */
  writes: 200,
  /** steps inside steps: how deep, and how many of them all in one rule */
  nested: 4,
  inside: 200,
  /** names in the condition of a wait: it is looked at whenever something changes */
  asked: 20,
  /** things a hero can use: as many as there is room for buttons beside the pad of a phone */
  uses: 3,
  /** points across and down of one drawing, and how many drawings one pose has */
  points: 64,
  frames: 60,
  /** answers in one go, and how many mistakes are looked for before the checker gives up */
  answers: 40,
  mistakes: 500,
} as const;

/** What was found, each thing once — and what became of the parts that could not be read */
class Report {
  bad: Problem[] = [];
  warn: Problem[] = [];
  private said = new Set<string>();
  /** every word of what was left out: a name in there may be the very one that seems to be missing somewhere else */
  private words = new Set<string>();
  /** the places where something was left out that says nothing about what it was meant to be */
  private blank = new Set<string>();
  /** objects with a key nobody knows — it may be the one that seems to be missing beside it */
  private odd = new WeakSet<object>();
  /** how many steps the one that is looked at stands inside of */
  inside = 0;
  /** enough is enough: a document can hold a hundred thousand mistakes */
  get full(): boolean {
    return this.bad.length >= MOST.mistakes;
  }
  no(at: string, note: Note): void {
    if (!this.full && this.first(at, note)) this.bad.push({ at, note });
  }
  note(at: string, note: Note): void {
    if (this.warn.length < MOST.answers && this.first(at, note)) this.warn.push({ at, note });
  }
  /** Says what is wrong with a value that cannot be used at all */
  drop(at: string, note: Note, v: unknown): undefined {
    this.no(at, note);
    this.leave(at, v);
  }
  /** Leaves something out and keeps its words */
  leave(at: string, v: unknown): void {
    const before = this.words.size;
    const walk = (x: unknown): void => {
      if (typeof x === 'string') for (const w of [x, ...x.split(/[^\p{L}\p{N}_-]+/u)]) this.words.add(w);
      else if (typeof x === 'object' && x !== null)
        for (const [k, y] of Object.entries(x)) {
          if (!Array.isArray(x)) this.words.add(k);
          walk(y);
        }
    };
    walk(v);
    if (this.words.size === before) this.blank.add(at);
  }
  strange(v: object): void {
    this.odd.add(v);
  }
  /** Something is wrong with the keys of this object, so nothing beside them is missing for certain */
  isOdd(v: object): boolean {
    return this.odd.has(v);
  }
  /** The name stands in something that was left out */
  mentions(name: string): boolean {
    return this.words.has(name);
  }
  /** Starts on something else: the words of a broken drawing say nothing about the story */
  forget(): void {
    this.words.clear();
    this.blank.clear();
  }
  /** What was left out here may have been anything */
  isBlank(at: string): boolean {
    return this.blank.has(at);
  }
  private first(at: string, note: Note): boolean {
    const key = JSON.stringify([at, note]);
    return !this.said.has(key) && Boolean(this.said.add(key));
  }
}

/** A document as far as its shape is right. A key with nothing behind it was written, but could not be read — and so was an item that is undefined. */
export type Rough<T> = T extends string | number | boolean | Cell ? T : T extends readonly (infer U)[] ? (Rough<U> | undefined)[] : T extends object ? { [K in keyof T]?: Rough<T[K]> } : T;

// ─── the shape ─────────────────────────────────────────────

/** Says what is wrong with a value and gives back as much of it as is right */
type Check = (v: unknown, at: string, r: Report) => unknown;
interface Field {
  check: Check;
  need: boolean;
}
const need = (check: Check): Field => ({ check, need: true });
const may = (check: Check): Field => ({ check, need: false });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u;
/** The engine keeps what happened under these names. "constructor", "__proto__" and their like are already something in every object. */
const isName = (v: string): boolean => v.length <= 60 && NAME.test(v) && !(v in Object.prototype);
/** An address with its scheme, "www." and the schemes that need no slashes */
const OUTSIDE = /\b[a-z][a-z0-9+.-]{0,20}:\/\/\S*|\bwww\.\S+|\b(?:javascript|vbscript|mailto):\S+|\bdata:[\w-]{1,20}\/\S*/i;

/** A wrong value as the answer quotes it */
const quote = (v: unknown): string => (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, 60);

const text =
  (most: number): Check =>
  (v, at, r) => {
    if (typeof v !== 'string') return r.drop(at, ['notText'], v);
    if (v.length > most) r.no(at, ['textTooLong', most, v.length]);
    const out = OUTSIDE.exec(v);
    if (out) r.no(at, ['outside', quote(out[0])]);
    return v;
  };
const name: Check = (v, at, r) => {
  if (typeof v !== 'string') return r.drop(at, ['notText'], v);
  return isName(v) ? v : r.drop(at, ['badName', quote(v)], v);
};
const num =
  (low: number, high: number, whole = false): Check =>
  (v, at, r) =>
    typeof v !== 'number' || !(v >= low && v <= high) || (whole && !Number.isInteger(v)) ? r.drop(at, [whole ? 'notWhole' : 'notNumber', low, high], v) : v;
const flag: Check = (v, at, r) => (typeof v === 'boolean' ? v : r.drop(at, ['notFlag'], v));
const oneOf =
  (all: readonly string[]): Check =>
  (v, at, r) =>
    typeof v === 'string' && all.includes(v) ? v : r.drop(at, ['notOneOf', quote(v), all.join(' · ')], v);
const tone: Check = (v, at, r) => (typeof v === 'string' && (TONES as readonly string[]).includes(v) ? v : r.drop(at, ['badTone', quote(v), TONES.join(' · ')], v));
const cell: Check = (v, at, r) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n)) ? v : r.drop(at, ['notCell'], v));
const letter: Check = (v, at, r) => (typeof v === 'string' && v.length === 1 ? v : r.drop(at, ['notLetter'], v));
const list =
  (item: Check, most = 1000): Check =>
  (v, at, r) => {
    if (!Array.isArray(v)) return r.drop(at, ['notList'], v);
    if (v.length > most) return r.drop(at, ['listTooLong', most, v.length], v);
    return v.map((x: unknown, i) => (r.full ? undefined : item(x, `${at}[${i}]`, r)));
  };
/** An object whose keys the agent chooses */
const record =
  (key: Check, value: Check, most = 1000): Check =>
  (v, at, r) => {
    if (!isObject(v)) return r.drop(at, ['notObject'], v);
    const all = Object.entries(v);
    if (all.length > most) return r.drop(at, ['listTooLong', most, all.length], v);
    const good: [string, unknown][] = [];
    for (const [k, x] of all) if (!r.full && key(k, at, r) !== undefined) good.push([k, value(x, `${at}.${k}`, r)]);
    return Object.fromEntries(good); // never written key by key: "__proto__" is an ordinary key here
  };
/** An object with these keys and no others. A document has ten thousand of them, most with three or four of the keys there could be. */
const shape = (fields: Record<string, Field>): Check => {
  const known = Object.keys(fields);
  const place = new Map(known.map((k, i) => [k, i]));
  const needed = known.filter((k) => fields[k].need);
  return (v, at, r) => {
    if (!isObject(v)) return r.drop(at, ['notObject'], v);
    const keys = Object.keys(v);
    const odd = keys.some((k) => !place.has(k)) && unknown(v, at || 'scenario', r, fields);
    // told in the order the keys are explained in, given back in the order they were written in
    const out: Record<string, unknown> = {};
    const there = keys.filter((k) => place.has(k) && v[k] !== undefined);
    for (const k of there) out[k] = undefined;
    const todo = [...there, ...needed.filter((k) => v[k] === undefined)];
    if (todo.length > 1) todo.sort((a, b) => (place.get(a) ?? 0) - (place.get(b) ?? 0));
    for (const k of todo) {
      const here = at ? `${at}.${k}` : k;
      if (v[k] === undefined) r.drop(here, ['missing'], undefined);
      else out[k] = fields[k].check(v[k], here, r);
    }
    if (odd) r.strange(out);
    return out;
  };
};

/** Words that ask for a link or a hidden input get the reason, any other unknown word gets the ones that exist */
function unknown(v: Record<string, unknown>, at: string, r: Report, fields: Record<string, Field>): true {
  const known = Object.keys(fields);
  const odd = Object.keys(v).filter((k) => !known.includes(k));
  if (odd.some((k) => /^(?:href|link|url|src)$/i.test(k))) r.no(at, ['noLink']);
  else if (odd.some((k) => asksForSecret(k) || asksForSecret(String(v[k])))) r.no(at, ['noSecret']);
  else r.no(at, ['unknownWord', odd.slice(0, 8).join(' · '), known.length <= 16 ? known.join(' · ') : '']);
  for (const k of odd) r.leave(at, { [k]: v[k] });
  return true;
}

const words500 = text(500);
const value: Check = (v, at, r) => (typeof v === 'string' ? words500(v, at, r) : typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) ? v : r.drop(at, ['notValue'], v));
const row: Check = record(name, value);
const pairs: Check = (v, at, r) => (isObject(v) && !Object.keys(v).length ? r.drop(at, ['emptyCond'], v) : row(v, at, r));
const anyOf = list(pairs, 20);
const cond: Check = (v, at, r) => (!Array.isArray(v) ? pairs(v, at, r) : v.length ? anyOf(v, at, r) : r.drop(at, ['emptyCond'], v));

type Verbs = Record<string, { check: Check; with?: Record<string, Field> }>;
/** One word out of these, with what goes with it: `{ "give": "key", "count": 1 }` */
const verbs = (all: Verbs): Check => {
  const one = new Map(Object.entries(all).map(([k, x]) => [k, shape({ [k]: need(x.check), ...x.with })]));
  return (v, at, r) => {
    if (!isObject(v)) {
      r.leave(at, undefined); // a text in the place of a step may have been meant as any of them
      return r.drop(at, ['notObject'], v);
    }
    const said = Object.keys(v).filter((k) => one.has(k));
    if (!said.length) return r.drop(at, ['unknownDo', Object.keys(v).slice(0, 8).join(' · '), Object.keys(all).join(' · ')], v);
    if (said.length > 1) return r.drop(at, ['oneAtATime', said.join(' · ')], v);
    return one.get(said[0])?.(v, at, r);
  };
};

/** The steps inside a step. `steps` is asked for only when there are some: they can be of the same kind as the one around them. */
const inner =
  (steps: () => Check): Check =>
  (v, at, r) => {
    if (r.inside >= MOST.nested) return r.drop(at, ['nestedTooDeep', MOST.nested], v);
    r.inside += 1;
    const out = steps()(v, at, r);
    r.inside -= 1;
    return out;
  };
/** What may stand beside `if` and `unless` of a wait: a condition with not too many names in it */
const asked: Check = (v, at, r) => {
  const out = cond(v, at, r);
  const n = condNames(out as Rough<Cond>).length;
  if (n > MOST.asked) r.no(at, ['listTooLong', MOST.asked, n]);
  return out;
};
const share: Check = (v, at, r) => (typeof v === 'number' && v > 0 && v < 1 ? v : r.drop(at, ['notShare'], v));
const later = (steps: () => Check, more: Record<string, Field> = {}): Verbs => ({
  wait: { check: num(0.1, 600), with: { ...more, if: may(asked), unless: may(asked), do: need(inner(steps)) } },
  chance: { check: share, with: { do: need(inner(steps)), else: may(inner(steps)) } },
});

const DIR = Object.values(SIDE_DIR);
const THING = { cast: need(name), id: may(name), at: need(cell) };
const howMany = num(1, MOST_HELD, true);
const count = { count: may(howMany) };
const EFFECTS: Verbs = {
  say: { check: text(200), with: { by: may(name) } },
  give: { check: name, with: count },
  take: { check: name, with: count },
  heal: { check: num(0, 20), with: { more: may(num(0, 10, true)) } },
  speed: { check: num(0.2, 10) },
  strike: { check: num(0.5, 5) },
  open: { check: cell, with: { as: need(letter) } },
  look: { check: name, with: { as: need(name) } },
  put: { check: shape(THING) },
  remove: { check: name },
  win: { check: text(200) },
  lose: { check: text(200) },
  ...later(() => effects, { show: may(text(60)) }),
};
const effects: Check = list(verbs(EFFECTS), 60);
const billions = num(-1e9, 1e9);
const factors: Check = (v, at, r) => (typeof v === 'string' && v.length <= 300 && PRODUCT.test(v) ? v : r.drop(at, ['notProduct', quote(v)], v));
const ACTS: Verbs = {
  go: { check: name },
  set: { check: record(name, value) },
  add: { check: record(name, (v, at, r) => (isObject(v) ? row : typeof v === 'string' ? factors : billions)(v, at, r)) },
  toast: { check: text(200) },
  ...later(() => acts),
};
const acts: Check = list(verbs(ACTS), 40);

const CAST = {
  look: need(name),
  size: may(num(1, 2, true)),
  solid: may(flag),
  speed: may(num(0.2, 10)),
  hearts: may(num(1, 20, true)),
  needs: may(name),
  blade: may(name),
  role: may(oneOf(['enemy'])),
  hits: may(num(1, 99, true)),
  move: may(oneOf(['wander', 'chase', 'pace', 'still'])),
  flies: may(flag),
  throws: may(name),
  every: may(num(0.5, 60)),
  shot: may(num(2, 15)),
  spread: may(num(1, 5, true)),
};
/** What a door or something to use asks for */
const NEEDS = record(name, (v, at, r) => (typeof v === 'boolean' ? v : howMany(v, at, r)));
const USE = { id: need(name), label: need(text(30)), needs: may(NEEDS), every: may(num(0.1, 600)), do: need(effects) };
const DOOR = {
  at: need(cell),
  to: need(name),
  arrive: need(cell),
  face: may(oneOf(DIR)),
  needs: may(NEEDS),
  as: may(letter),
};
const RULE = {
  on: need((v, at, r) => (typeof v === 'string' && /^(?:enter|clear|touch \S+)$/.test(v) ? v : r.drop(at, ['badOn', quote(v)], v))),
  once: may(flag),
  if: may(cond),
  unless: may(cond),
  do: need(effects),
};
/** A row of letters: what they mean is looked up later */
const line: Check = (v, at, r) => (typeof v === 'string' ? v : r.drop(at, ['notText'], v));
const SCENE = {
  id: need(name),
  name: may(text(60)),
  about: may(text(300)),
  map: need(list(line, 200)),
  doors: may(list(shape(DOOR), 200)),
  sides: may(shape(Object.fromEntries(Object.keys(SIDE_DIR).map((s) => [s, may(name)])))),
  things: may(list(shape(THING), 200)),
  rules: may(list(shape(RULE), 200)),
};
/** The scenarios of a series are found by this name: it has to be one */
const SERIES = { name: need((v, at, r) => (typeof v === 'string' && !v.trim() ? r.drop(at, ['missing'], v) : text(60)(v, at, r))), part: need(num(1, 999, true)) };
const HEAD = { kind: need(oneOf(['game', 'app'])), title: need(text(100)), about: may(text(300)), series: may(shape(SERIES)), demo: may(list(text(1200), MOST.orders)) };
/** Two whole numbers, each within its own limits */
const twoOf =
  (across: Check, down: Check): Check =>
  (v, at, r) => {
    if (!Array.isArray(v) || v.length !== 2) return r.drop(at, ['notCell'], v);
    const both = [across(v[0], `${at}[0]`, r), down(v[1], `${at}[1]`, r)];
    return both.includes(undefined) ? undefined : both;
  };
const GAME = {
  ...HEAD,
  size: need(twoOf(num(8, MOST.across, true), num(6, MOST.down, true))),
  tiles: need(record(letter, name, MOST.letters)),
  solid: need((v, at, r) => (typeof v === 'string' && v.length > MOST.letters ? r.drop(at, ['textTooLong', MOST.letters, v.length], v) : text(MOST.letters)(v, at, r))),
  names: may(record(name, text(60))),
  cast: need(record(name, shape(CAST))),
  has: may(record(name, (v, at, r) => (typeof v === 'boolean' ? v : num(0, MOST_HELD)(v, at, r)))),
  use: may(list(shape(USE), MOST.uses)),
  start: need(shape({ scene: need(name), at: need(cell) })),
  scenes: need(places(SCENE)),
  goal: may(text(300)),
};

/** What a part can be — exactly one of these */
const KINDS = ['text', 'button', 'tag', 'icon', 'image', 'meter', 'input', 'row', 'col', 'each'] as const;
const points = num(0, 400);
/** Where a pin stands: two hundredths of the picture, each a number or the value of a "{name}" */
const spot: Check = (v, at, r) => {
  const one = (x: unknown): boolean => (typeof x === 'number' ? x >= 0 && x <= 100 : typeof x === 'string' && slotName(x) !== null);
  return Array.isArray(v) && v.length === 2 && v.every(one) ? v : r.drop(at, ['notSpot'], v);
};
const PART: Record<string, Field> = {
  text: may(text(2000)),
  button: may(text(100)),
  tag: may(text(100)),
  icon: may(oneOf(ICONS)),
  image: may(text(100)),
  meter: may(
    list((v, at, r) => (Array.isArray(v) && v.length === 2 ? [name(v[0], `${at}[0]`, r), tone(v[1], `${at}[1]`, r)] : r.drop(at, ['notMeter'], v)), 20),
  ),
  input: may(text(200)),
  row: may(list((v, at, r) => part(v, at, r))),
  col: may(list((v, at, r) => part(v, at, r))),
  each: may(name),
  show: may((v, at, r) => part(v, at, r)),
  gap: may(num(0, 400)),
  value: may(text(100)),
  number: may(flag),
  alt: may(text(300)),
  pins: may(list((v, at, r) => part(v, at, r))),
  at: may(spot),
  glide: may(num(0.1, 60)),
  look: may(oneOf(['main', 'plain', 'ghost', 'warn'])),
  id: may(name),
  tap: may(acts),
  if: may(cond),
  unless: may(cond),
  dim: may(cond),
  picked: may(cond),
  w: may(num(1, 2000)),
  h: may(num(1, 2000)),
  grow: may(num(0, 20)),
  pad: may((v, at, r) => (Array.isArray(v) && v.length === 2 ? v.map((n) => points(n, at, r)) : points(v, at, r))),
  fill: may(tone),
  line: may((v, at, r) => (v === true ? v : tone(v, at, r))),
  round: may(num(0, 100)),
  align: may(oneOf(['middle', 'fill'])),
  stretch: may(flag),
  size: may((v, at, r) => (typeof v === 'number' ? num(10, 60)(v, at, r) : oneOf(['s', 'm', 'l', 'xl'])(v, at, r))),
  bold: may(flag),
  tone: may(tone),
  nowrap: may(flag),
};
const anyPart = shape(PART);
function part(v: unknown, at: string, r: Report): unknown {
  const out = anyPart(v, at, r);
  if (!isObject(v)) return out;
  const kinds = KINDS.filter((k) => v[k] !== undefined);
  if (kinds.length > 1) r.no(at, ['oneKind', kinds.join(' · ')]);
  else if (!kinds.length && v.gap === undefined) r.no(at, ['noKind', [...KINDS, 'gap'].join(' · ')]);
  return out;
}
const SCREEN = {
  id: need(name),
  tab: may(oneOf(HUB_TABS)),
  name: may(text(60)),
  about: may(text(300)),
  body: need(part),
  foot: may(part),
  over: may(list(part, 20)),
};
/** What a value is called, and what it is called when it is this or that. Any text can be a value. */
const NAMED = shape({ name: need(text(60)), values: may(record((k) => k, text(60))) });
const APP = {
  ...HEAD,
  device: may(oneOf(DEVICES)),
  workspace: may(text(60)),
  data: may(record(name, (v, at, r) => (Array.isArray(v) ? list(row, MOST.rows)(v, at, r) : value(v, at, r)))),
  names: may(record(name, (v, at, r) => (isObject(v) ? NAMED : text(60))(v, at, r))),
  badges: may(record(oneOf(HUB_TABS), name)),
  start: need(name),
  screens: need(places(SCREEN)),
  goal: may(cond),
};

/** Every word a document can use — the guides have to explain them all (test/scenario-guide.test.ts) */
export const VOCABULARY = {
  game: [GAME, SERIES, CAST, DOOR, RULE, SCENE, THING, USE, EFFECTS, ...Object.values(EFFECTS).map((e) => e.with ?? {})].flatMap((x) => Object.keys(x)),
  app: [APP, SERIES, SCREEN, PART, ACTS, ...Object.values(ACTS).map((e) => e.with ?? {})].flatMap((x) => Object.keys(x)),
};

/** Scenes or screens: at least one, called by their id in the answers */
function places(fields: Record<string, Field>): Check {
  const one = shape(fields);
  return (v, at, r) => {
    if (!Array.isArray(v)) return r.drop(at, ['notList'], v);
    if (!v.length) return r.drop(at, ['emptyList'], v);
    if (v.length > MOST.places) return r.drop(at, ['listTooLong', MOST.places, v.length], v);
    return v.map((x: unknown, i) => one(x, isObject(x) && typeof x.id === 'string' && isName(x.id) ? `${at}.${x.id}` : `${at}[${i}]`, r));
  };
}

/** Stops at the first limit it meets, without calling itself: a document can be nested deeper than any stack */
function tooMuch(v: unknown, chars: number): Note | null {
  let left = chars;
  const todo: [unknown, number][] = [[v, 1]];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [x, depth] = next;
    if (depth > MOST.depth) return ['tooDeep', MOST.depth];
    if (typeof x === 'string') left -= x.length + 2;
    else if (typeof x === 'object' && x !== null)
      for (const [k, y] of Object.entries(x)) {
        left -= Array.isArray(x) ? 1 : k.length + 4;
        todo.push([y, depth + 1]);
      }
    else left -= 4;
    if (left < 0) return ['tooLong', chars];
  }
  return null;
}

// ─── what an input may not ask for ─────────────────────────────────────────────

/** Typed text ends up in captures that agents open, so nobody may be asked for a secret. The Korean words are in strings: a bundler leaves
 *  regular expressions as they are, and the hub's bundle is kept to ASCII. */
const SECRET = new RegExp(
  ['비밀\\s*번호', '패스\\s*워드', '비번', '핀\\s*번호', '암호(?!화)', '인증\\s*(?:번호|코드)', '보안\\s*(?:번호|코드)', 'pass\\s*-?(?:word|phrase|code)', 'passwd', 'credential', 'api[\\s_-]*(?:key|키)', 'verification\\s*code', 'one[\\s-]*time\\s*code'].join('|'),
  'i',
);
/** Whole words only: "pin" is not in "spinner", "secret" not in "secretary" */
const WORDS = new Set(['pw', 'pwd', 'pin', 'otp', '2fa', 'cvc', 'cvv', 'secret', 'secrets']);
export function asksForSecret(s: string): boolean {
  return SECRET.test(s) || s.split(/[^\p{L}\p{N}]+|(?<=\p{Ll})(?=\p{Lu})/u).some((w) => WORDS.has(w.toLowerCase()));
}

// ─── the objects ─────────────────────────────────────────────

const OBJECT_HEAD = { name: need(name), label: may(text(60)), fps: may(num(0.5, 30)), how: need(oneOf(['pixels', 'sheet'])) };
const color: Check = (v, at, r) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : r.drop(at, ['notColor'], v));
const poses = (frame: Check): Check => {
  const all = list(frame, MOST.frames);
  const frames = record(name, (v, at, r) => (Array.isArray(v) && !v.length ? r.drop(at, ['emptyList'], v) : all(v, at, r)));
  return (v, at, r) => (isObject(v) && !Object.keys(v).length ? r.drop(at, ['emptyPoses'], v) : frames(v, at, r));
};
const PIXELS = { ...OBJECT_HEAD, palette: need(record(letter, color)), poses: need(poses(list(line, MOST.points))) };
const SHEET = {
  ...OBJECT_HEAD,
  image: need((v, at, r) => (typeof v === 'string' && /^[\w.-]{1,100}$/.test(v) ? v : r.drop(at, ['badImage'], v))),
  cell: need(twoOf(num(1, MOST.points, true), num(1, MOST.points, true))),
  poses: need(poses(twoOf(num(0, 999, true), num(0, 999, true)))),
};

/** The names of the objects that came along */
function checkObjects(objects: unknown, r: Report): Set<string> {
  if (!Array.isArray(objects)) {
    r.no('objects', ['notList']);
    return new Set();
  }
  const big = tooMuch(objects, MOST.objectChars);
  if (big) {
    r.no('objects', big);
    return new Set();
  }
  const seen = new Set<string>();
  objects.forEach((o: unknown, i) => {
    const at = isObject(o) && typeof o.name === 'string' && isName(o.name) ? o.name : `objects[${i}]`;
    shape(isObject(o) && o.how === 'sheet' ? SHEET : PIXELS)(o, at, r);
    if (seen.has(at)) r.no(at, ['twice', at]);
    seen.add(at);
    if (isObject(o) && o.how === 'pixels' && isObject(o.poses)) drawings(o.poses, isObject(o.palette) ? o.palette : {}, at, r);
  });
  return seen;
}

/** Every row as long as the first, every letter with a colour */
function drawings(poses: Record<string, unknown>, palette: Record<string, unknown>, at: string, r: Report): void {
  for (const [pose, frames] of Object.entries(poses))
    for (const [k, f] of (Array.isArray(frames) ? frames : []).entries()) {
      const here = `${at}.${pose}[${k}]`;
      if (!Array.isArray(f) || !f.every((x) => typeof x === 'string')) continue;
      const w = f[0]?.length ?? 0;
      if (!w) r.no(here, ['emptyList']);
      if (w > MOST.points) r.no(here, ['listTooLong', MOST.points, w]);
      const off = f.findIndex((x) => x.length !== w);
      if (off >= 0) r.no(here, ['shortRow', off + 1, w, f[off].length]);
      const bare = [...new Set(f.join('').split(''))].filter((c) => c !== '.' && !Object.hasOwn(palette, c));
      if (bare.length) r.no(here, ['noColorFor', bare.slice(0, 12).join(' ')]);
    }
}

// ─── the meaning: a game ─────────────────────────────────────────────

const isThere = <T>(x: T | undefined): x is T => x !== undefined;
/** The items of a list that could be read, with their places */
const placed = <T>(all: (T | undefined)[] | undefined, at: string): [T, string][] => (all ?? []).flatMap((x, i): [T, string][] => (x === undefined ? [] : [[x, `${at}[${i}]`]]));
const own = (o: object | undefined, k: string): boolean => o !== undefined && Object.hasOwn(o, k);

/** It was written, but nobody can read it */
const unread = <T extends object>(o: T, k: keyof T): boolean => k in o && o[k] === undefined;

/** Every one of these steps can be read, and every one inside them: nothing else can come of them than what is there */
const stepsKnown = <S extends Effect | Act>(all: (Rough<S> | undefined)[] | undefined, at: string, r: Report): boolean =>
  all !== undefined &&
  all.every((e, i) => {
    const here = `${at}[${i}]`;
    if (!e) return !r.isBlank(here);
    const { do: steps, else: others } = e as { do?: (Rough<S> | undefined)[]; else?: (Rough<S> | undefined)[] };
    if (!('do' in e)) return !('wait' in e || 'chance' in e); // what it should do has been left out
    return stepsKnown(steps, `${here}.do`, r) && (!('else' in e) || stepsKnown(others, `${here}.else`, r));
  });
const effectsOf = (s: Rough<Scene>): Rough<Effect>[] => (s.rules ?? []).flatMap((x) => everyStep(x?.do));
const usesOf = (doc: Rough<GameDoc>): Rough<Effect>[] => (doc.use ?? []).flatMap((x) => everyStep(x?.do));
/** The names of the objects a document is drawn with, each once: the letters of the maps, the cast with what it throws and swings, and what a
 *  rule turns something into. An app is drawn without objects. Of a document that is not right yet: those that can be read. */
export function looksOf(doc: Rough<ScenarioDoc>): string[] {
  if (doc.kind !== 'game') return [];
  const used = [
    ...Object.values(doc.tiles ?? {}),
    ...Object.values(doc.cast ?? {}).flatMap((c) => [c?.look, c?.throws, c?.blade]),
    ...[...(doc.scenes ?? []).filter(isThere).flatMap(effectsOf), ...usesOf(doc)].flatMap((e) => ('look' in e ? [e.as] : [])),
  ];
  return [...new Set(used.filter(isThere))];
}
const condNames = (c: Rough<Cond> | undefined): string[] => (c === undefined ? [] : (Array.isArray(c) ? c : [c]).flatMap((x) => Object.keys(x ?? {})));

/** What a thing is called — undefined when it cannot be read */
const callOf = (t: Rough<Thing> | undefined): string | undefined => (t === undefined || 'id' in t ? t?.id : t.cast);

/** A scene as far as it can be read */
interface Room {
  s: Rough<Scene>;
  /** all that its rules can do */
  effects: Rough<Effect>[];
  /** how the answers call it, and its place in the document */
  call: string;
  here: string;
  /** the rows of its map that are as long as they should be */
  rows: (string | undefined)[];
}

/** How large the maps are when all of them are the same: as good as a size that cannot be read. Else 0 — nobody knows. */
function sizeOfMaps(scenes: GameDoc['scenes'] | Rough<GameDoc>['scenes']): Cell {
  const maps = (scenes ?? []).map((s) => s?.map ?? []);
  const [w, h] = [maps[0]?.[0]?.length ?? 0, maps[0]?.length ?? 0];
  return maps.every((m) => m.length === h && m.every((line) => line?.length === w)) ? [w, h] : [0, 0];
}

function checkGame(doc: Rough<GameDoc>, r: Report): void {
  const [w, h] = doc.size ?? sizeOfMaps(doc.scenes);
  const { cast, tiles, solid } = doc;
  const rooms = (doc.scenes ?? []).flatMap((s, i): Room[] => (s ? [{ s, effects: effectsOf(s), call: s.id ?? `scenes[${i}]`, here: s.id === undefined ? `scenes[${i}]` : `scenes.${s.id}`, rows: [] }] : []));
  const calls = rooms.map((x) => x.call);
  const room = new Map(rooms.filter((x) => calls.indexOf(x.call) === calls.lastIndexOf(x.call)).map((x) => [x.call, x]));
  // Whether something is missing can only be said where all that could have been it can be read. A thing a rule does that cannot be read says
  // at least which names it is about; anything else may have been called anything.
  const scenesKnown = doc.scenes !== undefined && doc.scenes.every((s) => s?.id !== undefined) && room.size === rooms.length;
  const noScene = (id: string) => scenesKnown && !room.has(id) && !r.mentions(id);
  const rulesKnown = ({ s, here }: Room) => !unread(s, 'rules') && (s.rules ?? []).every((x, i) => x !== undefined && stepsKnown(x.do, `${here}.rules[${i}].do`, r));
  const useKnown = !unread(doc, 'use') && (doc.use ?? []).every((x, i) => x !== undefined && stepsKnown(x.do, `use[${i}].do`, r));

  const carried = new Set([...Object.keys(doc.has ?? {}), ...[...rooms.flatMap((x) => x.effects), ...usesOf(doc)].flatMap((e) => ('give' in e ? [e.give] : []))]);
  const giftsKnown = !unread(doc, 'has') && !carried.has(undefined) && doc.scenes !== undefined && rooms.length === doc.scenes.length && rooms.every(rulesKnown) && useKnown;
  const carries = (names: string[], at: string) => {
    if (giftsKnown) for (const k of names) if (!carried.has(k) && !r.mentions(k)) r.no(at, ['notCarried', k]);
  };
  /** what it starts as was written, but nobody can read it */
  const unclear = (k: string) => unread(doc, 'has') || (doc.has !== undefined && unread(doc.has, k)) || r.mentions(k);
  const inCast = (id: string, at: string) => {
    if (cast && !own(cast, id) && !r.mentions(id)) r.no(at, ['notInCast', id]);
    return own(cast, id);
  };
  const noLetter = (c: string) => tiles !== undefined && !own(tiles, c) && !r.mentions(c);

  /** Inside the map — as long as nobody knows how large it is, everything is */
  const inside = ([x, y]: Cell, wide = 1) => !w || (x >= 0 && y >= 0 && x + wide <= w && y + wide <= h);
  const letterAt = (x: Room, [cx, cy]: Cell): string | undefined => x.rows[cy]?.[cx];
  /** Whether nobody can walk there — undefined when that cannot be told */
  const shut = (x: Room | undefined, at: Cell): boolean | undefined => {
    if (!x || !w || solid === undefined) return undefined;
    if (!inside(at)) return true;
    const c = letterAt(x, at);
    return c === undefined || !own(tiles, c) ? undefined : solid.includes(c);
  };

  if (cast && !own(cast, 'hero')) r.no('cast.hero', ['noHero']);
  else if (cast?.hero?.needs !== undefined) carries([cast.hero.needs], 'cast.hero.needs');
  for (const c of new Set(solid)) if (noLetter(c)) r.no('solid', ['unknownLetter', c]);
  for (const [u, at] of placed(doc.use, 'use')) {
    carries(Object.keys(u.needs ?? {}), `${at}.needs`);
    steps(u.do, `${at}.do`, (e, place) => {
      const word = (['open', 'put', 'remove', 'look'] as const).find((k) => k in e);
      if (word && !('look' in e && (e.look === 'hero' || e.look === undefined))) r.no(place, ['needsScene', word]);
    });
  }
  sameIds((doc.use ?? []).flatMap((u) => u?.id ?? []), 'use', r);
  const { start } = doc;
  if (start?.scene !== undefined && noScene(start.scene)) r.no('start.scene', ['noScene', start.scene]);

  sameIds(calls, 'scenes', r);
  for (const x of rooms) {
    const { map } = x.s;
    if (!map) continue;
    if (w && map.length !== h) r.no(x.call, ['mapRows', h, map.length]);
    map.forEach((row, y) => {
      if (row === undefined) return;
      if (w && row.length !== w) r.no(x.call, ['mapRow', y + 1, w, row.length]);
      for (const c of new Set(row)) if (noLetter(c)) r.no(x.call, ['unknownLetter', c]);
    });
    if (map.length === h) x.rows = map.map((row) => (row?.length === w ? row : undefined));
  }

  const first = start?.scene === undefined ? undefined : room.get(start.scene);
  if (first && start?.at && (!inside(start.at) || shut(first, start.at))) r.no('start.at', ['startBlocked']);
  for (const x of rooms) {
    const { s, call, here, effects } = x;
    /** cells of this scene that a rule changes into something open */
    const opened = new Set(effects.flatMap((e) => ('open' in e && !solid?.includes(e.as ?? '') ? [String(e.open)] : [])));
    const put = effects.flatMap((e) => ('put' in e ? [{ ...e.put, id: callOf(e.put) }] : []));
    const things = (s.things ?? []).map((t, i) => ({ ...t, id: t?.cast === undefined || 'id' in t ? t?.id : idOf(t as Thing, i), place: `${here}.things[${i}]` }));
    const ids = new Set([...things, ...put].map((t) => t.id));
    const thingsKnown = !unread(s, 'things') && !ids.has(undefined) && rulesKnown(x);
    const noThing = (id: string) => thingsKnown && !ids.has(id) && !r.mentions(id);
    /** what a rule waits for the hero to touch */
    const touched = new Set((s.rules ?? []).flatMap((y) => /^touch (.+)$/.exec(y?.on ?? '')?.[1] ?? []));

    for (const [d, at] of placed(s.doors, `${here}.doors`)) {
      if (d.at) {
        if (!inside(d.at)) r.no(`${at}.at`, ['outOfMap', d.at.join(', ')]);
        else if (d.needs && shut(x, d.at) === false) r.no(at, ['lockedButOpen', letterAt(x, d.at) ?? '']);
        else if (!('needs' in d) && shut(x, d.at) && !opened.has(String(d.at)) && !s.doors?.some((y) => y?.needs && y.to === d.to)) r.note(at, ['nobodyOpens']);
      }
      if (d.needs) carries(Object.keys(d.needs), `${at}.needs`);
      if (d.needs && !('as' in d) && !r.isOdd(d)) r.no(at, ['lockedNeedsAs']);
      if (d.as !== undefined) letterOpen(d.as, `${at}.as`);
      if (d.to === undefined) continue;
      if (noScene(d.to)) r.no(call, ['doorToNowhere', d.to]);
      else if (d.arrive && (!inside(d.arrive) || shut(room.get(d.to), d.arrive))) r.no(call, ['arriveBlocked', d.to]);
    }
    for (const [side, to] of Object.entries(s.sides ?? {}) as [Side, string | undefined][]) {
      if (to === undefined) continue;
      if (noScene(to)) r.no(call, ['sideToNowhere', to]);
      else checkSide(x, side, to);
    }

    for (const t of things) checkThing(t, t.place);
    sameIds(things.flatMap((t) => t.id ?? []), `${here}.things`, r);
    for (const [rule, at] of placed(s.rules, `${here}.rules`)) {
      const id = /^touch (.+)$/.exec(rule.on ?? '')?.[1];
      if (id !== undefined && noThing(id)) r.no(at, ['notInThisScene', id]);
      carries([...condNames(rule.if), ...condNames(rule.unless)], at);
      steps(rule.do, `${at}.do`, checkInScene);
    }
    const foes = new Set([...things, ...put].filter((t) => t.cast !== undefined && own(cast, t.cast) && cast?.[t.cast]?.role === 'enemy').map((t) => t.id));
    if (foes.size > MOST.foes) r.no(call, ['tooManyFoes', MOST.foes, foes.size]);

    function checkThing(t: { cast?: string; id?: string; at?: Cell }, at: string): void {
      if (t.cast === undefined || !inCast(t.cast, at)) return;
      if (t.cast === 'hero') return r.no(at, ['heroIsNoThing']);
      const c = cast?.[t.cast];
      if (!c || !t.at || ('size' in c && c.size === undefined)) return;
      if (!inside(t.at, c.size)) return r.no(`${at}.at`, ['outOfMap', t.at.join(', ')]);
      // what is only there to be looked at may stand where nobody can walk
      const met = c.role === 'enemy' || (t.id !== undefined && touched.has(t.id));
      if (met && !('flies' in c && c.flies !== false) && cellsFrom(t.at, c.size).some((y) => shut(x, y) && !opened.has(String(y)))) r.no(at, ['onBlocked', t.id ?? t.cast]);
    }
    function checkInScene(e: Rough<Effect>, at: string): void {
      if ('open' in e) {
        if (e.open && !inside(e.open)) r.no(at, ['outOfMap', e.open.join(', ')]);
        if (e.as !== undefined && noLetter(e.as)) r.no(at, ['unknownLetter', e.as]);
      }
      if ('put' in e && e.put) checkThing({ ...e.put, id: e.put.id ?? e.put.cast }, at);
      const target = 'remove' in e ? e.remove : 'look' in e && e.look !== 'hero' ? e.look : undefined;
      if (target !== undefined && noThing(target)) r.no(at, ['notInThisScene', target]);
    }
  }

  /** Looks at the steps of a rule or a use, with all that stand inside them: what is the same for every one, and `more` */
  function steps(all: (Rough<Effect> | undefined)[] | undefined, at: string, more: (e: Rough<Effect>, at: string) => void): void {
    countInside(all, at, r);
    eachStep(all, at, (e, here) => {
      if ('say' in e && e.by !== undefined) inCast(e.by, here);
      if ('take' in e && e.take !== undefined) carries([e.take], here);
      const k = 'give' in e ? e.give : 'take' in e ? e.take : undefined;
      if (k !== undefined && 'count' in e && typeof doc.has?.[k] !== 'number' && !unclear(k)) r.no(here, ['countNeedsNumber', k]);
      if ('wait' in e) carries([...condNames(e.if), ...condNames(e.unless)], here);
      more(e, here);
    });
  }

  function letterOpen(c: string, at: string): void {
    if (noLetter(c)) r.no(at, ['unknownLetter', c]);
    else if (solid?.includes(c)) r.no(at, ['stillShut', c]);
  }

  /** Walking off a side needs an open cell here and an open cell at the same place over there */
  function checkSide(x: Room, side: Side, to: string): void {
    const [ux] = { north: [0], south: [0], west: [-1], east: [1] }[side];
    const n = ux ? h : w;
    const edge = (i: number, far: boolean): Cell => (ux ? [ux > 0 === far ? 0 : w - 1, i] : [i, (side === 'south') === far ? 0 : h - 1]);
    const all = Array.from({ length: n }, (_, i) => ({ here: shut(x, edge(i, false)), there: shut(room.get(to), edge(i, true)) }));
    if (!w || all.some((c) => c.here === undefined)) return;
    const open = all.filter((c) => !c.here);
    if (!open.length) return r.no(x.call, ['sideShut', side]);
    if (open.some((c) => c.there === undefined)) return;
    const through = open.filter((c) => !c.there);
    if (!through.length) r.no(x.call, ['sideBlocked', side, to]);
    else if (through.length < open.length) r.note(x.call, ['sidePartly', side, to]);
  }
}

function countInside(all: (object | undefined)[] | undefined, at: string, r: Report): void {
  if (!all?.some((e) => e && 'do' in e)) return;
  const n = everyStep(all).length - all.filter(isThere).length;
  if (n > MOST.inside) r.no(at, ['tooManyInside', MOST.inside, n]);
}

function sameIds(all: string[], at: string, r: Report): void {
  const seen = new Set<string>();
  for (const id of all) {
    if (seen.has(id)) r.no(at, ['twice', id]);
    seen.add(id);
  }
}

/** The scenes or screens that nothing leads to */
function unreached(doc: ScenarioDoc, next: (id: string) => string[], r: Report): void {
  const seen = new Set([startOf(doc)]);
  for (const id of seen) for (const to of next(id)) seen.add(to);
  for (const s of placesOf(doc)) if (!seen.has(s.id)) r.note(s.id, ['unreached']);
}
function fromScene(doc: GameDoc): (id: string) => string[] {
  const scene = new Map(doc.scenes.map((s) => [s.id, s]));
  return (id) => [...(scene.get(id)?.doors ?? []).map((d) => d.to), ...Object.values(scene.get(id)?.sides ?? {})];
}
function fromScreen(doc: AppDoc): (id: string) => string[] {
  // a menu of the hub's frame opens the first screen of its tab
  const byMenu = doc.device === 'hub' ? doc.screens.filter((s, i, all) => s.tab && all.findIndex((x) => x.tab === s.tab) === i).map((s) => s.id) : [];
  const goes = (s: Screen | undefined): string[] => (s ? rootsOf(s).flatMap(([p]) => partsIn(p).flatMap((k) => everyStep(k.tap).flatMap((a) => ('go' in a ? [a.go] : [])))) : []);
  return (id) => [...byMenu, ...goes(doc.screens.find((s) => s.id === id))];
}

// ─── the meaning: an app ─────────────────────────────────────────────

/** How many values these steps change at most — of a chance only one of its two ways is taken */
function writesOf(all: (Rough<Act> | undefined)[] | undefined): number {
  return (all ?? []).reduce((n, a) => n + (a ? writesIn(a) : 0), 0);
}
function writesIn(a: Rough<Act>): number {
  if ('set' in a) return Object.keys(a.set ?? {}).length;
  if ('add' in a) return Object.values(a.add ?? {}).reduce<number>((n, x) => n + (typeof x === 'object' ? Object.keys(x).length : 1), 0);
  return Math.max('do' in a ? writesOf(a.do) : 0, 'else' in a ? writesOf(a.else) : 0);
}

const rootsOf = <S extends Screen | Rough<Screen>>(s: S): [NonNullable<S['body']>, string][] => {
  const all: [S['body'] | undefined, string][] = [[s.body, 'body'], [s.foot, 'foot'], ...(s.over ?? []).map((o, i): [S['body'] | undefined, string] => [o, `over[${i}]`])];
  return all.flatMap(([p, where]) => (p === undefined ? [] : [[p as NonNullable<S['body']>, where]]));
};
/** A part and everything inside it that can be read, with their places */
function eachPart(p: Rough<Part>, at: string, look: (p: Rough<Part>, at: string) => void): void {
  look(p, at);
  for (const box of ['row', 'col', 'pins'] as const) p[box]?.forEach((k, i) => k && eachPart(k, `${at}.${box}[${i}]`, look));
  if (p.show) eachPart(p.show, `${at}.show`, look);
}
function roughIn(p: Rough<Part>): Rough<Part>[] {
  const all: Rough<Part>[] = [];
  eachPart(p, '', (k) => all.push(k));
  return all;
}

/** The number of a picture in the hub's image store. Any other name is a picture still to come: a box that says the name. */
export const isPicture = (image: string): boolean => /^img_[0-9a-f]{24}$/.test(image);
export interface Pictured {
  /** where it is written */
  at: string;
  image: string;
}
/** What the images of an app can be: what is written there, or — for a "{name}" — every text that value starts with or is given, each with its
 *  place. What is put together from several values, or typed by a person, nobody can tell. */
function imagesOf(doc: Rough<AppDoc>): Pictured[] {
  const all: Pictured[] = [];
  const names = new Set<string>();
  const found = (image: unknown, at: string) => {
    if (typeof image === 'string' && !image.includes('{')) all.push({ at, image });
  };
  const parts = (look: (p: Rough<Part>, at: string) => void) =>
    doc.screens?.forEach((s, i) => s && rootsOf(s).forEach(([root, where]) => eachPart(root, `${s.id === undefined ? `screens[${i}]` : `screens.${s.id}`}.${where}`, look)));
  parts((p, at) => {
    const value = slotName(p.image);
    if (value) names.add(value);
    else found(p.image, `${at}.image`);
  });
  if (!names.size) return all;
  const rows = (x: Rough<Row> | undefined, at: string) => {
    for (const [k, v] of Object.entries(x ?? {})) if (names.has(k)) found(v, `${at}.${k}`);
  };
  for (const [k, v] of Object.entries(doc.data ?? {}))
    if (Array.isArray(v)) v.forEach((x, i) => rows(x, `data.${k}[${i}]`));
    else if (names.has(k)) found(v, `data.${k}`);
  parts((p, at) =>
    eachStep(p.tap, `${at}.tap`, (a, here) => {
      if ('set' in a) rows(a.set, `${here}.set`);
      if ('add' in a) for (const [k, x] of Object.entries(a.add ?? {})) if (typeof x === 'object') rows(x, `${here}.add.${k}`);
    }),
  );
  return all;
}

/** The pictures of the hub that an app can show, each with the place where its number is written */
export const picturesIn = (doc: AppDoc): Pictured[] => imagesOf(doc).filter((x) => isPicture(x.image));

function checkApp(doc: Rough<AppDoc>, r: Report): void {
  const data = doc.data ?? {};
  const dataKnown = !unread(doc, 'data');
  const has = (k: string) => own(data, k);
  const isList = (k: string) => Array.isArray(data[k]);
  /** it is there, but nobody can read what it is */
  const unclear = (k: string) => !dataKnown || unread(data, k) || r.mentions(k);
  const noValue = (k: string, at: string) => {
    if (!has(k) && dataKnown && !r.mentions(k)) r.no(at, ['noValue', k]);
  };
  const screens = (doc.screens ?? []).flatMap((s, i) => (s ? [{ s, here: s.id === undefined ? `screens[${i}]` : `screens.${s.id}` }] : []));
  const names = screens.flatMap(({ s }) => s.id ?? []);
  const screensKnown = doc.screens !== undefined && names.length === doc.screens.length && new Set(names).size === names.length;
  const noScreen = (id: string) => screensKnown && !names.includes(id) && !r.mentions(id);
  sameIds(names, 'screens', r);
  if (doc.start !== undefined && noScreen(doc.start)) r.no('start', ['noScreen', doc.start]);
  for (const k of Object.keys(doc.names ?? {})) noValue(k, 'names');
  for (const [tab, k] of Object.entries(doc.badges ?? {})) if (k !== undefined) noValue(k, `badges.${tab}`);
  for (const k of condNames(doc.goal)) noValue(k, 'goal');

  /** what the items of each list are made of — those it starts with and those a tap adds */
  const fields = new Map<string, Set<string>>();
  const learn = (k: string, x: Rough<Row>) => {
    const all = fields.get(k) ?? new Set();
    for (const f of Object.keys(x)) all.add(f);
    fields.set(k, all);
  };
  /** how long each list can get */
  const longest = new Map(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
  /** lists whose items cannot all be read */
  const vague = new Set<string>();
  for (const [k, v] of Object.entries(data))
    if (Array.isArray(v)) for (const x of v) if (x) learn(k, x); else vague.add(k);
  /** Every key of it is understood and it draws something: only then can one say that something is missing beside them */
  const isWhole = (p: Rough<Part>) => !r.isOdd(p) && [...KINDS, 'gap' as const].some((k) => k in p);
  /** no tap anywhere that cannot be read — it may have added items */
  let tapsKnown = screens.length === doc.screens?.length;
  for (const { s, here } of screens) {
    if (s.body === undefined || unread(s, 'foot') || unread(s, 'over') || s.over?.some((o) => !o)) tapsKnown = false;
    for (const [root, where] of rootsOf(s))
      eachPart(root, `${here}.${where}`, (p, at) => {
        if (!isWhole(p) || unread(p, 'show') || (['row', 'col', 'pins'] as const).some((k) => unread(p, k) || p[k]?.some((x) => !x))) tapsKnown = false;
        if ('tap' in p && !stepsKnown(p.tap, `${at}.tap`, r)) tapsKnown = false;
        eachStep(p.tap, '', (a) => {
          if ('add' in a && !a.add) tapsKnown = false;
          for (const [k, x] of Object.entries('add' in a ? (a.add ?? {}) : {}))
            if (x === undefined) vague.add(k);
            else if (typeof x === 'object') {
              learn(k, x);
              longest.set(k, MOST_ROWS);
            }
        });
      });
  }

  for (const { s, here } of screens) {
    const repeated = new Set<string>();
    const single = new Set<string>();
    let drawn = 0;
    for (const [root, where] of rootsOf(s)) {
      const at = `${here}.${where}`;
      if ('each' in root) r.no(at, ['eachNeedsBox']);
      if (where.startsWith('over') && !('if' in root) && !('unless' in root) && isWhole(root)) r.no(at, ['alwaysOpen']);
      walk(root, at, undefined, undefined);
    }
    for (const id of single) if (repeated.has(id.replace(/-\d+$/, '')) && /-\d+$/.test(id)) r.no(here, ['idOfItem', id]);
    if (drawn > MOST.drawn) r.no(here, ['tooMuchDrawn', MOST.drawn, drawn]);

    // An app has thousands of parts. What is asked of each of them stands beside the walk and not inside it: a function made anew for every part
    // costs more than what it does.
    function mine(k: string, list: string | undefined): boolean {
      return list !== undefined && (fields.get(list)?.has(k) ?? false);
    }
    function known(k: string, place: string, list: string | undefined): void {
      drawn += list === undefined ? 1 : (longest.get(list) ?? 0);
      if (!mine(k, list) && (list === undefined || (tapsKnown && !vague.has(list)))) noValue(k, place);
    }
    /** The values in a text. `spots` = {@x} and {@y} mean something here, or nobody can tell. */
    function slots(t: string | undefined, place: string, list: string | undefined, spots: boolean): void {
      if (!t?.includes('{')) return;
      for (const [all, k] of t.matchAll(SLOT))
        if (!isSpot(k)) known(k, place, list);
        else if (!spots) r.no(place, ['onlyOnImage', all]);
    }

    /** `list` = the list this part is repeated for, `before` = the part in front of it — for the first of a row or col, what stands in front of
     *  that · `pinned` = it is a pin on a picture, or stands in one */
    function walk(p: Rough<Part>, at: string, list: string | undefined, before: Rough<Part> | undefined, pinned?: 'pin' | 'inside'): void {
      const whole = isWhole(p);
      drawn += list === undefined ? 1 : (longest.get(list) ?? 0);
      for (const t of [p.text, p.button, p.tag, p.image, p.input]) slots(t, at, list, !whole);
      for (const c of [p.if, p.unless, p.dim, p.picked]) if (c) for (const k of condNames(c)) known(k, at, list);
      for (const v of p.at ?? []) if (typeof v === 'string') slots(v, at, list, !whole);
      for (const m of p.meter ?? []) if (m?.[0] !== undefined) known(m[0], `${at}.meter`, list);
      if (p.id !== undefined) (list === undefined ? single : repeated).add(p.id);
      if ('tap' in p && !('id' in p) && whole) r.no(at, ['tapNeedsId']);
      if ('dim' in p && !roughIn(p).some((k) => 'tap' in k || 'input' in k || r.isOdd(k))) r.no(at, ['dimNeedsTap']);
      if ('picked' in p && !('tap' in p) && whole) r.no(at, ['pickedNeedsTap']);
      if ('input' in p) checkInput(p, at, (k) => known(k, at, list), before);
      else if (whole) {
        if ('value' in p) r.no(at, ['valueNeedsInput']);
        if ('number' in p) r.no(at, ['numberNeedsInput']);
      }
      const isPin = pinned === 'pin' && !('each' in p);
      for (const k of ['at', 'glide'] as const) if (k in p && !isPin) r.no(at, ['onlyPins', k]);
      if (isPin && !('at' in p) && whole) r.no(at, ['pinNeedsAt']);
      if ('pins' in p && whole)
        if (!('image' in p)) r.no(at, ['pinsNeedImage']);
        else if (pinned) r.no(at, ['pinsInPin']);
      if (p.tap) checkTap(p.tap, `${at}.tap`, list, 'image' in p || !whole);
      if (p.each !== undefined) {
        if (list !== undefined) r.no(at, ['eachInEach']);
        // without the list none of its values would be known: one mistake, one answer
        if (!isList(p.each)) {
          if (!unclear(p.each)) r.no(at, ['noList', p.each]);
        } else if (!('show' in p) && whole) r.no(at, ['eachNeedsShow']);
        else if (p.show) walk(p.show, `${at}.show`, p.each, undefined, pinned);
      } else if ('show' in p && !('each' in p) && whole) r.no(at, ['showNeedsEach']);
      for (const box of ['row', 'col', 'pins'] as const)
        p[box]?.forEach((k, i, all) => k && walk(k, `${at}.${box}[${i}]`, list, i ? all[i - 1] : before, box === 'pins' ? 'pin' : pinned && 'inside'));
    }

    /** What pressing does, with everything inside of it · `spots` as above */
    function checkTap(tap: (Rough<Act> | undefined)[], at: string, list: string | undefined, spots: boolean): void {
      countInside(tap, at, r);
      const writes = writesOf(tap);
      if (writes > MOST.writes) r.no(at, ['tooManyWrites', MOST.writes, writes]);
      eachStep(tap, at, (a, place) => {
        if ('go' in a && a.go !== undefined && noScreen(a.go)) r.no(place, ['noScreen', a.go]);
        if ('toast' in a) slots(a.toast, place, list, spots);
        if ('wait' in a) for (const k of [...condNames(a.if), ...condNames(a.unless)]) known(k, place, list);
        if ('set' in a)
          for (const [k, v] of Object.entries(a.set ?? {})) {
            known(k, place, list);
            if (isList(k)) r.no(place, ['setList', k]);
            if (typeof v === 'string') slots(v, place, list, spots);
          }
        if ('add' in a)
          for (const [k, v] of Object.entries(a.add ?? {})) {
            known(k, place, list);
            if (typeof v === 'string') slots(v, place, list, spots);
            if (v === undefined || unclear(k)) continue;
            if (typeof v === 'object') {
              if (!isList(k)) r.no(place, ['addNeedsList', k]);
              for (const y of Object.values(v)) if (typeof y === 'string') slots(y, place, list, spots);
            } else if (isList(k)) r.no(place, ['addNeedsItem', k]);
            else if (has(k) && !mine(k, list) && typeof data[k] !== 'number') r.no(place, ['addNeedsNumber', k]);
          }
      });
    }
  }

  /** The words around an input are what a person reads as the question */
  function checkInput(p: Rough<Part>, at: string, known: (k: string) => void, before: Rough<Part> | undefined): void {
    const tied = slotName(p.value);
    const whole = isWhole(p);
    if (!('id' in p) && whole) r.no(at, ['inputNeedsId']);
    if (!tied) {
      if (p.value !== undefined || (!('value' in p) && whole)) r.no(at, ['inputNeedsValue']);
      return;
    }
    known(tied);
    if (isList(tied)) r.no(at, ['setList', tied]);
    const called = doc.names?.[tied];
    // a box with a single text in it is a label too
    const [label, ...others] = before ? roughIn(before).flatMap((k) => k.text ?? []) : [];
    const asked = [p.input, p.id, tied, p.alt, others.length ? undefined : label, typeof called === 'object' ? called.name : called];
    if (asked.some((s) => s !== undefined && asksForSecret(s))) r.no(at, ['noSecret']);
  }
}

// ─── both ─────────────────────────────────────────────

export interface Checked {
  bad: Problem[];
  /** worth knowing, no reason to refuse it — nothing while something is bad */
  warn: Problem[];
  /** the names of objects that were not sent along, in the order the document uses them — of a document that is refused, those that can be read */
  missing: string[];
  /** the pictures of the hub's image store that an app shows, by their numbers: whether they are there the engine cannot know */
  pictures: Pictured[];
}

/** Looks at a document and the objects that belong to it — whatever they are: nothing about them is taken for granted */
export function check(doc: unknown, objects: unknown = []): Checked {
  const r = new Report();
  const looks = checkObjects(objects, r);
  r.forget();
  let missing: string[] = [];
  let images: Pictured[] = [];
  if (!isObject(doc)) r.no('scenario', ['notObject']);
  else if (doc.kind !== 'game' && doc.kind !== 'app') r.no('kind', ['badKind']);
  else {
    const big = tooMuch(doc, MOST.chars);
    if (big) r.no('scenario', big);
    else {
      const d = shape(doc.kind === 'game' ? GAME : APP)(doc, '', r) as Rough<ScenarioDoc>;
      if (d.kind === 'app') checkApp(d, r);
      else checkGame(d as Rough<GameDoc>, r);
      missing = looksOf(d).filter((l) => !looks.has(l));
      if (d.kind === 'app') images = imagesOf(d);
      if (!r.bad.length) remarks(doc as unknown as ScenarioDoc, missing, images, r);
    }
  }
  return { ...answer(r, 'scenario'), missing, pictures: images.filter((x) => isPicture(x.image)) };
}

/** What is worth knowing about a document that is right */
function remarks(doc: ScenarioDoc, missing: string[], images: Pictured[], r: Report): void {
  if (missing.length) r.note('objects', ['notUploaded', missing.join(' · ')]);
  const boxes = [...new Set(images.flatMap((x) => (x.image && !isPicture(x.image) ? [x.image] : [])))];
  if (boxes.length) r.note('image', ['onlyNamed', someOf(boxes, 10)]);
  if (doc.kind === 'app') {
    hardToRead(doc, r);
    besideThePicture(doc, r);
  }
  unreached(doc, doc.kind === 'game' ? fromScene(doc) : fromScreen(doc), r);
  if (!doc.demo?.length) r.note('demo', ['noDemo']);
}

/** The first of them, and how many more there are */
const someOf = (all: string[], most: number): string => all.slice(0, most).map((s) => (s.length > 40 ? `${s.slice(0, 39)}~` : s)).join(' · ') + (all.length > most ? ` · +${all.length - most}` : '');

/** Words and icons that sink into what lies under them: the nearest `fill`, else the ground of the app. What is under a pin is a picture, and nobody
 *  knows how light that is — until the pin has a ground of its own. */
function hardToRead(doc: AppDoc, r: Report): void {
  for (const s of doc.screens) {
    const sunk = new Map<string, { tone: Tone; ground: Tone; words: string[] }>();
    const look = (p: Part, under: Tone | null): void => {
      const ground = p.fill ?? under;
      const [words, tone] = [p.text ?? p.icon, p.tone ?? 'primary'];
      if (words !== undefined && ground && contrast(tone, ground) < LEAST_CONTRAST) {
        const all = sunk.get(`${tone} ${ground}`) ?? { tone, ground, words: [] };
        if (!all.words.includes(words)) all.words.push(words);
        sunk.set(`${tone} ${ground}`, all);
      }
      for (const k of [...(p.row ?? p.col ?? []), ...(p.show ? [p.show] : [])]) look(k, ground);
      for (const k of p.pins ?? []) look(k, null);
    };
    for (const [root] of rootsOf(s)) look(root, 'base');
    for (const { tone, ground, words } of sunk.values()) r.note(s.id, ['hardToRead', someOf(words, 3), tone, ground, toneOn(ground)]);
  }
}

/** Orders of the demo that press a picture and say where in a way that cannot be meant: points instead of hundredths, or a comma in between. They are
 *  carried out all the same — outside as on the edge, unreadable as in the middle — because words behind a name have never stopped a demo. */
function besideThePicture(doc: AppDoc, r: Report): void {
  const said = (doc.demo ?? []).flatMap((line, i) => {
    const [, id, where] = /^\s*tap\s+(\S+)\s+(\S.*?)\s*$/s.exec(line) ?? [];
    const o = orderOf(line);
    return id === undefined || (o?.verb === 'tap' && o.at?.every((n) => n >= 0 && n <= 100)) ? [] : [{ i, id, where }];
  });
  if (!said.length) return;
  const pictures = new Set(doc.screens.flatMap((s) => rootsOf(s).flatMap(([p]) => partsIn(p).flatMap((k) => (k.image !== undefined && k.tap && k.id ? [k.id] : [])))));
  for (const { i, id, where } of said) if (pictures.has(id) || pictures.has(id.replace(/-\d+$/, ''))) r.note(`demo[${i}]`, ['badSpot', quote(where)]);
}

/** The objects by themselves, before any document uses them */
export function checkLooks(objects: unknown): Pick<Checked, 'bad' | 'warn'> {
  const r = new Report();
  checkObjects(objects, r);
  return answer(r, 'objects');
}

/** The first problems, and how many more there are */
function answer(r: Report, at: string): Pick<Checked, 'bad' | 'warn'> {
  const over = r.bad.length - MOST.answers;
  return { bad: over > 0 ? [...r.bad.slice(0, MOST.answers), { at, note: ['more', over] }] : r.bad, warn: r.bad.length ? [] : r.warn };
}
