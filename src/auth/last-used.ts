// 마지막 사용 시각은 1분에 한 번만 쓴다 — 한곳(docs/DESIGN-hub-auth.md "마지막 사용(가족 · IP)은 1분에 한 번만 쓴다" · 2a-1 · 2a-2 ·
// 리포트 #2211 §06 · 묶음 G2 · 2026-11-13). 쓰는 자리 다섯이 저마다 `60 * 1000` 을 적었다:
//   웹 세션(web-session.ts) · 기기 토큰과 짝지은 기기(oauth/devices.ts) · 스크립트 토큰(oauth/script-tokens.ts) ·
//   로그인 가족의 마지막 툴 호출(oauth/store.ts noteFamilyCall) · 에이전트 ↔ 기기 짝 S1(agent-devices.ts).
// 왜 조르나: 요청마다 쓰면 그 표를 듣는 변경 토큰 · 304 가 남의 호출로 깨지고 쓰기가 잦아진다(⛔ touchAgent 에 넣지 않는다 — 같은 설계 글).
// ⛔ 1분을 늘리면 "마지막 사용" · 유휴 판정이 그만큼 늦게 보인다 — 웹 세션 유휴(IDLE_MS) · 가족 쉬는 끝이 이 값보다 짧아지면 안 된다.

export const TOUCH_EVERY_MS = 60 * 1000;
