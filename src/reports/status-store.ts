// 리포트 상태 서비스 — MCP(set_report_status · register_report · list_reports · get_report)와 REST(대시보드)가
// **같은 함수**를 부른다(로직 복제 금지 — 두 입구가 다른 답을 내면 어느 쪽이 맞는지 판정할 수단이 없다).
// 규칙(상태 이름·필수 칸·누가 바꾸나)은 status.ts — 여기는 읽고 쓰는 자리다.
//
// 저장: report_status (workspace, name) 한 줄 + report_status_events 한 줄씩(append-only — DB 트리거).
// "유효한 상태" = status_report_id >= 그 name 의 최신 판 id. 새 판이 오면 풀리고(lapsed), 풀린 행은 남는다.
import { db, sqlite } from '../db';
import {
  STATE_SPECS,
  judgeStatusChange,
  lapsedNotice,
  statusNotice,
  type Actor,
  type ReportState,
  type StatusInput,
  type StatusView,
} from './status';
import { tr } from '../i18n';

interface StatusRow {
  workspace_id: string;
  name: string;
  state: ReportState;
  status_report_id: number;
  reason: string | null;
  target: string | null;
  decider: string | null;
  review_at: string | null;
  set_by: string;
  set_via: string;
  set_at: string;
}

export interface StatusOut {
  state: ReportState;
  label: string;
  tone: string;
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
export interface LapsedOut {
  state: ReportState;
  label: string;
  atReportId: number;
  notice: string;
}

const view = (r: StatusRow): StatusView => ({
  state: r.state,
  reason: r.reason,
  target: r.target,
  decider: r.decider,
  review_at: r.review_at,
  at_report_id: r.status_report_id,
});

export function toStatusOut(r: StatusRow): StatusOut {
  const sp = STATE_SPECS[r.state];
  return {
    state: r.state,
    label: sp?.label ?? r.state,
    tone: sp?.tone ?? 'muted',
    hidden: sp?.hidden ?? false,
    reason: r.reason,
    target: r.target,
    decider: r.decider,
    reviewAt: r.review_at,
    setBy: r.set_by,
    setVia: r.set_via,
    setAt: r.set_at,
    atReportId: r.status_report_id,
    notice: sp ? statusNotice(view(r)) : r.state,
  };
}
const toLapsedOut = (r: StatusRow): LapsedOut => ({
  state: r.state,
  label: STATE_SPECS[r.state]?.label ?? r.state,
  atReportId: r.status_report_id,
  notice: STATE_SPECS[r.state] ? lapsedNotice(r.state, r.status_report_id) : r.state,
});

function latestId(ws: string, name: string): number | null {
  const r = sqlite
    .prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?')
    .get(ws, name) as { id: number | null } | undefined;
  return r?.id ?? null;
}
function readRow(ws: string, name: string): StatusRow | null {
  return (
    (sqlite
      .prepare('SELECT * FROM report_status WHERE workspace_id = ? AND name = ?')
      .get(ws, name) as StatusRow | undefined) ?? null
  );
}

/** 이 판(reportId) 기준 상태 — 유효(status) 또는 새 판으로 풀림(lapsed). 이름 없는 리포트는 상태가 없다. */
export function statusOf(
  ws: string,
  name: string | null,
  reportId: number,
): { status: StatusOut | null; lapsed: LapsedOut | null } {
  if (!name) return { status: null, lapsed: null };
  const row = readRow(ws, name);
  if (!row) return { status: null, lapsed: null };
  return row.status_report_id >= reportId
    ? { status: toStatusOut(row), lapsed: null }
    : { status: null, lapsed: toLapsedOut(row) };
}

export interface EventOut {
  id: number;
  at: string;
  actor: string;
  via: string;
  before: ReportState | null;
  after: ReportState | null;
  reportId: number;
  reason: string | null;
  target: string | null;
  decider: string | null;
  reviewAt: string | null;
}
export function statusEvents(ws: string, name: string, limit = 50): EventOut[] {
  return sqlite
    .prepare(
      `SELECT id, at, actor, via, before_state AS before, after_state AS after, report_id AS reportId,
              reason, target, decider, review_at AS reviewAt
         FROM report_status_events WHERE workspace_id = ? AND name = ? ORDER BY id DESC LIMIT ?`,
    )
    .all(ws, name, limit) as EventOut[];
}

function insertEvent(e: {
  ws: string;
  name: string;
  at: string;
  actor: string;
  via: string;
  before: ReportState | null;
  after: ReportState | null;
  reportId: number;
  reason?: string | null;
  target?: string | null;
  decider?: string | null;
  reviewAt?: string | null;
}): void {
  sqlite
    .prepare(
      `INSERT INTO report_status_events (workspace_id, name, at, actor, via, before_state, after_state, report_id, reason, target, decider, review_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      e.ws,
      e.name,
      e.at,
      e.actor,
      e.via,
      e.before,
      e.after,
      e.reportId,
      e.reason ?? null,
      e.target ?? null,
      e.decider ?? null,
      e.reviewAt ?? null,
    );
}
function upsertRow(r: StatusRow): void {
  sqlite
    .prepare(
      `INSERT INTO report_status (workspace_id, name, state, status_report_id, reason, target, decider, review_at, set_by, set_via, set_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, name) DO UPDATE SET
         state = excluded.state, status_report_id = excluded.status_report_id, reason = excluded.reason,
         target = excluded.target, decider = excluded.decider, review_at = excluded.review_at,
         set_by = excluded.set_by, set_via = excluded.set_via, set_at = excluded.set_at`,
    )
    .run(
      r.workspace_id,
      r.name,
      r.state,
      r.status_report_id,
      r.reason,
      r.target,
      r.decider,
      r.review_at,
      r.set_by,
      r.set_via,
      r.set_at,
    );
}

export type SetResult =
  | {
      ok: true;
      changed: boolean;
      workspace: string;
      name: string;
      latestId: number;
      before: ReportState | null;
      status: StatusOut | null;
    }
  | { ok: false; code: string; message: string; http: number };

/**
 * 상태 바꾸기 — 그 name 의 **지금 최신 판**에 묶는다. immediate 트랜잭션 하나에서 읽기 · 판정 · 쓰기 · 기록.
 * 같은 상태·같은 칸·같은 판이면 아무것도 쓰지 않는다(changed=false — 기록 칸을 헛되이 쌓지 않는다).
 * 확정·종료를 다시 누르면 최신 판으로 다시 묶인다(새 판 뒤 다시 확정 = 그 판을 승인).
 */
export function setReportStatus(
  ws: string,
  name: string,
  input: StatusInput,
  actor: { kind: Actor; id: string; via: 'mcp' | 'dashboard' },
): SetResult {
  const at = new Date().toISOString();
  return db.transaction(
    (): SetResult => {
      const latest = latestId(ws, name);
      if (latest === null) {
        return {
          ok: false,
          code: 'report_not_found',
          message: tr`${ws} 에 name="${name}" 리포트가 없습니다.`,
          http: 404,
        };
      }
      const row = readRow(ws, name);
      const current = row && row.status_report_id >= latest ? row.state : null;
      const judged = judgeStatusChange(input, actor.kind, current);
      if (!judged.ok)
        return {
          ...judged,
          http:
            judged.code === 'status_user_only' || judged.code === 'status_set_by_user' ? 403 : 400,
        };
      const v = judged.value;

      if (v.state === 'superseded') {
        if (v.target === name) {
          return {
            ok: false,
            code: 'target_is_self',
            message: tr`대체 리포트가 자기 자신입니다.`,
            http: 400,
          };
        }
        if (latestId(ws, v.target as string) === null) {
          return {
            ok: false,
            code: 'target_not_found',
            message: tr`대체 리포트 name="${v.target}" 가 ${ws} 에 없습니다 — 같은 워크스페이스의 리포트 name 을 넣으세요(다른 곳이면 transferred).`,
            http: 400,
          };
        }
      }

      if (v.state === null) {
        if (!current) {
          return {
            ok: true,
            changed: false,
            workspace: ws,
            name,
            latestId: latest,
            before: null,
            status: null,
          };
        }
        sqlite
          .prepare('DELETE FROM report_status WHERE workspace_id = ? AND name = ?')
          .run(ws, name);
        insertEvent({
          ws,
          name,
          at,
          actor: actor.id,
          via: actor.via,
          before: current,
          after: null,
          reportId: latest,
        });
        return {
          ok: true,
          changed: true,
          workspace: ws,
          name,
          latestId: latest,
          before: current,
          status: null,
        };
      }

      const same =
        row &&
        current === v.state &&
        row.status_report_id === latest &&
        row.reason === v.reason &&
        row.target === v.target &&
        row.decider === v.decider &&
        row.review_at === v.review_at;
      if (same) {
        return {
          ok: true,
          changed: false,
          workspace: ws,
          name,
          latestId: latest,
          before: current,
          status: toStatusOut(row),
        };
      }
      const next: StatusRow = {
        workspace_id: ws,
        name,
        state: v.state,
        status_report_id: latest,
        reason: v.reason,
        target: v.target,
        decider: v.decider,
        review_at: v.review_at,
        set_by: actor.id,
        set_via: actor.via,
        set_at: at,
      };
      upsertRow(next);
      insertEvent({
        ws,
        name,
        at,
        actor: actor.id,
        via: actor.via,
        before: current,
        after: v.state,
        reportId: latest,
        reason: v.reason,
        target: v.target,
        decider: v.decider,
        reviewAt: v.review_at,
      });
      return {
        ok: true,
        changed: true,
        workspace: ws,
        name,
        latestId: latest,
        before: current,
        status: toStatusOut(next),
      };
    },
    { behavior: 'immediate' },
  );
}

/**
 * register_report 의 트랜잭션 **안에서** 부른다(새 판을 넣은 직후). 새 판 때문에 풀리는 상태가 있으면 기록하고
 * (via=register · 조용히 사라지지 않게 — 응답에도 싣는다), 저자가 이 판의 상태를 밝혔으면 새 판에 묶는다.
 * 이 함수 자체는 트랜잭션을 열지 않는다 — 부르는 쪽 트랜잭션에 들어간다.
 */
export function onReportRegistered(
  ws: string,
  name: string,
  newId: number,
  declared: {
    state: 'draft' | 'awaiting_decision';
    reason: string | null;
    decider: string | null;
  } | null,
  actorId: string,
): { lapsed: LapsedOut | null; status: StatusOut | null } {
  const at = new Date().toISOString();
  const row = readRow(ws, name);
  // 새 판 직전의 최신 = newId 보다 작은 것 중 최대. 그 판 기준으로 유효했던 상태가 이제 풀린다.
  const prev = sqlite
    .prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ? AND id < ?')
    .get(ws, name, newId) as { id: number | null };
  const wasEffective = row && prev.id !== null && row.status_report_id >= prev.id ? row : null;
  const lapsed = wasEffective ? toLapsedOut(wasEffective) : null;

  let status: StatusOut | null = null;
  if (declared) {
    const next: StatusRow = {
      workspace_id: ws,
      name,
      state: declared.state,
      status_report_id: newId,
      reason: declared.reason,
      target: null,
      decider: declared.decider,
      review_at: null,
      set_by: actorId,
      set_via: 'register',
      set_at: at,
    };
    upsertRow(next);
    insertEvent({
      ws,
      name,
      at,
      actor: actorId,
      via: 'register',
      before: wasEffective?.state ?? null,
      after: declared.state,
      reportId: newId,
      reason: declared.reason,
      decider: declared.decider,
    });
    status = toStatusOut(next);
  } else if (wasEffective) {
    insertEvent({
      ws,
      name,
      at,
      actor: actorId,
      via: 'register',
      before: wasEffective.state,
      after: null,
      reportId: newId,
    });
  }
  return { lapsed, status };
}
