// 관리 탭 2단계 — 이용 통계(하루 집계 · usage_daily) · 오류 · 경고 요약(5분 창 · log_issues_5m) 세기 · 쓰기 · 정리
// (2026-11-21 · 기획 리포트 `hub-admin-page-plan` #2411 04 · 06 · 08 절 · D3 · drizzle/0047 · 문서 docs/claude/admin.md "2단계").
//
// 무엇을 세나 — 지금 로그 5분 요약이 세는 것과 **같은 자리 · 같은 셈**:
//   · tool = 허브에 닿은 tools/call(`[MCP] Calls(5m)` 의 callCounts 와 같은 자리 · src/index.ts) × 에이전트
//       에이전트 = 호출자 칸이 세션 신원(또는 그 파생 역할)과 맞으면 그 ID · 아니면 세션 첫 신원 · 모르면 ''(principal.ts usageAgentOf ·
//       11-21 소유자 "호출자 → 세션 신원")
//   · rest = REST 응답 하나(`[HTTP] Reqs(5m)` 의 countRequest 와 같은 자리 · 같은 경로 패턴 키 · src/api/index.ts onResponse)
//   · ip   = 주소별 수 — MCP = 그 툴 호출의 세션 주소 · REST = `[HTTP] Clients(5m)` 의 countClient 와 같은 주소(onRequest) (11-21 소유자 "주소(IP) · MCP/REST 따로")
//   · 오류 · 경고 = `[Log] Issues(5m)` 와 같은 꺼냄(src/util/log.ts takeIssueCounts) — 창 끝 × 사건 키 → 수준 · 수(묶음은 싣지 않는다)
// ⛔ 요청마다 DB 에 쓰지 않는다(REST 하루 수천 ~ 2만여 · 기획 07 "뜨거운 길의 셈") — 메모리에 모아 5분 요약 때(창마다 · src/index.ts 의
//   요약 타이머) 한 번 · immediate 트랜잭션. 쓰기가 실패하면 그 수를 다시 모아 두고 다음 창에(호출 · 응답은 그대로 · error 한 줄).
//   끝날 때(shutdown) 남은 것을 쓴다 · 갑자기 죽으면 길어야 한 창(5분)어치를 잃는다(세기라 괜찮다 · read-auth.ts 와 같은 판단).
// 날짜 = 사건마다 허브 현지 날짜(read_auth_daily 와 같은 시계) · 오류 · 경고는 창 끝의 날짜(자정을 걸친 창은 다음 날로 — 길어야 5분).
// 키 상한 = (날 × 종류)마다 USAGE_MAX_KEYS_PER_DAY — 툴 이름 · 주소는 부르는 쪽이 늘릴 수 있다(넘친 것은 '(상한 넘음)' 한 칸 · warn 한 줄).
// 화면 · REST 읽기는 DB 에 쓴 것만(src/admin/stats-view.ts) — 두 표가 감시 표라 쓰기마다 changed 이벤트가 간다(기획 05).
import { db, sqlite } from '../db';
import { localDate } from '../util/local-time';
import { errorMessage, guardJob, log, type IssueCount } from '../util/log';
import { EV } from '../util/log-events';
import { DAY_MS } from '../util/time-units';
import { OVERFLOW_KEY } from '../api/req-log';

export type UsageKind = 'tool' | 'rest' | 'ip';
export interface UsageCount {
  day: string;
  kind: UsageKind;
  name: string;
  sub: string;
  n: number;
}
export interface IssueRow {
  at: string;
  day: string;
  level: string;
  key: string;
  n: number;
}

/** 보관 — D3(11-14 소유자 "권고대로") · 하루 집계 90일 · 5분 오류 요약 30일 */
export const USAGE_RETENTION_DAYS = 90;
export const ISSUE_RETENTION_DAYS = 30;
/** (날 × 종류)마다 키 상한 — 하루 실측은 툴 23 ~ 33 × 에이전트 30 안팎 · REST 경로 수십 · 주소 수십(기획 03) */
export const USAGE_MAX_KEYS_PER_DAY = 1000;
/** 쓰지 못한 오류 · 경고 줄의 상한 — 넘으면 오래된 창부터 버린다(표가 없는 배포 창이 길어져도 메모리가 자라지 않게) */
export const ISSUE_PENDING_MAX = 5000;
/** 이름 · 갈래 글자 상한(툴 이름은 이미 64자 · 에이전트 ID 는 신원 판정의 상한 — 여기는 마지막 울타리) */
export const STATS_NAME_MAX = 200;
/** 기동 뒤 첫 정리까지 · 그 뒤 하루마다(retention.ts 와 같은 박자) */
export const STATS_PRUNE_FIRST_MS = 5 * 60 * 1000;
export const STATS_PRUNE_INTERVAL_MS = DAY_MS;

export const STATS_SQL = {
  usageUpsert: `INSERT INTO usage_daily (day, kind, name, sub, n) VALUES (@day, @kind, @name, @sub, @n)
                ON CONFLICT(day, kind, name, sub) DO UPDATE SET n = n + excluded.n`,
  issueUpsert: `INSERT INTO log_issues_5m (at, day, level, key, n) VALUES (@at, @day, @level, @key, @n)
                ON CONFLICT(at, key) DO UPDATE SET n = n + excluded.n`,
  pruneUsage: 'DELETE FROM usage_daily WHERE day < @dayCut',
  pruneIssues: 'DELETE FROM log_issues_5m WHERE at < @atCut',
} as const;

const pending = new Map<string, UsageCount>();
const pendingIssues = new Map<string, IssueRow>();
/** (날 \t 종류) → 그날 본 (이름 \t 갈래) — 키 상한을 하루 단위로(창마다 비우지 않는다 · 지난 날은 쓰기 때 버린다) */
const seen = new Map<string, Set<string>>();

const clip = (s: string) => (s.length > STATS_NAME_MAX ? s.slice(0, STATS_NAME_MAX) : s);

function bump(day: string, kind: UsageKind, rawName: string, rawSub: string, n = 1): void {
  let name = clip(rawName);
  let sub = clip(rawSub);
  const dk = `${day}\t${kind}`;
  let s = seen.get(dk);
  if (!s) {
    s = new Set();
    seen.set(dk, s);
  }
  if (!s.has(`${name}\t${sub}`) && s.size >= USAGE_MAX_KEYS_PER_DAY) {
    name = OVERFLOW_KEY;
    sub = kind === 'ip' ? sub : '';
    if (!s.has(`${name}\t${sub}`)) log(EV.stats.capped, { kind, day, max: USAGE_MAX_KEYS_PER_DAY }, { group: dk });
  }
  s.add(`${name}\t${sub}`);
  const k = `${dk}\t${name}\t${sub}`;
  const cur = pending.get(k);
  if (cur) cur.n += n;
  else pending.set(k, { day, kind, name, sub, n });
}

/** MCP 툴 호출 하나 — Calls(5m) 와 같은 자리(src/index.ts)에서. agent = principal.ts usageAgentOf · ip = 세션 주소 */
export function noteToolCall(tool: string, agent: string | undefined, ip: string | undefined, now = new Date()): void {
  const day = localDate(now);
  bump(day, 'tool', tool, agent ?? '');
  bump(day, 'ip', ip || '?', 'mcp');
}

/** REST 응답 하나 — Reqs(5m) 와 같은 자리 · 같은 키(requestKey = 'GET /경로/:패턴') */
export function noteRestRequest(key: string, now = new Date()): void {
  bump(localDate(now), 'rest', key, '');
}

/** REST 요청 하나의 주소 — Clients(5m) 와 같은 자리 · 같은 주소(countClient 가 돌려준 값) */
export function noteRestClient(ip: string, now = new Date()): void {
  bump(localDate(now), 'ip', ip || '?', 'rest');
}

/** 오류 · 경고 한 창 — `[Log] Issues(5m)` 와 같은 꺼냄(takeIssueCounts)을 받는다 · end = 창 끝 */
export function noteIssueWindow(counts: readonly IssueCount[], end = new Date()): void {
  if (counts.length === 0) return;
  const at = end.toISOString();
  const day = localDate(end);
  for (const c of counts) addIssue({ at, day, level: c.level, key: c.key, n: c.n });
}

function addIssue(r: IssueRow): void {
  const k = `${r.at}\t${r.key}`;
  const cur = pendingIssues.get(k);
  if (cur) cur.n += r.n;
  else pendingIssues.set(k, { ...r });
  // 오래된 창부터 버린다(Map 은 넣은 차례 = 창 차례)
  while (pendingIssues.size > ISSUE_PENDING_MAX) pendingIssues.delete(pendingIssues.keys().next().value as string);
}

export interface FlushResult {
  usage: number;
  issues: number;
}

/**
 * 모은 것을 DB 에 더한다 — 한 immediate 트랜잭션(두 표) · 쓴 줄 수. 실패하면 그 수를 다시 모아 두고(보관 기간이 지난 날은 버린다)
 * error 한 줄(같은 창 한 번)만 — ⛔ 던지지 않는다(요약 타이머 · shutdown 이 부른다).
 */
export function flushStats(now = new Date()): FlushResult {
  forgetOldDays(now);
  if (pending.size === 0 && pendingIssues.size === 0) return { usage: 0, issues: 0 };
  const u = [...pending.values()];
  const iss = [...pendingIssues.values()];
  pending.clear();
  pendingIssues.clear();
  try {
    db.transaction(
      // 같은 연결(better-sqlite3 · 동기)이라 준비된 문장도 이 트랜잭션 안에서 돈다(retention.ts 와 같은 꼴)
      () => {
        const up = sqlite.prepare(STATS_SQL.usageUpsert);
        for (const r of u) up.run({ day: r.day, kind: r.kind, name: r.name, sub: r.sub, n: r.n });
        const ip = sqlite.prepare(STATS_SQL.issueUpsert);
        for (const r of iss) ip.run({ at: r.at, day: r.day, level: r.level, key: r.key, n: r.n });
      },
      { behavior: 'immediate' },
    );
    return { usage: u.length, issues: iss.length };
  } catch (e) {
    const keepFrom = localDate(now.getTime() - USAGE_RETENTION_DAYS * DAY_MS);
    for (const r of u) {
      if (r.day < keepFrom) continue;
      const k = `${r.day}\t${r.kind}\t${r.name}\t${r.sub}`;
      const cur = pending.get(k);
      if (cur) cur.n += r.n;
      else pending.set(k, { ...r });
    }
    for (const r of iss) addIssue(r);
    log(EV.stats.flushFailed, { usage: u.length, issues: iss.length, message: errorMessage(e) }, { group: 'stats-flush' });
    return { usage: 0, issues: 0 };
  }
}

/** 키 상한의 날 기억 — 어제 · 오늘만 남긴다(자정을 걸친 창의 늦은 사건 몫) */
function forgetOldDays(now: Date): void {
  const keep = localDate(now.getTime() - DAY_MS);
  for (const dk of seen.keys()) if (dk.slice(0, 10) < keep) seen.delete(dk);
}

export interface StatsPruneResult extends FlushResult {
  /** 이 날(허브 현지)보다 앞선 이용 통계를 지웠다 = 오늘 − 90일 */
  dayCut: string;
  /** 이 시각(ISO+Z)보다 앞선 오류 · 경고 창을 지웠다 = 지금 − 30일 */
  atCut: string;
}

/** 한 번 정리 — 한 immediate 트랜잭션(두 표) · 지운 것이 있을 때만 한 줄 */
export function pruneStats(now = new Date()): StatsPruneResult {
  const dayCut = localDate(now.getTime() - USAGE_RETENTION_DAYS * DAY_MS);
  const atCut = new Date(now.getTime() - ISSUE_RETENTION_DAYS * DAY_MS).toISOString();
  const r = db.transaction(
    () => ({
      usage: sqlite.prepare(STATS_SQL.pruneUsage).run({ dayCut }).changes,
      issues: sqlite.prepare(STATS_SQL.pruneIssues).run({ atCut }).changes,
    }),
    { behavior: 'immediate' },
  );
  if (r.usage + r.issues > 0)
    log(EV.stats.pruned, { usage: r.usage, issues: r.issues, usageDays: USAGE_RETENTION_DAYS, issueDays: ISSUE_RETENTION_DAYS });
  return { ...r, dayCut, atCut };
}

/** 기동 때 한 번(index.ts listen 콜백) — 5분 뒤 한 번 + 하루마다 · unref · 실패 = job.failed 한 줄(허브는 그대로) */
export function startStatsRetention(): void {
  const job = () => void pruneStats();
  setTimeout(guardJob('stats-retention', job, EV.job.failed), Number(process.env.HUB_STATS_PRUNE_FIRST_MS) || STATS_PRUNE_FIRST_MS).unref();
  setInterval(guardJob('stats-retention', job, EV.job.failed), STATS_PRUNE_INTERVAL_MS).unref();
}

/** 시험용 — 아직 안 쓴 것(복사본) */
export function pendingStatsForTest(): { usage: UsageCount[]; issues: IssueRow[] } {
  return { usage: [...pending.values()].map((r) => ({ ...r })), issues: [...pendingIssues.values()].map((r) => ({ ...r })) };
}

/** 시험용 — 모으는 중인 것 · 날 기억을 버린다 */
export function resetStatsForTest(): void {
  pending.clear();
  pendingIssues.clear();
  seen.clear();
}
