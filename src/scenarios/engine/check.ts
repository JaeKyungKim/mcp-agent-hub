// The checks before a scenario is saved: is it well formed, and does everything it names exist. An agent cannot see the screen, so every answer
// says where and why, and how to put it right when that is not obvious.
//
// Two passes. The shape first (types, unknown words, sizes) — while something is wrong there, nothing else is asked. Then the meaning, which
// can rely on the shape. After both the engine may play the document without looking at it again: the test throws broken documents at this
// file and lets the engine play whatever it accepts.
import { MOST_ROWS } from './app';
import { cellsFrom, idOf, SIDE_DIR } from './game';
import { partsIn, placesOf, startOf } from './map';
import { slotName, SLOT } from './values';
import { DEVICES, HUB_TABS, ICONS, TONES } from './types';
import type { Act, AppDoc, Cell, Cond, Effect, GameDoc, LookObject, Part, Row, ScenarioDoc, Scene, Screen, Side } from './types';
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
  /** points across and down of one drawing, and how many drawings one pose has */
  points: 64,
  frames: 60,
  /** answers in one go, and how many mistakes are looked for before the checker gives up */
  answers: 40,
  mistakes: 500,
} as const;

/** What was found, each thing once */
class Report {
  bad: Problem[] = [];
  warn: Problem[] = [];
  private said = new Set<string>();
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
  private first(at: string, note: Note): boolean {
    const key = JSON.stringify([at, note]);
    return !this.said.has(key) && Boolean(this.said.add(key));
  }
}

// ─── the shape ─────────────────────────────────────────────

type Check = (v: unknown, at: string, r: Report) => void;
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
    if (typeof v !== 'string') return r.no(at, ['notText']);
    if (v.length > most) r.no(at, ['textTooLong', most, v.length]);
    const out = OUTSIDE.exec(v);
    if (out) r.no(at, ['outside', quote(out[0])]);
  };
const name: Check = (v, at, r) => {
  if (typeof v !== 'string') r.no(at, ['notText']);
  else if (!isName(v)) r.no(at, ['badName', quote(v)]);
};
const num =
  (low: number, high: number, whole = false): Check =>
  (v, at, r) => {
    if (typeof v !== 'number' || !(v >= low && v <= high) || (whole && !Number.isInteger(v))) r.no(at, [whole ? 'notWhole' : 'notNumber', low, high]);
  };
const flag: Check = (v, at, r) => {
  if (typeof v !== 'boolean') r.no(at, ['notFlag']);
};
const oneOf =
  (all: readonly string[]): Check =>
  (v, at, r) => {
    if (typeof v !== 'string' || !all.includes(v)) r.no(at, ['notOneOf', quote(v), all.join(' · ')]);
  };
const tone: Check = (v, at, r) => {
  if (typeof v !== 'string' || !(TONES as readonly string[]).includes(v)) r.no(at, ['badTone', quote(v), TONES.join(' · ')]);
};
const cell: Check = (v, at, r) => {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => Number.isInteger(n))) r.no(at, ['notCell']);
};
const letter: Check = (v, at, r) => {
  if (typeof v !== 'string' || v.length !== 1) r.no(at, ['notLetter']);
};
const list =
  (item: Check, most = 1000): Check =>
  (v, at, r) => {
    if (!Array.isArray(v)) return r.no(at, ['notList']);
    if (v.length > most) return r.no(at, ['listTooLong', most, v.length]);
    for (const [i, x] of v.entries()) if (!r.full) item(x, `${at}[${i}]`, r);
  };
/** An object whose keys the agent chooses */
const record =
  (key: Check, value: Check, most = 1000): Check =>
  (v, at, r) => {
    if (!isObject(v)) return r.no(at, ['notObject']);
    const all = Object.entries(v);
    if (all.length > most) return r.no(at, ['listTooLong', most, all.length]);
    for (const [k, x] of all) {
      if (r.full) return;
      key(k, at, r);
      value(x, `${at}.${k}`, r);
    }
  };
/** An object with these keys and no others */
const shape =
  (fields: Record<string, Field>): Check =>
  (v, at, r) => {
    if (!isObject(v)) return r.no(at, ['notObject']);
    unknown(v, at || 'scenario', r, Object.keys(fields));
    for (const [k, f] of Object.entries(fields)) {
      if (v[k] !== undefined) f.check(v[k], at ? `${at}.${k}` : k, r);
      else if (f.need) r.no(at ? `${at}.${k}` : k, ['missing']);
    }
  };

/** Words that ask for a link or a hidden input get the reason, any other unknown word gets the ones that exist */
function unknown(v: Record<string, unknown>, at: string, r: Report, known: string[]): void {
  const odd = Object.keys(v).filter((k) => !known.includes(k));
  if (!odd.length) return;
  if (odd.some((k) => /^(?:href|link|url|src)$/i.test(k))) r.no(at, ['noLink']);
  else if (odd.some((k) => asksForSecret(k) || asksForSecret(String(v[k])))) r.no(at, ['noSecret']);
  else r.no(at, ['unknownWord', odd.slice(0, 8).join(' · '), known.length <= 14 ? known.join(' · ') : '']);
}

const value: Check = (v, at, r) => {
  if (typeof v === 'string') text(500)(v, at, r);
  else if (typeof v !== 'boolean' && !(typeof v === 'number' && Number.isFinite(v))) r.no(at, ['notValue']);
};
const row: Check = (v, at, r) => record(name, value)(v, at, r);
const pairs: Check = (v, at, r) => {
  if (isObject(v) && !Object.keys(v).length) r.no(at, ['emptyCond']);
  else record(name, value)(v, at, r);
};
const cond: Check = (v, at, r) => {
  if (!Array.isArray(v)) pairs(v, at, r);
  else if (!v.length) r.no(at, ['emptyCond']);
  else list(pairs, 20)(v, at, r);
};

type Verbs = Record<string, { check: Check; with?: Record<string, Field> }>;
/** One word out of these, with what goes with it: `{ "give": "key", "count": 1 }` */
const verbs =
  (all: Verbs): Check =>
  (v, at, r) => {
    if (!isObject(v)) return r.no(at, ['notObject']);
    const said = Object.keys(v).filter((k) => Object.hasOwn(all, k));
    if (!said.length) return r.no(at, ['unknownDo', Object.keys(v).slice(0, 8).join(' · '), Object.keys(all).join(' · ')]);
    if (said.length > 1) return r.no(at, ['oneAtATime', said.join(' · ')]);
    const one = all[said[0]];
    shape({ [said[0]]: need(one.check), ...one.with })(v, at, r);
  };

const DIR = Object.values(SIDE_DIR);
const THING = { cast: need(name), id: may(name), at: need(cell) };
const count = { count: may(num(1, 999, true)) };
const EFFECTS: Verbs = {
  say: { check: text(200), with: { by: may(name) } },
  give: { check: name, with: count },
  take: { check: name, with: count },
  heal: { check: num(0, 20), with: { more: may(num(0, 10, true)) } },
  open: { check: cell, with: { as: need(letter) } },
  look: { check: name, with: { as: need(name) } },
  put: { check: shape(THING) },
  remove: { check: name },
  win: { check: text(200) },
};
const ACTS: Verbs = {
  go: { check: name },
  set: { check: record(name, value) },
  add: { check: record(name, (v, at, r) => (isObject(v) ? row(v, at, r) : num(-1e9, 1e9)(v, at, r))) },
  toast: { check: text(200) },
};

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
const DOOR = {
  at: need(cell),
  to: need(name),
  arrive: need(cell),
  face: may(oneOf(DIR)),
  needs: may(record(name, (v, at, r) => (typeof v === 'boolean' ? undefined : num(1, 999, true)(v, at, r)))),
  as: may(letter),
};
const RULE = {
  on: need((v, at, r) => {
    if (typeof v !== 'string' || !/^(?:enter|clear|touch \S+)$/.test(v)) r.no(at, ['badOn', quote(v)]);
  }),
  once: may(flag),
  if: may(cond),
  unless: may(cond),
  do: need(list(verbs(EFFECTS), 60)),
};
const SCENE = {
  id: need(name),
  name: may(text(60)),
  about: may(text(300)),
  map: need(list((v, at, r) => (typeof v === 'string' ? undefined : r.no(at, ['notText'])), 200)),
  doors: may(list(shape(DOOR), 200)),
  sides: may(shape(Object.fromEntries(Object.keys(SIDE_DIR).map((s) => [s, may(name)])))),
  things: may(list(shape(THING), 200)),
  rules: may(list(shape(RULE), 200)),
};
const HEAD = { kind: need(oneOf(['game', 'app'])), title: need(text(100)), about: may(text(300)), demo: may(list(text(1200), MOST.orders)) };
/** Two whole numbers, each within its own limits */
const twoOf =
  (across: Check, down: Check): Check =>
  (v, at, r) => {
    if (!Array.isArray(v) || v.length !== 2) return r.no(at, ['notCell']);
    across(v[0], `${at}[0]`, r);
    down(v[1], `${at}[1]`, r);
  };
const GAME = {
  ...HEAD,
  size: need(twoOf(num(8, MOST.across, true), num(6, MOST.down, true))),
  tiles: need(record(letter, name, MOST.letters)),
  solid: need(text(MOST.letters)),
  names: may(record(name, text(60))),
  cast: need(record(name, shape(CAST))),
  has: may(record(name, (v, at, r) => (typeof v === 'boolean' ? undefined : num(0, 1e6)(v, at, r)))),
  start: need(shape({ scene: need(name), at: need(cell) })),
  scenes: need(places(SCENE)),
  goal: may(text(300)),
};

/** What a part can be — exactly one of these */
const KINDS = ['text', 'button', 'tag', 'icon', 'image', 'meter', 'input', 'row', 'col', 'each'] as const;
const PART: Record<string, Field> = {
  text: may(text(2000)),
  button: may(text(100)),
  tag: may(text(100)),
  icon: may(oneOf(ICONS)),
  image: may(text(100)),
  meter: may(
    list((v, at, r) => {
      if (!Array.isArray(v) || v.length !== 2) return r.no(at, ['notMeter']);
      name(v[0], `${at}[0]`, r);
      tone(v[1], `${at}[1]`, r);
    }, 20),
  ),
  input: may(text(200)),
  row: may(list((v, at, r) => part(v, at, r))),
  col: may(list((v, at, r) => part(v, at, r))),
  each: may(name),
  show: may((v, at, r) => part(v, at, r)),
  gap: may(num(0, 400)),
  value: may(text(100)),
  alt: may(text(300)),
  look: may(oneOf(['main', 'plain', 'ghost', 'warn'])),
  id: may(name),
  tap: may(list(verbs(ACTS), 40)),
  if: may(cond),
  unless: may(cond),
  dim: may(cond),
  w: may(num(1, 2000)),
  h: may(num(1, 2000)),
  grow: may(num(0, 20)),
  pad: may((v, at, r) => (Array.isArray(v) && v.length === 2 ? v.forEach((n) => num(0, 400)(n, at, r)) : num(0, 400)(v, at, r))),
  fill: may(tone),
  line: may((v, at, r) => (v === true ? undefined : tone(v, at, r))),
  round: may(num(0, 100)),
  align: may(oneOf(['middle', 'fill'])),
  stretch: may(flag),
  size: may((v, at, r) => (typeof v === 'number' ? num(10, 60)(v, at, r) : oneOf(['s', 'm', 'l', 'xl'])(v, at, r))),
  bold: may(flag),
  tone: may(tone),
  nowrap: may(flag),
};
function part(v: unknown, at: string, r: Report): void {
  shape(PART)(v, at, r);
  if (!isObject(v)) return;
  const kinds = KINDS.filter((k) => v[k] !== undefined);
  if (kinds.length > 1) r.no(at, ['oneKind', kinds.join(' · ')]);
  else if (!kinds.length && v.gap === undefined) r.no(at, ['noKind', [...KINDS, 'gap'].join(' · ')]);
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
const APP = {
  ...HEAD,
  device: may(oneOf(DEVICES)),
  workspace: may(text(60)),
  data: may(record(name, (v, at, r) => (Array.isArray(v) ? list(row, MOST.rows)(v, at, r) : value(v, at, r)))),
  names: may(record(name, (v, at, r) => (isObject(v) ? shape({ name: need(text(60)), values: may(record(() => undefined, text(60))) })(v, at, r) : text(60)(v, at, r)))),
  badges: may(record(oneOf(HUB_TABS), name)),
  start: need(name),
  screens: need(places(SCREEN)),
  goal: may(cond),
};

/** Every word a document can use — the guides have to explain them all (test/scenario-guide.test.ts) */
export const VOCABULARY = {
  game: [GAME, CAST, DOOR, RULE, SCENE, THING, EFFECTS, ...Object.values(EFFECTS).map((e) => e.with ?? {})].flatMap((x) => Object.keys(x)),
  app: [APP, SCREEN, PART, ACTS].flatMap((x) => Object.keys(x)),
};

/** Scenes or screens: at least one, called by their id in the answers */
function places(fields: Record<string, Field>): Check {
  const one = shape(fields);
  return (v, at, r) => {
    if (!Array.isArray(v)) return r.no(at, ['notList']);
    if (!v.length) return r.no(at, ['emptyList']);
    if (v.length > MOST.places) return r.no(at, ['listTooLong', MOST.places, v.length]);
    v.forEach((x, i) => one(x, isObject(x) && typeof x.id === 'string' && isName(x.id) ? `${at}.${x.id}` : `${at}[${i}]`, r));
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
const color: Check = (v, at, r) => {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) r.no(at, ['notColor']);
};
const poses = (frame: Check): Check => {
  const frames = record(name, (v, at, r) => (Array.isArray(v) && !v.length ? r.no(at, ['emptyList']) : list(frame, MOST.frames)(v, at, r)));
  return (v, at, r) => (isObject(v) && !Object.keys(v).length ? r.no(at, ['emptyPoses']) : frames(v, at, r));
};
const PIXELS = { ...OBJECT_HEAD, palette: need(record(letter, color)), poses: need(poses(list((v, at, r) => (typeof v === 'string' ? undefined : r.no(at, ['notText'])), MOST.points))) };
const SHEET = {
  ...OBJECT_HEAD,
  image: need((v, at, r) => {
    if (typeof v !== 'string' || !/^[\w.-]{1,100}$/.test(v)) r.no(at, ['badImage']);
  }),
  cell: need(twoOf(num(1, MOST.points, true), num(1, MOST.points, true))),
  poses: need(poses(twoOf(num(0, 999, true), num(0, 999, true)))),
};

function checkObjects(objects: unknown, r: Report): LookObject[] {
  if (!Array.isArray(objects)) {
    r.no('objects', ['notList']);
    return [];
  }
  const big = tooMuch(objects, MOST.objectChars);
  if (big) {
    r.no('objects', big);
    return [];
  }
  const seen = new Set<string>();
  objects.forEach((o: unknown, i) => {
    const at = isObject(o) && typeof o.name === 'string' && isName(o.name) ? o.name : `objects[${i}]`;
    shape(isObject(o) && o.how === 'sheet' ? SHEET : PIXELS)(o, at, r);
    if (seen.has(at)) r.no(at, ['twice', at]);
    seen.add(at);
    if (isObject(o) && o.how === 'pixels' && isObject(o.poses)) drawings(o.poses, isObject(o.palette) ? o.palette : {}, at, r);
  });
  return objects as LookObject[];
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

const effectsOf = (s: Scene): Effect[] => (s.rules ?? []).flatMap((x) => x.do);
/** The names of the objects a document is drawn with, each once: the letters of the maps, the cast with what it throws and swings, and what a
 *  rule turns something into. An app is drawn without objects. For a document whose shape is right. */
export function looksOf(doc: ScenarioDoc): string[] {
  if (doc.kind === 'app') return [];
  const used = [
    ...Object.values(doc.tiles),
    ...Object.values(doc.cast).flatMap((c) => [c.look, c.throws, c.blade]),
    ...doc.scenes.flatMap((s) => effectsOf(s).flatMap((e) => ('look' in e ? [e.as] : []))),
  ];
  return [...new Set(used)].filter((l) => l !== undefined);
}
const condNames = (c: Cond | undefined): string[] => (c === undefined ? [] : (Array.isArray(c) ? c : [c]).flatMap((x) => Object.keys(x)));

function checkGame(doc: GameDoc, looks: Set<string>, r: Report): void {
  const [w, h] = doc.size;
  const scene = new Map(doc.scenes.map((s) => [s.id, s]));
  const carried = new Set([...Object.keys(doc.has ?? {}), ...doc.scenes.flatMap((s) => effectsOf(s).flatMap((e) => ('give' in e ? [e.give] : [])))]);
  const inside = ([x, y]: Cell, wide = 1) => x >= 0 && y >= 0 && x + wide <= w && y + wide <= h;
  const letterAt = (id: string, [x, y]: Cell) => scene.get(id)?.map[y]?.[x];
  const shut = (id: string, at: Cell) => {
    const c = letterAt(id, at);
    return c === undefined || doc.solid.includes(c);
  };
  const carries = (names: string[], at: string) => {
    for (const k of names) if (!carried.has(k)) r.no(at, ['notCarried', k]);
  };
  const known = (cast: string, at: string) => {
    if (!Object.hasOwn(doc.cast, cast)) r.no(at, ['notInCast', cast]);
    return Object.hasOwn(doc.cast, cast);
  };

  if (!Object.hasOwn(doc.cast, 'hero')) r.no('cast.hero', ['noHero']);
  else if (doc.cast.hero.needs !== undefined) carries([doc.cast.hero.needs], 'cast.hero.needs');
  for (const c of new Set(doc.solid)) if (!Object.hasOwn(doc.tiles, c)) r.no('solid', ['unknownLetter', c]);
  if (!scene.has(doc.start.scene)) r.no('start.scene', ['noScene', doc.start.scene]);

  const before = r.bad.length;
  sameIds(doc.scenes, 'scenes', r);
  for (const s of doc.scenes) {
    if (s.map.length !== h) r.no(s.id, ['mapRows', h, s.map.length]);
    s.map.forEach((line, y) => {
      if (line.length !== w) r.no(s.id, ['mapRow', y + 1, w, line.length]);
      for (const c of new Set(line)) if (!Object.hasOwn(doc.tiles, c)) r.no(s.id, ['unknownLetter', c]);
    });
  }
  if (r.bad.length > before) return; // from here on a scene and its cells can be looked up

  if (scene.has(doc.start.scene) && (!inside(doc.start.at) || shut(doc.start.scene, doc.start.at))) r.no('start.at', ['startBlocked']);
  for (const s of doc.scenes) {
    const here = `scenes.${s.id}`;
    const effects = effectsOf(s);
    /** cells of this scene that a rule changes into something open */
    const opened = new Set(effects.flatMap((e) => ('open' in e && !doc.solid.includes(e.as) ? [String(e.open)] : [])));
    const put = effects.flatMap((e) => ('put' in e ? [{ ...e.put, id: e.put.id ?? e.put.cast }] : []));
    const things = (s.things ?? []).map((t, i) => ({ ...t, id: idOf(t, i) }));
    const ids = new Set([...things, ...put].map((t) => t.id));

    (s.doors ?? []).forEach((d, i) => {
      const at = `${here}.doors[${i}]`;
      if (!inside(d.at)) r.no(`${at}.at`, ['outOfMap', d.at.join(', ')]);
      else if (d.needs && !shut(s.id, d.at)) r.no(at, ['lockedButOpen', letterAt(s.id, d.at) ?? '']);
      else if (!d.needs && shut(s.id, d.at) && !opened.has(String(d.at)) && !s.doors?.some((x) => x.needs && x.to === d.to)) r.note(at, ['nobodyOpens']);
      if (d.needs) carries(Object.keys(d.needs), `${at}.needs`);
      if (d.needs && d.as === undefined) r.no(at, ['lockedNeedsAs']);
      if (d.as !== undefined) letterOpen(doc, d.as, `${at}.as`, r);
      if (!scene.has(d.to)) r.no(s.id, ['doorToNowhere', d.to]);
      else if (!inside(d.arrive) || shut(d.to, d.arrive)) r.no(s.id, ['arriveBlocked', d.to]);
    });
    for (const [side, to] of Object.entries(s.sides ?? {}) as [Side, string][]) {
      if (!scene.has(to)) r.no(s.id, ['sideToNowhere', to]);
      else checkSide(doc, s, side, to, shut, r);
    }

    things.forEach((t, i) => checkThing(t, `${here}.things[${i}]`));
    sameIds(things, `${here}.things`, r);
    (s.rules ?? []).forEach((x, i) => {
      const at = `${here}.rules[${i}]`;
      const id = /^touch (.+)$/.exec(x.on)?.[1];
      if (id !== undefined && !ids.has(id)) r.no(at, ['notInThisScene', id]);
      carries([...condNames(x.if), ...condNames(x.unless)], at);
      x.do.forEach((e, j) => checkEffect(e, `${at}.do[${j}]`, ids));
    });
    const foes = new Set([...things, ...put].filter((t) => Object.hasOwn(doc.cast, t.cast) && doc.cast[t.cast].role === 'enemy').map((t) => t.id));
    if (foes.size > MOST.foes) r.no(s.id, ['tooManyFoes', MOST.foes, foes.size]);

    function checkThing(t: { cast: string; id: string; at: Cell }, at: string): void {
      if (!known(t.cast, at)) return;
      if (t.cast === 'hero') return r.no(at, ['heroIsNoThing']);
      const c = doc.cast[t.cast];
      if (!inside(t.at, c.size)) return r.no(`${at}.at`, ['outOfMap', t.at.join(', ')]);
      if (!c.flies && cellsFrom(t.at, c.size).some((x) => shut(s.id, x) && !opened.has(String(x)))) r.no(at, ['onBlocked', t.id]);
    }
    function checkEffect(e: Effect, at: string, ids: Set<string>): void {
      if ('say' in e && e.by !== undefined) known(e.by, at);
      if ('take' in e) carries([e.take], at);
      if (('give' in e || 'take' in e) && e.count !== undefined) {
        const k = 'give' in e ? e.give : e.take;
        if (typeof doc.has?.[k] !== 'number') r.no(at, ['countNeedsNumber', k]);
      }
      if ('open' in e) {
        if (!inside(e.open)) r.no(at, ['outOfMap', e.open.join(', ')]);
        if (!Object.hasOwn(doc.tiles, e.as)) r.no(at, ['unknownLetter', e.as]);
      }
      if ('put' in e) checkThing({ ...e.put, id: e.put.id ?? e.put.cast }, at);
      const target = 'remove' in e ? e.remove : 'look' in e ? e.look : undefined;
      if (target !== undefined && !ids.has(target)) r.no(at, ['notInThisScene', target]);
    }
  }

  const boxes = looksOf(doc).filter((l) => !looks.has(l));
  if (boxes.length) r.note('objects', ['notUploaded', boxes.join(' · ')]);
  unreached(doc, (id) => [...(scene.get(id)?.doors ?? []).map((d) => d.to), ...Object.values(scene.get(id)?.sides ?? {})], r);
}

function letterOpen(doc: GameDoc, c: string, at: string, r: Report): void {
  if (!Object.hasOwn(doc.tiles, c)) r.no(at, ['unknownLetter', c]);
  else if (doc.solid.includes(c)) r.no(at, ['stillShut', c]);
}

/** Walking off a side needs an open cell here and an open cell at the same place over there */
function checkSide(doc: GameDoc, s: Scene, side: Side, to: string, shut: (id: string, at: Cell) => boolean, r: Report): void {
  const [w, h] = doc.size;
  const [ux] = { north: [0], south: [0], west: [-1], east: [1] }[side];
  const n = ux ? h : w;
  const edge = (i: number, far: boolean): Cell => (ux ? [ux > 0 === far ? 0 : w - 1, i] : [i, (side === 'south') === far ? 0 : h - 1]);
  const open = Array.from({ length: n }, (_, i) => i).filter((i) => !shut(s.id, edge(i, false)));
  const through = open.filter((i) => !shut(to, edge(i, true)));
  if (!open.length) r.no(s.id, ['sideShut', side]);
  else if (!through.length) r.no(s.id, ['sideBlocked', side, to]);
  else if (through.length < open.length) r.note(s.id, ['sidePartly', side, to]);
}

function sameIds(all: { id: string }[], at: string, r: Report): void {
  const seen = new Set<string>();
  for (const { id } of all) {
    if (seen.has(id)) r.no(at, ['twice', id]);
    seen.add(id);
  }
}

function unreached(doc: ScenarioDoc, next: (id: string) => string[], r: Report): void {
  const seen = new Set([startOf(doc)]);
  for (const id of seen) for (const to of next(id)) seen.add(to);
  for (const s of placesOf(doc)) if (!seen.has(s.id)) r.note(s.id, ['unreached']);
}

// ─── the meaning: an app ─────────────────────────────────────────────

/** How many values an act changes */
function writesOf(a: Act): number {
  if ('set' in a) return Object.keys(a.set).length;
  if ('add' in a) return Object.values(a.add).reduce<number>((n, x) => n + (typeof x === 'object' ? Object.keys(x).length : 1), 0);
  return 0;
}

function checkApp(doc: AppDoc, r: Report): void {
  const data = doc.data ?? {};
  const has = (k: string) => Object.hasOwn(data, k);
  const isList = (k: string) => has(k) && Array.isArray(data[k]);
  const screens = new Set(doc.screens.map((s) => s.id));
  sameIds(doc.screens, 'screens', r);
  if (!screens.has(doc.start)) r.no('start', ['noScreen', doc.start]);
  for (const k of Object.keys(doc.names ?? {})) if (!has(k)) r.no('names', ['noValue', k]);
  for (const [tab, k] of Object.entries(doc.badges ?? {})) if (!has(k)) r.no(`badges.${tab}`, ['noValue', k]);
  for (const k of condNames(doc.goal)) if (!has(k)) r.no('goal', ['noValue', k]);

  /** what the items of each list are made of — those it starts with and those a tap adds */
  const fields = new Map<string, Set<string>>();
  const learn = (k: string, x: Row) => {
    const all = fields.get(k) ?? new Set();
    for (const f of Object.keys(x)) all.add(f);
    fields.set(k, all);
  };
  /** how long each list can get */
  const longest = new Map(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
  for (const [k, v] of Object.entries(data)) if (Array.isArray(v)) v.forEach((x) => learn(k, x));
  const roots = (s: Screen): [Part, string][] => [
    [s.body, 'body'],
    ...(s.foot ? [[s.foot, 'foot'] as [Part, string]] : []),
    ...(s.over ?? []).map((o, i): [Part, string] => [o, `over[${i}]`]),
  ];
  for (const s of doc.screens)
    for (const a of roots(s).flatMap(([root]) => partsIn(root).flatMap((p) => p.tap ?? [])))
      for (const [k, x] of Object.entries('add' in a ? a.add : {})) {
        if (typeof x !== 'object') continue;
        learn(k, x);
        longest.set(k, MOST_ROWS);
      }

  for (const s of doc.screens) {
    const repeated = new Set<string>();
    const single = new Set<string>();
    let drawn = 0;
    for (const [root, where] of roots(s)) {
      const at = `screens.${s.id}.${where}`;
      if (root.each !== undefined) r.no(at, ['eachNeedsBox']);
      if (where.startsWith('over') && root.if === undefined && root.unless === undefined) r.no(at, ['alwaysOpen']);
      walk(root, at, undefined, undefined);
    }
    for (const id of single) if (repeated.has(id.replace(/-\d+$/, '')) && /-\d+$/.test(id)) r.no(`screens.${s.id}`, ['idOfItem', id]);
    if (drawn > MOST.drawn) r.no(`screens.${s.id}`, ['tooMuchDrawn', MOST.drawn, drawn]);

    /** `list` = the list this part is repeated for, `before` = the part in front of it — for the first of a row or col, what stands in front of that */
    function walk(p: Part, at: string, list: string | undefined, before: Part | undefined): void {
      const mine = (k: string) => list !== undefined && (fields.get(list)?.has(k) ?? false);
      const times = list === undefined ? 1 : (longest.get(list) ?? 0);
      const known = (k: string, here = at) => {
        drawn += times;
        if (!has(k) && !mine(k)) r.no(here, ['noValue', k]);
      };
      drawn += times;
      const slots = (t: string | undefined, here = at) => {
        for (const m of (t ?? '').matchAll(SLOT)) known(m[1], here);
      };
      for (const t of [p.text, p.button, p.tag, p.image, p.input]) slots(t);
      for (const k of [p.if, p.unless, p.dim].flatMap(condNames)) known(k);
      for (const [k] of p.meter ?? []) known(k, `${at}.meter`);
      if (p.id !== undefined) (list === undefined ? single : repeated).add(p.id);
      if (p.tap && p.id === undefined) r.no(at, ['tapNeedsId']);
      if (p.dim !== undefined && !partsIn(p).some((k) => k.tap ?? k.input !== undefined)) r.no(at, ['dimNeedsTap']);
      if (p.input !== undefined) checkInput(p, at, known, before);
      else if (p.value !== undefined) r.no(at, ['valueNeedsInput']);
      const writes = (p.tap ?? []).reduce((n, a) => n + writesOf(a), 0);
      if (writes > MOST.writes) r.no(`${at}.tap`, ['tooManyWrites', MOST.writes, writes]);
      (p.tap ?? []).forEach((a, i) => {
        const here = `${at}.tap[${i}]`;
        if ('go' in a && !screens.has(a.go)) r.no(here, ['noScreen', a.go]);
        if ('toast' in a) slots(a.toast, here);
        if ('set' in a)
          for (const [k, v] of Object.entries(a.set)) {
            known(k, here);
            if (isList(k)) r.no(here, ['setList', k]);
            if (typeof v === 'string') slots(v, here);
          }
        if ('add' in a)
          for (const [k, v] of Object.entries(a.add)) {
            known(k, here);
            if (typeof v === 'object') {
              if (!isList(k)) r.no(here, ['addNeedsList', k]);
              for (const x of Object.values(v)) if (typeof x === 'string') slots(x, here);
            } else if (isList(k)) r.no(here, ['addNeedsItem', k]);
            else if (has(k) && !mine(k) && typeof data[k] !== 'number') r.no(here, ['addNeedsNumber', k]);
          }
      });
      if (p.each !== undefined) {
        if (list !== undefined) r.no(at, ['eachInEach']);
        if (!isList(p.each)) r.no(at, ['noList', p.each]); // without the list none of its values would be known: one mistake, one answer
        else if (!p.show) r.no(at, ['eachNeedsShow']);
        else walk(p.show, `${at}.show`, p.each, undefined);
      } else if (p.show) r.no(at, ['showNeedsEach']);
      for (const box of ['row', 'col'] as const) p[box]?.forEach((k, i, all) => walk(k, `${at}.${box}[${i}]`, list, i ? all[i - 1] : before));
    }
  }

  /** The words around an input are what a person reads as the question */
  function checkInput(p: Part, at: string, known: (k: string) => void, before: Part | undefined): void {
    const tied = slotName(p.value);
    if (p.id === undefined) r.no(at, ['inputNeedsId']);
    if (!tied) return r.no(at, ['inputNeedsValue']);
    known(tied);
    if (isList(tied)) r.no(at, ['setList', tied]);
    const called = doc.names?.[tied];
    // a box with a single text in it is a label too
    const [label, ...others] = before ? partsIn(before).flatMap((k) => k.text ?? []) : [];
    const asked = [p.input, p.id, tied, p.alt, others.length ? undefined : label, typeof called === 'object' ? called.name : called];
    if (asked.some((s) => s !== undefined && asksForSecret(s))) r.no(at, ['noSecret']);
  }

  // a menu of the hub's frame opens the first screen of its tab
  const byMenu = doc.device === 'hub' ? doc.screens.filter((s, i, all) => s.tab && all.findIndex((x) => x.tab === s.tab) === i).map((s) => s.id) : [];
  unreached(doc, (id) => [...byMenu, ...goesFrom(doc.screens.find((s) => s.id === id))], r);

  function goesFrom(s: Screen | undefined): string[] {
    return s ? roots(s).flatMap(([p]) => partsIn(p).flatMap((k) => (k.tap ?? []).flatMap((a) => ('go' in a ? [a.go] : [])))) : [];
  }
}

// ─── both ─────────────────────────────────────────────

export interface Checked {
  bad: Problem[];
  /** worth knowing, no reason to refuse it */
  warn: Problem[];
}

/** Looks at a document and the objects that belong to it — whatever they are: nothing about them is taken for granted */
export function check(doc: unknown, objects: unknown = []): Checked {
  const r = new Report();
  const looks = checkObjects(objects, r);
  if (!isObject(doc)) r.no('scenario', ['notObject']);
  else if (doc.kind !== 'game' && doc.kind !== 'app') r.no('kind', ['badKind']);
  else {
    const big = tooMuch(doc, MOST.chars);
    if (big) r.no('scenario', big);
    else shape(doc.kind === 'game' ? GAME : APP)(doc, '', r);
  }
  if (!r.bad.length) {
    const d = doc as unknown as ScenarioDoc;
    if (d.kind === 'game') checkGame(d, new Set(looks.map((o) => o.name)), r);
    else checkApp(d, r);
    if (!d.demo?.length) r.note('demo', ['noDemo']);
  }
  return answer(r, 'scenario');
}

/** The objects by themselves, before any document uses them */
export function checkLooks(objects: unknown): Checked {
  const r = new Report();
  checkObjects(objects, r);
  return answer(r, 'objects');
}

/** The first problems, and how many more there are */
function answer(r: Report, at: string): Checked {
  const over = r.bad.length - MOST.answers;
  return { bad: over > 0 ? [...r.bad.slice(0, MOST.answers), { at, note: ['more', over] }] : r.bad, warn: r.warn };
}
