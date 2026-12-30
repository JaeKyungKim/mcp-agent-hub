// 접근 등급 표 — 모든 MCP 툴과 모든 HTTP 경로가 **누구에게 열려야 하는가**를 여기서 선언한다(ZeroClaw 비교 ① · 리포트 #912).
//
// 왜(10-10 처음 쓸 때): 허브의 거의 모든 표면이 무인증이었다(HUB_TOKEN 미설정 = 큐레이터 게이트도 개방). 인증 일괄 작업(#147 로그인 ·
// #189 등록 키)이 들어올 때 "이 경로는 누구 것인가"를 그때 가서 표면마다 정하면 빠지는 자리가 생긴다 — 새 경로는
// 등급 없이 태어나 조용히 열린 채 남는다. ZeroClaw 는 분류 안 된 경로를 **기본 거부**하고, 그 전 단계로 이음매와 계약
// 시험부터 넣었다. 여기도 같은 순서다: **선언 + 게이트 먼저, 집행은 인증 일괄 작업에서.**
//
// ⭐ 처음(10-10)엔 선언만 했다 — 지금은 집행한다: REST 관문(gate.ts)이 이 표의 today(session · step_up)를 읽어 걸고,
//    mcp_auth · shell_token · read_token 은 각 문(mcp-gate.ts · shell-auth.ts · read-auth.ts)이 건다. 지키는 것은 둘:
//   ① 등급 없는 툴·경로가 생기면 test/access-gate.test.ts 가 빨개진다(새 경로는 태어날 때 등급을 받는다).
//   ② `today`(지금 실제로 거는 검사)는 **거짓말을 못 한다** — 같은 게이트가 핸들러 소스와 실제 요청으로 대조한다.
//      그래서 `grade`(목표)와 `today`(현실)가 다르면 그것이 곧 인증 일괄 작업의 할 일 목록이다.
//
// 등급(grade) — 인증이 생긴 뒤 **최소한 무엇이어야 부를 수 있나**:
//   public  = 신원 없이(상태 확인·색인·툴 목록·추천 스크립트·등록 입구)
//   member  = 그 워크스페이스의 구성원 — 에이전트(등록 키 #189)든 로그인한 사용자(#147)든. 표면이 신분증의 종류를 정하고
//             (MCP = 키 · 대시보드 = 쿠키) 등급은 권한만 말한다. 조직 전역 자료(tech)는 "아무 워크스페이스의 구성원".
//   curator = 큐레이터 — 이 허브에 로그인한 쪽(사람 로그인 3단계 ② B · 계획 #2584 Q2 · 옛 HUB_TOKEN 을 가진 쪽 → 걷음)
//   admin   = 사용자만(파괴적 관리 — 파일·판 삭제, 소유자 변경, 세션 강제 종료)
//   link    = 1회용 주소 자체가 권한(파일 바이트 운반 — 주소는 MCP 툴이 신원을 보고 발급한다)
//
// 지금 거는 검사(today) — 빈 배열 = 아무 검사 없음:
//   curator_login = 큐레이터 툴의 문(src/auth/principal.ts curatorLoginOk) — 이 MCP 세션의 로그인 갈래가 허용 목록 안(이 허브 사용자 칸이 있는
//                oauth · device · script · 허브 PC 운영 · 문이 로그인을 요구하지 않는 허브의 none) · 목록 밖(친구 연결 등) = unauthorized ·
//                옛 hub_token(HUB_TOKEN 키 비교 · 미설정이면 개방)을 3단계 ② B(11-23)에서 바꿨다
//   lan_socket = 사설망 주소만(src/util/client-ip.ts 의 주소로 판정)
//   link_token = 경로의 1회용 토큰을 소비해야 통과
//   session    = 사람 로그인 세션(쿠키 · 쓰기는 CSRF 머리)이 있어야 통과 — **REST 관문 훅 하나가 이 표를 읽어 건다**(src/auth/gate.ts ·
//                2026-11-02 1단계 · R3 · D3): 로그인 모드가 session(LAN + HTTPS)이고 계정이 1개 이상일 때만 · 루프백 전용 허브 = 끔 ·
//                LAN 평문 = HTTPS 안내 · 계정 0개 = 지금과 같다. 세션 없이 여는 것(열린 목록 · docs/DESIGN-hub-auth.md 0-3) = 이 칸이 없는 줄.
//   step_up    = TOTP 를 5분 안에 다시 받은 세션만(영향 큰 동작 — 10-30 C2 · 같은 훅)
//   mcp_auth   = 4000 /mcp 고르는 문(2a-1 ④ · src/auth/mcp-gate.ts) — 로그인 모드 session + 계정 ≥ 1 이면 로그인(OAuth · 기기 · 스크립트 · 허브 PC 직접의
//                운영 토큰)이 있어야 · 없으면 401(2a-3 강제 · 리포트 #2484 · 그 전 = 머리 없으면 통과) · 낸 자격이 틀리면 401. **툴은 모두 /mcp 안에서만
//                불린다** → TOOL_ACCESS 의 모든 줄 today 에 mcp_auth(툴 상수 tm · tpub · tcur · test/access-gate.test.ts 가 "툴은 반드시" 로 본다).
//   shell_token = 셸 쓰기(머신 감싸기 넷 · POST /images)의 문(src/auth/shell-auth.ts gateShellWrite) — 머리 갈래를 센 뒤 로그인 모드 session + 계정 ≥ 1 이면
//                스크립트 · 기기 · 운영(허브 PC 직접) 토큰 · 맞는 큐레이터 키만(없음 · 틀림 = 401) · 2a-2 = 기록만 → 2a-3(리포트 #2484) 에 today 로.
//   read_token = 읽기 셋(inbox · GET /machines · GET /machines/:name)의 문(src/auth/read-auth.ts gateRead) — 머리 갈래를 센 뒤(drizzle/0045) 로그인 모드
//                session + 계정 ≥ 1 이면 스크립트 · 기기 · 운영 토큰 · 대시보드 세션만(머신 읽기 둘은 + 허브 PC 직접 — 운영 예외) · 그 밖 = 401 ·
//                3단계 ① = 기록만(11-20 · 계획 리포트 #2584 Q1 "먼저 센다") → ②(11-23 · 다른 팀 알림 #10414) 에 today 로.
//
// ③ 회수 경계는 여기가 아니라 신원 해석기(src/auth/principal.ts 머리)에 적었다.
// ⛔ `question` 은 **소유자 결정이 필요한 어긋남**이다 — 표가 찾아낸 것이지 고친 것이 아니다(동작 무변경 범위).

export type Grade = 'public' | 'member' | 'curator' | 'admin' | 'link';
export type Check = 'curator_login' | 'lan_socket' | 'link_token' | 'session' | 'step_up' | 'mcp_auth' | 'shell_token' | 'read_token';

export interface Access {
  grade: Grade;
  today: readonly Check[];
  note?: string;
  /** 소유자 결정이 필요한 어긋남(목표와 현실, 또는 두 표면이 서로 다름). */
  question?: string;
  /** 열람 기록(G5) 대상 — 본문을 읽는 줄(리포트 · 컨텍스트 값 · 메시지 · 엔트리 · 검색 · 가이드). 목록 · 상태 폴링은 빼고 적는다.
   *  REST 줄 = 사람: 세션으로 읽으면 auth_events 에 `read` 한 줄(src/auth/access-log.ts · 같은 세션의 같은 대상은 10분에 한 번).
   *  툴 줄 = 에이전트(3단계 ② D): 성공하면 agent_reads 한 줄(src/auth/agent-reads.ts — 대상 칸 = READ_TARGET_ARGS · 같은 집합을 시험이 본다 ·
   *  같은 로그인 · 에이전트 · 대상은 10분에 한 번 · 30일 뒤 정리). 1회용 파일 받기도 거기 적는다(받기 줄은 바이트 운반이라 표엔 없다). */
  read?: true;
}

const m: Access = { grade: 'member', today: [] };
const pub: Access = { grade: 'public', today: [] };
/** 4000 /mcp 셋 — 고르는 문(2a-1 ④) · 등급은 그 안의 툴마다 */
const mcpGate: Access = { grade: 'public', today: ['mcp_auth'] };
/** 툴 줄 — /mcp 고르는 문을 지나야 불린다(2a-3 · 머리 주석 mcp_auth) */
const tm: Access = { grade: 'member', today: ['mcp_auth'] };
const tpub: Access = { grade: 'public', today: ['mcp_auth'] };
const tcur: Access = { grade: 'curator', today: ['curator_login', 'mcp_auth'] };
// REST 쪽 — 사람 로그인 1단계(11-02)부터 열린 목록 밖은 세션(관문 훅 src/auth/gate.ts)
const ms: Access = { grade: 'member', today: ['session'] };
const curatorRest: Access = { grade: 'curator', today: ['session'] };

// ─── MCP 툴 (port 4000 `/mcp` 안) ─────────────────────────
// 키 = 툴 이름. 목록 자체의 정본은 test/tool-set.test.ts(EXPECTED_TOOLS)이고 이 표는 그것과 같아야 한다.
export const TOOL_ACCESS: Readonly<Record<string, Access>> = {
  ack_entry: tm,
  claim_machine: { ...tm, note: '머신 잠금 — 그 머신에 등록된 에이전트만(D5) · 신원은 자기신고라 협조 규약' },
  create_entry: tm,
  delete_agent: {
    ...tm,
    note: '남의 에이전트도 지울 수 있다(소프트 삭제) — 단 머신 잠금을 쥐었거나 줄 선 남의 에이전트는 거절(강제 해제는 사람만 · 12-09 #3780 M9) · 인증 뒤엔 자기·계보·관리자로 좁힐 후보',
  },
  delete_context: tm,
  delete_feature_guide: tm,
  delete_project: tm,
  delete_tech: tcur,
  delete_tech_category: tcur,
  disconnect_agent: { ...tm, note: '아무것도 쓰지 않는다(끊던 에이전트용 /sse 가 10-26 닫힘 · 설명도 그렇게)' },
  extend_claim: { ...tm, note: '자기 잠금만(not_your_claim)' },
  get_context: { ...tm, read: true },
  get_context_snapshot: { ...tm, read: true },
  get_entry: { ...tm, read: true },
  get_feature_guide: { ...tm, read: true },
  get_flow_graph: tm,
  get_latest: { ...tm, read: true },
  get_machines: tm,
  get_message: { ...tm, read: true, note: '워크스페이스 격리는 실수 방지 — 신원이 자기신고라 남의 워크스페이스 이름을 넣으면 열린다(REST /messages 도 같다)' },
  get_report: { ...tm, read: true },
  get_session_summary: tm,
  get_tech: { ...tm, note: '조직 전역(워크스페이스 무관)' },
  issue_script_token: {
    ...tm,
    note: '2a-2 ② — 로그인(OAuth)한 세션에서만 받는 표(1회용 · 10분 · 그 세션 주소)를 준다(토큰 원문은 응답에 없다) · 판정 = 해석기의 login(세션 → 로그인) · 기기 토큰 · 운영 · 인증 없는 세션은 안내만 · 스크립트 토큰 세션은 거절',
  },
  link_feature_guide: tm,
  link_tech: tcur,
  link_tech_guide: tcur,
  list_agents: tm,
  list_context: tm,
  list_context_snapshots: tm,
  list_entries: tm,
  list_feature_guides: tm,
  join_machine: { ...tm, note: '머신을 만들 수도 있다(D4) — 중복은 지문(fingerprint)으로만 막는다' },
  leave_machine: tm,
  list_file_versions: tm,
  list_files: tm,
  list_report_templates: { ...tpub, note: '고정된 템플릿 설명뿐 — 워크스페이스 자료가 없다' },
  list_report_versions: tm,
  list_reports: tm,
  list_tech: { ...tm, note: '조직 전역' },
  move_feature_guide: tm,
  patch_context: tm,
  read_messages: { ...tm, read: true },
  register_agent: {
    ...tpub,
    note: '등록 입구 — 도달은 열고 권한은 등록 키가 정한다(#189) · 속도 제한 = 기기 키 › 세션 주소마다 1시간 새 ID 10 · 다시 등록 30(2a-2 ④ · src/auth/register-limit.ts · 넘으면 툴 오류 — 401 아님 · 허브 PC 직접은 세기만) · 잠금(ZeroClaw ⑤)은 아직',
  },
  register_feature_guide_repo: {
    ...tm,
    note:
      '에이전트 셀프 등록(원격 워크스페이스 repo 미러 클론 · 2026-10-10 측정: 라이브 등록 7/7 이 이 길) — 목표 등급 = 구성원(소유자 결정 2026-10-10 ⓐ · REST_ACCESS 의 쌍둥이 줄 참고). ' +
      '받는 주소 = https · ssh · git · scp 꼴만(로컬 경로 · file:// · 평문 http 는 11-12 닫음) · 남은 위험 셋은 12-01 닫음(공개 계획 #3466 1b · ' +
      'src/feature-guides/repo-registry.ts 머리): 남의 등록 덮어쓰기 = 처음 등록한 에이전트만 주소를 바꾼다(from_agent_id 는 세션 신원과 대조 · 사람은 REST) · ' +
      'ssh(허브 PC 의 키) · git:// = 공개 기본 꺼짐(env FEATURE_GUIDE_REPO_PROTOCOLS) · 미러 크기 상한(env FEATURE_GUIDE_REPO_MAX_MB · 기본 1024)',
  },
  register_project: tm,
  register_report: tm,
  remove_tech_usage: { ...tm, note: '자기 스코프(from_agent_id 의 ws/project)' },
  rename_tech: tcur,
  rename_tech_category: tcur,
  reply_message: tm,
  request_file_download: tm,
  request_file_update: tm,
  release_machine: { ...tm, note: '자기 잠금만 — 강제 해제는 대시보드(REST · 사용자)' },
  // Kanban — agents raise · claim · work · submit; approve · reject · drop are dashboard REST only (a person)
  list_kanban_cards: tm,
  get_kanban_card: tm,
  create_kanban_card: tm,
  claim_kanban_card: tm,
  update_kanban_card: { ...tm, note: 'only the agent holding the card' },
  release_kanban_card: { ...tm, note: 'only the agent holding the card' },
  submit_kanban_card: { ...tm, note: 'only the agent holding the card (a drop proposal of an unclaimed card: a participant of its board) — the decision is a person\'s, on the dashboard' },
  move_kanban_cards: { ...tm, note: 'an unclaimed card by a participant of both boards · a doing card by its holder — cards in review or closed are a person\'s' },
  list_kanban_boards: tm,
  create_kanban_board: { ...tm, note: 'the creating agent owns the board and takes part in it' },
  update_kanban_board: { ...tm, note: 'only the owner agent — rename · purpose · participants of the same workspace' },
  archive_kanban_board: { ...tm, note: 'only the owner agent, with no card in doing or review — unarchive is a person\'s' },
  get_scenario_guide: tm,
  list_scenarios: tm,
  get_scenario: tm,
  create_scenario: tm,
  update_scenario: { ...tm, note: 'any agent of the workspace — on the newest version only, and not on an archived scenario' },
  put_scenario_objects: { ...tm, note: 'a drawing of another agent is replaced only when it is named in replace' },
  list_scenario_objects: tm,
  request_file_upload: tm,
  search_hub: { ...tm, read: true, note: "scope='all' 이면 다른 워크스페이스의 적중 **수**까지 보인다" },
  search_tech: { ...tm, note: '조직 전역' },
  send_direct_message: {
    ...tm,
    note: '워크스페이스를 넘는다 — 교차 DM 허용 목록(ZeroClaw ⑧)이 들어갈 자리',
  },
  send_message: tm,
  set_context: tm,
  set_context_summary: tm,
  set_feature_guide: tm,
  set_machine_modes: { ...tm, note: '규칙표 전체 대체 — 그 머신에 등록된 에이전트만 · base_version CAS · reason 필수(D6)' },
  set_feature_guide_anchor: tm,
  set_feature_guide_repo_branch: {
    ...tm,
    note: '목표 등급 = 구성원(소유자 결정 2026-10-10 ⓐ) — 그 bucket 의 freshness 기준을 모두에게 바꾼다',
  },
  set_report_status: {
    ...tm,
    note: '리포트 상태(초안·결정 대기·보류·이관·대체·폐기·철회) — from_agent_id 가 세션 신원과 같아야 · 확정·종료는 사용자만(REST 쪽 줄)',
  },
  set_tech: tcur,
  set_tech_category: tcur,
  set_tech_status: tcur,
  set_tech_usage: { ...tm, note: '자기 스코프(from_agent_id 의 ws/project)' },
  sync_feature_guide_repo: tm,
  update_agent: { ...tm, note: '남의 에이전트도 고칠 수 있다(parent_agent_id 포함 — 계보 위장)' },
  update_report_blocks: {
    ...tm,
    note: '같은 name 의 새 판(블록 단위) — from_agent_id 필수 · 그 워크스페이스 에이전트 · 세션 신원과 같아야 · base_id 가 지금 최신본이어야(남의 판을 조용히 덮지 않는다)',
  },
  verify_feature_guide: tm,
};

// ─── REST (port 4001 · Fastify) ──────────────────────────
// 키 = `${METHOD} ${Fastify 경로 패턴}` — 게이트가 Fastify 에 **실제로 등록된** 경로(onRoute)와 대조한다.
// HEAD 는 Fastify 가 GET 마다 자동으로 만든다 — GET 의 등급을 따른다(따로 적지 않는다).
export const REST_ACCESS: Readonly<Record<string, Access>> = {
  'GET /': pub,
  'GET /health': pub,
  'GET /tools': pub,
  'GET /scripts': pub,
  'GET /scripts/:file': pub,
  'GET /tls/ca.pem': { ...pub, note: '허브 CA(공개 · 클라이언트가 믿는 것 · src/util/hub-tls.ts) — HTTP 로 온 쪽도 이것 · 폐기 목록 · 설정 스크립트만 받는다(src/api/plain-guide.ts)' },
  'GET /tls/ca.crl': { ...pub, note: '허브 CA 의 폐기 목록(DER · 공개) — 서버 인증서의 폐기 목록 주소는 평문 갈래(http)' },
  'GET /sse/monitor/status': { ...pub, note: '구독자 수와 감시 여부뿐' },

  'GET /workspaces': ms,
  'GET /workspaces/summary': ms,
  'GET /workspaces/:ws/projects': ms,
  'GET /workspaces/:ws/showcase-projects': {
    ...pub,
    note: '외부 쇼케이스 사이트용 읽기 인터페이스(IF-MCP-HUB) — 공개 읽기(3단계 ② B · 계획 #2584 Q3 · 옛 HUB_TOKEN 키 문 걷음)',
  },
  'GET /workspaces/:ws/showcase-projects/:projectKey': { ...pub, note: '위와 같음(단건)' },
  'GET /workspaces/:ws/reports': ms,
  'GET /workspaces/:ws/reports/latest': { ...ms, read: true },
  'GET /workspaces/:ws/reports/versions': ms,
  'PUT /workspaces/:ws/reports/favorites': { ...ms, note: '★ — 워크스페이스 공용 표시' },
  'DELETE /workspaces/:ws/reports/favorites': ms,
  'PUT /workspaces/:ws/reports/closed': { ...ms, note: '종료 — 워크스페이스 공용 표시' },
  'DELETE /workspaces/:ws/reports/closed': ms,
  'GET /workspaces/:ws/reports/status': ms,
  // Kanban (dashboard) — the board, one card, a person's instruction card and a person's decisions (plan Q1 · Q2 · Q7)
  'GET /workspaces/:ws/kanban': ms,
  'GET /workspaces/:ws/kanban/cards/:id': ms,
  'POST /workspaces/:ws/kanban/cards': { ...ms, note: 'a person\'s instruction card (origin user)' },
  'POST /workspaces/:ws/kanban/cards/move': { ...ms, note: 'a person takes cards to another board of the workspace — any lane, all or none' },
  'POST /workspaces/:ws/kanban/cards/:id/decide': { ...ms, note: 'approve · reject · drop — a person only; ip · ua go to the card events' },
  'POST /workspaces/:ws/kanban/cards/:id/images': { ...ms, note: 'a person adds an image to a card — re-encoded, kept in the image store' },
  'DELETE /workspaces/:ws/kanban/cards/:id/images/:image': { ...ms, note: 'a person takes an image off a card' },
  'GET /workspaces/:ws/kanban/cards/:id/images/:image': { ...m, today: ['read_token'], note: 'an image on this card — agents see what a person put there; other images stay behind the dashboard session' },
  'POST /workspaces/:ws/kanban/cards/:id/reopen': { ...ms, note: 'done → review · dropped → todo, with a reason' },
  'POST /workspaces/:ws/kanban/cards/:id/unstall': { ...ms, note: 'a stalled doing card → todo' },
  // Kanban boards (plan v4) — a person may create, change, archive and unarchive any board
  'GET /workspaces/:ws/kanban/boards': ms,
  'GET /workspaces/:ws/kanban/boards/:board/report': { ...ms, note: 'the live report of one board — built on each read, never stored' },
  'GET /kanban/cards/:id': { ...ms, note: 'one card by its number, whatever its workspace — the card search of the Kanban tab' },
  'GET /kanban/boards': { ...ms, note: 'every workspace — the picker counts and the board list of the Kanban tab' },
  'POST /workspaces/:ws/kanban/boards': { ...ms, note: 'a person\'s board (owner user)' },
  'PATCH /workspaces/:ws/kanban/boards/:board': { ...ms, note: 'rename · purpose · participants (agents of the same workspace)' },
  'POST /workspaces/:ws/kanban/boards/:board/archive': { ...ms, note: 'read only from then on · no card may be left in doing or review' },
  'POST /workspaces/:ws/kanban/boards/:board/unarchive': { ...ms, note: 'a person only' },
  // Scenarios — agents write them with their tools, a person runs and archives them
  'GET /scenarios': { ...ms, note: 'every workspace — the picker counts and the list of the Scenarios tab · agents list one workspace, with their tools' },
  'GET /workspaces/:ws/scenarios': ms,
  'GET /workspaces/:ws/scenarios/:name': { ...ms, note: 'one version with its objects — all it takes to run it' },
  'POST /workspaces/:ws/scenarios/:name/archive': { ...ms, note: 'put away or taken out again — nothing is deleted' },
  'POST /workspaces/:ws/scenarios/:name/captures': { ...ms, note: 'a moment as one hub file — with what the person typed' },
  'PUT /workspaces/:ws/reports/status': {
    ...ms,
    note: '대시보드(사용자)의 상태 바꾸기 — 확정·종료를 정하는 유일한 입구 · 사람 세션 · ip·ua 를 로그에 남긴다',
  },
  'PUT /workspaces/:ws/reports/category': {
    ...ms,
    note: '대시보드(사람)의 대분류 고르기 · 지우기(default) — 11-23 소유자 A안(에이전트는 템플릿으로만 · MCP 툴 없음) · 상태 PUT 과 같은 꼴 · ip·ua 로그',
  },
  'GET /reports/status-states': { ...pub, note: '고정된 상태 표(이름·한글·숨김·필수 칸) — 워크스페이스 자료가 없다' },
  'GET /reports/templates': { ...pub, note: '고정된 대분류 · 템플릿 표(이름 · 대분류 · 한 줄 — 기획 #2785) — 워크스페이스 자료가 없다' },
  'GET /workspaces/:ws/feature-guide-repo': ms,
  // ⓐ 소유자 결정(2026-10-10): 목표 = MCP 쌍둥이와 같은 **구성원** → 사람 로그인 3단계 ② B(11-23)에서 큐레이터 키 검사를 걷고 세션(관문)만.
  'POST /workspaces/:ws/feature-guide-repo': {
    grade: 'member',
    today: ['session'],
    note: '대시보드 ⚙ repo 의 등록 — https · ssh · git · scp 꼴 URL 만 bare --mirror 클론(체크아웃·실행 없음 · 11-12 좁힘) · MCP 쌍둥이 register_feature_guide_repo 는 키 없음',
  },
  'PATCH /workspaces/:ws/feature-guide-repo/branch': {
    grade: 'member',
    today: ['session'],
    note: '대시보드의 freshness 기준 브랜치 변경 · MCP 쌍둥이 set_feature_guide_repo_branch 는 키 없음',
  },
  'GET /workspaces/:ws/feature-guide-repo/branches': ms,
  'POST /workspaces/:ws/feature-guide-repo/sync': { ...ms, note: '등록된 미러를 fetch 만 한다' },
  'GET /workspaces/:ws/feature-guides': ms,
  'GET /workspaces/:ws/feature-guides/*': { ...ms, read: true },

  'GET /agents': ms,
  'GET /agents/:id/inbox': { ...m, today: ['read_token'], note: '에이전트의 대기 루프(개수만 · 무쓰기) · 3단계 ② 로그인한 갈래만(스크립트 · 기기 · 운영 · 세션)' },
  'GET /agents/:id/conversations': { ...ms, read: true },
  'GET /agents/:id/entries': ms,
  'GET /entries/:id': { ...ms, read: true, note: '엔트리 한 건 본문 — 대시보드 인계 팝업(10-28 · 목록은 요약만 · MCP get_entry 와 같은 조회)' },
  'GET /messages': { ...ms, read: true },
  'GET /messages/:id': { ...ms, read: true, note: '메시지 한 건 본문 — 메인 화면에서 누른 항목(11-07 · MCP get_message 와 같은 서비스 · 읽음 처리 없음)' },
  // 메인 화면(Flow 탭) 개편(11-07 · 기획 #2196 · src/flow/CLAUDE.md) — 목록 셋은 본문 없음(열람 기록 대상 아님) · 본문은 누른 한 건만
  'GET /workspaces/:ws/now': { ...ms, note: '지금 기다리는 것(답 없는 질문 · 안 받은 인계 · 꺼진 에이전트에 쌓인 메시지 · 결정 대기) — 본문 없음' },
  'GET /waiting': { ...ms, note: '사용자가 정할 것 — 모든 워크스페이스의 결정 대기 리포트(정할 쪽 = user) · 본문 없음 · 대시보드 세션만' },
  'GET /workspaces/:ws/threads': { ...ms, note: '그날의 대화 줄기 — 본문 없음' },
  'GET /workspaces/:ws/history': { ...ms, note: '그날의 실행 히스토리 — 본문 없음 · 오류 · 경고는 넣지 않는다' },
  'GET /threads/:id': { ...ms, read: true, note: '줄기 하나의 본문 — 목록과 같은 묶기 · 읽음 처리 없음' },
  'GET /context': ms,
  'GET /context/:key': { ...ms, read: true },
  'GET /flow-graph': ms,
  'GET /reports/:id': { ...ms, read: true, note: '영구 고정 주소 — 라이브 문서가 수백 건 참조한다' },
  // ⓑ 소유자 결정(2026-10-10): 목표 = 구성원(register_report 와 같다) → 2a-3 셸 쓰기 문 + 3단계 ② B(11-23) 키 검사 걷음.
  'POST /images': {
    grade: 'member',
    today: ['shell_token'],
    note: '에이전트가 리포트 image 블록을 올리는 길 — 셸 쓰기 문(스크립트 · 기기 · 운영 토큰 · 2a-3) · 옛 HUB_TOKEN 키 문은 3단계 ② B 에서 걷음',
  },
  'GET /images/:id': { ...ms, note: 'content-addressed(sha256) — 주소를 알아야 읽는다' },
  'GET /images/:id/thumb': { ...ms, note: '작은 그림(대시보드 썸네일) — 위와 같다' },
  'GET /tech': { ...ms, note: '조직 전역' },
  'GET /tech/search': { ...ms, note: '조직 전역' },
  'GET /tech/categories': { ...ms, note: '조직 전역' },
  'POST /tech/categories': curatorRest,
  'PATCH /tech/categories': curatorRest,
  'DELETE /tech/categories': curatorRest,
  'GET /tech/:key': { ...ms, note: '조직 전역' },
  'GET /tech/:key/usage': { ...ms, note: '조직 전역' },
  'GET /search': { ...ms, read: true },
  'GET /sse/monitor': { ...ms, note: '대시보드 이벤트 스트림(본문 없음 · 표 이름만)' },

  // ⓒ 소유자 결정(2026-10-10): 관리 읽기에도 쓰기와 같은 사설망 검사(2026-10-10 측정: 클라이언트 전부 사설망 → 영향 0).
  //    옛 구멍(셸이 있는 LAN 에이전트가 curl 로 남의 "자신만" 파일 메타를 보던 것)은 사람 로그인 1단계(11-03)의 세션 필수로 닫혔다 —
  //    목록 · 판 이력 · 소유자 변경 = 세션 · 삭제 = 세션 + TOTP 다시(3단계 계획 #2584 E 에서 확인 · 11-20).
  'GET /files': {
    grade: 'admin',
    today: ['lan_socket', 'session'],
    note: '사용자 화면 — 자신만(agent) 파일까지 전부 보인다(메타만 · 바이트는 1회용 주소)',
  },
  'GET /files/:id/versions': { grade: 'admin', today: ['lan_socket', 'session'], note: '판 이력(지운 판 포함)' },
  // 파일 삭제는 TOTP 를 다시(10-30 C2) — 소유자 변경 · 옛 판 정리(판 삭제를 여럿 부른다)도 판 삭제 줄을 지난다
  'DELETE /files/:id/versions/:version': { grade: 'admin', today: ['lan_socket', 'session', 'step_up'] },
  'DELETE /files/:id': { grade: 'admin', today: ['lan_socket', 'session', 'step_up'] },
  'PATCH /files/:id/owner': { grade: 'admin', today: ['lan_socket', 'session'] },
  // 관리 탭 3단계 D4(11-21) — 꼬리표 달기 · 떼기 = 사람만 대시보드(에이전트 툴엔 없다) · 소유자 변경과 같은 문(되돌릴 수 있어 6자리는 안 묻는다)
  'PATCH /files/:id/tags': { grade: 'admin', today: ['lan_socket', 'session'], note: '파일 꼬리표 달기 · 떼기(drizzle/0048 · 규칙 src/files/tags.ts) · admin 로그(ip · ua)' },
  'PUT /files/upload/:token': { grade: 'link', today: ['lan_socket', 'link_token'] },
  'GET /files/download/:token': { grade: 'link', today: ['lan_socket', 'link_token'] },

  // 사람 로그인(2026-11-02 · 1단계 · docs/DESIGN-hub-auth.md 0-3) — 첫 등록 화면은 허브 PC 에서 직접(루프백 + 프록시 표시 없음) +
  //    localhost 이름 + Origin + 양식 토큰 + 키 폴더의 일회용 코드일 때만 연다(src/auth/setup.ts) — 그 밖에는 안내만.
  'GET /setup': { ...pub, note: '첫 등록 · 다시 정하기 화면 — 허브 PC 직접 + 일회용 코드(C1) · 다른 곳은 안내만' },
  'POST /setup': { ...pub, note: '첫 등록 ① — 코드 · ID · 비밀번호(허브 PC 직접 · Origin · 양식 토큰)' },
  'POST /setup/finish': { ...pub, note: '첫 등록 ② — TOTP 6자리 → 계정(한 immediate 트랜잭션) + 세션' },
  'GET /auth/me': { ...pub, note: '로그인 상태(모드 · 계정 있음 · 세션이면 ID · CSRF) — 대시보드가 로그인 화면을 띄울지 정한다' },
  'POST /auth/login': { ...pub, note: 'ID + 비밀번호 + TOTP · 실패가 이어지면 그 주소를 늦춘다(src/auth/slowdown.ts)' },
  'POST /auth/logout': ms,
  'POST /auth/step-up': { ...ms, note: 'TOTP 다시 — 영향 큰 동작 5분(C2)' },
  'GET /auth/sessions': ms,
  'DELETE /auth/sessions/:ref': { grade: 'admin', today: ['session', 'step_up'], note: '로그인 회수(C2 — TOTP 다시)' },
  // 2a-1 ⑤ 접속 기기 탭의 MCP 로그인 · 기기(src/auth/oauth/dashboard.ts) — 읽기 = 세션 · 바꾸기 = TOTP 다시(C2)
  'GET /auth/overview': { ...ms, note: '기다리는 요청 · MCP 로그인 · 기기 토큰 · 승인된 브라우저 · 하루 세션 수(메모리 섞임 — 변경 토큰 없음)' },
  'GET /auth/attention': { ...ms, note: '머리 띠 · 탭 배지의 수 둘(기다리는 요청 · 열린 high 알림 — overview 와 같은 셈 · 11-14 #2211 인증-6 · 변경 토큰 없음)' },
  'POST /auth/families/:ref/revoke': { grade: 'admin', today: ['session', 'step_up'], note: 'MCP 로그인 회수 → 그 가족의 세션 · 스트림 닫기' },
  'POST /auth/families/:ref/extend': { grade: 'admin', today: ['session', 'step_up'], note: 'MCP 로그인 연장(11-07 F2) — 쉬는 시계를 지금으로 · 상한은 못 넘는다' },
  'POST /auth/device-tokens/:ref/extend': { grade: 'admin', today: ['session', 'step_up'], note: '기기 토큰 연장(+30일 · 토큰 그대로)' },
  'POST /auth/device-tokens/:ref/revoke': { grade: 'admin', today: ['session', 'step_up'], note: '기기 토큰 회수 → 그 머신의 세션 닫기' },
  'POST /auth/devices/:ref/revoke': { grade: 'admin', today: ['session', 'step_up'], note: '승인된 브라우저 회수' },
  'POST /auth/approvals/:id': { grade: 'admin', today: ['session', 'step_up'], note: '새 브라우저 번호 허용 · 거절 — 승인된 기기에서만(몸통이 본다)' },
  'POST /auth/pairings/:id': { grade: 'admin', today: ['session', 'step_up'], note: '짝짓기 번호 허용 · 거절 — 승인된 기기에서만(몸통이 본다)' },
  'POST /auth/script-tokens/:ref/revoke': {
    grade: 'admin',
    today: ['session', 'step_up'],
    note: '스크립트 토큰 하나 회수(2a-2 ⑥) → 그 토큰의 세션 닫기 · 그 머신의 MCP 로그인(가족)은 그대로',
  },
  'POST /auth/notices/:id/ack': {
    grade: 'admin',
    today: ['session'],
    note: '경고판 알림 확인(2a-2 ⑤ · 누가 · 언제 + auth_events notice_acked) — 그 알림은 더 안 싣는다 · TOTP 다시는 안 묻는다(되돌릴 게 없는 기록)',
  },
  // 2a-1 ⑥ 짝짓기 — 화면 없는 머신이 부른다(로그인이 없다 · 열린 줄) — 몸통이 로그인 모드 · 계정 · 상한 · 비밀 · 요청한 주소를 본다(src/auth/oauth/pair-api.ts)
  'POST /pair': { ...pub, note: '짝짓기 요청(이름 · 주인 자기신고) — 번호 · 비밀 한 번 · 상한(열린 20 · 한 주소 열린 3 · 한 주소 1시간 20) · DB 쓰기 0' },
  'GET /pair/:id': { ...pub, note: '짝짓기 확인(Bearer 비밀 · 요청한 주소만) — 허용됐으면 기기 토큰 한 번' },
  // 2a-2 ② 스크립트 토큰 받는 주소 — 툴(issue_script_token)이 준 받는 표가 곧 자격(로그인이 없다 · 열린 줄) — 몸통이 로그인 모드 · 표(한 번 · 10분) ·
  //   표를 받은 세션의 주소 · 가족이 살아 있나를 본다(src/auth/oauth/script-pickup-api.ts)
  'POST /script-token': { ...pub, note: '스크립트 토큰 받기(Bearer 받는 표 · 한 번 · 10분 · 표를 받은 세션의 주소만) — 토큰 글자 그대로 한 번(no-store) · DB 쓰기 = 토큰 한 줄' },
  'GET /help/login': { ...pub, note: '로그인 안내(2a-1 ⑦ · 정적 HTML · 스크립트 0 · 비밀 없음 — 명령 줄 · CA 지문)' },

  // 머신 잠금(2026-10-11 · 설계 §9.2) — 읽기는 다른 GET 처럼 열려 있고, 쓰는 것(잡기·연장·풀기·대기·강제 해제)은 사설망 소켓만.
  //    대기 주소도 쓴다(줄의 생존 신호 last_seen). 본문의 agentId 는 자기신고 — MCP from_agent_id 와 같은 신뢰 수준(협조 규약).
  'GET /machines': { ...m, today: ['read_token'], note: '허브 전역 — 워크스페이스 게이트 없음 · 3단계 ② 로그인한 갈래 + 허브 PC 직접(잠금 확인 · 배포 · 예행 기동)' },
  'GET /machines/:name': { ...m, today: ['read_token'], note: '3단계 ② 로그인한 갈래 + 허브 PC 직접(운영 예외)' },
  'GET /machines/:name/history': { ...ms, note: '기간 이력 — 읽기 전용 · MCP get_machines(since) 와 같은 서비스' },
  'GET /machines/:name/wait': { ...m, today: ['lan_socket', 'shell_token'], note: '긴 폴링(최대 300초) · 줄에 선 잠금의 생존 신호(쓰기)' },
  'POST /machines/:name/claims': { ...m, today: ['lan_socket', 'shell_token'], note: '감싸기 스크립트용 — MCP claim_machine 과 같은 서비스' },
  'POST /machines/:name/claims/:id/extend': { ...m, today: ['lan_socket', 'shell_token'] },
  'DELETE /machines/:name/claims/:id': { ...m, today: ['lan_socket', 'shell_token'] },
  'POST /machines/:name/claims/:id/force-release': {
    grade: 'admin',
    today: ['lan_socket', 'session'],
    note: '강제 해제 — 사용자만(대시보드 세션) · ip·ua 기록',
  },

  // 접속 기기(11-03 · docs/DESIGN-devices-page.md) — 허브 메모리의 MCP 세션을 주소별로 · 보기 전용(끊기 · 회수는 2a-1)
  'GET /devices': { ...ms, note: '접속 기기 — 메모리 · 기동 뒤 · 보기 전용' },

  // 관리 탭(11-18 · 기획 #2411 1단계 · src/api/routes/admin.ts) — 허브 전체 · 읽기(바꾸기 = 3단계 백업 지우기 하나) · 응답에 경로 · 값 · 토큰 없음 · 세션 목록은 위 /devices
  'GET /admin/ops': { grade: 'admin', today: ['session'], note: '운영 카드 — /health 와 같은 값 · 기동 기록 · 실행 폴더 .env 규칙(키만 · 값 0) · node_modules ↔ lock' },
  'GET /admin/storage': { grade: 'admin', today: ['session'], note: '저장 공간 — 보이기만(백업 지우기 = 아래 3단계 줄) · ?images=scan = 그림 고아 셈(무거움 · 결과 다시 쓰기)' },
  'GET /admin/history': { grade: 'admin', today: ['session'], note: '허브 전체 실행 히스토리 — Flow 히스토리와 같은 서비스 · 본문 없음' },
  'GET /admin/usage': { grade: 'admin', today: ['session'], note: '이용 통계(2단계) — 하루 집계(usage_daily) · 툴 · 에이전트 · 경로 · 주소 끝자리만' },
  'GET /admin/issues': { grade: 'admin', today: ['session'], note: '오류 · 경고(2단계) — 5분 창 요약(log_issues_5m) · 수준 × 사건 키 × 수만' },
  // 3단계(11-21 · 기획 #2721 09 절 D5) — 백업 정리 = 규칙 + 단추 · 판정 한 곳 src/admin/backups.ts · 자동 지우기 없음
  'GET /admin/backups': { grade: 'admin', today: ['session'], note: '백업 정리 미리 보기 — 남길 것(최근 10 + 마이그레이션 앞)과 지울 후보 · 꼬리(이름의 DB 이름 뒤)만 · 크기 · 합' },
  'POST /admin/backups/prune': {
    grade: 'admin',
    today: ['lan_socket', 'session', 'step_up'],
    note: '백업 지우기(C2 — 6자리 다시) · LAN 소켓만(파일 지우기와 같음 · 11-21 소유자) · 누르는 순간 다시 판정해 (요청 ∩ 지금 후보)만 · 로그 한 줄(수 · 크기 · ip · ua)',
  },
};

// ─── MCP 서버의 HTTP 경로 (port 4000 · express — src/index.ts) ──
// 키 = `${METHOD} ${경로}`. 게이트가 src/index.ts 의 `app.<method>('…')` 를 훑어 대조한다.
export const MCP_HTTP_ACCESS: Readonly<Record<string, Access>> = {
  'POST /mcp': { ...mcpGate, note: 'MCP 전송 통로 — 등급은 그 안의 툴마다(TOOL_ACCESS) · initialize 는 등록 전에 와야 한다' },
  'GET /mcp': { ...mcpGate, note: 'MCP 서버→클라이언트 스트림(세션 id 필요 · OAuth 면 access 끝에 닫힌다)' },
  'DELETE /mcp': { ...mcpGate, note: '세션 종료(세션 id 필요)' },
  'GET /': pub,
  'GET /health': pub,
  // 'GET /sse'(옛 에이전트용 푸시 · 수신 0)는 2026-10-26 닫았다(G7 · docs/DESIGN-rest-lock.md) — 다시 열지 마라(src/index.ts 주석).
  // 2a-1 MCP 로그인(OAuth) 길 — src/auth/oauth/router.ts 의 OAUTH_HTTP_ROUTES 와 짝(LAN + HTTPS 일 때만 붙는다 · 이 길 자체가 로그인의 입구라 열린 줄)
  'GET /.well-known/oauth-authorization-server': { ...pub, note: 'OAuth 인가 서버 메타(issuer = 요청이 온 원점)' },
  'GET /.well-known/oauth-protected-resource': { ...pub, note: '보호 자원 메타(resource = <원점>/mcp)' },
  'GET /.well-known/oauth-protected-resource/mcp': { ...pub, note: '보호 자원 메타 — RFC 9728 경로 끼우기 꼴' },
  'GET /authorize': { ...pub, note: '승인 화면 입구(SDK 핸들러 → provider.authorize · 모르는 client_id 면 안내 HTML)' },
  'POST /authorize': { ...pub, note: '같은 입구의 POST 꼴(SDK)' },
  'POST /token': { ...pub, note: '코드 · refresh 교환(PKCE · 공개 클라이언트 · SDK 속도 제한)' },
  'POST /register': { ...pub, note: '동적 등록(public 만 · redirect_uri 꼴 검사 · SDK 1시간 20)' },
  'POST /revoke': { ...pub, note: '토큰 회수(그 클라이언트의 가족을 끝낸다 · 모르면 아무것도 안 함)' },
  // 2a-1 ③ 승인 화면(src/auth/oauth/approve.ts APPROVE_ROUTES) — 열린 줄이지만 화면이 세션 · 승인된 기기를 스스로 본다 · POST = Origin + 1회용 양식 토큰
  'GET /approve': { ...pub, note: '승인 화면(진행 id · 세션 없으면 로그인 양식 · 기기 아니면 첫 기기 코드 또는 번호 대기 · 기기면 허용 화면)' },
  'POST /approve/login': { ...pub, note: '승인 화면의 로그인(login.ts loginRequest 그대로 — 늦춤 · 같은 쿠키)' },
  'POST /approve/step-up': { ...pub, note: '승인 화면의 6자리 다시(11-07 F2 — 대시보드 로그인이 살아 있어 비밀번호를 건너뛸 때 · login.ts stepUpRequest 그대로)' },
  'POST /approve/device-code': { ...pub, note: '첫 기기 코드(세션 + 승인된 기기 0 일 때만 · 늦춤 · 틀린 5번이면 새 코드)' },
  'POST /approve/decide': { ...pub, note: '허용 · 거절(세션 + 승인된 기기) → redirect_uri 로 302' },
};
