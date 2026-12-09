// 흐름 데이터 폴링 판정 — 순수 함수.
//
// ── 왜 있나 (2026-09-18 측정) ──────────────────────────────────────────────
// `App.tsx` 의 폴링 useEffect 의존성이 `[selectedWorkspace]` 뿐이고 **`tab` 이 없어서**,
// Reports·Tech·Guides 를 보는 동안에도 5초마다 흐름 데이터를 받아왔다. 그 한 주기가
// 262KB 이고 그중 `messages` 가 250.9KB(96%)다 — 탭 하나당 188MB/시간.
// 실제 이벤트는 시간당 약 2건이라 질문이 약 1,000배다.
//
// ── 왜 함수로 빼나 ────────────────────────────────────────────────────────
// `tab === 'flow'` 는 한 줄이지만 **"어느 탭이 이 데이터를 읽는가"는 사실**이고,
// 탭이 늘면 조용히 낡는다. 이름을 붙여 두면 다음 사람이 여기서 걸린다.

// ── 갱신 주기 — 한곳(리포트 #2211 §06 · 묶음 G2 · 2026-11-13) ───────────────────────────────
// 대시보드 갱신 = changed 이벤트 + 안전망 폴링 + 조건부 GET(src/api/CLAUDE.md "대시보드 갱신"). 안전망 60초를 다섯 자리
// (useAuthWaiting · AgentDetail · mainData · workspaceList · usePolledResource 기본)가, 머신 15초를 둘(Machines 탭 · 메인 화면)이
// 저마다 숫자로 적었다 — 하나만 바꾸면 갈라진다(메인 화면은 주석으로 "Machines 탭과 같다"고 맞춰 두었다).

/**
 * 안전망 — changed 이벤트를 듣는 자원을 SSE 가 끊겼을 때 대신 다시 가져오는 주기. 주 경로가 아니라 크게 잡는다
 * (5초 폴링 때 탭 하나가 188MB/시간 · 실제 이벤트는 시간당 약 2건 — 2026-09-18). ⛔ 60초 아래로 내리지 마라(test/live-policy).
 */
export const SAFETY_NET_MS = 60_000;

/** 머신 잠금 — machine_* 는 write_gen 감시 표가 아니라 이벤트가 없다 → Machines 탭 · 메인 화면 머신 줄이 이 주기로 묻는다(판정은 서버 값만). */
export const MACHINES_POLL_MS = 15_000;

/** 접속 기기(/devices) — 출처가 허브 메모리라 이벤트가 없다 → 그 화면이 열려 있을 때만(접속 기기 탭 · 관리 탭 세션 목록 — 기획 #2411 05 "같은 15초") */
export const DEVICES_POLL_MS = 15_000;

/** 관리 탭의 디스크 · 시계 · env 칸(운영 카드 · 저장 공간) — 변경 토큰을 걸지 않는 칸이라 이벤트가 없다 → 탭이 열려 있을 때만(기획 #2411 05) */
export const ADMIN_POLL_MS = 60_000;

/**
 * 메인 화면 자료(에이전트 · 기다림 · 머신 · 줄기 · 히스토리 — components/main/mainData.ts)를 **읽는** 탭.
 *
 * 그 자료를 읽는 컴포넌트는 `MainPage`(그 안의 `AgentList` 포함)뿐이고 `App.tsx` 에서 **Flow 탭에서만 렌더**된다
 * (2026-09-18 실측 때는 옛 `FlowChart`·`AgentList`·`MessagePanel` — 11-07 메인 화면 개편으로 바뀌었다). 다른 탭은 이 자료를 안 본다.
 *
 * ⚠️ 그 자료를 읽는 컴포넌트를 다른 탭에 추가하면 **여기도 고쳐야 한다** —
 * 안 고치면 그 탭이 빈 데이터를 보여주고, 그건 조용한 실패다.
 */
export const FLOW_DATA_TABS: readonly string[] = ['flow'];

/**
 * 지금 흐름 데이터를 가져와야 하는가.
 *
 * 워크스페이스가 없으면 부를 대상이 없고, 그 탭이 데이터를 안 읽으면 부를 이유가 없다.
 *
 * ⭐ 반환 타입이 `workspace is string` 인 **타입 술어**다 — 계약이 곧 *"폴링해야 한다면
 * 워크스페이스는 반드시 있다"* 이므로, 호출부가 `!` 나 별도 null 검사를 덧붙이지 않아도
 * 컴파일러가 좁혀 준다. 두 조건을 두 곳에서 따로 검사하면 나중에 한쪽만 바뀐다.
 */
export function shouldPollFlow(tab: string, workspace: string | null | undefined): workspace is string {
  return !!workspace && FLOW_DATA_TABS.includes(tab);
}
