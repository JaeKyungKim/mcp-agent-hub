// 사람 로그인 3단계 ② 읽기 셋 문(src/auth/read-auth.ts gateRead · 계획 리포트 #2584 03 절 · 11-23 막는 날 · 다른 팀 알림 #10414 · #10415) —
//   받는 갈래(스크립트 · 기기 · 운영 · 세션 · 머신 읽기 둘만 허브 PC 직접) · 계정 0개 · off 모드 = 그대로 · 판정 실패 = 503 · 틀린 토큰 = invalid_token ·
//   no-store · 머리 없는 401 만 막힌 연결 알림(글 = 읽기 경로) · 로그인한 토큰이면 풀림 · 영어 본문.
// 세기(갈래 판정 · 모아 쓰기)는 auth-stage3-count 묶음.
// 돌리기 = npm run mutate -- auth-stage3-gate
import type { MutationBundle } from './types';

const READ = 'src/auth/read-auth.ts';
const BLOCK = 'src/auth/blocked-notice.ts';
const GUIDE = 'src/auth/login-guide.ts';
const T = ['test/auth-stage3-gate.test.ts'];

export default {
  about: '3단계 ② 읽기 셋 문 — 받는 갈래 · 허브 PC 운영 예외(머신 읽기만) · 계정 0개 · off 그대로 · 503 · invalid_token · no-store · 막힌 연결 알림 · 풀림 · 영어 본문',
  tests: T,
  mutations: [
    {
      id: 'G1',
      name: 'inbox 도 허브 PC 직접(머리 없음)을 받는다',
      edits: [{ file: READ, from: '  inbox: LOGGED_IN,', to: "  inbox: [...LOGGED_IN, 'hub_pc']," }],
      expect: [/허브 PC 직접\(머리 없음\) = 머신 읽기 둘만/],
    },
    {
      id: 'G2',
      name: '머신 목록이 허브 PC 운영 예외를 잃는다(잠금 확인 · 배포가 막힌다)',
      edits: [{ file: READ, from: "  machines: [...LOGGED_IN, 'hub_pc'],", to: '  machines: LOGGED_IN,' }],
      expect: [/허브 PC 직접\(머리 없음\) = 머신 읽기 둘만/],
    },
    {
      id: 'G3',
      name: '대시보드 세션을 받지 않는다(머신 탭이 401)',
      edits: [{ file: READ, from: "const LOGGED_IN: readonly ReadAuthKind[] = ['script', 'device', 'ops', 'session'];", to: "const LOGGED_IN: readonly ReadAuthKind[] = ['script', 'device', 'ops'];" }],
      expect: [/받는 것/],
    },
    {
      id: 'G14',
      name: '카드 이미지가 허브 PC 직접(머리 없음)에 열린다',
      edits: [{ file: READ, from: '  card_image: LOGGED_IN,', to: "  card_image: [...LOGGED_IN, 'hub_pc']," }],
      expect: [/허브 PC 직접/],
    },
    {
      id: 'G4',
      name: '계정 0개 허브도 막는다(D3 어김)',
      edits: [{ file: READ, from: '    if (accountCount() === 0) return null;\n', to: '' }],
      expect: [/계정 0개 허브는 지금과 같다/],
    },
    {
      id: 'G5',
      name: '로그인 모드 off 에서도 막는다',
      edits: [{ file: READ, from: "  if (mode === 'off') return null;\n  if (mode === 'https_required') {", to: "  if (mode === 'https_required') {" }],
      expect: [/로그인 모드 off 엔 문이 없다/],
    },
    {
      id: 'G6',
      name: '판정 실패를 401 로(대기 루프가 로그인 끝으로 읽는다)',
      edits: [{ file: READ, from: '  if (v.failed) return unavailable();\n', to: '' }],
      expect: [/판정 실패\(DB\) = 503/],
    },
    {
      id: 'G7',
      name: '틀린 허브 토큰을 login_required 로 섞는다',
      edits: [{ file: READ, from: "body: v.kind === 'invalid' ? shellInvalidTokenBody() : readLoginRequiredBody() }", to: 'body: readLoginRequiredBody() }' }],
      expect: [/거절 — 허브 꼴 아닌 Bearer/],
    },
    {
      id: 'G8',
      name: '거절에 no-store 를 안 건다',
      edits: [{ file: READ, from: "  reply.status(r.status);\n  reply.header('cache-control', 'no-store');\n", to: '  reply.status(r.status);\n' }],
      expect: [/계정이 생기면 머리 없음 = 401/],
    },
    {
      id: 'G9',
      name: '머리 없는 401 에 막힌 연결 알림을 안 연다',
      edits: [{ file: READ, from: "  if (v.kind === 'none' && r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection(", to: '  if (false) noteBlockedConnection(' }],
      expect: [/막힌 연결 알림/],
    },
    {
      id: 'G10',
      name: '틀린 토큰 · 허브 꼴 아닌 Bearer 에도 막힌 연결 알림을 연다',
      edits: [{ file: READ, from: "  if (v.kind === 'none' && r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection(", to: "  if (r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection(" }],
      expect: [/막힌 연결 알림/],
    },
    {
      id: 'G11',
      name: '로그인한 토큰으로 와도 막힌 연결 알림을 안 푼다',
      edits: [{ file: READ, from: "    if (mode === 'session' && (v.kind === 'script' || v.kind === 'device' || v.kind === 'ops')) resolveBlockedConnection(", to: '    if (false) resolveBlockedConnection(' }],
      expect: [/막힌 연결 알림/],
    },
    {
      id: 'G12',
      name: '알림 글이 읽기 경로를 셸 쓰기로 적는다',
      edits: [{ file: BLOCK, from: "o.readRoute ? { kind: 'read' as const, route: o.readRoute }", to: "o.readRoute ? { kind: 'shell' as const, route: o.readRoute }" }],
      expect: [/막힌 연결 알림/],
    },
    {
      id: 'G13',
      name: '본문 글이 영어 사전과 갈라진다(en 요청에 한글)',
      edits: [{ file: GUIDE, from: 'tr`메시지 확인(inbox) · 머신 상태 · 칸반 카드 이미지 읽기는 로그인한', to: 'tr`메시지 확인(inbox) · 머신 상태 · 칸반 카드 이미지 읽기도 로그인한' }],
      expect: [/Accept-Language en/],
    },
  ],
} satisfies MutationBundle;
