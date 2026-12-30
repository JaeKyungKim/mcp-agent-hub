// The dashboard's addresses for scenarios (src/api/routes/scenarios.ts) — what src/scenarios/wire.ts promises, asked for the way the page does.
// Who may ask is in access-gate.test.ts and auth-gate.test.ts.
//   ① the list and one version, exactly as the promise says; what an agent wrote arrives as it wrote it
//   ② a page that has it already gets no body, until somebody saves
//   ③ a person archives and takes out again — and no address writes a scenario
//   ④ a refusal is { error, message } with its status, in the language of the page
//   ⑤ who put each object there and where the drawing comes from, as of that version
//   ⑥ every workspace in one list, each scenario with the name of its own — for whoever is signed in on the dashboard, and nobody else
//   ⑦ the pictures of the hub that an app shows, with their sizes
import './setup-testdb';
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApiApp } from '../src/api/index';
import { REST_ACCESS } from '../src/auth/access';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, revokeSession, SESSION_COOKIE } from '../src/auth/web-session';
import { sqlite } from '../src/db';
import * as S from '../src/scenarios/store';
import type { HubScenarios, ScenarioDetail, ScenarioList } from '../src/scenarios/wire';
import { guideApp, sample } from './scenario-kit';

const WS = 'rs';
const ANN = 'rs-p-ann';
let app: FastifyInstance;
const get = (path: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: `/workspaces/${WS}/scenarios${path}`, headers });
const post = (path: string, payload?: unknown, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url: `/workspaces/${WS}/scenarios${path}`, payload: payload as never, headers });
const saved = async (r: Promise<S.Saved | S.Refusal>) => {
  const s = await r;
  assert.ok(s.ok, JSON.stringify(s));
  return s;
};

/** A time of day the way SQLite writes it. The hub puts a Z behind those — not behind one that an agent wrote. */
const CLOCK = '2026-12-30 09:15:00';

before(async () => {
  sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(WS, WS);
  app = await buildApiApp();
  await app.ready();
  const { scenario, objects } = sample('opus-station');
  const put = S.putObjects({ ws: WS, agent: ANN, objects: objects.slice(1) });
  assert.ok(put.ok);
  await saved(S.createScenario({ ws: WS, name: 'station', agent: ANN, doc: scenario, note: 'first' }));
  const doc = guideApp();
  doc.data = { ...doc.data, memo: CLOCK };
  await saved(S.createScenario({ ws: WS, name: 'bread', agent: ANN, doc: { ...doc, about: undefined } }));
  await saved(S.updateScenario({ ws: WS, name: 'station', agent: 'rs-p-ben', base: 1, change: { set: { title: 'Again' } }, note: 'second' }));
});
after(() => app.close());

test('① the list: what the promise says of each scenario, the last one saved first', async () => {
  const r = await get('');
  assert.equal(r.statusCode, 200);
  const list = r.json<ScenarioList>();
  assert.deepEqual([list.archived, list.scenarios.map((s) => s.name)], [0, ['station', 'bread']]);
  const [station, bread] = list.scenarios;
  const { createdAt, updatedAt, demo, ...rest } = station;
  assert.deepEqual(rest, { name: 'station', kind: 'game', title: 'Again', about: sample('opus-station').scenario.about, version: 2, agent: 'rs-p-ben', places: 3, objects: 17, archivedAt: null });
  assert.ok(createdAt < updatedAt && /Z$/.test(updatedAt));
  assert.ok(demo?.ok && demo.secs > 5 && demo.seen.length === 3 && !('log' in demo));
  assert.deepEqual([bread.device, 'about' in bread, bread.objects, bread.demo?.ok], ['hub', false, 0, true]);
});

test('① one version: the document, its objects as they were, the names without a drawing, and every version there is', async () => {
  const { scenario, objects } = sample('opus-station');
  const d = (await get('/station?version=1')).json<ScenarioDetail>();
  assert.deepEqual(d.version.doc, scenario);
  assert.deepEqual([...d.version.objects].sort((a, b) => a.name.localeCompare(b.name)), objects.slice(1).sort((a, b) => a.name.localeCompare(b.name)));
  assert.deepEqual([d.version.number, d.version.note, d.version.agent, d.version.missing], [1, 'first', ANN, [objects[0].name]]);
  assert.deepEqual([d.scenario.version, d.scenario.title], [2, 'Again'], 'the head is always about the newest');
  assert.deepEqual(d.versions.map(({ createdAt: _at, ...v }) => v), [{ number: 2, agent: 'rs-p-ben', note: 'second', demoOk: true }, { number: 1, agent: ANN, note: 'first', demoOk: true }]);
  assert.equal((await get('/station')).json<ScenarioDetail>().version.number, 2, 'without a number the newest');

  const bread = (await get('/bread')).json<ScenarioDetail>();
  assert.equal((bread.version.doc as ReturnType<typeof guideApp>).data?.memo, CLOCK, 'the words of a scenario were changed on their way to the page');
});

test('② a page that has it already gets no body — until somebody saves', async () => {
  for (const path of ['', '/station', '/station?version=1']) {
    const first = await get(path);
    const tag = String(first.headers.etag);
    const again = await get(path, { 'if-none-match': tag });
    assert.deepEqual([again.statusCode, again.body], [304, ''], path);
  }
  const tags = async () => Promise.all(['', '?archived=1', '/station', '/station?version=1'].map(async (p) => (await get(p)).headers.etag));
  const before = await tags();
  assert.equal(new Set(before).size, 4, 'two answers share a tag');
  await saved(S.updateScenario({ ws: WS, name: 'bread', agent: ANN, base: 1, change: { set: { title: 'New' } } }));
  assert.equal((await tags()).filter((t, i) => t === before[i]).length, 0);
  assert.equal((await get('', { 'if-none-match': String(before[0]) })).json<ScenarioList>().scenarios[0].title, 'New');
});

test('③ a person archives a scenario and takes it out again', async () => {
  const away = await post('/bread/archive', { archived: true });
  assert.equal(away.statusCode, 200);
  assert.deepEqual(Object.keys(away.json()), ['scenario']);
  assert.ok(away.json().scenario.archivedAt);
  assert.deepEqual((await get('')).json<ScenarioList>().scenarios.map((s) => s.name), ['station']);
  const all = (await get('?archived=1')).json<ScenarioList>();
  assert.deepEqual([all.scenarios.map((s) => s.name), all.archived], [['station', 'bread'], 1]);
  assert.equal((await get('/bread')).statusCode, 200, 'it can still be run');
  assert.equal((await post('/bread/archive', { archived: false })).json().scenario.archivedAt, null);
  assert.equal((await get('')).json<ScenarioList>().scenarios.length, 2);

  const writing = Object.keys(REST_ACCESS).filter((k) => k.includes('/scenarios') && !k.startsWith('GET '));
  assert.deepEqual(writing.filter((k) => !/\/(?:archive|captures)$/.test(k)), [], 'an address writes scenarios — that is an agent’s, with its tools');
});

test('④ a refusal says what and why, with its status and in the language of the page', async () => {
  const cases: [Awaited<ReturnType<typeof get>>, number, string][] = [
    [await get('/nobody'), 404, 'scenario_not_found'],
    [await get('/station?version=9'), 404, 'version_not_found'],
    [await get('/station?version=one'), 404, 'version_not_found'],
    [await get('/station?version='), 404, 'version_not_found'],
    [await post('/nobody/archive', { archived: true }), 404, 'scenario_not_found'],
    [await post('/station/archive', { archived: 'yes' }), 400, 'invalid_request'],
    [await post('/station/archive'), 400, 'invalid_request'],
    [await app.inject({ method: 'GET', url: '/workspaces/nowhere/scenarios' }), 404, 'workspace_not_found'],
    [await app.inject({ method: 'GET', url: '/workspaces/nowhere/scenarios/station' }), 404, 'workspace_not_found'],
  ];
  for (const [r, status, error] of cases) {
    assert.deepEqual([r.statusCode, r.json().error], [status, error], r.body);
    assert.match(r.json().message, /[가-힣]/);
    assert.equal(r.headers.etag, undefined, 'a refusal is not kept by the page');
  }
  const en = await get('/nobody', { 'accept-language': 'en' });
  assert.equal(en.json().message, `Workspace ${WS} has no scenario "nobody".`);
});

test('⑤ who put each object there, and where the drawing comes from — as of that version', async () => {
  const { objects } = sample('opus-station');
  const version = async (n?: number) => (await get(`/station${n ? `?version=${n}` : ''}`)).json<ScenarioDetail>().version;
  const first = await version(1);
  assert.deepEqual(Object.keys(first.origins), first.objects.map((o) => o.name), 'one for each object that comes along, none for a name nobody has drawn');
  assert.ok(Object.values(first.origins).every((o) => o.agent === ANN && o.source === null));

  // Ben draws the one that was missing and another one anew, and says what he drew them after
  const [missing, redrawn, kept] = objects;
  const source = 'After a sketch of ours';
  assert.ok(S.putObjects({ ws: WS, agent: 'rs-p-ben', objects: [missing, { ...redrawn, label: 'Again' }], source, replace: [redrawn.name] }).ok);
  const { scenario } = await saved(S.updateScenario({ ws: WS, name: 'station', agent: ANN, base: (await version()).number }));
  const { origins } = await version(scenario.version);
  assert.deepEqual([origins[missing.name], origins[redrawn.name], origins[kept.name]], [{ agent: 'rs-p-ben', source }, { agent: 'rs-p-ben', source }, { agent: ANN, source: null }]);
  assert.deepEqual(await version(1), first, 'an earlier version tells who drew it now');
});

describe('⑥ every workspace in one list', () => {
  const FAR = 'rs-far';
  const hub = async (q = '', headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: `/scenarios${q}`, headers });
  const lines = async (q = '') => (await hub(q)).json<HubScenarios>().scenarios.map((s) => `${s.workspace}/${s.name}`);

  before(async () => {
    sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(FAR, FAR);
    // whichever of the tests above have run: the station is the last one saved in its workspace
    const at = S.findVersion(WS, 'station');
    assert.ok(at.ok);
    await saved(S.updateScenario({ ws: WS, name: 'station', agent: ANN, base: at.newest, change: { set: { title: 'Last of all' } } }));
    // the same name as in the other workspace: two scenarios that have nothing to do with each other
    const doc = guideApp();
    await saved(S.createScenario({ ws: FAR, name: 'bread', agent: 'rs-far-p-cy', doc: { ...doc, title: 'Far bread', about: CLOCK } }));
    await saved(S.createScenario({ ws: FAR, name: 'put-away', agent: 'rs-far-p-cy', doc }));
    assert.equal((await app.inject({ method: 'POST', url: `/workspaces/${FAR}/scenarios/put-away/archive`, payload: { archived: true } })).statusCode, 200);
  });

  test('all of them, whatever their workspace, the last one saved first — each as in the list of its own', async () => {
    assert.deepEqual(await lines(), ['rs-far/bread', 'rs/station', 'rs/bread']);
    const all = (await hub()).json<HubScenarios>();
    assert.deepEqual([all.archived, all.scenarios[0].about], [1, CLOCK], 'the words of a scenario were changed on their way to the page');
    for (const ws of [WS, FAR]) {
      const own = (await app.inject({ method: 'GET', url: `/workspaces/${ws}/scenarios` })).json<ScenarioList>().scenarios;
      assert.deepEqual(all.scenarios.filter((s) => s.workspace === ws), own.map((s) => ({ workspace: ws, ...s })));
    }
  });

  test('the archived ones come last, and only when they are asked for', async () => {
    assert.deepEqual(await lines('?archived=1'), ['rs-far/bread', 'rs/station', 'rs/bread', 'rs-far/put-away']);
    await post('/bread/archive', { archived: true });
    assert.deepEqual([await lines(), await lines('?archived=true')], [['rs-far/bread', 'rs/station'], ['rs-far/bread', 'rs/station', 'rs/bread', 'rs-far/put-away']], 'the last one put away before the others');
    await post('/bread/archive', { archived: false });
  });

  test('a page that has it already gets no body — until something is saved or put away, in any workspace', async () => {
    const tagOf = async (q: string) => String((await hub(q)).headers.etag);
    const [used, all] = [await tagOf(''), await tagOf('?archived=1')];
    assert.notEqual(used, all);
    for (const [q, tag] of [['', used], ['?archived=1', all]]) {
      const again = await hub(q, { 'if-none-match': tag });
      assert.deepEqual([again.statusCode, again.body], [304, ''], q);
    }
    await saved(S.updateScenario({ ws: FAR, name: 'bread', agent: 'rs-far-p-cy', base: 1, change: { set: { title: 'Fresh' } } }));
    const next = await hub('', { 'if-none-match': used });
    assert.deepEqual([next.statusCode, next.json<HubScenarios>().scenarios[0].title], [200, 'Fresh']);
    const tag = String(next.headers.etag);
    await post('/station/archive', { archived: true });
    assert.equal((await hub('', { 'if-none-match': tag })).statusCode, 200);
    await post('/station/archive', { archived: false });
  });

  test('without signing in it is closed, and what somebody else has does not open it: a made-up or ended session, the token of an agent', async () => {
    const gated = await buildApiApp({ loginMode: 'session', hostPolicy: null });
    try {
      const LAN = '192.168.1.110';
      const userId = newUserId();
      createOrResetOwner({ id: userId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
      const session = createSession(userId, LAN, 'ua');
      const ended = createSession(userId, LAN, 'ua');
      assert.ok(revokeSession(ended.id, 'test'));
      const token = createDeviceToken({ userId, name: 'build', boundIp: LAN }).token;
      const ask = (headers: Record<string, string>) => gated.inject({ method: 'GET', url: '/scenarios?archived=1', remoteAddress: LAN, headers });
      const cookie = (t: string) => ({ cookie: `${SESSION_COOKIE}=${t}` });
      const strangers: [string, Record<string, string>][] = [['nobody', {}], ['a made-up session', cookie('x'.repeat(session.token.length))], ['an ended session', cookie(ended.token)], ['an agent', { authorization: `Bearer ${token}` }]];
      for (const [who, headers] of strangers) {
        const r = await ask(headers);
        assert.deepEqual([r.statusCode, r.json().error, r.headers.etag], [401, 'login_required', undefined], who);
      }
      const mine = await ask(cookie(session.token));
      assert.deepEqual([mine.statusCode, mine.json<HubScenarios>().scenarios.length], [200, 4]);
    } finally {
      await gated.close();
    }
  });
});

test('⑦ the pictures an app shows, as large as they were uploaded — of the version that is asked for', async () => {
  const ws = 'rs-pictures';
  sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(ws, ws);
  const [yard, hall, nowhere] = ['a', 'b', 'c'].map((x) => `img_${x.repeat(24)}`);
  const put = sqlite.prepare("INSERT INTO report_images (id, sha256, mime, width, height, byte_size, bytes) VALUES (?, ?, 'image/webp', ?, ?, 1, x'00')");
  put.run(yard, yard, 832, 672);
  put.run(hall, hall, 40, 30);
  const doc = { kind: 'app', title: 'Map', data: { pic: yard }, start: 's', screens: [{ id: 's', body: { image: '{pic}' } }] };
  await saved(S.createScenario({ ws, name: 'map', agent: ANN, doc }));
  await saved(S.updateScenario({ ws, name: 'map', agent: ANN, base: 1, change: { set: { data: { pic: hall } } } }));
  const pictures = async (url: string) => (await app.inject({ method: 'GET', url })).json<ScenarioDetail>().version.pictures;
  assert.deepEqual(
    [await pictures(`/workspaces/${ws}/scenarios/map`), await pictures(`/workspaces/${ws}/scenarios/map?version=1`), await pictures(`/workspaces/${WS}/scenarios/station`)],
    [{ [hall]: [40, 30] }, { [yard]: [832, 672] }, {}],
  );
  // a number that nobody has uploaded anything under is refused, together with everything else that is wrong
  const no = await S.createScenario({ ws, name: 'lost', agent: ANN, doc: { ...doc, start: 't', data: { pic: nowhere } } });
  assert.deepEqual(no.ok || no.extra?.problems, ['start: 없는 화면 "t"로 간다', `data.pic: 허브에 없는 이미지 "${nowhere}" — 먼저 POST /images 로 올리고 받은 image_id 를 적는다`]);
});
