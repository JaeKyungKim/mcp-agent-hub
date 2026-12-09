import { db } from '../db';
import { agents } from '../db/schema';
import { eq, and, lt, ne } from 'drizzle-orm';
import { log, guardJob } from '../util/log';
import { EV } from '../util/log-events';

const OFFLINE_THRESHOLD_MS = 60 * 60 * 1000; // 1시간
const SWEEP_INTERVAL_MS = 60 * 1000;         // 1분마다 스윕

/** Tool 호출 시점에 호출: last_seen 갱신 + status를 online으로 마킹.
 * 단, status='deleted' 에이전트는 자동 부활시키지 않음 (lastSeen도 건드리지 않음). */
export function touchAgent(agentId: string): void {
  const now = new Date().toISOString();
  db.update(agents)
    .set({ lastSeen: now, status: 'online' })
    .where(and(eq(agents.id, agentId), ne(agents.status, 'deleted')))
    .run();
}

/** last_seen이 threshold를 넘은 online 에이전트를 offline으로 일괄 전환 + 푸시 (1회 실행).
 * setInterval 없이 직접 호출 가능하도록 export — 스위퍼 불변식(online→offline, deleted 불변)을 테스트한다. */
export function sweepStaleAgentsOnce(): void {
  const cutoff = new Date(Date.now() - OFFLINE_THRESHOLD_MS).toISOString();

  const stale = db.select({ id: agents.id, workspaceId: agents.workspaceId, sessionId: agents.sessionId })
    .from(agents)
    .where(and(eq(agents.status, 'online'), lt(agents.lastSeen, cutoff)))
    .all();

  if (stale.length === 0) return;

  db.update(agents)
    .set({ status: 'offline' })
    .where(and(eq(agents.status, 'online'), lt(agents.lastSeen, cutoff)))
    .run();

  log(EV.liveness.markedOffline, { count: stale.length });
}

export function startLivenessSweeper(): void {
  setInterval(guardJob('liveness-sweep', sweepStaleAgentsOnce, EV.job.failed), SWEEP_INTERVAL_MS);
  log(EV.liveness.sweeperStarted, { intervalS: SWEEP_INTERVAL_MS / 1000 });
}
