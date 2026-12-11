// 3차 점검 묶음 L — 리포트 name 다듬기(리포트 #2211 리포트-1 · 결정 ⑦ · 11-16): 저장 때 trim · 빈 값 = 이름 없음 · '#' 시작 거절(쓰기 0).
// 시험 = test/report-name.test.ts. 돌리기 = npm run mutate -- audit3-l-report-name
import type { MutationBundle } from './types';

const R = 'src/tools/report.ts';
const T = ['test/report-name.test.ts'];

export default {
  about: '3차 점검 묶음 L 리포트 name — trim · 빈 값 null · # 거절(리포트 #2211 리포트-1)',
  tests: T,
  mutations: [
    { id: 'RN1', name: 'name 을 안 다듬는다(옛 판)', edits: [{ file: R, from: '      const trimmedName = name?.trim();', to: '      const trimmedName = name;' }], expect: [/앞뒤 빈칸을 걷는다/] },
    { id: 'RN2', name: '빈 값을 이름으로 저장', edits: [{ file: R, from: '      const reportName = trimmedName ? trimmedName : undefined;', to: '      const reportName = trimmedName;' }], expect: [/빈 값 = 이름 없음/] },
    { id: 'RN3', name: "'#' 시작을 받는다(이름 없는 판의 색인을 지운다)", edits: [{ file: R, from: "      if (trimmedName?.startsWith('#'))", to: '      if (false)' }], expect: [/report_name_invalid/] },
    {
      id: 'RN4',
      name: 'get_report looks the name up untrimmed (#3780 C1-5)',
      edits: [{ file: R, from: '      const name = rawName?.trim() || undefined;', to: '      const name = rawName;' }],
      expect: [/readers trim the name too/],
    },
  ],
} satisfies MutationBundle;
