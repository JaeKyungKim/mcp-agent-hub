// The guides an agent reads before it writes a scenario (src/scenarios/guide-ko.ts · guide-en.ts). It reads nothing else, so they have to be right.
//   ① every example in a guide is a whole scenario: accepted, and its demo plays through every scene
//   ② every word the checker knows is explained, and every limit is the engine's own
//   ③ what the guide says about the order of rules is what happens
//   ④ the two languages teach the same: the same example but for the words a person reads, and as many paragraphs
//   ⑤ what the guide says about the size of a drawing is what the checker takes and what the hub draws
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/scenarios/engine';
import type { GameDoc, Input, LookObject } from '../src/scenarios/engine';
import { blank, drawMoment, fromLetters, type Picture } from '../src/scenarios/still';
import { examples, guideGame, GUIDES, room } from './scenario-kit';

const { ko: KO, en: EN } = GUIDES;
const ALL = [KO.game, KO.app, EN.game, EN.app];

test('① the examples are whole scenarios that can be saved as they stand', () => {
  // one example shows how a scenario is built, another what the newer words are for
  assert.deepEqual(ALL.map((g) => examples(g).length), [2, 2, 2, 2]);
  for (const doc of ALL.flatMap(examples)) {
    const r = E.review(doc);
    assert.deepEqual([r.ok, r.bad], [true, []]);
    assert.ok(r.demo?.ok, r.demo && !r.demo.ok ? E.tellStop(r.demo) : 'no demo');
    assert.equal(r.demo.seen.length, E.placesOf(doc).length);
    assert.deepEqual(r.warn.map((p) => p.note[0]).filter((c) => !['notUploaded', 'onlyNamed', 'neverPressed'].includes(c)), [], 'nobody has drawn anything for them, and a short demo does not press every button');
  }
});

describe('② nothing is left out', () => {
  /** the word itself, not a part of a longer one */
  const has = (guide: string, word: string) => new RegExp(`(?<![A-Za-z_-])${word}(?![A-Za-z_-])`).test(guide);

  test('every word a document can use', () => {
    assert.ok(E.VOCABULARY.game.length > 50 && E.VOCABULARY.app.length > 45);
    for (const g of [KO, EN]) {
      assert.deepEqual([...new Set(E.VOCABULARY.game)].filter((w) => !has(g.game, w)), []);
      assert.deepEqual([...new Set(E.VOCABULARY.app)].filter((w) => !has(g.app, w)), []);
    }
  });

  test('every name to choose from: colours, icons, menus, frames, sizes, ways to move, orders of the demo', () => {
    for (const w of [...E.TONES, ...E.ICONS, ...E.HUB_TABS, ...E.DEVICES, 's', 'm', 'l', 'xl', 'middle', 'fill', 'main', 'plain', 'ghost', 'warn', 'tap', 'type', 'wait', 'miss', '@x', '@y']) assert.ok(has(KO.app, w) && has(EN.app, w), w);
    for (const w of ['wander', 'chase', 'pace', 'still', 'enemy', 'enter', 'clear', 'touch', 'door', 'leave', 'fight', 'use', 'miss', 'wait', 'north', 'south', 'east', 'west', 'up', 'down', 'left', 'right', 'pixels', 'sheet', 'palette', 'poses', 'fps', 'label', 'image', 'cell']) assert.ok(has(KO.game, w) && has(EN.game, w), w);
  });

  test('the limits are the numbers the engine uses', () => {
    const lines = Math.floor(E.MOST_SECS / E.APP_SECS);
    assert.match(KO.game, new RegExp(`${E.MOST.across}×${E.MOST.down} 까지`));
    assert.match(KO.game, new RegExp(`적은 ${E.MOST.foes}까지`));
    assert.match(KO.game, new RegExp(` ${E.MOST_SECS / 60}분을 넘을 수 없다`));
    assert.match(KO.game, new RegExp(`${E.MOST.points}×${E.MOST.points} 점까지, 자세마다 ${E.MOST.frames}장까지`));
    assert.match(KO.app, new RegExp(`${lines}줄까지`));
    for (const [guide, places] of [[KO.game, '장면'], [KO.app, '화면']]) assert.match(guide, new RegExp(`한 편은 ${places} ${E.MOST.places}개, 자료 ${E.MOST.chars}자까지`));
    for (const [guide, places] of [[EN.game, 'scenes'], [EN.app, 'screens']]) assert.match(guide, new RegExp(`at most ${E.MOST.places} ${places} and ${E.MOST.chars} characters`));
    assert.match(EN.game, new RegExp(`to ${E.MOST.across}×${E.MOST.down}`));
    assert.match(EN.game, new RegExp(`At most ${E.MOST.foes} enemies`));
    assert.match(EN.game, new RegExp(`more than ${E.MOST_SECS / 60} minutes`));
    assert.match(EN.game, new RegExp(`at most ${E.MOST.points}×${E.MOST.points} points, and a pose at most ${E.MOST.frames} drawings`));
    assert.match(EN.app, new RegExp(`At most ${lines} lines`));
  });

  test('what it says of time and chance is what the checker takes', () => {
    const takes = (e: unknown) => E.check(room([{ on: 'enter', do: [e as E.Effect] }])).bad.length === 0;
    const deep = (n: number): E.Effect => ({ wait: 1, do: n > 1 ? [deep(n - 1)] : [] });
    const uses = (n: number) => E.check(room([], {}, { use: Array.from({ length: n }, (_, i) => ({ id: `u${i}`, label: 'x', do: [] })) })).bad.length === 0;
    assert.match(KO.game, /몇 초\(0\.1 ~ 600\) 뒤에/);
    assert.match(EN.game, /so many seconds \(0\.1 to 600\)/);
    assert.deepEqual([0.1, 600, 0.09, 601].map((wait) => takes({ wait, do: [] })), [true, true, false, false]);
    assert.match(KO.game, new RegExp(`일 안에 일은 ${E.MOST.nested}겹까지`));
    assert.match(EN.game, new RegExp(`inside steps go ${E.MOST.nested} deep`));
    assert.deepEqual([E.MOST.nested, E.MOST.nested + 1].map((n) => takes(deep(n))), [true, false]);
    assert.match(KO.game, new RegExp(`한꺼번에 ${E.MOST_WAITS}개까지`));
    assert.match(EN.game, new RegExp(`At most ${E.MOST_WAITS} things wait at once`));
    assert.match(KO.game, new RegExp(`- use: ${E.MOST.uses}개까지`));
    assert.match(EN.game, new RegExp(`- use: at most ${E.MOST.uses}\\.`));
    assert.deepEqual([E.MOST.uses, E.MOST.uses + 1].map(uses), [true, false]);
    assert.match(KO.game, /개수는 10억까지다/);
    assert.match(EN.game, /up to a billion/);
    assert.equal(E.MOST_HELD, 1e9);
  });

  test('which colour is for words and which for the ground is what the hub itself goes by', () => {
    const listed = (guide: string, line: RegExp): string[][] => {
      const [, words, ground] = line.exec(guide) ?? [];
      return [words, ground].map((l) => (l ?? '').split(' · ').map((t) => /^\w+/.exec(t)?.[0] ?? ''));
    };
    for (const [guide, line] of [[KO.app, /글과 아이콘의 색\(tone\): (.*?)\. 바탕의 색.*?: (.*?)\. /], [EN.app, /words and icons \(tone\): (.*?)\. Colours for the ground.*?: (.*?)\. /]] as [string, RegExp][]) {
      const [words, ground] = listed(guide, line);
      assert.deepEqual([...new Set([...words, ...ground])].sort(), [...E.TONES].sort());
      // each can be read on the ground of the app or a box — but for those that say on what
      for (const t of words) for (const g of t === 'onAction' ? ['action'] : ['base', 'surface', 'raised']) assert.ok(E.contrast(t as E.Tone, g as E.Tone) >= E.LEAST_CONTRAST, `${t} on ${g}`);
      for (const t of ground.filter((g) => !['action', 'control'].includes(g))) assert.ok(E.contrast(t as E.Tone, 'base') < E.LEAST_CONTRAST, `${t} could be the colour of words`);
    }
  });

  test('no letter in them changes on its way to an agent', () => {
    for (const g of ALL) assert.equal(g.normalize('NFKC'), g);
    for (const g of [EN.game, EN.app]) assert.doesNotMatch(g, /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/, 'Korean in the English guide');
  });
});

test('③ the two rules of the keeper never happen at the same time, and a rule that was passed over is not used up', () => {
  const doc = guideGame();
  const st = E.newGame(doc);
  const go = (cmd: string) => {
    const spoken: string[] = [];
    const mem: E.Memory = { fast: true };
    for (;;) {
      if (st.say && spoken.at(-1) !== st.say.text) spoken.push(st.say.text);
      const next = E.pilot(doc as GameDoc, st, cmd, mem);
      assert.ok(!('stuck' in next), cmd);
      if ('done' in next) return spoken;
      E.step(doc, st, next as Input);
    }
  };
  assert.deepEqual(go('touch keeper'), ['조개를 하나 가져오면 검을 주마.']);
  go('touch shell');
  assert.deepEqual(go('touch keeper'), ['고맙구나. 이 검을 가져가거라.']);
  assert.deepEqual(st.has, { sword: true, shell: 0, key: 0 });
});

describe('④ the two languages teach the same', () => {
  /** Everything that is not for a person to read: the words of the format, the names, the numbers. A demo types what a person would, and `show`
   *  is a part in an app and words in a game. */
  const bones = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(bones);
    if (typeof v !== 'object' || v === null) return typeof v === 'string' && / /.test(v) && !/^(?:touch|leave|door|tap|use|wait) \S+$/.test(v) ? (/^type \S+/.exec(v)?.[0] ?? 'words') : v;
    const read = new Set(['title', 'name', 'about', 'text', 'button', 'tag', 'toast', 'win', 'lose', 'say', 'goal', 'what', 'note', 'state', 'names', 'input', 'alt', 'label']);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (read.has(k) && typeof x !== 'boolean') || (k === 'show' && typeof x === 'string') ? (typeof x === 'object' ? Object.keys(x as object) : 'words') : bones(x)]));
  };

  test('the examples are the same scenarios', () => {
    for (const kind of ['game', 'app'] as const) assert.deepEqual(bones(examples(EN[kind])), bones(examples(KO[kind])), kind);
  });

  test('neither has a paragraph the other has not', () => {
    const outline = (g: string) => g.split('\n').map((l) => /^(?:#+ |- |\{ "name")/.exec(l)?.[0] ?? (l.trim() ? 'text' : ''));
    for (const kind of ['game', 'app'] as const) assert.deepEqual(outline(EN[kind]), outline(KO[kind]), kind);
  });
});

describe('⑤ the size of a drawing', () => {
  const { points, frames } = E.MOST;
  const letters = (w: number, h: number, n = 1): LookObject => ({ name: 'rock', how: 'pixels', palette: { r: '#ff0000' }, poses: { idle: Array.from({ length: n }, () => Array<string>(h).fill('r'.repeat(w))) } });
  const cells = (w: number, h: number, n = 1): LookObject => ({ name: 'rock', how: 'sheet', image: 'img_a', cell: [w, h], poses: { idle: Array.from({ length: n }, (_, i): [number, number] => [i, 0]) } });

  test('as large as it says and as many as it says, in letters and from a PNG — and not one more', () => {
    for (const make of [letters, cells]) {
      for (const fits of [make(points, points), make(4, 4, frames)]) assert.deepEqual(E.checkLooks([fits]).bad, []);
      for (const over of [make(points + 1, points), make(points, points + 1), make(4, 4, frames + 1)]) assert.equal(E.checkLooks([over]).bad.length, 1);
    }
  });

  test('more than 16 points wide it is fitted into the cells it takes up, one or 2×2 — what is no wider keeps its size', () => {
    /** how many cells the red of it covers, across and down, when a cell is drawn 64 points wide */
    const covers = (w: number, h: number, size: 1 | 2): number[] => {
      const doc = room([], { things: [{ cast: 'rock', at: [4, 2] }] }, { tiles: {}, solid: '', cast: { hero: { look: 'nothing' }, rock: { look: 'rock', size } } });
      const looks = new Map<string, Record<string, Picture>>([['nothing', { idle: fromLetters(['.'], {}) }], ['rock', { idle: fromLetters(Array<string>(h).fill('r'.repeat(w)), { r: '#ff0000' }) }]]);
      const to = blank(doc.size[0] * 64, doc.size[1] * 64);
      drawMoment(to, 0, 0, 64, doc, E.newGame(doc), looks);
      const red = (x: number, y: number) => to.rgba[(y * to.w + x) * 4] === 255;
      const [xs, ys] = [Array.from({ length: to.w }, (_, x) => x), Array.from({ length: to.h }, (_, y) => y)];
      return [xs.filter((x) => ys.some((y) => red(x, y))).length / 64, ys.filter((y) => xs.some((x) => red(x, y))).length / 64];
    };
    assert.deepEqual([covers(8, 8, 1), covers(16, 16, 1), covers(32, 32, 1), covers(64, 64, 1)], [[0.5, 0.5], [1, 1], [1, 1], [1, 1]]);
    assert.deepEqual([covers(32, 32, 2), covers(64, 64, 2)], [[2, 2], [2, 2]]);
  });
});
