// 대시보드 영어 사전(다국어 기획 #2374 1단계 · hub-ui/src/i18n/en) — 시험 hub-ui/test/i18n-en.test.ts.
// 지키는 것: 키 집합 = 한국어 사전 · 빈 값 없음 · 자리표 같음(함수 인자 · {이름}) · 한글 0 · 영역이 다 있다 · 고를 때 받는 길(LOADERS.en).
// 돌리기 = npm run mutate -- i18n-p1-en
import type { MutationBundle } from './types';

const NAV = 'hub-ui/src/i18n/en/nav.ts';

export default {
  about: '대시보드 영어 사전 — 키 집합 · 빈 값 · 자리표 · 한글 0 · 영역 · 받는 길',
  tests: ['hub-ui/test/i18n-en.test.ts'],
  mutations: [
    {
      id: 'E1',
      name: '영어 사전에서 키 하나가 빠진다',
      edits: [{ file: NAV, from: "  more: 'More',\n", to: '' }],
      expect: [/키 집합/],
    },
    {
      id: 'E2',
      name: '영어 사전에 빈 값',
      edits: [{ file: NAV, from: "  allMenus: 'All menus',", to: "  allMenus: ' '," }],
      expect: [/빈 값 없음/],
    },
    {
      id: 'E3',
      name: '영어 함수가 인자 하나를 버린다(워크스페이스가 안 보인다)',
      edits: [
        {
          file: 'hub-ui/src/i18n/en/search.ts',
          from: '    message: (id, workspace) => `Message #${id} · ${workspace}`,',
          to: '    message: (id, workspace) => `Message #${id}`,',
        },
      ],
      expect: [/자리표 같음/],
    },
    {
      id: 'E4',
      name: '영어 사전에 한글이 남는다',
      edits: [{ file: NAV, from: "  more: 'More',", to: "  more: '더보기'," }],
      expect: [/한글 0/],
    },
    {
      id: 'E5',
      name: '영어 글의 {자리표} 이름이 다르다(rich 가 요소를 못 끼운다)',
      edits: [
        {
          file: 'hub-ui/src/i18n/en/auth.ts',
          from: 'Reset it on the hub PC — {link}',
          to: 'Reset it on the hub PC — {url}',
        },
      ],
      expect: [/자리표 같음/],
    },
    {
      id: 'E6',
      name: '영어 사전에서 영역 하나가 빠진다',
      edits: [{ file: 'hub-ui/src/i18n/en/index.ts', from: '  start,\n};', to: '};' }],
      expect: [/빈손 금지 — 영역/],
    },
    {
      id: 'E7',
      name: '영어를 고를 때 받는 길이 없다(토글이 영어로 못 바꾼다)',
      edits: [
        {
          file: 'hub-ui/src/i18n/langs.ts',
          from: "  en: () => import('./en').then((m) => m.en),\n",
          to: '',
        },
      ],
      expect: [/LOADERS\.en/],
    },
  ],
} satisfies MutationBundle;
