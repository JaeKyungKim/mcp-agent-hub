// 엔트리 한 건의 크기 — **인수자가 받을 수 없는 엔트리를 만들지 않는다**(2026-10-23 · 백로그 #1429 §07).
//
// 왜(2026-10-21 16:41 실례 · 허브 로그 · 엔트리 904건 실측):
//   · team_a 에이전트의 create_entry #873(칸 합 44,204자 · pointers 만 32,974자)이 **저장됐는데**, 엔트리를 통째로
//     되돌려주는 응답이 45,410자라 응답 예산 가드(src/tools/response-budget.ts)가 `response_too_large` 로 바꿨다.
//     가드는 핸들러가 끝난 뒤에 재므로 쓰기는 이미 된 뒤다 — 에이전트는 실패로 보고 list_entries 로 #873 을 찾았지만
//     get_entry 도 45,267자로 못 읽어, 2분 안에 #874 · #875 를 다시 썼다. 그 사이 #873 은 active 였다 —
//     인수자가 get_latest 를 불렀다면 인계를 통째로 못 받았다(get_latest 는 한 단 더 들여써 45,624자).
//   · 같은 role 의 엔트리 p90 21k · 최대 45k 자 · 30k 넘는 것 3건(10-23) — 드물지 않게 다가간다.
//
// 규칙:
//   ① create_entry 는 **저장하기 전에** 이 엔트리를 돌려줄 응답 중 가장 큰 모양(get_latest 의 한 단 더 들여쓴 꼴 ·
//      인수 확인 칸까지 찬 꼴 · create_entry 자신의 안내 칸)을 재고, 한도를 넘으면 `entry_too_large` 로 거절한다 —
//      **쓰기 0**(다시 불러도 중복이 생기지 않는다). 한도 안이면 예전과 같다(응답 바이트까지).
//      넘는 호출은 예전에도 호출자에게 오류로 보였다(저장만 되고) — 바뀌는 것은 "저장되지 않는다"뿐이다.
//   ② 아직 모르는 인수자 ID 자리는 넉넉히(ACKER_ID_ROOM) · entry_id 는 가장 긴 수로 잰다 — 그래서 한도 바로 밑의
//      좁은 띠(약 0.5%)는 예전엔 저장됐어도 이제 거절된다. 그 엔트리는 나중에 인수 확인 뒤 get_latest 로 못 받았을 것이다.
//   ③ 그래도 한도를 넘는 엔트리(①보다 먼저 저장된 #873 · 나중에 한도를 낮췄을 때)를 돌려주는 툴(get_entry · get_latest ·
//      ack_entry)은 **줄여 싣는다**(`fitEntry`) — 한도 안이면 예전 응답 그대로(바이트), 넘으면 칸마다 앞부분
//      (요약 1,000자 · 항목 160자) + `too_large` · `rendered_size` · `limit` · `field_sizes`(원래 크기) · `note`.
//      그래도 넘으면(항목이 수천 개) 본문 칸을 비우고 크기만. 통째로 보내 아무것도 못 받게 하느니 무엇이 있는지를 준다 —
//      list_entries 의 목록 줄과 같은 결. 저장된 본문은 그대로다(전문 = 대시보드).
// ⚠️ 한도는 불변식이 아니라 **클라이언트에 대한 사실**이라 get_report · list_entries 와 같은 값(`REPORT_SAFE_CHARS`).
import { REPORT_SAFE_CHARS, renderedSize } from '../reports/store';
import { FIT_TEXT_HEAD, ROW_TEXT_HEAD } from '../tools/response-budget';
import { tr } from '../i18n';

export const ENTRY_SAFE_CHARS = REPORT_SAFE_CHARS;

/** 본문 칸 — 한 번 쓰면 안 바뀐다(DB 트리거 entries_body_immutable). */
export const ENTRY_BODY_FIELDS = ['summary', 'decided', 'pending', 'next_actions', 'pointers'] as const;

/** 인수 확인(acked_by)에 들어올 수 있는 에이전트 ID 자리 — 라이브 최장 60자(10-23)의 두 배 남짓. */
export const ACKER_ID_ROOM = 128;

/** 칸마다 JSON 으로 실었을 때의 글자 수(따옴표 · 이스케이프 포함 · 들여쓰기 빼고) — 무엇을 줄일지 고르는 근거. */
export function bodyFieldSizes(e: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of ENTRY_BODY_FIELDS) out[k] = JSON.stringify(e[k] ?? null).length;
  return out;
}

/** 이 엔트리가 앞으로 가장 크게 실릴 때의 꼴 — 가장 긴 번호 · 대체된 상태 · 인수 확인 칸이 찬 채. */
export function worstCaseEntry<T extends Record<string, unknown>>(e: T): T {
  return {
    ...e,
    entry_id: Number.MAX_SAFE_INTEGER,
    status: 'superseded',
    acked_at: new Date(0).toISOString(),
    acked_by: 'x'.repeat(ACKER_ID_ROOM),
  };
}

// 한 건짜리 응답의 머리 — 요약 = 맨 위 글 칸 · 항목 = 목록 줄 긴 글(정본 = src/tools/response-budget.ts · 그쪽 fitRecord 와 같은 결 · #2211 §06 G2)
export const FIT_SUMMARY_HEAD = FIT_TEXT_HEAD;
export const FIT_ITEM_HEAD = ROW_TEXT_HEAD;

/** 코드포인트 단위로 앞 n자 — 서로게이트 쌍(이모지)을 반으로 자르지 않는다. 잘랐으면 끝에 '…'. */
function head(s: string, n: number): string {
  const chars = [...s];
  return chars.length > n ? chars.slice(0, n).join('') + '…' : s;
}
const headAny = (v: unknown, n: number) => (typeof v === 'string' ? head(v, n) : head(JSON.stringify(v) ?? 'null', n));

/** 항목 하나 — 번호가 붙은 항목(src/entries/items.ts)은 번호를 남기고 안의 글만 앞부분으로 */
const headItem = (x: unknown): unknown =>
  x !== null && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string'
    ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' ? head(v, FIT_ITEM_HEAD) : v]))
    : headAny(x, FIT_ITEM_HEAD);

/** 본문 칸을 앞부분만 — 배열은 항목마다 · 포인터 객체는 열쇠마다(열쇠는 그대로). */
function headBody(e: Record<string, unknown>): Record<string, unknown> {
  const items = (v: unknown) => (v == null ? v : Array.isArray(v) ? v.map(headItem) : headAny(v, FIT_ITEM_HEAD));
  const p = e.pointers;
  return {
    summary: typeof e.summary === 'string' ? head(e.summary, FIT_SUMMARY_HEAD) : e.summary,
    decided: items(e.decided),
    pending: items(e.pending),
    next_actions: items(e.next_actions),
    pointers:
      p != null && typeof p === 'object' && !Array.isArray(p)
        ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, headAny(v, FIT_ITEM_HEAD)]))
        : items(p),
  };
}

export interface FittedEntry {
  mode: 'full' | 'head' | 'sizes';
  /** 본문째 실었을 때의 크기 */
  fullSize: number;
  payload: unknown;
}

/**
 * 엔트리 한 건을 받을 수 있는 크기로 — `wrap` = 그 툴의 응답 모양(get_latest 는 `{…, entry}` · get_entry 는 그대로).
 * ① 한도 안이면 `wrap(entry)` 그대로 ② 넘으면 칸마다 앞부분 ③ 그래도 넘으면 본문 칸 null + 크기만.
 * 순수 함수 — DB · 시계를 안 읽는다.
 */
export function fitEntry(
  entry: Record<string, unknown>,
  wrap: (e: Record<string, unknown>) => unknown,
  limit = ENTRY_SAFE_CHARS,
): FittedEntry {
  const legacy = wrap(entry);
  const fullSize = renderedSize(legacy);
  if (fullSize <= limit) return { mode: 'full', fullSize, payload: legacy };
  const sizes = bodyFieldSizes(entry);
  const shaped = (body: Record<string, unknown>, how: string) =>
    wrap({
      ...entry,
      ...body,
      too_large: true,
      rendered_size: fullSize,
      limit,
      field_sizes: sizes,
      note:
        tr`이 엔트리는 본문째 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — ${how}` +
        tr`(field_sizes = 칸마다 원래 크기). 저장된 본문은 그대로입니다 — 전문은 대시보드 Explorer › Handoffs.`,
    });
  const headed = shaped(headBody(entry), tr`칸마다 앞부분만 실었습니다(요약 ${FIT_SUMMARY_HEAD}자 · 항목 ${FIT_ITEM_HEAD}자)`);
  if (renderedSize(headed) <= limit) return { mode: 'head', fullSize, payload: headed };
  const bare: Record<string, unknown> = Object.fromEntries(ENTRY_BODY_FIELDS.map((k) => [k, null]));
  bare.summary = typeof entry.summary === 'string' ? head(entry.summary, FIT_SUMMARY_HEAD) : entry.summary;
  return { mode: 'sizes', fullSize, payload: shaped(bare, tr`항목이 많아 앞부분으로도 넘어 요약 앞 ${FIT_SUMMARY_HEAD}자와 칸 크기만 실었습니다`) };
}

/** 거절 안내 — 가장 큰 칸을 짚는다. */
export function entryTooLargeMessage(size: number, limit: number, sizes: Record<string, number>): string {
  const [bigKey, bigN] = Object.entries(sizes).sort((a, b) => b[1] - a[1])[0];
  return (
    tr`이 엔트리는 ${size.toLocaleString()}자라 인수자가 get_latest 로 받을 수 없습니다(허브 응답 한도 ${limit.toLocaleString()}자 — ` +
    tr`넘으면 통째로 보내지 않는다) — 저장하지 않았습니다(쓰기 0 · 다시 불러도 중복이 생기지 않는다). 가장 큰 칸 = ${bigKey} ${bigN.toLocaleString()}자. ` +
    tr`긴 자료는 리포트(register_report) · 공유 자료(set_context) · 파일(request_file_upload)에 두고 엔트리에는 그 번호 · 키만 적어 다시 부르세요.`
  );
}
