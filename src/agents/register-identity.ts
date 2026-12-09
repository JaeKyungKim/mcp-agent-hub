import { tr } from '../i18n';
// 에이전트 신원 규칙 — **판정만**(순수 · DB 를 열지 않는다) · 2026-11-12 · 리포트 #2211 M3 1단계.
//
// 왜: register_agent 의 ID 는 `{workspace}-{project}-{laptop}`(+ 파생 역할 접미)을 하이픈으로 잇기만 한다 — 서로 다른 셋이 같은 ID 가
// 되고(② (x-y, z, a) 와 (x, y-z, a)), 파생 역할 자식이 parent 를 빠뜨리면 부모 ID 로 떨어진다(①). 그 ID 가 이미 있으면 등록은 대조 없이
// session · role · role_desc · parent 를 덮었다(그 세션이 부모 앞 미읽을 읽음 처리하면 부모는 영영 못 받는다). 부모 관문은 update_agent
// 에만 있었다(③ 다른 워크스페이스 · 지운 부모 · 자기 자신 · 사이클이 등록으론 통과) · 없는 부모는 FK 원문 오류였다(④).
//
// 1단계(11-12) = **세기만** — register_agent 가 어긴 규칙마다 로그 한 줄(code=agents.register_identity · rule=…) · 거절 없음 · 응답 그대로.
//   없는 부모(parent_not_found)만 그때부터 거절했다 — 원래도 실패하던 호출이다(FK 원문 대신 update_agent 와 같은 코드 · 아무 행도 안 남긴다).
// 2단계(11-20 · 소유자 "권고대로" · 1단계 8일 셈 = 등록 12번 · 어김 0) = 같은 판정의 결과로 **거절**(registerIdentityRefusal) —
//   아무것도 쓰기 전에. 세기만 남는 것은 role_changed 의 → default 꼴 하나(role 을 빼고 다시 등록 — 해가 없다 · 부모 없는 비기본 role
//   에이전트가 77곳이라 막으면 그쪽 다시 등록이 깨진다 · 인계 #1209).
// ⭐ 규칙 이름은 소유자 확인 거리 — 여기 한 곳. 부모 규칙의 이름 · 글은 update_agent 의 옛 검사 그대로다(응답 바이트가 같다).

export const REGISTER_IDENTITY_RULES = [
  'identity_mismatch', // ② 같은 ID 의 기존 행과 workspace · project · laptop 이 다르다(하이픈 겹침)
  'role_changed', // ① 기존 행의 role 을 바꾼다(파생 역할 자식이 parent 를 빠뜨려 부모 ID 로 떨어진 꼴 · role 은 update_agent 에서도 못 바꾼다)
  'parent_workspace_mismatch', // ③ 부모가 다른 워크스페이스
  'parent_deleted', // ③ 부모가 지운 에이전트
  'parent_cycle_detected', // ③ 부모가 자기 자신 · 부모 사슬에 자기가 있다
  'parent_not_found', // ④ 없는 부모 — 1단계에서도 거절(옛 = FK 원문 오류 + 워크스페이스 · 프로젝트 행만 남음)
] as const;
export type RegisterIdentityRule = (typeof REGISTER_IDENTITY_RULES)[number];

// ─── 부모 규칙 — update_agent 와 register_agent 가 같이 쓴다 ─────────────────────────────
export type ParentProblemCode =
  | 'parent_not_found'
  | 'parent_workspace_mismatch'
  | 'parent_deleted'
  | 'parent_cycle_detected';
export interface ParentProblem {
  code: ParentProblemCode;
  message: string;
}
export interface ParentRowLite {
  workspaceId: string;
  status: string | null;
}

/**
 * 부모 규칙(DB 를 읽어 넘기는 쪽 = src/agents/lineage.ts 의 parentProblem). 코드 · 글은 update_agent 의 옛 검사 그대로다.
 * 순서는 자기 자신이 맨 앞 — update_agent 에선 자기 행이 늘 있고(없거나 지웠으면 그 앞에서 404 · 410) 같은 워크스페이스라 답이 같고,
 * 등록에선 아직 없는 자기 ID 를 부모로 줘도 "없음"이 아니라 자기 자신이다(옛 등록은 그것을 FK 를 지나 받았다 — 자기 참조 행).
 * `chainHasChild` 는 앞의 검사를 모두 지났을 때만 부른다(사슬을 걷는 값이 비싸다 · 옛 순서 그대로).
 */
export function judgeParent(a: {
  childId: string;
  childWorkspaceId: string;
  parentId: string;
  parentRow: ParentRowLite | undefined;
  chainHasChild: () => boolean;
}): ParentProblem | null {
  if (a.parentId === a.childId)
    return { code: 'parent_cycle_detected', message: tr`자기 자신을 parent로 지정할 수 없습니다.` };
  if (!a.parentRow)
    return {
      code: 'parent_not_found',
      message: tr`parent_agent_id ${a.parentId}가 존재하지 않습니다.`,
    };
  if (a.parentRow.workspaceId !== a.childWorkspaceId) {
    return {
      code: 'parent_workspace_mismatch',
      message: tr`parent_agent_id ${a.parentId}는 다른 워크스페이스(${a.parentRow.workspaceId})에 속합니다.`,
    };
  }
  if (a.parentRow.status === 'deleted')
    return {
      code: 'parent_deleted',
      message: tr`parent_agent_id ${a.parentId}는 삭제된 상태입니다.`,
    };
  if (a.chainHasChild()) {
    return {
      code: 'parent_cycle_detected',
      message: tr`parent_agent_id ${a.parentId} 설정 시 ancestry cycle이 발생합니다.`,
    };
  }
  return null;
}

// ─── 등록 신원 규칙 ───────────────────────────────────────────────────────────
export interface RegisterIdentityInput {
  workspace: string;
  project: string;
  laptop: string;
  /** 등록 인자의 role(생략 = 'default' — 툴 스키마의 기본값과 같게 부르는 쪽이 채운다) */
  role: string;
}
/** 같은 ID 의 기존 행(지운 행은 부르는 쪽이 먼저 agent_deleted 로 거절한다) */
export interface ExistingAgentLite {
  workspaceId: string;
  projectId: string;
  laptop: string | null;
  role: string | null;
}
export interface RegisterIdentityViolation {
  rule: RegisterIdentityRule;
  /** identity_mismatch — 다른 칸 이름(workspace · project · laptop) */
  fields?: string[];
}

/**
 * 어긴 규칙 목록(순서 = REGISTER_IDENTITY_RULES · 없으면 빈 배열). 기존 행이 없으면(새 ID) ① ② 는 볼 것이 없다 · 부모 판정은
 * judgeParent 의 결과를 그대로 받는다(같은 함수를 update_agent 도 부른다).
 */
export function registerIdentityViolations(
  input: RegisterIdentityInput,
  existing: ExistingAgentLite | undefined,
  parent: ParentProblem | null,
): RegisterIdentityViolation[] {
  const out: RegisterIdentityViolation[] = [];
  if (existing) {
    const fields = [
      existing.workspaceId !== input.workspace ? 'workspace' : '',
      existing.projectId !== input.project ? 'project' : '',
      existing.laptop !== input.laptop ? 'laptop' : '',
    ].filter(Boolean);
    if (fields.length) out.push({ rule: 'identity_mismatch', fields });
    if ((existing.role ?? 'default') !== input.role) out.push({ rule: 'role_changed' });
  }
  if (parent) out.push({ rule: parent.code });
  return out;
}

/**
 * 2단계 — 거절할 첫 규칙(순서 = REGISTER_IDENTITY_RULES · 없으면 null). role_changed 는 **새 role 이 기본값이 아닐 때만** 거절한다:
 * 위험한 쪽은 파생 역할 자식이 parent 를 빠뜨려 부모 ID 로 떨어지는 꼴(default → 그 역할 · 부모의 세션 · 역할을 덮는다)과 다른 역할로
 * 덮는 꼴이다. role 을 빼고 다시 등록한 꼴(→ default)은 세기만 남긴다(부르는 쪽이 등록 뒤 로그 한 줄).
 */
export function registerIdentityRefusal(
  input: RegisterIdentityInput,
  violations: readonly RegisterIdentityViolation[],
): RegisterIdentityViolation | null {
  for (const v of violations) {
    if (v.rule === 'role_changed' && input.role === 'default') continue;
    return v;
  }
  return null;
}
