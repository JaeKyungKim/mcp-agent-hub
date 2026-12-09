// 한국어 사전 — 시작하기 체크리스트(start/* · 12-01 · 소유자 O1 ~ O5 "권고대로"). 처음 쓰는 사람 눈높이 — 한 단계 한 줄 + 필요하면 보조 한 줄.
// 명령 · 툴 이름 · 메뉴 이름(Flow · Reports)은 바꾸지 않는다 — 그대로 쳐야 한다.
export const start = {
  /** 위 막대 단추 — 탭이 아니다(메뉴 이름은 바깥 글이 부른다 · nav/menu.ts 머리 ②) */
  button: '시작하기',
  buttonTitle: '시작하기 — 처음 쓰는 다섯 단계 보기',
  title: '시작하기',
  intro: '허브를 처음 쓰는 다섯 단계입니다. 끝낸 단계는 허브 자료를 보고 저절로 체크됩니다.',
  progress: (done: number, total: number) => `${total}단계 중 ${done}단계 끝`,
  ready: '준비 끝',
  readyBody: '다섯 단계를 모두 마쳤습니다. 이 창은 더 저절로 뜨지 않고, 위 막대의 "시작하기" 로 언제든 다시 엽니다.',
  later: '나중에',
  close: '닫기',
  /** ✕ 단추의 읽기 이름 */
  closeLabel: '시작하기 닫기',
  /** 단계 표시 옆의 상태(화면 읽기 프로그램) */
  state: { done: '끝', todo: '할 일', skipped: '건너뜀', unknown: '확인 중' },
  unknownNote: '허브 자료를 아직 받지 못했습니다.',
  copy: '복사',
  copied: '복사했습니다',
  copyFail: '복사하지 못했습니다 — 글을 골라 직접 복사하세요',
  /** 끝난 단계의 명령 · 예문을 다시 펼치기 */
  again: '다시 보기',
  steps: {
    account: {
      title: '첫 계정 · 로그인',
      done: (login: string) => `로그인돼 있습니다 — ${login}`,
      setup: '첫 계정을 만드세요. 만들기 전엔 LAN 의 누구나 이 허브를 씁니다.',
      setupSub: '허브 PC 의 브라우저에서만 열립니다 · 일회용 코드는 키 폴더의 setup-code.txt 에 있습니다.',
      setupOpen: '계정 만들기',
      https: 'LAN 에 열렸지만 HTTPS 가 꺼져 있어 로그인을 켤 수 없습니다.',
      httpsSub: '허브 PC 에서 {cmd} 로 인증서를 만들고 허브를 다시 띄우세요.',
      off: '이 허브는 이 PC 만 받아서 로그인이 없습니다.',
      offSub: '받는 주소가 127.0.0.1(HUB_HOST 기본값)이라 다른 PC 는 닿지 않습니다.',
    },
    thisPc: {
      title: '이 PC 의 Claude Code 연결',
      done: 'Claude Code 가 허브에 붙었습니다.',
      login: '이 PC 에서 Claude Code 를 열고 /mcp → mcp-agent-hub → Authenticate 를 고르세요.',
      loginSub: '브라우저에서 허브 계정으로 로그인하고 요청을 허용하면 체크됩니다.',
      off: '이 PC 에서 Claude Code 를 열고 /mcp 에 mcp-agent-hub 가 connected 로 보이는지 확인하세요.',
      offSub: 'Claude Code 가 허브에 붙으면 저절로 체크됩니다.',
    },
    otherPc: {
      title: '다른 PC 연결',
      lead: '그 PC 의 PowerShell 에 붙여 넣으세요.',
      shToggle: 'macOS · Linux · Git Bash',
      shLead: '터미널에 붙여 넣으세요.',
      sub: '스크립트가 보여 주는 CA 지문을 허브 PC 의 것과 대조한 뒤, 그 PC 의 Claude Code 를 다시 열고 /mcp → Authenticate 를 고르세요.',
      /** 이 대시보드를 루프백 이름(localhost)으로 열어 허브 주소를 모를 때 명령에 넣는 자리표 */
      hostPlaceholder: '<허브 주소>',
      hostHint: '이 대시보드를 허브 PC 의 LAN 주소로 열면(예: https://192.0.2.10:5173) 주소가 채워집니다.',
      https: '먼저 ① 의 HTTPS 를 켜야 이 명령이 통합니다.',
      done: '다른 PC 가 허브에 붙었습니다.',
      /** 끝난 뒤 명령을 다시 펼치는 단추 */
      more: 'PC 더 붙이기',
      off: '이 설치는 이 PC 만 받습니다 — 이 단계는 건너뜁니다.',
      skip: '이 PC 만 쓰기 — 건너뛰기',
      skipped: '건너뛰었습니다 — 이 PC 만 씁니다.',
      unskip: '되돌리기',
    },
    agent: {
      title: '첫 에이전트 등록',
      lead: 'Claude Code 에 이 글을 붙여 넣으세요.',
      sub: '워크스페이스 · 프로젝트 이름은 바꿔도 됩니다 — 같은 워크스페이스의 에이전트끼리 메시지를 주고받습니다.',
      /** 붙여 넣을 예문 — 워크스페이스 · 프로젝트 · 노트북 이름은 지어낸 것 */
      prompt:
        'MCP Agent Hub 에 에이전트로 등록해 줘. register_agent 로 workspace "my-team", project "my-app", laptop "pc1" 로 등록하고, 받은 에이전트 ID 를 알려 줘.',
      done: (n: number) => `에이전트 ${n}곳이 등록돼 있습니다.`,
    },
    first: {
      title: '첫 메시지나 첫 리포트',
      lead: '에이전트에게 메시지를 보내거나(send_message) 리포트를 올리게(register_report) 해 보세요.',
      sub: '대화는 Flow 화면에, 리포트는 Reports 탭에 보입니다.',
      done: '허브에 첫 메시지나 리포트가 생겼습니다.',
      /** 고리 — name = 메뉴 이름(Flow · Reports) */
      open: (name: string) => `${name} 열기`,
    },
  },
};
