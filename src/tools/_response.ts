// Single source of truth for MCP tool responses.
//
// Every tool returns one text block whose JSON body is either a success payload
// (ok) or the uniform error envelope { error: <code>, message, ...extra } (err).
// `error` is a STABLE MACHINE CODE (snake_case); `message` is the human-readable
// explanation; `extra` carries any structured context (ids, counts, an HTTP-ish
// `status`, etc.).
//
// Centralising this stops the three historical error shapes from drifting apart
// again — { error: <sentence> } / { error: <code>, message } /
// { error: <code>, status, message }. New tools gate through ok()/err(), and the
// required `code` argument forces every error to be machine-addressable.
//
// Consumers are agents (LLM) reading the JSON — both fields are informative — so
// this is an internal contract, not a public wire format.
//
// err() 결과는 MCP 의 툴 실패 표시 `isError: true` 를 단다(2026-11-07 · 리포트 hub-directory-readiness 04 절) — 그 전에는
// ok() 로 감싸 성공 결과처럼 나가 클라이언트 · 사용 통계가 실패로 못 셌다. 본문(글 덩어리 하나)은 예전과 바이트까지 같다 —
// 허브 안의 판정(response-budget.ts toolErrorCode · notice-layer.ts)과 스크립트가 본문 머리를 본다. ok() 에는 그 칸이 없다.

/** Wrap a JSON-serialisable payload as an MCP text tool-result. */
export function ok(payload: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }] };
}

/** Uniform error envelope. `code` is a stable snake_case machine code; `message`
 *  is human-readable; `extra` merges structured context (e.g. { status: 404 }) into the body.
 *  The result carries `isError: true` — the body text is the same bytes ok() would make. */
export function err(code: string, message: string, extra?: Record<string, unknown>) {
  return { ...ok({ error: code, message, ...extra }), isError: true as const };
}
