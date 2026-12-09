// 사람 로그인 1단계 ⑤ — 첫 등록 /setup(F8 · C1 · D4 · docs/DESIGN-hub-auth.md 0-2 · 0-3).
// 지키는 것: 허브 PC 에서 직접(루프백 + 프록시 표시 없음) + localhost 이름 + Origin + 양식 토큰 + 키 폴더 일회용 코드일 때만 열린다 ·
//   다른 곳은 안내만(등록 주소를 문구에) · 루프백 전용 = 꺼짐 · LAN 평문 = HTTPS 안내 · ② 에서만 계정이 생기고 끊기면 아무것도 안 남는다 ·
//   첫 계정 뒤 닫힌다 · 틀린 코드 5번이면 새 코드 · 응답은 no-store + 스크립트 0 CSP.
// 진짜 대시보드 프록시 경유 = hub-ui/test/setup-via-proxy.test.ts. ⛔ 시험도 비밀(코드 · TOTP 비밀 · 쿠키)을 출력하지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-setup-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { prepareSetupCode, resetSetupStateForTest, SETUP_URL } from '../src/auth/setup';
import { SETUP_CODE_FILE, rotateSetupCode } from '../src/auth/setup-code';
import { base32Decode, hotp, totpStep } from '../src/auth/totp';
import { accountCount } from '../src/auth/users';
import { SESSION_COOKIE } from '../src/auth/web-session';

let app: FastifyInstance;
before(async () => {
  // HTTPS 허브와 같게 Host 검사 없이(평문 허브의 DNS rebinding 검사는 src/util/host-check.ts — 여기선 /setup 자신의 이름 검사를 본다)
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

const LOCAL = { host: 'localhost:4001' };
const ORIGIN = { ...LOCAL, origin: 'https://localhost:4001' };
const codeFile = () => path.join(KEYS, SETUP_CODE_FILE);
const readCode = () => readFileSync(codeFile(), 'utf8').trim();
const field = (html: string, name: string) => html.match(new RegExp(`name="${name}" value="([^"]*)"`))?.[1] ?? '';
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const FORM_CT = { 'content-type': 'application/x-www-form-urlencoded' };

async function get(remoteAddress: string, headers: Record<string, string> = LOCAL) {
  return app.inject({ method: 'GET', url: '/setup', remoteAddress, headers });
}
async function post(url: string, body: Record<string, string>, headers: Record<string, string> = ORIGIN, remoteAddress = '127.0.0.1') {
  return app.inject({ method: 'POST', url, remoteAddress, headers: { ...headers, ...FORM_CT }, payload: form(body) });
}

describe('첫 등록 — 열리는 곳 · 안내만인 곳', () => {
  test('기동 때 등록이 열려 있으면 키 폴더에 새 코드 · 로그엔 자리만 · session 모드가 아니면 키 폴더를 안 건드린다', () => {
    prepareSetupCode('off');
    prepareSetupCode('https_required');
    assert.ok(!existsSync(codeFile()), '루프백 · 평문 허브는 코드를 안 만든다');
    prepareSetupCode('session');
    assert.ok(existsSync(codeFile()));
    assert.match(readCode(), /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });

  test('다른 PC · 대시보드 프록시 꼴 · 남의 Host 는 안내만 — 등록 주소를 문구에', async () => {
    for (const [why, r] of [
      ['LAN', await get('192.168.1.110')],
      ['프록시 꼴(루프백 + X-Forwarded-For)', await get('127.0.0.1', { ...LOCAL, 'x-forwarded-for': '192.168.1.110' })],
      ['터널 꼴(Forwarded)', await get('127.0.0.1', { ...LOCAL, forwarded: 'for=203.0.113.9' })],
      ['남의 Host', await get('127.0.0.1', { host: 'evil.example:4001' })],
      ['허브 PC 의 LAN 주소로 연 것', await get('127.0.0.1', { host: '192.168.1.210:4001' })],
    ] as const) {
      assert.equal(r.statusCode, 403, why);
      assert.ok(r.body.includes(SETUP_URL), `${why}: 등록 주소 안내`);
      assert.ok(!r.body.includes('name="setup_code"'), `${why}: 양식이 없다`);
    }
  });

  test('루프백 전용 = 꺼짐 · LAN 평문 = HTTPS 안내', async () => {
    for (const [mode, status, words] of [
      ['off', 404, '꺼져'],
      ['https_required', 403, 'HTTPS'],
    ] as const) {
      const a = await buildApiApp({ loginMode: mode });
      const r = await a.inject({ method: 'GET', url: '/setup', remoteAddress: '127.0.0.1', headers: LOCAL });
      assert.equal(r.statusCode, status, mode);
      assert.ok(r.body.includes(words), mode);
      assert.ok(!r.body.includes('name="setup_code"'));
      await a.close();
    }
  });

  test('허브 PC 직접 · localhost 면 양식 — 스크립트 0 CSP · no-store · ETag 없음', async () => {
    const r = await get('127.0.0.1');
    assert.equal(r.statusCode, 200);
    assert.ok(r.body.includes('name="setup_code"'));
    assert.match(String(r.headers['content-security-policy']), /default-src 'none'.*frame-ancestors 'none'.*base-uri 'none'/);
    assert.ok(!String(r.headers['content-security-policy']).includes('script-src'));
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['etag'], undefined);
    // 브라우저가 양식 POST 에 Origin 을 실어 보내게 — no-referrer 면 크롬이 Origin: null 을 보낸다(11-02 격리 허브 실측 · 등록이 늘 막혔다)
    assert.equal(r.headers['referrer-policy'], 'same-origin');
    assert.ok(!r.body.includes('<script'));
    for (const h of ['127.0.0.1:4001', '[::1]:4001']) assert.equal((await get('127.0.0.1', { host: h })).statusCode, 200, h);
    assert.equal((await get('::1')).statusCode, 200);
  });
});

describe('첫 등록 — 양식 · 코드 · TOTP', () => {
  test('Origin 없음 · 남의 Origin · 양식 토큰 없음/재사용은 거절', async () => {
    const tok = field((await get('127.0.0.1')).body, 'form_token');
    const body = { form_token: tok, setup_code: readCode(), login: 'owner', password: 'long-enough-pw', password2: 'long-enough-pw' };
    assert.equal((await post('/setup', body, LOCAL)).statusCode, 403, 'Origin 없음');
    const tok2 = field((await get('127.0.0.1')).body, 'form_token');
    assert.equal((await post('/setup', { ...body, form_token: tok2 }, { ...LOCAL, origin: 'https://evil.example' })).statusCode, 403, '남의 Origin');
    const tok3 = field((await get('127.0.0.1')).body, 'form_token');
    assert.equal((await post('/setup', { ...body, form_token: tok3 }, { ...LOCAL, origin: 'null' })).statusCode, 403, 'Origin: null(불투명 출처)');
    assert.equal((await post('/setup', { ...body, form_token: 'nope' })).statusCode, 403, '없는 양식 토큰');
    assert.equal((await post('/setup', { ...body, form_token: tok2 })).statusCode, 403, '쓴 양식 토큰');
    assert.equal(accountCount(), 0);
  });

  test('틀린 코드는 거절 · 5번이면 새 코드로 바뀐다', async () => {
    const before = readCode();
    for (let i = 1; i <= 5; i++) {
      const tok = field((await get('127.0.0.1')).body, 'form_token');
      const r = await post('/setup', { form_token: tok, setup_code: 'WRONG-CODE0', login: 'owner', password: 'long-enough-pw', password2: 'long-enough-pw' });
      assert.equal(r.statusCode, 400);
      assert.ok(r.body.includes(i < 5 ? '맞지 않습니다' : '새 코드'), `${i}번째`);
    }
    assert.notEqual(readCode(), before, '새 코드');
    assert.equal(accountCount(), 0);
  });

  test('ID · 비밀번호 규칙', async () => {
    for (const [why, extra, words] of [
      ['ID 모양', { login: 'has space' }, 'ID 는'],
      ['짧은 비밀번호', { password: 'short', password2: 'short' }, '이상'],
      ['되풀이 비밀번호', { password: 'aaaaaaaaaaa', password2: 'aaaaaaaaaaa' }, '되풀이'],
      ['ID 가 든 비밀번호', { password: 'owner-12345x', password2: 'owner-12345x' }, 'ID 가'],
      ['다른 비밀번호', { password2: 'long-enough-pX' }, '다릅니다'],
    ] as const) {
      const tok = field((await get('127.0.0.1')).body, 'form_token');
      const r = await post('/setup', { form_token: tok, setup_code: readCode(), login: 'owner', password: 'long-enough-pw', password2: 'long-enough-pw', ...extra });
      assert.equal(r.statusCode, 400, why);
      assert.ok(r.body.includes(words), why);
    }
  });

  test('① → ② QR + 글자 → 틀린 6자리는 계정 없음 → 맞는 6자리 = 계정 + 세션 쿠키 · 코드 파일 지움 · 기록', async () => {
    resetSetupStateForTest();
    const tok = field((await get('127.0.0.1')).body, 'form_token');
    const r1 = await post('/setup', { form_token: tok, setup_code: readCode().toLowerCase(), login: 'owner', password: 'long-enough-pw', password2: 'long-enough-pw' });
    assert.equal(r1.statusCode, 200);
    assert.ok(r1.body.includes('<svg') && r1.body.includes('aria-label="TOTP 등록 QR"'), 'QR');
    assert.equal(r1.headers['cache-control'], 'no-store');
    const secretText = r1.body.match(/<p class="secret">([A-Z2-7 ]+)<\/p>/)?.[1] ?? '';
    assert.ok(secretText.length >= 32, '비밀 글자');
    assert.equal(accountCount(), 0, '② 전에는 계정이 없다');
    const secret = base32Decode(secretText);
    const pending = field(r1.body, 'pending');

    const bad = await post('/setup/finish', { form_token: field(r1.body, 'form_token'), pending, code: '000000' === hotp(secret, totpStep(Date.now())) ? '111111' : '000000' });
    assert.equal(bad.statusCode, 400);
    assert.equal(accountCount(), 0);

    const ok = await post('/setup/finish', { form_token: field(bad.body, 'form_token'), pending, code: hotp(secret, totpStep(Date.now())) });
    assert.equal(ok.statusCode, 200);
    assert.ok(ok.body.includes('등록 끝'));
    const cookie = String(ok.headers['set-cookie']);
    assert.ok(cookie.startsWith(`${SESSION_COOKIE}=`) && cookie.includes('Secure') && cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict'));
    assert.equal(accountCount(), 1);
    assert.ok(!existsSync(codeFile()), '코드는 한 번 쓰면 끝');
    const row = sqlite.prepare("SELECT login, state, totp_box, password_hash FROM hub_users").get() as Record<string, string>;
    assert.equal(row.login, 'owner');
    assert.match(row.totp_box, /^v1\./, 'TOTP 비밀은 암호문');
    assert.ok(!row.totp_box.includes(secretText.replace(/ /g, '')));
    assert.match(row.password_hash, /^scrypt\$/);
    const ev = sqlite.prepare("SELECT kind, detail FROM auth_events WHERE kind = 'setup'").get() as Record<string, string>;
    assert.deepEqual(ev, { kind: 'setup', detail: 'created' });
  });

  test('첫 계정 뒤 닫힌다 — localhost 에서도 · 기동 때 코드 파일을 지운다', async () => {
    const r = await get('127.0.0.1');
    assert.equal(r.statusCode, 409);
    assert.ok(!r.body.includes('name="setup_code"'));
    const lan = await get('192.168.1.110');
    assert.ok(lan.body.includes('이미 계정이 있습니다') && !lan.body.includes(SETUP_URL), '계정이 있으면 등록 주소 대신 로그인 안내');
    prepareSetupCode('session');
    assert.ok(!existsSync(codeFile()));
    rotateSetupCode();
    prepareSetupCode('off');
    assert.ok(existsSync(codeFile()), 'session 이 아닌 기동은 남의 코드 파일을 지우지 않는다(시험 · 격리 허브)');
  });
});
