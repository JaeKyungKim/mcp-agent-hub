// 2a-1 ③ MCP 로그인 승인 화면(src/auth/oauth/{approve,new-browser,device-code}.ts) — 진짜 express 앱 + SDK 핸들러로 브라우저처럼 끝까지
// (docs/DESIGN-auth-2a-1.md 5 절 · 끝 기준 ① "새 머신은 로그인 + 번호 맞추기 없이 못 들어온다").
// 지키는 것: 넘김 화면(바깥에서 연 첫 이동 뒤 우리 화면이 스스로 이동 — SameSite=Strict 세션 쿠키가 실리게) · 머리(스크립트 0 CSP ·
//   Referrer-Policy same-origin · no-store · 허용 화면 form-action = 'self' + 돌아갈 곳) · 로그인 = 1단계 코어 · 승인된 기기 0 = 첫 기기 코드
//   (한 번 · 틀린 5번이면 새로 · 늦춤) · 새 브라우저 = 번호(틀리면 끝 · 그 세션만 받아 감 · 다른 사람 거절) · 허용 → 코드 → 토큰(가족에 기기) ·
//   거절 → error=access_denied · 양식 = Origin + 1회용 토큰(그 진행) · 끝난 진행 410 · 이름은 이스케이프 · 비밀은 로그에 0(I13) ·
//   11-07 F2 다시 승인 = 6자리 다시(대시보드 로그인이 살아 있어 비밀번호를 건너뛰어도 · 그 진행 동안 · 허용 · 첫 기기 코드도 본다) ·
//   11-10 늦은 승인 안내(번호 대기 = 늘 · 3분부터 경고 꼴 · 허용 화면 = 3분부터만 — 클라이언트는 허브 10분보다 짧게 기다린다).
// ⛔ 시험도 비밀(비밀번호 · 6자리 · 코드 · 쿠키 · 토큰)을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-approve-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { oauthRouter } from '../src/auth/oauth/router';
import { formActionFor, LATE_LOGIN_MS, NUMBER_REFRESH_S } from '../src/auth/oauth/approve';
import { decideBrowserRequest, waitingBrowserRequests } from '../src/auth/oauth/new-browser';
import { DEVICE_CODE_FILE, rotateDeviceCode } from '../src/auth/oauth/device-code';
import { DEVICE_COOKIE, revokeDevice } from '../src/auth/oauth/devices';
import { PENDING_MS } from '../src/auth/oauth/pending';
import { secretHash } from '../src/auth/oauth/secret';
import { getFamily, verifyAccess } from '../src/auth/oauth/store';
import { hashPassword } from '../src/auth/password';
import { hotp, newTotpSecret, totpStep } from '../src/auth/totp';
import { seal, totpAad } from '../src/auth/secret-box';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, markStepUp, SESSION_COOKIE, STEP_UP_MS } from '../src/auth/web-session';

const PASSWORD = 'Hub-approve-' + randomBytes(6).toString('hex');
const SECRET = newTotpSecret();
const REDIRECT = 'http://localhost:53682/callback';
let skew = 0;
const now = () => Date.now() + skew;
let ownerId = '';
let clientId = '';
let server: http.Server;
let base = '';
/** 출력에 나오면 안 되는 것(로그 위생 — I13) */
const secrets: string[] = [PASSWORD];
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

before(async () => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: await hashPassword(PASSWORD), totpBox: seal(SECRET, totpAad(ownerId)), totpStep: 0 });
  rotateDeviceCode();
  const app = express();
  app.use(express.json());
  app.use(oauthRouter({ scheme: 'http', rateLimit: false, now }));
  app.use((_req, res) => res.status(404).send('nf'));
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const reg = await fetch(base + '/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: '<b>Claude</b> Code', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
  clientId = String(((await reg.json()) as Record<string, unknown>).client_id);
  const tap = (real: typeof realOut) =>
    function (this: unknown, chunk: string | Uint8Array, ...rest: unknown[]): boolean {
      out.push(String(chunk));
      return (real as (...x: unknown[]) => boolean)(chunk, ...rest);
    } as typeof process.stdout.write;
  process.stdout.write = tap(realOut);
  process.stderr.write = tap(realErr);
});

after(() => {
  process.stdout.write = realOut;
  process.stderr.write = realErr;
  server?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

interface Page {
  status: number;
  headers: Headers;
  text: string;
}

/** 쿠키 통 하나 = 브라우저 하나 */
class Browser {
  readonly jar = new Map<string, string>();
  async go(url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}): Promise<Page> {
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, { method: init.method ?? 'GET', headers, ...(init.body ? { body: init.body } : {}), redirect: 'manual' });
    for (const sc of res.headers.getSetCookie()) {
      const kv = sc.split(';')[0];
      const i = kv.indexOf('=');
      const v = kv.slice(i + 1);
      if (v === '' || /Max-Age=0/i.test(sc)) this.jar.delete(kv.slice(0, i));
      else {
        this.jar.set(kv.slice(0, i), v);
        secrets.push(v);
      }
    }
    return { status: res.status, headers: res.headers, text: await res.text() };
  }
  post(url: string, fields: Record<string, string>, headers: Record<string, string> = { origin: base }): Promise<Page> {
    return this.go(url, { method: 'POST', body: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } });
  }
}

const b64url = (b: Buffer) => b.toString('base64url');
function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
/** 화면의 양식 칸(진행 id · 1회용 토큰) */
function formOf(p: Page): { id: string; form_token: string } {
  const id = p.text.match(/name="id" value="([^"]+)"/)?.[1];
  const form_token = p.text.match(/name="form_token" value="([^"]+)"/)?.[1];
  assert.ok(id && form_token, `양식 칸이 없다 — 화면: ${p.text.slice(0, 120)}`);
  return { id, form_token };
}
const totp = () => hotp(SECRET, totpStep(now()));
const deviceCode = () => {
  const c = readFileSync(path.join(KEYS, DEVICE_CODE_FILE), 'utf8').trim();
  secrets.push(c, c.replace('-', ''));
  return c;
};
const sessionIdFromJar = (b: Browser) => secretHash(b.jar.get(SESSION_COOKIE) ?? '');
/** 대시보드에서 따로 로그인하고 방금 6자리를 다시 넣은(5분 안) 세션 하나를 그 브라우저에 심는다(로그인 양식 대신 — 같은 30초 칸 두 번
 *  거절을 피한다 · 11-07 F2 의 "6자리 다시"는 아래 그 절이 진짜 길로 본다) */
function sessionInto(b: Browser) {
  const s = createSession(ownerId, '192.168.0.31', 'test-browser', new Date(now()));
  markStepUp(s.id, new Date(now()));
  b.jar.set(SESSION_COOKIE, s.token);
  secrets.push(s.token);
  return s;
}
/** 다음 30초 칸의 6자리 — 같은 칸은 두 번 안 받는다(로그인 · 6자리 다시가 같은 칸을 쓴다) → 허브 시계를 한 칸 민다 */
const nextCode = () => {
  skew += 30_000;
  return totp();
};
/** 6자리 다시 화면 → 맞는 6자리 → 303 → 다시 그린 화면 */
async function passSixDigits(b: Browser, page: Page): Promise<Page> {
  assert.match(page.text, /action="\/approve\/step-up"/, '6자리 다시 화면이어야');
  const res = await b.post('/approve/step-up', { ...formOf(page), code: nextCode() });
  assert.equal(res.status, 303);
  return b.go(res.headers.get('location') ?? '/approve');
}

/** authorize → 넘김 화면 → 진행 id(기본 = 위에서 등록한 클라이언트) */
async function authorize(b: Browser, client = clientId, redirect = REDIRECT) {
  const { verifier, challenge } = pkce();
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: client,
    redirect_uri: redirect,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st-1',
    resource: `${base}/mcp`,
  });
  const bounce = await b.go(`/authorize?${q}`);
  const id = bounce.text.match(/url=\/approve\?id=([A-Za-z0-9_]+)/)?.[1] ?? '';
  return { verifier, id, bounce };
}

function assertPageHeaders(p: Page, what: string) {
  const csp = p.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'none'/, `${what}: 스크립트 0 CSP`);
  assert.doesNotMatch(csp, /script-src/, `${what}: 스크립트를 열지 않는다`);
  assert.match(csp, /frame-ancestors 'none'/, what);
  assert.match(csp, /form-action 'self'/, what);
  assert.equal(p.headers.get('referrer-policy'), 'same-origin', `${what}: no-referrer 면 크롬이 Origin 을 null 로 보낸다`);
  assert.equal(p.headers.get('cache-control'), 'no-store', what);
  assert.equal(p.headers.get('x-frame-options'), 'DENY', what);
}

const A = new Browser();
let deviceA = '';

describe('넘김 화면 · 머리', () => {
  test('⭐ authorize = 우리 화면으로 넘기는 정적 화면(meta refresh 0 · 스크립트 0) — 바깥에서 연 첫 이동 뒤 같은 사이트 이동', async () => {
    const { id, bounce } = await authorize(A);
    assert.equal(bounce.status, 200);
    assert.match(id, /^az_[0-9a-f]{16}$/);
    assert.match(bounce.text, /<meta http-equiv="refresh" content="0;url=\/approve\?id=az_/);
    assert.doesNotMatch(bounce.text, /<script/i);
    assertPageHeaders(bounce, '넘김 화면');
  });

  test('허용 화면 form-action = self + 돌아갈 곳(크롬은 양식 뒤 302 에도 건다) — 루프백 원점 · 앱 스킴 · [::1] 은 http:', () => {
    assert.equal(formActionFor('http://localhost:53682/callback'), "'self' http://localhost:53682");
    assert.equal(formActionFor('http://127.0.0.1:9/cb'), "'self' http://127.0.0.1:9");
    assert.equal(formActionFor('claude://oauth/callback'), "'self' claude:");
    assert.equal(formActionFor('http://[::1]:7/cb'), "'self' http:");
  });
});

describe('⭐ 끝까지 — 로그인 → 첫 기기 코드 → 허용 → 토큰', () => {
  let flow: { verifier: string; id: string };
  let code = '';

  test('세션 없음 = 로그인 양식 · Origin 없거나 다르면 403 · 틀리면 어느 것이 틀렸는지 안 말함 · 맞으면 303 + 세션 쿠키', async () => {
    flow = await authorize(A);
    const first = await A.go(`/approve?id=${flow.id}`);
    assert.equal(first.status, 200);
    assert.match(first.text, /action="\/approve\/login"/);
    assert.match(first.text, /휴대폰\(인증 앱\)을 바꾸거나 잃었으면.*<code>\/help\/login<\/code> 8 절/, '11-07 — 6자리를 못 낼 때의 안내');
    assertPageHeaders(first, '로그인 양식');

    const noOrigin = await A.post('/approve/login', { ...formOf(first), login: 'owner', password: PASSWORD, code: totp() }, {});
    assert.equal(noOrigin.status, 403, 'Origin 없음');
    const other = await A.go(`/approve?id=${flow.id}`);
    const badOrigin = await A.post('/approve/login', { ...formOf(other), login: 'owner', password: PASSWORD, code: totp() }, { origin: 'http://evil.test' });
    assert.equal(badOrigin.status, 403, '다른 Origin');

    const again = await A.go(`/approve?id=${flow.id}`);
    const wrong = await A.post('/approve/login', { ...formOf(again), login: 'owner', password: PASSWORD + 'x', code: totp() });
    assert.equal(wrong.status, 401);
    assert.match(wrong.text, /맞지 않는 것이 있습니다/);
    assert.equal(A.jar.has(SESSION_COOKIE), false);

    const ok = await A.post('/approve/login', { ...formOf(wrong), login: 'owner', password: PASSWORD, code: totp() });
    assert.equal(ok.status, 303);
    assert.equal(ok.headers.get('location'), `/approve?id=${flow.id}`);
    assert.ok(A.jar.has(SESSION_COOKIE), '대시보드와 같은 세션 쿠키');
  });

  test('승인된 기기 0 = 첫 기기 코드(키 폴더) — 틀리면 400 · 맞으면 기기 쿠키 + 코드는 새로(한 번)', async () => {
    const page = await A.go(`/approve?id=${flow.id}`);
    assert.equal(page.status, 200);
    assert.match(page.text, /action="\/approve\/device-code"/);
    assert.ok(page.text.includes(DEVICE_CODE_FILE), '파일 자리를 알려 준다');
    const bad = await A.post('/approve/device-code', { ...formOf(page), device_code: 'AAAAA-AAAAA' });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /코드가 맞지 않습니다/);

    const used = deviceCode();
    const ok = await A.post('/approve/device-code', { ...formOf(bad), device_code: used });
    assert.equal(ok.status, 303);
    assert.ok(A.jar.has(DEVICE_COOKIE));
    assert.match(ok.headers.getSetCookie().join('\n'), /__Host-hub_device=[^;]+; Path=\/; Secure; HttpOnly; SameSite=Lax/);
    deviceA = secretHash(A.jar.get(DEVICE_COOKIE)!);
    assert.notEqual(deviceCode(), used, '쓴 코드는 새로 바뀐다');
    const row = sqlite.prepare('SELECT approved_via, user_id FROM hub_devices WHERE id = ?').get(deviceA) as { approved_via: string; user_id: string };
    assert.deepEqual(row, { approved_via: 'code', user_id: ownerId });
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'device_approved' ORDER BY id DESC").get() as { detail: string };
    assert.match(ev.detail, /^[0-9a-f]{8} via=code$/);
  });

  test('허용 화면 — 이름은 이스케이프 · 처음 보는 등록 표시 · form-action 에 돌아갈 곳', async () => {
    const page = await A.go(`/approve?id=${flow.id}`);
    assert.equal(page.status, 200);
    assert.match(page.text, /action="\/approve\/decide"/);
    assert.ok(page.text.includes('&lt;b&gt;Claude&lt;/b&gt; Code'), '이름은 이스케이프');
    assert.ok(!page.text.includes('<b>Claude</b>'), '받은 이름을 그대로 싣지 않는다');
    // 11-14 — 모르는 이름 = 등록한 이름 그대로(자기신고 표시 없음) · 루프백 콜백 꼬리 = 로컬 앱(터미널 · 데스크톱 다리 — 가를 수 없는 것을 단정하지 않음)
    assert.ok(page.text.includes('<b>&lt;b&gt;Claude&lt;/b&gt; Code</b>(로컬 앱(터미널 · 데스크톱 다리)) 를 허용할까요?'), page.text.match(/<p><b>[^\n]*?를 허용할까요\?/)?.[0]);
    assert.match(page.text, /처음 보는 등록/);
    assertPageHeaders(page, '허용 화면');
    assert.match(page.headers.get('content-security-policy') ?? '', /form-action 'self' http:\/\/localhost:53682/);
  });

  test('⭐ 허용 → redirect_uri 로 302(코드 · state) → 진행은 끝(410) → 토큰(PKCE) · 가족에 승인한 기기', async () => {
    const page = await A.go(`/approve?id=${flow.id}`);
    const res = await A.post('/approve/decide', { ...formOf(page), decision: 'allow' });
    assert.equal(res.status, 302);
    const loc = new URL(res.headers.get('location') ?? '');
    assert.equal(`${loc.origin}${loc.pathname}`, REDIRECT);
    assert.equal(loc.searchParams.get('state'), 'st-1');
    code = loc.searchParams.get('code') ?? '';
    assert.ok(code.length > 20);
    secrets.push(code);
    assert.equal((await A.go(`/approve?id=${flow.id}`)).status, 410, '진행은 한 번');

    const t = await fetch(base + '/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: flow.verifier, client_id: clientId, redirect_uri: REDIRECT, resource: `${base}/mcp` }).toString(),
    });
    const tok = (await t.json()) as Record<string, string>;
    assert.equal(t.status, 200, String(tok.error ?? ''));
    secrets.push(tok.access_token, tok.refresh_token);
    const v = verifyAccess(tok.access_token, new Date(now()));
    assert.ok(v.ok);
    assert.equal(getFamily(v.family.id)?.approvedByDevice, deviceA, '가족에 승인한 기기');
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'oauth_approved' ORDER BY id DESC").get() as { detail: string };
    assert.match(ev.detail, /^client=[0-9a-f]{8} kind=cli device=[0-9a-f]{8}$/);
  });

  test('⭐ 같은 브라우저의 두 번째 로그인 = 비밀번호는 건너뛰고 6자리만 다시(11-07 F2) → 허용 화면(처음 보는 표시 없음) · 거절 → error=access_denied', async () => {
    const f = await authorize(A);
    const six = await A.go(`/approve?id=${f.id}`);
    assert.equal(six.status, 200);
    assert.match(six.text, /action="\/approve\/step-up"/);
    assert.doesNotMatch(six.text, /name="password"/, '비밀번호는 묻지 않는다');
    assert.doesNotMatch(six.text, /action="\/approve\/decide"/);
    assert.match(six.text, /<b>owner<\/b> 로 로그인돼 있어 비밀번호는 건너뜁니다/);
    assertPageHeaders(six, '6자리 다시');
    const page = await passSixDigits(A, six);
    assert.match(page.text, /action="\/approve\/decide"/);
    assert.match(page.text, /쓰는 동안 이어지고 툴 호출이 24시간 없으면 끝\(길어도 \d\d-\d\d 04:00 까지/, '허용 화면이 새 유지 규칙을 말한다');
    assert.doesNotMatch(page.text, /처음 보는 등록/);
    const res = await A.post('/approve/decide', { ...formOf(page), decision: 'deny' });
    assert.equal(res.status, 302);
    const loc = new URL(res.headers.get('location') ?? '');
    assert.equal(loc.searchParams.get('error'), 'access_denied');
    assert.equal(loc.searchParams.get('state'), 'st-1');
    assert.equal(loc.searchParams.get('code'), null);
    assert.equal((await A.go(`/approve?id=${f.id}`)).status, 410);
  });
});

describe('⭐ 다시 승인 = 6자리 다시(11-07 F2 · 리포트 #2208 00 절)', () => {
  test('⭐ 5분이 지나면 다시 묻는다 · 6자리 화면의 양식으로는 허용 못 한다(코드 없이 돌려보냄) · 거절은 된다', async () => {
    skew += STEP_UP_MS + 1000; // 앞 시험의 6자리(5분 창)가 지나게
    const f = await authorize(A);
    const six = await A.go(`/approve?id=${f.id}`);
    assert.match(six.text, /action="\/approve\/step-up"/);
    const sneak = await A.post('/approve/decide', { ...formOf(six), decision: 'allow' });
    assert.equal(sneak.status, 303, '6자리를 안 거친 허용 = 화면으로 돌려보낸다');
    assert.equal(sneak.headers.get('location'), `/approve?id=${f.id}`);
    const still = await A.go(`/approve?id=${f.id}`);
    assert.match(still.text, /action="\/approve\/step-up"/, '진행은 살아 있고 여전히 6자리');
    const deny = await A.post('/approve/decide', { ...formOf(still), decision: 'deny' });
    assert.equal(deny.status, 302);
    assert.equal(new URL(deny.headers.get('location') ?? '').searchParams.get('error'), 'access_denied', '거절은 언제나 된다');
  });

  test('⭐ 틀린 6자리 = 그 화면에 이유(403 · 기록 step_up_fail) · 맞으면 기록 step_up_ok · 세션이 없으면 로그인 양식', async () => {
    const count = (k: string) => (sqlite.prepare('SELECT count(*) AS n FROM auth_events WHERE kind = ?').get(k) as { n: number }).n;
    const fails = count('step_up_fail');
    const oks = count('step_up_ok');
    const f = await authorize(A);
    const six = await A.go(`/approve?id=${f.id}`);
    const wrong = await A.post('/approve/step-up', { ...formOf(six), code: totp() === '000000' ? '111111' : '000000' });
    assert.equal(wrong.status, 403);
    assert.match(wrong.text, /6자리가 맞지 않습니다/);
    assert.match(wrong.text, /action="\/approve\/step-up"/, '다시 넣을 양식');
    assert.equal(count('step_up_fail'), fails + 1);
    const E = new Browser();
    const noSession = await E.post('/approve/step-up', { ...formOf(wrong), code: nextCode() });
    assert.equal(noSession.status, 401);
    assert.match(noSession.text, /action="\/approve\/login"/);
    const again = await A.go(`/approve?id=${f.id}`);
    const page = await passSixDigits(A, again);
    assert.match(page.text, /action="\/approve\/decide"/);
    assert.equal(count('step_up_ok'), oks + 1);
  });

  test('⭐ 진행 안에서 받은 6자리는 그 진행 동안 산다(5분이 지나도 · 번호 대기가 길어도) · 다른 진행은 다시', async () => {
    skew += STEP_UP_MS + 1000;
    const f = await authorize(A);
    const page = await passSixDigits(A, await A.go(`/approve?id=${f.id}`));
    assert.match(page.text, /action="\/approve\/decide"/);
    skew += STEP_UP_MS + 1000; // 그 6자리의 5분 창이 지났다 — 진행(10분)은 아직
    const later = await A.go(`/approve?id=${f.id}`);
    assert.match(later.text, /action="\/approve\/decide"/, '같은 진행은 다시 안 묻는다');
    const g = await authorize(A);
    assert.match((await A.go(`/approve?id=${g.id}`)).text, /action="\/approve\/step-up"/, '다른 진행은 다시 묻는다');
    const res = await A.post('/approve/decide', { ...formOf(later), decision: 'deny' });
    assert.equal(res.status, 302);
  });
});

// 11-14 작은 고침 ② — 소유자가 본 허용 화면 "MCP CLI Proxy(CLI(터미널)) 를 허용할까요?"(데스크톱 앱의 mcp-remote 다리 · 리포트 hub-auth-k6 #2276 R7)
describe('⭐ 허용 화면의 이름 · 종류(11-14) — 알려진 다리 이름 = 알아볼 이름 + 자기신고 이름 · 저장 · 기록 갈래 값은 그대로', () => {
  test('⭐ "MCP CLI Proxy"(mcp-remote · 돌아갈 곳 127.0.0.1) — ko · en 허용 화면 · oauth_clients kind · auth_events kind=cli 그대로', async () => {
    const back = 'http://127.0.0.1:61555/oauth/callback';
    const reg = await fetch(base + '/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'MCP CLI Proxy', redirect_uris: [back], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
    });
    const bridge = String(((await reg.json()) as Record<string, unknown>).client_id);
    skew += STEP_UP_MS + 1000; // 앞 시험의 6자리(5분 창)가 지나게 — 진짜 길(6자리 다시)로
    const f = await authorize(A, bridge, back);
    const page = await passSixDigits(A, await A.go(`/approve?id=${f.id}`));
    assert.match(page.text, /action="\/approve\/decide"/);
    const ask = (p: Page) => p.text.match(/<p>(?:Allow )?<b>[^\n]*?(?:를 허용할까요\?|\)\?)/)?.[0] ?? '';
    assert.ok(page.text.includes('<b>mcp-remote 다리(데스크톱 앱 등)</b>(로컬 앱(터미널 · 데스크톱 다리) · 자기신고 이름 MCP CLI Proxy) 를 허용할까요?'), ask(page));
    assert.doesNotMatch(page.text, /CLI\(터미널\)/, '옛 꼬리 글(터미널이라 단정) 없음');
    const en = await A.go(`/approve?id=${f.id}`, { headers: { 'accept-language': 'en' } });
    assert.ok(en.text.includes('Allow <b>mcp-remote bridge (desktop app etc.)</b> (local app (terminal · desktop bridge) · self-reported name MCP CLI Proxy)?'), ask(en));
    const res = await A.post('/approve/decide', { ...formOf(en), decision: 'allow' });
    assert.equal(res.status, 302);
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'oauth_approved' ORDER BY id DESC").get() as { detail: string };
    assert.equal(ev.detail.slice(0, 16), `client=${bridge.slice(0, 8)} `);
    assert.match(ev.detail, / kind=cli /, '기록의 갈래 값은 그대로');
    assert.deepEqual(sqlite.prepare('SELECT client_name, kind FROM oauth_clients WHERE client_id = ?').get(bridge), { client_name: 'MCP CLI Proxy', kind: 'cli' }, '저장 값은 그대로');
  });
});

describe('⭐ 새 브라우저 — 번호 맞추기', () => {
  const B = new Browser();

  test('승인된 기기가 있으면 새 브라우저는 두 자리 번호 대기(5초마다 다시 그림) · 대시보드 목록엔 번호가 없다', async () => {
    sessionInto(B);
    const f = await authorize(B);
    const page = await B.go(`/approve?id=${f.id}`);
    assert.equal(page.status, 200);
    assert.match(page.text, new RegExp(`<meta http-equiv="refresh" content="${NUMBER_REFRESH_S}">`));
    assert.match(page.text, /<p class="num">\d\d<\/p>/);
    assert.doesNotMatch(page.text, /action="\/approve\/decide"/);
    assert.doesNotMatch(page.text, /device-code/);
    assertPageHeaders(page, '번호 대기');
    const waiting = waitingBrowserRequests(ownerId, now());
    assert.equal(waiting.length, 1);
    assert.equal('number' in waiting[0], false, '번호는 새 브라우저 화면에만');
  });

  test('저절로 다시 그리는 GET 은 세션의 마지막 사용을 안 고친다(F2 원칙 ② · 사람 동작이 아니다)', async () => {
    const f = await authorize(B);
    const back = new Date(now() - 5 * 60 * 1000).toISOString();
    sqlite.prepare('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?').run(back, sessionIdFromJar(B));
    await B.go(`/approve?id=${f.id}`);
    await B.go(`/approve?id=${f.id}`);
    const row = sqlite.prepare('SELECT last_used_at FROM hub_sessions WHERE id = ?').get(sessionIdFromJar(B)) as { last_used_at: string };
    assert.equal(row.last_used_at, back);
  });

  test('번호가 틀리면 그 요청 끝(P8) → 그 브라우저는 "허용되지 않았습니다" · 진행도 끝', async () => {
    const f = await authorize(B);
    const page = await B.go(`/approve?id=${f.id}`);
    const n = page.text.match(/<p class="num">(\d\d)<\/p>/)![1];
    const req = waitingBrowserRequests(ownerId, now()).find((r) => r.pendingId === f.id)!;
    assert.equal(decideBrowserRequest(req.id, { number: n === '00' ? '01' : '00', allow: true, userId: ownerId, bySessionRef: 'approver0001' }, now()), 'wrong_number');
    assert.equal(decideBrowserRequest(req.id, { number: n, allow: true, userId: ownerId, bySessionRef: 'approver0001' }, now()), 'decided', '끝난 요청은 다시 못 연다');
    const after = await B.go(`/approve?id=${f.id}`);
    assert.equal(after.status, 403);
    assert.match(after.text, /허용되지 않았습니다/);
    assert.equal(B.jar.has(DEVICE_COOKIE), false);
    assert.equal((await B.go(`/approve?id=${f.id}`)).status, 410);
  });

  test('⭐ 맞는 번호로 허용 → 그 세션의 브라우저만 기기 쿠키를 받는다(같은 진행을 연 다른 세션은 제 번호) · 다른 사람은 못 허용', async () => {
    const f = await authorize(B);
    const page = await B.go(`/approve?id=${f.id}`);
    const n = page.text.match(/<p class="num">(\d\d)<\/p>/)![1];
    const req = waitingBrowserRequests(ownerId, now()).find((r) => r.pendingId === f.id && r.state === 'waiting')!;
    assert.equal(decideBrowserRequest(req.id, { number: n, allow: true, userId: 'u_someone_else', bySessionRef: 'x' }, now()), 'not_yours');
    assert.equal(decideBrowserRequest(req.id, { number: ` ${n} `, allow: true, userId: ownerId, bySessionRef: 'approver0002' }, now()), 'approved');

    const C = new Browser();
    sessionInto(C);
    const cPage = await C.go(`/approve?id=${f.id}`);
    assert.match(cPage.text, /<p class="num">\d\d<\/p>/, '다른 세션은 제 요청(번호 대기)');
    assert.equal(C.jar.has(DEVICE_COOKIE), false, '남의 허용을 받아 가지 못한다');

    const got = await B.go(`/approve?id=${f.id}`);
    assert.equal(got.status, 200);
    assert.match(got.text, /action="\/approve\/decide"/, '허용된 브라우저는 곧바로 허용 화면');
    assert.ok(B.jar.has(DEVICE_COOKIE));
    const row = sqlite.prepare('SELECT approved_via, approved_by_session FROM hub_devices WHERE id = ?').get(secretHash(B.jar.get(DEVICE_COOKIE)!)) as Record<string, string>;
    assert.deepEqual(row, { approved_via: 'number', approved_by_session: 'approver0002' });
  });

  test('⭐ 늦은 승인 안내(11-10) — 번호 대기는 시작한 지 몇 분 · 돌아갈 곳 · "번호 허용은 끝내고 /mcp 다시"를 늘 말하고 3분부터 경고 꼴 · 허용 화면은 3분부터만', async () => {
    const D = new Browser();
    sessionInto(D);
    const f = await authorize(D);
    const early = await D.go(`/approve?id=${f.id}`);
    assert.match(early.text, /<p class="num">\d\d<\/p>/);
    assert.match(early.text, /<p class="note">로그인을 시작한 지 1분 안 · /, '곧바로는 보통 꼴');
    assert.ok(early.text.includes('[허용] 뒤 <code>http://localhost:53682</code> 가 열리지 않아도 번호 허용은 끝내세요'), '돌아갈 곳 = 그 진행의 redirect_uri 원점');
    assert.match(early.text, /<code>\/mcp<\/code> → 다시 인증하면 번호 없이 지나갑니다/);

    skew += LATE_LOGIN_MS;
    const late = await D.go(`/approve?id=${f.id}`);
    assert.match(late.text, /<p class="warn">로그인을 시작한 지 3분 · /, '3분부터 경고 꼴');

    const n = late.text.match(/<p class="num">(\d\d)<\/p>/)![1];
    const req = waitingBrowserRequests(ownerId, now()).find((r) => r.pendingId === f.id && r.state === 'waiting')!;
    assert.equal(decideBrowserRequest(req.id, { number: n, allow: true, userId: ownerId, bySessionRef: 'approver0003' }, now()), 'approved');
    const consent = await D.go(`/approve?id=${f.id}`);
    assert.match(consent.text, /action="\/approve\/decide"/);
    assert.match(consent.text, /<p class="warn">로그인을 시작한 지 3분 — 로그인을 연 프로그램\(Claude Code 등\)이 그사이 기다리기를 멈췄을 수 있습니다/, '늦게 온 허용 화면 = 경고 한 줄');
    assert.ok(consent.text.includes('[허용] 뒤 <code>http://localhost:53682</code> 가 열리지 않으면 그 머신에서 <code>/mcp</code> → 다시 인증하세요'));
    assert.equal((await D.post('/approve/decide', { ...formOf(consent), decision: 'deny' })).status, 302);

    const g = await authorize(D);
    let fresh = await D.go(`/approve?id=${g.id}`);
    if (/action="\/approve\/step-up"/.test(fresh.text)) fresh = await passSixDigits(D, fresh);
    assert.match(fresh.text, /action="\/approve\/decide"/, '이제 승인된 기기 = 곧바로 허용 화면');
    assert.doesNotMatch(fresh.text, /로그인을 시작한 지/, '곧바로 온 허용 화면엔 늦음 안내가 없다');
    assert.equal((await D.post('/approve/decide', { ...formOf(fresh), decision: 'deny' })).status, 302);
  });
});

describe('양식 · 진행 지키기', () => {
  test('같은 양식 토큰 두 번 · 다른 진행의 토큰 = 403', async () => {
    const f1 = await authorize(A);
    const f2 = await authorize(A);
    const p1 = await A.go(`/approve?id=${f1.id}`);
    const tok = formOf(p1);
    const crossed = await A.post('/approve/decide', { id: f2.id, form_token: tok.form_token, decision: 'deny' });
    assert.equal(crossed.status, 403, '다른 진행의 토큰');
    const p1b = await A.go(`/approve?id=${f1.id}`);
    const t2 = formOf(p1b);
    const once = await A.post('/approve/decide', { ...t2, decision: 'deny' });
    assert.equal(once.status, 302);
    const f3 = await authorize(A);
    const p3 = await A.go(`/approve?id=${f3.id}`);
    const t3 = formOf(p3);
    const odd = await A.post('/approve/decide', { ...t3, decision: 'maybe' });
    assert.equal(odd.status, 400, '허용 · 거절이 아닌 값');
    const twice = await A.post('/approve/decide', { ...t3, decision: 'deny' });
    assert.equal(twice.status, 403, '같은 진행에서 쓴 토큰을 다시');
  });

  test('기기 쿠키 없이 허용을 보내면 코드 없이 화면으로 돌려보낸다 · 세션 없이도', async () => {
    const D = new Browser();
    sessionInto(D);
    const f = await authorize(D);
    const page = await D.go(`/approve?id=${f.id}`); // 번호 대기 화면 — 양식 토큰이 없다
    assert.doesNotMatch(page.text, /name="form_token"/);
    const pa = await A.go(`/approve?id=${f.id}`); // A(기기) 가 같은 진행을 열어 양식을 얻어도
    const res = await D.post('/approve/decide', { ...formOf(pa), decision: 'allow' });
    assert.equal(res.status, 303, 'D 는 기기가 아니다');
    assert.equal(res.headers.get('location'), `/approve?id=${f.id}`);
    const pb = await A.go(`/approve?id=${f.id}`);
    const E = new Browser();
    const res2 = await E.post('/approve/decide', { ...formOf(pb), decision: 'allow' });
    assert.equal(res2.status, 303, '세션 없음');
  });

  test('모르는 진행 · 10분 지난 진행 = 410 "처음부터 다시"', async () => {
    assert.equal((await A.go('/approve?id=az_0000000000000000')).status, 410);
    assert.equal((await A.go('/approve')).status, 410);
    const f = await authorize(A);
    skew += PENDING_MS;
    try {
      const p = await A.go(`/approve?id=${f.id}`);
      assert.equal(p.status, 410);
      assert.match(p.text, /처음부터 다시/);
    } finally {
      skew -= PENDING_MS;
    }
  });
});

describe('첫 기기 코드 — 틀린 5번이면 새로 · 늦춤', () => {
  test('기기를 모두 회수하면 다시 코드 칸 · 틀린 5번 = 새 코드(허브 PC 직접도)', async () => {
    assert.equal(revokeDevice(deviceA, 'test'), true);
    for (const r of sqlite.prepare('SELECT id FROM hub_devices WHERE revoked_at IS NULL').all() as Array<{ id: string }>) revokeDevice(r.id, 'test');
    const f = await authorize(A);
    skew += STEP_UP_MS + 1000;
    const six = await A.go(`/approve?id=${f.id}`);
    const sneak = await A.post('/approve/device-code', { ...formOf(six), device_code: deviceCode() });
    assert.equal(sneak.status, 303, '6자리 전엔 첫 기기 코드도 안 받는다(맞는 코드라도)');
    assert.equal((sqlite.prepare('SELECT count(*) AS n FROM hub_devices WHERE revoked_at IS NULL').get() as { n: number }).n, 0);
    let page = await passSixDigits(A, await A.go(`/approve?id=${f.id}`));
    assert.match(page.text, /action="\/approve\/device-code"/, '승인된 기기 0 → 코드 칸');
    const before = deviceCode();
    for (let i = 1; i <= 5; i++) {
      page = await A.post('/approve/device-code', { ...formOf(page), device_code: 'ZZZZZ-ZZZZZ' });
      assert.equal(page.status, 400, `${i}번째`);
    }
    assert.match(page.text, /새 코드로 바꿨습니다/);
    assert.notEqual(deviceCode(), before);
  });

  test('LAN 에서 틀린 코드가 이어지면 늦춘다(429 · retry-after · 맞는 코드도) — 셋은 거저', async () => {
    const f = await authorize(A);
    let page = await A.go(`/approve?id=${f.id}`);
    if (/action="\/approve\/step-up"/.test(page.text)) page = await passSixDigits(A, page);
    const lan = { origin: base, 'x-forwarded-for': '192.168.0.77' };
    for (let i = 1; i <= 4; i++) {
      page = await A.post('/approve/device-code', { ...formOf(page), device_code: 'YYYYY-YYYYY' }, lan);
      assert.equal(page.status, 400, `${i}번째`);
    }
    page = await A.post('/approve/device-code', { ...formOf(page), device_code: deviceCode() }, lan);
    assert.equal(page.status, 429);
    assert.ok(Number(page.headers.get('retry-after')) >= 1);
    const ev = sqlite.prepare("SELECT count(*) AS n FROM auth_events WHERE kind = 'device_code_fail'").get() as { n: number };
    assert.ok(ev.n >= 9);
    assert.equal((sqlite.prepare('SELECT count(*) AS n FROM hub_devices WHERE revoked_at IS NULL').get() as { n: number }).n, 0, '늦춘 동안 맞는 코드도 안 받는다');
  });
});

describe('로그 위생(I13)', () => {
  test('비밀(비밀번호 · 코드 · 쿠키 · 인가 코드 · 토큰)이 출력에 0 · 사건 줄은 나왔다', () => {
    const text = out.join('');
    for (const s of secrets) if (s && s.length >= 8) assert.ok(!text.includes(s), '비밀 하나가 출력에 나왔다');
    assert.match(text, /auth\.device_approved|브라우저를 기기로 승인/);
    assert.match(text, /MCP 로그인 허용/);
    assert.match(text, /MCP 로그인 거절/);
    assert.match(text, /첫 기기 코드 거절/);
  });
});
