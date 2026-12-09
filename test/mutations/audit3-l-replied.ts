// 3차 점검 묶음 L — "replied" 한 표 기준(리포트 #2211 메시지-2 · 결정 ④ · 11-16): 답한 쪽의 받는 쪽 행 한 줄 + 그 엣지만 · 읽은 때는
// 없을 때만 채움 · DM 답장도 같은 규칙 · 받는 쪽이 아닌 답은 아무것도 안 바꿈.
// 시험 = test/reply-replied.test.ts. 돌리기 = npm run mutate -- audit3-l-replied
import type { MutationBundle } from './types';

const RP = 'src/messaging/replied.ts';
const DIRECT = 'src/messaging/direct.ts';
const T = ['test/reply-replied.test.ts'];

export default {
  about: '3차 점검 묶음 L replied 한 표 — 답한 쪽 행 · 그 엣지만 · 읽은 때 · DM(리포트 #2211 메시지-2)',
  tests: T,
  mutations: [
    {
      id: 'RP1',
      name: '원본의 받는 쪽 행을 전부 replied(답 안 한 C 까지)',
      edits: [{ file: RP, from: '.where(and(eq(messageTargets.messageId, a.refMsgId), eq(messageTargets.toAgentId, a.replierId)))', to: '.where(eq(messageTargets.messageId, a.refMsgId))' }],
      expect: [/B 만 답하면/],
    },
    {
      id: 'RP2',
      name: '원본 엣지를 전부 replied(옛 판)',
      edits: [{ file: RP, from: '.where(and(eq(flowEdges.messageId, a.refMsgId), eq(flowEdges.toNodeId, a.replierNodeId)))', to: '.where(eq(flowEdges.messageId, a.refMsgId))' }],
      expect: [/B 만 답하면/],
    },
    {
      id: 'RP3',
      name: '받는 쪽 행은 그대로 두고 엣지만(옛 판의 두 표)',
      edits: [{ file: RP, from: "    .set({ status: 'replied', readAt: sql`COALESCE(${messageTargets.readAt}, ${a.at})` })", to: '    .set({ readAt: sql`COALESCE(${messageTargets.readAt}, ${a.at})` })' }],
      expect: [/B 만 답하면/],
    },
    {
      id: 'RP4',
      name: '이미 읽은 때를 답한 때로 덮는다',
      edits: [{ file: RP, from: 'readAt: sql`COALESCE(${messageTargets.readAt}, ${a.at})`', to: 'readAt: a.at' }],
      expect: [/이미 읽은 뒤 답하면/],
    },
    {
      id: 'RP5',
      name: 'DM 에 답해도 받는 쪽 행이 그대로',
      edits: [{ file: DIRECT, from: '      if (refMsgId !== undefined) markReplied(tx, { refMsgId, replierId: fromAgentId, at: createdAt });\n', to: '' }],
      expect: [/DM 에 답해도/],
    },
  ],
} satisfies MutationBundle;
