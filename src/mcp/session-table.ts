// MCP 세션 표 — 머리 `mcp-session-id` 로 세션을 찾는 판정 한 곳(M5 · 리포트 #2211 "3차 코드 점검" · 11-12).
//
// 옛 표(src/index.ts transports · sessionMeta)는 일반 객체(`Record = {}`)라 머리 값 `__proto__` · `constructor` · `toString` 이
// Object.prototype 의 것을 "있는 세션"으로 읽었다. 지금까지는 bindingMismatch(undefined, …)(src/auth/mcp-gate.ts)가 **우연히 던져**
// 500 HTML(스택이 본문에) + error 로그 스택(log(EV) 규칙 밖 · 줄 상한 없음)으로 끝났고, 0b994e0(11-05 · 2a-1 ④) 전에는 그 자리에서
// lastReqAt · agentId 를 Object.prototype 에 썼다(프로세스 전체 객체 오염 — 그 검사를 `bound?.kind` 로 "고치면" 다시 열린다).
// 격리 허브 실측(11-12): 넷 × POST · GET · DELETE 모두 500 · 무작위 UUID = 404 JSON.
//
// 이제 두 겹:
//   ① 표는 프로토타입이 없다(sessionTable) — 상속된 이름이 아예 없다
//   ② 머리 값은 허브가 준 꼴(randomUUID — 소문자 8-4-4-4-12)이고 표 **자신의** 칸이어야 한다(knownSession)
// 아니면 무작위 UUID 와 같은 "모르는 세션" 길(POST · GET 404 · DELETE 400 — src/mcp/session-reject.ts)로 간다.
// 시험 = test/mcp-session-table.test.ts(판정 · 표 · index.ts 배선).

/** 허브가 주는 세션 id 꼴 — `randomUUID()`(소문자 hex · 8-4-4-4-12). 클라이언트는 받은 값을 그대로 돌려보낸다. */
export const SESSION_ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 세션 표 — 프로토타입 없는 객체(`__proto__` · `constructor` 같은 상속 이름이 없다 · Object.keys · entries · for…in 은 그대로). */
export function sessionTable<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

/** 머리의 세션 id 가 이 표에 있는 세션인가 — 문자열이 아니거나 · 허브가 준 꼴이 아니거나 · 표 자신의 칸이 아니면 false(= 모르는 세션). */
export function knownSession(table: Record<string, unknown>, sid: unknown): sid is string {
  return typeof sid === 'string' && SESSION_ID_SHAPE.test(sid) && Object.hasOwn(table, sid);
}
