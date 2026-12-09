import { inKo, tr } from '../i18n';
// 컨텍스트 값 크기 상한 — 1,000,000자(소유자 10-29 "1M 까지를 기록 제한으로 제약").
//
// 왜: set_context · patch_context 는 값과 검색 색인(search_fts)을 **한 쓰기 트랜잭션**에서 바꾸고 better-sqlite3 는
// 동기라 그동안 허브 전체가 멈춘다. 상한이 없을 때 최악은 MCP 본문 한도(16MB)까지였다.
// 라이브 사본 실측(10-29 · 색인 교체 시간 · 처음 쓰기 ~ 같은 키 다시 쓰기): 87KB(라이브 최대) 20ms · 1M · 7,000항목 0.3 ~ 1.0초 ·
// 8MB · 57,000항목 4.9 ~ 8.5초 · 16MB 근처 3.7 ~ 9.7초 → 이 상한이 최악을 1초 안팎으로 묶는다. 도입 때 라이브에 넘는 값 0(최대 86,952자).
// 단위 = 글자(JS length) — 허브의 다른 읽기 한도 · 응답 size 칸과 같은 단위다(한글 100만 자 ≈ 3MB).
//
// 넘는 내용은 **이름 규칙으로 나눠 쓴다**(소유자 10-29 "1M + 이름 규칙"): 허브는 묶음을 따로 알지 않고 읽는 쪽 툴도 그대로다.
// ⛔ 서버가 묶음을 아는 방식(묶음 칸 · 조각을 넘는 읽기 · 시작/조각/끝 쓰기 툴)은 만들지 않았다 — 한 툴이 다음 툴을 낳는
// 08-04 롤백의 사슬과 같은 꼴이고, 본문 16MB 한도 때문에 큰 묶음을 함께 쓰려면 여러 번 부르는 쓰기 툴이 따라 나온다.
// 실제로 쓰는 묶음이 생기고 읽는 쪽이 불편을 겪으면 그 근거로 다시 본다.

/** 컨텍스트 값 하나의 상한(글자) */
export const CONTEXT_VALUE_MAX_CHARS = 1_000_000;

/**
 * 나눠 쓰는 규칙 — 거절 응답 · set_context 설명이 같은 글을 싣는다(두 곳에 다르게 적지 않게).
 * ⚠️ 툴 설명에도 실리므로 NFKC 로 바뀌는 글자(말줄임표 한 글자 · 동그라미 숫자 등)를 쓰지 않는다.
 */
export const contextSplitRule = (): string =>
  tr`나눠 쓰기(이름 규칙 — 허브는 묶음을 따로 알지 않고, 읽는 쪽은 지금 툴 그대로 읽습니다): ` +
  tr`(1) 조각 키 = \`<이름>/v<판>/part-<두 자리>\`(예 \`spec/v1/part-01\`) — 조각마다 1,000,000자 이하이고 조각 하나만으로 온전해야 합니다` +
  tr`(JSON 이면 최상위 항목 단위로 나눠 조각마다 유효한 JSON). ` +
  tr`(2) 목차 키 = \`<이름>\` — {"parts":["spec/v1/part-01","spec/v1/part-02"],"total_chars":N} 를 **조각을 다 쓴 뒤 마지막에** 씁니다. ` +
  tr`읽는 쪽은 목차를 읽고 parts 순서대로 조각을 get_context(keys_only · paths)로 읽습니다. ` +
  tr`(3) 고칠 때 = 새 판(v2) 이름으로 조각을 먼저 다 쓰고, 목차를 바꾸고, 옛 판 조각은 그 뒤 delete_context — 목차를 따라 읽는 쪽은 늘 한 판만 봅니다. ` +
  tr`보관만 하고 항목 단위로 읽을 일이 없는 큰 내용은 파일 보관소(request_file_upload)가 맞습니다.`;
/** 한국어로 굳힌 같은 글(툴 설명(기동 때 한 번 · 영어 = 덧씌우기 표) · 시험) — 글을 낼 때는 contextSplitRule() */
export const CONTEXT_SPLIT_RULE = inKo(contextSplitRule);

/** 상한을 넘으면 거절 응답의 재료(아무것도 쓰기 전에 부른다) · 안 넘으면 null */
export function valueTooLarge(size: number, what: '값이' | '치환 결과가'): { message: string; extra: { size: number; limit: number } } | null {
  if (size <= CONTEXT_VALUE_MAX_CHARS) return null;
  return {
    message:
      tr`${what === '값이' ? tr`값이` : tr`치환 결과가`} ${size.toLocaleString()}자로 컨텍스트 값 한도 ${CONTEXT_VALUE_MAX_CHARS.toLocaleString()}자를 넘어 아무것도 쓰지 않았습니다. ` +
      contextSplitRule(),
    extra: { size, limit: CONTEXT_VALUE_MAX_CHARS },
  };
}
