// 한국어 사전 — Reports 탭(components/reports/*)
// 상태 이름 · 뜻 · 띠 문구(초안 · 결정 대기 …)는 여기 없다 — 서버 상태 표(GET /reports/status-states · 정본 src/reports/status.ts)가 준다.
export const reports = {
  /** 리포트 카드 목록(ReportCardList.tsx) */
  cards: {
    loadFail: '리포트 조회 실패',
    /** 등록 에이전트가 없는 리포트 · 그 프로젝트 칩 */
    unknownSource: '출처 미상',
    loading: '로딩 중…',
    /** 리포트 0 개 — {tool} = register_report(코드) */
    empty: '이 워크스페이스에 등록된 리포트가 없습니다. (에이전트가 {tool}로 등록)',
    /** 프로젝트 칩 묶음 머리 */
    project: '프로젝트',
    all: '전체',
    favOnlyTitle: '즐겨찾기한 리포트만 보기',
    favOnly: '★ 즐겨찾기만',
    /** 멈춤 칩 · 배지(서버가 준 stalled · reviewOverdue) */
    stalled: '멈춤?',
    stalledTitle: (days: number) =>
      `초안·결정 대기·보류인데 ${days}일 넘게 새 판이 없거나, 보류의 다시 볼 날이 지났다`,
    hidden: '숨김',
    /** 숨김 칩 설명 — labels = 서버 표의 숨김 상태 이름(없으면 hiddenFallback) */
    hiddenTitle: (labels: string) => `${labels} — 기본 목록에서는 빠집니다(주소로는 늘 열립니다)`,
    /** 상태 표를 아직 못 받았을 때의 숨김 상태 이름 */
    hiddenFallback: '종료·이관·대체·폐기·철회',
    searchPlaceholder: '제목 · 이름으로 검색…',
    clearSearch: '검색어 지우기',
    /** 거른 결과 줄 — {n} = 굵은 수 */
    shownCount: '{n}개 표시',
    projectFilter: (name: string) => ` · 프로젝트 ${name}`,
    /** 대분류 칩 묶음 머리(기획 #2785 · 리포트 · 기획서 · 설계 · 운영/안내 · 일반 — 칩 글은 서버 표) */
    category: '대분류',
    categoryFilter: (label: string) => ` · 대분류 ${label}`,
    /** 카드의 대분류 배지 설명 — 템플릿 id */
    categoryTitle: (template: string) => `대분류 — 템플릿 ${template} 의 기본값`,
    /** 사람이 고른 대분류일 때의 배지 설명 */
    categoryChosenTitle: (template: string) => `대분류 — 사람이 고른 값(템플릿 ${template} 의 기본값 대신)`,
    /** 배지를 누르면 편집기(사람만 — 11-23 소유자 A안) */
    categoryEditTitle: '대분류 바꾸기 — 사람만 대시보드에서(에이전트는 템플릿으로 정한다)',
    categoryClear: '템플릿 기본값으로',
    categoryClearTitle: '고른 값을 지운다 — 다시 템플릿의 기본값을 따라간다',
    favFilter: ' · 즐겨찾기만',
    queryFilter: (q: string) => ` · 검색 “${q}”`,
    /** {q} = 굵은 검색어 */
    noMatch: '검색어 {q}에 맞는 리포트가 없습니다.',
    /** label = 고른 상태 보기 이름(서버 상태 이름 · 멈춤? · 숨김(…)) */
    noneInView: (label: string) => `${label} 리포트가 없습니다.`,
    noFavorites: '아직 즐겨찾기가 없습니다 — 카드의 ☆를 눌러 고정하세요.',
    noneToShow: '표시할 리포트가 없습니다.',
    unfav: '즐겨찾기 해제',
    pinFav: '즐겨찾기에 고정 (목록 맨 위로)',
    editStatusTitle: '상태 바꾸기 — 초안·결정 대기·보류·확정·종료·이관·대체·폐기·철회',
    /** 카드의 상태 편집기 여는 단추 */
    statusButton: '상태',
    stalledBadgeTitle: '오래 새 판이 없다',
    reviewOverdue: '다시 볼 날 지남',
    projectTitle: (project: string) => `프로젝트: ${project}`,
    versionsTitle: (n: number) => `${n}개 버전 — 최신본 표시`,
    /** 상태 배지 설명 조각 — 서버가 준 target · decider 값 */
    targetPart: (target: string) => `갈 곳: ${target}`,
    deciderPart: (decider: string) => `정할 쪽: ${decider}`,
    /** 숨김 보기 이름(거른 결과 줄 · 빈 목록) */
    hiddenView: '숨김(종료·이관·대체·폐기·철회)',
  },
  /** 상태 배지 · 머리 띠 · 편집기(StatusBits.tsx) */
  statusBits: {
    /** 상태를 정한 쪽이 사용자(대시보드)일 때 */
    user: '사용자',
    /** 머리 띠 오른쪽 — 정한 쪽 · 묶인 판 번호 */
    setAt: (who: string, reportId: number) => `${who} · 판 #${reportId}`,
    saveFail: '저장하지 못했습니다',
    state: '상태',
    clearTitle: '상태 지우기 — 진행으로 되돌린다',
    clear: '상태 지우기',
    cancel: '취소',
    save: '저장',
  },
  /** 상태 편집기 칸 이름 · 자리 글(statusView.ts FIELD_LABEL · FIELD_PLACEHOLDER) */
  statusView: {
    fieldLabel: {
      reason: '이유',
      target: '갈 곳',
      decider: '누가 정하나',
      review_at: '다시 볼 날',
    },
    fieldPlaceholder: {
      reason: '왜 이 상태인가',
      target: '이관 = 어디든(엔트리 #·문서 경로) · 대체 = 같은 워크스페이스의 리포트 name',
      decider: "'user' 또는 role·에이전트 ID",
      review_at: 'YYYY-MM-DD',
    },
  },
  /** 판 이력 패널 · 옛 판 경고 띠(ReportVersionPanel.tsx) */
  versions: {
    /** 패널 머리 — {star} = ★ 표시 · {name} = 리포트 name */
    head: (count: number, milestones: number) =>
      `${count}판 · 마일스톤 {star} ${milestones}건 — {name}`,
    headNote: ' · 같은 name 으로 등록될 때마다 새 판이 쌓이고 옛 판은 그대로 남습니다',
    latest: '최신',
    noTag: '태그 없음',
    /** {current} · {latest} = 판 번호(#…) */
    stale:
      '⚠️ {current} — 옛 판을 보고 있습니다 (최신본 {latest}). 다운로드하면 이 판이 받아집니다.',
    toLatest: '최신본으로',
  },
  /** 리포트 보기 도구줄(ReportView.tsx) */
  view: {
    loadFail: '리포트를 불러오지 못했습니다.',
    versionsTitle: (n: number) => `${n}개 판 — 같은 name 으로 등록될 때마다 새 판이 쌓입니다`,
    versionsButton: (n: number) => `🕘 판 이력 ${n}`,
    download: '⬇ HTML 다운로드',
    /** 왼쪽 목차 접기 · 펴기 단추 */
    navFold: '◀ 목차',
    navOpen: '☰ 목차',
    navFoldTitle: '왼쪽 목차 접기 — 이 브라우저가 기억합니다',
    navOpenTitle: '왼쪽 목차 펴기',
    /** 밝기 단추 — 새 디자인(brief) 리포트에만 */
    toLight: '밝게 보기',
    toDark: '어둡게 보기',
    toLightTitle: '밝은 화면으로 바꾸기 — 이 브라우저가 기억합니다',
    toDarkTitle: '어두운 화면으로 바꾸기 — 이 브라우저가 기억합니다',
    loading: '로딩 중…',
  },
  /** 칸반 리포트 — 목록의 "칸반" 칩과 읽기만 보기(칸반 기획 3판 09 절 · 저장하지 않는 실시간 리포트) */
  kanban: {
    chip: (n: number) => `칸반 ${n}`,
    chipTitle: '이 워크스페이스 칸반 보드마다의 실시간 현황 리포트 — 보드를 고르면 열 때마다 새로 그립니다(저장하지 않음 · 고칠 수 없음)',
    /** 보드 목록(칩을 누르면) — 보드마다 리포트 하나(칸반 기획 4판 M6) */
    boardsHint: '보드를 고르면 그 보드의 실시간 현황 리포트가 열립니다 — 저장하지 않고 열 때마다 새로 그립니다.',
    openReport: (name: string) => `${name} 보드의 현황 리포트 열기`,
    crumb: '칸반 현황',
    at: (time: string) => `기준 시각 ${time}`,
    readOnly: '읽기만',
    readOnlyTitle: '저장하지 않는 리포트라 상태 · 판 이력 · 분류가 없습니다 — 카드는 칸반 탭에서만 바뀝니다',
    openBoard: '칸반 탭에서 열기',
    loadFail: '칸반 리포트를 불러오지 못했습니다.',
  },
  /** 목록 잘림 한 줄(reportList.ts truncationNote) — 수는 부르는 쪽이 형식을 입혀 넘긴다 */
  list: {
    truncated: (shown: string, total: string, older: string) =>
      `가장 새 ${shown}개만 받았습니다 — 전체 ${total}개 중 오래된 ${older}개는 이 목록 · 칩 수 · 검색에 없습니다(주소로는 늘 열립니다).`,
  },
  /** 리포트 본문 블록(blocks.tsx) */
  blocks: {
    /** image 블록 — 그림을 못 받았고 alt 도 없을 때 */
    imageMissing: '이미지를 불러올 수 없습니다',
    /** mermaid 블록 — 그림 조각을 못 불러옴(대시보드 새 판 · frame/newBuild.ts) · 원문은 접어 둔다 */
    mermaidNewBuild: '대시보드 새 판이 나와 그림을 불러오지 못했습니다 — 새로 고침하면 보입니다.',
    reload: '새로 고침',
    /** 접어 둔 원문을 펼치는 줄 */
    mermaidSource: '그림 글 보기',
    /** mermaid 블록 — 그림 글(DSL)을 읽지 · 그리지 못함 · 원문을 그대로 보인다 */
    mermaidParseError: '그림 글 오류',
    /** asks 블록 — 뒤에 이름 · 때가 온다: 정할 것이면 askDecide, 할 것이면 askDo */
    askDecide: '정하는 쪽',
    askDo: '맡은 쪽',
    askWhen: '언제',
    /** track 블록 — 화면 읽기 프로그램이 단계 이름 앞에 읽는 말 */
    stepDone: '끝남',
    stepNow: '지금',
    stepNext: '다음',
    /** dayline 블록 — 시각 눈금 · 이어진 일의 시작과 끝 */
    dayHour: (hour: number) => `${hour}시`,
    dayRange: (from: string, to: string) => `${from} ~ ${to}`,
  },
};
