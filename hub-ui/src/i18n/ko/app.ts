// 한국어 사전 — 앱 머리(App.tsx) · 공용 훅(hooks/*)
export const app = {
  /** 머리줄 오류 — 허브에 다시 닿으면 걷는다 */
  hubDown: '허브에 닿지 못했습니다 — 다시 붙는 중…',
  /** 머리줄 오류 — Flow 탭 자료를 다시 받으면 걷는다 */
  flowFail: '데이터 조회 실패',
  /** 워크스페이스 고르기 — 목록이 비었을 때 */
  noWorkspace: '— 없음 —',
  refresh: '새로고침',
  /** usePolledResource 의 기본 오류 문구 */
  fetchFail: '조회 실패',
  /** 위 막대의 워크스페이스 고르기 창 — Flow · Kanban · Scenarios(nav/WorkspacePicker.tsx · 칸반 기획 4판 M10) */
  picker: {
    label: 'Workspace',
    open: (name: string) => `워크스페이스 고르기 — 지금 ${name}`,
    search: '워크스페이스 찾기',
    all: '전체 워크스페이스',
    none: '— 없음 —',
    boards: (n: number) => `보드 ${n}`,
    review: (n: number) => `결정 대기 ${n}`,
    folded: (n: number) => `보드 없는 워크스페이스 ${n}`,
    scenarios: (n: number) => `${n}편`,
    foldedScenarios: (n: number) => `시나리오 없는 워크스페이스 ${n}`,
    noMatch: '맞는 워크스페이스가 없습니다',
    list: '워크스페이스 목록',
  },
};
