import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { flowEdgesOf, flowNodesOf, narrowedEdgeCount, narrowedEdges, narrowedPage, narrowedPairs, type EdgeFilter } from '../flow/graph';
import { firstMessageIdAtOrAfter, parseSince } from '../messaging/session-counts';
import { ok, err } from './_response';
import { tr } from '../i18n';

// ⑤(10-19 · 설계 docs/DESIGN-anchor-requests-1019.md ⑤): 인자를 안 주면 옛 응답 그대로(노드 · 엣지 전부 — 큰 워크스페이스는 한도를 넘어
// response_too_large). 좁히는 선택 인자 — mode='pairs'(짝마다 수 · 마지막 엣지) · agent(그 에이전트가 낀 엣지) · since(그 시각 뒤 메시지의 엣지 —
// 엣지엔 시각이 없어 ⑧ 의 메시지 id 경계) · limit/before_id(최신부터 · all 모드). 쿼리는 REST GET /flow-graph 와 같은 서비스(src/flow/graph.ts).
export const AGENT_FLOW_MAX_LIMIT = 1_000;

export function registerGetFlowGraph(server: McpServer) {
  server.registerTool(
    'get_flow_graph',
    {
      title: 'Get Flow Graph',
      description:
        '플로우차트용 노드·엣지 데이터를 반환합니다. ' +
        '인자 없이 부르면 노드와 **엣지 전부**라 메시지가 많은 워크스페이스는 응답 한도를 넘습니다 — 좁히는 선택 인자: ' +
        'mode="pairs"(보낸 노드→받는 노드 짝마다 엣지 수 · 마지막 엣지 · message_id · 최근 활동 순 — 누가 누구와 얼마나 주고받았나) · ' +
        'agent(그 에이전트가 보낸 쪽이나 받는 쪽인 엣지만) · since(ISO 시각 — 그 뒤 메시지의 엣지만 · 엣지에는 시각이 없어 메시지 번호로 거른다) · ' +
        `limit(1~${AGENT_FLOW_MAX_LIMIT}) · before_id(all 모드에서 최신 엣지부터 limit 개 · 이어 받기는 응답의 next_before_id). 노드는 늘 전부 싣습니다.`,
      inputSchema: {
        workspace: z.string().describe('워크스페이스 ID'),
        mode: z.enum(['all', 'pairs']).optional().describe("'all'(기본 · 엣지 하나하나) 또는 'pairs'(짝마다 묶음)"),
        agent: z.string().optional().describe('이 에이전트가 낀 엣지만'),
        since: z.string().optional().describe('이 시각(ISO) 뒤 메시지의 엣지만'),
        limit: z.number().optional().describe(`최대 개수(1~${AGENT_FLOW_MAX_LIMIT}) — all 이면 최신 엣지부터 · pairs 면 최근 짝부터`),
        before_id: z.number().optional().describe('all 모드 이어 받기 — limit 과 함께만(아니면 before_id_needs_limit) · 이 엣지 id 보다 오래된 것만(응답의 next_before_id)'),
      },
    },
    async ({ workspace, mode, agent, since, limit, before_id }) => {
      const nodes = flowNodesOf(workspace);
      const nodeView = nodes.map((n) => ({ id: n.id, agent_id: n.agentId, label: n.label, pos_x: n.posX, pos_y: n.posY, color: n.color }));
      const edgeView = (e: ReturnType<typeof flowEdgesOf>[number]) => ({ id: e.id, from_node_id: e.fromNodeId, to_node_id: e.toNodeId, message_id: e.messageId, label: e.label, status: e.status });
      const narrowed = mode !== undefined || agent !== undefined || since !== undefined || limit !== undefined || before_id !== undefined;
      // 쿼리는 REST GET /flow-graph 와 같은 서비스(src/flow/graph.ts) — 인자가 없으면 옛 응답 그대로
      if (!narrowed) return ok({ nodes: nodeView, edges: flowEdgesOf(workspace).map(edgeView) });

      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > AGENT_FLOW_MAX_LIMIT)) {
        return err('limit_invalid', tr`limit 는 1~${AGENT_FLOW_MAX_LIMIT} 사이 정수입니다.`);
      }
      if (before_id !== undefined && (mode === 'pairs' || limit === undefined)) {
        return err('before_id_needs_limit', tr`before_id 는 all 모드에서 limit 과 함께만 씁니다(최신부터 이어 받기).`);
      }
      const filter: EdgeFilter = {};
      if (agent !== undefined) {
        const mine = nodes.filter((n) => n.agentId === agent).map((n) => n.id);
        if (!mine.length) return err('agent_not_in_graph', tr`${workspace} 그래프에 ${agent} 의 노드가 없습니다 — list_agents 로 ID 를 확인하세요.`);
        filter.nodeIds = new Set(mine);
      }
      let sinceIso: string | undefined;
      let fromMsgId: number | null | undefined;
      if (since !== undefined) {
        const at = parseSince(since);
        if (!at) return err('since_invalid', tr`since="${since}" 를 시각으로 읽지 못했습니다 — ISO 꼴(예 2026-10-19T00:00:00+09:00)로 주세요.`);
        sinceIso = at.iso;
        fromMsgId = firstMessageIdAtOrAfter(at.ms).id;
        filter.fromMsgId = fromMsgId;
      }
      // 좁히기는 SQL 로(리포트 #2211 파일-9 · 결정 ⑪ — 옛 판은 엣지 전부를 읽고 걸렀다 · 결과 · 차례는 같다 · src/flow/graph.ts)
      const edgesTotal = narrowedEdgeCount(workspace, filter);
      const echo = {
        ...(agent !== undefined ? { agent } : {}),
        ...(sinceIso ? { since: sinceIso, from_msg_id: fromMsgId } : {}),
      };
      if (mode === 'pairs') {
        const pairs = narrowedPairs(workspace, filter);
        const shown = limit !== undefined ? pairs.slice(0, limit) : pairs;
        return ok({ nodes: nodeView, mode: 'pairs', ...echo, pairs: shown, pairs_total: pairs.length, edges_total: edgesTotal, ...(shown.length < pairs.length ? { truncated: true } : {}) });
      }
      if (limit !== undefined) {
        const page = narrowedPage(workspace, filter, limit, before_id);
        return ok({ nodes: nodeView, mode: 'all', ...echo, order: 'newest_first', edges: page.rows.map(edgeView), edges_total: edgesTotal, next_before_id: page.next_before_id });
      }
      return ok({ nodes: nodeView, mode: 'all', ...echo, edges: narrowedEdges(workspace, filter).map(edgeView), edges_total: edgesTotal });
    },
  );
}
