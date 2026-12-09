// 허브 "살아 있음" 시각 — 5분마다 hub_state 에 한 줄(2026-10-29 · 백로그 작은 잔여 · [Return] 의 "내려간 때").
//
// ── 왜 ─────────────────────────────────────────────────────────────────────
// [Return](boot-return.ts)은 "내려간 때"를 기동 전 마지막 에이전트 활동으로 셌다(DB 가 아는 마지막 살아 있던 때). 그런데 허브가 조용히
// 떠 있다가 배포되면 그 값은 실제로 내려간 때보다 한참 앞이다 — 10-29 10:34 배포: 마지막 활동 09:43 → 실제 부재 약 6초인데 "기동 51m"
// 으로 보고 "짧은 재기동"을 못 가려 안 돌아온 에이전트 목록(11/12)을 찍었다. 프로세스가 살아 있던 때를 DB 에 남겨 두면 다음 기동이 그
// 값을 "내려간 때"로 쓴다(5분 단위 — 마지막 기록 뒤 최대 5분 더 살아 있었을 수 있다 · 짧은 재기동 문턱 10분 안).
//
// ⭐ 기동 때 순서: **읽고(readAliveAt) → 보고에 넘기고 → 쓴다(startAliveMark)** — 먼저 쓰면 지난 값이 지워진다(index.ts · 시험 ④).
// hub_state 는 변경 토큰 감시 표가 아니다(src/api/change-token.ts) — 5분 쓰기가 대시보드를 깨우지 않는다. 한 문장 upsert(트랜잭션 없음).
// 표가 없거나(배포 창) 읽기 · 쓰기가 실패해도 허브는 그대로 — 읽기는 null(예전처럼 마지막 활동) · 쓰기는 주기 작업 실패 줄(guardJob).
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { hubState } from '../db/schema';
import { guardJob } from '../util/log';
import { EV } from '../util/log-events';

export const ALIVE_KEY = 'alive_at';
export const ALIVE_EVERY_MS = 5 * 60 * 1000;

/** 지난 프로세스가 마지막으로 남긴 살아 있음 시각(ms) · 없거나 못 읽으면 null. */
export function readAliveAt(): number | null {
  try {
    const row = db.select({ value: hubState.value }).from(hubState).where(eq(hubState.key, ALIVE_KEY)).get();
    const ms = row ? Date.parse(row.value) : NaN;
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

/** 지금을 살아 있음 시각으로 남긴다(ISO+Z). */
export function markAlive(now: number = Date.now()): void {
  const at = new Date(now).toISOString();
  db.insert(hubState)
    .values({ key: ALIVE_KEY, value: at, updatedAt: at })
    .onConflictDoUpdate({ target: hubState.key, set: { value: at, updatedAt: at } })
    .run();
}

/** 기동 때 한 번 — 바로 한 번 남기고 ALIVE_EVERY_MS 마다(unref). 돌려준 타이머는 시험이 본다. */
export function startAliveMark(everyMs: number = ALIVE_EVERY_MS): NodeJS.Timeout {
  guardJob('alive-mark', () => markAlive(), EV.job.failed)();
  const timer = setInterval(guardJob('alive-mark', () => markAlive(), EV.job.failed), everyMs);
  timer.unref();
  return timer;
}
