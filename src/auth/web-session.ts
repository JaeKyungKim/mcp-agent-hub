// 대시보드 웹 세션 — 쿠키 · CSRF · 유휴 1시간 · 절대 24시간 · TOTP 다시(1단계 ④ · docs/DESIGN-hub-auth.md 0-3 · 5 절 · F2 · C2).
//
// 쿠키 = `__Host-hub_session`(Secure · HttpOnly · SameSite=Strict · Path=/ · Domain 없음) — `__Host-` 는 HTTPS 에서만 된다(그래서 LAN + 평문은
// 로그인 대신 HTTPS 안내 · R3). 값 = 32바이트 난수(base64url) · 허브는 **sha256 만** 둔다(hub_sessions.id · 설계 2 절).
// 쿠키는 포트를 가리지 않는다 — 대시보드(5173 · /api 프록시)와 4001 의 /setup 이 같은 호스트 이름이면 같은 쿠키다.
// CSRF = 쿠키 값에서 만든 글자(sha256("csrf:" + 쿠키)) — 저장하지 않는다 · 로그인 · /auth/me 응답으로 대시보드에 주고, 대시보드는 쓰기 요청마다
// `X-CSRF-Token` 머리로 낸다(쿠키는 HttpOnly 라 남의 페이지 스크립트가 못 읽는다 · 남의 출처는 CORS 가 없어 이 머리를 못 붙인다).
// 유휴 = last_used_at 에서 1시간 · last_used_at 은 1분에 한 번만 쓴다(대시보드 폴링마다 쓰지 않게) · 절대 = 만든 때 + 24시간(F2).
// 배경 요청(BACKGROUND_HEADER · 대시보드 스트림 열기)은 last_used_at 을 안 고친다 — 사람이 손대지 않은 탭은 유휴 1시간에 끝난다(11-03 H3).
// 회수 = revoked_at(행은 남긴다) — 다시 정하기 명령(scripts/auth-reset.ts · 다른 프로세스)이 쓰면 다음 요청부터 듣는다(요청마다 DB 를 본다).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { hubSessions, hubUsers } from '../db/schema';
import type { HubUser } from './users';
import { TOUCH_EVERY_MS } from './last-used';

export const SESSION_COOKIE = '__Host-hub_session';
export const IDLE_MS = 60 * 60 * 1000;
export const ABSOLUTE_MS = 24 * 60 * 60 * 1000;
/** TOTP 를 다시 받은 뒤 영향 큰 동작을 할 수 있는 시간(C2) */
export const STEP_UP_MS = 5 * 60 * 1000;

export type HubSession = typeof hubSessions.$inferSelect;

const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
export const sessionIdOf = (token: string): string => sha256hex(token);
/** 기록 · 화면에서 세션을 가르는 짧은 이름(id 앞 12자) */
export const sessionRef = (id: string): string => id.slice(0, 12);

export function csrfFor(token: string): string {
  return createHash('sha256').update(`csrf:${token}`).digest('base64url');
}

export function csrfOk(token: string, presented: unknown): boolean {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  const want = Buffer.from(csrfFor(token));
  const got = Buffer.from(presented);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Cookie 머리 → 이름별 값(같은 이름이 여럿이면 첫 값) */
export function parseCookies(header: string | string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = Array.isArray(header) ? header.join('; ') : header;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    if (k && !(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${ABSOLUTE_MS / 1000}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export interface NewSession {
  token: string;
  id: string;
  csrf: string;
  expiresAt: string;
}

export function createSession(userId: string, ip: string | null, ua: string | null, now = new Date()): NewSession {
  const token = randomBytes(32).toString('base64url');
  const id = sessionIdOf(token);
  const iso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ABSOLUTE_MS).toISOString();
  db.insert(hubSessions)
    .values({ id, userId, createdAt: iso, lastUsedAt: iso, expiresAt, ip, ua: ua ? ua.slice(0, 200) : null })
    .run();
  return { token, id, csrf: csrfFor(token), expiresAt };
}

export interface LiveSession {
  token: string;
  session: HubSession;
  user: HubUser;
}

/** 사람이 한 동작이 아닌 요청(대시보드 배경 폴링 · 변경 이벤트로 다시 받기)이 다는 머리 — 마지막 사용을 고치지 않는다.
 *  11-03 F2 최종 원칙 ②(실제 호출만 센다) · 구멍 H3: 열어 둔 탭의 폴링이 1분마다 마지막 사용을 고쳐 유휴 1시간이 끝나지 않았다
 *  (docs/DESIGN-auth-2a.md 9-2 절). 머리는 세션을 늘리는 쪽이 아니라 **안 늘리는** 쪽이라 클라이언트를 믿어도 된다(빼면 예전과 같다). */
export const BACKGROUND_HEADER = 'x-hub-background';

/** 살아 있는 세션인가 — 회수 · 절대 만료 · 유휴 · 계정 상태(다시 정하기면 끝)까지 본다 · 살아 있으면 마지막 사용을 (1분에 한 번) 적는다
 *  `touch: false` = 판정은 같고 마지막 사용만 안 적는다(배경 요청 — 위 BACKGROUND_HEADER) */
export function liveSession(token: string | undefined, now = new Date(), opts: { touch?: boolean } = {}): LiveSession | null {
  if (!token || token.length < 20 || token.length > 100) return null;
  const id = sessionIdOf(token);
  let row: { s: HubSession; u: HubUser } | undefined;
  try {
    row = db.select({ s: hubSessions, u: hubUsers }).from(hubSessions).innerJoin(hubUsers, eq(hubSessions.userId, hubUsers.id)).where(eq(hubSessions.id, id)).get();
  } catch (e) {
    if (e instanceof Error && /no such table/i.test(e.message)) return null;
    throw e;
  }
  if (!row) return null;
  const { s, u } = row;
  const t = now.getTime();
  if (s.revokedAt || u.state !== 'active') return null;
  if (t >= Date.parse(s.expiresAt)) return null;
  if (t - Date.parse(s.lastUsedAt) >= IDLE_MS) return null;
  if (opts.touch !== false && t - Date.parse(s.lastUsedAt) >= TOUCH_EVERY_MS) {
    const iso = now.toISOString();
    db.update(hubSessions).set({ lastUsedAt: iso }).where(eq(hubSessions.id, id)).run();
    s.lastUsedAt = iso;
  }
  return { token, session: s, user: u };
}

/** 쉬어서 끝나는 때 — 마지막 사용 + 1시간(대시보드 머리줄의 흐르는 남은 시간 · 11-07 F2 · /auth/me 의 idleEndsAt).
 *  판정은 liveSession 그대로(이 값은 화면에 알려 주는 몫 · 마지막 사용은 1분에 한 번만 적어 끝이 최대 1분 일찍 온다). */
export function sessionIdleEndsAt(s: Pick<HubSession, 'lastUsedAt'>): string {
  return new Date(Date.parse(s.lastUsedAt) + IDLE_MS).toISOString();
}

/** 그 세션이 아직 살아 있나 — 마지막 사용을 적지 않는다(열린 대시보드 스트림의 30초 확인 · src/sse/monitor.ts) */
export function sessionStillLive(id: string, now = new Date()): boolean {
  const row = db.select({ s: hubSessions, state: hubUsers.state }).from(hubSessions).innerJoin(hubUsers, eq(hubSessions.userId, hubUsers.id)).where(eq(hubSessions.id, id)).get();
  if (!row || row.s.revokedAt || row.state !== 'active') return false;
  const t = now.getTime();
  return t < Date.parse(row.s.expiresAt) && t - Date.parse(row.s.lastUsedAt) < IDLE_MS;
}

export function revokeSession(id: string, reason: string, now = new Date()): boolean {
  const r = db
    .update(hubSessions)
    .set({ revokedAt: now.toISOString(), revokeReason: reason })
    .where(and(eq(hubSessions.id, id), isNull(hubSessions.revokedAt)))
    .run();
  return r.changes === 1;
}

/** 그 사람의 살아 있는 세션을 모두 끊는다 — 끊은 수 */
export function revokeUserSessions(userId: string, reason: string, now = new Date()): number {
  return db
    .update(hubSessions)
    .set({ revokedAt: now.toISOString(), revokeReason: reason })
    .where(and(eq(hubSessions.userId, userId), isNull(hubSessions.revokedAt)))
    .run().changes;
}

/** 그 사람의 살아 있는 세션(회수 · 만료 · 유휴 빼고) — 대시보드 목록 */
export function activeSessions(userId: string, now = new Date()): HubSession[] {
  const t = now.getTime();
  return db
    .select()
    .from(hubSessions)
    .where(and(eq(hubSessions.userId, userId), isNull(hubSessions.revokedAt)))
    .all()
    .filter((s) => t < Date.parse(s.expiresAt) && t - Date.parse(s.lastUsedAt) < IDLE_MS)
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
}

export function markStepUp(id: string, now = new Date()): void {
  db.update(hubSessions).set({ stepUpAt: now.toISOString() }).where(eq(hubSessions.id, id)).run();
}

export function stepUpFresh(s: HubSession, now = new Date()): boolean {
  return !!s.stepUpAt && now.getTime() - Date.parse(s.stepUpAt) < STEP_UP_MS;
}
