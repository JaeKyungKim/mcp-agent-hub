// Where scenarios are kept (src/scenarios/store.ts · change.ts · drizzle/0055). That versions and objects cannot be changed or deleted, whatever
// touches the table, is in append-only-triggers.test.ts; that the dashboard notices a write, in change-token.test.ts and below.
//   ① two agents on one scenario never overwrite each other: a save on anything but the newest version is refused, also when it is overtaken
//   ② an old version runs as it always did, with the objects it was saved with
//   ③ a version written as a change: whole scenes, and what stands beside them
//   ④ what is refused writes nothing, and a refused demo is not a broken one
//   ⑤ nobody sees the scenarios and objects of another workspace
//   ⑥ objects: their versions, whose they are, where they come from, and the PNG behind a sheet
//   ⑦ the page hears of every save and every move into or out of the archive
//   ⑧ the parts of one story: read from the document, once for every version
import './setup-testdb';
import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { sqlite } from '../src/db';
import { withLang } from '../src/i18n';
import { processImage, storeImage } from '../src/api/routes/images';
import { rehearse, type AppDoc, type GameDoc, type LookObject, type Scene } from '../src/scenarios/engine';
import * as S from '../src/scenarios/store';
import { guideApp, guideGame, room, sample } from './scenario-kit';

const WS = 'sc';
const [ANN, BEN] = ['sc-p-ann', 'sc-p-ben'];
/** The object of a one-colour square: a drawing that can be told from another */
const square = (name: string, color = '#102030', more: Partial<LookObject> = {}): LookObject => ({ name, how: 'pixels', palette: { a: color }, poses: { idle: [['aa', 'aa']] }, ...more }) as LookObject;

type Ok<T> = Extract<T, { ok: true }>;
function good<T extends { ok: boolean }>(r: T): Ok<T> {
  assert.ok(r.ok, JSON.stringify(r));
  return r as Ok<T>;
}
function bad(r: { ok: boolean }): S.Refusal {
  assert.equal(r.ok, false, 'it was not refused');
  return r as S.Refusal;
}
const create = (name: string, doc: unknown, more: Partial<Parameters<typeof S.createScenario>[0]> = {}) => S.createScenario({ ws: WS, name, agent: ANN, doc, ...more });
const update = (name: string, base: number, more: Partial<Parameters<typeof S.updateScenario>[0]> = {}) => S.updateScenario({ ws: WS, name, agent: ANN, base, ...more });
const put = (objects: unknown, more: Partial<Parameters<typeof S.putObjects>[0]> = {}) => S.putObjects({ ws: WS, agent: ANN, objects, ...more });
const detail = (name: string, version?: unknown, ws = WS) => good(S.scenarioDetail(ws, name, version));
const count = (table: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const gen = () => (sqlite.prepare("SELECT gen FROM write_gen WHERE name = 'scenarios'").get() as { gen: number }).gen;
const cave = (doc: GameDoc) => doc.scenes.find((s) => s.id === 'beach') as Scene;

before(() => {
  for (const ws of [WS, 'elsewhere']) sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(ws, ws);
});

describe('① two agents, one scenario', () => {
  test('the next version is written on the newest one, by whoever has it', async () => {
    const first = good(await create('two-agents', guideGame(), { note: 'the story' }));
    assert.deepEqual([first.scenario.version, first.scenario.agent, first.review.demo?.ok], [1, ANN, true]);
    const second = good(await update('two-agents', 1, { agent: BEN, change: { set: { title: 'Lights on' } }, note: 'a better title' }));
    assert.deepEqual([second.scenario.version, second.scenario.agent, second.scenario.title], [2, BEN, 'Lights on']);

    const late = bad(await update('two-agents', 1, { change: { set: { title: 'My title' } } }));
    assert.deepEqual([late.status, late.error, late.extra?.newestVersion, late.extra?.agent, late.extra?.note], [409, 'version_conflict', 2, BEN, 'a better title']);
    assert.equal(detail('two-agents').scenario.title, 'Lights on');
    assert.equal(bad(await update('two-agents', 3, { change: { set: { title: 'My title' } } })).error, 'version_conflict', 'a version that is not there yet');

    const d = detail('two-agents');
    assert.deepEqual(d.versions.map((v) => [v.number, v.agent, v.note, v.demoOk]), [[2, BEN, 'a better title', true], [1, ANN, 'the story', true]]);
  });

  test('both read version 1 and save at the same time: one of them wins, the other is told', async () => {
    good(await create('race', guideApp()));
    const both = await Promise.all([ANN, BEN].map((agent) => update('race', 1, { agent, change: { set: { title: `by ${agent}` } } })));
    assert.deepEqual(both.map((r) => r.ok).sort(), [false, true], 'the demo of the second one was played before the first one was saved');
    const [won, lost] = both[0].ok ? both : [both[1], both[0]];
    assert.equal(bad(lost).error, 'version_conflict');
    const d = detail('race');
    assert.deepEqual([d.scenario.version, d.versions.length, d.scenario.title], [2, 2, good(won).scenario.title]);
  });

  test('two that create the same name at the same time: there is one scenario, with one version', async () => {
    const both = await Promise.all([create('twins', guideApp()), create('twins', guideGame(), { agent: BEN })]);
    assert.deepEqual(both.map((r) => r.ok).sort(), [false, true]);
    assert.equal(bad(both.find((r) => !r.ok) as S.Refusal).error, 'name_taken');
    assert.equal(detail('twins').versions.length, 1);
    assert.equal(bad(await create('twins', guideApp())).error, 'name_taken');
  });
});

test('② an old version runs as it always did, with the objects it was saved with', async () => {
  const { scenario, objects } = sample('haiku-station');
  good(put(objects));
  const first = good(await create('station', scenario));
  assert.deepEqual([first.missing, first.moved, first.scenario.objects], [[], [], objects.length]);
  const result = rehearse(detail('station').version.doc);

  // the hero is drawn anew and one object is new; the next version takes both, and says so
  const hero = objects.find((o) => o.name === (scenario as GameDoc).cast.hero.look) as LookObject;
  good(put([{ ...hero, label: 'drawn again' }]));
  const second = good(await update('station', 1, { change: { set: { title: 'Station two' } } }));
  assert.deepEqual(second.moved, [{ name: hero.name, from: 1, to: 2 }]);
  const labelOf = (version: number) => detail('station', version).version.objects.find((o) => o.name === hero.name)?.label;
  assert.deepEqual([labelOf(1), labelOf(2)], [hero.label, 'drawn again']);

  const old = detail('station', 1).version;
  assert.deepEqual([old.number, old.doc, old.objects.length, old.missing], [1, scenario, objects.length, []]);
  assert.deepEqual(rehearse(old.doc), result);
  assert.equal(detail('station', '2').version.number, 2, 'a number from an address is text');
  for (const v of ['0', '3', 'two', '1.5', '']) assert.equal(bad(S.scenarioDetail(WS, 'station', v)).error, 'version_not_found', v);
});

describe('③ a version written as a change', () => {
  test('one scene takes the place of the one with its id, a new one goes to the end, and what stands beside them changes as a whole', async () => {
    const doc = guideGame();
    good(await create('parts', doc));
    const calm = { ...cave(doc), name: 'Calm beach' };
    const pier: Scene = { id: 'pier', map: ['##########', ...Array(5).fill('#........#'), '####D#####'], doors: [{ at: [4, 6], to: 'beach', arrive: [4, 1] }] };
    const r = good(await update('parts', 1, { change: { scenes: [pier, calm], set: { about: null, goal: 'Reach the light' } } }));
    const now = r.doc as GameDoc;
    assert.deepEqual(now.scenes.map((s) => [s.id, s.name]), [['field', '들판'], ['beach', 'Calm beach'], ['tower', '등대'], ['pier', undefined]]);
    assert.deepEqual([now.scenes[0], now.scenes[2]], [doc.scenes[0], doc.scenes[2]], 'the others stay as they were');
    assert.deepEqual([now.goal, 'about' in now, r.scenario.about, r.scenario.places], ['Reach the light', false, undefined, 4]);

    const without = good(await update('parts', 2, { change: { remove: ['pier'] } }));
    assert.deepEqual((without.doc as GameDoc).scenes.map((s) => s.id), ['field', 'beach', 'tower']);
  });

  test('an app: screens the same way', async () => {
    const doc = guideApp();
    good(await create('shop', doc));
    const done = { ...doc.screens[1], name: 'Finished' };
    const r = good(await update('shop', 1, { change: { scenes: [done] } }));
    assert.deepEqual((r.doc as AppDoc).screens.map((s) => s.name), ['주문', 'Finished']);
    assert.deepEqual([r.scenario.device, r.scenario.kind], ['hub', 'app']);
  });

  test('a change that has no place is refused, and says why', async () => {
    const at = detail('parts').scenario.version;
    const tries: [S.UpdateInput['change'], string, RegExp][] = [
      [{ remove: ['moon'] }, 'scene_not_found', /"moon"/],
      [{ remove: 'field' }, 'invalid_change', /배열/],
      [{ scenes: { id: 'field' } }, 'invalid_change', /배열/],
      [{ scenes: [{ name: 'no id' }] }, 'invalid_change', /id/],
      [{ scenes: [{ id: 'field' }], remove: ['field'] }, 'invalid_change', /함께/],
      [{ set: ['title'] }, 'invalid_change', /객체/],
      [{ set: { scenes: [] } }, 'invalid_change', /remove_scenes/],
      [{ set: { kind: 'app' } }, 'invalid_change', /새 이름/],
      [{ set: { title: null } }, 'scenario_refused', /problems/],
    ];
    for (const [change, code, why] of tries) {
      const r = bad(await update('parts', at, { change }));
      assert.equal(r.error, code, JSON.stringify(change));
      assert.match(r.message, why);
    }
    assert.equal(detail('parts').scenario.version, at);
  });

  test('the whole document again is a change too; nothing different is not', async () => {
    const at = detail('parts').scenario.version;
    const { doc } = detail('parts').version;
    assert.equal(bad(await update('parts', at, { doc })).error, 'nothing_changed');
    assert.equal(bad(await update('parts', at)).error, 'nothing_changed');
    assert.equal(bad(await update('parts', at, { doc: guideApp() })).error, 'kind_changed');
    good(put([square('keeper')]));
    assert.deepEqual(good(await update('parts', at)).moved, [{ name: 'keeper', from: null, to: 1 }], 'the same document with a new drawing is a new version');
    assert.equal(good(await update('parts', at + 1, { doc: { ...doc, title: 'All of it' } })).scenario.title, 'All of it');
  });
});

describe('④ what is refused writes nothing', () => {
  test('a broken document: where and why, in the language of whoever asked', async () => {
    const before = [count('scenarios'), count('scenario_versions'), gen()];
    const broken = guideGame();
    broken.scenes[0].map[4] = '#.......#';
    const r = bad(await create('broken', broken));
    assert.deepEqual([r.status, r.error, r.extra?.problems], [400, 'scenario_refused', ['field: 5째 줄이 10칸이 아니라 9칸']]);
    const en = bad(await withLang('en', () => create('broken', broken)));
    assert.deepEqual(en.extra?.problems, ['field: row 5 has 9 cells, not 10']);
    for (const doc of [null, 'text', [], { kind: 'film' }]) assert.equal(bad(await create('broken', doc)).error, 'scenario_refused');
    assert.equal(bad(await create('broken', { ...guideGame(), demo: Array(60).fill('wait 10') })).error, 'scenario_refused', 'a demo of ten minutes');
    assert.deepEqual([count('scenarios'), count('scenario_versions'), gen()], before);
    assert.equal(bad(S.scenarioDetail(WS, 'broken')).error, 'scenario_not_found');
  });

  test('a demo that stops half way does not stand in the way: it is saved, with where and why', async () => {
    const r = good(await create('stops', { ...guideGame(), demo: ['touch shell', 'touch lamp'] }));
    assert.deepEqual(r.scenario.demo, { ok: false, at: 2, cmd: 'touch lamp', why: ['notInScene'], seen: ['field'], secs: r.scenario.demo?.secs });
    assert.deepEqual(detail('stops').versions.map((v) => v.demoOk), [false]);
    const none = good(await create('silent', { ...guideApp(), demo: undefined }));
    assert.deepEqual([none.scenario.demo, detail('silent').versions[0].demoOk], [null, null]);
  });

  test('names, notes, and the workspace', async () => {
    for (const name of ['', 'a', 'Two', 'two words', '-two', 'two-', 'zwölf', 'x'.repeat(61), '../up']) assert.equal(bad(await create(name, guideApp())).error, 'invalid_name', name);
    assert.equal(bad(await create('note', guideApp(), { note: 'x'.repeat(S.NOTE_LIMIT + 1) })).error, 'invalid_note');
    assert.equal(bad(await create('note', guideApp(), { note: 7 })).error, 'invalid_note');
    assert.equal(good(await create('a1', guideApp(), { note: '   ' })).scenario.name, 'a1');
    assert.equal(detail('a1').version.note, null);
    assert.equal(bad(await create('x1', guideApp(), { ws: 'nowhere' })).error, 'workspace_not_found');
    assert.equal(bad(await update('nobody', 1)).error, 'scenario_not_found');
    assert.equal(bad(S.listScenarios('nowhere')).error, 'workspace_not_found');
  });

  test('an archived scenario can be run and read, not changed; its name stays taken', async () => {
    good(await create('old-story', guideApp()));
    const put = good(S.setArchived(WS, 'old-story', true)).scenario;
    assert.ok(put.archivedAt);
    assert.equal(good(S.setArchived(WS, 'old-story', true)).scenario.archivedAt, put.archivedAt, 'twice is once');
    assert.equal(bad(await update('old-story', 1, { change: { set: { title: 'New' } } })).error, 'scenario_archived');
    assert.deepEqual(bad(await create('old-story', guideApp())).extra, { version: 1, archived: true });
    assert.equal(detail('old-story').version.number, 1);

    const names = (archived: boolean) => good(S.listScenarios(WS, { archived })).scenarios.map((s) => s.name);
    assert.ok(!names(false).includes('old-story'));
    assert.equal(names(true).at(-1), 'old-story');
    assert.equal(good(S.listScenarios(WS)).archived, 1, 'the list says how many it leaves out');

    assert.equal(good(S.setArchived(WS, 'old-story', false)).scenario.archivedAt, null);
    good(await update('old-story', 1, { change: { set: { title: 'New' } } }));
    assert.equal(names(false)[0], 'old-story', 'the last one saved is the first in the list');
    assert.equal(bad(S.setArchived(WS, 'old-story', 'yes')).error, 'invalid_request');
    assert.equal(bad(S.setArchived(WS, 'nobody', true)).error, 'scenario_not_found');
  });

  test('taken away while its next demo was playing: nothing is saved into the archive', async () => {
    good(await create('taken-away', guideApp()));
    const saving = update('taken-away', 1, { change: { set: { title: 'New' } } });
    good(S.setArchived(WS, 'taken-away', true));
    assert.equal(bad(await saving).error, 'scenario_archived');
    assert.equal(detail('taken-away').scenario.version, 1);
  });
});

test('⑤ nobody sees the scenarios and objects of another workspace', async () => {
  good(put([square('lantern', '#ff0000')]));
  good(S.putObjects({ ws: 'elsewhere', agent: 'elsewhere-p-x', objects: [square('lantern', '#00ff00')] }));
  const doc = room([], { things: [{ cast: 'lamp', id: 'lamp', at: [7, 3] }] });
  doc.cast.lamp.look = 'lantern';
  good(await create('lantern-room', doc));
  assert.equal(bad(S.scenarioDetail('elsewhere', 'lantern-room')).error, 'scenario_not_found');
  assert.deepEqual(good(S.listScenarios('elsewhere')), { ok: true, scenarios: [], archived: 0 });
  assert.equal(bad(await update('lantern-room', 1, { ws: 'elsewhere' })).error, 'scenario_not_found');

  const theirs = good(await create('lantern-room', doc, { ws: 'elsewhere', agent: 'elsewhere-p-x' }));
  assert.equal(theirs.scenario.version, 1, 'the same name is another scenario there');
  const color = (ws: string) => (detail('lantern-room', undefined, ws).version.objects.find((o) => o.name === 'lantern') as Extract<LookObject, { how: 'pixels' }>).palette.a;
  assert.deepEqual([color(WS), color('elsewhere')], ['#ff0000', '#00ff00']);
  assert.deepEqual(good(S.listObjects('elsewhere', { limit: 10 })).objects.map((o) => o.line.name), ['lantern']);
});

describe('⑥ objects', () => {
  test('a change is a new version, the same again is not', () => {
    assert.deepEqual(good(put([square('stone'), square('leaf')])).objects, [{ name: 'stone', version: 1, what: 'new' }, { name: 'leaf', version: 1, what: 'new' }]);
    // the same drawing with its keys in another order
    const { poses, ...rest } = square('stone') as Extract<LookObject, { how: 'pixels' }>;
    assert.deepEqual(good(put([{ poses, ...rest }, square('leaf', '#33aa33')])).objects, [{ name: 'stone', version: 1, what: 'same' }, { name: 'leaf', version: 2, what: 'changed' }]);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM scenario_objects WHERE workspace_id = ? AND name IN ('stone', 'leaf')").pluck().get(WS), 3);
  });

  test('a drawing of another agent is replaced only on purpose — all of a call or none of it', () => {
    const r = bad(put([square('new-one'), square('stone', '#ffffff')], { agent: BEN }));
    assert.deepEqual([r.status, r.error, r.extra?.taken], [409, 'object_taken', [{ name: 'stone', agent: ANN, version: 1 }]]);
    assert.equal(good(S.listObjects(WS, { names: ['new-one'], limit: 5 })).objects.length, 0, 'the other one of the call was written');
    assert.deepEqual(good(put([square('stone')], { agent: BEN })).objects[0].what, 'same', 'the same drawing takes nothing from anybody');
    assert.deepEqual(good(put([square('stone', '#ffffff')], { agent: BEN, replace: ['stone'] })).objects, [{ name: 'stone', version: 2, what: 'changed' }]);
    assert.equal(bad(put([square('stone', '#eeeeee')])).error, 'object_taken', 'now it is the other one’s');
  });

  test('where a drawing comes from is kept with it, also when it is changed', () => {
    const source = () => good(S.listObjects(WS, { names: ['cloud'], limit: 1 })).objects[0].line;
    good(put([square('cloud')], { source: ' drawn by hand ' }));
    assert.deepEqual([source().source, source().version], ['drawn by hand', 1]);
    good(put([square('cloud', '#dddddd')]));
    assert.deepEqual([source().source, source().version], ['drawn by hand', 2]);
    good(put([square('cloud', '#dddddd')], { source: 'a pack under CC0' }));
    assert.deepEqual([source().source, source().version], ['a pack under CC0', 3]);
    assert.equal(bad(put([square('cloud')], { source: 'x'.repeat(S.SOURCE_LIMIT + 1) })).error, 'invalid_source');
  });

  test('a broken drawing: all of its mistakes, and none of the call is written', () => {
    const before = count('scenario_objects');
    const r = bad(put([square('fine'), { name: 'sign', how: 'pixels', palette: { a: '#111111' }, poses: { idle: [['aa', 'am']] } }]));
    assert.deepEqual([r.error, r.extra?.problems], ['objects_refused', ['sign.idle[0]: 색이 없는 글자 m']]);
    assert.equal(bad(put('crab')).error, 'objects_refused');
    assert.equal(bad(put([])).error, 'objects_required');
    assert.equal(count('scenario_objects'), before);
  });

  test('cells of a PNG: the picture has to be in the image store, be a PNG and hold every cell', async () => {
    const { scenario, objects } = sample('our-game');
    const cells = (image: string) => objects.map((o) => (o.how === 'sheet' ? { ...o, image } : o));
    const missing = bad(put(cells('img_nowhere')));
    assert.match((missing.extra?.problems as string[])[0], /^grass\.image: 허브에 없는 이미지 "img_nowhere"/);

    const upload = async (raw: Buffer) => {
      const p = await processImage(raw);
      assert.ok(p.ok);
      storeImage(p.img, { ws: WS });
      return p.img.id;
    };
    const small = await upload(await sharp({ create: { width: 32, height: 16, channels: 4, background: '#336699' } }).png().toBuffer());
    const sheet = (more: object) => [{ name: 'wide', how: 'sheet', image: small, cell: [16, 16], poses: { idle: [[0, 0], [1, 0]] }, ...more }];
    assert.deepEqual(bad(put(sheet({ poses: { idle: [[1, 0], [2, 0]] } }))).extra?.problems, ['wide.idle[1]: 칸 [2, 0] 이 그림 밖이다 — 그림은 32×16점']);
    assert.deepEqual(bad(put(sheet({ cell: [16, 17] }))).extra?.problems?.toString().match(/그림 밖/g)?.length, 2);
    const photo = await upload(await sharp({ create: { width: 32, height: 16, channels: 3, background: '#336699' } }).jpeg().toBuffer());
    assert.deepEqual(bad(put(sheet({ image: photo }))).extra?.problems, ['wide.image: PNG 여야 한다 — 이 이미지는 image/jpeg']);
    assert.deepEqual(good(put(sheet({}))).objects[0].what, 'new');

    const tiles = await upload(readFileSync(join(__dirname, '..', 'src', 'scenarios', 'samples', 'tiles.png')));
    good(put(cells(tiles)));
    const saved = good(await create('our-game', scenario));
    assert.deepEqual([saved.missing, saved.scenario.objects, saved.scenario.places, saved.review.demo?.ok], [[], 28, 8, true]);
  });

  test('the list: by name, a part of a name or a label, and in pieces', () => {
    const all = good(S.listObjects(WS, { limit: 500 }));
    const names = all.objects.map((o) => o.line.name);
    assert.deepEqual([names, all.total, all.more], [[...names].sort(), names.length, false]);
    assert.deepEqual(all.objects.find((o) => o.line.name === 'grass')?.line.size, [16, 16]);
    const first = good(S.listObjects(WS, { limit: 3 }));
    const next = good(S.listObjects(WS, { limit: 3, after: first.objects[2].line.name }));
    assert.deepEqual([first.more, [...first.objects, ...next.objects].map((o) => o.line.name)], [true, names.slice(0, 6)]);
    assert.deepEqual(good(S.listObjects(WS, { find: ' 풀밭 ', limit: 9 })).objects.map((o) => o.line.name), ['grass']);
    const leaf = good(S.listObjects(WS, { names: ['leaf'], limit: 9 })).objects[0];
    assert.deepEqual([leaf.line.version, leaf.line.poses, leaf.object], [2, { idle: 1 }, square('leaf', '#33aa33')]);
  });
});

test('⑦ the page hears of every save and every move into or out of the archive', async () => {
  const from = gen();
  good(await create('heard', guideApp()));
  assert.equal(gen(), from + 1);
  good(await update('heard', 1, { change: { set: { title: 'Again' } } }));
  assert.equal(gen(), from + 2);
  bad(await update('heard', 1, { change: { set: { title: 'Too late' } } }));
  assert.equal(gen(), from + 2, 'a refusal is no news');
  good(S.setArchived(WS, 'heard', true));
  assert.equal(gen(), from + 3);
});

test('⑧ the parts of one story: every list says which it is, as of the newest version, and reads a document only once', async () => {
  const part = (n: number, name = 'The coast') => ({ name, part: n });
  assert.deepEqual(good(await create('coast-1', { ...guideGame(), series: part(1) })).scenario.series, part(1));
  good(await create('coast-2', { ...guideApp(), series: part(2) }));
  good(await create('inland', { ...guideApp(), about: 'not one of the "series"' }));
  const names = ['coast-1', 'coast-2', 'inland'];
  /** what the list says, and how often it has looked into documents for it */
  const listed = () => {
    const prepare = sqlite.prepare;
    const read: string[] = [];
    sqlite.prepare = ((text: string) => (/json_extract\(doc/.test(text) && read.push(text), prepare.call(sqlite, text))) as typeof sqlite.prepare;
    try {
      const { scenarios } = good(S.listScenarios(WS));
      return [names.map((n) => scenarios.find((s) => s.name === n)?.series), read.length];
    } finally {
      sqlite.prepare = prepare;
    }
  };
  // what was written in a transaction is read again after it: it could have been taken back
  assert.deepEqual([listed(), listed()], [[[part(1), part(2), undefined], 1], [[part(1), part(2), undefined], 0]]);

  good(await update('coast-2', 1, { change: { set: { series: part(3, 'Two coasts') } } }));
  good(await update('coast-1', 1, { change: { set: { series: null } } }));
  assert.deepEqual([listed(), listed()], [[[undefined, part(3, 'Two coasts'), undefined], 1], [[undefined, part(3, 'Two coasts'), undefined], 0]]);
  assert.deepEqual(S.hubScenarios().scenarios.filter((s) => s.series).map((s) => [s.workspace, s.name, s.series]), [[WS, 'coast-2', part(3, 'Two coasts')]]);
  const old = detail('coast-1', 1);
  assert.deepEqual([old.version.doc.series, 'series' in old.scenario], [part(1), false], 'the head is about the newest version, the document is the one of then');
});
