// 한국어 사전 — Files 탭(components/files/*)
export const files = {
  /** FilesPage.tsx — 사용량 · 안내 · 파일 줄(소유자 변경 · 삭제) */
  page: {
    loadFail: '파일 목록 조회 실패',
    loading: '로딩 중…',
    /** 사용량 막대 이름 */
    thisWorkspace: '이 워크스페이스',
    hubWide: '허브 전체',
    /** size = 파일당 상한(형식 끝난 크기) */
    perFile: (size: string) => `파일당 상한 ${size} · 옛 판도 용량을 차지합니다`,
    refresh: '새로고침',
    /** 안내 — {only} = <b>noticeOnly</b> */
    notice:
      '삭제·소유자 변경은 {only}입니다(에이전트 툴에는 없습니다). 인증 도입 전이라 약속으로 지키며, 바꾼 기록은 허브 로그에 남습니다. 자동 만료는 없습니다 — 용량이 차면 에이전트 업로드가 거부되니 여기서 정리하세요.',
    noticeOnly: '사용자 전용',
    empty: '이 워크스페이스 보관소에 파일이 없습니다.',
    /** 서버가 message 를 안 줬을 때(아래 …Fail 모두) */
    agentsFail: '에이전트 목록 조회 실패',
    historyTitle: '판 이력',
    noVersion: '판 없음',
    /** n = 판 수 */
    versions: (n: number) => `판 ${n}`,
    /** n = 진행 중인 업로드 수 */
    uploading: (n: number) => `업로드 중 ${n}`,
    ownerTitle: '소유자(에이전트가 밝힌 신원 — 인증 아님)',
    owner: (who: string) => `소유 ${who}`,
    changeOwner: '소유자 변경',
    deleteFile: '파일 삭제',
    /** name = 파일 이름 · n = 판 수 */
    deleteConfirm: (name: string, n: number) =>
      `${name} 의 모든 판(${n}개)을 지웁니다. 되돌릴 수 없습니다.`,
    deleteFail: '파일 삭제 실패',
    confirmDelete: '지우기',
    cancel: '취소',
    newOwner: '새 소유자',
    pick: '— 고르기 —',
    ownerFail: '소유자 변경 실패',
    change: '변경',
    ownerHint:
      '인계로 계보 밖 에이전트가 이어받을 때 씁니다(부모·자식 사이는 자동으로 이어집니다).',
    /** 꼬리표(관리 탭 3단계 D4 — 사람만 이 탭에서 · 규칙은 서버가 정하고 거절 글을 그대로 보인다) */
    tagFilter: '꼬리표',
    tagAll: '전부',
    /** tag = 고른 꼬리표 */
    tagEmpty: (tag: string) => `꼬리표 ${tag} 가 달린 파일이 없습니다.`,
    tagFail: '꼬리표 바꾸기 실패',
    tagPickTitle: '이 꼬리표로 거르기',
    tagRemoveTitle: (tag: string) => `꼬리표 ${tag} 떼기`,
    addTag: '+ 꼬리표',
    newTag: '새 꼬리표',
    tagAdd: '달기',
    tagHint: '사람만 이 탭에서 답니다(에이전트 툴엔 보이지 않습니다).',
  },
  /** FileVersions.tsx — 판 이력 표 · 옛 판 정리 막대 */
  versions: {
    loadFail: '판 이력 조회 실패',
    /** 서버가 message 를 안 줬을 때 */
    deleteFail: '판 삭제 실패',
    /** 옛 판 정리가 중간에 멈춤 — why = 서버 message 또는 deleteFail */
    stoppedAt: (version: number, why: string) => `v${version} 에서 멈췄습니다: ${why}`,
    /** size = 지운 크기(형식 끝난 글) */
    pruned: (done: number, total: number, size: string) =>
      `옛 판 ${done}/${total}개를 지웠습니다(${size}).`,
    loading: '판 이력 로딩 중…',
    /** "옛 판 정리: 최신 [N] 판만 남기기" — 입력 칸 앞 · 뒤 */
    pruneLead: '옛 판 정리: 최신',
    pruneTail: '판만 남기기',
    /** n = 지울 판 수 */
    pruneButton: (n: number) => `옛 판 ${n}개 지우기`,
    pruneConfirm: (n: number) => `${n}개 지우기`,
    cancel: '취소',
    pruning: (done: number, total: number) =>
      `지우는 중 ${done}/${total}… (창을 닫으면 거기서 멈춥니다 — 남는 쪽은 최신 판)`,
    empty: '아직 올라온 판이 없습니다.',
    /** 표 머리 */
    colVersion: '판',
    colStatus: '상태',
    colSize: '크기',
    colUploader: '올린 에이전트',
    colBase: '바탕',
    colTime: '시각',
    colNote: '설명',
    latest: '최신',
    /** when = 지운 시각(형식 끝난 글) */
    deletedAt: (when: string) => `삭제됨 ${when}`,
    uploaderTitle: '에이전트가 밝힌 신원(from_agent_id) — 인증된 값이 아님',
    deleteVersion: '판 삭제',
    confirmDelete: '지우기',
    /** n = 진행 중인 업로드 수 */
    pending: (n: number) => `진행 중인 업로드 ${n}건(아직 판이 아님)`,
  },
  /** filesView.ts — 범위 배지 · 옛 판 정리 · 판 삭제 확인 문구 */
  view: {
    /** scope = workspace */
    scopeWorkspace: '공용',
    scopeWorkspaceTitle: '워크스페이스 에이전트 누구나 보기·받기·새 판',
    /** scope = agent */
    scopeAgent: '자신만',
    scopeAgentTitle: '소유자와 그 계보(부모·자식)만 — 다른 에이전트에겐 목록에도 안 보임',
    scopeUnknownTitle: '알 수 없는 범위',
    /** left = 남은 판 수 · keep = 남길 수 */
    nothingToPrune: (left: number, keep: number) =>
      `지울 옛 판이 없습니다(남은 판 ${left}개 — 최신 ${keep}개 이하).`,
    /** 지울 n 개(v lo ~ v hi · size) · 남길 keptN 개(v keptLo ~ v keptHi) */
    pruneWarn: (
      n: number,
      lo: number,
      hi: number,
      size: string,
      keptN: number,
      keptLo: number,
      keptHi: number,
    ) =>
      `옛 판 ${n}개(v${lo}~v${hi} · ${size})의 바이트를 지우고 ` +
      `최신 ${keptN}개(v${keptLo}~v${keptHi})를 남깁니다. 이력 기록은 남습니다. 되돌릴 수 없습니다.`,
    lastVersionWarn: (version: number) =>
      `v${version} 은 남은 마지막 판입니다 — 지우면 파일도 함께 지워집니다. 되돌릴 수 없습니다.`,
    versionWarn: (version: number) =>
      `v${version} 의 바이트를 지웁니다(이력 기록은 남음). 되돌릴 수 없습니다.`,
  },
};
