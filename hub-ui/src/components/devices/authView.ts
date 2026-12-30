// 접속 기기 탭의 MCP 로그인 칸(2a-1 ⑤ · docs/DESIGN-auth-2a-1.md 8 절) — 서버 응답 모양(src/auth/oauth/dashboard.ts 의 뷰)과 표시 규칙. 순수 함수만.
// ⚠️ 키 이름은 서버 인터페이스와 짝이다 — test/devices-view.test.tsx 가 서버 소스를 텍스트로 읽어 대조한다(BE 를 import 하면 DB 가 열린다).
// ⛔ 번호(새 브라우저 화면의 두 자리)는 서버가 이 목록에 안 싣는다 — 사람이 새 브라우저 화면을 보고 넣는다(P8).
// 글 = 사전(i18n/ko/devices.ts view) — 함수 안에서 부를 때마다 지금 언어.
import { t } from '../../i18n';

export interface WaitingView {
  id: string;
  kind: 'browser' | 'pair';
  ip: string;
  ua: string | null;
  /** 짝짓기만 — 머신이 밝힌 이름 · 주인(자기신고) */
  name: string | null;
  owner: string | null;
  createdAt: string;
  expiresAt: string;
}
/** 스크립트 토큰 한 줄(2a-2 ⑥ · 서버 ScriptTokenView) — note · issuedAgent 는 자기신고 */
export interface ScriptTokenView {
  id: string;
  note: string | null;
  issuedAgent: string | null;
  issuedIp: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  lastIp: string | null;
  openSessions: number;
}
export interface FamilyView {
  id: string;
  clientName: string | null;
  /** 자기신고 이름이 알려진 다리 이름과 같을 때만 그 키('mcp-remote') · 아니면 칸 없음 — 이름이 같을 뿐 확인한 것이 아니다(서버 client-names.ts) */
  clientNameMatch?: string;
  clientKind: string;
  startedAt: string;
  /** 끝 = min(쉬는 시계 출발점 + 24시간, 상한) — 흐르는 숫자(11-07 F2) */
  endsAt: string;
  /** 상한 — [연장]이 못 넘는 선(옛 로그인 = 로그인 + 24시간) */
  capAt: string;
  /** 끝이 상한이다 — [연장] 단추가 꺼진다 */
  atCap: boolean;
  lastCallAt: string | null;
  /** 마지막 [연장](대시보드 · 사람) */
  extendedAt: string | null;
  lastRefreshAt: string | null;
  startIp: string | null;
  lastIp: string | null;
  openSessions: number;
  endingSoon: boolean;
  scriptTokens: ScriptTokenView[];
}
/** 셸 쓰기 하루 셈(2a-2 ③ · 서버 ShellDailyView) — 경로 × 머리 갈래 × 주소 */
export interface ShellDailyView {
  day: string;
  route: string;
  kind: string;
  ip: string;
  requests: number;
}
/** 읽기 셋 하루 셈(3단계 ① · 서버 src/auth/oauth/dashboard.ts ReadDailyView) — route = inbox | machines | machine */
export type ReadDailyView = ShellDailyView;
export interface DeviceTokenView {
  id: string;
  name: string;
  ownerLabel: string | null;
  boundIp: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  lastIp: string | null;
  expired: boolean;
  endingSoon: boolean;
  openSessions: number;
}
export interface BrowserView {
  ref: string;
  label: string | null;
  approvedVia: string;
  approvedAt: string;
  lastSeenAt: string | null;
  ip: string | null;
  current: boolean;
}
export interface DailyView {
  day: string;
  kind: string;
  ip: string;
  client: string;
  sessions: number;
}
/** 경고판 한 줄(2a-2 ⑤ · 서버 src/auth/oauth/dashboard.ts NoticeView · src/auth/notices.ts) — 화면은 ⑥ · open = 풀림 · 확인 전 · toAgents = agents are still to hear of it */
export interface NoticeView {
  id: string;
  kind: string;
  targetKind: string;
  targetRef: string;
  severity: string;
  text: string;
  createdAt: string;
  resolvedAt: string | null;
  ackedAt: string | null;
  ackedBy: string | null;
  open: boolean;
  toAgents: boolean;
}
export interface AuthOverview {
  now: string;
  thisBrowserApproved: boolean;
  /** 경고판 — 열린 것 전부 + 지난 하루에 닫힌 것(새것부터 · 50) */
  notices: NoticeView[];
  waiting: WaitingView[];
  families: FamilyView[];
  deviceTokens: DeviceTokenView[];
  browsers: BrowserView[];
  days: string[];
  daily: DailyView[];
  /** 셸 쓰기 — days 와 같은 사흘 */
  shellDaily: ShellDailyView[];
  /** 읽기 셋(inbox · 머신 읽기 둘 · 3단계 ①) — days 와 같은 사흘 · 옛 서버엔 없다 */
  readDaily?: ReadDailyView[];
}

/** 인증 바뀜의 표 이름(`changed { tables: ['auth'] }`) — 서버 src/auth/auth-changes.ts 의 AUTH_CHANGE_LABEL 과 같다(시험이 대조) ·
 *  구독은 라벨 없이(null) 이 표를 듣는다 — 옛 구독은 이것을 라벨로도 써서 연결을 하나 더 열었다(11-14 #2211 대시보드-8) */
export const AUTH_CHANGE_LABEL = 'auth';

/** 세션 인증 갈래 배지 글(접속 기기 카드의 세션 줄) */
export function authBadge(kind: string): string {
  const L = t().devices.view.badge;
  switch (kind) {
    case 'oauth':
      return L.oauth;
    case 'device':
      return L.device;
    case 'script':
      return L.script;
    case 'ops':
      return L.ops;
    default:
      return L.none;
  }
}

const BADGE_ORDER = ['none', 'oauth', 'device', 'script', 'ops'] as const;
export type BadgeKind = (typeof BADGE_ORDER)[number];
export interface AuthBadgeCount {
  kind: BadgeKind;
  label: string;
  n: number;
  /** 인증 없음 = 노랑(2a-3 에서 막힐 세션) */
  warn: boolean;
}

/** 주소 카드 클라이언트 줄의 인증 배지(11-09 개편) — 열린 세션들의 갈래를 묶어 센다 · 인증 없음 먼저 · 없는 갈래는 뺀다 ·
 *  모르는 갈래는 authBadge 와 같이 인증 없음으로(배지 글과 수가 어긋나지 않게) · 서버는 클라이언트당 세션 100 까지 싣는다 */
export function authBadgeCounts(sessions: ReadonlyArray<{ auth: string }>): AuthBadgeCount[] {
  const n = new Map<BadgeKind, number>();
  for (const s of sessions) {
    const k: BadgeKind = (BADGE_ORDER as readonly string[]).includes(s.auth) ? (s.auth as BadgeKind) : 'none';
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return BADGE_ORDER.filter((k) => n.has(k)).map((k) => ({ kind: k, label: authBadge(k), n: n.get(k) ?? 0, warn: k === 'none' }));
}

// 브라우저 · 시스템 꼴 — 순서가 뜻이다: Edge · Opera 는 Chrome 꼴을, Chrome 은 Safari 꼴을 같이 싣는다 · Android 는 Linux 를, iPhone 은 Mac OS X 를 싣는다
const BROWSERS: ReadonlyArray<[string, RegExp]> = [
  ['Edge', /\bEdg(?:e|A|iOS)?\/(\d+)/],
  ['Opera', /\bOPR\/(\d+)/],
  ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /\bVersion\/(\d+(?:\.\d+)?)\b.*\bSafari\//],
];
const SYSTEMS: ReadonlyArray<[string, RegExp]> = [
  ['Android', /\bAndroid\b/],
  ['iPhone', /\biPhone\b/],
  ['iPad', /\biPad\b/],
  ['Windows', /\bWindows\b/],
  ['Mac', /\bMacintosh\b|\bMac OS X\b/],
  ['Linux', /\bLinux\b|\bX11\b/],
];

/** User-Agent → "Chrome 130 · Windows"(11-09 · 승인된 브라우저 · 기다리는 새 브라우저 · 대시보드 로그인) — 아무것도 못 알아보면 null(화면은 글 그대로 줄여서) */
export function browserName(ua: string | null | undefined): string | null {
  if (!ua) return null;
  let browser: string | null = null;
  for (const [name, re] of BROWSERS) {
    const m = re.exec(ua);
    if (m) {
      browser = `${name} ${m[1]}`;
      break;
    }
  }
  const system = SYSTEMS.find(([, re]) => re.test(ua))?.[0] ?? null;
  if (browser && system) return `${browser} · ${system}`;
  return browser ?? system;
}

/** 기다리는 요청 둘째 줄 — 새 브라우저 = 브라우저 이름(User-Agent 풀이) · 짝짓기 = 그 머신이 밝힌 머신 이름 · 주인(자기신고 — 노트북 이름이 아니다) */
export function waitingSub(w: Pick<WaitingView, 'kind' | 'ua' | 'name' | 'owner'>): string {
  const L = t().devices.view;
  if (w.kind === 'pair') return L.pairSub(w.name ?? L.noName, w.owner ? ` · ${w.owner}` : '');
  return browserName(w.ua) ?? (w.ua ? w.ua.slice(0, 60) : L.unknownBrowser);
}

/** 할 일 수(11-09 개편 머리) — 기다리는 요청 + 열린 high 알림(머리 띠 · 탭 배지와 같은 기준 · openNoticeCount) */
export function todoCount(waiting: ReadonlyArray<unknown>, notices: ReadonlyArray<Pick<NoticeView, 'open' | 'severity'>>): number {
  return waiting.length + openNoticeCount(notices);
}

/** 경고판 줄 꼴 — high = 빨강 · 보통 · 닫힘 = 흐리게(지난 하루에 닫힌 것) */
export function noticeTone(n: Pick<NoticeView, 'open' | 'severity'>): 'high' | 'normal' | 'closed' {
  if (!n.open) return 'closed';
  return n.severity === 'high' ? 'high' : 'normal';
}

/** 사흘 0 — 오늘 · 어제 · 그제가 모두 0 · 날이 셋에 못 미치면 아니다(2a-3 막기 전 기준) */
export function threeDaysZero(values: ReadonlyArray<number>): boolean {
  return values.length >= 3 && values.every((v) => v === 0);
}

export interface Readiness {
  /** MCP 인증 없는 세션(하루 셈) 사흘 0 */
  mcp: boolean;
  /** 토큰 없는 셸 쓰기 사흘 0 */
  shell: boolean;
  ready: boolean;
}

/** 2a-3 준비(11-09 지표) — 인증 없는 MCP 세션 · 토큰 없는 셸 쓰기가 둘 다 사흘 0 이어야 준비 */
export function readiness(daily: ReadonlyArray<Pick<DayKindTotal, 'none'>>, shell: ReadonlyArray<Pick<ShellDayTotal, 'none'>>): Readiness {
  const mcp = threeDaysZero(daily.map((d) => d.none));
  const sh = threeDaysZero(shell.map((d) => d.none));
  return { mcp, shell: sh, ready: mcp && sh };
}

/** 지표의 "MCP 인증 없음"이 무엇을 세나 — 주소 카드 배지와 다른 값이라 화면에 밝힌다(11-09 개편) · 부를 때의 언어(상수 글 → 함수 · 다국어 1단계) */
export const DAILY_COUNT_NOTE = (): string => t().devices.view.dailyCountNote;

/** 출처 막대의 비율(11-09 지표) — 앞 top 개는 저마다 · 나머지는 하나로 · 합이 0 이면 빈 목록 */
export function shareBar(counts: ReadonlyArray<number>, top = 4): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return [];
  const head = counts.slice(0, top).map((c) => c / total);
  const rest = counts.slice(top).reduce((a, b) => a + b, 0);
  return rest > 0 ? [...head, rest / total] : head;
}

/** 대시보드 로그인 줄 — 먼저 닿는 끝의 풀이(쉬면 끝 · 상한 · 시각은 부른 쪽이 꼴을 맞춘다) */
export function loginEndNote(kind: 'idle' | 'absolute', at: string): string {
  const L = t().devices.view;
  return kind === 'idle' ? L.idleFirst(at) : L.capFirst(at);
}

/** 승인된 브라우저의 승인 방식(approved_via) → 사람 말 */
export function approvedViaText(via: string): string {
  const L = t().devices.view;
  return via === 'code' ? L.viaCode : L.viaNumber;
}

/**
 * MCP 클라이언트 종류(oauth_clients.kind = 돌아갈 곳의 꼴 · 허브가 본 값) → 사람 말(사전). cli = 돌아갈 곳이 루프백 http — 터미널 claude 와
 * 데스크톱 앱의 mcp-remote 다리("MCP CLI Proxy" · 0.16.5 = http://127.0.0.1:<포트>/oauth/callback)가 같은 꼴이라 가를 수 없다(11-14 후속 ① —
 * 옛 글 'CLI' 는 사전 밖 · 터미널로만 읽혔다). 라벨 = 허용 화면(src/auth/oauth/approve.ts)의 글 머리 · 괄호 안은 툴팁(clientKindTitle — 칸이 좁다).
 */
export function clientKindText(kind: string): string {
  const L = t().devices.view;
  return kind === 'app' ? L.kindApp : kind === 'cli' ? L.kindCli : L.kindOther;
}

/** 종류 칸의 툴팁 — cli 만(무엇이 이 꼴인가) · 다른 갈래는 없음 */
export function clientKindTitle(kind: string): string | undefined {
  return kind === 'cli' ? t().devices.view.kindCliTitle : undefined;
}

/**
 * MCP 로그인 줄의 클라이언트 이름(11-14) — 서버가 알려진 다리 이름과 같다고 한 것(clientNameMatch)은 알아볼 이름(text) + 원래 이름 작은 글(self) ·
 * 툴팁(title) · 아니면 등록한 이름 그대로(self · title 없음 — 예전과 같은 줄) · 이름이 없으면 null. 사전에 없는 키도 원래 이름 그대로.
 */
export function clientNameView(f: Pick<FamilyView, 'clientName' | 'clientNameMatch'>): { text: string; self: string | null; title: string | undefined } | null {
  if (!f.clientName) return null;
  const L = t().devices.view;
  const table: Record<string, string | undefined> = L.knownClient;
  const known = f.clientNameMatch ? table[f.clientNameMatch] : undefined;
  if (!known) return { text: f.clientName, self: null, title: undefined };
  return { text: known, self: L.selfName(f.clientName), title: L.knownClientTitle(f.clientName) };
}

/** 남은 시간 — "3시간 12분 남음" · "12분 남음" · "끝남" */
export function leftText(untilIso: string, now: number): string {
  const L = t().devices.view;
  const ms = Date.parse(untilIso) - now;
  if (!(ms > 0)) return L.ended;
  const min = Math.floor(ms / 60_000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return L.leftDays(d, h);
  if (h > 0) return L.leftHours(h, m);
  return L.leftMinutes(Math.max(1, m));
}

/** MCP 로그인 줄의 끝 1시간 안 풀이(11-07 F2) — 쉬어서 끝나면 [연장] · 상한이면 다시 로그인 · 1시간 밖이면 null */
export function familyEndNote(f: Pick<FamilyView, 'atCap' | 'endingSoon'>): string | null {
  if (!f.endingSoon) return null;
  const L = t().devices.view;
  return f.atCap
    ? L.endSoonCap
    : L.endSoonIdle;
}

/** [연장] 단추를 끄는 까닭 — 상한에 닿았으면(그 기기에서 다시 로그인) · 켜면 null */
export function familyExtendBlocked(f: Pick<FamilyView, 'atCap'>): string | null {
  return f.atCap ? t().devices.view.extendBlocked : null;
}

/** 머리 띠 · 탭 배지 글 — 0 이면 null */
export function waitingBandText(count: number): string | null {
  if (count <= 0) return null;
  return t().devices.view.waitingBand(count);
}

/** 기다리는 요청 한 줄의 머리 — 새 브라우저 · 짝짓기(이름 · 주인은 그 머신이 밝힌 값) */
export function waitingTitle(w: Pick<WaitingView, 'kind' | 'ip' | 'name' | 'owner'>): string {
  const L = t().devices.view;
  if (w.kind === 'pair') return L.pairTitle(w.name ?? '?', w.owner ? ` · ${w.owner}` : '', w.ip);
  return L.browserTitle(w.ip);
}

/** 허용 · 거절을 보낼 곳 */
export function decidePath(w: Pick<WaitingView, 'kind' | 'id'>): string {
  return w.kind === 'pair' ? `/auth/pairings/${w.id}` : `/auth/approvals/${w.id}`;
}

/** 브라우저 알림을 낼까 — 기다리는 수가 늘었을 때만(처음 읽은 값은 알리지 않는다) */
export function shouldNotify(prev: number | null, next: number): boolean {
  return prev !== null && next > prev;
}

export interface DayKindTotal {
  day: string;
  none: number;
  oauth: number;
  device: number;
  ops: number;
  script: number;
}

const SESSION_KINDS = ['none', 'oauth', 'device', 'ops', 'script'] as const;

/** 날짜마다 갈래별 세션 합(오늘 먼저) — 2a-3 끝 기준 "인증 없는 세션 사흘 0" 을 숫자로 */
export function dailyTotals(days: string[], daily: DailyView[]): DayKindTotal[] {
  return days.map((day) => {
    const t: DayKindTotal = { day, none: 0, oauth: 0, device: 0, ops: 0, script: 0 };
    for (const r of daily) if (r.day === day && (SESSION_KINDS as readonly string[]).includes(r.kind)) t[r.kind as (typeof SESSION_KINDS)[number]] += r.sessions;
    return t;
  });
}

export interface ShellDayTotal {
  day: string;
  none: number;
  script: number;
  device: number;
  invalid: number;
  other: number;
  /** 허브 PC 직접 + 운영 토큰(2a-3 · 서버 src/auth/principal.ts shellAuthOf) */
  ops: number;
}

const SHELL_KINDS = ['none', 'script', 'device', 'invalid', 'other', 'ops'] as const;

/** 날짜마다 셸 쓰기 머리 갈래별 합(오늘 먼저 · 2a-2 ③) — 2a-3 끝 기준 "토큰 없는 셸 쓰기 사흘 0" */
export function shellTotals(days: string[], rows: ShellDailyView[]): ShellDayTotal[] {
  return days.map((day) => {
    const t: ShellDayTotal = { day, none: 0, script: 0, device: 0, invalid: 0, other: 0, ops: 0 };
    for (const r of rows) if (r.day === day && (SHELL_KINDS as readonly string[]).includes(r.kind)) t[r.kind as (typeof SHELL_KINDS)[number]] += r.requests;
    return t;
  });
}

/** 토큰 없는 셸 쓰기의 주소 · 경로(그 기간 합 · 많은 순) — 옮길 스크립트 목록 */
export function untokenedShellSources(rows: ShellDailyView[]): Array<{ ip: string; route: string; requests: number }> {
  const m = new Map<string, { ip: string; route: string; requests: number }>();
  for (const r of rows) {
    if (r.kind !== 'none') continue;
    const k = `${r.ip}\u0000${r.route}`;
    const cur = m.get(k) ?? { ip: r.ip, route: r.route, requests: 0 };
    cur.requests += r.requests;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b.requests - a.requests || a.ip.localeCompare(b.ip) || a.route.localeCompare(b.route));
}

export interface ReadDayTotal {
  day: string;
  none: number;
  script: number;
  device: number;
  /** 대시보드 쿠키 */
  session: number;
  /** 허브 PC 직접 · 머리 없음(운영 예외 — 잠금 확인 · 배포) */
  hub_pc: number;
  ops: number;
  invalid: number;
  other: number;
}

const READ_KINDS = ['none', 'script', 'device', 'session', 'hub_pc', 'ops', 'invalid', 'other'] as const;

/** 날짜마다 읽기 셋 머리 갈래별 합(오늘 먼저 · 3단계 ①) — ② 강제 전에 "토큰 없음"이 0 인지 본다 */
export function readTotals(days: string[], rows: ReadonlyArray<ReadDailyView>): ReadDayTotal[] {
  return days.map((day) => {
    const t: ReadDayTotal = { day, none: 0, script: 0, device: 0, session: 0, hub_pc: 0, ops: 0, invalid: 0, other: 0 };
    for (const r of rows) if (r.day === day && (READ_KINDS as readonly string[]).includes(r.kind)) t[r.kind as (typeof READ_KINDS)[number]] += r.requests;
    return t;
  });
}

/** 토큰 없는 읽기의 주소 · 경로(그 기간 합 · 많은 순) — ② 전에 옮길 쪽 · 셸 쓰기 출처와 같은 꼴 */
export function untokenedReadSources(rows: ReadonlyArray<ReadDailyView>): Array<{ ip: string; route: string; requests: number }> {
  return untokenedShellSources(rows as ShellDailyView[]);
}

/** 경고판 알림 종류(서버 src/auth/notices.ts NoticeKind) → 사람 말 */
export function noticeKindText(kind: string): string {
  const L = t().devices.view.notice;
  switch (kind) {
    case 'login_ended':
      return L.loginEnded;
    case 'ending_soon':
      return L.endingSoon;
    case 'new_device':
      return L.newDevice;
    case 'reuse':
      return L.reuse;
    case 'other_ip':
      return L.otherIp;
    case 'agent_two_devices':
      return L.agentTwoDevices;
    case 'not_returned':
      return L.notReturned;
    case 'blocked_conn':
      return L.blockedConn;
    default:
      return kind;
  }
}

/** 열린 경고판 알림 수(머리 띠 · 탭 배지 · 브라우저 알림) — high 만(에이전트에게 싣는 것과 같은 기준) */
export function openNoticeCount(notices: ReadonlyArray<Pick<NoticeView, 'open' | 'severity'>>): number {
  return notices.filter((n) => n.open && n.severity === 'high').length;
}

/** 경고판 머리 띠 글 — 0 이면 null */
export function noticeBandText(count: number): string | null {
  if (count <= 0) return null;
  return t().devices.view.noticeBand(count);
}

/** 인증 없는 세션의 주소 · 클라이언트(그 기간 합 · 많은 순) — 옮길 머신 목록 */
export function unauthenticatedSources(daily: DailyView[]): Array<{ ip: string; client: string; sessions: number }> {
  const m = new Map<string, { ip: string; client: string; sessions: number }>();
  for (const r of daily) {
    if (r.kind !== 'none') continue;
    const k = `${r.ip}\u0000${r.client}`;
    const cur = m.get(k) ?? { ip: r.ip, client: r.client, sessions: 0 };
    cur.sessions += r.sessions;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b.sessions - a.sessions || a.ip.localeCompare(b.ip));
}
