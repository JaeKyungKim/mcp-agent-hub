// Playing and laying out an app on the Scenarios tab (../src/components/scenarios/appRun.ts · appStyle.ts): the demo a person watches is the one
// the hub played, a press takes it over, the few words an agent lays a screen out with come out as meant — on a phone too — and nothing of the tab
// turns what an agent wrote into HTML. Pure (mutations scenario-app). The drawing itself: scenario-app-view.test.tsx.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { AppRun, orderOf } from '../src/components/scenarios/appRun';
import { APP_CSS, holdsControls, layOut, pictureOf, sizeOf, stacks, TOKENS, tone } from '../src/components/scenarios/appStyle';
import { newApp, rehearse, see, type AppDoc, type Part, type Seen } from '../src/components/scenarios/engine';
import { hasInput, partsOf } from '../src/components/scenarios/scenarioView';
import { TONES } from '../../src/scenarios/engine/types';
import { APPS, screenWith } from './scenario-kit';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

const counter = (demo: string[]): AppDoc =>
  screenWith([{ text: '{n}' }, { id: 'more', button: 'More', tap: [{ add: { n: 1 } }] }, { id: 'why', input: 'Why', value: '{why}' }], { data: { n: 0, why: '' }, demo });

describe('an app being played', () => {
  test('every demo comes to its end as it did at the hub: the same screens, presses and notes', () => {
    assert.ok(APPS.length >= 6);
    for (const { name, doc } of APPS) {
      const run = new AppRun(doc, 'demo');
      while (!run.demoOver) run.next();
      const hub = rehearse(doc);
      assert.ok(hub.ok, name);
      assert.equal(run.stuck, null, name);
      assert.equal(run.at, doc.demo!.length, name);
      assert.deepEqual({ seen: run.st.seen, taps: run.st.taps, log: run.st.log }, { seen: hub.seen, taps: hub.taps, log: hub.log }, name);
    }
  });

  test('an order that cannot be carried out stops the demo there, for the reason the hub gives', () => {
    for (const demo of [['tap more', 'tap gone', 'tap more'], ['tap more', 'press more'], ['type more x']]) {
      const doc = counter(demo);
      const run = new AppRun(doc, 'demo');
      for (let i = 0; i < 5; i++) run.next();
      const hub = rehearse(doc);
      assert.ok(!hub.ok);
      assert.deepEqual([run.stuck, run.at + 1, run.demoOver, run.aim], [hub.why, hub.at, true, null]);
    }
  });

  test('an order is read as the hub reads it: one space after the name, the rest is the text', () => {
    assert.deepEqual(orderOf('tap card-2'), { verb: 'tap', id: 'card-2', text: '' });
    assert.deepEqual(orderOf(' type why  두 칸 뒤 '), { verb: 'type', id: 'why', text: ' 두 칸 뒤 ' });
    assert.deepEqual(orderOf('type why'), { verb: 'type', id: 'why', text: '' });
    assert.equal(orderOf('tapcard'), null);
  });

  test('what the demo is about to press is known before it does', () => {
    const run = new AppRun(counter(['tap more', 'type why late']), 'demo');
    assert.deepEqual([run.aim, run.st.data.n], ['more', 0]);
    run.next();
    assert.deepEqual([run.aim, run.st.data.n], ['why', 1]);
    run.next();
    assert.deepEqual([run.aim, run.st.data.why, run.demoOver], [null, 'late', true]);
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
      assert.deepEqual([run.at, run.st], [0, newApp(run.doc)]);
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

describe('what an agent wrote is never HTML', () => {
  const files = readdirSync(`${SRC}components/scenarios`).filter((f) => /\.tsx?$/.test(f));
  const code = (f: string) => readFileSync(`${SRC}components/scenarios/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

  test('no file of the tab has a way to turn a text into elements or into a program', () => {
    assert.ok(files.length > 25);
    for (const f of files) assert.doesNotMatch(code(f), /dangerouslySetInnerHTML|(inner|outer)HTML|insertAdjacentHTML|createContextualFragment|DOMParser|document\.write|HTMLText|\.svg\(|\beval\(|new Function/, f);
  });

  test('an app is drawn without an element that has an address, but for the pictures of the hub', () => {
    const view = code('AppView.tsx');
    assert.doesNotMatch(view, /<(a|form|iframe|object|embed|link|script|video|audio|source)[\s/>]|\b(href|action|formAction|srcDoc|srcSet|target)=/);
    assert.deepEqual([view.match(/<img\b/g)?.length, view.match(/\bsrc=/g)?.length], [1, 1]);
    assert.match(view, /const src = pictureOf\(s\.text\);\s+return src === null \? box : <Picture [^>]*\bsrc=\{src\}/);
  });
});
