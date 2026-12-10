// Mutation runner: a mutation runs only the tests its `expect` names (--test-name-pattern) · --full runs the whole files ·
// an expected test that does not show up passing in the baseline stops the bundle (3). Test = test/mutate-runner.test.ts ⑤
// (it starts its own runner on a small repo in a temp folder — the runner running this bundle is already loaded).
// Run: npm run mutate -- mutate-focus
import type { MutationBundle } from './types';

const MUT = 'scripts/mutate.ts';

export default {
  about: 'mutation runner — expected tests only · --full · a baseline without the expected test stops (3)',
  tests: ['test/mutate-runner.test.ts'],
  mutations: [
    {
      id: 'MF1',
      name: 'the name patterns are not passed (every mutation runs the whole files again)',
      edits: [{ file: MUT, from: '  for (const p of patterns ?? []) args.push(`--test-name-pattern=${p}`);\n', to: '' }],
      expect: [/^⑤ 기대한 시험만 돌린다/],
    },
    {
      id: 'MF2',
      name: 'no check that the expected tests ran in the baseline (a renamed test gives a verdict on nothing)',
      edits: [{ file: MUT, from: '    if (absent.length) {\n', to: '    if (false) {\n' }],
      expect: [/^⑤ 기대한 시험만 돌린다/],
    },
    {
      id: 'MF3',
      name: '--full is ignored',
      edits: [{ file: MUT, from: 'const pats = (m: Mutation) => (o.full ? null : patternsOf(m));', to: 'const pats = (m: Mutation) => patternsOf(m);' }],
      expect: [/^⑤ 기대한 시험만 돌린다/],
    },
  ],
} satisfies MutationBundle;
