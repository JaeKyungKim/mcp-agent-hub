// The whole answer to a scenario that is about to be saved: the checks, then the demo played from beginning to end.
import { check, type Checked, type Problem } from './check';
import { placesOf } from './map';
import { firstMoment, rehearsal, type Player, type Rehearsal } from './rehearse';
import { tell, type Lang } from './words';
import type { AppState, GameState, ScenarioDoc } from './types';

export interface Review extends Checked {
  /** can be saved. A demo that stops half way does not stand in the way — `demo` says where and why. */
  ok: boolean;
  demo?: Rehearsal;
  /** the moment the demo ended with */
  end?: GameState | AppState;
}

/** Reviews in parts: call it with a number of steps until it answers */
export function startReview(doc: unknown, objects: unknown = []): Player<Review> {
  const found = check(doc, objects);
  if (found.bad.length) return () => ({ ok: false, ...found });
  const d = doc as ScenarioDoc;
  if (!d.demo?.length) return () => ({ ok: true, ...found });
  const end = firstMoment(d);
  const play = rehearsal(d, undefined, end);
  return (steps) => {
    const demo = play(steps);
    if (!demo) return null;
    const { bad, warn } = found;
    if (!demo.ok && demo.why[0] === 'demoTooLong') return { ok: false, ...found, bad: [...bad, { at: 'demo', note: demo.why }], demo, end };
    const missed = placesOf(d).filter((s) => !demo.seen.includes(s.id));
    return { ok: true, ...found, warn: demo.ok && missed.length ? [...warn, { at: 'demo', note: ['notShown', missed.map((s) => s.id).join(', ')] }] : warn, demo, end };
  };
}

export function review(doc: unknown, objects: unknown = []): Review {
  const go = startReview(doc, objects);
  for (;;) {
    const r = go(10_000);
    if (r) return r;
  }
}

/** "beach: 5째 줄이 16칸이 아니라 15칸" */
export const tellProblem = (p: Problem, lang: Lang = 'ko'): string => `${p.at}: ${tell(p.note, lang)}`;

/** "시연 2번째 줄 fight: 주인공이 쓰러졌다" */
export function tellStop(r: Pick<Extract<Rehearsal, { ok: false }>, 'at' | 'cmd' | 'why'>, lang: Lang = 'ko'): string {
  const where = lang === 'ko' ? (r.cmd === null ? '시연' : `시연 ${r.at}번째 줄 ${r.cmd}`) : r.cmd === null ? 'demo' : `demo line ${r.at} ${r.cmd}`;
  return `${where}: ${tell(r.why, lang)}`;
}
