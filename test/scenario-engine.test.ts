// The scenario engine (src/scenarios/engine) — the rules of a game and of an app, played without a screen.
//   ① it runs anywhere: nothing from outside its folder, no clock, no chance, no arithmetic that browsers may disagree about
//   ② the same input gives the same result — in one go, in slices of any size, and from a stored moment on
//   ③ rules: the order they are looked at, once or every time, and what stays after leaving a scene
//   ④ what the first version added for games: take · look
//   ⑤ doors, sides, enemies and what they throw
//   ⑥ an app: what is seen is what can be pressed · repeated lists · faint buttons · the row at the bottom · commas · copying a typed text
//   ⑦ the status panel, the map and the stills
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/scenarios/engine';
import type { AppDoc, AppState, GameDoc, GameState, Input, Part, Rule } from '../src/scenarios/engine';
import { guideApp, guideGame, room, sample } from './scenario-kit';

const ENGINE = join(__dirname, '..', 'src', 'scenarios', 'engine');

// ─── helpers ─────────────────────────────────────────────

/** Plays the orders of a demo and gives back the moment they end at */
function play(doc: GameDoc, orders: string[], st: GameState = E.newGame(doc)): GameState {
  for (const cmd of orders) {
    const mem: E.Memory = { fast: true };
    for (let k = 0; ; k++) {
      assert.ok(k < 5000, `"${cmd}" does not end`);
      const next = E.pilot(doc, st, cmd, mem);
      if ('done' in next) break;
      assert.ok(!('stuck' in next), `"${cmd}": ${'stuck' in next && E.tell(next.stuck, 'en')}`);
      E.step(doc, st, next as Input);
    }
  }
  return st;
}
const steps = (doc: GameDoc, st: GameState, n: number, input: Input = {}): GameState => {
  for (let k = 0; k < n; k++) E.step(doc, st, input);
  return st;
};
const said = (st: { log: E.LogLine[] }): string[] => st.log.map((l) => E.tell(l.note, 'en'));
/** What the rule wrote down when it said something: the text in front of the player */
const speech = (st: GameState): string | undefined => st.say?.text;

const app = (body: Part[], data: AppDoc['data'] = {}, more: Partial<AppDoc> = {}, screen: Partial<E.Screen> = {}): AppDoc => ({
  kind: 'app',
  title: 'app',
  data,
  start: 'one',
  ...more,
  screens: [{ id: 'one', body: { col: body }, ...screen }, ...(more.screens ?? [])],
});
const parts = (doc: AppDoc, st: AppState): E.Seen[] => [...E.reach(E.see(doc, st))];
const words = (doc: AppDoc, st: AppState): string[] => parts(doc, st).flatMap((p) => (p.text === undefined ? [] : [p.text]));
const press = (doc: AppDoc, st: AppState, id: string): void => assert.deepEqual(E.tap(doc, st, id), { ok: true }, id);

// ─── ① ─────────────────────────────────────────────

test('① the engine runs in the hub and in the browser: it imports nothing from outside, knows no clock and no chance, and computes only what every browser computes alike', () => {
  const files = readdirSync(ENGINE).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 10, files.join(' '));
  for (const f of files) {
    const text = readFileSync(join(ENGINE, f), 'utf8');
    for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*'([^']+)'/g)) assert.match(m[1], /^\.\/[\w-]+$/, `${f} imports ${m[1]}`);
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''"); // without remarks and strings
    const outside = /\b(?:Date|performance|setTimeout|setInterval|setImmediate|queueMicrotask|process|require|globalThis|window|document|navigator|fetch|Intl|crypto|console)\b|\.toLocale|\.localeCompare/.exec(code);
    assert.equal(outside?.[0], undefined, `${f} uses ${outside?.[0]}`);
    const odd = [...code.matchAll(/\bMath\.(\w+)/g)].map((m) => m[1]).filter((n) => !['abs', 'floor', 'max', 'min', 'round', 'sign', 'sqrt', 'trunc'].includes(n));
    assert.deepEqual(odd, [], `${f}: a browser may compute the last digit differently, or it is chance`);
  }
});

// ─── ② ─────────────────────────────────────────────

describe('② the same input gives the same result', () => {
  test('in one go and in slices of any size', () => {
    for (const name of ['our-game', 'our-app']) {
      const doc = sample(name).scenario;
      const whole = E.rehearse(doc);
      assert.equal(whole.ok, true, name);
      for (const n of [1, 7, 333]) {
        const go = E.rehearsal(doc);
        let r = go(n);
        let turns = 1;
        for (; !r; turns++) r = go(n);
        assert.deepEqual(r, whole, `${name} in slices of ${n}`);
        if (n === 1) assert.ok(turns > 5, `${name} was not sliced`);
      }
    }
  });

  test('from a stored moment on: a moment is plain JSON and nothing else is remembered', () => {
    const doc = sample('our-game').scenario as GameDoc;
    const st = play(doc, ['door cave', 'touch elder', 'door field', 'leave east']);
    assert.ok(st.foes.length === 3 && Object.keys(st.done).length > 1, 'the moment is an empty one');
    const again = JSON.parse(JSON.stringify(st)) as GameState;
    assert.deepEqual(again, st);
    assert.deepEqual(play(doc, ['fight', 'leave east'], again), play(doc, ['fight', 'leave east'], st));

    const web = guideApp();
    const a = E.newApp(web);
    press(web, a, 'plus');
    E.type(web, a, 'memo', 'x');
    const b = JSON.parse(JSON.stringify(a)) as AppState;
    for (const s of [a, b]) for (const id of ['ask', 'yes', 'back', 'order-2']) press(web, s, id);
    assert.deepEqual(b, a);
  });

  test('another seed is another walk of the enemies, and the demo still ends', () => {
    const doc = sample('our-game').scenario as GameDoc;
    const ends = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const r = E.rehearse(doc, seed);
      assert.ok(r.ok, `seed ${seed}: ${!r.ok && E.tellStop(r, 'en')}`);
      ends.add(r.secs);
    }
    assert.ok(ends.size > 6, `the seed changes nothing: ${[...ends].join(' ')}`);
  });

  test('playing changes neither the document nor another game of it', () => {
    const doc = guideGame();
    const before = JSON.stringify(doc);
    const first = play(doc, doc.demo ?? []);
    assert.equal(JSON.stringify(doc), before);
    assert.deepEqual(play(doc, doc.demo ?? []), first);
    const web = guideApp();
    const text = JSON.stringify(web);
    E.rehearse(web);
    assert.equal(JSON.stringify(web), text, 'an item of the list was changed in the document');
  });
});

// ─── ③ ─────────────────────────────────────────────

describe('③ rules', () => {
  test('every rule is judged by what the hero carried when it happened, in the order they are written', () => {
    const rules: Rule[] = [
      { on: 'touch lamp', once: false, if: { coin: 0 }, do: [{ give: 'coin' }] },
      { on: 'touch lamp', once: false, if: { coin: '>=1' }, do: [{ give: 'coin', count: 10 }] },
      { on: 'touch lamp', once: false, do: [{ put: { cast: 'coin', id: 'last', at: [1, 1] } }] },
    ];
    const doc = room(rules);
    const st = play(doc, ['touch lamp']);
    assert.equal(st.has.coin, 1, 'the second rule already saw what the first one gave');
    assert.deepEqual(said(st), ['Got — coin', 'Appeared — coin']);
    steps(doc, st, 60, { dx: -1 });
    play(doc, ['touch lamp'], st);
    assert.equal(st.has.coin, 11);
  });

  test('a rule happens once · one whose condition did not hold has not been used up · once: false happens every time', () => {
    const doc = room([
      { on: 'touch lamp', if: { coin: '>=2' }, do: [{ give: 'sword' }] },
      { on: 'touch lamp', once: false, do: [{ give: 'coin' }] },
      { on: 'touch lamp', do: [{ give: 'coin', count: 100 }] },
    ], {}, { has: { sword: false, coin: 0 } });
    const st = E.newGame(doc);
    const visit = () => {
      play(doc, ['touch lamp'], st);
      steps(doc, st, 60, { dx: -1 });
    };
    visit();
    assert.deepEqual([st.has.coin, st.has.sword], [101, false]);
    visit();
    assert.deepEqual([st.has.coin, st.has.sword], [102, true]);
  });

  test('one of two: the thing that a rule takes away is not touched any more, even when both were reached in the same moment — with speech in between or not', () => {
    for (const words of [[], [{ say: 'Only one of them.' }]]) {
      const doc = room(
        [
          { on: 'touch left', do: [{ give: 'coin' }, ...words, { remove: 'right' }] },
          { on: 'touch right', do: [{ give: 'coin', count: 10 }, ...words, { remove: 'left' }] },
        ],
        { things: [{ cast: 'coin', id: 'left', at: [4, 1] }, { cast: 'coin', id: 'right', at: [5, 1] }] },
      );
      const st = E.newGame(doc);
      st.hero.x = 5; // between the two, walking up
      for (let k = 0; k < 120; k++) E.step(doc, st, { dy: -1, ok: true });
      assert.deepEqual([st.has.coin, st.things.map((t) => t.id)], [1, ['left']], JSON.stringify(words));
    }
  });

  test('speech holds back whatever comes after it until it has been read', () => {
    const doc = room([{ on: 'enter', do: [{ give: 'coin' }, { say: 'read me' }, { give: 'coin' }, { win: 'end' }] }]);
    const st = E.newGame(doc);
    assert.deepEqual([st.has.coin, speech(st), st.over], [1, 'read me', null]);
    steps(doc, st, 200, { dx: 1 });
    assert.deepEqual([st.has.coin, st.hero.x], [1, 4.5], 'the world went on behind the speech');
    steps(doc, st, 1, { ok: true });
    assert.deepEqual([st.has.coin, st.over?.text], [2, 'end']);
  });

  test('what stays after leaving: taken, put, opened, redrawn, defeated, rules that happened — an enemy still standing begins again', () => {
    const map = ['##########', '#........#', '#........#', '#.........', '#........#', '#........#', '##########'];
    const doc = room(
      [
        { on: 'touch lamp', do: [{ look: 'lamp', as: 'lamp_on' }, { put: { cast: 'coin', id: 'dropped', at: [2, 1] } }, { open: [1, 1], as: '#' }, { remove: 'gone' }, { give: 'coin' }] },
      ],
      {
        map,
        sides: { east: 'next' },
        things: [
          { cast: 'lamp', id: 'lamp', at: [7, 2] },
          { cast: 'coin', id: 'gone', at: [2, 5] },
          { cast: 'crab', id: 'weak', at: [5, 5] },
          { cast: 'crab', id: 'strong', at: [2, 3] },
        ],
      },
      { scenes: [{ id: 'next', map: map.map((r, y) => (y === 3 ? '.........#' : r)), sides: { west: 'room' } }] },
    );
    doc.cast.crab.hits = 2;
    const st = play(doc, ['touch lamp']);
    for (const f of st.foes) f.hits = f.id === 'weak' ? 1 : 2;
    // one swing at the weak one, from the left
    st.hero.x = 4.4;
    st.hero.y = 5.5;
    st.hero.dir = 'right';
    steps(doc, st, 20, { hit: true });
    assert.deepEqual(st.foes.map((f) => f.id), ['strong']);
    st.foes[0].hits = 1;
    play(doc, ['leave east', 'leave west'], st);
    assert.equal(st.scene, 'room');
    assert.deepEqual(st.things.map((t) => `${t.id} ${t.look}`).sort(), ['dropped coin', 'lamp lamp_on']);
    assert.deepEqual(st.foes.map((f) => [f.id, f.hits, f.x]), [['strong', 2, 2.5]]);
    assert.equal(E.tileIn(doc, st, 'room', 1, 1), '#');
    play(doc, ['touch lamp'], st);
    assert.equal(st.has.coin, 1, 'a rule that had happened happened again');
  });
});

// ─── ④ ─────────────────────────────────────────────

describe('④ take and look', () => {
  test('take lowers a number — by count, never below zero — and takes away what is only there or not', () => {
    const doc = room([{ on: 'enter', do: [{ take: 'coin', count: 2 }, { take: 'sword' }] }], {}, { has: { sword: true, coin: 5 } });
    const st = E.newGame(doc);
    assert.deepEqual(st.has, { sword: false, coin: 3 });
    assert.deepEqual(said(st), ['Lost — coin', 'Lost — sword']);
    assert.equal(E.newGame(room([{ on: 'enter', do: [{ take: 'coin' }] }], {}, { has: { coin: 0 } })).has.coin, 0);
    // without the sword the blade does not move
    steps(doc, st, 2, { hit: true });
    assert.equal(st.hero.swing, 0);
  });

  test('look changes the drawing and nothing else · a thing put there again looks new', () => {
    const doc = room([
      { on: 'touch lamp', once: false, if: { coin: 0 }, do: [{ look: 'lamp', as: 'lamp_on' }, { give: 'coin' }] },
      { on: 'touch lamp', once: false, if: { coin: 1 }, do: [{ put: { cast: 'lamp', id: 'lamp', at: [7, 3] } }] },
    ]);
    const st = E.newGame(doc);
    const { x, y } = st.things[0];
    play(doc, ['touch lamp'], st);
    assert.deepEqual(st.things, [{ id: 'lamp', cast: 'lamp', look: 'lamp_on', x, y }]);
    steps(doc, st, 60, { dx: -1 });
    play(doc, ['touch lamp'], st);
    assert.equal(st.things[0].look, 'lamp_off');
  });
});

// ─── ⑤ ─────────────────────────────────────────────

describe('⑤ doors, sides and enemies', () => {
  const twoRooms = (needs?: Record<string, number | boolean>, has: GameDoc['has'] = { coin: 0 }): GameDoc =>
    room(
      [],
      { map: ['###LL#####', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'], doors: [3, 4].map((x) => ({ at: [x, 0], to: 'up', arrive: [4, 5], needs, as: 'D' })) },
      { has, scenes: [{ id: 'up', map: ['##########', '#........#', '#........#', '#........#', '#........#', '#........#', '##########'] }] },
    );

  test('a locked door stays shut without the key, uses it up, and opens with its twin', () => {
    const shut = steps(twoRooms({ coin: 1 }), E.newGame(twoRooms({ coin: 1 })), 200, { dy: -1 });
    assert.deepEqual([shut.scene, shut.opened], ['room', {}]);
    const doc = twoRooms({ coin: 1 }, { coin: 1 });
    const st = play(doc, ['door up']);
    assert.equal(st.scene, 'up');
    assert.equal(st.has.coin, 0);
    assert.deepEqual(st.opened.room, { '3,0': 'D', '4,0': 'D' });
    // true only has to be carried
    assert.equal(play(twoRooms({ sword: true }, { sword: true }), ['door up']).has.sword, true);
  });

  test('a thing of two by two cells takes up all four: it stops the hero at its edge, is touched there, and is walked around', () => {
    const doc = (size: number, demo: string[] = []) => {
      const d = room([{ on: 'touch statue', once: false, do: [{ give: 'coin' }] }], { things: [{ cast: 'statue', id: 'statue', at: [6, 2] }, { cast: 'lamp', id: 'lamp', at: [8, 3] }] }, { start: { scene: 'room', at: [2, 3] }, demo });
      return { ...d, cast: { ...d.cast, statue: { look: 'statue', solid: true, size } } };
    };
    const walked = (size: number) => {
      const d = doc(size);
      const st = E.newGame(d);
      st.hero.y = size === 1 ? 2.5 : 3.5; // the lower row of the large one
      let touched = 0;
      for (let k = 0; k < 200; k++) {
        E.step(d, st, { dx: 1 });
        if (!touched && st.has.coin) touched = st.hero.x;
      }
      return [st.hero.x, touched].map((x) => Math.round((6 - x) * 100) / 100);
    };
    assert.deepEqual(walked(2), walked(1), 'as far from the edge of the large one as from the edge of the small one');
    assert.ok(walked(2)[0] > 0.2, `the hero stands inside it: ${walked(2).join(' ')}`);
    const r = E.rehearse(doc(2, ['touch statue', 'touch lamp']));
    assert.ok(r.ok, JSON.stringify(r));
  });

  test('a side is left only where the cell on the other side is open', () => {
    const open = ['##########', '#.........', '#........#', '#.........', '#........#', '#........#', '##########'];
    const beyond = open.map((r, y) => (y === 3 ? '.........#' : r.replace(/\.$/, '#')));
    const doc = room([], { map: open, sides: { east: 'next' } }, { scenes: [{ id: 'next', map: beyond, sides: { west: 'room' } }] });
    const st = E.newGame(doc);
    st.hero.x = 9.5;
    st.hero.y = 1.5;
    steps(doc, st, 60, { dx: 1 });
    assert.equal(st.scene, 'room', 'walked into a wall of the next scene');
    st.hero.y = 3.5;
    steps(doc, st, 60, { dx: 1 });
    assert.equal(st.scene, 'next');
  });

  test('one thing flies the way the enemy looks, several fan out toward the hero, and water does not stop them', () => {
    const shooter = (spread?: number) => {
      const doc = room([], { things: [{ cast: 'crab', id: 'crab', at: [7, 3] }], map: ['##########', '#........#', '#........#', '#....~~..#', '#........#', '#........#', '##########'] });
      Object.assign(doc.cast.crab, { throws: 'stone', every: 0.5, shot: 4, ...(spread ? { spread } : {}) });
      const st = E.newGame(doc);
      st.foes[0].reload = 0;
      st.foes[0].dir = 'up';
      st.foes[0].go = 99;
      return { doc, st: steps(doc, st, 1) };
    };
    const one = shooter().st.shots;
    assert.deepEqual(one.map((s) => [s.vx, s.vy]), [[0, -4]]);
    const { doc, st } = shooter(3);
    assert.equal(st.shots.length, 3);
    assert.ok(Math.abs(st.shots[1].vx + 4) < 1e-9 && Math.abs(st.shots[1].vy) < 1e-9, 'the middle one goes straight at the hero');
    for (const s of st.shots) assert.ok(Math.abs(s.vx * s.vx + s.vy * s.vy - 16) < 1e-9, 'every one is as fast');
    const angle = Math.acos((st.shots[0].vx * st.shots[1].vx + st.shots[0].vy * st.shots[1].vy) / 16);
    assert.ok(Math.abs(angle - 0.42) < 1e-9, `apart by ${angle}`);
    assert.ok(Math.abs(st.shots[0].vy + st.shots[2].vy) < 1e-9, 'one to each side');
    steps(doc, st, 45);
    assert.ok(st.hero.hp < st.hero.max, 'the water stopped it');
  });

  test('an enemy that a rule puts there twice is there once · the thrown things have an end', () => {
    const doc = room([{ on: 'touch lamp', once: false, do: [{ put: { cast: 'crab', id: 'crab', at: [2, 1] } }] }]);
    const st = play(doc, ['touch lamp']);
    steps(doc, st, 40, { dx: -1 });
    play(doc, ['touch lamp'], st);
    assert.deepEqual(st.foes.map((f) => f.id), ['crab']);
    Object.assign(doc.cast.crab, { throws: 'stone', every: 0.5, shot: 2, spread: 5 });
    st.hero.safe = 1e9;
    st.foes = Array.from({ length: 20 }, (_, i) => ({ ...st.foes[0], id: `c${i}`, hits: 1, reload: 0 }));
    let most = 0;
    for (let k = 0; k < 1200; k++) most = Math.max(most, E.step(doc, st, {}).shots.length);
    assert.ok(most > 100 && most <= 200, `${most} at once`);
  });

  test('half a heart a blow, a moment of peace after it, and the end when none is left', () => {
    const doc = room([], { things: [{ cast: 'crab', id: 'crab', at: [4, 3] }] });
    const st = steps(doc, E.newGame(doc), 1);
    assert.equal(st.hero.hp, 2.5);
    steps(doc, st, 60);
    assert.equal(st.hero.hp, 2.5);
    steps(doc, st, 600);
    assert.deepEqual([st.hero.hp, st.over?.win], [0, false]);
    assert.equal(said(st).at(-1), 'The hero fell');
  });
});

// ─── ⑥ ─────────────────────────────────────────────

describe('⑥ an app', () => {
  const cards = [
    { name: 'A', done: false },
    { name: 'B', done: true },
  ];
  const list: Part = {
    each: 'cards',
    show: { id: 'card', row: [{ text: '{name} of {owner}' }, { tag: 'done', if: { done: true } }], tap: [{ set: { done: true, picked: '{name}' } }] },
  };

  test('a list is drawn once for every item — in place, with the values of the item before those of the app — and the item is what a tap changes', () => {
    const doc = app([{ text: 'top by {name}' }, list, { text: '{cards} in all' }], { cards, owner: 'me', picked: '', name: 'Z' });
    const st = E.newApp(doc);
    assert.deepEqual(words(doc, st), ['top by Z', 'A of me', 'B of me', 'done', '2 in all'], 'an item has a name of its own');
    assert.deepEqual(parts(doc, st).flatMap((p) => (p.id ? [p.id] : [])), ['card-1', 'card-2']);
    press(doc, st, 'card-1');
    assert.deepEqual(st.data.cards, [{ name: 'A', done: true }, { name: 'B', done: true }]);
    assert.deepEqual([st.data.picked, Object.hasOwn(st.data, 'done')], ['A', false]);
    assert.deepEqual(E.tap(doc, st, 'card-3'), { ok: false, why: ['notOnScreen', 'one', 'card-3'] });
  });

  test('add puts an item at the end, with its words filled in · a list counts as the number of its items · it stops growing at a limit', () => {
    const doc = app(
      [list, { text: 'none', if: { cards: 0 } }, { text: 'some', if: { cards: '>=1' } }, { id: 'more', button: 'more', tap: [{ add: { cards: { name: '{next}', done: false }, n: 1 } }] }],
      { cards: [], owner: 'me', picked: '', next: 'C', n: 0 },
    );
    const st = E.newApp(doc);
    assert.deepEqual(words(doc, st), ['none', 'more']);
    press(doc, st, 'more');
    assert.deepEqual(st.data.cards, [{ name: 'C', done: false }]);
    assert.deepEqual(words(doc, st), ['C of me', 'some', 'more']);
    for (let k = 1; k < 250; k++) press(doc, st, 'more');
    assert.equal((st.data.cards as unknown[]).length, E.MOST_ROWS);
    assert.equal(said(st).at(-1), 'The list cards is full (200 items)');
    assert.equal(st.data.n, 250);
  });

  test('a faint part is seen and cannot be pressed — with everything inside it — and the demo says why', () => {
    const doc = app(
      [
        { id: 'who', input: 'name', value: '{who}' },
        { id: 'go', button: 'go', dim: [{ who: '' }, { day: '' }], tap: [{ set: { sent: true } }] },
        { id: 'box', dim: { sent: false }, col: [{ id: 'inside', button: 'inside', tap: [{ toast: 'x' }] }], tap: [{ toast: 'y' }] },
        { id: 'day', button: 'day', tap: [{ set: { day: 'mon' } }] },
      ],
      { who: '', day: '', sent: false },
    );
    const st = E.newApp(doc);
    const go = () => parts(doc, st).find((p) => p.id === 'go');
    assert.deepEqual([go()?.text, go()?.dim, go()?.live], ['go', true, false]);
    assert.deepEqual(E.tap(doc, st, 'go'), { ok: false, why: ['faint', 'go'] });
    assert.deepEqual(E.tap(doc, st, 'inside'), { ok: false, why: ['faint', 'inside'] });
    E.type(doc, st, 'who', 'kim');
    assert.equal(go()?.dim, true, 'one of the two is still empty');
    press(doc, st, 'day');
    assert.deepEqual([go()?.dim, go()?.live], [false, true]);
    press(doc, st, 'go');
    press(doc, st, 'inside');
    const r = E.rehearse({ ...doc, demo: ['tap go'] });
    assert.ok(!r.ok && E.tellStop(r) === '시연 1번째 줄 tap go: "go"은(는) 지금 흐려서 쓸 수 없다(dim)', JSON.stringify(r));
    const shut = app([{ id: 'q', input: 'ask', value: '{q}', dim: { sent: true } }], { q: 'kept', sent: true });
    const s2 = E.newApp(shut);
    assert.deepEqual([E.type(shut, s2, 'q', 'x'), s2.data.q], [{ ok: false, why: ['faint', 'q'] }, 'kept']);
  });

  test('the row at the bottom belongs to the screen, and a window in front covers both and the menu', () => {
    const doc = app([{ id: 'open', button: 'open', tap: [{ set: { ask: true } }] }], { ask: false, n: 0 }, { device: 'hub' }, {
      tab: 'flow',
      foot: { row: [{ id: 'pay', button: 'pay', tap: [{ add: { n: 1 } }] }] },
      over: [{ if: { ask: true }, col: [{ id: 'close', button: 'close', tap: [{ set: { ask: false } }] }] }],
    });
    const st = E.newApp(doc);
    assert.deepEqual(words(doc, st), ['open', 'pay']);
    press(doc, st, 'pay');
    press(doc, st, 'nav-flow');
    press(doc, st, 'open');
    assert.deepEqual(words(doc, st), ['close']);
    for (const id of ['pay', 'open', 'nav-flow']) assert.equal(E.tap(doc, st, id).ok, false, id);
    press(doc, st, 'close');
    press(doc, st, 'pay');
    assert.equal(st.data.n, 2);
  });

  test('{price:,} has commas, {price} does not · toasts are filled in too', () => {
    const doc = app([{ text: '{a:,} {b:,} {c:,} {a} {name:,} {none}' }, { id: 't', button: 't', tap: [{ add: { a: 0.1 } }, { toast: '{b:,}!' }] }], { a: 1234567.5, b: -12000, c: 999, name: '1000' });
    const st = E.newApp(doc);
    assert.equal(words(doc, st)[0], '1,234,567.5 -12,000 999 1234567.5 1000 ');
    press(doc, st, 't');
    assert.deepEqual([st.toast, st.data.a], ['-12,000!', 1234567.6]);
    st.data.a = 'typed over';
    press(doc, st, 't');
    assert.equal(st.data.a, 0.1, 'a text that is no number counts as nothing');
  });

  test('set copies another value — a typed text into its own place, a number as a number — and looks at all of them before it writes', () => {
    const doc = app([{ id: 'q', input: 'ask', value: '{q}' }, { id: 'send', button: 'send', tap: [{ set: { sent: '{q}', q: '', n: '{m}', m: '{n}', line: '{q}: {m}', yes: '{no}' } }] }], { q: '', sent: '', n: 1, m: 2, line: '', yes: true, no: false });
    const st = E.newApp(doc);
    E.type(doc, st, 'q', 'why {m}?');
    press(doc, st, 'send');
    assert.deepEqual(st.data, { q: '', sent: 'why {m}?', n: 2, m: 1, line: 'why {m}?: 2', yes: false, no: false });
  });

  test('a value that is put into itself stops growing, and so does a text with many long values', () => {
    const doc = app([{ id: 'x', button: 'x', tap: [{ set: { a: '{a}{a}' } }] }, { text: '{a}'.repeat(9) }], { a: 'x'.repeat(300) });
    const st = E.newApp(doc);
    for (let k = 0; k < 8; k++) press(doc, st, 'x');
    assert.deepEqual([(st.data.a as string).length, words(doc, st)[1].length], [E.MOST_CHARS, 4 * E.MOST_CHARS]);
  });

  test('typing writes one line of the log for one input, and an input takes only so much', () => {
    const doc = app([{ id: 'q', input: 'ask', value: '{q}' }, { id: 'r', input: 'ask', value: '{r}' }], { q: '', r: '' });
    const st = E.newApp(doc);
    for (const t of ['a', 'ab', 'abc']) assert.deepEqual(E.type(doc, st, 'q', t), { ok: true });
    E.type(doc, st, 'r', 'x'.repeat(E.MOST_CHARS + 50));
    assert.deepEqual(said(st).map((l) => l.length), ['Typed — abc'.length, 'Typed — '.length + E.MOST_CHARS]);
    assert.equal(parts(doc, st).find((p) => p.id === 'q')?.value, 'abc');
    assert.deepEqual(E.type(doc, st, 'z', 'a'), { ok: false, why: ['noInput', 'one', 'z'] });
  });
});

// ─── ⑦ ─────────────────────────────────────────────

describe('⑦ what the panels and the map are made of', () => {
  test('the status panel calls things by their names, in both languages', () => {
    const doc = guideGame();
    const st = play(doc, ['touch shell']);
    const lines = (l: E.Lang) => E.gameStatus(doc, st, l).map((s) => `${s.name}: ${s.value}`);
    assert.deepEqual(lines('ko'), ['하트: 3 / 3', '나무 검: 없음', '조개: 1', '열쇠: 0', '남은 적: 0']);
    assert.deepEqual(lines('en'), ['Hearts: 3 / 3', '나무 검: no', '조개: 1', '열쇠: 0', 'Enemies left: 0']);
    const web = guideApp();
    const a = E.newApp(web);
    press(web, a, 'plus');
    press(web, a, 'ask');
    assert.deepEqual(E.appStatus(web, a).map((s) => `${s.name}: ${s.value}`), ['담은 빵: 1', '합계: 3000', '확인 창: 열림']);
    a.data.ask = 'constructor';
    assert.equal(E.appStatus(web, a)[2].value, 'constructor', 'a value that is called like a method');
    a.data.ask = true;
    delete web.names;
    assert.deepEqual(E.appStatus(web, a).map((s) => `${s.name}: ${s.value}`), ['count: 1', 'price: 3000', 'memo: ', 'ask: 예', 'wait: 1', 'orders: 1건']);
  });

  test('the map: which scene leads where, by what, and how many steps from the start', () => {
    const doc = sample('our-game').scenario;
    assert.deepEqual(
      E.links(doc).map((l) => `${l.from} ${l.both ? '=' : '>'} ${l.to}: ${E.tell(l.by)}`),
      ['field = cave: 문', 'field = beach: 동쪽', 'beach = lake: 동쪽', 'lake = hall: 문', 'hall = bats: 문', 'hall = lair: 잠긴 문 · 열쇠 1', 'lair = vault: 닫힌 문'],
    );
    assert.deepEqual(E.lay(doc), { field: [0, 0], cave: [1, 0], beach: [1, 1], lake: [2, 0], hall: [3, 0], bats: [4, 0], lair: [4, 1], vault: [5, 0] });
    assert.deepEqual(E.links(guideApp()).map((l) => `${l.from} ${l.both ? '=' : '>'} ${l.to}: ${E.tell(l.by)}`), ['shop = done: 주문']);
  });

  test('a still shows a scene before anything happened, with the hero on an open cell', () => {
    for (const name of ['our-game', 'sonnet-bread', 'opus-library']) {
      const doc = sample(name).scenario as GameDoc;
      for (const s of doc.scenes) {
        const st = E.peek(doc, s.id);
        const tile = E.tileIn(doc, st, s.id, Math.floor(st.hero.x), Math.floor(st.hero.y));
        assert.ok(tile !== undefined && !doc.solid.includes(tile), `${name} ${s.id}: the hero stands in "${tile}"`);
        assert.equal(st.things.length + st.foes.length, (s.things ?? []).length, `${name} ${s.id}`);
        assert.equal(st.say, null);
      }
    }
    // not even the rule that waits for the first moment has happened
    const doc = room([{ on: 'enter', do: [{ give: 'coin' }, { put: { cast: 'coin', at: [2, 2] } }, { win: 'end' }] }]);
    const st = E.peek(doc, 'room');
    assert.deepEqual([st.has.coin, st.things.map((t) => t.id), st.over, st.log], [0, ['lamp'], null, []]);
  });
});
