// 3차 점검 묶음 L — DB 죽은 칸 · 표 ① 코드에서 걷기(리포트 #2211 ⑨ · 11-16): list_agents 칸 · 설명 · GET /agents 칸 · /agents/:id/sessions 둘 · 선언.
// 시험 = test/dead-columns.test.ts · test/api.test.ts. 돌리기 = npm run mutate -- audit3-l-dead
import type { MutationBundle } from './types';

const LA = 'src/tools/list-agents.ts';
const SC = 'src/db/schema.ts';
const T = ['test/dead-columns.test.ts', 'test/api.test.ts'];

export default {
  about: '3차 점검 묶음 L DB 죽은 것 ① — list_agents 칸 · 설명 · 선언 · /agents 칸(리포트 #2211 ⑨)',
  tests: T,
  mutations: [
    { id: 'DC1', name: 'list_agents 가 sse_connected 를 다시 싣는다', edits: [{ file: LA, from: '        parent_agent_id: a.parentAgentId,\n', to: '        parent_agent_id: a.parentAgentId,\n        sse_connected: 0,\n' }], tests: ['test/dead-columns.test.ts'], expect: [/list_agents — 응답 · 설명/] },
    { id: 'DC2', name: 'list_agents 설명이 sse_connected 를 말한다', edits: [{ file: LA, from: "workspace/project 필터 지원. role, session_id 포함. '", to: "workspace/project 필터 지원. role, session_id, sse_connected 포함. '" }], tests: ['test/dead-columns.test.ts'], expect: [/list_agents — 응답 · 설명/] },
    { id: 'DC3', name: '선언이 칸을 다시 읽는다(GET /agents 에 sseConnected)', edits: [{ file: SC, from: "  // 옛 DEV-001 FEAT-001 칸 sse_connected", to: "  sseConnected: integer('sse_connected').default(0),\n  // 옛 DEV-001 FEAT-001 칸 sse_connected" }], expect: [/선언에서 걷었다|\/sessions 둘은 걷었다/] },
  ],
} satisfies MutationBundle;
