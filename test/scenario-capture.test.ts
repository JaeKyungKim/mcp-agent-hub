// A person captures a moment, an agent opens it by its number (src/scenarios/captures.ts · POST …/captures · get_scenario with capture).
//   ① the number leads to the same picture, scene and state — with the file tools and with get_scenario
//   ② without a picture the moment is the file; the hub draws a game itself
//   ③ whose file it is, and that a person captured it, in the language of the hub
//   ④ the state is whole: playing on from it ends where the demo ends — also from one that was captured before the engine got new fields
//   ⑤ what is no moment of that scene, or too large, or has no room, leaves nothing behind
//   ⑥ what was typed goes when the person deletes the file
import './setup-testdb';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import { adminDeleteFile, adminDeleteVersion, filesConfig, getFileById, latestVersion } from '../src/files/store';
import { newApp, newGame, pilot, step, tap, tell, type, type AppState, type GameDoc, type GameState, type Memory } from '../src/scenarios/engine';
import { show } from '../src/scenarios/shown';
import type { CaptureReply, CaptureRequest } from '../src/scenarios/wire';
import { callsIn, type Json } from './scenario-client';
import { guideApp, sample } from './scenario-kit';
import { playedOn } from './scenario-past';
import { tempDir } from './temp-dir';

const dir = tempDir('mcphub-captures-');
process.env.HUB_FILES_DIR = dir;
const { open, close, good, bad } = callsIn('cp');
const [ANN, BEN] = ['cp-p-ann', 'cp-p-ben'];
let app: FastifyInstance;
const post = (name: string, payload: unknown, o: { ws?: string; headers?: Record<string, string> } = {}) =>
  app.inject({ method: 'POST', url: `/workspaces/${o.ws ?? 'cp'}/scenarios/${name}/captures`, payload: payload as never, headers: o.headers });
async function captured(name: string, body: CaptureRequest, headers?: Record<string, string>): Promise<CaptureReply> {
  const r = await post(name, body, { headers });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
}

/** What a person has on the screen half way through a game */
function played(doc: GameDoc, orders: number, st = newGame(doc)): GameState {
  let at = 0;
  let mem: Memory = { fast: true };
  while (at < orders && !st.over) {
    const next = pilot(doc, st, doc.demo![at], mem);
    assert.ok(!('stuck' in next), JSON.stringify(next));
    if ('done' in next) {
      at += 1;
      mem = { fast: true };
    } else step(doc, st, next);
  }
  return st;
}
const game = sample('opus-station') as { scenario: GameDoc; objects: Json[] };
const picture = async (n = 1): Promise<Buffer> => sharp({ create: { width: 768, height: 624, channels: 3, background: { r: 10, g: 20 * n, b: 30 } } }).png().toBuffer();
const points = async (png: Buffer) => (await sharp(png).raw().toBuffer()).toString('hex');
/** Everything a capture could leave behind */
const left = () => [
  ...['hub_files', 'hub_file_versions', 'scenario_captures'].map((t) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n),
  readdirSync(dir, { recursive: true }).filter((f) => f !== 'tmp').length,
];

before(async () => {
  await open();
  app = await buildApiApp();
  await app.ready();
  for (const laptop of ['ann', 'ben']) await good('register_agent', { project: 'p', laptop });
  await good('put_scenario_objects', { from_agent_id: ANN, objects: game.objects });
  await good('create_scenario', { from_agent_id: ANN, name: 'station', scenario: game.scenario });
  await good('update_scenario', { from_agent_id: BEN, name: 'station', base_version: 1, set: { title: 'Two' } });
  await good('create_scenario', { from_agent_id: BEN, name: 'shop', scenario: guideApp() });
});
after(async () => {
  await close();
  await app.close();
});

describe('① by its number', () => {
  const st = played(game.scenario, 3);
  const place = st.scene;
  let c: CaptureReply;
  let png: Buffer;
  before(async () => {
    png = await picture();
    c = await captured('station', { version: 1, place, state: st, png: png.toString('base64') }, { 'accept-language': 'en' });
  });

  test('the answer is what the page was promised', () => {
    const { fileId, createdAt, ...rest } = c;
    assert.match(fileId, /^f_[0-9a-f]{16}$/);
    assert.match(createdAt, /^\d{4}-.*Z$/);
    assert.deepEqual(rest, { fileName: `station-v1-${place}.png`, version: 1, place });
  });

  test('the file tools give the same picture; it is the agent’s, and a person captured it', async () => {
    const { facts } = await good('list_files', { from_agent_id: BEN });
    const f = facts.files.find((x: Json) => x.file_id === c.fileId);
    assert.deepEqual([f.name, f.scope, f.owner, f.latest_version], [c.fileName, 'workspace', ANN, 1]);
    assert.equal(f.note, `사람이 대시보드에서 캡처했습니다 — 시나리오 station · 1판 · 장면 ${place}. 그 순간의 장면과 상태 = get_scenario(capture="${c.fileId}")`, 'in the language of the hub, not of the browser');
    const { download_url } = (await good('request_file_download', { from_agent_id: BEN, file_id: c.fileId })).facts;
    const got = await app.inject({ method: 'GET', url: new URL(download_url).pathname });
    assert.equal(got.statusCode, 200);
    assert.equal(await points(got.rawPayload), await points(png));
  });

  test('get_scenario opens the scene as it was, in the version it was captured in', async () => {
    const { facts, texts, images } = await good('get_scenario', { capture: c.fileId });
    assert.deepEqual([facts.name, facts.version.number, facts.version.newest, facts.version.agent], ['station', 1, 2, ANN]);
    const { captured_at, status, last, ...rest } = facts.capture;
    assert.deepEqual(rest, { file_id: c.fileId, file_name: c.fileName, picture: 'captured', scene: place, hero_at: `[${Math.floor(st.hero.x)}, ${Math.floor(st.hero.y)}]` });
    assert.equal(captured_at, c.createdAt);
    assert.match(status, /^하트 \d/);
    assert.deepEqual(last, st.log.slice(-5).map((l) => `${l.scene}: ${tell(l.note)}`));
    assert.ok(last.length > 1);
    const [, scene, state] = /^# scene \S+\n([\s\S]*)\n# state\n([\s\S]*)$/.exec(texts[0]) ?? [];
    assert.deepEqual(JSON.parse(scene), game.scenario.scenes.find((s) => s.id === place));
    const { log: _log, ...rest2 } = JSON.parse(JSON.stringify(st));
    assert.deepEqual(JSON.parse(state), rest2);
    assert.equal(await points(images[0]), await points(png));
    assert.equal((await good('get_scenario', { capture: c.fileId, name: 'station' })).facts.name, 'station');
  });

  test('not from another workspace, not under another name, and not a file that is no capture', async () => {
    const other = callsIn('cp2');
    await other.open();
    await other.good('register_agent', { project: 'p', laptop: 'eve' });
    assert.equal((await other.bad('get_scenario', { capture: c.fileId })).error, 'capture_not_found');
    await other.close();
    assert.deepEqual(await bad('get_scenario', { capture: c.fileId, name: 'shop' }).then((r) => [r.error, r.name]), ['capture_not_found', 'station']);
    assert.equal((await bad('get_scenario', { capture: 'f_0000000000000000' })).error, 'capture_not_found');
    assert.equal((await bad('get_scenario', {})).error, 'name_required');
  });
});

describe('② without a picture', () => {
  test('a game: the file is the moment, and the hub draws it', async () => {
    const st = played(game.scenario, 2);
    const c = await captured('station', { version: 2, place: st.scene, state: st, png: null });
    assert.equal(c.fileName, `station-v2-${st.scene}.json`);
    const kept = JSON.parse(readFileSync(join(dir, latestVersion(c.fileId)!.id), 'utf8'));
    assert.deepEqual(kept, { scenario: 'station', version: 2, place: st.scene, capturedAt: c.createdAt, state: JSON.parse(JSON.stringify(st)) });
    const { facts, images } = await good('get_scenario', { capture: c.fileId });
    assert.equal(facts.capture.picture, 'drawn by the hub');
    const { png } = await show({ doc: game.scenario, objects: game.objects }, { only: '', stopped: st });
    assert.ok(images[0].equals(png!), 'it is another picture than the one of that moment');
  });

  test('an app: what the person typed, what was on the screen, and no picture', async () => {
    const doc = guideApp();
    const st = newApp(doc);
    for (const r of [tap(doc, st, 'plus'), type(doc, st, 'memo', '봉투는 둘로'), tap(doc, st, 'ask')]) assert.ok(r.ok);
    const c = await captured('shop', { version: 1, place: 'shop', state: st, png: null });
    const { facts, texts, images } = await good('get_scenario', { capture: c.fileId });
    assert.deepEqual([facts.capture.picture, facts.capture.scene, facts.capture.status, images.length], [null, 'shop', '담은 빵 1 · 합계 3000 · 확인 창 열림', 0]);
    assert.ok(texts[0].includes('# 그때의 화면\n소금빵 1개, 3,000원입니다\n[취소 → no] · [주문 → yes]\n# scene shop\n'), texts[0].slice(0, 600));
    assert.equal(JSON.parse(texts[0].split('\n# state\n')[1]).data.memo, '봉투는 둘로');
  });

  test('a long state comes in pieces, the picture with the first of them', async () => {
    const doc = guideApp();
    const st = newApp(doc);
    st.data.orders = Array.from({ length: 200 }, (_, i) => ({ what: `${i} ${'빵'.repeat(200)}`, note: '', state: '준비 중' }));
    const c = await captured('shop', { version: 1, place: 'shop', state: st, png: (await picture(2)).toString('base64') });
    let whole = '';
    let offset: number | null = 0;
    let pictures = 0;
    while (offset !== null) {
      const r: Awaited<ReturnType<typeof good>> = await good('get_scenario', { capture: c.fileId, offset });
      whole += r.texts[0];
      pictures += r.images.length;
      offset = r.facts.text.next_offset;
    }
    assert.ok(whole.length > 40_000);
    assert.deepEqual([JSON.parse(whole.split('\n# state\n')[1]).data.orders.length, pictures], [200, 1]);
  });
});

test('④ playing on from what was kept ends where the demo ends', async () => {
  const doc = game.scenario;
  const half = played(doc, 4);
  const c = await captured('station', { version: 1, place: half.scene, state: half, png: null });
  const kept = JSON.parse((sqlite.prepare('SELECT state FROM scenario_captures WHERE file_id = ?').get(c.fileId) as { state: string }).state) as GameState;
  const rest = { ...doc, demo: doc.demo!.slice(4) };
  assert.deepEqual(JSON.parse(JSON.stringify(played(rest, 99, kept))), JSON.parse(JSON.stringify(played(doc, 99))));
});

test('④ a moment as an older page sends it is taken, opened and played on', async () => {
  const past = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'scenario-past.json'), 'utf8')) as { moments: { name: string; at: number; state: GameState; end: { end: string } }[] };
  const { state, at, end } = past.moments.find((m) => m.name === 'our-game' && m.state.queue.length)!;
  const doc = sample('our-game').scenario as GameDoc;
  await good('create_scenario', { from_agent_id: ANN, name: 'harbour', scenario: doc });
  const c = await captured('harbour', { version: 1, place: state.scene, state, png: null });
  const { texts, images } = await good('get_scenario', { capture: c.fileId });
  assert.equal(images.length, 1);
  const { log: _log, ...rest } = state;
  assert.deepEqual(JSON.parse(texts[0].split('\n# state\n')[1]), rest);
  const kept = JSON.parse((sqlite.prepare('SELECT state FROM scenario_captures WHERE file_id = ?').get(c.fileId) as { state: string }).state) as GameState;
  assert.equal(playedOn(doc, kept, at).end, end.end);
  // what the engine has always had is not optional, and what it got later is looked at when it is there
  for (const wrong of [{ ...state, seed: undefined }, { ...state, waits: {} }, { ...state, demo: 'yes' }, { ...state, waits: [null] }])
    assert.equal((await post('harbour', { version: 1, place: state.scene, state: wrong, png: null })).statusCode, 400, JSON.stringify(Object.keys(wrong)));
});

test('an archived scenario can still be captured', async () => {
  const doc = guideApp();
  await good('create_scenario', { from_agent_id: ANN, name: 'old', scenario: doc });
  assert.equal((await app.inject({ method: 'POST', url: '/workspaces/cp/scenarios/old/archive', payload: { archived: true } })).statusCode, 200);
  assert.ok((await captured('old', { version: 1, place: 'shop', state: newApp(doc), png: null })).fileId);
});

describe('⑤ what leaves nothing behind', () => {
  const doc = game.scenario;
  const st = JSON.parse(JSON.stringify(played(doc, 1))) as GameState;
  const ok = (more: Json = {}): Json => ({ version: 1, place: st.scene, state: st, png: null, ...more });
  const web = newApp(guideApp());

  test('a request that is none', async () => {
    const jpeg = (await sharp(await picture()).jpeg().toBuffer()).toString('base64');
    const cases: [string, unknown, number, string][] = [
      ['nobody', ok(), 404, 'scenario_not_found'],
      ['station', ok({ version: 9 }), 404, 'version_not_found'],
      ['station', [], 400, 'invalid_capture'],
      ['station', ok({ version: '1' }), 400, 'invalid_capture'],
      ['station', ok({ place: 'moon' }), 400, 'invalid_capture'],
      ['station', ok({ place: doc.scenes.find((s) => s.id !== st.scene)!.id }), 400, 'invalid_capture'],
      ['station', ok({ state: null }), 400, 'invalid_capture'],
      ['station', ok({ state: { ...st, hero: undefined } }), 400, 'invalid_capture'],
      ['station', ok({ state: { ...st, foes: {} } }), 400, 'invalid_capture'],
      ['station', ok({ state: { ...st, things: [{ id: 'x', cast: 'nobody', look: 'x', x: 1, y: 1 }] } }), 400, 'invalid_capture'],
      ['station', ok({ state: { ...st, log: [{ note: ['no such word'] }] } }), 400, 'invalid_capture'],
      ['station', ok({ state: web }), 400, 'invalid_capture'],
      ['shop', { version: 1, place: 'shop', state: { ...web, screen: 'done' }, png: null }, 400, 'invalid_capture'],
      ['shop', { version: 1, place: 'shop', state: { ...web, data: [] }, png: null }, 400, 'invalid_capture'],
      ['station', ok({ png: undefined }), 400, 'invalid_capture'],
      ['station', ok({ png: 'data:image/png;base64,AAAA' }), 400, 'invalid_capture'],
      ['station', ok({ png: jpeg }), 400, 'invalid_capture'],
      ['station', ok({ png: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') }), 400, 'invalid_capture'],
      ['shop', { version: 1, place: 'shop', state: { ...web, data: { ...web.data, memo: 'x'.repeat(1_000_001) } }, png: null }, 413, 'capture_too_large'],
      ['station', ok({ png: 'A'.repeat(9 * 1024 * 1024) }), 413, 'capture_too_large'],
    ];
    const before = left();
    for (const [name, body, status, error] of cases) {
      const r = await post(name, body);
      assert.deepEqual([r.statusCode, r.json().error], [status, error], `${JSON.stringify(body).slice(0, 200)} → ${r.body.slice(0, 200)}`);
      assert.match(r.json().message, /[가-힣]/);
    }
    assert.deepEqual(left(), before);
    const en = await post('station', ok({ png: 'A'.repeat(9 * 1024 * 1024) }), { headers: { 'accept-language': 'en' } });
    assert.deepEqual(en.json(), { error: 'capture_too_large', message: 'The capture is too large — 8 MB for the picture and the state together, 1000000 characters for the state.' });
    assert.equal((await post('station', ok(), { ws: 'cp2' })).json().error, 'scenario_not_found');
  });

  test('no room in the store', async () => {
    const before = left();
    process.env.HUB_FILES_WORKSPACE_BYTES = '1000';
    try {
      const r = await post('station', ok());
      assert.deepEqual([r.statusCode, r.json().error], [507, 'storage_full']);
    } finally {
      delete process.env.HUB_FILES_WORKSPACE_BYTES;
    }
    assert.deepEqual(left(), before);
  });

  test('what does not belong to the moment is not kept', async () => {
    const c = await captured('station', ok({ state: { ...st, extra: 'x' } }));
    assert.equal('extra' in JSON.parse((sqlite.prepare('SELECT state FROM scenario_captures WHERE file_id = ?').get(c.fileId) as { state: string }).state), false);
  });
});

describe('⑥ the person deletes it', () => {
  const typed = async (): Promise<string> => {
    const doc = guideApp();
    const st: AppState = newApp(doc);
    type(doc, st, 'memo', 'only for you');
    return (await captured('shop', { version: 1, place: 'shop', state: st, png: null })).fileId;
  };
  const kept = (id: string) => (sqlite.prepare('SELECT COUNT(*) AS n FROM scenario_captures WHERE file_id = ?').get(id) as { n: number }).n;
  const second = (id: string) => {
    const [first] = sqlite.prepare('SELECT * FROM hub_file_versions WHERE file_id = ?').all(id) as Json[];
    sqlite.prepare("INSERT INTO hub_file_versions (id, file_id, version, base_version, status, size, sha256, uploaded_by, created_at) VALUES (?, ?, 2, 1, 'ready', 1, 'x', ?, ?)").run(`fv_${id}`, id, first.uploaded_by, first.created_at);
  };

  test('the whole file, or the version that was captured', async () => {
    for (const remove of [(id: string) => adminDeleteFile(getFileById(id)!, filesConfig()), (id: string) => adminDeleteVersion(getFileById(id)!, 1, filesConfig())])
      for (const more of [false, true]) {
        const id = await typed();
        if (more) second(id);
        assert.equal(kept(id), 1);
        assert.ok(remove(id).ok);
        assert.equal(kept(id), 0, 'what they typed is still there');
        assert.equal((await bad('get_scenario', { capture: id })).error, 'capture_not_found');
      }
  });

  test('not when only a later version of the file is deleted', async () => {
    const id = await typed();
    second(id);
    assert.ok(adminDeleteVersion(getFileById(id)!, 2, filesConfig()).ok);
    assert.equal(kept(id), 1);
    assert.match((await good('get_scenario', { capture: id })).texts[0], /only for you/);
  });
});
