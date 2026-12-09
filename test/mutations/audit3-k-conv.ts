// 3차 점검 묶음 K — 대화창 본문은 실을 n 건만(리포트 #2211 메시지-6 · 11-14): GET /agents/:id/conversations 가 번호만 모아(덮는 색인) 세고
// 최신 n 건의 본문만 읽는다 · 응답은 옛 처리기와 바이트까지 같다(limit 해석 · 차례 · 전체 수 · message_id 없는 받는 쪽 줄 빼기).
// 시험 = test/conversations-latest.test.ts(+ test/conversations-truncation.test.ts). 돌리기 = npm run mutate -- audit3-k-conv
import type { MutationBundle } from './types';

const ROUTE = 'src/api/routes/agents.ts';
const T = ['test/conversations-latest.test.ts', 'test/conversations-truncation.test.ts'];

export default {
  about: '3차 점검 묶음 K 대화창 — 그 에이전트 메시지를 본문째 다 읽지 않는다 · 응답 그대로(리포트 #2211 메시지-6)',
  tests: T,
  mutations: [
    {
      id: 'KC1',
      name: '본문을 전부 읽고 자른다(옛 판 — 응답은 같지만 비용이 전부)',
      edits: [
        { file: ROUTE, from: '      const keep = ids.slice(-n);\n', to: '      const keep = ids;\n' },
        {
          file: ROUTE,
          from: '          ? db.select().from(messages).where(inArray(messages.id, keep)).all().sort((a, b) => a.id - b.id)\n',
          to: '          ? db.select().from(messages).where(inArray(messages.id, keep)).all().sort((a, b) => a.id - b.id).slice(-n)\n',
        },
      ],
      expect: [/본문 칸을 읽는 문장이 돌려준 줄/],
    },
    {
      id: 'KC2',
      name: '받은 것의 번호를 messages 와 잇지 않는다(message_id 없는 받는 쪽 줄이 전체 수에 섞인다)',
      edits: [
        {
          file: ROUTE,
          from: '        .select({ id: messages.id })\n        .from(messageTargets)\n        .innerJoin(messages, eq(messages.id, messageTargets.messageId))\n',
          to: '        .select({ id: messageTargets.messageId })\n        .from(messageTargets)\n',
        },
      ],
      expect: [/본문 JSON 이 같다/],
    },
    {
      id: 'KC3',
      name: '전체 수를 자른 뒤에 센다(옛 결함 — 200 을 총계처럼)',
      edits: [{ file: ROUTE, from: '      const total = ids.length;\n', to: '      const total = Math.min(ids.length, n);\n' }],
      expect: [/본문 JSON 이 같다/],
    },
    {
      id: 'KC4',
      name: '앞에서부터 자른다(최신 n 이 아니다)',
      edits: [{ file: ROUTE, from: '      const keep = ids.slice(-n);\n', to: '      const keep = ids.slice(0, n);\n' }],
      expect: [/본문 JSON 이 같다/],
    },
  ],
} satisfies MutationBundle;
