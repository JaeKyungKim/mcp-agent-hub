// The demo of a game: short orders that the engine carries out by itself, the way a person would — by walking, reading and swinging.
//   door <scene> · leave <north|south|east|west> · touch <thing> · fight · use <id> · miss · wait <seconds>
import { cellsFrom, DIRS, DT, lacking, nameOf, restOf, SIDE_DIR, sceneOf, solidAt } from './game';
import type { Cell, GameDoc, GameState, Input, Item, Side } from './types';
import type { Note } from './words';

/** What an order remembers while it is being carried out — a new {} for every order. `fast` reads speech at once instead of at a person's pace. */
export interface Memory {
  fast?: boolean;
  scene?: string;
  waited?: number;
  touched?: number;
  used?: number;
  missed?: boolean;
}

export type Next = Input | { done: true } | { stuck: Note };

/** The cells that a thing of the scene takes up */
function cellsOf(doc: GameDoc, t: Item): Cell[] {
  const size = doc.cast[t.cast].size ?? 1;
  return cellsFrom([t.x - size / 2, t.y - size / 2], size);
}

/** The first cell on the shortest way to one of the goals — the hero's own cell when already there, null when there is no way */
function route(doc: GameDoc, st: GameState, goals: Cell[]): Cell | null {
  const [w, h] = doc.size;
  const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  const start = clamp(st.hero.y, h) * w + clamp(st.hero.x, w);
  const goal = new Set(goals.map(([x, y]) => y * w + x));
  const shut = new Set((sceneOf(doc, st.scene).doors ?? []).map((d) => d.at[1] * w + d.at[0]));
  for (const t of st.things) if (doc.cast[t.cast].solid) for (const [x, y] of cellsOf(doc, t)) shut.add(y * w + x);
  const via = new Int32Array(w * h).fill(-2);
  via[start] = -1;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    if (goal.has(c)) {
      let at = c;
      while (via[at] >= 0 && via[at] !== start) at = via[at];
      return [at % w, Math.floor(at / w)];
    }
    const x = c % w;
    const y = Math.floor(c / w);
    for (const [ux, uy] of Object.values(DIRS)) {
      const nx = x + ux;
      const ny = y + uy;
      const k = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || via[k] !== -2) continue;
      if (!goal.has(k) && (shut.has(k) || solidAt(doc, st, nx, ny))) continue;
      via[k] = c;
      queue.push(k);
    }
  }
  return null;
}

/** So near to a place is there. A hero that a rule has made fast takes steps that are longer than that, and would go to and fro over it. */
const near = (st: GameState, least: number): number => (st.hero.speed === undefined ? least : Math.max(least, st.hero.speed * DT * 0.51));

/** One step toward the middle of a cell — the smaller distance first, so that corners stay clear */
function toward(st: GameState, [x, y]: Cell): Input {
  const dx = x + 0.5 - st.hero.x;
  const dy = y + 0.5 - st.hero.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const there = near(st, 0.06);
  if (ax < there && ay < there) return {};
  if (ax > there && (ax <= ay || ay <= there)) return { dx: Math.sign(dx) };
  return { dy: Math.sign(dy) };
}

/** What to press next for the order `cmd` — or that it is done, or why it cannot be done */
export function pilot(doc: GameDoc, st: GameState, cmd: string, mem: Memory): Next {
  if (st.say) return st.say.t > (mem.fast ? 0.3 : 0.9 + st.say.text.length * 0.045) ? { ok: true } : {};
  // no order is over before the rules have heard that a strike has cleared the scene: it may be the last one, and the goal in what they do
  if (st.move || st.clear) return {};
  mem.scene ??= st.scene;
  const [verb, arg = ''] = cmd.trim().split(/\s+/);
  if (verb === 'wait' && Number(arg) >= 0) {
    mem.waited = (mem.waited ?? 0) + DT;
    return mem.waited >= Number(arg) ? { done: true } : {};
  }
  if (verb === 'door') return goThrough(doc, st, arg, mem);
  if (verb === 'leave' && Object.hasOwn(SIDE_DIR, arg)) return walkOff(doc, st, arg as Side, mem);
  if (verb === 'touch') return goTouch(doc, st, arg, mem);
  if (verb === 'fight') return fight(doc, st);
  if (verb === 'use') return useThing(doc, st, arg, mem);
  if (verb === 'miss') {
    if (mem.missed) return { done: true };
    mem.missed = true;
    return { miss: true };
  }
  return { stuck: ['badOrder', cmd] };
}

/** Waits until it can be used again, as a person would. What it needs has to be there. */
function useThing(doc: GameDoc, st: GameState, id: string, mem: Memory): Next {
  const u = doc.use?.find((x) => x.id === id);
  if (!u) return { stuck: ['noUse', id] };
  const used = st.used && Object.hasOwn(st.used, id) ? st.used[id] : 0;
  mem.used ??= used;
  if (used > mem.used) return { done: true };
  const lacks = lacking(st, u.needs);
  if (lacks.length) return { stuck: ['cannotUse', u.label, lacks.map((k) => nameOf(doc, k)).join(' · ')] };
  return restOf(st, id) > 0 ? {} : { use: id };
}

function goThrough(doc: GameDoc, st: GameState, to: string, mem: Memory): Next {
  if (st.scene === to && mem.scene !== to) return { done: true };
  const doors = (sceneOf(doc, st.scene).doors ?? []).filter((d) => d.to === to);
  if (!doors.length) return { stuck: ['noDoor'] };
  const n = route(
    doc,
    st,
    doors.map((d) => d.at),
  );
  return n ? toward(st, n) : { stuck: ['noWayToDoor'] };
}

function walkOff(doc: GameDoc, st: GameState, side: Side, mem: Memory): Next {
  if (st.scene !== mem.scene) return { done: true };
  if (!sceneOf(doc, st.scene).sides?.[side]) return { stuck: ['noSide'] };
  const [w, h] = doc.size;
  const [ux, uy] = DIRS[SIDE_DIR[side]];
  const edge = Array.from({ length: uy ? w : h }, (_, i): Cell => (uy ? [i, uy < 0 ? 0 : h - 1] : [ux < 0 ? 0 : w - 1, i]));
  const open = edge.filter(([x, y]) => !solidAt(doc, st, x, y));
  const x = Math.floor(st.hero.x);
  const y = Math.floor(st.hero.y);
  if (open.some((c) => c[0] === x && c[1] === y)) {
    const off = ux ? y + 0.5 - st.hero.y : x + 0.5 - st.hero.x;
    if (Math.abs(off) > near(st, 0.08)) return ux ? { dy: Math.sign(off) } : { dx: Math.sign(off) };
    return ux ? { dx: ux } : { dy: uy };
  }
  const n = route(doc, st, open);
  return n ? toward(st, n) : { stuck: ['noWayToSide'] };
}

function goTouch(doc: GameDoc, st: GameState, id: string, mem: Memory): Next {
  if (st.over) return { done: true };
  const touched = st.count[st.scene]?.[id] ?? 0;
  mem.touched ??= touched;
  const t = st.things.find((x) => x.id === id);
  if (touched > mem.touched || (touched > 0 && (!t || st.near[id]))) return { done: true };
  if (!t) return { stuck: ['notInScene'] };
  const n = route(doc, st, cellsOf(doc, t));
  return n ? toward(st, n) : { stuck: ['noWayToThing'] };
}

function fight(doc: GameDoc, st: GameState): Next {
  if (!st.foes.length) return { done: true };
  const h = st.hero;
  if (h.swing > 0) return {};
  const away = (f: { x: number; y: number }) => (f.x - h.x) * (f.x - h.x) + (f.y - h.y) * (f.y - h.y);
  const near = st.foes.reduce((a, b) => (away(b) < away(a) ? b : a));
  const half = (doc.cast[near.cast].size ?? 1) / 2;
  const dx = near.x - h.x;
  const dy = near.y - h.y;
  if (Math.abs(dy) < half + 0.1 && Math.abs(dx) < half + 1.05) return h.dir === (dx < 0 ? 'left' : 'right') ? { hit: true } : { dx: Math.sign(dx) };
  if (Math.abs(dx) < half + 0.1 && Math.abs(dy) < half + 1.05) return h.dir === (dy < 0 ? 'up' : 'down') ? { hit: true } : { dy: Math.sign(dy) };
  const inner = (v: number, n: number) => Math.min(n - 2, Math.max(1, Math.floor(v)));
  const n = route(doc, st, [[inner(near.x, doc.size[0]), inner(near.y, doc.size[1])]]);
  return n ? toward(st, n) : {};
}
