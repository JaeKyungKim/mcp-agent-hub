// 에이전트 열람 기록(사람 로그인 3단계 ② D · 계획 리포트 #2584 06 절 Q4 · drizzle/0046 · src/auth/agent-reads.ts · src/tools/read-log-layer.ts)
//   ① 표 대조 — 접근 표의 툴 줄 `read: true` = READ_TARGET_ARGS 의 키 · 대상 칸은 그 툴의 인자에 있다 · 보관 기간 = 트리거의 30일
//   ② 라이브 길(registerAllTools) — 본문 읽기 툴이 성공하면 한 줄(누구 = 세션 첫 신원 + 로그인 · 무엇 = 툴 + 대상) · 같은 대상 10분에 한 번
//   ③ 안 적는 것 — 툴 오류(isError) · 모르는 인자 거절 · 목록 툴 · 본문 · 비밀 칸
//   ④ 기록이 실패해도 응답은 그대로 + error 줄
//   ⑤ 트리거 — 고치기 거부 · 30일 안 된 줄 지우기 거부 · 30일 지난 줄은 지울 수 있다 · 정리(retention)는 30일 지난 것만 · 가짜 시계로도 안 던진다
//   ⑥ 1회용 받기 — 첫 시도만 한 줄(누구 = 주소를 받은 에이전트 · 받는 주소)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { db, sqlite } from '../src/db';
import { workspaces, projects, agents } from '../src/db/schema';
import { TOOL_ACCESS } from '../src/auth/access';
import {
  AGENT_READ_DEDUPE_MS,
  AGENT_READ_RETENTION_DAYS,
  READ_TARGET_ARGS,
  recordAgentRead,
  resetAgentReadsForTest,
  toolReadTarget,
} from '../src/auth/agent-reads';
import { pruneEndedAuth } from '../src/auth/retention';
import { setSessionAuth } from '../src/mcp/session-auth';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { registerAllTools } from '../src/tools/registry';
import { withAgentReads } from '../src/tools/read-log-layer';
import { buildApiApp } from '../src/api/index';
import * as fileTools from '../src/tools/files';
import { setLogSinksForTest } from '../src/util/log';
import { makeToolHarness } from './helpers';

const FILES_DIR = mkdtempSync(join(tmpdir(), 'hub-agent-reads-'));
process.env.HUB_FILES_DIR = FILES_DIR;

const WS = 'arws';
const A = 'arws-p-a';
const SID = 'ar-session-1';
const SID2 = 'ar-session-2';
const DAY = 86_400_000;

type Res = { content: Array<{ type: string; text?: string }>; isError?: boolean };
const server = new McpServer({ name: 'agent-reads-test', version: '0.0.0' });
registerAllTools(server);
const tools = (server as unknown as { _registeredTools: Record<string, { handler: (...a: unknown[]) => Promise<Res> }> })._registeredTools;
const callAs = (sid: string, name: string, args: Record<string, unknown>) => tools[name].handler(args, { sessionId: sid });

interface Row {
  id: number;
  at: string;
  what: string;
  target: string;
  agent_id: string | null;
  login_kind: string | null;
  family_id: string | null;
  device_token_id: string | null;
  user_id: string | null;
  ip: string | null;
  client: string | null;
}
const rows = (): Row[] => sqlite.prepare('SELECT * FROM agent_reads ORDER BY id').all() as Row[];
const clear = () => {
  // 시험 안에서만 — 트리거(30일 안 된 줄 지우기 거부)를 잠깐 내리고 비운다
  sqlite.exec('DROP TRIGGER IF EXISTS agent_reads_recent_no_delete; DELETE FROM agent_reads;');
  sqlite.exec(readFileSync(join(__dirname, '..', 'drizzle', '0046_agent_reads.sql'), 'utf8'));
  resetAgentReadsForTest();
};

let reportId = 0;
let app: FastifyInstance;
const { call } = makeToolHarness([fileTools.registerRequestFileUpload, fileTools.registerRequestFileDownload]);

before(async () => {
  db.insert(workspaces).values({ id: WS, name: 'ar' }).onConflictDoNothing().run();
  db.insert(projects).values({ id: 'arws-p', workspaceId: WS, name: 'p' }).onConflictDoNothing().run();
  db.insert(agents).values({ id: A, projectId: 'arws-p', workspaceId: WS, status: 'online' }).onConflictDoNothing().run();
  reportId = Number(
    sqlite
      .prepare("INSERT INTO reports (workspace_id, agent_id, template, name, title, data) VALUES (?, ?, 'flex', 'ar-report', '열람 시험', ?)")
      .run(WS, A, JSON.stringify({ blocks: [{ type: 'paragraph', text: '본문 — 기록에 실리면 안 된다 ar-secret-body' }] })).lastInsertRowid,
  );
  setSessionAuth(SID, { kind: 'oauth', userId: 'u_ar', familyId: 'fam_ar', clientId: 'c_ar', ip: '192.168.0.31', client: 'claude-code' });
  setSessionAuth(SID2, { kind: 'device', userId: 'u_ar', deviceTokenId: 'dt_ar', ip: '192.168.0.32' });
  pinSessionAgent(SID, { method: 'tools/call', params: { name: 'get_message', arguments: { from_agent_id: A } } });
  app = await buildApiApp();
});
after(async () => {
  await app.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(FILES_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 표 대조', () => {
  test('⭐ 접근 표의 툴 줄 read: true = READ_TARGET_ARGS 의 키(목록 툴 · 요약은 없다)', () => {
    const marked = Object.entries(TOOL_ACCESS).filter(([, a]) => a.read).map(([k]) => k).sort();
    assert.deepEqual(marked, Object.keys(READ_TARGET_ARGS).sort());
    for (const k of marked) assert.ok(!/^list_/.test(k), `${k}: 목록 툴은 열람 기록 대상이 아니다`);
  });

  test('대상 칸은 모두 그 툴의 인자다(이름이 바뀌면 조용히 빈 대상이 된다)', () => {
    for (const [tool, keys] of Object.entries(READ_TARGET_ARGS)) {
      const meta = TOOL_MANIFEST.find((t) => t.name === tool);
      assert.ok(meta, `${tool}: 등록된 툴이 아니다`);
      const params = new Set(meta.params.map((p) => p.name));
      for (const k of keys) assert.ok(params.has(k), `${tool}.${k}: 그 툴에 없는 인자`);
    }
  });

  test('보관 기간 = 30일 = drizzle/0046 트리거의 날 수(정리가 트리거에 걸리지 않게)', () => {
    assert.equal(AGENT_READ_RETENTION_DAYS, 30);
    const sql = readFileSync(join(__dirname, '..', 'drizzle', '0046_agent_reads.sql'), 'utf8');
    const m = sql.match(/WHEN OLD\.`at` >= strftime\('%Y-%m-%dT%H:%M:%fZ', 'now', '-(\d+) days'\)/);
    assert.ok(m, '트리거의 날 수를 못 찾았다');
    assert.equal(Number(m[1]), AGENT_READ_RETENTION_DAYS);
  });

  test('대상 글 — 고르는 칸만 · 검색어 앞 60자(글자 단위) · 그 밖 120자 · 빈 칸 · 객체는 뺀다 · 읽기 툴이 아니면 null', () => {
    assert.equal(toolReadTarget('get_report', { id: 7, workspace: 'w', head: true, max_chars: 10 }), 'id=7 workspace=w');
    assert.equal(toolReadTarget('search_hub', { query: '가'.repeat(70) + '😀', scope: 'all' }), `query=${'가'.repeat(60)} scope=all`);
    assert.equal(toolReadTarget('get_context', { key: 'k'.repeat(200), workspace: '' }), `key=${'k'.repeat(120)}`);
    assert.equal(toolReadTarget('get_context', { key: 'a', workspace: 'w', paths: ['x'] }), 'key=a workspace=w');
    assert.equal(toolReadTarget('get_report', { id: { evil: 1 } }), '');
    assert.equal(toolReadTarget('list_reports', { workspace: 'w' }), null);
    assert.equal(toolReadTarget('constructor', {}), null);
  });
});

describe('② 라이브 길 — registerAllTools', () => {
  beforeEach(clear);

  test('⭐ 본문 읽기 툴이 성공하면 한 줄 — 누구 = 세션 첫 신원 + 로그인 · 무엇 = 툴 + 대상 · 본문은 없다', async () => {
    const r = await callAs(SID, 'get_report', { id: reportId });
    assert.notEqual(r.isError, true, JSON.stringify(r));
    const got = rows();
    assert.equal(got.length, 1, JSON.stringify(got));
    const row = got[0];
    assert.deepEqual(
      { ...row, id: 0, at: '' },
      {
        id: 0,
        at: '',
        what: 'get_report',
        target: `id=${reportId}`,
        agent_id: A,
        login_kind: 'oauth',
        family_id: 'fam_ar',
        device_token_id: null,
        user_id: 'u_ar',
        ip: '192.168.0.31',
        client: 'claude-code',
      },
    );
    assert.match(row.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, 'ISO+Z 밀리초 — 트리거가 글자로 견준다');
    assert.ok(!JSON.stringify(got).includes('ar-secret-body'), '본문이 실렸다');
  });

  test('⭐ 같은 로그인 · 에이전트 · 대상은 10분에 한 번 · 대상이 다르거나 로그인이 다르면 새 줄', async () => {
    await callAs(SID, 'get_report', { id: reportId });
    await callAs(SID, 'get_report', { id: reportId, head: true });
    assert.equal(rows().length, 1, '같은 대상 = 한 줄');
    await callAs(SID, 'get_report', { workspace: WS, name: 'ar-report' });
    assert.equal(rows().length, 2, '다른 대상 = 새 줄');
    await callAs(SID2, 'get_report', { id: reportId });
    const last = rows().at(-1)!;
    assert.equal(rows().length, 3, '다른 로그인 = 새 줄');
    assert.deepEqual([last.login_kind, last.device_token_id, last.family_id, last.agent_id], ['device', 'dt_ar', null, null]);
  });

  test('10분 경계 — 9분 59초 뒤엔 안 적고 10분 뒤엔 적는다', () => {
    const base = Date.now();
    const r = { what: 'get_entry', target: 'entry_id=1', agentId: A, loginKind: 'oauth', familyId: 'fam_t', deviceTokenId: null, userId: null, ip: null, client: null };
    assert.equal(recordAgentRead(r, base), true);
    assert.equal(recordAgentRead(r, base + AGENT_READ_DEDUPE_MS - 1000), false);
    assert.equal(recordAgentRead(r, base + AGENT_READ_DEDUPE_MS), true);
    assert.equal(rows().length, 2);
  });

  test('⭐ 안 적는 것 — 툴 오류(없는 리포트) · 모르는 인자 거절 · 목록 툴', async () => {
    const missing = await callAs(SID, 'get_report', { id: 987654 });
    assert.equal(missing.isError, true, JSON.stringify(missing));
    const unknown = await callAs(SID, 'get_report', { id: reportId, bogus: 1 });
    assert.match(unknown.content[0].text ?? '', /"error": "unknown_arguments"/);
    const list = await callAs(SID, 'list_reports', { workspace: WS });
    assert.notEqual(list.isError, true);
    assert.deepEqual(rows(), []);
  });

  test('목록 툴 · 쓰기 툴은 감싸지 않는다(받은 핸들러 그대로) · 읽기 툴만 감싼다', () => {
    const seen = new Map<string, unknown>();
    const capture = { registerTool: (n: string, _c: unknown, h: unknown) => void seen.set(n, h) } as unknown as McpServer;
    const s = withAgentReads(capture);
    const h = async () => ({ content: [{ type: 'text', text: '{}' }] });
    s.registerTool('list_reports', { inputSchema: {} } as never, h as never);
    s.registerTool('set_context', { inputSchema: {} } as never, h as never);
    s.registerTool('get_report', { inputSchema: {} } as never, h as never);
    assert.equal(seen.get('list_reports'), h);
    assert.equal(seen.get('set_context'), h);
    assert.notEqual(seen.get('get_report'), h);
  });

  test('세션을 모르는 호출(시험 하네스 · 문 밖)도 적는다 — 누구 칸은 비어 있다', async () => {
    await tools.get_report.handler({ id: reportId }, {});
    const got = rows();
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].agent_id, got[0].login_kind, got[0].family_id, got[0].ip], [null, null, null, null]);
  });
});

describe('④ 기록이 실패해도', () => {
  beforeEach(clear);

  test('⭐ 응답은 그대로 + error 줄 한 번(auth.agent_read_failed) · 다음 호출은 다시 적어 본다', async () => {
    const lines: string[] = [];
    const restore = setLogSinksForTest({ out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) });
    sqlite.exec('ALTER TABLE agent_reads RENAME TO agent_reads_away');
    let r: Res | undefined;
    try {
      r = await callAs(SID, 'get_report', { id: reportId });
    } finally {
      sqlite.exec('ALTER TABLE agent_reads_away RENAME TO agent_reads');
      restore();
    }
    assert.ok(r);
    assert.notEqual(r.isError, true, JSON.stringify(r));
    assert.doesNotThrow(() => JSON.parse(r.content[0].text ?? ''), '첫 덩어리는 JSON 그대로');
    assert.equal(lines.filter((l) => l.includes('code=auth.agent_read_failed') && l.includes('get_report')).length, 1, lines.join('\n'));
    await callAs(SID, 'get_report', { id: reportId });
    assert.equal(rows().length, 1, '실패한 기록은 기억하지 않는다 — 다음 호출이 적는다');
  });
});

describe('⑤ 트리거 · 정리', () => {
  beforeEach(clear);
  const insertAt = (at: string) =>
    sqlite.prepare("INSERT INTO agent_reads (at, what, target) VALUES (?, 'get_report', 'id=1')").run(at).lastInsertRowid;
  const daysAgo = (d: number) => new Date(Date.now() - d * DAY).toISOString();

  test('⭐ 고칠 수 없다 · 30일 안 된 줄은 지울 수 없다 · 30일 지난 줄은 지울 수 있다', () => {
    const fresh = insertAt(daysAgo(29));
    const old = insertAt(daysAgo(31));
    assert.throws(() => sqlite.prepare("UPDATE agent_reads SET target = 'x' WHERE id = ?").run(fresh), /agent_read_immutable/);
    assert.throws(() => sqlite.prepare("UPDATE agent_reads SET target = 'x' WHERE id = ?").run(old), /agent_read_immutable/);
    assert.throws(() => sqlite.prepare('DELETE FROM agent_reads WHERE id = ?').run(fresh), /agent_read_recent_delete_forbidden/);
    assert.throws(() => sqlite.prepare('DELETE FROM agent_reads').run(), /agent_read_recent_delete_forbidden/, '전부 지우기도 거부 — 한 줄이라도 30일 안이면');
    assert.equal(sqlite.prepare('DELETE FROM agent_reads WHERE id = ?').run(old).changes, 1);
    assert.equal(rows().length, 1);
  });

  test('⭐ 정리 = 읽은 지 30일 지난 줄만 · 로그 한 줄에 수 · 두 번째는 0', () => {
    for (const d of [45, 31, 31]) insertAt(daysAgo(d));
    for (const d of [29, 1, 0]) insertAt(daysAgo(d));
    const lines: string[] = [];
    const restore = setLogSinksForTest({ out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) });
    try {
      assert.equal(pruneEndedAuth(new Date()).reads, 3);
      assert.equal(rows().length, 3);
      assert.equal(lines.filter((l) => /에이전트 열람 3\(30일 지난 것\)/.test(l)).length, 1, lines.join('\n'));
      assert.equal(pruneEndedAuth(new Date()).reads, 0);
    } finally {
      restore();
    }
  });

  test('⭐ 가짜 시계(먼 뒷날)로 불러도 던지지 않는다 — DB 시계로 한 번 더 걸러 30일 안 된 줄은 남는다', () => {
    insertAt(daysAgo(5));
    insertAt(daysAgo(40));
    const r = pruneEndedAuth(new Date(Date.now() + 400 * DAY));
    assert.equal(r.reads, 1);
    assert.equal(rows().length, 1);
  });
});

describe('⑥ 1회용 받기', () => {
  beforeEach(clear);
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const tokenOf = (url: string) => url.split('/').pop() as string;

  test('⭐ 첫 시도에 한 줄 — 누구 = 주소를 받은 에이전트 · 받는 주소 · 무엇 = 파일 id 와 판 · 쓴 주소 다시 = 안 적음', async () => {
    const buf = Buffer.from('agent reads download body');
    const up = await call('request_file_upload', { workspace: WS, name: 'ar.bin', scope: 'workspace', from_agent_id: A, size: buf.length, sha256: sha(buf) });
    assert.ok(up.upload_url, JSON.stringify(up));
    const put = await app.inject({ method: 'PUT', url: `/files/upload/${tokenOf(up.upload_url)}`, headers: { 'content-type': 'application/octet-stream' }, payload: buf });
    assert.equal(put.statusCode, 200, put.body);
    const d = await call('request_file_download', { workspace: WS, file_id: up.file_id, from_agent_id: A });
    assert.ok(d.download_url, JSON.stringify(d));
    const token = tokenOf(d.download_url);
    const got = await app.inject({ method: 'GET', url: `/files/download/${token}`, remoteAddress: '192.168.0.44' });
    assert.equal(got.statusCode, 200, got.body);
    assert.equal(got.body, buf.toString());
    const again = await app.inject({ method: 'GET', url: `/files/download/${token}`, remoteAddress: '192.168.0.44' });
    assert.equal(again.statusCode, 410);
    const r = rows();
    assert.equal(r.length, 1, JSON.stringify(r));
    assert.deepEqual(
      [r[0].what, r[0].target, r[0].agent_id, r[0].ip, r[0].login_kind],
      ['download', `file=${up.file_id} v1`, A, '192.168.0.44', null],
    );
  });
});
