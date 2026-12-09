// 2a-1 ⑦ 머신을 로그인으로 옮길 준비(docs/DESIGN-auth-2a-1.md 9 절) — 설정 스크립트 --oauth · --oauth-off · --trust-browser · --check 정보 줄 ·
// 안내 페이지 GET /help/login · 모르는 등록 안내의 링크 · 서버 안내문 한 줄. 시험 test/setup-hub-tls-pair.test.ts · test/help-login.test.ts.
// 지키는 것: --oauth 가 로그인 머리를 넣고 headersHelper 를 뺀다(파이썬 · node · ps1) · 함께 못 쓰는 인자 · ⚠️ IP 를 묶지 않는 CA ·
//   이미 믿으면 다시 안 넣는다 · 못 넣으면 5 · 안내 페이지 Host 엄격 · 스크립트 0 · 링크 · 안내문.
// 돌리기 = npm run mutate -- login-setup (스크립트 시험은 한 번에 2분 남짓)
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS1 = 'src/agent-scripts/setup-hub-tls.ps1';
const HELP = 'src/auth/help-login.ts';
const ROUTER = 'src/auth/oauth/router.ts';
const INSTR = 'src/mcp/instructions.ts';
const S = ['test/setup-hub-tls-pair.test.ts'];
const H = ['test/help-login.test.ts'];

export default {
  about: '2a-1 ⑦ — --oauth 머리(파이썬 · node · ps1) · 함께 못 쓰는 인자 · 브라우저 신뢰(경고 · 한 번 · 실패 5) · 안내 페이지 · 링크 · 안내문',
  tests: S,
  mutations: [
    {
      id: 'L1',
      name: '--oauth 가 로그인 머리를 안 넣는다(파이썬)',
      edits: [{ file: SH, from: '    if mode=="oauth": w["X-Hub-Auth"]="oauth"\n', to: '' }],
      expect: [/sh --oauth/],
    },
    {
      id: 'L2',
      name: '--oauth 가 로그인 머리를 안 넣는다(node)',
      edits: [{ file: SH, from: 'const want=(h)=>{const w=strip(h);if(mode==="oauth")w["X-Hub-Auth"]="oauth";return w};', to: 'const want=(h)=>strip(h);' }],
      expect: [/sh --oauth/],
    },
    {
      id: 'L3',
      name: '--oauth 가 짝짓기 headersHelper 를 남긴다(파이썬)',
      edits: [{ file: SH, from: 'and not (mode in ("helper","oauth") and k=="headersHelper")]', to: 'and not (mode=="helper" and k=="headersHelper")]' }],
      expect: [/sh --oauth/],
    },
    {
      id: 'L4',
      name: '함께 못 쓰는 인자를 안 막는다',
      edits: [{ file: SH, from: 'if [ "$MODES" -gt 1 ] || { [ "$CHECK" = 1 ] && [ $((MODES + TRUST)) -gt 0 ]; }; then', to: 'if false; then' }],
      expect: [/함께 못 쓰는 인자/],
    },
    {
      id: 'L5',
      name: '--trust-browser 가 IP 를 묶지 않는 CA 를 안 알린다',
      edits: [{ file: SH, from: '  msg "   ⚠️ 이 CA 는 IP 주소를 묶지 않는다 — ', to: '  msg "   이 CA 를 넣는다 — ' }],
      expect: [/sh --trust-browser/],
    },
    {
      id: 'L6',
      name: '이미 믿는 CA 를 또 넣는다(확인 창을 또 띄운다)',
      edits: [{ file: SH, from: '  if [ "$(trust_state "$PEM")" = yes ]; then msg "   ✅ 이미 있다 — 그대로 둔다"', to: '  if false; then msg "   ✅ 이미 있다 — 그대로 둔다"' }],
      expect: [/sh --trust-browser/],
    },
    {
      id: 'L7',
      name: '신뢰 저장소에 못 넣어도 끝(0)이라고 한다',
      edits: [{ file: SH, from: '      *) msg "   ⚠️ 신뢰 저장소에 못 넣었다 — 브라우저 설정 → 인증서 → 가져오기: $PEM_NATIVE" "   ⚠️ Could not add it to the trust store — browser settings → Certificates → Import: $PEM_NATIVE"; INCOMPLETE=1 ;;', to: '      *) msg "   ⚠️ 신뢰 저장소에 못 넣었다 — 브라우저 설정 → 인증서 → 가져오기: $PEM_NATIVE" "   ⚠️ Could not add it to the trust store — browser settings → Certificates → Import: $PEM_NATIVE" ;;' }],
      expect: [/sh --trust-browser/],
    },
    {
      id: 'L8',
      name: 'PowerShell -OAuth 가 로그인 머리를 안 넣는다',
      edits: [{ file: PS1, from: "  if ($mode -eq 'oauth') { $hk['X-Hub-Auth'] = 'oauth' }\n", to: '' }],
      expect: [/PowerShell -OAuth/],
    },
    {
      id: 'H1',
      name: '안내 페이지가 Host 를 엄격히 안 본다(받은 글을 명령 줄에)',
      edits: [{ file: HELP, from: '  const host = safeHostOf(hostHeader) ?? HOST_PLACEHOLDER[lang];', to: '  const host = hostHeader ?? HOST_PLACEHOLDER[lang];' }],
      tests: H,
      expect: [/Host 가 엄격한 모양이 아니면/],
    },
    {
      id: 'H2',
      name: '안내 페이지가 스크립트를 연다',
      edits: [{ file: HELP, from: `  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline';`, to: `  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';` }],
      tests: H,
      expect: [/열린 줄/],
    },
    {
      id: 'H3',
      name: '모르는 등록 안내가 안내 페이지로 안 잇는다',
      edits: [{ file: ROUTER, from: 'send(unknownClientPage(origin ? helpLoginUrl(origin) : null, lang));', to: 'send(unknownClientPage(null, lang));' }],
      tests: H,
      expect: [/모르는 등록 안내/],
    },
    {
      id: 'H4',
      name: '에이전트 안내문에 로그인 필요 줄이 없다',
      edits: [{ file: INSTR, from: "    tr`- 허브 툴이 '로그인 필요'(needs authentication)나 failed 로 사라지면", to: "    tr`- 허브 툴이 '연결 끊김'(needs authentication)나 failed 로 사라지면" }],
      tests: H,
      expect: [/에이전트 안내문/],
    },
    {
      id: 'H5',
      name: '/help/login 6 절에 [허용] 뒤 localhost 연결 오류 줄이 없다(11-10)',
      edits: [{ file: HELP, from: '<li><b>[허용] 뒤 <code>localhost:&lt;번호&gt;</code> 연결 오류</b>', to: '<li><b>(빠짐)</b>' }],
      tests: H,
      expect: [/명령 줄 = 이 요청의 Host/],
    },
    {
      id: 'H6',
      name: '/help/login 1 절 데스크톱 채팅이 K6 앞 꼴(인증 없이 그대로)로 돌아간다(11-10 R8)',
      edits: [
        {
          file: HELP,
          // 11-18 2a-3 08: 그 줄이 "401 이면 다리가 스스로 로그인" 으로 — 같은 자리(뜻 그대로)
          from: '<tr><td>데스크톱 채팅 · 로컬 에이전트 모드(mcp-remote)</td><td>허브가 401 을 주면 다리가 스스로 로그인을 연다(로그인 머리 없이도)',
          to: '<tr><td>데스크톱 채팅(mcp-remote)</td><td>지금은 인증 없이 그대로 붙는다(로그인 길은 실행 시험 뒤에 정한다) · ',
        },
      ],
      tests: H,
      expect: [/명령 줄 = 이 요청의 Host/],
    },
  ],
} satisfies MutationBundle;
