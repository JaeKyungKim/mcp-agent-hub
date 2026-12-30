// What an agent gets to see of what it saved (src/scenarios/outline.ts · shown.ts · the answers of src/tools/scenarios.ts).
// The pictures themselves = test/scenario-still.test.ts.
//   ① the screens of an app in words: what can be read, pressed and typed into, and what is faint
//   ② every screen as the demo first comes to it, every window it opens, and the screens it leaves out
//   ③ create, update and get_scenario(look): a picture for a game, words for an app — after a change only what looks different
//   ④ where and why a demo stopped
//   ⑤ a picture that cannot be made does not undo the save · others are answered while the hub draws
import './setup-testdb';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { db } from '../src/db';
import { reportImages } from '../src/db/schema';
import { withLang } from '../src/i18n';
import { newApp, reach, see, tap, type, type AppDoc, type AppState, type GameDoc, type Part, type Screen } from '../src/scenarios/engine';
import { howToRead, outline, outlines, titleOf, type Block } from '../src/scenarios/outline';
import { show } from '../src/scenarios/shown';
import { setLogSinksForTest } from '../src/util/log';
import { callsIn, type Json } from './scenario-client';
import { guideApp, room, sample, SAMPLES } from './scenario-kit';

const { open, close, good } = callsIn('sh');
const ANN = 'sh-p-ann';
const save = (tool: 'create' | 'update', name: string, args: Json) => good(`${tool}_scenario`, { from_agent_id: ANN, name, ...args });
before(async () => {
  await open();
  await good('register_agent', { project: 'p', laptop: 'ann' });
});
after(close);

const all = (doc: AppDoc): Block[] => {
  const go = outlines(doc);
  for (;;) {
    const r = go();
    if (r) return r;
  }
};
const app = (body: Part, more: Partial<AppDoc> = {}, screen: Partial<Screen> = {}): AppDoc => ({ kind: 'app', title: 'a', start: 's', screens: [{ id: 's', body, ...screen }], ...more });
const said = (body: Part, data: AppDoc['data'] = {}, change: (st: AppState) => void = () => undefined): string[] => {
  const doc = app(body, { data });
  const st = newApp(doc);
  change(st);
  return outline(doc, st).split('\n');
};

describe('① what is on a screen', () => {
  test('each part in its own sign', () => {
    const go = [{ toast: 'x' }];
    assert.deepEqual(said({ text: 'Hello  {who}' }, { who: 'Ann' }), ['Hello Ann']);
    assert.deepEqual(said({ button: 'Send', id: 'send', tap: go }), ['[Send → send]']);
    assert.deepEqual(said({ button: 'Send', id: 'send', tap: go, dim: { n: 0 } }, { n: 0 }), ['~[Send → send]']);
    assert.deepEqual(said({ button: 'for show' }), ['for show'], 'nothing happens when it is pressed');
    assert.deepEqual(said({ input: 'Your name', id: 'name', value: '{who}' }, { who: '' }), ['<Your name → name>']);
    assert.deepEqual(said({ input: 'Your name', id: 'name', value: '{who}', dim: { who: 'Ann' } }, { who: 'Ann' }), ['~<Your name = Ann → name>']);
    assert.deepEqual(said({ tag: 'new' }), ['(new)']);
    assert.deepEqual(said({ icon: 'search', id: 'find', tap: go }), ['[(search) → find]']);
    assert.deepEqual([said({ image: 'cat' }), said({ image: 'cat', alt: 'A cat asleep' })], [['(cat)'], ['(A cat asleep)']]);
    assert.deepEqual(said({ meter: [['used', 'good'], ['free', 'line']] }, { used: 3, free: 5 }), ['(used 3 · free 5)']);
    assert.deepEqual(said({ gap: 10 }), ['']);
    assert.deepEqual(said({ text: 'x'.repeat(200) }), [`${'x'.repeat(80)}…`]);
    assert.deepEqual(said({ button: 'Plan A', id: 'a', picked: { plan: 'a' }, dim: { n: 0 }, tap: go }, { plan: 'a', n: 0 }), ['*~[Plan A → a]']);
    assert.deepEqual(said({ button: 'Plan A', id: 'a', picked: { plan: 'a' }, tap: go }, { plan: 'b' }), ['[Plan A → a]']);
  });

  test('a picture of the hub by its number, its size and what it shows; what is pinned on it below it, each with its place', () => {
    const pic = `img_${'a'.repeat(24)}`;
    const body: Part = {
      id: 'map',
      image: pic,
      alt: 'The yard',
      tap: [{ set: { x: '{@x}' } }],
      pins: [
        { at: ['{x}', 7.5], icon: 'check' },
        { at: [30, 40], gap: 0, w: 90, h: 60, id: 'room', tap: [{ toast: 'x' }] },
        { each: 'l', show: { at: ['{n}', 1], id: 'stop', tag: '{n}', picked: { n: 2 }, tap: [{ toast: 'x' }] } },
      ],
    };
    const doc = app(body, { data: { x: 12, l: [1, 2, 3, 4, 5].map((n) => ({ n })) } });
    const text = (sizes?: Record<string, [number, number]>) => outline(doc, newApp(doc), sizes).split('\n');
    const below = ['@ 12,7.5 (check)', '@ 30,40 [(빈 자리) → room]', '@ 1,1 [(1) → stop-1]', '@ 2,1 *[(2) → stop-2]', '@ 3,1 [(3) → stop-3]', '(같은 것 2개 더)'];
    assert.deepEqual(text({ [pic]: [832, 672] }), [`[(${pic} 832×672 — The yard) → map]`, ...below]);
    assert.deepEqual(text(), [`[(${pic} — The yard) → map]`, ...below], 'nobody knows how large it is');
  });

  test('below each other = lines, beside each other = one line, and what is pressed as a whole is in one pair of brackets', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((text) => ({ text }));
    assert.deepEqual(said({ col: [a, { row: [b, { gap: 4 }, c] }] }), ['a', 'b · c']);
    assert.deepEqual(said({ row: [{ col: [a, b] }, c] }), ['a / b · c']);
    assert.deepEqual(said({ row: [{ col: [a, b, c] }, { col: [c, b] }] }), ['a', 'b', 'c', '|', 'c', 'b'], 'two columns');
    const card = { id: 'card', col: [a, { row: [b, { button: 'Open', id: 'open', tap: [{ toast: 'x' }] }] }], tap: [{ toast: 'y' }] };
    assert.deepEqual(said(card), ['[a / b · [Open → open] → card]']);
  });

  test('a list is written out three times and counted after that', () => {
    const body: Part = { col: [{ each: 'l', show: { id: 'it', button: '{n}', tap: [{ toast: '{n}' }] } }, { text: 'end' }] };
    const l = (n: number) => ({ l: Array.from({ length: n }, (_, i) => ({ n: i + 1 })) });
    assert.deepEqual(said(body, l(3)), ['[1 → it-1]', '[2 → it-2]', '[3 → it-3]', 'end']);
    assert.deepEqual(said(body, l(9)), ['[1 → it-1]', '[2 → it-2]', '[3 → it-3]', '(같은 것 6개 더)', 'end']);
  });

  test('what is in brackets can be pressed at that moment, and nothing that can be pressed is left out — in every moment of the samples', () => {
    let looked = 0;
    for (const [n, doc] of [['the guide', guideApp()] as const, ...SAMPLES.map((name) => [name, sample(name).scenario] as const)]) {
      if (doc.kind !== 'app') continue;
      const st = newApp(doc);
      for (const order of ['', ...(doc.demo ?? [])]) {
        const [, how, id, words = ''] = /^(\w+) (\S+)(?: (.*))?$/.exec(order) ?? [];
        if (order) assert.ok((how === 'tap' ? tap(doc, st, id) : type(doc, st, id, words)).ok);
        const text = outline(doc, st);
        const live = [...reach(see(doc, st))].filter((s) => (s.live || s.part.input !== undefined) && !s.dim).map((s) => s.id as string);
        // of a repeated part only the first three are written out
        const written = live.filter((x) => !/-(?:[4-9]|\d\d)$/.test(x));
        for (const x of written) assert.match(text, new RegExp(` → ${x}[\\]>]`), `${n}: ${x} is not mentioned`);
        const open = [...text.matchAll(/(~?)(?:\[[^[\]]*|<[^<>]*) → ([\w-]+)[\]>]/g)].filter((m) => !m[1]).map((m) => m[2]);
        for (const x of open) assert.ok(live.includes(x), `${n}: ${x} cannot be pressed`);
        looked += written.length;
      }
    }
    assert.ok(looked > 100, `only ${looked} parts were compared`);
  });
});

describe('② every screen once', () => {
  test('the example of the guide: the order window, and the screen after it', () => {
    const doc = guideApp();
    const blocks = all(doc);
    assert.deepEqual(blocks.map((b) => [b.screen, b.window, b.after]), [['shop', undefined, 0], ['shop', 1, 4], ['done', undefined, 5]]);
    assert.deepEqual(blocks.map((b) => titleOf(doc, b)), ['# shop (주문) · 처음', '# shop (주문) · 앞에 뜬 창 1 · 시연 4번째 줄 뒤', '# done (주문 끝) · 시연 5번째 줄 뒤']);
    assert.equal(blocks[1].text, '소금빵 2개, 6,000원입니다\n[취소 → no] · [주문 → yes]', 'only the window can be used while it is open');
    assert.equal(blocks[2].text, '(check)\n주문을 받았습니다\n[더 주문하기 → back]\n(알림: 주문했습니다)');
    withLang('en', () => assert.deepEqual(all(doc).map((b) => titleOf(doc, b)), ['# shop (주문) · at the start', '# shop (주문) · window 1 in front · after demo line 4', '# done (주문 끝) · after demo line 5']));
    withLang('en', () => assert.match(howToRead(), /^\[words → id\] can be pressed/));
  });

  test('a screen the demo does not come to is described with the first values, also when the demo stops or there is none', () => {
    const doc = guideApp();
    for (const demo of [undefined, ['tap plus', 'tap yes', 'tap ask']]) {
      const blocks = all({ ...doc, demo });
      assert.deepEqual(blocks.map((b) => [b.screen, b.window, b.after]), [['shop', undefined, 0], ['done', undefined, null]]);
      assert.equal(titleOf(doc, blocks[1]), '# done (주문 끝) · 시연이 지나지 않음 — 처음 값');
    }
  });

  test('all descriptions together have an end; the screens left out are named', async () => {
    const body: Part = { col: Array.from({ length: 60 }, (_, i) => ({ text: `${i} ${'word '.repeat(12)}` })) };
    const doc = app(body, { screens: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, body })), start: 's0' });
    const { names, left, text } = await show({ doc, objects: [] });
    assert.deepEqual([...names, ...left], doc.screens.map((s) => s.id));
    assert.ok(names.length === 3 && (text as string).length < 12_500 && (text as string).length > 9_000, `${names.length} screens, ${text?.length} letters`);
  });
});

describe('③ what the tools answer', () => {
  test('a game: a picture of its scenes, later of those that changed, and one scene when asked for', async () => {
    const { scenario, objects } = sample('sonnet-bread');
    const doc = scenario as GameDoc;
    await good('put_scenario_objects', { from_agent_id: ANN, objects });
    const made = await save('create', 'bread', { scenario: doc });
    assert.deepEqual([made.facts.picture, made.facts.looks_the_same, made.images.length, made.texts.length], [['bakery · grandma_home', 'painter_home · fisher_home'], undefined, 1, 0]);
    const { width, height } = await sharp(made.images[0]).metadata();
    assert.deepEqual([width, height], [1030, 710]);

    const home = { ...doc.scenes[1], map: doc.scenes[1].map.map((r, y) => (y === 5 ? r.slice(0, 4) + doc.solid[0] + r.slice(5) : r)) };
    const changed = await save('update', 'bread', { base_version: 1, scenes: [home] });
    assert.deepEqual([changed.facts.picture, changed.images.length], [['grandma_home'], 1]);
    const title = await save('update', 'bread', { base_version: 2, set: { title: 'Bread' } });
    assert.deepEqual([title.facts.looks_the_same, title.facts.picture, title.images.length], [true, undefined, 0]);

    const look = async (args: Json) => await good('get_scenario', { name: 'bread', look: true, ...args });
    const one = await look({ scene: 'grandma_home' });
    assert.deepEqual([one.facts.picture, one.facts.text, one.texts.length], [['grandma_home'], undefined, 0]);
    assert.ok(one.images[0].equals(changed.images[0]), 'the same scene looks different when it is read');
    assert.ok(!(await look({ scene: 'grandma_home', version: 1 })).images[0].equals(one.images[0]), 'version 1 looks like version 3');
    assert.ok((await look({ version: 1 })).images[0].equals(made.images[0]));
    assert.equal((await good('get_scenario', { name: 'bread' })).images.length, 0, 'nobody asked for a picture');
  });

  test('an earlier version is drawn with the drawings of its time', async () => {
    const before = (await good('get_scenario', { name: 'bread', version: 3, look: true })).images[0];
    const hero = sample('sonnet-bread').objects.find((o) => o.name === 'hero') as Json;
    await good('put_scenario_objects', { from_agent_id: ANN, objects: [{ ...hero, palette: Object.fromEntries(Object.keys(hero.palette).map((k) => [k, '#00ff00'])) }] });
    const next = await save('update', 'bread', { base_version: 3 });
    assert.deepEqual([next.facts.picture, next.facts.objects_changed], [['bakery · grandma_home', 'painter_home · fisher_home'], [{ name: 'hero', from: 1, to: 2 }]]);
    assert.ok(!next.images[0].equals(before));
    assert.ok((await good('get_scenario', { name: 'bread', version: 3, look: true })).images[0].equals(before));
  });

  test('an app: its screens in words, later those that changed, and one screen when asked for', async () => {
    const doc = guideApp();
    const made = await save('create', 'shop', { scenario: doc });
    assert.deepEqual([made.facts.screens, made.images.length, made.texts.length], ['shop · shop(창 1) · done', 0, 1]);
    assert.equal(made.texts[0].split('\n\n')[0], howToRead());
    assert.equal(made.texts[0].split('\n\n').length, 4);
    const done = structuredClone(doc.screens[1]);
    (done.body.col as Part[])[2].button = 'More bread';
    const changed = await save('update', 'shop', { base_version: 1, scenes: [done] });
    assert.deepEqual([changed.facts.screens, changed.texts[0].includes('[More bread → back]')], ['done', true]);
    assert.equal((await save('update', 'shop', { base_version: 2, set: { about: 'x' } })).facts.looks_the_same, true);
    const one = await good('get_scenario', { name: 'shop', scene: 'shop', look: true });
    assert.deepEqual([one.facts.screens, one.texts.length], ['shop · shop(창 1)', 1]);
  });
});

describe('④ where and why a demo stopped', () => {
  test('a game: the scene, the cell, what the hero has and what happened last — and the moment in the picture', async () => {
    const doc = room([{ on: 'touch coin', do: [{ give: 'coin' }, { remove: 'coin' }] }], { things: [{ cast: 'lamp', id: 'lamp', at: [7, 3] }, { cast: 'coin', id: 'coin', at: [2, 3] }] });
    const { facts, images } = await save('create', 'stuck', { scenario: { ...doc, demo: ['touch coin', 'touch moon', 'touch lamp'] } });
    assert.deepEqual([facts.demo.ok, facts.demo.stopped], [false, '시연 2번째 줄 touch moon: 그것이 지금 이 장면에 없다']);
    assert.deepEqual(facts.demo.moment, { scene: 'room', hero_at: '[3, 3]', status: '하트 3 / 3 · sword 있음 · coin 1 · 남은 적 0', last: ['room: 얻음 — coin'] });
    assert.deepEqual([facts.picture, images.length], [['room(시연이 멈춘 순간)', 'room'], 1]);
  });

  test('an app: what was on the screen at that moment comes first', async () => {
    const { facts, texts } = await save('create', 'halt', { scenario: { ...guideApp(), demo: ['tap plus', 'tap ask', 'tap plus'] } });
    assert.equal(facts.demo.stopped, '시연 3번째 줄 tap plus: 지금 화면(주문)에 누를 수 있는 "plus"이(가) 없다');
    assert.deepEqual([facts.demo.moment.scene, facts.demo.moment.status], ['shop', '담은 빵 1 · 합계 3000 · 확인 창 열림']);
    assert.equal(facts.screens, 'shop(시연이 멈춘 순간) · shop · shop(창 1) · done');
    assert.equal(texts[0].split('\n\n')[1], '# shop(시연이 멈춘 순간)\n소금빵 1개, 3,000원입니다\n[취소 → no] · [주문 → yes]', 'the agent sees that a window is open');
  });

  test('one that goes through has no such moment', async () => {
    const { facts } = await good('get_scenario', { name: 'shop' });
    assert.deepEqual(Object.keys(facts.demo), ['ok', 'taps', 'secs', 'seen']);
  });
});

describe('⑤ the save comes first', () => {
  test('a picture that cannot be made: it is saved, the answer says so, and the log says why', async () => {
    // bytes that are no PNG — the hub never writes such a row by itself
    db.insert(reportImages).values({ id: 'img_broken', sha256: 'broken', mime: 'image/png', width: 16, height: 16, byteSize: 3, bytes: Buffer.from('odd'), createdAt: new Date().toISOString() }).run();
    await good('put_scenario_objects', { from_agent_id: ANN, objects: [{ name: 'floor', how: 'sheet', image: 'img_broken', cell: [16, 16], poses: { idle: [[0, 0]] } }] });
    const lines: string[] = [];
    const back = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
    try {
      const { facts, images } = await save('create', 'unseen', { scenario: room([]) });
      assert.deepEqual([facts.version, images.length, typeof facts.not_shown_because], [1, 0, 'string']);
      assert.equal(lines.filter((l) => l.includes('sh/unseen v1: no picture or description')).length, 1, lines.join('\n'));
    } finally {
      back();
    }
    assert.equal((await good('get_scenario', { name: 'unseen' })).facts.version.number, 1);
  });

  test('others are answered while the hub draws and describes', async () => {
    const map = ['#'.repeat(24), ...Array<string>(14).fill(`#${'.'.repeat(22)}#`), '#'.repeat(24)];
    const scenes = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, map }));
    const doc = { ...room([], {}, { size: [24, 16], start: { scene: 's0', at: [2, 2] } }), scenes };
    let others = 0;
    let on = true;
    const work = () => {
      others++;
      if (on) setImmediate(work);
    };
    setImmediate(work);
    const { names } = await show({ doc, objects: [] }, { before: { doc, objects: [] } });
    on = false;
    assert.deepEqual(names, []);
    assert.ok(others > 10, `other work ran ${others} times`);
  });
});
