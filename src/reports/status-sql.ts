// 리포트 상태 — 목록 SQL 조각과 읽을 때 세는 표시(순수 · DB 를 열지 않는다).
// REST /workspaces/:ws/reports 와 MCP list_reports 가 같은 조각을 쓴다(두 표면이 같은 규칙).
// 규칙의 정본은 status.ts — 여기서 상태 이름은 그 표(REPORT_STATES · HIDDEN_STATES)에서만 SQL 로 들어간다.
import {
  HIDDEN_STATES,
  REPORT_STATES,
  STATE_SPECS,
  lapsedNotice,
  statusFlags,
  type ReportState,
} from './status';
import { localDate } from '../util/local-time';

/** 쓰는 쪽: `FROM reports r … ${STATUS_JOIN}` — r 은 목록의 그 행(그 name 의 최신본). */
export const STATUS_JOIN = `LEFT JOIN report_status st ON st.workspace_id = r.workspace_id AND st.name = r.name`;
const EFF = 'st.status_report_id >= r.id';
export const STATUS_COLS = `CASE WHEN ${EFF} THEN st.state END AS status,
   CASE WHEN ${EFF} THEN st.reason END AS statusReason,
   CASE WHEN ${EFF} THEN st.target END AS statusTarget,
   CASE WHEN ${EFF} THEN st.decider END AS statusDecider,
   CASE WHEN ${EFF} THEN st.review_at END AS statusReviewAt,
   CASE WHEN ${EFF} THEN st.set_by END AS statusSetBy,
   CASE WHEN ${EFF} THEN st.set_at END AS statusSetAt,
   CASE WHEN ${EFF} THEN st.status_report_id END AS statusAtReportId,
   CASE WHEN st.status_report_id < r.id THEN st.state END AS lapsedStatus,
   CASE WHEN st.status_report_id < r.id THEN st.status_report_id END AS lapsedAtReportId,
   CASE WHEN ${EFF} AND st.state = 'closed' THEN 1 ELSE 0 END AS closed`;

const HIDDEN_SQL = HIDDEN_STATES.map((s) => `'${s}'`).join(', ');
export type HiddenMode = 'hide' | 'only' | 'include';

/**
 * 목록 거르개. states 를 주면 그것만('active' = 상태 없음) — hidden 은 무시한다(명시가 이긴다).
 * 아니면 hidden: hide(기본 — 종료·이관·대체·폐기·철회를 뺀다) · only(그것들만) · include(전부).
 * 상태 이름은 표에 있는 것만 SQL 에 들어간다 — 모르는 이름은 부르는 쪽이 unknownStates 로 먼저 거절한다.
 */
export function statusFilterSql(f: { hidden: HiddenMode; states?: string[] }): string {
  const effState = `COALESCE(CASE WHEN ${EFF} THEN st.state END, 'active')`;
  if (f.states && f.states.length) {
    const ok = f.states.filter(
      (s) => s === 'active' || (REPORT_STATES as readonly string[]).includes(s),
    );
    return ok.length ? `AND ${effState} IN (${ok.map((s) => `'${s}'`).join(', ')})` : 'AND 0';
  }
  if (f.hidden === 'only') return `AND ${effState} IN (${HIDDEN_SQL})`;
  if (f.hidden === 'include') return '';
  return `AND ${effState} NOT IN (${HIDDEN_SQL})`;
}

/** 모르는 상태 이름 — 목록 거르개 인자 검사(조용히 버리지 않는다). */
export function unknownStates(states: string[]): string[] {
  return states.filter((s) => s !== 'active' && !(REPORT_STATES as readonly string[]).includes(s));
}

/** 목록 행에 읽을 때 세는 표시(라벨 · 숨김 · 멈춤? · 다시 볼 날 지남 · 풀림 문구)를 붙인다. */
export function decorateRows<
  T extends {
    status?: string | null;
    statusReviewAt?: string | null;
    statusSetAt?: string | null;
    lapsedStatus?: string | null;
    lapsedAtReportId?: number | null;
    createdAt?: string | null;
  },
>(rows: T[], nowMs = Date.now(), todayLocal = localDate(nowMs)) {
  return rows.map((r) => {
    const st = r.status && STATE_SPECS[r.status as ReportState] ? (r.status as ReportState) : null;
    const flags = statusFlags(
      { state: st, review_at: r.statusReviewAt ?? null, set_at: r.statusSetAt ?? null },
      r.createdAt ?? null,
      nowMs,
      todayLocal,
    );
    const lapsed =
      r.lapsedStatus && STATE_SPECS[r.lapsedStatus as ReportState]
        ? (r.lapsedStatus as ReportState)
        : null;
    return {
      ...r,
      statusLabel: st ? STATE_SPECS[st].label : null,
      hidden: st ? STATE_SPECS[st].hidden : false,
      stalled: flags.stalled,
      reviewOverdue: flags.reviewOverdue,
      lapsedNotice:
        lapsed && r.lapsedAtReportId != null ? lapsedNotice(lapsed, r.lapsedAtReportId) : null,
    };
  });
}
