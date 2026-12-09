// Machines 탭 — 서버 응답 모양(src/machines/store.ts 의 camelCase 뷰)과 표시 규칙. 순수 함수만(그리기는 MachinesPage.tsx).
// ⚠️ 키 이름은 서버 인터페이스와 짝이다 — test/machines-view.test.tsx 가 서버 소스를 텍스트로 읽어 대조한다(BE 를 import 하면 DB 가 열린다).
// 글 = 사전(i18n/ko/machines.ts view · 다국어 1단계) — 판정은 그대로 서버 값만.
import { liveTable, t } from '../../i18n';

/** 이 파일의 글 — 지금 언어의 사전(부를 때마다 읽는다 · 함수 안의 지역 이름 t 와 겹치지 않게) */
const V = () => t().machines.view;

export interface HolderView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  grantedAt: string | null;
  expiresAt: string | null;
  expiresAtLocal: string | null;
  expectedEndAt: string | null;
  expectedEndAtLocal: string | null;
  leaseMinutes: number;
  expectedMinutes: number | null;
}

/** 머신 요약의 쥔 잠금 — 서버가 판정한 끝(rules.ts heldEndsAt · 기동 · 깨어남 유예 포함)이 붙는다. 화면은 이 끝만 본다. */
export interface HeldView extends HolderView {
  effectiveExpiresAt: string | null;
  effectiveExpiresAtLocal: string | null;
}

/** 줄에 선 요청이 왜 기다리나 — 서버(rules.ts waitReasons)가 판정한다. */
export type WaitReason =
  | { kind: 'conflict'; claimId: string; mode: string }
  | { kind: 'behind'; claimId: string; position: number }
  | { kind: 'ready' };

export interface MachineSummary {
  name: string;
  fingerprintShort: string;
  modes: string[];
  conflicts: [string, string][];
  rulesVersion: number;
  members: number;
  online: number;
  holders: HeldView[];
  queueLength: number;
  createdBy: string;
  createdAt: string;
}

export interface MemberView {
  agentId: string;
  workspace: string;
  online: boolean;
  joinedAt: string;
  lastClaimAt: string | null;
  lastClaimAtLocal: string | null;
}

export interface QueueView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  position: number;
  requestedAt: string;
  lastSeenAt: string;
  /** 이 시각이 지나도록 소식이 없으면 줄에서 빠진다 — 서버(rules.ts queueTimesOutAt · 생존 신호 · 유예 포함)가 판정한다. */
  timesOutAt: string | null;
  expectedMinutes: number | null;
  waitReason: WaitReason;
}

export interface EndedView {
  claimId: string;
  agentId: string;
  workspace: string;
  mode: string;
  note: string | null;
  status: string;
  endReason: string | null;
  grantedAt: string | null;
  expiresAt: string | null;
  endedAt: string | null;
  endedAtLocal: string | null;
}

export interface EventView {
  id: number;
  kind: string;
  agentId: string | null;
  claimId: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  ua: string | null;
  at: string;
  atLocal: string | null;
}

export interface MachineDetail extends MachineSummary {
  memberList: MemberView[];
  queue: QueueView[];
  recentEnded: EndedView[];
  rulesHistory: EventView[];
  events: EventView[];
  compatMatrix: boolean[][];
  grantableNow: string[];
  todayClaims: number;
  todaySince: string;
}

export interface MachinesResponse {
  machines: MachineSummary[];
}

/**
 * 남은 시간 — 그 끝 시각까지. 지났으면 "기한 지남"(허브 쓸기가 1분 안에 정리한다). 쥔 잠금은 서버가 판정한 끝(effectiveExpiresAt)을
 * 넘긴다(holderEnd) — 임대 끝(expiresAt)을 넘기면 기동 · 깨어남 유예를 몰라 거짓 "기한 지남"이 된다(리포트 #2211 중-3).
 */
export function remaining(
  iso: string | null,
  now: number = Date.now(),
): { text: string; overdue: boolean } {
  if (!iso) return { text: '—', overdue: false };
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms)) return { text: '—', overdue: false };
  if (ms < 0) return { text: V().overdue(minutes(-ms)), overdue: true };
  return { text: V().left(minutes(ms)), overdue: false };
}

/**
 * 쥔 잠금의 남은 시간 · 기한 지남 — 서버가 판정한 끝(effectiveExpiresAt)으로만(⛔ 화면에서 유예를 다시 셈하지 않는다 · 리포트 #2211 중-3).
 * 그 끝이 임대 끝보다 늦으면(허브가 다시 뜬 · 깨어난 뒤 유예) 까닭을 title 로 — 서버가 준 두 시각을 옮길 뿐이다.
 */
export function holderEnd(
  h: Pick<
    HeldView,
    'expiresAt' | 'expiresAtLocal' | 'effectiveExpiresAt' | 'effectiveExpiresAtLocal'
  >,
  now: number = Date.now(),
): { text: string; overdue: boolean; title?: string } {
  const r = remaining(h.effectiveExpiresAt, now);
  const lease = h.expiresAt ? Date.parse(h.expiresAt) : NaN;
  const end = h.effectiveExpiresAt ? Date.parse(h.effectiveExpiresAt) : NaN;
  if (!(end > lease)) return r;
  return {
    ...r,
    title: V().graceTitle(
      localShort(h.expiresAtLocal ?? h.expiresAt),
      localShort(h.effectiveExpiresAtLocal ?? h.effectiveExpiresAt),
    ),
  };
}

/** 줄 경고를 미리 켜는 창 — 화면 표시만(언제 빠지는지는 서버의 timesOutAt). */
export const QUEUE_WARN_MS = 5 * 60_000;
/**
 * 줄의 생존 — 서버가 판정한 줄 시간 초과 시각(timesOutAt)으로만(리포트 #2211 중-3 — 옛 화면은 lastSeenAt 5분 + "10분" 글로 다시
 * 판정해 MCP 로 선 줄의 생존 신호 · 기동 · 깨어남 유예를 몰랐다). 남은 시간이 QUEUE_WARN_MS 안이면 노랑 + 그 시각 · 지났으면 노랑 + 다음 판정.
 */
export function queueEnd(
  q: Pick<QueueView, 'timesOutAt'>,
  now: number = Date.now(),
): { warn: boolean; text: string; title: string } {
  const t = q.timesOutAt ? Date.parse(q.timesOutAt) : NaN;
  const L = V();
  const how = L.liveSignal;
  if (!Number.isFinite(t)) return { warn: false, text: '', title: `${how}${L.dropsOff}` };
  const title = `${how}${L.dropsOffAt(hhmm(q.timesOutAt))}`;
  if (now > t) return { warn: true, text: L.queueGone, title };
  if (t - now <= QUEUE_WARN_MS)
    return {
      warn: true,
      text: L.queueNear(hhmm(q.timesOutAt)),
      title,
    };
  return { warn: false, text: '', title };
}
function minutes(ms: number): string {
  const m = Math.floor(ms / 60_000);
  const L = V();
  if (m < 1) return L.underMin;
  if (m < 60) return L.min(m);
  return L.hourMin(Math.floor(m / 60), m % 60);
}

const pad = (n: number) => String(n).padStart(2, '0');
/**
 * 시각 → "MM-DD HH:MM". 오프셋이 붙은 값(`…+09:00` — 서버의 *_local)은 **그 오프셋 그대로**(허브 현지 시각),
 * UTC(`…Z`)는 이 브라우저의 현지 시각으로 바꾼다. 못 읽으면 원문.
 */
export function localShort(iso: string | null): string {
  if (!iso) return '—';
  const withOffset = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})[^Z]*[+-]\d{2}:\d{2}$/.exec(iso);
  if (withOffset) return `${withOffset[1]}-${withOffset[2]} ${withOffset[3]}:${withOffset[4]}`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type ClaimTone = 'warn' | 'danger' | 'plain';

/**
 * 잠금의 지금 상태 · 끝난 까닭 → 이름표 · 무게 — **한 표**(리포트 #2211 §06 · 묶음 G2 · 11-13). 이 탭(끝난 잠금 배지 · 사건 이름 · 사건 점)과
 * 메인 화면 히스토리 한 줄(mainView.ts)이 같이 쓴다 — 옛 메인 화면 표는 yielded 를 "넘김"(이 탭은 "양보") · released 를 "풂"이라 불렀고
 * queue_timeout 이 없어 원문 "yielded" 가 그대로 보였다.
 * 키 = 서버 값(machine_claims.status · end_reason — 끝 사유는 그때 남기는 사건 kind 와 같다 · src/machines/store.ts endClaim).
 * 만료 · 강제 해제는 강조한다(쥔 쪽이 실행을 멈추지 않았을 수 있다) · 줄 시간 초과는 노랑.
 * 이름 = 사전(i18n/ko/machines.ts view.claim · 키 = 서버 값) · 무게 = 여기 — 읽을 때마다 지금 언어(liveTable · 꼴은 예전 표 그대로).
 */
type ClaimTable = Record<string, { text: string; tone: ClaimTone }>;
const CLAIM_ENDS = liveTable(({ machines: { view: { claim: n } } }): ClaimTable => ({
  released: { text: n.released, tone: 'plain' },
  yielded: { text: n.yielded, tone: 'plain' },
  queue_timeout: { text: n.queue_timeout, tone: 'warn' },
  expired: { text: n.expired, tone: 'danger' },
  forced: { text: n.forced, tone: 'danger' },
}));
/** 지금 상태(아직 안 끝난 잠금) + 끝 — 메인 화면 히스토리 한 줄은 쥔 동안의 잠금도 싣는다 */
const CLAIM_STATE = liveTable(({ machines: { view: { claim: n } } }): ClaimTable => ({
  held: { text: n.held, tone: 'plain' },
  queued: { text: n.queued, tone: 'plain' },
  ...CLAIM_ENDS,
}));
/** 표에서 그 키만(Object 의 toString 같은 이름을 표의 값으로 읽지 않는다) */
function own<T>(m: Record<string, T>, k: string | null | undefined): T | undefined {
  return k != null && Object.hasOwn(m, k) ? m[k] : undefined;
}

/** 끝 사유(있으면) › 상태 → 이름표 — 모르는 값은 상태 글자 그대로(숨기지 않는다 · 옛 이 탭은 "풀림"으로 덮었다). */
export function claimBadge(
  status: string,
  endReason: string | null,
): { text: string; tone: ClaimTone } {
  return own(CLAIM_STATE, endReason) ?? own(CLAIM_STATE, status) ?? { text: status, tone: 'plain' };
}

/** 사건 이름 — 사전(view.event · 키 = 서버 kind) + 끝 사건 */
const EVENT_LABEL = liveTable((d): Record<string, string> => ({
  ...d.machines.view.event,
  // 끝 사건 = 위 표의 끝 사유(같은 이름표)
  ...Object.fromEntries(Object.entries(CLAIM_ENDS).map(([k, v]) => [k, v.text])),
}));
export const eventLabel = (kind: string): string => own(EVENT_LABEL, kind) ?? kind;

/**
 * The reason for a force release, asked after the confirmation (window.prompt answer). Cancel (null) stops the release — before, it
 * was turned into an empty reason and the irreversible release went ahead (audit #3780 M11). An empty answer is an empty reason.
 */
export function forceReasonOrStop(answer: string | null): { go: false } | { go: true; reason: string } {
  return answer === null ? { go: false } : { go: true, reason: answer };
}

/** 강제 해제 확인 문구 — 누구의 무엇을 끊는지, 그리고 이게 사용자 전용 동작이라는 것. */
export function forceWarning(
  machine: string,
  h: { agentId: string; mode: string; note: string | null },
): string {
  return V().forceWarning(machine, h.agentId, `${h.mode}${h.note ? ` · ${h.note}` : ''}`);
}

// ─── 상세 화면 표시 규칙 (2026-10-12 · Claude Design 시안 검토 · B안) ─────────────────────────────
// 판정(같이 돌 수 있나 · 지금 바로 잡히나 · 왜 기다리나)은 **서버가 준다**(rules.ts) — 여기서는 글로 옮기기만 한다.
// 시안의 "shared 요청은 같이 잡힐 수 있고" 는 줄이 있으면 틀린 문장이라(엄격한 선착순) grantableNow 로만 말한다.

export interface Tone {
  text: string;
  bg: string;
  border: string;
}
const EXCLUSIVE_TONE: Tone = {
  text: 'text-red-300',
  bg: 'bg-red-500/15',
  border: 'border-red-400/60',
};
const UNKNOWN_TONE: Tone = {
  text: 'text-gray-300',
  bg: 'bg-gray-500/15',
  border: 'border-gray-400/60',
};
const MODE_TONES: Tone[] = [
  { text: 'text-violet-300', bg: 'bg-violet-500/15', border: 'border-violet-400/60' },
  { text: 'text-cyan-300', bg: 'bg-cyan-500/15', border: 'border-cyan-400/60' },
  { text: 'text-emerald-300', bg: 'bg-emerald-500/15', border: 'border-emerald-400/60' },
  { text: 'text-pink-300', bg: 'bg-pink-500/15', border: 'border-pink-400/60' },
  { text: 'text-sky-300', bg: 'bg-sky-500/15', border: 'border-sky-400/60' },
  { text: 'text-lime-300', bg: 'bg-lime-500/15', border: 'border-lime-400/60' },
];
/** 모드 색 — exclusive 는 늘 빨강 · 나머지는 규칙표 순서대로 · 표에 없는 모드(지운 모드의 옛 기록)는 회색. */
export function modeTone(mode: string, modes: readonly string[]): Tone {
  if (mode === 'exclusive') return EXCLUSIVE_TONE;
  const i = modes.filter((m) => m !== 'exclusive').indexOf(mode);
  return i < 0 ? UNKNOWN_TONE : MODE_TONES[i % MODE_TONES.length];
}

/** 에이전트 ID 를 "워크스페이스-" 와 나머지로 — 앞을 흐리게 그린다. 그 에이전트 **자기** 워크스페이스로만 자른다. */
export function splitAgent(
  agentId: string,
  workspace: string | null | undefined,
): { pre: string; rest: string } {
  const p = workspace ? `${workspace}-` : '';
  return p && agentId.startsWith(p) && agentId.length > p.length
    ? { pre: p, rest: agentId.slice(p.length) }
    : { pre: '', rest: agentId };
}

/** 두 시각 사이 — "1분 미만" · "12분" · "1시간 5분". 하나라도 없으면 —. */
export function durationText(from: string | null, to: string | null): string {
  if (!from || !to) return '—';
  const ms = Date.parse(to) - Date.parse(from);
  return Number.isFinite(ms) && ms >= 0 ? minutes(ms) : '—';
}
/** 그 시각부터 지금까지 — "4분". */
export function elapsedSince(iso: string | null, now: number = Date.now()): string {
  return durationText(iso, new Date(now).toISOString());
}
/** "MM-DD HH:MM" 의 시각 부분만. */
export function hhmm(iso: string | null): string {
  const s = localShort(iso);
  return /^\d{2}-\d{2} \d{2}:\d{2}$/.test(s) ? s.slice(6) : s;
}

/** 맨 위 상태 — 비어 있음 / 사용 중 / 기한 지난 잠금. 다음 요청이 어떻게 되는지는 서버의 grantableNow 로만 말한다. */
export function statusHeadline(
  d: Pick<MachineDetail, 'holders' | 'queue' | 'grantableNow'>,
  now: number = Date.now(),
): { tone: 'idle' | 'held' | 'overdue'; title: string; detail: string } {
  const L = V();
  if (d.holders.length === 0) {
    return {
      tone: 'idle',
      title: L.idle,
      detail: d.queue.length === 0 ? L.idleNoQueue : L.idleQueue(d.queue.length),
    };
  }
  const using = [...new Set(d.holders.map((h) => h.mode))].join(' · ');
  const next =
    d.grantableNow.length > 0
      ? L.grantable(d.grantableNow.join(' · '))
      : d.queue.length > 0
        ? L.queuedAll(d.queue.length)
        : L.noneGrantable;
  if (d.holders.some((h) => holderEnd(h, now).overdue))
    return {
      tone: 'overdue',
      title: L.overdueTitle(d.holders.length),
      detail: L.overdueDetail(using, next),
    };
  return {
    tone: 'held',
    title: L.heldTitle(d.holders.length),
    detail: L.heldDetail(using, next),
  };
}

/** 쥔 잠금의 진행 막대 — 밝힌 예상(없으면 임대) 대비 경과. 넘으면 over(막대는 100%에서 멈춘다). */
export function holderProgress(
  h: Pick<HolderView, 'grantedAt' | 'leaseMinutes' | 'expectedMinutes'>,
  now: number = Date.now(),
): { pct: number; over: boolean; elapsed: string } {
  const at = h.grantedAt ? Date.parse(h.grantedAt) : NaN;
  if (!Number.isFinite(at)) return { pct: 0, over: false, elapsed: '—' };
  const ms = Math.max(0, now - at);
  const target = (h.expectedMinutes ?? h.leaseMinutes) * 60_000;
  return {
    pct: target > 0 ? Math.min(100, Math.round((ms / target) * 100)) : 100,
    over: ms > target,
    elapsed: minutes(ms),
  };
}

/** 줄에서 기다리는 이유 — 서버의 waitReason 을 글로. */
export function waitText(q: QueueView, d: Pick<MachineDetail, 'holders' | 'queue'>): string {
  const r = q.waitReason;
  const L = V();
  if (r.kind === 'ready') return L.ready;
  if (r.kind === 'behind') return L.behind(r.position);
  const by = [...d.holders, ...d.queue].find((x) => x.claimId === r.claimId);
  const who = by ? splitAgent(by.agentId, by.workspace).rest : r.claimId;
  const why =
    q.mode === 'exclusive' || r.mode === 'exclusive'
      ? L.exclusiveWait
      : L.conflict(`${q.mode} × ${r.mode}`);
  return `${why} — ${who}`;
}

/** 규칙표의 모드 한 줄 설명 — 서버의 compatMatrix 에서(모드 설명은 저장된 데이터가 아니다). */
export function modeRuleText(
  mode: string,
  modes: readonly string[],
  matrix: readonly boolean[][],
): string {
  const L = V();
  if (mode === 'exclusive') return L.ruleExclusive;
  const i = modes.indexOf(mode);
  if (i < 0 || !matrix[i]) return '—';
  const no = modes.filter((m, j) => m !== 'exclusive' && matrix[i][j] === false);
  if (no.length === 0) return L.ruleFree;
  return L.ruleConflicts(no.map((m) => (m === mode ? L.ruleSelf(m) : m)).join(' · '));
}

type RulesSnap = { modes: string[]; conflicts: [string, string][] };
function asRules(v: unknown): RulesSnap | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { modes?: unknown; conflicts?: unknown };
  if (!Array.isArray(o.modes)) return null;
  return {
    modes: o.modes.map(String),
    conflicts: Array.isArray(o.conflicts) ? (o.conflicts as [string, string][]) : [],
  };
}
const pairKey = ([a, b]: [string, string]) => [a, b].sort().join(' × ');
/** 규칙 변경 기록의 바뀐 점 — "+ dds" · "− gpu" · "+ dds × dds 충돌". 만든 기록(before 없음)은 그때의 모드·쌍. */
export function rulesDiff(before: unknown, after: unknown): string[] {
  const a = asRules(after);
  if (!a) return [];
  const L = V();
  const b = asRules(before);
  if (!b) return [...a.modes, ...a.conflicts.map((p) => L.conflict(pairKey(p)))];
  const out: string[] = [];
  for (const m of a.modes) if (!b.modes.includes(m)) out.push(`+ ${m}`);
  for (const m of b.modes) if (!a.modes.includes(m)) out.push(`− ${m}`);
  const bk = new Set(b.conflicts.map(pairKey));
  const ak = new Set(a.conflicts.map(pairKey));
  for (const k of ak) if (!bk.has(k)) out.push(`+ ${L.conflict(k)}`);
  for (const k of bk) if (!ak.has(k)) out.push(`− ${L.conflict(k)}`);
  return out;
}

/** 규칙 기록마다 몇 판인가 — 만든 때가 1판이고 규칙 변경마다 1씩 올랐다. 최신부터 거꾸로 센다(기록이 잘려도 맞다). */
export function ruleVersions(
  history: readonly EventView[],
  rulesVersion: number,
): Map<number, number> {
  const out = new Map<number, number>();
  let v = rulesVersion;
  for (const e of [...history].sort((x, y) => y.id - x.id)) {
    if (e.kind === 'created') out.set(e.id, 1);
    else out.set(e.id, v--);
  }
  return out;
}

/** 끝난 잠금을 날짜(허브 현지 "MM-DD")로 묶는다 — 들어온 순서(최근 끝난 것부터)를 지킨다. */
export function groupByDay(list: readonly EndedView[]): { day: string; items: EndedView[] }[] {
  const out: { day: string; items: EndedView[] }[] = [];
  for (const e of list) {
    const day = localShort(e.endedAtLocal ?? e.endedAt).slice(0, 5);
    const g = out.find((x) => x.day === day);
    if (g) g.items.push(e);
    else out.push({ day, items: [e] });
  }
  return out;
}

/** 사건 점 색 — 잡힘 초록 · 요청 노랑 · 연장 하늘 · 강조하는 끝(위 표에서 무게가 있는 것 — 만료·강제 해제·줄 시간 초과) 빨강 · 나머지 회색. */
export function eventDot(kind: string): string {
  if (kind === 'granted') return 'bg-green-400';
  if (kind === 'requested') return 'bg-amber-400';
  if (kind === 'extended') return 'bg-sky-400';
  if ((own(CLAIM_ENDS, kind)?.tone ?? 'plain') !== 'plain') return 'bg-red-400';
  return 'bg-gray-500';
}

/** "자동 갱신 · n초 전". */
export function refreshedText(at: number | null, now: number = Date.now()): string {
  const L = V();
  if (at === null) return L.loading;
  const s = Math.max(0, Math.floor((now - at) / 1000));
  return s < 60 ? L.refreshedSec(s) : L.refreshedAgo(minutes(s * 1000));
}
