// 플로 그래프(노드 · 엣지) 서비스 — MCP `get_flow_graph` 와 REST `GET /flow-graph` 가 **같은 함수**를 부른다
// (루트 규칙 "같은 일을 하는 MCP 툴과 같은 서비스 함수" · 설계 docs/DESIGN-anchor-requests-1019.md ⑤ · 10-19 전엔 두 입구에 쿼리가 따로 있었다).
// 읽기만 한다. 응답 모양(camelCase · snake_case)은 입구마다 그대로 — 여기서는 행만 준다.
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { flowEdges, flowNodes } from '../db/schema';

export type FlowNodeRow = typeof flowNodes.$inferSelect;
export type FlowEdgeRow = typeof flowEdges.$inferSelect;

/** 그 워크스페이스의 노드 전부 */
export function flowNodesOf(workspace: string): FlowNodeRow[] {
  return db.select().from(flowNodes).where(eq(flowNodes.workspaceId, workspace)).all();
}

/** 그 워크스페이스의 엣지 전부 — 색인(workspace_id) 순 = id 순 */
export function flowEdgesOf(workspace: string): FlowEdgeRow[] {
  return db.select().from(flowEdges).where(eq(flowEdges.workspaceId, workspace)).all();
}

/**
 * 짝(보낸 노드 → 받는 노드)마다 최신(가장 큰 id) 엣지 하나 — 대시보드 그래프가 그리는 것.
 * 순서 = 그 짝이 처음 나온 순서(Map 은 값을 바꿔도 자리를 지킨다) — 옛 REST 와 바이트까지 같게.
 */
export function latestPerPair<T extends { id: number; fromNodeId: number | null; toNodeId: number | null }>(edges: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const e of edges) {
    const k = `${e.fromNodeId}->${e.toNodeId}`;
    const cur = latest.get(k);
    if (!cur || e.id > cur.id) latest.set(k, e);
  }
  return [...latest.values()];
}

// ─── MCP 선택 인자(⑤ 2단계) — 인자를 안 주면 아무것도 안 바뀐다 ──────────────────────────────
// 엣지에는 시각 칸이 없다 → 기간은 메시지 id 경계(⑧ 의 firstMessageIdAtOrAfter)로 거른다 · 메시지 없는 엣지는 기간을 주면 빠진다.

export interface EdgeFilter {
  /** 이 노드들이 보낸 쪽이나 받는 쪽인 엣지만(에이전트의 노드) */
  nodeIds?: ReadonlySet<number>;
  /** 이 메시지 id 이상인 엣지만 — null 이면 그 기간에 메시지가 없다(엣지 0) */
  fromMsgId?: number | null;
}

/** 거르기(순서 그대로) — 순수 */
export function filterEdges<T extends { fromNodeId: number | null; toNodeId: number | null; messageId: number | null }>(edges: readonly T[], f: EdgeFilter): T[] {
  return edges.filter((e) => {
    if (f.nodeIds && !(f.nodeIds.has(e.fromNodeId ?? -1) || f.nodeIds.has(e.toNodeId ?? -1))) return false;
    if (f.fromMsgId !== undefined) {
      if (f.fromMsgId === null || e.messageId == null || e.messageId < f.fromMsgId) return false;
    }
    return true;
  });
}

export interface FlowPair {
  from_node_id: number | null;
  to_node_id: number | null;
  /** 그 짝의 엣지 수(거른 뒤) */
  count: number;
  last_edge_id: number;
  last_message_id: number | null;
  /** 마지막 엣지의 종류 · 상태 */
  label: string | null;
  status: string | null;
}

/** 짝마다 묶기 — 수 · 마지막 엣지 · 최근 활동 순(마지막 엣지 id 내림) · 순수 */
export function pairsOf(edges: readonly FlowEdgeRow[]): FlowPair[] {
  const m = new Map<string, FlowPair>();
  for (const e of edges) {
    const k = `${e.fromNodeId}->${e.toNodeId}`;
    const p = m.get(k);
    if (!p) m.set(k, { from_node_id: e.fromNodeId, to_node_id: e.toNodeId, count: 1, last_edge_id: e.id, last_message_id: e.messageId, label: e.label, status: e.status });
    else {
      p.count++;
      if (e.id > p.last_edge_id) Object.assign(p, { last_edge_id: e.id, last_message_id: e.messageId, label: e.label, status: e.status });
    }
  }
  return [...m.values()].sort((a, b) => b.last_edge_id - a.last_edge_id);
}

/** 최신부터 한 쪽 — before_id 보다 작은 id 중 limit 개 · 더 있으면 next_before_id · 순수 */
export function pageNewest<T extends { id: number }>(edges: readonly T[], limit: number, beforeId?: number): { rows: T[]; next_before_id: number | null } {
  const desc = edges.filter((e) => beforeId === undefined || e.id < beforeId).sort((a, b) => b.id - a.id);
  const rows = desc.slice(0, limit);
  return { rows, next_before_id: desc.length > limit ? rows[rows.length - 1].id : null };
}

// ─── 좁히기를 SQL 로(리포트 #2211 파일-9 · 결정 ⑪ · 11-16 묶음 L) ───────────────────────────────────────────────
// 옛 판은 좁혀도(agent · since · limit · pairs) 그 워크스페이스 엣지를 **전부** JS 로 읽어 걸렀다(filterEdges → pairsOf · pageNewest) — 큰
// 워크스페이스는 좁힐수록 손해였다. 이제 같은 거르기 · 묶기 · 쪽을 SQL 로(결과 · 차례는 위 순수 함수와 같다 — test/flow-graph-sql.test.ts 가
// 무작위 그래프로 대조). ⛔ 인자 없는 기본(flowEdgesOf = 엣지 전부)은 그대로(결정 ⑪ — 응답 · 설명이 바뀐다).

/** EdgeFilter → SQL 조건 · fromMsgId=null(그 기간에 메시지 없음)이면 null = 엣지 0 */
function edgeWhere(workspace: string, f: EdgeFilter): SQL | null {
  if (f.fromMsgId === null) return null;
  const conds: (SQL | undefined)[] = [eq(flowEdges.workspaceId, workspace)];
  if (f.nodeIds) {
    const ids = [...f.nodeIds];
    conds.push(ids.length ? or(inArray(flowEdges.fromNodeId, ids), inArray(flowEdges.toNodeId, ids)) : sql`0`);
  }
  if (f.fromMsgId !== undefined) conds.push(isNotNull(flowEdges.messageId), gte(flowEdges.messageId, f.fromMsgId));
  return and(...conds) ?? null;
}

/** 거른 엣지 수(쪽과 무관 — 응답의 edges_total) */
export function narrowedEdgeCount(workspace: string, f: EdgeFilter): number {
  const w = edgeWhere(workspace, f);
  if (!w) return 0;
  return db.select({ n: count() }).from(flowEdges).where(w).get()?.n ?? 0;
}

/** 거른 엣지 전부 — id 차례(flowEdgesOf 와 같은 차례 · filterEdges(flowEdgesOf(ws), f) 와 같다) */
export function narrowedEdges(workspace: string, f: EdgeFilter): FlowEdgeRow[] {
  const w = edgeWhere(workspace, f);
  if (!w) return [];
  return db.select().from(flowEdges).where(w).orderBy(asc(flowEdges.id)).all();
}

/** 최신부터 한 쪽 — pageNewest(filterEdges(…), limit, beforeId) 와 같다(limit + 1 줄로 "더 있다"를 본다) */
export function narrowedPage(workspace: string, f: EdgeFilter, limit: number, beforeId?: number): { rows: FlowEdgeRow[]; next_before_id: number | null } {
  const w = edgeWhere(workspace, f);
  if (!w) return { rows: [], next_before_id: null };
  const got = db
    .select()
    .from(flowEdges)
    .where(beforeId === undefined ? w : and(w, lt(flowEdges.id, beforeId)))
    .orderBy(desc(flowEdges.id))
    .limit(limit + 1)
    .all();
  const rows = got.slice(0, limit);
  return { rows, next_before_id: got.length > limit ? rows[rows.length - 1].id : null };
}

/** 짝마다 묶기 — pairsOf(filterEdges(…)) 와 같다(수 · 마지막 엣지 · 최근 활동 순) */
export function narrowedPairs(workspace: string, f: EdgeFilter): FlowPair[] {
  const w = edgeWhere(workspace, f);
  if (!w) return [];
  const g = db
    .select({ last: sql<number>`MAX(${flowEdges.id})`.as('last'), c: count().as('c') })
    .from(flowEdges)
    .where(w)
    .groupBy(flowEdges.fromNodeId, flowEdges.toNodeId)
    .as('g');
  return db
    .select({
      from_node_id: flowEdges.fromNodeId,
      to_node_id: flowEdges.toNodeId,
      count: g.c,
      last_edge_id: flowEdges.id,
      last_message_id: flowEdges.messageId,
      label: flowEdges.label,
      status: flowEdges.status,
    })
    .from(g)
    .innerJoin(flowEdges, eq(flowEdges.id, g.last))
    .orderBy(desc(flowEdges.id))
    .all();
}
