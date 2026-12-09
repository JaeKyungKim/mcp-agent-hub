// MCP 세션 수거 판정 — 2026-08-14 실사용 사고를 고정한다.
//
// 사고: team_a 에이전트가 머신 작업 중 1시간 넘게 tool 호출을 안 했고, 그동안 SSE 스트림은
// 5분마다 정상 재연결하고 있었다. 그런데 idle 판정이 POST 시각만 봐서 **살아 있는 세션이 수거**됐고
// 다음 send_message 가 실패했다("머신 반환" 알림이 가장 필요한 순간에 못 나갔다).
//
// 이 테스트가 지키는 것은 하나다: **듣고 있는 클라이언트를 좀비로 오인하지 않는다.**
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  pickStaleSessions,
  STALE_SESSION_MS,
  HARD_STALE_MS,
  type SweepableSession,
} from '../src/mcp/session-sweeper';

const NOW = 1_700_000_000_000; // 고정 기준 시각 — 시간 의존 테스트를 만들지 않는다
const agoMin = (m: number) => NOW - m * 60_000;
const agoHr = (h: number) => NOW - h * 3_600_000;
/** 판정 결과를 id만 뽑아 비교 (reason은 별도 테스트에서 본다). */
const ids = (r: { sid: string }[]) => r.map((x) => x.sid).sort();

describe('MCP 세션 수거 — 살아 있는 스트림은 수거하지 않는다', () => {
  test('⭐ 사고 재현: 2시간 tool 호출 없음 + SSE 스트림 열림 → 수거하지 않는다', () => {
    const meta: Record<string, SweepableSession> = {
      // 머신 작업 중인 에이전트: POST 는 2시간 전이 마지막, 스트림은 붙어 있다
      busy: { lastReqAt: agoMin(120), openStreams: 1 },
    };
    assert.deepEqual(
      ids(pickStaleSessions(meta, NOW)),
      [],
      '스트림이 열려 있으면 클라이언트가 듣고 있다는 뜻이다 — 좀비가 아니다. ' +
        '이걸 수거하면 다음 tool 호출이 실패하고, 하필 오래 집중해 일한 에이전트만 골라서 끊긴다.',
    );
  });

  test('스트림이 없고 임계를 넘으면 수거한다 (좀비 누수 방지는 그대로)', () => {
    const meta: Record<string, SweepableSession> = {
      zombie: { lastReqAt: agoMin(61), openStreams: 0 },
    };
    assert.deepEqual(ids(pickStaleSessions(meta, NOW)), ['zombie']);
  });

  test('openStreams 미기재는 0으로 본다 (필드가 없던 시절 메타와 섞여도 안전)', () => {
    const meta: Record<string, SweepableSession> = { legacy: { lastReqAt: agoMin(61) } };
    assert.deepEqual(ids(pickStaleSessions(meta, NOW)), ['legacy']);
  });

  test('스트림이 닫힌 뒤에는 다시 수거 대상이 된다', () => {
    const before: Record<string, SweepableSession> = { s: { lastReqAt: agoMin(120), openStreams: 1 } };
    assert.deepEqual(ids(pickStaleSessions(before, NOW)), [], '열려 있는 동안엔 남는다');

    const after: Record<string, SweepableSession> = { s: { lastReqAt: agoMin(120), openStreams: 0 } };
    assert.deepEqual(ids(pickStaleSessions(after, NOW)), ['s'], '끊긴 뒤에는 수거돼야 누수가 안 쌓인다');
  });

  test('임계 안쪽이면 스트림이 없어도 남긴다', () => {
    const meta: Record<string, SweepableSession> = { fresh: { lastReqAt: agoMin(59), openStreams: 0 } };
    assert.deepEqual(ids(pickStaleSessions(meta, NOW)), []);
  });

  test('여러 세션이 섞여도 각각 독립적으로 판정한다', () => {
    const meta: Record<string, SweepableSession> = {
      busy: { lastReqAt: agoMin(180), openStreams: 2 },
      zombie: { lastReqAt: agoMin(90), openStreams: 0 },
      fresh: { lastReqAt: agoMin(5), openStreams: 0 },
    };
    assert.deepEqual(ids(pickStaleSessions(meta, NOW)), ['zombie']);
  });

  test('임계는 1시간이고 인자로 바꿀 수 있다', () => {
    assert.equal(STALE_SESSION_MS, 60 * 60 * 1000);
    const meta: Record<string, SweepableSession> = { s: { lastReqAt: agoMin(30), openStreams: 0 } };
    assert.deepEqual(ids(pickStaleSessions(meta, NOW)), [], '기본 1시간에는 안 걸린다');
    assert.deepEqual(ids(pickStaleSessions(meta, NOW, 10 * 60_000)), ['s'], '임계를 낮추면 걸린다');
  });
});

// ── half-open TCP 상한 ────────────────────────────────────────────────────
// 스트림 면제(위)는 "살아 있는 걸 죽이던 문제"를 고쳤지만, 피어가 FIN 없이 사라지면
// req 'close' 가 안 와 openStreams 가 0으로 안 내려간다 → 그 세션은 **영원히 안 치워진다**.
// 즉 고치면서 반대쪽 실패("죽은 걸 못 치움")를 열어 뒀고, 여기서 상한으로 닫는다.
// 11-02 상한 12시간 → 7일(소유자): SDK 1.32.2(10-29) 의 15초 keep-alive 로 Claude Code 가 GET 을 6분마다 다시 열지 않는다 —
// 조용히 듣는 살아 있는 세션도 lastReqAt 가 멈춘다(10-31 20:04 .115 를 12h4m 에 거뒀고 1초 뒤 그 클라이언트가 다시 붙으려 했다).
const DAY_H = 24;
describe('MCP 세션 수거 — half-open 상한 (죽은 스트림도 결국 치운다)', () => {
  test('스트림이 열려 있어도 하드 상한(7일)을 넘으면 수거한다', () => {
    const meta: Record<string, SweepableSession> = {
      halfopen: { lastReqAt: agoHr(7 * DAY_H + 1), openStreams: 1 },
    };
    assert.deepEqual(
      ids(pickStaleSessions(meta, NOW)),
      ['halfopen'],
      'openStreams 가 1인데 7일 넘게 아무 활동이 없다면 스트림 수를 잘못 센 것이다 — 안 치우면 영구 누수다.',
    );
  });

  test('⭐ 10-31 실례: 스트림을 쥔 채 12시간 넘게 조용한 세션을 남긴다 (keep-alive 뒤엔 살아 있는 세션이다)', () => {
    const meta: Record<string, SweepableSession> = {
      quiet12h: { lastReqAt: agoHr(12) - 4 * 60_000, openStreams: 1 },
      quiet6d: { lastReqAt: agoHr(6 * DAY_H), openStreams: 1 },
    };
    assert.deepEqual(
      ids(pickStaleSessions(meta, NOW)),
      [],
      '옛 상한 12시간은 GET 6분 다시 열기를 전제했다 — 그 전제가 사라진 뒤엔 조용히 듣는 에이전트를 끊는다.',
    );
  });

  test('상한 안쪽이면 스트림이 있는 한 남긴다 (정상 세션을 죽이지 않는다)', () => {
    const meta: Record<string, SweepableSession> = {
      quiet: { lastReqAt: agoHr(11), openStreams: 1 },
    };
    assert.deepEqual(
      ids(pickStaleSessions(meta, NOW)),
      [],
      '상한을 짧게 잡으면 방금 고친 그 사고(조용히 일하는 에이전트를 끊음)가 되돌아온다.',
    );
  });

  test('수거 사유를 구분해 돌려준다 — 로그에서 원인이 보여야 한다', () => {
    const meta: Record<string, SweepableSession> = {
      zombie: { lastReqAt: agoMin(90), openStreams: 0 },
      halfopen: { lastReqAt: agoHr(7 * DAY_H + 1), openStreams: 1 },
    };
    const byId = Object.fromEntries(pickStaleSessions(meta, NOW).map((r) => [r.sid, r.reason]));
    assert.deepEqual(byId, { zombie: 'idle', halfopen: 'half_open' });
  });

  test('상한 상수는 7일 — 1시간 임계보다 충분히 커야 한다', () => {
    assert.equal(HARD_STALE_MS, 7 * DAY_H * 3_600_000, '11-02 소유자 결정(12시간 → 7일)');
    assert.ok(HARD_STALE_MS > STALE_SESSION_MS * 4, '두 임계가 붙어 있으면 스트림 면제가 무의미해진다');
  });
});
