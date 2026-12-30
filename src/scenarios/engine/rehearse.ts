// Plays a demo from beginning to end without drawing anything — what the hub does when a scenario is saved. It can be played in parts of any
// size, with the same result, so that the hub can answer other requests in between.
import { newApp } from './app';
import { doneIn, HZ, newGame, step } from './game';
import { carryOut, orderOf } from './orders';
import { pilot, type Memory } from './pilot';
import { from, holds } from './values';
import type { AppDoc, AppState, Cond, GameDoc, GameState, LogLine, ScenarioDoc } from './types';
import type { Note } from './words';

/** A demo is over after this long, and one order of it after that */
export const MOST_SECS = 180;
export const ORDER_SECS = 60;
/** So much may be put off or happen by itself in one demo. A strike can clear the scene for a rule that strikes, and so on in every step: the hub
 *  that plays it has others to answer. */
export const MOST_LATE = 20_000;
/** A step in which this much happens costs as much time as two */
const AS_A_STEP = 20;
/** How long the dashboard rests on each order of an app's demo */
export const APP_SECS = 1.6;

export type Rehearsal = {
  /** the scenes or screens it came through */
  seen: string[];
  secs: number;
  log: LogLine[];
} & (
  | { ok: true; hearts?: number; taps?: number }
  /** the order it stopped at, counted from 1 — one past the last when all were carried out and the goal was still not reached */
  | { ok: false; at: number; cmd: string | null; why: Note }
);

/** Goes on for at most this many steps. The result once the demo is over, until then null. */
export type Player<T> = (steps: number) => T | null;

const round = (n: number): number => Math.round(n * 10) / 10;

/** The moment a demo begins with */
export const firstMoment = (doc: ScenarioDoc, seed = 7): GameState | AppState => (doc.kind === 'game' ? newGame(doc, seed, true) : newApp(doc, seed, true));

/** `st` is played on as the demo goes: whoever hands in a moment can look at how far it has come, and at where it ended */
export function rehearsal(doc: ScenarioDoc, seed = 7, st = firstMoment(doc, seed)): Player<Rehearsal> {
  return doc.kind === 'game' ? gameRehearsal(doc, st as GameState) : appRehearsal(doc, st as AppState);
}

export function rehearse(doc: ScenarioDoc, seed = 7): Rehearsal {
  const play = rehearsal(doc, seed);
  for (;;) {
    const r = play(10_000);
    if (r) return r;
  }
}

function gameRehearsal(doc: GameDoc, st: GameState): Player<Rehearsal> {
  const demo = doc.demo ?? [];
  let mem: Memory = { fast: true };
  let at = 0;
  let steps = 0;
  let since = 0;
  const so = () => ({ seen: st.seen, secs: round(steps / HZ), log: st.log });
  const stop = (why: Note): Rehearsal => ({ ok: false, at: at + 1, cmd: demo[at] ?? null, why, ...so() });
  return (n) => {
    for (let k = 0; k < n; k++) {
      if (st.over && !st.over.win) return stop(st.hero.hp > 0 ? ['demoLost', st.over.text] : ['heroFell']);
      if (st.over?.win || at >= demo.length) return st.over?.win || !doc.goal ? { ok: true, hearts: st.hero.hp, ...so() } : stop(['notWon']);
      if (steps >= MOST_SECS * HZ) return stop(['demoTooLong', MOST_SECS]);
      if (steps - since >= ORDER_SECS * HZ) return stop(['orderTooLong', ORDER_SECS]);
      const next = pilot(doc, st, demo[at], mem);
      if ('stuck' in next) return stop(next.stuck);
      if ('done' in next) {
        at += 1;
        mem = { fast: true };
        since = steps;
        continue;
      }
      const before = doneIn(st);
      step(doc, st, next);
      steps += 1;
      const now = doneIn(st);
      if (now.late > MOST_LATE) return stop(['tooMuchLater', MOST_LATE]);
      k += Math.floor((now.all - before.all) / AS_A_STEP);
    }
    return null;
  };
}

/** Which value of the goal is not what it should be */
function missed(goal: Cond | undefined, st: AppState): Note {
  const get = from(st.data);
  const [first = {}] = Array.isArray(goal) ? goal : [goal];
  const [name = '', want = ''] = Object.entries(first).find(([k, v]) => !holds({ [k]: v }, get)) ?? [];
  const have = get(name);
  return ['goalMissed', name, String(want), String(Array.isArray(have) ? have.length : (have ?? '')).slice(0, 100)];
}

function appRehearsal(doc: AppDoc, st: AppState): Player<Rehearsal> {
  const demo = doc.demo ?? [];
  let at = 0;
  /** the page rests on each order that presses or types; a wait takes as long as it says, a miss no time at all */
  let rests = 0;
  let waited = 0;
  const so = () => ({ seen: st.seen, secs: round(rests * APP_SECS + waited), log: st.log });
  const stop = (why: Note): Rehearsal => ({ ok: false, at: at + 1, cmd: demo[at] ?? null, why, ...so() });
  return (n) => {
    // an order costs far more than a step of a game: it looks at the whole screen
    for (let k = 0; k < n; k += 100) {
      if (at >= demo.length) return holds(doc.goal, from(st.data)) ? { ok: true, taps: st.taps, ...so() } : stop(missed(doc.goal, st));
      if (rests * APP_SECS + waited >= MOST_SECS) return stop(['demoTooLong', MOST_SECS]);
      const o = orderOf(demo[at]);
      if (o?.verb === 'wait') {
        if (o.secs > ORDER_SECS) return stop(['orderTooLong', ORDER_SECS]);
        waited += o.secs;
        if (rests * APP_SECS + waited > MOST_SECS) return stop(['demoTooLong', MOST_SECS]);
      } else if (o?.verb !== 'miss') rests += 1;
      const r = carryOut(doc, st, demo[at]);
      if (!r.ok) {
        rests -= 1; // it was not carried out
        return stop(r.why);
      }
      at += 1;
    }
    return null;
  };
}
