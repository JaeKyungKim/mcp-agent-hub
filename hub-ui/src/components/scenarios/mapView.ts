// The map of a scenario as a drawing: where each scene stands, how the lines between them run and where the words of a line go. The engine says
// which column and row a scene has (`lay`) and what leads where (`links`); here that becomes points. No line runs behind a picture, and the words
// of a line cover neither a picture nor other words. On a narrow screen the same map goes down instead of to the right.
// Pure (test/scenario-map.test.ts · mutations scenario-map).
import { lay, links, placesOf, startOf, type Note, type ScenarioDoc } from './engine';

export type Point = [x: number, y: number];
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MapNode extends Box {
  id: string;
  /** its number in the document, from 1 */
  number: number;
  name: string;
  start: boolean;
}
export interface MapLine {
  from: string;
  to: string;
  both: boolean;
  path: Point[];
  /** what takes you there · cut when it is long */
  words: string;
  full: string;
  /** where the words stand */
  at: Box;
}
export interface SceneMap {
  width: number;
  height: number;
  nodes: MapNode[];
  lines: MapLine[];
}
export interface MapLook {
  /** the steps go down instead of to the right */
  down: boolean;
  /** as wide as this if it can be; more than that is scrolled */
  room: number;
  /** width by height of a picture */
  ratio: number;
  say: (by: Note) => string;
}

/** Room for the name under a picture: two lines */
export const NAME = 48;
const LEAST = 132;
const MOST = 190;
/** The words of a line: their height, and the longest that is not cut */
const LETTERS = 24;
const LONGEST = 20;
/** Nothing stands closer to words than this */
const CLEAR = 3;
/** Lines side by side in one gap */
const BESIDE = 14;
/** Around the whole map, so that a thick border is not cut */
const EDGE = 2;

/** How wide a text of 13 points is, with the room around it — near enough to keep things apart */
export const wide = (s: string): number => 20 + [...s].reduce((n, c) => n + (/[ᄀ-ￜ]/.test(c) ? 13 : c === ' ' ? 4 : 7.8), 0);
const cut = (s: string): string => ([...s].length > LONGEST ? `${[...s].slice(0, LONGEST - 1).join('').trimEnd()}…` : s);

const meets = (a: Box, b: Box): boolean => a.x < b.x + b.w + CLEAR && b.x < a.x + a.w + CLEAR && a.y < b.y + b.h + CLEAR && b.y < a.y + a.h + CLEAR;

/** The place on a path nearest to its middle where these words touch nothing · the middle itself when there is none. `aside` = so far above or
 *  below the middle to begin with, when several lines cross there. */
function room(path: Point[], w: number, taken: readonly Box[], aside = 0): Box {
  const steps: Point[] = [];
  for (let i = 1; i < path.length; i++) {
    const [[ax, ay], [bx, by]] = [path[i - 1], path[i]];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 4));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) steps.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  const mid = (steps.length - 1) / 2;
  const want = steps[Math.floor(mid)][1] + aside;
  const boxes = steps.map(([x, y], i) => ({ off: Math.abs(aside ? y - want : i - mid), box: { x: x - w / 2, y: y - LETTERS / 2, w, h: LETTERS } })).sort((a, b) => a.off - b.off);
  return (boxes.find(({ box }) => !taken.some((t) => meets(box, t))) ?? boxes[0]).box;
}

export function drawMap(doc: ScenarioDoc, look: MapLook): SceneMap {
  const { down } = look;
  const cell = lay(doc);
  const all = links(doc).map((l) => ({ ...l, full: look.say(l.by), words: cut(look.say(l.by)) }));
  const cols = Math.max(...Object.values(cell).map(([c]) => c)) + 1;
  const rows = Math.max(...Object.values(cell).map(([, r]) => r)) + 1;

  // Which way each line goes. Between neighbouring columns it is straight: nothing stands in the gap. Within a column it is straight to the
  // next one below, unless the words would not fit there; else it goes out into the gap behind the column. Any other line takes the gap
  // along its row.
  type Way = 'straight' | 'stack' | 'behind' | 'along';
  const wayOf = (l: { from: string; to: string }): Way => {
    const [[ca, ra], [cb, rb]] = [cell[l.from], cell[l.to]];
    if (Math.abs(ca - cb) === 1) return 'straight';
    if (ca !== cb) return 'along';
    return !down && Math.abs(ra - rb) === 1 ? 'stack' : 'behind';
  };
  /** the gap after this row in which a line along the rows runs first */
  const firstGap = (l: { from: string; to: string }): number => (cell[l.to][1] < cell[l.from][1] ? cell[l.from][1] - 1 : cell[l.from][1]);

  // How much room the gaps need: after each column for the words of the lines that cross it, after each row for the lines along it. A single
  // line that crosses to another row has its words between the rows, where they may be wider than the gap.
  const level = (l: { from: string; to: string }): boolean => cell[l.from][1] === cell[l.to][1] || cell[l.from][0] === cell[l.to][0];
  const across = Array.from({ length: cols }, (_, c) => all.filter((l) => (wayOf(l) === 'straight' ? Math.min(cell[l.from][0], cell[l.to][0]) === c : wayOf(l) === 'behind' && cell[l.from][0] === c)));
  const along = Array.from({ length: rows }, (_, r) => all.filter((l) => wayOf(l) === 'along' && firstGap(l) === r).length);
  const gapU = across.map((ls, c) => {
    const passing = down ? all.filter((l) => wayOf(l) === 'along' && Math.min(cell[l.from][0], cell[l.to][0]) <= c && c < Math.max(cell[l.from][0], cell[l.to][0])).length : 0;
    if (c === cols - 1 && !ls.length) return 0;
    if (down) return 28 + (LETTERS + 2 * CLEAR) * Math.max(1, ls.length + passing);
    const slanted = ls.filter((l) => !level(l));
    const need = (some: typeof ls, more: number): number => (some.length ? Math.max(...some.map((l) => wide(l.words))) + more : 0);
    // two that cross each other need room to step aside
    return Math.max(56, need(ls.filter(level), 24 + BESIDE * ls.filter((l) => wayOf(l) === 'behind').length), slanted.length > 1 ? need(slanted, 56) : 0);
  });
  const gapV = along.map((n, r) => (r === rows - 1 && n === 0 ? 0 : down ? 16 + BESIDE * n : 68 + (LETTERS + 2 * CLEAR) * n));

  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const side = down ? (look.room - 2 * EDGE - sum(gapV)) / rows : (look.room - 2 * EDGE - sum(gapU)) / cols;
  const w = Math.floor(Math.min(MOST, Math.max(LEAST, side)));
  const h = Math.round(w / look.ratio) + NAME;
  const [nu, nv] = down ? [h, w] : [w, h];
  const U = (c: number) => EDGE + c * nu + sum(gapU.slice(0, c));
  const V = (r: number) => EDGE + r * nv + sum(gapV.slice(0, r));
  const at = (u: number, v: number): Point => (down ? [v, u] : [u, v]);

  const start = startOf(doc);
  const nodes = placesOf(doc).map((p, i): MapNode => {
    const [x, y] = at(U(cell[p.id][0]), V(cell[p.id][1]));
    return { id: p.id, number: i + 1, name: p.name ?? p.id, start: p.id === start, x, y, w, h };
  });

  // lines that share a gap or a side of a picture keep apart
  const used = new Map<string, number>();
  const next = (key: string): number => {
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    return n;
  };
  /** How far from the middle of its side a line touches a picture: 0, 18, −18, 36 … */
  const port = (side: string): number => {
    const n = next(side);
    return 18 * (n % 2 ? (n + 1) / 2 : -n / 2);
  };
  const laneV = (r: number): number => V(r) + nv + (down ? BESIDE : 28 + LETTERS / 2) + next(`v${r}`) * (down ? BESIDE : LETTERS + 2 * CLEAR);
  /** `w` = words that stand on the line in this gap */
  const laneU = (c: number, w = 0): number => U(c) + nu + (down ? 20 : Math.max(20, w / 2 + 8)) + next(`u${c}`) * (down ? LETTERS + 2 * CLEAR : BESIDE);

  const lines = all.map((l): MapLine => {
    const [[ca, ra], [cb, rb]] = [cell[l.from], cell[l.to]];
    const way = wayOf(l);
    let path: Point[];
    if (way === 'straight') path = [at(U(ca) + (cb > ca ? nu : 0), V(ra) + nv / 2), at(U(cb) + (cb > ca ? 0 : nu), V(rb) + nv / 2)];
    else if (way === 'stack') path = [at(U(ca) + nu / 2, V(ra) + (rb > ra ? nv : 0)), at(U(cb) + nu / 2, V(rb) + (rb > ra ? 0 : nv))];
    else if (way === 'behind') {
      const lane = laneU(ca, wide(l.words));
      const [va, vb] = [V(ra) + nv / 2 + port(`${l.from} behind`), V(rb) + nv / 2 + port(`${l.to} behind`)];
      path = [at(U(ca) + nu, va), at(lane, va), at(lane, vb), at(U(cb) + nu, vb)];
    } else {
      const up = rb < ra;
      // the side it leaves by and the one it comes in by
      const [out, into] = up ? [V(ra), V(rb) + nv] : [V(ra) + nv, rb === ra ? V(rb) + nv : V(rb)];
      const ua = U(ca) + nu / 2 + port(`${l.from} ${up}`);
      const ub = U(cb) + nu / 2 + port(`${l.to} ${!up && rb !== ra}`);
      const lane = laneV(firstGap(l));
      const last = up ? rb : rb - 1;
      if (rb === ra || last === firstGap(l)) path = [at(ua, out), at(ua, lane), at(ub, lane), at(ub, into)];
      else {
        const beside = laneU(cb > ca ? cb - 1 : cb);
        const lane2 = laneV(last);
        path = [at(ua, out), at(ua, lane), at(beside, lane), at(beside, lane2), at(ub, lane2), at(ub, into)];
      }
    }
    return { from: l.from, to: l.to, both: l.both, path, words: l.words, full: l.full, at: { x: 0, y: 0, w: 0, h: 0 } };
  });
  // the words of a line that has little room to move go first: between two scenes side by side, then between two under each other
  const taken: Box[] = [...nodes];
  const freedom = (l: MapLine): number => (wayOf(l) === 'straight' ? (level(l) ? 0 : 2) : wayOf(l) === 'stack' ? 1 : 3);
  const middle = (l: MapLine): Point => [(l.path[0][0] + l.path[1][0]) / 2, (l.path[0][1] + l.path[1][1]) / 2];
  const near = (l: MapLine, k: MapLine, w: number): boolean => Math.abs(middle(l)[0] - middle(k)[0]) < w && Math.abs(middle(l)[1] - middle(k)[1]) < LETTERS;
  for (const l of [...lines].sort((a, b) => freedom(a) - freedom(b))) {
    const slanted = lines.filter((k) => freedom(k) === 2 && near(l, k, freedom(l) === 1 ? 2 * MOST : LETTERS));
    // several that cross in one point stand above each other · one between two scenes under each other leaves half of the gap to those beside it
    const aside = freedom(l) === 1 && slanted.length ? -18 : freedom(l) === 2 && slanted.length > 1 ? (slanted.indexOf(l) - (slanted.length - 1) / 2) * (LETTERS + 2 * CLEAR) : 0;
    taken.push((l.at = room(l.path, wide(l.words), taken, aside)));
  }

  // words may stand out to the left of everything else: then all moves to the right
  const all4 = [...taken, ...lines.flatMap((l) => l.path.map(([x, y]) => ({ x: x - EDGE, y: y - EDGE, w: 2 * EDGE, h: 2 * EDGE })))];
  const left = Math.min(0, ...all4.map((b) => b.x));
  const top = Math.min(0, ...all4.map((b) => b.y));
  const move = <B extends Box>(b: B): B => ({ ...b, x: b.x - left, y: b.y - top });
  return {
    width: Math.ceil(Math.max(...all4.map((b) => b.x + b.w)) - left + EDGE),
    height: Math.ceil(Math.max(...all4.map((b) => b.y + b.h)) - top + EDGE),
    nodes: nodes.map(move),
    lines: lines.map((l) => ({ ...l, at: move(l.at), path: l.path.map(([x, y]): Point => [x - left, y - top]) })),
  };
}

/** A path for an SVG, its corners rounded */
export function rounded(path: readonly Point[], radius = 10): string {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  let d = `M${path[0].map(n).join(' ')}`;
  for (let i = 1; i < path.length - 1; i++) {
    const [a, b, c] = [path[i - 1], path[i], path[i + 1]];
    const toward = (p: Point): Point => {
      const long = Math.hypot(p[0] - b[0], p[1] - b[1]) || 1;
      const k = Math.min(radius, long / 2) / long;
      return [b[0] + (p[0] - b[0]) * k, b[1] + (p[1] - b[1]) * k];
    };
    d += `L${toward(a).map(n).join(' ')}Q${b.map(n).join(' ')} ${toward(c).map(n).join(' ')}`;
  }
  return `${d}L${path[path.length - 1].map(n).join(' ')}`;
}
