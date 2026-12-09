// 3차 점검 묶음 K — 검색 구절 + 접두(리포트 #2211 리포트-3 · 11-14): FTS5 문법에 안 맞는 질의(기호가 든 `drizzle/0021` · `hub.db`)는
// 구절만이면 마지막 토큰에 붙은 조사를 놓친다 → `"…" OR "…"*`(정확히 맞는 것이 앞에) · 호출자가 따옴표를 쓴 구절은 그대로.
// 시험 = test/search.test.ts. 돌리기 = npm run mutate -- audit3-k-search-phrase
import type { MutationBundle } from './types';

const STORE = 'src/search/store.ts';

export default {
  about: '3차 점검 묶음 K 검색 — 기호 낱말의 구절이 접두를 잃지 않는다(리포트 #2211 리포트-3)',
  tests: ['test/search.test.ts'],
  mutations: [
    {
      id: 'KQ1',
      name: '통째 구절만(옛 판 — 조사가 붙은 마지막 토큰을 놓친다)',
      edits: [{ file: STORE, from: '  const candidates = [expandBareword(q), q, asPhrasePrefix(q)]', to: '  const candidates = [expandBareword(q), q, asPhrase(q)]' }],
      expect: [/구절 뒤를 접두까지/],
    },
    {
      id: 'KQ2',
      name: '접두만(정확히 맞는 구절 항이 빠진다 — 순위 · query_used 가 바뀐다)',
      edits: [{ file: STORE, from: '  return `${p} OR ${p}*`;', to: '  return `${p}*`;' }],
      expect: [/구절 뒤를 접두까지/],
    },
  ],
} satisfies MutationBundle;
