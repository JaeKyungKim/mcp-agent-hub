// Single source of truth for clamping a user-supplied LIMIT.
//
// A negative or NaN limit must never reach SQLite as `LIMIT -1`, which SQLite
// treats as UNBOUNDED — defeating the cap and inviting a full-table scan. Every
// list endpoint (MCP tools + REST routes) routes its limit through here so the
// guard can't be forgotten at one call site (as it was for list_entries).
import { splitsPair } from './surrogate';

export function clampLimit(raw: unknown, def: number, max: number): number {
  const n = Math.trunc(Number(raw)) || def; // NaN / 0 / non-numeric → default
  return Math.min(Math.max(n, 1), max); // negative → 1, over-max → max
}

// ─── 큰 텍스트 값의 읽기 창 (MCP 툴 결과 크기 한도 대응) ──────
//
// MCP 클라이언트는 **툴 결과**에 자체 한도(대략 25k 토큰)를 둔다. 한도를 넘으면 결과 전체가
// 거부되고 파일로 떨어진다 — 즉 "저장은 됐는데 그 툴로는 영영 못 읽는" 상태가 된다.
// (실제 사례: 59KB짜리 shared_context 값 → get_context가 60,695자를 반환해 클라이언트가 거부.)
//
// 쓰기(set_context)에는 한도가 없고 읽기에만 있어서 생긴 비대칭이므로, 읽기 쪽에 창을 두어
// 나눠 읽을 수 있게 한다. **조용히 자르지 않는다** — 잘렸으면 total_size/next_offset과 안내를
// 함께 돌려줘 호출자가 이어 읽을 수 있게 한다(무음 데이터 손실 방지).
export const SAFE_TEXT_CHARS = 20_000; // 한 번에 안전하게 돌려줄 문자 수(언어 무관 보수적 기준)
export const MAX_TEXT_CHARS = 100_000; // 호출자가 명시적으로 키울 수 있는 상한(그 이상은 클라가 거부)

export interface TextWindow {
  text: string;
  totalSize: number;
  offset: number;
  returned: number;
  truncated: boolean;
  nextOffset: number | null; // 이어 읽을 시작 위치(끝났으면 null)
}

/**
 * 큰 문자열을 (offset, maxChars) 창으로 잘라 메타데이터와 함께 반환.
 * 창 끝이 서로게이트 쌍(이모지 등 한 글자) 한가운데면 한 칸 당긴다 — 그래서 창이 비면(maxChars 1 이 쌍 앞) 그 쌍을 통째로
 * (리포트 #2211 하 7.5 · 2026-11-13 — 옛 판은 앞쪽 반만 실었다 · 응답 예산 글 창 windowAt 과 같은 규칙 · 판정 = util/surrogate.ts).
 */
export function sliceText(full: string, rawOffset?: unknown, rawMax?: unknown): TextWindow {
  const totalSize = full.length;
  const offRaw = Math.trunc(Number(rawOffset));
  const offset = Number.isFinite(offRaw) && offRaw > 0 ? Math.min(offRaw, totalSize) : 0;
  const maxRaw = Math.trunc(Number(rawMax));
  const maxChars =
    Number.isFinite(maxRaw) && maxRaw > 0 ? Math.min(maxRaw, MAX_TEXT_CHARS) : SAFE_TEXT_CHARS;
  let end = Math.min(totalSize, offset + maxChars);
  if (splitsPair(full, end)) end = end - 1 > offset ? end - 1 : end + 1;
  const text = full.slice(offset, end);
  const truncated = end < totalSize;
  return { text, totalSize, offset, returned: text.length, truncated, nextOffset: truncated ? end : null };
}
