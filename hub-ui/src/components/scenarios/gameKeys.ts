// Which key presses belong to a game. It takes the arrow keys, space and Enter while nothing else on the page wants them: not from a field, not
// from a button or link that has the focus, not with Ctrl or Alt, not while a Korean syllable is being put together.
import type { Key } from './gameRun';

const KEYS: Record<string, Key> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', ' ': 'act', Enter: 'act' };
const TAKEN = 'a, button, input, select, textarea, summary, [contenteditable], [role="dialog"], [data-app]';

type Press = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>;

export const keyOf = (e: Pick<KeyboardEvent, 'key'>): Key | null => (Object.hasOwn(KEYS, e.key) ? KEYS[e.key] : null);

/** `at` = the element the press goes to, `stage` = the game's own */
export function gameKey(e: Press, at: Element | null, stage: Element | null): Key | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;
  if (at !== null && at !== stage && at.closest(TAKEN) !== null) return null;
  return keyOf(e);
}

/** The direction a finger points to on the pad, from its middle — none in the very middle */
export function pointsTo(dx: number, dy: number, dead: number): Key | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < dead) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}
