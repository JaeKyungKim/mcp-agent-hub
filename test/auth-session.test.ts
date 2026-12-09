// 사람 로그인 1단계 ④ — 웹 세션(쿠키 · CSRF · 유휴 1시간 · 절대 24시간 · 회수 · TOTP 다시) · 계정 저장소(첫 계정 한 번 · 다시 정하기 · TOTP 칸).
// ⛔ 쿠키 · CSRF 값을 단언 메시지에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import {
  createSession,
  liveSession,
  csrfFor,
  csrfOk,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  revokeSession,
  revokeUserSessions,
  activeSessions,
  markStepUp,
  stepUpFresh,
  sessionIdOf,
  SESSION_COOKIE,
  IDLE_MS,
  ABSOLUTE_MS,
  STEP_UP_MS,
  BACKGROUND_HEADER,
} from '../src/auth/web-session';
import { isBackgroundRequest, sessionOf } from '../src/auth/mode';
import {
  accountCount,
  createOrResetOwner,
  SetupClosedError,
  acceptTotpStep,
  setupOpen,
  resetPendingUser,
  newUserId,
  recordAuthEvent,
} from '../src/auth/users';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const T0 = new Date('2026-11-02T00:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
let ownerId = '';

describe('계정 — 첫 계정은 한 번 · 다시 정하기만 다시 연다', () => {
  test('계정 0개면 열려 있고, 만들면 닫힌다 · 두 번째 만들기는 SetupClosedError', () => {
    assert.equal(accountCount(), 0);
    assert.equal(setupOpen(), true);
    ownerId = newUserId();
    const r = createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 100, ip: '127.0.0.1' }, T0);
    assert.equal(r.mode, 'created');
    assert.equal(accountCount(), 1);
    assert.equal(setupOpen(), false);
    assert.throws(
      () => createOrResetOwner({ id: newUserId(), login: 'intruder', passwordHash: 'h', totpBox: 'b', totpStep: 1 }, T0),
      SetupClosedError,
    );
    assert.equal(accountCount(), 1);
  });

  test('TOTP 칸은 커질 때만 받는다(같은 칸 두 번 · 옛 칸 거절)', () => {
    assert.equal(acceptTotpStep(ownerId, 100), false, '같은 칸');
    assert.equal(acceptTotpStep(ownerId, 99), false, '옛 칸');
    assert.equal(acceptTotpStep(ownerId, 101), true);
    assert.equal(acceptTotpStep(ownerId, 101), false);
  });

  test('다시 정하기 상태면 그 계정만 새로 정할 수 있다', () => {
    sqlite.prepare("UPDATE hub_users SET state = 'reset' WHERE id = ?").run(ownerId);
    assert.equal(setupOpen(), true);
    assert.equal(resetPendingUser()?.id, ownerId);
    assert.throws(() => createOrResetOwner({ id: newUserId(), login: 'x', passwordHash: 'h', totpBox: 'b', totpStep: 1 }, T0), SetupClosedError);
    const r = createOrResetOwner({ id: ownerId, login: 'Owner2', passwordHash: 'h2', totpBox: 'b2', totpStep: 5 }, T0);
    assert.equal(r.mode, 'reset');
    assert.equal(r.user.login, 'Owner2');
    assert.equal(r.user.state, 'active');
    assert.equal(r.user.totpLastStep, 5, '새 TOTP 의 칸부터');
    assert.equal(setupOpen(), false);
  });

  test('인증 기록은 쓰기만 된다', () => {
    recordAuthEvent({ kind: 'login_fail', ip: '10.0.0.1', detail: 'bad_password' }, T0);
    assert.throws(() => sqlite.prepare("DELETE FROM auth_events WHERE kind = 'login_fail'").run(), /auth_event_delete_forbidden/);
  });
});

describe('웹 세션', () => {
  test('쿠키 꼴 — __Host- · Secure · HttpOnly · SameSite=Strict · Path=/ · Domain 없음 · 24시간', () => {
    const c = sessionCookie('tok');
    assert.ok(c.startsWith(`${SESSION_COOKIE}=tok;`));
    assert.equal(SESSION_COOKIE.startsWith('__Host-'), true);
    for (const part of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', `Max-Age=${ABSOLUTE_MS / 1000}`]) assert.ok(c.includes(part), part);
    assert.ok(!/domain=/i.test(c));
    assert.ok(clearSessionCookie().includes('Max-Age=0'));
    assert.deepEqual(parseCookies(`a=1; ${SESSION_COOKIE}=xyz; a=2`), { a: '1', [SESSION_COOKIE]: 'xyz' });
    assert.deepEqual(parseCookies(undefined), {});
  });

  test('만들고 찾기 · 허브는 쿠키 원문이 아니라 sha256 만 둔다 · CSRF 는 쿠키에서', () => {
    const s = createSession(ownerId, '192.0.2.110', 'ua', T0);
    const row = sqlite.prepare('SELECT id FROM hub_sessions WHERE id = ?').get(sessionIdOf(s.token)) as { id: string } | undefined;
    assert.ok(row, 'sha256 으로 찾는다');
    const raw = sqlite.prepare('SELECT count(*) n FROM hub_sessions WHERE id = ?').get(s.token) as { n: number };
    assert.equal(raw.n, 0, '원문은 없다');
    assert.ok(liveSession(s.token, at(1000)));
    assert.equal(s.csrf, csrfFor(s.token));
    assert.equal(csrfOk(s.token, s.csrf), true);
    assert.equal(csrfOk(s.token, s.csrf.slice(1)), false);
    assert.equal(csrfOk(s.token, undefined), false);
    assert.equal(csrfOk('other-token-xxxxxxxxxxxx', s.csrf), false);
    assert.equal(liveSession('not-a-real-token-xxxxxxxxxxxx', at(1000)), null);
    assert.equal(liveSession(undefined), null);
  });

  test('유휴 1시간 — 쓰면 늘어나고(1분에 한 번 적는다) 안 쓰면 끝', () => {
    const s = createSession(ownerId, null, null, T0);
    assert.ok(liveSession(s.token, at(30 * 1000)), '30초 뒤');
    const lu1 = (sqlite.prepare('SELECT last_used_at l FROM hub_sessions WHERE id = ?').get(s.id) as { l: string }).l;
    assert.equal(lu1, T0.toISOString(), '1분 안에는 안 적는다');
    assert.ok(liveSession(s.token, at(IDLE_MS - 1000)), '유휴 직전');
    assert.ok(liveSession(s.token, at(2 * IDLE_MS - 2000)), '바로 앞에 썼으니 다시 한 시간');
    assert.equal(liveSession(s.token, at(3 * IDLE_MS)), null, '한 시간 넘게 안 씀');
  });

  test('배경 요청(touch: false)은 판정은 같고 마지막 사용을 안 적는다 — 열어 둔 탭의 폴링이 유휴를 막지 않는다(11-03 H3)', () => {
    const s = createSession(ownerId, null, null, T0);
    for (let m = 1; m < 60; m++) assert.ok(liveSession(s.token, at(m * 60 * 1000), { touch: false }), `${m}분 — 판정은 산다`);
    const lu = (sqlite.prepare('SELECT last_used_at l FROM hub_sessions WHERE id = ?').get(s.id) as { l: string }).l;
    assert.equal(lu, T0.toISOString(), '배경 요청은 마지막 사용을 안 적는다');
    assert.equal(liveSession(s.token, at(IDLE_MS), { touch: false }), null, '사람 손 없이 한 시간이면 끝');
  });

  test('요청 하나의 배경 판정 — 대시보드 머리 · 이벤트 스트림 열기 · 그 밖은 사람 동작으로 센다', () => {
    const req = (headers: Record<string, string>, url: string) => ({ socket: {}, headers, url });
    assert.equal(isBackgroundRequest(req({ [BACKGROUND_HEADER]: '1' }, '/messages')), true);
    assert.equal(isBackgroundRequest(req({}, '/sse/monitor?workspace=mcp_hub')), true);
    assert.equal(isBackgroundRequest(req({}, '/sse/monitor')), true);
    assert.equal(isBackgroundRequest(req({}, '/sse/monitor/status')), false);
    assert.equal(isBackgroundRequest(req({ [BACKGROUND_HEADER]: '0' }, '/messages')), false);
    assert.equal(isBackgroundRequest(req({}, '/messages')), false);
    // 관문이 쓰는 해석기(sessionOf)도 같은 판정으로 마지막 사용을 적는다 · 안 적는다
    const made = new Date(Date.now() - 5 * 60 * 1000);
    const s = createSession(ownerId, null, null, made);
    const cookie = `${SESSION_COOKIE}=${s.token}`;
    const lastUsed = () => (sqlite.prepare('SELECT last_used_at l FROM hub_sessions WHERE id = ?').get(s.id) as { l: string }).l;
    assert.ok(sessionOf(req({ cookie, [BACKGROUND_HEADER]: '1' }, '/messages')));
    assert.equal(lastUsed(), made.toISOString(), '배경 머리 — 안 적는다');
    assert.ok(sessionOf(req({ cookie }, '/sse/monitor')));
    assert.equal(lastUsed(), made.toISOString(), '이벤트 스트림 열기 — 안 적는다');
    assert.ok(sessionOf(req({ cookie }, '/messages')));
    assert.notEqual(lastUsed(), made.toISOString(), '사람 동작 — 적는다');
  });

  test('절대 24시간 — 계속 써도 끝난다', () => {
    const s = createSession(ownerId, null, null, T0);
    for (let h = 0.5; h < 24; h += 0.5) assert.ok(liveSession(s.token, at(h * 3600 * 1000)), `${h}시간`);
    assert.equal(liveSession(s.token, at(ABSOLUTE_MS)), null);
  });

  test('회수 · 그 사람 전체 회수 · 다시 정하기 상태면 세션이 끝난다', () => {
    const a = createSession(ownerId, null, null, T0);
    const b = createSession(ownerId, null, null, T0);
    assert.equal(revokeSession(a.id, 'revoked', T0), true);
    assert.equal(revokeSession(a.id, 'revoked', T0), false, '두 번은 안 센다');
    assert.equal(liveSession(a.token, at(1000)), null);
    assert.ok(liveSession(b.token, at(1000)));
    assert.ok(activeSessions(ownerId, at(1000)).some((s) => s.id === b.id));
    assert.ok(!activeSessions(ownerId, at(1000)).some((s) => s.id === a.id));
    const c = createSession(ownerId, null, null, T0);
    sqlite.prepare("UPDATE hub_users SET state = 'reset' WHERE id = ?").run(ownerId);
    assert.equal(liveSession(c.token, at(1000)), null, '다시 정하기면 끊긴다');
    sqlite.prepare("UPDATE hub_users SET state = 'active' WHERE id = ?").run(ownerId);
    assert.ok(revokeUserSessions(ownerId, 'reset', T0) >= 2);
    assert.equal(liveSession(b.token, at(1000)), null);
    assert.equal(liveSession(c.token, at(1000)), null);
  });

  test('TOTP 다시 — 5분 동안만 영향 큰 동작', () => {
    const s = createSession(ownerId, null, null, T0);
    let live = liveSession(s.token, T0)!;
    assert.equal(stepUpFresh(live.session, T0), false);
    markStepUp(s.id, T0);
    live = liveSession(s.token, at(1000))!;
    assert.equal(stepUpFresh(live.session, at(1000)), true);
    assert.equal(stepUpFresh(live.session, at(STEP_UP_MS)), false);
  });
});
