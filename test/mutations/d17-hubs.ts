// ADR-005 D17(11-27) — 한 기기가 허브 둘(이상)에: 설정 스크립트(setup-hub-tls.sh · .ps1)가 허브마다 CA 하나(mcphub-ca.d/<이름표>.pem ·
//   기록 <이름표>.hub)를 두고 묶음 mcphub-ca.pem 을 다시 만든다 · 옛 판의 한 장을 옮긴다 · 같은 MCP 주소의 옛 CA 를 뺀다 · 남의 묶음은 덮지 않는다 ·
//   MCP 항목 이름은 다른 허브를 가리키면 덮지 않고 허브마다(기록 이름 · 이어 쓴 이름 · mcp-agent-hub-<이름표>) · http 옛 주소는 안내의 CA 지문으로 허브를
//   가른다 · --check 허브마다 줄 · 어긋난 묶음 ⚠️ · 사내 묶음을 잇는 명령은 .new 를 거쳐.
// 시험 = test/setup-hub-tls-hubs.test.ts(sh · 약 4분) · test/setup-hub-tls-hubs-ps1.test.ts(ps1 · Windows).
// 돌리기 = npm run mutate -- d17-hubs
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS = 'src/agent-scripts/setup-hub-tls.ps1';
const T_SH = ['test/setup-hub-tls-hubs.test.ts'];
const T_PS = ['test/setup-hub-tls-hubs-ps1.test.ts'];

export default {
  about: 'D17 여러 허브 — 허브별 CA · 묶음 · 옛 판 옮기기 · 옛 CA 빼기 · 남의 묶음 · 항목 이름 · http 지문 · --check 허브마다(sh · ps1)',
  tests: T_SH,
  mutations: [
    // ── sh ──
    {
      id: 'H1',
      name: 'sh 묶음 = 이 허브 CA 만(다른 허브 CA 를 안 잇는다 — 옛 판처럼 첫 허브 TLS 가 깨진다)',
      edits: [{ file: SH, from: '  for l in $(hub_labels); do\n    if [ -n "$prev" ]', to: '  for l in $LABEL; do\n    if [ -n "$prev" ]' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H2',
      name: 'sh 옛 판의 한 장을 허브별로 옮기지 않는다(첫 허브 CA 를 잃는다)',
      edits: [{ file: SH, from: 'if is_label "$l" && [ "$l" != "$LABEL" ]; then mkdir -p "$CAD" && cp "$PEM" "$CAD/$l.pem" || return 1; fi', to: ':' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H3',
      name: 'sh 기록 없는 CA 의 허브를 그 CA 로 통하는 항목으로 찾지 않는다(다른 이름의 첫 허브를 옛 CA 로 보고 뺀다)',
      edits: [{ file: SH, from: '    if tls_with "$u" "$CAD/$1.pem"; then IU=$u; IN=$k; return 0; fi', to: '    :' }],
      expect: [/③-d 옛 판에서 다른 이름/],
    },
    {
      id: 'H4',
      name: 'sh 꺼진 첫 허브(옛 판 mcp-agent-hub 가 https 로 다른 곳)를 모르는 것으로 본다(그 CA · 이름을 잃는다)',
      edits: [{ file: SH, from: '    https://*) if [ "$u" != "$MCP_URL" ]; then probe "$u"; [ "$PROBE" = tls ] || { IU=$u; IN=mcp-agent-hub; }; fi ;;', to: '    https://*) ;;' }],
      expect: [/③-b 꺼진 첫 허브/],
    },
    {
      id: 'H5',
      name: 'sh 같은 MCP 주소의 옛 CA 를 빼지 않는다(CA 를 새로 만든 허브의 옛 CA 가 남는다)',
      edits: [{ file: SH, from: '    \'\' | - | "$MCP_URL") return 0 ;;\n    https://*) probe "$1"; [ "$PROBE" = tls ] ;;', to: '    \'\' | -) return 0 ;;\n    https://*) return 1 ;;' }],
      expect: [/④ 둘 중 하나 CA 바뀜/],
    },
    {
      id: 'H6',
      name: 'sh 주소를 모르는 옛 CA(옛 판 · 같은 허브의 옛 CA)를 남긴다(한 허브 기기가 옛 판과 달라진다)',
      edits: [{ file: SH, from: '    \'\' | - | "$MCP_URL") return 0 ;;\n    https://*) probe', to: '    \'\' | -) return 1 ;;\n    "$MCP_URL") return 0 ;;\n    https://*) probe' }],
      expect: [/①-b 한 허브 기기/],
    },
    {
      id: 'H7',
      name: 'sh 뺀 옛 CA 의 항목 이름을 이어 쓰지 않는다(툴 이름이 바뀐다)',
      edits: [{ file: SH, from: '      if [ -z "$INHERIT" ] && [ -n "$n" ] && [ "$n" != - ]; then INHERIT=$n; fi', to: '      :' }],
      expect: [/④ 둘 중 하나 CA 바뀜/],
    },
    {
      id: 'H8',
      name: 'sh 이 스크립트가 묶지 않은 인증서가 든 묶음도 덮는다(남의 CA 를 잃는다)',
      edits: [{ file: SH, from: '    if [ "$nb" -gt 0 ]; then', to: '    if false; then' }],
      expect: [/⑤ 남의 것/],
    },
    {
      id: 'H9',
      name: 'sh 바꿀 게 없어도 묶음을 다시 쓴다',
      edits: [{ file: SH, from: 'cmp -s "$BTMP" "$PEM" || cp "$BTMP" "$PEM"', to: 'cp "$BTMP" "$PEM"' }],
      expect: [/① 한 허브 기기에서 다시 돌림/, /② 옛 한 파일/],
    },
    {
      id: 'H10',
      name: 'sh 항목 이름을 다른 허브와 가르지 않는다(첫 허브의 mcp-agent-hub 를 덮는다)',
      edits: [{ file: SH, from: 'other_hub() {\n  OTHER=""', to: 'other_hub() {\n  return 1\n  OTHER=""' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H11',
      name: 'sh http 안내의 CA 지문을 안 본다(다른 허브의 옛 http 주소를 이 허브 것으로 고치라 한다 · 그 이름을 덮는다)',
      edits: [{ file: SH, from: '          if [ -z "$c" ] || [ "$c" = "$GOT" ]; then PROBE=hub; else PROBE=other; fi ;;', to: '          PROBE=hub ;;' }],
      expect: [/③ 둘째 허브 추가/, /⑧ 이름/],
    },
    {
      id: 'H12',
      name: 'sh 이 허브의 기록 이름을 안 본다(HUB_SETUP_NAME 으로 고른 이름이 다음에 바뀐다)',
      edits: [{ file: SH, from: '  for c in "$(rec_get "$LABEL" name)" "$INHERIT" mcp-agent-hub', to: '  for c in "$INHERIT" mcp-agent-hub' }],
      expect: [/⑧ 이름/],
    },
    {
      id: 'H13',
      name: 'sh --check 가 묶음에서 빠진 허브 CA 를 못 본다',
      edits: [{ file: SH, from: '      elif [ "$NB_LOST" -gt 0 ]; then', to: '      elif false; then' }],
      expect: [/⑥ --check 허브 둘/],
    },
    {
      id: 'H14',
      name: 'sh --check 가 묶음의 남의 인증서를 못 본다',
      edits: [{ file: SH, from: '      if [ "$NB_FOREIGN" -gt 0 ]; then', to: '      if false; then' }],
      expect: [/⑤ 남의 것/],
    },
    {
      id: 'H15',
      name: 'sh --check 2) 가 묶음의 첫 장 지문만 본다(옛 판 — 둘째 허브는 늘 ⚠️)',
      edits: [{ file: SH, from: '  if [ -f "$PEM" ] && has_ca "$PEM" "$TMP"; then msg "   ✅ 있다(지문 같음)"', to: '  if [ -f "$PEM" ] && [ "$(fp_of "$PEM" | tr -d \'\\r\')" = "$GOT" ]; then msg "   ✅ 있다(지문 같음)"' }],
      expect: [/⑥ --check 허브 둘/],
    },
    {
      id: 'H16',
      name: 'sh 사내 묶음을 같은 파일로 바로 잇는 명령을 알린다(셸이 먼저 비워 사내 CA 를 잃는다)',
      edits: [{ file: SH, from: '  if same_path "$CUR" "$(native "$DIR/mcphub-ca-bundle.pem")"; then', to: '  if false; then' }],
      expect: [/⑤ 남의 것/],
    },
    {
      id: 'H17',
      name: 'sh 허브마다 줄을 안 찍는다',
      edits: [{ file: SH, from: '  [ "$#" -ge 2 ] || return 0', to: '  return 0' }],
      expect: [/③ 둘째 허브 추가/, /⑥ --check 허브 둘/],
    },
    {
      id: 'H18',
      name: 'sh 다른 허브라 덮지 않은 이름을 알리지 않는다',
      edits: [{ file: SH, from: 'printf \'%s\' "$NAME_NOTES"\n', to: '' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H19',
      name: 'sh 다른 허브의 옛 주소 줄(5)이 없다',
      edits: [{ file: SH, from: '      *:other)   # 다른 허브의 옛 주소', to: '      *:otherX)   # 다른 허브의 옛 주소' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H20',
      name: 'sh(파이썬) user-list 가 비었다(항목 이름 · 옛 판 옮기기가 user 항목을 못 본다)',
      edits: [{ file: SH, from: '    if isinstance(v,dict) and isinstance(v.get("url"),str): emit(k,v["url"])', to: '    pass' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H21',
      name: 'sh(node) user-list 가 비었다',
      edits: [{ file: SH, from: 'if(v&&typeof v==="object"&&!Array.isArray(v)&&typeof v.url==="string")emit(k,v.url)}', to: '}' }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'H22',
      name: 'sh 찾아낸 다른 허브의 기록을 안 남긴다',
      edits: [{ file: SH, from: '    [ -n "$l" ] && { rec_put "$l" - "$u" "${n:--}" || return 1; }', to: '    :' }],
      expect: [/③ 둘째 허브 추가/],
    },
    {
      id: 'H23',
      name: 'sh 영어 판의 "다른 허브" 알림이 한국어',
      edits: [{ file: SH, from: '"   ℹ️ $c points to another hub ($OTHER · $cu) — not overwritten"', to: '"   ℹ️ $c 은 다른 허브($OTHER · $cu)를 가리킨다 — 덮지 않는다"' }],
      expect: [/⑦ 영어 판/],
    },
    // ── ps1 ──
    {
      id: 'P1',
      name: 'ps1 묶음 = 이 허브 CA 만',
      edits: [{ file: PS, from: "  foreach ($l in @(HubLabels)) {\n    $b = [IO.File]::ReadAllBytes", to: "  foreach ($l in @($Label)) {\n    $b = [IO.File]::ReadAllBytes" }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'P2',
      name: 'ps1 옛 판의 한 장을 허브별로 옮기지 않는다',
      edits: [{ file: PS, from: "        Copy-Item -LiteralPath $Pem -Destination (Join-Path $CaDir \"$l.pem\") -Force\n", to: '' }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'P3',
      name: 'ps1 기록 없는 CA 의 허브를 그 CA 로 통하는 항목으로 찾지 않는다',
      edits: [{ file: PS, from: "  foreach ($x in $UserList) { if ($x.Url -clike 'https://*' -and (TlsWith $x.Url $ca)) { return [pscustomobject]@{ Url = $x.Url; Name = $x.Name } } }\n", to: '' }],
      tests: T_PS,
      expect: [/ps1 ③-d/],
    },
    {
      id: 'P4',
      name: 'ps1 꺼진 첫 허브를 모르는 것으로 본다',
      edits: [{ file: PS, from: "  if ($u -clike 'https://*' -and $u -cne $McpUrl -and (Probe $u) -ne 'tls') { return [pscustomobject]@{ Url = $u; Name = 'mcp-agent-hub' } }\n", to: '' }],
      tests: T_PS,
      expect: [/ps1 ③-d/],
    },
    {
      id: 'P5',
      name: 'ps1 같은 MCP 주소의 옛 CA 를 빼지 않는다',
      edits: [{ file: PS, from: "  if (-not $u -or $u -ceq '-' -or $u -ceq $McpUrl) { return $true }\n  if ($u -clike 'https://*') { return ((Probe $u) -eq 'tls') }", to: "  if (-not $u -or $u -ceq '-') { return $true }\n  if ($u -clike 'https://*') { return $false }" }],
      tests: T_PS,
      expect: [/ps1 ④ CA 바뀜/],
    },
    {
      id: 'P6',
      name: 'ps1 뺀 옛 CA 의 항목 이름을 이어 쓰지 않는다',
      edits: [{ file: PS, from: "      if (-not $Hubs.Inherit -and $n -and $n -cne '-') { $Hubs.Inherit = $n }\n", to: '' }],
      tests: T_PS,
      expect: [/ps1 ④ CA 바뀜/],
    },
    {
      id: 'P7',
      name: 'ps1 이 스크립트가 묶지 않은 인증서가 든 묶음도 덮는다',
      edits: [{ file: PS, from: '    if ($nb -gt 0) {\n      [Console]::Error.WriteLine', to: '    if ($false) {\n      [Console]::Error.WriteLine' }],
      tests: T_PS,
      expect: [/ps1 ⑤ 남의 것/],
    },
    {
      id: 'P8',
      name: 'ps1 바꿀 게 없어도 묶음을 다시 쓴다',
      edits: [{ file: PS, from: '  if (-not (SameBytes $bb $Pem)) { [IO.File]::WriteAllBytes($Pem, $bb) }', to: '  [IO.File]::WriteAllBytes($Pem, $bb)' }],
      tests: T_PS,
      expect: [/ps1 ① 한 허브 다시/],
    },
    {
      id: 'P9',
      name: 'ps1 항목 이름을 다른 허브와 가르지 않는다',
      edits: [{ file: PS, from: "function OtherHub([string]$u) {\n  if (-not $u", to: "function OtherHub([string]$u) {\n  return ''\n  if (-not $u" }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'P10',
      name: 'ps1 http 안내의 CA 지문을 안 본다',
      edits: [{ file: PS, from: "        $r = if (-not $fm.Success -or -not $fm.Groups[1].Value -or $fm.Groups[1].Value.ToUpperInvariant() -ceq $Got) { 'hub' } else { 'other' }", to: "        $r = 'hub'" }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'P11',
      name: 'ps1 -Check 가 묶음에서 빠진 허브 CA 를 못 본다',
      edits: [{ file: PS, from: '        elseif ($nbLost -gt 0) {', to: '        elseif ($false) {' }],
      tests: T_PS,
      expect: [/ps1 ⑥ -Check 허브 둘/],
    },
    {
      id: 'P12',
      name: 'ps1 -Check 2) 가 묶음의 첫 장 지문만 본다',
      edits: [{ file: PS, from: '    if ((Test-Path -LiteralPath $Pem) -and (HasCa $Pem $tmp)) {', to: '    if ((Test-Path -LiteralPath $Pem) -and ((Fp $Pem) -eq $Got)) {' }],
      tests: T_PS,
      expect: [/ps1 ⑥ -Check 허브 둘/],
    },
    {
      id: 'P13',
      name: 'ps1 사내 묶음을 같은 파일로 바로 잇는 명령을 알린다',
      edits: [{ file: PS, from: '    if (SamePath $cur $bundle) {', to: '    if ($false) {' }],
      tests: T_PS,
      expect: [/ps1 ⑤ 남의 것/],
    },
    {
      id: 'P14',
      name: 'ps1 다른 허브의 옛 주소 줄(5)이 없다',
      edits: [{ file: PS, from: "    if ($pr -eq 'other') { Write-Output", to: "    if ($pr -eq 'otherX') { Write-Output" }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/],
    },
    {
      id: 'P15',
      name: 'ps1 영어 판의 "다른 허브" 알림이 한국어',
      edits: [{ file: PS, from: '"   ℹ️ $c points to another hub ($oh · $cu) — not overwritten"', to: '"   ℹ️ $c 은 다른 허브($oh · $cu)를 가리킨다 — 덮지 않는다"' }],
      tests: T_PS,
      expect: [/ps1 ⑥ -Check 허브 둘/],
    },
    {
      id: 'P16',
      name: 'ps1 허브마다 줄을 안 찍는다',
      edits: [{ file: PS, from: '  if ($ls.Count -lt 2) { return }', to: '  return' }],
      tests: T_PS,
      expect: [/ps1 ③ 둘째 허브/, /ps1 ⑥ -Check 허브 둘/],
    },
  ],
} satisfies MutationBundle;
