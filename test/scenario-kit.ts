// Shared by the scenario tests: the samples, the examples of the guides, and a one-room game to try a rule in. Not a test file.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_GUIDE_EN, GAME_GUIDE_EN } from '../src/scenarios/guide-en';
import { APP_GUIDE_KO, GAME_GUIDE_KO } from '../src/scenarios/guide-ko';
import type { AppDoc, GameDoc, LookObject, Rule, Scene, ScenarioDoc } from '../src/scenarios/engine';

/** The two written by hand come with the hub (an empty one shows them); the ten written by models are only for the tests */
const DIRS = [join(__dirname, '..', 'src', 'scenarios', 'samples'), join(__dirname, 'fixtures', 'scenarios')];

/** The twelve scenarios of the trial, as they were written: two by hand (our-*), ten by models that had read nothing but the guide */
export const SAMPLES = DIRS.flatMap((d) => readdirSync(d))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .sort();

export const sampleText = (name: string): string => readFileSync(join(DIRS[name.startsWith('our-') ? 0 : 1], `${name}.json`), 'utf8');
export const sample = (name: string): { scenario: ScenarioDoc; objects: LookObject[] } => JSON.parse(sampleText(name));

/** What agents read, in the two languages of the hub */
export const GUIDES = { ko: { game: GAME_GUIDE_KO, app: APP_GUIDE_KO }, en: { game: GAME_GUIDE_EN, app: APP_GUIDE_EN } };

/** The whole example inside a guide — without the remarks behind the lines */
export function example(guide: string): ScenarioDoc {
  const from = guide.indexOf('\n{\n') + 1;
  const to = guide.indexOf('\n}\n', from) + 2;
  return JSON.parse(guide.slice(from, to).replace(/ \/\/ .*$/gm, ''));
}
export const guideGame = (): GameDoc => example(GAME_GUIDE_KO) as GameDoc;
export const guideApp = (): AppDoc => example(APP_GUIDE_KO) as AppDoc;

/** One room of 10 × 7 with the hero in the middle, a lamp to the right and whatever a test adds */
export function room(rules: Rule[], more: Partial<Scene> = {}, doc: Partial<GameDoc> = {}): GameDoc {
  return {
    kind: 'game',
    title: 'room',
    size: [10, 7],
    tiles: { '.': 'floor', '#': 'wall', '~': 'water', L: 'gate_shut', D: 'gate' },
    solid: '#~L',
    cast: {
      hero: { look: 'hero', needs: 'sword', blade: 'sword' },
      lamp: { look: 'lamp_off' },
      coin: { look: 'coin' },
      crab: { look: 'crab', role: 'enemy', move: 'still' },
    },
    has: { sword: true, coin: 0 },
    start: { scene: 'room', at: [4, 3] },
    ...doc,
    scenes: [
      {
        id: 'room',
        map: ['##########', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'],
        things: [{ cast: 'lamp', id: 'lamp', at: [7, 3] }],
        rules,
        ...more,
      },
      ...(doc.scenes ?? []),
    ],
  };
}

/** Drawings of sizes the samples do not have: tiny, uneven, larger than a cell, over two cells, cut off by the edge of the map */
export function oddRoom(): { scenario: GameDoc; objects: LookObject[] } {
  const palette = { a: '#40d0a0', b: '#d04060', c: '#f0e050', d: '#3050c0', e: '#101418' };
  const look = (name: string, w: number, h: number, letters = 'abcde.'): LookObject => ({
    name,
    how: 'pixels',
    palette,
    poses: { idle: [Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => letters[(x * 3 + y * 5 + ((x * y) % 7)) % letters.length]).join(''))] },
  });
  const sizes: [number, number][] = [[1, 1], [3, 5], [7, 7], [9, 12], [15, 13], [17, 17], [20, 24], [27, 13], [33, 64], [40, 40], [64, 64]];
  const things = sizes.flatMap((_, i): { cast: string; at: [number, number]; size: number }[] => [
    { cast: `one${i}`, at: [1 + (i % 8), 1 + Math.floor(i / 8)], size: 1 },
    { cast: `two${i}`, at: [1 + ((i * 3) % 7), 1 + (i % 4)], size: 2 },
  ]);
  const cast = Object.fromEntries(things.map(({ cast: name, size }) => [name, { look: `o${name.slice(3)}`, size }]));
  return {
    scenario: room([], { things: things.map(({ cast: name, at }) => ({ cast: name, at })) }, { cast: { hero: { look: 'hero' }, ...cast } }),
    objects: [look('floor', 16, 16, 'abcde'), look('wall', 15, 13), look('hero', 14, 16), ...sizes.map(([w, h], i) => look(`o${i}`, w, h))],
  };
}
