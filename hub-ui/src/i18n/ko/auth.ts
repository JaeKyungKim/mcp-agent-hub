// 한국어 사전 — 사람 로그인 · 세션 시계 · 알림 띠(auth/*)
export const auth = {
  /** AuthGate.tsx — 로그인 화면 · TOTP 다시 대화창 · 머리줄 계정 메뉴 */
  gate: {
    httpsTitle: 'HTTPS 가 필요합니다',
    /** {cmd} = 인증서를 만드는 명령(<code>) */
    httpsBody:
      '이 허브는 로그인이 켜졌지만 HTTPS 가 아니라 로그인할 수 없습니다. 허브 PC 에서 인증서를 만들고({cmd}) 허브를 다시 띄우세요.',
    /** 로그인 실패 — 서버 글(message)이 없을 때 */
    loginFailed: '로그인하지 못했습니다',
    title: 'MCP Agent Hub — 로그인',
    hint: 'ID · 비밀번호 · 인증 앱의 6자리',
    /** 양식 이름 · 보내기 단추 */
    signIn: '로그인',
    password: '비밀번호',
    /** 6자리 칸(자리 글 · 이름) */
    code: '6자리',
    checking: '확인 중…',
    /** {link} = 허브 안내 8 절 링크(phoneHelpLink) */
    phoneHelp: '휴대폰(인증 앱)을 바꾸거나 잃었으면 허브 PC 에서 다시 정합니다 — {link}',
    phoneHelpLink: '안내 8 절',
    /** TOTP 다시 실패 — 서버 글(message)이 없을 때 */
    stepUpWrong: '맞지 않습니다',
    /** TOTP 다시 대화창 이름 */
    stepUpLabel: 'TOTP 다시',
    stepUpTitle: '영향이 큰 동작입니다',
    stepUpBody: '인증 앱의 6자리를 다시 넣으세요(5분 동안 유효).',
    cancel: '취소',
    confirm: '확인',
    /** 계정 단추(로그인한 ID) 풀이 · 이름 */
    accountTitle: '로그인한 곳 · 회수 = 접속 기기 탭',
    account: '계정',
    signOut: '로그아웃',
    checkingHub: '허브 확인 중…',
  },
  /** AuthWaitingBand.tsx — 머리 띠(글은 devices.view 의 waitingBand · noticeBand) */
  band: {
    openDevices: '접속 기기 열기',
  },
  /** LoginSessions.tsx — 대시보드 로그인 목록(접속 기기 탭) */
  sessions: {
    loadFail: '로그인 목록을 못 읽었습니다',
    revokeFail: '회수하지 못했습니다',
    /** 카드 제목 · 칸 이름 */
    title: '대시보드 로그인(이 계정)',
    sub: '브라우저마다 따로 · 회수하면 그 브라우저는 다시 로그인 · 회수는 6자리를 다시 묻는다',
    unknownBrowser: '(브라우저 모름)',
    thisBrowser: '이 브라우저',
    timeLeft: '남은 시간',
    /** 이름 · 값 줄의 이름 */
    kSignedIn: '로그인',
    kLast: '마지막',
    kIdleEnd: '쉬면 끝',
    kCap: '상한',
    revoke: '회수',
    none: '없음',
  },
  /** SessionCountdown.tsx — 머리줄 시계 · 끝 5분 전 창 */
  countdown: {
    /** 머리줄 시계 — left = 흐르는 남은 시간 글(clock.*) */
    clockAria: (left: string) => `로그인 남은 시간 ${left}`,
    clock: (left: string) => `로그인 ${left}`,
    /** 창 이름 */
    dialog: '곧 로그아웃',
    ended: '로그인이 끝났습니다',
    soon: '곧 로그아웃됩니다',
    endedBody: '허브에 확인하고 로그인 화면으로 넘어갑니다…',
    signOutNow: '지금 로그아웃',
    extending: '연장 중…',
    extend: '연장',
    close: '닫기',
  },
  /** SetupBanner.tsx — 계정 0개 안내 띠 */
  setup: {
    /** {cmd} = 인증서를 만드는 명령(<code>) */
    httpsBody:
      '로그인 계정이 아직 없습니다 — 이 허브는 HTTPS 가 아니라 등록할 수 없습니다. 허브 PC 에서 인증서를 만들고({cmd}) 허브를 다시 띄우세요.',
    noAccount:
      '로그인 계정이 아직 없습니다 — 등록하기 전까지는 누구나 로그인 없이 이 대시보드를 씁니다.',
    open: '등록 화면 열기',
    hubPcOnly: '허브 PC 의 브라우저에서만 열립니다',
  },
  /** authClient.ts — 연결 실패(서버 글이 없을 때) */
  client: {
    unreachable: '허브에 닿지 못했습니다',
    logoutFailed: '로그아웃하지 못했습니다 — 아직 로그인되어 있습니다. 잠시 뒤 다시 누르세요',
  },
  /** sessionClock.ts — 흐르는 남은 시간 글 · 풀이 */
  clock: {
    ended: '끝남',
    /** 하루 넘게 */
    days: (d: number, h: number) => `${d}일 ${h}시간`,
    /** 한 시간 넘게 — mm = 두 자리 분 */
    hours: (h: number, mm: string) => `${h}시간 ${mm}분`,
    /** 머리줄 숫자 풀이(title) — 쉬어서 끝 · 절대 끝 */
    titleIdle:
      '대시보드 로그인 남은 시간 — 사람 동작(누르기 · 키 · 스크롤)이 1시간 없으면 로그아웃 · 동작하면 저절로 늘어납니다(길어도 로그인 24시간)',
    titleAbsolute: '대시보드 로그인 남은 시간 — 로그인 24시간이 다 됐습니다 · 끝나면 다시 로그인',
    /** 끝 5분 전 창의 글 — 쉬어서 끝 · 절대 끝 */
    warnIdle: '사람 동작이 한동안 없어 곧 로그아웃됩니다. 이어 쓰려면 [연장]을 누르세요.',
    warnAbsolute:
      '로그인 24시간이 다 돼 곧 로그아웃됩니다 — 연장해도 그때 끝납니다. 끝나면 다시 로그인하세요.',
  },
  /** useAuthWaiting.ts — 브라우저 알림(제목 · 본문) */
  waiting: {
    title: 'MCP 로그인 승인 요청',
    body: (n: number) =>
      `승인을 기다리는 요청 ${n}건(새 브라우저 · 짝짓기) — 대시보드 접속 기기 탭`,
    noticesTitle: '허브 알림',
    noticesBody: (n: number) => `열린 허브 알림 ${n}건 — 대시보드 접속 기기 탭 경고판`,
  },
};
