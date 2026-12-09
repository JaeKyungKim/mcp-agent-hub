// 3차 코드 점검 묶음 I — 대시보드-5 App 의 탭 → 화면 = 표(Record<Tab, …>) · 옛 줄줄이 삼항의 마지막 else 가 Tech(리포트 #2211 · 11-14).
//   표에서 줄이 빠지면 tsc 가 막지만(타입 오류) 이 실행기는 타입을 안 본다 → 시험이 App.tsx 의 표를 글로 읽어 탭마다 한 줄 · 제 화면인지 본다.
//   시험 = hub-ui/test/nav-menu.test.ts "탭 → 화면 표".
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-tabs
import type { MutationBundle } from './types';

const APP = 'hub-ui/src/App.tsx';

export default {
  about: '3차 점검 묶음 I 대시보드-5 — App 탭 → 화면 표(탭마다 한 줄 · 제 화면 · 지금 탭 하나만)',
  tests: ['hub-ui/test/nav-menu.test.ts'],
  mutations: [
    {
      id: 'B1',
      name: '표에서 Tech 줄이 빠진다(옛 삼항이면 조용히 다른 화면)',
      edits: [{ file: APP, from: '    tech: () => <Screen><TechPage /></Screen>,\n', to: '' }],
      expect: [/탭 → 화면 표/],
    },
    {
      id: 'B2',
      name: 'Files 탭이 Tech 화면을 그린다',
      edits: [{ file: APP, from: '    files: () => <Screen><FilesPage /></Screen>,', to: '    files: () => <Screen><TechPage /></Screen>,' }],
      expect: [/탭 → 화면 표/],
    },
    {
      id: 'B3',
      name: '지금 탭과 무관하게 한 화면만 그린다',
      edits: [{ file: APP, from: '          {screens[tab]()}', to: '          {screens.tech()}' }],
      expect: [/탭 → 화면 표/],
    },
  ],
} satisfies MutationBundle;
