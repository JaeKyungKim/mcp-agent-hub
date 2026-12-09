// 공유 컨텍스트 요약 축(summary_updated_at)이 요약을 바꿀 때마다 오른다 — 같은 ms 에 겹쳐도(src/context/summary-axis.ts · 12-02 CI 러너)
// 지키는 것: 규칙(앞 값 이하면 + 1ms · 깨진 앞 값 = 지금) · set_context · set_context_summary 가 그 규칙으로 쓴다 · updated_at 은 축보다 앞서지 않는다.
// 시험 = test/context-summary.test.ts(규칙 표 · 시계를 묶은 잇단 바꾸기).
// 돌리기 = npm run mutate -- context-summary-axis
import type { MutationBundle } from './types';

const AXIS = 'src/context/summary-axis.ts';
const SET = 'src/tools/set-context.ts';
const SUM = 'src/tools/set-context-summary.ts';

export default {
  about: '요약 축 — 같은 ms 에 바뀌어도 오른다(규칙 · set_context · set_context_summary · updated_at ≥ 축)',
  tests: ['test/context-summary.test.ts'],
  mutations: [
    {
      id: 'A1',
      name: '규칙이 늘 지금을 준다(같은 ms 면 축이 그대로)',
      edits: [{ file: AXIS, from: '  return new Date(p + 1).toISOString();', to: '  return now;' }],
      expect: [/^⭐ 요약 축은 같은 ms/, /^⭐ 요약을 잇달아 바꿔도/],
    },
    {
      id: 'A2',
      name: 'set_context 가 규칙을 안 쓰고 지금을 적는다',
      edits: [{ file: SET, from: '            ...(axis ? { summaryUpdatedAt: axis } : {}),', to: '            ...(axis ? { summaryUpdatedAt: now } : {}),' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/],
    },
    {
      id: 'A3',
      name: 'set_context_summary 가 규칙을 안 쓰고 지금을 적는다',
      edits: [{ file: SUM, from: '.set({ summary: next, summaryUpdatedAt: axis, updatedAt: laterIso(axis, now) })', to: '.set({ summary: next, summaryUpdatedAt: now, updatedAt: laterIso(axis, now) })' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/],
    },
    {
      id: 'A4',
      name: 'updated_at 이 축보다 앞설 수 있다(set_context)',
      edits: [{ file: SET, from: '            updatedAt: axis ? laterIso(axis, now) : now,', to: '            updatedAt: now,' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/],
    },
  ],
} satisfies MutationBundle;
