// 받은편지함 확인 — **개수만** 답한다 (2026-10-06 · 소유자 합의). REST `GET /agents/:id/inbox`.
//
// ── 왜 따로 두나 (2026-10-05 하루 실측 · 로그 mcp-hub-out__2026-10-06_00-00-01.log) ──────────
// 에이전트들이 메시지가 왔는지 루프로 확인한다. 그날 `read_messages` 가 534회로 툴 호출의 67.9% 였고,
// 루프를 돈 것은 Claude Code 가 아니라 **에이전트가 짠 파이썬 스크립트**였다(`client=hub_mcp`·`hub_mcp.py`,
// `ua=Python-urllib/3.11`). 스크립트는 확인할 때마다 MCP 세션을 새로 열고 닫지 않았다 — 하루 434세션이
// 전부 요청 3개(initialize·initialized·tools/call)로 끝나 1시간 뒤 스위퍼가 치웠고, 동시 세션이 평균 32·
// 최대 98, 그 세션들의 줄이 그날 로그 5,079줄 중 1,726줄(34%)이었다.
// `read_messages` 는 확인용으로 무겁다: 부를 때마다 `touchAgent`(agents 쓰기 → 열린 대시보드를 깨운다) +
// 0건이어도 immediate 트랜잭션(쓰기 락) + 있으면 **읽음 처리까지** 한다 — 스크립트가 본문을 에이전트에게
// 안 넘기면 메시지가 조용히 사라진 것처럼 보인다.
//
// ── 계약 ─────────────────────────────────────────────────────────────────────────────
// - **읽기만 한다** — 쓰기·트랜잭션·락·MCP 세션 없음(test/inbox.test.ts 가 준비된 SQL 과, 다른 연결이 쓰기
//   락을 쥔 동안에도 기다리지 않고 답하는지로 확인한다 — 트랜잭션은 SQL 기록에 안 잡힌다).
// - ⛔ `touchAgent` 를 부르지 않는다 — "온라인" 은 실제로 일하는 에이전트라는 뜻이고, 확인만 도는 루프는
//   그게 아니다(소유자 2026-10-06 "갱신 하지 않아도 괜찮습니다").
// - 없는 id 는 null(→ 404) — 0 으로 위장하지 않는다. 오타 난 id 로 "0건" 을 영원히 기다리게 된다.
//   **지운 id 도 같다**(delete_agent 의 soft delete · 리포트 #2211 메시지-4 · 11-14) — 지운 에이전트 앞으로는 새 메시지가 오지 않는다(배달이
//   거절한다) · 그 전엔 status 를 안 봐 pending 0 을 영원히 답했다(위 "0 으로 위장"과 같은 꼴). 404 라 생존 신호도 안 적는다(라우트).
// - 새로 드러나는 것 없음 — 안 읽은 개수는 이미 `GET /agents` 의 `unreadCount` 로 공개돼 있다. 본문·보낸
//   이는 안 준다(인증 때 헤더 토큰 ↔ 경로 id 대조로 강화 — 백로그 #189 와 같은 방향).
import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { agents, messageTargets } from '../db/schema';
import { inKo, tr } from '../i18n';

export interface Inbox {
  agentId: string;
  /** 아직 안 읽은 수 = `read_messages` 기본 모드가 지금 부르면 받아 갈 수. 1 이상일 때만 부르면 된다. */
  pending: number;
  /**
   * 이 에이전트 앞으로 온 가장 최근 메시지 id(**읽음 여부 무관**) — 없으면 null. `last_n` 으로 읽는 루프는
   * 상태를 안 바꿔 `pending` 이 안 줄어드므로, 이 값이 바뀌었는지로 새 메시지를 본다.
   */
  latestMsgId: number | null;
}

/** 경로 자리표시 — 안내문은 접속 순간에 만들어서 누가 붙었는지 모른다(신원은 첫 툴 호출에 온다). 글의 언어 = tr(src/i18n). */
export const agentIdPlaceholder = (): string => tr`<내 에이전트 ID>`;
/** 한국어로 굳힌 자리표시(시험 · 견줌 · inboxUrl 이 알아보는 값) — 글을 낼 때는 agentIdPlaceholder() · inboxPlaceholderUrl() */
export const AGENT_ID_PLACEHOLDER = inKo(agentIdPlaceholder);

/** `restBase` = 클라이언트가 쓸 REST 주소(`src/files/store.ts` 의 restBase — 파일 보관소와 같은 규칙). */
export function inboxUrl(restBase: string, agentId: string): string {
  const id = agentId === AGENT_ID_PLACEHOLDER ? agentId : encodeURIComponent(agentId);
  return `${restBase}/agents/${id}/inbox`;
}

/** 자리표시를 실은 주소(서버 안내문 · 루트 색인) — 그 언어의 자리표시를 인코딩하지 않는다 */
export function inboxPlaceholderUrl(restBase: string): string {
  return `${restBase}/agents/${agentIdPlaceholder()}/inbox`;
}

/**
 * 한 문장 · 두 하위 질의(2026-11-12 · 리포트 #2211 중-11 · drizzle/0043) — 둘을 한 집계에 두면(옛 꼴) 어느 색인을 골라도 그
 * 에이전트가 받은 행을 **전부** 걸었다(받은 2,877 건 사본 0.9ms). 하위 질의는 따로 계획된다: pending = (to_agent_id, status)
 * 의 pending 범위만 · latest = (to_agent_id, message_id) 끝 한 번(MAX) — 사본 0.08ms. 한 문장이라 두 수는 같은 순간의 값이다
 * (옛 꼴과 같다 · 트랜잭션 없이).
 */
export function readInbox(agentId: string): Inbox | null {
  // message_id 가 없는 행은 안 센다 — read_messages 는 messages 와 inner join 해서 받는다. 개수가 그것과 갈라지면
  // "1건 있다 → 불렀더니 0건" 이 영원히 반복된다(라이브엔 그런 행이 0건 — FK 가 존재를 보장한다).
  // ⚠️ 그 거르개를 `message_id IS NOT NULL` 로 쓰지 마라 — SQLite 가 그것을 (to_agent_id, message_id) 의 범위로 써서 그 색인을
  //    고르고 받은 행을 다 걷는다(사본 0.07 → 0.7ms). COUNT(message_id) 가 같은 수를 센다(NULL 은 안 센다) · MAX 도 NULL 을 안 본다.
  const row = db
    .select({
      id: agents.id,
      status: agents.status,
      pending: sql<number>`(SELECT COUNT(${messageTargets.messageId}) FROM ${messageTargets} WHERE ${messageTargets.toAgentId} = ${agentId} AND ${messageTargets.status} = 'pending')`,
      latest: sql<
        number | null
      >`(SELECT MAX(${messageTargets.messageId}) FROM ${messageTargets} WHERE ${messageTargets.toAgentId} = ${agentId})`,
    })
    .from(agents)
    .where(eq(agents.id, agentId))
    .get();
  if (!row || row.status === 'deleted') return null;
  return { agentId: row.id, pending: row.pending ?? 0, latestMsgId: row.latest ?? null };
}

/** inbox 응답의 모양 — 기다리는 법(WAIT_HOWTO)과 서버 안내문의 사실 줄(INBOX_FACTS)이 같은 글을 쓴다. */
export const inboxReplyFact = (): string => tr`응답 {"pending": N, "latestMsgId": M} — 개수만 답하고 쓰기·읽음 처리·MCP 세션이 없습니다.`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용) */
export const INBOX_REPLY_FACT = inKo(inboxReplyFact);

/**
 * 서버 안내문의 inbox 사실 줄(2026-11-14 · 리포트 #2201 ② — 안내문 · 툴 설명은 무엇을 · 언제만 · 쓰는 법은 플러그인 스킬).
 * WAIT_HOWTO 의 404 · 5xx 와 같은 사실을 지시 없이 — 둘이 다른 말을 하지 않는지는 test/inbox.test.ts 가 본다.
 */
export const inboxFacts = (): string =>
  tr`${inboxReplyFact()} 없는 ID 는 HTTP 404 {"error": ...}(0건이 아닙니다) · 연결 실패·5xx 는 일시 오류입니다.`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용) */
export const INBOX_FACTS = inKo(inboxFacts);

/**
 * 기다리는 법 — `read_messages` 빈 응답(next_check.how)·루트 색인이 같은 문장을 쓴다(둘이 다른 말을 하지 않게).
 * ⛔ 응답 칸의 값이라 바이트를 바꾸지 않는다(11-14 · 서버 안내문만 사실 줄 INBOX_FACTS 로 — 시험이 옛 글과 대조).
 * 404 문장(2026-10-07): 성공 모양만 알려 줬더니 에이전트 스크립트가 `.get("pending", 0)` 으로 없는 ID 의 404 를
 * "0건" 으로 읽어 시간 초과까지 조용히 기다렸다(proj-x wait_inbox.sh). 고친 사본은 거꾸로 본문의 "error" 칸만 보고
 * 허브의 일반 오류(5xx)까지 "없는 ID" 로 끝냈다 — 그래서 둘을 HTTP 상태로 가르라고 같이 적는다.
 */
export const waitHowto = (): string =>
  tr`read_messages 를 반복해서 부르지 말고 이 주소를 GET 하세요(curl 로 충분합니다). ` +
  `${inboxReplyFact()} ` +
  tr`pending 이 1 이상일 때만 read_messages 를 부르세요. ` +
  tr`없는 ID 면 HTTP 404 {"error": ...} 입니다 — 0 으로 읽지 말고 멈추세요(연결 실패·5xx 는 잠시 뒤 다시).`;
/** 한국어로 굳힌 같은 글(시험 · 견줌용 — 응답 값은 waitHowto()) */
export const WAIT_HOWTO = inKo(waitHowto);
