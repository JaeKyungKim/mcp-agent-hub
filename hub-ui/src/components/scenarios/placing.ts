// Where everything of a game stands at a moment, as a list to draw from back to front. The running game (gameStage.ts, PixiJS) and the still
// pictures (drawStill.ts, a plain canvas) both draw this list, so a still is the very scene the game shows. Nothing is decided here that matters to
// the game — the engine has done that.
import type { Dir, GameDoc, GameState } from './engine';

export interface Placed {
  look: string;
  pose: string;
  /** seconds that move its frames on · `still` = the first frame */
  t: number;
  still?: boolean;
  /** the middle, in cells */
  x: number;
  y: number;
  /** cells across and down */
  size: number;
  /** the words on its box while nobody has drawn it */
  words: string;
  /** turned to the right by this much (radians) */
  turn?: number;
  alpha?: number;
  /** was just hit */
  hurt?: boolean;
}

export const STEP: Record<Dir, readonly [x: number, y: number, turn: number]> = { up: [0, -1, 0], right: [1, 0, Math.PI / 2], down: [0, 1, Math.PI], left: [-1, 0, -Math.PI / 2] };

/** How far a change of scene has come, 0 to 1 */
export const moved = (st: GameState): number => (st.move ? Math.min(1, st.move.t / st.move.secs) : 0);

/** `calm` = the person asked for less motion: nothing bobs or blinks */
export function placed(doc: GameDoc, st: GameState, calm: boolean): Placed[] {
  const wave = (speed: number, by: number) => (calm ? 0 : by * Math.sin(st.t * speed));
  const blink = (left: number, speed: number) => (calm ? left > 0 : left > 0 && Math.floor(left * speed) % 2 === 1);
  const nameOf = (id: string) => doc.names?.[id] ?? id;
  const t = calm ? 0 : st.t;
  const out: Placed[] = [];
  for (const x of st.things) {
    const c = doc.cast[x.cast];
    out.push({ look: x.look, pose: 'idle', t, x: x.x, y: x.y - (c.solid ? 0 : wave(4, 0.06)), size: c.size ?? 1, words: nameOf(x.cast) });
  }
  for (const f of st.foes) {
    const c = doc.cast[f.cast];
    out.push({ look: f.look, pose: 'idle', t, x: f.x, y: f.y + (c.size === 2 ? wave(5, 0.05) : 0), size: c.size ?? 1, words: nameOf(f.cast), hurt: blink(f.hurt, 20) });
  }

  const h = st.hero;
  // while the next scene slides in, the hero walks along with it
  const [sx, sy] = st.move?.how === 'slide' && st.move.dir && !calm ? STEP[st.move.dir] : [0, 0];
  const x = h.x + sx * moved(st) * 0.9;
  const y = h.y + sy * moved(st) * 0.9 - 0.1;
  const hero: Placed = { look: h.look ?? doc.cast.hero.look, pose: h.dir, t: h.walk, still: h.walk === 0, x, y, size: 1, words: nameOf('hero'), alpha: blink(h.safe, 12) ? (calm ? 0.6 : 0.35) : 1 };
  const [ux, uy, turn] = STEP[h.dir];
  const { blade } = doc.cast.hero;
  const swung: Placed[] = h.swing > 0 && blade ? [{ look: blade, pose: 'idle', t: 0, x: x + ux * 0.82, y: y + 0.05 + uy * 0.82, size: 1, words: nameOf(doc.cast.hero.needs ?? blade), turn }] : [];
  // swung upward, the blade is behind the hero
  out.push(...(h.dir === 'up' ? [...swung, hero] : [hero, ...swung]));

  for (const s of st.shots) out.push({ look: s.look, pose: 'idle', t, x: s.x, y: s.y, size: 1, words: nameOf(s.look) });
  for (const f of st.fx)
    if (f.kind === 'give' && doc.cast[f.what]) out.push({ look: doc.cast[f.what].look, pose: 'idle', t: 0, x: h.x, y: h.y - 0.95 - (calm ? 0.25 : Math.min(0.25, f.t)), size: 1, words: nameOf(f.what) });
  return out;
}

/** How large a frame is drawn, in points of the map: small ones as they are (a pebble of 8 × 8), larger ones to fill their cells */
export const spread = (width: number, size: number, points: number): number => (width <= points ? 1 : (points * size) / width);
