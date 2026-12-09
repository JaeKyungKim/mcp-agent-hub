// get_flow_graph 선택 인자(⑤ 2단계) — 계약을 고정한다:
//   ① pairs — 짝마다 수 · 마지막 엣지(id · message_id · label · status) · 최근 활동 순 · limit → truncated · pairs_total · edges_total
//   ② agent — 그 에이전트의 노드가 보낸 쪽이나 받는 쪽인 엣지만 · 그래프에 없으면 agent_not_in_graph
//   ③ since — 그 시각 뒤 메시지의 엣지만(메시지 id 경계 · 메시지 없는 엣지는 빠짐) · 뒤에 메시지가 없으면 0 · 못 읽으면 since_invalid
//   ④ limit/before_id — all 모드 최신부터 · next_before_id 로 이어 받으면 전부 · before_id 는 limit 과 함께만 · limit 범위
//   ⑤ 인자를 섞어도 된다 · 노드는 늘 전부 · 순수 함수(filterEdges · pairsOf · pageNewest)
import './setup-testdb';

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db';
import { agents, flowEdges, flowNodes, messages, projects, workspaces } from '../src/db/schema';
import { registerGetFlowGraph } from '../src/tools/get-flow-graph';
import { filterEdges, pageNewest, pairsOf } from '../src/flow/graph';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerGetFlowGraph]);
const WS = 'fga-ws';
const T0 = Date.UTC(2026, 9, 10);
const at = (k: number) => new Date(T0 + k * 3600_000).toISOString();
const node: Record<string, number> = {};
let edgeIds: number[] = [];

before(() => {
  db.insert(workspaces).values({ id: WS, name: 'fga' }).run();
  db.insert(projects).values({ id: 'fga-p', workspaceId: WS, name: 'p' }).run();
  for (const x of ['a', 'b', 'c']) {
    db.insert(agents).values({ id: `fga-${x}`, projectId: 'fga-p', workspaceId: WS, status: 'online' }).run();
    node[x] = db.insert(flowNodes).values({ workspaceId: WS, agentId: `fga-${x}`, label: x }).returning({ id: flowNodes.id }).get().id;
  }
  // 메시지 k = 0..9 (k 시간) · 엣지 = (보낸 · 받는 · 메시지 k) — 마지막 하나는 메시지 없음
  const plan: Array<[string, string, number | null]> = [['a', 'b', 0], ['b', 'c', 1], ['a', 'b', 2], ['c', 'a', 3], ['a', 'b', 4], ['b', 'c', 5], ['a', 'c', 6], ['c', 'a', 7], ['a', 'b', 8], ['b', 'a', null]];
  edgeIds = plan.map(([f, t, k]) => {
    let mid: number | null = null;
    if (k !== null) mid = db.insert(messages).values({ fromAgentId: `fga-${f}`, workspaceId: WS, content: `m${k}`, type: 'notify', createdAt: at(k) }).returning({ id: messages.id }).get().id;
    return db.insert(flowEdges).values({ workspaceId: WS, fromNodeId: node[f], toNodeId: node[t], messageId: mid, label: k !== null && k % 2 ? 'question' : 'notify', status: 'pending' }).returning({ id: flowEdges.id }).get().id;
  });
});

test('① pairs — 수 · 마지막 엣지 · 최근 활동 순 · limit · 총수', async () => {
  const r = await call('get_flow_graph', { workspace: WS, mode: 'pairs' });
  assert.equal(r.mode, 'pairs');
  assert.equal(r.nodes.length, 3);
  const key = (p: { from_node_id: number; to_node_id: number }) => `${p.from_node_id}->${p.to_node_id}`;
  const ab = r.pairs.find((p: { from_node_id: number; to_node_id: number }) => key(p) === `${node.a}->${node.b}`);
  assert.deepEqual([ab.count, ab.last_edge_id], [4, edgeIds[8]]);
  assert.deepEqual(r.pairs.map((p: { last_edge_id: number }) => p.last_edge_id), [...r.pairs.map((p: { last_edge_id: number }) => p.last_edge_id)].sort((x, y) => y - x));
  assert.deepEqual([r.pairs_total, r.edges_total, 'truncated' in r], [5, 10, false]);
  const lim = await call('get_flow_graph', { workspace: WS, mode: 'pairs', limit: 2 });
  assert.deepEqual([lim.pairs.length, lim.pairs_total, lim.truncated], [2, 5, true]);
});

test('② agent — 낀 엣지만 · 없으면 agent_not_in_graph', async () => {
  const r = await call('get_flow_graph', { workspace: WS, agent: 'fga-c' });
  assert.deepEqual(r.edges.map((e: { id: number }) => e.id), [edgeIds[1], edgeIds[3], edgeIds[5], edgeIds[6], edgeIds[7]]);
  assert.equal(r.agent, 'fga-c');
  assert.equal((await call('get_flow_graph', { workspace: WS, agent: 'nobody' })).error, 'agent_not_in_graph');
});

test('③ since — 그 뒤 메시지의 엣지만 · 메시지 없는 엣지 빠짐 · 뒤에 없으면 0 · since_invalid', async () => {
  const r = await call('get_flow_graph', { workspace: WS, since: at(6) });
  assert.deepEqual(r.edges.map((e: { id: number }) => e.id), [edgeIds[6], edgeIds[7], edgeIds[8]]);
  assert.equal(r.since, at(6));
  const none = await call('get_flow_graph', { workspace: WS, since: '2099-01-01T00:00:00Z' });
  assert.deepEqual([none.edges.length, none.from_msg_id], [0, null]);
  assert.equal((await call('get_flow_graph', { workspace: WS, since: '어제' })).error, 'since_invalid');
});

test('④ limit/before_id — 최신부터 · 이어 받으면 전부 · 꼴 확인', async () => {
  const seen: number[] = [];
  let before: number | undefined;
  for (let i = 0; i < 10; i++) {
    const r = await call('get_flow_graph', { workspace: WS, limit: 3, ...(before ? { before_id: before } : {}) });
    assert.equal(r.order, 'newest_first');
    seen.push(...r.edges.map((e: { id: number }) => e.id));
    if (r.next_before_id === null) break;
    before = r.next_before_id;
  }
  assert.deepEqual(seen, [...edgeIds].reverse());
  assert.equal((await call('get_flow_graph', { workspace: WS, before_id: 5 })).error, 'before_id_needs_limit');
  assert.equal((await call('get_flow_graph', { workspace: WS, mode: 'pairs', limit: 3, before_id: 5 })).error, 'before_id_needs_limit');
  for (const bad of [0, 1001, 2.5]) assert.equal((await call('get_flow_graph', { workspace: WS, limit: bad })).error, 'limit_invalid');
});

test('⑤ 섞기 — agent + since + pairs · 인자 없으면 옛 꼴(mode 칸 없음)', async () => {
  const r = await call('get_flow_graph', { workspace: WS, mode: 'pairs', agent: 'fga-a', since: at(4) });
  assert.deepEqual(r.pairs.map((p: { count: number; last_edge_id: number }) => [p.last_edge_id, p.count]), [[edgeIds[8], 2], [edgeIds[7], 1], [edgeIds[6], 1]]);
  const plain = await call('get_flow_graph', { workspace: WS });
  assert.deepEqual(Object.keys(plain), ['nodes', 'edges']);
  assert.equal(plain.edges.length, 10);
});

test('⑤ 순수 함수', () => {
  const e = (id: number, f: number, t: number, m: number | null) => ({ id, workspaceId: 'x', fromNodeId: f, toNodeId: t, messageId: m, label: 'n', status: 's' });
  const es = [e(1, 1, 2, 10), e(2, 2, 3, null), e(3, 1, 2, 30)];
  assert.deepEqual(filterEdges(es, { fromMsgId: 20 }).map((x) => x.id), [3]);
  assert.deepEqual(filterEdges(es, { fromMsgId: null }), []);
  assert.deepEqual(filterEdges(es, { nodeIds: new Set([3]) }).map((x) => x.id), [2]);
  assert.deepEqual(pairsOf(es).map((p) => [p.last_edge_id, p.count, p.last_message_id]), [[3, 2, 30], [2, 1, null]]);
  assert.deepEqual(pageNewest(es, 2), { rows: [es[2], es[1]], next_before_id: 2 });
  assert.deepEqual(pageNewest(es, 2, 2), { rows: [es[0]], next_before_id: null });
});
