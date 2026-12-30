// The scenario engine (src/scenarios/engine) — the rules of a game and of an app, played without a screen.
//   ① it runs anywhere: nothing from outside its folder, no clock, no chance, no arithmetic that browsers may disagree about
//   ② the same input gives the same result — in one go, in slices of any size, and from a stored moment on
//   ③ rules: the order they are looked at, once or every time, and what stays after leaving a scene
//   ④ what the first version added for games: take · look
//   ⑤ doors, sides, enemies and what they throw
//   ⑥ an app: what is seen is what can be pressed · repeated lists · faint buttons · the row at the bottom · commas · copying a typed text
//   ⑦ the status panel, the map and the stills
//   ⑧ a game: what comes later — in its own scene, only as long as its condition holds, and while nobody speaks
//   ⑨ a game: chance — none in a demo but for what it asks for, by the seed for a person
//   ⑩ a game: using what is carried · strike · the hero's own look and speed · large numbers
//   ⑪ no game and no app can keep the hub busy
//   ⑫ an app: time — it goes by only when somebody lets it, and however it is cut the same happens
//   ⑬ an app: chance · what is shown as chosen · multiplying what was typed · an input for numbers
//   ⑭ an app: where a picture was pressed, and what is pinned on it
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/scenarios/engine';
import type { Act, AppDoc, AppState, GameDoc, GameState, Input, Part, Rule } from '../src/scenarios/engine';
import { guideApp, guideGame, hostileApps, hostileGames, room, sample } from './scenario-kit';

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
    st.has.shell = 1_234_567;
    assert.equal(lines('en')[2], '조개: 1,234,567', 'a large count can be read, and is all of it');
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

// ─── ⑧ ─────────────────────────────────────────────

const OPEN = ['##########', '#........#', '#........#', '#.........', '#........#', '#........#', '##########'];
/** The room of the kit with a second one to the east of it */
const twoRooms = (rules: Rule[], more: Parameters<typeof room>[1] = {}, doc: Parameters<typeof room>[2] = {}, there: Partial<E.Scene> = {}): GameDoc =>
  room(rules, { map: OPEN, sides: { east: 'next' }, ...more }, { ...doc, scenes: [{ id: 'next', map: OPEN.map((r, y) => (y === 3 ? '.........#' : r)), sides: { west: 'room' }, ...there }] });
const demoOf = (doc: GameDoc, demo: string[]): E.Rehearsal => E.rehearse({ ...doc, demo });
const ended = (doc: GameDoc, demo: string[]): GameState => {
  const st = E.firstMoment(doc) as GameState;
  const go = E.rehearsal({ ...doc, demo }, undefined, st);
  while (!go(1000));
  return st;
};

describe('⑧ what comes later', () => {
  test('it happens after so many seconds, and what is written behind it does not wait for it', () => {
    const doc = room([{ on: 'enter', do: [{ wait: 2, do: [{ give: 'coin' }] }, { give: 'coin', count: 10 }] }]);
    const st = E.newGame(doc);
    assert.equal(st.has.coin, 10);
    steps(doc, st, 115);
    assert.equal(st.has.coin, 10);
    steps(doc, st, 5);
    assert.deepEqual([st.has.coin, st.waits], [11, []]);
  });

  test('an order "wait 2" of the demo is long enough for a wait of two, wherever it began', () => {
    const later = (secs: number): E.Effect => ({ wait: secs, do: [{ put: { cast: 'coin', id: 'coin', at: [2, 2] } }] });
    const begun: [Rule[], string[], Parameters<typeof room>[1]?][] = [
      [[], []],
      [[], ['touch lamp']],
    ];
    for (const secs of [0.1, 0.13, 0.5, 1, 2, 7.77, 10, 40, 59])
      for (const [, before] of begun) {
        const doc = room([{ on: before.length ? 'touch lamp' : 'enter', do: [later(secs)] }, { on: 'touch coin', do: [{ win: 'found' }] }], {}, { goal: 'find it' });
        const r = demoOf(doc, [...before, `wait ${secs}`, 'touch coin']);
        assert.ok(r.ok, `${secs} s after ${before.join() || 'enter'}: ${!r.ok && E.tellStop(r, 'en')}`);
        const early = demoOf(doc, [...before, `wait ${Math.max(0, secs - 0.1)}`, 'touch coin']);
        assert.ok(!early.ok && early.why[0] === 'notInScene', `${secs} s: it was there too early`);
      }
    // coming into a scene starts it as well
    const doc = twoRooms([], {}, { goal: 'x' }, { rules: [{ on: 'enter', do: [later(3)] }, { on: 'touch coin', do: [{ win: 'found' }] }] });
    assert.ok(demoOf(doc, ['leave east', 'wait 3', 'touch coin']).ok);
  });

  test('the clock stands still while somebody speaks and while the scene changes', () => {
    const doc = twoRooms([{ on: 'enter', do: [{ wait: 1, do: [{ give: 'coin' }] }, { say: 'listen' }] }]);
    const st = E.newGame(doc);
    steps(doc, st, 600);
    assert.deepEqual([st.has.coin, st.waits?.[0].left], [0, 1]);
    steps(doc, st, 1, { ok: true });
    st.hero.x = 9.5;
    steps(doc, st, 30, { dx: 1 });
    assert.ok(st.move, 'the scene does not change');
    const left = st.waits?.[0].left as number;
    steps(doc, st, 5);
    assert.equal(st.waits?.[0].left, left);
    steps(doc, st, 100);
    assert.deepEqual([st.scene, st.has.coin], ['next', 1]);
  });

  test('it goes on after the scene has been left: what belongs to a scene happens there, everything else where the hero is', () => {
    const doc = twoRooms(
      [{ on: 'enter', do: [{ wait: 5, do: [{ put: { cast: 'coin', id: 'dropped', at: [2, 1] } }, { look: 'lamp', as: 'lamp_on' }, { open: [1, 1], as: 'D' }, { remove: 'old' }, { give: 'coin' }, { heal: 0, more: 1 }, { speed: 7 }, { say: 'It is done.' }] }] }],
      { things: [{ cast: 'lamp', id: 'lamp', at: [7, 1] }, { cast: 'coin', id: 'old', at: [2, 5] }] },
    );
    const st = play(doc, ['leave east']);
    const there = JSON.stringify([st.things, st.opened.next, st.looks.next]);
    steps(doc, st, 400);
    assert.deepEqual([st.scene, st.has.coin, st.hero.max, st.hero.speed, speech(st)], ['next', 1, 4, 7, 'It is done.']);
    assert.equal(JSON.stringify([st.things, st.opened.next, st.looks.next]), there, 'something of the first room happened in the second');
    assert.deepEqual(st.log.filter((l) => ['appeared', 'opened', 'got'].includes(l.note[0])).map((l) => `${l.scene} ${l.note[0]}`), ['room appeared', 'room opened', 'next got'], 'the log says where');
    play(doc, ['leave west'], st);
    assert.deepEqual(st.things.map((t) => `${t.id} ${t.look}`).sort(), ['dropped coin', 'lamp lamp_on']);
    assert.equal(E.tileIn(doc, st, 'room', 1, 1), 'D');
  });

  test('what grows again is there once — after leaving the scene as well, and an enemy too', () => {
    const again = (cast: string, id: string, at: E.Cell): E.Effect => ({ wait: 3, do: [{ put: { cast, id, at } }] });
    const doc = twoRooms(
      [{ on: 'touch berry', once: false, do: [{ give: 'coin' }, { remove: 'berry' }, again('coin', 'berry', [6, 1])] }, { on: 'clear', once: false, do: [again('crab', 'crab', [2, 1])] }],
      { things: [{ cast: 'coin', id: 'berry', at: [6, 1] }, { cast: 'crab', id: 'crab', at: [2, 5] }] },
    );
    const st = play(doc, ['touch berry', 'fight', 'wait 4']);
    assert.deepEqual([st.things.map((t) => t.id), st.foes.map((f) => f.id)], [['berry'], ['crab']]);
    play(doc, ['leave east', 'leave west'], st);
    assert.deepEqual([st.things.map((t) => t.id), st.foes.map((f) => [f.id, f.y])], [['berry'], [['crab', 1.5]]], 'it is there twice, or where it was at first');
    play(doc, ['touch berry', 'fight', 'leave east', 'wait 4', 'leave west'], st);
    assert.deepEqual([st.has.coin, st.things.length, st.foes.length], [2, 1, 1]);
  });

  test('its condition has to hold all the while: the moment it does not, nothing comes of it', () => {
    const limit: Rule = { on: 'enter', do: [{ wait: 20, show: 'Pick them first', unless: { coin: '>=2' }, do: [{ lose: 'Time is up' }] }] };
    const pick = (id: string): Rule => ({ on: `touch ${id}`, do: [{ give: 'coin' }, { remove: id }] });
    const things = [{ cast: 'coin', id: 'a', at: [2, 1] as E.Cell }, { cast: 'coin', id: 'b', at: [7, 5] as E.Cell }];
    const doc = room([limit, pick('a'), pick('b')], { things });
    const st = play(doc, ['touch a']);
    assert.equal(st.waits?.length, 1);
    play(doc, ['touch b'], st);
    assert.deepEqual([st.waits, E.countdowns(st)], [[], []]);
    steps(doc, st, 1500);
    assert.equal(st.over, null);
    // it does not come back to life when the condition holds again
    const both = room([{ on: 'enter', do: [{ wait: 3, if: { sword: true }, do: [{ give: 'coin' }] }] }, { on: 'touch lamp', do: [{ take: 'sword' }, { say: 'gone' }, { give: 'sword' }] }]);
    const s2 = ended(both, ['touch lamp', 'wait 5']);
    assert.deepEqual([s2.has.sword, s2.has.coin], [true, 0]);
    // paying at a door counts like anything else that is given away
    const door = twoRooms([{ on: 'enter', do: [{ wait: 9, if: { coin: '>=1' }, do: [{ give: 'sword' }] }] }], { map: ['####L#####', ...OPEN.slice(1)], doors: [{ at: [4, 0], to: 'next', arrive: [4, 4], needs: { coin: 1 }, as: 'D' }] }, { has: { coin: 1, sword: false } });
    assert.deepEqual(play(door, ['door next']).waits, []);
  });

  test('with show the seconds that are left can be seen, in every scene; without it nobody hears of it', () => {
    const doc = twoRooms([{ on: 'enter', do: [{ wait: 10, show: 'Until dawn', do: [{ lose: 'The sun is up' }] }, { wait: 5, do: [{ give: 'coin' }] }] }]);
    const st = E.newGame(doc);
    const seen = (l: E.Lang) => E.gameStatus(doc, st, l).filter((s) => s.key.startsWith(':wait')).map((s) => `${s.name}: ${s.value}`);
    assert.deepEqual([seen('ko'), seen('en'), E.countdowns(st)], [['Until dawn: 10초'], ['Until dawn: 10 s'], [{ text: 'Until dawn', secs: 10 }]]);
    const counted: number[] = [];
    for (let k = 0; k < 598; k++) {
      E.step(doc, st, {});
      const [{ secs }] = E.countdowns(st);
      if (secs !== counted.at(-1)) counted.push(secs);
    }
    assert.deepEqual(counted, [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    steps(doc, st, 1);
    assert.deepEqual([st.over?.win, st.over?.text, st.hero.hp, said(st).at(-1)], [false, 'The sun is up', 3, 'The sun is up']);
    const r = demoOf(doc, ['wait 11']);
    assert.ok(!r.ok && E.tellStop(r) === '시연 1번째 줄 wait 11: 졌다(lose) — The sun is up', JSON.stringify(r));
  });

  test('forty at once and no more: the one too many is told, and the others go on', () => {
    const doc = room([{ on: 'touch lamp', once: false, do: Array.from({ length: 21 }, () => ({ wait: 30, do: [{ give: 'coin' }] })) }]);
    const st = play(doc, ['touch lamp']);
    steps(doc, st, 60, { dx: -1 });
    play(doc, ['touch lamp'], st);
    assert.deepEqual([st.waits?.length, said(st).filter((l) => l.startsWith('Too much is waiting')).length], [40, 2]);
    steps(doc, st, 60 * 31);
    assert.deepEqual([st.has.coin, st.waits], [40, []]);
  });

  test('a moment in the middle of it goes on to the same end after it has been stored', () => {
    const doc = twoRooms([{ on: 'enter', do: [{ wait: 3, show: 'x', do: [{ chance: 0.5, do: [{ give: 'coin' }], else: [{ take: 'coin' }] }, { say: 'now' }, { put: { cast: 'coin', at: [2, 2] } }] }, { wait: 4, do: [{ speed: 6 }] }] }], {}, { has: { sword: true, coin: 5 } });
    const st = play(doc, ['leave east', 'wait 1']);
    const half = JSON.parse(JSON.stringify(st)) as GameState;
    assert.deepEqual(half, st);
    const on = (s: GameState) => steps(doc, steps(doc, steps(doc, s, 150), 60, { ok: true }), 200);
    assert.deepEqual(on(half), on(st));
    assert.deepEqual([half.waits, half.hero.speed, half.placed.room.coin?.at], [[], 6, [2, 2]]);
  });
});

// ─── ⑨ ─────────────────────────────────────────────

describe('⑨ chance', () => {
  const forge: Rule = { on: 'touch lamp', once: false, do: [{ take: 'coin' }, { chance: 0.75, do: [{ give: 'up' }], else: [{ give: 'down' }] }, { give: 'tries' }] };
  const has = { sword: true, coin: 9, up: 0, down: 0, tries: 0 };
  const away = 'touch stool';
  const smithy = (more: Partial<E.Scene> = {}) => room([forge], { things: [{ cast: 'lamp', id: 'lamp', at: [7, 3] }, { cast: 'coin', id: 'stool', at: [2, 3] }], ...more }, { has });

  test('in a demo it comes true, unless the demo says miss: then the next one does not, and only that', () => {
    const at = (demo: string[]) => {
      const { up, down, tries, coin } = ended(smithy(), demo).has;
      return [up, down, tries, coin];
    };
    assert.deepEqual(at(['touch lamp', away, 'touch lamp']), [2, 0, 2, 7]);
    assert.deepEqual(at(['miss', 'touch lamp', away, 'touch lamp']), [1, 1, 2, 7]);
    assert.deepEqual(at(['miss', 'miss', 'touch lamp', away, 'touch lamp', away, 'touch lamp']), [1, 2, 3, 6]);
    // what is written behind a chance comes after what came of it, and what it costs is written once in front of it
    assert.deepEqual(said(ended(smithy(), ['miss', 'touch lamp'])), ['Lost — coin', 'A chance of 75% — it did not', 'Got — down', 'Got — tries']);
  });

  test('a demo does not depend on chance: not on the seed, and not on anything in front of it that does', () => {
    const doc = smithy({ rules: [forge, { on: 'enter', do: [{ chance: 0.01, do: [{ give: 'up', count: 10 }] }] }] });
    for (let seed = 1; seed < 30; seed++) {
      const r = E.rehearsal({ ...doc, demo: ['miss', 'touch lamp', away, 'touch lamp'] }, seed)(100_000);
      assert.deepEqual(r?.log.map((l) => l.note[0]), ['cameTrue', 'got', 'lost', 'cameNot', 'got', 'got', 'lost', 'cameTrue', 'got', 'got'], `seed ${seed}`);
    }
  });

  test('for a person it is as likely as it says, whatever the seed is — and the same seed gives the same again', () => {
    for (const likely of [0.05, 0.5, 0.75]) {
      const rule = (n: number): Rule => ({ on: 'enter', do: Array.from({ length: n }, () => ({ chance: likely, do: [{ give: 'up' }], else: [{ give: 'down' }] })) });
      for (const nth of [1, 2, 5]) {
        const [one, before] = [room([rule(nth)], {}, { has }), room([rule(nth - 1)], {}, { has })];
        let hits = 0;
        for (let seed = 1; seed <= 2000; seed++) hits += Number(E.newGame(one, seed).has.up) - Number(E.newGame(before, seed).has.up);
        assert.ok(Math.abs(hits / 2000 - likely) < 0.035, `number ${nth} of ${likely}: ${hits / 2000}`);
      }
    }
    const doc = room([{ on: 'enter', do: Array.from({ length: 40 }, () => ({ chance: 0.5, do: [{ give: 'up' }] })) }], {}, { has });
    assert.deepEqual(E.newGame(doc, 5), E.newGame(doc, 5));
    assert.ok(new Set([1, 2, 3, 4, 5, 6].map((seed) => E.newGame(doc, seed).has.up)).size > 3);
  });

  test('whoever takes a demo over plays by chance from there on', () => {
    const doc = smithy();
    const st = E.firstMoment(doc) as GameState;
    assert.equal(st.demo, true);
    st.demo = false;
    for (let k = 0; k < 60; k++) {
      steps(doc, st, 60, { dx: 1 });
      steps(doc, st, 30, { dx: -1 });
    }
    assert.ok(Number(st.has.up) > 30 && Number(st.has.down) > 5, JSON.stringify(st.has));
    assert.equal(E.newGame(doc).demo, false, 'a person plays unless it is said otherwise');
    steps(doc, st, 1, { miss: true });
    assert.equal(st.miss, 0, 'only a demo can ask for a miss');
  });
});

// ─── ⑩ ─────────────────────────────────────────────

describe('⑩ using what is carried', () => {
  const potion = (over: Partial<E.Use> = {}): GameDoc => room([], {}, { has: { potion: 2, charm: true, coin: 0 }, use: [{ id: 'drink', label: 'Potion', needs: { potion: 1 }, every: 1, do: [{ heal: 2 }, { give: 'coin' }], ...over }] });
  const press = (doc: GameDoc, st: GameState, id = 'drink') => steps(doc, st, 1, { use: id });

  test('a number is used up, true only has to be there; without enough of it nothing happens, and it takes a while until the next time', () => {
    const doc = potion({ needs: { potion: 1, charm: true } });
    const st = E.newGame(doc);
    st.hero.hp = 1;
    press(doc, st);
    assert.deepEqual([st.hero.hp, st.has.potion, st.has.charm, st.used], [3, 1, true, { drink: 1 }]);
    press(doc, st);
    assert.equal(st.has.potion, 1, 'used again at once');
    const [seen] = E.usesNow(doc, st);
    assert.deepEqual([seen.label, seen.ready, seen.lacks, Math.round(seen.rest * 10) / 10], ['Potion', false, [], 1]);
    steps(doc, st, 58);
    press(doc, st);
    assert.deepEqual([st.has.potion, st.used], [0, { drink: 2 }]);
    steps(doc, st, 60);
    assert.deepEqual(E.usesNow(doc, st), [{ id: 'drink', label: 'Potion', ready: false, rest: 0, lacks: ['potion'] }]);
    press(doc, st);
    press(doc, st, 'nothing like it');
    assert.deepEqual([st.used, st.has.coin, said(st).filter((l) => l === 'Used — Potion').length], [{ drink: 2 }, 2, 2]);
    st.has = { potion: 5, charm: false, coin: 0 };
    press(doc, st);
    assert.equal(st.has.potion, 5, 'the charm is not there');
    const free = potion({ needs: undefined, every: undefined });
    const s2 = E.newGame(free);
    for (let k = 0; k < 3; k++) press(free, s2);
    assert.equal(s2.has.coin, 3);
  });

  test('the demo uses it as a person would: it waits until it can, and stops where something is missing', () => {
    const doc = potion({ every: 4 });
    const twice = demoOf(doc, ['use drink', 'use drink']);
    assert.ok(twice.ok && twice.secs > 3.9 && twice.secs < 4.2, JSON.stringify(twice));
    const stop = (demo: string[]) => {
      const r = demoOf(doc, demo);
      return r.ok ? 'ok' : E.tellStop(r);
    };
    assert.equal(stop(['use drink', 'use drink', 'use drink']), '시연 3번째 줄 use drink: "Potion"을(를) 쓸 수 없다 — 모자란 것: potion');
    assert.equal(stop(['use sword']), '시연 1번째 줄 use sword: use 에 "sword"이(가) 없다');
  });

  test('while somebody speaks nothing is used, and what is used can speak, wait and strike in any scene', () => {
    const doc = twoRooms([{ on: 'touch lamp', do: [{ say: 'hm' }] }], {}, { has: { coin: 0, sword: true }, use: [{ id: 'run', label: 'Run', do: [{ speed: 9 }, { look: 'hero', as: 'hero_fast' }, { wait: 6, do: [{ speed: 4.5 }, { look: 'hero', as: 'hero' }] }] }] });
    const st = steps(doc, E.newGame(doc), 60, { dx: 1 });
    assert.equal(speech(st), 'hm');
    press(doc, st, 'run');
    assert.deepEqual(st.used, {});
    steps(doc, st, 1, { ok: true });
    press(doc, st, 'run');
    assert.deepEqual([st.hero.speed, st.hero.look], [9, 'hero_fast']);
    play(doc, ['leave east'], st);
    assert.deepEqual([st.scene, st.hero.speed, st.hero.look], ['next', 9, 'hero_fast'], 'both stay when the scene changes');
    steps(doc, st, 400);
    assert.deepEqual([st.scene, st.hero.speed, st.hero.look], ['next', 4.5, 'hero']);
  });
});

describe('⑩ strike', () => {
  const den = (at: E.Cell[], r: number, more: Rule[] = [], hits = 1): GameDoc => {
    const doc = room([...more], { things: at.map((c, i) => ({ cast: 'crab', id: `c${i}`, at: c })) }, { has: { sword: false, coin: 0 }, use: [{ id: 'bang', label: 'Bang', do: [{ strike: r }] }], start: { scene: 'room', at: [2, 3] } });
    doc.cast.crab.hits = hits;
    return doc;
  };
  const bang = (doc: GameDoc, st = E.newGame(doc)) => steps(doc, st, 1, { use: 'bang' });

  test('it hits every enemy that is near enough, once, and leaves it where it is', () => {
    // the hero stands in the middle of cell 2, 3: the near side of an enemy in cell 5, 3 is two and a half cells away
    for (const [r, standing] of [[0.5, ['c1', 'c2', 'c3']], [2, ['c1', 'c2']], [2.5, ['c2']], [5, []]] as [number, string[]][]) {
      const st = bang(den([[1, 3], [5, 3], [7, 3], [2, 5]], r));
      assert.deepEqual(st.foes.map((f) => f.id), r < 1 ? ['c1', 'c2', 'c3'] : standing, `${r} cells`);
    }
    const doc = den([[4, 3]], 3, [], 3);
    const st = bang(doc);
    assert.deepEqual([st.foes[0].hits, st.foes[0].x, st.foes[0].hurt > 0.3, st.fx.at(-1)?.kind], [2, 4.5, true, 'strike']);
    const large = den([[4, 2]], 1.5);
    large.cast.crab.size = 2;
    assert.equal(bang(large).foes.length, 0, 'the near side of a large one counts, not its middle');
  });

  test('that the last one fell is told with the next step — once, and not when others have come', () => {
    const doc = den([[3, 3]], 3, [{ on: 'clear', once: false, do: [{ give: 'coin' }] }]);
    const st = bang(doc);
    assert.deepEqual([st.foes, st.has.coin, st.clear], [[], 0, true]);
    steps(doc, st, 1);
    assert.equal(st.has.coin, 1);
    bang(doc, st);
    steps(doc, st, 20);
    assert.equal(st.has.coin, 1, 'a strike at nobody clears nothing');
    const next = den([[3, 3]], 3, [{ on: 'enter', do: [{ strike: 3 }, { put: { cast: 'crab', id: 'boss', at: [7, 5] } }] }, { on: 'clear', once: false, do: [{ give: 'coin' }] }]);
    const s2 = steps(next, E.newGame(next), 20);
    assert.deepEqual([s2.foes.map((f) => f.id), s2.has.coin], [['boss'], 0], 'the scene is not clear: another one has come');
  });

  test('a demo that ends with the blow that fells the last one reaches its goal', () => {
    const doc = den([[3, 3]], 3, [{ on: 'clear', do: [{ say: 'Well done.' }, { win: 'It is quiet' }] }]);
    const r = demoOf({ ...doc, goal: 'quiet' }, ['use bang']);
    assert.ok(r.ok, !r.ok ? E.tellStop(r, 'en') : '');
    // the same when a rule struck, and not the hero
    const bell = room([{ on: 'touch lamp', do: [{ strike: 5 }] }, { on: 'clear', do: [{ win: 'quiet' }] }], { things: [{ cast: 'lamp', id: 'lamp', at: [5, 3] }, { cast: 'crab', id: 'c', at: [5, 1] }] }, { goal: 'quiet' });
    assert.ok(demoOf(bell, ['touch lamp']).ok);
  });

  test('nobody leaves the scene before its rules have heard that it is clear', () => {
    const doc = twoRooms([{ on: 'touch bell', do: [{ strike: 5 }] }, { on: 'clear', do: [{ give: 'coin' }] }], { things: [{ cast: 'crab', id: 'c', at: [7, 1] }, { cast: 'coin', id: 'bell', at: [8, 3] }] }, { start: { scene: 'room', at: [5, 3] } });
    const st = E.newGame(doc);
    for (let k = 0; k < 200 && st.scene === 'room'; k++) E.step(doc, st, { dx: 1 });
    assert.deepEqual([st.scene, st.has.coin], ['next', 1]);
  });
});

describe('⑩ the hero, and large numbers', () => {
  test('look with "hero" is the hero — but for a scene that has something of its own that is called that', () => {
    const doc = twoRooms([{ on: 'enter', do: [{ look: 'hero', as: 'hero_sword' }] }], {}, {}, { things: [{ cast: 'lamp', id: 'hero', at: [5, 1] }], rules: [{ on: 'enter', do: [{ look: 'hero', as: 'lamp_on' }] }] });
    const st = E.newGame(doc);
    assert.deepEqual([st.hero.look, st.looks], ['hero_sword', {}]);
    play(doc, ['leave east'], st);
    assert.deepEqual([st.hero.look, st.things[0].look], ['hero_sword', 'lamp_on']);
    assert.deepEqual(E.check(doc).bad, []);
    assert.ok(E.looksOf(doc).includes('hero_sword'), 'nobody is asked to draw it');
  });

  test('a hero that a rule has made fast still finds its way in a demo', () => {
    const maze = ['##########', '#...#....#', '#.#.#.##.#', '#.#...#...', '#.#####.##', '#........#', '##########'];
    for (const speed of [0.5, 6, 7, 7.5, 8, 8.5, 9, 9.5, 10]) {
      const doc = twoRooms([{ on: 'enter', do: [{ speed }] }], { map: maze, things: [{ cast: 'lamp', id: 'lamp', at: [8, 1] }] }, { start: { scene: 'room', at: [1, 5] } });
      const r = demoOf(doc, ['touch lamp', 'leave east', 'leave west', 'touch lamp']);
      assert.ok(r.ok, `speed ${speed}: ${!r.ok && E.tellStop(r, 'en')}`);
    }
  });

  test('up to a thousand million of anything, and never more', () => {
    const doc = room([{ on: 'enter', do: [{ give: 'gold', count: 999_999_999 }] }, { on: 'touch lamp', do: [{ give: 'gold', count: 1_000_000_000 }] }], {}, { has: { sword: true, gold: 0 }, use: [{ id: 'pay', label: 'Pay', needs: { gold: 123_456_789 }, do: [] }] });
    assert.deepEqual(E.check(doc).bad, []);
    const st = E.newGame(doc);
    assert.equal(st.has.gold, 999_999_999);
    play(doc, ['touch lamp'], st);
    assert.equal(st.has.gold, E.MOST_HELD);
    steps(doc, st, 1, { use: 'pay' });
    assert.equal(st.has.gold, 876_543_211);
  });
});

// ─── ⑪ ─────────────────────────────────────────────

describe('⑪ no game and no app can keep the hub busy', () => {
  for (const [name, doc] of Object.entries(hostileGames()))
    test(name, () => {
      assert.deepEqual(E.check(doc).bad, []);
      const st = E.firstMoment(doc) as GameState;
      const go = E.rehearsal(doc, undefined, st);
      let [longest, all] = [0, 0];
      for (let r: E.Rehearsal | null = null; !r; ) {
        const since = performance.now();
        r = go(20);
        const took = performance.now() - since;
        longest = Math.max(longest, took);
        all += took;
        if (r) assert.ok(!r.ok && ['tooMuchLater', 'orderTooLong'].includes(r.why[0]), JSON.stringify({ ...r, log: undefined }));
      }
      // far more than it takes: a machine that has other things to do as well must not make this fail
      assert.ok(longest < 500 && all < 20_000, `${Math.round(longest)} ms at once, ${Math.round(all)} ms in all`);
      assert.ok(JSON.stringify(st).length < 1_000_000, 'the moment has grown too large to be captured');
      assert.deepEqual(JSON.parse(JSON.stringify(st)), st);
    });

  for (const [name, doc] of Object.entries(hostileApps()))
    test(name, () => {
      assert.deepEqual(E.check(doc).bad, []);
      const st = E.firstMoment(doc) as AppState;
      const go = E.rehearsal(doc, undefined, st);
      let [longest, all] = [0, 0];
      for (let r: E.Rehearsal | null = null; !r; ) {
        const since = performance.now();
        r = go(20);
        const took = performance.now() - since;
        longest = Math.max(longest, took);
        all += took;
        if (r) assert.ok(r.ok, !r.ok ? E.tellStop(r, 'en') : '');
      }
      assert.ok(longest < 1000 && all < 20_000, `${Math.round(longest)} ms at once, ${Math.round(all)} ms in all`);
      assert.deepEqual(JSON.parse(JSON.stringify(st)), st, 'a value is no longer a number');
      assert.ok(Object.values(st.data).every((v) => typeof v !== 'number' || Math.abs(v) < 1e15), JSON.stringify(st.data).slice(0, 200));
    });

  test('a lot that is due at once is spread over the next steps, in the order it was put off', () => {
    const doc = room([{ on: 'enter', do: Array.from({ length: 40 }, (_, i) => ({ wait: 1, do: Array.from({ length: 30 }, () => ({ give: 'coin', count: i < 20 ? 1 : 1000 })) })) }]);
    const st = E.newGame(doc);
    steps(doc, st, 58);
    assert.equal(st.has.coin, 0);
    const got: number[] = [];
    for (let k = 0; k < 12; k++) got.push(Number(steps(doc, st, 1).has.coin));
    assert.deepEqual([got[0] > 0 && got[0] <= 300, got.at(-1), st.waits], [true, 20 * 30 * 1001, []]);
    const [cheap, dear] = [got.filter((n) => n <= 600), got.filter((n) => n > 600)];
    assert.ok(cheap.length > 1 && dear.length > 1 && got.join() === [...got].sort((a, b) => a - b).join(), got.join());
  });

  test('a step in which a lot happens counts for more, so that the hub comes to its other work', () => {
    const busy = room([{ on: 'enter', do: [{ wait: 1, do: Array.from({ length: 60 }, () => ({ give: 'coin' })) }, { wait: 1, do: Array.from({ length: 60 }, () => ({ give: 'coin' })) }] }], {}, { demo: ['wait 9'] });
    const quiet = room([{ on: 'enter', do: [] }], {}, { demo: ['wait 9'] });
    const [a, b] = [busy, quiet].map((doc) => {
      const st = E.firstMoment(doc) as GameState;
      E.rehearsal(doc, undefined, st)(60);
      return Math.round(st.t * E.HZ);
    });
    assert.deepEqual([a < 60, b], [true, 60]);
  });

  test('a game in which a lot is put off goes through', () => {
    const things = Array.from({ length: 30 }, (_, i) => ({ cast: 'coin', id: `c${i}`, at: [1 + (i % 8), 1 + Math.floor(i / 8)] as E.Cell }));
    const doc = room(
      things.map((t): Rule => ({ on: `touch ${t.id}`, once: false, do: [{ give: 'coin' }, { remove: t.id }, { wait: 2, do: [{ put: t }] }] })),
      { things },
      { demo: Array.from({ length: 120 }, (_, i) => `touch c${(i * 7) % 30}`) },
    );
    const r = E.review(doc);
    assert.ok(r.demo?.ok, r.demo && !r.demo.ok ? E.tellStop(r.demo, 'en') : 'no demo');
  });
});

// ─── ⑫ ─────────────────────────────────────────────

/** An app with one button for each of these taps, and whatever else is said */
const buttons = (taps: Record<string, Act[]>, data: AppDoc['data'] = {}, more: Partial<AppDoc> = {}, parts: Part[] = []): AppDoc => app([...Object.entries(taps).map(([id, tap]): Part => ({ id, button: id, tap })), ...parts], data, more);

describe('⑫ an app: time', () => {
  test('it happens after so many seconds; pressing takes none, and what is written behind it does not wait', () => {
    const doc = buttons({ go: [{ wait: 2, do: [{ set: { state: 'there' } }, { go: 'two' }, { toast: 'Arrived' }] }, { set: { state: 'on its way' } }], other: [{ add: { n: 1 } }] }, { state: '', n: 0 }, { screens: [{ id: 'two', body: { text: 'two' } }, { id: 'three', body: { text: 'three' } }] });
    const st = E.newApp(doc);
    press(doc, st, 'go');
    for (let k = 0; k < 50; k++) press(doc, st, 'other');
    assert.deepEqual([st.data.state, st.data.n, E.dueIn(st)], ['on its way', 50, 2]);
    E.pass(doc, st, 1.999);
    assert.deepEqual([st.data.state, st.screen, E.dueIn(st)], ['on its way', 'one', 0.001]);
    st.screen = 'three'; // somebody has gone on in the meantime
    E.pass(doc, st, 0.001);
    assert.deepEqual([st.data.state, st.screen, st.toast, st.waits, E.dueIn(st)], ['there', 'two', 'Arrived', [], null]);
  });

  test('in one piece or in many: the same happens, in the order it is due', () => {
    const late = (secs: number, what: string, more: Act[] = []): Act => ({ wait: secs, do: [{ add: { list: { what } } }, ...more] });
    const doc = buttons({ go: [late(3, 'a'), late(1, 'b', [late(2, 'c'), late(0.5, 'd', [late(0.7, 'e')])]), late(1, 'f'), { wait: 1.5, if: { n: 0 }, do: [{ chance: 0.4, do: [{ add: { n: 1 } }], else: [{ add: { n: 2 } }] }] }, late(2, 'g')] }, { list: [], n: 0 });
    const run = (cuts: number[]): AppState => {
      const st = E.newApp(doc, 3);
      press(doc, st, 'go');
      for (const c of cuts) E.pass(doc, st, c);
      return st;
    };
    const whole = run([5]);
    // a and c are due together: a was put off first
    assert.deepEqual((whole.data.list as E.Row[]).map((r) => r.what), ['b', 'f', 'd', 'g', 'e', 'a', 'c']);
    assert.deepEqual(run(Array<number>(5000).fill(0.001)), whole);
    assert.deepEqual(run([0, 0.333, 0.667, 0.1, 0.9, 1.2, 0.05, 1.75]), whole);
    for (const nothing of [0, -3, Number.NaN]) assert.deepEqual(run([5, nothing]), whole, String(nothing));
    assert.deepEqual(JSON.parse(JSON.stringify(run([1.4]))), run([1.4]));
  });

  test('its condition has to hold all the while — also when somebody types, and when it is about the item that was pressed', () => {
    const doc = app(
      [
        { id: 'memo', input: 'memo', value: '{memo}' },
        { id: 'go', button: 'go', tap: [{ wait: 2, unless: { memo: 'stop' }, do: [{ add: { n: 1 } }] }] },
        { each: 'jobs', show: { col: [{ id: 'start', button: 'start', tap: [{ set: { state: 'busy' } }, { wait: 2, if: { state: 'busy' }, do: [{ set: { state: 'done' } }, { add: { n: 10 } }] }] }, { id: 'stop', button: 'stop', tap: [{ set: { state: 'idle' } }] }] } },
      ],
      { memo: '', n: 0, jobs: [{ state: 'idle' }, { state: 'idle' }, { state: 'idle' }] },
    );
    const st = E.newApp(doc);
    press(doc, st, 'go');
    E.type(doc, st, 'memo', 'stop');
    E.type(doc, st, 'memo', '');
    assert.deepEqual(st.waits, [], 'it came back to life');
    for (const id of ['start-1', 'start-2', 'start-3', 'stop-2']) press(doc, st, id);
    E.pass(doc, st, 2);
    assert.deepEqual([(st.data.jobs as E.Row[]).map((j) => j.state), st.data.n], [['done', 'idle', 'done'], 20]);
  });

  test('forty at once and no more', () => {
    const doc = buttons({ go: Array.from({ length: 21 }, () => ({ wait: 1, do: [{ add: { n: 1 } }] })) }, { n: 0 });
    const st = E.newApp(doc);
    press(doc, st, 'go');
    press(doc, st, 'go');
    assert.deepEqual([st.waits?.length, said(st).filter((l) => l.startsWith('Too much is waiting')).length], [40, 2]);
    assert.equal(E.pass(doc, st, 1).data.n, 40);
  });

  test('in a demo time goes by with "wait": it counts, and so it is limited like that of a game', () => {
    const doc = buttons({ go: [{ wait: 2.5, do: [{ set: { state: 'there' } }] }] }, { state: '' }, { goal: { state: 'there' } });
    const demo = (...lines: string[]) => E.rehearse({ ...doc, demo: lines });
    const [enough, short] = [demo('tap go', 'wait 2.5'), demo('tap go', 'wait 2.4')];
    assert.ok(enough.ok && enough.secs === 4.1 && enough.taps === 1, JSON.stringify(enough));
    assert.ok(!short.ok && short.why[0] === 'goalMissed' && short.secs === 4);
    const why = (r: E.Rehearsal) => (r.ok ? 'ok' : E.tellStop(r));
    assert.equal(why(demo('tap go', 'wait 61')), '시연 2번째 줄 wait 61: 60초 안에 끝나지 않았다');
    assert.match(why(demo('tap go', 'wait 60', 'wait 60', 'wait 60')), /^시연 4번째 줄 wait 60: 시연이 3분을 넘는다/);
    assert.equal(why(demo('wait a bit')), '시연 1번째 줄 wait a bit: 모르는 시연 명령 "wait a bit"');
    assert.equal(why(demo('tap go', 'miss', 'wait 60', 'wait 60', 'wait 58.4')), 'ok');
  });

  test('a moment that was captured before there was any time in it goes on', () => {
    const doc = buttons({ go: [{ wait: 1, do: [{ add: { n: 1 } }] }, { chance: 0.5, do: [], else: [] }] }, { n: 0 });
    const { seed: _s, demo: _d, miss: _m, waits: _w, ...old } = E.newApp(doc);
    const st = old as AppState;
    E.pass(doc, st, 5);
    press(doc, st, 'go');
    E.pass(doc, st, 5);
    assert.equal(st.data.n, 1);
  });
});

// ─── ⑬ ─────────────────────────────────────────────

describe('⑬ an app: chance, choosing and counting', () => {
  test('chance is the same as in a game: none in a demo but for what it asks for, by the seed for a person', () => {
    const doc = buttons({ draw: [{ chance: 0.3, do: [{ add: { hit: 1 } }], else: [{ add: { miss: 1 } }] }] }, { hit: 0, miss: 0 });
    const st = E.firstMoment(doc) as AppState;
    for (const line of ['tap draw', 'miss', 'tap draw', 'tap draw', 'miss', 'miss', 'tap draw', 'tap draw', 'tap draw']) assert.deepEqual(E.carryOut(doc, st, line), { ok: true });
    assert.deepEqual(st.data, { hit: 3, miss: 3 });
    assert.deepEqual(said(st).slice(0, 2), ['A chance of 30% — it came true', 'A chance of 30% — it did not']);
    let hits = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const p = E.newApp(doc, seed);
      E.carryOut(doc, p, 'miss');
      press(doc, p, 'draw');
      hits += Number(p.data.hit);
    }
    assert.ok(Math.abs(hits / 2000 - 0.3) < 0.03, `${hits} of 2000 — or a person can ask for a miss`);
    const same = [E.newApp(doc, 9), E.newApp(doc, 9)].map((p) => {
      for (let k = 0; k < 20; k++) press(doc, p, 'draw');
      return p.data;
    });
    assert.deepEqual(same[0], same[1]);
    assert.ok(Number(same[0].hit) > 0 && Number(same[0].miss) > 0);
  });

  test('what is chosen is said by the engine — also in a repeated part, and beside faint', () => {
    const doc = app(
      [
        { id: 'a', button: 'a', picked: { plan: 'a' }, tap: [{ set: { plan: 'a' } }] },
        { id: 'b', button: 'b', picked: { plan: 'b' }, dim: { plan: 'b' }, tap: [{ set: { plan: 'b' } }] },
        { each: 'days', show: { id: 'day', tag: '{d}', picked: [{ on: true }], tap: [{ set: { on: true } }] } },
        { text: 'x' },
      ],
      { plan: 'b', days: [{ d: 1, on: false }, { d: 2, on: true }] },
    );
    const st = E.newApp(doc);
    const seen = () => parts(doc, st).filter((p) => 'picked' in p).map((p) => `${p.id} ${p.picked} ${p.dim}`);
    assert.deepEqual(seen(), ['a false false', 'b true true', 'day-1 false false', 'day-2 true false']);
    press(doc, st, 'a');
    press(doc, st, 'day-1');
    assert.deepEqual(seen(), ['a true false', 'b false false', 'day-1 true false', 'day-2 true false']);
  });

  test('add multiplies what stands in a text: values and numbers, taken away with a minus, to two decimals', () => {
    const data = { price: 1200, count: 3, rate: 0.95, typed: '4.5', words: 'many', none: '', yes: true, list: [{ a: 1 }, { a: 2 }], third: 0.3333, cent: 1.005, big: 9e11, total: 100 };
    const add = (text: string): unknown => {
      const doc = buttons({ go: [{ add: { total: text } }] }, data);
      assert.deepEqual(E.check(doc).bad, [], text);
      const st = E.newApp(doc);
      press(doc, st, 'go');
      return st.data.total;
    };
    const cases: [string, number][] = [
      ['{price}', 1300],
      ['-{price}', -1100],
      ['{price}*{count}', 3700],
      ['-{price}*{count}', -3500],
      ['{price}*0.95', 1240],
      ['{typed}*2', 109],
      ['{words}*{price}', 100],
      ['{none}', 100],
      ['{yes}', 101],
      ['{list}*10', 120],
      ['7', 107],
      ['-0.5*{count}', 98.5],
      ['{price}*{count}*{rate}*2', 6940],
      ['{third}*2', 100.67],
      ['-{third}*2', 99.33],
      ['{third}', 100.3333], // a single value is taken as it is
      ['{cent}*1', 101.01],
      ['{big}*{big}*{big}*{big}', 1e12 + 100],
    ];
    for (const [text, want] of cases) assert.equal(add(text), want, text);
  });

  test('it is worked out when its turn comes: what stands in front of it in the same add has been added', () => {
    const doc = buttons({ go: [{ add: { count: 1, total: '{count}*10', list: { n: '{count}' } } }] }, { count: 1, total: 0, list: [] });
    const st = E.newApp(doc);
    press(doc, st, 'go');
    assert.deepEqual(st.data, { count: 2, total: 20, list: [{ n: 2 }] });
  });

  test('an input for numbers keeps what belongs to one, and adding what was typed counts with it', () => {
    const doc = app([{ id: 'sum', input: 'sum', value: '{sum}', number: true }, { id: 'memo', input: 'memo', value: '{memo}' }, { id: 'add', button: 'add', tap: [{ add: { total: '{sum}*2' } }] }], { sum: '', memo: '', total: 0 });
    const st = E.newApp(doc);
    const cases: [string, string][] = [['1,234', '1234'], ['12.50', '12.50'], ['-3', '-3'], ['5-3', '53'], ['1.2.3', '1.23'], ['abc', ''], ['1,000 won', '1000'], ['.5', '.5'], ['-', '-'], ['  7 ', '7'], ['1e9', '19']];
    for (const [typed, kept] of cases) {
      assert.deepEqual(E.type(doc, st, 'sum', typed), { ok: true });
      assert.equal(st.data.sum, kept, typed);
    }
    E.type(doc, st, 'sum', '1,234.5');
    E.type(doc, st, 'memo', '1,234.5');
    press(doc, st, 'add');
    assert.deepEqual([st.data.total, st.data.memo], [2469, '1,234.5'], 'an ordinary input keeps everything');
  });
});

// ─── ⑭ ─────────────────────────────────────────────

describe('⑭ an app: a place on a picture', () => {
  const map = (more: Partial<Part> = {}, data: AppDoc['data'] = {}, parts: Part[] = []): AppDoc =>
    app([{ id: 'map', image: 'map', tap: [{ set: { x: '{@x}', y: '{@y}' } }], ...more }, ...parts], { x: 0, y: 0, stops: [], n: 0, said: '', ...data });
  const at = (doc: AppDoc, ...spot: [E.Spot?]) => {
    const st = E.newApp(doc);
    assert.deepEqual(E.tap(doc, st, 'map', ...spot), { ok: true });
    return st;
  };

  test('the tap of an image knows where it was pressed: to a tenth, never outside, and in the middle when nobody says', () => {
    const doc = map();
    const seen = (spot?: E.Spot) => {
      const { x, y } = at(doc, ...(spot ? [spot] : ([] as []))).data;
      return [x, y];
    };
    assert.deepEqual([seen(), seen([40.04, 60.06]), seen([-5, 130]), seen([Number.NaN, 0])], [[50, 50], [40, 60.1], [0, 100], [50, 0]]);
    // as a number, in a text, in a list, multiplied — and later still the place of that moment
    const more = map({ tap: [{ add: { stops: { x: '{@x}', y: '{@y}' }, n: '{@x}*2' } }, { toast: 'at {@x}, {@y}' }, { wait: 3, do: [{ set: { said: 'was {@x}' } }, { chance: 0.5, do: [{ set: { y: '{@y}' } }] }] }] });
    const st = at(more, [12.34, 5]);
    E.tap(more, st, 'map', [90, 90]);
    assert.deepEqual([st.data.stops, st.data.n, st.toast], [[{ x: 12.3, y: 5 }, { x: 90, y: 90 }], 204.6, 'at 90, 90']);
    st.waits?.pop();
    st.demo = true;
    E.pass(more, st, 3);
    assert.deepEqual([st.data.said, st.data.y], ['was 12.3', 5]);
  });

  test('anywhere else {@x} stays what it is written as: a scenario from before does not change', () => {
    const doc = app([{ id: 'b', button: '{@x}', tap: [{ set: { said: '{@x}' } }, { toast: '{@y}!' }] }], { said: '' });
    const st = E.newApp(doc);
    press(doc, st, 'b');
    assert.deepEqual([words(doc, st), st.data.said, st.toast], [['{@x}'], '{@x}', '{@y}!']);
  });

  test('a demo says where: "tap map 40 60" — other words behind a name mean nothing, as ever', () => {
    const doc = map({}, {}, [{ id: 'b', button: 'b', tap: [{ add: { n: 1 } }] }]);
    const st = E.firstMoment(doc) as AppState;
    for (const [line, x, y] of [['tap map 40 60', 40, 60], ['tap map 12.5 0', 12.5, 0], ['tap map', 50, 50], ['tap map over there', 50, 50], ['tap map 7', 50, 50], ['tap b 1 2', 50, 50]] as [string, number, number][]) {
      assert.deepEqual(E.carryOut(doc, st, line), { ok: true }, line);
      assert.deepEqual([st.data.x, st.data.y], [x, y], line);
    }
    assert.equal(st.data.n, 1);
  });

  const pins: Part[] = [
    { each: 'stops', show: { at: ['{px}', '{py}'], id: 'stop', tag: '{name}', picked: { chosen: true }, tap: [{ set: { chosen: true } }] } },
    { at: ['{x}', '{y}'], glide: 2, icon: 'check' },
    { at: [30, 40], gap: 0, w: 90, h: 60, id: 'room', if: { n: 0 }, tap: [{ add: { n: 1 } }] },
  ];

  test('pins are ordinary parts with a place: from the values, for every item of a list, pressed by themselves', () => {
    const doc = map({ pins }, { x: 20, y: '75', stops: [{ name: 'A', px: 10, py: 5, chosen: false }, { name: 'B', px: 'far', py: 400, chosen: false }] });
    assert.deepEqual(E.check(doc).bad, []);
    const st = E.newApp(doc);
    const seen = () => parts(doc, st).filter((p) => p.at).map((p) => `${p.at} ${p.id ?? p.part.icon} ${p.picked ?? ''}`.trim());
    // what is no number counts as 0, and nothing stands beside the picture
    assert.deepEqual(seen(), ['10,5 stop-1 false', '0,100 stop-2 false', '20,75 check', '30,40 room']);
    press(doc, st, 'stop-2');
    press(doc, st, 'room');
    assert.deepEqual([seen(), st.data.n, st.data.x], [['10,5 stop-1 false', '0,100 stop-2 true', '20,75 check'], 1, 20], 'a pin was pressed, not the picture');
    E.tap(doc, st, 'map', [33, 44]);
    assert.ok(seen().includes('33,44 check'));
  });

  test('a pin counts like any other part: for what leads where, and it gives the picture no name', () => {
    const doc = map({ tap: [{ go: 'two' }], pins: [{ at: [1, 1], text: 'a pin', bold: true }, { at: [5, 5], id: 'in', button: 'in', tap: [{ wait: 1, do: [{ chance: 0.5, do: [], else: [{ go: 'three' }] }] }] }] }, {});
    const whole = { ...doc, screens: [...doc.screens, { id: 'two', body: { id: 'back', button: 'back', tap: [{ go: 'one' }] } as Part }, { id: 'three', body: { text: 'three' } as Part }] };
    assert.deepEqual(E.links(whole).map((l) => `${l.from} ${l.both ? '=' : '>'} ${l.to}: ${E.tell(l.by)}`), ['one = two: map', 'one > three: in']);
    assert.deepEqual(E.check(whole).warn.filter((w) => w.note[0] === 'unreached'), []);
  });
});
