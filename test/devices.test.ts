// 접속 기기(대시보드 "접속 기기" 탭 · GET /devices · src/mcp/live-devices.ts · 설계 docs/DESIGN-devices-page.md · 11-03).
// 지키는 것: 클라이언트 가름(Code 탭 · CLI · mcp-remote · 스크립트) · 주소 × 클라이언트 묶기 · 허브 PC(루프백 · 자기 주소) ·
//   순서(지금 열린 주소 먼저 · 루프백 맨 뒤) · 기동 뒤 집계(열림에 세고 닫힘엔 시각만) · 집계 상한 · 세션 목록 상한 ·
//   노트북 이름(결속 에이전트의 agents.laptop) · 응답은 정해진 칸뿐(User-Agent · 머리를 싣지 않는다) · 로그인 관문 · index.ts 이음매.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-devices-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import {
  buildDevices,
  clientIdOf,
  noteDeviceSessionEnd,
  noteDeviceSessionStart,
  resetDeviceTally,
  setLiveSessionSource,
  BOOTED_AT,
  MAX_TALLY_KEYS,
  SESSIONS_PER_CLIENT,
  type LiveSession,
} from '../src/mcp/live-devices';

const DESKTOP = { name: 'claude-code', version: '2.1.309', ua: 'claude-code/2.1.309 (claude-desktop, agent-sdk/0.3.309)' };
const T0 = Date.parse('2026-11-02T06:00:00Z');
const min = (n: number) => T0 + n * 60_000;
const sess = (sid: string, ip: string, client: LiveSession['client'], o: Partial<LiveSession> = {}): LiveSession => ({
  sid,
  ip,
  startedAt: min(0),
  lastReqAt: min(1),
  reqCount: 3,
  openStreams: 1,
  client,
  ...o,
});

beforeEach(() => resetDeviceTally());

describe('클라이언트 가름', () => {
  test('Code 탭 · CLI · mcp-remote · 스크립트', () => {
    assert.deepEqual(clientIdOf(DESKTOP), { kind: 'code_tab', name: 'claude-code', version: '2.1.309' });
    assert.equal(clientIdOf({ name: 'claude-code', version: '2.1.309', ua: 'claude-code/2.1.309 (cli)' }).kind, 'cli');
    assert.deepEqual(clientIdOf({ name: 'claude-ai (via mcp-remote 0.1.37)', version: '0.1.0' }), { kind: 'mcp_remote', name: 'claude-ai', version: '0.1.0' });
    assert.deepEqual(clientIdOf({ name: 'hub_mcp.py', version: '1', ua: 'Python-urllib/3.11' }), { kind: 'script', name: 'hub_mcp.py', version: '1' });
    assert.equal(clientIdOf({ ua: 'curl/8.7.1' }).name, 'curl', 'clientInfo 가 없으면 User-Agent 앞 이름');
    assert.equal(clientIdOf(undefined).name, '?');
  });
});

describe('묶기', () => {
  test('주소 × 클라이언트 · 허브 PC · 순서 · 합계 · 노트북 이름', () => {
    noteDeviceSessionStart('192.168.1.110', { name: 'hub_mcp', version: '1', ua: 'Python-urllib/3.11' }, min(-30));
    noteDeviceSessionEnd('192.168.1.110', { name: 'hub_mcp', version: '1', ua: 'Python-urllib/3.11' }, min(-29));
    noteDeviceSessionStart('192.168.1.200', DESKTOP, min(-60)); // 지금은 닫힌 쪽
    noteDeviceSessionEnd('192.168.1.200', DESKTOP, min(-50));
    noteDeviceSessionStart('127.0.0.1', { name: 'mcp-call-script', version: '1', ua: 'node' }, min(5));
    const live = [
      sess('aaaaaaaa-1', '192.168.1.110', DESKTOP, { agentId: 'team_a-proj_x-mac', lastReqAt: min(3), openStreams: 1 }),
      sess('bbbbbbbb-2', '192.168.1.110', { ...DESKTOP, version: '2.1.316' }, { agentId: 'team_a-core-mac', lastReqAt: min(2), openStreams: 2 }),
      sess('cccccccc-3', '192.168.1.210', DESKTOP, { lastReqAt: min(1) }),
    ];
    const laptops = new Map<string, string | null>([['team_a-proj_x-mac', 'mac'], ['team_a-core-mac', 'mac']]);
    const r = buildDevices(live, undefined, new Set(['192.168.1.210']), laptops, T0);

    assert.deepEqual(r.devices.map((d) => d.ip), ['192.168.1.110', '192.168.1.210', '192.168.1.200', '127.0.0.1'], '열린 주소(마지막 늦은 순) → 닫힌 주소 → 루프백');
    assert.deepEqual(r.totals, { openSessions: 3, liveAddresses: 2, seenAddresses: 4 });
    assert.equal(r.bootedAt, '2026-11-02T06:00:00.000Z');

    const mac = r.devices[0];
    assert.equal(mac.hubPc, false);
    assert.deepEqual(mac.laptops, ['mac']);
    assert.equal(mac.open, 2);
    assert.equal(mac.streams, 3);
    assert.deepEqual(mac.clients.map((c) => `${c.kind}:${c.name}`), ['code_tab:claude-code', 'script:hub_mcp'], '열린 수 많은 줄 먼저');
    const tab = mac.clients[0];
    assert.deepEqual(tab.versions, ['2.1.309', '2.1.316'], '판이 달라도 한 줄');
    assert.deepEqual(tab.agents, ['team_a-core-mac', 'team_a-proj_x-mac']);
    assert.deepEqual(tab.sessions.map((s) => s.ref), ['aaaaaaaa', 'bbbbbbbb'], '세션 = 마지막 요청 순 · 앞 8자');
    assert.equal(tab.lastSeenAt, new Date(min(3)).toISOString());
    const script = mac.clients[1];
    assert.equal(script.open, 0);
    assert.equal(script.sessionsSinceBoot, 1, '열림에 센다 · 닫힘은 안 센다');
    assert.equal(script.lastSeenAt, new Date(min(-29)).toISOString(), '닫힐 때 마지막 요청 시각');

    assert.equal(r.devices[1].hubPc, true, '허브 자기 주소');
    assert.equal(r.devices[1].loopback, false);
    const closed = r.devices[2];
    assert.equal(closed.open, 0);
    assert.equal(closed.lastSeenAt, new Date(min(-50)).toISOString());
    assert.deepEqual(closed.laptops, []);
    assert.equal(r.devices[3].hubPc, true);
    assert.equal(r.devices[3].loopback, true);
  });

  test('기동 시각은 부를 때마다 같다(조건부 GET 이 304 를 줄 수 있게)', () => {
    // 두 시계(Date.now · process.uptime)의 어긋남을 크게 흉내 낸다 — 부를 때 다시 재면 값이 바뀐다
    const uptime = process.uptime;
    try {
      const a = buildDevices([]).bootedAt;
      process.uptime = () => uptime() + 5;
      const b = buildDevices([]).bootedAt;
      assert.equal(a, b);
      assert.equal(a, new Date(BOOTED_AT).toISOString());
    } finally {
      process.uptime = uptime;
    }
  });

  test('세션 목록은 상한까지 · 열린 수는 전부', () => {
    const live = Array.from({ length: SESSIONS_PER_CLIENT + 5 }, (_, i) => sess(`s${String(i).padStart(7, '0')}`, '192.168.1.200', DESKTOP, { lastReqAt: min(i) }));
    const c = buildDevices(live, [], new Set(), new Map(), T0).devices[0].clients[0];
    assert.equal(c.open, SESSIONS_PER_CLIENT + 5);
    assert.equal(c.sessions.length, SESSIONS_PER_CLIENT);
    assert.equal(c.sessions[0].lastReqAt, new Date(min(SESSIONS_PER_CLIENT + 4)).toISOString(), '최근 것부터');
  });

  test('기동 뒤 집계는 상한을 넘지 않고 가장 오래된 묶음부터 버린다', () => {
    for (let i = 0; i <= MAX_TALLY_KEYS; i++) noteDeviceSessionStart('192.168.1.110', { name: `script-${i}`, ua: 'Python-urllib/3.11' }, min(i));
    const names = buildDevices([], undefined, new Set(), new Map(), T0).devices[0].clients.map((c) => c.name);
    assert.equal(names.length, MAX_TALLY_KEYS);
    assert.ok(!names.includes('script-0'), '가장 오래된 묶음이 빠졌다');
    assert.ok(names.includes(`script-${MAX_TALLY_KEYS}`));
  });
});

describe('GET /devices', () => {
  let app: FastifyInstance;
  let cookie = '';
  before(async () => {
    app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
    await app.ready();
    const id = newUserId();
    createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
    cookie = `${SESSION_COOKIE}=${createSession(id, '192.168.1.110', 'ua').token}`;
    sqlite.prepare("INSERT INTO workspaces (id, name) VALUES ('team_a', 'team_a')").run();
    sqlite.prepare("INSERT INTO projects (id, workspace_id, name) VALUES ('proj_x', 'team_a', 'proj_x')").run();
    sqlite.prepare("INSERT INTO agents (id, project_id, workspace_id, laptop) VALUES ('team_a-proj_x-mac', 'proj_x', 'team_a', 'mac')").run();
  });
  after(async () => {
    setLiveSessionSource(() => []);
    try {
      await app?.close();
      sqlite.close();
      rmSync(TEST_TMP_DIR, { recursive: true, force: true });
      rmSync(KEYS, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  const ALLOWED = new Set([
    'bootedAt', 'totals', 'openSessions', 'liveAddresses', 'seenAddresses', 'devices', 'ip', 'hubPc', 'loopback', 'laptops', 'open', 'streams',
    'lastSeenAt', 'clients', 'kind', 'name', 'versions', 'sessionsSinceBoot', 'agents', 'sessions', 'ref', 'startedAt', 'lastReqAt', 'reqCount',
    'openStreams', 'agentId',
    'auth', // 2a-1 ⑤ — 세션의 인증 갈래(none · oauth · device · ops)만 · 가족 · 토큰 id 는 싣지 않는다
  ]);
  const keysOf = (v: unknown, out = new Set<string>()): Set<string> => {
    if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        out.add(k);
        keysOf(x, out);
      }
    }
    return out;
  };

  test('로그인 세션이면 200 · 정해진 칸뿐 · User-Agent 를 싣지 않는다 · 노트북 이름은 DB 에서', async () => {
    const ua = 'claude-code/2.1.309 (claude-desktop, agent-sdk/0.3.309) SECRET-UA-TAIL';
    setLiveSessionSource(() => [sess('dddddddd-4', '192.168.1.110', { ...DESKTOP, ua }, { agentId: 'team_a-proj_x-mac' })]);
    const res = await app.inject({ method: 'GET', url: '/devices', remoteAddress: '192.168.1.110', headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.ok(!res.body.includes('SECRET-UA-TAIL'), 'User-Agent 원문은 응답에 없다');
    const body = res.json();
    const extra = [...keysOf(body)].filter((k) => !ALLOWED.has(k));
    assert.deepEqual(extra, [], '정해진 칸 밖');
    assert.match(body.bootedAt, /Z$/);
    assert.deepEqual(body.devices[0].laptops, ['mac']);
    assert.equal(body.devices[0].clients[0].kind, 'code_tab');
  });

  test('로그인 없이는 401(관문 · 접근 표의 session 줄)', async () => {
    const res = await app.inject({ method: 'GET', url: '/devices', remoteAddress: '192.168.1.110' });
    assert.equal(res.statusCode, 401);
  });
});

test('index.ts 이음매 — 열림 · 닫힘에 집계 · 세션 표를 건넨다 · 세션 표에 클라이언트 칸', () => {
  const src = readFileSync(path.join(__dirname, '../src/index.ts'), 'utf8');
  assert.match(src, /noteDeviceSessionStart\(ip, clientPeek, now\)/);
  assert.match(src, /if \(meta\) noteDeviceSessionEnd\(meta\.clientIp, meta\.client, meta\.lastReqAt\)/);
  assert.match(src, /setLiveSessionSource\(\(\) =>/);
  assert.match(src, /client: clientPeek,/);
});
