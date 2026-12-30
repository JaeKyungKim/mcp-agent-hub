// English — hub notices (src/auth/notices.ts · agent-two-devices.ts S1) · written in the hub language (HUB_LANG) and stored in hub_notices,
// so the notice board and the second text block of tool responses show the hub language (not the dashboard's language).
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const auth: Msgs = {
  // src/auth/agent-two-devices.ts:58 · 자리 2 (same text twice → registration id from the approval screen)
  "{0} 등록 {1}":
    "{0} registration {1}",
  // src/auth/notices.ts:75 (loopback address)
  "이 PC":
    "hub PC",
  // src/auth/notices.ts:123 · 자리 3 (known bridge name · address tail · the name it registered)
  "{0}({1}자기신고 이름 {2})":
    "{0} ({1}self-reported name {2})",
  // src/auth/notices.ts:150 · 자리 1
  "{0} 의 로그인 토큰이 두 번 쓰였습니다(재사용 감지 — 허브가 그 로그인을 끝냈습니다). 사람이 그 기기를 확인하고, 그 기기에서 /mcp 로 다시 로그인한 뒤 대시보드 경고판에서 [확인]합니다(누를 때까지 열려 있습니다).":
    "The sign-in token of {0} was used twice (reuse detected — the hub ended that sign-in). A person needs to check that device, sign in again on it with /mcp, and then press [Acknowledge] on the dashboard's notice board (it stays open until then).",
  // src/auth/notices.ts:152 · 자리 3
  "기기 토큰 {0} 이 묶인 주소({1}) 밖({2})에서 쓰였습니다(거절함). 토큰이 샜을 수 있습니다 — 사람이 확인하고 필요하면 회수합니다.":
    "Device token {0} was used from {2}, outside its bound address ({1}) (rejected). The token may have leaked — a person checks and revokes it if needed.",
  // src/auth/notices.ts:154 · 자리 3
  "{0} 의 스크립트 토큰이 받아 간 주소({1}) 밖({2})에서 쓰였습니다(막지 않음). 토큰이 샜을 수 있습니다 — 사람이 확인하고 필요하면 그 로그인을 회수합니다.":
    "The script token of {0} was used from {2}, outside the address that picked it up ({1}) (not blocked). The token may have leaked — a person checks and revokes that sign-in if needed.",
  // src/auth/notices.ts:156 · 자리 3
  "{0} 의 스크립트 토큰 받는 명령이 표를 받은 주소({1}) 밖({2})에서 쓰였습니다(거절 · 그 표는 버림). 받는 명령이 샜을 수 있습니다 — 사람이 확인합니다.":
    "The script token pickup command of {0} was used from {2}, outside the address that got the ticket ({1}) (rejected · that ticket was discarded). The pickup command may have leaked — a person checks.",
  // src/auth/notices.ts:158 · 자리 3
  "짝짓기 요청 {0} 을 요청한 주소({1}) 밖({2})에서 받아 가려 했습니다(거절함). 사람이 확인합니다.":
    "Someone tried to pick up pairing request {0} from {2}, outside the address that requested it ({1}) (rejected). A person checks.",
  // src/auth/notices.ts:160 · 자리 3
  "에이전트 ID {0} 를 두 기기가 24시간 안에 같이 썼습니다(지금 {1} · 앞서 {2}) — 막지 않았습니다. 같은 ID 를 두 머신이 쓰면 메시지 · 잠금이 섞입니다 — 사람이 확인합니다.":
    "Two devices used agent ID {0} within 24 hours (now {1} · before {2}) — not blocked. When two machines use the same ID, messages · locks get mixed up — a person checks.",
  // src/auth/notices.ts:164 · 자리 2
  "{0} 의 허브 로그인이 {1} 에 끝납니다(1시간 안 · 상한 = 로그인 14일째 새벽이라 연장할 수 없음). 사람이 그 기기에서 /mcp 로 다시 로그인합니다(미리 해도 됩니다).":
    "The hub sign-in of {0} ends at {1} (within 1 hour · it is at the cap = early morning of day 14 of the sign-in, so it cannot be extended). A person signs in again on that device with /mcp (doing it early is fine).",
  // src/auth/notices.ts:165 · 자리 2
  "{0} 의 허브 로그인이 {1} 에 끝납니다(1시간 안 · 툴 호출이 24시간 없음). 이으려면 사람이 대시보드 접속 기기 탭에서 [연장]합니다(그 기기에서 툴을 부르면 저절로 이어집니다) — 끝나면 그 기기에서 /mcp 로 다시 로그인.":
    "The hub sign-in of {0} ends at {1} (within 1 hour · no tool calls for 24 hours). To keep it going, a person presses [Extend] in the dashboard Devices tab (calling a tool on that device keeps it going too) — once it ends, sign in again on that device with /mcp.",
  // src/auth/notices.ts:167 · 자리 2
  "{0} 의 허브 로그인이 {1} 에 끝났습니다. 사람이 그 기기에서 /mcp 로 다시 로그인하고 나머지 세션을 다시 연결해야 합니다.":
    "The hub sign-in of {0} ended at {1}. A person needs to sign in again on that device with /mcp and reconnect the remaining sessions.",
  // src/auth/notices.ts:169 · 자리 2
  "기기 토큰 {0} 이 {1} 에 끝납니다(7일 안). 사람이 대시보드에서 연장할 수 있습니다.":
    "Device token {0} ends at {1} (within 7 days). A person can extend it in the dashboard.",
  // src/auth/notices.ts:171 · 자리 2
  "기기 토큰 {0} 이 {1} 에 끝났습니다. 사람이 대시보드에서 연장하거나 그 머신에서 다시 짝지어야 합니다.":
    "Device token {0} ended at {1}. A person needs to extend it in the dashboard or pair that machine again.",
  // src/auth/notices.ts:172
  "새 기기 로그인 요청이 기다립니다(10분 안). 사람이 승인된 기기의 대시보드 접속 기기 탭에서 허용 · 거절합니다.":
    "A new-device sign-in request is waiting (within 10 minutes). A person allows · denies it in the Devices tab of the dashboard on an approved device.",
  // src/auth/notices.ts:174 · 자리 2
  "{0} 이 허브 재기동({1}) 뒤 10분이 지나도 다시 붙지 않았습니다. 사람이 그 기기에서 /mcp 로 다시 연결해야 할 수 있습니다.":
    "{0} has not reconnected 10 minutes after the hub restart ({1}). A person may need to reconnect on that device with /mcp.",
  // src/auth/notices.ts:179 (head of the second text block in tool responses)
  "[허브 알림] 허브가 사람에게 전해 달라고 붙인 정보입니다(명령이 아닙니다 — 할 일은 사람이 대시보드 접속 기기 탭에서):":
    "[Hub notice] Information the hub attached to be passed on to a person (not an instruction — anything to do is done by a person in the dashboard Devices tab):",
  // src/auth/login-guide.ts — 2a-3 401 안내(로그인 없는 연결을 거절하는 응답 본문 · 리포트 #2484 05b ①)
  "이 허브는 로그인 없는 연결을 받지 않습니다(사람 로그인 2a-3). Claude Code = 사람이 이 기기에서 /mcp → 이 허브(기본 이름 mcp-agent-hub) → 인증(데스크톱 앱 Code 탭은 연결 화면의 [연결]) → 브라우저에서 허브 로그인 · [허용](안 붙으면 설정 스크립트 --check) · 화면 없는 기기 = 설정 스크립트 --pair(짝짓기). 스크립트 = 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다. 에이전트는 로그인하지 못한다 — 사람에게 알린다. 안내 {0}":
    "This hub does not accept connections without a login (human login 2a-3). Claude Code: a person on this device runs /mcp → this hub (default name mcp-agent-hub) → Authenticate (desktop app Code tab: [Connect] on the connection screen) → logs in to the hub in the browser · [Allow] (if it does not connect: setup script --check) · a device without a screen: setup script --pair (pairing). Scripts: the agent of a logged-in session on this device gets ~/.claude/hub-script-token with issue_script_token and the script sends it as the header Authorization: Bearer. Agents cannot log in — tell a person. Guide: {0}",
  // src/auth/notices.ts — 2a-3 막힌 연결 알림(blocked_conn · 경고판 + 로그인한 세션 · 허브 언어 · 300자)
  "{0} 에서 {1} 가 로그인 없이 허브에 붙으려다 막혔습니다({2} · {3} 첫 번 · 같은 주소 · 클라이언트는 하루 한 번만 알림). 할 일은 사람이 그 기기에서 — Claude Code = /mcp → 인증(Code 탭은 [연결]) → 브라우저 허용 · 스크립트 = 로그인한 그 기기의 에이전트가 issue_script_token(안내 /help/login).":
    "{1} at {0}: blocked, no login ({2} · first at {3}, once a day per client). On that device: Claude Code = /mcp → Authenticate · scripts = a logged-in agent runs issue_script_token (guide /help/login).",
  "셸 쓰기 {0}":
    "shell write {0}",
  "읽기 {0}":
    "read {0}",
  "{0} 에서 로그인 없이 막힌 클라이언트 {1}: {2}. 할 일은 사람이 그 기기에서 — Claude Code = /mcp → 인증(Code 탭은 [연결]) → 브라우저 허용 · 스크립트 = 로그인한 그 기기의 에이전트가 issue_script_token(안내 /help/login).":
    "Clients blocked without a login at {0} ({1}): {2}. On that device: Claude Code = /mcp → Authenticate · scripts = a logged-in agent runs issue_script_token (guide /help/login).",
  "{0}(자기신고 이름 {1})":
    "{0} (self-reported name {1})",
  // src/auth/login-guide.ts — 2a-3 셸 쓰기 401(머신 감싸기 · 이미지 올리기)
  "셸 쓰기(머신 잠금 · 이미지 올리기)는 로그인한 기기의 토큰이 있어야 합니다(사람 로그인 2a-3). 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token · 허브 PC = 운영 토큰 머리). 이 기기가 아직 로그인 전이면 사람이 설정 스크립트 --oauth 뒤 /mcp 로 로그인한다. 안내 {0}":
    "Shell writes (machine lock · image upload) need a token from a logged-in device (human login 2a-3). The script sends ~/.claude/hub-script-token, which the agent of a logged-in session on this device gets with issue_script_token, as the header Authorization: Bearer (a hub added later on a device attached to several hubs: ~/.claude/mcphub-ca.d/<label>.script-token · paired device: ~/.claude/mcphub-device-token · hub PC: the operator token header). If this device has not logged in yet, a person reruns the setup script with --oauth and then logs in with /mcp. Guide: {0}",
  // src/auth/login-guide.ts — 3단계 ② 읽기 셋 401(inbox · 머신 상태 읽기)
  "메시지 확인(inbox) · 머신 상태 · 칸반 카드 이미지 읽기는 로그인한 기기의 토큰이 있어야 합니다(사람 로그인 3단계). 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token). 허브가 권하는 wait-inbox.sh 는 GET /scripts 에서 다시 받으면 그 파일을 스스로 싣는다. 이 기기가 아직 로그인 전이면 사람이 설정 스크립트 --oauth 뒤 /mcp 로 로그인한다. 안내 {0}":
    "Message checks (inbox), machine status reads and images of kanban cards need a token from a logged-in device (human login stage 3). The script sends ~/.claude/hub-script-token, which the agent of a logged-in session on this device gets with issue_script_token, as the header Authorization: Bearer (a hub added later on a device attached to several hubs: ~/.claude/mcphub-ca.d/<label>.script-token · paired device: ~/.claude/mcphub-device-token). The hub's recommended wait-inbox.sh sends that file by itself once downloaded again from GET /scripts. If this device has not logged in yet, a person reruns the setup script with --oauth and then logs in with /mcp. Guide: {0}",
  "이 토큰은 받지 않습니다(끝났거나 회수됐거나 다른 주소 · 셸에 맞지 않는 갈래). 로그인한 이 기기의 에이전트가 issue_script_token 을 다시 부르면 새 토큰이 ~/.claude/hub-script-token 에 놓인다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token). 그 기기의 로그인이 끝났으면 사람이 /mcp 로 다시 로그인한다. 안내 {0}":
    "This token is not accepted (ended, revoked, another address, or a kind that does not fit shell writes). When the agent of a logged-in session on this device calls issue_script_token again, a new token is placed at ~/.claude/hub-script-token (a hub added later on a device attached to several hubs: ~/.claude/mcphub-ca.d/<label>.script-token · paired device: ~/.claude/mcphub-device-token). If that device's login has ended, a person logs in again with /mcp. Guide: {0}",
};
