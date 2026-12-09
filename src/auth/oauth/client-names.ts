// 알려진 다리의 자기신고 이름 → 알아볼 이름(11-14 작은 고침 ② · 리포트 hub-auth-k6 #2276 04 절 R7) — 표는 여기 하나.
//
// 데스크톱 앱(채팅 · 로컬 에이전트 모드)은 mcp-remote 다리로 허브에 붙는다 — mcp-remote 가 OAuth 등록(DCR)에 싣는 client_name 이
//   "MCP CLI Proxy" 라 접속 기기 탭 · 경고판에서 데스크톱 앱인지 알아보기 어려웠다(K6 · 허브 PC).
// ⛔ 이름은 자기신고다 — 누구나 그 이름으로 등록할 수 있다. "같은 이름"일 뿐 허브가 확인한 것이 아니다 →
//   저장 값(oauth_clients.client_name · kind · 등록 · 로그 · auth_events 기록)은 그대로 두고, 대시보드 · 경고판 · MCP 로그인 허용 화면만
//   알아볼 이름과 함께 원래 이름을 보인다
//   (글 끝 "등" · "자기신고" — 확인한 것처럼 읽히지 않게).
// 대시보드는 GET /auth/overview 의 families[].clientNameMatch(이 표의 key)를 받아 제 사전(hub-ui devices.view.knownClient)으로 그린다 —
//   표에 줄을 더하면 그 사전(ko · en)에도 같은 key · 같은 글(hub-ui/test/auth-view.test.ts 가 이 파일을 글로 읽어 대조한다).
// 서버 글: 경고판(notices.ts clientText)은 허브 언어(HUB_LANG = ko 칸 · en 칸 — 다국어 2단계) · MCP 로그인 허용 화면(oauth/approve.ts)은 화면 언어(ko · en).
// 맞추기 = 글자 그대로(대소문자 · 빈칸까지 — 저장 값은 등록 때 oneLine 으로 이미 한 줄).

export interface KnownClientName {
  /** DCR client_name 그대로 */
  name: string;
  /** REST clientNameMatch 값 = 대시보드 사전 키 */
  key: 'mcp-remote';
  /** 서버 글(경고판 · 허용 화면의 ko)의 알아볼 이름 — 대시보드 사전 ko 와 같은 글 */
  ko: string;
  /** 서버 글(HUB_LANG=en 경고판 · 허용 화면의 en)의 알아볼 이름 — 대시보드 사전 en 과 같은 글 */
  en: string;
}

export const KNOWN_CLIENT_NAMES: ReadonlyArray<KnownClientName> = [
  {
    name: 'MCP CLI Proxy',
    key: 'mcp-remote',
    ko: 'mcp-remote 다리(데스크톱 앱 등)',
    en: 'mcp-remote bridge (desktop app etc.)',
  },
];

/** 자기신고 이름이 표의 알려진 다리 이름과 글자 그대로 같으면 그 줄 · 아니면 null */
export function knownClientName(name: string | null | undefined): KnownClientName | null {
  if (!name) return null;
  return KNOWN_CLIENT_NAMES.find((k) => k.name === name) ?? null;
}
