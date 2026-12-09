// 2a-1 ④ /mcp 고르는 문(src/auth/mcp-gate.ts · src/index.ts 손잡이) — docs/DESIGN-auth-2a-1.md 6 절 · 끝 기준 ① ~ ⑤ · ⑦ ⑨.
// 지키는 것: 머리 없는 머신은 401(2a-3 · 계정이 있는 허브 — 계정 0개 · 본문 · 언어는 test/auth-2a3-gate.test.ts) · 틀린 키는 401 이지 무인증으로 안 내려간다(principal.ts 머리) · X-Hub-Auth: oauth 면 로그인부터
//   (WWW-Authenticate 에 error 코드 없이 · 보호 자원 메타 주소) · 기기 토큰은 묶인 IP 만(다른 IP = 401 + 경고 + 기록) · 운영 토큰은 허브 PC
//   직접만 · 판정 중 예외 = 503(401 아님 · I2 · I3) · 세션은 initialize 신원에 묶이고 다르면 404 · 회수 = 그 가족 · 기기 토큰의 세션만 닫힘 ·
//   스트림 수명 ≤ access · 로그인 모드가 session 이 아니면 문이 없다 · index.ts 셋 다 맨 먼저 문 · 토큰 원문은 출력에 0(I13).
// ⛔ 시험도 토큰 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-mcpgate-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import {
  AUTH_START_HEADER,
  bindingMismatch,
  boundOf,
  closeAuthSessions,
  gateMcp,
  mcpGateVerdict,
  sessionsMatching,
  setAuthSessionCloser,
  streamDeadlineMs,
  wwwAuthenticate,
  type McpAuth,
} from '../src/auth/mcp-gate';
import { MCP_HTTP_ACCESS } from '../src/auth/access';
import { OPS_TOKEN_FILE, rotateOpsToken } from '../src/auth/ops-token';
import { createDeviceToken, revokeDeviceToken } from '../src/auth/oauth/devices';
import { originOf } from '../src/auth/oauth/router';
import { endFamily, noteFamilyCall, rotateRefresh, saveClient, startFamily } from '../src/auth/oauth/store';
import { createOrResetOwner, newUserId } from '../src/auth/users';

const T0 = Date.parse('2026-11-05T03:00:00.000Z');
const at = (ms = 0) => new Date(T0 + ms);
const LAN = '192.168.0.31';
const DEVICE_IP = '192.168.0.40';
let ownerId = '';
let access = '';
let familyId = '';
let accessExpires = 0;
let deviceToken = '';
let deviceTokenId = '';
let opsToken = '';
const secrets: string[] = [];
let server: http.Server;
let base = '';
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

type FakeReq = Parameters<typeof mcpGateVerdict>[0];
const req = (headers: Record<string, string> = {}, ip = LAN): FakeReq => ({ headers, socket: { remoteAddress: ip } }) as unknown as FakeReq;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

before(async () => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  saveClient({ clientId: 'cl_gate_test', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip: LAN }, at());
  const f = startFamily({ userId: ownerId, clientId: 'cl_gate_test', ip: LAN }, at());
  access = f.pair.access;
  familyId = f.family.id;
  accessExpires = Date.parse(f.pair.accessExpiresAt);
  const d = createDeviceToken({ userId: ownerId, name: 'ubuntu-box', boundIp: DEVICE_IP }, at());
  deviceToken = d.token;
  deviceTokenId = d.row.id;
  rotateOpsToken();
  opsToken = readFileSync(path.join(KEYS, OPS_TOKEN_FILE), 'utf8').trim();
  secrets.push(access, f.pair.refresh, deviceToken, opsToken);

  const app = express();
  app.use(['/mcp', '/mcp-off'], (rq, rs) => {
    const mode = rq.baseUrl === '/mcp-off' ? 'off' : 'session';
    const auth = gateMcp(rq, rs, mode, originOf(rq, 'http'), at(60_000));
    if (auth) rs.json({ passed: auth.kind });
  });
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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

const verdict = (r: FakeReq, ms = 60_000) => mcpGateVerdict(r, 'session', at(ms));
const denied = (v: ReturnType<typeof verdict>) => (v.ok ? 'passed' : `${v.status} ${v.reason}`);

describe('⭐ 고르는 문 — 판정 표', () => {
  test('⭐ 머리 없는 머신은 401 no_login(2a-3 강제 · 옛 ⑤) · off 엔 문이 없다 · https_required + 계정은 무엇을 실어도 401 https_required', () => {
    assert.equal(denied(verdict(req())), '401 no_login');
    const heads: Array<Record<string, string>> = [{}, bearer('junk'), { [AUTH_START_HEADER]: 'oauth' }, bearer(access)];
    for (const h of heads) {
      assert.deepEqual(mcpGateVerdict(req(h), 'off', at()), { ok: true, auth: { kind: 'none' } }, 'off');
      assert.equal(denied(mcpGateVerdict(req(h), 'https_required', at())), '401 https_required', 'https_required');
    }
  });

  test('X-Hub-Auth: oauth + 토큰 없음 = 401 login_required(골라 들어옴 — 대소문자 · 공백 무시) · 다른 값은 머리 없음과 같다(2a-3 = 401 no_login)', () => {
    assert.equal(denied(verdict(req({ [AUTH_START_HEADER]: 'oauth' }))), '401 login_required');
    assert.equal(denied(verdict(req({ [AUTH_START_HEADER]: ' OAuth ' }))), '401 login_required');
    assert.equal(denied(verdict(req({ [AUTH_START_HEADER]: 'none' }))), '401 no_login');
  });

  test('⭐ OAuth access — 맞으면 그 가족 · access 끝 · 끝났거나 가족이 끝났으면 401', () => {
    const v = verdict(req(bearer(access)));
    assert.ok(v.ok && v.auth.kind === 'oauth');
    assert.equal(v.auth.familyId, familyId);
    assert.equal(v.auth.expiresAt, accessExpires);
    assert.equal(v.auth.userId, ownerId);
    assert.equal(denied(verdict(req(bearer(access)), accessExpires - T0)), '401 oauth_expired');
    assert.equal(denied(verdict(req({ authorization: `bearer   ${access}` }))), 'passed', 'Bearer 대소문자 · 여러 칸');
  });

  test('⭐ 틀린 키는 무인증으로 안 내려간다 — 모르는 꼴 · 모르는 hubat_ · Bearer 아님 · 빈 값 모두 401', () => {
    for (const h of [
      bearer('not-a-token'),
      bearer('hubat_' + 'A'.repeat(43)),
      bearer('hubdev_' + 'B'.repeat(43)),
      { authorization: `Basic ${Buffer.from('a:b').toString('base64')}` },
      { authorization: 'Bearer' },
      { authorization: '' },
    ]) {
      const v = verdict(req(h));
      assert.equal(v.ok, false, '틀린 키가 통과했다');
      assert.equal(!v.ok && v.status, 401);
    }
  });

  test('⭐ 기기 토큰 — 묶인 IP 만 · 다른 IP = 401 device_other_ip(그 토큰 · 묶인 주소를 싣는다) · 회수 = 401', () => {
    const v = verdict(req(bearer(deviceToken), DEVICE_IP));
    assert.ok(v.ok && v.auth.kind === 'device');
    assert.equal(v.auth.tokenId, deviceTokenId);
    const other = verdict(req(bearer(deviceToken), LAN));
    assert.equal(denied(other), '401 device_other_ip');
    assert.deepEqual(!other.ok && other.status === 401 && other.otherIp, { tokenId: deviceTokenId, boundIp: DEVICE_IP });
  });

  test('운영 토큰 — 허브 PC 직접(루프백 + 프록시 표시 없음)만 · LAN · 프록시를 거친 루프백은 401', () => {
    assert.deepEqual(verdict(req(bearer(opsToken), '127.0.0.1')), { ok: true, auth: { kind: 'ops' } });
    assert.equal(denied(verdict(req(bearer(opsToken), LAN))), '401 unknown_token');
    assert.equal(denied(verdict(req({ ...bearer(opsToken), 'x-forwarded-for': LAN }, '127.0.0.1'))), '401 unknown_token');
  });

  test('⭐ 판정 중 예외(DB) = 503 이지 401 이 아니다(I2 · I3 — 401 은 그 머신의 토큰을 지운다)', () => {
    sqlite.exec('ALTER TABLE oauth_tokens RENAME TO oauth_tokens_away');
    try {
      const v = verdict(req(bearer(access)));
      assert.equal(v.ok, false);
      assert.equal(!v.ok && v.status, 503);
    } finally {
      sqlite.exec('ALTER TABLE oauth_tokens_away RENAME TO oauth_tokens');
    }
    assert.ok(verdict(req(bearer(access))).ok, '되돌린 뒤 다시 통과');
  });
});

describe('응답 — 401 · 503 의 꼴', () => {
  test('⭐ 로그인 시작 401 = WWW-Authenticate 에 error 코드 없이 보호 자원 메타 주소(RFC 6750 3.1 · RFC 9728)', async () => {
    const r = await fetch(base + '/mcp', { method: 'POST', headers: { [AUTH_START_HEADER]: 'oauth' } });
    assert.equal(r.status, 401);
    const h = r.headers.get('www-authenticate') ?? '';
    assert.equal(h, `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);
    assert.equal(((await r.json()) as Record<string, string>).error, 'login_required');
  });

  test('틀린 토큰 401 = error="invalid_token" + 메타 주소 · 머리는 ASCII 만', async () => {
    const r = await fetch(base + '/mcp', { headers: bearer('hubat_' + 'C'.repeat(43)) });
    assert.equal(r.status, 401);
    const h = r.headers.get('www-authenticate') ?? '';
    assert.match(h, /^Bearer error="invalid_token", error_description="[ -~]+", resource_metadata="http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource\/mcp"$/);
    assert.equal(wwwAuthenticate(null, false), 'Bearer');
  });

  test('통과 — 맞는 토큰 · 로그인이 꺼진 허브(off)는 무엇이든 · 머리 없음은 401(2a-3)', async () => {
    assert.equal((await fetch(base + '/mcp')).status, 401);
    assert.deepEqual(await (await fetch(base + '/mcp-off')).json(), { passed: 'none' });
    assert.deepEqual(await (await fetch(base + '/mcp', { headers: bearer(access) })).json(), { passed: 'oauth' });
    assert.deepEqual(await (await fetch(base + '/mcp-off', { headers: bearer('junk') })).json(), { passed: 'none' });
  });

  test('⭐ 기기 토큰이 다른 IP 에서 = 401 + 경고 줄 + auth_events device_token_other_ip(토큰 id · 묶인 주소)', async () => {
    const r = await fetch(base + '/mcp', { method: 'DELETE', headers: bearer(deviceToken) }); // 시험 서버 = 127.0.0.1 ≠ 묶인 주소
    assert.equal(r.status, 401);
    const ev = sqlite.prepare("SELECT ip, detail FROM auth_events WHERE kind = 'device_token_other_ip' ORDER BY id DESC").get() as { ip: string; detail: string };
    assert.equal(ev.detail, `${deviceTokenId} bound=${DEVICE_IP}`);
    assert.match(out.join(''), /기기 토큰 dvt_[0-9a-f]+ 이 묶인 주소\(192\.168\.0\.40\) 밖에서 왔다/);
  });

  test('503 = Retry-After + JSON-RPC 오류 · error 로그 줄', async () => {
    sqlite.exec('ALTER TABLE oauth_tokens RENAME TO oauth_tokens_away');
    try {
      const r = await fetch(base + '/mcp', { method: 'POST', headers: bearer(access) });
      assert.equal(r.status, 503);
      assert.equal(r.headers.get('retry-after'), '5');
      assert.equal(((await r.json()) as { error: { code: number } }).error.code, -32000);
    } finally {
      sqlite.exec('ALTER TABLE oauth_tokens_away RENAME TO oauth_tokens');
    }
    assert.match(out.join(''), /MCP 인증 판정 실패 — 503/);
  });
});

// 11-14 — 끝난 로그인의 access 로 온 GET(SDK 가 저절로 다시 붙는 스트림)은 403: 401 이면 SDK 가 그 자리에서 브라우저 승인을 여는데 데스크톱 앱 다리
// (mcp-remote 0.16.5)는 그때 돌아올 자리를 안 연다(11-13 06:18 · 11-14 08:55 · 격리 재현 test/auth-client/e2e-k6.ts ⑨). 로그인은 다음 POST 401 이 연다.
// (이 describe 는 아래 "세션 묶기" 의 endFamily(access 의 가족) 앞이어야 한다 — 산 가족의 access 끝을 본다)
describe('⭐ 11-14 끝난 로그인의 GET 스트림 = 403(브라우저 승인을 안 연다)', () => {
  const H = 60 * 60 * 1000;
  let endedAccess = '';
  before(() => {
    const f = startFamily({ userId: ownerId, clientId: 'cl_gate_test', ip: LAN }, at(-25 * H)); // 툴 호출 없이 24시간 = 쉬어서 끝
    endedAccess = f.pair.access;
    secrets.push(f.pair.access, f.pair.refresh);
  });
  const withMethod = (method: string | undefined, h: Record<string, string>) => ({ ...req(h), method }) as FakeReq;

  test('판정 — GET + 가족 끝 = 403 · POST · DELETE · method 없음 = 401 · access 만 끝(가족 산) GET = 401 · 토큰 없음 GET = 401 login_required', () => {
    assert.equal(denied(verdict(withMethod('GET', bearer(endedAccess)))), '403 oauth_family_ended');
    for (const m of ['POST', 'DELETE', undefined]) assert.equal(denied(verdict(withMethod(m, bearer(endedAccess)))), '401 oauth_family_ended', `${m}`);
    assert.equal(denied(verdict(withMethod('GET', bearer(access)), accessExpires - T0)), '401 oauth_expired', '가족이 살아 있으면 GET 도 401 — SDK 가 refresh 로 잇는다');
    assert.equal(denied(verdict(withMethod('GET', { [AUTH_START_HEADER]: 'oauth' }))), '401 login_required', 'mcp-remote 기동 탐지는 GET 401 을 본다');
    assert.equal(denied(verdict(withMethod('GET', bearer('hubat_' + 'D'.repeat(43))))), '401 oauth_unknown', '모르는 토큰은 그대로 401');
  });

  test('응답 — GET = 403 + login_ended 글 · WWW-Authenticate 없음 · 같은 토큰 POST 는 그대로 401 + invalid_token · 거절 줄(403 GET)', async () => {
    const g = await fetch(base + '/mcp', { headers: bearer(endedAccess) });
    assert.equal(g.status, 403);
    assert.equal(g.headers.get('www-authenticate'), null, '403 에 인증 시작 머리를 싣지 않는다(insufficient_scope 아님)');
    const body = (await g.json()) as Record<string, string>;
    assert.equal(body.error, 'login_ended');
    assert.match(body.error_description, /다음 툴 호출이 로그인을 다시 엽니다/);
    const p = await fetch(base + '/mcp', { method: 'POST', headers: bearer(endedAccess) });
    assert.equal(p.status, 401);
    assert.match(p.headers.get('www-authenticate') ?? '', /^Bearer error="invalid_token"/);
    // 거절 줄 — 같은 주소의 줄은 요약 창마다 3 줄까지(로거 perWindow · 위 HTTP 시험이 127.0.0.1 몫을 다 썼다) → 새 주소로 문을 바로 부른다
    const sent: { code?: number; body?: unknown } = {};
    const res = { status: (c: number) => ((sent.code = c), res), set: () => res, json: (b: unknown) => ((sent.body = b), res) };
    const r = withMethod('GET', bearer(endedAccess)) as unknown as { socket: { remoteAddress: string } };
    r.socket = { remoteAddress: '192.168.0.77' };
    assert.equal(gateMcp(r as unknown as Parameters<typeof gateMcp>[0], res as unknown as Parameters<typeof gateMcp>[1], 'session', 'https://hub.test:4000', at(60_000)), null);
    assert.equal(sent.code, 403);
    assert.match(out.join(''), /MCP 거절 403 사유=oauth_family_ended GET ip=192\.168\.0\.77/);
  });
});

describe('⭐ 세션 묶기 · 회수 → 닫기 · 스트림 수명', () => {
  const oauth = (fam: string, exp = T0 + 3_600_000): McpAuth => ({ kind: 'oauth', familyId: fam, userId: 'u', clientId: 'c', expiresAt: exp });
  const device = (id: string): McpAuth => ({ kind: 'device', tokenId: id, userId: 'u', name: 'n' });

  test('같은 가족이면 access 가 바뀌어도 같은 신원 · 가족 · 갈래 · 기기가 다르면 다른 신원(→ 404)', () => {
    const b = boundOf(oauth('fam_a'));
    assert.equal(bindingMismatch(b, oauth('fam_a', T0 + 999)), false);
    assert.equal(bindingMismatch(b, oauth('fam_b')), true);
    assert.equal(bindingMismatch(b, { kind: 'none' }), true, 'OAuth 세션에 토큰 없는 요청');
    assert.equal(bindingMismatch(boundOf({ kind: 'none' }), oauth('fam_a')), true, '인증 없는 세션에 토큰');
    assert.equal(bindingMismatch(boundOf(device('dvt_1')), device('dvt_1')), false);
    assert.equal(bindingMismatch(boundOf(device('dvt_1')), device('dvt_2')), true);
    assert.equal(bindingMismatch(boundOf({ kind: 'ops' }), { kind: 'ops' }), false);
  });

  test('⭐ 회수 = 그 가족 · 그 기기 토큰의 세션만 닫는다(다른 가족 · 인증 없음 · 운영은 그대로)', () => {
    const metas = {
      s1: { auth: boundOf(oauth('fam_a')) },
      s2: { auth: boundOf(oauth('fam_b')) },
      s3: { auth: boundOf(oauth('fam_a')) },
      s4: { auth: boundOf(device('dvt_1')) },
      s5: { auth: boundOf({ kind: 'none' }) },
      s6: { auth: boundOf({ kind: 'ops' }) },
      s7: {},
    };
    assert.deepEqual(sessionsMatching(metas, { familyId: 'fam_a' }), ['s1', 's3']);
    assert.deepEqual(sessionsMatching(metas, { deviceTokenId: 'dvt_1' }), ['s4']);
    assert.deepEqual(sessionsMatching(metas, { familyId: 'dvt_1' }), [], '가족 id 로 기기 세션을 닫지 않는다');
    assert.deepEqual(sessionsMatching(metas, {}), []);
  });

  test('닫는 함수 — 걸려 있지 않으면 0 · 걸리면 그 일치로 부른다(회수 → 세션 닫기 손잡이)', () => {
    assert.equal(closeAuthSessions({ familyId: 'fam_a' }, 'reuse'), 0);
    const calls: unknown[] = [];
    setAuthSessionCloser((m, why) => (calls.push([m, why]), 2));
    try {
      assert.equal(closeAuthSessions({ familyId: 'fam_a' }, 'reuse'), 2);
      assert.deepEqual(calls, [[{ familyId: 'fam_a' }, 'reuse']]);
    } finally {
      setAuthSessionCloser(null);
    }
  });

  test('⭐ 스트림 수명 ≤ access — OAuth 만 access 끝까지 · 기기 · 운영 · 인증 없음은 회수 때만(null)', () => {
    assert.equal(streamDeadlineMs(oauth('f', T0 + 90_000), T0), 90_000);
    assert.equal(streamDeadlineMs(oauth('f', T0 - 5), T0), 0);
    assert.equal(streamDeadlineMs(device('d'), T0), null);
    assert.equal(streamDeadlineMs({ kind: 'ops' }, T0), null);
    assert.equal(streamDeadlineMs({ kind: 'none' }, T0), null);
  });

  test('가족을 끝내면 그 access 는 다음 요청에 401(캐시 0 · I8) · 기기 토큰 회수도', () => {
    assert.ok(verdict(req(bearer(access))).ok);
    assert.equal(endFamily(familyId, 'test', at(120_000)), true);
    assert.equal(denied(verdict(req(bearer(access)), 130_000)), '401 oauth_family_ended');
    assert.equal(revokeDeviceToken(deviceTokenId, 'test', at(120_000)), true);
    assert.equal(denied(verdict(req(bearer(deviceToken), DEVICE_IP), 130_000)), '401 device_revoked');
  });

  test('⭐ 11-07 F2 — 쉬어서 끝난 로그인은 다음 요청에 401 · 툴 호출이 끝을 민다 · 스트림 마감 = access 끝 ≤ 그 로그인의 끝(원칙 ①)', () => {
    const H = 60 * 60 * 1000;
    const MIN = 60 * 1000;
    const idle = startFamily({ userId: ownerId, clientId: 'cl_gate_test', ip: LAN }, at(-23 * H));
    const busy = startFamily({ userId: ownerId, clientId: 'cl_gate_test', ip: LAN }, at(-23 * H));
    const fresh = (f: typeof idle, ms: number) => {
      const r = rotateRefresh(f.pair.refresh, 'cl_gate_test', LAN, at(ms));
      assert.equal(r.kind, 'ok');
      if (r.kind !== 'ok') throw new Error('rotate');
      secrets.push(r.pair.access, r.pair.refresh);
      return r.pair.access;
    };
    const a1 = fresh(idle, 55 * MIN);
    const v = verdict(req(bearer(a1)), 59 * MIN);
    assert.ok(v.ok && v.auth.kind === 'oauth');
    if (v.ok && v.auth.kind === 'oauth') {
      assert.equal(v.auth.expiresAt, at(H).getTime(), 'access 끝 = 그 로그인의 쉬는 끝(로그인 + 24시간)');
      assert.equal(streamDeadlineMs(v.auth, at(59 * MIN).getTime()), MIN, '스트림은 그 로그인보다 오래 안 산다');
    }
    assert.equal(denied(verdict(req(bearer(a1)), H)), '401 oauth_family_ended', '24시간 쉼 = 끝 — 다음 요청에 401');
    assert.ok(noteFamilyCall(busy.family.id, at(30 * MIN)), '다른 로그인은 툴을 불렀다');
    const a2 = fresh(busy, 50 * MIN);
    assert.ok(verdict(req(bearer(a2)), H + MIN).ok, '툴 호출이 끝을 밀었다(마지막 호출 + 24시간)');
  });
});

describe('⭐ src/index.ts 손잡이 — 셋 다 맨 먼저 문 · 묶기 · 수명 · 회수', () => {
  const src = readFileSync(path.join(process.cwd(), 'src', 'index.ts'), 'utf8').replace(/\r\n/g, '\n');
  const handler = (method: string) => {
    const start = src.indexOf(`app.${method}('/mcp', async (req, res) => {`);
    assert.ok(start > 0, `app.${method}('/mcp') 를 못 찾았다`);
    return src.slice(start, src.indexOf('\n});', start));
  };

  test('POST · GET · DELETE 셋 다 첫 문장이 gateMcp(로그인 모드 · 이 원점) — 그 뒤에 묶인 신원 대조', () => {
    for (const m of ['post', 'get', 'delete']) {
      const h = handler(m);
      const first = h.split('\n').find((l, i) => i > 0 && l.trim() && !l.trim().startsWith('//'));
      assert.equal(first?.trim(), "const auth = gateMcp(req, res, MCP_LOGIN_MODE, originOf(req, 'https'));", `${m}: 첫 문장`);
      assert.match(h, /bindingMismatch\(sessionMeta\[sessionId\]\.auth, auth\)/, `${m}: 묶인 신원 대조`);
    }
  });

  test('initialize 가 신원을 묶고 하루 세션 수를 센다 · 툴 호출만 가족의 마지막 호출 · GET 은 access 끝에 닫힌다', () => {
    const post = handler('post');
    assert.match(post, /auth: boundOf\(auth\),/);
    assert.match(post, /countAuthSession\(\{ kind: auth\.kind, ip, client: clientPeek\.name \?\? null \}\)/);
    assert.match(post, /if \(peek\.tool\) noteCall\(auth\);/);
    const get = handler('get');
    assert.match(get, /const deadline = streamDeadlineMs\(auth\);/);
    assert.match(get, /if \(expiry\) clearTimeout\(expiry\);/);
  });

  test('재사용 · 클라이언트 회수 → 그 가족의 세션 닫기 · 닫는 함수를 건다 · DB 를 연 뒤 listen(기동 중 401 길 없음 · I3)', () => {
    assert.ok(src.includes("oauthRouter({ scheme: 'https', onFamilyEnded: (familyId, why) => closeAuthSessions({ familyId }, why) })"));
    assert.match(src, /setAuthSessionCloser\(\(match, reason\) => \{\n {2}const sids = sessionsMatching\(sessionMeta, match\);/);
    const dbImport = src.indexOf("import { sqlite } from './db';"); // db 는 4000 /health 몸과 함께 src/mcp/health.ts 로(리포트 #2211 인증-1)
    assert.ok(dbImport > 0 && dbImport < src.indexOf('mcpServer.listen('), 'DB 를 모듈 머리에서 연다 — listen 앞');
  });

  test('접근 표 — /mcp 셋의 today = mcp_auth', () => {
    for (const k of ['POST /mcp', 'GET /mcp', 'DELETE /mcp']) assert.deepEqual(MCP_HTTP_ACCESS[k].today, ['mcp_auth'], k);
  });
});

describe('로그 위생(I13)', () => {
  test('토큰 원문(access · refresh · 기기 · 운영)이 출력에 0 · 거절 줄은 나왔다', () => {
    const text = out.join('');
    for (const s of secrets) assert.ok(!text.includes(s), '토큰 하나가 출력에 나왔다');
    assert.match(text, /MCP 거절 401 사유=login_required POST/);
  });
});
