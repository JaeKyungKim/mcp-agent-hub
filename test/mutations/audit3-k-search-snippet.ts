// 3차 점검 묶음 K — 검색 스니펫은 실을 줄에만(리포트 #2211 리포트-4 · 11-14): 적중 고르기 = ORDER BY f.rank(FTS5 가 순위 차례로 내준다 →
// SQLite 정렬기 없이 앞 n 줄만 읽어 snippet 도 그 줄에만) · 적중 · 차례 · 스니펫은 옛 정렬(bm25)과 바이트까지 같다.
// 시험 = test/search-snippet.test.ts. 돌리기 = npm run mutate -- audit3-k-search-snippet
import type { MutationBundle } from './types';

const STORE = 'src/search/store.ts';

export default {
  about: '3차 점검 묶음 K 검색 — snippet() 을 상위 n 에 드는 줄마다 돌리지 않는다 · 결과 그대로(리포트 #2211 리포트-4)',
  tests: ['test/search-snippet.test.ts'],
  mutations: [
    {
      id: 'KN1',
      name: '옛 정렬(ORDER BY bm25 — SQLite 정렬기 · 드는 줄마다 snippet)',
      edits: [{ file: STORE, from: '          ORDER BY f.rank\n', to: '          ORDER BY bm25(search_fts)\n' }],
      expect: [/USE TEMP B-TREE FOR ORDER BY 없음/],
    },
    {
      id: 'KN2',
      name: '순위를 거꾸로(rank DESC — 결과가 옛 판과 달라진다)',
      edits: [{ file: STORE, from: '          ORDER BY f.rank\n', to: '          ORDER BY f.rank DESC\n' }],
      expect: [/적중 · 차례 · 스니펫이 같다/],
    },
  ],
} satisfies MutationBundle;
