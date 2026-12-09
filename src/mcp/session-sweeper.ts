// MCP 세션 수거 판정 — **순수 함수**(타이머·transport·소켓에 의존하지 않는다).
//
// ── 왜 분리했나 ────────────────────────────────────────────────────────────
// 원래 판정은 `index.ts` 의 setInterval 콜백 안에 인라인이었다. 그 자리는 1시간짜리
// 타이머와 실제 소켓이 있어야 재현되므로 **테스트가 사실상 불가능했고**, 그래서 아래 결함이
// 아무에게도 안 걸린 채 살아 있었다. freshness.ts 선례대로 판정만 순수 함수로 꺼낸다.
//
// ── 고친 결함 (2026-08-14, 실사용 사고) ────────────────────────────────────
// team_a 에이전트가 머신 작업(가드 확인·sim 재기동·커밋) 중 1시간 넘게 tool 호출을 안 했고,
// 그동안 SSE 스트림은 **정상으로 붙어 5분마다 재연결**하고 있었다. 그런데 idle 판정이
// **POST 시각(lastReqAt)만** 봐서 살아 있는 세션이 수거됐고, 다음 `send_message` 가 실패했다.
// "머신 잡았다/반환한다" 알림이 **가장 필요한 순간에** 못 나간 것이다.
//
// 이 결함의 성질: 세션은 "허브를 안 부른 시간"으로 죽는데, 머신 작업이 정확히 그 시간이다.
// 즉 집중해서 일할수록 세션이 죽는다.
//
// ── 판정 규칙 ──────────────────────────────────────────────────────────────
//   ① 열린 GET(SSE) 스트림이 있으면 **수거하지 않는다.**
//      스위퍼의 목적은 좀비 transport 누수 제거인데, 스트림이 열려 있다는 것은 정의상 좀비가
//      아니다(클라이언트가 TCP 를 붙들고 듣고 있고, 끊기면 Node 가 'close' 를 쏜다).
//   ② 스트림이 없으면 마지막 **활동** 시각으로 판정한다. 활동 = POST 요청 + GET 스트림 열림.
//      옛 코드는 POST 만 셌다 — 그게 위 사고의 직접 원인이다.

/** 수거 판정에 필요한 것만. index.ts 의 SessionMeta 가 이 모양을 만족한다. */
export interface SweepableSession {
  /** 마지막 **활동** 시각(ms). POST 요청과 GET 스트림 열림 둘 다 갱신한다. */
  lastReqAt: number;
  /** 지금 열려 있는 GET(SSE) 스트림 수. 0이면 듣고 있는 연결이 없다. */
  openStreams?: number;
}

/** idle 판정 임계 — 이 시간 넘게 **아무 활동도 없고 스트림도 없으면** 좀비로 본다. */
export const STALE_SESSION_MS = 60 * 60 * 1000; // 1h

/**
 * half-open 상한 — 스트림이 "열려 있다"고 기록돼 있어도 이 시간을 넘으면 수거한다.
 *
 * 왜 필요한가: 규칙 ①(스트림 있으면 면제)은 피어가 **FIN 없이 사라지는 경우**를 못 본다.
 * 그러면 `req.on('close')` 가 안 불려 openStreams 가 0으로 안 내려가고, 그 세션은 **영원히**
 * 안 치워진다. 즉 "살아 있는 걸 죽이던 문제"를 고치면서 반대쪽("죽은 걸 못 치움")을 열어 뒀다.
 *
 * 값이 큰 이유: 짧게 잡으면 방금 고친 사고가 되돌아온다(조용히 일하는 에이전트를 끊음).
 * 옛 값 12시간의 근거는 "정상 클라이언트는 tool 호출이든 **스트림 재연결**(Claude Code 6분)이든 하면 lastReqAt 가
 * 갱신되므로, 12시간 동안 아무 활동도 없는데 스트림만 열려 있다면 소켓이 반쯤 죽었다"였다.
 *
 * ⭐ **2026-11-02 12시간 → 7일**(소유자): 10-29 07:25 SDK 1.32.2 가 GET 스트림에 15초마다 keep-alive 를 쓰면서
 * Claude Code 의 6분 다시 열기가 사라졌다(session-log.ts 의 STREAM_CHURN_MS) — 조용히 듣기만 하는 **살아 있는** 세션도
 * 12시간 뒤 lastReqAt 가 멈춘 채 남는다. 실례: 10-31 20:04 .115 세션(idle=12h4m · streams=1)을 half_open 으로 거뒀고
 * **1초 뒤** 그 클라이언트가 같은 id 로 GET 을 다시 열려다 거절됐다(살아 있었다). 반대로 죽은 피어는 keep-alive 쓰기가
 * 실패해(재전송 시간 초과 · TCP keepalive 30초 — src/util/dual-port.ts) 1분 안팎에 'close' 가 온다. 남은 몫은
 * openStreams 를 잘못 세는 결함에 대한 안전망뿐이라 길게 둔다. 누수 비용은 세션당 transport+McpServer 하나(0.1MB 꼴)다.
 */
export const HARD_STALE_MS = 7 * 24 * 60 * 60 * 1000; // 7d

export type StaleReason =
  /** 스트림도 없고 임계도 넘었다 — 평범한 좀비 */
  | 'idle'
  /** 스트림이 열려 있다고 기록돼 있지만 상한을 넘었다 — half-open 으로 본다 */
  | 'half_open';

export interface StaleSession {
  sid: string;
  reason: StaleReason;
}

/**
 * 수거할 세션 목록. 순수 — 입력만 보고 답한다.
 *
 * **사유를 함께 돌려준다.** 로그에 "왜 치웠는지"가 없으면 이번 사고처럼
 * 원인이 로그에 있는데도 안 보인다(옛 로그는 살아 있는 세션도 그냥 idle 로만 보여줬다).
 *
 * @param meta  세션 id → 메타
 * @param now   기준 시각(ms). 테스트가 시간을 주입할 수 있도록 인자로 받는다.
 */
export function pickStaleSessions(
  meta: Record<string, SweepableSession>,
  now: number,
  thresholdMs: number = STALE_SESSION_MS,
  hardMs: number = HARD_STALE_MS,
): StaleSession[] {
  const stale: StaleSession[] = [];
  for (const [sid, m] of Object.entries(meta)) {
    const idle = now - m.lastReqAt;
    if ((m.openStreams ?? 0) > 0) {
      // ① 듣고 있는 스트림이 있으면 살아 있는 세션이다 — 상한을 넘기 전까지 남긴다.
      if (idle > hardMs) stale.push({ sid, reason: 'half_open' });
      continue;
    }
    if (idle > thresholdMs) stale.push({ sid, reason: 'idle' });
  }
  return stale;
}
