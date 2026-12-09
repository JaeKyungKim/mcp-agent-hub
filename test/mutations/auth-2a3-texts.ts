// 사람 로그인 2a-3 ⑤ — 글 맞춤(리포트 #2484): /help/login(ko · en)이 "인증 없이(지금과 같다)"로 돌아가지 않는다 · 설정 스크립트 --check · --oauth-off 줄.
// 시험 = test/help-login.test.ts · test/setup-hub-tls-pair.test.ts. 돌리기 = npm run mutate -- auth-2a3-texts
import type { MutationBundle } from './types';

const KO = 'src/auth/help-login.ts';
const EN = 'src/auth/help-login-en.ts';
const SH = 'src/agent-scripts/setup-hub-tls.sh';

export default {
  about: '2a-3 글 맞춤 — /help/login ko · en(로그인 없는 연결을 받지 않는다 · --oauth-off · 토큰 없으면 401) · 설정 스크립트 정보 줄(리포트 #2484)',
  tests: ['test/help-login.test.ts'],
  mutations: [
    {
      id: 'TX1',
      name: '/help/login 머리 문단이 "인증 없이(지금과 같다)"로',
      edits: [{ file: KO, from: '이 허브(HTTPS · 계정이 있는 허브)는 <b>로그인 없는 연결을 받지 않는다</b>', to: '<b>인증 없이</b>(지금과 같다 · 머리를 넣지 않은 머신)도 된다' }],
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
    {
      id: 'TX2',
      name: '/help/login 7 절에 "토큰이 없으면 401" 이 없다',
      edits: [{ file: KO, from: ' <b>토큰이 없으면 401</b>(2a-3', to: ' (2a-3' }],
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
    {
      id: 'TX3',
      name: '영어 판 머리 문단이 옛 "without authentication (as today)"로',
      edits: [{ file: EN, from: 'This hub (HTTPS · with an account) <b>does not accept connections without a sign-in</b>', to: '<b>without authentication</b> (as today · machines without the header) also works' }],
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
    {
      id: 'TX4',
      name: '설정 스크립트 --check 정보 줄이 "인증 없이 붙는다"로',
      edits: [{ file: SH, from: '없다(로그인이 켜진 허브(HTTPS · 계정)는 401 → Claude Code 가 /mcp 로그인을 묻는다 — 머리를 넣으려면 --oauth', to: '없다(인증 없이 붙는다 — 로그인으로 옮기려면 --oauth' }],
      tests: ['test/setup-hub-tls-pair.test.ts'],
    },
    {
      id: 'TX5',
      name: '/help/login 1 절 CLI 줄이 다시 "--oauth 먼저"(11-18 08)',
      edits: [{ file: KO, from: '<tr><td>터미널 <code>claude</code>(CLI)</td><td><code>/mcp</code> → 이 허브', to: '<tr><td>터미널 <code>claude</code>(CLI)</td><td>아래 2 의 <code>--oauth</code> → <code>/mcp</code> → 이 허브' }],
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
  ],
} satisfies MutationBundle;
