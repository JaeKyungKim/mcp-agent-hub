// 3차 코드 점검 묶음 G2 "같은 뜻 상수 · 낱말을 정본 하나에서 파생"(리포트 #2211 §06 · 11-13) — 파생한 곳을 하나씩 손 베낌으로 되돌린다.
//   P = 포트 기본값(src/util/ports.ts · CommonJS 사본 셋(11-26 start-ui.cjs 사본 없어짐) · make-hub-tls 의 빈 PORT_API) — test/ports.test.ts /
//   Q = 대시보드 갱신 주기(hub-ui/src/pollPolicy.ts — 안전망 60초 다섯 자리 · 머신 15초) — poll-policy · live-policy /
//   H = 목록 줄 긴 글 160 · 한 건 요약 1000(src/tools/response-budget.ts) · U = 시간 단위(src/util/time-units.ts) ·
//   A = 인증 — 마지막 사용 1분(src/auth/last-used.ts) · 같은 이름 다른 뜻(PENDING_MS ↔ SETUP_PENDING_MS) — test/derived-constants.test.ts /
//   S = 낱말(화면 글 그대로) — 메인 화면 리포트 상태 이름 = 서버 상태 표(statusView.ts) · 히스토리 종류 · 허브 알림 · 경고판 종류의
//       서버 대조 — main-view · auth-view.
//   화면 글 · 색이 바뀐 두 커밋의 판별력은 따로 — audit3-g2-claims(잠금 이름표 한 표) · audit3-g2-search(Search 배지 색) — 그 커밋을 빼도
//   이 묶음은 선다. 손으로(JSX — 이 실행기 밖)는 그 두 묶음 머리.
// 돌리기 = npm run mutate -- audit3-g2(make-hub-tls 를 띄우는 시험이 있다 — 배경으로 · npm test 와 함께 돌리지 않는다)
import type { MutationBundle } from './types';

const T_PORTS = ['test/ports.test.ts'];
const T_POLL = ['hub-ui/test/poll-policy.test.ts', 'hub-ui/test/live-policy.test.ts'];
const T_DERIVED = ['test/derived-constants.test.ts'];
const T_MAIN = ['hub-ui/test/main-view.test.ts'];
const T_AUTH = ['hub-ui/test/auth-view.test.ts'];

const VIEW = 'hub-ui/src/components/main/mainView.ts';
const STATUS = 'hub-ui/src/components/reports/statusView.ts';

export default {
  about:
    '3차 점검 묶음 G2 — 포트 · 갱신 주기 · 목록 머리 · 시간 단위 · 인증 조르기 · 리포트 상태 이름 · 서버 대조를 정본 하나에서(손 베낌이 다시 생기면 빨강)',
  tests: T_PORTS,
  mutations: [
    // ── P: 포트 기본값 ──
    {
      id: 'P1',
      name: '읽는 꼴을 ?? 로 — 빈 PORT_API 가 0(옛 make-hub-tls 꼴)',
      edits: [
        {
          file: 'src/util/ports.ts',
          from: '  return Number(env.PORT_API) || DEFAULT_PORT_API;',
          to: '  return Number(env.PORT_API ?? DEFAULT_PORT_API);',
        },
      ],
      expect: [/^① 읽는 꼴/],
    },
    {
      id: 'P2',
      name: '정본 REST 포트를 바꿈 — CommonJS 사본이 갈라진다',
      edits: [
        {
          file: 'src/util/ports.ts',
          from: 'export const DEFAULT_PORT_API = 4001;',
          to: 'export const DEFAULT_PORT_API = 4002;',
        },
      ],
      expect: [/^① 읽는 꼴/, /^③ CommonJS/],
    },
    {
      id: 'P3',
      name: 'MCP 리스너 포트를 다시 글자로(src/index.ts)',
      edits: [
        {
          file: 'src/index.ts',
          from: 'const PORT_MCP = hubMcpPort();',
          to: 'const PORT_MCP = Number(process.env.PORT_MCP) || 4000;',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P4',
      name: '평문 안내의 MCP 포트를 다시 글자로(src/api/index.ts)',
      edits: [
        {
          file: 'src/api/index.ts',
          from: '        mcpPort: hubMcpPort(),',
          to: '        mcpPort: Number(process.env.PORT_MCP) || 4000,',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P5',
      name: '루트 색인의 MCP 포트를 다시 글자로(hub-index)',
      edits: [
        {
          file: 'src/api/hub-index.ts',
          from: '  const mcpPort = hubMcpPort(env);',
          to: '  const mcpPort = Number(env.PORT_MCP) || 4000;',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P6',
      name: '파일 보관소 주소의 REST 포트를 다시 글자로(files/store)',
      edits: [
        {
          file: 'src/files/store.ts',
          from: '    apiPort: hubApiPort(env),',
          to: '    apiPort: num(env.PORT_API, 4001),',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P7',
      name: '대시보드 포트를 vite.config 에서 다시 글자로',
      edits: [
        {
          file: 'hub-ui/vite.config.ts',
          from: 'const uiPort = hubUiPort(process.env)',
          to: 'const uiPort = Number(process.env.PORT_UI) || 5173',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P8',
      name: '평문 안내 페이지의 대시보드 포트를 다시 숫자로(preview-dual-port)',
      edits: [
        {
          file: 'hub-ui/preview-dual-port.ts',
          from: 'localPort ?? DEFAULT_PORT_UI}',
          to: 'localPort ?? 5173}',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P9',
      name: 'auth-reset 의 첫 계정 안내가 등록 주소를 다시 글자로(PORT_API 를 안 따름)',
      edits: [
        {
          file: 'scripts/auth-reset.ts',
          from: '${SETUP_URL} 으로 첫 계정',
          to: 'https://localhost:4001/setup 으로 첫 계정',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P10',
      name: 'dev.cjs 사본이 갈라짐',
      edits: [
        {
          file: 'scripts/dev.cjs',
          from: 'const PORT_API = Number(process.env.PORT_API) || 4001;',
          to: 'const PORT_API = Number(process.env.PORT_API) || 4002;',
        },
      ],
      expect: [/^③ CommonJS/],
    },
    {
      id: 'P11',
      name: 'hub-env.cjs 사본이 갈라짐(배포 · init.sh 가 다른 포트를 본다)',
      edits: [
        {
          file: 'scripts/hub-env.cjs',
          from: "  ['PORT_API', pick('PORT_API', '4001')],",
          to: "  ['PORT_API', pick('PORT_API', '4002')],",
        },
      ],
      expect: [/^③ CommonJS/],
    },
    {
      id: 'P12',
      // 11-26: 옛 start-ui.cjs 사본(vite preview --port)이 없어졌다 — 운영 서버(ui-server.ts)는 ports.ts 를 부른다(사본 없음)
      name: '운영 대시보드 서버가 포트를 다시 글자로(ui-server)',
      edits: [
        {
          file: 'hub-ui/ui-server.ts',
          from: '    port: hubUiPort(env),',
          to: '    port: Number(env.PORT_UI) || 5173,',
        },
      ],
      expect: [/^② 게이트/],
    },
    {
      id: 'P13',
      name: 'ecosystem.config.js 사본이 갈라짐(pm2 가 허브에 주는 포트)',
      edits: [
        {
          file: 'ecosystem.config.js',
          from: "const PORT_API = secrets.PORT_API || '4001';",
          to: "const PORT_API = secrets.PORT_API || '4002';",
        },
      ],
      expect: [/^③ CommonJS/],
    },
    {
      id: 'P14',
      name: 'make-hub-tls 를 옛 ?? 꼴로(빈 PORT_API = 폐기 목록 주소 :0)',
      edits: [
        {
          file: 'scripts/make-hub-tls.ts',
          from: "const crlPort = Number(opt('--crl-port') ?? hubApiPort());",
          to: "const crlPort = Number(opt('--crl-port') ?? process.env.PORT_API ?? 4001);",
        },
      ],
      expect: [/^④ make-hub-tls/],
    },
    // ── Q: 대시보드 갱신 주기 ──
    {
      id: 'Q1',
      name: '안전망을 5초로(폴링이 주 경로가 된다)',
      edits: [
        {
          file: 'hub-ui/src/pollPolicy.ts',
          from: 'export const SAFETY_NET_MS = 60_000;',
          to: 'export const SAFETY_NET_MS = 5_000;',
        },
      ],
      tests: T_POLL,
      expect: [/Flow 탭\(메인 화면\)/, /AgentDetail 의 백스톱/, /usePolledResource 의 기본 백스톱/],
    },
    {
      id: 'Q2',
      name: '접속 기기 띠(useAuthWaiting)의 안전망을 다시 숫자로',
      edits: [
        {
          file: 'hub-ui/src/auth/useAuthWaiting.ts',
          from: '    const timer = setInterval(() => void load(), SAFETY_NET_MS)',
          to: '    const timer = setInterval(() => void load(), 60_000)',
        },
      ],
      tests: T_POLL,
      expect: [/일곱 자리가 pollPolicy/],
    },
    {
      id: 'Q3',
      name: 'Explorer 상세(AgentDetail)의 백스톱을 다시 숫자로',
      edits: [
        {
          file: 'hub-ui/src/components/explorer/AgentDetail.tsx',
          from: 'const BACKSTOP_INTERVAL = SAFETY_NET_MS;',
          to: 'const BACKSTOP_INTERVAL = 60_000;',
        },
      ],
      tests: T_POLL,
      expect: [/AgentDetail 의 백스톱/, /일곱 자리가 pollPolicy/],
    },
    {
      id: 'Q4',
      name: '메인 화면 히스토리의 안전망을 다시 숫자로(mainData)',
      edits: [
        {
          file: 'hub-ui/src/components/main/mainData.ts',
          from: 'url: u.history, intervalMs: SAFETY_NET_MS,',
          to: 'url: u.history, intervalMs: 60_000,',
        },
      ],
      tests: T_POLL,
      expect: [/Flow 탭\(메인 화면\)/, /일곱 자리가 pollPolicy/],
    },
    {
      id: 'Q5',
      name: '워크스페이스 목록의 안전망을 다시 숫자로(workspaceList)',
      edits: [
        {
          file: 'hub-ui/src/live/workspaceList.ts',
          from: '  const timer = setInterval(load, SAFETY_NET_MS);',
          to: '  const timer = setInterval(load, 60_000);',
        },
      ],
      tests: T_POLL,
      expect: [/일곱 자리가 pollPolicy/],
    },
    {
      id: 'Q6',
      name: 'usePolledResource 기본 주기를 다시 숫자로(Reports · Tech · Files)',
      edits: [
        {
          file: 'hub-ui/src/hooks/usePolledResource.ts',
          from: '  const intervalMs = opts.intervalMs ?? SAFETY_NET_MS;',
          to: '  const intervalMs = opts.intervalMs ?? 60_000;',
        },
      ],
      tests: T_POLL,
      expect: [/usePolledResource 의 기본 백스톱/, /일곱 자리가 pollPolicy/],
    },
    {
      id: 'Q7',
      name: 'Machines 탭의 15초를 다시 숫자로(메인 화면 머신 줄과 갈라질 수 있다)',
      edits: [
        {
          file: 'hub-ui/src/components/machines/MachinesPage.tsx',
          from: '    const timer = setInterval(() => load(true), MACHINES_POLL_MS);',
          to: '    const timer = setInterval(() => load(true), 15_000);',
        },
      ],
      tests: T_POLL,
      expect: [/일곱 자리가 pollPolicy/],
    },
    // ── H: 목록 줄 긴 글 · 한 건 요약 머리 ──
    {
      id: 'H1',
      name: 'list_entries 요약 머리를 다시 숫자로',
      edits: [
        {
          file: 'src/entries/list.ts',
          from: 'export const ENTRY_SUMMARY_HEAD = ROW_TEXT_HEAD;',
          to: 'export const ENTRY_SUMMARY_HEAD = 160;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^① 머리/],
    },
    {
      id: 'H2',
      name: '엔트리 한 건 요약 머리를 다시 숫자로',
      edits: [
        {
          file: 'src/entries/fit.ts',
          from: 'export const FIT_SUMMARY_HEAD = FIT_TEXT_HEAD;',
          to: 'export const FIT_SUMMARY_HEAD = 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^① 머리/],
    },
    {
      id: 'H3',
      name: '엔트리 한 건 항목 머리를 다시 숫자로',
      edits: [
        {
          file: 'src/entries/fit.ts',
          from: 'export const FIT_ITEM_HEAD = ROW_TEXT_HEAD;',
          to: 'export const FIT_ITEM_HEAD = 160;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^① 머리/],
    },
    {
      id: 'H4',
      name: '실행 히스토리 리포트 제목 머리를 다시 숫자로',
      edits: [
        {
          file: 'src/flow/history.ts',
          from: 'export const TITLE_HEAD = ROW_TEXT_HEAD;',
          to: 'export const TITLE_HEAD = 160;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^① 머리/],
    },
    {
      id: 'H5',
      name: '정본 목록 머리 값을 바꿈(응답 바이트가 바뀐다)',
      edits: [
        {
          file: 'src/tools/response-budget.ts',
          from: 'export const ROW_TEXT_HEAD = 160;',
          to: 'export const ROW_TEXT_HEAD = 200;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^① 머리/],
    },
    // ── U: 시간 단위 ──
    {
      id: 'U1',
      name: '리포트 멈춤? 의 하루를 다시 숫자로(reports/status)',
      edits: [
        {
          file: 'src/reports/status.ts',
          from: 'nowMs - last > STALL_DAYS * DAY_MS;',
          to: 'nowMs - last > STALL_DAYS * 86_400_000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^② 시간 단위/],
    },
    {
      id: 'U2',
      name: '인증서 만료의 하루를 지역 상수로 다시(hub-tls)',
      edits: [
        {
          file: 'src/util/hub-tls.ts',
          from: "import { DAY_MS } from './time-units';",
          to: 'const DAY_MS = 86_400_000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^② 시간 단위/],
    },
    {
      id: 'U3',
      name: '단위 자체가 틀림(하루 = 23시간)',
      edits: [
        {
          file: 'src/util/time-units.ts',
          from: 'export const DAY_MS = 24 * HOUR_MS;',
          to: 'export const DAY_MS = 23 * HOUR_MS;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^② 시간 단위/],
    },
    {
      id: 'U4',
      name: '7일 경계를 손 곱셈으로 다시(flow/day)',
      edits: [
        {
          file: 'src/flow/day.ts',
          from: 'export const WEEK_MS = 7 * DAY_MS;',
          to: 'export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^② 시간 단위/],
    },
    {
      id: 'U5',
      name: '도구 바뀜 알림 대상 기간의 하루를 다시 숫자로(tool-changes)',
      edits: [
        {
          file: 'src/tools/tool-changes.ts',
          from: 'NOTIFY_ACTIVE_DAYS * DAY_MS',
          to: 'NOTIFY_ACTIVE_DAYS * 86_400_000',
        },
      ],
      tests: T_DERIVED,
      expect: [/^② 시간 단위/],
    },
    // ── A: 인증 ──
    {
      id: 'A1',
      name: '마지막 사용 조르기를 5분으로(유휴 · 마지막 사용이 늦게 보인다)',
      edits: [
        {
          file: 'src/auth/last-used.ts',
          from: 'export const TOUCH_EVERY_MS = 60 * 1000;',
          to: 'export const TOUCH_EVERY_MS = 5 * 60 * 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    {
      id: 'A2',
      name: '로그인 가족의 마지막 툴 호출 조르기를 다시 숫자로(oauth/store)',
      edits: [
        {
          file: 'src/auth/oauth/store.ts',
          from: 'const NOTE_CALL_EVERY_MS = TOUCH_EVERY_MS;',
          to: 'const NOTE_CALL_EVERY_MS = 60 * 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    {
      id: 'A3',
      name: '에이전트 ↔ 기기 짝(S1)의 조르기를 다시 숫자로(agent-devices)',
      edits: [
        {
          file: 'src/auth/agent-devices.ts',
          from: 'const WRITE_EVERY_MS = TOUCH_EVERY_MS;',
          to: 'const WRITE_EVERY_MS = 60 * 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    {
      id: 'A4',
      name: '웹 세션이 조르기를 지역 상수로 다시(web-session)',
      edits: [
        {
          file: 'src/auth/web-session.ts',
          from: "import { TOUCH_EVERY_MS } from './last-used';",
          to: 'const TOUCH_EVERY_MS = 60 * 1000;',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    {
      id: 'A5',
      name: '첫 등록 대기를 다시 PENDING_MS 라고 부름(OAuth 승인 진행과 같은 이름 · 다른 뜻)',
      edits: [
        {
          file: 'src/auth/setup.ts',
          from: 'const SETUP_PENDING_MS = 10 * 60 * 1000;',
          to: 'const PENDING_MS = 10 * 60 * 1000;',
        },
        {
          file: 'src/auth/setup.ts',
          from: '    expires: now + SETUP_PENDING_MS,',
          to: '    expires: now + PENDING_MS,',
        },
        {
          file: 'src/auth/setup.ts',
          from: '(${SETUP_PENDING_MS / 60_000}분 안에)',
          to: '(${PENDING_MS / 60_000}분 안에)',
        },
        {
          file: 'src/auth/setup.ts',
          from: '(within ${SETUP_PENDING_MS / 60_000} minutes)',
          to: '(within ${PENDING_MS / 60_000} minutes)',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    {
      id: 'A6',
      name: '첫 등록 화면의 "10분" 을 다시 글자로',
      edits: [
        {
          file: 'src/auth/setup.ts',
          from: '(${SETUP_PENDING_MS / 60_000}분 안에)',
          to: '(10분 안에)',
        },
      ],
      tests: T_DERIVED,
      expect: [/^③ 인증/],
    },
    // ── S: 낱말 — 리포트 상태 이름 = 서버 상태 표 · 서버 대조(화면 글 그대로) ──
    {
      id: 'S1',
      name: '히스토리의 리포트 상태(뒤)를 상태 표 없이 글자 그대로',
      edits: [{ file: VIEW, from: 'stateLabel(catalog, l.after)', to: 'l.after' }],
      tests: T_MAIN,
      expect: [/서버와 대조/, /히스토리 한 줄/],
    },
    {
      id: 'S2',
      name: '상태 이름을 표에서 안 찾음(statusView.stateLabel)',
      edits: [
        {
          file: STATUS,
          from: '  return catalog?.states.find((s) => s.state === state)?.label ?? state;',
          to: '  return state;',
        },
      ],
      tests: T_MAIN,
      expect: [/서버와 대조/, /리포트 상태 이름 배선/],
    },
    {
      id: 'S3',
      name: '메인 화면 히스토리가 상태 표를 안 넘김',
      edits: [
        {
          file: 'hub-ui/src/components/main/MainPage.tsx',
          from: '{lineText(l, workspace, nowMs, catalog)}',
          to: '{lineText(l, workspace, nowMs)}',
        },
      ],
      tests: T_MAIN,
      expect: [/리포트 상태 이름 배선/],
    },
    {
      id: 'S4',
      name: '메인 화면이 리포트 상태 표를 다시 손으로(옛 STATE_LABEL 꼴)',
      edits: [
        {
          file: VIEW,
          from: 'stateLabel(catalog, l.before)',
          to: "(({ awaiting_decision: '결정 대기' }) as Record<string, string>)[l.before] ?? l.before",
        },
      ],
      tests: T_MAIN,
      expect: [/서버와 대조/],
    },
    {
      id: 'S5',
      name: '히스토리 종류 이름표에서 서버 종류 하나를 뺌(migration)',
      edits: [
        { file: 'hub-ui/src/i18n/ko/main.ts', from: "      migration: 'DB 이동',\n", to: '' },
      ],
      tests: T_MAIN,
      expect: [/서버와 대조/],
    },
    {
      id: 'S6',
      name: '허브 알림 발신 이름이 서버 본문 머리와 갈라짐',
      edits: [
        {
          file: 'hub-ui/src/i18n/ko/main.ts',
          from: "'hub:tools': '도구 바뀜'",
          to: "'hub:tools': '도구'",
        },
      ],
      tests: T_MAIN,
      expect: [/서버와 대조/],
    },
    {
      id: 'S7',
      name: '경고판 종류 이름에서 서버 종류 하나가 빠짐(not_returned 가 원문으로)',
      edits: [
        {
          file: 'hub-ui/src/components/devices/authView.ts',
          from: "    case 'not_returned':\n      return L.notReturned;\n",
          to: '',
        },
      ],
      tests: T_AUTH,
      expect: [/경고판 종류 이름 = 서버 NoticeKind/],
    },
  ],
} satisfies MutationBundle;
