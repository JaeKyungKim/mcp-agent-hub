// The demo of an app: one line, one order. Read in one place, so that the page and the hub carry out the same.
//   tap <part> [<across> <down>] · type <input> <text> · wait <seconds> · miss
import { pass, tap, type, type Outcome } from './app';
import type { AppDoc, AppState, Spot } from './types';

export type AppOrder = { verb: 'tap'; id: string; at?: Spot } | { verb: 'type'; id: string; text: string } | { verb: 'wait'; secs: number } | { verb: 'miss' };

/** Null = nobody knows this order */
export function orderOf(line: string): AppOrder | null {
  const m = /^\s*(tap|type)\s+(\S+)(?:\s(.*))?$/s.exec(line);
  if (m?.[1] === 'type') return { verb: 'type', id: m[2], text: m[3] ?? '' };
  if (m) {
    // anything else behind the name has never meant anything
    const spot = /^\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$/.exec(m[3] ?? '');
    return { verb: 'tap', id: m[2], ...(spot ? { at: [Number(spot[1]), Number(spot[2])] as Spot } : {}) };
  }
  const wait = /^\s*wait\s+(\d+(?:\.\d+)?)\s*$/.exec(line);
  if (wait) return { verb: 'wait', secs: Number(wait[1]) };
  return /^\s*miss\s*$/.test(line) ? { verb: 'miss' } : null;
}

/** Carries out one order at once — also the whole of a wait. A page that wants the time to be seen lets it go by itself (`pass`). */
export function carryOut(doc: AppDoc, st: AppState, line: string): Outcome {
  const o = orderOf(line);
  if (!o) return { ok: false, why: ['badOrder', line] };
  if (o.verb === 'tap') return tap(doc, st, o.id, o.at);
  if (o.verb === 'type') return type(doc, st, o.id, o.text);
  if (o.verb === 'wait') pass(doc, st, o.secs);
  else if (st.demo) st.miss = (st.miss ?? 0) + 1;
  return { ok: true };
}
