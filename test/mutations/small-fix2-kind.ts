// 작은 고침 후속 ①(11-14 · 백로그 #2415 §08) — 대시보드 MCP 로그인 줄 "종류" 칸이 cli 를 사전 없이 'CLI' 로 박았다
//   (영어 화면에도 · 데스크톱 앱의 mcp-remote 다리 "MCP CLI Proxy" 도 돌아갈 곳이 루프백 http 라 cli — 터미널로만 읽혔다).
// 지키는 것: 라벨 = 사전(ko · en) · 허용 화면(src/auth/oauth/approve.ts)의 cli 글 = 라벨 + 괄호(터미널 · 데스크톱 다리) — 두 화면이 갈라지면 빨강 ·
//   툴팁은 cli 만. 그리기(AuthPanels.tsx 의 title · JSX)는 실행기 밖 — hub-ui/test/auth-panels.test.tsx 를 손으로.
// 돌리기 = npm run mutate -- small-fix2-kind
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/components/devices/authView.ts';
const KO = 'hub-ui/src/i18n/ko/devices.ts';
const EN = 'hub-ui/src/i18n/en/devices.ts';
const APPROVE = 'src/auth/oauth/approve.ts';

export default {
  about: '작은 고침 후속 ① — MCP 로그인 줄 종류 칸 cli = 사전 라벨(로컬 앱 · Local app) + 툴팁 · 허용 화면 글과 같은 말',
  tests: ['hub-ui/test/auth-view.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: '옛 판 — cli 를 사전 없이 CLI 로 박는다',
      edits: [{ file: VIEW, from: "kind === 'cli' ? L.kindCli : L.kindOther", to: "kind === 'cli' ? 'CLI' : L.kindOther" }],
      expect: [/세션 배지 · 클라이언트 종류/, /종류 칸\(11-14 후속 ①\)/],
    },
    {
      id: 'K2',
      name: '사전 ko 라벨이 허용 화면 글과 다르다',
      edits: [{ file: KO, from: "    kindCli: '로컬 앱',", to: "    kindCli: 'CLI(터미널)'," }],
      expect: [/종류 칸\(11-14 후속 ①\)/],
    },
    {
      id: 'K3',
      name: '사전 en 라벨이 허용 화면 영어 글과 다르다',
      edits: [{ file: EN, from: "    kindCli: 'Local app',", to: "    kindCli: 'CLI'," }],
      expect: [/종류 칸\(11-14 후속 ①\)/],
    },
    {
      id: 'K4',
      name: '허용 화면의 cli 글만 바뀌고 대시보드는 그대로(두 화면이 갈라진다)',
      edits: [{ file: APPROVE, from: "k === 'cli' ? '로컬 앱(터미널 · 데스크톱 다리)'", to: "k === 'cli' ? '로컬 프로그램(터미널 · 데스크톱 다리)'" }],
      expect: [/종류 칸\(11-14 후속 ①\)/],
    },
    {
      id: 'K5',
      name: 'cli 툴팁이 빠진다(무엇이 이 꼴인지 안 보인다)',
      edits: [{ file: VIEW, from: "return kind === 'cli' ? t().devices.view.kindCliTitle : undefined;", to: 'return undefined;' }],
      expect: [/종류 칸\(11-14 후속 ①\)/],
    },
    {
      id: 'K6',
      name: '모든 갈래에 cli 툴팁을 단다',
      edits: [{ file: VIEW, from: "return kind === 'cli' ? t().devices.view.kindCliTitle : undefined;", to: 'return t().devices.view.kindCliTitle;' }],
      expect: [/종류 칸\(11-14 후속 ①\)/],
    },
  ],
} satisfies MutationBundle;
