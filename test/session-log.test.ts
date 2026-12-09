// MCP 세션 진단 로그 판정 — 2026-09-17 좀비 조사가 답하지 못한 것을 고정한다.
//
// 조사에서 실제로 막힌 자리: SDK 가 내는 409 줄은 `Transport error: <sid> — Conflict…` 라
// **세션 id 만** 준다. 그 sid 가 누구인지 알려면 로그 어딘가에 sid→에이전트 대응이 있어야
// 하는데, `agentId` 는 **세션이 끝날 때만** 실렸다. 그래서 거부된 tools/call 11건의 주인을
// 추적했더니 **같음 1 · 다름 0 · 판정불가 10** 이 나왔다 — 로그가 답을 못 한 것이다.
//
// 이 테스트가 지키는 것: **살아 있는 동안 sid 를 사람으로 번역할 수 있다. 단, 조용히.**
// (길이 글의 경계 · 스트림 경고의 경계 · 닫힌 스트림 = 리포트 #2211 판별력 · 11-14 묶음 M — 돌연변이 audit3-m-sessionlog 가 옛 시험으로는 놓쳤다)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  decideBind,
  fmtDuration,
  MAX_BIND_LOGS,
  formatActiveSessions,
  formatCallCounts,
  MAX_CALL_ENTRIES,
  pickHeldStreams,
  STREAM_CHURN_MS,
  streamCloseReason,
  streamClosedLine,
  type ReportableSession,
} from '../src/mcp/session-log';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('세션↔에이전트 결속 로그 — 바뀔 때만, 상한까지만', () => {
  test('⭐ 최초 결속은 찍는다 — 이게 없어서 11건 중 10건이 판정불가였다', () => {
    const d = decideBind('team_a-sims-a', undefined, 0);
    assert.deepEqual(d, { agent: 'team_a-sims-a' });
  });

  test('같은 id 가 계속 오면 안 찍는다 — 요청마다 찍으면 로그가 churn 이 된다', () => {
    assert.equal(decideBind('sims-a', 'sims-a', 1), null);
  });

  test('id 가 바뀌면 재결속으로 찍고 직전 값을 남긴다', () => {
    assert.deepEqual(decideBind('sims-b', 'sims-a', 1), { agent: 'sims-b', was: 'sims-a' });
  });

  test('⭐ 상한에 닿으면 바뀌어도 안 찍는다 — 번갈아 쓰는 세션이 로그를 밀어내지 못하게', () => {
    assert.equal(decideBind('sims-b', 'sims-a', MAX_BIND_LOGS), null);
    assert.equal(decideBind('sims-c', 'sims-b', MAX_BIND_LOGS + 5), null);
  });

  test('상한 직전까지는 찍는다 — 상한이 0 으로 막아버리면 신호까지 사라진다', () => {
    assert.notEqual(decideBind('sims-b', 'sims-a', MAX_BIND_LOGS - 1), null);
  });

  test('인자에 에이전트 id 가 없는 호출(get_report 등)은 아무것도 안 바꾼다', () => {
    assert.equal(decideBind(undefined, 'sims-a', 0), null);
    assert.equal(decideBind(undefined, undefined, 0), null);
  });

  test('⭐ 실제 흐름: 세션이 처음 부른 툴 한 번으로 sid 가 번역된다', () => {
    // initialize → notifications/initialized 에는 에이전트 id 가 없다. 첫 tools/call 에서 붙는다.
    let agentId: string | undefined;
    let bindLogs = 0;
    const lines: string[] = [];
    for (const observed of [undefined, undefined, 'team_a-sims-a', 'team_a-sims-a', 'team_a-sims-a']) {
      const d = decideBind(observed, agentId, bindLogs);
      if (observed) agentId = observed;
      if (d) {
        bindLogs++;
        lines.push(d.agent);
      }
    }
    assert.deepEqual(lines, ['team_a-sims-a'], '요청 5번에 결속 로그는 정확히 1줄이어야 한다');
    assert.equal(agentId, 'team_a-sims-a');
  });
});

const NOW = 1_700_000_000_000; // 고정 기준 시각
const agoMin = (m: number) => NOW - m * 60_000;
/** 요약 항목 기본값 — 각 테스트는 보려는 축만 덮어쓴다. */
const sess = (o: Partial<ReportableSession> = {}): ReportableSession => ({
  lastReqAt: agoMin(1),
  reqCount: 10,
  reqCountAtSummary: 10,
  openStreams: 0,
  ...o,
});

describe('5분 요약 — "지금 일하고 있나"가 보여야 한다', () => {
  test('⭐ 직전 창에 부른 횟수가 델타로 보인다 — 이게 없어서 백로그 ②가 안 풀렸다', () => {
    const line = formatActiveSessions({ abcdef1234: sess({ reqCount: 87, reqCountAtSummary: 75 }) }, NOW);
    assert.match(line, /req=87\(\+12\)/);
  });

  test('조용한 세션은 델타를 안 붙인다 — 0 을 찍으면 줄만 길어진다', () => {
    const line = formatActiveSessions({ abcdef1234: sess({ reqCount: 87, reqCountAtSummary: 87 }) }, NOW);
    assert.match(line, /req=87(?!\()/);
    assert.doesNotMatch(line, /\(\+0\)/);
  });

  test('⭐ idle 이 0 이어도 델타가 0 일 수 있다 — 스트림 재연결만으로 idle 이 갱신되기 때문', () => {
    // 이게 정확히 옛 요약이 못 보여주던 상태다: 붙어 있지만 아무 툴도 안 부르는 세션.
    const line = formatActiveSessions(
      { zzz: sess({ lastReqAt: NOW, reqCount: 3, reqCountAtSummary: 3, openStreams: 1 }) },
      NOW,
    );
    assert.match(line, /=0ms\/req=3\/stream×1/);
    assert.doesNotMatch(line, /\(\+/);
  });

  test('에이전트 이름을 알면 sid 대신 이름을 쓴다 (모르면 sid 앞 8자)', () => {
    const line = formatActiveSessions(
      { aaaaaaaabbbb: sess({ agentId: 'team_a-sims-a' }), ccccccccdddd: sess() },
      NOW,
    );
    assert.match(line, /team_a-sims-a=/);
    assert.match(line, /cccccccc=/);
    assert.doesNotMatch(line, /aaaaaaaabbbb/);
  });

  test('⛔ 순수함수다 — 두 번 불러도 델타가 저절로 줄지 않는다(기준점 갱신은 호출자 몫)', () => {
    const meta = { a: sess({ reqCount: 5, reqCountAtSummary: 1 }) };
    const first = formatActiveSessions(meta, NOW);
    assert.equal(formatActiveSessions(meta, NOW), first);
    assert.equal(meta.a.reqCountAtSummary, 1, '요약이 상태를 건드리면 안 된다');
  });
});

describe('툴 호출 집계 — "닿았나"를 낱개 로그 없이 답한다', () => {
  test('⭐ 호출이 없으면 null — 조용한 창에 줄을 만들지 않는다', () => {
    assert.equal(formatCallCounts({}), null);
  });

  test('많이 부른 순서로, 합계를 앞에', () => {
    const line = formatCallCounts({ get_report: 3, read_messages: 42, list_agents: 1 });
    assert.equal(line, 'total=46 — read_messages=42, get_report=3, list_agents=1');
  });

  test('같은 횟수면 이름순 — 순서가 실행마다 흔들리면 diff 가 못 쓰게 된다', () => {
    assert.equal(formatCallCounts({ b_tool: 2, a_tool: 2 }), 'total=4 — a_tool=2, b_tool=2');
  });

  test('⭐ 상한을 넘으면 잘라내되 **합계는 전부**를 센다 — 잘린 것이 사라지면 안 된다', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < MAX_CALL_ENTRIES + 5; i++) counts[`tool_${String(i).padStart(2, '0')}`] = 1;
    const line = formatCallCounts(counts);
    assert.match(line!, /^total=25 — /, '합계는 25여야 한다(잘린 5건 포함)');
    assert.match(line!, /, \+5 more$/, '몇 개를 감췄는지 밝혀야 한다');
    assert.equal(line!.split(', ').filter((p) => p.includes('tool_')).length, MAX_CALL_ENTRIES);
  });

  test('⛔ 순수함수다 — 집계를 비우는 것은 호출자 몫', () => {
    const counts = { read_messages: 5 };
    formatCallCounts(counts);
    assert.deepEqual(counts, { read_messages: 5 });
  });
});

describe('스트림 나이 — idle 이 대신 답해 주던 것을 직접 잰다', () => {
  test('⭐ 요약에 스트림 나이가 idle 과 **따로** 보인다', () => {
    // 좀비의 실제 모양: 스트림은 1시간 21분째 쥐고 있는데 idle 은 방금 리셋됐다
    // (거부된 재연결 GET 이 lastReqAt 를 갱신하므로 — 실측 bcf46af7).
    const line = formatActiveSessions(
      { bcf46af7xx: sess({ lastReqAt: NOW - 5_000, openStreams: 1, streamOpenedAt: NOW - 81 * 60_000 }) },
      NOW,
    );
    assert.match(line, /=5s\//, 'idle 은 5초');
    assert.match(line, /stream×1\(1h21m\)/, '스트림은 1시간 21분 — 둘이 갈라진 것이 신호다');
  });

  test('스트림이 없으면 나이도 안 찍는다', () => {
    const line = formatActiveSessions({ a: sess({ openStreams: 0, streamOpenedAt: NOW - 60_000 }) }, NOW);
    assert.doesNotMatch(line, /stream/);
  });

  test('정상 주기(6분) 안이면 경고하지 않는다 — 1,789건 중 94.8%가 이 구간이다', () => {
    const meta = { a: sess({ openStreams: 1, streamOpenedAt: NOW - 6 * 60_000 }) };
    assert.deepEqual(pickHeldStreams(meta, NOW), []);
  });

  test('⭐ 주기를 넘기면 경고 대상이 된다 — 이름을 함께 준다', () => {
    const meta = {
      zombie1: sess({ openStreams: 1, streamOpenedAt: NOW - 81 * 60_000, agentId: 'team_a-sims-a' }),
    };
    assert.deepEqual(pickHeldStreams(meta, NOW), [
      { sid: 'zombie1', agentId: 'team_a-sims-a', ageMs: 81 * 60_000 },
    ]);
  });

  test('⭐ 같은 스트림을 두 번 외치지 않는다 — 5분마다 반복되면 아무도 안 읽는다', () => {
    const openedAt = NOW - 81 * 60_000;
    const meta = { z: sess({ openStreams: 1, streamOpenedAt: openedAt }) };
    assert.equal(pickHeldStreams(meta, NOW).length, 1);
    meta.z.churnWarnedAt = openedAt; // 호출자가 찍고 표시했다
    assert.deepEqual(pickHeldStreams(meta, NOW), []);
  });

  test('⭐ 스트림이 새로 열리면 다시 경고할 수 있다 — 표시가 스트림에 붙어 있어야 한다', () => {
    const meta = { z: sess({ openStreams: 1, streamOpenedAt: NOW - 81 * 60_000, churnWarnedAt: NOW - 81 * 60_000 }) };
    assert.deepEqual(pickHeldStreams(meta, NOW), []);
    meta.z.streamOpenedAt = NOW - 20 * 60_000; // 새 스트림(옛 표시는 안 맞는다)
    assert.equal(pickHeldStreams(meta, NOW).length, 1);
  });

  test('나이를 모르면(기록 전 세션) 경고하지 않는다 — 추측으로 외치지 않는다', () => {
    assert.deepEqual(pickHeldStreams({ a: sess({ openStreams: 1 }) }, NOW), []);
  });

  test('딱 임계는 아직 정상(넘어야 경고) · 닫힌 스트림(열린 수 0)은 옛 나이가 남아 있어도 외치지 않는다', () => {
    assert.deepEqual(pickHeldStreams({ a: sess({ openStreams: 1, streamOpenedAt: NOW - STREAM_CHURN_MS }) }, NOW), []);
    assert.equal(pickHeldStreams({ a: sess({ openStreams: 1, streamOpenedAt: NOW - STREAM_CHURN_MS - 1 }) }, NOW).length, 1);
    assert.deepEqual(pickHeldStreams({ a: sess({ openStreams: 0, streamOpenedAt: agoMin(81) }) }, NOW), []);
  });

  test('임계는 실측이 고른 값이다 — 7~10분이 비어 있어 둘이 같은 집합을 고른다', () => {
    const meta = { a: sess({ openStreams: 1, streamOpenedAt: NOW - 20 * 60_000 }) };
    assert.equal(pickHeldStreams(meta, NOW, 7 * 60_000).length, 1);
    assert.equal(pickHeldStreams(meta, NOW, 10 * 60_000).length, 1);
    assert.equal(STREAM_CHURN_MS, 7 * 60_000);
  });
});

describe('길이 글(fmtDuration) — 로그 줄(idle · stream×N(나이) · age=)의 꼴', () => {
  test('단위가 바뀌는 자리 — 999ms · 1s · 59s · 1m0s · 59m59s · 1h0m · 시간은 분까지', () => {
    assert.equal(fmtDuration(999), '999ms');
    assert.equal(fmtDuration(1000), '1s');
    assert.equal(fmtDuration(59_999), '59s');
    assert.equal(fmtDuration(60_000), '1m0s');
    assert.equal(fmtDuration(3_599_999), '59m59s');
    assert.equal(fmtDuration(3_600_000), '1h0m');
    assert.equal(fmtDuration(26 * 3_600_000 + 5 * 60_000 + 59_000), '26h5m');
  });
});

describe('GET 스트림이 닫힌 까닭(B5 · 10-20 · 10-21) — 클라이언트가 닫음(FIN)과 소켓 오류를 가르고, 나이를 싣는다', () => {
  test('코드가 없으면 클라이언트가 닫음 · 리셋 · 시간 초과는 코드만(정상 교체인지 정리인지는 단정하지 않는다) · 그 밖은 코드 그대로', () => {
    assert.equal(streamCloseReason(undefined), 'client disconnect');
    assert.equal(streamCloseReason(''), 'client disconnect');
    // 10-20 WSL 반쯤 열림 실측: 허브 PC(Windows)에서 keepalive 가 끊은 스트림은 ECONNRESET 으로 닫혔다 — 그런데
    // Claude Code 의 정상 교체(RST)도 ECONNRESET 이다(10-21 라이브 206 중 197) → "peer gone · keepalive" 라고 적지 않는다
    assert.equal(streamCloseReason('ECONNRESET'), 'reset — ECONNRESET');
    assert.equal(streamCloseReason('ETIMEDOUT'), 'timeout — ETIMEDOUT');
    assert.equal(streamCloseReason('EPIPE'), 'socket error EPIPE');
    for (const c of ['ECONNRESET', 'ETIMEDOUT']) assert.doesNotMatch(streamCloseReason(c), /peer gone|keepalive/);
  });
  test('닫힘 줄 = 까닭 + 그 스트림의 나이(10-21 — 까닭 코드만으로는 정상 교체와 정리를 못 가른다)', () => {
    assert.equal(
      streamClosedLine('s1', undefined, 359_400),
      '[MCP] GET stream closed: s1 (client disconnect · age=5m59s)',
    );
    assert.equal(
      streamClosedLine('s2', 'ECONNRESET', 41_000),
      '[MCP] GET stream closed: s2 (reset — ECONNRESET · age=41s)',
    );
    assert.equal(streamClosedLine('s3', 'EPIPE', 800), '[MCP] GET stream closed: s3 (socket error EPIPE · age=800ms)');
  });
  test('배선 — GET 핸들러가 소켓 오류와 그 요청이 연 시각을 받아 닫힘 줄에 싣는다(옛 줄은 늘 client disconnect)', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const get = src.slice(src.indexOf("app.get('/mcp'"), src.indexOf("app.delete('/mcp'"));
    assert.ok(get.length > 0, 'GET /mcp 핸들러를 못 찾았다');
    assert.match(get, /req\.socket\.on\('error', onSockErr\)/);
    assert.match(get, /req\.socket\.off\('error', onSockErr\)/);
    // 나이는 이 요청의 지역 시각에서 — 세션 칸(streamOpenedAt)은 가장 오래된 스트림이라 겹치면 다르다
    assert.match(get, /const openedAt = Date\.now\(\)/);
    assert.match(get, /log\(EV\.mcp\.getStreamClosed, \{ line: streamClosedLine\(sessionId, code, Date\.now\(\) - openedAt\) \}\)/);
    assert.doesNotMatch(get, /GET stream closed: \$\{sessionId\} \(client disconnect\)/);
  });
});
