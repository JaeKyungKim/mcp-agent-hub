// Values, conditions and the words that carry them — the same for a game and an app.
import type { Cond, Row, Value } from './types';

/** Reads a value by name — undefined when nobody has it */
export type Get = (name: string) => unknown;

/** The first of these that has the name. Own properties only: "constructor" is a name like any other. */
export const from =
  (...layers: (Record<string, unknown> | undefined)[]): Get =>
  (name) => {
    const l = layers.find((x) => x !== undefined && Object.hasOwn(x, name));
    return l?.[name];
  };

/** A list counts as the number of its items, wherever a value is asked for */
const plain = (v: unknown): Value | undefined => (Array.isArray(v) ? v.length : (v as Value | undefined));

const COMPARE = /^(>=|<=|>|<)(-?\d+(?:\.\d+)?)$/;

function pairHolds(want: Value, v: unknown): boolean {
  const have = plain(v);
  const m = typeof want === 'string' ? COMPARE.exec(want) : null;
  if (m) {
    const n = Number(have ?? 0);
    const y = Number(m[2]);
    return m[1] === '>=' ? n >= y : m[1] === '<=' ? n <= y : m[1] === '>' ? n > y : n < y;
  }
  if (typeof want === 'boolean') return Boolean(have) === want;
  if (typeof want === 'number') return Number(have ?? 0) === want;
  return have === want;
}

/** No condition = always */
export function holds(cond: Cond | undefined, get: Get): boolean {
  if (cond === undefined) return true;
  const all = (c: Record<string, Value>) => Object.entries(c).every(([k, v]) => pairHolds(v, get(k)));
  return Array.isArray(cond) ? cond.some(all) : all(cond);
}

/** What `if` and `unless` say together */
export const suits = (x: { if?: Cond; unless?: Cond }, get: Get): boolean => holds(x.if, get) && !(x.unless !== undefined && holds(x.unless, get));

/** 12000 → "12,000" */
export function commas(n: number): string {
  const [whole, rest] = String(n).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (rest === undefined ? '' : `.${rest}`);
}

/** `{name}` in a text, `{name:,}` with commas */
export const SLOT = /\{([\p{L}\p{N}_][\p{L}\p{N}_-]*)(:,)?\}/gu;

/** One value holds this many characters, whether it was typed or put together from others: `"{a}{a}"` would double it with every tap */
export const MOST_CHARS = 1000;
/** All values in one text together: as much as four full ones */
const MOST_FILLED = 4 * MOST_CHARS;

export function fill(text: string, get: Get): string {
  let left = MOST_FILLED;
  return text.replace(SLOT, (_, name: string, comma?: string) => {
    const v = plain(get(name));
    const s = (comma && typeof v === 'number' ? commas(v) : String(v ?? '')).slice(0, left);
    left -= s.length;
    return s;
  });
}

/** The value a document writes down: "{name}" alone copies that value as it is, a text gets its slots filled */
export function worth(v: Value, get: Get): Value {
  if (typeof v !== 'string') return v;
  const one = [...v.matchAll(SLOT)];
  if (one.length === 1 && one[0][0] === v && !one[0][2]) return plain(get(one[0][1])) ?? '';
  return fill(v, get).slice(0, MOST_CHARS);
}

/** The name in "{name}" — what an input is tied to */
export function slotName(v: string | undefined): string | null {
  const m = v === undefined ? [] : [...v.matchAll(SLOT)];
  return m.length === 1 && m[0][0] === v && !m[0][2] ? m[0][1] : null;
}

/** 0.1 + 0.2 is 0.3 on the screen. A text that is no number counts as nothing: someone may have typed it. */
export function sum(a: unknown, b: number): number {
  const n = Number(a ?? 0);
  const s = (Number.isFinite(n) ? n : 0) + b;
  return Number.isInteger(s) ? s : Math.round(s * 1e6) / 1e6;
}

export const copyRow = (r: Row): Row => ({ ...r });
