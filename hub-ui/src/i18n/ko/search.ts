// 한국어 사전 — Search 탭(components/search/*)
// 색인 이름(context · reports · feature_guides …)은 서버가 준 코드 이름 그대로 끼운다(searched · notIndexed).
export const search = {
  /** 검색 칸 · 빈 화면(SearchPage.tsx) */
  page: {
    /** 서버가 오류 문구를 안 줬을 때 */
    searchFail: '검색 실패',
    inputLabel: '본문으로 찾기',
    placeholder: '본문으로 찾기 — 제목이 기억 안 나는 문서를 내용으로',
    /** 워크스페이스 고르기 — 안 고름 */
    anyWorkspace: '— 워크스페이스 —',
    /** 범위 = 모든 워크스페이스 */
    all: '전체',
    searching: '찾는 중…',
    search: '찾기',
    /** 503(색인 없음) — 0건과 다른 화면 */
    indexMissing: '⛔ 0건이 아니라 검색이 불가능한 상태입니다',
    /** 찾기 전 안내 — {scope} = 색인 범위 · {not} = 보지 않는다(둘 다 강조) */
    idle: '색인 범위는 {scope} 입니다(메시지는 워크스페이스를 골랐을 때만). feature_guides·tech 는 이 검색이 {not}.',
    idleScope: '컨텍스트 + 리포트 + 메시지 + 엔트리',
    idleNot: '보지 않습니다',
  },
  /** 결과 목록(SearchResults.tsx) */
  results: {
    /** 적중 종류 배지 — 여기 없는 종류(message · entry)는 코드 이름 그대로 */
    kindLabel: { context: '컨텍스트', report: '리포트' },
    scopeAll: '범위 전체',
    scopeWorkspace: '범위 워크스페이스',
    open: '열기',
  },
  /** 적중 주소 · 결과 한 줄(searchFormat.ts) — 0건이어도 안 찾은 곳을 함께 말한다 */
  format: {
    report: (id: string, ref: string) => `리포트 #${id} · ${ref}`,
    message: (id: string, workspace: string) => `메시지 #${id} · ${workspace}`,
    entry: (id: string, workspace: string) => `엔트리 #${id} · ${workspace}`,
    context: (ref: string, item: string) => `컨텍스트 ${ref} · ${item}`,
    /** 0건 — searched · notIndexed = 서버가 준 색인 이름을 이은 글 */
    noneBase: (searched: string, notIndexed: string) =>
      `이 색인(${searched})에는 없습니다. 안 찾은 곳: ${notIndexed}`,
    noneElsewhere: (base: string, elsewhere: number) =>
      `${base} — 다만 다른 워크스페이스에 ${elsewhere}건 있습니다.`,
    noneHint: (base: string) =>
      `${base} — 없다고 단정하기 전에 범위를 전체로 넓히거나 접두 검색(낱말*)을 써 보세요.`,
    someElsewhere: (total: number, elsewhere: number) =>
      `${total}건. 다른 워크스페이스에 ${elsewhere}건 더 있습니다 — 범위를 전체로 넓혀 보세요.`,
    some: (total: number, notIndexed: string) => `${total}건. 안 찾은 곳: ${notIndexed}`,
    queryUsed: (query: string) => `실제로 돌린 질의: ${query}`,
  },
};
