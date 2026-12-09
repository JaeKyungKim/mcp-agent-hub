// D17 남은 것(11-28) — 한 기기 · 허브 여럿의 토큰: 첫 허브 = 옛 한 파일 그대로 · 다른 허브가 이미 있는 기기에 처음 두는 허브 = 표시
//   mcphub-ca.d/<이름표>.own-tokens + 제 파일(짝짓기 · 도우미 · 스크립트 토큰) · wait-inbox · run-on-machine · 받는 명령이 그 표시로 고른다 ·
//   CA 를 새로 만든 허브는 표시 · 토큰 · 도우미를 새 이름표로(headersHelper 도) · --forget(-Forget) = 그 허브의 파일 · 항목 · 묶음 · 마지막이면 설정 전처럼.
// 시험 = test/setup-hub-tls-tokens.test.ts(sh · 약 3분) · test/setup-hub-tls-tokens-ps1.test.ts(ps1 · Windows).
// 돌리기 = npm run mutate -- d17-tokens
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS = 'src/agent-scripts/setup-hub-tls.ps1';
const WAIT = 'src/agent-scripts/wait-inbox.sh';
const ROM = 'src/agent-scripts/run-on-machine.sh';
const TOOL = 'src/tools/script-token.ts';
const T_SH = ['test/setup-hub-tls-tokens.test.ts'];
const T_PS = ['test/setup-hub-tls-tokens-ps1.test.ts'];

export default {
  about: 'D17 남은 것 — 토큰 허브마다(표시 · 짝짓기 · 도우미 · 받는 명령 · wait-inbox · run-on-machine) · CA 새로 만든 허브 · --forget(sh · ps1)',
  tests: T_SH,
  mutations: [
    // ── sh 설정 ──
    {
      id: 'T1',
      name: 'sh 나중에 더한 허브에 표시를 안 붙인다(둘째 허브가 첫 허브의 옛 한 파일을 덮는다)',
      edits: [{ file: SH, from: 'if [ "$wasnew" = 1 ] && [ -z "$STALE" ] && [ -n "$OTHERS" ]; then', to: 'if false; then' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'T2',
      name: 'sh 첫 허브에도 표시를 붙인다(허브 하나뿐인 기기가 바뀐다)',
      edits: [{ file: SH, from: 'if [ "$wasnew" = 1 ] && [ -z "$STALE" ] && [ -n "$OTHERS" ]; then', to: 'if [ "$wasnew" = 1 ] && [ -z "$STALE" ]; then' }],
      expect: [/① 허브 하나뿐인 기기 = 무변화/],
    },
    {
      id: 'T3',
      name: 'sh 허브별 허브의 짝짓기가 옛 자리에 쓴다',
      edits: [{ file: SH, from: '[ "$SPLIT" = 1 ] && { TOKF="$DEVTOK"; HELPER="$CAD/$LABEL.auth-header.sh"; }', to: ':' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'T4',
      name: 'sh CA 를 새로 만든 허브의 토큰 · 표시를 옮기지 않는다',
      edits: [{ file: SH, from: '        *) mv "$CAD/$l.$x" "$CAD/$LABEL.$x" || return 1 ;;', to: '        *) : ;;' }],
      expect: [/③ 허브별 허브가 CA 를 새로 만듦/],
    },
    {
      id: 'T5',
      name: 'sh CA 를 새로 만든 허브의 headersHelper 를 새 도우미로 안 바꾼다',
      edits: [{ file: SH, from: '    *"$ROT_FROM.auth-header."*) HELPER_CMD=', to: '    *"$ROT_FROM.auth-header.NOPE"*) HELPER_CMD=' }],
      expect: [/③ 허브별 허브가 CA 를 새로 만듦/],
    },
    {
      id: 'T6',
      name: 'sh 옮긴 도우미 안의 토큰 자리를 안 바꾼다(옛 이름표의 토큰을 읽는다)',
      edits: [{ file: SH, from: 'sed "s/$l\\.device-token/$LABEL.device-token/g" "$CAD/$l.$x" > "$CAD/$LABEL.$x"', to: 'cat "$CAD/$l.$x" > "$CAD/$LABEL.$x"' }],
      expect: [/③ 허브별 허브가 CA 를 새로 만듦/],
    },
    // ── 스크립트(wait-inbox · run-on-machine) · 받는 명령 ──
    {
      id: 'W1',
      name: 'wait-inbox 가 허브별 표시를 안 본다(첫 허브 토큰을 다른 허브로 보낸다)',
      edits: [{ file: WAIT, from: '  [ "${#r}" = 8 ] && [ -f "$CAD/$r.own-tokens" ] && TOK_LABEL=$r', to: '  :' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'W2',
      name: 'wait-inbox 가 다른 허브 주소(HUB=)일 때 기록의 REST 주소로 이름표를 찾지 않는다',
      edits: [{ file: WAIT, from: '      if [ -n "$rest" ] && [ "${rest%/}" = "${HUB%/}" ]; then r=${f##*/}; r=${r%.hub}; break; fi', to: '      :' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'W3',
      name: 'wait-inbox 가 허브별 허브에 토큰이 없으면 옛 한 파일로 넘어간다',
      edits: [
        {
          file: WAIT,
          from: '  if [ -n "$TOK_LABEL" ]; then set -- "$CAD/$TOK_LABEL.script-token" "$CAD/$TOK_LABEL.device-token"\n',
          to: '  if [ -n "$TOK_LABEL" ]; then set -- "$CAD/$TOK_LABEL.script-token" "$CAD/$TOK_LABEL.device-token" "$HOME/.claude/hub-script-token"\n',
        },
      ],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'R1',
      name: 'run-on-machine 이 허브별 표시를 안 본다',
      edits: [{ file: ROM, from: '  [ "${#r}" = 8 ] && [ -f "$CAD/$r.own-tokens" ] && TOK_LABEL=$r', to: '  :' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'K1',
      name: '받는 명령이 허브별 표시를 안 본다(둘째 허브의 스크립트 토큰이 첫 허브의 옛 자리를 덮는다)',
      edits: [{ file: TOOL, from: '`s="${SCRIPT_TOKEN_FILE}" && { [ ! -f "$HOME/.claude/mcphub-ca.d/${label}.own-tokens" ] || `', to: '`s="${SCRIPT_TOKEN_FILE}" && { [ ! -f "$HOME/.claude/mcphub-ca.d/${label}.nope" ] || `' }],
      expect: [/② 둘째 허브 = 허브별/],
    },
    {
      id: 'K2',
      name: '받는 툴 응답에 허브별 자리(token_file_per_hub)가 없다',
      edits: [{ file: TOOL, from: '              token_file_per_hub: scriptTokenFilePerHub(label),\n', to: '' }],
      tests: ['test/auth-script-token.test.ts'],
      expect: [/한 기기 · 허브 여럿/],
    },
    {
      id: 'K3',
      name: '받는 명령이 이름표가 없어도(HTTP 허브) 허브별 갈래를 싣는다(옛 명령과 바이트가 달라진다)',
      edits: [{ file: TOOL, from: '  const split = label\n', to: "  const split = label || 'x'\n" }],
      tests: ['test/auth-script-token.test.ts'],
      expect: [/한 기기 · 허브 여럿/],
    },
    // ── sh --forget ──
    {
      id: 'F1',
      name: 'sh --forget 이 user 항목을 안 지운다',
      edits: [{ file: SH, from: `      case "$FU" in '' | -) R=none ;; *) R="$(json_do user-remove "$(native "$CJ")" "$FN" "$FU")" ;; esac`, to: '      R=none' }],
      expect: [/④ --forget 둘째 허브/],
    },
    {
      id: 'F2',
      name: 'sh --forget 이 묶음을 다시 묶지 않는다(뺀 허브 CA 가 남는다)',
      edits: [{ file: SH, from: '    build_bundle "$BTMP" && { cmp -s "$BTMP" "$PEM" || cp -f "$BTMP" "$PEM"; } || { rm -f "$BTMP"; note "🔴 $PEM 을 다시 묶지 못했다', to: '    true || { rm -f "$BTMP"; note "🔴 $PEM 을 다시 묶지 못했다' }],
      expect: [/④ --forget 둘째 허브/],
    },
    {
      id: 'F3',
      name: 'sh --forget 첫 허브가 그 허브의 옛 한 파일을 남긴다',
      edits: [{ file: SH, from: '    if [ -n "$LFILES" ] && [ "$LMINE" = 1 ]; then', to: '    if false; then' }],
      expect: [/④-b --forget 첫 허브/],
    },
    {
      id: 'F4',
      name: 'sh --forget 첫 허브가 남은 허브(옛 한 파일을 쓸 수 있는)를 안 보고 옛 한 파일을 지운다',
      edits: [{ file: SH, from: '    for l in $LEFT_L; do [ -f "$CAD/$l.own-tokens" ] || LMINE=0; done', to: '    :' }],
      tests: ['test/setup-hub-tls-tokens.test.ts'],
      expect: [/④-c --forget 지켜야 할 것/],
    },
    {
      id: 'F5',
      name: 'sh --forget 마지막 허브가 settings 의 NODE_EXTRA_CA_CERTS 를 남긴다(없는 파일을 가리킨다)',
      edits: [{ file: SH, from: '    if [ -n "$CUR" ] && same_path "$CUR" "$PEM_NATIVE"; then', to: '    if false; then' }],
      expect: [/④-b --forget 첫 허브/],
    },
    {
      id: 'F6',
      name: 'sh --forget 이 남의 묶음(이 스크립트가 묶지 않은 장)도 다시 묶는다',
      edits: [{ file: SH, from: '  if [ -f "$PEM" ] && [ "$(count_missing "$(pem_bodies "$PEM")" "$(known_bodies)")" -gt 0 ]; then\n    note "🔴 $PEM 에 이 스크립트가 묶지 않은 인증서가 있다 — 아무것도', to: '  if false; then\n    note "🔴 $PEM 에 이 스크립트가 묶지 않은 인증서가 있다 — 아무것도' }],
      expect: [/④-c --forget 지켜야 할 것/],
    },
    {
      id: 'F7',
      name: 'sh --forget 이 다른 주소를 가리키는 항목(남이 바꿨다)도 지운다',
      edits: [
        { file: SH, from: '      elif v.get("url")!=url: print("other:"', to: '      elif False: print("other:"' },
        { file: SH, from: '      else if(v.url!==url)console.log("other:"', to: '      else if(false)console.log("other:"' },
      ],
      expect: [/④-c --forget 지켜야 할 것/],
    },
    {
      id: 'F8',
      name: 'sh --forget 이 같은 이름의 허브 둘 중 하나를 고른다',
      edits: [{ file: SH, from: '    if [ "$#" -gt 1 ]; then\n      note "🔴 그 이름의 허브가 둘 이상이다', to: '    if false; then\n      note "🔴 그 이름의 허브가 둘 이상이다' }],
      expect: [/④-c --forget 지켜야 할 것/],
    },
    {
      id: 'F9',
      name: 'sh --forget 영어 판의 끝 줄이 한국어',
      edits: [{ file: SH, from: '"👉 Tell the user: Removed the hub ${FN:-$FL}', to: '"👉 사용자에게 전한다: Removed the hub ${FN:-$FL}' }],
      expect: [/④-d 영어 판/],
    },
    // ── ps1 ──
    {
      id: 'P1',
      name: 'ps1 나중에 더한 허브에 표시를 안 붙인다',
      edits: [{ file: PS, from: '  if ($wasNew -and $Hubs.Stale.Count -eq 0 -and $Hubs.Others.Count -gt 0) {', to: '  if ($false) {' }],
      tests: T_PS,
      expect: [/② ps1 둘째 허브 = 허브별/],
    },
    {
      id: 'P2',
      name: 'ps1 허브별 허브의 짝짓기가 옛 자리에 쓴다',
      edits: [{ file: PS, from: '    if ($Split) { $tokF = $DevTok; $helper = Join-Path $CaDir "$Label.auth-header.ps1" }', to: '' }],
      tests: T_PS,
      expect: [/② ps1 둘째 허브 = 허브별/],
    },
    {
      id: 'P3',
      name: 'ps1 CA 를 새로 만든 허브의 headersHelper 를 새 도우미로 안 바꾼다',
      edits: [{ file: PS, from: '    if ($oldHh.Contains("$($Hubs.RotFrom).auth-header.")) {', to: '    if ($false) {' }],
      tests: T_PS,
      expect: [/④ ps1 허브별 허브가 CA 를 새로 만듦/],
    },
    {
      id: 'P4',
      name: 'ps1 옮긴 도우미의 BOM 을 잃는다',
      edits: [{ file: PS, from: '[IO.File]::WriteAllText($to, $ht, (New-Object System.Text.UTF8Encoding($bom)))', to: '[IO.File]::WriteAllText($to, $ht, (New-Object System.Text.UTF8Encoding($false)))' }],
      tests: T_PS,
      expect: [/④ ps1 허브별 허브가 CA 를 새로 만듦/],
    },
    {
      id: 'P5',
      name: 'ps1 -Forget 첫 허브가 옛 한 파일을 남긴다(sh 와 갈린다)',
      edits: [{ file: PS, from: '    if ($lfiles.Count -gt 0 -and $lmine) {', to: '    if ($false) {' }],
      tests: T_PS,
      expect: [/③ -Forget = sh --forget 과 같은 바이트/],
    },
    {
      id: 'P9',
      name: 'ps1 -Forget 첫 허브가 남은 허브(옛 한 파일을 쓸 수 있는)를 안 보고 옛 한 파일을 지운다',
      edits: [{ file: PS, from: "    $lmine = @($leftL | Where-Object { -not (Test-Path -LiteralPath (Join-Path $CaDir \"$_.own-tokens\") -PathType Leaf) }).Count -eq 0", to: '    $lmine = $true' }],
      tests: T_PS,
      expect: [/③-b -Forget 지켜야 할 것/],
    },
    {
      id: 'P6',
      name: 'ps1 -Forget 마지막 허브가 settings env 를 남긴다',
      edits: [{ file: PS, from: '    if ($cur -and (SamePath $cur $PemFwd)) {\n      Copy-Item', to: '    if ($false) {\n      Copy-Item' }],
      tests: T_PS,
      expect: [/③ -Forget = sh --forget 과 같은 바이트/],
    },
    {
      id: 'P7',
      name: 'ps1 -Forget 이 user 항목을 안 지운다',
      edits: [{ file: PS, from: "    $r = if ($fu -and $fu -cne '-') { ForgetDo $node @('user-remove', $Cj, $fn, $fu) } else { 'none' }", to: "    $r = 'none'" }],
      tests: T_PS,
      expect: [/③ -Forget = sh --forget 과 같은 바이트/],
    },
    {
      id: 'P8',
      name: 'ps1 -Forget 이 -Check 와 함께여도 돈다',
      edits: [{ file: PS, from: 'if ($FMode -and (-not $Forget -or $modes -gt 0 -or $Check -or $TrustBrowser)) {', to: 'if ($FMode -and (-not $Forget)) {' }],
      tests: T_PS,
      expect: [/③-b -Forget 지켜야 할 것/],
    },
  ],
} satisfies MutationBundle;
