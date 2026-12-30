// The colour names of a web app (src/scenarios/engine/tones.ts) — the small table by which the hub tells an agent that nobody can read its words.
//   ① the table is what the dashboard draws with: hub-ui/src/index.css, and the palette of Tailwind for the one colour that comes from there
//   ② the colour it recommends can be read on that ground
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/scenarios/engine';
import type { Tone } from '../src/scenarios/engine';

const UI = join(__dirname, '..', 'hub-ui');
const read = (...path: string[]): string => readFileSync(join(UI, ...path), 'utf8');

type RGB = [number, number, number];
/** The two ways a colour is written: "#040711" and "oklch(76.9% 0.188 70.08)" */
function rgb(css: string): RGB {
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex) return [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16)) as RGB;
  const o = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(css);
  assert.ok(o, `a colour written in a new way: ${css}`);
  const [l, c, h] = [Number(o[1]) / 100, Number(o[2]), (Number(o[3]) * Math.PI) / 180];
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
  const [L, M, S] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((x) => x ** 3);
  const linear = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  return linear.map((x) => Math.min(1, Math.max(0, x))).map((x) => Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))) as RGB;
}
/** The relative luminance of WCAG 2 */
const light = (c: RGB): number => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('① the table is what the dashboard draws with', () => {
  // which token each name is drawn with — hub-ui/src/components/scenarios/appStyle.ts
  const [, names] = /const TONE: Record<Tone, string> = \{([\s\S]*?)\n\};/.exec(read('src', 'components', 'scenarios', 'appStyle.ts')) ?? [];
  const token = new Map([...(names ?? '').matchAll(/^ {2}(\w+): '([\w-]+)',$/gm)].map((m) => [m[1], m[2]]));
  const [, theme = ''] = /@theme \{([\s\S]*?)\n\}/.exec(read('src', 'index.css')) ?? [];
  const palette = join(UI, 'node_modules', 'tailwindcss', 'theme.css');

  test('every name has a token', () => assert.deepEqual([...token.keys()].sort(), [...E.TONES].sort()));

  for (const tone of E.TONES) {
    const written = (css: string) => new RegExp(`--color-${token.get(tone)}: ([^;]+);`).exec(css)?.[1];
    const own = written(theme);
    test(tone, { skip: own === undefined && !existsSync(palette) ? 'the packages of the dashboard are not installed' : false }, () => {
      const css = own ?? written(readFileSync(palette, 'utf8'));
      assert.ok(css, `${token.get(tone)} is nowhere`);
      const [hex, how] = E.COLOURS[tone];
      assert.equal(hex, `#${rgb(css).map((v) => v.toString(16).padStart(2, '0')).join('')}`);
      assert.ok(Math.abs(light(rgb(css)) - how) < 0.0001, `${light(rgb(css)).toFixed(4)}, not ${how}`);
    });
  }
});

describe('② a colour that can be read', () => {
  test('on every ground — and on a warning the one that is made for it', () => {
    for (const ground of E.TONES) assert.ok(E.contrast(E.toneOn(ground), ground) >= 4.5, `${E.toneOn(ground)} on ${ground}`);
    const on: Partial<Record<Tone, Tone>> = { base: 'primary', surface: 'primary', raised: 'primary', notice: 'noticeText', noticeLine: 'noticeText', action: 'onAction', good: 'onAction', strong: 'onAction' };
    for (const [ground, want] of Object.entries(on)) assert.equal(E.toneOn(ground as Tone), want, ground);
  });

  test('the same colour on itself has none, and it does not matter which of two is on top', () => {
    for (const a of E.TONES) {
      assert.equal(E.contrast(a, a), 1);
      for (const b of E.TONES) assert.equal(E.contrast(a, b), E.contrast(b, a));
    }
    assert.ok(E.contrast('notice', 'surface') < E.LEAST_CONTRAST && E.contrast('muted', 'surface') > E.LEAST_CONTRAST);
  });
});
