// 한국어 사전 — 화면 틀(frame/* · 브랜드 배너 · 위 막대의 배너 단추 · 하단 상태 바 — 기획 "홈 화면 상·하단 UI 개편" 11-14)
export const frame = {
  /** BrandBanner.tsx — 제목 "MCP Agent Hub" 는 이름이라 사전 밖 */
  banner: {
    tagline: '에이전트끼리 메시지 · 인계 · 자료를 주고받는 허브',
    /** 위 막대의 접기 단추(결정 ① "접기" 일 때만) — 읽기 이름 · 풀이 */
    collapse: '브랜드 배너 접기',
    expand: '브랜드 배너 펼치기',
  },
  /** StatusBar.tsx · statusView.ts — 하단 상태 바(읽기 전용) */
  status: {
    /** 상태 바 이름(화면 읽기 프로그램) */
    label: '허브 상태',
    /** 허브 연결 — 점 옆에 늘 글(색만으로 전하지 않는다) */
    link: { online: '허브 연결됨', connecting: '허브에 연결 중…', offline: '허브 끊김' },
    /** Flow "지금 기다리는 것"의 줄 수 */
    waiting: (n: number) => `대기 ${n}건`,
    /** 왼쪽 에이전트 목록에서 online 이 아닌 것 */
    offlineAgents: (n: number) => `꺼진 에이전트 ${n}곳`,
    /** 허브 공지 줄의 수(승인 요청 + 허브 알림 — 접속 기기 배지와 같은 수) */
    notices: (n: number) => `허브 공지 ${n}건`,
  },
  /** NewBuildBand.tsx — 대시보드 새 판(빌드)이 나와 이 탭이 조각을 못 불러온다(frame/newBuild.ts · 자동으로 새로 고치지 않는다) */
  newBuild: {
    title: '대시보드 새 판이 나왔습니다 — 새로 고침하세요',
    sub: '이 탭은 옛 판이라 그림 · 코드 색 · 영어 화면 같은 일부를 불러오지 못합니다 · 쓰던 글이 있으면 먼저 옮겨 두세요.',
    reload: '새로 고침',
  },
};
