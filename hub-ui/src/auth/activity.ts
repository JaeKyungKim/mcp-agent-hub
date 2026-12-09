// 사람이 최근에 대시보드를 만졌나 — 배경 요청 표시(11-03 F2 최종 원칙 ② "실제 호출만 센다" · 구멍 H3 · docs/DESIGN-auth-2a.md 9-2 절)
//
// 대시보드는 폴링(Flow 60초 · 접속 기기 · Machines 15초)과 변경 이벤트로 저절로 다시 받는다. 그 요청도 허브가 로그인 세션의
// "마지막 사용"을 고쳐, 열어 둔 탭은 사람이 없어도 유휴 1시간이 끝나지 않았다. 그래서 최근 ACTIVE_WINDOW_MS 안에 사람의 입력
// (누르기 · 키 · 휠 · 터치 · 포인터 움직임)이 없으면 요청에 X-Hub-Background: 1 을 단다(authClient.ts 의 요청 처리).
// 허브는 그 요청으로 마지막 사용을 고치지 않는다(판정은 그대로 — src/auth/mode.ts isBackgroundRequest).
// 창은 가장 긴 폴링(60초)보다 넉넉히 — 사람이 보고 있는 동안의 폴링은 사용으로 센다.
// ⛔ 이 머리는 세션을 늘리지 않는 쪽이다 — 빠지면 예전과 같고(늘 사용), 잘못 붙으면 사람이 손대도 유휴로 끝날 뿐이다.

export const ACTIVE_WINDOW_MS = 120_000
export const BACKGROUND_HEADER = 'X-Hub-Background'
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

// 페이지를 연(다시 불러온) 것도 사람의 동작이다
let lastInput = Date.now()

export function noteInput(at: number = Date.now()): void {
  lastInput = at
}

export function userActive(now: number = Date.now()): boolean {
  return now - lastInput < ACTIVE_WINDOW_MS
}

/** 한 번만 건다(authClient.ts installAuthInterceptors) — 붙잡는 단계(capture)에서 듣는다: 안쪽이 전파를 막아도 센다 */
export function trackInput(target: Pick<EventTarget, 'addEventListener'> | undefined = typeof window === 'undefined' ? undefined : window): void {
  if (!target) return
  for (const ev of EVENTS) target.addEventListener(ev, () => noteInput(), { capture: true, passive: true })
}
