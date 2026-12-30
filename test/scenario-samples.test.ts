// The twelve scenarios of the trial (./scenario-kit.ts) play to the end as they were written — two by hand, ten by models that had read
// nothing but the guide. They are what agents really write: a change of the engine or the checker that breaks one of them breaks theirs.
//   ① accepted without a remark, played through every scene, and with the result they have always had
//   ② the other way through our app: a refusal with typed words
//   ③ the hub reviews them in turns — the same answer, with room for other work in between, one after the other
//   ④ word for word what the engine did before the words of version 0.8 came in: every demo with all that happened in it, pressing keys at random,
//     and going on from a moment that was captured then
//   ⑤ two that use every word that came in then: right as they are, drawn whole, and their demos go through
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/scenarios/engine';
import type { AppDoc, AppState, GameDoc, GameState } from '../src/scenarios/engine';
import { reviewInTurns } from '../src/scenarios/review-in-turns';
import { example, GUIDES, sample, SAMPLES, WORDS, words } from './scenario-kit';
import { playedOn, runOf, type Run } from './scenario-past';

/** Seconds, then hearts left (games) or taps (apps), then lines of the log. Saved scenarios are played again by newer versions of the engine:
 *  when a number here changes, theirs changes too. */
const RESULTS: Record<string, [number, number, number]> = {
  'haiku-ask': [6.4, 3, 4],
  'haiku-files': [4.8, 3, 3],
  'haiku-station': [15.2, 3, 9],
  'opus-files': [9.6, 6, 4],
  'opus-library': [16.2, 3, 19],
  'opus-station': [14.2, 4, 12],
  'our-app': [9.6, 6, 6],
  'our-game': [38.2, 4, 28],
  'sonnet-bakery': [22.4, 13, 9],
  'sonnet-bread': [21.7, 3, 15],
  'sonnet-files': [9.6, 6, 3],
  'sonnet-station': [18.6, 4, 9],
};

describe('① as they were written', () => {
  test('there are twelve: six games and six apps', () => {
    assert.deepEqual(SAMPLES, Object.keys(RESULTS));
    assert.equal(SAMPLES.filter((n) => sample(n).scenario.kind === 'game').length, 6);
  });

  for (const name of Object.keys(RESULTS))
    test(name, () => {
      const { scenario, objects } = sample(name);
      const before = JSON.stringify([scenario, objects]);
      const r = E.review(scenario, objects);
      // what a demo has never pressed is not wrong: six of the twelve leave something out
      assert.deepEqual([r.ok, r.bad.map((p) => E.tellProblem(p)), r.warn.filter((p) => !p.note[0].startsWith('never')).map((p) => E.tellProblem(p))], [true, [], []]);
      assert.equal(JSON.stringify([scenario, objects]), before, 'the review changed the document');
      assert.ok(r.demo?.ok, r.demo && !r.demo.ok ? E.tellStop(r.demo, 'en') : 'no demo');
      assert.deepEqual([...r.demo.seen].sort(), E.placesOf(scenario).map((s) => s.id).sort());
      assert.deepEqual([r.demo.secs, r.demo.hearts ?? r.demo.taps, r.demo.log.length], RESULTS[name]);
    });
});

test('② our app, the other way: the card is sent back with words that were typed in', () => {
  const doc = sample('our-app').scenario as AppDoc;
  const r = E.rehearse({ ...doc, demo: ['tap row-k2', 'tap reject', 'type why 한도를 넘었을 때의 문구도 넣어 주세요', 'tap send', 'tap nav-flow', 'tap row-plan', 'tap confirm'] });
  assert.ok(r.ok, r.ok ? '' : E.tellStop(r));
  assert.deepEqual(
    r.log.map((l) => E.tell(l.note)),
    ['화면 — Kanban — 결제 v2 출시', '입력 — 한도를 넘었을 때의 문구도 넣어 주세요', 'K-2를 반려했습니다', '화면 — Flow — 내가 정할 것', '화면 — Reports — 결제 v2 설계', '리포트를 확정했습니다'],
  );
});

describe('③ in turns', () => {
  /** About three minutes of a full room: twenty enemies that chase and throw */
  const heavy = (): GameDoc => ({
    kind: 'game',
    title: 'heavy',
    size: [24, 16],
    tiles: { '.': 'floor', '#': 'wall' },
    solid: '#',
    cast: { hero: { look: 'hero', hearts: 20 }, foe: { look: 'foe', role: 'enemy', hits: 99, move: 'chase', speed: 2, throws: 'stone', every: 0.5, shot: 2, spread: 5 }, bed: { look: 'bed' } },
    start: { scene: 'hall', at: [2, 13] },
    scenes: [
      {
        id: 'hall',
        map: Array.from({ length: 16 }, (_, y) => (y % 15 ? `#${'.'.repeat(22)}#` : '#'.repeat(24))),
        things: [...Array.from({ length: 20 }, (_, i) => ({ cast: 'foe', id: `f${i}`, at: [2 + (i % 10) * 2, 1 + Math.floor(i / 10) * 2] as E.Cell })), { cast: 'bed', id: 'a', at: [2, 14] }, { cast: 'bed', id: 'b', at: [21, 14] }],
        rules: ['a', 'b'].map((id) => ({ on: `touch ${id}`, once: false, do: [{ heal: 20 }] })),
      },
    ],
    demo: Array.from({ length: 40 }, (_, i) => `touch ${i % 2 ? 'b' : 'a'}`),
  });

  test('the same answer as in one go, and other work gets its turn all the time', async () => {
    const doc = heavy();
    const whole = E.review(doc);
    assert.ok(whole.demo && whole.demo.secs > 120, `the scenario is not heavy: ${whole.demo?.secs} s`);
    let others = 0;
    let on = true;
    const work = () => {
      others++;
      if (on) setImmediate(work);
    };
    setImmediate(work);
    const r = await reviewInTurns(doc, [], 1);
    on = false;
    assert.deepEqual(r, whole);
    assert.ok(others > 20, `other work ran ${others} times`);
  });

  test('two that arrive together are reviewed one after the other, and one that fails does not stop the next', async () => {
    const { scenario, objects } = sample('our-game');
    const done: string[] = [];
    const evil = { kind: 'game', get title(): string { throw new Error('no title for you'); } };
    const all = await Promise.allSettled([
      reviewInTurns(heavy(), [], 1).then((r) => (done.push('heavy'), r)),
      reviewInTurns(evil).then((r) => (done.push('evil'), r)),
      reviewInTurns(scenario, objects).then((r) => (done.push('ours'), r)),
    ]);
    assert.deepEqual(done, ['heavy', 'ours'], 'the short one overtook the long one');
    assert.deepEqual(all.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']);
    assert.equal(all[2].status === 'fulfilled' && all[2].value.demo?.ok, true);
  });
});

describe('④ as it always was', () => {
  /** Taken with the engine of main 2ddbf0f by the functions of ./scenario-past.ts. A stored scenario is played by every later engine: this file is
   *  never taken again, unless the example of a guide has been written anew. */
  const PAST: { runs: Record<string, Run>; moments: { name: string; at: number; state: GameState | AppState; end: ReturnType<typeof playedOn> }[] } = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'scenario-past.json'), 'utf8'),
  );
  const docOf = (name: string): AppDoc | GameDoc => {
    const [, kind, lang] = /^guide-(game|app)-(ko|en)$/.exec(name) ?? [];
    return kind ? (example(GUIDES[lang as 'ko'][kind as 'game']) as GameDoc) : (sample(name).scenario as GameDoc);
  };

  test('every sample and every example of the guides is in it', () => {
    assert.deepEqual(Object.keys(PAST.runs), [...SAMPLES, 'guide-game-ko', 'guide-app-ko', 'guide-game-en', 'guide-app-en']);
    assert.ok(Object.values(PAST.runs).every((r) => r.ok && r.log.length));
  });

  for (const [name, was] of Object.entries(PAST.runs))
    test(name, () => assert.deepEqual(runOf(docOf(name)), was));

  test('a moment that was captured then goes on to the same end', () => {
    assert.ok(PAST.moments.length > 5 && PAST.moments.some((m) => 'queue' in m.state && m.state.queue.length));
    for (const { name, at, state, end } of PAST.moments) {
      for (const k of ['demo', 'waits', 'miss', 'used', 'rest', 'clear']) assert.ok(!(k in state), `${name}: there was no ${k} then`);
      assert.deepEqual(playedOn(docOf(name), state, at), end, `${name} from order ${at + 1} on`);
    }
  });
});

describe('⑤ every new word', () => {
  /** Every key of a document, and the verbs of its demo with a colon behind them */
  const keysOf = (v: unknown): string[] =>
    Array.isArray(v) ? v.flatMap(keysOf) : typeof v === 'object' && v !== null ? Object.entries(v).flatMap(([k, x]) => [k, ...(k === 'demo' ? (x as string[]).map((c) => `${c.split(' ')[0]}:`) : keysOf(x))]) : [];
  const NEW: Record<string, string[]> = {
    game: ['series', 'part', 'wait', 'show', 'if', 'unless', 'lose', 'chance', 'else', 'use', 'label', 'needs', 'every', 'strike', 'speed', 'wait:', 'miss:', 'use:'],
    app: ['series', 'part', 'wait', 'if', 'unless', 'chance', 'else', 'picked', 'number', 'pins', 'at', 'glide', 'wait:', 'miss:'],
  };
  /** secs, hearts or taps, places seen · what is said about it: the lake is still a box with a name on it */
  const RESULTS: Record<string, [number, number, number, string[]]> = { 'lake-boats': [20.3, 7, 2, ['onlyNamed', 'neverPressed']], 'night-meadow': [21.3, 4, 2, []] };

  for (const name of WORDS)
    test(name, () => {
      const { scenario: doc, objects } = words(name);
      const r = E.review(doc, objects);
      assert.deepEqual([r.ok, r.bad, r.missing], [true, [], []]);
      assert.ok(r.demo?.ok, r.demo && !r.demo.ok ? E.tellStop(r.demo) : 'no demo');
      assert.deepEqual([r.demo.secs, r.demo.hearts ?? r.demo.taps, r.demo.seen.length, r.warn.map((w) => w.note[0])], RESULTS[name]);
      const used = new Set(keysOf(doc));
      assert.deepEqual(NEW[doc.kind].filter((w) => !used.has(w)), []);
      if (doc.kind === 'app') assert.match(JSON.stringify(doc), /"\{@x\}".*"-?\{\w+\}\*\{\w+\}/s, 'where it was pressed, and something that is multiplied');
    });
});
