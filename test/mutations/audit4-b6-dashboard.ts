// 4th audit bundle 6 (#3780 low items D-2 · D-6) — the dashboard keeps one report catalog per language and tells a taxonomy
// read failure apart from "no categories". Tests = hub-ui/test/report-lang-cache.test.ts · hub-ui/test/tech-taxonomy-load.test.ts.
// Run = npm run mutate -- audit4-b6-dashboard
import type { MutationBundle } from './types';

export default {
  about: '4차 점검 묶음 6 대시보드 — 리포트 표는 언어마다 한 벌(D-2) · 택소노미 읽기 실패 ≠ 빈 목록(D-6)',
  tests: ['hub-ui/test/report-lang-cache.test.ts', 'hub-ui/test/tech-taxonomy-load.test.ts'],
  mutations: [
    {
      id: 'LC1',
      name: '모든 언어가 표 한 벌을 같이 쓴다(옛 상태 표)',
      edits: [{ file: 'hub-ui/src/components/reports/langCache.ts', from: '  const hit = c.done.get(lang);', to: '  const hit = c.done.values().next().value;' }],
      expect: [/each language keeps its own copy/],
    },
    {
      id: 'TX1',
      name: '택소노미 읽기 실패가 다시 빈 목록으로 보인다',
      edits: [{ file: 'hub-ui/src/components/tech/taxonomyData.ts', from: "    .catch(() => 'failed' as const);", to: '    .catch((): Cat[] => []);' }],
      expect: [/a read failure is "failed"/],
    },
  ],
} satisfies MutationBundle;
