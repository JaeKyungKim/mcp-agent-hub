// 3차 코드 점검 묶음 I — 대시보드-1 Search "열기" = 대시보드 주소 #/reports/<id> · Reports 탭이 그 판을 연다(리포트 #2211 · 11-14).
//   옛 링크는 대시보드 출처 상대 `/reports/<id>` 라 프록시(/api 만)를 안 거쳐 preview 가 index.html(= Flow)을 줬다(09-09 첫 판부터).
//   시험 = hub-ui/test/nav-menu.test.ts(주소 만들기 · 읽기 · Search 링크 · Reports 탭 배선 — JSX 없이).
//   손으로(JSX 라 이 실행기 밖): SearchResults 의 링크가 옛 주소면 hub-ui/test/search-page.test.tsx "리포트 적중에는 여는 링크가" 가 빨갛다.
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-search
import type { MutationBundle } from './types';

const MENU = 'hub-ui/src/nav/menu.ts';
const FORMAT = 'hub-ui/src/components/search/searchFormat.ts';
const PAGE = 'hub-ui/src/components/reports/ReportsPage.tsx';

export default {
  about: '3차 점검 묶음 I 대시보드-1 — Search 열기 = #/reports/<id> · Reports 탭이 주소의 판을 연다',
  tests: ['hub-ui/test/nav-menu.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: 'Search 열기가 옛 출처 상대 주소(/reports/<id>)로 — Flow 가 열린다',
      edits: [{ file: FORMAT, from: '  return Number.isSafeInteger(id) && id > 0 ? hashForReport(id) : null;', to: '  return Number.isSafeInteger(id) && id > 0 ? `/reports/${id}` : null;' }],
      expect: [/Search "열기" = 이 주소/],
    },
    {
      id: 'S2',
      name: '판 번호 뒤에 아무 글이 붙어도 그 번호로 읽는다(#/reports/12abc → 12)',
      edits: [{ file: MENU, from: '  const m = /^#\\/reports\\/(\\d+)(?:[/?#]|$)/.exec(hash);', to: '  const m = /^#\\/reports\\/(\\d+)/.exec(hash);' }],
      expect: [/판 번호가 아닌 해시/],
    },
    {
      id: 'S3',
      name: '0 · 넘친 번호도 판으로 읽는다',
      edits: [{ file: MENU, from: '  return Number.isSafeInteger(id) && id > 0 ? id : null;', to: '  return id;' }],
      expect: [/판 번호가 아닌 해시/],
    },
    {
      id: 'S4',
      name: '리포트 주소가 탭 주소와 다른 꼴(#/report/<id>) — 탭은 Flow 로 읽힌다',
      edits: [{ file: MENU, from: "  return `${hashForTab('reports')}/${id}`;", to: '  return `#/report/${id}`;' }],
      expect: [/리포트 한 판 = #\/reports\/<id>/],
    },
    {
      id: 'S5',
      name: 'Reports 탭이 처음 열 때 주소를 안 읽는다(새 탭 · 새로고침에 워크스페이스 고르기)',
      edits: [{ file: PAGE, from: '  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));', to: "  const [view, setView] = useState<View>({ kind: 'workspaces' });" }],
      expect: [/처음 화면 = 주소의 판/],
    },
    {
      id: 'S6',
      name: '판 번호가 없는 해시(목록 · 목차 닻)에도 보던 판을 닫는다',
      edits: [{ file: PAGE, from: '      if (id === null) return;\n      setView(', to: '      setView(' }],
      expect: [/보는 중에 주소가 다른 판을/],
    },
    {
      id: 'S7',
      name: '받은 본문이 빵부스러기를 안 채운다(주소로 들어온 판의 워크스페이스 칸이 영영 비어 있다)',
      edits: [{ file: 'hub-ui/src/components/reports/ReportView.tsx', from: '          onLoadedRef.current?.({ id: reportId, workspaceId: report.workspaceId, title: report.title });\n', to: '' }],
      expect: [/받은 본문이 빵부스러기/],
    },
  ],
} satisfies MutationBundle;
