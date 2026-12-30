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

/** `{name}` in a text, `{name:,}` with commas — and `{@x}` and `{@y}`, which only the tap of a picture knows: anywhere else they stay letters */
export const SLOT = /\{(@[xy]|[\p{L}\p{N}_][\p{L}\p{N}_-]*)(:,)?\}/gu;
export const isSpot = (name: string): boolean => name.startsWith('@');

/** One value holds this many characters, whether it was typed or put together from others: `"{a}{a}"` would double it with every tap */
export const MOST_CHARS = 1000;
/** All values in one text together: as much as four full ones */
const MOST_FILLED = 4 * MOST_CHARS;

export function fill(text: string, get: Get): string {
  let left = MOST_FILLED;
  return text.replace(SLOT, (whole, name: string, comma?: string) => {
    const v = plain(get(name));
    const s = (comma && typeof v === 'number' ? commas(v) : String(v ?? (isSpot(name) ? whole : ''))).slice(0, left);
    left -= s.length;
    return s;
  });
}

/** The value a document writes down: "{name}" alone copies that value as it is, a text gets its slots filled */
export function worth(v: Value, get: Get): Value {
  if (typeof v !== 'string') return v;
  const one = [...v.matchAll(SLOT)];
  if (one.length === 1 && one[0][0] === v && !one[0][2]) return plain(get(one[0][1])) ?? (isSpot(one[0][1]) ? v : '');
  return fill(v, get).slice(0, MOST_CHARS);
}

/** The name in "{name}" — what an input is tied to */
export function slotName(v: string | undefined): string | null {
  const m = v === undefined ? [] : [...v.matchAll(SLOT)];
  return m.length === 1 && m[0][0] === v && !m[0][2] && !isSpot(m[0][1]) ? m[0][1] : null;
}

/** What counts as a number, and 0 for everything else: someone may have typed it */
const numberOf = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
/** Nothing that is multiplied gets larger than this: it stays exact, with its hundredths */
const MOST_PRODUCT = 1e12;
const within = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

/** Up to four values and numbers that are multiplied, and a minus in front when it is taken away: "{price}" · "-{price}*{count}" · "{price}*0.95" */
export const PRODUCT = /^-?(?:\{(?:@[xy]|[\p{L}\p{N}_][\p{L}\p{N}_-]*)\}|\d+(?:\.\d+)?)(?:\*(?:\{(?:@[xy]|[\p{L}\p{N}_][\p{L}\p{N}_-]*)\}|\d+(?:\.\d+)?)){0,3}$/u;
/** What that comes to. A single value is taken as it is, a product is rounded to hundredths. */
export function product(text: string, get: Get): number {
  const minus = text.startsWith('-');
  const all = text
    .slice(minus ? 1 : 0)
    .split('*')
    .map((f) => within(numberOf(f.startsWith('{') ? plain(get(f.slice(1, -1))) : f), -MOST_PRODUCT, MOST_PRODUCT));
  const n = all.reduce((a, b) => a * b, 1);
  // 1.005 * 100 is 100.49999999999999 and meant as 100.5: fifteen digits are what a number holds for certain
  const size = all.length > 1 ? Math.round(Number((within(Math.abs(n), 0, MOST_PRODUCT) * 100).toPrecision(15))) / 100 : Math.abs(n);
  return n < 0 !== minus ? -size : size;
}

/** A place on a picture: a number, or the value of a "{name}" */
export const placeOn = (v: number | string, get: Get): number => within(numberOf(typeof v === 'string' ? worth(v, get) : v), 0, 100);
/** Where somebody pressed: to a tenth, and never outside */
export const pressedAt = (v: number): number => Math.round(within(Number.isFinite(v) ? v : 50, 0, 100) * 10) / 10;

/** What is left of a typed text that is to be a number: digits, one point, and a minus in front */
export function onlyNumber(text: string): string {
  const [whole, ...rest] = text
    .replace(/[^0-9.-]/g, '')
    .replace(/(?!^)-/g, '')
    .split('.');
  return rest.length ? `${whole}.${rest.join('')}` : whole;
}

/** 0.1 + 0.2 is 0.3 on the screen. A text that is no number counts as nothing: someone may have typed it. */
export function sum(a: unknown, b: number): number {
  const s = numberOf(a) + b;
  return Number.isInteger(s) ? s : Math.round(s * 1e6) / 1e6;
}

export const copyRow = (r: Row): Row => ({ ...r });
