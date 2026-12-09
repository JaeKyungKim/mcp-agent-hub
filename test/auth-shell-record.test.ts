// 2a-2 ③ 셸 쓰기 기록(src/auth/shell-auth.ts · principal.ts shellAuthOf · 다섯 경로 · docs/DESIGN-auth-2a-2.md 6-2 · Q4).
// 지키는 것: 머리 갈래를 가른다(none · script · device · invalid · other — invalid 는 none 과 섞지 않는다) · 다섯 경로가 날 · 경로 · 갈래 · 주소별로
//   센다 · **응답은 그대로**(갈래가 달라도 같은 상태 · 같은 본문 — 2a-2 는 막지 않는다) · invalid = 경고 · 스크립트 토큰을 받아 간 주소 밖이면
//   기록 + 경고 한 번 · 5분 줄 = 경로마다 갈래 수 · 같이 비운다 · 토큰 원문은 출력에 0(I13).
// ⛔ 시험도 토큰 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-shell-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp, drainHttpSummaryLines } from '../src/api/index';
import { shellAuthOf } from '../src/auth/principal';
import { drainShellSummary, noteShellAuth } from '../src/auth/shell-auth';
import { forgetScriptOtherIp } from '../src/auth/script-warn';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { newSecret, PREFIX } from '../src/auth/oauth/secret';
import { endFamily, saveClient, startFamily } from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { joinMachine } from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';

const LAN = '192.168.0.31';
const OTHER = '192.168.0.77';
const DEVICE_IP = '192.168.0.40';
const A = 'shr-p-a';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
let app: FastifyInstance;
let ownerId = '';
let script = '';
let scriptId = '';
let ended = '';
let device = '';
const secrets: string[] = [];
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

type FakeReq = Parameters<typeof shellAuthOf>[0];
const req = (headers: Record<string, string> = {}, ip = LAN): FakeReq => ({ headers, socket: { remoteAddress: ip } });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const day = () => localDate(new Date());
const countOf = (route: string, kind: string, ip = LAN): number =>
  (sqlite.prepare('SELECT requests FROM shell_auth_daily WHERE day = ? AND route = ? AND kind = ? AND ip = ?').pluck().get(day(), route, kind, ip) as number | undefined) ?? 0;

let seq = 0;
function family(ip = LAN) {
  const c = saveClient({ clientId: `cl_shr_${++seq}`, clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip }, new Date());
  assert.ok(c, '셋업: 클라이언트');
  return startFamily({ userId: ownerId, clientId: c.clientId, ip }, new Date()).family;
}

before(async () => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  const s = createScriptToken({ familyId: family().id, ip: LAN });
  assert.ok(s.ok);
  script = s.token;
  scriptId = s.row.id;
  const fe = family();
  const e = createScriptToken({ familyId: fe.id, ip: LAN });
  assert.ok(e.ok);
  ended = e.token;
  endFamily(fe.id, 'revoked');
  const d = createDeviceToken({ userId: ownerId, name: 'srv', boundIp: DEVICE_IP });
  device = d.token;
  secrets.push(script, ended, device);
  const { call } = makeToolHarness([registerRegisterAgent]);
  await call('register_agent', { workspace: 'shr', project: 'p', laptop: 'a' });
  assert.ok(joinMachine({ agentId: A, fingerprint: 'f'.repeat(64), name: 'shellbox' }).ok, '셋업: 머신 등록');
  app = await buildApiApp({ loginMode: 'off', hostPolicy: null });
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
  await app?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('머리 갈래(principal.ts shellAuthOf — 판정 한 곳)', () => {
  test('⭐ none · script · device · invalid(끝남 · 모름 · 다른 주소 · 셸에 안 맞는 갈래) · other — invalid 는 none 과 섞지 않는다', () => {
    assert.deepEqual(shellAuthOf(req()), { kind: 'none' });
    const s = shellAuthOf(req(bearer(script))) as { familyId: string; clientId: string };
    assert.deepEqual(shellAuthOf(req(bearer(script))), { kind: 'script', tokenId: scriptId, familyId: s.familyId, clientId: s.clientId, issuedIp: LAN });
    assert.match(s.clientId, /^cl_shr_\d+$/, '그 가족의 클라이언트(다른 주소 경고판 알림의 대상 · 리포트 #2211 중-8)');
    assert.equal(shellAuthOf(req(bearer(device), DEVICE_IP)).kind, 'device');
    const why = (h: Record<string, string>, ip = LAN) => {
      const a = shellAuthOf(req(h, ip));
      return a.kind === 'invalid' ? a.reason : a.kind;
    };
    assert.equal(why(bearer(ended)), 'script_family_ended');
    assert.equal(why(bearer(newSecret(PREFIX.script))), 'script_unknown');
    assert.equal(why(bearer(device), OTHER), 'device_other_ip');
    for (const p of [PREFIX.access, PREFIX.refresh, PREFIX.pickup]) assert.equal(why(bearer(newSecret(p))), 'wrong_kind', p);
    assert.equal(why(bearer('curator-key-value')), 'other', '허브 꼴이 아닌 Bearer = 큐레이터 키 자리');
    assert.equal(why({ authorization: 'Basic dXNlcjpwYXNz' }), 'other');
  });
});

describe('다섯 경로가 센다 · 응답은 그대로(Q4)', () => {
  test('⭐ 잡기 · 기다림 · 늘이기 · 풀기 · 이미지 — 갈래마다 한 줄 · 날 · 경로 · 주소', async () => {
    const claim = await app.inject({ method: 'POST', url: '/machines/shellbox/claims', remoteAddress: LAN, headers: bearer(script), payload: { agentId: A, mode: 'exclusive', minutes: 10 } });
    assert.equal(claim.statusCode, 200, claim.body);
    const id = claim.json().claimId as string;
    assert.ok(id, '잡기가 claim id 를 준다');
    const wait = await app.inject({ method: 'GET', url: `/machines/shellbox/wait?claim=${encodeURIComponent(id)}&known=x&timeout=1`, remoteAddress: DEVICE_IP, headers: bearer(device) });
    assert.equal(wait.statusCode, 200, wait.body);
    const ext = await app.inject({ method: 'POST', url: `/machines/shellbox/claims/${encodeURIComponent(id)}/extend`, remoteAddress: LAN, headers: bearer(ended), payload: { agentId: A } });
    assert.equal(ext.statusCode, 200, `끝난 토큰이어도 늘이기는 그대로(감싸기가 명령을 죽이지 않게) — ${ext.body}`);
    const rel = await app.inject({ method: 'DELETE', url: `/machines/shellbox/claims/${encodeURIComponent(id)}?agentId=${A}`, remoteAddress: LAN });
    assert.equal(rel.statusCode, 200, rel.body);
    const img = await app.inject({ method: 'POST', url: '/images', remoteAddress: LAN, headers: { 'content-type': 'image/png', authorization: 'Bearer curator-key-value' }, payload: PNG });
    assert.equal(img.statusCode < 300, true, img.body);
    assert.deepEqual(
      [countOf('claims', 'script'), countOf('wait', 'device', DEVICE_IP), countOf('extend', 'invalid'), countOf('release', 'none'), countOf('images', 'other')],
      [1, 1, 1, 1, 1],
    );
  });

  test('⭐ 같은 요청이면 갈래가 달라도 같은 상태 · 같은 본문(막지 않는다 — 2a-3 전까지)', async () => {
    const send = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/machines/nobox/claims', remoteAddress: LAN, headers, payload: { agentId: A, mode: 'exclusive' } });
    const base = await send({});
    assert.ok(base.statusCode >= 400, '셋업: 없는 머신은 거절');
    for (const h of [bearer(script), bearer(ended), bearer(newSecret(PREFIX.access)), bearer('x'), { authorization: 'Basic eA==' }]) {
      const r = await send(h);
      assert.deepEqual([r.statusCode, r.body], [base.statusCode, base.body]);
    }
  });

  test('사설망 밖은 지금처럼 403 이고 세지 않는다(셸 쓰기가 일어난 것만 센다)', async () => {
    const before = countOf('claims', 'script', '8.8.8.8');
    const r = await app.inject({ method: 'POST', url: '/machines/shellbox/claims', remoteAddress: '8.8.8.8', headers: bearer(script), payload: { agentId: A, mode: 'exclusive' } });
    assert.equal(r.statusCode, 403);
    assert.equal(countOf('claims', 'script', '8.8.8.8'), before);
  });
});

describe('경고 · 5분 줄', () => {
  test('⭐ invalid = 경고 줄(경로 · 까닭 · 주소) · 스크립트 토큰을 받아 간 주소 밖이면 기록 + 경고 한 번', () => {
    forgetScriptOtherIp();
    const evBefore = sqlite.prepare("SELECT count(*) FROM auth_events WHERE kind = 'script_token_other_ip'").pluck().get() as number;
    noteShellAuth(req(bearer(ended)), 'claims');
    noteShellAuth(req(bearer(script), OTHER), 'claims');
    noteShellAuth(req(bearer(script), OTHER), 'extend');
    assert.equal(sqlite.prepare("SELECT count(*) FROM auth_events WHERE kind = 'script_token_other_ip'").pluck().get(), evBefore + 1);
    const text = out.join('');
    assert.match(text, /셸 쓰기\(claims\)에 맞지 않는 허브 토큰 사유=script_family_ended ip=192\.168\.0\.31/);
    assert.match(text, /받아 간 주소\(192\.168\.0\.31\) 밖에서 썼다 ip=192\.168\.0\.77/);
  });

  test('⭐ 5분 줄 — 경로마다 갈래 수(갈래 순서 고정) · HTTP 요약과 같이 비운다', () => {
    drainHttpSummaryLines();
    noteShellAuth(req(bearer(script)), 'claims');
    noteShellAuth(req(), 'claims');
    noteShellAuth(req(), 'claims');
    noteShellAuth(req(bearer('x')), 'images');
    const lines = drainHttpSummaryLines();
    assert.ok(lines.includes('[HTTP] Shell(5m): claims none=2 script=1 · images other=1'), lines.join('\n'));
    assert.equal(drainShellSummary(), null, '같이 비웠다');
  });
});

describe('로그 위생(I13)', () => {
  test('⭐ 토큰 원문이 출력에 0', () => {
    const text = out.join('');
    for (const s of secrets) assert.ok(!text.includes(s), '토큰 하나가 출력에 나왔다');
  });
});
