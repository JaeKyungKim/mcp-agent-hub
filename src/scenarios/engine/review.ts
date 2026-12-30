// The whole answer to a scenario that is about to be saved: the checks, then the demo played from beginning to end.
import { pressedIn } from './app';
import { check, type Checked, type Problem } from './check';
import { partsIn, placesOf } from './map';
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
    const shown: Problem[] = missed.length ? [{ at: 'demo', note: ['notShown', missed.map((s) => s.id).join(', ')] }] : [];
    return { ok: true, ...found, warn: demo.ok ? [...warn, ...shown, ...passedBy(d, end)] : warn, demo, end };
  };
}

/** So many names are written out of what a demo has passed by */
const MOST_PASSED = 30;

/** What can be pressed, touched or used and the demo never did, by screen or scene: nobody has seen yet whether it works */
function passedBy(doc: ScenarioDoc, end: GameState | AppState): Problem[] {
  const all: { at: string; code: 'neverPressed' | 'neverTouched' | 'neverUsed'; ids: string[] }[] = [];
  const add = (at: string, code: (typeof all)[number]['code'], ids: (string | undefined)[], met: (id: string) => boolean) =>
    all.push({ at, code, ids: [...new Set(ids)].filter((id): id is string => id !== undefined && !met(id)) });
  if (doc.kind === 'game') {
    const { count, used = {} } = end as GameState;
    for (const s of doc.scenes) add(s.id, 'neverTouched', (s.rules ?? []).map((r) => /^touch (.+)$/.exec(r.on)?.[1]), (id) => (count[s.id]?.[id] ?? 0) > 0);
    add('use', 'neverUsed', (doc.use ?? []).map((u) => u.id), (id) => Object.hasOwn(used, id));
  } else {
    const met = pressedIn(end as AppState);
    for (const s of doc.screens) add(s.id, 'neverPressed', [s.body, ...(s.foot ? [s.foot] : []), ...(s.over ?? [])].flatMap(partsIn).map((p) => (p.tap ? p.id : undefined)), (id) => met.has(`${s.id} ${id}`));
  }
  let room = MOST_PASSED;
  const named = all.flatMap(({ at, code, ids }): Problem[] => {
    const some = ids.slice(0, room);
    room -= some.length;
    return some.length ? [{ at, note: [code, some.join(' · ')] }] : [];
  });
  const more = all.reduce((n, { ids }) => n + ids.length, 0) - MOST_PASSED;
  return more > 0 ? [...named, { at: 'demo', note: ['passedMore', more] }] : named;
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
