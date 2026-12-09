// 사람 계정 · 인증 기록 저장소(1단계 · drizzle/0038 · docs/DESIGN-hub-auth.md 0-2 · 0-3 · 5 절).
//
// 계정은 소유자 하나부터(F3). 만드는 길은 하나 — 허브 PC 의 /setup(src/auth/setup.ts)이 부르는 `createOrResetOwner`:
// "계정 0개 확인(또는 다시 정하기 상태의 그 계정) + 만들기"를 **한 immediate 트랜잭션**으로(두 곳에서 동시에 눌러도 하나만 — 0-2).
// 다시 정하기 상태로 바꾸는 길 = scripts/auth-reset.ts(허브 PC 명령 · F9).
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 쿠키)은 여기서도 기록 칸에 넣지 않는다 — auth_events.detail 은 사유 · 대상만.
import { randomBytes } from 'node:crypto';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../db';
import { authEvents, hubUsers } from '../db/schema';

export type HubUser = typeof hubUsers.$inferSelect;

const isNoTable = (e: unknown) => e instanceof Error && /no such table/i.test(e.message);

/** 계정 수 — 표가 없으면(마이그레이션 전 · 배포 창) 0(계정이 있을 수 없다) */
export function accountCount(): number {
  try {
    const r = db.select({ n: sql<number>`count(*)` }).from(hubUsers).get();
    return Number(r?.n ?? 0);
  } catch (e) {
    if (isNoTable(e)) return 0;
    throw e;
  }
}

export function userByLogin(login: string): HubUser | undefined {
  return db.select().from(hubUsers).where(eq(hubUsers.login, login)).get();
}

export function userById(id: string): HubUser | undefined {
  return db.select().from(hubUsers).where(eq(hubUsers.id, id)).get();
}

/** 다시 정하기 상태의 계정(있으면 그 하나) */
export function resetPendingUser(): HubUser | undefined {
  try {
    return db.select().from(hubUsers).where(eq(hubUsers.state, 'reset')).get();
  } catch (e) {
    if (isNoTable(e)) return undefined;
    throw e;
  }
}

/** 첫 등록 · 다시 정하기가 열려 있나 — 계정 0개 또는 다시 정하기 상태의 계정이 있다 */
export const setupOpen = (): boolean => accountCount() === 0 || resetPendingUser() !== undefined;

export const newUserId = (): string => `u_${randomBytes(8).toString('hex')}`;

export interface AuthEventInput {
  kind: string;
  userId?: string | null;
  sessionRef?: string | null;
  ip?: string | null;
  ua?: string | null;
  detail?: string | null;
}

/** 인증 기록 한 줄(append-only — 트리거) · ua 는 200자까지 */
export function recordAuthEvent(e: AuthEventInput, now = new Date()): void {
  db.insert(authEvents)
    .values({
      at: now.toISOString(),
      kind: e.kind,
      userId: e.userId ?? null,
      sessionRef: e.sessionRef ?? null,
      ip: e.ip ?? null,
      ua: e.ua ? e.ua.slice(0, 200) : null,
      detail: e.detail ? e.detail.slice(0, 500) : null,
    })
    .run();
}

/** TOTP 칸을 받는다 — 지금 적힌 칸보다 클 때만(동시에 같은 칸으로 두 번 와도 하나만 · RFC 6238 §5.2) */
export function acceptTotpStep(userId: string, step: number): boolean {
  const r = db
    .update(hubUsers)
    .set({ totpLastStep: step })
    .where(and(eq(hubUsers.id, userId), or(isNull(hubUsers.totpLastStep), lt(hubUsers.totpLastStep, step))))
    .run();
  return r.changes === 1;
}

export interface OwnerInput {
  /** 새 계정이면 미리 만든 id(TOTP 상자의 덧붙인 자료가 이 id 라서) */
  id: string;
  login: string;
  passwordHash: string;
  totpBox: string;
  totpStep: number;
  ip?: string;
  ua?: string;
}

export class SetupClosedError extends Error {
  constructor() {
    super('setup_closed');
  }
}

/**
 * 첫 계정 만들기 또는 다시 정하기 상태의 그 계정을 새로 정하기 — 한 immediate 트랜잭션.
 * 계정이 있고 다시 정하기 상태가 아니면 SetupClosedError(먼저 누가 했다 — 0-2 "남는 위험").
 * 다시 정하기면 그 행의 id 를 쓴다(부른 쪽은 resetPendingUser().id 로 상자를 만들어 넘긴다 — 다르면 SetupClosedError).
 */
export function createOrResetOwner(o: OwnerInput, now = new Date()): { user: HubUser; mode: 'created' | 'reset' } {
  const iso = now.toISOString();
  return db.transaction(
    (tx) => {
      const n = Number(tx.select({ n: sql<number>`count(*)` }).from(hubUsers).get()?.n ?? 0);
      if (n === 0) {
        tx.insert(hubUsers)
          .values({
            id: o.id,
            login: o.login,
            passwordHash: o.passwordHash,
            totpBox: o.totpBox,
            totpLastStep: o.totpStep,
            state: 'active',
            createdAt: iso,
            createdIp: o.ip ?? null,
            createdUa: o.ua ? o.ua.slice(0, 200) : null,
            updatedAt: iso,
          })
          .run();
        return { user: tx.select().from(hubUsers).where(eq(hubUsers.id, o.id)).get()!, mode: 'created' as const };
      }
      const pending = tx.select().from(hubUsers).where(eq(hubUsers.state, 'reset')).get();
      if (!pending || pending.id !== o.id) throw new SetupClosedError();
      tx.update(hubUsers)
        .set({ login: o.login, passwordHash: o.passwordHash, totpBox: o.totpBox, totpLastStep: o.totpStep, state: 'active', updatedAt: iso })
        .where(and(eq(hubUsers.id, o.id), eq(hubUsers.state, 'reset')))
        .run();
      return { user: tx.select().from(hubUsers).where(eq(hubUsers.id, o.id)).get()!, mode: 'reset' as const };
    },
    { behavior: 'immediate' },
  );
}
