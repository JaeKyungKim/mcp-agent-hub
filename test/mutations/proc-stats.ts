// `[Proc]` 자원 줄(src/util/proc-stats.ts) — 실제 히스토그램이 켜졌는지 · 표본 0 인 창을 싣지 않는지 (10-28 · 시험 흔들림 고침과 함께)
// 돌리기 = npm run mutate -- proc-stats
import type { MutationBundle } from './types';

export default {
  about:
    '[Proc] 자원 줄 — 루프 히스토그램이 켜졌나(표본이 생길 때까지 · 상한 5초) · 빈 창은 안 싣는다',
  tests: ['test/proc-stats.test.ts'],
  mutations: [
    {
      id: 'P1',
      name: '루프 히스토그램을 켜지 않음(enable 뺌)',
      edits: [{ file: 'src/util/proc-stats.ts', from: '  loop.enable();\n', to: '' }],
      expect: [/^값이 실재한다/],
    },
    {
      id: 'P2',
      name: '표본 0 인 창도 실음(쓰레기 percentile)',
      edits: [
        {
          file: 'src/util/proc-stats.ts',
          from: '      if (src.loop.count > 0) {',
          to: '      if (true) {',
        },
      ],
      expect: [/^표본이 없던 창의 히스토그램 값은 싣지 않는다/],
    },
  ],
} satisfies MutationBundle;
