// 사람 로그인 3단계 ① 읽기 셋 세기(src/auth/read-auth.ts · drizzle/0045 read_auth_daily · 계획 리포트 #2584 Q1 "먼저 센다").
// 지키는 것: 머리 갈래를 가른다(none · hub_pc · ops · script · device · invalid · other · session — invalid 는 none 과 섞지 않는다 ·
//   허브 PC 직접이라도 프록시 표시가 있으면 hub_pc 가 아니다) · 세션 판정은 마지막 사용을 고치지 않는다(세기가 사람 세션을 늘리면 안 된다) ·
//   **요청마다 DB 에 쓰지 않는다**(메모리에 모아 flush 때 한 번 · 대시보드는 DB + 모으는 중을 합쳐 본다 · 두 번 세지 않는다) ·
//   쓰기 실패면 그 수를 다시 모아 다음 번에 · 세 경로(inbox · GET /machines · GET /machines/:name)가 센다 — 3단계 ②(11-23) 문이 막은 것도 센다
//   (막는 판정 · 본문 = test/auth-stage3-gate.test.ts) · 대시보드 overview 에 readDaily.
// ⛔ 시험도 토큰 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-read-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { flushReadAuth, noteReadAuth, readAuthOf, readDaily, resetReadAuthForTest } from '../src/auth/read-auth';
import { opsHeaders, rotateOpsToken } from '../src/auth/ops-token';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { endFamily, saveClient, startFamily } from '../src/auth/oauth/store';
import { createSession, revokeSession, SESSION_COOKIE } from '../src/auth/web-session';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { localDate } from '../src/util/local-time';
import { joinMachine } from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';

const LAN = '192.168.0.51';
const DEVICE_IP = '192.168.0.52';
const A = 'rdc-p-a';
let app: FastifyInstance;
let ownerId = '';
let script = '';
let ended = '';
let device = '';
let sess: ReturnType<typeof createSession>;
const realErr = process.stderr.write.bind(process.stderr);

type FakeReq = Parameters<typeof readAuthOf>[0];
const req = (headers: Record<string, string> = {}, ip = LAN): FakeReq => ({ headers, socket: { remoteAddress: ip } });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const cookie = (t: string) => ({ cookie: `${SESSION_COOKIE}=${t}` });
const day = () => localDate(new Date());
const stored = (route: string, kind: string, ip = LAN): number =>
  (sqlite.prepare('SELECT requests FROM read_auth_daily WHERE day = ? AND route = ? AND kind = ? AND ip = ?').pluck().get(day(), route, kind, ip) as number | undefined) ?? 0;
const merged = (route: string, kind: string, ip = LAN): number =>
  readDaily(day()).find((r) => r.route === route && r.kind === kind && r.ip === ip)?.requests ?? 0;

let seq = 0;
function family(ip = LAN) {
  const c = saveClient({ clientId: `cl_rdc_${++seq}`, clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip }, new Date());
  assert.ok(c, '셋업: 클라이언트');
  return startFamily({ userId: ownerId, clientId: c.clientId, ip }, new Date()).family;
}

before(async () => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  const s = createScriptToken({ familyId: family().id, ip: LAN });
  assert.ok(s.ok);
  script = s.token;
  const fe = family();
  const e = createScriptToken({ familyId: fe.id, ip: LAN });
  assert.ok(e.ok);
  ended = e.token;
  endFamily(fe.id, 'revoked');
  device = createDeviceToken({ userId: ownerId, name: 'srv', boundIp: DEVICE_IP }).token;
  sess = createSession(ownerId, LAN, 'ua');
  rotateOpsToken();
  const { call } = makeToolHarness([registerRegisterAgent]);
  await call('register_agent', { workspace: 'rdc', project: 'p', laptop: 'a' });
  assert.ok(joinMachine({ agentId: A, fingerprint: 'e'.repeat(64), name: 'readbox' }).ok, '셋업: 머신 등록');
  // 로그인 모드 session + 계정 1 — 라이브와 같은 자리(3단계 ② 문이 켜져 있다 · 세기는 그대로)
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
});

after(async () => {
  process.stderr.write = realErr;
  resetReadAuthForTest();
  await app?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('머리 갈래(read-auth.ts readAuthOf — shellAuthOf + session · hub_pc)', () => {
  test('⭐ 여덟 갈래 — invalid 는 none 과 섞지 않는다 · 허브 PC 직접만 hub_pc', () => {
    assert.equal(readAuthOf(req()), 'none');
    assert.equal(readAuthOf(req({}, '127.0.0.1')), 'hub_pc');
    assert.equal(readAuthOf(req({ 'x-forwarded-for': LAN }, '127.0.0.1')), 'none', '프록시 표시가 있으면 허브 PC 직접이 아니다(대시보드 5173 프록시 · 터널)');
    assert.equal(readAuthOf(req(opsHeaders(), '127.0.0.1')), 'ops');
    assert.equal(readAuthOf(req(opsHeaders())), 'none', '운영 토큰은 허브 PC 직접일 때만');
    assert.equal(readAuthOf(req(bearer(script))), 'script');
    assert.equal(readAuthOf(req(bearer(ended))), 'invalid', '끝난 가족의 스크립트 토큰');
    assert.equal(readAuthOf(req(bearer(device), DEVICE_IP)), 'device');
    assert.equal(readAuthOf(req(bearer(device))), 'invalid', '기기 토큰은 묶인 주소에서만');
    assert.equal(readAuthOf(req(bearer('not-a-hub-token'))), 'other');
    assert.equal(readAuthOf(req(cookie(sess.token))), 'session');
    assert.equal(readAuthOf(req(cookie('x'.repeat(43)))), 'none', '모르는 쿠키 = 세션 아님');
  });

  test('세션 판정은 마지막 사용을 고치지 않는다(세기가 사람 세션을 늘리면 안 된다)', () => {
    const old = new Date(Date.now() - 5 * 60_000).toISOString();
    sqlite.prepare('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?').run(old, sess.id);
    assert.equal(readAuthOf(req(cookie(sess.token))), 'session');
    assert.equal(sqlite.prepare('SELECT last_used_at FROM hub_sessions WHERE id = ?').pluck().get(sess.id), old);
  });

  test('회수된 세션 = none', () => {
    const other = createSession(ownerId, LAN, 'ua');
    assert.ok(revokeSession(other.id, 'test'));
    assert.equal(readAuthOf(req(cookie(other.token))), 'none');
  });
});

describe('모아 쓰기 — 요청마다 DB 에 쓰지 않는다', () => {
  test('⭐ 메모리에 모으고 flush 때 한 번 · readDaily = DB + 모으는 중(두 번 세지 않는다)', () => {
    resetReadAuthForTest();
    const ip = '192.168.0.61';
    for (let i = 0; i < 3; i++) noteReadAuth(req({}, ip), 'inbox');
    assert.equal(stored('inbox', 'none', ip), 0, 'flush 전엔 DB 0');
    assert.equal(merged('inbox', 'none', ip), 3, '대시보드는 모으는 중도 본다');
    assert.ok(flushReadAuth() >= 1);
    assert.equal(stored('inbox', 'none', ip), 3);
    assert.equal(merged('inbox', 'none', ip), 3, 'flush 뒤 두 번 세지 않는다');
    noteReadAuth(req({}, ip), 'inbox');
    noteReadAuth(req({}, ip), 'inbox');
    assert.equal(merged('inbox', 'none', ip), 5, 'DB 3 + 모으는 중 2');
    flushReadAuth();
    assert.equal(stored('inbox', 'none', ip), 5, '같은 줄에 더한다(upsert)');
    assert.equal(flushReadAuth(), 0, '모은 것이 없으면 쓰지 않는다');
  });

  test('쓰기가 실패하면 그 수를 다시 모아 다음 번에 쓴다(잃지 않는다)', () => {
    resetReadAuthForTest();
    const ip = '192.168.0.62';
    noteReadAuth(req({}, ip), 'machines');
    noteReadAuth(req({}, ip), 'machines');
    sqlite.exec('ALTER TABLE read_auth_daily RENAME TO read_auth_daily_x');
    process.stderr.write = (() => true) as typeof process.stderr.write; // 예상한 error 줄(auth.read_auth_failed)
    try {
      assert.equal(flushReadAuth(), 0);
    } finally {
      process.stderr.write = realErr;
      sqlite.exec('ALTER TABLE read_auth_daily_x RENAME TO read_auth_daily');
    }
    noteReadAuth(req({}, ip), 'machines');
    flushReadAuth();
    assert.equal(stored('machines', 'none', ip), 3, '실패한 둘 + 새로 하나');
  });
});

describe('세 경로 — 세기는 그대로(3단계 ② 문이 막은 것도 센다 · 막는 판정 = test/auth-stage3-gate.test.ts)', () => {
  const get = (url: string, headers: Record<string, string> = {}, ip = LAN) => app.inject({ method: 'GET', url, remoteAddress: ip, headers });

  test('⭐ inbox · GET /machines · GET /machines/:name — 갈래마다 센다(로그인한 갈래는 지나고 · 나머지는 401)', async () => {
    resetReadAuthForTest();
    const urls: Array<[string, 'inbox' | 'machines' | 'machine', number]> = [
      [`/agents/${A}/inbox`, 'inbox', 200],
      ['/agents/no-such-agent/inbox', 'inbox', 404],
      ['/machines', 'machines', 200],
      ['/machines/readbox', 'machine', 200],
      ['/machines/no-such-box', 'machine', 404],
    ];
    for (const [url, , status] of urls) {
      assert.equal((await get(url)).statusCode, 401, `${url} 머리 없음 = 401(로그인 모드 session + 계정 1)`);
      for (const [h, want] of [[bearer(script), status], [bearer('not-a-hub-token'), 401], [bearer(ended), 401], [cookie(sess.token), status]] as Array<[Record<string, string>, number]>) {
        assert.equal((await get(url, h)).statusCode, want, `${url} — 갈래마다의 상태`);
      }
    }
    flushReadAuth();
    // 경로마다 none 1번씩(머리 없음) · script · other · invalid · session 1번씩 — 404 도 센다
    assert.equal(stored('inbox', 'none'), 2);
    assert.equal(stored('inbox', 'script'), 2);
    assert.equal(stored('inbox', 'other'), 2);
    assert.equal(stored('inbox', 'invalid'), 2);
    assert.equal(stored('inbox', 'session'), 2);
    assert.equal(stored('machines', 'none'), 1);
    assert.equal(stored('machines', 'script'), 1);
    assert.equal(stored('machine', 'none'), 2);
    assert.equal(stored('machine', 'session'), 2);
  });

  test('허브 PC 직접(잠금 확인 · 배포의 GET /machines) = hub_pc · 운영 토큰 = ops', async () => {
    resetReadAuthForTest();
    assert.equal((await get('/machines', {}, '127.0.0.1')).statusCode, 200);
    assert.equal((await get('/machines', opsHeaders(), '127.0.0.1')).statusCode, 200);
    flushReadAuth();
    assert.equal(stored('machines', 'hub_pc', '127.0.0.1'), 1);
    assert.equal(stored('machines', 'ops', '127.0.0.1'), 1);
  });

  test('세지 않는 경로는 그대로 — 기간 이력 · 셸 쓰기 대기는 이 표에 없다', async () => {
    resetReadAuthForTest();
    const before = sqlite.prepare('SELECT COALESCE(SUM(requests), 0) FROM read_auth_daily').pluck().get() as number;
    await get('/machines/readbox/history', cookie(sess.token));
    await get('/agents', cookie(sess.token));
    flushReadAuth();
    assert.equal(sqlite.prepare('SELECT COALESCE(SUM(requests), 0) FROM read_auth_daily').pluck().get(), before);
  });
});

describe('대시보드 — overview 의 readDaily', () => {
  test('⭐ 사흘 안 · DB + 모으는 중 · 경로 · 갈래 · 주소 · 수', async () => {
    resetReadAuthForTest();
    const ip = '192.168.0.63';
    noteReadAuth(req(bearer(script), ip), 'inbox');
    const r = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: LAN, headers: cookie(sess.token) });
    assert.equal(r.statusCode, 200, r.body);
    const o = r.json() as { days: string[]; readDaily: Array<{ day: string; route: string; kind: string; ip: string; requests: number }> };
    assert.ok(Array.isArray(o.readDaily));
    assert.ok(o.readDaily.every((x) => o.days.includes(x.day)), '사흘 밖은 싣지 않는다');
    assert.deepEqual(o.readDaily.find((x) => x.ip === ip), { day: day(), route: 'inbox', kind: 'script', ip, requests: 1 }, '아직 안 쓴 수도 싣는다');
    assert.ok(!r.body.includes(script), '토큰 원문 0');
  });
});
