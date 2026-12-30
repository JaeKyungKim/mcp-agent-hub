// The guides an agent reads before it writes a scenario (src/scenarios/guide-ko.ts · guide-en.ts). It reads nothing else, so they have to be right.
//   ① the example in each guide is a whole scenario: accepted, and its demo plays through every scene
//   ② every word the checker knows is explained, and every limit is the engine's own
//   ③ what the guide says about the order of rules is what happens
//   ④ the two languages teach the same: the same example but for the words a person reads, and as many paragraphs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/scenarios/engine';
import type { GameDoc, Input } from '../src/scenarios/engine';
import { example, guideGame, GUIDES } from './scenario-kit';

const { ko: KO, en: EN } = GUIDES;
const ALL = [KO.game, KO.app, EN.game, EN.app];

test('① the examples are whole scenarios that can be saved as they stand', () => {
  for (const doc of ALL.map(example)) {
    const r = E.review(doc);
    assert.deepEqual([r.ok, r.bad], [true, []]);
    assert.ok(r.demo?.ok, r.demo && !r.demo.ok ? E.tellStop(r.demo) : 'no demo');
    assert.equal(r.demo.seen.length, E.placesOf(doc).length);
    assert.deepEqual(r.warn.map((p) => p.note[0]).filter((c) => c !== 'notUploaded'), []);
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
    for (const w of [...E.TONES, ...E.ICONS, ...E.HUB_TABS, ...E.DEVICES, 's', 'm', 'l', 'xl', 'middle', 'fill', 'main', 'plain', 'ghost', 'warn', 'tap', 'type']) assert.ok(has(KO.app, w) && has(EN.app, w), w);
    for (const w of ['wander', 'chase', 'pace', 'still', 'enemy', 'enter', 'clear', 'touch', 'door', 'leave', 'fight', 'wait', 'north', 'south', 'east', 'west', 'up', 'down', 'left', 'right', 'pixels', 'sheet', 'palette', 'poses', 'fps', 'label', 'image', 'cell']) assert.ok(has(KO.game, w) && has(EN.game, w), w);
  });

  test('the limits are the numbers the engine uses', () => {
    const lines = Math.floor(E.MOST_SECS / E.APP_SECS);
    assert.match(KO.game, new RegExp(`${E.MOST.across}×${E.MOST.down} 까지`));
    assert.match(KO.game, new RegExp(`적은 ${E.MOST.foes}까지`));
    assert.match(KO.game, new RegExp(` ${E.MOST_SECS / 60}분을 넘을 수 없다`));
    assert.match(KO.app, new RegExp(`${lines}줄까지`));
    assert.match(EN.game, new RegExp(`to ${E.MOST.across}×${E.MOST.down}`));
    assert.match(EN.game, new RegExp(`At most ${E.MOST.foes} enemies`));
    assert.match(EN.game, new RegExp(`more than ${E.MOST_SECS / 60} minutes`));
    assert.match(EN.app, new RegExp(`At most ${lines} lines`));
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
  /** Everything that is not for a person to read: the words of the format, the names, the numbers. A demo types what a person would. */
  const bones = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(bones);
    if (typeof v !== 'object' || v === null) return typeof v === 'string' && / /.test(v) && !/^(?:touch|leave|door|tap) \S+$/.test(v) ? (/^type \S+/.exec(v)?.[0] ?? 'words') : v;
    const read = new Set(['title', 'name', 'about', 'text', 'button', 'tag', 'toast', 'win', 'say', 'goal', 'what', 'note', 'state', 'names', 'input', 'alt', 'label']);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, read.has(k) && typeof x !== 'boolean' ? (typeof x === 'object' ? Object.keys(x as object) : 'words') : bones(x)]));
  };

  test('the examples are the same scenarios', () => {
    for (const kind of ['game', 'app'] as const) assert.deepEqual(bones(example(EN[kind])), bones(example(KO[kind])), kind);
  });

  test('neither has a paragraph the other has not', () => {
    const outline = (g: string) => g.split('\n').map((l) => /^(?:#+ |- |\{ "name")/.exec(l)?.[0] ?? (l.trim() ? 'text' : ''));
    for (const kind of ['game', 'app'] as const) assert.deepEqual(outline(EN[kind]), outline(KO[kind]), kind);
  });
});
