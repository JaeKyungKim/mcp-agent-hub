// MCP `list_entries` 의 크기 상한 — **받을 수 있는 크기로 갈아탄다**(소유자 결정 2026-10-10 "C+B+커서 · 요약 160자").
//
// 왜(2026-10-10 라이브 실측 · 676건 · 크기 = `ok()` 가 pretty-print 한 문자 수):
//   · 기본 호출(최신 50건 본문)이 워크스페이스 단위로 team_a 362k · team_b 476k · mcp_hub 362k · team-c 253k 자 —
//     MCP 클라이언트가 결과를 통째로 거부하던 크기다(지금 판은 파일로 돌린다 — 경계 실측은 `src/reports/store.ts` 의 REPORT_SAFE_CHARS 주석).
//   · 본문 한 건이 중앙 4~9k 자 · 최대 22k 자라 4만 자에는 본문이 약 5건밖에 안 들어간다.
//   · REST 와 같은 접기(진행 중 + 14일 + 5건)를 본문째 주는 안(A)은 기각 — 바쁜 role 은 접어도 46k~213k 자이고
//     team_a 워크스페이스는 펼칠 것이 147건이라 **지금보다 커진다**(954k).
//   · 인계 #389·#390(mcp_hub)이 이미 "list_entries 는 통짜라 한도 초과 → get_entry 로 골라 읽을 것"이라고 피해 다녔다.
//
// 규칙:
//   ① 본문째 실어도 한도 안이면 **예전과 바이트까지 같은 응답**(`{workspace, count, entries}`) — 되던 호출은 그대로 된다.
//   ② 넘으면 본문 대신 **목록 줄**(번호·종류·상태·role·작성자·시각·계보·요약 앞 160자 — 실측 한 줄 약 440자 · 50줄 약 22k)
//      + `too_large`·`rendered_size`·`limit`·`note`(get_entry 로 여는 법). `get_report` 의 블록 색인과 같은 결 —
//      통째로 보내 아무것도 못 받게 하느니 "무엇이 있고 어떻게 여는지"를 준다.
//   ③ 목록 줄도 넘치면(limit 200 등) 한도에서 자르고 `truncated` + `next_before_id`. **조용히 자르지 않는다.**
//   ④ 최소 1줄은 싣는다 — 0줄이면 next_before_id 가 제자리라 이어 받기가 영원히 돈다.
// ⛔ 어떤 엔트리를 돌려주는지(필터 · 최신순 · limit)는 바꾸지 않는다 — 한 건에 얼마나 담는지만 바꾼다.
//    14일 접기는 REST(대시보드) 몫이다(`src/entries/fold.ts`).
// ⚠️ 한도는 불변식이 아니라 **클라이언트에 대한 사실**이라 get_report 와 같은 값(`REPORT_SAFE_CHARS` env)을 쓴다 —
//    두 툴이 다른 경계를 믿을 이유가 없다.
import { REPORT_SAFE_CHARS, renderedSize } from '../reports/store';
import { ROW_TEXT_HEAD } from '../tools/response-budget';
import { tr } from '../i18n';

/** 목록 줄의 요약 머리 — 목록 줄 긴 글의 정본(ROW_TEXT_HEAD · 소유자 10-10 "요약 160자")에서 가져온다(#2211 §06 G2). */
export const ENTRY_SUMMARY_HEAD = ROW_TEXT_HEAD;
export const LIST_SAFE_CHARS = REPORT_SAFE_CHARS;

/** 본문째 직렬화한 엔트리(`serializeEntry`)에서 목록 줄이 쓰는 칸. 나머지 칸은 본문이다. */
export interface FullEntry {
  entry_id: number;
  kind: string;
  status: string | null;
  to_role: string;
  from_agent_id: string | null;
  created_at: string | null;
  supersedes_id: number | null;
  summary: string | null;
  [k: string]: unknown;
}

export interface EntryRow {
  entry_id: number;
  kind: string;
  status: string | null;
  to_role: string;
  from_agent_id: string | null;
  created_at: string | null;
  supersedes_id: number | null;
  summary: string | null;
}

/** 요약 앞부분 — 코드포인트 단위(서로게이트 쌍 · 이모지를 반으로 자르지 않는다) · 잘랐으면 '…'. MCP 목록 줄과 REST 목록 줄이 같이 쓴다. */
export function summaryHead(summary: string | null, head = ENTRY_SUMMARY_HEAD): string | null {
  const chars = [...(summary ?? '')];
  return chars.length > head ? chars.slice(0, head).join('') + '…' : summary;
}

export function entryRow(e: FullEntry, head = ENTRY_SUMMARY_HEAD): EntryRow {
  return {
    entry_id: e.entry_id,
    kind: e.kind,
    status: e.status,
    to_role: e.to_role,
    from_agent_id: e.from_agent_id,
    created_at: e.created_at,
    supersedes_id: e.supersedes_id,
    summary: summaryHead(e.summary, head),
  };
}

/** REST(대시보드) 목록이 싣는 칸 — 본문 칸(decided · pending · next_actions · pointers)은 없다. */
export interface RestEntryLight {
  id: number;
  workspaceId: string;
  kind: string;
  fromAgentId: string | null;
  toRole: string;
  summary: string | null;
  status: string | null;
  supersedesId: number | null;
  createdAt: string | null;
  ackedAt: string | null;
  ackedBy: string | null;
}

/**
 * REST `GET /agents/:id/entries`(기본 · `?month=`) 의 목록 줄 — 10-28 소유자 "목록은 요약만, 본문은 펼칠 때".
 * 화면 목록은 요약 두 줄만 그리고 본문은 팝업에서만 쓰는데 본문째 실어 가장 무거운 role 이 800KB 였다(본문 칸 = 약 80%).
 * 요약은 MCP 목록 줄과 같은 머리 · 본문 = `GET /entries/:id?workspace=`(src/entries/read.ts — MCP get_entry 와 같은 조회).
 */
export function restEntryRow(e: RestEntryLight): RestEntryLight {
  return { ...e, summary: summaryHead(e.summary) };
}

export interface ShapedList {
  mode: 'full' | 'rows';
  /** 본문째 실었을 때의 크기 — 모드 판정의 근거 */
  fullSize: number;
  /** 실제로 내보내는 응답의 크기 */
  size: number;
  payload: Record<string, unknown>;
}

/**
 * `full` = 최신순 · 최대 limit 건(본문째) · `hasMore` = limit 너머에 같은 조건의 엔트리가 더 있는가(limit+1 로 조회).
 * 순수 함수 — DB·시계·env 를 안 읽는다(한도는 인자로).
 */
export function shapeEntryList(args: {
  workspace: string;
  full: readonly FullEntry[];
  hasMore: boolean;
  safeChars?: number;
}): ShapedList {
  const { workspace, full, hasMore } = args;
  const safe = args.safeChars ?? LIST_SAFE_CHARS;

  // ① 예전 응답 그대로 — 칸을 하나도 더하지 않는다(바이트까지 같아야 "되던 호출은 그대로").
  const legacy = { workspace, count: full.length, entries: full };
  const fullSize = renderedSize(legacy);
  if (fullSize <= safe) return { mode: 'full', fullSize, size: fullSize, payload: legacy };

  // ② 목록 줄 · ③ 넘치면 뒤를 자른다 · ④ 최소 1줄
  const rows = full.map((e) => entryRow(e));
  const build = (k: number) => {
    const cut = k < rows.length;
    const next = cut || hasMore ? rows[k - 1].entry_id : null;
    return {
      workspace,
      count: k,
      mode: 'rows' as const,
      too_large: true as const,
      rendered_size: fullSize,
      limit: safe,
      truncated: cut,
      next_before_id: next,
      note:
        tr`본문째 보내면 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${safe.toLocaleString()}자) — ` +
        tr`본문 대신 목록 줄을 줍니다(요약은 앞 ${ENTRY_SUMMARY_HEAD}자). ` +
        tr`본문은 get_entry(entry_id=<번호>, workspace="${workspace}") 로 한 건씩 여세요. ` +
        (next !== null ? tr`더 오래된 것 이어 받기: 같은 조건 + before_id=${next}. ` : '') +
        tr`role·kind·status 로 좁히거나 limit 을 줄이면 본문째 받을 수 있습니다.`,
      entries: rows.slice(0, k),
    };
  };
  // 한도 안에 드는 가장 큰 k — 줄 수가 많아야 200 이라 이분 탐색 몇 번이면 된다.
  let lo = 1;
  let hi = rows.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (renderedSize(build(mid)) <= safe) lo = mid;
    else hi = mid - 1;
  }
  const payload = build(lo);
  return { mode: 'rows', fullSize, size: renderedSize(payload), payload };
}
