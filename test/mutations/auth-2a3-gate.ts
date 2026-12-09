// 사람 로그인 2a-3 ① ② ⑥ — /mcp 강제 + 401 안내 + 접근 표 툴 줄(리포트 #2484 · 11-17 소유자 "11-20 으로 진행" · Q1 계정 0개 허브는 지금과 같다).
// 지키는 것: 머리도 토큰도 없으면 401 no_login(세 메서드) · 계정 0개는 통과 · off · https_required 엔 문 없음 · 머리 = X-Hub-Auth 길과 같음(error 코드 없음) ·
//   본문 = 할 일 + error_uri · 툴 줄은 모두 mcp_auth.
// 시험 = test/auth-2a3-gate.test.ts · auth-mcp-gate · access-gate · access-unchecked. 돌리기 = npm run mutate -- auth-2a3-gate
import type { MutationBundle } from './types';

const GATE = 'src/auth/mcp-gate.ts';
const GUIDE = 'src/auth/login-guide.ts';
const ACC = 'src/auth/access.ts';
const T = ['test/auth-2a3-gate.test.ts', 'test/auth-mcp-gate.test.ts'];

export default {
  about: '2a-3 /mcp 강제 — 머리 없음 401 · 계정 0개 통과 · 모드 · 머리 · 본문 · 툴 줄 mcp_auth(리포트 #2484)',
  tests: T,
  mutations: [
    {
      id: 'AG1',
      name: '머리도 토큰도 없으면 예전처럼 통과',
      edits: [{ file: GATE, from: "  return { ok: false, status: 401, reason: 'no_login', invalidToken: false, headless: true };", to: '  return { ok: true, auth: NONE };' }],
      expect: [/계정이 생기면 401 no_login/, /머리 없는 머신은 401 no_login/],
    },
    {
      id: 'AG2',
      name: '계정 0개 허브도 막는다(새로 깐 허브가 첫 등록 전에 멈춘다)',
      edits: [{ file: GATE, from: '    if (accountCount() === 0) return { ok: true, auth: NONE };', to: '    if (accountCount() < 0) return { ok: true, auth: NONE };' }],
      expect: [/계정 0개 허브는 지금과 같다/],
    },
    {
      id: 'AG3',
      name: 'https_required(평문 LAN) + 계정을 다시 연다(옛 동작 — 4차 점검 M7 전)',
      edits: [{ file: GATE, from: "    return { ok: false, status: 401, reason: 'https_required', invalidToken: false, httpsRequired: true };", to: '    return { ok: true, auth: NONE };' }],
      expect: [/off 엔 문이 없다 · https_required 는 닫힌다/],
    },
    {
      id: 'AG4',
      name: '머리 없는 401 에 error 코드(invalid_token)를 싣는다(클라이언트가 로그인 대신 실패로 읽을 수 있다)',
      edits: [{ file: GATE, from: ".set('www-authenticate', wwwAuthenticate(origin, v.invalidToken))", to: ".set('www-authenticate', wwwAuthenticate(origin, v.invalidToken || v.headless === true))" }],
      expect: [/머리 = X-Hub-Auth 길과 바이트까지 같다/],
    },
    {
      id: 'AG5',
      name: '머리 없는 401 본문이 예전 X-Hub-Auth 글(할 일 없음)',
      edits: [{ file: GATE, from: '        : v.headless\n          ? mcpLoginRequiredBody(origin)\n', to: '        : false\n          ? mcpLoginRequiredBody(origin)\n' }],
      expect: [/본문 = 할 일/],
    },
    {
      id: 'AG6',
      name: '본문에 안내 주소(error_uri)가 없다',
      edits: [{ file: GUIDE, from: '    ...(uri ? { error_uri: uri } : {}),\n', to: '' }],
      expect: [/본문 = 할 일/],
    },
    {
      id: 'AG7',
      name: '본문에 스크립트 길(issue_script_token · 토큰 파일)이 없다',
      edits: [{ file: GUIDE, from: ' 스크립트 = 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다.', to: '' }],
      expect: [/본문 = 할 일/],
    },
    {
      id: 'AG8',
      name: '툴 줄에 mcp_auth 가 없다(표가 2a-3 을 모른다)',
      edits: [{ file: ACC, from: "const tm: Access = { grade: 'member', today: ['mcp_auth'] };", to: "const tm: Access = { grade: 'member', today: [] };" }],
      tests: ['test/access-gate.test.ts', 'test/access-unchecked.test.ts'],
      expect: [/모든 표면이 등급을 갖는다|등급 없는 툴/, /검사 없는 비공개 툴 = 목록/],
    },
    {
      id: 'AG9',
      name: '본문의 Claude Code 칸이 옛 "설정 스크립트 --oauth 뒤 /mcp" 두 단계로(11-18 08)',
      edits: [{ file: GUIDE, from: 'Claude Code = 사람이 이 기기에서 /mcp → 이 허브(기본 이름 mcp-agent-hub) → 인증', to: 'Claude Code = 사람이 이 기기에서 설정 스크립트를 --oauth(Windows -OAuth)로 다시 돌린 뒤 /mcp → 이 허브(기본 이름 mcp-agent-hub) → 인증' }],
      expect: [/본문 = 할 일/],
    },
  ],
} satisfies MutationBundle;
