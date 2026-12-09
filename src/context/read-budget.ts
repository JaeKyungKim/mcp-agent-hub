// get_context · get_context_snapshot 응답 예산 — **한 건짜리 읽기를 받을 수 있는 크기로**(2026-10-23 · 백로그 #1431 §01 ①).
//
// 왜: 값은 창으로 나눠 읽지만 창이 응답 한도(REPORT_SAFE_CHARS 기본 40,000)를 넘을 수 있었다 —
//   · max_chars 상한(MAX_TEXT_CHARS 100,000 · src/util/limit.ts)이 한도보다 크다 — 라이브 최대 값(10-23 읽기 전용 실측 86,947자)을
//     max_chars=100000 으로 읽으면 MCP 클라이언트가 결과를 통째로 거부했다(그때 판 — 지금 판은 5만 자를 넘으면 파일로
//     돌린다 · src/reports/store.ts). 기본 창(20,000자)도 따옴표 · 줄 바꿈 이스케이프로 불어난다.
//   · paths 예산은 압축 JSON 으로 재는데 응답은 들여쓴 JSON 이다 — 잘게 중첩된 값은 들여쓰기로 두세 배가 된다.
//   · keys_only 색인은 항목 500개까지 싣는다 — 항목이 수백 개면 이름 · 타입 · 크기만으로도 넘는다.
//   · summary(별도 칸)는 길이 상한이 없고 세 모드 모두에 통째로 실린다.
// 규칙(fitEntry · src/entries/fit.ts 와 같은 결):
//   ① 예전 응답이 한도 안이면 **그대로**(바이트까지 — 되던 호출은 그대로 된다).
//   ② 넘으면 summary 가 FIT_TEXT_HEAD 보다 길 때 앞부분 + 모드마다 싣는 양만 줄인다 —
//        기본(문자 창) · 스냅샷 = 같은 offset 에서 실을 수 있는 가장 큰 창 + next_offset(`fitWindow` · `shapeWindow`)
//        paths = 고른 순서대로 들어가는 것만 matched · 나머지는 too_large(원래 그 칸의 뜻 — 못 실은 경로 + 크기 · 그래서 paths 응답에는
//                too_large: true 를 따로 싣지 않는다)
//        keys_only = 앞 k 개 항목 + items_truncated
//      + rendered_size · limit · field_sizes(칸마다 원래 크기) · note. 그래도 넘으면 바깥 가드가 막는다.
// 순수 함수 — 무엇을 고르는지(경로 · 항목 순서)는 그대로 두고 얼마나 싣는지만 정한다.
import { RESPONSE_SAFE_CHARS, cutSummary, largestFitting, renderedSize, withBudgetMarks } from '../tools/response-budget';
import { tr } from '../i18n';

type Obj = Record<string, unknown>;
type TooLarge = { path: string; size: number };

/** summary 전문을 받는 곳 — 안내문에 싣는다 */
export const contextSummaryRest = (): string =>
  tr`대시보드 Explorer 의 Context`;

const jsonSize = (v: unknown) => JSON.stringify(v ?? null).length;

/**
 * paths 응답(`legacy` = 예전 응답 — matched · unmatched · too_large · returned_size)을 한도 안으로.
 * 고른 순서대로 실어 보고 들어가는 것만 matched 에 남긴다(pickPaths 의 예산과 같은 욕심쟁이 — 큰 것 하나가 뒤의 작은 것을 막지 않는다).
 * 바탕(아무것도 안 실은 꼴)은 모든 후보가 too_large 에 든 채로 잰다. 한 칸을 실으면 matched 에 들고(늘어나는 글자 = 그 칸을
 * matched 안 — 들여쓰기 두 단 — 에 넣은 차이 · 위로 넉넉히) too_large 에서 빠진다(줄어드는 글자 = 목록 한 줄 · 아래로 넉넉히) —
 * 그 차이(net)만큼 커진다. 작은 값은 too_large 줄보다 작아 net ≤ 0 이다 — 그런 칸은 늘 싣는다(작은 경로가 수백 개라 바탕이 한도를
 * 넘어도 하나도 못 싣는 일이 없게). 나머지는 순서대로 남은 자리에 들어가면 싣는다. 넉넉히 재므로 결과는 바탕이 들어갈 때 늘 한도 안이다.
 */
export function fitPathsResponse(legacy: Obj, unmatchedNote: string, limit = RESPONSE_SAFE_CHARS): { shaped: boolean; fullSize: number; payload: Obj } {
  const fullSize = renderedSize(legacy);
  if (fullSize <= limit) return { shaped: false, fullSize, payload: legacy };
  const matched = (legacy.matched ?? {}) as Obj;
  const before = (legacy.too_large ?? []) as TooLarge[];
  const all = Object.entries(matched).map(([path, v]) => ({ path, v, size: jsonSize(v) }));
  const total = all.reduce((n, x) => n + x.size, 0);
  const sum = cutSummary(legacy, contextSummaryRest());
  const note =
    tr`고른 항목이 응답으로 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — ` +
    tr`고른 순서대로 들어가는 것만 matched 에 싣고 나머지는 too_large 에 크기와 함께 두었습니다. ` +
    tr`too_large 의 경로는 하나씩 · 더 작은 하위 경로로 다시 받거나(keys_only 로 크기를 보고) 기본 모드의 문자 창(offset)으로 읽으세요.` +
    (unmatchedNote ? ' ' + unmatchedNote : '') +
    sum.note;
  const make = (kept: typeof all, tooLarge: TooLarge[], returned: number) =>
    withBudgetMarks(
      legacy,
      { ...sum.patch, matched: Object.fromEntries(kept.map((x) => [x.path, x.v])), too_large: tooLarge, returned_size: returned },
      { rendered_size: fullSize, limit, field_sizes: { ...sum.sizes, matched: jsonSize(matched) } },
      note,
    );
  const EMPTY_OBJ = renderedSize({ x: {} });
  const EMPTY_ARR = renderedSize({ x: [] });
  // matched 첫 칸은 정확히 diff · 둘째부터 diff − 2 · too_large 한 줄을 빼면 diff − 2 이상 줄어든다(마지막 한 줄이면 diff)
  const net = (x: (typeof all)[number]) =>
    renderedSize({ x: { [x.path]: x.v } }) - EMPTY_OBJ - (renderedSize({ x: [{ path: x.path, size: x.size }] }) - EMPTY_ARR - 2);
  const scored = all.map((x) => ({ x, net: net(x) }));
  let room = limit - renderedSize(make([], [...before, ...all.map(({ path, size }) => ({ path, size }))], total));
  for (const s of scored) if (s.net <= 0) room -= s.net; // 싣는 편이 작아지는 칸은 늘 싣는다
  const kept: typeof all = [];
  const dropped: TooLarge[] = [];
  for (const { x, net: n } of scored) {
    if (n <= 0) kept.push(x);
    else if (n <= room) {
      kept.push(x);
      room -= n;
    } else dropped.push({ path: x.path, size: x.size });
  }
  return { shaped: true, fullSize, payload: make(kept, [...before, ...dropped], kept.reduce((n, x) => n + x.size, 0)) };
}

/** keys_only 응답(`legacy` = 예전 응답 — items · returned_items · item_count)을 한도 안으로 — 앞 k 개 항목(최소 1개). */
export function fitIndexResponse(legacy: Obj, limit = RESPONSE_SAFE_CHARS): { shaped: boolean; fullSize: number; payload: Obj } {
  const fullSize = renderedSize(legacy);
  if (fullSize <= limit) return { shaped: false, fullSize, payload: legacy };
  const items = (legacy.items ?? []) as unknown[];
  const sum = cutSummary(legacy, contextSummaryRest());
  const head = tr`색인이 응답으로 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) — `;
  // 항목을 다 실었으면(요약만 줄여도 들어가면) 예전 칸 그대로 — items_truncated 는 실제로 잘랐을 때만(색인 상한 500 으로 이미 잘린 것은 그대로 둔다)
  const make = (k: number) =>
    withBudgetMarks(
      legacy,
      { ...sum.patch, ...(k < items.length ? { returned_items: k, items: items.slice(0, k), items_truncated: true } : {}) },
      { too_large: true, rendered_size: fullSize, limit, field_sizes: { ...sum.sizes, items: jsonSize(items) } },
      (k < items.length
        ? head +
          tr`항목 ${Number(legacy.item_count ?? items.length).toLocaleString()}개 중 앞 ${k.toLocaleString()}개만 실었습니다(items_truncated). ` +
          tr`fields 를 줄이거나 빼고 다시 부르면 더 실립니다 · 이름을 아는 항목은 paths 로 받으세요.`
        : head + tr`항목은 다 실었습니다(returned_items).` + (typeof legacy.note === 'string' ? ' ' + legacy.note : '')) + sum.note,
    );
  // 최소 1개(이어 받기가 없어 0개는 쓸모가 없다) — 항목이 없으면 k ≥ 항목 수라 예전 칸 그대로(returned_items 0)
  const k = Math.max(1, largestFitting(items.length, (n) => renderedSize(make(n)) <= limit));
  return { shaped: true, fullSize, payload: make(k) };
}

/**
 * 값 없이 끝나는 응답(JSON 이 아닌 값의 keys_only · paths) — 넘을 때만 summary 앞부분. 예전 note 는 앞에 그대로 둔다.
 * paths 꼴은 too_large 가 경로 목록이라 too_large: true 를 싣지 않는다(다른 paths 응답과 같게).
 */
export function fitSummaryResponse(legacy: Obj, limit = RESPONSE_SAFE_CHARS): Obj {
  const fullSize = renderedSize(legacy);
  if (fullSize <= limit) return legacy;
  const sum = cutSummary(legacy, contextSummaryRest());
  const flag = Array.isArray(legacy.too_large) ? {} : { too_large: true };
  return withBudgetMarks(
    legacy,
    sum.patch,
    { ...flag, rendered_size: fullSize, limit, field_sizes: sum.sizes },
    (typeof legacy.note === 'string' ? legacy.note + ' ' : '') +
      tr`이 응답은 ${fullSize.toLocaleString()}자라 허브의 응답 한도를 넘습니다(한도 ${limit.toLocaleString()}자) —` +
      sum.note,
  );
}
