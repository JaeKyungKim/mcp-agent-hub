// 2a-1 메모리 저장 — 승인 진행(authorize 가 받은 요청 · 승인 화면이 끝낼 때까지) · 인가 코드(60초 · 한 번)(docs/DESIGN-auth-2a-1.md 3 · 4 · 5 절 · P2).
//
// 왜 메모리: 로그인 없는 요청이 DB 에 쓰지 않는다(P2) · 코드는 60초 한 번이라 재기동을 넘길 까닭이 없다(재기동이면 그 화면에 "처음부터 다시").
// 상한 — 승인 진행 50 · 한 주소 10(넘으면 null → 부른 쪽이 거절) · 코드는 원문 대신 sha256 을 키로(메모리 덤프에도 원문 없음).
// ⛔ 결과(로그인 · 거절)는 부르는 쪽이 auth_events 에 — 여기는 기록하지 않는다.
import { newId, newSecret, secretHash } from './secret';

export const PENDING_MS = 10 * 60 * 1000;
export const CODE_MS = 60 * 1000;
export const MAX_PENDING = 50;
export const MAX_PENDING_PER_IP = 10;

/** authorize 가 넘긴 요청 하나 — 승인 화면(로그인 · 새 브라우저 · 허용)이 이것을 보고 다음을 그린다 */
export interface PendingAuth {
  id: string;
  clientId: string;
  clientName: string | null;
  clientKind: string;
  redirectUri: string;
  codeChallenge: string;
  state?: string;
  /** 요청의 resource(검증한 뒤 · 없으면 undefined) — token 때 다시 대조 */
  resource?: string;
  scopes: string[];
  ip: string;
  ua: string | null;
  createdAt: number;
  /** 이 진행 안에서 6자리를 거친 대시보드 세션 id(승인 화면의 로그인 · 6자리 다시가 적는다 — 11-07 F2 "다시 승인 = 6자리 다시") */
  sixDigitsBy?: string;
}

export interface CodeGrant {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource?: string;
  userId: string;
  deviceId: string | null;
  ip: string;
  expiresAt: number;
}

const pending = new Map<string, PendingAuth>();
const codes = new Map<string, CodeGrant>();

function prune(now: number): void {
  for (const [k, p] of pending) if (now - p.createdAt >= PENDING_MS) pending.delete(k);
  for (const [k, c] of codes) if (now >= c.expiresAt) codes.delete(k);
}

/** 승인 진행 하나 — 상한을 넘으면 null(부른 쪽이 거절) */
export function createPending(p: Omit<PendingAuth, 'id' | 'createdAt'>, now = Date.now()): PendingAuth | null {
  prune(now);
  if (pending.size >= MAX_PENDING) return null;
  let sameIp = 0;
  for (const q of pending.values()) if (q.ip === p.ip) sameIp++;
  if (sameIp >= MAX_PENDING_PER_IP) return null;
  const row: PendingAuth = { ...p, id: newId('az_'), createdAt: now };
  pending.set(row.id, row);
  return row;
}

export function getPending(id: unknown, now = Date.now()): PendingAuth | undefined {
  if (typeof id !== 'string') return undefined;
  const p = pending.get(id);
  if (!p) return undefined;
  if (now - p.createdAt >= PENDING_MS) {
    pending.delete(id);
    return undefined;
  }
  return p;
}

export function dropPending(id: string): void {
  pending.delete(id);
}

/** 이 진행 안에서 그 세션이 6자리를 거쳤다(로그인 · 6자리 다시) — 진행이 끝나면(코드 · 거절 · 10분) 같이 사라진다 */
export function markSixDigits(id: string, sessionId: string): void {
  const p = pending.get(id);
  if (p) p.sixDigitsBy = sessionId;
}

/** 승인 진행을 끝내고 코드 하나 — 돌려보낼 주소(redirect_uri?code=…&state=…)도 함께 · 진행은 지운다(한 번) */
export function issueCode(p: PendingAuth, who: { userId: string; deviceId: string | null }, now = Date.now()): { code: string; redirectTo: string } {
  const code = newSecret();
  codes.set(secretHash(code), {
    clientId: p.clientId,
    redirectUri: p.redirectUri,
    codeChallenge: p.codeChallenge,
    resource: p.resource,
    userId: who.userId,
    deviceId: who.deviceId,
    ip: p.ip,
    expiresAt: now + CODE_MS,
  });
  pending.delete(p.id);
  const u = new URL(p.redirectUri);
  u.searchParams.set('code', code);
  if (p.state !== undefined) u.searchParams.set('state', p.state);
  return { code, redirectTo: u.toString() };
}

/** 거절 · 오류로 돌려보낼 주소(redirect_uri?error=…&state=…) · 진행은 지운다 */
export function denyRedirect(p: PendingAuth, error: 'access_denied' | 'temporarily_unavailable', description: string): string {
  pending.delete(p.id);
  const u = new URL(p.redirectUri);
  u.searchParams.set('error', error);
  u.searchParams.set('error_description', description);
  if (p.state !== undefined) u.searchParams.set('state', p.state);
  return u.toString();
}

/** 코드를 보기만(PKCE 비교용 — SDK token 핸들러가 먼저 묻는다) · 그 클라이언트의 것 · 안 끝난 것만 */
export function peekCode(code: unknown, clientId: string, now = Date.now()): CodeGrant | undefined {
  if (typeof code !== 'string') return undefined;
  const c = codes.get(secretHash(code));
  if (!c || c.clientId !== clientId || now >= c.expiresAt) return undefined;
  return c;
}

/** 코드를 쓴다 — **한 번**(그 클라이언트의 것이면 맞든 틀리든 지운다 · 같은 코드로 다시 오면 없다) */
export function takeCode(code: unknown, clientId: string, now = Date.now()): CodeGrant | undefined {
  if (typeof code !== 'string') return undefined;
  const k = secretHash(code);
  const c = codes.get(k);
  if (!c || c.clientId !== clientId) return undefined;
  codes.delete(k);
  if (now >= c.expiresAt) return undefined;
  return c;
}

/** 시험용 — 비우기 */
export function clearPendingForTest(): void {
  pending.clear();
  codes.clear();
}
