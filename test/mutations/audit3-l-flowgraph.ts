// 3차 점검 묶음 L — get_flow_graph 좁히기 = SQL(리포트 #2211 파일-9 · 결정 ⑪ · 11-16): 결과 · 차례 = 옛 순수 함수 · 기본(인자 없음)은 그대로.
// 시험 = test/flow-graph-sql.test.ts · test/flow-graph-args.test.ts. 돌리기 = npm run mutate -- audit3-l-flowgraph
import type { MutationBundle } from './types';

const G = 'src/flow/graph.ts';
const TOOL = 'src/tools/get-flow-graph.ts';
const T = ['test/flow-graph-sql.test.ts'];

export default {
  about: '3차 점검 묶음 L get_flow_graph 좁히기 SQL — 거르기 · 쪽 · 짝 = 옛 순수 함수(리포트 #2211 파일-9)',
  tests: [...T, 'test/flow-graph-args.test.ts'],
  mutations: [
    { id: 'FG1', name: 'agent 거르기가 보낸 쪽만', edits: [{ file: G, from: 'or(inArray(flowEdges.fromNodeId, ids), inArray(flowEdges.toNodeId, ids))', to: 'inArray(flowEdges.fromNodeId, ids)' }], tests: T, expect: [/SQL = 옛 순수 함수/] },
    { id: 'FG2', name: 'since 경계를 안 본다(메시지 있는 엣지 전부)', edits: [{ file: G, from: 'conds.push(isNotNull(flowEdges.messageId), gte(flowEdges.messageId, f.fromMsgId));', to: 'conds.push(isNotNull(flowEdges.messageId));' }], tests: T, expect: [/SQL = 옛 순수 함수/] },
    { id: 'FG3', name: '쪽이 "더 있다"를 못 본다(limit 줄만 읽음)', edits: [{ file: G, from: '    .limit(limit + 1)', to: '    .limit(limit)' }], tests: T, expect: [/SQL = 옛 순수 함수/] },
    { id: 'FG4', name: '짝의 마지막 엣지가 가장 옛 것', edits: [{ file: G, from: 'last: sql<number>`MAX(${flowEdges.id})`', to: 'last: sql<number>`MIN(${flowEdges.id})`' }], tests: T, expect: [/SQL = 옛 순수 함수/] },
    { id: 'FG5', name: '짝 차례가 오래된 것부터', edits: [{ file: G, from: "    .innerJoin(flowEdges, eq(flowEdges.id, g.last))\n    .orderBy(desc(flowEdges.id))", to: "    .innerJoin(flowEdges, eq(flowEdges.id, g.last))\n    .orderBy(asc(flowEdges.id))" }], tests: T, expect: [/SQL = 옛 순수 함수/] },
    { id: 'FG6', name: '좁힌 길이 다시 엣지 전부를 읽는다(옛 판)', edits: [{ file: TOOL, from: 'edges: narrowedEdges(workspace, filter).map(edgeView)', to: 'edges: flowEdgesOf(workspace).filter((e) => narrowedEdges(workspace, filter).some((x) => x.id === e.id)).map(edgeView)' }], tests: T, expect: [/좁힌 길은 엣지 전부를 안 읽는다/] },
  ],
} satisfies MutationBundle;
