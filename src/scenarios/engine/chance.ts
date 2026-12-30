// Chance, for a game and an app. A moment carries its own seed, so the same moment goes on in the same way wherever it is played.

/** The next number from 0 up to 1 */
export function rand(st: { seed: number }): number {
  let s = st.seed;
  s ^= s << 13;
  s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5;
  s >>>= 0;
  st.seed = s || 1;
  return st.seed / 4294967296;
}

const PRIME = 2147483647;

/**
 * Whether something that is `likely` (0 to 1) comes true. A demo does not depend on chance: there it always does, but for as many times as the
 * demo has said "miss". So a demo still goes the same way when something in front of it is changed.
 */
export function comesTrue(st: { seed?: number; demo?: boolean; miss?: number }, likely: number): boolean {
  if (st.demo) {
    if (!st.miss) return true;
    st.miss -= 1;
    return false;
  }
  const s = st as { seed: number };
  s.seed ??= 7; // a moment that was captured before apps had one
  rand(s);
  // small seeds begin with small numbers, one after the other: spread them out (a product this large is still exact)
  return ((s.seed % PRIME) * 48271) % PRIME < likely * PRIME;
}
