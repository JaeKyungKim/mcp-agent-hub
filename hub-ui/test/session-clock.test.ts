// 11-07 F2 — 대시보드 머리줄의 흐르는 남은 시간 · 끝 5분 전 창 · 탭끼리 맞추기(src/auth/sessionClock.ts 규칙 · SessionCountdown.tsx · authClient.ts)
// 지키는 것: 끝 = min(절대 끝, 쉬는 끝) · 허브 시계와의 차를 뺀다 · 5분 전 창 · 0 = 끝 · 숫자 글 · 옛 허브(칸 없음) = 숫자 없음 ·
//   [연장] = 사람 동작으로(배경 머리 없이) 한 번 · 1분마다 다시 묻는다 · 탭끼리 알리고 받은 탭은 허브에 다시 묻는다 · 한 번만 건다.
// JSX 없음 — 돌연변이 실행기 dashboard-session 이 돌린다(그려 보기는 test/auth-panels.test.tsx · 실제 브라우저는 실행 시험).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  clockPhase,
  clockTitle,
  countdownText,
  endKind,
  POLL_MS,
  remainingMs,
  SESSION_CHANNEL,
  sessionEndsOf,
  skewOf,
  WARN_MS,
  warnText,
} from '../src/auth/sessionClock';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const MIN = 60_000;
const T = Date.parse('2026-11-07T10:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

describe('① 끝 · 시계 차(/auth/me → 숫자)', () => {
  test('⭐ 끝 = min(절대 끝, 쉬는 끝) · 허브 시계와의 차 = 허브 시각 − 받은 때', () => {
    const e = sessionEndsOf({ expiresAt: iso(T + 20 * 60 * MIN), idleEndsAt: iso(T + 60 * MIN), now: iso(T) }, T - 7_000);
    assert.ok(e);
    assert.equal(e.endsAt, T + 60 * MIN, '쉬는 끝이 이르다');
    assert.equal(e.skewMs, 7_000, '이 브라우저 시계가 7초 늦다');
    assert.equal(remainingMs(e, T - 7_000), 60 * MIN, '브라우저 시계로 받은 때 = 허브 시각 T');
    const abs = sessionEndsOf({ expiresAt: iso(T + 30 * MIN), idleEndsAt: iso(T + 60 * MIN), now: iso(T) }, T);
    assert.equal(abs?.endsAt, T + 30 * MIN, '절대 끝이 이르면 그것');
    assert.equal(abs && endKind(abs), 'absolute');
    assert.equal(endKind(e), 'idle');
  });

  test('칸이 없으면(옛 허브 · 로그인 아님) 숫자를 안 띄운다 · 허브 시각이 없으면 차 0', () => {
    assert.equal(sessionEndsOf({ expiresAt: iso(T) }, T), null);
    assert.equal(sessionEndsOf({ idleEndsAt: iso(T) }, T), null);
    assert.equal(sessionEndsOf({ expiresAt: 'x', idleEndsAt: iso(T) }, T), null);
    assert.equal(sessionEndsOf({ expiresAt: iso(T + MIN), idleEndsAt: iso(T + MIN) }, T)?.skewMs, 0);
    assert.equal(skewOf(undefined, T), 0);
    assert.equal(skewOf(iso(T + 1500), T), 1500);
  });
});

describe('② 창 · 숫자 글', () => {
  test('⭐ 단계 — 5분 넘게 = ok · 5분 이하 = warn(5분 전 창) · 0 이하 = ended', () => {
    assert.equal(WARN_MS, 5 * MIN);
    assert.equal(clockPhase(WARN_MS + 1), 'ok');
    assert.equal(clockPhase(WARN_MS), 'warn');
    assert.equal(clockPhase(1), 'warn');
    assert.equal(clockPhase(0), 'ended');
    assert.equal(clockPhase(-1), 'ended');
  });

  test('⭐ 흐르는 숫자 — 한 시간까지 = 분:초(60:00 포함) · 한 시간 넘게 = 시간 분 · 하루 넘게 = 일 시간 · 끝 = 끝남', () => {
    assert.equal(countdownText(59 * MIN + 59_999), '59:59');
    assert.equal(countdownText(5 * MIN), '05:00');
    assert.equal(countdownText(61_000), '01:01');
    assert.equal(countdownText(999), '00:00');
    assert.equal(countdownText(60 * MIN + 999), '60:00', '막 연장한 대시보드(쉬면 1시간)');
    assert.equal(countdownText(60 * MIN + 1000), '1시간 00분');
    assert.equal(countdownText(23 * 60 * MIN + 59 * MIN), '23시간 59분');
    assert.equal(countdownText(13 * 24 * 60 * MIN + 5 * 60 * MIN), '13일 5시간');
    assert.equal(countdownText(0), '끝남');
    assert.equal(countdownText(Number.NaN), '끝남');
  });

  test('풀이 — 쉬어서 끝나면 [연장] 안내 · 절대 끝이면 다시 로그인', () => {
    const idle = { idleEndsAt: T + MIN, absoluteAt: T + 60 * MIN };
    const abs = { idleEndsAt: T + 60 * MIN, absoluteAt: T + MIN };
    assert.match(warnText(idle), /\[연장\]/);
    assert.match(warnText(abs), /연장해도 그때 끝납니다/);
    assert.match(clockTitle(idle), /1시간 없으면 로그아웃/);
    assert.match(clockTitle(abs), /다시 로그인/);
  });
});

describe('③ 거는 자리(소스)', () => {
  const client = read('../src/auth/authClient.ts');
  const view = read('../src/auth/SessionCountdown.tsx');

  test('⭐ [연장] = 사람 동작으로 표시한 뒤(배경 머리 없이) /auth/me 한 번 · 다른 탭에 알림', () => {
    const body = client.slice(client.indexOf('export async function extendSession'));
    assert.match(body, /^export async function extendSession\(\): Promise<AuthState> \{\n {2}noteInput\(\)\n {2}const s = await refreshAuth\(\)\n {2}announceSessionChange\(\)/);
  });

  test('⭐ /auth/me 의 끝을 상태에 싣는다 · 로그인 아님이면 비운다 · 로그인 · 로그아웃도 다른 탭에 알린다', () => {
    assert.match(client, /ends: r\.data\.authenticated \? sessionEndsOf\(r\.data, Date\.now\(\)\) : null,/);
    assert.match(client, /set\(\{ authenticated: false, login: null, ends: null \}\)\n {4}announceSessionChange\(\)/);
    assert.match(client, /accounts: true, ends: sessionEndsOf\(r\.data, Date\.now\(\)\) \}\)\n {4}announceSessionChange\(\)/, '로그인 응답의 끝 칸으로 시계를 바로');
    const login = read('../../src/auth/login.ts');
    assert.match(login, /body: \{ ok: true, login: user\.login, csrf: s\.csrf, expiresAt: s\.expiresAt, idleEndsAt, now: new Date\(now\)\.toISOString\(\) \}/, '허브 로그인 응답에 같은 칸');
    assert.match(client, /new BroadcastChannel\(SESSION_CHANNEL\)/);
    assert.equal(SESSION_CHANNEL, 'mcphub-session');
  });

  test('⭐ 1분마다 · 보이게 될 때 · 다른 탭 알림에 다시 묻는다(로그인 상태에만 기댄다) · 0 이면 묻고 못 닿으면 이 탭만 로그인 화면', () => {
    assert.equal(POLL_MS, 60_000);
    assert.match(view, /const t = setInterval\(\(\) => void refreshAuth\(\), POLL_MS\)/);
    assert.match(view, /if \(document\.visibilityState === 'visible'\) void refreshAuth\(\)/);
    assert.match(view, /const off = onSessionChange\(\(\) => void refreshAuth\(\)\)/);
    assert.match(view, /\}, \[s\.authenticated\]\)\n/);
    assert.match(view, /if \(ended && r\.authenticated && r\.error\) expireLocally\(\)/);
  });

  test('⭐ 창은 한 번만 건다(AuthGate) · 머리줄 시계는 위 막대에(960px 넘으면 — 11-14 기획 · 창은 폭과 무관)', () => {
    const gate = read('../src/auth/AuthGate.tsx');
    assert.equal((gate.match(/<SessionWarning \/>/g) ?? []).length, 1);
    const app = read('../src/App.tsx');
    assert.match(app, /session=\{<SessionClock \/>\}/);
    const bar = read('../src/nav/TopBar.tsx');
    // 11-07 F2 는 폰에서도 보였다 → 11-14 기획 "960px 이하: 세션 시간 숨김"(소유자 확인 거리 · docs/claude/frame.md)
    assert.match(bar, /\{actions\}\n {8}\{session && <span className="hidden over960:inline-flex">\{session\}<\/span>\}/);
  });
});
