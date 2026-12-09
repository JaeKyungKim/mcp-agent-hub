// 허브 기동 기록 — 기동마다 hub_boots 에 한 줄(2026-11-07 · 기획 hub-main-page-plan #2196 §05 · drizzle/0041).
//
// ── 왜 ─────────────────────────────────────────────────────────────────────
// 실행 히스토리(src/flow/history.ts)가 "허브가 다시 떴다(커밋 · 기동 방식) · 얼마나 꺼져 있었나"를 보여 준다. 지금까지 그 답은 로그 파일의
// 기동 줄(자정마다 새 파일)과 /health 의 지금 값뿐이었다. 5분 "살아 있음"(hub_state.alive_at · alive-mark.ts)은 이미 있어서, 기동 때 그 값을
// **이번 기록을 시작하기 전에** 읽어 "지난 프로세스가 마지막으로 살아 있던 때 = 내려간 때"로 함께 남긴다(5분 단위 — 그 뒤 최대 5분 더 살았을 수 있다).
//
// 규칙: 한 문장 INSERT(트랜잭션 없음) · append-only 는 DB 트리거가 강제(hub_boots_no_update · _no_delete — SQL 에만) ·
// 표가 없으면(배포 창 — 새 코드 + 옛 DB) 허브는 그대로 뜨고 한 줄 남긴다(noteHubBoot · tool-changes.ts 와 같은 결) ·
// 변경 토큰 감시 표가 아니다(WATCHED_TABLES 그대로 — 히스토리는 본문 ETag + 60초 안전망으로 본다).
import { and, asc, gte, lt } from 'drizzle-orm';
import { db } from '../db';
import { hubBoots } from '../db/schema';
import type { BuildInfo } from '../util/build-info';
import { log, errorMessage } from '../util/log';
import { EV } from '../util/log-events';

export type HubBootRow = typeof hubBoots.$inferSelect;
type BootBuild = Pick<BuildInfo, 'startedAt' | 'commit' | 'dirty' | 'boot' | 'version'>;

/** 이 프로세스의 한 줄 — aliveAtMs = 지난 프로세스의 마지막 살아 있음(readAliveAt · 없으면 null). 실패하면 던진다. */
export function recordHubBoot(build: BootBuild, aliveAtMs: number | null): number {
  return db
    .insert(hubBoots)
    .values({
      startedAt: build.startedAt,
      buildCommit: build.commit,
      buildDirty: build.dirty === null ? null : build.dirty ? 1 : 0,
      bootKind: build.boot,
      buildVersion: build.version,
      prevAliveAt: aliveAtMs === null ? null : new Date(aliveAtMs).toISOString(),
    })
    .returning({ id: hubBoots.id })
    .get().id;
}

/** 기동 때 한 번(index.ts) — 실패해도 허브는 뜬다(한 줄 남기고 null). */
export function noteHubBoot(build: BootBuild, aliveAtMs: number | null): number | null {
  try {
    return recordHubBoot(build, aliveAtMs);
  } catch (e) {
    log(EV.hub.bootRecordFailed, { message: errorMessage(e) }, { err: e });
    return null;
  }
}

/** 기간 [fromIso, toIso) 의 기동 — 옛것부터. toIso = null 이면 끝 없음. 표가 없으면 던진다(부르는 쪽이 정한다). */
export function hubBootsBetween(fromIso: string, toIso: string | null): HubBootRow[] {
  const cond = toIso === null ? gte(hubBoots.startedAt, fromIso) : and(gte(hubBoots.startedAt, fromIso), lt(hubBoots.startedAt, toIso));
  return db.select().from(hubBoots).where(cond).orderBy(asc(hubBoots.id)).all();
}
