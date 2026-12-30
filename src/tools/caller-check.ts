// from_agent_id 확인 감싸기 하나 — 파일 · 머신 · 리포트(set_report_status · update_report_blocks) 툴이 같이 쓴다
// (리포트 #2211 §05 · 묶음 G3 — 넷이 같은 순서 · 같은 문구를 손으로 베꼈다).
//
// 순서: 워크스페이스(파일 · 리포트) → 빈 ID(파일 · 머신) → 등록 · 소속 · 지움 → 이 세션이 처음 밝힌 신원과 대조(+ 기록).
// 판정(대조)은 신원 해석기 하나(src/auth/principal.ts resolvePrincipal) — 여기는 거절 꼴 · 기록만. 영역마다 다른 것(빈 ID · 소속 범위 ·
// 문구 꼬리 · 기록 사건)은 아래 표 하나에. 통과하면 null — 생존 기록(touchAgent)은 부르는 쪽이 한다(리포트는 ops 검사 뒤 ·
// 머신은 생존 신호까지 · src/tools/machines.ts).
import { err } from './_response';
import { resolvePrincipal } from '../auth/principal';
import { agentExists, memberOf, workspaceExists } from '../files/store';
import { log, type LogDef } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

/** 거절 응답(`err()` 와 같은 꼴 — 통과는 null) */
type ToolResult = ReturnType<typeof err>;
/** 도구 핸들러의 두 번째 인자 — 세션 id 만 본다(시험 하네스는 안 줄 수 있다). */
type Extra = { sessionId?: string } | undefined;

type MismatchFields = { tool: string; session: string; claimed: string; ws?: string };

interface CallerRule {
  /** 빈 ID 를 먼저 from_agent_id_required 로 — 리포트 두 툴은 안 한다(빈 ID 는 소속 확인이 agent_not_in_workspace 로 거절 · 옛 그대로) */
  requireId: boolean;
  /** 소속 아님 거절 문구의 꼬리(마침표 앞) */
  notMemberTail: () => string;
  /** 신원 대조 거절 문구의 꼬리(마침표 뒤) */
  mismatchTail: () => string;
  /** identity_mismatch 기록 — 영역마다 사건이 다르다 */
  mismatchEvent: LogDef<MismatchFields>;
}

const RULES = {
  files: {
    requireId: true,
    notMemberTail: () => tr`(보관소는 자기 워크스페이스 것만 씁니다)`,
    mismatchTail: () => tr` 다른 에이전트의 ID 로 파일에 접근하지 마세요.`,
    mismatchEvent: EV.files.identityMismatch as LogDef<MismatchFields>,
  },
  reports: {
    requireId: false,
    notMemberTail: () => '',
    mismatchTail: () => '',
    mismatchEvent: EV.reports.identityMismatch as LogDef<MismatchFields>,
  },
  machines: {
    requireId: true,
    notMemberTail: () => '',
    mismatchTail: () => '',
    mismatchEvent: EV.machines.identityMismatch as LogDef<MismatchFields>,
  },
  kanban: {
    requireId: true,
    notMemberTail: () => '',
    mismatchTail: () => '',
    mismatchEvent: EV.kanban.identityMismatch as LogDef<MismatchFields>,
  },
  scenarios: {
    requireId: true,
    notMemberTail: () => '',
    mismatchTail: () => '',
    mismatchEvent: EV.scenarios.identityMismatch as LogDef<MismatchFields>,
  },
} satisfies Record<string, CallerRule>;

export type CallerDomain = keyof typeof RULES;

interface CallerCall {
  tool: string;
  agentId: string | undefined;
  extra: Extra;
  /** The argument that carried the ID, for the refusal text (default from_agent_id) */
  field?: string;
}

/** 거절 판정(기록 · 응답 전) — callerRefusal 과 refuseCaller 가 같이 쓴다(같은 순서 · 같은 판정) */
interface Verdict {
  code: string;
  message: () => string;
  /** 세션 신원과 어긋남 — 그 기록 칸 */
  mismatch?: MismatchFields;
}

/** The session-identity part alone — this session already works as another existing agent, and the claimed ID is not a role derived from it. */
function identityVerdict(c: CallerCall & { ws?: string }, tail = ''): Verdict | null {
  const who = resolvePrincipal({ claimedAgent: c.agentId, sessionId: c.extra?.sessionId }).agent;
  if (who.kind !== 'mismatch') return null;
  const field = c.field ?? 'from_agent_id';
  return {
    code: 'identity_mismatch',
    message: () =>
      tr`이 세션은 ${who.session} 로 일하고 있습니다(이 연결에서 처음 쓴 ID) — ${field} 는 그 에이전트(또는 그 파생 역할)여야 합니다.${tail} 다른 에이전트로 일하려면 허브 연결을 새로 여세요(Claude Code = /mcp 에서 다시 연결).`,
    mismatch: { tool: c.tool, session: who.session, claimed: who.id, ...(c.ws !== undefined ? { ws: c.ws } : {}) },
  };
}

function callerVerdict(domain: CallerDomain, c: CallerCall & { ws?: string }): Verdict | null {
  const rule: CallerRule = RULES[domain];
  const { ws, agentId } = c;
  if (ws !== undefined && !workspaceExists(ws))
    return { code: 'workspace_not_found', message: () => tr`워크스페이스 ${ws}가 존재하지 않습니다.` };
  if (rule.requireId && !agentId)
    return { code: 'from_agent_id_required', message: () => tr`from_agent_id 에 자기 에이전트 ID 를 넣으세요.` };
  if (ws !== undefined) {
    if (!agentId || !memberOf(ws, agentId)) {
      return {
        code: 'agent_not_in_workspace',
        message: () =>
          tr`${agentId} 는 ${ws} 에 등록된 에이전트가 아닙니다 — from_agent_id 에는 register_agent 가 준 자기 ID 를 넣으세요${rule.notMemberTail()}.`,
      };
    }
  } else if (!agentId || !agentExists(agentId)) {
    return {
      code: 'agent_not_found',
      message: () => tr`${agentId} 는 등록된 에이전트가 아닙니다 — register_agent 가 준 자기 ID 를 넣으세요.`,
    };
  }
  return identityVerdict(c, rule.mismatchTail());
}

/** One warning line (mcp.caller_refused) + the refusal — refuseCaller and refuseOtherAgent */
function refusedWithLine(c: CallerCall & { ws?: string }, v: Verdict): ToolResult {
  log(EV.mcp.callerRefused, { tool: c.tool, code: v.code, claimed: c.agentId ?? '-', session: v.mismatch?.session ?? '-', ws: c.ws ?? '-' });
  return err(v.code, v.message());
}

/**
 * 신원 확인 — 통과하면 null.
 * - 파일 · 리포트(`ws` 있음): 워크스페이스가 있고 · 호출자가 그 워크스페이스에 등록된(지워지지 않은) 에이전트이고 · 세션 신원과 같다(또는 그 자손).
 * - 머신(`ws` 없음 — 워크스페이스를 넘는 공용 자원): 등록된(지워지지 않은) 에이전트이고 · 세션 신원과 같다.
 */
export function callerRefusal(
  domain: 'files' | 'reports' | 'kanban' | 'scenarios',
  c: CallerCall & { ws: string },
): ToolResult | null;
export function callerRefusal(domain: 'machines', c: CallerCall): ToolResult | null;
export function callerRefusal(
  domain: CallerDomain,
  c: CallerCall & { ws?: string },
): ToolResult | null {
  const v = callerVerdict(domain, c);
  if (!v) return null;
  if (v.mismatch) log(RULES[domain].mismatchEvent, v.mismatch);
  return err(v.code, v.message());
}

/**
 * **다섯 툴의 신원 대조 — 거절**(리포트 #2211 리포트-6 · 결정 ② · 11-16 묶음 L 기록만 → 11-21 소유자 "진행" · 11-17 ~ 21 경고 0 · 그 툴 호출 약 270).
 * 쓰는 곳 = 신원 대조가 없던 다섯(verify_feature_guide · set_tech_usage · register_report 저자 · ack_entry · create_entry) — 그 툴의 기존 검사를
 * 지난 뒤 · 쓰기 앞. 판정은 callerRefusal 과 같다(callerVerdict): `ws` 를 주면 리포트 규칙(그 워크스페이스 구성원 + 세션 신원) · 안 주면
 * 머신 규칙(살아 있는 에이전트 + 세션 신원) · 빈 ID 는 보지 않는다(register_report 저자는 선택 칸 — 예전 그대로).
 * 거절이면 경고 한 줄(mcp.caller_refused — 툴 · 까닭 · 밝힌 ID · 세션 신원 · 워크스페이스) + `err()` · 통과면 null.
 */
export function refuseCaller(c: CallerCall & { ws?: string }): ToolResult | null {
  if (!c.agentId) return null;
  const v = callerVerdict(c.ws !== undefined ? 'reports' : 'machines', c);
  return v ? refusedWithLine(c, v) : null;
}

/**
 * Session identity on the message tools (send_message · send_direct_message · reply_message · read_messages) — refuse (audit #3780 M8 · Q1).
 * Before this a session could send as another agent, or mark another agent's unread messages as read. Recorded only for a week first
 * (12-09 ~ 12-16 · five mismatches in about 560 calls).
 * Only the session identity is checked here: an unknown sender, a deleted agent or another workspace keeps the tool's own error. Call it
 * **first** in the handler — a refused call writes nothing, does not mark the other agent online and does not tell its unread count
 * (require_no_unread). An empty ID is not checked (the tool's own checks answer it). Same log line as refuseCaller (mcp.caller_refused).
 */
export function refuseOtherAgent(c: CallerCall & { ws?: string }): ToolResult | null {
  if (!c.agentId) return null;
  const v = identityVerdict(c);
  return v ? refusedWithLine(c, v) : null;
}
