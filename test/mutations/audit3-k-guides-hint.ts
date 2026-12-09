// 3차 점검 묶음 K — list_feature_guides 좁히는 힌트(리포트 #2211 리포트-5 · 11-14): 넘는 목록의 가드 힌트 = 이 툴이 받는 인자(prefix · project) ·
// 일반 문구(limit 등 — 이 툴엔 없는 인자)가 아니다 · 힌트대로 좁히면 한도 안.
// 시험 = test/feature-guide-list-budget.test.ts. 돌리기 = npm run mutate -- audit3-k-guides-hint
import type { MutationBundle } from './types';

const BUDGET = 'src/tools/response-budget.ts';

export default {
  about: '3차 점검 묶음 K 가이드 — list_feature_guides 가 넘으면 prefix · project 힌트(리포트 #2211 리포트-5)',
  tests: ['test/feature-guide-list-budget.test.ts'],
  mutations: [
    {
      id: 'KH1',
      name: '이 툴의 힌트가 없다(옛 판 — 일반 문구의 limit 은 이 툴에 없는 인자)',
      // 다국어 2단계(i18n-p2 · 420cfa4 위): 표가 `() => tr\`…\`` 꼴로 — 같은 줄을 뺀다(뜻 그대로)
      edits: [{ file: BUDGET, from: /\n {2}list_feature_guides: \(\) => tr`[^\n]*`,/, to: '' }],
      expect: [/라이브 길/, /받는 것뿐/],
    },
    {
      id: 'KH2',
      name: '가드가 툴 힌트를 안 읽는다(늘 일반 문구)',
      // 다국어 2단계: 힌트를 부를 때 고른다(Object.hasOwn · 부름) — 늘 일반 문구(뜻 그대로)
      edits: [{ file: BUDGET, from: '  const hint = (Object.hasOwn(NARROW_HINTS, tool) ? NARROW_HINTS[tool] : GENERIC_HINT)();\n', to: '  const hint = GENERIC_HINT();\n' }],
      expect: [/라이브 길/],
    },
  ],
} satisfies MutationBundle;
