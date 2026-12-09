// 화면 틀의 공통 꼴(기획 "홈 화면 상·하단 UI 개편" 11-14 · 색 값은 index.css 의 토큰 한 곳 · docs/claude/frame.md).
// 컨트롤 높이 26px(h-6.5) · 글 13px · 윤곽 = control-line(결정 ② 대비) · 포커스 = accent 2px · 오프셋 2px · 호버 = 면 한 단계 밝게(frame-raised).

export const FRAME_FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

/** 위 막대 컨트롤 하나의 틀 — 높이 · 글 · 포커스(채움 · 윤곽은 쓰는 쪽이) */
export const CONTROL = `inline-flex items-center h-6.5 whitespace-nowrap text-[13px] leading-[18px] font-medium ${FRAME_FOCUS}`;

/** 윤곽 단추 — 언어 · 찾기 */
export const OUTLINE_CONTROL = `${CONTROL} border border-control-line text-frame-secondary hover:text-frame-strong hover:bg-frame-raised`;

/** 허브 공지 줄 — 36px 이상 · 공지 색 · 아래 1px(줄이 길면 늘어난다) */
export const NOTICE_BAND =
  'flex flex-wrap items-center gap-x-4 gap-y-1 min-h-9 px-3 md:px-4 py-1.5 bg-notice-bg border-b border-notice-line text-[13px] leading-[18px] text-notice-text flex-shrink-0';

/** 허브 공지의 단추 — 이 화면에서 색을 채운 단추는 이것 하나(글자색 = on-action · 결정 ②) */
export const NOTICE_ACTION = `inline-flex items-center h-6 px-3 rounded-sm bg-action text-on-action text-[13px] leading-[18px] font-semibold whitespace-nowrap hover:brightness-110 ${FRAME_FOCUS}`;

/** 공지 줄의 윤곽 단추 — 다른 공지 줄과 같이 뜰 수 있는 줄(대시보드 새 판 · NewBuildBand.tsx)은 채우지 않는다(채운 단추 = 위 하나) */
export const NOTICE_OUTLINE = `inline-flex items-center h-6 px-3 rounded-sm border border-notice-line text-notice-text text-[13px] leading-[18px] font-semibold whitespace-nowrap hover:bg-notice-line ${FRAME_FOCUS}`;
