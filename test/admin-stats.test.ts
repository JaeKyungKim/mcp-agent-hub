// 관리 탭 2단계 — 이용 통계(usage_daily) · 오류 · 경고(log_issues_5m) (2026-11-21 · 기획 #2411 04 · 06 · 08 · D3 · drizzle/0047 ·
// src/admin/stats.ts · stats-view.ts · 문서 docs/claude/admin.md "2단계").
// 지키는 것:
//   ① 세기 = 메모리(요청마다 DB 쓰기 0) · 툴 × 에이전트(호출자 → 세션 신원) · 세션 주소 · REST 키 · 주소 · 날짜 · 키 상한 · 글자 상한
//   ② 쓰기 = 창마다 한 번 · 더하기(upsert) · 두 표 한 트랜잭션 · 실패해도 던지지 않고 다음 창에(보관이 지난 날은 버림 · 오류 줄 상한) ·
//      오류 · 경고 = `[Log] Issues(5m)` 와 같은 꺼냄(같은 수) · 묶음(주소 · 경로)은 DB 에 없다
//   ③ 정리 = 90일 · 30일 지난 것만 · 하루 한 번
//   ④ 배선 = Calls(5m) · Reqs(5m) · Clients(5m) 와 같은 자리(소스 대조 + 진짜 REST 요청) · 요약 창 · 끝날 때 · 정리 시작
//   ⑤ REST = 접근 표(관리 · 세션) · days · 꼴(날 채움 · 위 열 · 주소 끝자리만) · 판정 · 싼 변경 토큰(쓰기 · 날짜가 바뀌면 200) · 값 0 · 쓰기 0
import './setup-testdb';

import { test, describe, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-stats-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import {
  ISSUE_PENDING_MAX,
  ISSUE_RETENTION_DAYS,
  STATS_NAME_MAX,
  USAGE_MAX_KEYS_PER_DAY,
  USAGE_RETENTION_DAYS,
  flushStats,
  noteIssueWindow,
  noteRestClient,
  noteRestRequest,
  noteToolCall,
  pendingStatsForTest,
  pruneStats,
  resetStatsForTest,
} from '../src/admin/stats';
import { ISSUE_DAYS, STATS_TOP, USAGE_DAYS, dayList, ipTail, isLoopback, issueTone, statsDays } from '../src/admin/stats-view';
import { OVERFLOW_KEY } from '../src/api/req-log';
import { event, formatIssueSummary, log, resetLogWindowForTest, setLogSinksForTest, takeIssueCounts } from '../src/util/log';
import { EV } from '../src/util/log-events';
import { localDate } from '../src/util/local-time';
import { DAY_MS } from '../src/util/time-units';
import { usageAgentOf } from '../src/auth/principal';
import { pinSessionAgent, forgetSession } from '../src/mcp/session-identity';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { REST_ACCESS } from '../src/auth/access';
import { WATCHED_TABLES } from '../src/api/change-token';

const ROOT = path.join(__dirname, '..');
const src = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

let app: FastifyInstance;
let gated: FastifyInstance;
let cookie = '';

const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
const rows = <T>(sql: string, ...a: unknown[]) => sqlite.prepare(sql).all(...a) as T[];
const clearTables = () => {
  run('DELETE FROM usage_daily');
  run('DELETE FROM log_issues_5m');
};
const TODAY = () => localDate(new Date());
/** 오늘 정오(허브 현지) − n 날 */
const daysAgo = (n: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12);
};

/** 로그 줄을 잡는다 — 돌려준 함수로 되돌린다 */
function capture(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  return { lines, restore };
}

before(async () => {
  app = await buildApiApp();
  await app.ready();
  gated = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await gated.ready();
  const id = newUserId();
  createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  cookie = `${SESSION_COOKIE}=${createSession(id, '192.0.2.110', 'ua').token}`;
  run("INSERT INTO workspaces (id, name) VALUES ('st-ws', 'st')");
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('st-p', 'st-ws', 'p')");
  run("INSERT INTO agents (id, project_id, workspace_id) VALUES ('st-ws-p-a', 'st-p', 'st-ws')");
  run("INSERT INTO agents (id, project_id, workspace_id) VALUES ('st-ws-p-b', 'st-p', 'st-ws')");
  run("INSERT INTO agents (id, project_id, workspace_id, parent_agent_id) VALUES ('st-ws-p-a-reviewer', 'st-p', 'st-ws', 'st-ws-p-a')");
});
after(async () => {
  try {
    await app?.close();
    await gated?.close();
    sqlite.close();
  } catch {
    /* 끝 */
  }
});
beforeEach(() => {
  resetStatsForTest();
  resetLogWindowForTest();
  clearTables();
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers, remoteAddress: '127.0.0.1' });

// ── ① 세기 ───────────────────────────────────────────────────────────────────
describe('① 세기 — 메모리', () => {
  test('툴 호출 = 툴 × 에이전트 + 세션 주소(mcp) · 같은 키는 더한다 · 에이전트 모름 = 빈 칸 · DB 쓰기 0', () => {
    const changes = () => (sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    const before = changes();
    noteToolCall('get_report', 'a1', '192.0.2.7');
    noteToolCall('get_report', 'a1', '192.0.2.7');
    noteToolCall('get_report', undefined, '192.0.2.7');
    noteToolCall('list_agents', 'a2', undefined);
    assert.equal(changes(), before, '세기가 DB 에 썼다(요청마다 쓰지 않는다)');
    const p = pendingStatsForTest().usage;
    const day = TODAY();
    const find = (kind: string, name: string, sub: string) => p.find((r) => r.kind === kind && r.name === name && r.sub === sub)?.n;
    assert.equal(find('tool', 'get_report', 'a1'), 2);
    assert.equal(find('tool', 'get_report', ''), 1, '에이전트를 모르면 빈 칸');
    assert.equal(find('tool', 'list_agents', 'a2'), 1);
    assert.equal(find('ip', '192.0.2.7', 'mcp'), 3);
    assert.equal(find('ip', '?', 'mcp'), 1, '주소를 모르면 ?');
    assert.ok(p.every((r) => r.day === day));
  });

  test('REST = 경로 키(rest) · 주소(ip · rest) — MCP 와 같은 주소 줄이라도 갈래가 다르다', () => {
    noteRestRequest('GET /reports/:id');
    noteRestRequest('GET /reports/:id');
    noteRestClient('192.0.2.7');
    noteToolCall('get_report', 'a1', '192.0.2.7');
    const p = pendingStatsForTest().usage;
    assert.equal(p.find((r) => r.kind === 'rest' && r.name === 'GET /reports/:id')?.n, 2);
    assert.equal(p.find((r) => r.kind === 'ip' && r.name === '192.0.2.7' && r.sub === 'rest')?.n, 1);
    assert.equal(p.find((r) => r.kind === 'ip' && r.name === '192.0.2.7' && r.sub === 'mcp')?.n, 1);
  });

  test('날짜 = 사건마다 허브 현지 날짜(자정 앞뒤가 다른 줄)', () => {
    const d = new Date();
    const late = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 23, 59, 59);
    const early = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 1);
    noteToolCall('t', 'a', '192.0.2.1', late);
    noteToolCall('t', 'a', '192.0.2.1', early);
    const days = pendingStatsForTest().usage.filter((r) => r.kind === 'tool').map((r) => r.day).sort();
    assert.deepEqual(days, [localDate(late), localDate(early)]);
  });

  test('⭐ 키 상한 — (날 × 종류)마다 · 넘친 새 키는 상한 칸 하나 · 이미 본 키는 그대로 · 경고 한 줄', () => {
    const c = capture();
    try {
      for (let i = 0; i < USAGE_MAX_KEYS_PER_DAY; i++) noteToolCall(`tool_${i}`, '', '192.0.2.1');
      noteToolCall('tool_new_1', 'a', '192.0.2.1');
      noteToolCall('tool_new_2', 'b', '192.0.2.1');
      noteToolCall('tool_0', '', '192.0.2.1');
    } finally {
      c.restore();
    }
    const tools = pendingStatsForTest().usage.filter((r) => r.kind === 'tool');
    assert.equal(tools.find((r) => r.name === OVERFLOW_KEY)?.n, 2, '넘친 것 둘이 한 칸에');
    assert.equal(tools.find((r) => r.name === OVERFLOW_KEY)?.sub, '', '상한 칸엔 에이전트를 안 싣는다');
    assert.equal(tools.find((r) => r.name === 'tool_0')?.n, 2, '이미 본 키는 상한 뒤에도 제 줄');
    assert.ok(!tools.some((r) => r.name.startsWith('tool_new')));
    assert.equal(c.lines.filter((l) => l.includes('code=stats.capped')).length, 1, c.lines.join('\n'));
    // 주소는 상한 칸에도 갈래(mcp · rest)를 남긴다 · 다른 종류의 상한과 따로 센다
    assert.equal(pendingStatsForTest().usage.find((r) => r.kind === 'ip' && r.name === '192.0.2.1')?.n, USAGE_MAX_KEYS_PER_DAY + 3);
  });

  test('⭐ 상한은 하루 단위 — 쓰기(창)가 지나도 그날 본 키를 기억한다 · 다음 날은 새로', () => {
    for (let i = 0; i < USAGE_MAX_KEYS_PER_DAY; i++) noteRestRequest(`GET /r${i}`);
    flushStats();
    noteRestRequest('GET /after-flush');
    const p = pendingStatsForTest().usage;
    assert.equal(p.find((r) => r.kind === 'rest')?.name, OVERFLOW_KEY, '쓰기 뒤에 상한이 풀렸다');
    noteRestRequest('GET /tomorrow', new Date(Date.now() + DAY_MS));
    assert.ok(pendingStatsForTest().usage.some((r) => r.name === 'GET /tomorrow'), '다음 날까지 상한이 이어졌다');
  });

  test('글자 상한 — 이름 · 갈래는 STATS_NAME_MAX 자까지', () => {
    noteToolCall('x'.repeat(STATS_NAME_MAX + 50), 'y'.repeat(STATS_NAME_MAX + 50), '192.0.2.1');
    const r = pendingStatsForTest().usage.find((x) => x.kind === 'tool')!;
    assert.equal(r.name.length, STATS_NAME_MAX);
    assert.equal(r.sub.length, STATS_NAME_MAX);
  });
});

// ── ② 쓰기 ───────────────────────────────────────────────────────────────────
describe('② 쓰기 — 창마다 한 번', () => {
  test('⭐ 쓰기 = 더하기(같은 날 · 같은 키는 n 이 는다) · 쓴 뒤 메모리는 빈다', () => {
    noteToolCall('get_report', 'a1', '192.0.2.7');
    noteRestRequest('GET /agents');
    assert.deepEqual(flushStats(), { usage: 3, issues: 0 });
    assert.deepEqual(pendingStatsForTest().usage, []);
    noteToolCall('get_report', 'a1', '192.0.2.7');
    flushStats();
    const r = rows<{ kind: string; name: string; sub: string; n: number }>('SELECT kind, name, sub, n FROM usage_daily ORDER BY kind, name, sub');
    assert.deepEqual(r, [
      { kind: 'ip', name: '192.0.2.7', sub: 'mcp', n: 2 },
      { kind: 'rest', name: 'GET /agents', sub: '', n: 1 },
      { kind: 'tool', name: 'get_report', sub: 'a1', n: 2 },
    ]);
    assert.deepEqual(flushStats(), { usage: 0, issues: 0 }, '빈 창은 아무것도 안 쓴다');
  });

  test('⭐ 오류 · 경고 = `[Log] Issues(5m)` 와 같은 꺼냄 — 같은 키 · 수준 · 수 · 묶음(주소 · 경로)은 DB 에 없다', () => {
    const c = capture();
    try {
      for (let i = 0; i < 3; i++) log(EV.rest.clientError, { method: 'GET', route: '/x', status: 404 }, { group: 'GET /x 404 from 192.0.2.99' });
      log(EV.stats.flushFailed, { usage: 1, issues: 0, message: 'boom' }, { group: '192.0.2.99' });
      log(EV.log.issues, { line: '정보 줄은 안 센다' });
    } finally {
      c.restore();
    }
    const counts = takeIssueCounts();
    const line = formatIssueSummary(counts)!;
    assert.match(line, /error 1 — stats\.flush_failed 1/);
    assert.match(line, /warn 3 — rest\.client_error 3/);
    const end = new Date('2026-11-21T03:05:00.000Z');
    noteIssueWindow(counts, end);
    assert.deepEqual(flushStats(), { usage: 0, issues: 2 });
    const r = rows<{ at: string; day: string; level: string; key: string; n: number }>('SELECT at, day, level, key, n FROM log_issues_5m ORDER BY key');
    assert.deepEqual(r, [
      { at: end.toISOString(), day: localDate(end), level: 'warn', key: 'rest.client_error', n: 3 },
      { at: end.toISOString(), day: localDate(end), level: 'error', key: 'stats.flush_failed', n: 1 },
    ]);
    const dump = JSON.stringify(rows('SELECT * FROM log_issues_5m'));
    assert.ok(!dump.includes('192.0.2.99') && !dump.includes('/x'), `묶음이 DB 에 실렸다: ${dump}`);
  });

  test('takeIssueSummary 의 줄 = formatIssueSummary(takeIssueCounts()) — 옛 줄과 바이트까지 같다', () => {
    const c = capture();
    const d = event<void>('t.warn', 'warn', 'T', () => 'w', 1);
    try {
      log(d, undefined, { group: 'g1' });
      log(d, undefined, { group: 'g1' });
      log(d, undefined, { group: 'g2' });
    } finally {
      c.restore();
    }
    assert.equal(formatIssueSummary(takeIssueCounts()), 'warn 3 — t.warn 3(안 찍음 1 · g1 ×2 · g2 ×1)');
    assert.equal(formatIssueSummary([]), null);
  });

  test('⭐ 쓰기 실패 — 던지지 않는다 · error 한 줄 · 수를 다시 모아 다음 창에(새 수와 더해) · 두 표가 같이 실패(한 트랜잭션)', () => {
    noteToolCall('get_report', 'a1', '192.0.2.7');
    noteIssueWindow([{ key: 'k.one', level: 'warn', n: 4, suppressed: 0, top: [] }], new Date('2026-11-21T03:10:00.000Z'));
    run("CREATE TRIGGER st_fail BEFORE INSERT ON usage_daily BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    const c = capture();
    let res;
    try {
      res = flushStats();
    } finally {
      c.restore();
      run('DROP TRIGGER st_fail');
    }
    assert.deepEqual(res, { usage: 0, issues: 0 });
    assert.equal(c.lines.filter((l) => l.includes('code=stats.flush_failed')).length, 1, c.lines.join('\n'));
    assert.match(c.lines.find((l) => l.includes('stats.flush_failed'))!, /disk full/);
    assert.equal(rows('SELECT * FROM log_issues_5m').length, 0, '이용 쓰기가 실패했는데 오류 · 경고만 썼다(한 트랜잭션이 아니다)');
    noteToolCall('get_report', 'a1', '192.0.2.7');
    assert.deepEqual(flushStats(), { usage: 2, issues: 1 });
    assert.equal(rows<{ n: number }>("SELECT n FROM usage_daily WHERE kind = 'tool'")[0].n, 2, '실패한 창의 수를 잃었다');
    assert.equal(rows<{ n: number }>('SELECT n FROM log_issues_5m')[0].n, 4);
  });

  test('쓰기 실패 뒤 다시 모을 때 — 보관(90일)이 지난 날은 버린다', () => {
    noteToolCall('old', 'a', '192.0.2.1', daysAgo(USAGE_RETENTION_DAYS + 2));
    noteToolCall('new', 'a', '192.0.2.1');
    run("CREATE TRIGGER st_fail BEFORE INSERT ON usage_daily BEGIN SELECT RAISE(ABORT, 'x'); END");
    const c = capture();
    try {
      flushStats();
    } finally {
      c.restore();
      run('DROP TRIGGER st_fail');
    }
    const names = pendingStatsForTest().usage.filter((r) => r.kind === 'tool').map((r) => r.name);
    assert.deepEqual(names, ['new']);
  });

  test('⭐ 못 쓴 오류 · 경고 줄 상한 — 오래된 창부터 버린다(표가 없는 배포 창이 길어져도)', () => {
    const t0 = Date.parse('2026-11-01T00:00:00.000Z');
    for (let i = 0; i < ISSUE_PENDING_MAX + 10; i++) noteIssueWindow([{ key: 'k', level: 'warn', n: 1, suppressed: 0, top: [] }], new Date(t0 + i * 300_000));
    const p = pendingStatsForTest().issues;
    assert.equal(p.length, ISSUE_PENDING_MAX);
    assert.equal(p[0].at, new Date(t0 + 10 * 300_000).toISOString(), '가장 오래된 창이 남았다');
  });

  test('immediate 트랜잭션 — 쓰기 · 정리 둘 다(소스)', () => {
    const s = src('src/admin/stats.ts');
    assert.equal((s.match(/db\.transaction\(/g) ?? []).length, 2);
    assert.equal((s.match(/\{ behavior: 'immediate' \}/g) ?? []).length, 2);
  });
});

// ── ③ 정리 ───────────────────────────────────────────────────────────────────
describe('③ 정리 — 90일 · 30일', () => {
  test('⭐ 이용 = 오늘 − 90일 앞의 날만 지운다 · 오류 · 경고 = 지금 − 30일 앞의 창만 · 지운 것이 있으면 한 줄', () => {
    // 날 수는 D3 글자 그대로(상수를 쓰면 상수가 바뀌어도 이 시험이 따라가 공허해진다 — 11-21 돌연변이 S19)
    const now = new Date();
    const cut = localDate(now.getTime() - 90 * DAY_MS);
    const before = localDate(new Date(Date.parse(`${cut}T12:00:00`) - DAY_MS));
    for (const day of [before, cut, TODAY()]) run("INSERT INTO usage_daily (day, kind, name, sub, n) VALUES (?, 'tool', 't', '', 1)", day);
    const atCut = now.getTime() - 30 * DAY_MS;
    run("INSERT INTO log_issues_5m (at, day, level, key, n) VALUES (?, 'd', 'warn', 'old', 1)", new Date(atCut - 1000).toISOString());
    run("INSERT INTO log_issues_5m (at, day, level, key, n) VALUES (?, 'd', 'warn', 'kept', 1)", new Date(atCut + 60_000).toISOString());
    const c = capture();
    let r;
    try {
      r = pruneStats(now);
    } finally {
      c.restore();
    }
    assert.equal(r.usage, 1);
    assert.equal(r.issues, 1);
    assert.equal(r.dayCut, cut);
    assert.deepEqual(rows<{ day: string }>('SELECT day FROM usage_daily ORDER BY day').map((x) => x.day), [cut, TODAY()]);
    assert.deepEqual(rows<{ key: string }>('SELECT key FROM log_issues_5m').map((x) => x.key), ['kept']);
    assert.equal(c.lines.filter((l) => l.includes('관리 탭 집계 정리')).length, 1);
    const c2 = capture();
    try {
      assert.deepEqual([pruneStats(now).usage, pruneStats(now).issues], [0, 0]);
    } finally {
      c2.restore();
    }
    assert.equal(c2.lines.length, 0, '지운 것이 없는데 줄을 찍었다');
  });

  test('보관 = D3(이용 90일 · 오류 · 경고 30일)', () => {
    assert.equal(USAGE_RETENTION_DAYS, 90);
    assert.equal(ISSUE_RETENTION_DAYS, 30);
  });
});

// ── ④ 배선 ───────────────────────────────────────────────────────────────────
describe('④ 배선 — 5분 요약과 같은 자리', () => {
  const idx = src('src/index.ts');
  test('⭐ MCP — Calls(5m) 의 callCounts 바로 다음 줄에서 툴 × 에이전트(usageAgentOf) × 세션 주소를 센다', () => {
    assert.match(
      idx,
      /if \(peek\.tool\) callCounts\[peek\.tool\] = \(callCounts\[peek\.tool\] \?\? 0\) \+ 1;\n(?:\s*\/\/[^\n]*\n)*\s*if \(peek\.tool\) noteToolCall\(peek\.tool, usageAgentOf\(sessionId, msg\), meta\.clientIp\);/,
    );
  });
  test('⭐ 요약 타이머 — Issues(5m) 줄과 같은 꺼냄을 표에 · 쓰기는 세션 0 의 early return 앞', () => {
    const at = idx.indexOf("setInterval(guardJob('mcp-summary'");
    const body = idx.slice(at, idx.indexOf('}, EV.job.failed), SUMMARY_INTERVAL_MS);', at));
    const take = body.indexOf('const issueCounts = takeIssueCounts();');
    const line = body.indexOf('formatIssueSummary(issueCounts)');
    const note = body.indexOf('noteIssueWindow(issueCounts);');
    const flush = body.indexOf('flushStats();');
    const early = body.indexOf('if (sessions === 0) return;');
    assert.ok(take >= 0 && line > take && note > take && flush > note && early > flush, `차례: ${[take, line, note, flush, early]}`);
    assert.ok(!/takeIssueSummary\(\)/.test(body), '줄과 표가 따로 꺼낸다(두 번 꺼내면 둘째가 빈다)');
  });
  test('끝날 때 — 지금 창 + 남은 이용을 DB 를 닫기 전에 · 기동 때 정리 시작', () => {
    const at = idx.indexOf('async function shutdown(');
    const body = idx.slice(at, idx.indexOf("sqlite.pragma('wal_checkpoint(TRUNCATE)');", at));
    assert.match(body, /noteIssueWindow\(takeIssueCounts\(\)\);\n\s*flushStats\(\);/);
    assert.match(idx, /\n\s*startStatsRetention\(\);/);
  });
  test('⭐ REST — Reqs(5m) 의 countRequest 옆 · Clients(5m) 의 countClient 가 돌려준 주소로', () => {
    const api = src('src/api/index.ts');
    assert.match(api, /countRequest\(req\.method, req\.routeOptions\.url\);\n\s*noteRestRequest\(requestKey\(req\.method, req\.routeOptions\.url\)\);/);
    assert.match(api, /const ip = countClient\([\s\S]{0,200}?\);\n\s*noteRestClient\(ip\);/);
  });
  test('⭐ 진짜 REST 요청 — 경로 패턴 키 · 소켓 주소로 센다(DB 에는 아직 0)', async () => {
    await app.inject({ method: 'GET', url: '/workspaces', remoteAddress: '192.0.2.44' });
    await app.inject({ method: 'GET', url: '/agents/zz-none/inbox', remoteAddress: '192.0.2.44' });
    const p = pendingStatsForTest().usage;
    assert.equal(p.find((r) => r.kind === 'rest' && r.name === 'GET /workspaces')?.n, 1);
    assert.equal(p.find((r) => r.kind === 'rest' && r.name === 'GET /agents/:id/inbox')?.n, 1, '원시 주소가 아니라 패턴');
    assert.equal(p.find((r) => r.kind === 'ip' && r.name === '192.0.2.44' && r.sub === 'rest')?.n, 2);
    assert.equal(rows('SELECT * FROM usage_daily').length, 0);
  });
  test('⭐ 에이전트 = 호출자 칸(세션 신원이거나 그 파생) → 아니면 세션 첫 신원 → 모름', () => {
    const call = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    assert.equal(usageAgentOf(undefined, call('send_message', { from_agent_id: 'st-ws-p-a' })), 'st-ws-p-a', '세션 신원 없음 = 호출자 칸');
    assert.equal(usageAgentOf(undefined, call('get_report', { id: 1 })), undefined, '둘 다 없으면 모름');
    pinSessionAgent('st-s1', call('send_message', { from_agent_id: 'st-ws-p-a' }));
    try {
      assert.equal(usageAgentOf('st-s1', call('get_report', { id: 1 })), 'st-ws-p-a', '호출자 칸이 없는 툴 = 세션 첫 신원');
      assert.equal(usageAgentOf('st-s1', call('send_message', { from_agent_id: 'st-ws-p-b' })), 'st-ws-p-a', '남의 ID(거절될 호출) = 세션 신원으로');
      assert.equal(usageAgentOf('st-s1', call('send_message', { from_agent_id: 'st-ws-p-a-reviewer' })), 'st-ws-p-a-reviewer', '파생 역할은 제 ID');
    } finally {
      forgetSession('st-s1');
    }
  });
  test('두 표는 감시 표(변경 이벤트 · 토큰) — WATCHED_TABLES · 0047 트리거와 짝', () => {
    for (const t of ['usage_daily', 'log_issues_5m']) {
      assert.ok((WATCHED_TABLES as readonly string[]).includes(t), t);
      const trig = rows<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?", t).map((x) => x.name).sort();
      assert.deepEqual(trig, [`write_gen_${t}_ad`, `write_gen_${t}_ai`, `write_gen_${t}_au`]);
    }
  });
});

// ── ⑤ REST ───────────────────────────────────────────────────────────────────
describe('⑤ REST — GET /admin/usage · /admin/issues', () => {
  const URLS = ['/admin/usage', '/admin/issues'];

  test('⭐ 접근 표 = 관리 · 로그인 세션 · 세션 없으면 401', async () => {
    for (const u of URLS) {
      const row = REST_ACCESS[`GET ${u}`];
      assert.ok(row, `${u} 접근 표 줄`);
      assert.deepEqual([row.grade, [...row.today]], ['admin', ['session']], u);
      assert.equal((await gated.inject({ method: 'GET', url: u, remoteAddress: '192.0.2.110' })).statusCode, 401, `${u} 세션 없이 열린다`);
      assert.equal((await gated.inject({ method: 'GET', url: u, remoteAddress: '192.0.2.110', headers: { cookie } })).statusCode, 200, u);
    }
  });

  test('days — 기본 7 · 고른 값만 · 그 밖 400', async () => {
    assert.deepEqual([statsDays(undefined, USAGE_DAYS), statsDays('', USAGE_DAYS), statsDays('30', USAGE_DAYS), statsDays('90', USAGE_DAYS)], [7, 7, 30, 90]);
    assert.deepEqual([statsDays('90', ISSUE_DAYS), statsDays('2', USAGE_DAYS), statsDays('7.0', USAGE_DAYS), statsDays('-7', USAGE_DAYS)], [null, null, null, null]);
    for (const u of ['/admin/usage?days=2', '/admin/usage?days=abc', '/admin/issues?days=90']) {
      const r = await get(u);
      assert.equal(r.statusCode, 400, u);
      assert.equal(r.json().error, 'invalid_days');
    }
    assert.equal((await get('/admin/usage')).json().days, 7);
    assert.equal((await get('/admin/usage?days=90')).json().days, 90);
  });

  test('dayList — 오늘까지 n 날 · 옛 날부터 · 달 · 해를 넘는다', () => {
    assert.deepEqual(dayList('2026-03-02', 3), ['2026-02-28', '2026-03-01', '2026-03-02']);
    assert.deepEqual(dayList('2027-01-01', 2), ['2026-12-31', '2027-01-01']);
    assert.deepEqual(dayList('2026-11-21', 1), ['2026-11-21']);
  });

  test('ipTail · 루프백 — 끝자리만', () => {
    assert.deepEqual(
      ['192.168.0.115', '::ffff:10.0.0.7', '::1', 'fe80::1a2b', '127.0.0.1', OVERFLOW_KEY, 'weird host'].map(ipTail),
      ['*.115', '*.7', '*:1', '*:1a2b', '*.1', OVERFLOW_KEY, '?'],
    );
    assert.deepEqual(['127.0.0.1', '::1', '::ffff:127.0.0.1', '192.168.0.1'].map(isLoopback), [true, true, true, false]);
  });

  test('⭐ 이용 — 날 채움 · 오늘 = 마지막 날 · 툴 · 에이전트 · 경로 · 주소 위 열(많은 것부터) · 나머지 수 · 주소는 끝자리만', async () => {
    for (let i = 0; i < STATS_TOP + 3; i++) for (let k = 0; k <= i; k++) noteToolCall(`tool_${String(i).padStart(2, '0')}`, k % 2 ? 'agent-b' : undefined, '192.0.2.77');
    noteRestRequest('GET /workspaces');
    noteRestRequest('GET /workspaces');
    noteRestClient('127.0.0.1');
    noteToolCall('get_report', 'agent-c', '192.0.2.77', daysAgo(2));
    noteToolCall('get_report', 'agent-c', '192.0.2.77', daysAgo(10)); // 7일 밖
    flushStats();
    const v = (await get('/admin/usage')).json();
    assert.equal(v.date, TODAY());
    assert.equal(v.series.length, 7);
    assert.equal(v.series[6].date, TODAY());
    assert.equal(v.since, v.series[0].date);
    assert.equal(v.series[4].mcp, 1, '2일 전');
    assert.equal(v.series[5].mcp, 0, '빈 날은 0 으로 채운다');
    const toolsToday = ((STATS_TOP + 3) * (STATS_TOP + 4)) / 2;
    assert.deepEqual(v.today, { mcp: toolsToday, rest: 2 });
    assert.equal(v.tools.length, STATS_TOP);
    assert.equal(v.tools[0].name, `tool_${STATS_TOP + 2}`, '많은 것부터');
    assert.equal(v.more.tools, 4, '툴 14개 중 위 10 · 나머지 4(get_report 포함)');
    assert.deepEqual(v.agents.map((a: { agent: string | null }) => a.agent).sort(), ['agent-b', 'agent-c', null].sort(), '모름 = null');
    assert.deepEqual(v.routes, [{ name: 'GET /workspaces', n: 2 }]);
    assert.deepEqual(v.clients, [
      { tail: '*.77', loopback: false, mcp: toolsToday + 1, rest: 0 },
      { tail: '*.1', loopback: true, mcp: 0, rest: 1 },
    ]);
    assert.equal(v.top, STATS_TOP);
    assert.equal(v.retentionDays, 90);
    const body = (await get('/admin/usage?days=30')).body;
    assert.ok(!body.includes('192.0.2.77') && !body.includes('127.0.0.1'), '전체 주소가 응답에 실렸다');
    assert.equal(JSON.parse(body).series.find((d: { date: string }) => d.date === localDate(daysAgo(10))).mcp, 1, '30일엔 10일 전도');
  });

  test('⭐ 오류 · 경고 — 날마다 수준별 · 오늘 판정(오류 이상 = bad · 경고만 = warn · 0 = ok) · 많은 키부터 · 마지막 창', async () => {
    assert.deepEqual([issueTone({ warn: 0, error: 0, critical: 0 }), issueTone({ warn: 5, error: 0, critical: 0 }), issueTone({ warn: 0, error: 0, critical: 1 })], ['ok', 'warn', 'bad']);
    assert.equal((await get('/admin/issues')).json().today.tone, 'ok');
    const w1 = new Date(daysAgo(0).getTime() - 3600_000);
    const w2 = new Date(daysAgo(0).getTime() - 600_000);
    noteIssueWindow([{ key: 'rest.client_error', level: 'warn', n: 3, suppressed: 0, top: [] }], w1);
    noteIssueWindow(
      [
        { key: 'rest.client_error', level: 'warn', n: 2, suppressed: 0, top: [] },
        { key: 'job.failed', level: 'error', n: 1, suppressed: 0, top: [] },
      ],
      w2,
    );
    noteIssueWindow([{ key: 'proc.uncaught', level: 'critical', n: 1, suppressed: 0, top: [] }], daysAgo(3));
    flushStats();
    const v = (await get('/admin/issues')).json();
    assert.deepEqual(v.today, { warn: 5, error: 1, critical: 0, tone: 'bad' });
    assert.equal(v.series.length, 7);
    assert.deepEqual(v.series[3], { date: localDate(daysAgo(3)), warn: 0, error: 0, critical: 1 });
    assert.deepEqual(v.keys[0], { key: 'rest.client_error', level: 'warn', n: 5, lastAt: w2.toISOString() });
    assert.equal(v.keys.length, 3);
    assert.equal(v.more, 0);
    assert.equal(v.retentionDays, 30);
    assert.equal((await get('/admin/issues?days=1')).json().series.length, 1);
  });

  test('⭐ 싼 변경 토큰 — 같으면 304 · 쓰기(창) 뒤 200 · 날이 바뀌면 같은 DB 로도 200', async () => {
    noteRestRequest('GET /x');
    flushStats();
    for (const u of URLS) {
      const r1 = await get(u);
      const tag = String(r1.headers.etag);
      assert.equal((await get(u, { 'if-none-match': tag })).statusCode, 304, `${u} 같은 DB · 같은 날`);
      if (u === '/admin/usage') noteRestRequest('GET /y');
      else noteIssueWindow([{ key: 'k', level: 'warn', n: 1, suppressed: 0, top: [] }], new Date());
      assert.equal((await get(u, { 'if-none-match': tag })).statusCode, 304, `${u} 아직 안 쓴 수는 응답을 안 바꾼다`);
      flushStats();
      assert.equal((await get(u, { 'if-none-match': tag })).statusCode, 200, `${u} 쓴 뒤에도 304`);
      const tag2 = String((await get(u)).headers.etag);
      mock.timers.enable({ apis: ['Date'], now: Date.now() + DAY_MS });
      try {
        assert.equal((await get(u, { 'if-none-match': tag2 })).statusCode, 200, `${u} 날이 바뀌었는데 304(오늘 칸이 낡는다)`);
      } finally {
        mock.timers.reset();
      }
    }
  });

  test('⭐ 값 0 · 쓰기 0 — 응답에 DB 자리 · 토큰 꼴 없음 · GET 이 이 연결로 바꾼 행 0', async () => {
    noteToolCall('get_report', 'a1', '192.0.2.7');
    flushStats();
    const changes = () => (sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    const before = changes();
    for (const u of [...URLS, '/admin/usage?days=90', '/admin/issues?days=30']) {
      const r = await get(u);
      assert.equal(r.statusCode, 200, u);
      const dbDir = path.dirname(process.env.DB_PATH!);
      for (const p of [dbDir, dbDir.split(path.sep).join('/'), ROOT]) assert.ok(!r.body.includes(p), `경로가 실렸다: ${u}`);
      assert.ok(!/hub\.db|\.pem|\.key\b|hubat_|hubdev_|__Host-|192\.0\.2\.7\b/.test(r.body), `${u}: ${r.body.match(/hub\.db|\.pem|\.key\b|hubat_|hubdev_|__Host-|192\.0\.2\.7\b/)?.[0]}`);
    }
    assert.equal(changes(), before);
  });
});
