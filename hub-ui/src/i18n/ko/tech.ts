// 한국어 사전 — Tech 탭(components/tech/*)
export const tech = {
  /** TechPage.tsx — 머리 · 거르개 · 카드 */
  page: {
    loadFail: 'Tech 레지스트리 조회 실패',
    catLoadFail: '카테고리 조회 실패',
    /** 목록 잘림 한 줄(techScope.ts techTruncationNote) */
    truncated: (shown: string, total: string, missing: string) =>
      `최근에 고친 ${shown}개만 받았습니다 — 전체 ${total}개 중 ${missing}개는 이 목록 · 트리 수 · 검색에 없습니다.`,
    scopeNote: '조직 전역 · 읽기 전용',
    taxonomyTitle:
      '카테고리 택소노미 관리(큐레이터 CRUD · 로그인 세션) — 읽기전용 대시보드의 유일한 관리 지점',
    taxonomy: '⚙ 택소노미',
    searchPh: '기술 이름·키·요약 검색…',
    loading: '로딩 중…',
    /** 상태 칩 — 거르지 않음 */
    allStatus: '전체',
    allWorkspaces: '워크스페이스 전체',
    allProjects: '프로젝트 전체',
    /** {tool} = <code>set_tech</code> */
    empty: '아직 등록된 기술이 없습니다 — 에이전트가 {tool}로 등록합니다.',
    noMatch: '필터에 맞는 기술이 없습니다.',
    /** 카드 — n = 사용처(usage) 수 */
    usage: (n: number) => `${n} 사용`,
    overdueTitle: (date: string) => `검토 예정일(${date})이 지났습니다 — 재검토 필요`,
    reviewTitle: '다음 검토 예정일',
  },
  /** TechView.tsx — 기술 상세 */
  view: {
    loadFail: '기술 노드를 불러오지 못했습니다.',
    loading: '로딩 중…',
    back: '← 목록',
    scopeNote: '조직 전역 · 읽기 전용',
    overdueTitle: (date: string) => `검토 예정일(${date})이 지났습니다 — 재검토 필요`,
    overdue: '⚠ 검토 지남',
    rationale: '왜 쓰나 · RATIONALE',
    tradeoffs: '트레이드오프 · TRADEOFFS',
    supersedes: '대체 대상 · SUPERSEDES',
    supersedesNote: '이 기술이 대체하려는 기존 기술',
    related: (n: number) => `관련 기술 · RELATED (${n})`,
    relatedNote: "이 노드가 건 관련(see-also) 링크 · 대체 계보는 '대체 대상'",
    usage: (n: number) => `사용처 (${n})`,
    /** {tool} = <code>set_tech_usage</code> */
    noUsage: '아직 사용 선언 없음 — 에이전트가 {tool}로 선언합니다.',
    guides: (n: number) => `연결된 코드맵 (${n})`,
    /** 연결된 코드맵의 대상이 지워졌을 때 */
    deleted: '(삭제됨)',
    guidesNote: 'Guides 탭에서 해당 워크스페이스의 이 경로로 열람',
    authorTitle: '작성 provenance',
    unknownAuthor: '출처 미상',
    /** 사이드바 상태 카드의 머리 */
    status: '상태',
    ringNote: '상태 링 = currency 신호(채택 stance) · git freshness 아님',
    /** 사이드바 칸 이름(좁은 칸) */
    categories: '분류',
    reviewDate: '검토일',
    /** 검토일 뒤에 붙는다(앞 공백 포함) */
    overdueMark: ' · 지남',
    refs: '참조',
    /** 상태 스테퍼 — 지금 상태 옆 */
    current: '← 현재',
  },
  /** TechTree.tsx — 왼쪽 택소노미 트리 */
  tree: {
    /** 맨 위 — 카테고리를 거르지 않음 */
    all: '전체',
    /** 아래 줄 — n = 루트 수 */
    footer: (n: number) => `기술스택 택소노미 · ${n} 루트`,
  },
  /** TaxonomyManager.tsx — ⚙ 택소노미 패널(카테고리 CRUD) */
  taxonomy: {
    authFailed: '인증 실패 — 대시보드에 다시 로그인하세요.',
    /** why = 서버의 error(코드) 또는 아래 …Error */
    failed: (why: string) => `실패: ${why}`,
    pathRequired: '경로를 입력하세요 (예 "security" 새 루트, "communication/rpc" 하위).',
    created: (path: string) => `생성: ${path}`,
    updated: (path: string) => `갱신: ${path}`,
    addError: '추가 오류',
    renamed: (from: string, to: string) => `이름변경: ${from} → ${to}`,
    renameError: '이름변경 오류',
    deleted: (path: string) => `삭제: ${path}`,
    deleteError: '삭제 오류',
    title: '택소노미 관리',
    titleNote: '— 카테고리 노드 CRUD · 쓰기는 로그인 세션',
    pathPh: '경로 (예 "security" 또는 "communication/rpc")',
    titlePh: '표시명 (선택)',
    busy: '처리 중…',
    submit: '추가 / 갱신',
    loading: '카테고리 로딩…',
    empty: '카테고리가 없습니다 — 위에서 추가하세요.',
    /** 목록을 못 읽음(허브에 못 닿음 · 오류) — 빈 목록과 가른다 */
    loadFailed: '카테고리 목록을 읽지 못했습니다 — 허브에 닿는지 확인하고 이 패널을 다시 여세요.',
    /** 카테고리 줄 — n = 소속 tech 수 */
    techCount: (n: number) => `${n} tech`,
    /** 소속 tech 0 인 카테고리 */
    emptyCat: '비어있음',
    renamePh: '새 이름(세그먼트)',
    save: '저장',
    renameTitle: '이름 변경(slug) — 안정 id라 멤버십 불변',
    rename: '✎ 이름',
    deleteTitle: '삭제(기본 block — 비어있지 않으면 확인)',
    delete: '🗑 삭제',
    /** 비지 않은 카테고리 삭제 확인 — {path} = <b>경로</b> */
    notEmpty: (children: number, members: number) =>
      `⚠️ {path} 에 자식 ${children}개 · 소속 tech ${members}개가 있습니다. 삭제 방식을 선택하세요:`,
    cascadeTitle: '서브트리와 멤버십을 통째 삭제(해당 tech는 그 카테고리를 잃음)',
    cascade: 'cascade 삭제',
    or: '또는',
    reassignPh: 'reassign 대상 경로',
    reassignTitle: '멤버를 대상 카테고리로 옮긴 뒤 삭제',
    reassign: 'reassign 후 삭제',
    cancel: '취소',
  },
  /** techScope.ts */
  scope: {
    /** 상태 링의 한 줄 의미(STATUS_MEANING) — 키 = 상태 이름(서버 TECH_STATUSES · 시험 tech-scope) */
    statusMeaning: {
      Adopt: '채택 권장',
      Trial: '시험 도입',
      Assess: '평가 중',
      Hold: '보류 · 지양',
    },
  },
};
