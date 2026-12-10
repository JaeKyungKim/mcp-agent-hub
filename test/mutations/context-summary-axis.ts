// The two time columns of shared_context rise on every change, even within one millisecond (src/context/summary-axis.ts ·
// fast CI runners on 12-02 and 12-10).
// Guards: the rule (previous time or earlier → previous + 1 ms · a broken previous time → now · above the later of the two
//   axes) · set_context and set_context_summary write the summary axis by that rule · updated_at is never before the summary
//   axis · a value-only change (set_context, patch_context) moves the value axis and leaves the summary axis alone.
// Tests = test/context-summary.test.ts (rule table · two bursts under a frozen clock).
// Run = npm run mutate -- context-summary-axis
import type { MutationBundle } from './types';

const AXIS = 'src/context/summary-axis.ts';
const SET = 'src/tools/set-context.ts';
const SUM = 'src/tools/set-context-summary.ts';
const PATCH = 'src/tools/patch-context.ts';

export default {
  about: '두 시각 칸 — 같은 ms 에 바뀌어도 오른다(규칙 · set_context · set_context_summary · patch_context · updated_at ≥ 축)',
  tests: ['test/context-summary.test.ts'],
  mutations: [
    {
      id: 'A1',
      name: '규칙이 늘 지금을 준다(같은 ms 면 축이 그대로)',
      edits: [{ file: AXIS, from: '  return new Date(p + 1).toISOString();', to: '  return now;' }],
      expect: [/^⭐ 요약 축은 같은 ms/, /^⭐ 요약을 잇달아 바꿔도/, /^⭐ 값만 잇달아 바꿔도/],
    },
    {
      id: 'A2',
      name: 'set_context 가 규칙을 안 쓰고 지금을 적는다',
      edits: [{ file: SET, from: '            ...(summaryChanged ? { summaryUpdatedAt: writtenAt } : {}),', to: '            ...(summaryChanged ? { summaryUpdatedAt: now } : {}),' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/],
    },
    {
      id: 'A3',
      name: 'set_context_summary 가 규칙을 안 쓰고 지금을 적는다',
      edits: [{ file: SUM, from: '.set({ summary: next, summaryUpdatedAt: at, updatedAt: at })', to: '.set({ summary: next, summaryUpdatedAt: now, updatedAt: at })' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/],
    },
    {
      id: 'A4',
      name: 'updated_at 이 축보다 앞설 수 있다(set_context)',
      edits: [{ file: SET, from: '            updatedAt: writtenAt,', to: '            updatedAt: now,' }],
      expect: [/^⭐ 요약을 잇달아 바꿔도/, /^⭐ 값만 잇달아 바꿔도/],
    },
    {
      id: 'A5',
      name: 'patch_context 가 규칙을 안 쓰고 지금을 적는다(같은 ms 면 값 축이 그대로)',
      edits: [{ file: PATCH, from: '          .set({ value: after, updatedAt: at })', to: '          .set({ value: after, updatedAt: now })' }],
      expect: [/^⭐ 값만 잇달아 바꿔도/],
    },
    {
      id: 'A6',
      name: '한 행의 시각이 요약 축을 안 본다(값 축만 보고 올린다)',
      edits: [{ file: AXIS, from: "): string => nextAfter(laterIso(prevUpdated ?? '', prevSummary ?? ''), now);", to: '): string => nextAfter(prevUpdated, now);' }],
      expect: [/^⭐ 요약 축은 같은 ms/],
    },
  ],
} satisfies MutationBundle;
