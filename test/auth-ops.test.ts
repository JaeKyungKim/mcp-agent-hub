// 사람 로그인 1단계 ⑧ — 허브 PC 운영 예외 좁히기(10-30 C1) · LAN /health 상태만(G6).
// 지키는 것: 관문이 켜진 허브에서 운영 스크립트는 **허브 PC 직접 + 키 폴더의 운영 토큰 머리** 둘 다일 때만 세션 줄을 부른다(LAN · 프록시 경유 ·
//   틀린 토큰은 401) · 루프백 직접이라도 토큰 없으면 세션 줄은 401(터널 너머 꼴) · 읽기 몇 개(/health 전체 · GET /machines)는 허브 PC 직접으로 그대로 ·
//   LAN /health = status · tls 만(설정 스크립트 --check 가 tls 를 본다) · 세션이면 전부 · 계정 0개면 지금과 같다(D3).
// ⛔ 토큰을 출력하지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-ops-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { rotateOpsToken, opsHeaders, opsMcpHeaders, OPS_HEADER, OPS_TOKEN_FILE } from '../src/auth/ops-token';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';

let app: FastifyInstance;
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

const get = (url: string, remoteAddress: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, remoteAddress, headers });

describe('LAN /health 상태만(G6)', () => {
  test('계정 0개면 LAN 도 전부(지금과 같다 · D3)', async () => {
    const r = await get('/health', '192.168.1.110');
    assert.ok('commit' in r.json() && 'tools' in r.json());
  });

  let userId = '';
  test('계정이 생기면 LAN = status · tls 만 · 프록시 경유도 · 허브 PC 직접 = 전부', async () => {
    userId = newUserId();
    createOrResetOwner({ id: userId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
    const lan = (await get('/health', '192.168.1.110')).json();
    assert.deepEqual(Object.keys(lan).sort(), ['status', 'tls']);
    assert.equal(lan.status, 'ok');
    assert.equal(typeof lan.tls, 'boolean');
    const proxied = (await get('/health', '127.0.0.1', { 'x-forwarded-for': '192.168.1.110' })).json();
    assert.deepEqual(Object.keys(proxied).sort(), ['status', 'tls'], '대시보드 프록시 경유(로그인 없음)');
    const local = (await get('/health', '127.0.0.1')).json();
    for (const k of ['status', 'commit', 'dirty', 'boot', 'tools', 'tls']) assert.ok(k in local, `허브 PC 직접은 ${k} 까지(배포 · held-locks)`);
  });

  test('로그인 세션이면 프록시 경유도 전부(대시보드)', async () => {
    const s = createSession(userId, null, null);
    const r = (await get('/health', '127.0.0.1', { 'x-forwarded-for': '192.168.1.110', cookie: `${SESSION_COOKIE}=${s.token}` })).json();
    assert.ok('commit' in r);
  });

  // 11-23 사람 로그인 3단계 ②: LAN 은 토큰이 있어야(감싸기 스크립트는 이미 싣는다) — 허브 PC 직접은 운영 예외 그대로(갈래마다 = test/auth-stage3-gate.test.ts)
  test('GET /machines 는 허브 PC 직접이면 로그인 없이(held-locks · 예행 기동) · LAN 은 토큰 없으면 401', async () => {
    assert.equal((await get('/machines', '127.0.0.1')).statusCode, 200);
    assert.equal((await get('/machines', '192.168.1.110')).statusCode, 401);
  });
});

describe('운영 토큰(C1) — 허브 PC 직접 + 키 폴더 파일 머리', () => {
  test('기동 때 키 폴더에 생긴다 · 스크립트 머리는 그 파일에서', () => {
    const file = rotateOpsToken();
    assert.equal(path.basename(file), OPS_TOKEN_FILE);
    const h = opsHeaders();
    assert.equal(h[OPS_HEADER], readFileSync(file, 'utf8').trim());
  });

  test('허브 PC 직접 + 맞는 토큰 = 세션 줄 통과 · 토큰 없음 · 틀림 · LAN · 프록시 경유 = 401', async () => {
    const h = opsHeaders();
    assert.equal((await get('/workspaces', '127.0.0.1', h)).statusCode, 200, '직접 + 토큰');
    for (const [why, ip, headers] of [
      ['루프백 직접이라도 토큰 없음(터널 너머 꼴)', '127.0.0.1', {}],
      ['틀린 토큰', '127.0.0.1', { [OPS_HEADER]: 'x'.repeat(43) }],
      ['LAN + 맞는 토큰', '192.168.1.110', h],
      ['프록시 경유 + 맞는 토큰', '127.0.0.1', { ...h, 'x-forwarded-for': '192.168.1.110' }],
    ] as const) {
      const r = await get('/workspaces', ip, headers as Record<string, string>);
      assert.equal(r.statusCode, 401, why);
    }
  });

  test('다시 기동하면 옛 토큰은 안 듣는다', async () => {
    const old = opsHeaders();
    rotateOpsToken();
    assert.equal((await get('/workspaces', '127.0.0.1', old)).statusCode, 401);
    assert.equal((await get('/workspaces', '127.0.0.1', opsHeaders())).statusCode, 200);
  });
});

// 사람 로그인 2a-3(리포트 #2484) — 로그인 모드 허브는 머리 없는 /mcp 를 401 로 막는다 → 허브 PC 의 운영 스크립트가 /mcp 를 부르면 운영 토큰 Bearer.
// 4000 의 고르는 문(mcp-gate.ts)은 Bearer 만 본다(REST 세션 줄의 x-hub-ops-token 이 아니다) — 판정 자체는 test/auth-mcp-gate.test.ts.
describe('운영 토큰 — /mcp 머리(2a-3 · opsMcpHeaders)', () => {
  test('파일이 있으면 Authorization: Bearer <그 파일> · 없으면 빈 머리', () => {
    rotateOpsToken();
    const want = readFileSync(path.join(KEYS, OPS_TOKEN_FILE), 'utf8').trim();
    assert.equal(opsMcpHeaders().authorization === `Bearer ${want}`, true, 'Bearer 가 키 폴더의 운영 토큰이다');
    const empty = mkdtempSync(path.join(tmpdir(), 'mcphub-ops-none-'));
    try {
      assert.deepEqual(opsMcpHeaders({ ...process.env, HUB_KEYS_DIR: empty }), {});
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  test('⭐ /mcp 를 부르는 운영 스크립트(scripts/*.ts 의 hubBase 마지막 인자가 /mcp)는 모두 opsMcpHeaders 를 싣는다', () => {
    const dir = path.join(__dirname, '..', 'scripts');
    const callers = readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /hubBase\([^)]*'\/mcp'\)/.test(readFileSync(path.join(dir, f), 'utf8')));
    assert.ok(callers.length >= 2, `/mcp 를 부르는 스크립트를 ${callers.length}개밖에 못 찾았다 — 탐색기 고장?`);
    const bare = callers.filter((f) => !readFileSync(path.join(dir, f), 'utf8').includes('...opsMcpHeaders()'));
    assert.deepEqual(bare, [], '운영 토큰 Bearer 없이 /mcp 를 부른다 — 2a-3 뒤 401');
  });
});
