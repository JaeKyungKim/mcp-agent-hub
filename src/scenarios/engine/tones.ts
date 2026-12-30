// What the colour names of an app look like, for one question: can words be read on what lies under them? The agent that writes an app cannot
// see it, and "notice" is the ground of a warning, not the colour of its text.
//
// The colours themselves are the dashboard's (hub-ui/src/index.css): test/scenario-tones.test.ts holds this table against them. The number
// says how light a colour is to the eye (the relative luminance of WCAG 2). It is written down because its powers are not computed alike
// everywhere.
import type { Tone } from './types';

export const COLOURS: Record<Tone, readonly [hex: string, light: number]> = {
  base: ['#040711', 0.0022],
  surface: ['#121827', 0.0093],
  raised: ['#202937', 0.0217],
  line: ['#384151', 0.0522],
  control: ['#6b7281', 0.1675],
  strong: ['#ffffff', 1],
  primary: ['#e5e7eb', 0.7981],
  secondary: ['#d2d5db', 0.664],
  muted: ['#9ba1ad', 0.3548],
  subtle: ['#6b7281', 0.1675],
  notice: ['#382420', 0.0221],
  noticeLine: ['#7e4115', 0.0827],
  noticeText: ['#fcf3cb', 0.8911],
  action: ['#fe9a00', 0.4418],
  onAction: ['#040711', 0.0022],
  accent: ['#65a0fd', 0.35],
  good: ['#4fc65f', 0.4288],
};

/** Below this, words sink into what lies under them: what WCAG 2 asks of large letters */
export const LEAST_CONTRAST = 3;
/** What it asks of ordinary ones: a colour that is recommended keeps to it */
const GOOD_CONTRAST = 4.5;

export function contrast(a: Tone, b: Tone): number {
  const [x, y] = [COLOURS[a][1], COLOURS[b][1]];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** A colour for words on this ground — on a warning the one that is made for it */
export function toneOn(ground: Tone): Tone {
  const all: Tone[] = [...(ground.startsWith('notice') ? (['noticeText'] as const) : []), 'primary', 'onAction', 'strong'];
  return all.find((t) => contrast(t, ground) >= GOOD_CONTRAST) ?? 'strong';
}
