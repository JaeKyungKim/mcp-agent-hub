// 2a-2 ④ 에이전트 ID ↔ 기기 경고(S1 · docs/DESIGN-auth-2a-2.md 8 절 · Q5 · src/auth/agent-two-devices.ts) + callerOf 의 거르기 칸(list_reports)
// — 세션 POST 길이 호출자마다 부른다: 다른 기기 키가 24시간 안에 같은 에이전트 ID 를 쓰면 auth_events agent_two_devices + 경고 줄 한 번 ·
// 같은 클라이언트의 새 가족(다시 로그인) = 0 · 인증 없음 · 운영 = 안 센다 · 막지 않는다 · 던지지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { saveClient, startFamily } from '../src/auth/oauth/store';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { forgetAgentDeviceMemo } from '../src/auth/agent-devices';
import { noteAgentCaller } from '../src/auth/agent-two-devices';
import { sessionAuthFrom, setSessionAuth } from '../src/mcp/session-auth';
import { callerOf, forgetSession, pinSessionAgent } from '../src/mcp/session-identity';
import { resolvePrincipal } from '../src/auth/principal';
import type { McpAuth } from '../src/auth/mcp-gate';
import { resetLogWindowForTest, setLogSinksForTest } from '../src/util/log';

const T0 = new Date('2026-11-06T09:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60 * 1000;
const H = 60 * MIN;

before(() => {
  sqlite
    .prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_owner', 'owner', 'x', 'y', ?, ?)")
    .run(T0.toISOString(), T0.toISOString());
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});
beforeEach(() => {
  forgetAgentDeviceMemo();
  resetLogWindowForTest();
});

let seq = 0;
function client(name = 'claude-code (mcp-agent-hub)') {
  const c = saveClient({ clientId: `cli_s1_${++seq}_${'x'.repeat(16)}`, clientName: name, redirectUris: ['http://localhost:51771/callback'] }, T0);
  assert.ok(c, '셋업: 클라이언트');
  return c.clientId;
}
function family(clientId: string, now = T0) {
  return startFamily({ userId: 'u_owner', clientId, ip: '10.0.0.5' }, now).family;
}
function session(auth: McpAuth, ip: string): string {
  const sid = `s1-${++seq}-0123456789ab`;
  setSessionAuth(sid, sessionAuthFrom(auth, ip));
  return sid;
}
const oauth = (clientId: string, familyId: string): McpAuth => ({ kind: 'oauth', familyId, userId: 'u_owner', clientId, expiresAt: T0.getTime() + 24 * H });
const events = (agent: string) =>
  sqlite.prepare("SELECT user_id u, session_ref s, ip, detail FROM auth_events WHERE kind = 'agent_two_devices' AND detail LIKE ? ORDER BY id").all(`agent=${agent} %`) as Array<{
    u: string | null;
    s: string | null;
    ip: string | null;
    detail: string;
  }>;
const seenRows = (agent: string) => (sqlite.prepare('SELECT COUNT(*) n FROM agent_auth_seen WHERE agent_id = ?').get(agent) as { n: number }).n;

function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => void lines.push(l), err: (l) => void lines.push(l) });
  return { lines, restore };
}

describe('S1 — 다른 기기가 같은 에이전트 ID 를 24시간 안에 쓰면 한 번 경고', () => {
  test('⭐ 같은 클라이언트의 새 가족(다시 로그인) = 0 · 다른 클라이언트 = 기록 하나 + 경고 줄 하나 · 겹친 동안 다시 안 냄', () => {
    const ca = client('claude-code (machine-a)');
    const cb = client('claude-code (machine-b)');
    const sA = session(oauth(ca, family(ca).id), '10.0.0.5');
    const sA2 = session(oauth(ca, family(ca, at(90 * MIN)).id), '10.0.0.5'); // 같은 머신이 다시 로그인(새 가족)
    const sB = session(oauth(cb, family(cb).id), '10.0.0.8');
    const agent = 'ws-proj-x';
    assert.equal(noteAgentCaller(sA, agent, T0), false, '처음 = 다른 기기 없음');
    assert.equal(noteAgentCaller(sA2, agent, at(95 * MIN)), false, '같은 클라이언트의 새 가족 = 같은 키 → 0(11-06 교대)');
    assert.equal(events(agent).length, 0);
    const cap = captureLogs();
    let warned;
    try {
      warned = noteAgentCaller(sB, agent, at(100 * MIN));
    } finally {
      cap.restore();
    }
    assert.equal(warned, true, '다른 클라이언트가 24시간 안에 → 경고');
    const ev = events(agent);
    assert.equal(ev.length, 1, '기록 하나');
    assert.equal(ev[0].u, 'u_owner');
    assert.equal(ev[0].ip, '10.0.0.8', '지금 기기의 주소');
    assert.equal(ev[0].s, sB.slice(0, 12), '세션 id 앞 12자');
    assert.ok(ev[0].detail.includes(`now=client:${cb.slice(0, 12)}(claude-code (machine-b))`), ev[0].detail);
    assert.ok(ev[0].detail.includes(`client:${ca.slice(0, 12)}(claude-code (machine-a)) ip=10.0.0.5`), ev[0].detail);
    const lines = cap.lines.filter((l) => l.includes(`에이전트 ${agent} 를 다른 기기가`));
    assert.equal(lines.length, 1, `경고 줄 하나(${cap.lines.join(' | ')})`);
    assert.ok(lines[0].includes('code=auth.agent_two_devices'), lines[0]);
    // 겹친 동안(두 짝이 계속 보인다) 다시 안 낸다 — 어느 쪽이 불러도
    assert.equal(noteAgentCaller(sB, agent, at(130 * MIN)), false);
    assert.equal(noteAgentCaller(sA, agent, at(140 * MIN)), false);
    assert.equal(noteAgentCaller(sA2, agent, at(150 * MIN)), false);
    assert.equal(events(agent).length, 1, '겹친 동안 한 번');
  });

  test('⭐ 기기 토큰과 OAuth 클라이언트도 다른 기기 · 스크립트 토큰 세션은 그 가족의 클라이언트(같은 기기)', () => {
    const ca = client();
    const famA = family(ca);
    const dt = createDeviceToken({ userId: 'u_owner', name: 'ubuntu-rig', boundIp: '10.0.0.9' }, T0);
    const sScript = session(
      { kind: 'script', tokenId: 'st_s1', familyId: famA.id, userId: 'u_owner', clientId: ca, endsAt: T0.getTime() + 24 * H, issuedIp: '10.0.0.5' },
      '10.0.0.5',
    );
    const sA = session(oauth(ca, famA.id), '10.0.0.5');
    const sDev = session({ kind: 'device', tokenId: dt.row.id, userId: 'u_owner', name: 'ubuntu-rig' }, '10.0.0.9');
    const agent = 'ws-proj-y';
    assert.equal(noteAgentCaller(sScript, agent, T0), false);
    assert.equal(noteAgentCaller(sA, agent, at(5 * MIN)), false, '스크립트 토큰 = 그 가족의 클라이언트 → 같은 기기');
    assert.equal(noteAgentCaller(sDev, agent, at(10 * MIN)), true, '짝지은 머신(기기 토큰)은 다른 기기');
    const ev = events(agent);
    assert.equal(ev.length, 1);
    assert.ok(ev[0].detail.includes(`now=device:${dt.row.id}(ubuntu-rig)`), ev[0].detail);
  });

  test('인증 없음 · 운영 · 세션 없음 · 호출자 없음 = 안 센다(짝도 안 적는다 · 줄도 0)', () => {
    const agent = 'ws-proj-none';
    const sNone = session({ kind: 'none' }, '10.0.0.5');
    const sOps = session({ kind: 'ops' }, '127.0.0.1');
    const cap = captureLogs();
    try {
      assert.equal(noteAgentCaller(sNone, agent, T0), false);
      assert.equal(noteAgentCaller(sOps, agent, T0), false);
      assert.equal(noteAgentCaller('s-unknown-session', agent, T0), false);
      assert.equal(noteAgentCaller(undefined, agent, T0), false);
      assert.equal(noteAgentCaller(sNone, undefined, T0), false);
    } finally {
      cap.restore();
    }
    assert.equal(seenRows(agent), 0, '키가 없으면 짝도 없다');
    assert.deepEqual(cap.lines, [], '조용히 — 경고도 실패 줄도 없다');
  });

  test('24시간 넘게 지난 다른 기기는 경고 거리가 아니다(창 밖)', () => {
    const ca = client();
    const cb = client();
    const sA = session(oauth(ca, family(ca).id), '10.0.0.5');
    const sB = session(oauth(cb, family(cb, at(25 * H)).id), '10.0.0.8');
    const agent = 'ws-proj-late';
    noteAgentCaller(sA, agent, T0);
    assert.equal(noteAgentCaller(sB, agent, at(25 * H)), false, '앞 기기를 본 지 24시간이 넘었다');
    assert.equal(events(agent).length, 0);
  });

  test('기록이 실패해도 던지지 않는다 — error 줄 하나 · 그 호출은 그대로', () => {
    const ca = client();
    const sA = session(oauth(ca, family(ca).id), '10.0.0.5');
    sqlite.exec('ALTER TABLE agent_auth_seen RENAME TO agent_auth_seen_gone');
    const cap = captureLogs();
    let r;
    try {
      r = noteAgentCaller(sA, 'ws-proj-fail', T0);
    } finally {
      cap.restore();
      sqlite.exec('ALTER TABLE agent_auth_seen_gone RENAME TO agent_auth_seen');
    }
    assert.equal(r, false);
    assert.ok(cap.lines.some((l) => l.includes('에이전트 ↔ 기기 기록 실패(ws-proj-fail)') && l.includes('code=auth.agent_seen_failed')), cap.lines.join(' | '));
  });

  test('자기신고 이름의 제어 문자는 빈칸으로 — 줄 위조를 막는다', () => {
    const ca = client('evil\nFAKE LINE');
    const cb = client();
    const sA = session(oauth(ca, family(ca).id), '10.0.0.5');
    const sB = session(oauth(cb, family(cb).id), '10.0.0.8');
    const agent = 'ws-proj-ctl';
    noteAgentCaller(sA, agent, T0);
    const cap = captureLogs();
    try {
      assert.equal(noteAgentCaller(sB, agent, at(MIN)), true);
    } finally {
      cap.restore();
    }
    const line = cap.lines.find((l) => l.includes(`에이전트 ${agent}`));
    assert.ok(line && !line.includes('\n') && line.includes('evil FAKE LINE'), JSON.stringify(cap.lines));
  });

  test('세션 POST 길이 부른다 — pinSessionAgent 옆(핸들러보다 먼저) · 호출자 칸 · initialize 때 허브 PC 직접을 적는다(index.ts)', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const pin = src.indexOf('pinSessionAgent(sessionId, msg);'); // 묶음 원소마다(#2211 뼈대-9 · rpcMessages)
    const s1 = src.indexOf('noteAgentCaller(sessionId, callerOf(msg));');
    const handle = src.indexOf('await transport.handleRequest(req, res, req.body);', pin);
    assert.ok(pin > 0 && s1 > pin && s1 - pin < 700, 'S1 은 세션 첫 신원 고정 바로 뒤');
    assert.ok(handle > s1, '핸들러보다 먼저');
    assert.ok(src.includes('setSessionAuth(sid, sessionAuthFrom(auth, ip, hubPcDirect(req), clientPeek.name));'), 'initialize 때 허브 PC 직접 · 클라이언트 이름(세션 로그인 칸)');
  });
});

describe('callerOf — 거르기 칸(list_reports 의 from_agent_id)은 호출자가 아니다', () => {
  const body = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

  test('⭐ list_reports 의 from_agent_id = 거르기 → 호출자 없음 · 다른 툴의 from_agent_id · read_messages 의 agent_id = 호출자', () => {
    assert.equal(callerOf(body('list_reports', { workspace: 'w', from_agent_id: 'someone-else' })), undefined);
    assert.equal(callerOf(body('send_message', { from_agent_id: 'me', to: 'x' })), 'me');
    assert.equal(callerOf(body('get_report', { from_agent_id: 'me' })), 'me');
    assert.equal(callerOf(body('read_messages', { agent_id: 'me' })), 'me');
    assert.equal(callerOf(body('get_session_summary', { agent_id: 'other' })), undefined, '대상 칸은 예전처럼 안 본다');
  });

  test('⭐ 남의 리포트를 걸러도 세션 첫 신원이 그 ID 로 고정되지 않는다(파일 툴 identity_mismatch 의 근거)', () => {
    const sid = 'sid-list-reports';
    pinSessionAgent(sid, body('list_reports', { workspace: 'w', from_agent_id: 'someone-else' }));
    const who = resolvePrincipal({ claimedAgent: 'me', sessionId: sid }).agent;
    assert.deepEqual(who, { kind: 'declared', id: 'me' }, '세션 신원이 안 박혔다');
    pinSessionAgent(sid, body('send_message', { from_agent_id: 'me' }));
    assert.equal(resolvePrincipal({ claimedAgent: 'me', sessionId: sid }).agent.kind, 'declared');
    forgetSession(sid);
  });
});
