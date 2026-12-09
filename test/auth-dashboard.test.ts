// 2a-1 ⑤ 대시보드 REST(src/auth/oauth/dashboard.ts · src/api/routes/auth.ts) — docs/DESIGN-auth-2a-1.md 8 절.
// 지키는 것: 목록은 그 사람 것만 · 기다리는 요청에 번호가 없다 · 열린 세션 수 · 이 브라우저 표시 · 하루 세션 수(사흘) ·
//   회수 = 그 가족 · 기기 토큰의 세션 닫기(I8) · 연장 = 끝만(토큰 그대로) · 남의 것 404 · 새 브라우저 허용은 **승인된 기기에서만**(P8 · 틀리면 끝) ·
//   바꾸기는 세션 + CSRF + TOTP 다시(관문) · 바뀌면 changed auth 를 알린다 · 응답에 토큰 · 쿠키 원문이 없다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-dash-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, csrfFor, markStepUp, SESSION_COOKIE } from '../src/auth/web-session';
import { setLiveSessionSource } from '../src/mcp/live-devices';
import { setAuthSessionCloser } from '../src/auth/mcp-gate';
import { authChangesSent } from '../src/auth/auth-changes';
import { approveDevice, createDeviceToken, DEVICE_COOKIE, DEVICE_TOKEN_MS } from '../src/auth/oauth/devices';
import { browserRequestFor, clearBrowserRequestsForTest } from '../src/auth/oauth/new-browser';
import { countAuthSession, endFamily, getFamily, saveClient, startFamily } from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import { hashRef } from '../src/auth/oauth/secret';

let app: FastifyInstance;
let ownerId = '';
let otherId = '';
const LAN = '192.168.1.110';
let sess: ReturnType<typeof createSession>;
let deviceCookie = '';
let deviceId = '';
const closed: Array<[unknown, string]> = [];

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  otherId = 'u_other_person';
  sqlite.prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES (?, 'other', 'x', 'y', ?, ?)").run(otherId, new Date().toISOString(), new Date().toISOString());
  sess = createSession(ownerId, LAN, 'ua');
  const d = approveDevice({ userId: ownerId, via: 'code', ip: LAN, ua: 'Mozilla/5.0 test' });
  deviceCookie = d.token;
  deviceId = d.device.id;
  saveClient({ clientId: 'cl_dash', clientName: 'claude-code (mcp-agent-hub)', redirectUris: ['claude://cb'], ip: LAN });
  setAuthSessionCloser((m, why) => (closed.push([m, why]), 1));
});

after(async () => {
  setLiveSessionSource(() => []);
  setAuthSessionCloser(null);
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const cookies = (withDevice = true) => `${SESSION_COOKIE}=${sess.token}${withDevice ? `; ${DEVICE_COOKIE}=${deviceCookie}` : ''}`;
const get = (url: string, withDevice = true) => app.inject({ method: 'GET', url, remoteAddress: LAN, headers: { cookie: cookies(withDevice) } });
const post = (url: string, body: object = {}, o: { device?: boolean; csrf?: boolean } = {}) =>
  app.inject({
    method: 'POST',
    url,
    remoteAddress: LAN,
    payload: body,
    headers: { cookie: cookies(o.device !== false), ...(o.csrf === false ? {} : { 'x-csrf-token': csrfFor(sess.token) }) },
  });

describe('⭐ GET /auth/overview — 그 사람 것 · 번호 없음 · 열린 세션 · 이 브라우저 · 하루 수', () => {
  test('세션 없이는 401(관문) · 세션이면 200', async () => {
    const no = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: LAN });
    assert.equal(no.statusCode, 401);
    assert.equal((await get('/auth/overview')).statusCode, 200);
  });

  test('⭐ 목록 다섯 — 남의 가족 · 기기는 안 보인다 · 기다리는 요청엔 번호가 없다 · 토큰 · 쿠키 원문 없음', async () => {
    const mine = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN });
    const theirs = startFamily({ userId: otherId, clientId: 'cl_dash', ip: '10.0.0.9' });
    const tok = createDeviceToken({ userId: ownerId, name: 'ubuntu-box', ownerLabel: 'jk@box', boundIp: '192.168.1.115' });
    approveDevice({ userId: otherId, via: 'code', ip: '10.0.0.9' });
    const br = browserRequestFor({ pendingId: 'az_dash', sessionId: 'sess-x', userId: ownerId, ip: '192.168.1.200', ua: 'NewBrowser/1' })!;
    browserRequestFor({ pendingId: 'az_dash2', sessionId: 'sess-y', userId: otherId, ip: '10.0.0.9', ua: 'x' });
    countAuthSession({ kind: 'none', ip: '192.168.1.115', client: 'claude-code' });
    countAuthSession({ kind: 'none', ip: '192.168.1.115', client: 'claude-code' });
    countAuthSession({ kind: 'oauth', ip: LAN, client: 'claude-code' });
    setLiveSessionSource(() => [
      { sid: 's1', ip: LAN, startedAt: 0, lastReqAt: 0, reqCount: 1, openStreams: 0, auth: { kind: 'oauth', ref: mine.family.id } },
      { sid: 's2', ip: LAN, startedAt: 0, lastReqAt: 0, reqCount: 1, openStreams: 0, auth: { kind: 'oauth', ref: mine.family.id } },
      { sid: 's3', ip: '192.168.1.115', startedAt: 0, lastReqAt: 0, reqCount: 1, openStreams: 0, auth: { kind: 'device', ref: tok.row.id } },
    ]);
    const res = await get('/auth/overview');
    const body = res.json();
    assert.equal(body.thisBrowserApproved, true);
    assert.deepEqual(body.families.map((f: { id: string }) => f.id), [mine.family.id], '남의 가족은 없다');
    assert.equal(body.families[0].openSessions, 2);
    assert.equal(body.families[0].clientKind, 'app');
    assert.equal(body.families[0].endingSoon, false);
    assert.deepEqual(body.deviceTokens.map((t: { id: string }) => t.id), [tok.row.id]);
    assert.equal(body.deviceTokens[0].openSessions, 1);
    assert.deepEqual(body.browsers.map((b: { ref: string; current: boolean }) => [b.ref, b.current]), [[hashRef(deviceId), true]], '남의 브라우저는 없다');
    assert.deepEqual(body.waiting.map((w: { id: string }) => w.id), [br.id], '남의 요청은 없다');
    assert.equal('number' in body.waiting[0], false, '번호는 새 브라우저 화면에만');
    assert.equal(body.days[0], localDate());
    assert.equal(body.days.length, 3);
    assert.deepEqual(
      body.daily.filter((r: { kind: string }) => r.kind === 'none').map((r: { ip: string; sessions: number }) => [r.ip, r.sessions]),
      [['192.168.1.115', 2]],
    );
    for (const secret of [mine.pair.access, mine.pair.refresh, tok.token, deviceCookie, sess.token, br.number])
      assert.ok(secret.length < 3 || !res.body.includes(secret), '비밀 원문이 응답에 있다');
    assert.ok(!res.body.includes(theirs.family.id));
    setLiveSessionSource(() => []);
  });

  test('이 브라우저가 기기가 아니면 thisBrowserApproved=false · 끝 1시간 안이면 endingSoon', async () => {
    assert.equal((await get('/auth/overview', false)).json().thisBrowserApproved, false);
    const f = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN }, new Date(Date.now() - 23.5 * 60 * 60 * 1000));
    const row = (await get('/auth/overview')).json().families.find((x: { id: string }) => x.id === f.family.id);
    assert.equal(row.endingSoon, true);
  });
});

describe('⭐ 회수 · 연장 — TOTP 다시 · 그 사람 것만 · 세션 닫기 · changed auth', () => {
  test('바꾸기는 CSRF · TOTP 다시가 먼저(관문) — 403', async () => {
    const f = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN });
    assert.equal((await post(`/auth/families/${f.family.id}/revoke`, {}, { csrf: false })).statusCode, 403, 'CSRF 없음');
    const r = await post(`/auth/families/${f.family.id}/revoke`);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'step_up_required');
    const ext = await post(`/auth/families/${f.family.id}/extend`);
    assert.equal(ext.statusCode, 403, 'MCP 로그인 연장도 6자리 다시(11-07 F2)');
    assert.equal(ext.json().error, 'step_up_required');
    assert.equal((await post(`/auth/families/${f.family.id}/extend`, {}, { csrf: false })).statusCode, 403, 'CSRF 없음');
    assert.equal(getFamily(f.family.id)?.extendedAt, null, '막힌 연장은 안 쓴다');
    markStepUp(sess.id);
  });

  test('⭐ MCP 로그인 연장(11-07 F2) = 쉬는 시계를 지금으로 · 목록 칸 · 기록 · 알림 · 상한은 못 넘음(옛 로그인 = at_cap) · 끝난 것 · 남의 것', async () => {
    const H = 60 * 60 * 1000;
    const f = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN }, new Date(Date.now() - 20 * H));
    const before = authChangesSent();
    const t0 = Date.now();
    const r = await post(`/auth/families/${f.family.id}/extend`);
    assert.equal(r.statusCode, 200);
    const body = r.json();
    const left = Date.parse(body.endsAt) - t0;
    assert.ok(left > 24 * H - 60_000 && left <= 24 * H + 1000, `끝 = 지금 + 24시간(${left})`);
    assert.equal(body.atCap, false);
    assert.equal(body.capAt, f.family.absoluteAt);
    const row = getFamily(f.family.id)!;
    assert.ok(row.extendedAt && Date.parse(row.extendedAt) >= t0, '연장 시각 칸');
    assert.equal(row.lastCallAt, null, '툴 호출 칸은 그대로');
    assert.ok(authChangesSent() > before, 'changed auth');
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'oauth_extended' ORDER BY id DESC").get() as { detail: string };
    assert.equal(ev.detail, `${f.family.id} until=${body.endsAt}`);
    const view = (await get('/auth/overview')).json().families.find((x: { id: string }) => x.id === f.family.id);
    assert.equal(view.endsAt, body.endsAt);
    assert.equal(view.extendedAt, row.extendedAt);
    assert.equal(view.capAt, f.family.absoluteAt);
    assert.equal(view.atCap, false);

    const old = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN }, new Date(Date.now() - 2 * H));
    sqlite.prepare('UPDATE oauth_families SET absolute_at = ? WHERE id = ?').run(new Date(Date.parse(old.family.startedAt) + 24 * H).toISOString(), old.family.id);
    const cap = await post(`/auth/families/${old.family.id}/extend`);
    assert.equal(cap.statusCode, 409, '옛 로그인(로그인 + 24시간) = 상한에 닿아 있다');
    assert.equal(cap.json().error, 'at_cap');
    assert.match(cap.json().message, /상한\(\d\d-\d\d \d\d:\d\d\)에 닿아 더 늘릴 수 없습니다/);
    assert.equal(getFamily(old.family.id)?.extendedAt, null);
    const oldView = (await get('/auth/overview')).json().families.find((x: { id: string }) => x.id === old.family.id);
    assert.equal(oldView.atCap, true, '화면이 [연장]을 끈다');

    assert.ok(endFamily(f.family.id, 'revoked'));
    const ended = await post(`/auth/families/${f.family.id}/extend`);
    assert.equal(ended.statusCode, 409);
    assert.equal(ended.json().error, 'already_ended');
    const theirs = startFamily({ userId: otherId, clientId: 'cl_dash', ip: '10.0.0.9' });
    assert.equal((await post(`/auth/families/${theirs.family.id}/extend`)).statusCode, 404, '남의 로그인');
    assert.equal(getFamily(theirs.family.id)?.extendedAt, null);
    assert.equal((await post('/auth/families/not-a-family/extend')).statusCode, 404);
  });

  test('⭐ MCP 로그인 회수 = 가족 끝 + 그 가족의 세션 닫기 + 기록 + 알림 · 남의 것 · 끝난 것', async () => {
    const f = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN });
    const before = authChangesSent();
    const r = await post(`/auth/families/${f.family.id}/revoke`);
    assert.equal(r.statusCode, 200);
    assert.equal(getFamily(f.family.id)?.endReason, 'revoked');
    assert.deepEqual(closed.at(-1), [{ familyId: f.family.id }, 'revoked']);
    assert.ok(authChangesSent() > before, 'changed auth');
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'oauth_revoked' ORDER BY id DESC").get() as { detail: string };
    assert.equal(ev.detail, `${f.family.id} by=dashboard sessions=1`);
    assert.equal((await post(`/auth/families/${f.family.id}/revoke`)).statusCode, 409, '이미 끝남');
    const theirs = startFamily({ userId: otherId, clientId: 'cl_dash', ip: '10.0.0.9' });
    assert.equal((await post(`/auth/families/${theirs.family.id}/revoke`)).statusCode, 404, '남의 로그인');
    assert.equal(getFamily(theirs.family.id)?.endedAt, null);
    assert.equal((await post('/auth/families/not-a-family/revoke')).statusCode, 404);
  });

  test('기기 토큰 연장 = 끝만 지금 + 30일(끝난 것도) · 회수 = 세션 닫기 · 회수된 것은 연장 못 함', async () => {
    const t = createDeviceToken({ userId: ownerId, name: 'srv', boundIp: '192.168.1.120' }, new Date(Date.now() - 40 * 24 * 60 * 60 * 1000));
    const ext = await post(`/auth/device-tokens/${t.row.id}/extend`);
    assert.equal(ext.statusCode, 200);
    const left = Date.parse(ext.json().expiresAt) - Date.now();
    assert.ok(left > DEVICE_TOKEN_MS - 60_000 && left <= DEVICE_TOKEN_MS, '지금 + 30일');
    const hash = (sqlite.prepare('SELECT hash FROM device_tokens WHERE id = ?').get(t.row.id) as { hash: string }).hash;
    assert.equal(hash, t.row.hash, '토큰 그대로');
    const rv = await post(`/auth/device-tokens/${t.row.id}/revoke`);
    assert.equal(rv.statusCode, 200);
    assert.deepEqual(closed.at(-1), [{ deviceTokenId: t.row.id }, 'revoked']);
    assert.equal((await post(`/auth/device-tokens/${t.row.id}/extend`)).statusCode, 404, '회수된 것');
    const theirs = createDeviceToken({ userId: otherId, name: 'x', boundIp: '10.0.0.9' });
    assert.equal((await post(`/auth/device-tokens/${theirs.row.id}/revoke`)).statusCode, 404, '남의 토큰');
  });

  test('승인된 브라우저 회수 — 다른 브라우저 · 이 브라우저면 기기 쿠키를 지운다 · 남의 것 · 이름 꼴', async () => {
    const other = approveDevice({ userId: ownerId, via: 'number', ip: '192.168.1.130' });
    const r = await post(`/auth/devices/${hashRef(other.device.id)}/revoke`);
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().self, false);
    assert.equal(r.headers['set-cookie'], undefined);
    const theirs = approveDevice({ userId: otherId, via: 'code', ip: '10.0.0.9' });
    assert.equal((await post(`/auth/devices/${hashRef(theirs.device.id)}/revoke`)).statusCode, 404, '남의 브라우저');
    assert.equal((await post('/auth/devices/zzzz/revoke')).statusCode, 400);
  });
});

describe('⭐ 새 브라우저 허용 — 승인된 기기에서만 · 번호(P8)', () => {
  test('기기 쿠키 없이는 403 device_required(새 브라우저가 제 요청을 스스로 허용 못 함)', async () => {
    const br = browserRequestFor({ pendingId: 'az_a1', sessionId: 'sess-1', userId: ownerId, ip: '192.168.1.201', ua: null })!;
    const r = await post(`/auth/approvals/${br.id}`, { number: br.number, decision: 'allow' }, { device: false });
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'device_required');
  });

  test('⭐ 틀린 번호 = 409 + 그 요청 끝 · 맞는 번호 = 200 approved · 거절 · 모르는 · 남의 요청 = 404 · 기록', async () => {
    const a = browserRequestFor({ pendingId: 'az_a2', sessionId: 'sess-2', userId: ownerId, ip: '192.168.1.202', ua: null })!;
    const wrong = await post(`/auth/approvals/${a.id}`, { number: a.number === '00' ? '01' : '00', decision: 'allow' });
    assert.equal(wrong.statusCode, 409);
    assert.equal(wrong.json().error, 'wrong_number');
    assert.equal((await post(`/auth/approvals/${a.id}`, { number: a.number, decision: 'allow' })).statusCode, 409, '끝난 요청');
    const b = browserRequestFor({ pendingId: 'az_a3', sessionId: 'sess-3', userId: ownerId, ip: '192.168.1.203', ua: null })!;
    const ok = await post(`/auth/approvals/${b.id}`, { number: b.number, decision: 'allow' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().result, 'approved');
    const c = browserRequestFor({ pendingId: 'az_a4', sessionId: 'sess-4', userId: ownerId, ip: '192.168.1.204', ua: null })!;
    assert.equal((await post(`/auth/approvals/${c.id}`, { decision: 'deny' })).json().result, 'denied');
    assert.equal((await post(`/auth/approvals/${c.id}`, { decision: 'maybe' })).statusCode, 400);
    assert.equal((await post('/auth/approvals/br_0000000000000000', { number: '11', decision: 'allow' })).statusCode, 404);
    const theirs = browserRequestFor({ pendingId: 'az_a5', sessionId: 'sess-5', userId: otherId, ip: '10.0.0.9', ua: null })!;
    assert.equal((await post(`/auth/approvals/${theirs.id}`, { number: theirs.number, decision: 'allow' })).statusCode, 404, '남의 요청');
    const kinds = (sqlite.prepare("SELECT kind FROM auth_events WHERE kind LIKE 'browser_%' ORDER BY id").all() as Array<{ kind: string }>).map((r) => r.kind);
    assert.deepEqual(kinds, ['browser_wrong_number', 'browser_approved', 'browser_denied']);
  });

  test('요청이 생기고 · 정해지면 changed auth 를 알린다', () => {
    clearBrowserRequestsForTest();
    const n0 = authChangesSent();
    browserRequestFor({ pendingId: 'az_n1', sessionId: 's', userId: ownerId, ip: 'x', ua: null });
    assert.equal(authChangesSent(), n0 + 1);
  });
});

describe('이 브라우저 회수(맨 끝 — 이 뒤로 이 브라우저는 기기가 아니다)', () => {
  test('⭐ 이 브라우저를 회수하면 기기 쿠키를 지우고 · 허용 권한이 사라진다', async () => {
    const r = await post(`/auth/devices/${hashRef(deviceId)}/revoke`);
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().self, true);
    assert.match(String(r.headers['set-cookie']), /^__Host-hub_device=; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=0$/);
    assert.equal((await get('/auth/overview')).json().thisBrowserApproved, false);
    const br = browserRequestFor({ pendingId: 'az_self', sessionId: 'sess-self', userId: ownerId, ip: 'x', ua: null })!;
    assert.equal((await post(`/auth/approvals/${br.id}`, { number: br.number, decision: 'allow' })).statusCode, 403);
  });
});

describe('끝난 가족은 목록에서 빠진다', () => {
  test('endFamily 뒤 overview 에 없다', async () => {
    const f = startFamily({ userId: ownerId, clientId: 'cl_dash', ip: LAN });
    endFamily(f.family.id, 'test');
    const ids = (await get('/auth/overview')).json().families.map((x: { id: string }) => x.id);
    assert.ok(!ids.includes(f.family.id));
  });
});
