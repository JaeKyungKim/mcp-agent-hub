// 한국어 사전 — Guides 탭(components/guides/*)
export const guides = {
  /** GuidesPage.tsx — 빵부스러기 줄 · 동기화 버튼 · 빈 화면 */
  page: {
    /** 가이드 · 프로젝트 목록을 못 받았을 때 */
    loadFail: '조회 실패',
    syncing: '동기화 중…',
    /** 서버가 reason 을 안 줬을 때 */
    notSyncable: '동기화 대상이 아닙니다.',
    /** why = 서버가 준 실패 사유(502 { ok:false, error } · guideSync.ts failReason — 사유가 없으면 syncRequestFailed) */
    failed: (why: string) => `실패: ${why}`,
    initialClone: '초기 클론 완료',
    /** n = 새 커밋 수 · from → to = 동기화 전후 HEAD */
    newCommits: (n: number, from: string, to: string) => `${n}개 새 커밋 (${from}→${to})`,
    /** detail = initialClone 또는 newCommits(…) */
    changed: (detail: string) => `변경 있음 — ${detail}`,
    unchanged: '변경 없음 — 이미 최신입니다.',
    syncRequestFailed: '동기화 요청 실패',
    /** cross-project 보기의 빵부스러기 */
    allProjects: '전체',
    /** when = 마지막 동기화 시각(형식 끝난 글) */
    lastSynced: (when: string) => `마지막 동기화 ${when}`,
    syncTitle: '허브 미러를 원격에서 fetch하고 변경 유무를 확인합니다',
    syncButton: '🔄 동기화',
    colocatedTitle: '허브와 동거한 로컬 repo — 항상 라이브',
    colocated: '로컬 repo · 항상 최신',
    repoToggleTitle: 'repo 레지스트리 관리 (등록/변경 · 로그인 세션)',
    loading: '로딩 중…',
    /** {tool} = <code>register_agent</code> */
    noProjects: '이 워크스페이스에 프로젝트가 없습니다. 에이전트가 {tool}로 등록합니다.',
    /** {tool} = <code>set_feature_guide</code> */
    noGuides: '이 프로젝트엔 아직 가이드가 없습니다. 에이전트가 {tool}로 등록합니다.',
    pickGuide: '← 왼쪽 트리에서 가이드를 선택하세요.',
  },
  /** GuideView.tsx — 가이드 상세 */
  view: {
    loadFail: '가이드를 불러오지 못했습니다.',
    loading: '로딩 중…',
    behindTitle: '앵커 이후 커밋 수 (key_files와 무관 — 재-앵커로 0)',
    /** 앵커 이후 커밋 수 배지 */
    behind: (n: number) => `⎇ ${n}커밋 미검증`,
    /** 검증 배지의 title — by = 검증한 쪽 · at = 검증 커밋 */
    verifiedTitle: (by: string, at: string) => `검증: ${by} @ ${at}`,
    /** moved — 감시 파일이 지금 tip 에 없다 */
    notAtTip: '(tip에 없음)',
    /** moved — 바뀐 감시 파일 */
    changedMark: '(변경)',
    /** 검증 신선도 칸의 머리 */
    verifyFreshness: '검증 × 신선도',
    children: (n: number) => `하위 가이드 (${n})`,
    related: (n: number) => `관련 가이드 (${n})`,
    /** Key files 줄의 배지 */
    notAtTipBadge: '✗ tip에 없음',
    anchorTitle: '작성 앵커 (freshness 기준선)',
    unknownAuthor: '출처 미상',
  },
  /** GuideTree.tsx — 왼쪽 경로 트리 */
  tree: {
    searchPh: 'prefix 검색 · report/…',
    empty: '가이드 없음',
    footer: 'list_feature_guides(prefix) → 서브트리만 스캔',
    /** 자식이 있는 가이드(개요 노드) */
    overview: '개요',
  },
  /** GuideProjectList.tsx — 프로젝트 카드 */
  projects: {
    noGuides: '가이드 없음',
    /** 프로젝트가 둘 이상일 때 맨 앞 cross-project 카드 */
    all: '전체',
    allSubtitle: 'cross-project (모든 프로젝트)',
    noGuidesYet: '아직 가이드 없음',
    /** 가이드가 있는 프로젝트 카드의 부제 */
    project: 'project',
  },
  /** FreshnessBadge.tsx — 신선도 배지 */
  badge: {
    /** 상태 → 이름표 — 키 = 서버 상태 이름(정본 src/git/freshness-states.ts · 시험 guide-freshness) */
    label: {
      fresh: '🟢 fresh',
      drift: '🟡 drift',
      moved: '🟠 moved',
      diverged: '🔴 diverged',
      bad_anchor: '🔴 anchor?',
      no_repo: '🔴 no repo',
      unknown: '⚪ 판정 불가',
    },
    /** n = 바뀐 key_files 수 */
    driftCount: (n: number) => `🟡 drift (${n})`,
    /** n = tip 에 없는 key_files 수 */
    movedCount: (n: number) => `🟠 moved (${n})`,
  },
  /** RepoManager.tsx — ⚙ repo 패널(등록 · 변경 · bucket 동기화 · 기준 브랜치) */
  repo: {
    urlRequired: 'remote URL을 입력하세요.',
    /** 등록 끝 — project · how(cloned · fetched) · head · branch · warning(서버 branchWarning) · 빈 글이면 그 조각을 뺀다 */
    registered: (project: string, how: string, head: string, branch: string, warning: string) =>
      `등록 완료 — project="${project}", ${how}${head ? ` → ${head}` : ''}${branch ? `, 기준=${branch}` : ''}${warning ? ` ⚠️ ${warning}` : ''}`,
    /** project 를 비운 bucket(워크스페이스 기본) — 알림 글 안 */
    defaultProject: '기본',
    cloned: '클론',
    fetched: 'fetch',
    /** why = 서버의 error(없으면 unknown · requestError) */
    failed: (why: string) => `실패: ${why}`,
    unknown: '알 수 없음',
    authFailedRight: '인증 실패 — 대시보드에 다시 로그인하세요.',
    requestError: '요청 오류',
    syncFailed: (why: string) => `동기화 실패: ${why}`,
    /** n = 새 커밋 수 · head = 동기화 뒤 HEAD */
    syncChanged: (project: string, n: number, head: string) =>
      `${project}: 변경 있음 — ${n}개 커밋 → ${head}`,
    syncSame: (project: string) => `${project}: 변경 없음 (이미 최신)`,
    syncRequestFailed: '동기화 요청 실패',
    /** basis = 서버가 준 기준(refs/heads/<branch> · HEAD(미러 기본)) */
    basisSaved: (project: string, basis: string) => `${project}: freshness 기준 = ${basis}`,
    authFailed: '인증 실패 — 대시보드에 다시 로그인하세요.',
    title: 'repo 레지스트리 관리',
    titleNote: '— (workspace, project)별 git 미러 · 쓰기는 로그인 세션',
    /** project 를 비운 bucket 의 칩 */
    defaultBucket: '기본(default)',
    branchLoading: '브랜치 로딩…',
    mirrorHead: '(미러 기본 HEAD)',
    /** 고정해 둔 브랜치가 미러 목록에 없을 때 */
    notInMirror: (branch: string) => `${branch} (미러에 없음)`,
    save: '저장',
    branchPickTitle:
      'freshness 기준 브랜치 선택 (재등록 없이 · 미러의 실제 브랜치 목록에서 · 로그인 세션)',
    syncBucketTitle: '이 bucket 미러를 fetch',
    editTitle: '아래 폼에 채워 편집',
    empty: '등록된 repo가 없습니다 — 아래에서 등록하세요.',
    projectPh: 'project (비우면 기본)',
    urlPh: 'git@host:org/repo.git 또는 https://…',
    branchPh: 'branch (선택, 비우면 HEAD)',
    busy: '처리 중…',
    submit: '등록 / 변경',
    /** project 를 비웠을 때 경고 — {repo} = <b>clobberRepo</b> */
    clobberWarn:
      '⚠️ project를 비우면 {repo}에 등록/덮어쓰기됩니다 — 전용 repo가 없는 project들이 모두 이 repo로 freshness를 계산합니다. 특정 project 전용 repo면 project를 지정해 분리하세요.',
    clobberRepo: '워크스페이스 기본 repo',
  },
};
