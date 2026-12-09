// 대시보드 머리줄의 흐르는 남은 시간 · 끝 5분 전 창 · 탭끼리 맞추기(11-07 F2 · 리포트 hub-auth-f2-session-lifetime #2208 00 절 ·
// hub-ui/src/auth/{sessionClock.ts,SessionCountdown.tsx,authClient.ts}) — 시험 hub-ui/test/session-clock.test.ts(JSX 없음).
// 지키는 것: 끝 = min(절대 끝, 쉬는 끝) · 허브 시계와의 차 · 5분 · 0 경계 · 옛 허브 = 숫자 없음 · 숫자 글 ·
//   [연장] = 사람 동작으로 한 번 · /auth/me · 로그인 응답의 끝을 싣는다 · 1분마다 · 탭 알림을 듣고 낸다 · 0 인데 못 닿으면 이 탭만 로그인 화면.
// 실제 브라우저(흐르는 숫자 · 창 · 탭 둘)는 실행 시험(test/auth-client/e2e-f2.ts) — 이 실행기 밖.
// 돌리기 = npm run mutate -- dashboard-session
import type { MutationBundle } from './types';

const RULES = 'hub-ui/src/auth/sessionClock.ts';
const VIEW = 'hub-ui/src/auth/SessionCountdown.tsx';
const CLIENT = 'hub-ui/src/auth/authClient.ts';

export default {
  about: '대시보드 로그인 남은 시간(11-07 F2) — 끝 · 시계 차 · 5분 창 · 0 · 숫자 글 · [연장] · 1분 다시 묻기 · 탭끼리',
  tests: ['hub-ui/test/session-clock.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: '끝 = 절대 끝만(쉬는 끝을 안 본다 — 1시간 쉬어도 숫자가 24시간)',
      edits: [{ file: RULES, from: '  return { endsAt: Math.min(abs, idle),', to: '  return { endsAt: abs,' }],
      expect: [/끝 = min\(절대 끝, 쉬는 끝\)/],
    },
    {
      id: 'S2',
      name: '허브 시계와의 차를 안 뺀다(다른 PC 시계가 틀리면 숫자도 틀린다)',
      edits: [{ file: RULES, from: '  return e.endsAt - (clientNow + e.skewMs);', to: '  return e.endsAt - clientNow;' }],
      expect: [/끝 = min\(절대 끝, 쉬는 끝\)/],
    },
    {
      id: 'S3',
      name: '5분 딱에 창이 안 뜬다(경계)',
      edits: [{ file: RULES, from: "  return ms <= WARN_MS ? 'warn' : 'ok';", to: "  return ms < WARN_MS ? 'warn' : 'ok';" }],
      expect: [/단계 — 5분 넘게/],
    },
    {
      id: 'S4',
      name: '0 이어도 끝으로 안 본다(경계 — 허브에 다시 묻지 않는다)',
      edits: [{ file: RULES, from: "  if (ms <= 0) return 'ended';", to: "  if (ms < 0) return 'ended';" }],
      expect: [/단계 — 5분 넘게/],
    },
    {
      id: 'S5',
      name: '옛 허브(쉬는 끝 칸 없음)에 숫자를 띄운다',
      edits: [{ file: RULES, from: '  if (!Number.isFinite(abs) || !Number.isFinite(idle)) return null;', to: '  if (!Number.isFinite(abs)) return null;' }],
      expect: [/칸이 없으면/],
    },
    {
      id: 'S6',
      name: '60:00 을 "1시간 00분"으로(막 연장한 대시보드 숫자가 튄다 · 경계)',
      edits: [{ file: RULES, from: '  if (s <= 3600) return', to: '  if (s < 3600) return' }],
      expect: [/흐르는 숫자 — 한 시간까지/],
    },
    {
      id: 'S7',
      name: '[연장]이 배경 요청으로 간다(사람 동작 표시가 없어 허브가 안 늘린다)',
      edits: [{ file: CLIENT, from: '  noteInput()\n  const s = await refreshAuth()', to: '  const s = await refreshAuth()' }],
      expect: [/\[연장\] = 사람 동작으로/],
    },
    {
      id: 'S8',
      name: '/auth/me 의 끝을 상태에 안 싣는다(숫자 · 창이 안 뜬다)',
      edits: [{ file: CLIENT, from: '      ends: r.data.authenticated ? sessionEndsOf(r.data, Date.now()) : null,', to: '      ends: null,' }],
      expect: [/끝을 상태에 싣는다/],
    },
    {
      id: 'S9',
      name: '로그아웃을 다른 탭에 안 알린다',
      edits: [{ file: CLIENT, from: '    set({ authenticated: false, login: null, ends: null })\n    announceSessionChange()', to: '    set({ authenticated: false, login: null, ends: null })' }],
      expect: [/끝을 상태에 싣는다/],
    },
    {
      id: 'S10',
      name: '1분마다 다시 묻지 않는다(다른 탭에서 일한 것이 안 보인다)',
      edits: [{ file: VIEW, from: '    const t = setInterval(() => void refreshAuth(), POLL_MS)', to: '    const t = setInterval(() => {}, POLL_MS)' }],
      expect: [/1분마다 · 보이게 될 때/],
    },
    {
      id: 'S11',
      name: '다른 탭의 알림을 안 듣는다',
      edits: [{ file: VIEW, from: '    const off = onSessionChange(() => void refreshAuth())', to: '    const off = () => {}' }],
      expect: [/1분마다 · 보이게 될 때/],
    },
    {
      id: 'S12',
      name: '0 인데 허브에 못 닿으면 그 탭이 대시보드에 남는다',
      edits: [{ file: VIEW, from: '      if (ended && r.authenticated && r.error) expireLocally()', to: '      if (false) expireLocally()' }],
      expect: [/1분마다 · 보이게 될 때/],
    },
  ],
} satisfies MutationBundle;
