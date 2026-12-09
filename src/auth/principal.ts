// 신원 해석기 — "이 요청은 누구인가"를 **여기서만** 판단한다(ZeroClaw 비교 ② · 리포트 #912).
//
// 왜: 판단이 세 군데에 흩어져 있었다 — HUB_TOKEN 비교(옛 src/hub-token.ts → REST `hubTokenOk`·MCP 큐레이터 툴 9개),
// MCP 세션의 첫 신원(src/mcp/session-identity.ts → 파일 툴의 checkCaller), 툴마다 읽는 `from_agent_id`(자기신고).
// 인증 일괄 작업(등록 키 #189 · 로그인 #147)이 들어올 자리가 하나여야, 표면마다 다른 규칙이 생기지 않는다.
// ZeroClaw ADR-017 의 모양 그대로: 신원 제공자(키·세션·자기신고) → **하나의 해석기** → 표면(REST·MCP)이 집행.
//
// ⭐ 큐레이터(사람 로그인 3단계 ② B · 계획 리포트 #2584 Q2 · 11-23): HUB_TOKEN 비교를 걷었다 — **로그인이 곧 권한**(계정 하나).
//    큐레이터 툴 = 이 허브의 로그인 갈래로 붙은 세션(curatorRefusal · 아래) · 큐레이터 REST = 대시보드 세션(관문) · 쇼케이스 = 공개 읽기.
//    ⛔ HUB_TOKEN 을 다시 읽지 마라(env 에 남아 있어도 쓰이지 않는다 — 관리 탭 .env 줄이 그렇게 안내한다).
//
// ⛔ 규칙 — **토큰을 냈는데 틀리면 `invalid` 이지 `none`(안 냄)이 아니다.** 둘을 섞으면 "틀린 토큰 = 무인증"이 되고,
//    무인증에게 열린 것이 있는 순간 틀린 토큰이 그 권한으로 **강등돼 통과**한다(ZeroClaw: 실패하면 더 넓은 권한으로 안
//    내려간다) — 셸 쓰기 · 읽기 셋 문(shellAuthOf)이 이 구분으로 invalid_token 을 준다.
//
// ③ 회수 경계(같은 리포트)는 **아직 대상이 없다** — 회수할 키가 없다(등록 키 미구현). 그때의 제약만 적어 둔다:
//    키를 세션에 묶어 한 번만 보면(#189 의 세션 바인딩) 회수해도 살아 있는 세션은 계속 통한다. 회수가 **다음 동작 전에**
//    듣게 하려면 요청마다 이 해석기가 키를 다시 보거나(키 표 조회는 색인 1회), 키 표에 세대 카운터(`write_gen` 방식)를
//    두고 세대가 바뀐 세션만 다시 본다. 어느 쪽이든 판단 자리는 여기 하나다.
import { callerOf, sessionAgent } from '../mcp/session-identity';
import { sessionAuthOf, type SessionAuth } from '../mcp/session-auth';
import { agentExists } from '../files/store';
import { isAncestor } from '../agents/lineage';
import { clientIpOf } from '../util/client-ip';
import { bearerOf } from './bearer';
import { hubPcDirect } from './hub-pc';
import { OPS_HEADER, opsTokenOk } from './ops-token';
import { verifyDeviceToken } from './oauth/devices';
import { verifyScriptToken } from './oauth/script-tokens';
import { hasShape, PREFIX } from './oauth/secret';

/**
 * 큐레이터 툴을 부를 수 있는 세션 로그인 갈래(3단계 ② B · 계획 #2584 Q2 "로그인한 모든 갈래") — 이 허브 사용자 칸이 있는 로그인
 * (oauth · device · script) · 허브 PC 운영 토큰(ops) · none(= /mcp 문이 로그인을 요구하지 않은 허브 — 루프백 · 계정 0개 — 옛 HUB_TOKEN 미설정 개방과 같다).
 * ⭐ **허용 목록**이다 — 이 밖의 갈래(허브끼리 대화의 친구 연결 #2548 처럼 이 허브의 사용자가 아닌 쪽)는 더하는 순간 저절로 빠진다.
 */
export const CURATOR_LOGIN_KINDS: ReadonlySet<SessionAuth['kind']> = new Set(['oauth', 'device', 'script', 'ops', 'none']);

/** 이 MCP 세션이 큐레이터인가 — 로그인 갈래가 허용 목록 안 · 세션 로그인을 모르면(시험 하네스 · 문 밖 호출) 문이 보증한 것으로 본다 */
export function curatorLoginOk(sessionId: string | undefined): boolean {
  const login = sessionAuthOf(sessionId);
  return !login || CURATOR_LOGIN_KINDS.has(login.kind);
}

/**
 * 호출자가 밝힌 에이전트(자기신고)와 이 MCP 세션의 첫 신원의 관계.
 *  none     = 밝힌 id 가 없다
 *  declared = 밝힌 id 를 받아들인다 — 세션 신원이 없거나 · 같거나 · 그 자손(파생 역할)이거나 · 세션 신원이 이미 없는 id
 *  mismatch = 세션이 **다른 실재 에이전트**로 일하는데 그 계보 밖 id 를 밝혔다
 * ⚠️ declared 는 "확인됨"이 아니다 — 여전히 자기신고다(인증이 생기면 여기에 키 근거가 붙는다).
 */
export type AgentClaim =
  | { kind: 'none' }
  | { kind: 'declared'; id: string; session?: string }
  | { kind: 'mismatch'; id: string; session: string };

export interface PrincipalInput {
  /** MCP: 호출자가 밝힌 자기 에이전트 id(`from_agent_id`). */
  claimedAgent?: string;
  /** MCP: 세션 id — 이 세션이 처음 밝힌 신원을 찾는다(session-identity.ts 가 핸들러 전에 고정). */
  sessionId?: string;
}

export interface Principal {
  agent: AgentClaim;
  /** MCP: 이 세션의 로그인(2a-2 · initialize 때 /mcp 문이 본 신원 — src/mcp/session-auth.ts) · 세션이 없거나 모르면 없음 */
  login?: SessionAuth;
}

/** 파일 툴의 옛 checkCaller 판정을 그대로 옮겼다(조건 순서까지). */
function agentClaimOf(claimed: string | undefined, sessionId: string | undefined): AgentClaim {
  if (!claimed) return { kind: 'none' };
  const pinned = sessionAgent(sessionId);
  if (pinned && pinned !== claimed && agentExists(pinned) && !isAncestor(pinned, claimed))
    return { kind: 'mismatch', id: claimed, session: pinned };
  return { kind: 'declared', id: claimed, ...(pinned ? { session: pinned } : {}) };
}

/**
 * 이 MCP 요청의 호출자 칸(`callerOf`) 중 **이 세션이 쓸 수 있는** ID — 툴의 신원 대조(`agentClaimOf`)를 지나는 ID 면 그대로,
 * 세션이 다른 실재 에이전트로 일하는데 그 계보 밖의 ID 면 undefined(툴이 identity_mismatch 로 거절할 호출 · 리포트 #2211 머신-3 · 11-14).
 * 머신 잠금 생존 신호(index.ts → src/machines/signals.ts)가 쓴다 — 거절될 호출의 남의 ID 가 핸들러보다 먼저 그 세션의 신호 목록에 들어가
 * 남의 잠금을 상한(잡힌 시각 + 예상 + 여유)까지 살렸다. 다른 툴(신원 대조가 없는 것)의 남의 ID 도 같다 — 신호는 세션 신원의 것만.
 */
export function acceptedCallerOf(sessionId: string | undefined, body: unknown): string | undefined {
  const caller = callerOf(body);
  return caller && agentClaimOf(caller, sessionId).kind !== 'mismatch' ? caller : undefined;
}

/**
 * 이용 통계(관리 탭 2단계 · src/admin/stats.ts)의 "에이전트" — 호출자 칸이 세션 신원(또는 그 파생 역할)과 맞으면 그 ID · 아니면 이 세션의
 * 첫 신원 · 둘 다 없으면 undefined(11-21 소유자 "호출자 → 세션 신원"). 남의 ID 를 적은 호출(툴이 거절할 것)은 세션 신원으로 센다.
 */
export function usageAgentOf(sessionId: string | undefined, body: unknown): string | undefined {
  return acceptedCallerOf(sessionId, body) ?? sessionAgent(sessionId);
}

/** 에이전트 열람 기록(3단계 ② D · src/auth/agent-reads.ts)의 "누구" — 이 MCP 세션의 첫 신원(없으면 null) + 로그인(모르면 null) */
export interface AgentReader {
  agentId: string | null;
  login: SessionAuth | null;
}
export function agentReaderOf(sessionId: string | undefined): AgentReader {
  return { agentId: sessionAgent(sessionId) ?? null, login: sessionAuthOf(sessionId) ?? null };
}

/** 하나의 해석기. 표면(REST 라우트·MCP 툴)은 이 결과로만 집행한다. */
export function resolvePrincipal(input: PrincipalInput): Principal {
  const login = sessionAuthOf(input.sessionId);
  return {
    agent: agentClaimOf(input.claimedAgent, input.sessionId),
    ...(login ? { login } : {}),
  };
}

/**
 * 셸 쓰기의 머리(2a-2 ③ · docs/DESIGN-auth-2a-2.md 6-2) — 머신 감싸기 넷 · POST /images 가 실은 `Authorization` 을 가른다.
 *  none    = 머리 없음(지금 거의 모두 — 2a-3 전까지 그대로 통과)
 *  script  = 맞는 스크립트 토큰(그 가족이 살아 있다) · device = 맞는 기기 토큰(묶인 주소에서)
 *  invalid = 허브 꼴 토큰인데 끝남 · 모름 · 다른 주소(기기) · 셸에 맞지 않는 갈래(hubat_ · hubrt_ · hubsp_) ⛔ none 과 섞지 않는다(머리 규칙)
 *  other   = 허브 꼴이 아닌 Bearer · Bearer 가 아닌 머리(옛 큐레이터 키 자리 — 3단계 ② B 뒤로는 어느 문도 받지 않는다)
 *  ops     = 허브 PC 직접(루프백 + 프록시 표시 없음 · hub-pc.ts) + 키 폴더의 운영 토큰 — 머리 `x-hub-ops-token`(REST 관문과 같은 꼴) 또는
 *            Bearer(/mcp 와 같은 꼴) · 2a-3(리포트 #2484 Q2 — 11-07 허브 PC 의 이미지 올리기가 머리 없이 왔다) · 허브 PC 밖이면 Bearer 는 other · 머리는 none
 * 2a-2 는 기록만이었다 · **2a-3 = 집행**(src/auth/shell-auth.ts gateShellWrite · 로그인 모드 session + 계정 ≥ 1 이면 script · device · ops 만 —
 * 맞는 큐레이터 키는 3단계 ② B 에서 걷었다) · 읽기 셋 문(read-auth.ts gateRead · 3단계 ②)도 이 판정 + 세션 · 허브 PC 직접.
 */
export type ShellAuth =
  | { kind: 'none' }
  /** clientId = 그 가족의 클라이언트 — 받아 간 주소 밖 경고판 알림의 대상(script-warn.ts · 리포트 #2211 중-8) */
  | { kind: 'script'; tokenId: string; familyId: string; clientId: string; issuedIp: string | null }
  | { kind: 'device'; tokenId: string }
  | { kind: 'invalid'; reason: string }
  | { kind: 'other' }
  | { kind: 'ops' };

export function shellAuthOf(
  req: { socket: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> },
  now = new Date(),
): ShellAuth {
  const raw = req.headers['authorization'];
  if (raw === undefined) return hubPcDirect(req) && opsTokenOk(req.headers[OPS_HEADER]) ? { kind: 'ops' } : { kind: 'none' };
  const token = bearerOf(raw);
  if (token === null) return { kind: 'other' };
  if (hasShape(token, PREFIX.script)) {
    const v = verifyScriptToken(token, clientIpOf(req), now);
    return v.ok
      ? { kind: 'script', tokenId: v.row.id, familyId: v.family.id, clientId: v.family.clientId, issuedIp: v.row.issuedIp }
      : { kind: 'invalid', reason: `script_${v.reason}` };
  }
  if (hasShape(token, PREFIX.device)) {
    const d = verifyDeviceToken(token, clientIpOf(req), now);
    return d.ok ? { kind: 'device', tokenId: d.row.id } : { kind: 'invalid', reason: `device_${d.reason}` };
  }
  if (Object.values(PREFIX).some((p) => hasShape(token, p))) return { kind: 'invalid', reason: 'wrong_kind' };
  if (hubPcDirect(req) && opsTokenOk(token)) return { kind: 'ops' };
  return { kind: 'other' };
}
