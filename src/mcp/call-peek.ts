// JSON-RPC 본문에서 **진단용 최소 정보만** 뽑는다. 순수 함수 — DB·소켓 무관.
//
// ── 왜 있나 (2026-08-14 실사용 사고) ────────────────────────────────────────
// 보고된 주 증상이 *"send_message 가 한동안 실패한다"* 였는데, 허브 로그는
// **어느 툴이 거부됐는지 한 번도 말하지 않았다**:
//     [MCP] POST rejected: missing/invalid session_id (ip=…, hadSid=true)
// 그래서 "무엇이 실패했나"를 로그에서 확인할 방법이 없었고, 진단이 세 번 헛돌았다.
// 에이전트 id 도 없어 `192.0.2.210` 이 어느 에이전트인지 매핑할 수단이 아예 없었다.
//
// ── 무엇을 뽑지 **않는가** 가 이 모듈의 절반이다 ──────────────────────────
// 이 저장소에는 "details 통째 로깅 금지(값 발췌 유출)" 규칙이 있다(2026-08-11, 관문 거부
// 로그에서 값이 샐 뻔했다). 그래서 인자에서는 **알려진 id 필드 3종만** 꺼내고 나머지는
// 쳐다보지 않는다. 값·키 이름·워크스페이스도 안 뽑는다. test/call-peek.test.ts 가 고정한다.

/** 로그 한 조각의 길이 상한 — 긴 문자열로 로그를 밀어내지 못하게. */
export const MAX_PEEK_CHARS = 64;

/** 인자에서 꺼내는 **유일한** 필드들. 순서 = 우선순위(실사용 빈도: 28 / 5 / 3). */
const AGENT_ID_FIELDS = ['from_agent_id', 'agent_id', 'owner_id'] as const;

export interface CallPeek {
  method?: string;
  /** method === 'tools/call' 일 때만 */
  tool?: string;
  agent?: string;
}

/**
 * 로그에 넣기 전에 안전하게 — 제어문자 제거(로그 줄 위조 방지) + 길이 상한.
 *
 * ⚠️ 정규식을 쓰지 않는다. 처음엔 문자 클래스로 썼는데 소스에 **제어문자가 날것으로** 박혀
 * 파일이 바이너리로 취급됐다(`git`·`grep` 이 텍스트로 안 봄). 코드포인트 비교는 소스에
 * 제어문자를 한 글자도 넣지 않으면서 같은 일을 한다.
 */
export function safe(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  let out = '';
  for (const ch of v) {
    const cp = ch.codePointAt(0) ?? 0;
    out += cp < 0x20 || cp === 0x7f ? ' ' : ch;
    if (out.length >= MAX_PEEK_CHARS) break;
  }
  const cleaned = out.trim();
  return cleaned ? cleaned.slice(0, MAX_PEEK_CHARS) : undefined;
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/**
 * 본문에서 method / tool / agent 만 뽑는다. **어떤 입력에도 던지지 않는다** —
 * 거부 경로(본문이 무엇이든 들어올 수 있는 자리)에서 불리기 때문이다.
 */
export function peekCall(body: unknown): CallPeek {
  const b = asRecord(body);
  if (!b) return {};

  const out: CallPeek = {};
  const method = safe(b.method);
  if (method) out.method = method;

  const params = asRecord(b.params);
  if (!params) return out;

  if (method === 'tools/call') {
    const tool = safe(params.name);
    if (tool) out.tool = tool;
  }

  const args = asRecord(params.arguments);
  if (!args) return out;
  for (const f of AGENT_ID_FIELDS) {
    const agent = safe(args[f]);
    if (agent) {
      out.agent = agent;
      break;
    }
  }
  return out;
}

/** 묶음에서 엿보는 원소 상한 — 이상한 본문이 요청 하나로 엿보기를 수만 번 돌리지 못하게(본문 상한 16MB 안 · 넘는 원소는 SDK 만 본다) */
export const MAX_BATCH_PEEK = 256;

/**
 * JSON-RPC 본문의 메시지들 — **묶음(배열)이면 원소마다**(리포트 #2211 뼈대-9 · Q1 · 11-16 묶음 L) · 아니면 본문 하나.
 * 왜: 묶음 본문은 객체가 아니라 peekCall · callerOf 가 `{}` · undefined 로 읽었다 — 그 요청의 툴 호출 수 · 결속 · 세션 첫 신원 · 머신 생존
 * 신호 · 기동 뒤 돌아옴 · S1 이 통째로 빠졌다(묶음으로 남의 ID 를 써도 첫 신원이 안 박혔다). 거절은 하지 않는다(동작 무변경 — 묶음 거절은 400 이
 * 새로 생긴다 · Q1 은 엿보기). 빈 묶음 = 본문 하나와 같게(엿볼 것 없음 — 세션 요청 신호는 한 번 그대로). 순수 · 던지지 않는다.
 */
export function rpcMessages(body: unknown): unknown[] {
  return Array.isArray(body) && body.length > 0 ? body.slice(0, MAX_BATCH_PEEK) : [body];
}

/** `method=… tool=… agent=…` 형태의 로그 조각(빈 것은 생략 · 묶음이면 첫 원소 + `batch=N`). 앞에 ', ' 를 붙여 돌려준다. */
export function peekSuffix(body: unknown): string {
  const p = peekCall(rpcMessages(body)[0]);
  const parts = [
    p.method ? `method=${p.method}` : '',
    p.tool ? `tool=${p.tool}` : '',
    p.agent ? `agent=${p.agent}` : '',
    Array.isArray(body) ? `batch=${body.length}` : '',
  ].filter(Boolean);
  return parts.length ? `, ${parts.join(', ')}` : '';
}

// ─────────────────────────────────────────────────────────────────────────────
// 어떤 클라이언트가 붙었나
// ─────────────────────────────────────────────────────────────────────────────
//
// ── 왜 있나 (2026-09-29~30 세션 유실 조사) ─────────────────────────────────
// 같은 맥의 세 세션 중 하나만 허브에 안 붙었는데, `Session initialized` 줄은 sid·IP 만 줘서
// **어느 연결이 진짜 Claude Code 이고, 어느 것이 에이전트가 직접 짠 urllib 우회이며, 어느 것이
// 데스크톱 앱의 `mcp-remote` 다리인지**를 `server/discover` 탐침 유무로 **추정**해야 했다.
// 클라이언트 **버전**은 아예 볼 수 없었다 — 그런데 옛 버전은 허브 재기동 뒤 옛 세션을 못
// 버린다(격리 실험: 2.1.275 실패 · 2.1.284 복구). 옛 세션을 쥔 채 멈춘 클라이언트는 다시
// initialize 하지 않으므로 **거부 줄이 그 클라이언트를 볼 유일한 자리**다 — 그래서 거부 줄에도 싣는다.
//
// ── 무엇을 뽑나 ─────────────────────────────────────────────────────────────
// initialize 의 `params.clientInfo` 에서 **name·version 둘뿐** + HTTP `User-Agent`.
// capabilities·protocolVersion·그 밖의 필드는 쳐다보지 않는다(peekCall 과 같은 경계).
// 세션 시작 줄은 세션당 한 번, 거부 줄은 원래 드물다 — 로그량은 사실상 그대로다.

export interface ClientPeek {
  name?: string;
  version?: string;
  ua?: string;
}

/**
 * initialize 본문의 clientInfo(name·version)와 User-Agent 만 뽑는다. **어떤 입력에도 던지지
 * 않는다** — 거부 경로에서도 불린다. initialize 가 아닌 본문이면 User-Agent 만 돌려준다.
 */
export function peekClient(body: unknown, userAgent: unknown): ClientPeek {
  const out: ClientPeek = {};
  const ua = safe(Array.isArray(userAgent) ? userAgent[0] : userAgent);
  if (ua) out.ua = ua;

  const b = asRecord(body);
  const params = b?.method === 'initialize' ? asRecord(b.params) : undefined;
  const info = params ? asRecord(params.clientInfo) : undefined;
  if (!info) return out;

  const name = safe(info.name);
  if (name) out.name = name;
  const version = safe(info.version);
  if (version) out.version = version;
  return out;
}

/** `client=<name> <version>, ua=<User-Agent>` 로그 조각(빈 것은 생략). 앞에 ', ' 를 붙여 돌려준다. */
export function clientSuffix(c: ClientPeek): string {
  const client = [c.name, c.version].filter(Boolean).join(' ');
  const parts = [client ? `client=${client}` : '', c.ua ? `ua=${c.ua}` : ''].filter(Boolean);
  return parts.length ? `, ${parts.join(', ')}` : '';
}
