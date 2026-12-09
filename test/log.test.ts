// 허브 로거(10-28 · 소유자 "로거가 없다면 이번에 적용 · 로그 없는 곳(에러 · 크리티컬 · 워닝) 보강 · 하드코딩 문구 개선").
// 규칙 = src/util/log.ts 머리 · 문구 = src/util/log-events.ts.
//
// §1 로거 — 수준 → 흐름 · code= · 빈 태그 · debug · 창마다 세기 · 안 찍음 · 스택 한 번 · 던지지 않음
// §2 주기 작업 감싸기 — 실패해도 다음 차례 · Promise 거절
// §3 사건 목록 — 키 모양 · 겹침 없음 · 수준 · src 에서 쓰이지 않는 사건 없음 · 옮긴 정보 줄 바이트 그대로(10-29 · 2차)
// §4 MCP — 툴 오류 봉투 · 툴 안의 예외(다시 던진다) · 성공은 줄 없음
// §5 REST — 던진 5xx(기본 응답 그대로) · 라우트가 돌려준 5xx · 4xx 는 세기만
// §6 게이트 — console.log · error · warn 직접 금지(10-29 부터 log 도) · 죽는 예외 처리기 · 주기 작업은 감싸거나 스스로 잡는다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { log, event, guardJob, setLogSinksForTest, takeIssueSummary, resetLogWindowForTest } from '../src/util/log';
import { EV } from '../src/util/log-events';
import { guardHandler, toolErrorCode } from '../src/tools/response-budget';
import { ok, err } from '../src/tools/_response';
import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';

const SRC = join(__dirname, '..', 'src');
const out: string[] = [];
const errs: string[] = [];
let restore: () => void;

before(() => {
  restore = setLogSinksForTest({ out: (l) => void out.push(l), err: (l) => void errs.push(l) });
});
after(() => {
  restore();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});
beforeEach(() => {
  out.length = 0;
  errs.length = 0;
  resetLogWindowForTest();
});

describe('§1 로거', () => {
  const info = event<{ n: number }>('t.info', 'info', 'T', (f) => `정보 ${f.n}`);
  const warn = event<{ n: number }>('t.warn', 'warn', 'T', (f) => `경고 ${f.n}`);
  const error = event<{ n: number }>('t.error', 'error', 'T', (f) => `에러 ${f.n}`);
  const crit = event('t.crit', 'critical', 'T', () => '치명');

  test('⭐ 수준 → 흐름: info · warn = out · error · critical = err · 경고 이상만 code= · 모양은 [태그] 본문', () => {
    log(info, { n: 1 });
    log(warn, { n: 2 });
    log(error, { n: 3 });
    log(crit, undefined);
    assert.deepEqual(out, ['[T] 정보 1', '[T] 경고 2 · code=t.warn']);
    assert.deepEqual(errs, ['[T] 에러 3 · code=t.error', '[T] 치명 · code=t.crit']);
  });

  test('빈 태그 = 형식 함수가 만든 줄 그대로(경고면 code= 만 붙는다)', () => {
    log(EV.rest.summary, { line: '[HTTP] Reqs(5m): total=3' });
    log(EV.tls.expiryWarning, { line: '[TLS] ⚠️ 만료 60일 안' });
    assert.deepEqual(out, ['[HTTP] Reqs(5m): total=3', '[TLS] ⚠️ 만료 60일 안 · code=tls.expiry_warning']);
  });

  test('debug 는 HUB_LOG_DEBUG=1 일 때만', () => {
    const dbg = event('t.dbg', 'debug', 'T', () => '디버그');
    const saved = process.env.HUB_LOG_DEBUG;
    delete process.env.HUB_LOG_DEBUG;
    log(dbg, undefined);
    assert.deepEqual(out, []);
    process.env.HUB_LOG_DEBUG = '1';
    log(dbg, undefined);
    if (saved === undefined) delete process.env.HUB_LOG_DEBUG;
    else process.env.HUB_LOG_DEBUG = saved;
    assert.deepEqual(out, ['[T] 디버그']);
  });

  test('⭐ 창마다 그룹당 perWindow 까지만 찍고 나머지는 센다 · 요약에 수 · 안 찍음 · 상위 그룹 · 다음 창은 비어 있다', () => {
    const many = event<{ i: number }>('t.many', 'warn', 'T', (f) => `많다 ${f.i}`, 2);
    for (let i = 0; i < 5; i++) log(many, { i }, { group: 'a' });
    log(many, { i: 9 }, { group: 'b' });
    log(error, { n: 1 });
    assert.deepEqual(out, ['[T] 많다 0 · code=t.many', '[T] 많다 1 · code=t.many', '[T] 많다 9 · code=t.many']);
    const s = takeIssueSummary();
    assert.equal(s, 'error 1 — t.error 1 | warn 6 — t.many 6(안 찍음 3 · a ×5 · b ×1)');
    assert.equal(takeIssueSummary(), null, '셈을 비운다');
  });

  test('perWindow 0 = 줄 없이 세기만 · info 만 있으면 요약 없음', () => {
    log(EV.rest.clientError, { method: 'GET', route: '/x', status: 404 }, { group: 'GET /x 404' });
    log(info, { n: 1 });
    assert.deepEqual(out, ['[T] 정보 1']);
    assert.equal(takeIssueSummary(), 'warn 1 — rest.client_error 1(안 찍음 1 · GET /x 404 ×1)');
    log(info, { n: 2 });
    assert.equal(takeIssueSummary(), null);
  });

  test('⭐ 에러 이상에 Error 를 주면 스택을 한 창에 한 번(같은 키 · 같은 메시지)', () => {
    const e = new Error('터짐');
    log(error, { n: 1 }, { err: e });
    log(error, { n: 2 }, { err: e });
    log(error, { n: 3 }, { err: new Error('다른 것') });
    assert.equal(errs.filter((l) => l.startsWith('Error: 터짐')).length, 1);
    assert.equal(errs.filter((l) => l.startsWith('Error: 다른 것')).length, 1);
    assert.equal(errs.filter((l) => l.startsWith('[T] 에러')).length, 3);
    log(warn, { n: 1 }, { err: e });
    assert.ok(!out.some((l) => l.startsWith('Error:')), '경고엔 스택을 안 붙인다');
  });

  test('⛔ 던지지 않는다 — 문구 함수가 터지면 console.error 한 줄', () => {
    const bad = event('t.bad', 'info', 'T', () => {
      throw new Error('문구 실패');
    });
    const orig = console.error;
    const fell: string[] = [];
    console.error = (m: unknown) => void fell.push(String(m));
    try {
      assert.doesNotThrow(() => log(bad, undefined));
    } finally {
      console.error = orig;
    }
    assert.deepEqual(fell, ['[Log] 로그를 못 찍었다: t.bad — 문구 실패']);
  });
});

describe('§2 주기 작업 감싸기', () => {
  test('⭐ 던져도 프로세스를 안 내리고 error 로 남긴다 · 다음 차례에 다시 돈다', () => {
    let n = 0;
    const tick = guardJob('t-job', () => {
      n++;
      if (n === 1) throw new Error('첫 번째 실패');
    }, EV.job.failed);
    assert.doesNotThrow(tick);
    assert.doesNotThrow(tick);
    assert.equal(n, 2);
    assert.equal(errs[0], '[Jobs] 주기 작업 t-job 실패 — 다음 차례에 다시 돈다: 첫 번째 실패 · code=job.failed');
    assert.ok(errs[1].startsWith('Error: 첫 번째 실패'));
  });

  test('Promise 거절도 남긴다', async () => {
    const tick = guardJob('t-async', () => Promise.reject(new Error('비동기 실패')), EV.job.failed);
    tick();
    await new Promise((r) => setImmediate(r));
    assert.match(errs[0], /^\[Jobs\] 주기 작업 t-async 실패 — 다음 차례에 다시 돈다: 비동기 실패 · code=job\.failed$/);
  });
});

describe('§3 사건 목록', () => {
  const all = Object.values(EV).flatMap((ns) => Object.values(ns)) as { key: string; level: string; tag: string }[];

  test('키 모양 · 겹침 없음 · 수준은 다섯 중 하나', () => {
    const keys = all.map((d) => d.key);
    assert.ok(keys.length >= 60, `사건 ${keys.length}개 — 목록을 빈손으로 읽었나`);
    assert.equal(new Set(keys).size, keys.length, '키가 겹친다');
    for (const d of all) {
      assert.match(d.key, /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/, d.key);
      assert.ok(['debug', 'info', 'warn', 'error', 'critical'].includes(d.level), d.key);
    }
  });

  test('⭐ 목록의 사건은 모두 src 어딘가에서 쓰인다(죽은 사건 없음)', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('log-events.ts')) files.push(readFileSync(p, 'utf8'));
      }
    };
    walk(SRC);
    const text = files.join('\n');
    const unused: string[] = [];
    for (const [ns, defs] of Object.entries(EV)) for (const name of Object.keys(defs)) if (!text.includes(`EV.${ns}.${name}`)) unused.push(`EV.${ns}.${name}`);
    assert.deepEqual(unused, []);
  });

  // 10-29 로거 2차 — 옛 console.log 60곳을 사건으로 옮겼다(바꾸기 전 템플릿과 글자 대조 · 옮긴 뒤 이 줄들을 붙잡는 시험이 거의 없어서
  // 여기서 붙잡는다 — docs/claude/commands.md 의 줄 해설 · grep 이 이 모양에 기댄다). 정보 줄이라 code= 가 없고 out 로그로 간다.
  test('⭐ 옮긴 정보 줄(10-29 · 2차) — 문구 바이트 그대로 · code= 없음 · out 로그', () => {
    log(EV.mcp.sessionEnded, { sid: 's1', reason: 'client_delete', dur: '4m', reqs: 3, ip: '10.0.0.2', who: ', agent=a1' });
    log(EV.mcp.sessionBound, { sid: 's1', agent: 'a1', was: 'a0', ip: '10.0.0.2' });
    log(EV.mcp.sessionBound, { sid: 's1', agent: 'a1', was: undefined, ip: '10.0.0.2' });
    log(EV.mcp.sessionInitialized, { sid: 's1', ip: '10.0.0.2', client: ', client=claude-code 2.1.309' });
    log(EV.mcp.getStreamOpened, { sid: 's1' });
    log(EV.mcp.getStreamClosed, { line: '[MCP] GET stream closed: s1 · age=6m' });
    log(EV.mcp.deleteRejected, { sid: undefined, ip: '10.0.0.2' });
    log(EV.mcp.activeSessions, { sessions: 2, idle: 's1=1m' });
    log(EV.mcp.calls, { calls: 'total=1 — get_entry=1' });
    log(EV.mcp.closingStale, { sid: 's1', reason: 'idle', idle: '1h', streams: 0, requests: 5, ip: '10.0.0.2', agent: undefined });
    log(EV.tools.firstFingerprint, undefined);
    log(EV.machines.claim, { machine: 'm1', mode: 'exclusive', status: 'queued', position: 2, already: false, claimId: 'c1', agent: 'a1' });
    log(EV.reports.status, { ws: 'w', name: 'n', before: undefined, after: undefined, latestId: 7, via: 'mcp, a1' });
    log(EV.reports.status, { ws: 'w', name: 'n', before: 'held', after: 'closed', latestId: 7, via: 'dashboard, ip=10.0.0.2' });
    log(EV.entries.created, { id: 5, kind: 'handoff', from: 'a1', role: 'maintainer', supersedes: 4 });
    log(EV.agents.softDeleted, { id: 'a1', reason: 'gone' });
    log(EV.context.deleted, { workspace: 'w', key: 'k', by: null });
    assert.deepEqual(out, [
      '[MCP] Session ended: s1 (reason=client_delete, duration=4m, requests=3, ip=10.0.0.2, agent=a1)',
      '[MCP] Session bound: s1 -> a1 (rebind, was=a0) (ip=10.0.0.2)',
      '[MCP] Session bound: s1 -> a1 (ip=10.0.0.2)',
      '[MCP] Session initialized: s1 (ip=10.0.0.2, client=claude-code 2.1.309)',
      '[MCP] GET stream opened: s1',
      '[MCP] GET stream closed: s1 · age=6m',
      '[MCP] DELETE rejected: invalid session_id=missing (ip=10.0.0.2)',
      '[MCP] Active sessions: 2 (idle: s1=1m)',
      '[MCP] Calls(5m): total=1 — get_entry=1',
      '[MCP] Closing stale session: s1 (reason=idle, idle=1h, streams=0, requests=5, ip=10.0.0.2)',
      '[Tools] 도구 지문을 처음 기억했다 — 알림 없음',
      '[Machines] claim: m1 exclusive -> queued #2 (c1, a1)',
      '[Reports] status: w/n active -> active @#7 (mcp, a1)',
      '[Reports] status: w/n held -> closed @#7 (dashboard, ip=10.0.0.2)',
      '[create_entry] #5 handoff a1 → role:maintainer (supersedes #4)',
      '[delete_agent] Soft-deleted: a1 (reason="gone")',
      '[delete_context] w/k deleted by (anon)',
    ]);
    assert.deepEqual(errs, []);
    assert.equal(takeIssueSummary(), null, '정보 줄은 Issues(5m) 에 안 센다');
  });

  // 10-29 소유자 "여섯 다 올리기" — 옮긴 정보 줄 중 실제로는 경고인 것. 문구는 옛 줄 그대로 · 끝에 code= · 파일은 그대로 out ·
  // Issues(5m) 에 센다. 수거 · 저장소 등록 · 동기화는 문제인 경우(half_open · git 실패)만 경고 — idle · 성공은 정보 그대로.
  // 11-02 소음 조정(소유자): Stream held 는 다시 정보 — SDK 1.32.2(10-29) 의 keep-alive 로 긴 스트림이 정상이 됐다.
  test('⭐ 올린 여섯(10-29) — 문구 그대로 + code= · out 로그 · Issues 에 셈 · 문제인 경우만', () => {
    const stale = { sid: 's1', idle: '12h', streams: 1, requests: 5, ip: '10.0.0.2', agent: 'a1' };
    log(EV.mcp.streamHeld, { sid: 's1', agent: 'a1', age: '7m', window: '6m' });
    log(EV.mcp.closingHalfOpen, { ...stale, reason: 'half_open' });
    log(EV.mcp.closingStale, { ...stale, reason: 'idle', streams: 0 });
    log(EV.wal.checkpointBusy, { pages: 12 });
    log(EV.machines.identityMismatch, { tool: 'claim_machine', session: 'a0', claimed: 'a1' });
    log(EV.reports.identityMismatch, { tool: 'set_report_status', session: 'a0', claimed: 'a1', ws: 'w' });
    log(EV.reads.tooLarge, { tool: 'get_tech', id: 3, mode: 'skeleton', full: 50000, sent: 30000 });
    log(EV.guides.repoCloneFailed, { workspace: 'w', proj: '', url: 'https://x/r.git', result: 'clone failed', branchApplied: false, b: '' });
    log(EV.guides.repoRegistered, { workspace: 'w', proj: 'p', url: 'https://x/r.git', result: 'cloned', branchApplied: true, b: 'dev' });
    log(EV.guides.repoSyncFailed, { workspace: 'w', proj: 'p', result: 'FAILED: timeout' });
    log(EV.guides.repoSynced, { workspace: 'w', proj: null, result: 'fetched → abc1234' });
    assert.deepEqual(out, [
      '[MCP] Stream held beyond churn window: s1 -> a1, age=7m (window=6m)',
      '[MCP] Closing stale session: s1 (reason=half_open, idle=12h, streams=1, requests=5, ip=10.0.0.2, agent=a1) · code=mcp.closing_half_open',
      '[MCP] Closing stale session: s1 (reason=idle, idle=12h, streams=0, requests=5, ip=10.0.0.2, agent=a1)',
      '[WAL] checkpoint busy — 12 page(s) still in WAL (리더가 걸쳐 있음) · code=wal.checkpoint_busy',
      '[Machines] identity mismatch: claim_machine (session=a0, claimed=a1) · code=machines.identity_mismatch',
      '[Reports] identity mismatch: set_report_status (session=a0, claimed=a1, ws=w) · code=reports.identity_mismatch',
      '[get_tech] 3 too_large skeleton · 50000자 → 30000자 · code=reads.too_large',
      '[register_feature_guide_repo] w → https://x/r.git (clone failed) · code=guides.repo_clone_failed',
      '[register_feature_guide_repo] w/p → https://x/r.git (cloned) branch=dev',
      '[sync_feature_guide_repo] w/p FAILED: timeout · code=guides.repo_sync_failed',
      '[sync_feature_guide_repo] w fetched → abc1234',
    ]);
    assert.deepEqual(errs, []);
    const s = takeIssueSummary() ?? '';
    assert.match(s, /^warn 7 — /);
    for (const k of ['mcp.closing_half_open', 'wal.checkpoint_busy', 'machines.identity_mismatch', 'reports.identity_mismatch', 'reads.too_large', 'guides.repo_clone_failed', 'guides.repo_sync_failed']) {
      assert.match(s, new RegExp(`${k.replace(/\./g, '\\.')} 1`), k);
    }
    assert.doesNotMatch(s, /mcp\.stream_held|mcp\.closing_stale|guides\.repo_registered|guides\.repo_synced/);
  });

  // 11-02 소음 조정(소유자 · 10-29 ~ 11-02 Issues 94창의 대부분) — 거절은 IP 로 묶어 한 창에 IP 마다 셋까지 · 세션 없는
  // server/discover 탐침은 정보(같은 문구 · code= 없음 · Issues 에 안 셈).
  test('⭐ 거절 몰림(11-02) — IP 마다 셋까지 찍고 나머지는 셈 · discover 탐침 · GET 탐침(11-04)은 정보', () => {
    const rej = { hadSid: true, suffix: ', method=tools/call, tool=get_latest' };
    for (let i = 0; i < 5; i++) log(EV.mcp.postRejected, { ip: '10.0.0.7', ...rej }, { group: '10.0.0.7' });
    log(EV.mcp.postRejected, { ip: '10.0.0.8', ...rej }, { group: '10.0.0.8' });
    for (let i = 0; i < 4; i++) log(EV.mcp.getRejected, { ip: '10.0.0.7', known: true }, { group: '10.0.0.7' });
    log(EV.mcp.discoverProbe, { ip: '10.0.0.9', hadSid: false, suffix: ', method=server/discover' }, { group: '10.0.0.9' });
    for (let i = 0; i < 4; i++) log(EV.mcp.getProbe, { ip: '10.0.0.9', known: false }, { group: '10.0.0.9' });
    const post7 = '[MCP] POST rejected: missing/invalid session_id (ip=10.0.0.7, hadSid=true, method=tools/call, tool=get_latest) · code=mcp.post_rejected';
    const get7 = '[MCP] GET stream rejected: unknown session_id (ip=10.0.0.7) · code=mcp.get_rejected';
    assert.deepEqual(out, [
      post7,
      post7,
      post7,
      '[MCP] POST rejected: missing/invalid session_id (ip=10.0.0.8, hadSid=true, method=tools/call, tool=get_latest) · code=mcp.post_rejected',
      get7,
      get7,
      get7,
      '[MCP] POST rejected: missing/invalid session_id (ip=10.0.0.9, hadSid=false, method=server/discover)',
      // GET 탐침(11-04) — 정보라 상한 없이 넷 다 · code= 없음
      ...Array(4).fill('[MCP] GET stream rejected: missing session_id (ip=10.0.0.9)'),
    ]);
    assert.deepEqual(errs, []);
    const s = takeIssueSummary() ?? '';
    assert.match(s, /mcp\.post_rejected 6\(안 찍음 2 · 10\.0\.0\.7 ×5 · 10\.0\.0\.8 ×1\)/);
    assert.match(s, /mcp\.get_rejected 4\(안 찍음 1 · 10\.0\.0\.7 ×4\)/);
    assert.match(s, /^warn 10 — /);
    assert.doesNotMatch(s, /discover_probe|get_probe/);
  });

  test('⭐ 문제인 경우만 경고 사건으로 — 부르는 자리(수거 half_open · 저장소 git 실패)', () => {
    const idx = readFileSync(join(SRC, 'index.ts'), 'utf8');
    assert.match(idx, /log\(reason === 'half_open' \? EV\.mcp\.closingHalfOpen : EV\.mcp\.closingStale, \{/);
    const repos = readFileSync(join(SRC, 'tools', 'feature-guide-repos.ts'), 'utf8');
    assert.match(repos, /log\(sync\.ok \? EV\.guides\.repoRegistered : EV\.guides\.repoCloneFailed, \{/);
    assert.match(repos, /log\(sync\.ok \? EV\.guides\.repoSynced : EV\.guides\.repoSyncFailed, \{/);
  });
});

describe('§4 MCP — 모든 툴이 지나는 감싸개', () => {
  test('⭐ 툴 오류 봉투 = 경고 한 줄(툴 · 코드) · 응답은 그대로', async () => {
    const h = guardHandler('get_entry', async () => err('entry_not_found', '없다'), true);
    const res = await h({ entry_id: 1, workspace: 'w' }, {});
    assert.deepEqual(res, err('entry_not_found', '없다'));
    assert.deepEqual(out, ['[MCP] Tool error: tool=get_entry, error=entry_not_found · code=mcp.tool_error']);
  });

  test('⭐ 툴 안의 예외 = error 줄 + 스택 · 그대로 다시 던진다(받는 쪽 동작 무변경)', async () => {
    const h = guardHandler('set_context', async () => {
      throw new Error('SQLITE_BUSY: database is locked');
    }, true);
    await assert.rejects(async () => {
      await h({ workspace: 'w', key: 'k', value: 'v', from_agent_id: 'w-p-a' }, {});
    }, /SQLITE_BUSY/);
    assert.equal(errs[0], '[MCP] Tool exception: tool=set_context, agent=w-p-a — SQLITE_BUSY: database is locked · code=mcp.tool_exception');
    assert.ok(errs[1].startsWith('Error: SQLITE_BUSY'));
  });

  test('성공 · 칸 안쪽의 error 글자는 오류가 아니다', async () => {
    const h = guardHandler('get_report', async () => ok({ id: 1, note: 'error 라는 낱말', meta: { error: 'x' } }), true);
    await h({}, {});
    assert.deepEqual(out, []);
    assert.equal(toolErrorCode(ok({ ok: true, error: 'x' })), null, '맨 앞 칸이 error 일 때만');
    assert.equal(toolErrorCode(err('code_x', 'm', { status: 404 })), 'code_x');
  });
});

describe('§5 REST — 공통 오류 처리기 · 4xx 셈', () => {
  let app: FastifyInstance;
  before(async () => {
    app = await buildApiApp();
    app.get('/__test/boom', async () => {
      throw new Error('터진 라우트');
    });
    app.get('/__test/unavailable', async (_req, reply) => {
      reply.status(503);
      return { error: 'unavailable' };
    });
    await app.ready();
  });
  after(async () => {
    await app?.close();
  });

  test('⭐ 던진 5xx = error 줄 + 스택 · 응답은 같은 꼴에 일반 글(원문은 로그에만 — 4차 점검 B-4)', async () => {
    const res = await app.inject({ method: 'GET', url: '/__test/boom' });
    assert.equal(res.statusCode, 500);
    const body = res.json() as { statusCode: number; error: string; message: string };
    assert.deepEqual({ statusCode: body.statusCode, error: body.error }, { statusCode: 500, error: 'Internal Server Error' });
    assert.ok(body.message.length > 0 && !body.message.includes('터진 라우트'), `원문 오류가 응답에 실렸다: ${body.message}`);
    assert.match(errs[0], /^\[HTTP\] GET \/__test\/boom → 500: 터진 라우트 \(ip=127\.0\.0\.1\) · code=rest\.server_error$/);
    assert.ok(errs[1].startsWith('Error: 터진 라우트'));
    assert.equal(errs.filter((l) => l.startsWith('[HTTP]')).length, 1, '오류 처리기 · onResponse 가 두 번 찍지 않는다');
  });

  test('라우트가 스스로 돌려준 5xx 도 한 줄', async () => {
    const res = await app.inject({ method: 'GET', url: '/__test/unavailable' });
    assert.equal(res.statusCode, 503);
    assert.deepEqual(errs, ['[HTTP] GET /__test/unavailable → 503: (라우트가 돌려준 상태 — 예외 없음) (ip=127.0.0.1) · code=rest.server_error']);
  });

  test('⭐ 4xx 는 줄 없이 센다 — 요약에 경로 · 상태', async () => {
    await app.inject({ method: 'GET', url: '/no/such/route' });
    await app.inject({ method: 'GET', url: '/entries/1' }); // workspace 없음 → 400
    assert.deepEqual([...out, ...errs], []);
    const s = takeIssueSummary() ?? '';
    assert.match(s, /rest\.client_error 2/);
    assert.match(s, /GET \(없는 경로\) 404 ×1/);
    assert.match(s, /GET \/entries\/:id 400 ×1/);
  });
});

describe('§6 게이트', () => {
  const srcFiles = (): { path: string; text: string }[] => {
    const r: { path: string; text: string }[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) r.push({ path: p.slice(SRC.length + 1).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') });
      }
    };
    walk(SRC);
    return r;
  };

  // 10-29 로거 2차: 정보 줄(console.log · info · debug)도 — 남은 60곳을 옮겼다. 묶기 전에 도는 start-server.js 의 [Boot] 줄은
  // src 의 .ts 가 아니라 여기 안 든다(로거를 싣기 전이다).
  test('⛔ console.log · info · debug · error · warn 은 로거(src/util/log.ts)에서만', () => {
    const bad = srcFiles()
      .filter((f) => f.path !== 'util/log.ts')
      .flatMap((f) => f.text.split('\n').map((l, i) => ({ f: f.path, i: i + 1, l })))
      .filter((x) => /console\.(log|info|debug|error|warn)\(/.test(x.l) && !/^\s*(\/\/|\*)/.test(x.l))
      .map((x) => `${x.f}:${x.i}`);
    assert.deepEqual(bad, [], '새 줄은 src/util/log-events.ts 에 사건을 더하고 log() 로');
  });

  test('⭐ 죽는 예외 처리기 — critical 로 남기고 같은 종료 길(코드 1)', () => {
    const idx = readFileSync(join(SRC, 'index.ts'), 'utf8');
    assert.match(idx, /process\.on\('uncaughtException', \(e\) => \{\s*log\(EV\.proc\.uncaught[^]*?void shutdown\('uncaughtException', 1\);/);
    assert.match(idx, /process\.on\('unhandledRejection', \(e\) => \{\s*log\(EV\.proc\.unhandled[^]*?void shutdown\('unhandledRejection', 1\);/);
    assert.match(idx, /process\.exit\(code\);/);
  });

  test('⭐ 주기 작업(setInterval)은 guardJob 으로 감싸거나 콜백 안에서 스스로 잡는다', () => {
    const SELF_CAUGHT = new Set(['db/checkpoint.ts', 'files/store.ts', 'machines/store.ts']);
    const bad: string[] = [];
    for (const f of srcFiles()) {
      f.text.split('\n').forEach((l, i) => {
        if (/setInterval\(/.test(l) && !/^\s*(\/\/|\*)/.test(l) && !/guardJob\(/.test(l) && !SELF_CAUGHT.has(f.path)) bad.push(`${f.path}:${i + 1}`);
      });
    }
    assert.deepEqual(bad, []);
  });
});
