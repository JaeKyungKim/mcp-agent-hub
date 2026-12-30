// The guides an agent reads before it writes a scenario (src/scenarios/guide-ko.ts). It reads nothing else, so the guide has to be right.
//   ① the example in each guide is a whole scenario: accepted, and its demo plays through every scene
//   ② every word the checker knows is explained, and every limit is the engine's own
//   ③ what the guide says about the order of rules is what happens
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/scenarios/engine';
import type { GameDoc, Input } from '../src/scenarios/engine';
import { APP_GUIDE_KO, GAME_GUIDE_KO } from '../src/scenarios/guide-ko';
import { guideApp, guideGame } from './scenario-kit';

test('① the examples are whole scenarios that can be saved as they stand', () => {
  for (const doc of [guideGame(), guideApp()]) {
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
    assert.deepEqual([...new Set(E.VOCABULARY.game)].filter((w) => !has(GAME_GUIDE_KO, w)), []);
    assert.deepEqual([...new Set(E.VOCABULARY.app)].filter((w) => !has(APP_GUIDE_KO, w)), []);
  });

  test('every name to choose from: colours, icons, menus, frames, sizes, ways to move, orders of the demo', () => {
    for (const w of [...E.TONES, ...E.ICONS, ...E.HUB_TABS, ...E.DEVICES, 's', 'm', 'l', 'xl', 'middle', 'fill', 'main', 'plain', 'ghost', 'warn', 'tap', 'type']) assert.ok(has(APP_GUIDE_KO, w), w);
    for (const w of ['wander', 'chase', 'pace', 'still', 'enemy', 'enter', 'clear', 'touch', 'door', 'leave', 'fight', 'wait', 'north', 'south', 'east', 'west', 'up', 'down', 'left', 'right', 'pixels', 'sheet', 'palette', 'poses', 'fps', 'label', 'image', 'cell']) assert.ok(has(GAME_GUIDE_KO, w), w);
  });

  test('the limits are the numbers the engine uses', () => {
    assert.match(GAME_GUIDE_KO, new RegExp(`${E.MOST.across}×${E.MOST.down} 까지`));
    assert.match(GAME_GUIDE_KO, new RegExp(`적은 ${E.MOST.foes}까지`));
    assert.match(GAME_GUIDE_KO, new RegExp(` ${E.MOST_SECS / 60}분을 넘을 수 없다`));
    assert.match(APP_GUIDE_KO, new RegExp(`${Math.floor(E.MOST_SECS / E.APP_SECS)}줄까지`));
  });

  test('no letter in them changes on its way to an agent', () => {
    for (const g of [GAME_GUIDE_KO, APP_GUIDE_KO]) assert.equal(g.normalize('NFKC'), g);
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
