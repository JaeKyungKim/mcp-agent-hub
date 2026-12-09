// 기능 가이드 freshness 의 상태 이름 — 한 곳(2026-11-12 · 리포트 #2211 M4).
//
// 서버(src/git/freshness.ts 의 Freshness 유니온 · 툴 · REST)와 대시보드(hub-ui guides 의 배지 · 점 색)가 같은 이름을 쓴다.
// ⭐ "판정 불가"(git 이 시간 안에 안 끝났거나 실패해 freshness 를 못 쟀다)의 이름과 까닭 값은 소유자 확인 거리라 여기 한 곳에 둔다 —
//    바꾸면 hub-ui 시험 guide-freshness 가 대시보드 쪽 표(배지 · 점 색)를 가리킨다. 그 전엔 git 실패가 🟢 fresh 로 보였다(거짓 초록).
// ⛔ 이 파일은 아무것도 가져오지 않는다 — 대시보드 시험이 이 파일을 그대로 읽는다(서버 모듈을 끌어오지 않게).
export const FRESHNESS_UNKNOWN = 'unknown' as const;

/** 판정 불가의 까닭 — timeout = git 이 시간 제한(GIT_LOCAL_TIMEOUT_MS)을 넘음 · git_failed = git 이 0 이 아닌 종료 코드(객체 누락 · 손상 등). */
export const FRESHNESS_UNKNOWN_REASONS = { timeout: 'timeout', gitFailed: 'git_failed' } as const;
export type FreshnessUnknownReason =
  (typeof FRESHNESS_UNKNOWN_REASONS)[keyof typeof FRESHNESS_UNKNOWN_REASONS];

/** 모든 상태 이름 — freshness.ts 의 Freshness 유니온과 같다(그 파일이 컴파일 때 대조한다). */
export const FRESHNESS_STATES = [
  'fresh',
  'drift',
  'moved',
  'diverged',
  'bad_anchor',
  'no_repo',
  FRESHNESS_UNKNOWN,
] as const;
export type FreshnessState = (typeof FRESHNESS_STATES)[number];
