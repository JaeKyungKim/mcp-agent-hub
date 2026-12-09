// 사람 로그인 2a-3 10(11-18) — 에이전트가 짝짓기를 시작하고 사람에게 전하는 길: 두 단계 짝짓기(--pair-start → 허용 → --pair-finish · 요청 파일) ·
//   "👉 사용자에게 전한다:" 두 줄(시작 = 대시보드 줄 · 번호 · 주소 / 끝 = 다시 시작하는 법 — 부른 Claude Code 의 환경 변수로 고른다) · POST /pair 의 ip ·
//   /help/login "에이전트가 할 때" · MCP 서버 안내문 한 줄(사실 꼴) · ps1 같은 뜻.
// 시험 = test/setup-hub-tls-pair.test.ts(두 단계 셋) · test/setup-hub-tls.test.ts(⑩ ⑲) · test/auth-pairing.test.ts · test/help-login.test.ts.
// 돌리기 = npm run mutate -- auth-2a3-agentpair (스크립트 시험은 한 번에 2 ~ 3분 — 돌연변이마다 그 파일 하나만)
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS1 = 'src/agent-scripts/setup-hub-tls.ps1';
const TLS = ['test/setup-hub-tls.test.ts'];
const PAIR = ['test/setup-hub-tls-pair.test.ts'];
const HELP = ['test/help-login.test.ts'];

export default {
  about: '2a-3 10 — 두 단계 짝짓기(요청 파일 · 받으면 · 거절이면 지움 · 다른 허브 거절) · 사람에게 전할 두 줄 · 다시 시작하는 법 고르기 · POST /pair ip · 안내',
  tests: PAIR,
  mutations: [
    {
      id: 'AP1',
      name: '받기가 끝나도 요청 파일(비밀)을 남긴다',
      edits: [{ file: SH, from: 'pend_clear   # 받았다 — 그 요청은 이제 delivered(다시 받을 수 없다)\n', to: '' }],
      expect: [/sh --pair-start → 허용 → --pair-finish/],
    },
    {
      id: 'AP2',
      name: '거절이어도 요청 파일을 남긴다',
      edits: [{ file: SH, from: '        denied) pend_clear; note', to: '        denied) note' }],
      expect: [/sh --pair-finish — 거절 = 7/],
    },
    {
      id: 'AP3',
      name: '다른 허브의 요청 파일로 받기를 한다',
      edits: [{ file: SH, from: '  if [ "$(pst hub)" != "$HUB" ]; then', to: '  if false; then' }],
      expect: [/sh --pair-finish — 거절 = 7/],
    },
    {
      id: 'AP4',
      name: '시작 줄에 허브가 본 주소가 없다',
      edits: [{ file: SH, from: '[ "$PIP" != - ] && WHERE="$(tx "(주소 $PIP)" " (address $PIP)")"', to: ':' }],
      expect: [/sh --pair-start → 허용 → --pair-finish/],
    },
    {
      id: 'AP5',
      name: 'POST /pair 가 요청 주소를 돌려주지 않는다',
      edits: [{ file: 'src/auth/oauth/pair-api.ts', from: 'pollMs: PAIR_POLL_MS, ip: r.req.ip },', to: 'pollMs: PAIR_POLL_MS },' }],
      tests: ['test/auth-pairing.test.ts'],
      expect: [/POST \/pair = 201/],
    },
    {
      id: 'AP6',
      name: 'Claude Code 밖(CLAUDECODE 없음)에서도 진입점 변수로 고른다',
      edits: [{ file: SH, from: 'if [ "${CLAUDECODE:-}" = 1 ]; then\n  EP="${CLAUDE_CODE_ENTRYPOINT:-}"', to: 'if true; then\n  EP="${CLAUDE_CODE_ENTRYPOINT:-}"' }],
      tests: TLS,
      expect: [/⑲ 끝 줄 = 사람에게 전할 한 줄/],
    },
    {
      id: 'AP7',
      name: '데스크톱 앱 SSH 원격(ccd-cli 실행 자리)을 데스크톱 앱으로 본다',
      edits: [{ file: SH, from: '  case "$EX" in */.claude/remote/ccd-cli/*) EP=remote ;; esac\n', to: '' }],
      tests: TLS,
      expect: [/⑲ 끝 줄 = 사람에게 전할 한 줄/],
    },
    {
      id: 'AP8',
      name: 'VS Code 를 "넷 다"로',
      edits: [{ file: SH, from: '  claude-vscode) HOW="$HOW_VSCODE" ;;', to: '  claude-vscode) HOW="$HOW_ALL" ;;' }],
      tests: TLS,
      expect: [/⑲ 끝 줄 = 사람에게 전할 한 줄/],
    },
    {
      id: 'AP9',
      name: '데스크톱 앱 설정을 고쳤어도 끝 줄이 그것을 말하지 않는다',
      edits: [{ file: SH, from: '[ "$DESK_CHANGED" = 1 ] && [ "$HOW" != "$HOW_DESKTOP" ] && HOW=', to: 'false && HOW=' }],
      tests: TLS,
      expect: [/⑩ 데스크톱 설정만 남은 머신/],
    },
    {
      id: 'AP10',
      name: '/help/login 에 "에이전트가 할 때" 가 없다',
      edits: [{ file: 'src/auth/help-login.ts', from: '<p><b>에이전트가 할 때</b>', to: '<p><b>(빠짐)</b>' }],
      tests: HELP,
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
    {
      id: 'AP11',
      name: 'MCP 서버 안내문에 에이전트 짝짓기 줄이 없다',
      edits: [{ file: 'src/mcp/instructions.ts', from: 'tr`- 화면 없는 머신의 짝짓기는 사람이 시키면 그 머신의 에이전트가', to: 'tr`- 화면 없는 머신의 짝짓기는 사람이 시키면 사람이' }],
      tests: HELP,
      expect: [/에이전트 안내문 — 로그인이 필요해지면/],
    },
    {
      id: 'AP12',
      name: 'PowerShell — 받기가 끝나도 요청 파일을 남긴다',
      edits: [{ file: PS1, from: '      & $pendClear   # 받았다 — 그 요청은 이제 delivered(다시 받을 수 없다)\n', to: '' }],
      expect: [/PowerShell -PairStart → 허용 → -PairFinish/],
    },
    {
      id: 'AP13',
      name: 'PowerShell — 데스크톱 앱을 "넷 다"로',
      edits: [{ file: PS1, from: "elseif (@('claude-desktop', 'claude-desktop-3p', 'local-agent') -contains $ep) { $howDesktop }", to: "elseif (@('claude-desktop', 'claude-desktop-3p', 'local-agent') -contains $ep) { $howAll }" }],
      tests: TLS,
      expect: [/⑲ 끝 줄 = 사람에게 전할 한 줄/],
    },
  ],
} satisfies MutationBundle;
