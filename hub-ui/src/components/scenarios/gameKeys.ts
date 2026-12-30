// Which key presses belong to a game. It takes the arrow keys, space and Enter while nothing else on the page wants them: not from a field, not
// from a button or link that has the focus, not with Ctrl or Alt, not while a Korean syllable is being put together. Where the hero has things to
// use, 1 · 2 · 3 are theirs — as many of them as there are things.
import type { Key } from './gameRun';

const KEYS: Record<string, Key> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', ' ': 'act', Enter: 'act' };
const TAKEN = 'a, button, input, select, textarea, summary, [contenteditable], [role="dialog"], [data-app]';
/** The buttons of the things to use. They belong to the game: all they want for themselves is what presses them. */
const OWN = '[data-use]';

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>;

export const keyOf = (e: Pick<KeyboardEvent, 'key'>): Key | null => (Object.hasOwn(KEYS, e.key) ? KEYS[e.key] : null);

/** The digit of a key, 0 for none. Also by the place of the key: on some keyboards a digit needs Shift, and while Korean is typed the key may not say
 *  what it is. A number block that is switched to arrows types no digits: its 1 and 3 scroll the page. */
function digitOf({ key, code }: Pick<KeyboardEvent, 'key' | 'code'>): number {
  if (/^\d$/.test(key)) return Number(key);
  return key === 'End' || key === 'PageDown' ? 0 : Number(/^(?:Digit|Numpad)(\d)$/.exec(code)?.[1] ?? 0);
}

/** `at` = the element the press goes to, `stage` = the game's own, `uses` = how many things there are to use. A number = the first of them is 0. */
export function gameKey(e: Press, at: Element | null, stage: Element | null, uses = 0): Key | number | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;
  const own = at !== null && at.closest(OWN) !== null;
  if (at !== null && at !== stage && !own && at.closest(TAKEN) !== null) return null;
  const key = keyOf(e);
  if (key !== null) return own && key === 'act' ? null : key;
  const n = digitOf(e);
  return n > 0 && n <= uses ? n - 1 : null;
}

/** The direction a finger points to on the pad, from its middle — none in the very middle */
export function pointsTo(dx: number, dy: number, dead: number): Key | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < dead) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}
