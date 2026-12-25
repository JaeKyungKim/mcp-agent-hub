// 사람 로그인 1단계 ⑥ · ⑦ — 로그인 경로(/auth/*) · REST 관문 훅(src/auth/gate.ts) · 다시 정하기 명령(src/auth/reset.ts).
// 지키는 것(리포트 #1890 §08b 끝 기준 · docs/DESIGN-hub-auth.md 0-3):
//   계정 0개 = 아무것도 안 막는다(D3) · 계정이 생기면 열린 목록 밖 REST 는 세션 없이 401 · 열린 목록은 계획의 그 경로들 그대로(넓어지지도 좁아지지도) ·
//   쓰기는 CSRF 머리 · 파일 삭제 · 로그인 회수는 TOTP 다시 · LAN 평문 = HTTPS 안내 · 루프백 전용 = 끔 ·
//   로그인 = ID + 비밀번호 + 6자리(어느 것이 틀렸는지 말하지 않는다 · 같은 칸 두 번 거절) · 실패가 이어지면 그 주소를 늦춘다(허브 PC 직접은 면제) ·
//   로그아웃 · 회수 · 다시 정하기는 다음 요청부터 듣는다.
// ⛔ 시험도 비밀(비밀번호 · 숫자 · 쿠키 · CSRF)을 출력하지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-gate-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { REST_ACCESS } from '../src/auth/access';
import { gateVerdict } from '../src/auth/gate';
import { hashPassword } from '../src/auth/password';
import { hotp, newTotpSecret, totpStep } from '../src/auth/totp';
import { seal, totpAad } from '../src/auth/secret-box';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, markStepUp, SESSION_COOKIE, csrfFor, sessionStillLive, revokeSession } from '../src/auth/web-session';
import { monitorConnect, monitorCount, monitorPingAll, monitorDisconnect } from '../src/sse/monitor';
import { resetAccount, listAccounts } from '../src/auth/reset';
import { SETUP_CODE_FILE } from '../src/auth/setup-code';
import { FREE_FAILS } from '../src/auth/slowdown';

// 계획의 열린 목록(1단계 · 세션 없이) — 이 집합이 바뀌면 리포트 #1890 §08b 와 설계 글 0-3 을 같이 고친다
const OPEN = new Set([
  'GET /',
  'GET /health',
  'GET /tools',
  'GET /scripts',
  'GET /scripts/:file',
  'GET /tls/ca.pem',
  'GET /tls/ca.crl',
  'GET /sse/monitor/status',
  'GET /reports/status-states',
  'GET /reports/templates',
  'PUT /files/upload/:token',
  'GET /files/download/:token',
  'GET /agents/:id/inbox',
  'GET /machines',
  'GET /machines/:name',
  // the image of a kanban card (12-25) — agents read it with their device's token: gateRead answers 401 without one, and only for
  //   an image that is on that card
  'GET /workspaces/:ws/kanban/cards/:id/images/:image',
  'GET /machines/:name/wait',
  'POST /machines/:name/claims',
  'POST /machines/:name/claims/:id/extend',
  'DELETE /machines/:name/claims/:id',
  'POST /images',
  'GET /workspaces/:ws/showcase-projects',
  'GET /workspaces/:ws/showcase-projects/:projectKey',
  'GET /setup',
  'POST /setup',
  'POST /setup/finish',
  'GET /auth/me',
  'POST /auth/login',
  // 2a-1 ⑥ 짝짓기(docs/DESIGN-auth-2a-1.md 7 · 10 절) — 화면 없는 머신은 로그인이 없다 · 몸통이 모드 · 계정 · 상한 · 비밀 · 요청한 주소를 본다
  'POST /pair',
  'GET /pair/:id',
  // 2a-1 ⑦ 로그인 안내(정적 HTML · 비밀 없음)
  'GET /help/login',
  // 2a-2 ② 스크립트 토큰 받는 주소(docs/DESIGN-auth-2a-2.md 5-2 · Q1) — 툴이 준 받는 표가 곧 자격(한 번 · 10분 · 표를 받은 세션의 주소 ·
  //   로그인 모드 session 만) · 스크립트는 로그인이 없다
  'POST /script-token',
]);

const PASSWORD = 'gate-test-password';
const SECRET = newTotpSecret();
let app: FastifyInstance;
let userId = '';

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const urlOf = (pattern: string) => pattern.replace(/:[A-Za-z]+/g, 'gate-x').replace(/\*$/, 'gate-x');
const rows = () => Object.entries(REST_ACCESS).map(([key, a]) => ({ key, a, method: key.split(' ')[0], pattern: key.split(' ')[1] }));
/** 관문 판정만 보는 가짜 요청(핸들러를 돌리지 않는다 — 긴 폴링 · 스트림 경로도 안전) */
const fakeReq = (method: string, pattern: string, headers: Record<string, string> = {}) =>
  ({ method, routeOptions: { url: pattern }, headers, socket: { remoteAddress: '192.168.1.110' } }) as unknown as FastifyRequest;
const cookieOf = (token: string) => `${SESSION_COOKIE}=${token}`;
const setCookieToken = (h: unknown) => String(h ?? '').match(new RegExp(`${SESSION_COOKIE}=([^;]*)`))?.[1] ?? '';

async function makeOwner() {
  userId = newUserId();
  createOrResetOwner({ id: userId, login: 'owner', passwordHash: await hashPassword(PASSWORD), totpBox: seal(SECRET, totpAad(userId)), totpStep: 0 });
}

describe('관문 — 표가 정본', () => {
  test('열린 목록 = 계획의 그 경로들(세션 칸이 없는 REST 줄)', () => {
    const open = rows().filter((r) => !r.a.today.includes('session')).map((r) => r.key);
    assert.deepEqual(new Set(open), OPEN, '열린 목록이 계획과 다르다 — 넓어졌거나 좁아졌다');
  });

  test('계정 0개 = 아무것도 안 막는다(D3)', async () => {
    for (const r of rows()) assert.equal(gateVerdict(fakeReq(r.method, r.pattern), 'session').pass, true, r.key);
    const real = await app.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: '192.168.1.110' });
    assert.notEqual(real.statusCode, 401);
  });

  test('계정이 생기면 — 세션 줄은 쿠키 없이 401 login_required(실제 요청 · 모든 줄) · 열린 줄은 통과', async () => {
    await makeOwner();
    for (const r of rows()) {
      if (!r.a.today.includes('session')) {
        assert.equal(gateVerdict(fakeReq(r.method, r.pattern), 'session').pass, true, `${r.key}: 열린 줄`);
        continue;
      }
      const res = await app.inject({ method: r.method as 'GET', url: urlOf(r.pattern), remoteAddress: '192.168.1.110' });
      assert.equal(res.statusCode, 401, `${r.key}: 세션 없이 401`);
      assert.equal(res.json().error, 'login_required', r.key);
    }
  });

  test('끝 기준 — LAN 의 다른 브라우저는 로그인 없이 리포트 확정 · 파일 삭제 · 잠금 강제 해제를 못 한다', async () => {
    for (const [method, url] of [
      ['PUT', '/workspaces/w/reports/status'],
      ['PUT', '/workspaces/w/reports/category'], // 11-23 대분류 — 사람만(소유자 A안)
      ['DELETE', '/files/f_x'],
      ['DELETE', '/files/f_x/versions/1'],
      ['POST', '/machines/mac/claims/mc_x/force-release'],
    ] as const) {
      const res = await app.inject({ method, url, remoteAddress: '192.168.1.110', payload: {} });
      assert.equal(res.statusCode, 401, `${method} ${url}`);
      // 대시보드 프록시를 거쳐도(루프백 + X-Forwarded-For) 같다
      const viaProxy = await app.inject({ method, url, remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '192.168.1.110' }, payload: {} });
      assert.equal(viaProxy.statusCode, 401, `${method} ${url} (프록시 경유)`);
    }
  });

  test('세션이 있으면 — 읽기 통과 · 쓰기는 CSRF 머리 · 파일 삭제 · 로그인 회수는 TOTP 다시(5분)', () => {
    const s = createSession(userId, '192.168.1.110', 'ua');
    const base = { cookie: cookieOf(s.token) };
    for (const r of rows()) {
      if (!r.a.today.includes('session')) continue;
      const unsafe = r.method !== 'GET';
      const noCsrf = gateVerdict(fakeReq(r.method, r.pattern, base), 'session');
      if (!unsafe) {
        assert.equal(noCsrf.pass, true, `${r.key}: 세션이면 읽기 통과`);
        continue;
      }
      assert.ok(!noCsrf.pass && noCsrf.error === 'csrf', `${r.key}: 쓰기는 CSRF 머리`);
      const wrong = gateVerdict(fakeReq(r.method, r.pattern, { ...base, 'x-csrf-token': csrfFor('someone-else-token-xxxxxx') }), 'session');
      assert.ok(!wrong.pass && wrong.error === 'csrf', `${r.key}: 남의 CSRF`);
      const withCsrf = gateVerdict(fakeReq(r.method, r.pattern, { ...base, 'x-csrf-token': s.csrf }), 'session');
      if (r.a.today.includes('step_up')) assert.ok(!withCsrf.pass && withCsrf.error === 'step_up_required', `${r.key}: TOTP 다시`);
      else assert.equal(withCsrf.pass, true, r.key);
    }
    markStepUp(s.id);
    for (const r of rows().filter((x) => x.a.today.includes('step_up')))
      assert.equal(gateVerdict(fakeReq(r.method, r.pattern, { ...base, 'x-csrf-token': s.csrf }), 'session').pass, true, `${r.key}: TOTP 다시 뒤 통과`);
  });

  test('실제 요청 — 세션 + CSRF 면 핸들러까지 간다 · step_up 줄은 403 step_up_required', async () => {
    const s = createSession(userId, null, null);
    const h = { cookie: cookieOf(s.token), 'x-csrf-token': s.csrf };
    const read = await app.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: '192.168.1.110', headers: { cookie: h.cookie } });
    assert.equal(read.statusCode, 200);
    const del = await app.inject({ method: 'DELETE', url: '/files/f_none', remoteAddress: '192.168.1.110', headers: h });
    assert.equal(del.statusCode, 403);
    assert.equal(del.json().error, 'step_up_required');
    markStepUp(s.id);
    const del2 = await app.inject({ method: 'DELETE', url: '/files/f_none', remoteAddress: '192.168.1.110', headers: h });
    assert.notEqual(del2.statusCode, 401);
    assert.ok(!['csrf', 'step_up_required', 'login_required'].includes(del2.json().error), '관문을 지나 핸들러가 답한다');
  });

  test('LAN 평문 + 계정 = HTTPS 안내(401 https_required) · 루프백 전용 = 끔', async () => {
    const plain = await buildApiApp({ loginMode: 'https_required', hostPolicy: null });
    const off = await buildApiApp({ loginMode: 'off', hostPolicy: null });
    try {
      const r1 = await plain.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: '192.168.1.110' });
      assert.equal(r1.statusCode, 401);
      assert.equal(r1.json().error, 'https_required');
      const open = await plain.inject({ method: 'GET', url: '/agents/nobody/inbox', remoteAddress: '192.168.1.110' });
      assert.equal(open.statusCode, 401, '읽기 줄도 닫힌다 — 평문 LAN + 계정 = 모든 문(mode.ts closedForHttps · 4차 점검 M7)');
      assert.equal(open.json().error, 'https_required');
      const r2 = await off.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: '127.0.0.1' });
      assert.equal(r2.statusCode, 200, '루프백 전용은 관문이 없다');
      const login = await off.inject({ method: 'POST', url: '/auth/login', payload: { login: 'owner', password: PASSWORD, code: '000000' } });
      assert.equal(login.json().error, 'login_off');
    } finally {
      await plain.close();
      await off.close();
    }
  });
});

describe('로그인 · 로그아웃 · TOTP 다시 · 회수', () => {
  const LAN_A = '192.168.1.50';
  const login = (body: Record<string, string>, remoteAddress = LAN_A, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/auth/login', remoteAddress, headers, payload: body });
  let step0 = 0;

  test('틀리면 어느 것이 틀렸는지 말하지 않는다(ID · 비밀번호 · 6자리 · 빈 칸)', async () => {
    const good = hotp(SECRET, totpStep(Date.now()));
    for (const [why, body, ip] of [
      ['없는 ID', { login: 'nobody', password: PASSWORD, code: good }, '192.168.1.61'],
      ['틀린 비밀번호', { login: 'owner', password: PASSWORD + 'x', code: good }, '192.168.1.62'],
      ['틀린 6자리', { login: 'owner', password: PASSWORD, code: good === '000000' ? '111111' : '000000' }, '192.168.1.63'],
      ['빈 칸', { login: 'owner', password: PASSWORD }, '192.168.1.64'],
    ] as const) {
      const r = await login(body as Record<string, string>, ip);
      assert.equal(r.statusCode, 401, why);
      assert.equal(r.json().error, 'invalid_credentials', why);
      assert.equal(r.headers['set-cookie'], undefined, why);
    }
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'login_fail' ORDER BY id").all() as { detail: string }[];
    assert.deepEqual(ev.slice(-4).map((e) => e.detail), ['unknown_login', 'bad_password', 'bad_code', 'missing_field'], '사유는 기록에만');
  });

  test(`실패가 ${FREE_FAILS}번을 넘으면 그 주소를 늦춘다(429 · retry-after) · 대시보드 프록시 경유도 브라우저 주소로 · 허브 PC 직접은 면제`, async () => {
    const bad = { login: 'owner', password: 'wrong-password-x', code: '000000' };
    for (let i = 0; i < FREE_FAILS + 1; i++) await login(bad, '192.168.1.70');
    const slowed = await login(bad, '192.168.1.70');
    assert.equal(slowed.statusCode, 429);
    assert.equal(slowed.json().error, 'slowed');
    assert.ok(Number(slowed.headers['retry-after']) >= 1);
    for (let i = 0; i < FREE_FAILS + 1; i++) await login(bad, '127.0.0.1', { 'x-forwarded-for': '192.168.1.71' });
    assert.equal((await login(bad, '127.0.0.1', { 'x-forwarded-for': '192.168.1.71' })).statusCode, 429, '프록시 경유 = 브라우저 주소로 늦춤');
    assert.equal((await login(bad, '127.0.0.1', { 'x-forwarded-for': '192.168.1.72' })).statusCode, 401, '다른 브라우저는 무관');
    for (let i = 0; i < FREE_FAILS + 3; i++) assert.equal((await login(bad, '127.0.0.1')).statusCode, 401, '허브 PC 직접은 늦추지 않는다');
  });

  test('⭐ 같은 주소에서 동시에 온 로그인은 하나만 확인한다 — 나머지 429(늦춤을 앞질러 여러 번 맞혀 보지 못하게 · 리포트 #2211 인증-2)', async () => {
    // 비밀번호 해시는 비동기라 동시에 보낸 시도는 늦춤 판정(실패 수)을 모두 지난 뒤에야 실패로 셌다 — 6개를 한꺼번에 보내면 6번 다 확인했다
    const bad = { login: 'owner', password: 'wrong-password-y', code: '000000' };
    const rs = await Promise.all(Array.from({ length: 6 }, () => login(bad, '192.168.1.73')));
    assert.deepEqual(rs.map((r) => r.statusCode).sort(), [401, 429, 429, 429, 429, 429], rs.map((r) => r.body).join('\n'));
    const busy = rs.find((r) => r.statusCode === 429)!;
    assert.equal(busy.json().error, 'slowed', '대시보드는 늦춤과 같은 꼴로 받는다(retryAfterS)');
    assert.equal(busy.json().retryAfterS, 1);
    assert.equal(busy.headers['retry-after'], '1');
    assert.equal((await login(bad, '192.168.1.73')).statusCode, 401, '끝난 뒤에는 다시 받는다(진행 중 표시가 남지 않는다)');
    assert.equal((await login(bad, '192.168.1.74')).statusCode, 401, '다른 주소는 무관');
    const direct = await Promise.all(Array.from({ length: 3 }, () => login(bad, '127.0.0.1')));
    assert.deepEqual(direct.map((r) => r.statusCode), [401, 401, 401], '허브 PC 직접은 면제(늦춤과 같다)');
  });

  let token = '';
  let csrf = '';
  test('맞으면 세션 쿠키 + CSRF · 같은 6자리를 다시 내면 거절(같은 칸)', async () => {
    step0 = totpStep(Date.now());
    const code = hotp(SECRET, step0);
    const ok = await login({ login: 'OWNER', password: PASSWORD, code }, LAN_A);
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().login, 'owner');
    token = setCookieToken(ok.headers['set-cookie']);
    csrf = ok.json().csrf;
    assert.ok(token.length > 20 && csrf === csrfFor(token));
    assert.equal(ok.headers['cache-control'], 'no-store');
    const again = await login({ login: 'owner', password: PASSWORD, code }, '192.168.1.51');
    assert.equal(again.statusCode, 401, '같은 칸 두 번');
  });

  test('/auth/me — 세션이면 ID · CSRF · 아니면 authenticated=false(ID 를 안 보인다)', async () => {
    const anon = await app.inject({ method: 'GET', url: '/auth/me', remoteAddress: LAN_A });
    assert.deepEqual(
      { a: anon.json().authenticated, req: anon.json().required, login: anon.json().login },
      { a: false, req: true, login: undefined },
    );
    const me = await app.inject({ method: 'GET', url: '/auth/me', remoteAddress: LAN_A, headers: { cookie: cookieOf(token) } });
    assert.equal(me.json().authenticated, true);
    assert.equal(me.json().login, 'owner');
    assert.equal(me.json().csrf, csrf);
    assert.equal('idleEndsAt' in anon.json(), false, '로그인 아님 = 끝 칸 없음');
  });

  test('⭐ /auth/me 의 끝 칸(11-07 F2 머리줄 시계) — 쉬는 끝 = 마지막 사용 + 1시간 · 허브 시각 · 배경 요청은 안 늘리고 사람 동작([연장])은 늘린다', async () => {
    const s = createSession(userId, LAN_A, 'clock-test');
    const back = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    sqlite.prepare('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?').run(back, s.id);
    const me = (bg: boolean) =>
      app.inject({ method: 'GET', url: '/auth/me', remoteAddress: LAN_A, headers: { cookie: cookieOf(s.token), ...(bg ? { 'x-hub-background': '1' } : {}) } });
    const quiet = (await me(true)).json();
    assert.equal(quiet.idleEndsAt, new Date(Date.parse(back) + 60 * 60 * 1000).toISOString(), '배경 요청 = 끝이 그대로');
    assert.equal(quiet.expiresAt, s.expiresAt);
    assert.ok(Math.abs(Date.parse(quiet.now) - Date.now()) < 5000, '허브 시각');
    assert.equal((sqlite.prepare('SELECT last_used_at AS t FROM hub_sessions WHERE id = ?').get(s.id) as { t: string }).t, back);
    const t0 = Date.now();
    const kept = (await me(false)).json();
    const left = Date.parse(kept.idleEndsAt) - t0;
    assert.ok(left > 59 * 60 * 1000 && left <= 60 * 60 * 1000 + 1000, `사람 동작 = 지금 + 1시간(${left})`);
  });

  test('TOTP 다시 — 틀리면 403(401 이 아니다 · 세션은 산다) · 맞으면 5분', async () => {
    const h = { cookie: cookieOf(token), 'x-csrf-token': csrf };
    const bad = await app.inject({ method: 'POST', url: '/auth/step-up', remoteAddress: LAN_A, headers: h, payload: { code: '000000' === hotp(SECRET, step0 + 1) ? '111111' : '000000' } });
    assert.equal(bad.statusCode, 403);
    assert.equal(bad.json().error, 'bad_code');
    const noCsrf = await app.inject({ method: 'POST', url: '/auth/step-up', remoteAddress: LAN_A, headers: { cookie: h.cookie }, payload: { code: hotp(SECRET, step0 + 1) } });
    assert.equal(noCsrf.json().error, 'csrf', '로그인 경로도 쓰기는 CSRF');
    const ok = await app.inject({ method: 'POST', url: '/auth/step-up', remoteAddress: LAN_A, headers: h, payload: { code: hotp(SECRET, step0 + 1) } });
    assert.equal(ok.statusCode, 200);
    assert.ok(Date.parse(ok.json().stepUpUntil) > Date.now());
  });

  test('세션 목록 · 다른 세션 회수 → 그 세션은 다음 요청부터 401', async () => {
    const other = createSession(userId, '192.168.1.99', 'other');
    const h = { cookie: cookieOf(token), 'x-csrf-token': csrf };
    const list = await app.inject({ method: 'GET', url: '/auth/sessions', remoteAddress: LAN_A, headers: { cookie: h.cookie } });
    const sessions = list.json().sessions as { ref: string; current: boolean }[];
    assert.ok(sessions.some((s) => s.current));
    const ref = other.id.slice(0, 12);
    assert.ok(sessions.some((s) => s.ref === ref));
    const r = await app.inject({ method: 'DELETE', url: `/auth/sessions/${ref}`, remoteAddress: LAN_A, headers: h });
    assert.equal(r.statusCode, 200);
    const gone = await app.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: '192.168.1.99', headers: { cookie: cookieOf(other.token) } });
    assert.equal(gone.statusCode, 401);
  });

  test('⭐ 세션 목록의 끝 칸(11-09 접속 기기 탭) — 줄마다 쉬는 끝 = 그 세션의 마지막 사용 + 1시간 · 절대 끝은 그대로 · 본문에 허브 시각', async () => {
    const other = createSession(userId, '192.168.1.98', 'idle-list');
    const back = new Date(Date.now() - 50 * 60 * 1000).toISOString();
    sqlite.prepare('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?').run(back, other.id);
    const list = await app.inject({ method: 'GET', url: '/auth/sessions', remoteAddress: LAN_A, headers: { cookie: cookieOf(token) } });
    const body = list.json() as { now: string; sessions: { ref: string; lastUsedAt: string; idleEndsAt: string; expiresAt: string }[] };
    const row = body.sessions.find((s) => s.ref === other.id.slice(0, 12)) ?? assert.fail('그 세션 줄이 없다');
    assert.equal(row.lastUsedAt, back);
    assert.equal(row.idleEndsAt, new Date(Date.parse(back) + 60 * 60 * 1000).toISOString(), '쉬는 끝 = 그 줄의 마지막 사용 + 1시간');
    assert.equal(row.expiresAt, other.expiresAt, '절대 끝은 그대로');
    assert.ok(Math.abs(Date.parse(body.now) - Date.now()) < 5000, '허브 시각');
    for (const s of body.sessions) assert.equal(s.idleEndsAt, new Date(Date.parse(s.lastUsedAt) + 60 * 60 * 1000).toISOString(), `줄마다(${s.ref})`);
  });

  test('로그아웃 → 쿠키 지움 · 그 세션은 끝', async () => {
    const h = { cookie: cookieOf(token), 'x-csrf-token': csrf };
    const out = await app.inject({ method: 'POST', url: '/auth/logout', remoteAddress: LAN_A, headers: h });
    assert.equal(out.statusCode, 200);
    assert.match(String(out.headers['set-cookie']), /Max-Age=0/);
    const after = await app.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: LAN_A, headers: { cookie: h.cookie } });
    assert.equal(after.statusCode, 401);
  });

  test('다시 정하기 명령 — 세션 모두 끊기 · 로그인은 reset_pending · 새 일회용 코드 파일 · 기록', async () => {
    const s = createSession(userId, null, null);
    assert.equal(listAccounts()[0].login, 'owner');
    assert.ok(listAccounts()[0].liveSessions >= 1, '살아 있는 세션을 센다(11-02 실행 시험 — 상관 서브쿼리가 늘 0 이었다)');
    const r = resetAccount('Owner');
    assert.ok(r.ok && r.revoked >= 1);
    assert.ok(existsSync(path.join(KEYS, SETUP_CODE_FILE)));
    const after = await app.inject({ method: 'GET', url: '/messages?workspace=w', remoteAddress: LAN_A, headers: { cookie: cookieOf(s.token) } });
    assert.equal(after.statusCode, 401, '다음 요청부터');
    const li = await login({ login: 'owner', password: PASSWORD, code: hotp(SECRET, step0 + 2) }, '192.168.1.52');
    assert.equal(li.json().error, 'reset_pending');
    assert.deepEqual(resetAccount('nobody'), { ok: false, reason: 'no_account' });
    const ev = sqlite.prepare("SELECT ip FROM auth_events WHERE kind = 'reset'").get() as { ip: string };
    assert.equal(ev.ip, 'cli');
  });
});

describe('열린 대시보드 스트림 — 세션이 끝나면 30초 핑이 닫는다(관문은 연결할 때만 본다)', () => {
  test('살아 있으면 핑 · 회수되면 닫고 목록에서 뺀다 · 세션 없이 연 스트림(로그인 끈 허브)은 그대로', () => {
    sqlite.prepare("UPDATE hub_users SET state = 'active'").run(); // 앞 절이 다시 정하기 상태로 두었다
    const s = createSession(userId, null, null);
    const writes: string[] = [];
    let closed = 0;
    const sink = { write: (c: string) => (writes.push(c), true) };
    const before = monitorCount();
    const a = monitorConnect('w', sink, { alive: () => sessionStillLive(s.id), close: () => closed++ });
    const b = monitorConnect('w', sink);
    assert.equal(monitorPingAll(), 0, '살아 있으면 아무것도 안 닫는다');
    assert.ok(writes.some((w) => w.includes('event: ping')));
    revokeSession(s.id, 'revoked');
    assert.equal(sessionStillLive(s.id), false);
    assert.equal(monitorPingAll(), 1, '끝난 세션의 스트림 하나');
    assert.equal(closed, 1, '응답을 끝낸다');
    assert.equal(monitorCount(), before + 1, '세션 없이 연 것은 남는다');
    monitorDisconnect(b, 'test');
    assert.equal(monitorCount(), before);
    void a;
  });
});
