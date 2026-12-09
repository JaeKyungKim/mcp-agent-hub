// get_flow_graph 좁히기 = SQL(리포트 #2211 파일-9 · 결정 ⑪ · 묶음 L · 11-16) — 옛 판은 좁혀도 그 워크스페이스 엣지를 전부 읽고 JS 로 걸렀다.
//   ① 무작위 그래프(빈 노드 · 메시지 없는 엣지 · 짝 겹침)에서 SQL 결과 = 옛 순수 함수(filterEdges → pairsOf · pageNewest) — 줄 · 차례 · 칸까지
//   ② 좁힌 길은 엣지 전부를 읽지 않는다(소스 — flowEdgesOf 는 인자 없는 기본 한 곳) · 기본(인자 없음)은 그대로 전부
import './setup-testdb';

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { db } from '../src/db';
import { agents, flowEdges, flowNodes, messages, projects, workspaces } from '../src/db/schema';
import {
  filterEdges,
  flowEdgesOf,
  narrowedEdgeCount,
  narrowedEdges,
  narrowedPage,
  narrowedPairs,
  pageNewest,
  pairsOf,
  type EdgeFilter,
} from '../src/flow/graph';

const WS = 'fgs-ws';
const OTHER = 'fgs-other';
const nodes: number[] = [];
const msgIds: number[] = [];
// 결정적 의사 난수(시험이 매번 같은 그래프를 본다)
let seed = 20261116;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);

before(() => {
  for (const ws of [WS, OTHER]) {
    db.insert(workspaces).values({ id: ws, name: ws }).run();
    db.insert(projects).values({ id: `${ws}-p`, workspaceId: ws, name: 'p' }).run();
  }
  for (let i = 0; i < 6; i++) {
    db.insert(agents).values({ id: `fgs-${i}`, projectId: `${WS}-p`, workspaceId: WS, status: 'online' }).run();
    nodes.push(db.insert(flowNodes).values({ workspaceId: WS, agentId: `fgs-${i}`, label: `n${i}` }).returning({ id: flowNodes.id }).get().id);
  }
  for (let k = 0; k < 120; k++)
    msgIds.push(db.insert(messages).values({ fromAgentId: 'fgs-0', workspaceId: WS, content: `m${k}`, type: 'notify', createdAt: new Date(Date.UTC(2026, 10, 1, k)).toISOString() }).returning({ id: messages.id }).get().id);
  const pick = () => (rnd(10) === 0 ? null : nodes[rnd(nodes.length)]);
  for (let e = 0; e < 400; e++) {
    const ws = rnd(12) === 0 ? OTHER : WS; // 다른 워크스페이스 엣지가 섞여도 안 보인다
    db.insert(flowEdges)
      .values({
        workspaceId: ws,
        fromNodeId: pick(),
        toNodeId: pick(),
        messageId: rnd(7) === 0 ? null : msgIds[Math.min(msgIds.length - 1, Math.floor(e / 4) + rnd(3))],
        label: ['notify', 'question', 'answer'][rnd(3)],
        status: ['pending', 'read', 'replied'][rnd(3)],
      })
      .run();
  }
});

const filters = (): Array<[string, EdgeFilter]> => {
  const out: Array<[string, EdgeFilter]> = [['없음', {}], ['기간에 메시지 없음', { fromMsgId: null }]];
  for (const i of [0, 3, 5]) out.push([`노드 ${i}`, { nodeIds: new Set([nodes[i]]) }]);
  out.push(['노드 둘', { nodeIds: new Set([nodes[1], nodes[4]]) }]);
  for (const k of [0, 40, 119]) {
    out.push([`메시지 ${k} 뒤`, { fromMsgId: msgIds[k] }]);
    out.push([`노드 2 + 메시지 ${k} 뒤`, { nodeIds: new Set([nodes[2]]), fromMsgId: msgIds[k] }]);
  }
  out.push(['메시지 너머', { fromMsgId: msgIds[msgIds.length - 1] + 1 }]);
  return out;
};

test('⭐ ① SQL = 옛 순수 함수 — 거른 엣지 · 수 · 짝 · 쪽(여러 limit · before_id)', () => {
  const all = flowEdgesOf(WS);
  assert.ok(all.length > 200 && all.length < 400, `시험 그래프(${all.length} — 다른 워크스페이스 엣지가 섞였다)`);
  for (const [name, f] of filters()) {
    const old = filterEdges(all, f);
    assert.deepEqual(narrowedEdges(WS, f), old, `엣지 · ${name}`);
    assert.equal(narrowedEdgeCount(WS, f), old.length, `수 · ${name}`);
    assert.deepEqual(narrowedPairs(WS, f), pairsOf(old), `짝 · ${name}`);
    for (const limit of [1, 7, 50, 1000]) {
      let before: number | undefined;
      for (let step = 0; step < 4; step++) {
        const want = pageNewest(old, limit, before);
        assert.deepEqual(narrowedPage(WS, f, limit, before), want, `쪽 · ${name} · limit ${limit} · before ${before}`);
        if (want.next_before_id === null) break;
        before = want.next_before_id;
      }
    }
  }
});

test('② 좁힌 길은 엣지 전부를 안 읽는다(소스) · 기본은 그대로', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'tools', 'get-flow-graph.ts'), 'utf8');
  assert.equal(src.split('flowEdgesOf(').length - 1, 1, 'flowEdgesOf 는 인자 없는 기본 한 곳');
  assert.match(src, /if \(!narrowed\) return ok\(\{ nodes: nodeView, edges: flowEdgesOf\(workspace\)\.map\(edgeView\) \}\);/);
  assert.doesNotMatch(src, /filterEdges\(|pairsOf\(|pageNewest\(/, '순수 함수로 다시 거르지 않는다(시험 대조용으로만 남는다)');
});
