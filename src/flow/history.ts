// 실행 히스토리 — 하루 동안 이 워크스페이스에서 일어난 일(기획 #1788 §01 · §02 → #2196 §04 · 소유자 11-07 "추천대로"). 읽기만.
//
// 방식 = **읽을 때 모으기**(#1788 §03): 툴 · REST 의 쓰기 길을 고치지 않고 이미 있는 표를 시각순으로 합친다 — 지난 기록도 첫날부터 보인다.
// 새로 남기는 것은 허브 기동 하나(hub_boots · src/mcp/hub-boots.ts).
//   · 메시지 = 한 줄씩(본문 없음 · 받는 쪽 · DM 이면 워크스페이스를 넘는다 · 그 줄기 번호) — scope.ts(덮는 색인만)
//   · 허브 알림(hub:…) = 같은 발신 · 같은 시각끼리 한 줄(도구 바뀜 알림은 에이전트마다 한 통이다)
//   · 리포트 올림(몇 판) · 리포트 상태 바뀜(누가 · 어느 길) · 인계 남김 · 받음 · 파일 새 판 · 등록 · 컨텍스트 바뀜/지움(누가 = 기록 없음)
//   · 머신 잠금 = **잠금 한 건에 한 줄**(잡음 · 연장 n · 풂/만료 · 쥔 시간) — 자동 연장이 5분마다라 접지 않으면 히스토리를 덮는다(기획 §04)
//   · 허브 기동(커밋 · 기동 방식 · 지난 살아 있음 = 내려간 때) · DB 이동 적용(_migrations) — 워크스페이스와 무관하게 보인다
//   ⛔ 오류 · 경고는 넣지 않는다(#1788 · 10-29 소유자 "구조적 문제는 제외") · 메시지 읽음(read_at)은 넣지 않는다(D3).
// 허브 전체(관리 탭 · 기획 #2411 · 11-18) = 아래 hubHistoryView — 같은 재료 · 같은 SQL 을 워크스페이스마다 돌린 합(docs/claude/admin.md).
// 변경 토큰을 걸지 않는다 — machine_* · report_status_events · context_snapshots · hub_boots · _migrations 는 감시 표가 아니다(WATCHED_TABLES 그대로
// · 기획 §05). 본문 해시 ETag(304) + 화면의 changed 이벤트 + 60초 안전망으로 본다.
import { sqlite } from '../db';
import { normalizeTs } from '../util/local-time';
import { hubBootsBetween } from '../mcp/hub-boots';
import type { DayRange } from './day';
import { dayThreads, threadIndex } from './threads';
import type { MsgHead } from './scope';
import { ROW_TEXT_HEAD } from '../tools/response-budget';

/** 한 번에 싣는 줄 상한 — 넘으면 truncated(조용히 자르지 않는다) */
export const HISTORY_MAX_LINES = 3000;

export const HISTORY_SQL = {
  reports:
    'SELECT id, agent_id AS agentId, name, title, created_at AS at FROM reports WHERE workspace_id = ? AND created_at >= ? AND created_at < ?',
  reportVersion: 'SELECT COUNT(*) AS n FROM reports WHERE workspace_id = ? AND name = ? AND id <= ?',
  reportStatus:
    'SELECT id, name, at, actor, via, before_state AS beforeState, after_state AS afterState, report_id AS reportId FROM report_status_events WHERE workspace_id = ? AND at >= ? AND at < ?',
  entries:
    'SELECT id, kind, from_agent_id AS fromAgent, to_role AS toRole, created_at AS at, acked_at AS ackedAt, acked_by AS ackedBy FROM entries WHERE workspace_id = ? AND ((created_at >= ? AND created_at < ?) OR (acked_at >= ? AND acked_at < ?))',
  claims:
    'SELECT c.id, m.name AS machine, c.agent_id AS agentId, c.mode, c.status, c.end_reason AS endReason, c.requested_at AS requestedAt, c.granted_at AS grantedAt, c.ended_at AS endedAt FROM machine_claims c JOIN machines m ON m.id = c.machine_id WHERE c.workspace_id = ? AND c.requested_at < ? AND (c.ended_at IS NULL OR c.ended_at >= ?)',
  claimExtended: "SELECT COUNT(*) AS n FROM machine_events WHERE claim_id = ? AND kind = 'extended'",
  files:
    'SELECT v.file_id AS fileId, f.name, f.scope, v.version, v.uploaded_by AS by, v.completed_at AS at FROM hub_file_versions v JOIN hub_files f ON f.id = v.file_id WHERE f.workspace_id = ? AND v.version IS NOT NULL AND v.completed_at >= ? AND v.completed_at < ?',
  agents: 'SELECT id, registered_at AS at FROM agents WHERE workspace_id = ? AND registered_at >= ? AND registered_at < ?',
  context: 'SELECT key, updated_at AS at FROM shared_context WHERE workspace_id = ? AND updated_at >= ? AND updated_at < ?',
  snapshots: 'SELECT key, snapshot_at AS at, reason FROM context_snapshots WHERE workspace_id = ? AND snapshot_at >= ? AND snapshot_at < ?',
  migrations: 'SELECT name, applied_at AS at FROM _migrations WHERE applied_at >= ? AND applied_at < ?',
} as const;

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
      /** 그날 앞에 잡은 잠금이 이어진다 */
      carried: boolean;
    }
  | { kind: 'file'; at: string; fileId: string; name: string; scope: string; version: number; by: string }
  | { kind: 'agent'; at: string; agentId: string }
  | { kind: 'context'; at: string; key: string; what: 'changed' | 'overwritten' | 'patched' | 'deleted' }
  | { kind: 'hub_boot'; at: string; commit: string | null; dirty: boolean | null; boot: string; version: string | null; prevAliveAt: string | null }
  | { kind: 'migration'; at: string; name: string };

export interface HistoryView {
  workspace: string;
  date: string;
  prevDate: string;
  nextDate: string | null;
  today: boolean;
  /** 시각 역순(새것부터) */
  lines: HistoryLine[];
  /** 종류별 수(자르기 전) */
  counts: Record<string, number>;
  truncated: boolean;
  /** 읽지 못한 재료(표가 없는 배포 창 등) — 조용히 빼지 않고 이름을 밝힌다 */
  skipped: string[];
}

/** 목록에 싣는 리포트 제목 길이(글자 · 코드포인트) — 에이전트가 단 제목이 수천 자인 판이 있다 · 전체는 Reports 탭 · 목록 줄 긴 글의 정본(ROW_TEXT_HEAD)에서(#2211 §06 G2) */
export const TITLE_HEAD = ROW_TEXT_HEAD;
export const titleHead = (s: string): string => {
  const cs = Array.from(s);
  return cs.length > TITLE_HEAD ? `${cs.slice(0, TITLE_HEAD).join('')}…` : s;
};

const SNAPSHOT_WHAT: Record<string, 'overwritten' | 'patched' | 'deleted'> = {
  set_context: 'overwritten',
  patch_context: 'patched',
  delete_context: 'deleted',
};

/** 그날 메시지 머리 + 그 워크스페이스에서 본 줄기 번호(threads.ts 와 같은 묶기) */
interface Placed {
  m: MsgHead;
  threadId: number | null;
}

function placedOf(ws: string, day: DayRange): Placed[] {
  const dt = dayThreads(ws, day);
  const tIndex = threadIndex(dt.threads);
  return dt.messages.map((m) => ({ m, threadId: tIndex.get(m.id) ?? null }));
}

/** 표가 없으면(배포 창 · 시험 DB 의 _migrations) 그 재료만 빼고 이름을 남긴다 */
function guarded(skipped: string[]) {
  return (name: string, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      if (/no such table/i.test(String((err as Error)?.message))) skipped.push(name);
      else throw err;
    }
  };
}

const all = <T>(sql: string, ...args: unknown[]) => sqlite.prepare(sql).all(...args) as T[];

/** 메시지 · 허브 알림 줄 — tag = 줄 끝에 워크스페이스 칸(허브 전체 · 알림은 null) */
function messageLines(placed: readonly Placed[], push: (l: HistoryLine, ws: string | null) => void): void {
  const notices = new Map<string, { sender: string; at: string; to: string[]; ids: number[] }>();
  for (const { m, threadId } of placed) {
    const at = normalizeTs(m.at);
    if (!at) continue;
    if (m.system) {
      const k = `${m.from}|${at}`;
      const n = notices.get(k) ?? { sender: m.from ?? 'hub:', at, to: [], ids: [] };
      n.to.push(...m.to.map((t) => t.agent));
      n.ids.push(m.id);
      notices.set(k, n);
      continue;
    }
    push(
      {
        kind: 'message',
        at,
        id: m.id,
        from: m.from,
        to: m.to.map((t) => t.agent),
        type: m.type,
        ref: m.ref,
        cross: m.cross,
        fromWorkspace: m.foreign ? m.ws : null,
        threadId,
      },
      m.ws,
    );
  }
  for (const n of notices.values()) push({ kind: 'notice', ...n }, null);
}

/** 메시지 밖 재료 — 워크스페이스 하나(SQL 은 HISTORY_SQL 그대로 · 워크스페이스 칸 = ?) */
function workspaceLines(ws: string, s: string, e: string, push: (l: HistoryLine, ws: string | null) => void, guard: ReturnType<typeof guarded>): void {
  const add = (l: HistoryLine) => push(l, ws);
  guard('reports', () => {
    const ver = sqlite.prepare(HISTORY_SQL.reportVersion);
    for (const r of all<{ id: number; agentId: string | null; name: string | null; title: string; at: string }>(HISTORY_SQL.reports, ws, s, e))
      add({
        kind: 'report',
        at: r.at,
        id: r.id,
        agentId: r.agentId,
        name: r.name,
        title: titleHead(r.title),
        version: r.name === null ? null : (ver.get(ws, r.name, r.id) as { n: number }).n,
      });
  });
  guard('report_status_events', () => {
    for (const r of all<{ name: string; at: string; actor: string; via: string; beforeState: string | null; afterState: string | null; reportId: number }>(
      HISTORY_SQL.reportStatus,
      ws,
      s,
      e,
    ))
      add({ kind: 'report_status', at: r.at, name: r.name, actor: r.actor, via: r.via, before: r.beforeState, after: r.afterState, reportId: r.reportId });
  });
  guard('entries', () => {
    const inDay = (t: string | null) => t !== null && t >= s && t < e;
    for (const r of all<{ id: number; kind: string; fromAgent: string | null; toRole: string; at: string | null; ackedAt: string | null; ackedBy: string | null }>(
      HISTORY_SQL.entries,
      ws,
      s,
      e,
      s,
      e,
    )) {
      if (inDay(r.at)) add({ kind: 'entry', at: r.at!, id: r.id, entryKind: r.kind, from: r.fromAgent, toRole: r.toRole });
      if (inDay(r.ackedAt)) add({ kind: 'entry_ack', at: r.ackedAt!, id: r.id, entryKind: r.kind, by: r.ackedBy, toRole: r.toRole });
    }
  });
  guard('machine_claims', () => {
    const ext = sqlite.prepare(HISTORY_SQL.claimExtended);
    for (const c of all<{
      id: string;
      machine: string;
      agentId: string;
      mode: string;
      status: string;
      endReason: string | null;
      requestedAt: string;
      grantedAt: string | null;
      endedAt: string | null;
    }>(HISTORY_SQL.claims, ws, e, s))
      add({
        kind: 'machine',
        at: c.requestedAt,
        claimId: c.id,
        machine: c.machine,
        agentId: c.agentId,
        mode: c.mode,
        status: c.status,
        endReason: c.endReason,
        requestedAt: c.requestedAt,
        grantedAt: c.grantedAt,
        endedAt: c.endedAt,
        extended: (ext.get(c.id) as { n: number }).n,
        carried: c.requestedAt < s,
      });
  });
  guard('hub_file_versions', () => {
    for (const f of all<{ fileId: string; name: string; scope: string; version: number; by: string; at: string }>(HISTORY_SQL.files, ws, s, e))
      add({ kind: 'file', at: f.at, fileId: f.fileId, name: f.name, scope: f.scope, version: f.version, by: f.by });
  });
  guard('agents', () => {
    for (const a of all<{ id: string; at: string }>(HISTORY_SQL.agents, ws, s, e)) add({ kind: 'agent', at: a.at, agentId: a.id });
  });
  guard('context', () => {
    // 스냅샷 = 파괴적 쓰기 직전 값(덮어씀 · 고침 · 지움) · 지금 값의 마지막 쓰기는 같은 순간의 스냅샷이 없을 때만(같은 쓰기를 두 번 세지 않게)
    const snaps = all<{ key: string; at: string; reason: string }>(HISTORY_SQL.snapshots, ws, s, e);
    for (const x of snaps) add({ kind: 'context', at: x.at, key: x.key, what: SNAPSHOT_WHAT[x.reason] ?? 'changed' });
    for (const c of all<{ key: string; at: string }>(HISTORY_SQL.context, ws, s, e)) {
      const t = Date.parse(c.at);
      if (!snaps.some((x) => x.key === c.key && Math.abs(Date.parse(x.at) - t) < 2000)) add({ kind: 'context', at: c.at, key: c.key, what: 'changed' });
    }
  });
}

/** 워크스페이스와 무관한 재료 — 허브 기동 · DB 이동 적용 */
function hubLines(s: string, e: string, push: (l: HistoryLine, ws: string | null) => void, guard: ReturnType<typeof guarded>): void {
  guard('hub_boots', () => {
    for (const b of hubBootsBetween(s, e))
      push(
        {
          kind: 'hub_boot',
          at: b.startedAt,
          commit: b.buildCommit,
          dirty: b.buildDirty === null ? null : b.buildDirty === 1,
          boot: b.bootKind,
          version: b.buildVersion,
          prevAliveAt: b.prevAliveAt,
        },
        null,
      );
  });
  guard('_migrations', () => {
    for (const m of all<{ name: string; at: string }>(HISTORY_SQL.migrations, s, e)) push({ kind: 'migration', at: m.at, name: m.name }, null);
  });
}

/** 종류별 수(자르기 전) · 새것부터 · 상한 */
function finish<L extends HistoryLine>(lines: L[]): { lines: L[]; counts: Record<string, number>; truncated: boolean } {
  const counts: Record<string, number> = {};
  for (const l of lines) counts[l.kind] = (counts[l.kind] ?? 0) + 1;
  lines.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const truncated = lines.length > HISTORY_MAX_LINES;
  return { lines: truncated ? lines.slice(0, HISTORY_MAX_LINES) : lines, counts, truncated };
}

const dayBounds = (day: DayRange): [string, string] => [new Date(day.startMs).toISOString(), new Date(day.endMs).toISOString()];

export function historyView(ws: string, day: DayRange): HistoryView {
  const [s, e] = dayBounds(day);
  const lines: HistoryLine[] = [];
  const skipped: string[] = [];
  const guard = guarded(skipped);
  const push = (l: HistoryLine) => {
    lines.push(l);
  };
  // 메시지 · 허브 알림 — 줄기 번호는 대화 줄기와 같은 묶기(threads.ts)
  messageLines(placedOf(ws, day), push);
  workspaceLines(ws, s, e, push, guard);
  hubLines(s, e, push, guard);
  const f = finish(lines);
  return { workspace: ws, date: day.date, prevDate: day.prevDate, nextDate: day.nextDate, today: day.today, lines: f.lines, counts: f.counts, truncated: f.truncated, skipped };
}

// ─── 허브 전체(관리 탭 E · 기획 #2411 · 11-18) ─────────────────────────────────
// 위와 **같은 재료 · 같은 SQL** — 워크스페이스 칸만 넓힌다(워크스페이스마다 돌린 합 · 줄마다 워크스페이스 칸). 본문은 안 싣는다.
//   · 메시지 = 그 메시지의 워크스페이스 차례에서 한 번(그 워크스페이스에서 본 줄기 번호) — 다른 워크스페이스에서 온 DM 이 두 번 서지 않게.
//     워크스페이스 없는 메시지(허브 알림)는 닿는 워크스페이스 어디서 보든 한 번(번호로 겹침을 뺀다) → 같은 발신 · 같은 시각끼리 한 줄.
//   · 허브 기동 · DB 이동은 한 번. 변경 토큰 없음(위와 같다 — 감시 표 밖 재료).
//   ⛔ 워크스페이스 쪽 SQL 을 `workspace_id = ? OR ? IS NULL` 꼴로 바꾸지 마라 — 색인을 못 타고 워크스페이스 하나짜리 Flow 까지 느려진다.
export const HUB_HISTORY_SQL = { workspaces: 'SELECT id FROM workspaces ORDER BY id' } as const;

export type HubHistoryLine = HistoryLine & {
  /** 그 일이 일어난 워크스페이스 — null = 허브 알림 · 허브 기동 · DB 이동 */
  workspace: string | null;
};
export interface HubHistoryView {
  scope: 'hub';
  date: string;
  prevDate: string;
  nextDate: string | null;
  today: boolean;
  /** 허브의 워크스페이스 전부(거르개 · 이름 차례) */
  workspaces: string[];
  /** 시각 역순(새것부터) */
  lines: HubHistoryLine[];
  counts: Record<string, number>;
  truncated: boolean;
  skipped: string[];
}

export function hubHistoryView(day: DayRange): HubHistoryView {
  const [s, e] = dayBounds(day);
  const wss = all<{ id: string }>(HUB_HISTORY_SQL.workspaces).map((r) => r.id);
  const lines: HubHistoryLine[] = [];
  const skipped: string[] = [];
  const guard = guarded(skipped);
  const push = (l: HistoryLine, ws: string | null) => {
    lines.push({ ...l, workspace: ws });
  };

  const seen = new Set<number>();
  const placed: Placed[] = [];
  for (const ws of wss)
    for (const p of placedOf(ws, day)) {
      if (p.m.foreign && p.m.ws !== null) continue; // 그 메시지의 워크스페이스 차례에서 싣는다
      if (seen.has(p.m.id)) continue;
      seen.add(p.m.id);
      placed.push(p);
    }
  placed.sort((a, b) => a.m.id - b.m.id);
  messageLines(placed, push);
  for (const ws of wss) workspaceLines(ws, s, e, push, guard);
  hubLines(s, e, push, guard);
  const f = finish(lines);
  return {
    scope: 'hub',
    date: day.date,
    prevDate: day.prevDate,
    nextDate: day.nextDate,
    today: day.today,
    workspaces: wss,
    lines: f.lines,
    counts: f.counts,
    truncated: f.truncated,
    skipped: [...new Set(skipped)],
  };
}
