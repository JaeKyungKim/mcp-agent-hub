// A pin of an app on its way to a new place: from where it is seen at that moment, evenly, in as many seconds as it says. A transition in the
// style sheet would not do that — what is sent back half way hurries home in half the time, while the app still counts all of its seconds.
import type { Spot } from './engine';

type Mover = Pick<HTMLElement, 'animate'>;
interface Way {
  from: Spot;
  to: Spot;
  how: Animation;
}
const ways = new WeakMap<Mover, Way>();

/** Where it is seen now. `place` = where it was sent to last. */
export function seenAt(el: Mover, place: Spot): Spot {
  const way = ways.get(el);
  const share = way?.how.effect?.getComputedTiming().progress ?? null;
  if (!way || share === null) return place; // it has arrived
  const on = (i: 0 | 1) => way.from[i] + (way.to[i] - way.from[i]) * share;
  return [on(0), on(1)];
}

/** Sends it from its last place to a new one. Without `secs` it is there at once. */
export function glide(el: Mover, last: Spot, to: Spot, secs = 0): void {
  if (last[0] === to[0] && last[1] === to[1]) return;
  const from = seenAt(el, last);
  ways.get(el)?.how.cancel();
  ways.delete(el);
  if (secs > 0) ways.set(el, { from, to, how: el.animate([from, to].map(([x, y]) => ({ left: `${x}%`, top: `${y}%` })), secs * 1000) });
}
