// 3차 코드 점검 묶음 G2 — Search 결과의 리포트 상태 배지 색 = 서버 상태 표의 tone(리포트 #2211 §06 · 하 4.6 뒤쪽 · 11-13) ·
//   화면 색이 바뀐 커밋의 판별력. 옛 화면은 retracted 만 빨강 · 나머지 회색으로 색 규칙을 따로 짰다 → statusView.ts 의
//   stateTone + toneClass(Reports 탭과 같은 규칙). 시험 = hub-ui/test/main-view.test.ts "Search 배지 색 배선"(규칙 · 배선 글).
//   손으로(JSX 라 이 실행기 밖): SearchResults 를 옛 규칙으로 되돌리면 hub-ui/test/search-page.test.tsx "리포트 상태 배지 색" 이
//   빨개진다(11-13 확인). 이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-g2-search
import type { MutationBundle } from './types';

export default {
  about: '3차 점검 묶음 G2 — Search 리포트 상태 배지 색 = 서버 상태 표 tone(statusView.ts)',
  tests: ['hub-ui/test/main-view.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: '상태 색을 화면 규칙으로(retracted 만 빨강 — statusView.stateTone)',
      edits: [
        {
          file: 'hub-ui/src/components/reports/statusView.ts',
          from: '  return catalog?.states.find((s) => s.state === state)?.tone;',
          to: "  return state === 'retracted' ? 'danger' : undefined;",
        },
      ],
      expect: [/Search 배지 색 배선/],
    },
    {
      id: 'R2',
      name: 'Search 배지 색을 옛 규칙으로(retracted 만 빨강 · 나머지 회색)',
      edits: [
        {
          file: 'hub-ui/src/components/search/SearchResults.tsx',
          from: '${toneClass(stateTone(catalog, h.status.state))}',
          to: "${h.status.state === 'retracted' ? 'bg-red-900/60 text-red-200' : 'bg-slate-700 text-slate-200'}",
        },
      ],
      expect: [/Search 배지 색 배선/],
    },
    {
      id: 'R3',
      name: 'Search 가 결과에 상태 표를 안 넘김',
      edits: [
        {
          file: 'hub-ui/src/components/search/SearchPage.tsx',
          from: '<SearchResults res={res} catalog={catalog} />',
          to: '<SearchResults res={res} />',
        },
      ],
      expect: [/Search 배지 색 배선/],
    },
  ],
} satisfies MutationBundle;
