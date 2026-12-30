// The rules of a game, played 60 steps a second. The same document, seed and inputs give the same result everywhere — in the hub when a
// scenario is saved, and in the browser when a person opens it.
//
// ⛔ Arithmetic, Math.abs · floor · max · min · round · sign · sqrt, and nothing else of Math: browsers may disagree about the last digit of a
//   sine or a hypot, and a minute later that is a different game.
import { comesTrue, rand } from './chance';
import { everyStep } from './steps';
import { from, holds, suits } from './values';
import type { Cell, Dir, Due, Effect, Foe, GameDoc, GameState, Input, Scene, Side, Thing } from './types';
import type { Note } from './words';

export const HZ = 60;
export const DT = 1 / HZ;
export const DIRS: Record<Dir, Cell> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Thrown things pass over this letter even when nobody can walk there: water */
export const WATER = '~';
/** Older lines are dropped, so that a moment stays small enough to store however long someone plays */
const LOG_LINES = 300;
/** The oldest thrown things vanish beyond this many, so that a step always takes about as long — and so do the marks for the drawing */
const MOST_SHOTS = 200;
const MOST_MARKS = 200;
/** This much can be put off at once */
export const MOST_WAITS = 40;
/** Nobody carries more than this of anything */
export const MOST_HELD = 1e9;
/** When this much has happened in one step, whatever else is due waits for the next one */
const MOST_AT_ONCE = 200;
/** Something put off happens a step early: an order "wait 2" of the demo is at times one step short of two seconds, and is meant to be long
 *  enough for a wait of two */
const SOON = 1.5 * DT;

const scenes = new WeakMap<GameDoc, Map<string, Scene>>();
export function sceneOf(doc: GameDoc, id: string): Scene {
  let by = scenes.get(doc);
  if (!by) scenes.set(doc, (by = new Map(doc.scenes.map((s) => [s.id, s]))));
  const s = by.get(id);
  if (!s) throw new Error(`no scene "${id}"`);
  return s;
}

/** What is kept for one scene. Its own record and never an inherited one: whatever a scene is called, nothing outside the game is touched. */
function kept<T>(all: Record<string, Record<string, T>>, scene: string): Record<string, T> {
  if (!Object.hasOwn(all, scene)) all[scene] = {};
  return all[scene];
}

/** The letter in a cell now — a rule or a key may have changed it */
export function tileIn(doc: GameDoc, st: GameState, scene: string, x: number, y: number): string | undefined {
  return st.opened[scene]?.[`${x},${y}`] ?? sceneOf(doc, scene).map[y]?.[x];
}
const solidIn = (doc: GameDoc, st: GameState, scene: string, x: number, y: number): boolean => {
  const c = tileIn(doc, st, scene, x, y);
  return c === undefined || doc.solid.includes(c);
};
export const solidAt = (doc: GameDoc, st: GameState, x: number, y: number): boolean => solidIn(doc, st, st.scene, x, y);

export const nameOf = (doc: GameDoc, id: string): string => doc.names?.[id] ?? id;
/** A thing without an id gets one from its cast and its place in the list */
export const idOf = (t: Thing, i: number): string => t.id ?? `${t.cast}-${i + 1}`;
const sizeOf = (doc: GameDoc, cast: string): number => doc.cast[cast].size ?? 1;
/** The cells that something takes up, counted from its top left one */
export const cellsFrom = ([x, y]: Cell, size = 1): Cell[] => Array.from({ length: size * size }, (_, k): Cell => [x + (k % size), y + Math.floor(k / size)]);

// ─── start and change of scene ─────────────────────────────

/** `demo` = it is going to be played by the orders of its demo: from the first rule on nothing is left to chance. Whoever takes it over sets
 *  `st.demo` to false. */
export function newGame(doc: GameDoc, seed = 7, demo = false): GameState {
  const st = untouched(doc, seed);
  st.demo = demo;
  fire(doc, st, 'enter');
  return st;
}

/** The hero stands in the first scene and no rule has been looked at yet */
function untouched(doc: GameDoc, seed: number): GameState {
  const hearts = doc.cast.hero.hearts ?? 3;
  const st: GameState = {
    t: 0,
    seed,
    demo: false,
    miss: 0,
    scene: doc.start.scene,
    seen: [],
    has: { ...doc.has },
    hero: { x: 0, y: 0, dir: 'down', hp: hearts, max: hearts, safe: 0, swing: 0, walk: 0, struck: [] },
    foes: [],
    shots: [],
    things: [],
    gone: {},
    placed: {},
    looks: {},
    opened: {},
    done: {},
    count: {},
    near: {},
    say: null,
    queue: [],
    waits: [],
    used: {},
    rest: {},
    clear: false,
    move: null,
    over: null,
    log: [],
    fx: [],
  };
  place(doc, st, doc.start.scene, doc.start.at);
  return st;
}

/** Puts the hero into a scene. What was taken, put, opened or redrawn there stays; enemies that are still standing begin again. */
function place(doc: GameDoc, st: GameState, id: string, at: Cell): void {
  st.scene = id;
  if (!st.seen.includes(id)) st.seen.push(id);
  st.hero.x = at[0] + 0.5;
  st.hero.y = at[1] + 0.5;
  st.hero.swing = 0;
  st.shots = [];
  st.fx = [];
  st.foes = [];
  st.things = [];
  st.near = {};
  const put = st.placed[id] ?? {};
  for (const [i, t] of (sceneOf(doc, id).things ?? []).entries()) if (!put[idOf(t, i)]?.instead) spawn(doc, st, { ...t, id: idOf(t, i) });
  for (const t of Object.values(put)) spawn(doc, st, t);
}

function spawn(doc: GameDoc, st: GameState, t: Thing): void {
  const id = t.id ?? t.cast;
  if (st.gone[st.scene]?.[id]) return;
  const c = doc.cast[t.cast];
  const half = (c.size ?? 1) / 2;
  const it = { id, cast: t.cast, look: st.looks[st.scene]?.[id] ?? c.look, x: t.at[0] + half, y: t.at[1] + half };
  if (c.role === 'enemy') st.foes.push({ ...it, dir: 'down', walk: 0, hits: c.hits ?? 1, hurt: 0, go: 0, reload: 1 + rand(st) * 1.5 });
  else st.things.push(it);
}

/** A scene as it stands before anything happened there — for the still pictures of the scene list and the map */
export function peek(doc: GameDoc, id: string): GameState {
  const st = untouched(doc, 7);
  if (id === doc.start.scene) return st;
  const door = doc.scenes.flatMap((s) => s.doors ?? []).find((d) => d.to === id);
  if (door) {
    place(doc, st, id, door.arrive);
    st.hero.dir = 'up';
    return st;
  }
  // walked into from a side: the first open cell of that edge, one step in — otherwise the lowest open cell
  const [w, h] = doc.size;
  const { map } = sceneOf(doc, id);
  const isOpen = ([x, y]: Cell) => map[y]?.[x] !== undefined && !doc.solid.includes(map[y][x]);
  const down = (x: number) => Array.from({ length: h }, (_, y): Cell => [x, y]).find(isOpen);
  const across = (y: number) => Array.from({ length: w }, (_, x): Cell => [x, y]).find(isOpen);
  const side = doc.scenes.flatMap((s) => Object.entries(s.sides ?? {}) as [Side, string][]).find(([, to]) => to === id)?.[0];
  const edge = side && { east: down(0), west: down(w - 1), south: across(0), north: across(h - 1) }[side];
  if (side && edge) {
    const [ux, uy] = DIRS[SIDE_DIR[side]];
    const inner: Cell = [edge[0] + ux, edge[1] + uy];
    place(doc, st, id, isOpen(inner) ? inner : edge);
    st.hero.dir = SIDE_DIR[side];
    return st;
  }
  place(doc, st, id, Array.from({ length: h }, (_, i) => across(h - 1 - i)).find((c) => c) ?? [0, 0]);
  st.hero.dir = 'up';
  return st;
}

export const SIDE_DIR: Record<Side, Dir> = { north: 'up', south: 'down', west: 'left', east: 'right' };

// ─── rules ─────────────────────────────────────────────

/** `scene` = where it happened, when that is not where the hero is */
const log = (st: GameState, note: Note, scene = st.scene): void => {
  st.log.push({ t: Math.round(st.t * 10) / 10, scene, note });
  if (st.log.length > LOG_LINES) st.log.shift();
};

/**
 * Something happened: every rule of the scene that waits for it is looked at, in the order they are written. All of them are judged by what
 * the hero carries at that moment — what one rule gives is seen by the next event, not by the next rule. A rule whose condition does not
 * hold has not been used up. `late` = it happened by itself: what comes of it counts as something that was put off.
 */
function fire(doc: GameDoc, st: GameState, on: string, late = false): void {
  const done = kept(st.done, st.scene);
  const get = from(st.has);
  for (const [i, r] of (sceneOf(doc, st.scene).rules ?? []).entries()) {
    if (r.on !== on || (r.once !== false && done[i])) continue;
    if (!holds(r.if, get) || (r.unless !== undefined && holds(r.unless, get))) continue;
    done[i] = true;
    st.queue.push(...(late ? due(r.do, st.scene) : r.do));
  }
  drain(doc, st);
}

/** The hero, as the id of what `look` changes — unless the scene has something of its own that is called that: then the word means that thing */
const HERO = 'hero';
const heroes = new WeakMap<Scene, boolean>();
function ownsHero(s: Scene): boolean {
  let own = heroes.get(s);
  if (own === undefined) {
    own = (s.things ?? []).some((t) => t.id === HERO) || (s.rules ?? []).some((r) => everyStep(r.do).some((e) => 'put' in e && e.put.id === HERO));
    heroes.set(s, own);
  }
  return own;
}

/** How much has happened in a game that is being played, and how much of it was put off or happened by itself — for the hub, which plays demos
 *  between answering others (./rehearse). No part of the moment: it changes nothing. */
const done = new WeakMap<GameState, { all: number; late: number }>();
export const doneIn = (st: GameState): { all: number; late: number } => done.get(st) ?? { all: 0, late: 0 };

/** Works through what the rules asked for. A line of speech stops it until it has been read. */
function drain(doc: GameDoc, st: GameState): void {
  const { all, late } = doneIn(st);
  const n = { all, late };
  while (st.queue.length && !st.say && !st.move && !st.over) {
    const e = st.queue.shift() as Due;
    const here = e.scene ?? st.scene;
    n.all += 1;
    if (e.scene !== undefined) n.late += 1;
    if ('say' in e) st.say = { text: e.say, by: e.by, t: 0 };
    else if ('give' in e) {
      st.has[e.give] = typeof doc.has?.[e.give] === 'number' ? Math.min(MOST_HELD, Number(st.has[e.give] ?? 0) + (e.count ?? 1)) : true;
      st.fx.push({ kind: 'give', what: e.give, t: 0 });
      log(st, ['got', nameOf(doc, e.give)]);
    } else if ('take' in e) {
      st.has[e.take] = typeof doc.has?.[e.take] === 'number' ? Math.max(0, Number(st.has[e.take] ?? 0) - (e.count ?? 1)) : false;
      log(st, ['lost', nameOf(doc, e.take)]);
    } else if ('heal' in e) {
      st.hero.max += e.more ?? 0;
      st.hero.hp = Math.min(st.hero.max, st.hero.hp + e.heal);
      log(st, ['healed']);
    } else if ('open' in e) {
      kept(st.opened, here)[`${e.open[0]},${e.open[1]}`] = e.as;
      log(st, ['opened'], here);
    } else if ('look' in e) {
      if (e.look === HERO && (!here || !ownsHero(sceneOf(doc, here)))) st.hero.look = e.as;
      else {
        kept(st.looks, here)[e.look] = e.as;
        if (here === st.scene) for (const x of [...st.things, ...st.foes]) if (x.id === e.look) x.look = e.as;
      }
    } else if ('put' in e) {
      const t = { ...e.put, id: e.put.id ?? e.put.cast };
      clear(st, here, t.id);
      // what a wait or a chance puts back is the one that was there. A `put` that stands in a rule by itself leaves the scene with both of them
      // once the hero comes back — it always has, and stored scenarios are played as they always were.
      kept(st.placed, here)[t.id] = e.scene === undefined ? t : { ...t, instead: true };
      if (here === st.scene) spawn(doc, st, t);
      log(st, ['appeared', nameOf(doc, t.cast)], here);
    } else if ('remove' in e) {
      clear(st, here, e.remove);
      kept(st.gone, here)[e.remove] = true;
    } else if ('win' in e) {
      st.over = { win: true, text: e.win, t: 0 };
      log(st, ['won', e.win]);
    } else if ('lose' in e) {
      st.over = { win: false, text: e.lose, t: 0 };
      log(st, ['gaveOut', e.lose]);
    } else if ('speed' in e) st.hero.speed = e.speed;
    else if ('strike' in e) strikeAround(doc, st, e.strike);
    else if ('chance' in e) {
      const hit = comesTrue(st, e.chance);
      log(st, [hit ? 'cameTrue' : 'cameNot', Math.round(e.chance * 1000) / 10]);
      st.queue.unshift(...due(hit ? e.do : (e.else ?? []), here));
    } else if ('wait' in e) putOff(st, e, here);
  }
  done.set(st, n);
  if (st.fx.length > MOST_MARKS) st.fx.splice(0, st.fx.length - MOST_MARKS);
  judge(st);
}

/** Forgets a thing of a scene and everything a rule did to it */
function clear(st: GameState, scene: string, id: string): void {
  for (const all of [st.gone, st.placed, st.looks]) delete kept<unknown>(all, scene)[id];
  if (scene !== st.scene) return;
  st.things = st.things.filter((x) => x.id !== id);
  st.foes = st.foes.filter((x) => x.id !== id);
}

// ─── later ─────────────────────────────────────────────

const due = (steps: Effect[], scene: string): Due[] => steps.map((e) => ({ ...e, scene }));

function putOff(st: GameState, { wait, show, if: only, unless, do: steps }: Extract<Effect, { wait: number }>, scene: string): void {
  st.waits ??= [];
  if (st.waits.length >= MOST_WAITS) return log(st, ['waitsFull', MOST_WAITS]);
  st.waits.push({ scene, left: wait, secs: wait, ...(show === undefined ? {} : { show }), ...(only === undefined ? {} : { if: only }), ...(unless === undefined ? {} : { unless }), do: steps });
}

/** The moment its condition does not hold any more, nothing comes of a wait. Looked at whenever something else is carried than before. */
function judge(st: GameState): void {
  if (!st.waits?.length) return;
  const get = from(st.has);
  st.waits = st.waits.filter((w) => suits(w, get));
}

/** One step of the clock for what is put off and what was used. Nobody comes here while somebody speaks or the scene changes: it stands still. */
function tick(doc: GameDoc, st: GameState): void {
  const rest = st.rest ?? {};
  for (const id of Object.keys(rest)) if ((rest[id] -= DT) < SOON) delete rest[id];
  const waits = st.waits ?? [];
  for (const w of waits) w.left -= DT;
  const before = doneIn(st).all;
  for (const w of waits) {
    if (w.left >= SOON || !st.waits?.includes(w)) continue;
    // somebody speaks, or a lot has happened already: the others have their turn after that
    if (st.say || st.over || doneIn(st).all - before > MOST_AT_ONCE) return;
    st.waits = st.waits.filter((x) => x !== w);
    st.queue.push(...due(w.do, w.scene));
    drain(doc, st);
  }
}

// ─── what is carried ─────────────────────────────────────────────

type Needs = Record<string, number | boolean>;
/** What is missing of it */
export const lacking = (st: GameState, needs: Needs = {}): string[] =>
  Object.entries(needs).flatMap(([k, v]) => ((typeof v === 'number' ? Number(st.has[k] ?? 0) >= v : Boolean(st.has[k]) === v) ? [] : [k]));
/** A number is used up, true only has to be there */
function pay(st: GameState, needs: Needs = {}): void {
  for (const [k, v] of Object.entries(needs)) if (typeof v === 'number') st.has[k] = Number(st.has[k]) - v;
}

/** Seconds until something can be used again */
export const restOf = (st: GameState, id: string): number => (st.rest && Object.hasOwn(st.rest, id) ? st.rest[id] : 0);

function useIt(doc: GameDoc, st: GameState, id: string): void {
  const u = doc.use?.find((x) => x.id === id);
  if (!u || restOf(st, id) > 0 || lacking(st, u.needs).length) return;
  pay(st, u.needs);
  if (u.every !== undefined) (st.rest ??= {})[id] = u.every;
  const used = (st.used ??= {});
  used[id] = (Object.hasOwn(used, id) ? used[id] : 0) + 1;
  log(st, ['used', u.label]);
  st.queue.push(...due(u.do, ''));
  drain(doc, st);
}

/** Something of `use` as its button shows it */
export interface UseSeen {
  id: string;
  label: string;
  /** pressing it would do something now */
  ready: boolean;
  /** seconds until it can be used again */
  rest: number;
  /** names of what the hero has not enough of */
  lacks: string[];
}
export const usesNow = (doc: GameDoc, st: GameState): UseSeen[] =>
  (doc.use ?? []).map(({ id, label, needs }) => {
    const [rest, lacks] = [restOf(st, id), lacking(st, needs)];
    return { id, label, ready: !rest && !lacks.length && !st.say && !st.move && !st.over, rest, lacks };
  });
/** What has been put off and says so on the screen, with the whole seconds that are left */
export const countdowns = (st: GameState): { text: string; secs: number }[] => (st.waits ?? []).flatMap((w) => (w.show === undefined ? [] : [{ text: w.show, secs: Math.max(0, Math.floor(w.left - SOON) + 1) }]));

// ─── one step ─────────────────────────────────────────────

/** Plays one sixtieth of a second. `dx` and `dy` are -1, 0 or 1. */
export function step(doc: GameDoc, st: GameState, input: Input): GameState {
  st.t += DT;
  for (const f of st.fx) f.t += DT;
  st.fx = st.fx.filter((f) => f.t < 1.2);
  if (st.over) {
    st.over.t += DT;
    return st;
  }
  if (st.move) {
    st.move.t += DT;
    if (st.move.t >= st.move.secs) {
      const m = st.move;
      st.move = null;
      place(doc, st, m.to, m.at);
      st.hero.dir = m.face ?? st.hero.dir;
      log(st, ['scene', sceneOf(doc, m.to).name ?? m.to]);
      fire(doc, st, 'enter');
    }
    return st;
  }
  if (st.say) {
    st.say.t += DT;
    if (input.ok && st.say.t > 0.25) {
      st.say = null;
      drain(doc, st);
    }
    return st;
  }

  if (input.miss && st.demo) st.miss = (st.miss ?? 0) + 1;
  if (st.clear) {
    // A strike has felled the last enemy. Its rules may well strike again: one round of that a step, and nobody leaves the scene in between.
    st.clear = false;
    if (!st.foes.length) fire(doc, st, 'clear', true);
    if (st.say || st.over || st.clear) return st;
  }

  const h = st.hero;
  const me = doc.cast.hero;
  h.safe = Math.max(0, h.safe - DT);
  if (h.swing > 0) h.swing = Math.max(0, h.swing - DT);
  else if (input.hit && me.blade && (!me.needs || st.has[me.needs])) {
    h.swing = 0.28;
    h.struck = [];
  }
  // four directions, no diagonals
  const dx = input.dx ?? 0;
  const dy = dx ? 0 : (input.dy ?? 0);
  if (h.swing === 0 && (dx || dy)) {
    h.dir = dx ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
    h.walk += DT;
    const v = (h.speed ?? me.speed ?? 4.5) * DT;
    walk(doc, st, dx * v, dy * v);
    if (leave(doc, st)) return st;
  } else if (h.swing === 0) h.walk = 0;

  const cx = Math.floor(h.x);
  const cy = Math.floor(h.y);
  for (const d of sceneOf(doc, st.scene).doors ?? []) {
    if (d.at[0] !== cx || d.at[1] !== cy || solidAt(doc, st, cx, cy)) continue;
    st.move = { to: d.to, at: d.arrive, t: 0, secs: 0.45, how: 'fade', ...(d.face ? { face: d.face } : {}) };
    return st;
  }
  if (dx || dy) unlock(doc, st, dx, dy);
  moveFoes(doc, st);
  strike(doc, st);
  moveShots(doc, st);

  for (const [id, at] of Object.entries(st.near)) if (!meets(h, at, at.half)) delete st.near[id];
  for (const t of [...st.things]) {
    if (st.say || st.over) break; // what else is touched here has its turn after that
    const half = sizeOf(doc, t.cast) / 2;
    if (!st.things.includes(t) || !meets(h, t, half) || st.near[t.id]) continue; // the rule before may have taken it away
    st.near[t.id] = { x: t.x, y: t.y, half };
    const count = kept(st.count, st.scene);
    count[t.id] = (count[t.id] ?? 0) + 1;
    fire(doc, st, `touch ${t.id}`);
  }
  if (input.use !== undefined && !st.say && !st.over) useIt(doc, st, input.use);
  if (!st.say && !st.over) tick(doc, st);
  return st;
}

/** Close enough to touch — a little before a solid thing stops the hero */
const meets = (h: { x: number; y: number }, t: { x: number; y: number }, half: number): boolean => Math.abs(t.x - h.x) < half + 0.3 && Math.abs(t.y - h.y) < half + 0.35;
const far2 = (ax: number, ay: number, bx: number, by: number): number => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

/** The four corners of a square around (x, y) */
const corners = (x: number, y: number, r: number): Cell[] => [
  [x - r, y - r],
  [x + r, y - r],
  [x - r, y + r],
  [x + r, y + r],
];

function walk(doc: GameDoc, st: GameState, mx: number, my: number): void {
  const h = st.hero;
  const [w, rows] = doc.size;
  const free = (x: number, y: number) =>
    corners(x, y, 0.34).every(([a, b]) => {
      const tx = Math.floor(a);
      const ty = Math.floor(b);
      if (tx < 0 || ty < 0 || tx >= w || ty >= rows) return exitAt(doc, st, x, y, 0.4) !== null;
      if (solidAt(doc, st, tx, ty)) return false;
      // a solid thing stops whoever comes closer to it, not whoever walks away
      return !st.things.some((t) => {
        const near = sizeOf(doc, t.cast) / 2 + 0.22;
        return doc.cast[t.cast].solid && Math.abs(t.x - x) < near && Math.abs(t.y - y) < near && far2(t.x, t.y, x, y) < far2(t.x, t.y, h.x, h.y);
      });
    });
  if (free(h.x + mx, h.y + my)) {
    h.x += mx;
    h.y += my;
    return;
  }
  // slide around a corner: nudge toward the middle of the cell
  const slip = (at: number, most: number) => {
    const c = Math.floor(at) + 0.5 - at;
    return Math.abs(c) > 0.02 ? Math.sign(c) * Math.min(Math.abs(c), Math.abs(most)) : 0;
  };
  if (mx) {
    const n = slip(h.y, mx);
    if (n && free(h.x, h.y + n)) h.y += n;
  } else {
    const n = slip(h.x, my);
    if (n && free(h.x + n, h.y)) h.x += n;
  }
}

/** The side the hero is walking off at (x, y), when it leads somewhere and the cell on the other side is open */
function exitAt(doc: GameDoc, st: GameState, x: number, y: number, edge: number): { side: Side; to: string; at: Cell } | null {
  const [w, h] = doc.size;
  const side: Side | null = x < edge ? 'west' : x > w - edge ? 'east' : y < edge ? 'north' : y > h - edge ? 'south' : null;
  const to = side && sceneOf(doc, st.scene).sides?.[side];
  if (!side || !to) return null;
  const cx = Math.min(w - 1, Math.max(0, Math.floor(x)));
  const cy = Math.min(h - 1, Math.max(0, Math.floor(y)));
  const at: Cell = side === 'west' ? [w - 1, cy] : side === 'east' ? [0, cy] : side === 'north' ? [cx, h - 1] : [cx, 0];
  return solidIn(doc, st, to, at[0], at[1]) ? null : { side, to, at };
}

function leave(doc: GameDoc, st: GameState): boolean {
  const e = exitAt(doc, st, st.hero.x, st.hero.y, 0.1);
  if (!e) return false;
  const dir = SIDE_DIR[e.side];
  st.move = { to: e.to, at: e.at, t: 0, secs: 0.7, how: 'slide', dir, face: dir };
  return true;
}

/** A locked door opens when the hero walks into it with what it needs — and with it every other door of the scene that leads there */
function unlock(doc: GameDoc, st: GameState, dx: number, dy: number): void {
  const tx = Math.floor(st.hero.x + dx * 0.6);
  const ty = Math.floor(st.hero.y + dy * 0.6);
  const doors = sceneOf(doc, st.scene).doors ?? [];
  for (const d of doors) {
    if (!d.needs || !d.as || d.at[0] !== tx || d.at[1] !== ty || !solidAt(doc, st, tx, ty)) continue;
    if (lacking(st, d.needs).length) continue;
    pay(st, d.needs);
    for (const e of doors) if (e.to === d.to) kept(st.opened, st.scene)[`${e.at[0]},${e.at[1]}`] = d.as;
    log(st, ['unlocked']);
    judge(st);
  }
}

function hurt(st: GameState, by: string): void {
  const h = st.hero;
  if (h.safe > 0) return;
  h.hp = Math.max(0, h.hp - 0.5);
  h.safe = 1.1;
  log(st, ['hurt', by]);
  if (h.hp > 0) return;
  st.over = { win: false, text: '', t: 0 };
  log(st, ['fell']);
}

function moveFoes(doc: GameDoc, st: GameState): void {
  const h = st.hero;
  for (const f of st.foes) {
    const c = doc.cast[f.cast];
    const half = (c.size ?? 1) / 2;
    f.hurt = Math.max(0, f.hurt - DT);
    f.go -= DT;
    if (f.go <= 0) {
      if (c.move === 'chase' && rand(st) < 0.7) {
        const across = Math.abs(h.x - f.x) > Math.abs(h.y - f.y);
        f.dir = across ? (h.x < f.x ? 'left' : 'right') : h.y < f.y ? 'up' : 'down';
      } else if (c.move === 'pace') f.dir = f.dir === 'left' ? 'right' : 'left';
      else f.dir = (['up', 'down', 'left', 'right'] as const)[Math.floor(rand(st) * 4)];
      f.go = c.move === 'pace' ? 1.1 : 0.4 + rand(st) * 0.9;
    }
    if (c.move !== 'still' && f.hurt === 0) {
      const v = (c.speed ?? 1.6) * DT;
      const nx = f.x + DIRS[f.dir][0] * v;
      const ny = f.y + DIRS[f.dir][1] * v;
      if (roomFor(doc, st, nx, ny, half - 0.12, c.flies)) {
        f.x = nx;
        f.y = ny;
        f.walk += DT;
      } else f.go = 0;
    }
    if (c.throws) {
      f.reload -= DT;
      if (f.reload <= 0) {
        throwFrom(doc, st, f, c.throws);
        f.reload = (c.every ?? 2) * (0.8 + rand(st) * 0.5);
      }
    }
    if (Math.abs(f.x - h.x) < half + 0.22 && Math.abs(f.y - h.y) < half + 0.22) hurt(st, nameOf(doc, f.cast));
  }
}

/** Enemies keep one cell away from the edge of the map */
const roomFor = (doc: GameDoc, st: GameState, x: number, y: number, r: number, flies?: boolean): boolean =>
  corners(x, y, r).every(([a, b]) => {
    const tx = Math.floor(a);
    const ty = Math.floor(b);
    if (tx < 1 || ty < 1 || tx >= doc.size[0] - 1 || ty >= doc.size[1] - 1) return false;
    return flies || !solidAt(doc, st, tx, ty);
  });

/** Half the angle between two of the things thrown at once (0.21) as cosine and sine — written down, not computed */
const TURN: Cell = [0.9780309147241483, 0.20845989984609956];

/** One thing goes the way the enemy looks; several go toward the hero, spread out */
function throwFrom(doc: GameDoc, st: GameState, f: Foe, look: string): void {
  const c = doc.cast[f.cast];
  const n = c.spread ?? 1;
  let [ux, uy] = DIRS[f.dir];
  if (c.spread) {
    const dx = st.hero.x - f.x;
    const dy = st.hero.y - f.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    [ux, uy] = d > 0 ? [dx / d, dy / d] : [1, 0];
  }
  for (let i = 0; i < n; i++) {
    let [x, y] = [ux, uy];
    const turns = 2 * i - (n - 1);
    for (let k = Math.abs(turns); k > 0; k--) {
      const s = Math.sign(turns) * TURN[1];
      [x, y] = [x * TURN[0] - y * s, x * s + y * TURN[0]];
    }
    st.shots.push({ look, x: f.x, y: f.y, vx: x * (c.shot ?? 5), vy: y * (c.shot ?? 5), by: nameOf(doc, f.cast) });
  }
  if (st.shots.length > MOST_SHOTS) st.shots.splice(0, st.shots.length - MOST_SHOTS);
}

/** The blade hits each enemy once a swing. The last one down tells the rules that the scene is clear. */
function strike(doc: GameDoc, st: GameState): void {
  const h = st.hero;
  if (h.swing <= 0.05) return;
  const [ux, uy] = DIRS[h.dir];
  const bx = h.x + ux * 0.85;
  const by = h.y + uy * 0.85;
  for (const f of st.foes) {
    const half = sizeOf(doc, f.cast) / 2;
    if (h.struck.includes(f.id) || Math.abs(f.x - bx) > half + 0.32 || Math.abs(f.y - by) > half + 0.32) continue;
    h.struck.push(f.id);
    f.hits -= 1;
    f.hurt = 0.35;
    const kx = f.x + ux * 0.5;
    const ky = f.y + uy * 0.5;
    const inside = kx > 1 && ky > 1 && kx < doc.size[0] - 1 && ky < doc.size[1] - 1;
    if (half < 0.8 && inside && !solidAt(doc, st, Math.floor(kx), Math.floor(ky))) {
      f.x = kx;
      f.y = ky;
    }
  }
  if (felled(doc, st)) fire(doc, st, 'clear');
}

/** Takes away the enemies that have no hits left. True when there were some, and none is left standing. */
function felled(doc: GameDoc, st: GameState): boolean {
  const down = st.foes.filter((f) => f.hits <= 0);
  if (!down.length) return false;
  for (const f of down) {
    kept(st.gone, st.scene)[f.id] = true;
    st.fx.push({ kind: 'puff', x: f.x, y: f.y, size: sizeOf(doc, f.cast), t: 0 });
    log(st, ['beat', nameOf(doc, f.cast)]);
  }
  st.foes = st.foes.filter((f) => f.hits > 0);
  return !st.foes.length;
}

/** Hits every enemy that is no more than `r` cells from the hero, once and without pushing it away. That the last one fell is for the next
 *  step: were it told now, a rule that strikes when the scene is clear could go on for ever within this one. */
function strikeAround(doc: GameDoc, st: GameState, r: number): void {
  const h = st.hero;
  st.fx.push({ kind: 'strike', x: h.x, y: h.y, r, t: 0 });
  for (const f of st.foes) {
    // from the hero to the nearest side of the enemy
    const half = sizeOf(doc, f.cast) / 2;
    if (far2(Math.max(0, Math.abs(f.x - h.x) - half), Math.max(0, Math.abs(f.y - h.y) - half), 0, 0) > r * r) continue;
    f.hits -= 1;
    f.hurt = 0.35;
  }
  if (felled(doc, st)) st.clear = true;
}

function moveShots(doc: GameDoc, st: GameState): void {
  const h = st.hero;
  st.shots = st.shots.filter((s) => {
    s.x += s.vx * DT;
    s.y += s.vy * DT;
    if (Math.abs(s.x - h.x) < 0.42 && Math.abs(s.y - h.y) < 0.42) {
      hurt(st, s.by);
      return false;
    }
    const tx = Math.floor(s.x);
    const ty = Math.floor(s.y);
    const c = tx < 0 || ty < 0 ? undefined : tileIn(doc, st, st.scene, tx, ty);
    return c !== undefined && (c === WATER || !doc.solid.includes(c));
  });
}
