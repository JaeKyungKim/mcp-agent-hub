// 대시보드 사람 로그인(1단계 ⑨ · hub-ui/src/auth/authClient.ts · hub-tls-config.ts 의 DASHBOARD_CSP)
// 지키는 것: CSRF 머리는 쓰기에만 · 401 이면 CSRF 를 버린다 · 옛 허브(/auth/me 404)는 로그인 없는 허브 · CSP 는 스크립트 self 만 · 운영 서버(ui-server · 11-26 옛 vite preview 자리)에 건다 ·
//   계정 0개 안내는 로그인이 걸릴 수 있는 허브에서 계정이 없을 때만(off · 계정 있음 · 401 뒤엔 없음 · https 주소만 링크)
// 돌리기 = npm run mutate -- dashboard-auth
import type { MutationBundle } from './types';

export default {
  about: '대시보드 사람 로그인 — axios 전역 처리(CSRF · 401 · 옛 허브) · CSP',
  tests: ['hub-ui/test/auth-client.test.ts', 'hub-ui/test/csp.test.ts'],
  mutations: [
    {
      id: 'D1',
      name: 'CSRF 머리를 읽기에도 붙인다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: "    if (csrf && UNSAFE.has((cfg.method ?? 'get').toLowerCase()))", to: '    if (csrf)' }],
      expect: [/쓰기에만 붙는다/],
    },
    {
      id: 'D2',
      name: '401 뒤에도 끊긴 세션의 CSRF 를 계속 낸다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '      csrf = null\n      set({ authenticated: false, login: null, ends: null, required: true,', to: '      set({ authenticated: false, login: null, ends: null, required: true,' }],
      expect: [/CSRF 를 버린다/],
    },
    {
      id: 'D3',
      name: '옛 허브(/auth/me 404)를 연결 실패로 본다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '    if (e instanceof AxiosError && e.response?.status === 404)', to: '    if (e instanceof AxiosError && e.response?.status === 499)' }],
      expect: [/옛 허브/],
    },
    {
      id: 'D4',
      name: 'CSP 가 인라인 스크립트를 허용한다',
      edits: [{ file: 'hub-ui/hub-tls-config.ts', from: `  "script-src 'self'",`, to: `  "script-src 'self' 'unsafe-inline'",` }],
      expect: [/script-src self/],
    },
    {
      id: 'D5',
      name: 'CSP 를 운영 서버 응답에 안 건다(머리 넷에서 뺌)',
      edits: [{ file: 'hub-ui/hub-tls-config.ts', from: "  'Content-Security-Policy': DASHBOARD_CSP,\n", to: '' }],
      expect: [/운영 서버\(ui-server\)에 건다/],
    },
    // ── 계정 0개 안내(11-03 소유자 "안내 문구 넣고 셋업 페이지로 연결되는 링크 버튼") — 띠 모양(새 탭 · rel)은 hub-ui/test/setup-banner.test.tsx(JSX 라 이 실행기 밖) ──
    {
      id: 'D6',
      name: '계정 0개 안내를 루프백 전용(off) 허브에도 띄운다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: "  if (s.mode === 'session' && s.setupUrl && ", to: '  if (s.setupUrl && ' }],
      expect: [/루프백 전용\(off\)/],
    },
    {
      id: 'D7',
      name: 'https 가 아닌 등록 주소도 링크로',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: " && /^https:\\/\\//.test(s.setupUrl)) return { kind: 'setup'", to: ") return { kind: 'setup'" }],
      expect: [/https 가 아닌 주소/],
    },
    {
      id: 'D8',
      name: '401(다른 곳에서 등록됨) 뒤에도 계정 0개 안내가 남는다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: 'required: true, accounts: true, mode: code', to: 'required: true, mode: code' }],
      expect: [/401 이 오면 걷는다/],
    },
    {
      id: 'D9',
      name: '계정이 있어도 안내를 띄운다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '  if (s.loading || s.error || s.accounts !== false) return null', to: '  if (s.loading || s.error || s.accounts === null) return null' }],
      expect: [/계정이 생기면 걷는다/],
    },
    // ── 배경 요청 표시(11-03 F2 최종 원칙 ② · 구멍 H3 · hub-ui/src/auth/activity.ts) ──
    {
      id: 'D10',
      name: '손대지 않은 요청에도 배경 머리를 안 단다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: "    if (!userActive()) cfg.headers.set(BACKGROUND_HEADER, '1')\n", to: '' }],
      expect: [/2분 넘게 손대지 않았으면/],
    },
    {
      id: 'D11',
      name: '늘 사람이 있다고 본다',
      edits: [{ file: 'hub-ui/src/auth/activity.ts', from: '  return now - lastInput < ACTIVE_WINDOW_MS', to: '  return true' }],
      expect: [/2분 넘게 손대지 않았으면/],
    },
    {
      id: 'D12',
      name: '포인터 움직임을 안 듣는다',
      edits: [{ file: 'hub-ui/src/auth/activity.ts', from: "'pointerdown', 'pointermove', 'keydown'", to: "'pointerdown', 'keydown'" }],
      expect: [/입력을 듣는다/],
    },
    {
      id: 'D13',
      name: '대시보드가 뜰 때 입력 듣기를 안 건다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '  installed = true\n  trackInput()\n', to: '  installed = true\n' }],
      expect: [/입력 듣기를 같이 건다/],
    },
    // ─── HTTPS 안내의 인증서 명령 = 허브가 준 tlsCmd(12-02 · 꾸러미면 꾸러미 도구 · src/util/tls-command.ts) ───
    {
      id: 'D14',
      name: 'HTTPS 안내가 허브가 준 명령을 버리고 늘 저장소 명령을 낸다(꾸러미 사용자에게 개발 명령)',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: '  return s.tlsCmd ?? OLD_HUB_TLS_CMD', to: '  return OLD_HUB_TLS_CMD' }],
      expect: [/HTTPS 안내의 인증서 명령/],
    },
    {
      id: 'D15',
      name: '/auth/me 의 tlsCmd 를 안 읽는다',
      edits: [{ file: 'hub-ui/src/auth/authClient.ts', from: "      tlsCmd: typeof r.data.tlsCmd === 'string' && r.data.tlsCmd ? r.data.tlsCmd : null,\n", to: '' }],
      expect: [/HTTPS 안내의 인증서 명령/],
    },
  ],
} satisfies MutationBundle;
