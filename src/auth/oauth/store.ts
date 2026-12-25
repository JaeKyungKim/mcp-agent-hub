// 2a-1 OAuth 저장소 — 클라이언트(DCR) · 로그인 가족 · access/refresh 토큰 · 인증 갈래별 세션 수(drizzle/0039 · docs/DESIGN-auth-2a-1.md 3 · 4 절)
// + 2a-2 셸 쓰기 머리 갈래별 수(drizzle/0040 · docs/DESIGN-auth-2a-2.md 6-2).
// + 3단계 ① 읽기 셋 머리 갈래별 수(drizzle/0045 · 모으는 쪽 = src/auth/read-auth.ts · 계획 리포트 #2584).
//
// 경로 · 문(SDK 라우터 · provider · /mcp 고르는 문)은 다음 커밋들 — 여기는 표를 읽고 쓰는 함수와 끝 계산뿐이다.
// 규칙(F2 · 11-07 다시 정함 — 리포트 hub-auth-f2-session-lifetime #2208 00 절 · docs/DESIGN-auth-2a.md 9-3):
//   · 가족 = 로그인 하나(사람 · 클라이언트 · 승인한 브라우저)
//   · 끝 = min(쉬는 시계 출발점 + 24시간, 상한 absolute_at) — 출발점 = 로그인 · 마지막 실제 툴 호출(last_call_at · tools/call 만) ·
//     마지막 [연장](extended_at · 대시보드 · 사람) 중 늦은 것 · 상한 = 로그인 + 13일 뒤 첫 04:00(허브 현지 시각 · 14일째 새벽)
//   · 옛 로그인(11-07 배포 전)은 absolute_at = 로그인 + 24시간이라 같은 계산으로 그 시각에 끝난다(옮겨 가기 · 백필 0)
//   · access = min(발급 + 1시간, 가족 끝) · refresh 줄의 끝 = 상한(쉬는 끝은 쓰는 동안 밀린다 — 살아 있나는 familyLive) · 쓸 때마다 회전
//   · 쓰인 refresh 가 다시 오면 = 재사용 → 가족 끝(reuse) — 유예(같은 refresh 가 10초 안에 다시 = 같은 새 쌍 · P5)는
//     provider 의 메모리 캐시가 이 함수보다 먼저 본다(여기는 유예를 모른다 — 원문을 디스크에 두지 않는다).
//   · 끝 계산은 familyEndsAt() 하나 — 갱신 거절 · access 확인 · 스크립트 토큰 · 파일 주소 · 경고판 · 스트림 수명이 모두 이것을 따른다.
//     스케줄러는 없다(판정은 요청 때 · 이미 도는 쓸기가 새 끝을 본다).
// ⛔ 토큰 원문은 표 · 로그에 없다(sha256 만 · 로그는 hashRef 8자) · 클라이언트 표는 지우지 않는다(트리거 · I14).
import { and, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { mcpAuthDaily, oauthClients, oauthFamilies, oauthTokens, readAuthDaily, shellAuthDaily } from '../../db/schema';
import { hasShape, newId, newSecret, PREFIX, secretHash } from './secret';
import { TOUCH_EVERY_MS } from '../last-used';
import { localDate } from '../../util/local-time';

export type OAuthClient = typeof oauthClients.$inferSelect;
export type OAuthFamily = typeof oauthFamilies.$inferSelect;
export type ClientKind = 'app' | 'cli' | 'other';

export const ACCESS_MS = 60 * 60 * 1000;
/** 쉬면 끝 — 실제 툴 호출(또는 [연장])이 이만큼 없으면(밤은 넘기고 하루를 통째로 쉬면 끝 · 11-07) */
export const FAMILY_IDLE_MS = 24 * 60 * 60 * 1000;
/** 상한 = 로그인 + 이만큼 날 뒤 처음 오는 FAMILY_CAP_HOUR 시(허브 현지 시각) — 그때는 비밀번호 + 6자리로 다시(11-07) */
export const FAMILY_CAP_DAYS = 13;
export const FAMILY_CAP_HOUR = 4;
/** 마지막 툴 호출(last_call_at)도 마지막 사용과 같이 1분에 한 번(src/auth/last-used.ts) */
const NOTE_CALL_EVERY_MS = TOUCH_EVERY_MS;
/** 칸이 망가진 가족의 끝 — 이미 끝난 쪽으로(닫힌 쪽 · 우리 코드만 쓰는 칸이라 생길 일은 없다) */
const BROKEN_END = new Date(0).toISOString();

const isNoTable = (e: unknown) => e instanceof Error && /no such table/i.test(e.message);

// ── 클라이언트(DCR) ─────────────────────────────────────────────

/** redirect_uri 하나의 꼴 — 앱 프로토콜(claude://) 이면 app · 루프백 http 면 cli · 그 밖은 받지 않는다(null — 피싱 콜백 막기 · P6) */
export function redirectKind(uri: unknown): 'app' | 'cli' | null {
  if (typeof uri !== 'string' || uri.length > 500) return null;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return null;
  }
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === 'claude:') return 'app';
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')) return 'cli';
  return null;
}

/** 등록할 redirect_uri 들의 종류 — 하나라도 못 받는 꼴이면 null · 모두 같으면 그 종류 · 섞이면 other */
export function clientKindOf(uris: unknown): ClientKind | null {
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) return null;
  const kinds = new Set<string>();
  for (const u of uris) {
    const k = redirectKind(u);
    if (!k) return null;
    kinds.add(k);
  }
  return kinds.size === 1 ? ([...kinds][0] as ClientKind) : 'other';
}

export interface NewClient {
  clientId: string;
  clientName?: string | null;
  redirectUris: string[];
  ip?: string | null;
}

/** 클라이언트 한 줄 — redirect_uri 꼴이 안 맞으면 null(쓰지 않는다) */
export function saveClient(c: NewClient, now = new Date()): OAuthClient | null {
  const kind = clientKindOf(c.redirectUris);
  if (!kind || !c.clientId) return null;
  const row = {
    clientId: c.clientId,
    clientName: c.clientName ? c.clientName.slice(0, 200) : null,
    redirectUris: JSON.stringify(c.redirectUris),
    kind,
    createdAt: now.toISOString(),
    createdIp: c.ip ?? null,
    lastUsedAt: null,
  };
  db.insert(oauthClients).values(row).run();
  return row;
}

export function getClient(clientId: string): OAuthClient | undefined {
  try {
    return db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId)).get();
  } catch (e) {
    if (isNoTable(e)) return undefined;
    throw e;
  }
}

export function clientRedirectUris(c: OAuthClient): string[] {
  try {
    const v = JSON.parse(c.redirectUris);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

// ── 가족 · 끝 계산 ──────────────────────────────────────────────

/**
 * 로그인 때 정하는 상한(absolute_at) — 로그인 + 13일 뒤 처음 오는 04:00(허브 현지 시각 · 그 순간이 04:00 이면 그때).
 * 날짜는 달력으로 센다(현지 시각 기준 — 로그 줄 · 대시보드와 같은 시계 · src/util/local-time.ts localDate 결).
 */
export function familyAbsoluteAt(startedAt: Date): string {
  const s = startedAt;
  const base = new Date(s.getFullYear(), s.getMonth(), s.getDate() + FAMILY_CAP_DAYS, s.getHours(), s.getMinutes(), s.getSeconds(), s.getMilliseconds());
  let cap = new Date(base.getFullYear(), base.getMonth(), base.getDate(), FAMILY_CAP_HOUR, 0, 0, 0);
  if (cap.getTime() < base.getTime()) cap = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, FAMILY_CAP_HOUR, 0, 0, 0);
  return cap.toISOString();
}

/** 끝 계산이 읽는 칸 — 가족 행 일부만 읽는 자리(경고판 쓸기 · 파일 주소)도 이 칸들은 같이 읽는다(타입이 지킨다) */
export type FamilyClock = Pick<OAuthFamily, 'startedAt' | 'absoluteAt' | 'lastCallAt' | 'extendedAt' | 'endedAt'>;

/** 쉬는 시계의 출발점(ms) — 로그인 · 마지막 실제 툴 호출 · 마지막 [연장] 중 가장 늦은 것 */
export function familyIdleFrom(f: Pick<OAuthFamily, 'startedAt' | 'lastCallAt' | 'extendedAt'>): number {
  return Math.max(Date.parse(f.startedAt), f.lastCallAt ? Date.parse(f.lastCallAt) : -Infinity, f.extendedAt ? Date.parse(f.extendedAt) : -Infinity);
}

/**
 * 가족이 끝나는 때 — **끝 계산은 여기 하나**(F2 "바꿀 수 있게" · 11-07 다시 정함).
 * 끝 = min(쉬는 시계 출발점 + 24시간, 상한 absolute_at) · 이미 끝났으면(ended_at · 회수 · 재사용 · 다시 정하기) 그것과도 min.
 * 옛 로그인은 absolute_at = 로그인 + 24시간이라 출발점이 어디든 그 시각에 끝난다(옮겨 가기).
 */
export function familyEndsAt(f: FamilyClock): string {
  let end = Math.min(familyIdleFrom(f) + FAMILY_IDLE_MS, Date.parse(f.absoluteAt));
  if (f.endedAt) end = Math.min(end, Date.parse(f.endedAt));
  return Number.isFinite(end) ? new Date(end).toISOString() : BROKEN_END;
}

/** 끝이 상한인가(쉬어서가 아니라 14일째 새벽에 끝난다 — [연장]으로 못 늘린다 · 그 기기에서 다시 로그인) */
export function familyAtCap(f: FamilyClock): boolean {
  return Date.parse(familyEndsAt(f)) >= Date.parse(f.absoluteAt);
}

export function familyLive(f: FamilyClock, now = new Date()): boolean {
  return !f.endedAt && now.getTime() < Date.parse(familyEndsAt(f));
}

export function getFamily(id: string): OAuthFamily | undefined {
  return db.select().from(oauthFamilies).where(eq(oauthFamilies.id, id)).get();
}

/** 그 사람의 살아 있는 로그인(가족) + 클라이언트 이름 · 종류 — 대시보드 MCP 로그인 목록(⑤ · 시작 늦은 순) */
export function liveFamiliesOf(userId: string, now = new Date()): Array<OAuthFamily & { clientName: string | null; clientKind: string }> {
  return db
    .select({ f: oauthFamilies, name: oauthClients.clientName, kind: oauthClients.kind })
    .from(oauthFamilies)
    .innerJoin(oauthClients, eq(oauthFamilies.clientId, oauthClients.clientId))
    .where(and(eq(oauthFamilies.userId, userId), isNull(oauthFamilies.endedAt)))
    .all()
    .filter((r) => familyLive(r.f, now))
    .map((r) => ({ ...r.f, clientName: r.name, clientKind: r.kind }))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** 그 클라이언트로 로그인한 적이 있나(끝난 가족 포함) — 승인 화면이 "처음 보는 등록"을 크게 알린다(5 절 ③) */
export function clientSeen(clientId: string): boolean {
  return db.select({ id: oauthFamilies.id }).from(oauthFamilies).where(eq(oauthFamilies.clientId, clientId)).limit(1).get() !== undefined;
}

export interface TokenPair {
  access: string;
  refresh: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * 한 쌍 발급(트랜잭션 안에서) — access = min(지금 + 1시간, 가족 끝) · refresh 줄의 끝 = 상한(absolute_at).
 * refresh 에 지금의 가족 끝(쉬는 끝)을 박지 않는 까닭: 쉬는 끝은 툴 호출 · [연장]마다 뒤로 밀린다 — 박아 두면 일하는 중인 머신의
 * refresh 가 옛 쉬는 끝에 먼저 끝나 다시 로그인하게 된다. 쉬어서 끝났나는 쓸 때 familyLive 가 본다(rotateRefresh 첫 판정).
 */
function issuePair(tx: Tx, f: OAuthFamily, now: Date): TokenPair {
  const iso = now.toISOString();
  const endsAt = familyEndsAt(f);
  const accessExpiresAt = new Date(Math.min(now.getTime() + ACCESS_MS, Date.parse(endsAt))).toISOString();
  const access = newSecret(PREFIX.access);
  const refresh = newSecret(PREFIX.refresh);
  tx.insert(oauthTokens)
    .values([
      { hash: secretHash(access), familyId: f.id, kind: 'access', issuedAt: iso, expiresAt: accessExpiresAt },
      { hash: secretHash(refresh), familyId: f.id, kind: 'refresh', issuedAt: iso, expiresAt: f.absoluteAt },
    ])
    .run();
  tx.update(oauthClients).set({ lastUsedAt: iso }).where(eq(oauthClients.clientId, f.clientId)).run();
  return { access, refresh, accessExpiresAt, refreshExpiresAt: f.absoluteAt };
}

export interface NewFamily {
  userId: string;
  clientId: string;
  deviceId?: string | null;
  ip?: string | null;
}

/** 로그인(코드 교환) = 새 가족 + 첫 쌍 — 한 immediate 트랜잭션 */
export function startFamily(n: NewFamily, now = new Date()): { family: OAuthFamily; pair: TokenPair } {
  return db.transaction(
    (tx) => {
      const iso = now.toISOString();
      const family: OAuthFamily = {
        id: newId('fam_'),
        userId: n.userId,
        clientId: n.clientId,
        approvedByDevice: n.deviceId ?? null,
        startedAt: iso,
        absoluteAt: familyAbsoluteAt(now),
        lastRefreshAt: null,
        lastCallAt: null,
        extendedAt: null,
        startIp: n.ip ?? null,
        lastIp: n.ip ?? null,
        endedAt: null,
        endReason: null,
      };
      tx.insert(oauthFamilies).values(family).run();
      return { family, pair: issuePair(tx, family, now) };
    },
    { behavior: 'immediate' },
  );
}

/** 가족 끝(회수 · 재사용 · 로그아웃 …) — 이미 끝났으면 false(그대로 둔다) */
export function endFamily(id: string, reason: string, now = new Date()): boolean {
  const r = db
    .update(oauthFamilies)
    .set({ endedAt: now.toISOString(), endReason: reason })
    .where(and(eq(oauthFamilies.id, id), isNull(oauthFamilies.endedAt)))
    .run();
  return r.changes === 1;
}

/**
 * 실제 툴 호출(원칙 ② · tools/call 만) — 분에 한 번만 쓴다 · 쉬는 시계를 민다(그래서 끝이 최대 1분 일찍 온다 — 안전한 쪽).
 * 부르는 쪽(/mcp 문)이 방금 그 가족이 살아 있음을 확인했다 · 끝난(ended_at) 가족엔 쓰지 않는다.
 */
export function noteFamilyCall(id: string, now = new Date()): boolean {
  const iso = now.toISOString();
  const before = new Date(now.getTime() - NOTE_CALL_EVERY_MS).toISOString();
  const r = db
    .update(oauthFamilies)
    .set({ lastCallAt: iso })
    .where(and(eq(oauthFamilies.id, id), isNull(oauthFamilies.endedAt), or(isNull(oauthFamilies.lastCallAt), lt(oauthFamilies.lastCallAt, before))))
    .run();
  return r.changes === 1;
}

export type ExtendResult =
  | { ok: true; family: OAuthFamily; endsAt: string; atCap: boolean }
  | { ok: false; reason: 'not_found' | 'ended' | 'at_cap'; family?: OAuthFamily };

/**
 * [연장](대시보드 접속 기기 탭 · 사람 · 세션 + step_up — 11-07 F2) — 쉬는 시계를 지금으로 · **상한은 못 넘는다**.
 * 한 immediate 트랜잭션(읽기 → 판정 → 쓰기): 없음 = not_found · 이미 끝남 = ended · 끝이 이미 상한 = at_cap(쓰지 않는다 — 옛 로그인도 여기).
 * 기록(auth_events)은 부르는 쪽(REST)이 — 누가 눌렀나를 거기서 안다.
 */
export function extendFamily(id: string, now = new Date()): ExtendResult {
  return db.transaction(
    (tx) => {
      const f = tx.select().from(oauthFamilies).where(eq(oauthFamilies.id, id)).get();
      if (!f) return { ok: false as const, reason: 'not_found' as const };
      if (!familyLive(f, now)) return { ok: false as const, reason: 'ended' as const, family: f };
      if (familyAtCap(f)) return { ok: false as const, reason: 'at_cap' as const, family: f };
      const iso = now.toISOString();
      tx.update(oauthFamilies).set({ extendedAt: iso }).where(and(eq(oauthFamilies.id, id), isNull(oauthFamilies.endedAt))).run();
      const family = { ...f, extendedAt: iso };
      return { ok: true as const, family, endsAt: familyEndsAt(family), atCap: familyAtCap(family) };
    },
    { behavior: 'immediate' },
  );
}

// ── 토큰 ───────────────────────────────────────────────────────

export type AccessCheck =
  | { ok: true; family: OAuthFamily; expiresAt: string }
  | { ok: false; reason: 'unknown' | 'expired' | 'family_ended' };

/** access 검증 — 요청마다 색인 한 번 · 캐시 없음(회수가 다음 요청에 듣는다 · I8) */
export function verifyAccess(token: unknown, now = new Date()): AccessCheck {
  if (!hasShape(token, PREFIX.access)) return { ok: false, reason: 'unknown' };
  const row = db
    .select({ t: oauthTokens, f: oauthFamilies })
    .from(oauthTokens)
    .innerJoin(oauthFamilies, eq(oauthTokens.familyId, oauthFamilies.id))
    .where(and(eq(oauthTokens.hash, secretHash(token)), eq(oauthTokens.kind, 'access')))
    .get();
  if (!row) return { ok: false, reason: 'unknown' };
  if (!familyLive(row.f, now)) return { ok: false, reason: 'family_ended' };
  if (now.getTime() >= Date.parse(row.t.expiresAt)) return { ok: false, reason: 'expired' };
  return { ok: true, family: row.f, expiresAt: row.t.expiresAt };
}

/** 토큰 원문(access · refresh) → 그 가족 — 회수(/revoke)용 · 꼴이 아니거나 모르면 undefined */
export function familyOfToken(token: unknown): OAuthFamily | undefined {
  if (!hasShape(token, PREFIX.access) && !hasShape(token, PREFIX.refresh)) return undefined;
  return db
    .select({ f: oauthFamilies })
    .from(oauthTokens)
    .innerJoin(oauthFamilies, eq(oauthTokens.familyId, oauthFamilies.id))
    .where(eq(oauthTokens.hash, secretHash(token)))
    .get()?.f;
}

export type RefreshResult =
  | { kind: 'ok'; family: OAuthFamily; pair: TokenPair }
  | { kind: 'reused'; family: OAuthFamily }
  | { kind: 'ended'; family: OAuthFamily }
  | { kind: 'invalid' };

/**
 * refresh 회전 — 한 immediate 트랜잭션: 찾기 → 그 클라이언트의 것인가 → 가족이 살아 있나 → 이미 쓰였나(재사용 = 가족 끝) → 쓰임 표시 + 새 쌍.
 * 유예(10초 안 같은 refresh)는 provider 가 먼저 본다 — 여기 온 쓰인 refresh 는 재사용이다.
 */
export function rotateRefresh(token: unknown, clientId: string, ip: string | null, now = new Date()): RefreshResult {
  if (!hasShape(token, PREFIX.refresh)) return { kind: 'invalid' };
  const hash = secretHash(token);
  return db.transaction(
    (tx) => {
      const row = tx
        .select({ t: oauthTokens, f: oauthFamilies })
        .from(oauthTokens)
        .innerJoin(oauthFamilies, eq(oauthTokens.familyId, oauthFamilies.id))
        .where(and(eq(oauthTokens.hash, hash), eq(oauthTokens.kind, 'refresh')))
        .get();
      if (!row || row.f.clientId !== clientId) return { kind: 'invalid' as const };
      const iso = now.toISOString();
      if (!familyLive(row.f, now)) return { kind: 'ended' as const, family: row.f };
      if (row.t.usedAt) {
        tx.update(oauthFamilies)
          .set({ endedAt: iso, endReason: 'reuse' })
          .where(and(eq(oauthFamilies.id, row.f.id), isNull(oauthFamilies.endedAt)))
          .run();
        return { kind: 'reused' as const, family: { ...row.f, endedAt: iso, endReason: 'reuse' } };
      }
      if (now.getTime() >= Date.parse(row.t.expiresAt)) return { kind: 'ended' as const, family: row.f };
      tx.update(oauthTokens).set({ usedAt: iso }).where(and(eq(oauthTokens.hash, hash), isNull(oauthTokens.usedAt))).run();
      tx.update(oauthFamilies).set({ lastRefreshAt: iso, lastIp: ip ?? row.f.lastIp }).where(eq(oauthFamilies.id, row.f.id)).run();
      const family = { ...row.f, lastRefreshAt: iso, lastIp: ip ?? row.f.lastIp };
      return { kind: 'ok' as const, family, pair: issuePair(tx, family, now) };
    },
    { behavior: 'immediate' },
  );
}

// ── 인증 갈래별 세션 수(mcp_auth_daily) ─────────────────────────

export type AuthKind = 'none' | 'oauth' | 'device' | 'ops' | 'script';

/** 세션 시작 하나를 센다(upsert) — 2a-3 끝 기준 "인증 없는 세션 사흘 0" */
export function countAuthSession(k: { kind: AuthKind; ip: string; client?: string | null }, now = new Date()): void {
  db.insert(mcpAuthDaily)
    .values({ day: localDate(now), kind: k.kind, ip: k.ip, client: (k.client ?? '').slice(0, 120), sessions: 1 })
    .onConflictDoUpdate({
      target: [mcpAuthDaily.day, mcpAuthDaily.kind, mcpAuthDaily.ip, mcpAuthDaily.client],
      set: { sessions: sql`${mcpAuthDaily.sessions} + 1` },
    })
    .run();
}

export function authDaily(sinceDay: string): Array<typeof mcpAuthDaily.$inferSelect> {
  return db.select().from(mcpAuthDaily).where(gte(mcpAuthDaily.day, sinceDay)).all();
}

// ── 셸 쓰기 머리 갈래별 수(shell_auth_daily · 2a-2 · docs/DESIGN-auth-2a-2.md 6-2) ──

/** 셸 쓰기 경로 — 머신 감싸기 넷(`GET …/wait` · `POST …/claims` · `POST …/claims/:id/extend` · `DELETE …/claims/:id`) + `POST /images` */
export type ShellRoute = 'wait' | 'claims' | 'extend' | 'release' | 'images';
/** 머리 갈래 — none(머리 없음) · script · device · invalid(허브 꼴 토큰인데 끝남 · 모름 · 다른 갈래) · other(허브 꼴이 아닌 Bearer) */
/** ops = 허브 PC 직접 + 운영 토큰(2a-3 · principal.ts shellAuthOf) */
export type ShellAuthKind = 'none' | 'script' | 'device' | 'invalid' | 'other' | 'ops';

/** 셸 쓰기 하나를 센다(upsert) — 2a-2 는 기록만(응답 그대로 · Q4) · 2a-3 의 "토큰 없는 셸 쓰기 사흘 0" */
export function countShellAuth(k: { route: ShellRoute; kind: ShellAuthKind; ip: string }, now = new Date()): void {
  db.insert(shellAuthDaily)
    .values({ day: localDate(now), route: k.route, kind: k.kind, ip: k.ip, requests: 1 })
    .onConflictDoUpdate({
      target: [shellAuthDaily.day, shellAuthDaily.route, shellAuthDaily.kind, shellAuthDaily.ip],
      set: { requests: sql`${shellAuthDaily.requests} + 1` },
    })
    .run();
}

export function shellDaily(sinceDay: string): Array<typeof shellAuthDaily.$inferSelect> {
  return db.select().from(shellAuthDaily).where(gte(shellAuthDaily.day, sinceDay)).all();
}

// ── 읽기 셋 머리 갈래별 수(read_auth_daily · 3단계 ① · drizzle/0045) ──

/** 검사 없이 열린 비공개 읽기 셋 — `GET /agents/:id/inbox` · `GET /machines` · `GET /machines/:name`(test/access-unchecked.test.ts 목록) +
 *  칸반 카드에 붙은 이미지(12-25 — 태어날 때부터 토큰 필수 · 그 카드의 것만) */
export type ReadRoute = 'inbox' | 'machines' | 'machine' | 'card_image';
/** 머리 갈래 — 셸 쓰기 갈래(ShellAuthKind) + hub_pc(허브 PC 직접 · 머리 없음 = 운영 예외) · session(대시보드 쿠키) */
export type ReadAuthKind = ShellAuthKind | 'hub_pc' | 'session';
export interface ReadAuthCount {
  day: string;
  route: ReadRoute;
  kind: ReadAuthKind;
  ip: string;
  requests: number;
}

/** 모은 수를 한 트랜잭션으로 더한다(upsert) — 요청마다 쓰지 않는다(inbox 는 하루 수천 번 · 모으는 쪽 = src/auth/read-auth.ts) */
export function addReadAuthCounts(rows: ReadonlyArray<ReadAuthCount>): void {
  if (rows.length === 0) return;
  db.transaction(
    (tx) => {
      for (const r of rows)
        tx.insert(readAuthDaily)
          .values({ day: r.day, route: r.route, kind: r.kind, ip: r.ip, requests: r.requests })
          .onConflictDoUpdate({
            target: [readAuthDaily.day, readAuthDaily.route, readAuthDaily.kind, readAuthDaily.ip],
            set: { requests: sql`${readAuthDaily.requests} + ${r.requests}` },
          })
          .run();
    },
    { behavior: 'immediate' },
  );
}

/** DB 에 쓴 것만 — 아직 모으는 중인 수까지 보려면 src/auth/read-auth.ts readDaily */
export function readDailyStored(sinceDay: string): Array<typeof readAuthDaily.$inferSelect> {
  return db.select().from(readAuthDaily).where(gte(readAuthDaily.day, sinceDay)).all();
}
