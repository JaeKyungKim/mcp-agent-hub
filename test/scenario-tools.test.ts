// The scenario tools as an agent meets them (src/tools/scenarios.ts): a real MCP client on the hub's own list of tools, with every layer around
// them — unknown arguments, the size of an answer, who may write.
//   ① whoever has read nothing but the guide can save the examples in it, in both languages
//   ② a refusal says where and why, and what is put right goes through
//   ③ one scene is read, changed and sent back
//   ④ an answer always fits: long documents and long lists come in pieces that make up the whole
//   ⑤ only an agent of the workspace writes, under its own name — and nobody archives, captures or deletes with a tool
//   ⑥ objects: put, found, read back, and whose they are
//   ⑦ a web app that shows a picture of the hub: what an agent, who cannot see the page, is told of it
import './setup-testdb';
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { sqlite } from '../src/db';
import { setHubLangForTest } from '../src/i18n/lang';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { placesOf, type AppDoc, type GameDoc, type Scene } from '../src/scenarios/engine';
import { registerAllTools } from '../src/tools/registry';
import { callsIn, connect, type Answer, type Json } from './scenario-client';
import { examples, guideApp, guideGame, sample } from './scenario-kit';

const WS = 'tl';
const [ANN, BEN] = ['tl-p-ann', 'tl-p-ben'];
const { open, close, call, good, bad } = callsIn(WS);
const create = (name: string, scenario: unknown, more: Json = {}) => good('create_scenario', { from_agent_id: ANN, name, scenario, ...more });

before(async () => {
  await open();
  for (const laptop of ['ann', 'ben']) await good('register_agent', { project: 'p', laptop });
});
after(close);

describe('① the guide is enough', () => {
  for (const lang of ['ko', 'en'] as const)
    test(`${lang}: the examples of each guide are saved as they stand, and their demos go through`, async () => {
      const back = setHubLangForTest(lang);
      const c = await connect(); // the texts of the tools are made once for each language
      try {
        for (const kind of ['game', 'app']) {
          const guide = await call('get_scenario_guide', { kind }, c);
          assert.deepEqual([guide.facts.kind, guide.texts.length], [kind, 1]);
          for (const [i, doc] of examples(guide.texts[0]).entries()) {
            const called = `guide-${kind}-${lang}-${i + 1}`;
            const saved = await call('create_scenario', { from_agent_id: ANN, name: called, scenario: doc }, c);
            assert.equal(saved.isError, false, JSON.stringify(saved.facts));
            const { name, version, demo, scenes, missing_objects } = saved.facts;
            assert.deepEqual([name, version, demo.ok, demo.seen], [called, 1, true, placesOf(doc).map((p) => p.id).join(' · ')]);
            assert.equal(scenes, placesOf(doc).length);
            assert.equal((missing_objects ?? []).length > 0, kind === 'game', 'nobody has drawn the objects of the game yet');
            assert.equal(/[가-힣]/.test(JSON.stringify([guide.facts, guide.texts, saved.facts, saved.texts])), lang === 'ko');
          }
        }
      } finally {
        await c.close();
        back();
      }
    });

  test('the guide for a game names the objects that are here already, and how a PNG gets into the hub', async () => {
    await good('put_scenario_objects', { from_agent_id: ANN, objects: [{ name: 'moon', label: '달', how: 'pixels', palette: { a: '#eeeeee' }, poses: { idle: [['a']] } }] });
    const { facts } = await good('get_scenario_guide', { kind: 'game' });
    assert.match(facts.objects_here, /(?:^| · )moon \(달\)(?: · |$)/);
    assert.match(facts.image_upload, /hub-script-token.*--data-binary @\S+ "[^"]+\/images"/);
    const app = (await good('get_scenario_guide', { kind: 'app' })).facts;
    assert.deepEqual(Object.keys(app), ['kind', 'image_upload']);
    assert.match(app.image_upload, /"[^"]+\/images" — 그림을 보이려면 응답의 image_id 를 부품의 image 에 적습니다/);
  });
});

test('② a refusal says where and why; put right, it goes through', async () => {
  const doc = guideGame();
  doc.scenes[0].map[4] = '#.......#';
  (doc.scenes[1].rules![1].do[0] as Json).sing = 'a song';
  const no = await bad('create_scenario', { from_agent_id: ANN, name: 'mended', scenario: doc });
  assert.deepEqual([no.error, no.problems], ['scenario_refused', ['scenes.beach.rules[1].do[0]: 모르는 칸 sing — 쓸 수 있는 것: give · count', 'field: 5째 줄이 10칸이 아니라 9칸']]);
  assert.equal((await bad('get_scenario', { name: 'mended' })).error, 'scenario_not_found', 'something of it was saved');
  // what is still to be drawn is told right away, and it is what is told once the scenario is saved
  const drawn = [{ name: 'tree', how: 'pixels', palette: { a: '#114411' }, poses: { idle: [['a']] } }];
  await good('put_scenario_objects', { from_agent_id: ANN, objects: drawn });
  const again = await bad('create_scenario', { from_agent_id: ANN, name: 'mended', scenario: doc });
  assert.ok(no.missing_objects.includes('tree') && !again.missing_objects.includes('tree'));

  const { facts } = await create('mended', { ...guideGame(), demo: ['touch shell', 'touch lamp'] }, { note: 'the first try' });
  assert.deepEqual([facts.version, facts.demo.ok, facts.demo.stopped], [1, false, '시연 2번째 줄 touch lamp: 그것이 지금 이 장면에 없다']);
  assert.deepEqual(again.missing_objects, facts.missing_objects);
  const fixed = await good('update_scenario', { from_agent_id: BEN, name: 'mended', base_version: 1, set: { demo: guideGame().demo }, note: 'the whole way' });
  assert.deepEqual([fixed.facts.version, fixed.facts.demo.ok, fixed.facts.demo.hearts_left], [2, true, 2.5]);
});

describe('③ one scene is read, changed and sent back', () => {
  test('the document comes as it was written, whole or a scene of it, from any version', async () => {
    const { scenario } = sample('opus-library');
    await create('library', scenario);
    const all = await good('get_scenario', { name: 'library' });
    assert.deepEqual(JSON.parse(all.texts[0]), scenario);
    assert.deepEqual([all.facts.version.number, all.facts.version.newest, all.facts.version.agent, all.facts.versions_total, all.facts.text.next_offset], [1, 1, ANN, 1, null]);
    assert.equal(all.facts.scenes.length, 3);

    const scene = (scenario as GameDoc).scenes[1];
    const one = await good('get_scenario', { name: 'library', scene: scene.id });
    assert.deepEqual(JSON.parse(one.texts[0]), scene);

    const saved = await good('update_scenario', { from_agent_id: BEN, name: 'library', base_version: 1, scenes: [{ ...scene, about: 'The lamps are lit' }], note: 'a line about it' });
    assert.deepEqual([saved.facts.version, saved.facts.name], [2, 'library']);
    const read = async (version?: number) => (JSON.parse((await good('get_scenario', { name: 'library', scene: scene.id, version })).texts[0]) as Scene).about;
    assert.deepEqual([await read(), await read(2), await read(1)], ['The lamps are lit', 'The lamps are lit', scene.about]);

    const late = await bad('update_scenario', { from_agent_id: ANN, name: 'library', base_version: 1, set: { title: 'Mine' } });
    assert.deepEqual([late.error, late.newest_version, late.agent, late.note], ['version_conflict', 2, BEN, 'a line about it']);
    const gone = await bad('get_scenario', { name: 'library', scene: 'attic' });
    assert.deepEqual([gone.error, gone.scenes], ['scene_not_found', placesOf(scenario).map((s) => s.id)]);
  });

  test('a large value may come as a text with JSON in it; a text that is none is answered for', async () => {
    const doc = guideApp();
    await create('as-text', JSON.stringify(doc));
    const r = await good('update_scenario', { from_agent_id: ANN, name: 'as-text', base_version: 1, scenes: JSON.stringify([{ ...doc.screens[1], name: 'Finished' }]), set: '{"about":null}' });
    assert.equal(r.facts.about, undefined);
    assert.deepEqual((JSON.parse((await good('get_scenario', { name: 'as-text' })).texts[0]) as AppDoc).screens.map((s) => s.name), ['주문', 'Finished']);
    const no = await bad('create_scenario', { from_agent_id: ANN, name: 'half', scenario: '{"kind":"app",' });
    assert.equal(no.error, 'invalid_json');
    assert.match(no.message, /^scenario /);
    assert.equal((await bad('update_scenario', { from_agent_id: ANN, name: 'as-text', base_version: 2, scenario: doc, set: { title: 'both' } })).error, 'invalid_change');
  });

  test('something that looks like a key is saved and pointed out', async () => {
    const doc = guideApp();
    doc.data = { ...doc.data, memo: ['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_') };
    const { facts } = await create('with-a-key', doc);
    assert.deepEqual(facts.warnings.map((w: Json) => [w.code, w.kind, w.path ?? w.at]), [['secret_shape', 'github_token', 'scenario.data.memo'], ['neverPressed', undefined, 'shop']]);
    assert.ok(!JSON.stringify(facts).includes('a1B2c3D4'), 'the key itself is not repeated');
  });
});

test('③ one part of a longer story says which: when it is saved, in the list, and when it is read', async () => {
  const series = { name: 'The coast', part: 2 };
  const { facts } = await create('coast', { ...guideApp(), series });
  assert.deepEqual(facts.series, series);
  const { scenarios } = (await good('list_scenarios', {})).facts;
  assert.deepEqual([scenarios.find((s: Json) => s.name === 'coast').series, 'series' in scenarios.find((s: Json) => s.name === 'mended')], [series, false]);
  assert.deepEqual((await good('get_scenario', { name: 'coast', scene: 'shop' })).facts.series, series);
});

describe('④ an answer always fits', () => {
  /** Sixty screens full of words: more than an answer can hold */
  const large = (): AppDoc => ({
    kind: 'app',
    title: 'Large',
    data: { n: 0 },
    start: 's0',
    screens: Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, about: 'What this screen is about. '.repeat(10), body: { col: [{ text: `Screen ${i} \u{1F40B} ${'Words "in quotes" and more words. '.repeat(50)}` }, { id: 'next', button: 'Next', tap: [{ go: `s${(i + 1) % 60}` }] }] } })),
    demo: Array(59).fill('tap next'),
  });

  test('a long document comes in pieces that make up the whole; one scene of it comes at once', async () => {
    const doc = large();
    await create('large', doc);
    let text = '';
    let calls = 0;
    for (let offset: number | null = 0; offset !== null; calls++) {
      const r: Answer = await good('get_scenario', { name: 'large', offset });
      assert.equal(r.facts.text.from, text.length);
      text += r.texts[0];
      offset = r.facts.text.next_offset;
      assert.ok(calls < 20, 'it does not get further');
    }
    assert.ok(calls > 2, `only ${calls} pieces: the document is not long`);
    assert.deepEqual(JSON.parse(text), doc);
    const one = await good('get_scenario', { name: 'large', scene: 's41' });
    assert.deepEqual([JSON.parse(one.texts[0]), one.facts.text.next_offset], [doc.screens[41], null]);
    assert.deepEqual((await good('get_scenario', { name: 'large', offset: 10 ** 9 })).texts, ['']);
  });

  test('a long list comes in pieces, every scenario once, the last one saved first', async () => {
    const small = (i: number) => ({ kind: 'app', title: `${'A long title '.repeat(7)}${i}`, about: 'x'.repeat(300), start: 'a', screens: [{ id: 'a', body: { text: 'hello' } }] });
    for (let i = 0; i < 60; i++) await create(`many-${String(i).padStart(2, '0')}`, small(i));
    const seen: string[] = [];
    for (let offset: number | null = 0; offset !== null; ) {
      const { facts }: Answer = await good('list_scenarios', { limit: 200, offset });
      assert.ok(facts.scenarios.length > 0);
      seen.push(...facts.scenarios.map((s: Json) => s.name));
      offset = facts.next_offset;
      if (offset === null) assert.equal(seen.length, facts.total);
    }
    assert.equal(new Set(seen).size, seen.length);
    assert.deepEqual([seen[0], seen[59]], ['many-59', 'many-00']);
    assert.equal((await good('list_scenarios', { limit: 5 })).facts.scenarios.length, 5);
  });

  test('a document with a thousand objects nobody has drawn: they are counted, not listed', async () => {
    const doc = guideGame() as Json;
    for (let i = 0; i < 900; i++) doc.cast[`extra${i}`] = { look: `a_rather_long_name_of_a_drawing_that_nobody_has_made_${i}` };
    const { facts } = await create('crowd', doc);
    assert.ok(facts.missing_objects.length < 100 && facts.missing_objects_total > 900);
    const no = await bad('create_scenario', { from_agent_id: ANN, name: 'crowd-2', scenario: { ...doc, title: 7 } });
    assert.deepEqual([no.problems, no.missing_objects, no.missing_objects_total], [['title: 글이어야 한다'], facts.missing_objects, facts.missing_objects_total]);
    assert.ok((await good('get_scenario', { name: 'crowd', scene: 'field' })).texts[0].length > 500);
  });
});

describe('⑤ who writes', () => {
  test('there are seven tools; what a person decides is not among them', async () => {
    const c = await connect();
    const names = (await c.listTools()).tools.map((t) => t.name).filter((n) => n.includes('scenario'));
    assert.deepEqual(names, ['get_scenario_guide', 'list_scenarios', 'get_scenario', 'create_scenario', 'update_scenario', 'put_scenario_objects', 'list_scenario_objects']);
  });

  test('an agent that is not of the workspace, or speaks for another one, writes nothing', async () => {
    const tries: [string, Json][] = [
      ['create_scenario', { name: 'not-mine', scenario: guideApp() }],
      ['update_scenario', { name: 'library', base_version: 2, set: { title: 'x' } }],
      ['put_scenario_objects', { objects: [] }],
    ];
    for (const [tool, args] of tries) {
      assert.equal((await bad(tool, { ...args, from_agent_id: 'tl-p-nobody' })).error, 'agent_not_in_workspace', tool);
      assert.equal((await bad(tool, { ...args, from_agent_id: ANN, workspace: 'nowhere' })).error, 'workspace_not_found', tool);
    }
    assert.equal((await bad('get_scenario', { name: 'not-mine' })).error, 'scenario_not_found');
    // the same connection has worked as another agent before
    const server = new McpServer({ name: 'hub', version: '1' });
    registerAllTools(server);
    const tool = (server as Json)._registeredTools.create_scenario;
    pinSessionAgent('tl-session', { method: 'tools/call', params: { name: 'create_scenario', arguments: { from_agent_id: BEN } } });
    const r = await tool.handler({ workspace: WS, from_agent_id: ANN, name: 'not-mine', scenario: guideApp() }, { sessionId: 'tl-session' });
    assert.equal(JSON.parse(r.content[0].text).error, 'identity_mismatch');
  });

  test('an unknown argument is named, not passed over', async () => {
    const no = await bad('update_scenario', { from_agent_id: ANN, name: 'library', base_version: 2, screens: [] });
    assert.deepEqual([no.error, no.unknown], ['unknown_arguments', ['screens']]);
  });
});

describe('⑥ objects', () => {
  test('put, found, read back, changed', async () => {
    const { objects } = sample('opus-library');
    const first = await good('put_scenario_objects', { from_agent_id: ANN, objects, source: 'drawn for this story' });
    assert.equal(first.facts.new, objects.map((o) => `${o.name} 1`).join(' · '));
    const again = await good('put_scenario_objects', { from_agent_id: BEN, objects });
    assert.deepEqual([again.facts.same, again.facts.new], [first.facts.new, undefined]);

    const found = (await good('list_scenario_objects', { find: objects[0].label ?? objects[0].name })).facts.objects;
    assert.deepEqual(found.map((o: Json) => [o.name, o.version, o.agent, o.source, o.how, o.size]).at(0), [objects[0].name, 1, ANN, 'drawn for this story', 'pixels', '16x16']);
    const read = await good('list_scenario_objects', { names: [objects[1].name, 'nobody'] });
    assert.deepEqual([JSON.parse(read.texts[0]), read.facts.not_found], [[objects[1]], ['nobody']]);

    const other = [{ ...objects[1], label: 'another' }];
    const taken = await bad('put_scenario_objects', { from_agent_id: BEN, objects: other });
    assert.deepEqual([taken.error, taken.taken[0].agent], ['object_taken', ANN]);
    const changed = await good('put_scenario_objects', { from_agent_id: BEN, objects: other, replace: [objects[1].name] });
    assert.equal(changed.facts.changed, `${objects[1].name} 2`);
    // the saved scenario keeps its drawing, the next version takes the new one and says so
    const next = await good('update_scenario', { from_agent_id: ANN, name: 'library', base_version: 2 });
    assert.ok(next.facts.objects_changed.some((o: Json) => o.name === objects[1].name && o.to === 2));
  });

  test('a long list of objects comes in pieces, in the order of their names', async () => {
    const lines = Array.from({ length: 300 }, (_, i) => ({ name: `part_${String(i).padStart(3, '0')}`, label: 'x'.repeat(60), how: 'pixels', palette: { a: '#123456' }, poses: { idle: [['a']] } }));
    await good('put_scenario_objects', { from_agent_id: ANN, objects: lines, source: 'y'.repeat(200) });
    const seen: string[] = [];
    for (let after: string | null = ''; after !== null; ) {
      const { facts }: Answer = await good('list_scenario_objects', { limit: 500, ...(after ? { after_name: after } : {}) });
      seen.push(...facts.objects.map((o: Json) => o.name));
      after = facts.next_after_name;
      if (after === null) assert.equal(seen.length, facts.total);
    }
    assert.deepEqual(seen, [...new Set(seen)].sort());
  });

  test('a drawing too large for one answer comes in pieces as well', async () => {
    const rows = Array.from({ length: 64 }, (_, y) => Array.from({ length: 64 }, (_, x) => 'abc'[(x * y) % 3]).join(''));
    const big = { name: 'big', how: 'pixels', palette: { a: '#000000', b: '#111111', c: '#222222' }, poses: { idle: Array.from({ length: 12 }, () => rows) } };
    await good('put_scenario_objects', { from_agent_id: ANN, objects: [big] });
    let text = '';
    for (let offset: number | null = 0; offset !== null; ) {
      const r: Answer = await good('list_scenario_objects', { names: ['big'], offset });
      text += r.texts[0];
      offset = r.facts.text.next_offset;
    }
    assert.deepEqual(JSON.parse(text), [big]);
  });
});

describe('⑦ a picture in a web app', () => {
  const [yard, lost] = ['d', 'e'].map((x) => `img_${x.repeat(24)}`);
  const doc = (more: Json = {}): Json => ({
    kind: 'app',
    title: 'The yard',
    data: { x: 0, y: 0, state: 'waiting' },
    start: 'map',
    screens: [{ id: 'map', body: { col: [
      { id: 'yard', image: yard, alt: 'The yard', tap: [{ set: { x: '{@x}', y: '{@y}' } }, { wait: 3, do: [{ set: { state: 'there' } }] }], pins: [{ at: ['{x}', '{y}'], tag: 'Robot' }] },
      { text: '{state}' },
      ...(more.parts ?? []),
    ] } }],
    demo: more.demo ?? ['tap yard 40 60', 'wait 3'],
    goal: { state: 'there' },
  });
  before(() => {
    sqlite.prepare("INSERT INTO report_images (id, sha256, mime, width, height, byte_size, bytes) VALUES (?, ?, 'image/png', 832, 672, 1, x'00')").run(yard, yard);
  });

  test('its number, its size, what it shows and what is pinned on it are in the words of the screen', async () => {
    const { facts, texts } = await create('yard', doc());
    assert.deepEqual([facts.demo.ok, facts.demo.secs, facts.warnings], [true, 4.6, undefined]);
    assert.ok(texts[0].includes(`[(${yard} 832×672 — The yard) → yard]\n@ 0,0 (Robot)\nwaiting`), texts[0]);
    assert.deepEqual((await good('get_scenario', { name: 'yard' })).facts.pictures, [`${yard} 832x672`]);
    assert.equal('pictures' in (await good('get_scenario', { name: 'library' })).facts, false);
  });

  test('one that nobody has uploaded is refused, with everything else that is wrong; a name is a box, and that is said', async () => {
    const no = await bad('create_scenario', { from_agent_id: ANN, name: 'yard-2', scenario: { ...doc({ parts: [{ image: lost }, { text: '{nobody}' }] }) } });
    assert.deepEqual(no.problems, ['screens.map.body.col[3]: data 에 없는 값 "nobody" — 처음 값을 data 에 적는다', `screens.map.body.col[2].image: 허브에 없는 이미지 "${lost}" — 먼저 POST /images 로 올리고 받은 image_id 를 적는다`]);
    const only = await bad('create_scenario', { from_agent_id: ANN, name: 'yard-2', scenario: doc({ parts: [{ image: lost }] }) });
    assert.deepEqual([only.error, only.problems.length], ['scenario_refused', 1]);
    const { facts } = await create('yard-2', doc({ parts: [{ image: 'The hall' }, { fill: 'notice', col: [{ text: 'Mind the step', tone: 'notice' }] }] }));
    assert.deepEqual(facts.warnings.map((w: Json) => [w.code, w.at]), [['onlyNamed', 'image'], ['hardToRead', 'map']]);
    assert.match(facts.warnings[1].message, /"Mind the step"의 색 notice, 바탕 notice\. 이 바탕에는 noticeText/);
  });

  test('where a demo stopped, what still waits is told', async () => {
    const { facts } = await create('yard-3', doc({ demo: ['tap yard', 'wait 1', 'tap yard', 'tap gate'] }));
    assert.deepEqual([facts.demo.stopped, facts.demo.moment.waiting], ['시연 4번째 줄 tap gate: 지금 화면(map)에 누를 수 있는 "gate"이(가) 없다', '2개 · 다음 것은 2초 뒤']);
  });
});
