// Shared by the scenario tests: the samples, the examples of the guides, and a one-room game to try a rule in. Not a test file.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_GUIDE_EN, GAME_GUIDE_EN } from '../src/scenarios/guide-en';
import { APP_GUIDE_KO, GAME_GUIDE_KO } from '../src/scenarios/guide-ko';
import type { Act, AppDoc, GameDoc, LookObject, Part, Rule, Scene, ScenarioDoc } from '../src/scenarios/engine';

/** The two written by hand come with the hub (an empty one shows them); the ten written by models are only for the tests */
const DIRS = [join(__dirname, '..', 'src', 'scenarios', 'samples'), join(__dirname, 'fixtures', 'scenarios')];

/** The twelve scenarios of the trial, as they were written: two by hand (our-*), ten by models that had read nothing but the guide */
export const SAMPLES = DIRS.flatMap((d) => readdirSync(d))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
  .sort();

export const sampleText = (name: string): string => readFileSync(join(DIRS[name.startsWith('our-') ? 0 : 1], `${name}.json`), 'utf8');
export const sample = (name: string): { scenario: ScenarioDoc; objects: LookObject[] } => JSON.parse(sampleText(name));

/** Scenarios that use every word that came in with version 0.8, written for the tests — in a folder of their own, because the twelve are what they
 *  are: written before these words were there */
const WORDS_DIR = join(__dirname, 'fixtures', 'scenarios', 'words');
export const WORDS = readdirSync(WORDS_DIR).map((f) => f.replace(/\.json$/, '')).sort();
export const words = (name: string): { scenario: ScenarioDoc; objects: LookObject[] } => JSON.parse(readFileSync(join(WORDS_DIR, `${name}.json`), 'utf8'));

/** What agents read, in the two languages of the hub */
export const GUIDES = { ko: { game: GAME_GUIDE_KO, app: APP_GUIDE_KO }, en: { game: GAME_GUIDE_EN, app: APP_GUIDE_EN } };

/** The whole examples inside a guide — without the remarks behind the lines */
export const examples = (guide: string): ScenarioDoc[] => [...guide.matchAll(/^\{\n[\s\S]*?\n\}$/gm)].map(([text]) => JSON.parse(text.replace(/ \/\/ .*$/gm, '')));
/** The first of them */
export const example = (guide: string): ScenarioDoc => examples(guide)[0];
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

/** Games that would keep a hub busy for as long as they can: rules that set each other off, as much as a document can hold */
export function hostileGames(): Record<string, GameDoc> {
  const foe = { put: { cast: 'crab', id: 'foe', at: [5, 3] as [number, number] } };
  const rest = ['wait 59', 'wait 59', 'wait 59'];
  const often = { on: 'clear', once: false };
  const many = <T>(n: number, one: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => one(i));
  /** as many steps as fit into a document, in rules of sixty */
  const crowd = (rules: number) => many(rules, () => ({ ...often, do: many(60, () => ({ take: 'coin' })) }));
  return {
    'a strike that clears the scene for a rule that strikes': room([{ on: 'enter', do: [foe, { strike: 5 }] }, { ...often, do: [foe, { strike: 5 }] }], {}, { demo: rest }),
    'the same with everything a document can hold behind it': room([{ on: 'enter', do: [foe, { strike: 5 }] }, ...crowd(190), { ...often, do: [foe, { strike: 5 }] }], {}, { demo: rest }),
    'the same with a word in between': room([{ on: 'enter', do: [foe, { strike: 5 }] }, { ...often, do: [{ say: 'again' }] }, ...crowd(190), { ...often, do: [foe, { strike: 5 }] }], {}, { demo: rest }),
    'waits that start waits, forty at a time': room(
      [
        { on: 'enter', do: [foe, { wait: 0.1, do: [{ strike: 5 }] }] },
        { ...often, do: [foe, ...many(50, () => ({ wait: 0.1, do: [{ wait: 0.1, do: [{ strike: 5 }] }] }))] },
      ],
      {},
      { demo: rest },
    ),
    'forty that come at once, in a scene full of things': room(
      [
        { on: 'enter', do: [foe, { wait: 0.1, do: [{ strike: 5 }] }] },
        { ...often, do: [foe, { wait: 0.1, do: [{ strike: 5 }] }] },
        ...many(39, (i) => ({ ...often, do: [{ wait: 0.1, do: many(60, (k) => ({ put: { cast: 'coin', id: `c${(i * 60 + k) % 900}`, at: [1 + (k % 8), 1 + (i % 5)] as [number, number] } })) }] })),
      ],
      {},
      { demo: rest },
    ),
    'chances inside chances': room(
      [{ on: 'enter', do: [foe, { strike: 5 }] }, ...many(20, () => ({ ...often, do: many(60, () => ({ chance: 0.5, do: [{ chance: 0.5, do: [{ take: 'coin' }] }] })) })), { ...often, do: [foe, { strike: 5 }] }],
      {},
      { demo: rest },
    ),
    'conditions that are looked at whenever something changes': room(
      [
        { on: 'enter', do: [foe, { strike: 5 }, ...many(40, () => ({ wait: 600, if: Object.fromEntries(many(20, (i) => [`h${i}`, '>=0'])), unless: many(1, () => Object.fromEntries(many(20, (i) => [`h${i}`, '<0']))), do: [] }))] },
        { ...often, do: [{ take: 'coin' }, foe, { strike: 5 }] },
      ],
      {},
      { has: { sword: true, coin: 0, ...Object.fromEntries(many(20, (i) => [`h${i}`, 1])) }, demo: rest },
    ),
  };
}

/** Apps that do as much as they can at one moment, or let a value grow as fast as it can */
export function hostileApps(): Record<string, AppDoc> {
  const many = <T>(n: number, one: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => one(i));
  const one = (tap: Act[], data: AppDoc['data'], demo: string[], more: Part[] = []): AppDoc => ({
    kind: 'app',
    title: 'hostile',
    data,
    start: 's',
    screens: [{ id: 's', body: { col: [{ id: 'go', button: 'go', tap }, ...more] } }],
    demo,
  });
  const long = 'x'.repeat(500);
  const taps = many(40, () => 'tap go');
  return {
    'forty times two hundred texts, all due at the same moment': one([{ wait: 5, do: [{ set: Object.fromEntries(many(200, (i) => [`v${i}`, `{a}{a}{a}{a}${i}`])) }] }], { a: long, ...Object.fromEntries(many(200, (i) => [`v${i}`, ''])) }, [...taps, 'wait 5']),
    'forty times as many steps as a tap can hold, each with a condition to look at': one(
      [
        { wait: 5, do: many(20, (k) => ({ chance: 0.5, do: many(9, () => ({ add: { n: k } })) })) },
        ...many(39, () => ({ wait: 600, if: Object.fromEntries(many(20, (i) => [`h${i}`, '>=0'])), do: [] })),
      ],
      { n: 0, ...Object.fromEntries(many(20, (i) => [`h${i}`, 1])) },
      ['tap go', 'wait 5', 'tap go', 'wait 5'],
    ),
    'a list that is filled while time goes by, and drawn as large as a screen can be': one(
      [{ wait: 0.1, do: many(40, (i) => ({ add: { list: { a: i, b: '{n}' }, n: 1 } })) }],
      { list: [], n: 0 },
      many(20, () => ['tap go', 'wait 0.1']).flat(),
      [{ each: 'list', show: { col: many(120, (i) => ({ text: i % 2 ? '{a} of {n}' : 'x' })) } }],
    ),
    'waits inside waits, each of them once': one(many(9, (k) => ({ wait: 0.1, do: many(3, () => ({ wait: 0.1, do: many(3, () => ({ wait: 0.1, do: [{ add: { n: k } }] })) })) })), { n: 0 }, [...many(10, () => ['tap go', 'wait 0.3']).flat()]),
    'a value that is multiplied by itself, again and again': one([{ add: { n: '{n}*{n}*{n}*{n}' } }, { wait: 0.1, do: [{ add: { n: '{n}*{n}*{n}*{n}', m: '-{n}*{n}' } }] }], { n: 10, m: 1 }, [...taps, 'wait 1']),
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
