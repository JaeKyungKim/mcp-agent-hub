// 툴마다 **상태를 바꾸나**(쓰기) · **읽기만 하나** — 두 곳이 이 표를 본다.
//   ① 응답 예산 가드(response-budget.ts · 2026-10-23): 쓰기 툴의 큰 응답을 오류로 바꿀 때 "쓰기는 이미 반영됐을 수 있다 —
//      같은 호출을 다시 하지 말고 먼저 확인하라"고 말한다. append · change 둘 다 쓰기다(isWriteTool).
//   ② MCP 어노테이션(toolAnnotations · 2026-11-07 · 리포트 hub-directory-readiness 04 절): registry.ts 가 모든 툴에 붙인다 —
//      read → readOnlyHint · append → destructiveHint false · change → true · 아래 두 표 → idempotentHint · openWorldHint.
//
// 왜(①): 가드는 핸들러가 끝난 뒤에 잰다 — 쓰기 툴이면 그때는 이미 DB 에 들어가 있다. 10-21 create_entry #873 은
//     저장됐는데 오류로 보여 에이전트가 2분 안에 두 번 더 썼다(src/entries/fit.ts 머리). create_entry 는 저장 전에
//     재도록 고쳤지만(A), 엔트리를 되돌려주는 다른 쓰기 툴(register_report 는 제목을 되돌려준다 — 라이브 최장 34,744자)도
//     같은 틈이 있다 → 가드 한 곳에서 쓰기 툴이면 알린다. 새 툴이 분류 없이 태어나면 시험(response-budget ⑤)이 빨개진다.
//
// 기준: 호출이 허브의 저장 상태를 바꾸면 쓰기(행 · 파일 · 1회용 주소 · 읽음 표시 · 검증 기록 · 잠금) — 다시 부르면
//       무언가 또 생기거나 바뀔 수 있다. `touchAgent`(마지막 활동 시각)만 건드리는 것은 read 로 본다.
//   쓰기는 둘로 가른다:
//     append = 새 행 · 새 판만 만든다 — 있던 것은 그대로 읽힌다("하나 더 생겼다"뿐 · 옛 판 · 옛 글 · 남의 잠금은 안 바뀐다)
//     change = 있던 값을 덮어쓰거나 지우거나 상태를 옮긴다 — 읽으면 전과 다른 답(읽음 · 인수 확인 · 상태 · 잠금 풀기 포함)
//   애매한 것은 줄 끝에 ⚠️ 와 까닭. 시험 test/tool-annotations.test.ts(tools/list 대조 · 정한 것 고정).
import { tr } from '../i18n';
export type ToolEffect = 'read' | 'append' | 'change';

export const TOOL_EFFECTS: Readonly<Record<string, ToolEffect>> = {
  // 에이전트 · 메시지
  register_agent: 'change', // ⚠️ 처음은 새 행 · 같은 ID 로 다시 오면 session_id · role · role_desc · parent 를 덮어쓴다
  send_message: 'append',
  list_agents: 'read',
  read_messages: 'change', // ⚠️ 받은 것을 읽음 처리한다(#2197 06 절 — 확인은 읽음 처리 없는 inbox · get_message)
  reply_message: 'append', // ⚠️ 원 메시지의 흐름 엣지에 replied 표시를 더한다(지우는 값 없음)
  get_message: 'read', // 읽음 처리 없음
  send_direct_message: 'append',
  disconnect_agent: 'change', // ⚠️ 아무것도 쓰지 않는다(옛 /sse 를 10-28 걷음 · 설명도 11-13 그렇게) — 분류는 옛 계약대로 둔다(read 로 바꾸면 어노테이션이 바뀐다)
  delete_agent: 'change', // 지우기 표시(soft delete) · 같은 ID 재등록 불가
  update_agent: 'change',
  get_session_summary: 'read',
  get_flow_graph: 'read',
  // 공유 컨텍스트
  set_context: 'change', // 덮어쓴다(직전 값은 스냅샷)
  set_context_summary: 'change',
  get_context: 'read',
  list_context: 'read',
  delete_context: 'change',
  patch_context: 'change',
  list_context_snapshots: 'read',
  get_context_snapshot: 'read',
  search_hub: 'read',
  // 엔트리
  create_entry: 'append', // ⚠️ supersedes 를 주면 대상을 active → superseded 로(본문은 DB 트리거로 불변 · 정정 계보)
  get_latest: 'read',
  get_entry: 'read',
  list_entries: 'read',
  ack_entry: 'change', // ⚠️ active → acked — get_latest(최신 active)에서 빠진다
  // 쇼케이스
  register_project: 'change', // upsert — 같은 key 면 덮어쓴다
  delete_project: 'change',
  // 리포트
  register_report: 'append', // 새 판 — 옛 판은 DB 트리거로 바뀌지 않는다
  list_report_templates: 'read',
  list_reports: 'read',
  get_report: 'read',
  list_report_versions: 'read',
  set_report_status: 'change', // ⚠️ 지금 상태를 바꾸거나 지운다(바뀐 기록은 append-only 로 남는다)
  update_report_blocks: 'append', // 새 판(바탕 판은 그대로)
  // 기능 가이드
  set_feature_guide: 'change', // ⚠️ 처음은 새 노드 · 있으면 콘텐츠 통째 대체 + 검증 리셋
  set_feature_guide_anchor: 'change',
  verify_feature_guide: 'change', // 검증자 · 시각을 덮어쓴다
  get_feature_guide: 'read',
  list_feature_guides: 'read',
  move_feature_guide: 'change',
  delete_feature_guide: 'change',
  link_feature_guide: 'change', // related 를 교체 · 추가 · 제거
  register_feature_guide_repo: 'change', // upsert — 주소가 바뀌면 미러를 새로
  sync_feature_guide_repo: 'change', // git fetch --prune · 동기화 상태
  set_feature_guide_repo_branch: 'change',
  // 기술 레지스트리
  set_tech: 'change', // upsert · 카테고리는 통째 교체
  delete_tech: 'change',
  rename_tech: 'change',
  set_tech_status: 'change',
  link_tech_guide: 'change', // 링크를 더하거나 뺀다
  link_tech: 'change',
  set_tech_usage: 'change', // upsert
  remove_tech_usage: 'change',
  get_tech: 'read',
  list_tech: 'read',
  search_tech: 'read',
  set_tech_category: 'change', // upsert
  rename_tech_category: 'change',
  delete_tech_category: 'change',
  // 파일 보관소
  request_file_upload: 'append', // 새 파일 + 1회용 주소
  request_file_update: 'append', // ⚠️ 새 판 — 옛 판은 그대로(이력) · 기본으로 받는 판만 새것이 된다
  request_file_download: 'append', // ⚠️ 1회용 주소를 발급한다 — 파일은 그대로(쓰는 쪽에서 보면 읽기)
  list_files: 'read',
  list_file_versions: 'read',
  // 머신 잠금
  join_machine: 'append', // 멤버 행(머신이 없으면 머신 행도)
  leave_machine: 'change',
  get_machines: 'read',
  set_machine_modes: 'change', // 규칙 교체
  claim_machine: 'append', // ⚠️ 새 잠금 행 — 남의 잠금은 안 바꾸고 줄을 선다(다른 쪽은 기다리게 된다)
  extend_claim: 'change', // 잠금 끝 시각을 지금 + 분으로
  release_machine: 'change',
  // Kanban — a person decides on the dashboard (no MCP tool for approve · reject · drop)
  list_kanban_cards: 'read',
  get_kanban_card: 'read',
  create_kanban_card: 'append',
  claim_kanban_card: 'change', // moves the card todo → doing and sets its holder
  update_kanban_card: 'change',
  release_kanban_card: 'change',
  submit_kanban_card: 'change', // moves the card doing → review (a drop proposal: todo → review too)
  move_kanban_cards: 'change', // the board of the cards — lane and holder stay
  list_kanban_boards: 'read',
  create_kanban_board: 'append', // a board row · its participants · its events
  update_kanban_board: 'change', // rename · purpose · participants
  archive_kanban_board: 'change', // the board becomes read only
  // Scenarios — a person runs, captures and archives them on the dashboard (no MCP tool for those)
  get_scenario_guide: 'read',
  list_scenarios: 'read',
  get_scenario: 'read',
  create_scenario: 'append', // a scenario and its first version
  update_scenario: 'append', // a new version — the earlier ones stay and still run as they did
  put_scenario_objects: 'append', // new versions — what is saved keeps the ones it was saved with
  list_scenario_objects: 'read',
  // 스크립트 토큰(2a-2 ②) — 받는 표(1회용 · 메모리)를 만든다
  issue_script_token: 'append',
};

/** 쓰기 툴인가(append · change) — 가드의 "이미 반영됐을 수 있다" 판정. 표에 없는 이름은 false. */
export function isWriteTool(name: string): boolean {
  const e = Object.hasOwn(TOOL_EFFECTS, name) ? TOOL_EFFECTS[name] : undefined;
  return e === 'append' || e === 'change';
}

/**
 * 같은 인자로 되풀이해도 더 바뀌는 것이 없는 쓰기 툴 → idempotentHint — **코드가 되풀이를 분명히 막는 것만**
 * (이미 그렇다 · 두 번째는 없다 · 바탕 판이 안 맞다 → 아무것도 안 쓴다). 애매하면 넣지 않는다 — 시각만 올리는 것 ·
 * 매번 새 행 · 바깥 fetch. MCP 규약상 쓰기 툴에만 뜻이 있다(시험이 막는다). 값 = 근거.
 */
export const IDEMPOTENT_TOOLS: Readonly<Record<string, string>> = {
  disconnect_agent: '지금은 아무것도 쓰지 않는다',
  delete_agent: '이미 지웠으면 already_deleted',
  update_agent: '같은 값이면 그대로(마지막 활동 시각만 — touchAgent 와 같은 셈)',
  set_context_summary: '같은 요약이면 unchanged(아무것도 안 쓴다)',
  delete_context: '두 번째는 context_not_found',
  ack_entry: '이미 acked 면 already',
  delete_project: '두 번째는 project_not_found',
  set_report_status: '같은 상태 · 같은 칸이면 changed:false(기록도 안 남긴다)',
  update_report_blocks: 'base_id 가 최신이 아니면 base_conflict — 되풀이는 아무것도 안 쓴다',
  delete_feature_guide: '두 번째는 guide_not_found',
  delete_tech: '두 번째는 tech_not_found',
  rename_tech: '두 번째는 옛 key 가 없다 · 같으면 noop',
  link_tech_guide: '이미 있으면(빼기는 없으면) noop',
  link_tech: 'related 가 같으면 noop',
  set_tech_usage: '같은 note 로 덮을 뿐(시각 칸 없음)',
  remove_tech_usage: '없으면 noop',
  rename_tech_category: '두 번째는 옛 경로가 없다 · 같으면 unchanged',
  delete_tech_category: '두 번째는 category_not_found',
  join_machine: '이미 멤버면 already(기록도 안 남긴다)',
  leave_machine: '두 번째는 not_member',
  set_machine_modes: 'base_version 이 안 맞으면 rules_version_conflict — 되풀이는 아무것도 안 쓴다',
  claim_machine: '이미 쥐었거나 줄에 섰으면 already(새로 만들지 않는다)',
  release_machine: '이미 풀었으면 already',
  claim_kanban_card: 'a second claim gets card_already_claimed (nothing is written)',
  release_kanban_card: 'a second release gets card_not_in_progress (nothing is written)',
  submit_kanban_card: 'a second submit gets card_not_in_progress (nothing is written)',
  move_kanban_cards: 'cards already on the board are skipped (nothing is written)',
  update_kanban_board: 'the same values again change nothing (nothing is written)',
  archive_kanban_board: 'a second archive gets board_archived (nothing is written)',
  create_scenario: 'a second one gets name_taken (nothing is written)',
  update_scenario: 'base_version is no longer the newest the second time: version_conflict (nothing is written)',
  put_scenario_objects: 'the same drawings again write nothing',
};

/**
 * 허브 밖과 주고받는 툴 → openWorldHint true — 등록된 원격 git 저장소를 clone · fetch 할 수 있다(네트워크 ·
 * src/feature-guides/repo-registry.ts ensureCloneAndFetch). 나머지는 허브 안의 일(DB · 허브 디스크 · 로컬 git 읽기)이라 false. 값 = 근거.
 */
export const OPEN_WORLD_TOOLS: Readonly<Record<string, string>> = {
  set_feature_guide: '쓰기 관문(assertRepoAndAnchor)이 등록된 원격을 clone · fetch 할 수 있다',
  set_feature_guide_anchor: '같은 관문',
  verify_feature_guide: '같은 관문 + 미러가 낡았으면 먼저 fetch',
  register_feature_guide_repo: '등록 뒤 곧바로 clone · fetch',
  sync_feature_guide_repo: 'git fetch --prune',
};

/** MCP ToolAnnotations 꼴(SDK 타입과 같은 칸 — 이 파일은 SDK 를 들이지 않는다) */
export interface ToolHints {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/**
 * 이 툴의 MCP 어노테이션 — 표에서만 만든다(툴 파일은 손대지 않는다). title = 툴 설정의 title 그대로.
 * 표에 없으면 undefined — 힌트가 없으면 클라이언트는 "바꾸고 지울 수 있다 · 바깥과 닿는다"로 본다(가장 조심스러운 쪽 · 시험이 빨개진다).
 */
export function toolAnnotations(name: string, title?: string): ToolHints | undefined {
  const effect = Object.hasOwn(TOOL_EFFECTS, name) ? TOOL_EFFECTS[name] : undefined;
  if (!effect) return undefined;
  const head = title === undefined ? {} : { title };
  const openWorldHint = Object.hasOwn(OPEN_WORLD_TOOLS, name);
  if (effect === 'read') return { ...head, readOnlyHint: true, openWorldHint };
  return {
    ...head,
    readOnlyHint: false,
    destructiveHint: effect === 'change',
    ...(Object.hasOwn(IDEMPOTENT_TOOLS, name) ? { idempotentHint: true } : {}),
    openWorldHint,
  };
}

/** 쓰기 툴이 가드에 걸렸을 때 무엇으로 확인하나 — 없으면 일반 문구. */
export const VERIFY_HINTS: Readonly<Record<string, () => string>> = {
  register_report: () => tr`list_reports(workspace, from_agent_id) 나 get_report(workspace, name, head=true) 로 판이 늘었는지 보세요`,
  create_entry: () => tr`list_entries(workspace, role, limit=3) 로 엔트리가 생겼는지 보세요`,
  ack_entry: () => tr`get_entry 의 status 가 acked 면 된 것입니다(다시 불러도 already)`,
};
export const GENERIC_VERIFY_HINT = (): string => tr`그 자료를 읽는 get_* · list_* 툴로 반영됐는지 보세요`;
