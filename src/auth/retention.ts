// 끝난 로그인 기록 정리(리포트 #2211 인증-4 = F2-5 · 결정 ⑧ · 11-16 묶음 L) — 끝난 OAuth 토큰(oauth_tokens) · 대시보드 세션(hub_sessions)을
// **끝난 뒤 30일** 지나면 지운다 · 하루 한 번(기동 5분 뒤 한 번 + 24시간마다 · unref).
//
// 왜: 두 표를 지우는 코드가 0 이었다 — refresh 회전마다 두 줄(access 1시간 · refresh = 가족 상한), 로그인마다 세션 한 줄이 끝난 뒤에도
//   영원히 남았다(sha256 만이지만 쓸모없는 행 · 백업 · 쿼리가 함께 자란다).
// 끝난 때: 토큰 = expires_at 또는 그 가족이 끝난 때(ended_at — 회수 · 재사용 · 쉬어서 끝) 중 이른 것 · 세션 = expires_at(절대 24시간) 또는
//   회수(revoked_at) — 유휴로 끝난 세션은 expires_at 으로 센다(늦어야 하루 · 30일 보관에 비해 작다).
// + 에이전트 열람 기록(agent_reads · 3단계 ② D · drizzle/0046) — 읽은 지 30일 지난 줄(같은 트랜잭션 · src/auth/agent-reads.ts).
//   30일 안 된 줄은 그 표의 트리거가 지우기를 거부한다 → 이 DELETE 는 DB 시계로도 한 번 더 걸러(같은 문장 안의 'now' 는 하나) 가짜 시계로
//   부른 정리가 트리거에 걸려 토큰 · 세션 정리까지 되돌리지 않게 한다.
// ⛔ 가족(oauth_families) · 클라이언트(oauth_clients — 지우기 금지 트리거) · 기기 토큰 · auth_events(append-only 트리거)는 지우지 않는다 —
//   가족은 경고판 · 기록의 대상이고 표가 작다. 지운 토큰을 다시 내면 "모르는 토큰"(invalid) = 지금도 끝난 토큰의 답과 같다(재사용 감지는
//   끝난 가족에선 할 일이 없다). 보관 기간을 줄이려면 이 상수 하나(되돌릴 수 없는 쓰기 — 30일이 여유).
import { db, sqlite } from '../db';
import { log, guardJob } from '../util/log';
import { EV } from '../util/log-events';
import { DAY_MS } from '../util/time-units';
import { AGENT_READ_RETENTION_DAYS } from './agent-reads';

export const AUTH_RETENTION_DAYS = 30;
/** 기동 뒤 첫 정리까지 — 기동이 몰리는 때를 피한다 */
export const AUTH_PRUNE_FIRST_MS = 5 * 60 * 1000;
export const AUTH_PRUNE_INTERVAL_MS = DAY_MS;

export const PRUNE_SQL = {
  tokens: `DELETE FROM oauth_tokens
            WHERE expires_at < @cut
               OR family_id IN (SELECT id FROM oauth_families WHERE ended_at IS NOT NULL AND ended_at < @cut)`,
  sessions: `DELETE FROM hub_sessions
              WHERE expires_at < @cut
                 OR (revoked_at IS NOT NULL AND revoked_at < @cut)`,
  reads: `DELETE FROM agent_reads
           WHERE at < @readCut
             AND at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', @readWindow)`,
} as const;

export interface PruneResult {
  tokens: number;
  sessions: number;
  /** 에이전트 열람 기록(agent_reads) — 읽은 지 30일 지난 줄 */
  reads: number;
  /** 이 시각(ISO+Z)보다 먼저 끝난 것을 지웠다 = 지금 − 30일 */
  cut: string;
}

/** 한 번 정리 — 한 immediate 트랜잭션(세 표) · 지운 것이 있을 때만 한 줄 */
export function pruneEndedAuth(now = new Date()): PruneResult {
  const cut = new Date(now.getTime() - AUTH_RETENTION_DAYS * DAY_MS).toISOString();
  const readCut = new Date(now.getTime() - AGENT_READ_RETENTION_DAYS * DAY_MS).toISOString();
  const readWindow = `-${AGENT_READ_RETENTION_DAYS} days`;
  const r = db.transaction(
    // 같은 연결(better-sqlite3 · 동기)이라 준비된 문장도 이 트랜잭션 안에서 돈다(src/search/store.ts 의 색인 훅과 같은 꼴)
    () => ({
      tokens: sqlite.prepare(PRUNE_SQL.tokens).run({ cut }).changes,
      sessions: sqlite.prepare(PRUNE_SQL.sessions).run({ cut }).changes,
      reads: sqlite.prepare(PRUNE_SQL.reads).run({ readCut, readWindow }).changes,
    }),
    { behavior: 'immediate' },
  );
  if (r.tokens + r.sessions + r.reads > 0) log(EV.auth.pruned, { tokens: r.tokens, sessions: r.sessions, reads: r.reads, days: AUTH_RETENTION_DAYS });
  return { ...r, cut };
}

/** 기동 때 한 번(index.ts listen 콜백) — 5분 뒤 한 번 + 하루마다 · unref · 실패 = job.failed 한 줄(허브는 그대로) */
export function startAuthRetention(): void {
  const job = () => void pruneEndedAuth();
  setTimeout(guardJob('auth-retention', job, EV.job.failed), Number(process.env.HUB_AUTH_PRUNE_FIRST_MS) || AUTH_PRUNE_FIRST_MS).unref();
  setInterval(guardJob('auth-retention', job, EV.job.failed), AUTH_PRUNE_INTERVAL_MS).unref();
}
