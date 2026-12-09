// 2a-2 스크립트 토큰 저장소(drizzle/0040 · docs/DESIGN-auth-2a-2.md 4 · 5 절) — 로그인한 세션의 에이전트가 툴로 받아 파일
// (`~/.claude/hub-script-token`)에 두고, 스크립트가 부를 때마다 읽어 `Authorization: Bearer hubst_…` 로 싣는 토큰.
// 툴 · 받는 주소 · /mcp 문은 다음 커밋(②) — 여기는 표를 읽고 쓰는 함수뿐이다.
//
// 규칙(Q2 = 2a 5 절 ④ 그대로 — 가족과 함께 끝):
//   · 살아 있나 = 그 가족이 살아 있고(familyLive — 끝 계산은 store.ts 의 familyEndsAt 하나) ended_at 없음 — 가족 끝을 여기 따로 안 쓴다
//     (F2 를 바꾸면 같이 바뀐다 · 회수 · 재사용 · 24시간 끝이 다음 요청에 듣는다).
//   · 한 가족에 산 토큰 하나 — 만들 때(받아 갈 때) 그 가족의 산 토큰은 replaced(한 immediate 트랜잭션 · 같은 파일을 덮어쓰니 옛것은 쓸모가 없다).
//   · 회수 = revoked(대시보드) — 끝 표시만 · ⛔ 지우지 않는다(I2).
//   · 마지막 사용 · 주소는 분에 한 번(기기 토큰과 같다) · 주소는 안 묶는다(S4 — 다른 주소는 부른 쪽이 기록 + 경고).
// ⛔ 토큰 원문은 표 · 로그에 없다(sha256 만 · 로그는 hashRef 8자) · 이 파일은 로그를 찍지 않는다(찍는 일은 툴 · 경로 · 문 쪽).
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import { db } from '../../db';
import { oauthFamilies, scriptTokens } from '../../db/schema';
import { normalizeIp } from '../../util/client-ip';
import { hasShape, newId, newSecret, PREFIX, secretHash } from './secret';
import { familyLive, type OAuthFamily } from './store';
import { TOUCH_EVERY_MS } from '../last-used';

export type ScriptToken = typeof scriptTokens.$inferSelect;

const NOTE_MAX = 60;
const AGENT_MAX = 200;

const isNoTable = (e: unknown) => e instanceof Error && /no such table/i.test(e.message);

export interface NewScriptToken {
  familyId: string;
  /** 무슨 스크립트(툴 인자 · 자기신고) */
  note?: string | null;
  /** 받는 표를 받은 세션의 첫 신원(자기신고) */
  agent?: string | null;
  /** 받아 간 주소 */
  ip?: string | null;
}

export type ScriptTokenIssue =
  | { ok: true; token: string; row: ScriptToken; replaced: string[]; userId: string }
  | { ok: false; reason: 'family_unknown' | 'family_ended' };

/** 받아 갈 때 = 토큰 하나 — 그 가족이 살아 있어야 · 그 가족의 산 토큰은 replaced · 원문을 한 번 돌려준다(한 immediate 트랜잭션) */
export function createScriptToken(n: NewScriptToken, now = new Date()): ScriptTokenIssue {
  return db.transaction(
    (tx) => {
      const family = tx.select().from(oauthFamilies).where(eq(oauthFamilies.id, n.familyId)).get();
      if (!family) return { ok: false as const, reason: 'family_unknown' as const };
      if (!familyLive(family, now)) return { ok: false as const, reason: 'family_ended' as const };
      const iso = now.toISOString();
      const live = tx
        .select({ id: scriptTokens.id })
        .from(scriptTokens)
        .where(and(eq(scriptTokens.familyId, family.id), isNull(scriptTokens.endedAt)))
        .all();
      tx.update(scriptTokens).set({ endedAt: iso, endReason: 'replaced' }).where(and(eq(scriptTokens.familyId, family.id), isNull(scriptTokens.endedAt))).run();
      const token = newSecret(PREFIX.script);
      const row: ScriptToken = {
        id: newId('st_'),
        hash: secretHash(token),
        familyId: family.id,
        createdAt: iso,
        note: n.note ? n.note.slice(0, NOTE_MAX) : null,
        issuedAgent: n.agent ? n.agent.slice(0, AGENT_MAX) : null,
        issuedIp: n.ip ? normalizeIp(n.ip) : null,
        lastUsedAt: null,
        lastIp: null,
        endedAt: null,
        endReason: null,
      };
      tx.insert(scriptTokens).values(row).run();
      return { ok: true as const, token, row, replaced: live.map((r) => r.id), userId: family.userId };
    },
    { behavior: 'immediate' },
  );
}

export type ScriptTokenCheck =
  | { ok: true; row: ScriptToken; family: OAuthFamily }
  | { ok: false; reason: 'unknown' | 'ended' | 'family_ended'; row?: ScriptToken };

/**
 * 스크립트 토큰 검증 — 요청마다 색인 한 번 · 캐시 없음(회수 · 새로 받음 · 가족 끝이 다음 요청에 듣는다 · I8).
 * 통과면 마지막 사용 · 주소를 분에 한 번 적는다. 돌려주는 row 는 적기 **전** 값이다(부른 쪽이 주소가 바뀌었나를 본다).
 */
export function verifyScriptToken(token: unknown, ip: string | null, now = new Date()): ScriptTokenCheck {
  if (!hasShape(token, PREFIX.script)) return { ok: false, reason: 'unknown' };
  let found: { t: ScriptToken; f: OAuthFamily } | undefined;
  try {
    found = db
      .select({ t: scriptTokens, f: oauthFamilies })
      .from(scriptTokens)
      .innerJoin(oauthFamilies, eq(scriptTokens.familyId, oauthFamilies.id))
      .where(eq(scriptTokens.hash, secretHash(token)))
      .get();
  } catch (e) {
    if (isNoTable(e)) return { ok: false, reason: 'unknown' };
    throw e;
  }
  if (!found) return { ok: false, reason: 'unknown' };
  if (found.t.endedAt) return { ok: false, reason: 'ended', row: found.t };
  if (!familyLive(found.f, now)) return { ok: false, reason: 'family_ended', row: found.t };
  const iso = now.toISOString();
  const before = new Date(now.getTime() - TOUCH_EVERY_MS).toISOString();
  db.update(scriptTokens)
    .set({ lastUsedAt: iso, lastIp: ip ? normalizeIp(ip) : null })
    .where(and(eq(scriptTokens.id, found.t.id), or(isNull(scriptTokens.lastUsedAt), lt(scriptTokens.lastUsedAt, before))))
    .run();
  return { ok: true, row: found.t, family: found.f };
}

/** 회수(대시보드 · 끝 표시만 — 지우지 않는다) — 이미 끝났으면 false */
export function revokeScriptToken(id: string, reason = 'revoked', now = new Date()): boolean {
  const r = db
    .update(scriptTokens)
    .set({ endedAt: now.toISOString(), endReason: reason })
    .where(and(eq(scriptTokens.id, id), isNull(scriptTokens.endedAt)))
    .run();
  return r.changes === 1;
}

/** 토큰 id 로 한 줄(대시보드 회수 · ⑥) — 없으면 undefined */
export function scriptTokenById(id: string): ScriptToken | undefined {
  return db.select().from(scriptTokens).where(eq(scriptTokens.id, id)).get();
}

/** 그 가족의 스크립트 토큰(끝난 것 포함 · 받은 늦은 순) — 대시보드 MCP 로그인 줄 아래 · 기록 */
export function scriptTokensOfFamily(familyId: string): ScriptToken[] {
  return db.select().from(scriptTokens).where(eq(scriptTokens.familyId, familyId)).orderBy(desc(scriptTokens.createdAt)).all();
}
