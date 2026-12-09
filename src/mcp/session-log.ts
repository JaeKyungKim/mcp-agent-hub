// MCP 세션 진단 로그의 **판정만** — 순수 함수(타이머·transport·소켓 무관).
//
// ── 왜 분리했나 ────────────────────────────────────────────────────────────
// `index.ts` 의 5분 setInterval 안에 인라인으로 두면 **테스트가 사실상 불가능**하다.
// 그 자리에 있던 판정이 2026-08-14 사고(살아 있는 세션을 idle 로 오인)를 아무도 못 잡게
// 만들었고, 그래서 수거 판정은 `session-sweeper.ts` 로 꺼냈다. 같은 선례를 따른다.
//
// ── 무엇을 고정하나 (2026-09-17 조사) ──────────────────────────────────────
// 좀비 조사에서 로그가 답하지 못한 것이 셋이었다:
//   ① **누가 갇혔나** — SDK 의 409 줄은 `<sid>` 만 준다. 거부된 tools/call 11건의 주인을
//      추적하니 **10건이 판정불가**였다(같음 1 · 다름 0). `agentId` 는 세션이 **끝날 때만**
//      로그에 실렸기 때문이다. → `decideBind`
//   ② **살아 있는 세션이 툴을 부르고 있나** — `reqCount` 는 종료 시에만 보였다. → `reqDelta`
//   ③ **스트림을 얼마나 오래 쥐고 있나** — 요약의 숫자는 **세션 idle** 이지 스트림 나이가
//      아니었다. 건강한 세션이 ~6분마다 GET 으로 `lastReqAt` 를 갱신해 **우연히** 맞아
//      보였을 뿐이다. → `pickHeldStreams`

/** 한 세션에 대해 `Session bound` 를 찍는 횟수 상한. */
export const MAX_BIND_LOGS = 2;

export interface BindDecision {
  /** 새로 결속된 에이전트 id */
  agent: string;
  /** 직전 값(있으면 재결속) */
  was?: string;
}

/**
 * 이번 요청에서 관측한 에이전트 id 로 **로그를 찍을지** 정한다. `null` 이면 찍지 않는다.
 *
 * 규칙: 값이 **바뀔 때만** 찍고, 세션당 `max` 회까지만 찍는다.
 *
 * ⚠️ **상한이 있는 이유**: 한 세션이 여러 에이전트 id 를 번갈아 쓰면(멀티롤·오케스트레이터)
 * 매 요청이 재결속이 되어 로그가 요청 수만큼 늘어난다. 이 저장소의 "로그는 churn 0" 원칙상
 * 그건 무조건 막는다. 대신 상한을 **2** 로 둬서 최초 결속과 **재결속이 있었다는 사실**까지는
 * 남긴다 — 재결속이 잦다는 것 자체가 봐야 할 신호이므로 0 으로 막지 않는다.
 *
 * ⚠️ 호출자는 `null` 을 받아도 **`agentId` 는 갱신해야 한다**(요약이 최신 이름을 보여야 하므로).
 * 이 함수는 *찍을지*만 정하고 *저장할지*는 정하지 않는다.
 */
export function decideBind(
  observed: string | undefined,
  current: string | undefined,
  bindLogs: number,
  max: number = MAX_BIND_LOGS,
): BindDecision | null {
  if (!observed || observed === current) return null;
  if (bindLogs >= max) return null;
  return current === undefined ? { agent: observed } : { agent: observed, was: current };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5분 요약
// ─────────────────────────────────────────────────────────────────────────────

/** ms -> 사람이 읽는 길이("3h20m"). 로그 전용이라 여기 산다. */
export function fmtDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return `${m}m${rs}s`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60}m`;
}

/** 요약에 필요한 것만. index.ts 의 SessionMeta 가 이 모양을 만족한다. */
export interface ReportableSession {
  lastReqAt: number;
  reqCount: number;
  /** **직전 요약 시점의** reqCount. 델타는 여기서 나온다. */
  reqCountAtSummary: number;
  openStreams: number;
  agentId?: string;
  /** **가장 오래 쥐고 있는** GET 스트림이 열린 시각. 0→1 일 때만 찍고 →0 일 때 지운다. */
  streamOpenedAt?: number;
  /** 이미 경고한 스트림의 `streamOpenedAt`. 같은 스트림을 5분마다 다시 외치지 않으려고. */
  churnWarnedAt?: number;
}

/**
 * `Active sessions:` 의 본문. **순수** — `reqCountAtSummary` 갱신은 호출자가 한다.
 *
 * ⚠️ 왜 델타인가: 옛 요약은 `idle` 과 `stream×N` 만 보여줬다. 그런데 **idle 은 "안 부른
 * 시간"이라 "지금 일하고 있나"를 못 답한다** — 스트림 재연결만으로도 idle 이 0 이 되기
 * 때문이다(GET 이 lastReqAt 를 갱신한다). 그래서 살아 있는 세션이 실제로 **툴을 부르고
 * 있는지**를 볼 곳이 로그 어디에도 없었다(백로그 ②). 절대값은 세션이 여태 한 일,
 * 델타는 **직전 5분에 한 일**이다.
 *
 * 형식: `<agent|sid8>=<idle>/req=<n>[(+<d>)][/stream×<N>(<나이>)]`
 *
 * ⚠️ **스트림 나이는 idle 과 다르다.** 옛 요약은 `stream×1` 옆에 idle 만 뒀는데, 건강한
 * 세션이 ~6분마다 GET 을 새로 열어 `lastReqAt` 를 갱신하므로 **우연히** 스트림 나이처럼
 * 보였을 뿐이다. 스트림이 half-open 으로 굳으면 둘이 갈라진다 — 그때가 정확히 보고 싶은
 * 순간이다.
 */
export function formatActiveSessions(meta: Record<string, ReportableSession>, now: number): string {
  return Object.entries(meta)
    .map(([sid, m]) => {
      const delta = m.reqCount - m.reqCountAtSummary;
      return (
        `${m.agentId ?? sid.slice(0, 8)}=${fmtDuration(now - m.lastReqAt)}` +
        `/req=${m.reqCount}${delta > 0 ? `(+${delta})` : ''}` +
        `${m.openStreams > 0 ? `/stream×${m.openStreams}${m.streamOpenedAt ? `(${fmtDuration(now - m.streamOpenedAt)})` : ''}` : ''}`
      );
    })
    .join(', ');
}

/** 한 줄에 싣는 툴 이름 수 상한 — 57개 전부 실으면 줄이 너무 길어진다. */
export const MAX_CALL_ENTRIES = 20;

/**
 * 직전 창에 **허브에 도달한** tools/call 집계 한 줄. 호출이 없으면 `null`(줄을 안 찍는다).
 *
 * ⚠️ 왜 낱개로 안 찍나: 성공한 호출을 한 줄씩 찍으면 로그가 요청 수만큼 늘어난다
 * ("로그는 churn 0"). 반대로 **아무것도 안 찍으면** "그 시각 tools/call 이 허브에 닿았나"를
 * 못 답한다 — 2026-09-17 좀비 조사에서 영향받은 에이전트에게 물어야 했던 증거가 정확히
 * 그것이었고, 허브 자신도 답할 수 없었다. 집계는 그 둘 사이다.
 *
 * ⚠️ 이 수는 **세션이 살아 있어 핸들러까지 간 호출**만 센다. 거부(400)는 따로 찍히므로
 * 두 줄을 맞춰 보면 "닿았는데 실패"와 "닿지도 못함"이 갈린다.
 */
export function formatCallCounts(
  counts: Record<string, number>,
  maxEntries: number = MAX_CALL_ENTRIES,
): string | null {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return null;
  const total = entries.reduce((n, [, c]) => n + c, 0);
  const shown = entries.slice(0, maxEntries);
  const rest = entries.length - shown.length;
  return (
    `total=${total} — ${shown.map(([t, c]) => `${t}=${c}`).join(', ')}` +
    `${rest > 0 ? `, +${rest} more` : ''}`
  );
}

/**
 * 정상 스트림 교체 주기의 상한. 이 시간 넘게 **같은 스트림을 쥐고 있으면** 한 줄 경고한다.
 *
 * 값의 근거는 추론이 아니라 실측이다(2026-09-17, 3일치 · 종료된 스트림 1,789건):
 * 중앙값 **360초**(정확히 6분) · 5~6분 구간 **94.8%** · **7~10분 구간 0건** · 10분 초과 4.3%.
 * 분포에 빈틈이 있어서 7분과 10분이 **같은 집합**을 고른다 — 즉 이 임계는 값에 둔감하다.
 *
 * ⚠️ **이건 불변식이 아니라 클라이언트에 대한 사실**이다 — 클라이언트가 주기를 바꾸면 같이
 * 낡는다. 그래서 **기본값만 여기 두고 덮어쓰기는 호출부에서** 한다(`MCP_STREAM_CHURN_MS`).
 * 이 모듈에 `process.env` 를 들이면 순수성이 깨지고 테스트가 환경에 따라 흔들린다
 * (`session-sweeper.ts` 의 `STALE_SESSION_MS` 와 같은 분업).
 * ⚠️ **오경보가 있다**: 10분을 넘겨 쥐었다가 **정상 종료**한 스트림이 4.3% 있었고, 그 정체는
 * 아직 안 갈랐다. 그래서 이 줄은 **경고**이지 결함 판정이 아니다.
 *
 * ⭐ **2026-10-29 07:25 에 낡았다**(11-02 확인): 그때 올린 SDK 1.32.2 가 GET 스트림에 15초마다 keep-alive 주석을 쓴다
 * (`DEFAULT_SSE_KEEP_ALIVE_MS`) → Claude Code 의 6분 교체가 사라졌다(닫힘 줄 하루 약 2,000 → 15 · 10-29 ~ 11-02 닫힌 117 중
 * 49 가 10분 넘게 살았다 · 34 는 1시간 넘게). 이제 건강한 스트림이 몇 시간씩 산다 — 죽은 피어는 쓰기가 실패해 닫힌다
 * (재전송 시간 초과 · TCP keepalive). 그래서 줄(`mcp.stream_held`)은 **정보**로 내렸다(소유자). 판정은 그대로 둔다 — 5분
 * Active sessions 줄의 스트림 나이와 함께 "그 세션이 언제부터 붙어 있었나"를 보는 기록이다.
 */
export const STREAM_CHURN_MS = 7 * 60 * 1000;

export interface HeldStream {
  sid: string;
  agentId?: string;
  ageMs: number;
}

/**
 * 정상 주기를 넘겨 쥐고 있는 스트림. **아직 경고 안 한 것만** 돌려준다(세션당 한 번).
 *
 * 순수 — 호출자가 찍은 뒤 `churnWarnedAt = streamOpenedAt` 으로 표시한다.
 *
 * ⛔ **좀비가 "태어나는 순간"은 못 잡는다** — 피어가 FIN 없이 사라지면 서버 쪽에서는
 * **아무 일도 일어나지 않는다**. 사건이 아니라 사건의 부재라서 찍을 시각 자체가 없다.
 * 잡을 수 있는 것은 **부재가 비정상이 된 시점**뿐이고, 요약 주기가 5분이므로 지연 상한도
 * 5분이다. 그게 이 축의 현실적 상한이다.
 */
export function pickHeldStreams(
  meta: Record<string, ReportableSession>,
  now: number,
  windowMs: number = STREAM_CHURN_MS,
): HeldStream[] {
  const held: HeldStream[] = [];
  for (const [sid, m] of Object.entries(meta)) {
    if (m.openStreams <= 0 || m.streamOpenedAt === undefined) continue;
    if (m.churnWarnedAt === m.streamOpenedAt) continue;
    const ageMs = now - m.streamOpenedAt;
    if (ageMs > windowMs) held.push({ sid, agentId: m.agentId, ageMs });
  }
  return held;
}

/**
 * `GET stream closed` 줄의 까닭(B5 · 10-20). 옛 줄은 늘 `(client disconnect)` 였다 — 클라이언트가 닫았는지(정상 · FIN)
 * 소켓이 오류로 끊겼는지 가를 수 없어 TCP keepalive(src/util/dual-port.ts)가 반쯤 열린 스트림을 정리했는지 셀 수 없었다.
 * 커널이 keepalive 프로브에 응답을 못 받으면 읽기가 오류로 끝난다 — 코드는 OS 마다 다르다: **Windows(허브 PC) = `ECONNRESET`**
 * (10-20 실측 test/reconnect/half-open-wsl.ts — 경로를 죽인 뒤 약 40초) · 리눅스 = `ETIMEDOUT`.
 * ⛔ **코드만 적는다 — "피어가 사라졌다 · keepalive" 라고 단정하지 않는다**(10-21). 옛 문구 `peer gone — …(keepalive · RST)` 는
 * Claude Code 의 정상 교체까지 정리로 셌다 — Claude Code 는 GET 스트림을 RST 로 닫아 ECONNRESET 이 된다(B5 배포 뒤 ECONNRESET
 * 206 중 197 이 나이 290~370초 · 157 은 10초 안에 다시 엶). 가르는 것은 나이(닫힘 줄의 age=)와 같은 세션이 곧 다시 여는가다.
 * 순수 — `code` 는 그 스트림 소켓의 오류 코드(없으면 클라이언트가 정상으로 닫은 것 · FIN).
 */
export function streamCloseReason(code: string | undefined): string {
  if (!code) return 'client disconnect';
  if (code === 'ECONNRESET') return 'reset — ECONNRESET';
  if (code === 'ETIMEDOUT') return 'timeout — ETIMEDOUT';
  return `socket error ${code}`;
}

/**
 * `GET stream closed` 한 줄 — 까닭 + **그 스트림의 나이**(10-21 · B5 후속). 까닭 코드만으로는 정상 교체와 정리를 못 가른다
 * — B5 배포 뒤 닫힘 251 중 ECONNRESET 206, 그중 197 이 나이 290~370초 = Claude Code 의 정상 교체(GET 스트림을 RST 로
 * 닫는다)였다. 나이는 **이 요청이 연 때부터**다(세션 칸의 `streamOpenedAt` 은 가장 오래된 스트림이라 겹치면 다르다).
 * 순수.
 */
export function streamClosedLine(
  sessionId: string,
  code: string | undefined,
  ageMs: number,
): string {
  return `[MCP] GET stream closed: ${sessionId} (${streamCloseReason(code)} · age=${fmtDuration(ageMs)})`;
}
