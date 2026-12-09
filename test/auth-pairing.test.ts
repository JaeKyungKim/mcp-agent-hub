// 2a-1 ⑥ 짝짓기(src/auth/oauth/{pairing,pair-api}.ts · POST /pair · GET /pair/:id · POST /auth/pairings/:id) — docs/DESIGN-auth-2a-1.md 7 절.
// 지키는 것: 로그인 모드 session · 계정이 있어야 · 상한(열린 20 · 한 주소 열린 3 · 한 주소 1시간 20 → 429 · 경고) · 로그인 없는 요청은 DB 에 안 쓴다(P2) ·
//   받아 가기는 비밀 + 요청한 주소에서만(모르는 id · 틀린 비밀 = 404 · 다른 주소 = 403 + 기록) · 허용은 승인된 기기에서만 · 틀린 번호 = 그 요청 끝(P8) ·
//   토큰은 받아 갈 때 한 번(30일 · 요청한 주소에 묶음 · 그 주소의 /mcp 에서 통한다) · 두 번째 = delivered · 10분 = expired ·
//   대시보드 목록엔 번호 · 비밀이 없다 · 비밀 · 토큰은 출력에 0.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-pair-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, csrfFor, markStepUp, SESSION_COOKIE } from '../src/auth/web-session';
import { approveDevice, DEVICE_COOKIE, DEVICE_TOKEN_MS, verifyDeviceToken } from '../src/auth/oauth/devices';
import {
  clearPairingsForTest,
  createPairing,
  decidePairing,
  MAX_PAIR_OPEN,
  MAX_PAIR_PER_HOUR,
  PAIR_MS,
  pollPairing,
  waitingPairings,
} from '../src/auth/oauth/pairing';
import { hasShape, PREFIX } from '../src/auth/oauth/secret';

let app: FastifyInstance;
let offApp: FastifyInstance;
let ownerId = '';
let sess: ReturnType<typeof createSession>;
let deviceCookie = '';
const MACHINE = '192.168.1.115';
const OTHER = '192.168.1.116';
const DASH = '192.168.1.110';
const secrets: string[] = [];
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  offApp = await buildApiApp({ loginMode: 'off', hostPolicy: null });
  await offApp.ready();
  const tap = (real: typeof realOut) =>
    function (this: unknown, chunk: string | Uint8Array, ...rest: unknown[]): boolean {
      out.push(String(chunk));
      return (real as (...x: unknown[]) => boolean)(chunk, ...rest);
    } as typeof process.stdout.write;
  process.stdout.write = tap(realOut);
  process.stderr.write = tap(realErr);
});

after(async () => {
  process.stdout.write = realOut;
  process.stderr.write = realErr;
  try {
    await app?.close();
    await offApp?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const start = (ip = MACHINE, body: object = { name: 'ubuntu-box', owner: 'jk@box' }, a = app) =>
  a.inject({ method: 'POST', url: '/pair', remoteAddress: ip, payload: body });
const poll = (id: string, secret: string | null, ip = MACHINE) =>
  app.inject({ method: 'GET', url: `/pair/${id}`, remoteAddress: ip, headers: secret === null ? {} : { authorization: `Bearer ${secret}` } });
const decide = (id: string, body: object, withDevice = true) =>
  app.inject({
    method: 'POST',
    url: `/auth/pairings/${id}`,
    remoteAddress: DASH,
    payload: body,
    headers: { cookie: `${SESSION_COOKIE}=${sess.token}${withDevice ? `; ${DEVICE_COOKIE}=${deviceCookie}` : ''}`, 'x-csrf-token': csrfFor(sess.token) },
  });
const eventCount = () => (sqlite.prepare('SELECT count(*) AS n FROM auth_events').get() as { n: number }).n;
/** 시작 → { id, number, secret } */
async function begin(ip = MACHINE) {
  const r = await start(ip);
  assert.equal(r.statusCode, 201, r.body);
  const b = r.json() as { id: string; number: string; secret: string; expiresAt: string; pollMs: number; ip: string };
  secrets.push(b.secret);
  return b;
}

describe('문 — 로그인 모드 · 계정', () => {
  test('루프백 전용 허브(off)는 404 login_off · 계정이 0개면 409 no_account(허용할 사람이 없다)', async () => {
    assert.equal((await start(MACHINE, undefined, offApp)).statusCode, 404);
    const r = await start();
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().error, 'no_account');
  });

  test('계정 · 세션 · 승인된 기기 준비', () => {
    ownerId = newUserId();
    createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
    sess = createSession(ownerId, DASH, 'ua');
    markStepUp(sess.id);
    deviceCookie = approveDevice({ userId: ownerId, via: 'code', ip: DASH }).token;
    secrets.push(sess.token, deviceCookie);
  });
});

describe('⭐ 그 머신 쪽 — 요청 · 확인', () => {
  test('⭐ POST /pair = 201 { id, 두 자리 번호, 비밀, 끝, 3초 } · DB 에 안 쓴다(P2) · 이름이 없으면 400', async () => {
    const before = eventCount();
    const b = await begin();
    assert.match(b.id, /^pr_[0-9a-f]{16}$/);
    assert.match(b.number, /^\d\d$/);
    assert.equal(b.secret.length, 43);
    assert.equal(b.pollMs, 3000);
    assert.equal(b.ip, MACHINE, '요청 주소 = 대시보드 줄의 주소(설정 스크립트가 사람에게 전할 줄에 싣는다 · 2a-3 10)');
    assert.ok(Math.abs(Date.parse(b.expiresAt) - Date.now() - PAIR_MS) < 5000);
    assert.equal(eventCount(), before, '로그인 없는 요청이 auth_events 에 쓰지 않는다');
    assert.equal((await start(MACHINE, { owner: 'x' })).statusCode, 400);
    assert.equal((await start(MACHINE, { name: '   ' })).statusCode, 400);
  });

  test('⭐ 확인 — 비밀 없음 · 틀림 · 모르는 id = 404(있는지 안 알린다) · 다른 주소 = 403 + 기록 · 맞으면 pending', async () => {
    const b = await begin();
    assert.equal((await poll(b.id, null)).statusCode, 404);
    assert.equal((await poll(b.id, 'x'.repeat(43))).statusCode, 404);
    assert.equal((await poll('pr_0000000000000000', b.secret)).statusCode, 404);
    const other = await poll(b.id, b.secret, OTHER);
    assert.equal(other.statusCode, 403);
    assert.equal(other.json().error, 'other_ip');
    const ev = sqlite.prepare("SELECT ip, detail FROM auth_events WHERE kind = 'pair_other_ip' ORDER BY id DESC").get() as { ip: string; detail: string };
    assert.deepEqual(ev, { ip: OTHER, detail: `${b.id} bound=${MACHINE}` });
    const ok = await poll(b.id, b.secret);
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().state, 'pending');
  });
});

describe('⭐ 대시보드 쪽 허용 → 받아 가기', () => {
  test('승인된 기기가 아니면 403 device_required · 목록엔 번호 · 비밀이 없다(이름 · 주인은 자기신고로)', async () => {
    clearPairingsForTest();
    const b = await begin();
    const r = await decide(b.id, { number: b.number, decision: 'allow' }, false);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'device_required');
    const ov = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: DASH, headers: { cookie: `${SESSION_COOKIE}=${sess.token}` } });
    const w = ov.json().waiting.find((x: { id: string }) => x.id === b.id);
    assert.deepEqual({ kind: w.kind, name: w.name, owner: w.owner, ip: w.ip }, { kind: 'pair', name: 'ubuntu-box', owner: 'jk@box', ip: MACHINE });
    assert.ok(!ov.body.includes(b.secret) && !('number' in w) && !('secretHash' in w));
    const raw = waitingPairings().find((x) => x.id === b.id)!;
    assert.ok(!('number' in raw) && !('secretHash' in raw), '저장소의 목록부터 번호 · 비밀 해시를 뺀다(REST 가 칸을 다시 골라도)');
  });

  test('⭐ 틀린 번호 = 409 + 그 요청 끝 → 그 머신은 denied · 다시 허용 못 함', async () => {
    const b = await begin(OTHER);
    const wrong = await decide(b.id, { number: b.number === '00' ? '01' : '00', decision: 'allow' });
    assert.equal(wrong.statusCode, 409);
    assert.equal(wrong.json().error, 'wrong_number');
    assert.equal((await decide(b.id, { number: b.number, decision: 'allow' })).statusCode, 409, '끝난 요청');
    assert.equal((await poll(b.id, b.secret, OTHER)).json().state, 'denied');
  });

  test('⭐ 맞는 번호 = 허용 → 다음 확인에서 기기 토큰 한 번(30일 · 요청한 주소에 묶음) → 두 번째는 delivered · 그 주소의 /mcp 에서 통한다', async () => {
    clearPairingsForTest();
    const b = await begin();
    const ok = await decide(b.id, { number: b.number, decision: 'allow' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().result, 'approved');
    const got = await poll(b.id, b.secret);
    assert.equal(got.statusCode, 200);
    const g = got.json() as { state: string; token: string; tokenId: string; tokenExpiresAt: string };
    secrets.push(g.token);
    assert.equal(g.state, 'approved');
    assert.ok(hasShape(g.token, PREFIX.device), 'hubdev_ + 43');
    assert.ok(Math.abs(Date.parse(g.tokenExpiresAt) - Date.now() - DEVICE_TOKEN_MS) < 5000);
    const row = sqlite.prepare('SELECT name, owner_label, bound_ip, user_id, approved_by_session FROM device_tokens WHERE id = ?').get(g.tokenId) as Record<string, string>;
    assert.deepEqual(row, { name: 'ubuntu-box', owner_label: 'jk@box', bound_ip: MACHINE, user_id: ownerId, approved_by_session: sess.id.slice(0, 12) });
    assert.equal((await poll(b.id, b.secret)).json().state, 'delivered', '토큰은 한 번');
    assert.ok(verifyDeviceToken(g.token, MACHINE).ok, '그 주소에서 통한다');
    assert.equal(verifyDeviceToken(g.token, OTHER).ok, false, '다른 주소는 안 된다');
    const kinds = (sqlite.prepare("SELECT kind FROM auth_events WHERE kind IN ('pair_approved', 'device_paired') ORDER BY id").all() as Array<{ kind: string }>).map((x) => x.kind);
    assert.deepEqual(kinds, ['pair_approved', 'device_paired']);
  });

  test('거절 = 그 머신은 denied · 토큰 없음', async () => {
    const b = await begin();
    assert.equal((await decide(b.id, { decision: 'deny' })).json().result, 'denied');
    const r = (await poll(b.id, b.secret)).json();
    assert.equal(r.state, 'denied');
    assert.equal('token' in r, false);
  });
});

describe('상한 · 시간', () => {
  test('⭐ 한 주소에 열린 요청 셋 · 넷째 = 429 + Retry-After + 경고 줄', async () => {
    clearPairingsForTest();
    for (let i = 0; i < 3; i++) await begin('192.168.1.150');
    const r = await start('192.168.1.150');
    assert.equal(r.statusCode, 429);
    assert.equal(r.json().error, 'too_many_from_ip');
    assert.equal(r.headers['retry-after'], '60');
    assert.match(out.join(''), /짝짓기 요청 거절 사유=too_many_from_ip ip=192\.168\.1\.150/);
  });

  test('⭐ 열린 요청 전체 상한(20) · 한 주소 1시간 상한(20 — 다른 주소는 그대로)', () => {
    clearPairingsForTest();
    const t0 = Date.now();
    for (let i = 0; i < MAX_PAIR_OPEN; i++) assert.ok(createPairing({ name: 'n', owner: null, ip: `10.0.${i}.1`, ua: null }, t0).ok);
    assert.deepEqual(createPairing({ name: 'n', owner: null, ip: '10.9.9.9', ua: null }, t0), { ok: false, reason: 'too_many_open' });
    clearPairingsForTest();
    // 한 주소 — 거절로 끝내 가며(열린 셋 상한을 피해) 1시간에 20 번
    assert.equal(MAX_PAIR_PER_HOUR, 20);
    for (let i = 0; i < MAX_PAIR_PER_HOUR; i++) {
      const r = createPairing({ name: 'loop', owner: null, ip: '10.7.7.7', ua: null }, t0 + i * 1000);
      assert.ok(r.ok, `${i + 1}번째`);
      if (r.ok) decidePairing(r.req.id, { number: null, allow: false, userId: 'u', bySessionRef: 's' }, t0 + i * 1000);
    }
    assert.deepEqual(createPairing({ name: 'loop', owner: null, ip: '10.7.7.7', ua: null }, t0 + 30_000), { ok: false, reason: 'too_many_per_hour' });
    assert.ok(createPairing({ name: 'other', owner: null, ip: '10.7.7.8', ua: null }, t0 + 30_000).ok, '다른 주소는 막히지 않는다');
    assert.ok(createPairing({ name: 'loop', owner: null, ip: '10.7.7.7', ua: null }, t0 + 61 * 60_000).ok, '한 시간이 지나면 다시');
  });

  test('⭐ 10분이 지나면 그 머신은 expired(410 꼴) · 대시보드 목록에서 빠진다 · 그 뒤 허용 못 함', () => {
    clearPairingsForTest();
    const t0 = Date.now();
    const r = createPairing({ name: 'late', owner: null, ip: MACHINE, ua: null }, t0);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(waitingPairings(t0).length, 1);
    assert.deepEqual(pollPairing(r.req.id, r.secret, MACHINE, t0 + PAIR_MS), { kind: 'expired' });
    assert.equal(waitingPairings(t0 + PAIR_MS).length, 0);
    assert.equal(decidePairing(r.req.id, { number: r.req.number, allow: true, userId: ownerId, bySessionRef: 's' }, t0 + PAIR_MS), 'not_found');
  });

  test('번호는 기다리는 요청끼리 겹치지 않는다', () => {
    clearPairingsForTest();
    const nums = new Set<string>();
    for (let i = 0; i < MAX_PAIR_OPEN; i++) {
      const r = createPairing({ name: 'n', owner: null, ip: `10.1.${i}.1`, ua: null });
      assert.ok(r.ok);
      if (r.ok) nums.add(r.req.number);
    }
    assert.equal(nums.size, MAX_PAIR_OPEN);
  });
});

describe('로그 위생(I13)', () => {
  test('비밀 · 토큰 · 세션 · 기기 쿠키가 출력에 0 · 요청 · 받아 감 줄은 나왔다', () => {
    const text = out.join('');
    for (const s of secrets) assert.ok(!text.includes(s), '비밀 하나가 출력에 나왔다');
    assert.match(text, /짝짓기 요청 pr_[0-9a-f]{16} ip=192\.168\.1\.115 name=ubuntu-box\(자기신고\)/);
    assert.match(text, /짝짓기 끝 — 기기 토큰 dvt_[0-9a-f]{12} 을 192\.168\.1\.115\(ubuntu-box\) 에 줬다/);
  });
});
