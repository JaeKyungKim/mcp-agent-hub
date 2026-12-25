// 메인 화면(Flow 탭) — 서버 응답 꼴 · 표시 규칙(순수 · React 없음 · 시험 test/main-view.test.ts).
//
// 서버 = src/flow/{now,threads,history}.ts(본문 없음) · 본문 = GET /messages/:id · /threads/:id(src/messaging/read-one.ts).
// ⚠️ 응답 꼴이 갈라지면 화면이 조용히 '—' 로 채워진다 → 시험이 서버 소스의 인터페이스 키를 글로 읽어 이 파일과 대조한다.
// "N분째" · 30분 거르기는 **여기서** 계산한다 — 서버 응답이 시계를 안 읽어야 변경 토큰이 걸린다(src/flow/CLAUDE.md).
import { claimBadge, type HolderView, type MachineSummary } from '../machines/machinesView';
import { stateLabel, type StatusCatalog } from '../reports/statusView';
import { liveTable, t } from '../../i18n';

/** 이 파일의 글 — 지금 언어의 사전(i18n/ko/main.ts view · 부를 때마다 읽는다 · 함수 안의 지역 이름 t 와 겹치지 않게) */
const V = () => t().main.view;

// ── 서버 응답 ───────────────────────────────────────────────────────────
export interface NowQuestion {
  id: number;
  from: string | null;
  to: string[];
  at: string | null;
  fromWorkspace: string | null;
  cross: boolean;
}
export interface NowHandoff {
  id: number;
  toRole: string;
  from: string | null;
  at: string | null;
}
export interface NowOffline {
  agentId: string;
  pending: number;
  lastSeen: string | null;
}
export interface NowReport {
  name: string;
  title: string | null;
  reportId: number;
  setAt: string;
  setBy: string;
  decider: string | null;
}
export interface NowView {
  workspace: string;
  since: string;
  questionAfterMinutes: number;
  questions: NowQuestion[];
  handoffs: NowHandoff[];
  handoffsFolded: number;
  offline: { agents: number; messages: number; top: NowOffline[] };
  reports: NowReport[];
}

/** GET /waiting — what waits for the user in every workspace */
export interface WaitingReport {
  workspace: string;
  name: string;
  title: string;
  reportId: number;
  setAt: string;
  setBy: string;
  reason: string | null;
}
/** GET /waiting — a kanban card in review (src/flow/waiting.ts) */
export interface WaitingCard {
  workspace: string;
  cardId: number;
  title: string;
  holder: string | null;
  laneAt: string;
  /** set = the card proposes a drop */
  dropFrom?: string | null;
}
export interface UserWaiting {
  reports: WaitingReport[];
  /** absent from an older hub */
  cards?: WaitingCard[];
}

export interface ThreadView {
  id: number;
  messageIds: number[];
  people: string[];
  count: number;
  open: boolean;
  openQuestions: number[];
  firstAt: string | null;
  lastAt: string | null;
  firstReplyAt: string | null;
  before: number | null;
  cross: boolean;
  types: Record<string, number>;
}
export interface DayInfo {
  workspace: string;
  date: string;
  prevDate: string;
  nextDate: string | null;
  today: boolean;
}
export interface ThreadsResponse extends DayInfo {
  messages: number;
  threads: ThreadView[];
}

export type HistoryLine =
  | { kind: 'message'; at: string; id: number; from: string | null; to: string[]; type: string; ref: number | null; cross: boolean; fromWorkspace: string | null; threadId: number | null }
  | { kind: 'notice'; at: string; sender: string; to: string[]; ids: number[] }
  | { kind: 'report'; at: string; id: number; agentId: string | null; name: string | null; title: string; version: number | null }
  | { kind: 'report_status'; at: string; name: string; actor: string; via: string; before: string | null; after: string | null; reportId: number }
  | { kind: 'entry'; at: string; id: number; entryKind: string; from: string | null; toRole: string }
  | { kind: 'entry_ack'; at: string; id: number; entryKind: string; by: string | null; toRole: string }
  | {
      kind: 'machine';
      at: string;
      claimId: string;
      machine: string;
      agentId: string;
      mode: string;
      status: string;
      endReason: string | null;
      requestedAt: string;
      grantedAt: string | null;
      endedAt: string | null;
      extended: number;
      carried: boolean;
    }
  | { kind: 'file'; at: string; fileId: string; name: string; scope: string; version: number; by: string }
  | { kind: 'agent'; at: string; agentId: string }
  | { kind: 'context'; at: string; key: string; what: 'changed' | 'overwritten' | 'patched' | 'deleted' }
  | { kind: 'hub_boot'; at: string; commit: string | null; dirty: boolean | null; boot: string; version: string | null; prevAliveAt: string | null }
  | { kind: 'migration'; at: string; name: string };
export type HistoryKind = HistoryLine['kind'];
export interface HistoryResponse extends DayInfo {
  lines: HistoryLine[];
  counts: Record<string, number>;
  truncated: boolean;
  skipped: string[];
}

/** 왼쪽 목록 — GET /agents?workspace= 의 칸 중 쓰는 것 */
export interface AgentRow {
  id: string;
  status: string | null;
  lastSeen: string | null;
  role: string | null;
  unreadCount?: number;
}

/** 본문 — GET /messages/:id · /threads/:id 의 메시지 하나 */
export interface MessageFull {
  id: number;
  from: string | null;
  fromWorkspace: string | null;
  isDirect: boolean;
  system: boolean;
  type: string;
  refMsgId: number | null;
  createdAt: string | null;
  targets: Array<{ agentId: string | null; workspace: string | null; status: string | null }>;
  content: string;
  contentSize: number;
  threadId?: number | null;
}
export interface ThreadFull {
  workspace: string;
  date: string;
  thread: ThreadView;
  truncated: boolean;
  before: MessageFull[];
  messages: MessageFull[];
}

// ── 표시 규칙 ───────────────────────────────────────────────────────────
const MIN = 60_000;

/** 그 시각부터 지금까지 — "방금" · "12분째" · "3시간째" · "2일째"(못 읽으면 —) */
export function ageText(iso: string | null, now: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '—';
  const m = Math.max(0, Math.floor((now - t) / MIN));
  const L = V();
  if (m < 1) return L.justNow;
  if (m < 60) return L.ageMin(m);
  if (m < 48 * 60) return L.ageHour(Math.floor(m / 60));
  return L.ageDay(Math.floor(m / (24 * 60)));
}

/** 두 시각 사이 — "4분" · "1시간 5분" · "2일 3시간"(하나라도 없으면 —) */
export function spanText(from: string | null, to: string | null): string {
  const [a, b] = [from ? Date.parse(from) : NaN, to ? Date.parse(to) : NaN];
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '—';
  const m = Math.round((b - a) / MIN);
  const L = V();
  if (m < 1) return L.spanUnderMin;
  if (m < 60) return L.spanMin(m);
  if (m < 48 * 60) return m % 60 ? L.spanHourMin(Math.floor(m / 60), m % 60) : L.spanHour(Math.floor(m / 60));
  const h = Math.floor(m / 60);
  return h % 24 ? L.spanDayHour(Math.floor(h / 24), h % 24) : L.spanDay(Math.floor(h / 24));
}

/** 브라우저 현지 "HH:MM" */
export function clock(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 워크스페이스 안에서는 앞의 `<워크스페이스>-` 를 떼어 보인다(다른 워크스페이스 ID 는 그대로) */
export function shortAgent(id: string | null, ws: string | null): string {
  if (!id) return '—';
  return ws && id.startsWith(`${ws}-`) ? id.slice(ws.length + 1) : id;
}

/**
 * 왼쪽 에이전트 목록의 순서(11-07 소유자 "에이전트 리스트 온라인이 위로 가도록") — status 가 online 인 것 먼저 · 그 안에서 마지막 활동(lastSeen)이
 * 최근인 것부터 · online 이 아닌 것(offline · 그 밖 모두)은 아래에서 같은 규칙 · 시각이 같거나 없으면 id 순(못 읽는 시각은 그 무리의 맨 아래).
 */
export function sortAgents<T extends Pick<AgentRow, 'id' | 'status' | 'lastSeen'>>(agents: readonly T[]): T[] {
  const seen = (a: T) => {
    const v = a.lastSeen ? Date.parse(a.lastSeen) : NaN;
    return Number.isFinite(v) ? v : -Infinity;
  };
  const byTime = (a: T, b: T) => {
    const [x, y] = [seen(a), seen(b)];
    return x === y ? 0 : y > x ? 1 : -1;
  };
  return [...agents].sort(
    (a, b) => Number(b.status === 'online') - Number(a.status === 'online') || byTime(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** 서버가 정한 기준(questionAfterMinutes) 뒤의 답 없는 질문만 — 오래 기다린 순서 */
export function waitingQuestions(now: NowView | null, nowMs: number): NowQuestion[] {
  if (!now) return [];
  const cut = now.questionAfterMinutes * MIN;
  return now.questions
    .filter((q) => {
      const t = q.at ? Date.parse(q.at) : NaN;
      return Number.isFinite(t) && nowMs - t >= cut;
    })
    .sort((a, b) => Date.parse(a.at ?? '') - Date.parse(b.at ?? ''));
}

/** 머신 잠금 · 줄 — 쥔 쪽이나 줄이 있는 머신만(허브 전역) · 이 워크스페이스가 쥔 것을 앞에 */
export interface LockRow {
  machine: string;
  holders: HolderView[];
  queueLength: number;
  mine: boolean;
}
export function lockRows(machines: readonly MachineSummary[] | null, ws: string | null): LockRow[] {
  return (machines ?? [])
    .filter((m) => m.holders.length > 0 || m.queueLength > 0)
    .map((m) => ({ machine: m.name, holders: m.holders, queueLength: m.queueLength, mine: m.holders.some((h) => h.workspace === ws) }))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.machine.localeCompare(b.machine));
}

/** 가운데 위 한 줄 — 무엇 · 언제부터 · 누르면 */
export interface WaitItem {
  key: string;
  kind: 'question' | 'handoff' | 'offline' | 'lock' | 'report';
  since: string | null;
  title: string;
  detail: string;
  target: Target;
}
/** 기다리는 것 전부 — **오래 기다린 순서**(기획 §02) · 7일 넘은 인계는 수만(folded) */
export function waitingItems(now: NowView | null, locks: readonly LockRow[], ws: string | null, nowMs: number): { items: WaitItem[]; folded: number } {
  const a = (id: string | null) => shortAgent(id, ws);
  const L = V();
  const items: WaitItem[] = [];
  for (const q of waitingQuestions(now, nowMs))
    items.push({
      key: `q${q.id}`,
      kind: 'question',
      since: q.at,
      title: L.question(q.id),
      detail: `${a(q.from)} → ${q.to.map(a).join(', ') || '—'}${q.fromWorkspace ? ` · ${L.dmFrom(q.fromWorkspace)}` : ''} · ${ageText(q.at, nowMs)}`,
      target: { kind: 'message', id: q.id },
    });
  for (const h of now?.handoffs ?? [])
    items.push({ key: `h${h.id}`, kind: 'handoff', since: h.at, title: L.handoff(h.id, h.toRole), detail: L.handoffWaiting(a(h.from), ageText(h.at, nowMs)), target: { kind: 'entry', id: h.id } });
  if (now && now.offline.messages > 0) {
    const seen = now.offline.top.map((t) => t.lastSeen).filter((x): x is string => !!x).sort();
    items.push({
      key: 'offline',
      kind: 'offline',
      since: seen[0] ?? null,
      title: L.offline(now.offline.agents, now.offline.messages),
      detail: now.offline.top
        .slice(0, 2)
        .map((t) => `${a(t.agentId)} ${t.pending}`)
        .join(' · '),
      target: { kind: 'tab', tab: 'explorer' },
    });
  }
  for (const l of locks) {
    const held = l.holders.map((h) => h.grantedAt).filter((x): x is string => !!x).sort();
    items.push({
      key: `m${l.machine}`,
      kind: 'lock',
      since: held[0] ?? null,
      title: L.machine(l.machine),
      detail: [
        ...l.holders.map((h) => L.holder(shortAgent(h.agentId, ws), h.mode, h.grantedAt ? spanText(h.grantedAt, new Date(nowMs).toISOString()) : '—')),
        l.queueLength ? L.queue(l.queueLength) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      target: { kind: 'tab', tab: 'machines' },
    });
  }
  for (const r of now?.reports ?? [])
    items.push({ key: `r${r.name}`, kind: 'report', since: r.setAt, title: L.awaiting(r.title ?? r.name), detail: `${ageText(r.setAt, nowMs)}${r.decider ? L.decider(r.decider === 'user' ? L.user : a(r.decider)) : ''}`, target: { kind: 'tab', tab: 'reports' } });
  const t = (x: WaitItem) => {
    const v = x.since ? Date.parse(x.since) : NaN;
    return Number.isFinite(v) ? v : Number.MAX_SAFE_INTEGER;
  };
  items.sort((x, y) => t(x) - t(y));
  return { items, folded: now?.handoffsFolded ?? 0 };
}

/** 줄기 — 열린 것 먼저 · 그다음 마지막 메시지가 새로운 것부터(서버 순서) */
export function sortThreads(threads: readonly ThreadView[]): ThreadView[] {
  return [...threads].sort((a, b) => Number(b.open) - Number(a.open));
}

/** 기다리는 것이 하나도 없나("기다리는 것 없음" 한 줄) */
export function nothingWaiting(now: NowView | null, nowMs: number, locks: readonly LockRow[]): boolean {
  if (!now) return locks.length === 0;
  return (
    waitingQuestions(now, nowMs).length === 0 &&
    now.handoffs.length === 0 &&
    now.handoffsFolded === 0 &&
    now.offline.messages === 0 &&
    now.reports.length === 0 &&
    locks.length === 0
  );
}

/** 왼쪽 목록의 작은 표시 셋 — 질문 대기(그 에이전트가 답할 질문 · 기다림과 같은 판정) · 잠금 · 안 읽음 n */
export interface AgentMarks {
  question: number;
  lock: boolean;
  unread: number;
}
export function agentMarks(agents: readonly AgentRow[], now: NowView | null, machines: readonly MachineSummary[] | null, nowMs: number): Map<string, AgentMarks> {
  const out = new Map<string, AgentMarks>();
  for (const a of agents) out.set(a.id, { question: 0, lock: false, unread: a.unreadCount ?? 0 });
  for (const q of waitingQuestions(now, nowMs))
    for (const to of q.to) {
      const m = out.get(to);
      if (m) m.question++;
    }
  for (const mc of machines ?? [])
    for (const h of mc.holders) {
      const m = out.get(h.agentId);
      if (m) m.lock = true;
    }
  return out;
}

// ── 히스토리 줄 ─────────────────────────────────────────────────────────
// 이름표 = 사전(i18n/ko/main.ts view) — 읽을 때마다 지금 언어(liveTable · 꼴은 예전 표 그대로)
export const TYPE_LABEL: Record<string, string> = liveTable((d) => d.main.view.typeLabel);
const SENDER_LABEL: Record<string, string> = liveTable((d) => d.main.view.senderLabel);
const CONTEXT_WHAT: Record<string, string> = liveTable((d) => d.main.view.contextWhat);

export const KIND_LABEL: Record<HistoryKind, string> = liveTable((d) => d.main.view.kindLabel);

/** 줄의 "누가" — 거르기 · 한 줄 머리 */
export function lineActor(l: HistoryLine): string | null {
  switch (l.kind) {
    case 'message':
      return l.from;
    case 'notice':
      return l.sender;
    case 'report':
      return l.agentId;
    case 'report_status':
      return l.actor;
    case 'entry':
      return l.from;
    case 'entry_ack':
      return l.by;
    case 'machine':
      return l.agentId;
    case 'file':
      return l.by;
    case 'agent':
      return l.agentId;
    default:
      return null; // 컨텍스트(고친 사람은 안 남는다) · 허브 기동 · DB 이동
  }
}

/**
 * 한 줄 — 본문은 없다(메시지는 누가 → 누구 · 종류 · 번호만).
 * 리포트 상태 이름은 서버 상태 표(GET /reports/status-states · statusView.ts — 옛 STATE_LABEL 은 그 표의 손 베낌이었다 · #2211 §06 G2) ·
 * 표가 아직 없으면 상태 이름 글자 그대로.
 */
export function lineText(l: HistoryLine, ws: string | null, nowMs: number, catalog: Pick<StatusCatalog, 'states'> | null = null): string {
  const a = (id: string | null) => shortAgent(id, ws);
  const L = V();
  switch (l.kind) {
    case 'message':
      return `${a(l.from)} → ${l.to.map(a).join(', ') || '—'} · ${TYPE_LABEL[l.type] ?? l.type} #${l.id}${l.fromWorkspace ? ` · ${L.dmFrom(l.fromWorkspace)}` : l.cross ? L.crossWs : ''}`;
    case 'notice':
      return L.notice(SENDER_LABEL[l.sender] ?? l.sender, l.to.length === 1 ? a(l.to[0]) : L.agentsN(l.to.length));
    case 'report':
      return l.version ? L.reportVersion(a(l.agentId), l.title, l.version) : L.report(a(l.agentId), l.title);
    case 'report_status':
      return `${L.reportStatus(l.name, l.before ? stateLabel(catalog, l.before) : L.noState, l.after ? stateLabel(catalog, l.after) : L.noState)} · ${l.actor === 'user' ? L.user : a(l.actor)}${l.via === 'dashboard' ? L.viaDashboard : ''}`;
    case 'entry':
      return L.entry(a(l.from), l.entryKind === 'handoff' ? L.handoffWord : L.reportWord, l.id, l.toRole);
    case 'entry_ack':
      return L.entryAck(a(l.by), l.entryKind === 'handoff' ? L.handoffWord : L.reportWord, l.id, l.toRole);
    case 'machine': {
      const held = l.grantedAt ? spanText(l.grantedAt, l.endedAt ?? new Date(nowMs).toISOString()) : null;
      // 잠금 상태 · 끝 사유 이름 = Machines 탭과 한 표(machinesView.ts claimBadge · #2211 §06 G2)
      const end = claimBadge(l.status, l.endReason).text;
      return `${L.machineLine(a(l.agentId), l.machine, l.mode)}${l.carried ? L.carried : ''}${l.extended ? L.extended(l.extended) : ''} · ${end}${held ? L.held(held) : ''}`;
    }
    case 'file':
      return (l.scope === 'agent' ? L.filePrivate : L.file)(a(l.by), l.name, l.version);
    case 'agent':
      return L.agentJoined(a(l.agentId));
    case 'context':
      return L.context(l.key, CONTEXT_WHAT[l.what] ?? l.what);
    case 'hub_boot':
      return `${L.hubStart(l.commit ?? L.commitUnknown)}${l.dirty ? L.dirty : ''} · ${l.boot === 'bundle' ? L.bundle : l.boot}${l.prevAliveAt ? L.downFor(spanText(l.prevAliveAt, l.at)) : ''}`;
    case 'migration':
      return L.migration(l.name);
  }
}

/** 누르면 — 본문(옆 칸) · 그 탭 · 없음 */
export type Target =
  | { kind: 'message'; id: number }
  | { kind: 'thread'; id: number }
  | { kind: 'entry'; id: number }
  | { kind: 'context'; key: string }
  | { kind: 'tab'; tab: 'reports' | 'machines' | 'files' | 'explorer' }
  | null;
export function lineTarget(l: HistoryLine): Target {
  switch (l.kind) {
    case 'message':
      return { kind: 'message', id: l.id };
    case 'notice':
      return { kind: 'message', id: l.ids[0] };
    case 'report':
    case 'report_status':
      return { kind: 'tab', tab: 'reports' };
    case 'entry':
    case 'entry_ack':
      return { kind: 'entry', id: l.id };
    case 'machine':
      return { kind: 'tab', tab: 'machines' };
    case 'file':
      return { kind: 'tab', tab: 'files' };
    case 'agent':
      return { kind: 'tab', tab: 'explorer' };
    case 'context':
      return l.what === 'deleted' ? null : { kind: 'context', key: l.key };
    default:
      return null;
  }
}

/** 누른 항목의 본문 주소 — 이 넷만 본문을 싣는다(메시지 · 줄기 = 11-07 새 길 · 인계 · 컨텍스트 = 있던 길) */
export function detailUrl(ws: string, t: Exclude<Target, null | { kind: 'tab' }>): string {
  const w = encodeURIComponent(ws);
  switch (t.kind) {
    case 'message':
      return `/api/messages/${t.id}?workspace=${w}`;
    case 'thread':
      return `/api/threads/${t.id}?workspace=${w}`;
    case 'entry':
      return `/api/entries/${t.id}?workspace=${w}`;
    case 'context':
      return `/api/context/${encodeURIComponent(t.key)}?workspace=${w}`;
  }
}

// ── 화면 상태의 범위(11-14 #2211 대시보드-2) ─────────────────────────────
// 누른 항목은 그 워크스페이스에서만 · 받은 본문은 그 주소에만 · 히스토리 거르개는 그 워크스페이스의 그날에만 뜻이 있다. 옛 화면은 셋 다 범위를 넘어 남았다:
//   누른 항목 = 워크스페이스를 바꾸면 새 워크스페이스로 옛 번호를 다시 물어(403 · 404) 옛 본문과 오류를 함께 그렸다
//   거르개 = 날짜 · 워크스페이스를 넘어 남아 새 날에 없는 종류 · 사람으로 걸렀다(칸에는 "전부"가 보이는데 "일어난 일 없음")
/** 화면 상태 한 칸 + 그것이 뜻을 갖는 범위 */
export interface Scoped<T> {
  scope: string;
  value: T;
}
/** 범위 이름 — 칸마다 없음(null)과 글을 가른다(워크스페이스 이름 'null' 과 없음이 같아지지 않게) */
export function scopeKey(...parts: (string | null | undefined)[]): string {
  return JSON.stringify(parts.map((p) => p ?? null));
}
/** 범위가 같으면 **같은 객체** · 다르면 처음 값 — 그려 보는 동안 상태를 맞춰 쓴다(효과 없이 · 같은 객체가 오면 다시 쓰지 않아 한 번뿐) */
export function rescope<T>(s: Scoped<T>, scope: string, initial: T): Scoped<T> {
  return s.scope === scope ? s : { scope, value: initial };
}

/** 거르기 — 종류 · 에이전트(빈 값 = 전부) */
export function filterLines(lines: readonly HistoryLine[], f: { kind?: HistoryKind | ''; agent?: string }): HistoryLine[] {
  return lines.filter((l) => (!f.kind || l.kind === f.kind) && (!f.agent || lineActor(l) === f.agent || (l.kind === 'message' && l.to.includes(f.agent))));
}

/** 줄기 한 줄 — 사람들 · 통 수 · 첫 답까지 */
export function threadSummary(t: ThreadView, ws: string | null): { people: string; meta: string } {
  const L = V();
  const people = t.people.map((p) => shortAgent(p, ws));
  const shown = people.length > 3 ? L.peopleMore(people.slice(0, 3).join(', '), people.length - 3) : people.join(', ');
  const reply = t.firstReplyAt ? L.firstReply(spanText(t.firstAt, t.firstReplyAt)) : t.before ? L.continues(t.before) : t.open ? L.noReplyYet : '';
  return { people: shown, meta: reply ? L.msgCountReply(t.count, reply) : L.msgCount(t.count) };
}
