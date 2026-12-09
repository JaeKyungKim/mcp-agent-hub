// UTF-16 서로게이트 쌍 판정 — 글을 자르는 자리가 쌍(이모지 등 한 글자)을 반으로 가르지 않게(순수).
//
// 정본 하나(리포트 #2211 §05 · 묶음 G3) — 비슷한 자리 후보(src/context/near-miss.ts) · 블록 칸 고치기(src/reports/block-ops.ts) ·
// 검색 청크(src/search/chunk.ts) · 리포트 글 창(src/tools/report.ts) · 응답 예산 글 창(src/tools/response-budget.ts)이
// 0xd800 ~ 0xdbff · 0xdc00 ~ 0xdfff 를 저마다 손으로 적었다.

/** 쌍의 앞쪽(높은) 반인가 — UTF-16 코드 단위(charCodeAt) · 범위 밖(NaN)은 거짓 */
export const isHighSurrogate = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;

/** 쌍의 뒤쪽(낮은) 반인가 */
export const isLowSurrogate = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

/** s 의 p 자리가 쌍 한가운데인가(p-1 = 앞쪽 · p = 뒤쪽) — 끝 · 처음 · 밖은 거짓(가를 쌍이 없다) */
export function splitsPair(s: string, p: number): boolean {
  return (
    p > 0 && p < s.length && isHighSurrogate(s.charCodeAt(p - 1)) && isLowSurrogate(s.charCodeAt(p))
  );
}
