// 3차 코드 점검 묶음 I — 대시보드-2 메인 화면(Flow 탭) 화면 상태의 범위(리포트 #2211 · 11-14).
//   누른 항목 = 그 워크스페이스에서만 · 받은 본문 = 그 주소에서만 · 히스토리 거르개 = 그 워크스페이스의 그날에만(mainView.ts scopeKey · rescope).
//   옛 화면은 워크스페이스를 바꿔도 누른 항목이 남아 옛 본문 + 새 워크스페이스의 403 · 404 를 함께 그렸고, 거르개가 날짜 · 워크스페이스를 넘어 남았다.
//   시험 = hub-ui/test/main-view.test.ts "④ 화면 상태의 범위"(규칙 + 배선 — JSX 없이).
//   손으로(JSX 라 이 실행기 밖): hub-ui/test/main-page.test.tsx "누른 항목 — 받은 본문이 실제로 그려진다"(DetailPanel 에 받은 본문을 넣어 그린다).
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-main
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/main/mainView.ts';
const PAGE = 'hub-ui/src/components/main/MainPage.tsx';
const PANEL = 'hub-ui/src/components/main/DetailPanel.tsx';

export default {
  about: '3차 점검 묶음 I 대시보드-2 — 누른 항목 · 받은 본문 · 히스토리 거르개를 그 범위(워크스페이스 · 주소 · 그날)에 묶는다',
  tests: ['hub-ui/test/main-view.test.ts'],
  mutations: [
    {
      id: 'P1',
      name: '범위가 바뀌어도 옛 상태 그대로(rescope 가 늘 같은 것)',
      edits: [{ file: VIEW, from: '  return s.scope === scope ? s : { scope, value: initial };', to: '  return s;' }],
      expect: [/같은 범위면 같은 객체/],
    },
    {
      id: 'P2',
      name: '범위 이름이 없음(null)과 글 "null" · 칸 경계를 섞는다',
      edits: [{ file: VIEW, from: '  return JSON.stringify(parts.map((p) => p ?? null));', to: "  return parts.map((p) => String(p ?? null)).join(',');" }],
      expect: [/범위 이름/],
    },
    {
      id: 'P3',
      name: '누른 항목을 그려 보는 동안 안 비운다(워크스페이스를 되돌리면 옛 항목이 살아난다)',
      edits: [{ file: PAGE, from: '  if (pickNow !== pick) setPick(pickNow);\n', to: '' }],
      expect: [/배선 — 누른 항목은 워크스페이스에/],
    },
    {
      id: 'P4',
      name: '누른 항목이 범위 없이(워크스페이스가 바뀌어도 남는다)',
      edits: [{ file: PAGE, from: '  const selected = pickNow.value;', to: '  const selected = pick.value;' }],
      expect: [/배선 — 누른 항목은 워크스페이스에/],
    },
    {
      id: 'P5',
      name: '히스토리 거르개가 날짜를 넘어 남는다(범위 = 워크스페이스만)',
      edits: [{ file: PAGE, from: '  const filterScope = scopeKey(workspace, history?.date);', to: '  const filterScope = scopeKey(workspace);' }],
      expect: [/배선 — 누른 항목은 워크스페이스에/],
    },
    {
      id: 'P6',
      name: '누른 항목 칸이 옛 주소(옛 워크스페이스 · 옛 항목)의 본문 · 오류를 그린다',
      edits: [{ file: PANEL, from: '  const { loaded, failed } = rescope(got, url, NOTHING).value;', to: '  const { loaded, failed } = got.value;' }],
      expect: [/배선 — 누른 항목은 워크스페이스에/],
    },
    {
      id: 'P7',
      name: '받은 오류를 주소 없이 둔다(다른 항목 · 워크스페이스에도 남는다)',
      edits: [
        {
          file: PANEL,
          from: "        setGot({ scope: at, value: { loaded: null, failed: status === 403 ? L.forbidden : status === 404 ? L.notFound : L.loadFailed } });",
          to: "        setGot({ scope: url, value: { loaded: null, failed: status === 403 ? L.forbidden : status === 404 ? L.notFound : L.loadFailed } });",
        },
      ],
      expect: [/배선 — 누른 항목은 워크스페이스에/],
    },
  ],
} satisfies MutationBundle;
