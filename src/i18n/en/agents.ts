// English — agents (register · update · delete · disconnect · list · session summary · flow graph · showcase projects)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const agents: Msgs = {
  // src/agents/register-identity.ts:53
  "자기 자신을 parent로 지정할 수 없습니다.":
    "An agent cannot be set as its own parent.",
  // src/agents/register-identity.ts:57
  "parent_agent_id {0}가 존재하지 않습니다.":
    "parent_agent_id {0} does not exist.",
  // src/agents/register-identity.ts:62
  "parent_agent_id {0}는 다른 워크스페이스({1})에 속합니다.":
    "parent_agent_id {0} belongs to a different workspace ({1}).",
  // src/agents/register-identity.ts:68
  "parent_agent_id {0}는 삭제된 상태입니다.":
    "parent_agent_id {0} is deleted.",
  // src/agents/register-identity.ts:73
  "parent_agent_id {0} 설정 시 ancestry cycle이 발생합니다.":
    "Setting parent_agent_id {0} would create an ancestry cycle.",
  // src/tools/delete-agent.ts:43
  "이미 삭제된 에이전트입니다.":
    "This agent is already deleted.",
  // src/tools/delete-agent.ts:61
  "에이전트 {0} 는 머신 잠금을 쥐고 있거나 줄에 서 있습니다({1}) — 다른 에이전트의 잠금은 delete_agent 로 끝내지 않습니다. 그 에이전트가 스스로 풀거나 사람이 대시보드 머신 탭에서 강제 해제한 뒤 지우세요.":
    "Agent {0} holds or waits for machine locks ({1}) — delete_agent does not end another agent's locks. Let that agent release them, or have a person force-release them on the dashboard's Machines tab, then delete it.",
  // src/tools/delete-agent.ts:65
  "에이전트가 숨김 처리되었습니다. 과거 메시지는 보존됩니다. 동일 ID로 재등록은 불가합니다.":
    "The agent has been hidden. Past messages are kept. The same ID cannot be registered again.",
  // src/tools/get-flow-graph.ts:42
  "limit 는 1~{0} 사이 정수입니다.":
    "limit is an integer between 1 and {0}.",
  // src/tools/get-flow-graph.ts:45
  "before_id 는 all 모드에서 limit 과 함께만 씁니다(최신부터 이어 받기).":
    "before_id is used only in all mode, together with limit (continuation from the newest).",
  // src/tools/get-flow-graph.ts:50
  "{0} 그래프에 {1} 의 노드가 없습니다 — list_agents 로 ID 를 확인하세요.":
    "The graph of {0} has no node for {1} — check the ID with list_agents.",
  // src/tools/get-flow-graph.ts:57 (+1)
  "since=\"{0}\" 를 시각으로 읽지 못했습니다 — ISO 꼴(예 2026-10-19T00:00:00+09:00)로 주세요.":
    "Could not read since=\"{0}\" as a time — give it in ISO form (e.g. 2026-10-19T00:00:00+09:00).",
  // src/tools/get-session-summary.ts:82
  "에이전트: {0}":
    "Agent: {0}",
  // src/tools/get-session-summary.ts:83
  "워크스페이스: {0}":
    "Workspace: {0}",
  // src/tools/get-session-summary.ts:84
  "역할: {0}":
    "Role: {0}",
  // src/tools/get-session-summary.ts:85
  "세션 ID: {0}":
    "Session ID: {0}",
  // src/tools/get-session-summary.ts:87
  "=== 발신 메시지 (최근 {0}건) ===":
    "=== Sent messages (latest {0}) ===",
  // src/tools/get-session-summary.ts:92
  "=== 수신 대기 (pending): {0}건 ===":
    "=== Incoming, unread (pending): {0} ===",
  // src/tools/hub-projects.ts:55
  "등록자 {0}가 존재하지 않습니다.":
    "Registering agent {0} does not exist.",
  // src/tools/hub-projects.ts:56
  "등록자 {0}는 삭제됨.":
    "Registering agent {0} is deleted.",
  // src/tools/hub-projects.ts:99
  "Showcase는 GET /workspaces/{ws}/showcase-projects 로 조회합니다.":
    "Showcase reads it via GET /workspaces/{ws}/showcase-projects.",
  // src/tools/hub-projects.ts:123
  "{0}/{1} 프로젝트가 없습니다.":
    "Project {0}/{1} does not exist.",
  // src/tools/list-agents.ts:64
  "role_desc 는 앞 {0}자만 실었습니다.":
    "role_desc is cut to its first {0} characters.",
  // src/tools/list-agents.ts:65
  " {0}명 중 {1}명만 실었습니다 — workspace·project 로 좁혀 다시 부르세요.":
    " Only {1} of {0} agents are included — narrow it down with workspace·project and call again.",
  // src/tools/register-agent.ts:43
  "에이전트 ID {0}는 이미 다른 에이전트가 씁니다({1} 가 다름) — ID 는 workspace · project · laptop 을 하이픈으로 이어 만들어 서로 다른 셋이 같은 ID 가 될 수 있습니다. laptop 값을 바꿔 등록하세요.":
    "Agent ID {0} is already used by another agent ({1} differ). IDs join workspace, project and laptop with hyphens, so two different sets can make the same ID. Register with a different laptop value.",
  // src/tools/register-agent.ts:51
  "에이전트 ID {0}는 이미 role {1}로 등록돼 있어 role 을 바꿀 수 없습니다 — 파생 역할이면 parent_agent_id 를 함께 주세요(ID 에 역할이 붙습니다). 같은 에이전트를 다시 등록하는 것이면 role 을 그대로 주거나 빼세요.":
    "Agent ID {0} is already registered with role {1}, and its role cannot be changed. For a derived role, also pass parent_agent_id (the role is then added to the ID). To register the same agent again, pass the same role or leave it out.",
  // src/tools/register-agent.ts:66
  "새 에이전트 ID {0}개":
    "{0} new agent IDs",
  // src/tools/register-agent.ts:66
  "다시 등록 {0}번":
    "{0} re-registrations",
  // src/tools/register-agent.ts:69
  "등록이 너무 잦습니다 — 이 기기(로그인이 없으면 이 주소)에서 1시간에 {0}까지입니다. {1}초 뒤에 다시 부르세요. ":
    "Too many registrations — this device (this address when there is no sign-in) is allowed up to {0} per hour. Call again in {1} seconds. ",
  // src/tools/register-agent.ts:70
  "이미 받은 에이전트 ID 는 그대로 쓸 수 있습니다 — register_agent 를 되풀이해 부르는 루프가 있으면 멈추세요.":
    "Agent IDs you already received stay usable as they are — if a loop is calling register_agent over and over, stop it.",
  // src/tools/register-agent.ts:86
  "에이전트 {0}는 삭제된 상태입니다. 동일 ID 재사용은 허용되지 않습니다. 다른 role/laptop으로 등록하거나, 관리자에게 복구를 요청하세요.":
    "Agent {0} is deleted. Reusing the same ID is not allowed. Register with a different role/laptop, or ask an administrator to restore it.",
  // src/tools/update-agent.ts:45
  "에이전트 {0}는 삭제된 상태입니다.":
    "Agent {0} is deleted.",
  // src/tools/update-agent.ts:54
  "mutable 필드 중 최소 1개를 전달해야 합니다 (role_desc, name, parent_agent_id).":
    "Pass at least one mutable field (role_desc, name, parent_agent_id).",
  // src/tools/update-agent.ts:59
  "role_desc는 {0} bytes를 초과할 수 없습니다 (요청: {1} bytes).":
    "role_desc cannot exceed {0} bytes (requested: {1} bytes).",
};
