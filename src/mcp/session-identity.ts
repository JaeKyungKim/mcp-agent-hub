// MCP 세션이 **처음 밝힌** 에이전트 — 파일 보관소가 "같은 세션에서 남의 id 를 적는" 우회를 거부하는 근거.
// ⭐ 읽는 쪽은 신원 해석기(src/auth/principal.ts) 하나다 — 툴이 `sessionAgent` 를 직접 부르지 않는다(판단 자리를 하나로 ·
//    test/principal.test.ts 의 정적 게이트가 고정).
//
// 신원은 아직 자기신고(`from_agent_id`)다(인증은 향후 일괄 작업 — 소유자 결정 2026-10-01). 그래도 한 세션이
// 처음엔 B 로 일하다가 파일 툴에서만 "A 다"라고 적는 것은 막을 수 있다. 실측(2026-10-01 · 보존 로그 14일):
// 세션 결속 290건 중 신원을 한 번이라도 바꾼 세션 0건(`Session bound … (rebind` 0줄 — decideBind 는 첫 변경을
// 반드시 찍는다). 즉 정상 사용엔 마찰이 없다.
//
// ⛔ 고정에 쓰는 것은 **호출자 자신을 뜻하는 필드만**이다 — 모든 툴의 `from_agent_id`(거르기 칸인 `list_reports` 는 빼고 —
//    아래 FILTER_ONLY_TOOLS · 2a-2 ④)와 `read_messages` 의 `agent_id`(자기 수신함). call-peek.ts 는 진단용이라 `agent_id`·`owner_id` 도 보는데, 그건 **대상** 에이전트일
//    수 있다(`get_session_summary(agent_id=남)`) — 그걸로 고정하면 남의 신원이 세션에 박힌다.
// 막지 못하는 것: 세션을 직접 새로 열어(urllib 등) 처음부터 남의 id 로 붙는 의도적 위장 — 인증의 몫이다.

/** 신원 문자열 상한 — 이상한 본문이 맵을 부풀리지 못하게. */
const MAX_ID_CHARS = 200;

const pinned = new Map<string, string>();

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

const idOf = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() && v.length <= MAX_ID_CHARS ? v.trim() : undefined;

/**
 * `from_agent_id` 가 호출자가 아니라 **거르기 칸**인 툴 — 남의 ID 를 적어도 되는 자리(2a-2 ④ · 11-06 조사):
 * `list_reports` 의 from_agent_id = "이 에이전트가 등록한 리포트만". 호출자로 읽으면 남의 리포트를 거를 때 세션 첫 신원(파일 툴의
 * identity_mismatch 근거) · 머신 잠금 생존 신호 · 기동 뒤 돌아옴 · S1 이 **남의 ID** 를 센다. 자기 것을 찾는 흔한 쓰임은 다른 툴 호출로
 * 이미 고정된다. 새 툴이 from_agent_id 를 거르기로 쓰면 여기 한 줄.
 */
const FILTER_ONLY_TOOLS: ReadonlySet<string> = new Set(['list_reports']);

/** 본문에서 **호출자 자신**을 뜻하는 에이전트 id 를 뽑는다. 순수 함수 — 어떤 입력에도 던지지 않는다. */
export function callerOf(body: unknown): string | undefined {
  const b = asRecord(body);
  if (!b || b.method !== 'tools/call') return undefined;
  const params = asRecord(b.params);
  if (typeof params?.name === 'string' && FILTER_ONLY_TOOLS.has(params.name)) return undefined;
  const args = asRecord(params?.arguments);
  if (!args) return undefined;
  return (
    idOf(args.from_agent_id) ?? (params?.name === 'read_messages' ? idOf(args.agent_id) : undefined)
  );
}

/** 세션의 첫 신원을 고정한다(이미 있으면 그대로) — 툴 핸들러가 돌기 **전에** index.ts 가 부른다. */
export function pinSessionAgent(sid: string, body: unknown): void {
  if (pinned.has(sid)) return;
  const who = callerOf(body);
  if (who) pinned.set(sid, who);
}

export function sessionAgent(sid: string | undefined): string | undefined {
  return sid ? pinned.get(sid) : undefined;
}

/** 세션이 끝나면 지운다 — 같은 sid 는 다시 안 쓰이지만 맵이 자라지 않게. */
export function forgetSession(sid: string): void {
  pinned.delete(sid);
}
