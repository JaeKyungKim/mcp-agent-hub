// 4000(MCP) GET /health — 4001(REST)과 같은 축소(리포트 #2211 인증-1 · 묶음 J · 11-14 소유자 결정 "줄이기" · 설계 G6 "LAN /health = 상태만").
//   ① 관문이 꺼진 동안(루프백 전용 off · 계정 0개)은 누구에게나 전부 — 칸 · 순서 예전 그대로
//   ② 계정이 생기면 LAN · 프록시 경유 = {status, tls} 만 · 허브 PC 직접 · 로그인 세션 = 전부(판정 = src/auth/health-view.ts · 4001 과 같은 함수)
//   ③ DB 를 못 읽으면 503 degraded — 원문 오류는 몸에 없고 로그에만 · LAN 은 줄인 꼴
//   ④ index.ts 의 4000 /health 가 이 몸을 그대로 보낸다 · misc.ts(4001)도 같은 판정 함수
// ⛔ 토큰 · 쿠키를 출력하지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-health-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { mcpHealth } from '../src/mcp/health';
import type { LoginMode } from '../src/auth/mode';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { setLogSinksForTest } from '../src/util/log';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const TOOLS = ['a_tool', 'b_tool'];
const FULL_KEYS = ['status', 'version', 'commit', 'dirty', 'started_at', 'boot', 'uptime', 'tools', 'toolCount', 'tls', 'agentCount'];
const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ socket: { remoteAddress }, headers, url: '/health' });
const health = (r: ReturnType<typeof req>, mode: LoginMode, agentCount?: () => number) =>
  mcpHealth(r, mode, { tools: TOOLS, startedAtMs: Date.now() - 5_000, ...(agentCount ? { agentCount } : {}) });

describe('4000 /health 축소(리포트 #2211 인증-1)', () => {
  test('① 관문이 꺼진 동안(off · 계정 0개)은 LAN 에도 전부 — 칸 · 순서 예전 그대로', () => {
    for (const mode of ['off', 'session', 'https_required'] as const) {
      const r = health(req('192.168.1.110'), mode);
      assert.equal(r.status, 200, mode);
      assert.deepEqual(Object.keys(r.body), FULL_KEYS, mode);
      assert.deepEqual(r.body.tools, TOOLS);
      assert.equal(r.body.toolCount, 2);
      assert.ok((r.body.uptime as number) >= 4);
      assert.equal(typeof r.body.agentCount, 'number');
    }
  });

  let userId = '';
  test('⭐ ② 계정이 생기면 LAN · 프록시 경유 = {status, tls} 만 · 허브 PC 직접 · 로그인 세션 = 전부', () => {
    userId = newUserId();
    createOrResetOwner({ id: userId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
    assert.deepEqual(health(req('192.168.1.110'), 'session'), { status: 200, body: { status: 'ok', tls: false } });
    assert.deepEqual(Object.keys(health(req('127.0.0.1', { 'x-forwarded-for': '192.168.1.110' }), 'session').body), ['status', 'tls'], '대시보드 프록시 경유(로그인 없음)');
    assert.deepEqual(Object.keys(health(req('192.168.1.110'), 'https_required').body), ['status', 'tls'], 'LAN 평문 허브도(4001 과 같다)');
    assert.deepEqual(Object.keys(health(req('127.0.0.1'), 'session').body), FULL_KEYS, '허브 PC 직접(배포 · held-locks · 운영 스크립트)');
    assert.deepEqual(Object.keys(health(req('192.168.1.110'), 'off').body), FULL_KEYS, '루프백 전용(off)은 계정이 있어도 그대로');
    const s = createSession(userId, null, null);
    const withSession = health(req('127.0.0.1', { 'x-forwarded-for': '192.168.1.110', cookie: `${SESSION_COOKIE}=${s.token}` }), 'session');
    assert.deepEqual(Object.keys(withSession.body), FULL_KEYS, '로그인 세션(대시보드)');
  });

  test('⭐ ③ DB 를 못 읽으면 503 degraded — 원문 오류는 몸에 없고 로그에만(code=mcp.health_degraded) · LAN 은 줄인 꼴', () => {
    const boom = () => {
      throw new Error('SQLITE_IOERR: disk I/O error (시험)');
    };
    const lines: string[] = [];
    const restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
    try {
      assert.deepEqual(health(req('192.168.1.110'), 'session', boom), { status: 503, body: { status: 'degraded', tls: false } });
      const local = health(req('127.0.0.1'), 'session', boom);
      assert.equal(local.status, 503);
      assert.deepEqual(Object.keys(local.body), ['status', 'version']);
      assert.equal(local.body.status, 'degraded');
      assert.ok(!JSON.stringify(local.body).includes('SQLITE'), '원문 오류를 싣지 않는다');
    } finally {
      restore();
    }
    assert.ok(lines.some((l) => l.includes('disk I/O error') && l.endsWith('code=mcp.health_degraded')), lines.join('\n'));
  });

  test('⭐ ④ index.ts 의 4000 /health 가 이 몸을 그대로 보낸다(MCP_LOGIN_MODE) · misc.ts(4001)도 같은 판정 함수 하나', () => {
    const src = readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    assert.match(
      src,
      /app\.get\('\/health', \(req: Request, res: Response\) => \{\s*const r = mcpHealth\(req, MCP_LOGIN_MODE, \{ tools: TOOL_NAMES, startedAtMs: SERVER_START \}\);\s*res\.status\(r\.status\)\.json\(r\.body\);\s*\}\);/,
    );
    assert.doesNotMatch(src, /agentCount/, '4000 /health 의 몸을 index.ts 에서 다시 만들지 않는다');
    const misc = readFileSync(path.join(__dirname, '..', 'src', 'api', 'routes', 'misc.ts'), 'utf8');
    assert.match(misc, /import \{ fullHealth \} from '\.\.\/\.\.\/auth\/health-view';/);
    assert.doesNotMatch(misc, /function fullHealth/, '판정을 두 곳에 두지 않는다');
  });
});
