import type { FastifyReply, FastifyRequest } from 'fastify';
import { db } from '../db';
import { writeGen } from '../db/schema';
import { inArray } from 'drizzle-orm';
import { computeEtag, isNotModified } from './etag';
import { requestLang } from './req-lang';
import { BUILD } from '../util/build-info';
import { countCheap304 } from './req-log';
import { log } from '../util/log';
import { EV } from '../util/log-events';

// 싼 변경 토큰 — **본문을 만들지 않고** "안 바뀌었다"를 판정한다.
//
// ── 왜 있나 (2026-09-18 직접·직렬 재측정) ──────────────────────────────────
// 3단계의 조건부 GET(ETag)은 **네트워크만** 아꼈다. ETag 가 본문의 sha1 이라 해시를 내려면
// 응답을 일단 다 만들어야 하고, 그래서 **304 를 돌려줄 때도 서버는 전액을 낸다**:
//   GET /agents/:id/conversations  200 79ms / **304 72ms**   (763,986B)
//   GET /agents?workspace=         200 105ms / **304 92ms**  (20,076B)
//   GET /agents/:id/entries        200 18ms / **304 18ms**   (615,858B)
//   GET /workspaces/summary        200 35ms / **304 45ms**
//   GET /context?workspace=        200 3ms  / **304 3ms**
// Explorer 는 5초마다 묻고 실제 이벤트는 시간당 약 2건이다 — **720번 중 약 718번이 "안
// 바뀌었다"를 말하기 위해 전액을 쓴다.**
//
// ⚠️ 인계문서에 적혀 있던 `0.287s·0.225s·0.207s`(합 0.72초 = 한 코어 14%)는 **동시 부하
//    아래에서 잰 지연**이었다. 허브는 REST+MCP 가 한 프로세스라 세 요청이 서로를 기다린다.
//    위 수치는 직렬·단독으로 다시 잰 것이고, 한 주기 합은 **0.093초**(≈ 한 코어의 1.9%)다.
//    ⇒ 고칠 값은 있지만 **7.7배 작다.** 숫자를 옮겨적지 말고 다시 재라.
//
// ── 왜 MAX(id)+COUNT 가 아니라 DB 세대 카운터인가 ──────────────────────────
// 후보였던 "MAX(id)+COUNT 선검사"는 **변이를 못 본다** — `message_targets.status`
// pending→read, `entries.status` active→acked, `shared_context.value` 덮어쓰기는 행 수도
// 최대 id 도 바꾸지 않는다. 표마다 "가변 컬럼이 무엇인가"를 손으로 열거하는 방식은 **하나만
// 빠뜨리면 화면이 영원히 낡는다**(예외도 로그도 없다 — 조용한 실패). 그래서 세는 자리를 DB
// 안(트리거, drizzle/0025)으로 옮겼다. `search_fts` 동기화와 같은 결이다.
//
// ── 무엇을 쓰면 안 되나 ────────────────────────────────────────────────────
// ⛔ **DB 밖 입력이 섞인 응답에는 이걸 물리지 마라.** 토큰은 "DB 가 안 바뀌었다"만 말한다.
//    feature-guides 응답은 git(HEAD·작업트리)에서 freshness 를 read-time 계산하므로 DB 가
//    가만히 있어도 내용이 바뀐다 — 그런 라우트는 **본문 해시 ETag 를 그대로 둔다**.
//    `Date.now()`·환경변수·파일시스템을 읽는 응답도 같다.
//    · 시계로 빠진 목록(2026-10-23): `GET /tech`(검토일 지남 = 오늘 UTC 날짜) · `GET /workspaces/:ws/reports`
//      (멈춤? = 지금 시각과의 ms 차 · 다시 볼 날 지남 = 오늘 현지 날짜) — DB 가 가만히 있어도 표시가 뒤집힌다.
//    · env 는 다르다 — 프로세스가 사는 동안 바뀌지 않고, 바꾸려면 재기동이라 토큰의 `build` 가 이미 갈린다.
//      그래도 `GET /files` 는 **적용된 상한 값**을 identity 에 넣는다(시험이 env 를 바꿔도 거짓 304 가 없게).

/**
 * 세대를 세는 표. **이 목록과 drizzle 의 트리거(`0025_write_gen.sql` · `0035_write_gen_dashboard_lists.sql`)가
 * 짝이다** — 한쪽만 늘리면 조용히 안 듣는다. `test/change-token.test.ts` 가 표마다 실제로 쓰기를 해서
 * gen 이 오르는지 확인한다(그 테스트가 이 짝을 강제하는 유일한 수단이다).
 * 대시보드 쪽 짝 = `hub-ui/src/live/changes.ts` 의 같은 이름 목록(`hub-ui/test/live-policy.test.ts` 가 대조).
 */
export const WATCHED_TABLES = [
  'workspaces',
  'agents',
  'messages',
  'message_targets',
  'entries',
  'shared_context',
  'flow_nodes',
  'flow_edges',
  // 0035 — Reports · Tech · Files 목록(그 전엔 5초 · 15초 고정 폴링이었다)
  'reports',
  'report_status',
  'report_favorites',
  'tech_nodes',
  'tech_categories',
  'tech_node_categories',
  'tech_usage',
  'hub_files',
  'hub_file_versions',
  // 관리 탭 2단계(drizzle/0047) — 이용 통계 · 오류 · 경고 집계(5분 창마다 한 번 쓴다)
  'usage_daily',
  'log_issues_5m',
  // Kanban (drizzle/0050) — the board reads the cards; events are always written with a card change in the same transaction
  'kanban_cards',
  // 관리 탭 3단계(drizzle/0048) — 파일 꼬리표(Files 목록이 싣는다 · 사람만 대시보드에서 쓴다)
  'hub_file_tags',
  // 리포트 대분류(drizzle/0049 · 기획 #2785) — Reports 목록이 싣는다(문서에 고른 대분류 · 옛 문서 분류 넣기)
  'report_categories',
  // Kanban boards (drizzle/0051) — a member or event change touches the board row in the same transaction
  'kanban_boards',
  // Scenarios (drizzle/0055) — a new version changes the scenario's row in the same transaction; versions and objects never change
  'scenarios',
] as const;

export type WatchedTable = (typeof WATCHED_TABLES)[number];

/**
 * 토큰 문자열 조립 — **순수**.
 *
 * `build` 를 섞는 이유: 배포로 응답 **모양**이 바뀌어도 DB 는 가만히 있을 수 있다. 그때
 * 토큰이 그대로면 브라우저가 캐시한 옛 모양을 계속 쓴다(우리 캐시가 아니라 클라이언트 캐시라
 * 우리가 지울 수도 없다). 프로세스 기동 시각을 섞으면 **재기동이 곧 무효화**다 — src 변경은
 * 재기동을 요구하므로 이 축이 배포를 정확히 덮는다.
 *
 * 표 이름순으로 정렬해 조립한다 — 호출부가 넘긴 순서가 토큰을 가르면, 같은 응답에 두 개의
 * 태그가 생겨 절감이 조용히 반이 된다.
 */
export function formatChangeToken(
  identity: string,
  gens: ReadonlyArray<readonly [string, number]>,
  build: string,
): string {
  const sorted = [...gens].sort((a, b) => a[0].localeCompare(b[0]));
  return `${build}|${identity}|${sorted.map(([n, g]) => `${n}=${g}`).join(',')}`;
}

/** 한 번만 경고한다(요청마다 찍으면 로그를 덮는다 — "로그는 churn 0" 원칙). */
const warned = new Set<string>();
function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  log(EV.rest.tokenFailOpen, { message });
}

/**
 * 요청한 표들의 세대를 읽는다. 하나라도 행이 없으면 **null** — 판정할 근거가 없다는 뜻이다.
 *
 * ⚠️ 행이 없을 때 "0" 으로 채우면 **모든 요청이 같은 토큰**을 받아 낡은 304 를 영구히 준다.
 * 그건 화면이 조용히 멈추는 실패다. 그래서 근거가 없으면 판정을 포기하고(fail-open) 본문
 * 해시 ETag 로 되돌아간다 — 성능만 잃고 정확성은 잃지 않는다.
 */
export function readGenerations(
  tables: readonly WatchedTable[],
): ReadonlyArray<readonly [string, number]> | null {
  const byName = selectGenerations(tables);
  if (byName === null) return null;
  const out: Array<readonly [string, number]> = [];
  for (const t of tables) {
    const gen = byName.get(t);
    if (gen === undefined) {
      warnMissing(t);
      return null;
    }
    out.push([t, gen]);
  }
  return out;
}

/**
 * 감시자(`src/sse/change-watch.ts`)용 — **있는 행만** 돌려준다. 표 자체가 없으면 null.
 *
 * ⚠️ 감시자가 `readGenerations` 를 쓰면 행 하나만 없어도 null 이라 **모든 표의 이벤트가 멎는다**.
 * 감시 대상을 늘린 코드(0035)가 그 마이그레이션 전 DB 에서 뜨면 — pm2 resurrect · 재부팅 · 옛 백업으로
 * 되돌리기는 마이그레이션과 무관하게 일어난다 — 옛 8표의 화면까지 60초 안전망으로 떨어진다.
 * 감시자는 "바뀌었다"만 말하고 "안 바뀌었다"를 보증하지 않으므로 없는 표를 빼고 읽어도 거짓이 안 생긴다
 * (그 표를 보는 화면은 안전망으로 산다). ⛔ `notModified` 에는 쓰지 마라 — 거기선 빠진 표 = 거짓 304 다.
 */
export function readAvailableGenerations(
  tables: readonly WatchedTable[],
): ReadonlyArray<readonly [string, number]> | null {
  const byName = selectGenerations(tables);
  if (byName === null) return null;
  const out: Array<readonly [string, number]> = [];
  for (const t of tables) {
    const gen = byName.get(t);
    if (gen === undefined) warnMissing(t);
    else out.push([t, gen]);
  }
  return out;
}

function selectGenerations(tables: readonly WatchedTable[]): Map<string, number> | null {
  let rows: { name: string; gen: number }[];
  try {
    rows = db
      .select()
      .from(writeGen)
      .where(inArray(writeGen.name, tables as unknown as string[]))
      .all();
  } catch (e) {
    // ⚠️ **표 자체가 없을 수 있다.** drizzle/0025 를 적용하기 전에 새 코드가 먼저 뜨는 순서는
    // 실제로 가능하다 — pm2 가 워킹트리를 그대로 배포하고(이번 달 세 번), resurrect·재부팅이
    // 마이그레이션과 무관하게 일어난다. 옛 백업으로 되돌린 DB 도 같다. 그때 500 을 내면
    // **최적화가 대시보드를 통째로 죽인다**. 판정을 포기하고 3단계(본문 해시)로 되돌아간다.
    // ⛔ `search.ts` 가 색인 부재를 503 으로 밝히는 것과는 다른 판단이다 — 거기서 못 하는 것은
    //    사용자가 요청한 **검색**이고, 여기서 못 하는 것은 요청하지 않은 **최적화**다.
    //    부재를 결과로 위장하는 것이 아니므로 조용히 되돌아가도 되고, 대신 한 줄 남긴다.
    warnOnce('write_gen', `write_gen 을 읽을 수 없다 (${(e as Error).message}) — 조건부 GET 이 본문 해시로 되돌아간다`);
    return null;
  }
  return new Map(rows.map((r) => [r.name, r.gen] as const));
}

/** 조용히 느려지지 않게 한 줄 남긴다 — 마이그레이션이 안 적용된 상태의 유일한 신호다. */
function warnMissing(t: string): void {
  warnOnce(t, `write_gen row missing: ${t} — 본문 해시로 되돌아간다(drizzle/0025 · 0035 적용 여부 확인)`);
}

/**
 * 라우트가 **무거운 일을 시작하기 전에** 부른다. true 면 응답은 이미 304 로 정해졌고,
 * 라우트는 아무것도 만들지 않고 즉시 반환해야 한다.
 *
 * `identity` = 같은 표를 보더라도 응답을 가르는 것 전부(경로·에이전트 id·쿼리 파라미터).
 * ⚠️ 여기에 파라미터를 빠뜨리면 **다른 요청이 서로의 304 를 받는다** — 예를 들어 limit 을
 * 빼면 `?limit=5` 가 200건짜리 응답의 태그로 304 를 받는다. 넣는 것은 **적용된 값**이다
 * (요청값이 아니라 클램프 후 값 — 그게 응답을 결정한다).
 *
 * 호출 순서: **404 판정 뒤, 무거운 조회 앞.** 없는 에이전트에 태그를 달면 안 되고, 조회를
 * 먼저 하면 아낄 것이 없다.
 */
export function notModified(
  req: FastifyRequest,
  reply: FastifyReply,
  identity: string,
  tables: readonly WatchedTable[],
): boolean {
  const gens = readGenerations(tables);
  if (gens === null) return false; // 근거 없음 → 3단계(본문 해시) 그대로
  // 응답 글은 요청 언어를 따른다(다국어 2단계) — 언어가 다르면 태그도 다르게(한국어는 옛 태그 그대로 — 배포 뒤 첫 요청도 304)
  const lang = requestLang(req);
  const etag = computeEtag(formatChangeToken(lang === 'ko' ? identity : `${identity}|lang=${lang}`, gens, BUILD.startedAt));
  reply.header('etag', etag);
  // `no-cache` = "캐시해도 되지만 반드시 재검증하라". 이게 없으면 조건부 요청이 아예 안 온다.
  reply.header('cache-control', 'no-cache');
  if (!isNotModified(req.headers['if-none-match'], etag)) return false;
  reply.code(304);
  countCheap304();
  return true;
}
