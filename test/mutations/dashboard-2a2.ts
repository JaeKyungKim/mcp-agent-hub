// 2a-2 ⑥ 대시보드 · 안내(docs/DESIGN-auth-2a-2.md 11 절) — 서버 개요 칸 · 스크립트 토큰 회수 · 안내 글 · UI 계산(경고판 · 셸 쓰기 · 띠 · 배지).
// 지키는 것: 개요 = 살아 있는 스크립트 토큰만 · 셸 쓰기 사흘 안만 / 회수 = TOTP 다시 · 그 토큰의 세션 닫기 · 가족 그대로 · 남의 것 404 · 기록 /
//   /help/login 7 절 · claim_machine 대기 안내의 머리 한 마디 / UI = 셸 합(아는 갈래) · 토큰 없는 출처(none 만) · 열린 high 만 셈 · 띠 글 0 이면 없음 ·
//   세션 수 표 script 칸 · 종류 글 · 배지 = 요청 + 알림 · 훅이 알림을 센다.
// 그려 보기(hub-ui/test/auth-panels.test.tsx — 경고판 단추 · 스크립트 토큰 줄 · 띠의 알림 글)는 JSX 라 이 실행기 밖 — 11-07 손으로.
// 돌리기 = npm run mutate -- dashboard-2a2
import type { MutationBundle } from './types';

const DASH = 'src/auth/oauth/dashboard.ts';
const ACCESS = 'src/auth/access.ts';
const HELP = 'src/auth/help-login.ts';
const MACH = 'src/tools/machines.ts';
const VIEW = 'hub-ui/src/components/devices/authView.ts';
const HOOK = 'hub-ui/src/auth/useAuthWaiting.ts';
const APP = 'hub-ui/src/App.tsx';
const T = ['test/auth-notices.test.ts'];
const U = ['hub-ui/test/auth-view.test.ts'];
const N = ['hub-ui/test/nav-menu.test.ts', 'hub-ui/test/auth-view.test.ts'];

export default {
  about: '2a-2 ⑥ 대시보드 — 개요 칸(스크립트 토큰 · 셸 쓰기) · 스크립트 토큰 회수(TOTP · 세션 닫기 · 가족 그대로) · 안내 · UI 계산(경고판 · 셸 쓰기 · 띠 · 배지)',
  tests: T,
  mutations: [
    // ── 서버 ───────────────────────────────────────
    { id: 'V1', name: '개요가 끝난 스크립트 토큰도 싣는다', edits: [{ file: DASH, from: '          .filter((s) => !s.endedAt)', to: '          .filter(() => true)' }] },
    {
      id: 'V2',
      name: '개요의 셸 쓰기가 사흘 밖도 싣는다',
      edits: [{ file: DASH, from: 'shellDaily(days[days.length - 1])\n      .filter((r) => days.includes(r.day))', to: "shellDaily('0000-00-00')" }],
    },
    {
      id: 'V3',
      name: '스크립트 토큰 회수에 TOTP 다시를 안 요구한다',
      edits: [{ file: ACCESS, from: "    today: ['session', 'step_up'],\n    note: '스크립트 토큰 하나 회수", to: "    today: ['session'],\n    note: '스크립트 토큰 하나 회수" }],
    },
    { id: 'V4', name: '회수가 그 토큰의 세션을 안 닫는다', edits: [{ file: DASH, from: "  const closed = closeAuthSessions({ scriptTokenId: ref }, 'revoked');", to: '  const closed = 2;' }] },
    {
      id: 'V5',
      name: '회수가 가족(그 머신의 로그인)까지 끝낸다',
      edits: [
        {
          file: DASH,
          from: "  if (!revokeScriptToken(ref, 'revoked', new Date(now))) return err(409",
          to: "  if (!revokeScriptToken(ref, 'revoked', new Date(now)) || !endFamily(t.familyId, 'revoked', new Date(now))) return err(409",
        },
      ],
    },
    { id: 'V6', name: '남의 로그인의 스크립트 토큰도 회수한다', edits: [{ file: DASH, from: '  if (!t || getFamily(t.familyId)?.userId !== live.user.id) return err(404', to: '  if (!t) return err(404' }] },
    { id: 'V7', name: '회수 기록(auth_events)을 안 남긴다', edits: [{ file: DASH, from: "  note(live, req, 'script_token_revoked', `${ref} sessions=${closed}`, now);\n", to: '' }] },
    { id: 'V8', name: '/help/login 7 절이 빠진다', edits: [{ file: HELP, from: '<h2>7. 스크립트(셸에서 허브를 부를 때)</h2>\n', to: '' }] },
    {
      id: 'V9',
      name: 'claim_machine 대기 안내에 머리 한 마디가 빠진다',
      edits: [
        {
          file: MACH,
          // 11-14(리포트 #2201 ②) 사실 꼴로 바뀐 같은 자리 · 11-17 2a-3 문장 끝(로그인이 켜진 허브는 401) · 11-30 D17 후속 허브별 자리 — 뜻 그대로(머리 한 마디를 뺀다)
          // 12-18 the token file paths left the description (the 401 body names them) — same place, same meaning
          from: "  '404 = 없는 머신·잠금 · 연결 실패·5xx = 일시 오류. ' +\n  '셸에서 오는 호출은 머리 Authorization: Bearer 의 스크립트 토큰(issue_script_token 으로 받는다)을 받습니다 — 로그인이 켜진 허브(HTTPS · 계정)는 그 머리가 없으면 401 이고, 401 본문에 토큰 파일 자리가 있습니다. ';",
          to: "  '404 = 없는 머신·잠금 · 연결 실패·5xx = 일시 오류. ';",
        },
      ],
    },
    // ── UI 계산 ─────────────────────────────────────
    { id: 'U1', name: '셸 합이 모르는 갈래도 센다', edits: [{ file: VIEW, from: '(SHELL_KINDS as readonly string[]).includes(r.kind)', to: 'true' }], tests: U },
    {
      id: 'U2',
      name: '토큰 없는 출처에 다른 갈래도 섞인다',
      edits: [{ file: VIEW, from: "  for (const r of rows) {\n    if (r.kind !== 'none') continue;", to: '  for (const r of rows) {' }],
      tests: U,
    },
    { id: 'U3', name: '알림 수가 info 도 센다', edits: [{ file: VIEW, from: "notices.filter((n) => n.open && n.severity === 'high').length", to: 'notices.filter((n) => n.open).length' }], tests: U },
    { id: 'U4', name: '알림 수가 닫힌 것도 센다', edits: [{ file: VIEW, from: "notices.filter((n) => n.open && n.severity === 'high').length", to: "notices.filter((n) => n.severity === 'high').length" }], tests: U },
    { id: 'U5', name: '알림 띠 글이 0 에도 나온다', edits: [{ file: VIEW, from: '  if (count <= 0) return null;\n  return t().devices.view.noticeBand(count);', to: '  return t().devices.view.noticeBand(count);' }], tests: U },
    {
      id: 'U11',
      name: 'the board says of every notice that agents hear of it',
      edits: [{ file: 'hub-ui/src/components/devices/AuthPanels.tsx', from: 'localShort(n.createdAt), n.toAgents)', to: 'localShort(n.createdAt), true)' }],
      tests: ['hub-ui/test/auth-panels.test.tsx'],
      expect: [/경고판 — 실제 종류 글/],
    },
    {
      id: 'U6',
      name: '세션 수 표가 스크립트 토큰을 안 센다',
      edits: [{ file: VIEW, from: "const SESSION_KINDS = ['none', 'oauth', 'device', 'ops', 'script'] as const;", to: "const SESSION_KINDS = ['none', 'oauth', 'device', 'ops'] as const;" }],
      tests: U,
    },
    { id: 'U7', name: '알림 종류 글이 바뀐다', edits: [{ file: 'hub-ui/src/i18n/ko/devices.ts', from: "agentTwoDevices: '한 ID 두 기기',", to: "agentTwoDevices: '두 기기'," }], tests: U },
    { id: 'U8', name: '훅이 알림 수를 안 센다', edits: [{ file: HOOK, from: 'notices: r.data.notices }', to: 'notices: 0 }' }], tests: U }, // 11-14 #2211 인증-6 — 수는 서버가 센다(GET /auth/attention) · 같은 자리
    {
      id: 'U9',
      name: '레일 배지가 알림을 안 더한다',
      edits: [{ file: APP, from: '<NavRail tab={tab} waiting={authWaiting.waiting + authWaiting.notices} />', to: '<NavRail tab={tab} waiting={authWaiting.waiting} />' }],
      tests: N,
    },
    {
      id: 'U10',
      name: '폰 막대 배지가 알림을 안 더한다',
      edits: [
        {
          file: APP,
          from: '<MobileBar tab={tab} waiting={authWaiting.waiting + authWaiting.notices} account={account} />',
          to: '<MobileBar tab={tab} waiting={authWaiting.waiting} account={account} />',
        },
      ],
      tests: N,
    },
  ],
} satisfies MutationBundle;
