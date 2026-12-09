// 2a-1 기기 저장소 — 승인된 브라우저(hub_devices) · 짝지은 머신의 기기 토큰(device_tokens)(drizzle/0039 · docs/DESIGN-auth-2a-1.md 3 · 6 · 7 절).
//
// 승인된 브라우저 = 쿠키 `__Host-hub_device`(1년) — 새 브라우저는 번호 맞추기(다른 승인된 기기에서 허용 + TOTP)로,
//   승인된 기기가 0 이면 허브 PC 키 폴더의 일회용 코드로(P3) 여기에 든다. 대시보드 쪽 승인(번호 · 짝짓기)은 세션 + 승인된 기기 + TOTP 다시.
// 기기 토큰 = 화면 없는 머신의 설정 머리 `Authorization: Bearer hubdev_…`(K8) — OAuth 가족 대신 · 회전 · 재사용 감지가 없는 예외라
//   묶인 IP · 30일 · 회수 · 마지막 사용으로 메운다(2-7). 연장 = expires_at 만(토큰 그대로 — 클라이언트 무변화 · K8 "되살리면 곧바로").
// ⛔ 쿠키 · 토큰 원문은 표 · 로그에 없다(sha256 만 · 로그는 hashRef 8자).
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { deviceTokens, hubDevices } from '../../db/schema';
import { normalizeIp } from '../../util/client-ip';
import { hasShape, newId, newSecret, PREFIX, secretHash } from './secret';
import { TOUCH_EVERY_MS } from '../last-used';

export type HubDevice = typeof hubDevices.$inferSelect;
export type DeviceToken = typeof deviceTokens.$inferSelect;

export const DEVICE_COOKIE = '__Host-hub_device';
export const DEVICE_COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;
export const DEVICE_TOKEN_MS = 30 * 24 * 60 * 60 * 1000;
/** 끝나기 이만큼 전부터 대시보드가 알린다(2-7 · 7일 전) */
export const DEVICE_TOKEN_WARN_MS = 7 * 24 * 60 * 60 * 1000;

const isNoTable = (e: unknown) => e instanceof Error && /no such table/i.test(e.message);
const sameIp = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && normalizeIp(a) === normalizeIp(b);

// ── 승인된 브라우저 ─────────────────────────────────────────────

/** 기기 쿠키 — SameSite=Lax: Claude Code 가 연 브라우저의 첫 화면(바깥에서 온 최상위 이동)에도 실리게.
 *  쿠키만으로는 아무 권한도 없다(승인 · 허용은 세션 + TOTP) — 그래서 Strict 가 아니어도 된다. */
export function deviceCookie(token: string): string {
  return `${DEVICE_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${DEVICE_COOKIE_MAX_AGE_S}`;
}

export interface NewDevice {
  userId: string;
  via: 'number' | 'code';
  bySessionRef?: string | null;
  ip?: string | null;
  ua?: string | null;
}

/** 브라우저 하나를 승인된 기기로 — 쿠키 원문을 한 번 돌려준다(부른 쪽이 Set-Cookie) */
export function approveDevice(n: NewDevice, now = new Date()): { token: string; device: HubDevice } {
  const token = newSecret();
  const iso = now.toISOString();
  const device: HubDevice = {
    id: secretHash(token),
    userId: n.userId,
    label: n.ua ? n.ua.slice(0, 200) : null,
    approvedAt: iso,
    approvedVia: n.via,
    approvedBySession: n.bySessionRef ?? null,
    ip: n.ip ?? null,
    lastSeenAt: iso,
    revokedAt: null,
    revokeReason: null,
  };
  db.insert(hubDevices).values(device).run();
  return { token, device };
}

/** 그 쿠키가 그 사람의 승인된 기기인가 — 살아 있으면 마지막 봄을 (분에 한 번) 적는다 */
export function liveDevice(token: unknown, userId: string, now = new Date()): HubDevice | null {
  if (typeof token !== 'string' || token.length !== 43) return null;
  let d: HubDevice | undefined;
  try {
    d = db.select().from(hubDevices).where(eq(hubDevices.id, secretHash(token))).get();
  } catch (e) {
    if (isNoTable(e)) return null;
    throw e;
  }
  if (!d || d.revokedAt || d.userId !== userId) return null;
  if (!d.lastSeenAt || now.getTime() - Date.parse(d.lastSeenAt) >= TOUCH_EVERY_MS) {
    const iso = now.toISOString();
    db.update(hubDevices).set({ lastSeenAt: iso }).where(eq(hubDevices.id, d.id)).run();
    d.lastSeenAt = iso;
  }
  return d;
}

/** 그 사람의 승인된 기기 수 — 0 이면 첫 기기는 허브 PC 키 폴더의 일회용 코드로(P3) */
export function approvedDeviceCount(userId: string): number {
  try {
    return Number(
      db.select({ n: sql<number>`count(*)` }).from(hubDevices).where(and(eq(hubDevices.userId, userId), isNull(hubDevices.revokedAt))).get()?.n ?? 0,
    );
  } catch (e) {
    if (isNoTable(e)) return 0;
    throw e;
  }
}

/** 그 사람의 승인된 브라우저(회수 빼고 · 마지막 봄 늦은 순) — 대시보드 목록(⑤) */
export function devicesOf(userId: string): HubDevice[] {
  return db
    .select()
    .from(hubDevices)
    .where(and(eq(hubDevices.userId, userId), isNull(hubDevices.revokedAt)))
    .all()
    .sort((a, b) => (b.lastSeenAt ?? b.approvedAt).localeCompare(a.lastSeenAt ?? a.approvedAt));
}

export function revokeDevice(id: string, reason: string, now = new Date()): boolean {
  const r = db
    .update(hubDevices)
    .set({ revokedAt: now.toISOString(), revokeReason: reason })
    .where(and(eq(hubDevices.id, id), isNull(hubDevices.revokedAt)))
    .run();
  return r.changes === 1;
}

// ── 기기 토큰(짝지은 머신) ──────────────────────────────────────

export interface NewDeviceToken {
  userId: string;
  name: string;
  ownerLabel?: string | null;
  boundIp: string;
  bySessionRef?: string | null;
}

/** 짝짓기 허용 = 기기 토큰 하나(30일 · 요청한 주소에 묶음) — 원문을 한 번 돌려준다(짝짓기 전달 한 번 · P2) */
export function createDeviceToken(n: NewDeviceToken, now = new Date()): { token: string; row: DeviceToken } {
  const token = newSecret(PREFIX.device);
  const iso = now.toISOString();
  const row: DeviceToken = {
    id: newId('dvt_', 6),
    hash: secretHash(token),
    userId: n.userId,
    name: n.name.slice(0, 100),
    ownerLabel: n.ownerLabel ? n.ownerLabel.slice(0, 100) : null,
    boundIp: normalizeIp(n.boundIp),
    createdAt: iso,
    expiresAt: new Date(now.getTime() + DEVICE_TOKEN_MS).toISOString(),
    extendedAt: null,
    lastUsedAt: null,
    lastIp: null,
    approvedBySession: n.bySessionRef ?? null,
    revokedAt: null,
    revokeReason: null,
  };
  db.insert(deviceTokens).values(row).run();
  return { token, row };
}

export type DeviceTokenCheck =
  | { ok: true; row: DeviceToken }
  | { ok: false; reason: 'unknown' | 'revoked' | 'expired' | 'other_ip'; row?: DeviceToken };

/** 기기 토큰 검증 — 끝 · 회수 · **묶인 IP**(다른 주소면 other_ip — 부른 쪽이 401 + 경고) · 통과면 마지막 사용을 (분에 한 번) 적는다 */
export function verifyDeviceToken(token: unknown, ip: string, now = new Date()): DeviceTokenCheck {
  if (!hasShape(token, PREFIX.device)) return { ok: false, reason: 'unknown' };
  let row: DeviceToken | undefined;
  try {
    row = db.select().from(deviceTokens).where(eq(deviceTokens.hash, secretHash(token))).get();
  } catch (e) {
    if (isNoTable(e)) return { ok: false, reason: 'unknown' };
    throw e;
  }
  if (!row) return { ok: false, reason: 'unknown' };
  if (row.revokedAt) return { ok: false, reason: 'revoked', row };
  if (now.getTime() >= Date.parse(row.expiresAt)) return { ok: false, reason: 'expired', row };
  if (!sameIp(row.boundIp, ip)) return { ok: false, reason: 'other_ip', row };
  const iso = now.toISOString();
  const before = new Date(now.getTime() - TOUCH_EVERY_MS).toISOString();
  db.update(deviceTokens)
    .set({ lastUsedAt: iso, lastIp: normalizeIp(ip) })
    .where(and(eq(deviceTokens.id, row.id), or(isNull(deviceTokens.lastUsedAt), lt(deviceTokens.lastUsedAt, before))))
    .run();
  return { ok: true, row };
}

/** 끝났나(회수 · 만료) — verifyDeviceToken 과 같은 끝 판정(묶인 주소는 안 본다) · 1회용 파일 주소의 로그인 검사(2a-2 ④ · src/files/store.ts) */
export function deviceTokenEnded(t: Pick<DeviceToken, 'revokedAt' | 'expiresAt'>, now = new Date()): boolean {
  return !!t.revokedAt || now.getTime() >= Date.parse(t.expiresAt);
}

/** 연장 = 지금 + 30일(토큰 그대로) — 회수된 것은 안 된다 */
export function extendDeviceToken(id: string, now = new Date()): DeviceToken | null {
  const iso = now.toISOString();
  const r = db
    .update(deviceTokens)
    .set({ expiresAt: new Date(now.getTime() + DEVICE_TOKEN_MS).toISOString(), extendedAt: iso })
    .where(and(eq(deviceTokens.id, id), isNull(deviceTokens.revokedAt)))
    .run();
  if (r.changes !== 1) return null;
  return db.select().from(deviceTokens).where(eq(deviceTokens.id, id)).get() ?? null;
}

export function revokeDeviceToken(id: string, reason: string, now = new Date()): boolean {
  const r = db
    .update(deviceTokens)
    .set({ revokedAt: now.toISOString(), revokeReason: reason })
    .where(and(eq(deviceTokens.id, id), isNull(deviceTokens.revokedAt)))
    .run();
  return r.changes === 1;
}

/** 그 사람의 기기 토큰(회수 빼고 · 끝난 것도 — 연장하면 곧바로 되살아난다 · K8) — 대시보드 목록(⑤ · 만든 늦은 순) */
export function deviceTokensOf(userId: string): DeviceToken[] {
  return db
    .select()
    .from(deviceTokens)
    .where(and(eq(deviceTokens.userId, userId), isNull(deviceTokens.revokedAt)))
    .all()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 끝이 7일 안으로 다가왔나(대시보드 띠 · 배지) — 이미 끝났거나 회수면 false */
export function deviceTokenEndingSoon(row: Pick<DeviceToken, 'expiresAt' | 'revokedAt'>, now = new Date()): boolean {
  if (row.revokedAt) return false;
  const left = Date.parse(row.expiresAt) - now.getTime();
  return left > 0 && left <= DEVICE_TOKEN_WARN_MS;
}
