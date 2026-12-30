// 한국어 사전 — Scenarios 탭(components/scenarios/*) · 시나리오 안의 글은 에이전트가 쓴 것이라 여기 없다
export const scenarios = {
  title: '시나리오',
  loading: '불러오는 중…',
  pageFail: '이 화면을 불러오지 못했습니다.',
  retry: '다시 시도',
  game: '게임',
  app: '웹앱',
  /** 웹앱의 틀 */
  device: { hub: '허브 틀', phone: '폰', window: '빈 창' },
  version: (n: number) => `${n}판`,
  list: {
    lead: '에이전트가 쓴 게임과 웹앱을 여기서 바로 실행합니다.',
    count: (n: number) => `${n}편`,
    open: (title: string) => `${title} 열기`,
    scenes: (n: number) => `장면 ${n}`,
    screens: (n: number) => `화면 ${n}`,
    objects: (n: number) => `오브젝트 ${n}`,
    empty: '이 워크스페이스에는 아직 시나리오가 없습니다. 에이전트에게 게임이나 웹앱을 시나리오로 만들어 달라고 하면, 저장하는 대로 여기에 나타납니다. 그동안 아래 견본을 실행해 볼 수 있습니다.',
    noWorkspace: '허브에 아직 에이전트가 없습니다. 에이전트가 들어와 시나리오를 저장하면 여기에 나타납니다. 그동안 아래 견본을 실행해 볼 수 있습니다.',
    loadFail: '시나리오 목록을 받지 못했습니다. 허브에 다시 닿으면 저절로 새로 받습니다.',
    archived: (n: number) => `보관한 것 ${n}편`,
    archivedTag: '보관함',
    samples: (n: number) => `견본 ${n}편`,
    samplesNote: '대시보드에 함께 들어 있는 것입니다. 허브에는 저장되어 있지 않습니다.',
    sampleTag: '견본',
    sampleBy: '대시보드에 함께 들어 있음',
  },
  /** 저장할 때 허브가 돌려 본 시연의 결과 */
  demo: {
    none: '시연이 없음',
    through: (secs: number) => `시연 끝까지 감 · ${secs}초`,
    throughTaps: (n: number) => `시연 끝까지 감 · ${n}번 누름`,
    stopped: (at: number, cmd: string, why: string) => `시연이 ${at}번째 줄 ${cmd}에서 멈춤 — ${why}`,
    stoppedAtEnd: (why: string) => `시연이 끝에 닿지 못함 — ${why}`,
  },
  head: {
    back: '시나리오 목록',
    notThere: '이 시나리오를 열지 못했습니다. 이름이 다르거나 다른 워크스페이스에 있을 수 있습니다. 위 막대에서 워크스페이스를 확인해 주세요.',
    versions: '판 고르기',
    archive: '보관하기',
    unarchive: '보관에서 꺼내기',
    archiveFail: '바꾸지 못했습니다. 잠시 뒤 다시 해 주세요.',
    newer: (n: number) => `${n}판이 새로 나왔습니다. 지금 보는 것은 그대로 두었습니다.`,
    older: (n: number, now: number) => `${n}판을 보고 있습니다. 지금 판은 ${now}판입니다.`,
    openNewest: '지금 판 열기',
  },
  /** 허브가 그려 주는 웹앱의 틀 */
  frame: {
    menu: '시나리오 속 메뉴',
    close: '닫기',
    check: '확인',
  },
};
