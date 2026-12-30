// Reviews a scenario without holding up the hub. Playing a demo is plain computing — up to a second for a long one — and while the hub computes
// it answers nobody. So it plays for a few milliseconds, lets everything that is waiting go first, and goes on.
//
// Only for the hub: this file knows a clock and the event loop. The engine it drives knows neither (./engine).
import { startReview, type Review } from './engine';

/** How long the hub computes before it looks up */
const TURN_MS = 8;
/** Steps between two looks at the clock — a fraction of a millisecond */
const STEPS = 20;

/** Lets everything that is waiting go first */
export const nextTurn = (): Promise<void> => new Promise((go) => setImmediate(go));

/** Asks `go` again until it answers — for a few milliseconds, then everything that is waiting goes first */
export async function inTurns<T>(go: () => T | null, turnMs = TURN_MS): Promise<T> {
  for (;;) {
    const until = performance.now() + turnMs;
    do {
      const r = go();
      if (r !== null) return r;
    } while (performance.now() < until);
    await nextTurn();
  }
}

/** Several agents may save at once: their reviews wait for each other instead of sharing every turn of the event loop */
let last: Promise<unknown> = Promise.resolve();

export function reviewInTurns(doc: unknown, objects: unknown = [], turnMs = TURN_MS): Promise<Review> {
  const mine = last.then(async () => {
    // the checks before the demo are one piece: 10 to 20 ms for the largest document
    await nextTurn();
    const go = startReview(doc, objects);
    return inTurns(() => go(STEPS), turnMs);
  });
  last = mine.catch(() => undefined);
  return mine;
}
