// 세션 → 로그인(2a-2 · docs/DESIGN-auth-2a-2.md 6-1) — initialize 때 /mcp 문(src/auth/mcp-gate.ts)이 본 신원을 툴 · 파일 주소 ·
// 등록 속도 제한 · 알림이 읽는다.
//
// 왜: 세션 칸(sessionMeta)은 src/index.ts 안에만 있고(세션 하나를 찾는 길이 없다) 툴은 `extra.sessionId` 만 받는다(SDK 의
//   `extra.authInfo` 는 아무도 안 채운다). 그래서 session-identity.ts 와 같은 꼴의 작은 맵을 둔다.
// 쓰는 곳 = index.ts 하나(initialize 때 넣고 cleanupSession 에서 지운다). 그 뒤 요청은 문이 매번 다시 해석하고 묶인 신원과 다르면
//   그 세션은 없는 것(404 — 2a-1 15 절 ⑧)이라 세션 동안 바뀌지 않는다 · 회수 · 가족 끝은 세션을 닫는다(closeAuthSessions → cleanupSession).
// ⭐ 읽는 쪽은 신원 해석기(src/auth/principal.ts) 하나다 — 툴이 sessionAuthOf 를 직접 부르지 않는다(test/principal.test.ts 정적 게이트).
// ⛔ 토큰 원문은 없다(가족 · 클라이언트 · 기기 토큰 id 뿐).
import type { DeviceKey } from '../auth/agent-devices';
import type { McpAuth } from '../auth/mcp-gate';

export interface SessionAuth {
  kind: McpAuth['kind'];
  userId?: string;
  familyId?: string;
  clientId?: string;
  deviceTokenId?: string;
  /** 스크립트 토큰 세션(2a-2 ②)의 토큰 id */
  scriptTokenId?: string;
  /** 세션을 연 주소(clientIpOf) */
  ip: string;
  /** 세션을 연 요청이 허브 PC 직접(루프백 + 프록시 표시 없음 — src/auth/hub-pc.ts)이었다 — 등록 속도 제한은 세기만(④ · 설계 9 절) */
  hubPc?: true;
  /** initialize 의 clientInfo.name(자기신고 · 있을 때만) — 에이전트 열람 기록 agent_reads.client 에 싣는다(src/auth/agent-reads.ts noteToolRead ·
   *  3단계 ② D · 11-21). 옛 ⓓ 옮기기 안내도 "이 세션 말고 이 주소의 다른 스크립트"를 가를 때 읽었다(11-20 3단계 ① 에서 걷음) */
  client?: string;
}

/** 문 판정 → 세션 로그인(순수) · hubPc = initialize 요청의 hubPcDirect(req) */
export function sessionAuthFrom(auth: McpAuth, ip: string, hubPc = false, client?: string): SessionAuth {
  const at = { ip, ...(hubPc ? { hubPc: true as const } : {}), ...(client ? { client } : {}) };
  if (auth.kind === 'oauth') return { kind: 'oauth', userId: auth.userId, familyId: auth.familyId, clientId: auth.clientId, ...at };
  if (auth.kind === 'device') return { kind: 'device', userId: auth.userId, deviceTokenId: auth.tokenId, ...at };
  if (auth.kind === 'script')
    return { kind: 'script', userId: auth.userId, familyId: auth.familyId, clientId: auth.clientId, scriptTokenId: auth.tokenId, ...at };
  return { kind: auth.kind, ...at };
}

/** 기기 키(S1 · 등록 속도 제한) — OAuth = 클라이언트(그 머신의 Claude Code) · 스크립트 토큰 = 그 가족의 클라이언트 · 기기 토큰 = 그 토큰 ·
 *  인증 없음 · 운영 = 없음 */
export function deviceKeyOf(a: SessionAuth | undefined): DeviceKey | null {
  if ((a?.kind === 'oauth' || a?.kind === 'script') && a.clientId) return { kind: 'client', ref: a.clientId };
  if (a?.kind === 'device' && a.deviceTokenId) return { kind: 'device', ref: a.deviceTokenId };
  return null;
}

/** 1회용 파일 주소에 적는 로그인(2a-2 ④ · 설계 7 절 — 쓸 때 끝났으면 거절) */
export interface LoginRef {
  familyId: string | null;
  deviceTokenId: string | null;
}

/** OAuth · 스크립트 토큰 = 그 가족 · 기기 토큰 = 그 토큰 · 인증 없음 · 운영 = 둘 다 없음(묶지 않는다 — 지금과 같다) */
export function loginRefOf(a: SessionAuth | undefined): LoginRef {
  const family = (a?.kind === 'oauth' || a?.kind === 'script') && a.familyId ? a.familyId : null;
  const device = a?.kind === 'device' && a.deviceTokenId ? a.deviceTokenId : null;
  return { familyId: family, deviceTokenId: device };
}

const bySid = new Map<string, SessionAuth>();

export function setSessionAuth(sid: string, a: SessionAuth): void {
  bySid.set(sid, a);
}

export function sessionAuthOf(sid: string | undefined): SessionAuth | undefined {
  return sid ? bySid.get(sid) : undefined;
}

/** 세션이 끝나면 지운다 — 같은 sid 는 다시 안 쓰이지만 맵이 자라지 않게 */
export function forgetSessionAuth(sid: string): void {
  bySid.delete(sid);
}
