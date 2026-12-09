// 플로 그래프 서비스(src/flow/graph.ts · ⑤ 1단계 리팩터) — 계약을 고정한다:
//   ① REST GET /flow-graph 응답이 옛 계산(엣지 전부 → 짝마다 최신 · 짝이 처음 나온 순서)과 **칸 순서까지** 같다
//   ② MCP get_flow_graph 응답이 옛 계산(노드 · 엣지 전부 · snake_case)과 같다
//   ③ 두 입구는 같은 서비스를 부른다 — 라우트 · 툴 파일에 flow_edges 쿼리가 따로 없다(소스)
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { db, sqlite } from '../src/db';
import { agents, flowEdges, flowNodes, projects, workspaces } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { registerGetFlowGraph } from '../src/tools/get-flow-graph';
import { latestPerPair } from '../src/flow/graph';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerGetFlowGraph]);
const WS = 'fg-ws';
let app: FastifyInstance;

before(async () => {
  db.insert(workspaces).values([{ id: WS, name: 'fg' }, { id: 'fg-other', name: 'o' }]).run();
  db.insert(projects).values([{ id: 'fg-p', workspaceId: WS, name: 'p' }, { id: 'fg-op', workspaceId: 'fg-other', name: 'p' }]).run();
  const ag = ['a', 'b', 'c'].map((x) => ({ id: `fg-${x}`, projectId: 'fg-p', workspaceId: WS, status: 'online' as const }));
  db.insert(agents).values([...ag, { id: 'fg-o', projectId: 'fg-op', workspaceId: 'fg-other', status: 'online' }]).run();
  const nodeIds = ag.map((a, k) => db.insert(flowNodes).values({ workspaceId: WS, agentId: a.id, label: a.id, posX: 10 * k, posY: 5 }).returning({ id: flowNodes.id }).get().id);
  const other = db.insert(flowNodes).values({ workspaceId: 'fg-other', agentId: 'fg-o', label: 'o' }).returning({ id: flowNodes.id }).get().id;
  // 짝이 섞여 나오고 같은 짝이 여러 번 · 다른 워크스페이스 엣지도 끼움
  const pairs: Array<[number, number]> = [[0, 1], [1, 2], [0, 1], [2, 0], [1, 2], [0, 2], [0, 1], [2, 0]];
  pairs.forEach(([f, t], k) => {
    db.insert(flowEdges).values({ workspaceId: WS, fromNodeId: nodeIds[f], toNodeId: nodeIds[t], messageId: null, label: k % 2 ? 'notify' : 'question', status: k % 3 ? 'pending' : 'read' }).run();
    if (k === 3) db.insert(flowEdges).values({ workspaceId: 'fg-other', fromNodeId: other, toNodeId: other, label: 'notify' }).run();
  });
  app = await buildApiApp();
});
after(async () => {
  await app.close();
});

/** 옛 REST 계산(⑤ 전 src/api/routes/flow.ts 그대로) */
function oldRest(workspace: string) {
  const nodes = sqlite.prepare('SELECT id, agent_id AS agentId, label, pos_x AS posX, pos_y AS posY, color FROM flow_nodes WHERE workspace_id = ?').all(workspace);
  const allEdges = sqlite.prepare('SELECT id, from_node_id AS fromNodeId, to_node_id AS toNodeId, message_id AS messageId, label, status FROM flow_edges WHERE workspace_id = ?').all(workspace) as Array<{ id: number; fromNodeId: number; toNodeId: number }>;
  const latestByDir = new Map<string, (typeof allEdges)[number]>();
  for (const edge of allEdges) {
    const dirKey = `${edge.fromNodeId}->${edge.toNodeId}`;
    const existing = latestByDir.get(dirKey);
    if (!existing || edge.id > existing.id) latestByDir.set(dirKey, edge);
  }
  return { workspace, nodes, edges: Array.from(latestByDir.values()) };
}

test('① REST GET /flow-graph — 옛 계산과 칸 순서까지 같다(짝마다 최신 · 처음 나온 순서)', async () => {
  const res = await app.inject({ method: 'GET', url: `/flow-graph?workspace=${WS}` });
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.stringify(JSON.parse(res.body)), JSON.stringify(oldRest(WS)));
  assert.equal(JSON.parse(res.body).edges.length, 4, '짝 넷(0→1 · 1→2 · 2→0 · 0→2)');
});

test('② MCP get_flow_graph — 옛 계산(전부 · snake_case)과 같다', async () => {
  const r = await call('get_flow_graph', { workspace: WS });
  const nodes = sqlite.prepare('SELECT id, agent_id, label, pos_x, pos_y, color FROM flow_nodes WHERE workspace_id = ?').all(WS);
  const edges = sqlite.prepare('SELECT id, from_node_id, to_node_id, message_id, label, status FROM flow_edges WHERE workspace_id = ?').all(WS);
  assert.equal(JSON.stringify(r), JSON.stringify({ nodes, edges }));
  assert.equal(r.edges.length, 8);
});

test('② latestPerPair — 값이 바뀌어도 짝의 자리는 처음 나온 곳', () => {
  const e = (id: number, f: number, t: number) => ({ id, fromNodeId: f, toNodeId: t });
  assert.deepEqual(latestPerPair([e(1, 1, 2), e(2, 2, 3), e(3, 1, 2), e(4, null as unknown as number, 2)]).map((x) => x.id), [3, 2, 4]);
});

test('③ 두 입구는 같은 서비스 — 라우트 · 툴에 flow_edges 쿼리가 따로 없다', () => {
  for (const f of ['src/api/routes/flow.ts', 'src/tools/get-flow-graph.ts']) {
    const src = readFileSync(join(__dirname, '..', f), 'utf8');
    assert.ok(src.includes("from '../flow/graph'") || src.includes("from '../../flow/graph'"), `${f}: 서비스를 안 부른다`);
    assert.ok(!/\.from\(flowEdges\)/.test(src), `${f}: flow_edges 를 직접 읽는다`);
  }
});
