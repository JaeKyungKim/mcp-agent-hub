// A moment of a game as a picture that the hub draws by itself — for agents, who cannot open the page. The same document and the same rules as
// on the page, and the same points as PixiJS puts there: test/scenario-still.test.ts holds this file to pictures that PixiJS has drawn.
// (The page's own drawing = hub-ui/src/components/scenarios: placing.ts says what stands where, gameStage.ts draws it.)
//
// Only what stands still: the ground, the things, the enemies, the hero and what is thrown. No bar, no speech, nothing that bobs or blinks.
// Pure computing on points; the PNG is made in ./shown.
import { tileIn, type GameDoc, type GameState } from './engine';

/** Points from left to right, row by row — red, green, blue, alpha */
export interface Picture {
  w: number;
  h: number;
  rgba: Uint8Array;
}
/** object → pose → the first picture of it */
export type Looks = ReadonlyMap<string, Record<string, Picture>>;

/** Points across one cell of the map, as objects are drawn */
export const POINTS = 16;
/** Points across one cell on the page: a whole multiple of the drawings, and about 768 points for a whole map */
export const cellOnPage = (cols: number): number => POINTS * Math.min(6, Math.max(2, Math.round(768 / POINTS / cols)));

export const blank = (w: number, h: number, grey = 0): Picture => {
  const rgba = new Uint8Array(w * h * 4);
  // four bytes at a time: a sheet has two million points
  const [point] = new Uint32Array(Uint8Array.of(grey, grey, grey, 255).buffer);
  new Uint32Array(rgba.buffer).fill(point);
  return { w, h, rgba };
};

/** A drawing written as letters: "." is see-through, every other letter has its colour */
export function fromLetters(rows: readonly string[], palette: Record<string, string>): Picture {
  const [w, h] = [rows[0].length, rows.length];
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const letter = rows[y][x];
      if (letter === '.') continue;
      const c = Number.parseInt(palette[letter].slice(1), 16);
      rgba.set([c >> 16, (c >> 8) & 255, c & 255, 255], (y * w + x) * 4);
    }
  return { w, h, rgba };
}

/** What nobody has drawn yet: a dark box with an amber line, like on the page but without the name */
function box(size: number): Picture {
  const n = POINTS * size;
  const at = (i: number) => Math.min(i, n - 1 - i);
  const rows = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => ['.', 'a'][Math.min(at(x), at(y))] ?? 'd').join(''));
  return fromLetters(rows, { a: '#f59e0b', d: '#202937' });
}
const BOXES = [box(1), box(2)];

/** The pose, else the resting one, else any */
function drawing(looks: Looks, look: string, pose: string, size: number): Picture {
  const poses = looks.get(look);
  return (poses && (Object.hasOwn(poses, pose) ? poses[pose] : (poses.idle ?? Object.values(poses)[0]))) ?? BOXES[size - 1];
}

/**
 * Which point of a drawing lies under each point of the picture, along one side: `n` points, each `wide / w` times as large, around `mid`.
 * Counted in whole numbers (halves of 1 / w), so that a point exactly between two always gets the same one.
 */
function along(n: number, w: number, wide: number, mid: number, from: number, to: number): { first: number; at: number[] } {
  const start = 2 * mid * w - n * wide;
  const first = Math.max(from, Math.ceil((start - w) / (2 * w)));
  const at: number[] = [];
  for (let i = first; i < to; i++) {
    const k = Math.floor(((2 * i + 1) * w - start) / (2 * wide));
    if (k >= n) break;
    at.push(k);
  }
  return { first, at };
}

/** Puts a drawing into a part of a picture, `wide` points across, its middle at `x`, `y` */
function put(to: Picture, [left, top, right, bottom]: readonly [number, number, number, number], f: Picture, wide: number, x: number, y: number): void {
  const xs = along(f.w, f.w, wide, left + x, left, right);
  const ys = along(f.h, f.w, wide, top + y, top, bottom);
  for (const [j, row] of ys.at.entries()) {
    let d = ((ys.first + j) * to.w + xs.first) * 4;
    for (const col of xs.at) {
      const s = (row * f.w + col) * 4;
      const a = f.rgba[s + 3];
      if (a) for (let i = 0; i < 3; i++) to.rgba[d + i] = a === 255 ? f.rgba[s + i] : Math.round(Math.round((f.rgba[s + i] * a) / 255) + (to.rgba[d + i] * (255 - a)) / 255);
      d += 4;
    }
  }
}

/** Draws a moment into `to`, its top left corner at `left`, `top` and `cell` points for every cell of the map */
export function drawMoment(to: Picture, left: number, top: number, cell: number, doc: GameDoc, st: GameState, looks: Looks): void {
  const [cols, rows] = doc.size;
  const room = [left, top, left + cols * cell, top + rows * cell] as const;
  const show = (look: string, pose: string, x: number, y: number, size = 1) => {
    const f = drawing(looks, look, pose, size);
    // a small drawing keeps the size of its points (a pebble of 8 × 8), a larger one fills its cells
    put(to, room, f, f.w <= POINTS ? (f.w * cell) / POINTS : cell * size, Math.round(x * cell), Math.round(y * cell));
  };
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const look = doc.tiles[tileIn(doc, st, st.scene, x, y) ?? ''];
      if (look) show(look, 'idle', x + 0.5, y + 0.5);
    }
  for (const t of [...st.things, ...st.foes]) show(t.look, 'idle', t.x, t.y, doc.cast[t.cast].size);
  show(st.hero.look ?? doc.cast.hero.look, st.hero.dir, st.hero.x, st.hero.y - 0.1);
  for (const s of st.shots) show(s.look, 'idle', s.x, s.y);
}

// ─── several in one picture ─────────────────────────────────────────────

/** Longer than this on a side, and a picture is made smaller before a model gets to see it */
export const MOST_SIDE = 1568;
const GAP = 6;
const GREY = 128;

export interface Grid {
  cell: number;
  across: number;
  down: number;
}

/** How `n` moments stand in one picture. One by itself is as large as on the page; of several every point of a drawing is 2 × 2, which can
 *  still be made out. `across * down` may be less than `n`: as many as there is room for. */
export function gridFor([cols, rows]: GameDoc['size'], n: number): Grid {
  const cell = n === 1 ? cellOnPage(cols) : 2 * POINTS;
  const side = (count: number, cells: number) => count * (cells * cell + GAP) - GAP;
  const most = (cells: number) => Math.max(1, Math.floor((MOST_SIDE + GAP) / (cells * cell + GAP)));
  let best: Grid = { cell, across: most(cols), down: most(rows) };
  if (n >= best.across * best.down) return best;
  // the smallest picture, and of two that are about as large the one that is less stretched
  const cost = (g: Grid) => {
    const [w, h] = [side(g.across, cols), side(g.down, rows)];
    return w * h + Math.max(w, h) ** 2 / 20;
  };
  for (let across = Math.min(n, best.across); across >= 1; across--) {
    const g = { cell, across, down: Math.ceil(n / across) };
    if (g.down <= most(rows) && cost(g) < cost(best)) best = g;
  }
  return best;
}

/** The picture of these moments, from left to right and from the top down. Every call draws one of them; the last one answers. */
export function drawAll(doc: GameDoc, looks: Looks, moments: GameState[], { cell, across, down }: Grid): () => Picture | null {
  const [w, h] = [doc.size[0] * cell + GAP, doc.size[1] * cell + GAP];
  const to = blank(across * w - GAP, down * h - GAP, GREY);
  let i = 0;
  return () => {
    if (i >= moments.length) return to;
    const [x, y] = [(i % across) * w, Math.floor(i / across) * h];
    fill(to, x, y, w - GAP, h - GAP);
    drawMoment(to, x, y, cell, doc, moments[i], looks);
    i += 1;
    return null;
  };
}

/** Black, as behind the map on the page */
function fill(to: Picture, x: number, y: number, w: number, h: number): void {
  for (let j = 0; j < h; j++) for (let i = ((y + j) * to.w + x) * 4, end = i + w * 4; i < end; i += 4) to.rgba[i] = to.rgba[i + 1] = to.rgba[i + 2] = 0;
}
