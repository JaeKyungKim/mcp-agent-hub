// 다시 정하기(F9 · docs/DESIGN-hub-auth.md 0-2) — 허브 PC 명령(scripts/auth-reset.ts)의 몸통.
//
// 기본(휴대폰 바뀜 · 잊음): 그 계정의 대시보드 로그인(세션)을 **모두 끊고** "다시 정하기" 상태로만 바꾼다 — 새 비밀번호 · TOTP 는 허브 PC 의
// localhost /setup 에서(같은 판정 · 같은 보호 · 새 일회용 코드). 이미 된 MCP 로그인 · 짝지은 기기는 그대로 돈다(머신이 안 멈춘다 · 새 MCP
// 로그인만 /setup 끝까지 막힌다 — provider 의 user_inactive).
// all(11-07 · 유출 의심 = 비밀번호와 휴대폰이 함께 샜을 때): 거기에 더해 그 계정의 산 MCP 로그인(가족) · 그 가족의 스크립트 토큰 · 짝지은 기기
// 토큰 · 승인된 브라우저까지 끝낸다 — 대시보드 회수와 같은 함수(까닭 'reset') · 그 토큰의 다음 요청부터 401(허브는 요청마다 DB 를 본다 · 이미
// 열린 대기 스트림은 그다음 요청 · access 끝에) · 머신마다 다시 로그인 · 짝짓기 · 다음 MCP 로그인은 첫 기기 코드부터(승인된 브라우저 0).
// 비밀번호를 명령 줄로 받지 않는다(셸 기록 · 에이전트 화면에 남는다). 쓰는 때 = 잊음 · 유출 의심 · 휴대폰 분실 ·
// 누가 먼저 첫 계정을 만들었을 때(0-2 "남는 위험" — 그 계정을 다시 정하며 ID 까지 새로 정한다). 기록 = auth_events(reset).
// 허브가 떠 있어도 된다 — 상태 · 회수는 DB 에 쓰고(허브는 요청마다 DB 를 본다) · 코드는 키 폴더 파일에 쓴다(허브도 확인할 때 파일을 읽는다).
// 사람용 안내 = GET /help/login 8 절(help-login.ts).
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { authEvents, deviceTokens, hubDevices, hubSessions, hubUsers, oauthFamilies, scriptTokens } from '../db/schema';
import { revokeDevice, revokeDeviceToken } from './oauth/devices';
import { revokeScriptToken } from './oauth/script-tokens';
import { endFamily, familyLive } from './oauth/store';
import { rotateSetupCode } from './setup-code';

export interface AccountLine {
  login: string;
  state: string;
  createdAt: string;
  liveSessions: number;
}

export function listAccounts(now = new Date()): AccountLine[] {
  const iso = now.toISOString();
  return db
    .select({
      login: hubUsers.login,
      state: hubUsers.state,
      createdAt: hubUsers.createdAt,
      // ⚠️ 바깥 줄을 글자로 hub_users.id — drizzle 은 ${hubUsers.id} 를 "id" 로만 찍어 서브쿼리 안에서 s.id 로 읽혔다(11-02 실행 시험 · 늘 0)
      liveSessions: sql<number>`(SELECT count(*) FROM hub_sessions s WHERE s.user_id = hub_users.id AND s.revoked_at IS NULL AND s.expires_at > ${iso})`,
    })
    .from(hubUsers)
    .all()
    .map((r) => ({ ...r, liveSessions: Number(r.liveSessions) }));
}

/** --all 이 끝낸 것의 수(그 사람 것 · 살아 있던 것만) */
export interface ResetAllCounts {
  families: number;
  scriptTokens: number;
  deviceTokens: number;
  browsers: number;
}

export type ResetResult = { ok: true; login: string; revoked: number; codeFile: string; all?: ResetAllCounts } | { ok: false; reason: 'no_account' };

/**
 * 유출 의심(--all) — 그 사람의 산 MCP 로그인 · 그 가족들의 스크립트 토큰 · 짝지은 기기 토큰(끝난 것도 — 연장하면 되살아난다) · 승인된 브라우저를
 * 끝낸다. 대시보드 회수와 같은 함수를 부른다(까닭 'reset') · 다시 정하기 트랜잭션 안(같은 연결)에서 부른다.
 * 시간으로 이미 끝난 로그인은 건드리지 않는다(그 기록 = 자연 끝 그대로).
 */
function endEverythingOf(userId: string, now: Date): ResetAllCounts {
  const live = db
    .select()
    .from(oauthFamilies)
    .where(and(eq(oauthFamilies.userId, userId), isNull(oauthFamilies.endedAt)))
    .all()
    .filter((f) => familyLive(f, now));
  const famIds = live.map((f) => f.id);
  const sts = famIds.length
    ? db.select({ id: scriptTokens.id }).from(scriptTokens).where(and(inArray(scriptTokens.familyId, famIds), isNull(scriptTokens.endedAt))).all()
    : [];
  const dts = db.select({ id: deviceTokens.id }).from(deviceTokens).where(and(eq(deviceTokens.userId, userId), isNull(deviceTokens.revokedAt))).all();
  const brs = db.select({ id: hubDevices.id }).from(hubDevices).where(and(eq(hubDevices.userId, userId), isNull(hubDevices.revokedAt))).all();
  return {
    scriptTokens: sts.filter((t) => revokeScriptToken(t.id, 'reset', now)).length,
    families: live.filter((f) => endFamily(f.id, 'reset', now)).length,
    deviceTokens: dts.filter((t) => revokeDeviceToken(t.id, 'reset', now)).length,
    browsers: brs.filter((b) => revokeDevice(b.id, 'reset', now)).length,
  };
}

/** 그 계정을 다시 정하기 상태로 + 세션 모두 회수(+ all = MCP 로그인 · 토큰 · 기기 · 승인된 브라우저) + 기록(한 immediate 트랜잭션) → 새 일회용 코드 파일 */
export function resetAccount(login: string, now = new Date(), env: NodeJS.ProcessEnv = process.env, opts: { all?: boolean } = {}): ResetResult {
  const iso = now.toISOString();
  const r = db.transaction(
    (tx) => {
      const u = tx.select().from(hubUsers).where(eq(hubUsers.login, login)).get();
      if (!u) return null;
      tx.update(hubUsers).set({ state: 'reset', updatedAt: iso }).where(eq(hubUsers.id, u.id)).run();
      const revoked = tx
        .update(hubSessions)
        .set({ revokedAt: iso, revokeReason: 'reset' })
        .where(and(eq(hubSessions.userId, u.id), isNull(hubSessions.revokedAt)))
        .run().changes;
      const all = opts.all ? endEverythingOf(u.id, now) : undefined;
      const more = all
        ? ` · 전부(--all): MCP 로그인 ${all.families} · 스크립트 토큰 ${all.scriptTokens} · 기기 토큰 ${all.deviceTokens} · 승인된 브라우저 ${all.browsers}`
        : '';
      tx.insert(authEvents).values({ at: iso, kind: 'reset', userId: u.id, ip: 'cli', detail: `허브 PC 명령 · 세션 ${revoked} 회수${more}` }).run();
      return { login: u.login, revoked, all };
    },
    { behavior: 'immediate' },
  );
  if (!r) return { ok: false, reason: 'no_account' };
  return { ok: true, login: r.login, revoked: r.revoked, codeFile: rotateSetupCode(env), ...(r.all ? { all: r.all } : {}) };
}
