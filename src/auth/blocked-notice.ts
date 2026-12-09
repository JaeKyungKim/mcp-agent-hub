// 사람 로그인 2a-3 ④ — 막힌 연결 알림(리포트 #2484 05b 빈칸 ② · 11-17 소유자 "네, 2a-3 에 넣기" · 메인 덧붙임 ① ②).
//
// 왜: 강제 뒤 로그인 없이 오던 쪽이 막히면 — 사람 없이 혼자 도는 스크립트는 아무도 모른다(지금 알림 일곱에 맞는 것이 없다). 그래서 막힌 (주소 · 클라이언트)를
//   경고판에 올린다(대시보드 경고판 · 머리 띠). 처음엔 로그인한 세션의 툴 응답 둘째 덩어리에도 실었지만 **11-24 부터 에이전트에게 안 싣는다**
//   (notices.ts DELIVER_RULE · 소유자 "네, 표대로" — 막힌 쪽은 로그인이 없어 당사자 세션이 없고, 남의 세션에 실으면 혼란만).
// 언제: /mcp 의 머리 없는 401(mcp-gate.ts headless — X-Hub-Auth 401 · 틀린 토큰 401 은 아니다: 로그인 중이거나 다른 알림이 이미 있다) ·
//   셸 쓰기의 none 401(shell-auth.ts). 클라이언트 = 401 시점에 아는 것 — /mcp POST 의 initialize clientInfo.name › User-Agent › '?'.
// 거름(메모리 먼저 · Q9): 같은 (주소 · 클라이언트)는 **허브 현지 하루 첫 번만** raiseNotice 한 번 = DB 쓰기 한 번(401 이 쏟아져도) · 이미 열린 같은 대상이면
//   부분 UNIQUE 가 0 으로(되풀이 0) · 확인(사람)했으면 다음 날 첫 번에 새 줄 · 상한 = 한 주소 하루 클라이언트 5 · 전체 하루 200(UA 를 바꿔 가며 쏟는 쪽이
//   경고판 · DB 를 못 채우게 · 넘으면 그날 한 번 정보 줄). 재기동이면 거름이 비어 한 번 더 시도(열린 줄이면 DB 0).
// 풀림: 같은 (주소 · 클라이언트)가 로그인한 갈래로 붙으면(index.ts — initialize · shell-auth.ts — script · device · ops) — 먼저 읽어(부분 UNIQUE 색인) 열린 줄이
//   있을 때만 UPDATE. 대상이 (주소 · 클라이언트)인 까닭 = 한 주소의 한 기기가 로그인해도 같은 주소의 막힌 스크립트 알림은 남아야 한다(PLAN ④-b).
// 싣기 = 없음(notices.ts DELIVER_RULE blocked_conn = none · 11-24) · severity high 는 그대로(띠 · 배지의 셈) · 묶음 글(주소마다 한 줄 · notices.ts noticeBlock)은 남겨 둔다.
// ⛔ 던지지 않는다(401 길 한가운데) · 글은 정보만 · 주소는 끝자리만 · 비밀 0.
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { hubNotices } from '../db/schema';
import { peekClient } from '../mcp/call-peek';
import { normalizeIp } from '../util/client-ip';
import { localDate } from '../util/local-time';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { noticeText, oneLine, raiseNotice, resolveNotices, type NoticeTarget } from './notices';

/** 한 주소 하루 클라이언트 상한 · 전체 하루 상한 */
export const BLOCKED_PER_IP_DAY = 5;
export const BLOCKED_PER_DAY = 200;
const CLIENT_MAX = 60;

let day = '';
const seen = new Set<string>();
const perIp = new Map<string, number>();
let total = 0;
let capped = false;
/** 시험 — raiseNotice 를 부른 수(DB 쓰기 시도) */
let raises = 0;

/** 401 시점의 클라이언트 — initialize 의 clientInfo.name › User-Agent › '?'(60자 · 제어 문자 → 빈칸) */
export function blockedClientOf(body: unknown, userAgent: unknown): string {
  const p = peekClient(body, userAgent);
  return oneLine(p.name ?? p.ua ?? '', CLIENT_MAX) || '?';
}

/** 알림 대상 — (주소 · 클라이언트) · ref = `<주소> <클라이언트>`(주소엔 빈칸이 없다 — 첫 빈칸으로 가른다 · noticeBlock) */
export function blockedTarget(ip: string, client: string): NoticeTarget {
  return { kind: 'conn', ref: `${normalizeIp(ip)} ${client}`.slice(0, 200) };
}

/** 막힌 연결 하나 — 그날 그 (주소 · 클라이언트)의 첫 번이면 알림을 연다(true) · 아니면 아무것도 안 한다 ·
 *  shellRoute = 셸 쓰기 경로 · readRoute = 읽기 셋 경로(3단계 ② · read-auth.ts) · 둘 다 없으면 /mcp */
export function noteBlockedConnection(o: { ip: string; client: string; shellRoute?: string; readRoute?: string }, now = new Date()): boolean {
  try {
    const d = localDate(now.getTime());
    if (d !== day) {
      day = d;
      seen.clear();
      perIp.clear();
      total = 0;
      capped = false;
    }
    const ip = normalizeIp(o.ip);
    const client = oneLine(o.client, CLIENT_MAX) || '?';
    const key = `${ip}\t${client}`;
    if (seen.has(key)) return false;
    const n = perIp.get(ip) ?? 0;
    if (n >= BLOCKED_PER_IP_DAY || total >= BLOCKED_PER_DAY) {
      if (!capped) {
        capped = true;
        log(EV.auth.blockedNoticeCapped, { ip, perIp: BLOCKED_PER_IP_DAY, perDay: BLOCKED_PER_DAY });
      }
      return false;
    }
    seen.add(key);
    perIp.set(ip, n + 1);
    total++;
    raises++;
    const via = o.shellRoute ? { kind: 'shell' as const, route: o.shellRoute } : o.readRoute ? { kind: 'read' as const, route: o.readRoute } : null;
    raiseNotice({ kind: 'blocked_conn', target: blockedTarget(ip, client), text: noticeText.blockedConn(client, ip, via, now.getTime()) }, now);
    return true;
  } catch (e) {
    log(EV.auth.noticeFailed, { what: 'raise blocked_conn', message: errorMessage(e) });
    return false;
  }
}

/** 로그인한 갈래로 붙음 — 그 (주소 · 클라이언트)의 열린 막힌 연결 알림을 푼다(열린 줄이 있을 때만 쓴다) · 푼 수 */
export function resolveBlockedConnection(ip: string, client: string, now = new Date()): number {
  try {
    const t = blockedTarget(ip, oneLine(client, CLIENT_MAX) || '?');
    const open = db
      .select({ id: hubNotices.id })
      .from(hubNotices)
      .where(and(eq(hubNotices.kind, 'blocked_conn'), eq(hubNotices.targetKind, t.kind), eq(hubNotices.targetRef, t.ref), isNull(hubNotices.resolvedAt), isNull(hubNotices.ackedAt)))
      .get();
    return open ? resolveNotices(['blocked_conn'], t, now) : 0;
  } catch (e) {
    log(EV.auth.noticeFailed, { what: 'resolve blocked_conn', message: errorMessage(e) });
    return 0;
  }
}

/** 시험 — 메모리 거름을 비운다 · raise 셈 */
export function resetBlockedForTest(): void {
  day = '';
  seen.clear();
  perIp.clear();
  total = 0;
  capped = false;
  raises = 0;
}
export const blockedRaiseCount = (): number => raises;
