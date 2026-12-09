// 신원 해석기(src/auth/principal.ts) — 판단 자리가 하나이고 · 큐레이터 = 이 허브의 로그인 갈래(허용 목록)이며 · HUB_TOKEN 을 읽는 코드가 없다.
//
// 사람 로그인 3단계 ② B(11-23 · 계획 리포트 #2584 Q2 "로그인한 모든 갈래"): 옛 HUB_TOKEN 큐레이터 키(curatorKeyOf · hubTokenOk ·
//   hubTokenParamOk — 10-10 "② 이음매" 의 옛 게이트 전수 대조 시험)를 걷고 curatorLoginOk(세션 로그인 갈래 허용 목록)로 바꿨다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { CURATOR_LOGIN_KINDS, curatorLoginOk, resolvePrincipal } from '../src/auth/principal';
import { forgetSessionAuth, setSessionAuth, type SessionAuth } from '../src/mcp/session-auth';
import { pinSessionAgent, forgetSession } from '../src/mcp/session-identity';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

after(() => {
  delete process.env.HUB_TOKEN;
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('큐레이터 — 이 허브의 로그인 갈래(허용 목록 · Q2)', () => {
  const as = (sid: string, kind: string) => setSessionAuth(sid, { kind: kind as SessionAuth['kind'], ip: '192.168.0.9', ...(kind === 'oauth' || kind === 'device' || kind === 'script' ? { userId: 'u1' } : {}) });

  test('⭐ oauth · device · script · ops · none(문이 로그인을 요구하지 않은 허브) = 큐레이터 · 세션 로그인을 모르면 문이 보증한 것', () => {
    assert.deepEqual([...CURATOR_LOGIN_KINDS].sort(), ['device', 'none', 'oauth', 'ops', 'script']);
    for (const k of ['oauth', 'device', 'script', 'ops', 'none']) {
      as(`s-${k}`, k);
      assert.equal(curatorLoginOk(`s-${k}`), true, k);
      forgetSessionAuth(`s-${k}`);
    }
    assert.equal(curatorLoginOk(undefined), true, '세션 없음(시험 하네스)');
    assert.equal(curatorLoginOk('s-unknown'), true, '모르는 세션');
  });

  test('⭐ 목록 밖 갈래(허브끼리 대화의 친구 연결처럼 이 허브 사용자가 아닌 쪽) = 큐레이터 아님 — 더하는 순간 저절로 빠진다', () => {
    as('s-friend', 'friend');
    try {
      assert.equal(curatorLoginOk('s-friend'), false);
    } finally {
      forgetSessionAuth('s-friend');
    }
  });

  test('HUB_TOKEN 이 env 에 있어도 판정에 안 들어간다(읽지 않는다)', () => {
    process.env.HUB_TOKEN = 'sekret';
    try {
      as('s-oauth2', 'oauth');
      assert.equal(curatorLoginOk('s-oauth2'), true);
      forgetSessionAuth('s-oauth2');
    } finally {
      delete process.env.HUB_TOKEN;
    }
  });
});

describe('세션 신원 대조 — 파일 툴의 옛 checkCaller 판정과 같다', () => {
  const { call } = makeToolHarness([registerRegisterAgent, registerDeleteAgent]);
  const pin = (sid: string, agent: string) =>
    pinSessionAgent(sid, { method: 'tools/call', params: { name: 'x', arguments: { from_agent_id: agent } } });

  test('none · declared · mismatch · 자손 · 지운 세션 신원', async () => {
    await call('register_agent', { workspace: 'pw', project: 'p', laptop: 'a' }); // pw-p-a
    await call('register_agent', { workspace: 'pw', project: 'p', laptop: 'b' }); // pw-p-b
    await call('register_agent', { workspace: 'pw', project: 'p', laptop: 'a-child', parent_agent_id: 'pw-p-a' });
    await call('register_agent', { workspace: 'pw', project: 'p', laptop: 'gone' }); // pw-p-gone
    const kids = sqlite.prepare("SELECT parent_agent_id p FROM agents WHERE id='pw-p-a-child'").get() as { p: string };
    assert.equal(kids.p, 'pw-p-a', '셋업: 자식 에이전트의 부모가 박혀야 한다');

    assert.deepEqual(resolvePrincipal({}).agent, { kind: 'none' });
    // 세션 신원이 없으면 받아들인다(자기신고)
    assert.deepEqual(resolvePrincipal({ claimedAgent: 'pw-p-b', sessionId: 's-none' }).agent, {
      kind: 'declared',
      id: 'pw-p-b',
    });

    pin('s1', 'pw-p-a');
    assert.equal(resolvePrincipal({ claimedAgent: 'pw-p-a', sessionId: 's1' }).agent.kind, 'declared');
    assert.equal(resolvePrincipal({ claimedAgent: 'pw-p-a-child', sessionId: 's1' }).agent.kind, 'declared', '파생 역할');
    assert.deepEqual(resolvePrincipal({ claimedAgent: 'pw-p-b', sessionId: 's1' }).agent, {
      kind: 'mismatch',
      id: 'pw-p-b',
      session: 'pw-p-a',
    });

    // 세션 신원이 지워진 에이전트면 막지 않는다(옛 판정: agentExists(pinned) 가 거짓)
    pin('s2', 'pw-p-gone');
    await call('delete_agent', { agent_id: 'pw-p-gone' });
    assert.equal(resolvePrincipal({ claimedAgent: 'pw-p-b', sessionId: 's2' }).agent.kind, 'declared');
    forgetSession('s1');
    forgetSession('s2');
  });
});

describe('판단 자리는 하나 — 정적 게이트', () => {
  const SRC = join(__dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });
  const all = files(SRC).map((p) => ({ rel: relative(SRC, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }));

  test('⭐ HUB_TOKEN 을 읽는 코드 0(3단계 ② B — 계획 #2584 02 절 끝 기준 ②) · 옛 게이트 이름도 0', () => {
    const readers = all.filter((f) => /process\.env(\.HUB_TOKEN\b|\[\s*['"]HUB_TOKEN['"]\s*\])/.test(f.text)).map((f) => f.rel);
    assert.deepEqual(readers, [], `HUB_TOKEN 을 읽는 파일: ${readers.join(', ')} — 큐레이터는 로그인(curatorLoginOk)`);
    const gates = all.filter((f) => /\b(hubTokenOk|hubTokenParamOk|curatorKeyOf|restKeyCandidates)\s*\(/.test(f.text)).map((f) => f.rel);
    assert.deepEqual(gates, [], `옛 HUB_TOKEN 게이트를 부르는 파일: ${gates.join(', ')}`);
  });

  test('세션 신원(sessionAgent)을 읽는 곳은 src/auth/principal.ts 하나', () => {
    const callers = all
      .filter((f) => f.rel !== 'mcp/session-identity.ts' && /\bsessionAgent\s*\(/.test(f.text))
      .map((f) => f.rel);
    assert.deepEqual(callers, ['auth/principal.ts'], `sessionAgent 를 직접 부르는 파일: ${callers.join(', ')}`);
  });

  test('세션 로그인(sessionAuthOf · 2a-2)을 읽는 곳도 src/auth/principal.ts 하나', () => {
    const callers = all
      .filter((f) => f.rel !== 'mcp/session-auth.ts' && /\bsessionAuthOf\s*\(/.test(f.text))
      .map((f) => f.rel);
    assert.deepEqual(callers, ['auth/principal.ts'], `sessionAuthOf 를 직접 부르는 파일: ${callers.join(', ')} — 판단은 해석기로(resolvePrincipal(...).login)`);
  });
});
