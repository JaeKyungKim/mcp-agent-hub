// 리포트 상태 — 화면용 모양과 거르개(순수 · React 없음 · 2026-10-15).
//
// ⛔ 규칙을 여기서 다시 짜지 않는다. 상태 이름·한글·숨김·필수 칸은 서버 표(GET /reports/status-states ·
//    정본 src/reports/status.ts)를 받아 쓰고, 행마다의 hidden·stalled·reviewOverdue 도 **서버가 준 값**만 본다
//    (머신 잠금 화면과 같은 결 — 두 곳이 판정하면 언젠가 갈라진다).
import { liveTable } from '../../i18n';

export type Tone = 'info' | 'warn' | 'ok' | 'muted' | 'danger';
export type StatusField = 'reason' | 'target' | 'decider' | 'review_at';

export interface StateSpec {
  state: string;
  label: string;
  meaning: string;
  tone: Tone;
  hidden: boolean;
  agent: boolean;
  requires: StatusField[];
  optional: StatusField[];
}
export interface StatusCatalog {
  states: StateSpec[];
  clear: string;
  hidden: string[];
  userOnly: string[];
  stallDays: number;
  fieldMax: Record<StatusField, number>;
}

/** /reports/:id 머리의 status(서버 StatusOut 와 같은 모양). */
export interface ReportStatus {
  state: string;
  label: string;
  tone: Tone;
  hidden: boolean;
  reason: string | null;
  target: string | null;
  decider: string | null;
  reviewAt: string | null;
  setBy: string;
  setVia: string;
  setAt: string;
  atReportId: number;
  notice: string;
}
export interface LapsedStatus {
  state: string;
  label: string;
  atReportId: number;
  notice: string;
}

/** 목록 행 중 상태에 쓰는 칸(서버 decorateRows 가 붙인다). */
export interface StatusRowFields {
  status?: string | null;
  statusLabel?: string | null;
  statusReason?: string | null;
  statusTarget?: string | null;
  statusDecider?: string | null;
  statusReviewAt?: string | null;
  statusSetBy?: string | null;
  hidden?: boolean;
  stalled?: boolean;
  reviewOverdue?: boolean;
  lapsedStatus?: string | null;
  lapsedAtReportId?: number | null;
  lapsedNotice?: string | null;
}

/**
 * 목록에서 무엇을 보나: open = 기본(숨김 상태 빼고) · hidden = 숨김 상태만 · stalled = 멈춤?(숨김 아닌 것 중) ·
 * 그 밖의 값 = 그 상태만.
 */
export type StatusViewKey = 'open' | 'hidden' | 'stalled' | string;

export function matchesStatusView(r: StatusRowFields, view: StatusViewKey): boolean {
  if (view === 'open') return !r.hidden;
  if (view === 'hidden') return !!r.hidden;
  if (view === 'stalled') return !r.hidden && (!!r.stalled || !!r.reviewOverdue);
  return r.status === view;
}

/** 칩에 보일 수 — 숨김이 아닌 상태별 · 멈춤? · 숨김 전체. 0 인 상태는 칩을 안 그린다(부르는 쪽). */
export function statusCounts(rows: StatusRowFields[]): {
  byState: Record<string, number>;
  stalled: number;
  hidden: number;
} {
  const byState: Record<string, number> = {};
  let stalled = 0;
  let hidden = 0;
  for (const r of rows) {
    if (r.hidden) {
      hidden++;
      continue;
    }
    if (r.status) byState[r.status] = (byState[r.status] ?? 0) + 1;
    if (r.stalled || r.reviewOverdue) stalled++;
  }
  return { byState, stalled, hidden };
}

/** 편집기에 보일 칸 — 필수 먼저. */
export function editorFields(
  spec: StateSpec | undefined,
): { field: StatusField; required: boolean }[] {
  if (!spec) return [];
  return [
    ...spec.requires.map((field) => ({ field, required: true })),
    ...spec.optional.map((field) => ({ field, required: false })),
  ];
}

/** 편집기 칸 이름 · 자리 글 — 글은 사전(i18n/ko/reports.ts statusView) · 읽을 때마다 지금 언어 */
export const FIELD_LABEL: Record<StatusField, string> = liveTable((d) => d.reports.statusView.fieldLabel);
export const FIELD_PLACEHOLDER: Record<StatusField, string> = liveTable(
  (d) => d.reports.statusView.fieldPlaceholder,
);

/** PUT /workspaces/:ws/reports/status 본문 — 이 상태가 받는 칸만 싣는다(서버가 받지 않는 칸은 거절한다). */
export function statusBody(
  name: string,
  state: string,
  spec: StateSpec | undefined,
  values: Partial<Record<StatusField, string>>,
): Record<string, string> {
  const body: Record<string, string> = { name, state };
  const key: Record<StatusField, string> = {
    reason: 'reason',
    target: 'target',
    decider: 'decider',
    review_at: 'reviewAt',
  };
  for (const { field } of editorFields(spec)) {
    const v = (values[field] ?? '').trim();
    if (v) body[key[field]] = v;
  }
  return body;
}

/** 상태 이름 → 서버 표의 한글 이름 · 표가 아직 없거나(받는 중 · 실패) 모르는 이름이면 그 글자 그대로(숨기지 않는다). */
export function stateLabel(
  catalog: Pick<StatusCatalog, 'states'> | null | undefined,
  state: string,
): string {
  return catalog?.states.find((s) => s.state === state)?.label ?? state;
}

/** 상태 이름 → 서버 표의 tone(색은 toneClass) · 없으면 undefined = 회색. 화면이 색 규칙을 따로 짜지 않는다(#2211 §06 G2 — 옛 Search 는 retracted 만 빨강). */
export function stateTone(
  catalog: Pick<StatusCatalog, 'states'> | null | undefined,
  state: string,
): Tone | undefined {
  return catalog?.states.find((s) => s.state === state)?.tone;
}

/** 배지·띠 색(Tailwind) — tone 은 서버 표가 준다. */
export function toneClass(tone: Tone | string | undefined): string {
  switch (tone) {
    case 'info':
      return 'bg-sky-900/50 text-sky-200 border-sky-700';
    case 'warn':
      return 'bg-amber-900/50 text-amber-200 border-amber-700';
    case 'ok':
      return 'bg-emerald-900/50 text-emerald-200 border-emerald-700';
    case 'danger':
      return 'bg-red-900/60 text-red-200 border-red-600';
    default:
      return 'bg-slate-700 text-slate-200 border-slate-500';
  }
}
