// 한국어 사전 — Machines 탭(components/machines/*)
// 판정(기한 · 줄 생존 · 같이 돌 수 있나 · 왜 기다리나)은 서버가 준다(src/machines/rules.ts) — 여기는 그 결과를 글로 옮기는 말만.
export const machines = {
  /** machinesView.ts — 표시 규칙의 글(순수 함수) */
  view: {
    // ── 남은 시간(remaining · holderEnd) ──
    /** span = 지난 시간("5분") */
    overdue: (span: string) => `기한 지남 ${span}`,
    left: (span: string) => `${span} 남음`,
    /** 쥔 잠금의 끝이 임대 끝보다 늦을 때의 title — 서버가 준 두 시각(허브 현지 "MM-DD HH:MM") */
    graceTitle: (leaseEnd: string, end: string) =>
      `임대 끝 ${leaseEnd} — 허브가 다시 뜬(깨어난) 뒤 유예라 ${end} 까지 쥔 것으로 봅니다`,
    // ── 줄의 생존(queueEnd) ──
    /** 줄 항목 title 머리 */
    liveSignal:
      '생존 신호 = 감싸기 스크립트의 대기 주소 호출(MCP 로 선 줄은 그 에이전트의 허브 호출도)',
    /** title — 서버가 판정한 끝이 없을 때(앞 " — " 포함) */
    dropsOff: ' — 끊기면 줄에서 빠진다',
    /** title — at = 판정한 끝("HH:MM" · 앞 " — " 포함) */
    dropsOffAt: (at: string) => ` — 끊기면 ${at} 에 줄에서 빠진다`,
    // 줄 경고 — "대기 확인 …" 바로 뒤(앞 " · " 포함)
    /** 판정한 끝이 지났다 */
    queueGone: ' · 소식이 끊겨 다음 판정 때 줄에서 빠집니다',
    /** 판정한 끝이 5분 안 — at = 그 시각("HH:MM") */
    queueNear: (at: string) => ` · ${at} 까지 소식이 없으면 줄에서 빠집니다`,
    // ── 기간(minutes) — "1분 미만" · "12분" · "1시간 5분" ──
    underMin: '1분 미만',
    min: (m: number) => `${m}분`,
    hourMin: (h: number, m: number) => `${h}시간 ${m}분`,
    /** 잠금 상태 · 끝 사유 이름(키 = 서버 값 · CLAIM_STATE · CLAIM_ENDS — Machines 탭과 메인 화면 히스토리가 함께 쓰는 한 표) */
    claim: {
      held: '쥐는 중',
      queued: '줄에서 기다림',
      released: '풀림',
      yielded: '양보',
      queue_timeout: '줄 시간 초과',
      expired: '만료',
      forced: '강제 해제',
    },
    /** 사건 이름(키 = 서버 kind · EVENT_LABEL — 끝 사건의 이름은 claim 에서) */
    event: {
      created: '머신 만듦',
      joined: '등록',
      left: '탈퇴',
      rules_changed: '규칙 변경',
      requested: '잡기 요청',
      granted: '잡힘',
      extended: '연장',
    },
    /** 강제 해제 확인(window.confirm) — what = 모드( · 설명) */
    forceWarning: (machine: string, agent: string, what: string) =>
      `${machine} 에서 ${agent} 의 잠금(${what})을 강제로 풉니다.\n\n` +
      '그 에이전트의 실행이 아직 돌고 있을 수 있습니다 — 감싸기 스크립트를 쓰고 있다면 다음 연장 때 스스로 멈춥니다.\n' +
      '줄의 다음 차례가 바로 잡힙니다. 이 동작은 사용자 전용이며 기록(ip·ua)에 남습니다.',
    // ── 맨 위 상태(statusHeadline) ──
    idle: '비어 있음',
    idleNoQueue: '지금 잡으면 바로 잡힙니다 — 기다리는 요청이 없습니다.',
    idleQueue: (n: number) => `줄 ${n}개 — 다음 판정(쓰기·1분 쓸기) 때 앞부터 잡힙니다.`,
    /** modes = 서버의 grantableNow(" · " 로 이음) */
    grantable: (modes: string) => `지금 잡으면 바로 잡히는 모드: ${modes}.`,
    queuedAll: (n: number) => `줄이 ${n}개라 새 요청은 어느 모드든 줄 뒤에 섭니다(엄격한 선착순).`,
    noneGrantable: '지금은 어느 모드도 바로 잡히지 않습니다.',
    overdueTitle: (n: number) => `기한 지난 잠금 · ${n}개`,
    /** using = 쥔 모드들 · next = grantable · queuedAll · noneGrantable 중 하나 */
    overdueDetail: (using: string, next: string) =>
      `${using} — 기한이 지났습니다(허브 기동 · 깨어남 유예까지 지남). 허브가 1분 안에 정리합니다. ${next}`,
    heldTitle: (n: number) => `사용 중 · 잠금 ${n}개`,
    heldDetail: (using: string, next: string) => `${using} 실행 중. ${next}`,
    // ── 기다리는 이유(waitText) ──
    ready: '다음 판정 때 잡힘',
    behind: (position: number) => `앞 차례 #${position} 뒤 — 선착순이라 앞지르지 못함`,
    exclusiveWait: 'exclusive 는 무엇과도 안 겹침',
    /** 겹치는 모드 쌍("dds × dds") — 기다리는 이유 · 규칙 변경의 바뀐 점 */
    conflict: (pair: string) => `${pair} 충돌`,
    // ── 규칙표(modeRuleText) ──
    ruleExclusive: '무엇과도 안 겹침(자기끼리도)',
    ruleFree: 'exclusive 말고는 무엇과도 같이 돎',
    /** modes = 같이 못 도는 모드(" · " 로 이음) */
    ruleConflicts: (modes: string) => `같이 못 돎: ${modes} · exclusive`,
    ruleSelf: (mode: string) => `${mode}(자기끼리)`,
    // ── 갱신(refreshedText) ──
    loading: '불러오는 중',
    refreshedSec: (s: number) => `자동 갱신 · ${s}초 전`,
    /** span = minutes() 글 */
    refreshedAgo: (span: string) => `자동 갱신 · ${span} 전`,
  },
  /** MachinesPage.tsx — 목록 · 상세 화면 */
  page: {
    loadFailed: '머신 조회 실패',
    refresh: '새로고침',
    loading: '로딩 중…',
    noMachines:
      '등록된 머신이 없습니다. 에이전트가 join_machine(지문은 허브의 machine-id.sh)으로 만듭니다.',
    fingerprintTitle: '지문 앞 12자(OS 머신 ID 의 해시)',
    agents: (online: number, members: number) => `에이전트 ${online}/${members}`,
    idle: '비어 있음',
    /** 목록 카드의 쥔 쪽 줄 — 에이전트 바로 뒤(앞 " · " 포함) */
    expectedEnd: (at: string) => ` · 예상 끝 ${at}`,
    queue: (n: number) => `줄 ${n}`,
    /** 안내 — 상세 아래 띠(글만) */
    notice:
      '머신은 여러 워크스페이스가 같이 쓰는 공용 자산입니다. 잠금은 협조 규약이라 허브가 실행을 막지는 않습니다. ' +
      '강제 해제는 사용자 전용이며(에이전트 툴에는 없습니다) 기록에 ip·ua 와 함께 남습니다.',
    /** 안내 — 목록 위(굵게 둘 = {coop} · {force}) */
    noticeRich:
      '머신은 여러 워크스페이스가 같이 쓰는 공용 자산입니다. 잠금은 {coop}이라 허브가 실행을 막지는 않습니다. ' +
      '{force}이며(에이전트 툴에는 없습니다) 기록에 ip·ua 와 함께 남습니다.',
    coop: '협조 규약',
    forceUserOnly: '강제 해제는 사용자 전용',
    /** 강제 해제 사유를 묻는 prompt — 적은 사유는 서버 기록에 그대로 */
    reasonPrompt: '사유(기록에 남습니다 · 비워도 됩니다)',
    /** 서버가 message 를 안 줬을 때 */
    forceFailed: '강제 해제 실패',
    // ── 상태 칸 수치 ──
    statHolders: '쥔 쪽',
    statQueue: '대기',
    statOnline: '온라인',
    statToday: '오늘 잠금',
    /** since = 허브 현지 자정("MM-DD HH:MM") */
    statTodayTitle: (since: string) => `허브 현지 ${since}부터 잡힌 수`,
    statLastUse: '마지막 사용',
    holdersCaption: (n: number) => `쥔 쪽 · ${n}`,
    noHolders: '없음 — 줄 맨 앞이 다음 판정 때 잡힙니다',
    queueCaption: (n: number) => `줄 · ${n}`,
    noQueue: '기다리는 요청 없음',
    // ── 쥔 쪽 카드 ──
    /** 잠금에 설명(note)이 없을 때 */
    noNote: '설명 없음',
    /** since = 잡힌 시각("HH:MM") · elapsed = 경과 */
    sinceElapsed: (since: string, elapsed: string) => `${since}부터 · ${elapsed} 경과`,
    /** 앞 " · " 포함 */
    overExpected: ' · 예상을 넘김',
    /** 밝힌 예상 · 임대(분) — {left} = 남은 시간(요소) */
    planLease: (expected: number, lease: number) => `예상 ${expected}분 · 임대 ${lease}분 · {left}`,
    planLeaseNone: (lease: number) => `예상 없음 · 임대 ${lease}분 · {left}`,
    forceTitle: '사용자 전용 — 기록에 남습니다',
    force: '강제 해제',
    forceNote: '사용자 전용 · ip·ua 와 함께 기록됩니다',
    // ── 줄 항목 ──
    /** why = 기다리는 이유(waitText) · elapsed = 줄에 선 지 */
    waited: (why: string, elapsed: string) => `${why} · ${elapsed} 대기`,
    /** 마지막 생존 신호 시각 — 뒤에 줄 경고(queueGone · queueNear)가 붙는다 */
    lastCheck: (at: string) => `대기 확인 ${at}`,
    dequeueTitle: '줄에서 빼기 — 사용자 전용',
    dequeue: '줄에서 빼기',
    // ── 사용 기록 ──
    tabClaims: '잠금 단위',
    tabRaw: '원시 기록',
    /** 모드 거르개 — 전부 */
    all: '전체',
    noEnded: '끝난 잠금 없음',
    notGranted: '잡히지 않음',
    recentEnded: (n: number) => `최근 끝난 잠금 ${n}건까지`,
    /** 원시 기록 표 머리 */
    colAt: '시각',
    colWhat: '무엇',
    colAgent: '에이전트',
    colClaim: '잠금',
    colAddr: '주소',
    /** total = 받은 사건 수 · shown = 거른 뒤 */
    rawFooter: (total: number, shown: number) =>
      `최근 ${total}건 중 ${shown}건 · 주소(ip·ua)는 REST 로 한 동작(감싸기 스크립트·대시보드)에만 남습니다 — MCP 툴로 한 동작은 비어 있습니다`,
    // ── 규칙표 · 등록 에이전트 ──
    rulesTitle: '규칙표',
    compat: '같이 돌 수 있나',
    rulesHistory: '변경 기록',
    hideReason: '이유 접기',
    showReason: '이유 보기',
    /** 같이 돌 수 있나 표의 칸 */
    canRun: '가능',
    conflict: '충돌',
    membersTitle: '등록 에이전트',
    membersOnline: (online: number, members: number) => `${online}/${members} 온라인`,
    /** at = 마지막으로 잡은 시각(허브 현지) */
    usedAt: (at: string) => `${at} 사용`,
    neverUsed: '사용 없음',
    /** 등록 에이전트 아래 — {fp} = 지문(요소) · {by} = 만든 에이전트 · {at} = 만든 시각 */
    footer: '지문 {fp} · 만든 이 {by} · {at}',
  },
};
