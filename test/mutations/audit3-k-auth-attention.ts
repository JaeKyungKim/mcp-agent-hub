// 3차 점검 묶음 K — 띠 · 배지의 수 둘만 주는 REST(리포트 #2211 인증-6 · 11-14): GET /auth/attention = overview 와 같은 셈(기다리는 요청 ·
// 열린 high 알림) · 세션 · 모드 규칙 그대로 · 접근 표 한 줄 · 대시보드 띠가 overview 전체를 받지 않는다.
// 시험 = test/auth-attention.test.ts · hub-ui/test/auth-view.test.ts. 돌리기 = npm run mutate -- audit3-k-auth-attention
import type { MutationBundle } from './types';

const DASH = 'src/auth/oauth/dashboard.ts';
const ACCESS = 'src/auth/access.ts';
const HOOK = 'hub-ui/src/auth/useAuthWaiting.ts';
const T = ['test/auth-attention.test.ts'];
const U = ['hub-ui/test/auth-view.test.ts'];

export default {
  about: '3차 점검 묶음 K 인증 — 띠 · 배지 수 둘 = overview 와 같은 셈 · 가벼운 REST(리포트 #2211 인증-6)',
  tests: T,
  mutations: [
    {
      id: 'KA1',
      name: '열린 알림을 high 가 아닌 것까지 센다(화면 openNoticeCount 와 다르다)',
      edits: [{ file: DASH, from: "    notices: openNotices().filter((n) => n.severity === 'high').length,", to: '    notices: openNotices().length,' }],
      expect: [/수 = overview 로 센 것/],
    },
    {
      id: 'KA2',
      name: '기다리는 요청에서 짝짓기를 뺀다',
      edits: [{ file: DASH, from: '    waiting: waitingBrowserRequests(live.user.id, now).length + waitingPairings(now).length,', to: '    waiting: waitingBrowserRequests(live.user.id, now).length,' }],
      expect: [/수 = overview 로 센 것/],
    },
    {
      id: 'KA3',
      name: '열린 알림을 경고판 50 줄에서 센다(닫힌 것까지 · 열림 판정 없이)',
      edits: [{ file: DASH, from: "    notices: openNotices().filter((n) => n.severity === 'high').length,", to: "    notices: boardNotices(new Date(now)).filter((n) => n.severity === 'high').length," }],
      expect: [/수 = overview 로 센 것/],
    },
    {
      id: 'KA4',
      name: '접근 표에 줄이 없다(관문이 모르는 길)',
      edits: [{ file: ACCESS, from: /\n {2}'GET \/auth\/attention': \{[^\n]*\},/, to: '' }],
      expect: [/세션 · 모드 규칙/],
    },
    {
      id: 'KA5',
      name: '대시보드 띠가 다시 overview 전체를 받는다',
      edits: [{ file: HOOK, from: '        .get<AuthAttention>(`${API}/auth/attention`)', to: '        .get<AuthAttention>(`${API}/auth/overview`)' }],
      tests: U,
      expect: [/GET \/auth\/attention 의 두 수/],
    },
  ],
} satisfies MutationBundle;
