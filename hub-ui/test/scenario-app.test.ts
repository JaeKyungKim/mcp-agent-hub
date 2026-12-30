// Playing and laying out an app on the Scenarios tab (../src/components/scenarios/appRun.ts · appStyle.ts · appGlide.ts): the demo a person watches is
// the one the hub played, also in its time; a press takes it over, and then the time is the real one; the few words an agent lays a screen out with
// come out as meant — on a phone too — and what stands on a picture stays at its place; nothing of the tab turns what an agent wrote into HTML.
// Pure (mutations scenario-app). The drawing itself: scenario-app-view.test.tsx.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { glide, seenAt } from '../src/components/scenarios/appGlide';
import { AppRun, type Clock } from '../src/components/scenarios/appRun';
import { APP_CSS, fullSize, holdsControls, layOut, pictureOf, pinned, sizeOf, spotOf, stacks, TOKENS, tone, type Size } from '../src/components/scenarios/appStyle';
import { APP_SECS, appStatus, firstMoment, newApp, ORDER_SECS, rehearsal, rehearse, see, type AppDoc, type AppState, type Part, type Seen, type Spot } from '../src/components/scenarios/engine';
import { newSeed } from '../src/components/scenarios/run';
import { hasInput, partsOf } from '../src/components/scenarios/scenarioView';
import { TONES } from '../../src/scenarios/engine/types';
import { APPS, BOATS, screenWith } from './scenario-kit';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** The moment the hub ended with when it played the demo at saving */
function hubEnd(doc: AppDoc): AppState {
  const st = firstMoment(doc) as AppState;
  const play = rehearsal(doc, undefined, st);
  while (!play(1000));
  return st;
}

const counter = (demo: string[]): AppDoc =>
  screenWith([{ text: '{n}' }, { id: 'more', button: 'More', tap: [{ add: { n: 1 } }] }, { id: 'why', input: 'Why', value: '{why}' }], { data: { n: 0, why: '' }, demo });

describe('an app being played', () => {
  test('every demo comes to its end as it did at the hub: the same moment, to the letter', () => {
    assert.ok(APPS.length >= 6);
    for (const { name, doc } of [...APPS, { name: 'lake-boats', doc: BOATS }]) {
      const run = new AppRun(doc, 'demo');
      while (!run.demoOver) run.next();
      const hub = rehearse(doc);
      assert.ok(hub.ok, name);
      assert.equal(run.stuck, null, name);
      assert.equal(run.at, doc.demo!.length, name);
      assert.deepEqual({ seen: run.st.seen, taps: run.st.taps, log: run.st.log }, { seen: hub.seen, taps: hub.taps, log: hub.log }, name);
      assert.deepEqual(run.st, hubEnd(doc), name);
    }
  });

  test('an order that cannot be carried out stops the demo there, for the reason the hub gives', () => {
    for (const demo of [['tap more', 'tap gone', 'tap more'], ['tap more', 'press more'], ['type more x'], ['tap more', `wait ${ORDER_SECS + 1}`, 'tap more']]) {
      const doc = counter(demo);
      const run = new AppRun(doc, 'demo');
      for (let i = 0; i < 5; i++) run.next();
      const hub = rehearse(doc);
      assert.ok(!hub.ok);
      assert.deepEqual([run.stuck, run.at + 1, run.demoOver, run.aim], [hub.why, hub.at, true, null]);
    }
  });

  test('what the demo is about to press is known before it does, and where on a picture', () => {
    const run = new AppRun(counter(['tap more', 'type why late', 'tap more 40 60.5', 'wait 1']), 'demo');
    assert.deepEqual([run.aim, run.aimAt, run.st.data.n], ['more', null, 0]);
    run.next();
    assert.deepEqual([run.aim, run.aimAt, run.st.data.n], ['why', null, 1]);
    run.next();
    assert.deepEqual([run.aim, run.aimAt, run.st.data.why], ['more', [40, 60.5], 'late']);
    run.next();
    assert.deepEqual([run.aim, run.aimAt, run.demoOver], [null, null, false], 'a wait presses nothing');
    run.next();
    assert.deepEqual([run.aim, run.aimAt, run.demoOver], [null, null, true]);
    assert.equal(new AppRun(counter(['tap more 1 2']), 'play').aimAt, null, 'a person presses where they like');
    assert.deepEqual(new AppRun(counter(['tap more 300 -4']), 'demo').aimAt, [100, 0], 'outside means the edge, as it does for the engine');
  });

  test('a person who presses or types goes on from where the demo stands; the demo itself always starts over', () => {
    for (const hand of [(r: AppRun) => r.tap('more'), (r: AppRun) => r.type('why', 'mine')]) {
      const run = new AppRun(counter(['tap more', 'tap more', 'tap more']), 'demo');
      run.next();
      hand(run);
      const kept = JSON.stringify(run.st);
      run.next();
      assert.deepEqual([run.mode, run.aim, JSON.stringify(run.st)], ['play', null, kept]);
      run.setMode('demo');
      assert.deepEqual([run.at, run.st], [0, firstMoment(run.doc)]);
    }
  });

  test('it stands still while a window of the page is in front, and starts over in the same mode', () => {
    const run = new AppRun(counter(['tap more', 'tap more']), 'demo');
    const before = run.count();
    run.pause(true);
    run.pause(true);
    run.next();
    assert.deepEqual([run.st.data.n, run.count() - before], [0, 1]);
    run.pause(false);
    run.next();
    assert.equal(run.st.data.n, 1);
    run.setMode('play');
    run.restart();
    assert.deepEqual([run.mode, run.st.data.n], ['play', 0]);
  });

  test('without a demo a person begins', () => {
    assert.equal(new AppRun(counter([]), 'demo').mode, 'play');
  });

  test('an input is found wherever it stands: in a window, at the bottom, in a list', () => {
    const input: Part = { id: 'a', input: 'A', value: '{a}' };
    const at = (more: Partial<AppDoc['screens'][number]>): AppDoc => ({ kind: 'app', title: 't', start: 's', screens: [{ id: 's', body: { text: 'x' }, ...more }] });
    assert.equal(hasInput(at({})), false);
    for (const more of [{ body: { row: [{ col: [input] }] } }, { foot: { row: [input] } }, { over: [{ col: [{ text: 'y' }] }, { col: [input] }] }, { body: { col: [{ each: 'l', show: { col: [input] } }] } }]) assert.equal(hasInput(at(more)), true, JSON.stringify(more));
    assert.equal(partsOf(at({ foot: { row: [input] } })).length, 3);
  });
});

/** A clock that somebody winds. `late` = how much later than it was asked for a call comes, as in a browser that is busy. */
function handClock(late = 0) {
  let now = 1000.25; // no round number, but one a computer can write down
  let calls: { at: number; call: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    after: (ms, call) => {
      const one = { at: now + ms + late, call };
      calls.push(one);
      return () => {
        calls = calls.filter((c) => c !== one);
      };
    },
  };
  return {
    clock,
    timers: () => calls.length,
    /** Lets so many milliseconds go by, and calls what comes on the way */
    go(ms: number) {
      const end = now + ms;
      for (let next = calls.filter((c) => c.at <= end).sort((x, y) => x.at - y.at)[0]; next; next = calls.filter((c) => c.at <= end).sort((x, y) => x.at - y.at)[0]) {
        calls = calls.filter((c) => c !== next);
        now = Math.max(now, next.at);
        next.call();
      }
      now = end;
    },
  };
}

/** Presses that put something off, a list that says what has happened, and one thing left to chance */
const later = (demo: string[] = []): AppDoc =>
  screenWith(
    [
      { id: 'slow', button: 'slow', tap: [{ add: { said: { what: 'pressed' } } }, { wait: 3, do: [{ add: { said: { what: 'three' } } }] }] },
      { id: 'quick', button: 'quick', tap: [{ wait: 1, do: [{ add: { said: { what: 'one' } } }] }] },
      { id: 'luck', button: 'luck', tap: [{ chance: 0.5, do: [{ add: { said: { what: 'hit' } } }], else: [{ add: { said: { what: 'missed' } } }] }] },
      { id: 'why', input: 'Why', value: '{why}' },
    ],
    { data: { said: [], why: '' }, demo },
  );
const said = (run: AppRun): string => (run.st.data.said as { what: string }[]).map((x) => x.what).join(' ');
/** An app that a person can see, with a clock in the hand */
const seenRun = (demo: string[] | undefined, mode: 'demo' | 'play', late = 0) => {
  const hand = handClock(late);
  const run = new AppRun(later(demo), mode, { clock: hand.clock, seed: () => 99 });
  run.watch(true);
  return { run, ...hand };
};
const REST = APP_SECS * 1000;

describe('the time of an app', () => {
  test('for a person it is the real one: what was put off happens when it is due, and one timer waits for the next thing', () => {
    const { run, go, timers } = seenRun([], 'play');
    assert.equal(timers(), 0, 'nothing waits, nobody has to look');
    go(5000);
    run.tap('slow');
    run.tap('quick');
    assert.equal(timers(), 1);
    const before = run.count();
    go(998);
    assert.deepEqual([said(run), run.count()], ['pressed', before], 'nothing has happened: nothing is drawn');
    go(3);
    assert.deepEqual([said(run), run.count(), timers()], ['pressed one', before + 1, 1]);
    go(1996);
    assert.equal(said(run), 'pressed one');
    go(3);
    assert.deepEqual([said(run), timers()], ['pressed one three', 0]);
    // a timer that comes a moment too early: nothing is due yet, and the rest of it is waited for
    const early = seenRun([], 'play', -0.5);
    early.run.tap('quick');
    const drawn = early.run.count();
    early.go(999.75);
    assert.deepEqual([said(early.run), early.run.count(), early.timers()], ['', drawn, 1]);
    early.go(1);
    assert.deepEqual([said(early.run), early.run.count()], ['one', drawn + 1]);
  });

  test('what has gone by until a press or a letter goes by before it', () => {
    const { run, go } = seenRun([], 'play');
    run.tap('quick');
    go(700);
    run.tap('slow');
    assert.deepEqual(run.st.waits!.map((w) => w.left), [0.3, 3], 'the first has less left, the second all of it');
    go(150.5);
    run.type('why', 'a');
    go(0.5);
    run.type('why', 'ab');
    assert.deepEqual(run.st.waits!.map((w) => w.left), [0.149, 2.849], 'nothing gets lost of what is less than a thousandth');
    // the timer is late: what was due happens before what is pressed now
    const busy = seenRun([], 'play', 400);
    busy.run.tap('quick');
    busy.go(1200);
    assert.equal(said(busy.run), '');
    busy.run.tap('slow');
    assert.deepEqual([said(busy.run), busy.run.st.waits!.map((w) => w.left)], ['one pressed', [3]]);
  });

  test('in a demo it goes by with "wait" only, and that takes as long as it says; what is due in between happens then', () => {
    const { run, go } = seenRun(['tap slow', 'tap quick', 'wait 3', 'wait 1'], 'demo');
    go(REST - 1);
    assert.deepEqual([run.at, said(run)], [0, '']);
    go(2);
    assert.deepEqual([run.at, said(run)], [1, 'pressed']);
    go(REST);
    assert.deepEqual([run.at, run.st.waits!.map((w) => w.left)], [2, [3, 1]], 'it rests in front of a press, and the app does not hear of that');
    go(990);
    assert.equal(said(run), 'pressed');
    go(15);
    assert.deepEqual([run.at, said(run)], [2, 'pressed one']);
    go(1980);
    assert.deepEqual([run.at, said(run)], [2, 'pressed one']);
    go(20);
    assert.deepEqual([run.at, said(run), run.demoOver], [3, 'pressed one three', false]);
    go(1005);
    assert.deepEqual([run.at, run.demoOver], [4, true]);
    assert.deepEqual(run.st, hubEnd(run.doc));
  });

  test('however late a timer comes and however often somebody looks away, the demo ends with the moment of the hub', () => {
    const docs = [BOATS, later(['tap slow', 'wait 1.25', 'tap quick', 'miss', 'tap luck', 'wait 0.333', 'wait 0', 'tap luck', 'wait 2.7'])];
    for (const doc of docs)
      for (const late of [-0.4, 0, 0.4, 7, 130, 2500]) {
        const { clock, go } = handClock(late);
        const run = new AppRun(doc, 'demo', { clock });
        for (let i = 0; !run.demoOver; i++) {
          assert.ok(i < 5000, 'it comes to its end');
          run.watch(i % 7 !== 3);
          run.pause(i % 11 === 5);
          go(37.7 * (i % 13));
        }
        assert.deepEqual([run.stuck, run.st], [null, hubEnd(doc)], `late by ${late}`);
      }
  });

  test('a miss takes no time: the order behind it is the one that is about to be carried out', () => {
    const { run, go } = seenRun(['miss', 'tap luck', 'miss', 'miss', 'wait 1', 'tap luck', 'miss'], 'demo');
    assert.deepEqual([run.at, run.aim], [1, 'luck']);
    go(REST + 1);
    assert.deepEqual([said(run), run.at, run.aim], ['missed', 4, null]);
    go(1000);
    assert.deepEqual([run.at, run.aim], [5, 'luck']);
    go(REST + 1);
    assert.deepEqual([said(run), run.at, run.demoOver], ['missed missed', 7, true]);
    assert.deepEqual(run.st, hubEnd(run.doc));
  });

  test('it stands still behind a window of the page and where nobody can see it, and goes on with what was left', () => {
    for (const away of [(r: AppRun, on: boolean) => r.pause(on), (r: AppRun, on: boolean) => r.watch(!on)]) {
      const { run, go, timers } = seenRun([], 'play');
      run.tap('slow');
      go(1234);
      away(run, true);
      assert.deepEqual([run.st.waits![0].left, timers()], [1.766, 0], 'what has gone by until then has gone by — a capture of this moment is right');
      go(60_000);
      assert.equal(run.st.waits![0].left, 1.766);
      away(run, false);
      go(1760);
      assert.equal(said(run), 'pressed');
      go(10);
      assert.equal(said(run), 'pressed three');
    }
    // the same in the middle of a wait of the demo: only the rest of it is left
    const { run, go } = seenRun(['tap slow', 'wait 3', 'tap luck'], 'demo');
    go(REST + 1000);
    run.pause(true);
    go(60_000);
    run.pause(false);
    go(1990);
    assert.deepEqual([run.at, said(run)], [1, 'pressed']);
    go(12);
    assert.deepEqual([run.at, said(run), run.aim], [2, 'pressed three', 'luck']);
    // and in front of a press one sees once more what is about to be pressed
    go(REST - 10);
    run.watch(false);
    run.watch(true);
    go(REST - 10);
    assert.equal(run.aim, 'luck');
    go(20);
    assert.equal(run.demoOver, true);
  });

  test('after the demo it stands still, until a person takes it over', () => {
    const { run, go, timers } = seenRun(['tap quick'], 'demo');
    go(REST + 1);
    assert.deepEqual([run.demoOver, timers()], [true, 0]);
    go(10_000);
    assert.deepEqual([said(run), run.st.waits![0].left], ['', 1]);
    run.setMode('play');
    go(990);
    assert.equal(said(run), '');
    go(15);
    assert.equal(said(run), 'one');
  });

  test('whoever takes a demo over in the middle of a wait has the time until then behind them, and the rest goes by in earnest', () => {
    for (const hand of [(r: AppRun) => r.type('why', 'x'), (r: AppRun) => r.setMode('play')]) {
      const { run, go } = seenRun(['tap slow', 'wait 3', 'tap luck'], 'demo');
      go(REST + 1000);
      hand(run);
      assert.deepEqual([run.mode, run.st.waits![0].left], ['play', 2]);
      go(1990);
      assert.equal(said(run), 'pressed');
      go(15);
      assert.deepEqual([said(run), run.at], ['pressed three', 1], 'and no order comes any more');
      go(20_000);
      assert.equal(said(run), 'pressed three');
    }
  });

  test('a demo leaves nothing to chance and begins as at the hub, every time; a person has luck of their own from the first press on', () => {
    let n = 100;
    const run = new AppRun(later(['miss', 'miss', 'tap luck']), 'demo', { seed: () => ++n });
    assert.deepEqual([run.st.demo, run.st.seed, run.st.miss], [true, (firstMoment(run.doc) as AppState).seed, 2]);
    run.tap('luck');
    assert.deepEqual([run.st.demo, run.st.miss], [false, 0]);
    assert.notEqual(run.st.seed, 7);
    for (let i = 0; i < 40; i++) run.tap('luck');
    assert.ok(said(run).includes('hit') && said(run).includes('missed'), said(run));
    const before = n;
    run.tap('luck');
    run.setMode('play');
    assert.equal(n, before, 'only once');
    run.restart();
    assert.deepEqual([run.mode, run.st.demo, run.st.seed, n], ['play', false, before + 1, before + 1]);
    run.setMode('demo');
    assert.deepEqual([run.st.demo, run.st.seed, run.st.miss, n], [true, 7, 2, before + 1]);
    assert.deepEqual([new AppRun(later(), 'play', { seed: () => 5 }).st.seed, new AppRun(later(), 'demo', { seed: () => 5 }).st.demo], [5, false], 'and where there is no demo');
    const seeds = Array.from({ length: 200 }, newSeed);
    assert.ok(seeds.every((s) => Number.isInteger(s) && s > 0 && s < 2 ** 31) && new Set(seeds).size > 190);
  });

  test('a moment from before there was any time in it is still understood', () => {
    const old: AppState = { screen: 'home', seen: ['home'], data: { said: [], why: 'x' }, toast: null, taps: 1, log: [] };
    assert.equal(see(later(), old).body!.kids.length, 4);
    assert.deepEqual(appStatus(later(), old).map((l) => l.key), ['said', 'why']);
  });
});

/** A part as it would stand on a screen of its own */
const seen = (p: Part): Seen => see(screenWith([p]), newApp(screenWith([p]))).body!.kids[0];
const desk = (p: Part, inCol = false) => layOut(seen(p), false, inCol);
const phone = (p: Part, inCol = false) => layOut(seen(p), true, inCol);
const a: Part = { text: 'a' };

describe('from the words of an agent to a layout', () => {
  test('a row stands side by side, a column under each other, with the room asked for', () => {
    const row = desk({ row: [a, a], gap: 12, pad: [4, 30], align: 'middle' });
    assert.deepEqual([row.display, row.flexDirection, row.gap, row.padding, row.alignItems], ['flex', 'row', 12, '4px 30px', 'center']);
    assert.deepEqual(['fill', undefined].map((align) => desk({ row: [a], align: align as 'fill' }).alignItems), ['stretch', 'flex-start']);
    const col = desk({ col: [a, a], pad: 40, fill: 'surface', line: true, round: 8 });
    assert.deepEqual([col.flexDirection, col.gap, col.padding, col.background, col.border, col.borderRadius], ['column', 0, 40, tone('surface'), `1px solid ${tone('line')}`, 8]);
    assert.equal(desk({ col: [a], line: 'accent' }).border, `1px solid ${tone('accent')}`);
  });

  test('on a phone a row that holds wide columns turns into a column, any other row wraps', () => {
    const wide: Part = { row: [{ col: [a], w: 260 }, { col: [a], grow: 1 }] };
    const filled: Part = { row: [{ col: [a], w: 100 }, a], align: 'fill' };
    const small: Part = { row: [{ col: [a], w: 180 }, a] };
    assert.deepEqual([wide, filled, small].map((p) => stacks(seen(p), true)), [true, true, false]);
    assert.deepEqual([wide, filled, small].map((p) => stacks(seen(p), false)), [false, false, false]);
    assert.equal(phone(wide).flexDirection, 'column');
    assert.deepEqual([phone(small).flexDirection, phone(small).flexWrap, desk(small).flexWrap], ['row', 'wrap', undefined]);
  });

  test('a wide part takes the whole width of a phone, a narrow one keeps its own; there is never more than 24 of room', () => {
    assert.deepEqual([phone({ col: [a], w: 181 }).width, phone({ col: [a], w: 181 }).alignSelf], ['auto', 'stretch']);
    assert.deepEqual([phone({ col: [a], w: 180 }).width, desk({ col: [a], w: 260 }).width], [180, 260]);
    assert.deepEqual([phone({ col: [a], gap: 40, pad: [10, 48] }).gap, phone({ col: [a], gap: 40, pad: [10, 48] }).padding, phone({ col: [a], pad: 60 }).padding], [24, '10px 24px', 24]);
  });

  test('a box, a button and a tag grow with their words; a picture and a meter keep the height they were given', () => {
    for (const p of [{ col: [a] }, { button: 'b', id: 'b', tap: [] }, { tag: 't' }] as Part[]) assert.deepEqual([desk({ ...p, h: 50 }).minHeight, desk({ ...p, h: 50 }).height], [50, undefined]);
    for (const p of [{ image: 'i' }, { meter: [['n', 'good']] }] as Part[]) assert.deepEqual([desk({ ...p, h: 50 }).minHeight, desk({ ...p, h: 50 }).height], [undefined, 50]);
  });

  test('a picture that has less room than it was given gets smaller, not narrower', () => {
    for (const css of [desk({ image: 'i', w: 640, h: 320 }), phone({ image: 'i', w: 640, h: 320 })]) assert.deepEqual([css.aspectRatio, css.height, css.maxWidth], ['640 / 320', 'auto', '100%']);
    assert.deepEqual([desk({ image: 'i', w: 640 }).width, desk({ image: 'i', w: 640 }).height], [640, undefined], 'its own proportion');
    assert.equal(desk({ image: 'i' }, true).alignSelf, 'flex-start', 'a small one is not blown up to the width of its column');
  });

  test('the only address an app can have is that of a picture in the hub', () => {
    const ID = 'img_0123456789abcdef01234567';
    assert.equal(pictureOf(ID), `/api/images/${ID}`);
    for (const name of [undefined, '', 'The new logo', 'https://a.example/x.png', '//a.example/x.png', 'data:image/png;base64,AA', '../auth/me', `${ID}/../../auth/me`, `x${ID}`, ` ${ID}`, `${ID}\n`, ID.toUpperCase(), 'img_0123']) assert.equal(pictureOf(name), null, name);
  });

  test('a picture has its place before it has come: what the agent left open is taken from how large it was uploaded', () => {
    const [id, big]: [string, Size] = ['img_0123456789abcdef01234567', [1200, 800]];
    const css = (p: Part, narrow = false, inCol = true) => {
      const c = layOut(seen({ image: id, ...p }), narrow, inCol, big);
      return [c.width, c.height, c.aspectRatio];
    };
    assert.deepEqual(css({ w: 300 }), [300, 'auto', 'auto 1200 / 800'], 'its own proportion');
    assert.deepEqual(css({}), [1200, 'auto', 'auto 1200 / 800'], 'its own size');
    assert.deepEqual(css({ h: 200 }), [undefined, 200, 'auto 1200 / 800']);
    assert.deepEqual(css({ h: 200 }, true), [300, 'auto', 'auto 1200 / 800'], 'on a phone it gets smaller, not narrower');
    assert.deepEqual(css({ w: 300, h: 100 }), [300, 'auto', '300 / 100'], 'what the agent wrote stays');
    assert.deepEqual(css({ pad: [4, 10], line: true }), [1222, 'auto', 'auto 1200 / 800'], 'the frame is around it');
    // where the room decides, the room decides
    assert.deepEqual(css({ grow: 1 }), [undefined, 'auto', 'auto 1200 / 800']);
    assert.deepEqual(css({ grow: 1, h: 90 }), [undefined, 90, undefined]);
    assert.deepEqual([css({ stretch: true }), css({ stretch: true }, false, false)], [[undefined, 'auto', 'auto 1200 / 800'], [1200, 'auto', 'auto 1200 / 800']]);
    assert.deepEqual(layOut(seen({ image: 'to come', w: 300 }), false, true, undefined).aspectRatio, undefined);
  });

  test('the one that has been chosen has an edge of its own, and nothing moves', () => {
    const p: Part = { id: 'a', button: 'a', tap: [], picked: { on: true } };
    const at = (part: Part, on: boolean) => {
      const doc = screenWith([part], { data: { on } });
      return layOut(see(doc, newApp(doc)).body!.kids[0], false, false);
    };
    for (const part of [p, { ...p, button: undefined, tag: 'a' }, { ...p, button: undefined, row: [a], line: true as const, pad: 10 }, { ...p, button: undefined, text: 'a' }, { ...p, button: undefined, image: 'a' }] as Part[]) {
      const { boxShadow, ...rest } = at(part, true);
      assert.match(String(boxShadow), new RegExp(`0 0 0 2px ${tone('accent').replace(/[()]/g, '\\$&')}`));
      assert.deepEqual(at(part, false), rest);
    }
    // words, an icon and a picture have no edge that something could be inside of
    assert.deepEqual([p, { ...p, button: undefined, text: 'a' }].map((x) => String(at(x as Part, true).boxShadow).startsWith('inset')), [true, false]);
    // and not by its edge alone
    assert.match(APP_CSS, /\.button\.picked[^{]*\{ border-color: [^;]+; background: /);
  });

  test('in a column a button is as wide as its words, unless it was told to grow or how wide to be', () => {
    const b: Part = { id: 'b', button: 'b', tap: [] };
    assert.equal(desk(b, true).alignSelf, 'flex-start');
    assert.equal(desk(b).alignSelf, undefined);
    assert.equal(desk({ ...b, w: 200 }, true).alignSelf, undefined);
    assert.equal(desk({ ...b, grow: 1 }, true).alignSelf, undefined);
    assert.equal(desk({ ...b, stretch: true }, true).alignSelf, 'stretch');
  });

  test('parts that grow share what is left; on a phone a box that grows is never less than what is in it', () => {
    assert.deepEqual([desk({ col: [a], grow: 2 }).flex, desk({ col: [a], grow: 2 }).minWidth], ['2 1 0', 0]);
    assert.equal(phone({ col: [a], grow: 2 }).flex, '1 1 auto');
    assert.equal(phone({ text: 'a', grow: 1 }).flex, '1 1 0');
    assert.equal(desk({ col: [a] }).flexShrink, 0, 'a box keeps its size on a desk');
    assert.equal(desk(a).flexShrink, undefined, 'a text wraps');
  });

  test('a gap by itself is an empty space, sizes have names or are a number', () => {
    assert.deepEqual([desk({ gap: 30 }).width, desk({ gap: 30 }).height, phone({ gap: 30 }).height], [30, 30, 24]);
    assert.deepEqual([{ text: 'a' }, { text: 'a', size: 's' }, { text: 'a', size: 'xl' }, { text: 'a', size: 40 }].map((p) => sizeOf(p as Part)), [15, 13, 26, 40]);
  });

  test('on a picture a pin stands with its middle at its place; an empty space and a picture shrink along with the picture, words do not', () => {
    const pin = (p: Part): Seen => see(screenWith([{ image: 'map', w: 640, pins: [p] }]), newApp(screenWith([]))).body!.kids[0].kids[0];
    const space = pin({ at: [78, 24], gap: 0, w: 128, h: 80, id: 'island', tap: [] });
    assert.deepEqual(pinned(space, 640), { left: '78%', top: '24%', width: '20%', maxWidth: 'none', aspectRatio: '128 / 80' });
    assert.deepEqual(pinned(pin({ at: [0, 100], gap: 32 }), 640), { left: '0%', top: '100%', width: '5%', maxWidth: 'none', aspectRatio: '32 / 32' });
    const id = 'img_0123456789abcdef01234567';
    assert.deepEqual([{ image: id, w: 64, h: 40 }, { image: id, w: 64 }, { image: id, h: 40 }, { image: id }, { image: 'to come' }].map((p) => {
      const css = pinned(pin({ at: [1, 2], ...p }), 640, p.image === id ? [320, 200] : undefined);
      return [css.width, css.aspectRatio];
    }), [['10%', '64 / 40'], ['10%', '64 / 40'], ['10%', '64 / 40'], ['50%', '320 / 200'], ['25%', '160 / 100']]);
    assert.deepEqual([pinned(pin({ at: [1, 2], image: id, w: 64 }), 640).width, pinned(pin({ at: [1, 2], image: id, w: 64 }), 640).aspectRatio], ['10%', undefined], 'nobody knows how high it is');
    for (const p of [{ text: 'a' }, { tag: 'a', w: 90 }, { icon: 'close' }, { row: [a], w: 90 }, { button: 'b', id: 'b', tap: [] }] as Part[]) assert.deepEqual(pinned(pin({ at: [5, 6], ...p }), 640), { left: '5%', top: '6%' });
    assert.deepEqual(pinned(space), { left: '78%', top: '24%' }, 'below it is a picture nobody knows the size of');
    // a wide one with words keeps its width on a phone: there it hangs on a picture and does not stand in a column
    assert.deepEqual([phone({ row: [a], w: 200 }).width, layOut(pin({ at: [5, 6], row: [a], w: 200 }), true, false).width], ['auto', 200]);
    assert.match(APP_CSS, /\.pin \{ position: absolute; [^}]*width: max-content; [^}]*transform: translate\(-50%, -50%\)/);
    assert.match(APP_CSS, /\.pin\.scaled > \* \{ width: 100% !important; height: 100% !important/);
    assert.match(APP_CSS, /\.sheet \{ position: relative; [^}]*contain: layout/, 'what hangs over the edge gives nobody something to scroll');
  });

  test('how large a picture is with all the room it wants', () => {
    const size = (p: Part, up?: Size) => fullSize(seen(p), up);
    const id = 'img_0123456789abcdef01234567';
    assert.deepEqual([{ w: 300, h: 100 }, { w: 300 }, { h: 100 }, {}].map((p) => size({ image: id, ...p }, [600, 400])), [[300, 100], [300, 200], [150, 100], [600, 400]]);
    assert.deepEqual([size({ image: id, w: 300 }), size({ image: 'to come' }), size({ image: 'to come', w: 300 })], [[300, undefined], [160, 100], [300, 100]]);
  });

  test('where a picture was pressed is told in hundredths of it, however small it is; a key and a screen reader say nothing', () => {
    const on = { left: 100, top: 50, width: 200, height: 125 };
    assert.deepEqual(spotOf({ detail: 1, clientX: 150, clientY: 100 }, on), [25, 40]);
    assert.deepEqual(spotOf({ detail: 2, clientX: 100, clientY: 175 }, on), [0, 100]);
    assert.equal(spotOf({ detail: 0, clientX: 0, clientY: 0 }, on), undefined);
  });

  test('something that can be pressed inside makes a part a group — a list line with a button of its own', () => {
    const b: Part = { id: 'b', button: 'b', tap: [] };
    assert.deepEqual([{ row: [a] }, { row: [{ col: [b] }] }, { row: [{ id: 'i', input: 'i', value: '{i}' }] }, { row: [{ id: 't', text: 't', tap: [] }] }].map((p) => holdsControls(seen(p as Part))), [false, true, true, true]);
  });

  test('on a phone a finger finds what it presses, and typing does not make the page jump', () => {
    const rule = (name: string) => new RegExp(`^${name.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'm').exec(APP_CSS)?.[1] ?? '';
    // a phone enlarges the whole page for an input whose letters are smaller than 16 points
    assert.match(rule('.narrow .input'), /height: 44px; font-size: 16px/);
    for (const part of ['.narrow .button', '.narrow .item']) assert.ok(Number(/min-height: (\d+)px/.exec(rule(part))?.[1]) >= 44, part);
  });

  test('every colour is one of the hub’s own, and a picture of an app knows all it needs', () => {
    const css = readFileSync(`${SRC}index.css`, 'utf8');
    for (const t of TONES) {
      const token = /^var\((--color-[\w-]+)\)$/.exec(tone(t))?.[1];
      assert.ok(token && (css.includes(`${token}:`) || token === '--color-amber-500'), `${t} → ${token}`);
      assert.ok(TOKENS.includes(token), t);
    }
    const used = [...APP_CSS.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
    assert.ok(used.length > 20);
    assert.deepEqual([...new Set(used)].filter((v) => !TOKENS.includes(v)), ['--font-sans']);
  });
});

/** A file of the tab without its remarks */
const code = (f: string) => readFileSync(`${SRC}components/scenarios/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

describe('what glides', () => {
  /** An element that only writes down what it was told, and how far the last of it has come */
  const mover = () => {
    const sent: { frames: unknown; ms: unknown; off: boolean }[] = [];
    const on = { share: 0 as number | null };
    const el = {
      animate: (frames: unknown, ms: unknown) => {
        const one = { frames, ms, off: false };
        sent.push(one);
        return { effect: { getComputedTiming: () => ({ progress: one.off ? null : on.share }) }, cancel: () => (one.off = true) };
      },
    } as unknown as HTMLElement;
    return { el, sent, on };
  };
  const [pier, bay, far]: Spot[] = [[10, 80], [50, 40], [90, 40]];

  test('it goes from its last place to the new one in as many seconds as it says — and nowhere when that is the same', () => {
    const { el, sent } = mover();
    glide(el, pier, pier, 3);
    assert.equal(sent.length, 0);
    glide(el, pier, bay, 3);
    assert.deepEqual(sent, [{ frames: [{ left: '10%', top: '80%' }, { left: '50%', top: '40%' }], ms: 3000, off: false }]);
  });

  test('sent on half way it starts where it is seen, and takes all of its seconds — also back to where it came from', () => {
    for (const to of [far, pier]) {
      const { el, sent, on } = mover();
      glide(el, pier, bay, 3);
      on.share = 0.25;
      assert.deepEqual(seenAt(el, bay), [20, 70]);
      glide(el, bay, to, 3);
      assert.deepEqual([sent[0].off, sent[1].frames, sent[1].ms], [true, [{ left: '20%', top: '70%' }, { left: `${to[0]}%`, top: `${to[1]}%` }], 3000]);
    }
  });

  test('a pin keeps its element from one drawing to the next — and gets another one when the app begins anew, or it would glide back to the start', () => {
    assert.match(code('AppView.tsx'), /<Pin key=\{`\$\{numberOf\(c\.data\)\}-\$\{keyOf\(k\)\}`\}/);
  });

  test('once it has arrived it starts from there; without seconds — nothing said, or less motion — it is there at once', () => {
    const { el, sent, on } = mover();
    glide(el, pier, bay, 3);
    on.share = null;
    glide(el, bay, far, 2);
    assert.deepEqual([sent[1].frames, sent[1].ms], [[{ left: '50%', top: '40%' }, { left: '90%', top: '40%' }], 2000]);
    on.share = 0.5;
    glide(el, far, pier);
    assert.deepEqual([sent.length, sent[1].off, seenAt(el, pier)], [2, true, pier]);
  });
});

describe('what an agent wrote is never HTML', () => {
  const files = readdirSync(`${SRC}components/scenarios`).filter((f) => /\.tsx?$/.test(f));

  test('no file of the tab has a way to turn a text into elements or into a program', () => {
    assert.ok(files.length > 25);
    for (const f of files) assert.doesNotMatch(code(f), /dangerouslySetInnerHTML|(inner|outer)HTML|insertAdjacentHTML|createContextualFragment|DOMParser|document\.write|HTMLText|\.svg\(|\beval\(|new Function/, f);
  });

  test('an app is drawn without an element that has an address, but for the pictures of the hub', () => {
    const view = code('AppView.tsx');
    assert.doesNotMatch(view, /<(a|form|iframe|object|embed|link|script|video|audio|source)[\s/>]|\b(href|action|formAction|srcDoc|srcSet|target)=/);
    assert.deepEqual([view.match(/<img\b/g)?.length, view.match(/\bsrc=/g)?.length], [1, 1]);
    assert.deepEqual([view.match(/\bsrc = /g)?.length, view.match(/const src = pictureOf\(s\.text\);/g)?.length], [1, 1]);
    assert.match(view, /<img [^>]*\bsrc=\{src\}/);
  });
});

test('what is inside of something faint is not fainter still', () => {
  assert.match(APP_CSS, /\n\.dim \{ opacity: \.45;/);
  assert.match(APP_CSS, /\n\.dim \.dim \{ opacity: 1; \}/);
});
