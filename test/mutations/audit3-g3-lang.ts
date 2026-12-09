// 3차 점검 묶음 G3 — 대시보드 문서 언어 = 화면 말(ko)(11-13 · Vite 템플릿에서 남은 lang="en" · 따로 커밋의 짝).
// 시험 = hub-ui/test/csp.test.ts 의 index.html 계약.
// 돌리기 = npm run mutate -- audit3-g3-lang
import type { MutationBundle } from './types';

export default {
  about: '3차 점검 묶음 G3 — hub-ui/index.html 의 lang 이 ko(화면 말)',
  tests: ['hub-ui/test/csp.test.ts'],
  mutations: [
    {
      id: 'LG1',
      name: '옛 판 — lang="en"',
      edits: [{ file: 'hub-ui/index.html', from: '<html lang="ko">', to: '<html lang="en">' }],
      expect: [/문서 언어 ko/],
    },
  ],
} satisfies MutationBundle;
