// 2a-1 ② OAuth 길(src/auth/oauth/{router,provider,pending}.ts) — 진짜 express 앱 + SDK 1.32.2 핸들러로 끝까지(docs/DESIGN-auth-2a-1.md 4 절).
// 승인 화면은 ③ 커밋 — 여기선 renderApproval 자리에 시험 훅을 끼워 "허용"을 issueCode 로 대신한다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';

import { sqlite } from '../src/db';
import { OAUTH_HTTP_ROUTES, oauthRouter, originOf } from '../src/auth/oauth/router';
import { GRACE_MS, resourceOk } from '../src/auth/oauth/provider';
import { clearPendingForTest, issueCode, type PendingAuth } from '../src/auth/oauth/pending';
import { getClient, getFamily, verifyAccess } from '../src/auth/oauth/store';

const T0 = Date.parse('2026-11-05T01:00:00.000Z');
let clock = T0;
let lastPending: PendingAuth | null = null;
const ended: Array<[string, string]> = [];
let server: http.Server;
let base = '';

const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

before(async () => {
  sqlite
    .prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_owner', 'owner', 'x', 'y', ?, ?)")
    .run(new Date(T0).toISOString(), new Date(T0).toISOString());
  const app = express();
  app.use(express.json());
  app.use(
    oauthRouter({
      scheme: 'http',
      rateLimit: false,
      now: () => clock,
      onFamilyEnded: (id, why) => ended.push([id, why]),
      renderApproval: (p, _req, res) => {
        lastPending = p;
        res.status(200).send('approve-page');
      },
    }),
  );
  app.use((_req, res) => res.status(404).send('nf'));
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // 로그 위생 — 이 파일이 도는 동안 찍힌 것을 모은다(I13)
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
  } catch {
    // best-effort
  }
});

const b64url = (b: Buffer) => b.toString('base64url');
function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const post = (path: string, body: Record<string, string>) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(body), redirect: 'manual' });

async function register(redirect = 'http://localhost:51771/callback', extra: Record<string, unknown> = {}) {
  const r = await fetch(base + '/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'claude-code (mcp-agent-hub)',
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      ...extra,
    }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}

/** 등록 → authorize → (시험 훅이 허용) → 코드 */
async function codeFor(opts: { resource?: string; state?: string } = {}) {
  const reg = await register();
  const clientId = String(reg.body.client_id);
  const { verifier, challenge } = pkce();
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: 'http://localhost:51771/callback',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: opts.state ?? 'st-1',
    resource: opts.resource ?? `${base}/mcp`,
  });
  lastPending = null;
  const a = await fetch(`${base}/authorize?${q}`, { redirect: 'manual' });
  return { clientId, verifier, a };
}

async function login() {
  const { clientId, verifier, a } = await codeFor();
  assert.equal(a.status, 200, '셋업: 승인 화면(시험 훅)까지 와야 한다');
  assert.ok(lastPending);
  const { code, redirectTo } = issueCode(lastPending!, { userId: 'u_owner', deviceId: null }, clock);
  const t = await post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: 'http://localhost:51771/callback', resource: `${base}/mcp` });
  const tok = (await t.json()) as Record<string, string | number>;
  assert.equal(t.status, 200, JSON.stringify(tok));
  return { clientId, tok, redirectTo };
}

describe('메타 — issuer = 요청이 온 원점', () => {
  test('⭐ AS 메타 · 보호 자원 메타(두 경로) · S256 · public 만', async () => {
    const as = (await (await fetch(base + '/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>;
    assert.equal(as.issuer, base);
    assert.equal(as.token_endpoint, `${base}/token`);
    assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(as.token_endpoint_auth_methods_supported, ['none']);
    for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const pr = (await (await fetch(base + p)).json()) as Record<string, unknown>;
      assert.equal(pr.resource, `${base}/mcp`, p);
      assert.deepEqual(pr.authorization_servers, [base]);
    }
  });

  test('Host 꼴이 아니면 400 · 원점 계산', async () => {
    const status = await new Promise<number>((resolve) => {
      const r = http.request(base + '/.well-known/oauth-authorization-server', { headers: { host: 'bad host!' } }, (res) => (res.resume(), resolve(res.statusCode ?? 0)));
      r.end();
    });
    assert.equal(status, 400);
    assert.equal(originOf({ headers: { host: '10.0.0.5:4000' } }, 'https'), 'https://10.0.0.5:4000');
    assert.equal(originOf({ headers: { host: '[::1]:4000' } }, 'https'), 'https://[::1]:4000');
    assert.equal(originOf({ headers: { host: 'a/b' } }, 'https'), null);
  });

  test('resource 는 이 원점의 /mcp 만(끝 슬래시 하나 무시 · I7)', () => {
    const o = 'https://10.0.0.5:4000';
    assert.equal(resourceOk(new URL(`${o}/mcp`), o), true);
    assert.equal(resourceOk(`${o}/mcp/`, o), true);
    assert.equal(resourceOk(undefined, o), true);
    for (const bad of ['https://10.0.0.6:4000/mcp', 'https://10.0.0.5:4001/mcp', 'http://10.0.0.5:4000/mcp', `${o}/other`, `${o}/mcp?x=1`, 'not a url'])
      assert.equal(resourceOk(bad, o), false, bad);
  });

  test('경로 목록(OAUTH_HTTP_ROUTES)은 실제로 붙어 있다 · 목록 밖은 다음으로(404)', async () => {
    for (const r of OAUTH_HTTP_ROUTES) {
      const [method, path] = r.split(' ');
      const res = await fetch(base + path, { method, redirect: 'manual', ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {}) });
      assert.notEqual(res.status, 404, r);
    }
    assert.equal((await fetch(base + '/authorizex')).status, 404);
    assert.equal((await fetch(base + '/mcp')).status, 404, '/mcp 는 이 라우터가 안 잡는다');
  });
});

describe('등록(DCR) — public 만 · redirect 꼴', () => {
  test('⭐ public + 루프백 → 201 · 저장(kind cli) · 비밀 없음', async () => {
    const r = await register();
    assert.equal(r.status, 201);
    assert.equal(r.body.token_endpoint_auth_method, 'none');
    assert.equal(r.body.client_secret, undefined);
    assert.equal(getClient(String(r.body.client_id))?.kind, 'cli');
  });

  test('비밀 클라이언트 · 받지 않는 redirect = 400 invalid_client_metadata · 쓰지 않는다', async () => {
    const before = (sqlite.prepare('SELECT count(*) n FROM oauth_clients').get() as { n: number }).n;
    const s = await register('http://localhost:1/cb', { token_endpoint_auth_method: 'client_secret_post' });
    assert.equal(s.status, 400);
    assert.equal(s.body.error, 'invalid_client_metadata');
    const e = await register('https://evil.example/cb');
    assert.equal(e.status, 400);
    assert.equal((sqlite.prepare('SELECT count(*) n FROM oauth_clients').get() as { n: number }).n, before);
  });
});

describe('authorize → 코드 → token', () => {
  test('⭐ 모르는 client_id = 안내 HTML(I14) · JSON 아님 · 받은 값을 되싣지 않는다', async () => {
    const r = await fetch(`${base}/authorize?response_type=code&client_id=%3Cscript%3Eold&code_challenge=x&code_challenge_method=S256`);
    assert.equal(r.status, 400);
    assert.match(r.headers.get('content-type') ?? '', /text\/html/);
    const t = await r.text();
    assert.match(t, /허브가 모릅니다/);
    assert.doesNotMatch(t, /<script>old/);
  });

  test('⭐ 허용 → 코드 · state 그대로 → PKCE 맞으면 토큰(access 1시간 · refresh)', async () => {
    const { tok, redirectTo } = await login();
    const u = new URL(redirectTo);
    assert.equal(u.origin + u.pathname, 'http://localhost:51771/callback');
    assert.equal(u.searchParams.get('state'), 'st-1');
    assert.equal(tok.token_type, 'Bearer');
    assert.equal(tok.expires_in, 3600);
    const v = verifyAccess(tok.access_token, new Date(clock + 1000));
    assert.ok(v.ok);
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'oauth_login' ORDER BY id DESC").get() as { detail: string };
    assert.match(ev.detail, /^fam_[0-9a-f]{16} client=/);
  });

  test('PKCE 틀림 · 코드 두 번 · redirect_uri 다름 = invalid_grant(코드는 한 번)', async () => {
    const { clientId, verifier } = await codeFor();
    const { code } = issueCode(lastPending!, { userId: 'u_owner', deviceId: null }, clock);
    const bad = await post('/token', { grant_type: 'authorization_code', code, code_verifier: pkce().verifier, client_id: clientId });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { error: string }).error, 'invalid_grant');
    const ok = await post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId });
    assert.equal(ok.status, 200, 'PKCE 비교는 코드를 쓰지 않는다(보기만)');
    const again = await post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId });
    assert.equal(((await again.json()) as { error: string }).error, 'invalid_grant', '코드는 한 번');

    const c2 = await codeFor();
    const { code: code2 } = issueCode(lastPending!, { userId: 'u_owner', deviceId: null }, clock);
    const mis = await post('/token', { grant_type: 'authorization_code', code: code2, code_verifier: c2.verifier, client_id: c2.clientId, redirect_uri: 'http://localhost:9999/other' });
    assert.equal(((await mis.json()) as { error: string }).error, 'invalid_grant');
    const after = await post('/token', { grant_type: 'authorization_code', code: code2, code_verifier: c2.verifier, client_id: c2.clientId });
    assert.equal(after.status, 400, '틀린 시도도 코드를 썼다');
  });

  test('코드 60초 · 다른 원점의 resource = authorize 에서 invalid_target 으로 돌려보냄', async () => {
    const { clientId, verifier } = await codeFor();
    const { code } = issueCode(lastPending!, { userId: 'u_owner', deviceId: null }, clock);
    clock += 61_000;
    const late = await post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId });
    assert.equal(late.status, 400);
    const { a } = await codeFor({ resource: 'https://other.example/mcp' });
    assert.equal(a.status, 302);
    const loc = new URL(a.headers.get('location')!);
    assert.equal(loc.searchParams.get('error'), 'invalid_target');
    assert.equal(lastPending, null, '진행을 만들지 않았다');
  });

  test('다시 정하기 상태의 계정이면 코드를 토큰으로 못 바꾼다', async () => {
    const { clientId, verifier } = await codeFor();
    const { code } = issueCode(lastPending!, { userId: 'u_owner', deviceId: null }, clock);
    sqlite.prepare("UPDATE hub_users SET state = 'reset' WHERE id = 'u_owner'").run();
    try {
      const r = await post('/token', { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId });
      assert.equal(((await r.json()) as { error: string }).error, 'invalid_grant');
    } finally {
      sqlite.prepare("UPDATE hub_users SET state = 'active' WHERE id = 'u_owner'").run();
    }
  });
});

describe('refresh — 회전 · 10초 유예 · 재사용', () => {
  test('⭐ 같은 refresh 가 10초 안에 다시 = 같은 새 쌍(P5) · 그 뒤 = 재사용 → 가족 끝 + 훅 + 새 쌍도 막힘', async () => {
    const { clientId, tok } = await login();
    const r1 = await post('/token', { grant_type: 'refresh_token', refresh_token: String(tok.refresh_token), client_id: clientId });
    const n1 = (await r1.json()) as Record<string, string>;
    assert.equal(r1.status, 200);
    assert.notEqual(n1.refresh_token, tok.refresh_token, '회전');
    clock += GRACE_MS - 1000;
    const r2 = await post('/token', { grant_type: 'refresh_token', refresh_token: String(tok.refresh_token), client_id: clientId });
    const n2 = (await r2.json()) as Record<string, string>;
    assert.equal(n2.access_token, n1.access_token, '유예 안 — 같은 새 쌍');
    clock += 2000;
    const r3 = await post('/token', { grant_type: 'refresh_token', refresh_token: String(tok.refresh_token), client_id: clientId });
    assert.equal(((await r3.json()) as { error: string }).error, 'invalid_grant');
    const fam = verifyAccess(String(tok.access_token), new Date(clock));
    assert.deepEqual(fam, { ok: false, reason: 'family_ended' });
    const last = ended.at(-1)!;
    assert.equal(last[1], 'reuse');
    assert.equal(getFamily(last[0])?.endReason, 'reuse');
    assert.equal(verifyAccess(n1.access_token, new Date(clock)).ok, false, '재사용 뒤엔 새 쌍도 막힌다');
  });

  test('다른 클라이언트로 refresh = invalid_grant · 가족은 산다', async () => {
    const a = await login();
    const b = await register();
    const r = await post('/token', { grant_type: 'refresh_token', refresh_token: String(a.tok.refresh_token), client_id: String(b.body.client_id) });
    assert.equal(((await r.json()) as { error: string }).error, 'invalid_grant');
    assert.ok(verifyAccess(String(a.tok.access_token), new Date(clock)).ok);
  });
});

describe('revoke', () => {
  test('⭐ 그 클라이언트의 토큰이면 가족을 끝낸다 · 남의 · 모르는 토큰은 아무것도 안 한다(200)', async () => {
    const a = await login();
    const other = await register();
    const n0 = ended.length;
    const r0 = await post('/revoke', { token: String(a.tok.access_token), client_id: String(other.body.client_id) });
    assert.equal(r0.status, 200);
    assert.ok(verifyAccess(String(a.tok.access_token), new Date(clock)).ok, '남의 클라이언트로는 못 끝낸다');
    const r1 = await post('/revoke', { token: String(a.tok.refresh_token), client_id: a.clientId });
    assert.equal(r1.status, 200);
    assert.deepEqual(verifyAccess(String(a.tok.access_token), new Date(clock)), { ok: false, reason: 'family_ended' });
    assert.equal(ended.length, n0 + 1);
    assert.equal(ended.at(-1)![1], 'client_revoked');
    assert.equal((await post('/revoke', { token: 'nope', client_id: a.clientId })).status, 200);
  });
});

describe('비밀 위생(I13)', () => {
  test('⭐ 이 파일이 낸 토큰 · 코드 원문이 로그에 없다 · 사건 줄은 찍혔다', async () => {
    const { tok, redirectTo } = await login();
    const code = new URL(redirectTo).searchParams.get('code')!;
    const all = out.join('');
    for (const raw of [String(tok.access_token), String(tok.refresh_token), code]) assert.equal(all.includes(raw), false, '원문이 로그에');
    assert.match(all, /MCP 로그인 fam_[0-9a-f]{16} client=/, '로그 줄은 찍혔다(시험이 빈손이 아님)');
    assert.doesNotMatch(all, /Bearer [A-Za-z0-9_-]{20,}/);
  });

  test('메모리 진행은 시험 사이에 비울 수 있다', () => {
    clearPendingForTest();
  });
});
