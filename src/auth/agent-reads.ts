// 에이전트 열람 기록(G5 의 에이전트 몫 · 사람 로그인 3단계 ② D · 계획 리포트 #2584 06 절 Q4 · drizzle/0046 · 11-21 소유자 "새 표 따로")
//
// 무엇 = 본문을 읽는 MCP 툴(접근 표 src/auth/access.ts 의 툴 줄 `read: true` = 아래 READ_TARGET_ARGS 의 키)이 **성공**한 것 +
// 1회용 파일 받기(첫 시도) → agent_reads 한 줄(누가 = 세션의 첫 신원 + 로그인 · 주소 / 무엇 = 툴 + 대상 / 언제).
// 사람 쪽(access-log.ts)과 같은 규칙: 같은 (로그인 · 에이전트 · 무엇 · 대상)은 10분에 한 번(메모리 · 재기동이면 처음부터 — 에이전트는
// 같은 리포트를 창을 옮겨 가며 여러 번 읽는다 · 그때마다 적으면 기록이 호출 로그가 된다).
// 30일 지난 줄은 하루 한 번 정리(retention.ts) — 30일 안 된 줄은 DB 트리거(0046 agent_reads_recent_no_delete)가 지우기를 거부한다.
// 툴 쪽 배선 = src/tools/read-log-layer.ts(등록 겹 · 성공 판정) · 받기 = src/api/routes/files.ts.
// ⛔ 본문 · 비밀은 싣지 않는다 — 대상(번호 · 키 · 검색어 앞 60자 · 파일 id 와 판)만.
// ⛔ 던지지 않는다 — 기록 실패 = error 로그 한 줄(auth.agent_read_failed) · 응답은 그대로.
// ⛔ 세션의 신원 · 로그인은 신원 해석기(principal.ts agentReaderOf)로만 읽는다.
import { db } from '../db';
import { agentReads } from '../db/schema';
import { agentReaderOf } from './principal';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

export const AGENT_READ_DEDUPE_MS = 10 * 60 * 1000;
/** 보관 기간 — ⛔ drizzle/0046 트리거의 '-30 days' 와 같아야 한다(정리가 트리거에 걸리지 않게 · test/agent-reads.test.ts 가 SQL 과 대조) */
export const AGENT_READ_RETENTION_DAYS = 30;
const MAX_KEYS = 5_000;
const seen = new Map<string, number>();

/**
 * 본문을 읽는 툴과 그 대상 칸 — 고르는 인자만(창 · 모드 칸 offset · max_chars · paths · head 등은 뺀다).
 * 사람 쪽 REST 열람 줄(리포트 · 엔트리 한 건 · 메시지 · 컨텍스트 값 · 검색 · 가이드)과 같은 자료. 목록 툴(list_*) · 요약은 뺀다(사람 쪽과 같은 결).
 * ⭐ 접근 표의 툴 줄 `read: true` 와 같은 집합 · 칸은 그 툴의 인자에 있어야 한다(test/agent-reads.test.ts).
 */
export const READ_TARGET_ARGS: Readonly<Record<string, readonly string[]>> = {
  get_report: ['id', 'workspace', 'name', 'version'],
  get_latest: ['workspace', 'role', 'kind'],
  get_entry: ['entry_id', 'workspace'],
  read_messages: ['agent_id', 'before_id'],
  get_message: ['msg_id', 'workspace'],
  get_context: ['key', 'workspace'],
  get_context_snapshot: ['key', 'workspace', 'id'],
  search_hub: ['query', 'workspace', 'scope'],
  get_feature_guide: ['workspace', 'feature_key'],
};
/** 앞 60자만 싣는 칸(사람 쪽 q 와 같다) — 나머지는 120자 */
const SHORT_ARGS = new Set(['query']);

const head = (s: string, n: number): string => Array.from(s).slice(0, n).join('');

/** 대상 글 — 'id=2584 workspace=mcp_hub' 꼴(빈 칸은 뺀다) · 본문 읽기 툴이 아니면 null */
export function toolReadTarget(tool: string, args: unknown): string | null {
  if (!Object.hasOwn(READ_TARGET_ARGS, tool)) return null;
  const keys = READ_TARGET_ARGS[tool];
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of keys) {
    const v = a[k];
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    const s = String(v);
    if (s === '') continue;
    parts.push(`${k}=${head(s, SHORT_ARGS.has(k) ? 60 : 120)}`);
  }
  return parts.join(' ');
}

export interface AgentReadRow {
  what: string;
  target: string;
  agentId: string | null;
  loginKind: string | null;
  familyId: string | null;
  deviceTokenId: string | null;
  userId: string | null;
  ip: string | null;
  client: string | null;
}

/** 한 줄 적기 — 같은 열쇠가 10분 안에 적혔으면 false(안 적음) · 적었으면 true. 던질 수 있다(부르는 쪽이 삼킨다). */
export function recordAgentRead(r: AgentReadRow, now = Date.now()): boolean {
  const who = r.familyId ?? r.deviceTokenId ?? `${r.loginKind ?? '-'}@${r.ip ?? '-'}`;
  const key = `${who}|${r.agentId ?? '-'}|${r.what}|${r.target}`;
  const last = seen.get(key);
  if (last !== undefined && now - last < AGENT_READ_DEDUPE_MS) return false;
  db.insert(agentReads)
    .values({ at: new Date(now).toISOString(), ...r })
    .run();
  // 적은 뒤에 기억한다 — 쓰기가 실패하면 다음 읽기가 다시 적어 본다
  seen.delete(key);
  seen.set(key, now);
  while (seen.size > MAX_KEYS) {
    const oldest = seen.keys().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
  return true;
}

/** 본문 읽기 툴이 성공했다(성공 판정은 부르는 쪽 — read-log-layer.ts) — 누구 = 이 MCP 세션의 첫 신원 + 로그인 */
export function noteToolRead(tool: string, args: unknown, sessionId: string | undefined, now = Date.now()): void {
  try {
    const target = toolReadTarget(tool, args);
    if (target === null) return;
    const who = agentReaderOf(sessionId);
    const l = who.login;
    recordAgentRead(
      {
        what: tool,
        target,
        agentId: who.agentId,
        loginKind: l?.kind ?? null,
        familyId: l?.familyId ?? null,
        deviceTokenId: l?.deviceTokenId ?? null,
        userId: l?.userId ?? null,
        ip: l?.ip ?? null,
        client: l?.client ?? null,
      },
      now,
    );
  } catch (e) {
    log(EV.auth.agentReadFailed, { what: tool, message: errorMessage(e) }, { err: e });
  }
}

/** 1회용 받기의 첫 시도(이어받기는 같은 받기라 안 적는다) — 누구 = 주소를 받은 에이전트 · 로그인(hub_file_tokens) · 받는 주소 */
export function noteDownloadRead(
  o: { fileId: string; version: number | null; agentId: string | null; familyId: string | null; deviceTokenId: string | null; ip: string },
  now = Date.now(),
): void {
  try {
    recordAgentRead(
      {
        what: 'download',
        target: `file=${o.fileId} v${o.version ?? '?'}`,
        agentId: o.agentId,
        loginKind: null,
        familyId: o.familyId,
        deviceTokenId: o.deviceTokenId,
        userId: null,
        ip: o.ip,
        client: null,
      },
      now,
    );
  } catch (e) {
    log(EV.auth.agentReadFailed, { what: 'download', message: errorMessage(e) }, { err: e });
  }
}

export function resetAgentReadsForTest(): void {
  seen.clear();
}
