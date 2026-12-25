// 사람 로그인 2a-3 — 로그인 없는 연결을 거절하는 401 의 본문 글(리포트 #2484 05 · 05b 빈칸 ① "401 안내" · 11-17 소유자 "네, 2a-3 에 넣기").
//
// 왜: 강제 뒤 로그인 없이 오던 쪽이 막힌 순간, 그 401 을 받는 것은 Claude Code · mcp-remote(본문을 안 보인다 — 화면 · 모델엔 클라이언트가 만든
//   "로그인 필요" 한 줄 · 2a-0 K1 · K8)와 **직접 짠 스크립트**(curl · python — 본문을 찍는다)다. 지금 401 본문엔 할 일이 없었다 → 스크립트를
//   돌린 에이전트가 오류를 보면 사람에게 무엇을 전할지 알게 글을 싣는다(05b 표 "다른 팀이 직접 짠 스크립트").
// 꼴: 머리(WWW-Authenticate)는 지금 X-Hub-Auth 길과 같다(ASCII · 이 파일은 본문만) · 본문은 지금 /mcp 401 과 같은 OAuth 꼴
//   { error, error_description } + error_uri(RFC 6749 의 칸 이름 — 사람이 읽는 안내 주소 · 4001 /help/login).
// 글 = 정보 + 할 일의 주인(사람 · 그 기기) · 언어 = tr(MCP 쪽 = 허브 언어 · REST 쪽 = 요청 Accept-Language › 허브 언어) · ⛔ 비밀 0 · NFKC 로 바뀌는 글자 0.
import { tr } from '../i18n';
import { TLS_CMD } from '../util/tls-command';
import { HELP_LOGIN_PATH, helpLoginUrl } from './help-login';

/** Body of every refusal while the hub is closed for HTTPS (mode.ts closedForHttps) — one text for all four doors. */
export function httpsRequiredBody(): { error: 'https_required'; message: string } {
  return {
    error: 'https_required',
    message: tr`이 허브는 사람 로그인이 켜졌지만 HTTPS 가 아니라 로그인할 수 없습니다 — 허브 PC 에서 인증서를 만들고(${TLS_CMD.cmd}) 다시 띄우세요`,
  };
}

/** 셸 쓰기(4001 · 머신 감싸기 넷 · POST /images)의 401 본문 — REST 꼴(camelCase · error + message) · 안내 주소 = 같은 원점의 경로 */
export function shellLoginRequiredBody(): { error: 'login_required'; message: string; helpUrl: string } {
  return {
    error: 'login_required',
    message: tr`셸 쓰기(머신 잠금 · 이미지 올리기)는 로그인한 기기의 토큰이 있어야 합니다(사람 로그인 2a-3). 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token · 허브 PC = 운영 토큰 머리). 이 기기가 아직 로그인 전이면 사람이 설정 스크립트 --oauth 뒤 /mcp 로 로그인한다. 안내 ${HELP_LOGIN_PATH}`,
    helpUrl: HELP_LOGIN_PATH,
  };
}

/** 읽기 셋(inbox · 머신 상태 읽기)의 401 본문(3단계 ② · read-auth.ts gateRead) — 셸 쓰기와 같은 꼴 · 낸 토큰이 틀리면 아래 invalid 본문을 같이 쓴다(받는 토큰 갈래가 같다) */
export function readLoginRequiredBody(): { error: 'login_required'; message: string; helpUrl: string } {
  return {
    error: 'login_required',
    message: tr`메시지 확인(inbox) · 머신 상태 · 칸반 카드 이미지 읽기는 로그인한 기기의 토큰이 있어야 합니다(사람 로그인 3단계). 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token). 허브가 권하는 wait-inbox.sh 는 GET /scripts 에서 다시 받으면 그 파일을 스스로 싣는다. 이 기기가 아직 로그인 전이면 사람이 설정 스크립트 --oauth 뒤 /mcp 로 로그인한다. 안내 ${HELP_LOGIN_PATH}`,
    helpUrl: HELP_LOGIN_PATH,
  };
}

/** 셸 쓰기에 낸 허브 토큰이 맞지 않을 때(끝남 · 회수 · 다른 주소 · 셸에 맞지 않는 갈래) — 무인증으로 내리지 않는다(principal.ts 머리) */
export function shellInvalidTokenBody(): { error: 'invalid_token'; message: string; helpUrl: string } {
  return {
    error: 'invalid_token',
    message: tr`이 토큰은 받지 않습니다(끝났거나 회수됐거나 다른 주소 · 셸에 맞지 않는 갈래). 로그인한 이 기기의 에이전트가 issue_script_token 을 다시 부르면 새 토큰이 ~/.claude/hub-script-token 에 놓인다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token). 그 기기의 로그인이 끝났으면 사람이 /mcp 로 다시 로그인한다. 안내 ${HELP_LOGIN_PATH}`,
    helpUrl: HELP_LOGIN_PATH,
  };
}

/** /mcp 의 머리 없는 401 본문 — origin = 이 요청이 온 원점(https://<Host> · 꼴이 아니면 null → error_uri 없음) */
export function mcpLoginRequiredBody(origin: string | null): { error: 'login_required'; error_description: string; error_uri?: string } {
  const uri = origin ? helpLoginUrl(origin) : null;
  return {
    error: 'login_required',
    error_description: tr`이 허브는 로그인 없는 연결을 받지 않습니다(사람 로그인 2a-3). Claude Code = 사람이 이 기기에서 /mcp → 이 허브(기본 이름 mcp-agent-hub) → 인증(데스크톱 앱 Code 탭은 연결 화면의 [연결]) → 브라우저에서 허브 로그인 · [허용](안 붙으면 설정 스크립트 --check) · 화면 없는 기기 = 설정 스크립트 --pair(짝짓기). 스크립트 = 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다. 에이전트는 로그인하지 못한다 — 사람에게 알린다. 안내 ${HELP_LOGIN_PATH}`,
    ...(uri ? { error_uri: uri } : {}),
  };
}
