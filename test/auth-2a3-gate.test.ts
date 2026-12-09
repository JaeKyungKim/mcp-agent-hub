// 사람 로그인 2a-3 ① ② — /mcp 고르는 문 강제 + 401 안내(src/auth/mcp-gate.ts · login-guide.ts · 리포트 #2484 05 · 05b 빈칸 ① · 11-17 소유자 "11-20 으로 진행").
// 지키는 것: 로그인 모드 session + 계정 ≥ 1 이면 머리도 토큰도 없는 /mcp(POST · GET · DELETE)는 401 no_login · **계정 0개 허브는 지금과 같다**(D3 · Q1) ·
//   off 엔 문이 없다(https_required + 계정 = 모두 https_required — test/auth-https-closed.test.ts) · 머리 = X-Hub-Auth 길과 바이트까지 같은 `Bearer resource_metadata="…"`(Claude Code · mcp-remote 가 같은 길로
//   로그인을 연다) · 본문 = OAuth 꼴 { error: login_required, error_description: 할 일, error_uri: /help/login } · X-Hub-Auth 401 본문은 그대로 ·
//   허브 언어 en 이면 한글 0 · 로그 줄에 reason no_login.
// 판정 표의 나머지 갈래(OAuth · 기기 · 스크립트 · 운영 · 끝난 GET 403)는 test/auth-mcp-gate.test.ts 그대로.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-2a3gate-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { AUTH_START_HEADER, gateMcp, mcpGateVerdict } from '../src/auth/mcp-gate';
import { originOf } from '../src/auth/oauth/router';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { setHubLangForTest } from '../src/i18n/lang';
import { hubApiPort } from '../src/util/ports';

type FakeReq = Parameters<typeof mcpGateVerdict>[0];
const req = (headers: Record<string, string> = {}, method = 'POST'): FakeReq =>
  ({ headers, method, socket: { remoteAddress: '192.168.0.31' } }) as unknown as FakeReq;
const denied = (v: ReturnType<typeof mcpGateVerdict>) => (v.ok ? `passed ${v.auth.kind}` : `${v.status} ${v.reason}`);
const HANGUL = /[ㄱ-ㆎ가-힣]/;

let server: http.Server;
let base = '';
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

before(async () => {
  const app = express();
  app.use('/mcp', (rq, rs) => {
    const auth = gateMcp(rq, rs, 'session', originOf(rq, 'http'));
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

describe('⭐ 2a-3 — 머리도 토큰도 없는 /mcp', () => {
  test('⭐ 계정 0개 허브는 지금과 같다(D3 · Q1 — 새로 깐 허브는 첫 등록 전까지 통과)', async () => {
    assert.equal(denied(mcpGateVerdict(req(), 'session')), 'passed none');
    assert.deepEqual(await (await fetch(base + '/mcp', { method: 'POST' })).json(), { passed: 'none' });
    // 계정 0개여도 X-Hub-Auth 는 예전처럼 로그인부터
    assert.equal(denied(mcpGateVerdict(req({ [AUTH_START_HEADER]: 'oauth' }), 'session')), '401 login_required');
  });

  test('⭐ 계정이 생기면 401 no_login — POST · GET · DELETE 모두 · off 엔 문이 없다 · https_required 는 닫힌다', () => {
    createOrResetOwner({ id: newUserId(), login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    for (const m of ['POST', 'GET', 'DELETE']) assert.equal(denied(mcpGateVerdict(req({}, m), 'session')), '401 no_login', m);
    assert.equal(denied(mcpGateVerdict(req(), 'off')), 'passed none', 'off');
    assert.equal(denied(mcpGateVerdict(req(), 'https_required')), '401 https_required', 'https_required — closed for HTTPS (mode.ts closedForHttps)');
    // X-Hub-Auth 의 다른 값도 머리 없음과 같다 · oauth 는 예전 그대로(login_required · 머리 없음 갈래가 아니다)
    assert.equal(denied(mcpGateVerdict(req({ [AUTH_START_HEADER]: 'none' }), 'session')), '401 no_login');
    const v = mcpGateVerdict(req({ [AUTH_START_HEADER]: 'oauth' }), 'session');
    assert.ok(!v.ok && v.status === 401 && v.reason === 'login_required' && !('headless' in v && v.headless));
  });

  test('⭐ 머리 = X-Hub-Auth 길과 바이트까지 같다(보호 자원 메타 · error 코드 없음) — 세 메서드', async () => {
    const want = `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`;
    const viaHeader = await fetch(base + '/mcp', { method: 'POST', headers: { [AUTH_START_HEADER]: 'oauth' } });
    assert.equal(viaHeader.headers.get('www-authenticate'), want);
    for (const method of ['POST', 'GET', 'DELETE']) {
      const r = await fetch(base + '/mcp', { method });
      assert.equal(r.status, 401, method);
      assert.equal(r.headers.get('www-authenticate'), want, method);
    }
  });

  test('⭐ 본문 = 할 일(Claude Code = /mcp → 인증 · 화면 없는 기기 · 스크립트 · 사람에게) + error_uri(/help/login · REST 포트) · X-Hub-Auth 본문은 그대로', async () => {
    const b = (await (await fetch(base + '/mcp', { method: 'POST' })).json()) as Record<string, string>;
    assert.equal(b.error, 'login_required');
    for (const must of ['/mcp → 이 허브', '인증', '[연결]', '--check', '--pair', 'issue_script_token', '~/.claude/hub-script-token', 'Authorization: Bearer', '사람에게', '/help/login'])
      assert.ok(b.error_description.includes(must), `본문에 ${must}`);
    // 11-18(08): 2a-3 뒤 Claude Code 는 설정 스크립트를 다시 돌릴 필요가 없다 — 401 이 로그인을 연다
    assert.ok(!b.error_description.includes('--oauth') && !b.error_description.includes('-OAuth'), '설정 스크립트 --oauth 단계가 없다');
    assert.equal(b.error_uri, `http://127.0.0.1:${hubApiPort()}/help/login`);
    assert.deepEqual(Object.keys(b).sort(), ['error', 'error_description', 'error_uri']);
    const old = (await (await fetch(base + '/mcp', { method: 'POST', headers: { [AUTH_START_HEADER]: 'oauth' } })).json()) as Record<string, string>;
    assert.deepEqual(old, { error: 'login_required', error_description: '이 머신은 MCP 로그인을 하기로 했습니다 — Claude Code 에서 /mcp → 로그인' });
  });

  test('허브 언어 en — 본문에 한글 0 · 같은 칸', async () => {
    const restore = setHubLangForTest('en');
    try {
      const b = (await (await fetch(base + '/mcp', { method: 'POST' })).json()) as Record<string, string>;
      assert.equal(b.error, 'login_required');
      assert.ok(!HANGUL.test(b.error_description), b.error_description);
      for (const must of ['/mcp → this hub', 'Authenticate', '[Connect]', '--check', '--pair', 'issue_script_token', '~/.claude/hub-script-token', 'Authorization: Bearer', '/help/login'])
        assert.ok(b.error_description.includes(must), `en 본문에 ${must}`);
      assert.ok(!b.error_description.includes('--oauth'), 'en 에도 --oauth 단계가 없다');
    } finally {
      restore();
    }
  });

  test('로그 = 거절 줄(사유=no_login · 주소로 묶음 — 같은 주소의 되풀이는 묶여 한 줄) — 본문 글은 로그에 안 싣는다', async () => {
    await fetch(base + '/mcp', { method: 'POST' });
    const lines = out.join('').split('\n').filter((l) => l.includes('사유=no_login'));
    assert.ok(lines.length >= 1, '거절 줄이 있다');
    assert.ok(lines.every((l) => !l.includes('issue_script_token')), '본문 글은 로그에 없다');
  });
});
