// 관리 탭 — 꼴 · 표시 규칙(순수 · 시험 test/admin-view.test.ts · 돌연변이 admin-view · admin-stats-view). 기획 #2411 1 · 2단계 · 문서 docs/claude/admin.md.
// 판정(tone)은 서버가 준 값만 그린다(src/admin/ops.ts · storage.ts — 기획 07 "판정이 두 곳") — 여기서 문턱을 다시 짜지 않는다.
// 세션 목록 = 접속 기기와 같은 자료(GET /devices · devicesView.ts 의 꼴) · 히스토리 줄 글 = Flow 와 같은 함수(mainView.ts lineText).
import { t } from '../../i18n';
import { fmtDate, fmtNum } from '../../i18n/format';
import { formatBytes } from '../files/filesView';
import { localShort } from '../machines/machinesView';
import { filterLines, spanText, type HistoryKind, type HistoryLine } from '../main/mainView';
import type { ClientView, DevicesResponse } from '../devices/devicesView';

export type Tone = 'ok' | 'warn' | 'bad' | 'unknown';

// ── 서버 응답 꼴(src/admin/ops.ts · storage.ts · src/flow/history.ts hubHistoryView) ──
export interface BootView {
  startedAt: string;
  commit: string | null;
  dirty: boolean | null;
  boot: string;
  version: string | null;
  prevAliveAt: string | null;
  downMs: number | null;
}
export interface EnvRow {
  key: string;
  want: 'present' | 'absent';
  present: boolean;
  tone: Tone;
}
export interface DepsView {
  dir: string;
  state: string;
  missing: number;
  mismatched: number;
  extra: number;
  sample: string[];
  tone: Tone;
}
/** run = 이 PC 의 실행 폴더(배포 규칙) · source = 소스 설치(README 규칙만 · 12-09) · package = 설치 꾸러미(꾸러미 규칙) — 고르는 것은 서버(opsModeOf) · 화면은 글만 바꾼다 */
export type OpsMode = 'run' | 'source' | 'package';
export interface PackageView {
  stamp: boolean;
  commitDate: string | null;
  os: string | null;
  node: string | null;
  abi: string | null;
  machine: boolean | null;
}
export interface OpsView {
  mode: OpsMode;
  build: { commit: string | null; dirty: boolean | null; startedAt: string; boot: string; version: string | null; node: string; tone: Tone };
  package: PackageView | null;
  toolCount: number;
  tls: { on: boolean; expiry: { what: string; at: string; daysLeft: number } | null; warnDays: number; tone: Tone };
  boots: { recent: BootView[]; inWindow: number; windowDays: number; current: boolean; skipped: boolean };
  env: { file: boolean; rows: EnvRow[]; places: Tone | null; tone: Tone };
  deps: DepsView[];
  tone: Tone;
}
export interface FileGroup {
  count: number;
  bytes: number;
  oldestAt: string | null;
  newestAt: string | null;
}
export interface ImageScan {
  orphans: number;
  onlyOldVersions: number;
  brokenRefs: number;
  unparsedReports: number;
  reportsScanned: number;
  countedAt: string;
  tookMs: number;
  upToDate: boolean;
}
export interface StorageView {
  db: { bytes: number | null; walBytes: number | null; shmBytes: number | null };
  backups: FileGroup | null;
  disk: { freeBytes: number; totalBytes: number; tone: Tone } | null;
  files: { hubUsed: number; hubLimit: number; maxFile: number; workspaces: Array<{ workspace: string; used: number; limit: number; remaining: number; tone: Tone }>; tone: Tone };
  images: { images: number; totalBytes: number; limitBytes: number; tone: Tone; scan: ImageScan | null };
  logs: FileGroup | null;
  tone: Tone;
}
export type HubHistoryLine = HistoryLine & { workspace: string | null };
// 3단계(src/admin/backups.ts · 11-21 · D5) — 백업 정리 미리 보기 · 지우기 결과. 판정(남길 것 · 지울 후보)은 서버 한 곳 — 화면은 받은 목록만 그린다.
export type BackupKind = 'migration' | 'regular' | 'companion';
export type KeepWhy = 'recent' | 'migration' | 'companion';
export interface BackupItem {
  /** 백업 이름에서 DB 이름 뒤 꼬리(`0046-424939f` · `c82538f`) */
  label: string;
  bytes: number;
  at: string;
  kind: BackupKind;
}
export interface BackupsView {
  keepRecent: number;
  kept: Array<BackupItem & { why: KeepWhy }>;
  targets: BackupItem[];
  count: number;
  bytes: number;
  keptBytes: number;
  targetBytes: number;
  unreadable: boolean;
}
export interface PruneResult {
  deleted: Array<{ label: string; bytes: number }>;
  skipped: Array<{ label: string; why: 'kept' | 'gone' }>;
  failed: Array<{ label: string; code: string }>;
  deletedBytes: number;
  after: BackupsView;
}
// 2단계(src/admin/stats-view.ts) — 이용 통계 · 오류 · 경고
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
  agent: string | null;
  n: number;
}
export interface ClientCount {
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
export interface HubHistoryView {
  scope: 'hub';
  date: string;
  prevDate: string;
  nextDate: string | null;
  today: boolean;
  workspaces: string[];
  lines: HubHistoryLine[];
  counts: Record<string, number>;
  truncated: boolean;
  skipped: string[];
}

// ── 주소 ──
export function adminUrls(date: string | null) {
  return {
    ops: '/api/admin/ops',
    storage: '/api/admin/storage',
    scan: '/api/admin/storage?images=scan',
    devices: '/api/devices',
    history: `/api/admin/history${date ? `?date=${encodeURIComponent(date)}` : ''}`,
  };
}

/** 백업 정리(3단계) — 미리 보기(GET) · 지우기(POST · 6자리 다시는 axios 처리가 묻는다) */
export function backupsUrls() {
  return { preview: '/api/admin/backups', prune: '/api/admin/backups/prune' };
}
/** 지우기 요청 본문 — 미리 보기의 지울 후보 꼬리 그대로(화면이 고르거나 더하지 않는다 · 서버가 다시 판정한다) */
export function pruneBody(plan: BackupsView): { labels: string[] } {
  return { labels: plan.targets.map((x) => x.label) };
}
/** 남기는 까닭 글 */
export function keepWhyText(why: KeepWhy): string {
  const L = t().admin.backups;
  return why === 'recent' ? L.whyRecent : why === 'migration' ? L.whyMigration : L.whyCompanion;
}
/** 지운 결과 한 줄 — 지움 · 건너뜀(남길 것 · 이미 없음) · 실패 */
export function pruneResultText(r: PruneResult): string {
  const L = t().admin.backups;
  const kept = r.skipped.filter((x) => x.why === 'kept').length;
  return L.result(r.deleted.length, formatBytes(r.deletedBytes), kept, r.skipped.length - kept, r.failed.length);
}

/** 이용 · 오류 흐름의 기간(날) — 화면 단추 둘(기획 04 "7일 · 30일 흐름") · 첫 값이 기본 */
export const STATS_PERIODS = [7, 30] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export function statsUrls(days: StatsPeriod) {
  return { usage: `/api/admin/usage?days=${days}`, issues: `/api/admin/issues?days=${days}` };
}

// ── 판정 → 그림(서버 값 그대로) ──
const PILL_OF: Record<Tone, 'green' | 'amber' | 'red' | 'gray'> = { ok: 'green', warn: 'amber', bad: 'red', unknown: 'gray' };
export function tonePill(tone: Tone | undefined): 'green' | 'amber' | 'red' | 'gray' {
  return PILL_OF[tone ?? 'unknown'] ?? 'gray';
}
export function toneText(tone: Tone | undefined): string {
  const L = t().admin.tone;
  return L[tone ?? 'unknown'] ?? L.unknown;
}

// ── 운영 카드 ──
/** 커밋 · 깨끗/dirty — 꾸러미의 dirty 는 "개발 확인용 꾸러미"(배포가 없다 · 판정은 서버 build.tone) */
export function commitText(b: Pick<OpsView['build'], 'commit' | 'dirty'>, mode: OpsMode = 'run'): string {
  const L = t().admin.ops;
  if (!b.commit) return L.unknown;
  if (mode === 'package' && b.dirty) return `${b.commit} · ${L.pkgDirty}`;
  return b.dirty === null ? `${b.commit} · ${L.unknown}` : b.dirty ? `${b.commit} · ${L.dirty}` : `${b.commit} · ${L.clean}`;
}
export function bootKindText(boot: string): string {
  const L = t().admin.ops;
  return boot === 'bundle' ? L.bundle : boot === 'tsx' ? L.tsx : boot === 'package' ? L.package : boot;
}
/** 꾸러미를 만든 Node — 판(ABI) · 모르면 — */
export function pkgNodeText(p: PackageView): string {
  return p.node ? t().admin.ops.pkgNodeLine(p.node, p.abi ?? '?') : '—';
}
/** 이 PC 와 꾸러미(Node ABI · OS) — 서버 machine 그대로 */
export function machineText(m: boolean | null): string {
  const L = t().admin.ops.pkgMachineText;
  return m === null ? L.unknown : m ? L.ok : L.bad;
}
export function tlsText(tls: OpsView['tls']): string {
  const L = t().admin.ops;
  if (!tls.on) return L.tlsOff;
  if (!tls.expiry) return L.unknown;
  return L.tlsLeft(L.tlsWhat[tls.expiry.what] ?? tls.expiry.what, tls.expiry.daysLeft, fmtDate(tls.expiry.at));
}
/** 부재 길이 — 5분 단위 기록이라 분 단위 글(spanText 와 같은 꼴) */
export function downText(b: Pick<BootView, 'prevAliveAt' | 'startedAt' | 'downMs'>): string {
  const L = t().admin.ops;
  if (b.downMs === null || !b.prevAliveAt) return L.noPrev;
  return L.downFor(spanText(b.prevAliveAt, b.startedAt));
}
export function envRowText(r: EnvRow): string {
  const L = t().admin.ops;
  return `${r.present ? L.present : L.absent} · ${r.want === 'present' ? L.wantPresent : L.wantAbsent}`;
}
export function depsText(d: DepsView): string {
  const L = t().admin.ops;
  const pkg = d.dir === 'package';
  const state = (pkg ? L.pkgFilesState : L.depsState)[d.state] ?? d.state;
  if (d.state !== 'mismatch' && d.state !== 'drift') return state;
  const counts = pkg ? L.pkgFilesCounts(d.missing, d.mismatched, d.extra) : L.depsCounts(d.missing, d.mismatched, d.extra);
  return `${state} · ${counts}${d.sample.length ? ` · ${d.sample.join(', ')}` : ''}`;
}

// ── 저장 공간 ──
export function groupText(g: FileGroup | null, line: (n: number, size: string, oldest: string) => string, none: string): string {
  if (!g || g.count === 0) return none;
  return line(g.count, formatBytes(g.bytes), g.oldestAt ? fmtDate(g.oldestAt) : '—');
}
/** 막대 너비(0 ~ 100) — 상한이 0 이하면 100(찼다로 본다 · filesView usageRatio 와 같은 뜻) */
export function barPct(used: number, limit: number): number {
  if (!(limit > 0)) return 100;
  return Math.round(Math.min(1, Math.max(0, used / limit)) * 100);
}
export function diskText(d: NonNullable<StorageView['disk']>): string {
  return t().admin.storage.diskLine(formatBytes(d.freeBytes), formatBytes(d.totalBytes), d.totalBytes > 0 ? Math.round((d.freeBytes / d.totalBytes) * 100) : 0);
}
export function scanText(s: ImageScan): string {
  return t().admin.storage.scanResult(s.orphans, s.onlyOldVersions, s.brokenRefs);
}

// ── 세션 목록(접속 기기와 같은 자료) ──
export interface SessionRow {
  key: string;
  ip: string;
  hubPc: boolean;
  loopback: boolean;
  kind: ClientView['kind'];
  name: string;
  agentId: string | null;
  auth: string;
  startedAt: string;
  lastReqAt: string;
  reqCount: number;
  openStreams: number;
}
/** 주소 × 클라이언트로 묶인 응답을 세션 한 줄씩으로 — 마지막 요청이 늦은 것부터 · hidden = 클라이언트마다 상한에 걸려 안 실린 열린 세션 수 */
export function sessionRows(d: DevicesResponse | null): { rows: SessionRow[]; hidden: number; open: number } {
  if (!d) return { rows: [], hidden: 0, open: 0 };
  const rows: SessionRow[] = [];
  let hidden = 0;
  for (const dev of d.devices)
    for (const c of dev.clients) {
      hidden += Math.max(0, c.open - c.sessions.length);
      for (const s of c.sessions)
        rows.push({
          key: `${dev.ip}|${c.kind}|${c.name}|${s.ref}`,
          ip: dev.ip,
          hubPc: dev.hubPc,
          loopback: dev.loopback,
          kind: c.kind,
          name: c.name,
          agentId: s.agentId,
          auth: s.auth,
          startedAt: s.startedAt,
          lastReqAt: s.lastReqAt,
          reqCount: s.reqCount,
          openStreams: s.openStreams,
        });
    }
  rows.sort((a, b) => b.lastReqAt.localeCompare(a.lastReqAt) || a.key.localeCompare(b.key));
  return { rows, hidden, open: d.totals.openSessions };
}
/** 쉰 시간 — 마지막 요청부터 지금까지 */
export function idleText(lastReqAt: string, nowMs: number): string {
  return spanText(lastReqAt, new Date(Math.max(nowMs, Date.parse(lastReqAt) || 0)).toISOString());
}

// ── 허브 전체 히스토리 ──
/** 워크스페이스 거르개 값 — '' = 전부 · HUB_WS = 워크스페이스 없는 줄(허브 알림 · 기동 · DB 이동) */
export const HUB_WS = '\u0000hub';
export interface HubFilter {
  kind: HistoryKind | '';
  workspace: string;
}
export function filterHubLines(lines: readonly HubHistoryLine[], f: HubFilter): HubHistoryLine[] {
  const byKind = filterLines(lines, { kind: f.kind }) as HubHistoryLine[];
  if (!f.workspace) return byKind;
  return byKind.filter((l) => (f.workspace === HUB_WS ? l.workspace === null : l.workspace === f.workspace));
}
/** 워크스페이스 거르개의 고를 것 — 그날 줄이 있는 워크스페이스만(수와 함께 · 이름 차례) + 허브 줄이 있으면 맨 뒤 */
export function workspaceOptions(lines: readonly HubHistoryLine[]): Array<{ value: string; label: string; n: number }> {
  const n = new Map<string, number>();
  let hub = 0;
  for (const l of lines) {
    if (l.workspace === null) hub++;
    else n.set(l.workspace, (n.get(l.workspace) ?? 0) + 1);
  }
  const out = [...n].sort(([a], [b]) => a.localeCompare(b)).map(([w, c]) => ({ value: w, label: w, n: c }));
  if (hub > 0) out.push({ value: HUB_WS, label: t().admin.history.wsHub, n: hub });
  return out;
}

// ── 2단계 — 오늘 · 흐름 · 위 열 ──
export interface TodayCell {
  key: 'mcp' | 'rest' | 'errors' | 'warns';
  label: string;
  value: number | null;
}
/** "오늘" 칸 넷 — 이용(MCP 호출 · REST 요청) · 오류(error + critical) · 경고. 자료가 아직 없으면 값 null.
 *  판정은 칸마다 짜지 않는다 — 칸 머리의 알약 하나 = 서버의 issues.today.tone(문턱은 서버 issueTone 한 곳) */
export function todayCells(u: UsageView | null, i: IssuesView | null): TodayCell[] {
  const L = t().admin.stats;
  return [
    { key: 'mcp', label: L.mcp, value: u ? u.today.mcp : null },
    { key: 'rest', label: L.rest, value: u ? u.today.rest : null },
    { key: 'errors', label: L.errors, value: i ? i.today.error + i.today.critical : null },
    { key: 'warns', label: L.warns, value: i ? i.today.warn : null },
  ];
}

export interface FlowRow {
  key: 'mcp' | 'rest' | 'errors' | 'warns';
  label: string;
  total: number;
  max: number;
  days: Array<{ date: string; n: number; pct: number }>;
}
/** 막대 높이(0 ~ 100) — 그 줄의 가장 큰 날 대비 · 0 이 아닌 날은 적어도 4(보이게) · 줄마다 따로(축 하나에 두 척도를 섞지 않는다) */
export function barHeights(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  if (max <= 0) return values.map(() => 0);
  return values.map((v) => (v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 0));
}
/** 흐름 줄 넷 — 이용 둘은 usage.series · 오류 · 경고 둘은 issues.series(같은 기간 · 날짜로 맞춘다 · 없는 날 = 0) */
export function flowRows(u: UsageView | null, i: IssuesView | null): FlowRow[] {
  const L = t().admin.stats;
  const dates = (u?.series ?? i?.series ?? []).map((d) => d.date);
  const um = new Map((u?.series ?? []).map((d) => [d.date, d]));
  const im = new Map((i?.series ?? []).map((d) => [d.date, d]));
  const row = (key: FlowRow['key'], label: string, pick: (date: string) => number): FlowRow => {
    const vals = dates.map(pick);
    const pct = barHeights(vals);
    return { key, label, total: vals.reduce((a, b) => a + b, 0), max: Math.max(0, ...vals), days: dates.map((date, k) => ({ date, n: vals[k], pct: pct[k] })) };
  };
  return [
    row('mcp', L.mcp, (d) => um.get(d)?.mcp ?? 0),
    row('rest', L.rest, (d) => um.get(d)?.rest ?? 0),
    row('errors', L.errors, (d) => (im.get(d)?.error ?? 0) + (im.get(d)?.critical ?? 0)),
    row('warns', L.warns, (d) => im.get(d)?.warn ?? 0),
  ];
}
/** 날짜 짧게 — MM-DD */
export const dayShort = (date: string) => date.slice(5);
/** 에이전트 이름 — null = 모름(호출자 칸도 세션 신원도 없던 호출) */
export function agentText(a: string | null): string {
  return a ?? t().admin.stats.agentUnknown;
}
/** 주소 끝자리 + 허브 PC 표시 */
export function clientText(c: ClientCount): string {
  return c.loopback ? `${c.tail} · ${t().admin.stats.loopback}` : c.tail;
}
/** 위 열 밖 수 — 0 이면 null */
export function moreText(n: number): string | null {
  return n > 0 ? t().admin.stats.moreN(n) : null;
}

/** 갱신 시각 글 */
export function updatedText(ms: number | null): string {
  return ms === null ? '—' : localShort(new Date(ms).toISOString());
}
export const num = (n: number) => fmtNum(n);
