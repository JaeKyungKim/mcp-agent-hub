// How a scenario runs, written down so that two versions of the engine can be compared (test/scenario-samples.test.ts holds the engine to
// test/fixtures/scenario-past.json, which was taken before the words of version 0.8 came in). Only what the engine has always known: fields that
// a moment got later are left out. Not a test file.
import { createHash } from 'node:crypto';
import * as E from '../src/scenarios/engine';
import type { AppDoc, AppState, GameDoc, GameState, ScenarioDoc } from '../src/scenarios/engine';

const GAME = ['t', 'seed', 'scene', 'seen', 'has', 'hero', 'foes', 'shots', 'things', 'gone', 'placed', 'looks', 'opened', 'done', 'count', 'near', 'say', 'queue', 'move', 'over', 'log', 'fx'] as const;
const APP = ['screen', 'seen', 'data', 'toast', 'taps', 'log'] as const;

/** The same letters whatever order the keys were written in */
const steady = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(steady).join()}]`
    : typeof v === 'object' && v !== null
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${steady((v as Record<string, unknown>)[k])}`)
          .join()}}`
      : (JSON.stringify(v) ?? 'undefined');

/** A moment in a few letters */
export const digest = (st: GameState | AppState): string => {
  const keys: readonly string[] = 'hero' in st ? GAME : APP;
  return createHash('sha256').update(steady(keys.map((k) => (st as unknown as Record<string, unknown>)[k]))).digest('hex').slice(0, 20);
};

/** The same numbers every time */
const numbers = (seed: number) => () => {
  seed = (Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5) | 0;
  return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
};

/** Somebody presses whatever comes to hand: the moment that leads to */
export function hands(doc: ScenarioDoc, from?: GameState | AppState): GameState | AppState {
  const next = numbers(20261230);
  if (doc.kind === 'game') {
    const st = (from as GameState) ?? E.newGame(doc, 11);
    let a = 0;
    for (let k = 0; k < 2400; k++) {
      if (k % 12 === 0) a = Math.floor(next() * 7);
      E.step(doc, st, { dx: a === 0 ? 1 : a === 1 ? -1 : 0, dy: a === 2 ? 1 : a === 3 ? -1 : 0, hit: a > 4, ok: k % 20 === 0 });
    }
    return st;
  }
  const st = (from as AppState) ?? E.newApp(doc);
  for (let k = 0; k < 60; k++) {
    const all = [...E.reach(E.see(doc, st))].filter((s) => s.id);
    const s = all[Math.floor(next() * all.length)];
    if (s?.id && s.part.input !== undefined) E.type(doc, st, s.id, `text ${k}`);
    else if (s?.id) E.tap(doc, st, s.id);
  }
  return st;
}

export interface Run {
  ok: boolean;
  secs: number;
  hearts?: number;
  taps?: number;
  seen: string[];
  log: E.LogLine[];
  /** where the chances stand at the end of a game: one more or one less of them on the way, and everything after it goes another way */
  seed?: number;
  /** the moment the demo ends with, and the one that pressing at random leads to */
  end: string;
  hands: string;
}

export function runOf(doc: ScenarioDoc): Run {
  const st = E.firstMoment(doc);
  const play = E.rehearsal(doc, undefined, st);
  let r = play(10_000);
  while (!r) r = play(10_000);
  const { ok, secs, seen, log } = r;
  return {
    ok,
    secs,
    ...('hearts' in r && r.hearts !== undefined ? { hearts: r.hearts } : {}),
    ...('taps' in r && r.taps !== undefined ? { taps: r.taps } : {}),
    seen,
    log,
    ...('hero' in st ? { seed: st.seed } : {}),
    end: digest(st),
    hands: digest(hands(doc)),
  };
}

/** The orders of a demo from the one numbered `at` on */
const rest = <D extends ScenarioDoc>(doc: D, at: number): D => ({ ...doc, demo: (doc.demo ?? []).slice(at) });

/** The first moment of a demo that is like this, as a capture would hold it, and how many orders were behind it */
export function momentWhen(doc: ScenarioDoc, like: (st: GameState & AppState) => boolean, from = 0): { at: number; state: GameState | AppState } | null {
  const st = E.firstMoment(doc);
  let at = 0;
  let mem: E.Memory = { fast: true };
  for (let k = 0; k < 20_000 && at < (doc.demo ?? []).length; k++) {
    if (at >= from && like(st as GameState & AppState)) return { at, state: JSON.parse(JSON.stringify(st)) };
    const order = (doc.demo as string[])[at];
    if (doc.kind === 'app') {
      const [, how, id, words = ''] = /^(\w+) (\S+)(?: (.*))?$/.exec(order) as RegExpExecArray;
      if (how === 'tap') E.tap(doc, st as AppState, id);
      else E.type(doc, st as AppState, id, words);
      at += 1;
      continue;
    }
    const next = E.pilot(doc as GameDoc, st as GameState, order, mem);
    if ('stuck' in next) return null;
    if ('done' in next) {
      at += 1;
      mem = { fast: true };
    } else E.step(doc as GameDoc, st as GameState, next);
  }
  return null;
}

/** Where the rest of the demo leads from such a moment, and where pressing at random does */
export function playedOn(doc: AppDoc | GameDoc, state: GameState | AppState, at: number): { ok: boolean; secs: number; end: string; hands: string } {
  const copy = () => JSON.parse(JSON.stringify(state)) as GameState | AppState;
  const st = copy();
  const play = E.rehearsal(rest(doc, at), undefined, st);
  let r = play(10_000);
  while (!r) r = play(10_000);
  return { ok: r.ok, secs: r.secs, end: digest(st), hands: digest(hands(doc, copy())) };
}
