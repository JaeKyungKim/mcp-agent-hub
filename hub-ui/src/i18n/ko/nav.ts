// 한국어 사전 — 메뉴 · 위 막대 · 폰 막대(nav/*)
export const nav = {
  /** 메뉴 이름 — ⛔ 바깥 글(툴 설명 · 응답 · 설정 스크립트 · 승인 화면)이 "대시보드 Reports 탭" · "대시보드 → 접속 기기" 로 부른다(nav/menu.ts 머리 ②) */
  label: {
    flow: 'Flow',
    kanban: 'Kanban',
    scenarios: 'Scenarios',
    explorer: 'Explorer',
    reports: 'Reports',
    files: 'Files',
    guides: 'Guides',
    machines: 'Machines',
    tech: 'Tech',
    tools: 'Tools',
    admin: '관리',
    news: '소식',
    devices: '접속 기기',
    search: 'Search',
  },
  /** 레일 묶음 머리말 · 위 막대의 범위(허브 전체 화면) */
  group: { workspace: '작업공간', hub: '허브 전체' },
  /** 레일 아래 고정 묶음(소식 · 접속 기기)의 이름 — 화면 읽기 프로그램용 */
  pinned: '아래 고정',
  /** 폰 더보기의 셋째 묶음 */
  other: '그 밖',
  menu: '메뉴',
  allMenus: '모든 메뉴',
  more: '더보기',
  /** 접속 기기 배지 */
  waitingTitle: '승인을 기다리는 새 브라우저',
  waitingSr: '승인 대기 ',
  /** Kanban 배지 — 이 워크스페이스에서 결정 대기 칸의 카드 수 */
  reviewTitle: '결정 대기 카드 — 사람이 정할 차례',
  reviewSr: '결정 대기 ',
  /** 소식 점 — 이 브라우저가 아직 안 본 소식(판을 올린 뒤) */
  newsDot: '새 소식 있음',
  search: '찾기',
  searchTitle: '찾기 (Ctrl K)',
  /** 언어 토글의 읽기 이름 — name = 바꿀 언어의 이름(그 언어로) */
  langSwitch: (name: string) => `화면 언어 — ${name}`,
};
