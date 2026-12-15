// The user guide stays one guide in two languages (test/user-guide.test.ts) — a section or a picture missing in one language, and a tab the guide
// does not know, turn it red. Run = npm run mutate -- user-guide
import type { MutationBundle } from './types';

export default {
  about: '사용자 가이드 — 두 언어의 절 · 그림이 같다 · 메뉴의 탭이 모두 있다',
  tests: ['test/user-guide.test.ts'],
  mutations: [
    {
      id: 'UG1',
      name: 'the Korean guide loses a section heading',
      edits: [{ file: 'docs/USER-GUIDE.ko.md', from: '## 15. 관리\n', to: '**관리**\n' }],
      expect: [/① both guides have the same sections/],
    },
    {
      id: 'UG2',
      name: 'the English guide shows another picture than the Korean one',
      edits: [{ file: 'docs/USER-GUIDE.md', from: '(images/guide-tools-en.png)', to: '(images/guide-tech-en.png)' }],
      expect: [/① both guides have the same sections and the same pictures/],
    },
    {
      id: 'UG3',
      name: 'a tab is renamed and the guide keeps the old name',
      edits: [{ file: 'hub-ui/src/i18n/en/nav.ts', from: "    machines: 'Machines',", to: "    machines: 'Locks'," }],
      expect: [/② every dashboard tab is in the guide/],
    },
  ],
} satisfies MutationBundle;
