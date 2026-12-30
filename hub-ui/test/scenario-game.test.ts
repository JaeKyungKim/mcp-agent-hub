// A game being played on the Scenarios tab, without a page (../src/components/scenarios/gameRun.ts · gameKeys.ts · uses.ts) · mutations scenario-game.
//   ① the demo a person watches is the one the hub played at saving, for every game of the trial and the one with the newer words
//   ② a person takes over by pressing; what is held down is held down, and one press turns one page of speech
//   ③ the clock: it stops while something is in front, never jumps after a pause, and starts over the same every time
//   ④ which key presses belong to the game, and where a finger on the pad points to
//   ⑤ what can be used: one press is one use, now or never, and its button says how often, how long and what is missing
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { countdowns, firstMoment, newGame, rehearsal, rehearse, type GameDoc, type GameState, type Rehearsal, type Rule } from '../src/components/scenarios/engine';
import { gameKey, keyOf, pointsTo } from '../src/components/scenarios/gameKeys';
import { GameRun } from '../src/components/scenarios/gameRun';
import { newSeed } from '../src/components/scenarios/run';
import { usesOf, wordsOf } from '../src/components/scenarios/uses';
import { setLang, t } from '../src/i18n';
import { GAMES } from './scenario-kit';

/** Time, chance and things to use, all in one story */
const NIGHT = JSON.parse(readFileSync(new URL('../../test/fixtures/scenarios/words/night-meadow.json', import.meta.url), 'utf8')).scenario as GameDoc;

const FRAME = 1 / 60;
const pass = (run: GameRun, secs: number) => {
  for (let i = 0; i < Math.round(secs * 60); i++) run.advance(FRAME);
};

/** One room of 10 × 7: the hero in the middle, a lamp to the right of it, a wall around */
const room = (rules: Rule[], more: Partial<GameDoc> = {}): GameDoc => ({
  kind: 'game',
  title: 'room',
  size: [10, 7],
  tiles: { '.': 'floor', '#': 'wall' },
  solid: '#',
  cast: { hero: { look: 'hero', needs: 'sword', blade: 'sword' }, lamp: { look: 'lamp' } },
  has: { sword: true },
  start: { scene: 'room', at: [4, 3] },
  scenes: [{ id: 'room', map: ['##########', ...Array(5).fill('#........#'), '##########'], things: [{ cast: 'lamp', id: 'lamp', at: [7, 3] }], rules }],
  ...more,
});

/** A moment without the time that speech took: the hub reads it faster than a person does */
const bare = (st: GameState) => ({ ...st, t: 0, fx: [], log: st.log.map((l) => ({ ...l, t: 0 })), over: st.over && { ...st.over, t: 0 } });

describe('① the demo', () => {
  for (const { name, doc } of [...GAMES, { name: 'night-meadow', doc: NIGHT }])
    test(`${name}: comes to its end as it did when the hub played it — the same moment, after as many steps`, () => {
      const run = new GameRun(doc, 'demo');
      let own = 0;
      for (let i = 0; i < 60 * 300 && !run.demoOver; i++) {
        if (!run.st.say) own += 1;
        run.advance(FRAME);
      }
      const st = firstMoment(doc) as GameState;
      const play = rehearsal(doc, 7, st);
      let hub: Rehearsal | null = null;
      let steps = 0;
      while (!hub) {
        const { say, t } = st;
        hub = play(1);
        if (!say && st.t > t) steps += 1;
      }
      assert.deepEqual([hub.ok, run.stuck, run.st.over?.win, own], [true, null, true, steps]);
      assert.deepEqual(bare(run.st), bare(st));
    });

  test('in the very same steps: finishing an order takes no time, as at the hub — a step more for each, and the enemies stand elsewhere', () => {
    const doc = room([{ on: 'touch lamp', do: [{ win: 'light' }] }], { demo: [...Array(60).fill('wait 0'), 'touch lamp'] });
    const run = new GameRun(doc, 'demo');
    while (!run.st.over) run.advance(FRAME);
    assert.equal(Math.round(run.st.t * 10) / 10, rehearse(doc).secs);
  });

  test('orders that are left after the end do not make it stop', () => {
    const run = new GameRun(room([{ on: 'touch lamp', do: [{ win: 'light' }] }], { demo: ['touch lamp', 'door nowhere'] }), 'demo');
    pass(run, 5);
    assert.equal(run.st.over?.win, true);
    assert.equal(run.stuck, null);
    assert.equal(run.demoOver, true);
  });

  test('one that cannot go on says why and stands still; speech that is still open is read to its end', () => {
    const run = new GameRun(room([{ on: 'enter', do: [{ say: 'hello' }] }], { demo: ['door nowhere'] }), 'demo');
    pass(run, 3);
    assert.equal(run.st.say, null);
    assert.deepEqual(run.stuck, ['noDoor']);
    assert.equal(run.demoOver, true);
    const { x, y } = run.st.hero;
    pass(run, 1);
    assert.deepEqual([run.st.hero.x, run.st.hero.y], [x, y]);
  });

  test('without orders a person plays from the start', () => {
    assert.equal(new GameRun(room([]), 'demo').mode, 'play');
  });

  test('once it is over nothing that was put off comes by itself: a time limit runs on for the person who takes over', () => {
    const doc = room([{ on: 'enter', do: [{ wait: 3, show: 'Until dawn', do: [{ lose: 'The sun is up' }] }] }], { demo: ['wait 1'] });
    const run = new GameRun(doc, 'demo');
    let heard: unknown;
    run.subscribe(() => (heard = [run.demoOver, run.at, run.stuck]));
    pass(run, 10);
    assert.deepEqual([run.demoOver, run.st.over, countdowns(run.st)], [true, null, [{ text: 'Until dawn', secs: 2 }]]);
    assert.deepEqual(heard, [true, 1, null], 'the page has been told');
    const hub = firstMoment(doc) as GameState;
    assert.ok(rehearsal(doc, 7, hub)(1000)?.ok);
    assert.deepEqual(run.st, hub, 'the very moment the hub has seen');
    assert.equal(run.advance(FRAME), false, 'there is nothing new to draw');
    run.press('left');
    pass(run, 3);
    assert.equal(run.st.over?.text, 'The sun is up');
    // the same where an order cannot be carried out: the page hears why
    const lost = new GameRun({ ...doc, demo: ['wait 1', 'door nowhere'] }, 'demo');
    lost.subscribe(() => (heard = [lost.demoOver, lost.at, lost.stuck]));
    pass(lost, 10);
    assert.deepEqual([heard, countdowns(lost.st)[0].secs], [[true, 1, ['noDoor']], 2]);
    // where nothing is put off the scene goes on as it always has
    const old = new GameRun(room([], { demo: ['wait 1'] }), 'demo');
    pass(old, 3);
    assert.ok(old.demoOver && Math.abs(old.st.t - 3) < 0.05, `${old.st.t}`);
  });
});

describe('② pressing', () => {
  test('any key takes the demo over where it stands; the demo always begins at the beginning', () => {
    const run = new GameRun(room([], { demo: ['touch lamp'] }), 'demo');
    pass(run, 0.3);
    const { x } = run.st.hero;
    assert.ok(x > 4.5);
    run.press('left');
    assert.equal(run.mode, 'play');
    pass(run, 0.1);
    assert.ok(run.st.hero.x < x && run.st.hero.x > x - 1);
    run.setMode('demo');
    assert.deepEqual([run.mode, run.at, run.st.hero.x], ['demo', 0, 4.5]);
  });

  test('whoever takes the demo over has a game of their own: nothing comes true by itself any more, and chance begins anew', () => {
    const doc = room([], { demo: ['miss', 'wait 9'], use: [{ id: 'sing', label: 'Sing', do: [{ give: 'sword' }] }] });
    const ways: ((run: GameRun) => void)[] = [(run) => run.press('left'), (run) => run.use('sing'), (run) => run.setMode('play')];
    for (const take of ways) {
      const seeds = [41, 42];
      const run = new GameRun(doc, 'demo', false, () => seeds.shift() ?? 0);
      pass(run, 0.1);
      assert.deepEqual([run.st.demo, run.st.miss, seeds.length], [true, 1, 2]);
      take(run);
      assert.deepEqual([run.mode, run.st.demo, run.st.miss, run.st.seed], ['play', false, 0, 41]);
      take(run);
      run.press('right');
      assert.equal(run.st.seed, 41, 'it is taken over once');
    }
  });

  test('a person begins every game with another seed, the demo always with that of the hub', () => {
    let n = 100;
    const run = new GameRun(NIGHT, 'play', false, () => (n += 1));
    assert.deepEqual([run.st.demo, run.st.seed], [false, 101]);
    run.restart();
    assert.deepEqual([run.st.demo, run.st.seed], [false, 102]);
    for (const again of [() => run.setMode('demo'), () => run.restart()]) {
      again();
      assert.deepEqual(run.st, newGame(NIGHT, 7, true));
    }
    assert.equal(n, 102, 'the demo asks for none');
  });

  test('a seed is a whole number the engine can begin with, and hardly ever the same', () => {
    const all = Array.from({ length: 200 }, newSeed);
    assert.ok(new Set(all).size > 190);
    for (const random of [0, 1 - 2 ** -53]) {
      const m = mock.method(Math, 'random', () => random);
      const seed = newSeed();
      m.mock.restore();
      assert.ok(Number.isInteger(seed) && seed > 0 && seed < 2 ** 32, `${seed}`);
    }
  });

  test('a direction is walked for as long as it is held', () => {
    const run = new GameRun(room([]), 'play');
    run.press('up');
    pass(run, 0.2);
    run.release('up');
    pass(run, 0.05);
    const { y } = run.st.hero;
    assert.ok(y < 3);
    pass(run, 0.5);
    assert.equal(run.st.hero.y, y);
    run.press('down');
    run.releaseAll();
    pass(run, 0.5);
    assert.equal(run.st.hero.y, y, 'a key that was lost with the window');
  });

  test('one press turns one page: the first brings out the letters, the next closes it — holding does no more, and the blade stays down', () => {
    const run = new GameRun(room([{ on: 'enter', do: [{ say: 'the first page of a speech that takes a while' }, { say: 'the second page' }] }]), 'play');
    pass(run, 0.1);
    const first = run.st.say;
    assert.ok(run.spoken > 0 && run.spoken < 10);
    run.press('act');
    pass(run, 0.3);
    assert.equal(run.st.say, first);
    assert.equal(run.spoken, first?.text.length);
    pass(run, 1);
    assert.equal(run.st.say, first, 'held down, it is still the same press');
    run.release('act');
    run.press('act');
    pass(run, 1);
    assert.equal(run.st.say?.text, 'the second page');
    run.release('act');
    pass(run, 1);
    run.press('act');
    pass(run, 0.2);
    assert.equal(run.st.say, null);
    assert.equal(run.st.hero.swing, 0, 'the press that closed the speech does not also strike');
    run.release('act');
    run.press('act');
    pass(run, 0.05);
    assert.ok(run.st.hero.swing > 0);
  });

  test('a press shorter than a picture still counts', () => {
    const run = new GameRun(room([]), 'play');
    run.press('act');
    run.release('act');
    pass(run, 0.02);
    assert.ok(run.st.hero.swing > 0);
  });

  test('with less motion a speech is there at once', () => {
    const run = new GameRun(room([{ on: 'enter', do: [{ say: 'all of it' }] }]), 'play', true);
    assert.equal(run.spoken, 9);
  });
});

describe('③ the clock', () => {
  test('it stands still while something is in front, and does not catch up afterwards', () => {
    const run = new GameRun(room([]), 'play');
    run.paused = true;
    assert.equal(run.advance(1), false);
    assert.equal(run.st.t, 0);
    run.paused = false;
    assert.equal(run.advance(60), true);
    assert.ok(run.st.t < 0.11, `${run.st.t}`);
  });

  test('sixty steps a second, however often it is drawn', () => {
    for (const every of [1 / 30, 1 / 60, 1 / 144]) {
      const run = new GameRun(room([]), 'play');
      for (let s = 0; s < 2 - 1e-9; s += every) run.advance(every);
      assert.ok(Math.abs(run.st.t - 2) < 0.04, `${every}: ${run.st.t}`);
    }
  });

  test('one step for every picture, although pictures do not come exactly on time', () => {
    const run = new GameRun(room([]), 'play');
    const late = [0, 0.4, -0.5, 0.3, 0.6, -0.8, 0.2, -0.3, 0.7, -0.6];
    let empty = 0;
    for (let i = 0; i < 600; i++) if (!run.advance((1000 / 60 + late[i % 10]) / 1000)) empty += 1;
    assert.equal(empty, 0);
    assert.ok(Math.abs(run.st.t - 10) < 0.05, `${run.st.t}`);
  });

  test('starting over gives the first moment again, in the same mode', () => {
    const run = new GameRun(GAMES[0].doc, 'play', false, () => 7);
    const first = JSON.stringify(run.st);
    run.press('right');
    pass(run, 2);
    assert.notEqual(JSON.stringify(run.st), first);
    run.restart();
    assert.equal(JSON.stringify(run.st), first);
    assert.equal(run.mode, 'play');
    pass(run, 0.5);
    assert.equal(run.st.hero.walk, 0, 'nothing is held down any more');
  });

  test('two seconds after the end nothing moves or is drawn any more', () => {
    const run = new GameRun(room([{ on: 'enter', do: [{ win: 'done' }] }]), 'play');
    pass(run, 1);
    assert.equal(run.advance(FRAME), true);
    pass(run, 2);
    assert.equal(run.advance(FRAME), false);
  });

  test('the page is told what its panel shows, not sixty times a second', () => {
    const run = new GameRun(room([{ on: 'touch lamp', do: [{ give: 'sword' }] }]), 'play');
    let told = 0;
    const off = run.subscribe(() => told++);
    pass(run, 2);
    const still = told;
    assert.ok(still <= 1, `${still}`);
    run.press('right');
    pass(run, 1);
    assert.equal(told, still + 1);
    off();
    run.restart();
    assert.equal(told, still + 1);
  });

  test('seconds that are left are told once a second: those of a clock and those of a button that rests', () => {
    const run = new GameRun(room([{ on: 'enter', do: [{ wait: 60, show: 'Until dawn', do: [] }] }], { use: [{ id: 'bell', label: 'Ring', every: 20, do: [{ speed: 5 }] }] }), 'play');
    pass(run, 0.5);
    let told = 0;
    run.subscribe(() => told++);
    pass(run, 5);
    assert.equal(told, 5);
    run.use('bell');
    pass(run, 5);
    assert.ok(told >= 15 && told <= 17, `${told}`);
  });
});

describe('④ keys and fingers', () => {
  /** An element that stands in the ones named */
  const inside = (...within: string[]) => ({ closest: (sel: string) => (sel.split(', ').some((s) => within.includes(s)) ? {} : null) }) as unknown as Element;
  const press = (key: string, o: Partial<KeyboardEvent> = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...o });

  test('arrows, space and Enter — while nothing else on the page wants them', () => {
    assert.deepEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter', 'a', 'toString'].map((key) => keyOf({ key })), ['up', 'down', 'left', 'right', 'act', 'act', null, null]);
    const stage = inside();
    assert.equal(gameKey(press('ArrowUp'), stage, stage), 'up');
    assert.equal(gameKey(press(' '), null, stage), 'act');
    assert.equal(gameKey(press(' '), inside(), stage), 'act');
    for (const at of ['button', 'a', 'input', 'select', 'textarea', '[role="dialog"]', '[data-app]']) assert.equal(gameKey(press(' '), inside(at), stage), null, at);
    for (const o of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) assert.equal(gameKey(press('ArrowUp', o), stage, stage), null);
  });

  test('1 · 2 · 3 as many as there are things to use: by the digit or by the place of its key, unless the number block is switched to arrows', () => {
    const stage = inside();
    const digit = (key: string, code: string, uses = 2) => gameKey(press(key, { code }), stage, stage, uses);
    assert.deepEqual([digit('1', 'Digit1'), digit('2', 'Digit2'), digit('3', 'Digit3'), digit('3', 'Digit3', 3), digit('0', 'Digit0', 3)], [0, 1, null, 2, null]);
    assert.equal(gameKey(press('1', { code: 'Digit1' }), stage, stage), null, 'nothing to use: the key stays with the page');
    assert.deepEqual([digit('&', 'Digit1'), digit('Process', 'Digit2'), digit('2', 'Numpad2'), digit('Process', 'Numpad1')], [0, 1, 1, 0]);
    assert.deepEqual([digit('End', 'Numpad1'), digit('ArrowDown', 'Numpad2'), digit('PageDown', 'Numpad3', 3)], [null, 'down', null]);
    for (const at of ['input', 'select', 'textarea', 'button', '[role="dialog"]']) assert.equal(gameKey(press('1', { code: 'Digit1' }), inside(at), stage, 3), null, at);
    assert.equal(gameKey(press('1', { code: 'Digit1', ctrlKey: true }), stage, stage, 3), null);
  });

  test('a button of the game that has the focus keeps what presses it; the arrows and digits stay with the game', () => {
    const own = inside('button', '[data-use]');
    assert.deepEqual([' ', 'Enter', 'ArrowUp', '1'].map((key) => gameKey(press(key), own, inside(), 3)), [null, null, 'up', 0]);
  });

  test('a finger points to the nearer axis, and to nothing in the very middle', () => {
    assert.deepEqual(
      [pointsTo(30, 5, 10), pointsTo(-30, 5, 10), pointsTo(5, -30, 10), pointsTo(5, 30, 10), pointsTo(6, -6, 10)],
      ['right', 'left', 'up', 'down', null],
    );
  });
});

describe('⑤ what can be used', () => {
  const doc = room([{ on: 'touch lamp', once: false, do: [{ say: 'a lamp' }] }], {
    names: { tea: 'Tea', dust: 'Stardust', sword: 'Sword' },
    has: { sword: true, tea: 3, dust: 250_000 },
    demo: ['wait 9'],
    use: [
      { id: 'tea', label: 'Drink tea', needs: { tea: 1 }, do: [{ heal: 1 }] },
      { id: 'bell', label: 'Ring', needs: { sword: true }, every: 2, do: [{ strike: 1 }] },
      { id: 'dust', label: 'Throw dust', needs: { dust: 1_000_000 }, do: [{ heal: 1 }] },
    ],
  });
  const used = (run: GameRun) => ({ ...run.st.used });

  test('one press is one use, and of two presses within one picture both count', () => {
    const run = new GameRun(doc, 'play');
    run.use('tea');
    pass(run, 1);
    assert.deepEqual([used(run), run.st.has.tea], [{ tea: 1 }, 2]);
    run.use('tea');
    run.use('bell');
    pass(run, 0.1);
    assert.deepEqual(used(run), { tea: 2, bell: 1 });
  });

  test('what cannot be used is not used later either: somebody speaks, the scene changes, it rests, something is missing, a window is in front', () => {
    const run = new GameRun(doc, 'play', true);
    run.press('right');
    while (!run.st.say) run.advance(FRAME);
    run.release('right');
    run.use('tea');
    pass(run, 0.5);
    run.press('act');
    pass(run, 0.5);
    run.release('act');
    assert.deepEqual([run.st.say, used(run)], [null, {}]);
    run.st.move = { to: 'room', at: [4, 3], t: 0, secs: 0.45, how: 'fade' };
    run.use('tea');
    pass(run, 1);
    assert.deepEqual([run.st.move, used(run)], [null, {}]);
    run.use('bell');
    pass(run, 0.5);
    run.use('bell');
    run.use('dust');
    run.use('nothing');
    pass(run, 3);
    run.pause(true);
    run.use('tea');
    run.pause(false);
    pass(run, 0.1);
    assert.deepEqual(used(run), { bell: 1 });
  });

  test('a press on what cannot be used leaves the demo alone', () => {
    const run = new GameRun(doc, 'demo');
    pass(run, 0.1);
    run.use('dust');
    assert.deepEqual([run.mode, run.st.demo], ['demo', true]);
    run.use('tea');
    pass(run, 0.1);
    assert.deepEqual([run.mode, used(run)], ['play', { tea: 1 }]);
  });

  test('its button: how often there is enough of everything, whole seconds, and faint while it cannot be used — but not because the scene changes', () => {
    const st = newGame({ ...doc, has: { gold: 7, stone: 9, bell: false } });
    const [u] = usesOf({ ...doc, use: [{ id: 'forge', label: 'Forge', needs: { gold: 3, stone: 1 }, do: [] }] }, st);
    assert.deepEqual([u.times, u.ready, u.faint], [2, true, false]);
    const now = (over: Partial<GameState>) => usesOf(doc, { ...newGame(doc), ...over }).map((x) => [x.times, x.rest, x.ready, x.faint]);
    assert.deepEqual(now({}), [[3, 0, true, false], [null, 0, true, false], [0, 0, false, true]]);
    assert.deepEqual(now({ rest: { bell: 1.2 } })[1], [null, 2, false, true]);
    assert.deepEqual(now({ say: { text: 'a', t: 0 } })[0], [3, 0, false, true]);
    assert.deepEqual(now({ over: { win: true, text: 'a', t: 0 } })[0], [3, 0, false, true]);
    assert.deepEqual(now({ move: { to: 'room', at: [4, 3], t: 0, secs: 0.45, how: 'fade' } })[0], [3, 0, false, false]);
    // a moment that was captured before there was anything to use
    const before = newGame(doc);
    for (const k of ['used', 'rest', 'waits'] as const) delete before[k];
    assert.equal(usesOf(doc, before)[1].ready, true);
  });

  test('the words on it: how often, how long, what is missing — short where there is little room, all of it for whoever does not see it', async () => {
    const of = (over: Partial<GameState>, more: Partial<GameDoc> = {}) => {
      const d = { ...doc, ...more };
      return usesOf(d, { ...newGame(d), ...over }).map((u) => wordsOf(d, u));
    };
    assert.deepEqual(of({}), [
      { times: '×3', note: '', brief: '×3', all: 'Drink tea, 3번 쓸 수 있음' },
      { times: '', note: '', brief: '', all: 'Ring' },
      { times: '×0', note: 'Stardust ×100만 필요', brief: 'Stardust ×100만 필요', all: 'Throw dust, Stardust ×100만 필요' },
    ]);
    const [exact] = of({}, { use: [{ id: 'x', label: 'X', needs: { dust: 1_234_567, tea: 9 }, do: [] }] });
    assert.equal(exact.note, 'Stardust ×1,234,567 · Tea ×9 필요', 'as much as it takes, and not a little less');
    const has = { sword: false, tea: 1, dust: 0 };
    assert.deepEqual(of({ has, rest: { tea: 0.4, bell: 1.5 } }).slice(0, 2), [
      { times: '×1', note: '1초 뒤에 다시', brief: '×1 · 1초', all: 'Drink tea, 1번 쓸 수 있음, 1초 뒤에 다시' },
      { times: '', note: '2초 뒤에 다시 · Sword 필요', brief: '2초', all: 'Ring, 2초 뒤에 다시, Sword 필요' },
    ]);
    await setLang('en');
    try {
      assert.deepEqual(of({ has: { ...has, tea: 1 }, rest: { bell: 1.5 } }), [
        { times: '×1', note: '', brief: '×1', all: 'Drink tea, can be used 1 time' },
        { times: '', note: 'again in 2 s · needs Sword', brief: '2 s', all: 'Ring, again in 2 s, needs Sword' },
        { times: '×0', note: 'needs Stardust ×1M', brief: 'needs Stardust ×1M', all: 'Throw dust, needs Stardust ×1M' },
      ]);
      // `false`: it works only without that
      const [u] = of({}, { use: [{ id: 'sneak', label: 'Sneak', needs: { sword: false, tea: 9, dust: 1 }, do: [] }] });
      assert.equal(u.note, 'needs Tea ×9 · only without Sword');
    } finally {
      await setLang('ko');
    }
  });

  test('a large count in a few letters, in the units of the language, and never more than there is', async () => {
    const said = (n: number) => t().scenarios.play.times(n).slice(1);
    const many = [0, 9_999, 10_000, 19_999, 200_000, 999_999, 1_000_000, 99_999_999, 129_999_999, 1_000_000_000];
    assert.deepEqual(many.map(said), ['0', '9999', '1만', '1.9만', '20만', '99.9만', '100만', '9999만', '1.2억', '10억']);
    await setLang('en');
    try {
      assert.deepEqual(many.map(said), ['0', '9999', '10K', '19.9K', '200K', '999K', '1M', '99.9M', '129M', '1B']);
      assert.equal(said(1_299_999), '1.2M');
    } finally {
      await setLang('ko');
    }
  });
});
