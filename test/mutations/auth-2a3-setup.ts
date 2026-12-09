// 사람 로그인 2a-3 09(11-18) — 설정 스크립트가 Claude Code 를 못 찾을 때: 짝짓기 전에 쓸 길을 정하고(없으면 POST /pair 전에 5 · 토큰을 버리지 않게)
//   CLI 찾기 차례(~/.local/bin → ~/.claude/remote/ccd-cli 가장 새 판) · CLI 가 없거나 못 넣으면 ~/.claude.json 의 그 항목만 직접(다른 칸 · 다른 서버 그대로)
//   · 직접 썼으면 7) ℹ️ + 0 · ps1 같은 뜻(node) · /help/login 3 절 한 줄(원격 끝 줄은 10 에서 끝 줄의 다시 시작하는 법으로 합쳤다 — auth-2a3-agentpair AP7).
// 시험 = test/setup-hub-tls.test.ts(③ ⑬ ⑰ ⑱) · test/setup-hub-tls-pair.test.ts(2a-3 09 셋 + PowerShell) · test/help-login.test.ts.
// 돌리기 = npm run mutate -- auth-2a3-setup (스크립트 시험은 한 번에 2분 남짓 — 돌연변이마다 그 파일 하나만)
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS1 = 'src/agent-scripts/setup-hub-tls.ps1';
const KO = 'src/auth/help-login.ts';
const TLS = ['test/setup-hub-tls.test.ts'];
const PAIR = ['test/setup-hub-tls-pair.test.ts'];

export default {
  about: '2a-3 09 — 짝짓기 전에 쓸 길 · CLI 찾기 차례(ccd-cli 가장 새 판) · ~/.claude.json 직접 쓰기(그 항목만) · 7) ℹ️ · ps1 · /help/login',
  tests: TLS,
  mutations: [
    {
      id: 'WS1',
      name: '쓸 길이 없어도 짝짓기를 요청한다(토큰을 버린다)',
      edits: [{ file: SH, from: '  if [ "$PAIR" = 1 ] && [ "$WRITE" = none ]; then', to: '  if false; then' }],
      tests: PAIR,
      expect: [/sh --pair — 쓸 길이 없으면/],
    },
    {
      id: 'WS2',
      name: '읽기 전용 ~/.claude.json 을 쓸 수 있다고 본다',
      edits: [{ file: SH, from: '{ [ ! -e "$CJ" ] || { [ -f "$CJ" ] && [ -w "$CJ" ]; }; }', to: '{ [ ! -e "$CJ" ] || [ -f "$CJ" ]; }' }],
      expect: [/⑰ claude CLI 없이/],
    },
    {
      id: 'WS3',
      name: 'CLI 가 없으면 직접 쓰지 않는다(넣을 줄 + 5 — 예전 길)',
      edits: [{ file: SH, from: '    elif [ -n "$JSON_TOOL" ]; then WRITE=direct', to: '    elif false; then WRITE=direct' }],
      expect: [/③ 못 닿으면 3/, /⑰ claude CLI 없이/],
    },
    {
      id: 'WS4',
      name: 'CLI 찾기에서 데스크톱 앱 SSH 원격(ccd-cli)을 빠뜨린다',
      edits: [{ file: SH, from: '$NL$(ls -d "$DIR"/remote/ccd-cli/* 2> /dev/null | sort -V -r)"', to: '"' }],
      expect: [/⑱ claude CLI 찾기 차례/],
    },
    {
      id: 'WS5',
      name: 'ccd-cli 판을 글자 차례로 고른다(2.1.9 가 2.1.10 보다 새 것으로)',
      edits: [{ file: SH, from: '"$DIR"/remote/ccd-cli/* 2> /dev/null | sort -V -r)', to: '"$DIR"/remote/ccd-cli/* 2> /dev/null | sort -r)' }],
      expect: [/⑱ claude CLI 찾기 차례/],
    },
    {
      id: 'WS6',
      name: '~/.local/bin/claude 를 원격 판보다 뒤에 본다',
      edits: [{ file: SH, from: 'CANDS="$HOME/.local/bin/claude$NL$HOME/.claude/local/claude$NL$(ls -d "$DIR"/remote/ccd-cli/* 2> /dev/null | sort -V -r)"', to: 'CANDS="$(ls -d "$DIR"/remote/ccd-cli/* 2> /dev/null | sort -V -r)$NL$HOME/.local/bin/claude$NL$HOME/.claude/local/claude"' }],
      expect: [/⑱ claude CLI 찾기 차례/],
    },
    {
      id: 'WS7',
      name: '파이썬 직접 쓰기가 다른 칸 · 다른 서버를 버린다(대조도 빠짐)',
      edits: [
        { file: SH, from: '    d["mcpServers"][name]=w\n', to: '    d={"mcpServers":{name:w}}\n' },
        { file: SH, from: '      if rest(n)!=rest(o) or c(n["mcpServers"].get(name))!=c(w): raise ValueError("verify")\n', to: '' },
      ],
      expect: [/⑰ claude CLI 없이/],
    },
    {
      id: 'WS8',
      name: 'node 직접 쓰기가 다른 칸 · 다른 서버를 버린다(대조도 빠짐)',
      edits: [
        { file: SH, from: '    d.mcpServers[name]=w;\n', to: '    for(const k of Object.keys(d))delete d[k];d.mcpServers={[name]:w};\n' },
        { file: SH, from: '      if(rest(n)!==rest(o)||c(n.mcpServers[name])!==c(w))throw new Error("verify");\n', to: '' },
      ],
      expect: [/⑰ claude CLI 없이/],
    },
    {
      id: 'WS9',
      name: '직접 쓴 뒤 원래 항목 사본(토큰이 있을 수 있다)을 남긴다',
      edits: [{ file: SH, from: '        DIRECT=1\n        rm -f "$BAK"\n', to: '        DIRECT=1\n' }],
      expect: [/⑰ claude CLI 없이/],
    },
    {
      id: 'WS10',
      name: 'add-json 이 안 되면 직접 쓰지 않고 5(예전 길)',
      edits: [{ file: SH, from: '              # CLI 가 넣지 못했다 → 직접(원래 항목은 위에서 남겼다)\n              FALL=1 ;;', to: '              INCOMPLETE=1 ;;' }],
      expect: [/⑬ user 항목의 다른 칸을 옮긴다/],
    },
    {
      id: 'WS11',
      name: '직접 썼어도 7) 이 "확인 못 함" + 5',
      edits: [{ file: SH, from: '  if [ -z "$CLAUDE" ] && [ "${DIRECT:-0}" = 1 ]; then', to: '  if false; then' }],
      tests: PAIR,
      expect: [/sh --pair — CLI 없이\(none\)/],
    },
    {
      id: 'WP1',
      name: 'PowerShell — 쓸 길이 없어도 짝짓기를 요청한다',
      edits: [{ file: PS1, from: '    if ($Pair -and $Write -eq \'none\') {', to: '    if ($false) {' }],
      tests: PAIR,
      expect: [/PowerShell -Pair — 쓸 길이 없으면/],
    },
    {
      id: 'WP2',
      name: 'PowerShell — 읽기 전용 ~/.claude.json 을 쓸 수 있다고 본다',
      edits: [{ file: PS1, from: 'if ($it.PSIsContainer -or $it.IsReadOnly) { return $false }', to: 'if ($it.PSIsContainer) { return $false }' }],
      tests: PAIR,
      expect: [/PowerShell -Pair — 쓸 길이 없으면/],
    },
    {
      id: 'WP3',
      name: 'PowerShell — CLI 가 없으면 node 로 직접 쓰지 않는다',
      edits: [{ file: PS1, from: "elseif ($NodeExe) { $Write = 'direct' } }", to: "elseif ($false) { $Write = 'direct' } }" }],
      expect: [/⑰ claude CLI 없이/],
    },
    {
      id: 'WP4',
      name: 'PowerShell — 직접 썼어도 7) 이 "확인 못 함" + 5',
      edits: [{ file: PS1, from: '    if (-not $Claude -and $DirectDone) {', to: '    if ($false) {' }],
      tests: PAIR,
      expect: [/PowerShell -Pair — 쓸 길이 없으면/],
    },
    {
      id: 'WH1',
      name: '/help/login 3 절이 "쓸 수 없으면 요청 전에 멈춘다"를 말하지 않는다',
      edits: [{ file: KO, from: '허브에 요청하기 <b>전에</b> 멈춘다(종료 5 · 토큰을 버리지 않게)', to: '허브에 요청한다(종료 5)' }],
      tests: ['test/help-login.test.ts'],
      expect: [/2a-3 — 로그인 없는 연결을 받지 않는다/],
    },
  ],
} satisfies MutationBundle;
