// 한국어 사전 — 접속 기기 탭(components/devices/*)
export const devices = {
  /** DevicesPage.tsx — 탭 머리 · 주소별 접속 · 주소 카드 · 클라이언트 줄 */
  page: {
    loadFail: '접속 기기 조회 실패',
    /** 위 결과 글 띠의 닫기 단추 이름 */
    closeMsg: '글 닫기',
    title: '접속 기기',
    /** {at} = 갱신 시각(<span>) */
    updated: '갱신 {at}',
    refresh: '새로고침',
    enableNotify: '브라우저 알림 켜기',
    byAddress: '주소별 접속',
    loading: '로딩 중…',
    credentials: '로그인 · 자격',
    loadingLogins: 'MCP 로그인 목록을 읽는 중…',
    /** 숫자 카드 셋 */
    openNow: '지금 열린 세션',
    addresses: '주소(지금 / 기동 뒤)',
    hubBoot: '허브 기동',
    /** 루프백 접는 칸 */
    opsScripts: '허브 PC 운영 스크립트',
    openN: (n: number) => `열림 ${n}`,
    sinceBootN: (n: number) => `기동 뒤 ${n}`,
    /** {at} = 마지막 시각(<span>) */
    lastAt: '마지막 {at}',
    /** 주소 카드 — 점 풀이(title) */
    liveDot: '지금 열린 세션 있음',
    idleDot: '기동 뒤 봤지만 지금 열린 세션 없음',
    hubPc: '허브 PC',
    laptops: '노트북 이름',
    /** 클라이언트 표 머리 */
    colConn: '연결',
    colAuth: '인증(열린 세션)',
    colOpen: '열림 · 듣기',
    colAgent: '에이전트',
    colSinceBoot: '기동 뒤',
    colLast: '마지막',
    /** 클라이언트 줄 — 실린 세션 밖의 열린 세션 수 */
    otherN: (n: number) => `그 밖 ${n}`,
    listenN: (n: number) => `듣기 ${n}`,
    /** 좁은 화면에서만 보이는 칸 이름(끝 공백 포함) */
    agentPre: '에이전트 ',
    sinceBootPre: '기동 뒤 ',
    lastPre: '마지막 ',
    /** 펼친 세션 줄 — auth = 인증 갈래 글(view.badge) · start · last = 시각 */
    sessionLine: (
      ref: string,
      auth: string,
      start: string,
      last: string,
      reqs: number,
      streams: number,
    ) =>
      `세션 ${ref} · ${auth} · 시작 ${start} · 마지막 ${last} · 요청 ${reqs} · 스트림 ${streams}`,
    moreSessions: (n: number) => `… 그 밖 ${n}`,
  },
  /** devicesView.ts — 주소별 접속의 표시 규칙 */
  address: {
    /** 머리의 안내 셋(칩) */
    noteBoot: '기록은 허브 기동 뒤부터(메모리)',
    noteSelf: '에이전트 ID · 노트북 이름은 자기신고',
    noteAddr: '주소는 기기와 같지 않을 수 있음',
    /** 클라이언트 이름 한 줄 — ver = 앞에 공백을 붙인 판 또는 빈 글 */
    codeTabLabel: (ver: string) => `Code 탭${ver}`,
    desktopChatLabel: '데스크톱 채팅(mcp-remote)',
    scriptLabel: (name: string) => `스크립트 ${name}`,
    /** 클라이언트 칸 두 줄 — 큰 글 · 작은 글 */
    codeTab: 'Code 탭',
    desktopChat: '데스크톱 채팅',
    script: '스크립트',
    /** 판 · 에이전트가 여럿 — 첫째 외 n */
    andMore: (first: string, n: number) => `${first} 외 ${n}`,
    /** 결속 에이전트 없음(세션이 아직 툴을 안 불렀다) */
    unknownYet: '아직 모름',
    openListen: (open: number, streams: number) => `열림 ${open} · 듣기 ${streams}`,
    openOnly: (open: number) => `열림 ${open}`,
    multiLaptops: '노트북 이름이 여럿 — 이 주소 뒤에 기기가 여럿일 수 있음',
    /** 빈 화면 — bootedAt = 허브 기동 시각 */
    empty: (bootedAt: string) =>
      `허브 기동(${bootedAt}) 뒤 붙은 기기가 없습니다 — 기록은 기동 뒤부터입니다. 지난 며칠은 node test/auth-client/clients-from-logs.cjs`,
  },
  /** authView.ts — MCP 로그인 칸의 표시 규칙(배지 · 이름 · 풀이 · 띠) */
  view: {
    /** 세션 인증 갈래 배지 */
    badge: {
      oauth: 'MCP 로그인',
      device: '기기 토큰',
      script: '스크립트 토큰',
      ops: '운영 토큰',
      none: '인증 없음',
    },
    /** 짝짓기 둘째 줄 — owner = 앞에 " · " 를 붙인 주인 또는 빈 글 */
    pairSub: (name: string, owner: string) => `${name}${owner}(자기신고)`,
    noName: '(이름 없음)',
    unknownBrowser: '(브라우저 모름)',
    /** 지표의 "MCP 인증 없음"이 무엇을 세나 */
    dailyCountNote:
      '하루에 시작한 세션 수(mcp_auth_daily) — 주소 카드의 인증 배지는 지금 열린 세션이라 값이 다릅니다',
    /** 대시보드 로그인 줄 — 먼저 닿는 끝(at = 시각) */
    idleFirst: (at: string) =>
      `쉬면 끝 ${at} 에 먼저 닿음 — 그 브라우저에서 사람 동작이 있으면 늘어납니다`,
    capFirst: (at: string) => `상한 ${at} 에 먼저 닿음 — 끝나면 다시 로그인`,
    /** 승인 방식(approved_via) */
    viaCode: '첫 기기 코드',
    viaNumber: '번호 맞추기',
    /** MCP 클라이언트 종류(oauth_clients.kind) — cli 라벨 = 허용 화면(src/auth/oauth/approve.ts) 글의 머리 · 괄호 안은 툴팁(test/auth-view.test.ts 가 대조) */
    kindApp: '앱(Code 탭)',
    kindCli: '로컬 앱',
    kindCliTitle:
      '터미널 claude · 데스크톱 앱의 mcp-remote 다리 등 — 돌아갈 곳이 그 머신(루프백 http)이라 허브가 둘을 가르지 못합니다 · 무엇인지는 클라이언트 이름을 봅니다',
    kindOther: '그 밖',
    /**
     * 알려진 다리의 자기신고 이름 → 알아볼 이름(11-14 · 키 = 서버 REST clientNameMatch = src/auth/oauth/client-names.ts 표의 key ·
     * 글 = 그 표의 ko 와 같다 — test/auth-view.test.ts 가 대조) · ⛔ 이름이 같을 뿐 허브가 확인한 것이 아니다(글 끝 "등")
     */
    knownClient: {
      'mcp-remote': 'mcp-remote 다리(데스크톱 앱 등)',
    },
    /** 알아볼 이름 옆 작은 글 — raw = 클라이언트가 등록한 이름 그대로 */
    selfName: (raw: string) => `자기신고 이름 ${raw}`,
    /** 알아볼 이름의 툴팁 */
    knownClientTitle: (raw: string) =>
      `클라이언트가 "${raw}" 로 등록했습니다 — 알려진 다리가 쓰는 이름이라 알아볼 이름을 함께 보입니다 · 이름은 자기신고라 허브가 확인한 것은 아닙니다`,
    /** 남은 시간 */
    ended: '끝남',
    leftDays: (d: number, h: number) => `${d}일 ${h}시간 남음`,
    leftHours: (h: number, m: number) => `${h}시간 ${m}분 남음`,
    leftMinutes: (m: number) => `${m}분 남음`,
    /** MCP 로그인 줄의 끝 1시간 안 풀이 — 상한 · 쉬어서 끝 */
    endSoonCap:
      '상한(로그인 14일째 새벽 · 옛 로그인은 로그인 + 24시간)이라 1시간 안에 끝납니다 — 연장할 수 없습니다 · 끝나면 그 머신에서 /mcp 로 다시 로그인',
    endSoonIdle:
      '툴 호출이 24시간 없어 1시간 안에 끝납니다 — [연장]하거나 그 머신에서 툴을 부르면 이어집니다',
    /** [연장] 단추를 끄는 까닭 */
    extendBlocked: '상한에 닿아 연장할 수 없습니다 — 끝나면 그 머신에서 /mcp 로 다시 로그인',
    /** 머리 띠 — 기다리는 요청 수 */
    waitingBand: (n: number) =>
      `MCP 로그인 승인을 기다리는 요청 ${n}건(새 브라우저 · 짝짓기) — 접속 기기 탭에서 그 화면에 뜬 번호를 넣고 허용하세요(승인된 기기에서만)`,
    /** 기다리는 요청 줄 머리(title) — owner = 앞에 " · " 를 붙인 주인 또는 빈 글 */
    pairTitle: (name: string, owner: string, ip: string) =>
      `짝짓기 · ${name}${owner}(자기신고) · ${ip}`,
    browserTitle: (ip: string) => `새 브라우저 · ${ip}`,
    /** 경고판 알림 종류(서버 src/auth/notices.ts NoticeKind) */
    notice: {
      loginEnded: '로그인 끝',
      endingSoon: '끝 임박',
      newDevice: '새 기기 요청',
      reuse: '토큰 재사용',
      otherIp: '다른 주소',
      agentTwoDevices: '한 ID 두 기기',
      notReturned: '기동 뒤 안 돌아옴',
      /** 2a-3 — 로그인 없는 연결이 막힘(주소 · 클라이언트 하루 첫 번) */
      blockedConn: '막힌 연결',
    },
    /** 머리 띠 — 열린 경고판 알림 수 */
    noticeBand: (n: number) =>
      `허브 알림 ${n}건 — 접속 기기 탭 맨 위 경고판에서 보고 [확인]하세요(일부는 인증된 에이전트의 툴 응답에도 한 번 실립니다)`,
  },
  /** AuthPanels.tsx — 할 일 · 로그인 · 자격 · 지표 칸 */
  panels: {
    todo: '할 일',
    /** 기다리는 요청 카드 */
    waitingTitle: '기다리는 요청',
    waitingSub: '새 브라우저 · 짝짓기',
    notApproved:
      '이 브라우저는 승인된 기기가 아니라 허용할 수 없습니다 — MCP 로그인 승인 화면을 거친 브라우저의 대시보드에서 허용하세요.',
    waitingFoot:
      '새 브라우저 화면 · 그 머신의 터미널에 뜬 두 자리 번호를 넣습니다 · 틀리면 그 요청은 끝납니다 · 허용 · 거절은 6자리를 다시 묻습니다',
    kindPair: '짝짓기',
    kindBrowser: '새 브라우저',
    /** 둘째 줄 — sub = 브라우저 이름 · 머신 이름(authView waitingSub) · at = 요청 시각 */
    requested: (sub: string, at: string) => `${sub} · 요청 ${at}`,
    numberLabel: '두 자리 번호',
    numberAria: (ip: string) => `번호 ${ip}`,
    allow: '허용',
    deny: '거절',
    /** 경고판 카드 */
    noticeTitle: '경고판',
    openCount: (n: number) => `열린 알림 ${n}`,
    noticeSub: '허브 알림 — 일부는 인증된 에이전트의 툴 응답에도 한 번 실립니다',
    noOpen: '열린 알림 없음',
    raised: (at: string, toAgents: boolean) =>
      `생김 ${at} · ${toAgents ? '인증된 에이전트의 다음 툴 응답에 한 번 실립니다' : '에이전트에게는 싣지 않습니다'}`,
    /** [확인] 단추 · 닫힌 줄의 확인 · 풀림 시각 */
    ack: '확인',
    ackedAt: (at: string) => `확인 ${at}`,
    resolvedAt: (at: string) => `풀림 ${at}`,
    /** MCP 로그인 카드 */
    famTitle: 'MCP 로그인',
    famSub: '머신의 Claude Code',
    famRight: '연장은 6자리 확인 · 상한은 넘을 수 없음',
    /** 빈 목록 */
    none: '없음',
    /** 시각 칸이 비었을 때(마지막 툴 호출 · 마지막 사용 · 마지막 본 때) */
    noTime: '없음',
    colLogin: '로그인(주소 · 시작)',
    colKind: '종류',
    colOpen: '열린 세션',
    colLastCall: '마지막 툴 호출',
    colLeft: '남은 시간',
    signedInAt: (at: string) => `로그인 ${at}`,
    /** 좁은 화면에서만 보이는 칸 이름(끝 공백 포함) */
    openPre: '열린 세션 ',
    lastCallPre: '마지막 툴 호출 ',
    leftPre: '남은 시간 ',
    countdownTitle:
      '툴 호출이 24시간 없으면 끝 · 툴을 부르거나 [연장]하면 이어진다 · 상한은 못 넘는다',
    capAt: (at: string) => `상한 ${at}`,
    /** 상한 시각 뒤에 붙는다(앞 공백 포함) */
    atCap: ' (지금 끝 = 상한)',
    extendedAt: (at: string) => ` · 연장 ${at}`,
    extendTitle: '쉬는 시계를 지금으로(6자리 다시) — 상한은 못 넘는다',
    extend: '연장',
    disconnectTitle: '이 로그인을 끝내고 그 머신의 세션을 바로 닫는다(6자리 다시)',
    disconnect: '끊기',
    /** 스크립트 토큰 줄 — note = 무슨 스크립트(자기신고) · agent = scriptAgent(…) 또는 빈 글 */
    scriptLine: (note: string, agent: string, open: number) =>
      `스크립트 토큰 · ${note}(자기신고)${agent} · 열린 세션 ${open}`,
    scriptNoNote: '(무슨 스크립트인지 안 밝힘)',
    scriptAgent: (agent: string) => ` · 받은 에이전트 ${agent}`,
    /** at = 받은 때 · ip = 받은 주소 · last = 마지막 사용 · lastIp = scriptLastIp(…) 또는 빈 글 */
    scriptMeta: (at: string, ip: string, last: string, lastIp: string) =>
      `받은 때 ${at}(${ip}) · 마지막 사용 ${last}${lastIp} · 끝 = 이 로그인과 함께`,
    scriptLastIp: (ip: string) => ` · 마지막 주소 ${ip}`,
    revoke: '회수',
    famFoot:
      '쓰는 동안 이어집니다 — 툴 호출이 24시간 없으면 끝 · 길어도 로그인 14일째 새벽(상한) · [연장] · [끊기]는 6자리를 다시 묻습니다',
    /** 짝지은 머신 카드 */
    pairedTitle: '짝지은 머신',
    pairedSub: '기기 토큰 · 화면 없는 머신',
    pairedNone: '없음 — 화면 없는 머신에서 bash setup-hub-tls.sh --pair',
    boundIp: (ip: string) => `묶인 주소 ${ip}`,
    expired: '끝남',
    /** 이름 · 값 줄의 이름 */
    kEnd: '끝',
    kLastUsed: '마지막 사용',
    kOpen: '열린 세션',
    kOwner: '주인',
    /** who = 머신이 밝힌 주인 */
    selfReported: (who: string) => `${who}(자기신고)`,
    extend30: '연장 30일',
    /** 승인된 브라우저 카드 */
    browsersTitle: '승인된 브라우저',
    browsersSub: 'MCP 로그인을 허용할 수 있는 브라우저',
    browsersNone: '없음 — 첫 기기는 MCP 로그인 승인 화면에서 허브 PC 키 폴더의 코드로 넣습니다',
    unknownBrowser: '(브라우저 모름)',
    thisBrowser: '이 브라우저',
    /** via = 승인 방식 글(view.viaCode · viaNumber) */
    approvedVia: (via: string) => `승인 방식 · ${via}`,
    approvedLast: (at: string, last: string) => `승인 ${at} · 마지막 ${last}`,
    /** 지표 */
    metrics: '지표',
    readyTitle: '로그인 없는 연결(2a-3 강제)',
    ready: '0 유지',
    notReady: '0 아님',
    readySub: 'MCP 는 0 이어야 합니다(막힘) · 셸은 거절한 수',
    mcpNone: 'MCP 인증 없음',
    shellNone: '셸 토큰 없음',
    countOnly:
      '강제 중(2a-3) — 로그인 없는 MCP 연결 · 토큰 없는 셸 쓰기는 401 로 거절합니다(셸은 거절한 것도 셉니다) · 막힌 연결은 위 경고판의 "막힌 연결"',
    shellTitle: '셸 쓰기 · 머리 갈래별',
    shellSub: '머신 잠금 감싸기 · 이미지 올리기 — 오늘 · 어제 · 그제',
    /** 표 줄 이름(셸 쓰기 · 세션) */
    rowNoToken: '토큰 없음',
    rowScript: '스크립트 토큰',
    rowDevice: '기기 토큰',
    rowInvalid: '틀린 토큰',
    rowOther: '그 밖',
    shellSources: '토큰 없는 셸 쓰기의 출처',
    sessionTitle: 'MCP 세션 인증 갈래',
    sessionSub: '오늘 · 어제 · 그제 — 하루에 시작한 세션 수',
    rowNoAuth: '인증 없음',
    rowOauth: 'MCP 로그인',
    rowOps: '운영 토큰',
    sessionSources: '인증 없는 세션의 출처',
    /** 읽기 셋(3단계 ① 세기) */
    readTitle: '읽기 셋 · 머리 갈래별(3단계 ① 세기)',
    readSub: '메시지 기다리기 · 머신 상태 읽기 — 오늘 · 어제 · 그제 · 막지 않고 셉니다(토큰 없음이 0 이 되면 3단계 ② 에서 막음)',
    rowSession: '대시보드 세션',
    rowHubPc: '허브 PC 직접(운영 예외)',
    readSources: '토큰 없는 읽기의 출처',
    readRoute: { inbox: '메시지 기다리기', machines: '머신 목록', machine: '머신 상세', card_image: '칸반 카드 이미지' } as Record<string, string>,
    /** 사흘 0 배지 */
    zero3: '사흘 0',
    notZero3: '사흘 0 아님',
    /** 날 이름(오늘 먼저) */
    today: '오늘',
    yesterday: '어제',
    dayBefore: '그제',
    /** 표 첫 칸 머리 */
    colBranch: '갈래',
  },
  /** useAuthOverview.ts — 바꾸는 동작의 결과 글(실패는 서버 글 message 가 없을 때) */
  actions: {
    loadFail: 'MCP 로그인 목록을 못 읽었습니다',
    failed: '하지 못했습니다',
    /** at = 새 끝 시각 */
    extendedCap: (at: string) => `연장했습니다 — 상한(${at})까지만 늘었습니다`,
    extendedTo: (at: string) => `연장했습니다 — 끝 ${at}(그동안 툴 호출이 없어도)`,
    extendFail: '연장하지 못했습니다',
    denied: '거절했습니다',
    allowedPair: '허용했습니다 — 그 머신이 곧 기기 토큰을 받아 갑니다',
    allowedBrowser: '허용했습니다 — 그 브라우저 화면이 곧 허용 화면으로 바뀝니다',
    famRevoked: 'MCP 로그인을 끊었습니다 — 그 머신의 세션을 닫았습니다',
    tokenExtended: '기기 토큰을 30일 연장했습니다',
    tokenRevoked: '기기 토큰을 회수했습니다 — 그 머신의 세션을 닫았습니다',
    browserRevoked: '승인된 브라우저를 회수했습니다',
    scriptRevoked:
      '스크립트 토큰을 회수했습니다 — 그 토큰의 세션을 닫았습니다(그 머신의 로그인은 그대로)',
    acked: '확인했습니다 — 그 알림은 에이전트에게도 더 안 싣습니다',
  },
};
