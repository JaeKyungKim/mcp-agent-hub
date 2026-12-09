// 관리 탭 2단계 — 이용 통계 · 오류 · 경고 읽기(REST GET /admin/usage · /admin/issues · 기획 #2411 04 · 05 절 · 문서 docs/claude/admin.md "2단계").
// DB 에 쓴 것만 읽는다(src/admin/stats.ts 가 5분 창마다 한 번 쓴다 — 아직 안 쓴 수는 싣지 않는다: 응답이 DB + 날짜만의 함수라 변경 토큰이 정직하다).
// 판정(tone)은 여기 한 곳 — 화면은 받은 값만 그린다(기획 07 "판정이 두 곳").
// ⛔ 값이 새는 자리: 주소는 끝자리만(ipTail — 전체 주소는 응답에 0) · 오류 · 경고는 사건 키 · 수준 · 수만(묶음 = 주소 · 경로는 DB 에도 없다).
import type Database from 'better-sqlite3';
import { localDate } from '../util/local-time';
import { OVERFLOW_KEY } from '../api/req-log';
import { ISSUE_RETENTION_DAYS, USAGE_RETENTION_DAYS } from './stats';
import type { Tone } from './ops';

/** 고를 수 있는 기간(날 · 오늘 포함) — 안 주면 7 · 이용 통계는 90일 보관이라 90 까지 · 오류 · 경고는 30일 */
export const USAGE_DAYS: readonly number[] = [1, 7, 30, 90];
export const ISSUE_DAYS: readonly number[] = [1, 7, 30];
export const STATS_DEFAULT_DAYS = 7;
/** 위 몇 개 — 나머지는 more 에 수만 */
export const STATS_TOP = 10;

/** ?days= → 날 수 · 모르는 값 = null(400) */
export function statsDays(raw: string | undefined, allowed: readonly number[]): number | null {
  if (raw === undefined || raw === '') return STATS_DEFAULT_DAYS;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const n = Number(raw);
  return allowed.includes(n) ? n : null;
}

/** 오늘(허브 현지)까지 n 날 — 옛 날부터 · 달력으로 센다(DST 무관) */
export function dayList(today: string, n: number): string[] {
  const [y, m, d] = today.split('-').map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(localDate(new Date(y, m - 1, d - i, 12)));
  return out;
}

/** 주소 → 끝자리만(IPv4 = `*.12` · IPv6 = `*:1` · 상한 칸은 그 이름 · 그 밖 = `?`) — 전체 주소는 응답에 싣지 않는다 */
export function ipTail(ip: string): string {
  if (ip === OVERFLOW_KEY) return ip;
  const v4 = /^(?:::ffff:)?\d{1,3}\.\d{1,3}\.\d{1,3}\.(\d{1,3})$/i.exec(ip);
  if (v4) return `*.${v4[1]}`;
  if (/^[0-9a-f:]+$/i.test(ip) && ip.includes(':')) {
    const g = ip.split(':').filter(Boolean);
    return `*:${g.length ? g[g.length - 1] : '0'}`;
  }
  return '?';
}
/** 루프백(허브 PC 자신 · 대시보드 프록시) */
export function isLoopback(ip: string): boolean {
  return ip === '::1' || /^(?:::ffff:)?127\./i.test(ip);
}

// ── 응답 꼴(hub-ui/src/components/admin/adminView.ts 와 칸 이름이 같다 — hub-ui/test/admin-view.test.ts ① 이 글로 대조) ──
export interface UsageDay {
  date: string;
  mcp: number;
  rest: number;
}
export interface NameCount {
  name: string;
  n: number;
}
export interface AgentCount {
  /** null = 호출자 칸도 세션 신원도 없던 호출 */
  agent: string | null;
  n: number;
}
export interface ClientCount {
  /** 주소 끝자리만(ipTail) */
  tail: string;
  loopback: boolean;
  mcp: number;
  rest: number;
}
export interface UsageView {
  date: string;
  days: number;
  since: string;
  today: { mcp: number; rest: number };
  series: UsageDay[];
  tools: NameCount[];
  agents: AgentCount[];
  routes: NameCount[];
  clients: ClientCount[];
  more: { tools: number; agents: number; routes: number; clients: number };
  top: number;
  retentionDays: number;
}
export interface IssueDay {
  date: string;
  warn: number;
  error: number;
  critical: number;
}
export interface IssueKey {
  key: string;
  level: string;
  n: number;
  lastAt: string;
}
export interface IssuesView {
  date: string;
  days: number;
  since: string;
  today: { warn: number; error: number; critical: number; tone: Tone };
  series: IssueDay[];
  keys: IssueKey[];
  more: number;
  top: number;
  retentionDays: number;
}

export const STATS_VIEW_SQL = {
  usageSeries: `SELECT day, kind, SUM(n) AS n FROM usage_daily WHERE day >= ? AND day <= ? AND kind IN ('tool', 'rest') GROUP BY day, kind`,
  usageGroup: `SELECT name, sub, SUM(n) AS n FROM usage_daily WHERE day >= ? AND day <= ? AND kind = ? GROUP BY name, sub`,
  issueSeries: `SELECT day, level, SUM(n) AS n FROM log_issues_5m WHERE day >= ? AND day <= ? GROUP BY day, level`,
  issueKeys: `SELECT key, level, SUM(n) AS n, MAX(at) AS lastAt FROM log_issues_5m WHERE day >= ? AND day <= ? GROUP BY key, level`,
} as const;

/** 많은 것부터 · 같으면 이름순 */
const byN = <T extends { n: number }>(key: (x: T) => string) => (a: T, b: T) => b.n - a.n || key(a).localeCompare(key(b));

function topOf<T>(rows: T[], top: number): { shown: T[]; more: number } {
  return { shown: rows.slice(0, top), more: Math.max(0, rows.length - top) };
}

/** 오늘의 오류 · 경고 판정 — 오류 이상이 하나라도 = bad · 경고만 = warn · 0 = ok (문턱은 여기 한 곳) */
export function issueTone(t: { warn: number; error: number; critical: number }): Tone {
  if (t.error + t.critical > 0) return 'bad';
  if (t.warn > 0) return 'warn';
  return 'ok';
}

export function usageView(sqlite: Database.Database, days: number, now = new Date()): UsageView {
  const date = localDate(now);
  const dates = dayList(date, days);
  const since = dates[0];
  const per = new Map(dates.map((d) => [d, { date: d, mcp: 0, rest: 0 }]));
  for (const r of sqlite.prepare(STATS_VIEW_SQL.usageSeries).all(since, date) as Array<{ day: string; kind: string; n: number }>) {
    const slot = per.get(r.day);
    if (!slot) continue;
    if (r.kind === 'tool') slot.mcp += r.n;
    else slot.rest += r.n;
  }
  const series = [...per.values()];
  const group = (kind: string) => sqlite.prepare(STATS_VIEW_SQL.usageGroup).all(since, date, kind) as Array<{ name: string; sub: string; n: number }>;
  const toolRows = group('tool');
  const sumBy = (rows: Array<{ k: string; n: number }>) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.k, (m.get(r.k) ?? 0) + r.n);
    return [...m].map(([k, n]) => ({ k, n }));
  };
  const tools = topOf(sumBy(toolRows.map((r) => ({ k: r.name, n: r.n }))).map((r) => ({ name: r.k, n: r.n })).sort(byN((x) => x.name)), STATS_TOP);
  const agents = topOf(
    sumBy(toolRows.map((r) => ({ k: r.sub, n: r.n })))
      .map((r) => ({ agent: r.k === '' ? null : r.k, n: r.n }))
      .sort(byN((x) => x.agent ?? '')),
    STATS_TOP,
  );
  const routes = topOf(sumBy(group('rest').map((r) => ({ k: r.name, n: r.n }))).map((r) => ({ name: r.k, n: r.n })).sort(byN((x) => x.name)), STATS_TOP);
  const byIp = new Map<string, { mcp: number; rest: number }>();
  for (const r of group('ip')) {
    const c = byIp.get(r.name) ?? { mcp: 0, rest: 0 };
    if (r.sub === 'mcp') c.mcp += r.n;
    else c.rest += r.n;
    byIp.set(r.name, c);
  }
  const clients = topOf(
    [...byIp]
      .sort(([a, x], [b, y]) => y.mcp + y.rest - (x.mcp + x.rest) || a.localeCompare(b))
      .map(([ip, c]) => ({ tail: ipTail(ip), loopback: isLoopback(ip), mcp: c.mcp, rest: c.rest })),
    STATS_TOP,
  );
  const last = series[series.length - 1];
  return {
    date,
    days,
    since,
    today: { mcp: last.mcp, rest: last.rest },
    series,
    tools: tools.shown,
    agents: agents.shown,
    routes: routes.shown,
    clients: clients.shown,
    more: { tools: tools.more, agents: agents.more, routes: routes.more, clients: clients.more },
    top: STATS_TOP,
    retentionDays: USAGE_RETENTION_DAYS,
  };
}

export function issuesView(sqlite: Database.Database, days: number, now = new Date()): IssuesView {
  const date = localDate(now);
  const dates = dayList(date, days);
  const since = dates[0];
  const per = new Map(dates.map((d) => [d, { date: d, warn: 0, error: 0, critical: 0 }]));
  for (const r of sqlite.prepare(STATS_VIEW_SQL.issueSeries).all(since, date) as Array<{ day: string; level: string; n: number }>) {
    const slot = per.get(r.day);
    if (!slot) continue;
    if (r.level === 'critical') slot.critical += r.n;
    else if (r.level === 'error') slot.error += r.n;
    else slot.warn += r.n;
  }
  const series = [...per.values()];
  const keys = topOf(
    (sqlite.prepare(STATS_VIEW_SQL.issueKeys).all(since, date) as IssueKey[]).map((r) => ({ key: r.key, level: r.level, n: r.n, lastAt: r.lastAt })).sort(byN((x) => x.key)),
    STATS_TOP,
  );
  const last = series[series.length - 1];
  const today = { warn: last.warn, error: last.error, critical: last.critical };
  return {
    date,
    days,
    since,
    today: { ...today, tone: issueTone(today) },
    series,
    keys: keys.shown,
    more: keys.more,
    top: STATS_TOP,
    retentionDays: ISSUE_RETENTION_DAYS,
  };
}
