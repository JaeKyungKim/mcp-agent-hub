// 대시보드 메뉴(11-06 내비 개편 1단계 · hub-ui/src/nav/menu.ts · App 배선) — 시험 hub-ui/test/nav-menu.test.ts.
// 지키는 것: 묶음 = 화면 범위(Reports 는 작업공간) · 허브 전체 판정 · 이름 = 바깥 글이 부르는 이름 · 주소(뒤 단계 · 화면 안 닻) ·
//   Ctrl K(한글 자판 · 조합 중) · 배지 배선 · 주소 훅.
// 그려 보기(hub-ui/test/nav-view.test.tsx)는 JSX 라 이 실행기 밖 — 11-06 손으로(aria-current 빼기 · 배지 조건 뒤집기 · 허브 전체 빼기).
// 돌리기 = npm run mutate -- dashboard-nav
import type { MutationBundle } from './types';

const MENU = 'hub-ui/src/nav/menu.ts';
const APP = 'hub-ui/src/App.tsx';
/** 메뉴 이름 = 한국어 사전(다국어 1단계 · 이름은 그대로) */
const NAMES = 'hub-ui/src/i18n/ko/nav.ts';

export default {
  about: '대시보드 메뉴 — 묶음 · 허브 전체 · 바깥 글 이름 · 주소 · Ctrl K · 배지 배선 · 주소 훅',
  tests: ['hub-ui/test/nav-menu.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: '화면 안 닻(#목차)이 탭을 Flow 로 돌린다',
      edits: [{ file: MENU, from: "  if (!hash.startsWith('#/')) return null;", to: "  if (!hash.startsWith('#/')) return DEFAULT_TAB;" }],
      expect: [/화면 안 닻/],
    },
    {
      id: 'N2',
      name: '뒤 단계 주소(#/reports/1964)를 모르는 탭으로 읽는다',
      edits: [{ file: MENU, from: '  const head = hash.slice(2).split(/[/?#]/, 1)[0];', to: '  const head = hash.slice(2).split(/[?#]/, 1)[0];' }],
      expect: [/뒤 단계 주소/],
    },
    {
      id: 'N3',
      name: 'Reports 를 Docs 로 바꾼다(툴 설명 · 응답의 "대시보드 Reports 탭" 은 그대로)',
      edits: [{ file: NAMES, from: "reports: 'Reports',", to: "reports: 'Docs'," }],
      expect: [/대시보드 X 탭/],
    },
    {
      id: 'N4',
      name: '접속 기기 이름을 바꾼다(설정 스크립트 · 승인 화면의 "대시보드 → 접속 기기" 는 그대로)',
      edits: [{ file: NAMES, from: "devices: '접속 기기',", to: "devices: '기기'," }],
      expect: [/대시보드 → 접속 기기/],
    },
    {
      id: 'N5',
      name: 'Reports 를 허브 전체 묶음으로 옮긴다',
      edits: [{ file: MENU, from: "item('reports', 'workspace', 'reports', true),", to: "item('reports', 'hub', 'reports', true)," }],
      expect: [/작업공간/],
    },
    {
      id: 'N6',
      name: '접속 기기를 허브 전체에서 뺀다(위 막대가 워크스페이스 화면처럼 그린다)',
      edits: [{ file: MENU, from: "  return g === 'hub' || g === 'pinned';", to: "  return g === 'hub';" }],
      expect: [/허브 전체 화면/],
    },
    {
      id: 'N7',
      name: '한글 조합 중에도 Ctrl K 를 가로챈다',
      edits: [{ file: MENU, from: '  if (e.isComposing || e.altKey || e.shiftKey) return false;', to: '  if (e.altKey || e.shiftKey) return false;' }],
      expect: [/조합 중/],
    },
    {
      id: 'N8',
      name: '한글 자판(KeyK)을 놓친다',
      edits: [{ file: MENU, from: "  return e.code === 'KeyK' || e.key === 'k' || e.key === 'K';", to: "  return e.key === 'k' || e.key === 'K';" }],
      expect: [/한글 자판/],
    },
    {
      id: 'N9',
      name: '레일에 승인 대기 수를 안 넘긴다',
      edits: [{ file: APP, from: '<NavRail tab={tab} waiting={authWaiting.waiting + authWaiting.notices} />', to: '<NavRail tab={tab} waiting={0} />' }],
      expect: [/배지 수/],
    },
    {
      id: 'N10',
      name: '탭을 다시 메모리에만 둔다(새로고침 · 뒤로 가기가 탭을 잃는다)',
      edits: [{ file: APP, from: '  const [tab, setTab] = useHashTab();', to: "  const [tab, setTab] = useState<Tab>('flow');" }],
      expect: [/주소 훅/],
    },
  ],
} satisfies MutationBundle;
