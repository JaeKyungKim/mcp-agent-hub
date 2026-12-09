// 세션으로 이어지지 못한 요청의 거부 응답 — **상태 코드가 곧 클라이언트의 복구 신호**다.
//
// 규격(MCP Streamable HTTP): 세션 id 가 **없는** 요청은 400, **모르는**(끝났거나 서버가 잊은) 세션 id 는
// 404 — 404 를 받은 클라이언트는 세션 id 없이 새 initialize 를 보내야 한다. 이 허브는 둘 다 400 을 줬고,
// 그 차이가 운영을 갈랐다: 데스크톱 앱 채팅이 허브에 붙는 다리 `npx mcp-remote`(0.14.3)는 **404 에만**
// 재초기화한다(`isSessionExpired = status === 404 && sessionId`). 400 이면 옛 세션을 쥔 채 오류를 그대로
// 흘려, 허브 재기동·부재 뒤 **모든 호출이 영구 실패**했다(09-10·17·19 운영의 `Error: mcp-remote: Error
// POSTing…` — 2026-09-30 격리 재현. 같은 실험에서 404 로 바꾸자 재기동 뒤 첫 호출부터 복구, 60초 부재
// 뒤에도 복구). Claude Code 2.1.284 는 400·404 둘 다 재초기화+재시도한다(2026-09-29 격리 실험 C·C′).
//
// ⛔ 문구의 `No valid session ID` 를 지우지 마라 — Claude Code 는 **문구로** 판정한다
// (`/Server not initialized|No valid session ID|Mcp-Session-Id header is required/`). 상태로 판정하는
// 클라이언트와 문구로 판정하는 클라이언트를 **둘 다** 살리려고 404 에도 같은 문구를 싣는다.
// ⚠️ 운영 로그에서 "거부된 그 초에 새 세션이 뜨는" 모양은 Claude Code 의 복구가 아니라 에이전트가 직접 짠
// **폴백 스크립트**였다(discover 탐침 없음 · `streams=0`). 그 스크립트가 **상태 400 에만** 반응하도록 짜여
// 있으면 이 404 로 재초기화를 못 한다 — ubuntu_22 는 "어느 응답이든 재연결" 확인, 나머지는 미확인.
// 옛 주석은 이 자리에서 두 번 틀렸다 — "클라이언트가 재초기화한다"(08-14 이전)도 "스스로 낫지 않는다"
// (09-29 이전)도 반쪽이었다. 둘 다 **어느 클라이언트인지**를 안 봤다.

/** POST 거부 — JSON-RPC 오류 본문. */
export interface PostRejection {
  status: 400 | 404;
  body: { jsonrpc: '2.0'; error: { code: number; message: string }; id: null };
}

/** POST 가 세션으로 이어지지 못했을 때. `hadSid` = 요청에 `mcp-session-id` 헤더가 있었나(있는데 모르면 404). */
export function rejectPost(hadSid: boolean): PostRejection {
  if (hadSid) {
    return {
      status: 404,
      body: {
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Session not found: No valid session ID' },
        id: null,
      },
    };
  }
  return {
    status: 400,
    body: {
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Bad Request: No valid session ID' },
      id: null,
    },
  };
}

/**
 * 세션 없이 온 `server/discover` — Claude Code(2.1.296 ~ 309 실측)가 initialize 전에 먼저 묻는 탐침이다. 거절(400)되면 곧바로
 * initialize 한다(10-29 ~ 11-02 97건 모두 이어서 붙었다) → 거절 줄은 정보(`mcp.discover_probe`)로 찍고 경고로 세지 않는다(11-02 소음 조정).
 * 응답은 그대로 400 — 바꾸는 것은 로그 수준뿐이다. 세션 id 를 실은 거절 · 다른 메서드는 여전히 경고(`mcp.post_rejected`).
 */
export function isDiscoverProbe(hadSid: boolean, method: string | undefined): boolean {
  return !hadSid && method === 'server/discover';
}

/**
 * GET(SSE 스트림) 거부 — 본문은 평문. POST 와 같은 판정이다.
 * ⚠️ Claude Code 는 GET 거부로는 재초기화하지 않는다(2번 시도 뒤 `leaving transport up`) — 복구는 **다음 POST**
 * 가 거부를 받을 때 일어난다(실험 D).
 */
/**
 * 세션 없이 온 GET(SSE 스트림) — 데스크톱 앱의 다리 `npx mcp-remote` 가 전송을 고를 때 initialize 전에 찔러 보는 탐침이다.
 * 10-07 ~ 11-04 세션 없는 GET 거절 124 중 123 이 5초 안에 같은 IP 의 initialize 로 이어졌다(122 = client=mcp-remote-fallback-test).
 * → 거절 줄은 정보(`mcp.get_probe`)로 찍고 경고로 세지 않는다(11-04 소음 조정 · 소유자 "탐침도 내리고 닫기"). 응답은 그대로 400.
 * 세션 id 를 실은(모르는) GET 거절은 여전히 경고(`mcp.get_rejected`) — 재기동 · 수거 뒤 다시 붙는 신호다.
 */
export function isGetProbe(hadSid: boolean): boolean {
  return !hadSid;
}

export function rejectGet(hadSid: boolean): { status: 400 | 404; text: string } {
  return hadSid
    ? { status: 404, text: 'Session not found: No valid session ID' }
    : { status: 400, text: 'Invalid or missing session ID' };
}
