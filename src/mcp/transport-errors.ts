import { tr } from '../i18n';
// 4000 의 오류 가르기 — SDK 전송이 onerror 로 알리는 것 · Express 앞단(본문 읽기 · 라우트 예외)이 넘기는 것(리포트 #2211 뼈대-2 · 뼈대-6 · 11-14).
// 순수 함수(로거 · 서버 없음) — src/index.ts 가 수준과 응답을 고르는 데만 쓴다. 시험 = test/mcp-http-edges.test.ts(진짜 허브).

/**
 * SDK(StreamableHTTPServerTransport)의 onerror 중 **클라이언트가 보낸 요청이 틀린 것** — 그 요청에 SDK 가 이미 4xx 를 답했다(허브 고장 아님):
 * 406 Not Acceptable(Accept 에 text/event-stream 없음) · 415 Unsupported Media Type · 400 Parse error · Invalid Request · Bad Request(세션 머리
 * 없음 · 모르는 프로토콜 판). → 경고(out 로그 · Issues 에 센다). 그 전엔 모두 error 였다(7일 0 건이지만 오면 error 로그 = 진짜 고장 자리를 흐린다).
 * ⛔ 409 Conflict(같은 세션의 두 번째 GET 스트림 · 이미 열린 스트림)는 error 그대로 — 세션 조사는 error 로그부터이고 409 는 거기에만 있다
 * (docs/claude/commands.md · test/session-log.test.ts). 재생 실패 · 쓰기 실패 · 모르는 예외도 error 그대로.
 */
const CLIENT_SIDE = /^(Not Acceptable|Unsupported Media Type|Parse error|Invalid Request|Bad Request):/;
export function isClientSideTransportError(message: string): boolean {
  return CLIENT_SIDE.test(message);
}

/** Express 가 넘긴 오류의 HTTP 상태(body-parser 는 status · statusCode 를 단다) — 4xx · 5xx 가 아니면 500 */
export function httpErrorStatus(err: unknown): number {
  const e = err as { status?: unknown; statusCode?: unknown } | null | undefined;
  const s = e?.status ?? e?.statusCode;
  return typeof s === 'number' && s >= 400 && s < 600 ? s : 500;
}

/**
 * 4xx 앞단 오류의 JSON-RPC 몸(id null) — 깨진 JSON = -32700 Parse error · 그 밖(문자 집합 · 끊김 · 크기 칸)= -32600 Invalid Request.
 * 원문(body-parser 의 글 · 본문 조각)은 싣지 않는다 — 까닭 갈래(type)만.
 */
export function clientErrorBody(err: unknown): { jsonrpc: '2.0'; error: { code: number; message: string }; id: null } {
  const type = (err as { type?: unknown } | null | undefined)?.type;
  const t = typeof type === 'string' ? type : 'unknown';
  return {
    jsonrpc: '2.0',
    error:
      t === 'entity.parse.failed'
        ? { code: -32700, message: tr`Parse error: 요청 본문을 JSON 으로 읽지 못했습니다.` }
        : { code: -32600, message: tr`Invalid Request: 요청 본문을 읽지 못했습니다(${t}).` },
    id: null,
  };
}

/** 5xx 앞단 오류의 JSON-RPC 몸 — 원문 오류는 로그에만 */
export const INTERNAL_ERROR_BODY = {
  jsonrpc: '2.0',
  error: { code: -32603, message: 'Internal error: 허브 쪽 오류입니다(허브 로그에 남겼습니다).' },
  id: null,
} as const;
