# 허브 HTTPS 설정 — 이 머신의 Claude Code 가 HTTPS 허브를 믿고 붙게 한다(Windows PowerShell 5.1+ · docs/DESIGN-hub-auth.md 0-1).
#   받기: curl.exe -fsS http://<허브>:4001/scripts/setup-hub-tls.ps1 -o setup-hub-tls.ps1   (HTTPS 전환 뒤 옛 http 주소로도 받는다)
#   실행: powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1
#   점검: powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -Check   (아무것도 안 쓴다 — 0 끝 · 5 할 일이 남았다)
#   짝짓기: powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -Pair   (화면 없는 머신 · 2a-1 ⑥ — sh 판 --pair 와 같다)
#   에이전트가 짝짓기를 할 때: … -PairStart(요청 → 번호를 찍고 바로 끝) → 사람이 허용한 뒤 … -PairFinish(허용을 기다려 토큰 → 4) ~ 7)) — sh 판
#     --pair-start · --pair-finish 와 같다(같은 파일 ~/.claude/mcphub-pair-pending.json · 11-18 2a-3 10) · "👉 사용자에게 전한다:" 줄 = 사람에게 그대로 옮길 한 줄
#   로그인: … -OAuth(머리 X-Hub-Auth: oauth · 되돌리기 -OAuthOff) · 브라우저 신뢰: -TrustBrowser(함께) · 안내: <허브 https REST 주소>/help/login
#   빼기: … -Forget <이름표|항목 이름>(이 기기에서 허브 하나를 뺀다 · 허브에 닿지 않아도 된다 — sh 판 --forget · 머리 주석 "허브 빼기"와 같다)
# 하는 일 · 종료 코드는 setup-hub-tls.sh 와 같다:
#   1) 허브 CA 인증서(공개 · http://<허브>:4001/tls/ca.pem) → SHA-256 지문을 허브가 알린 값과 대조(다르면 4 · 아무것도 안 씀)
#      ⚠️ HTTP 로 받은 것이라 바꿔치기될 수 있다 → 끝에 찍는 지문을 사용자에게 보여 주고 허브 PC 의 값과 같은지 확인받는다
#   2) %USERPROFILE%\.claude\mcphub-ca.d\<이름표>.pem(허브마다 하나 · 이름표 = CA 지문 앞 8자) → 그 CA 들을 이어 mcphub-ca.pem 을 다시 만든다
#      (한 기기가 허브 여럿에 — D17 · sh 판과 같은 바이트 · 허브 하나면 받은 그 바이트 그대로 · 이 스크립트가 묶지 않은 인증서가 든 파일은 덮지 않는다(5))
#      · 토큰도 허브마다(sh 판 머리 주석 "토큰"과 같다 · 11-28): 그 기기의 첫 허브 = 옛 한 파일 그대로 · 다른 허브가 이미 있는 기기에 처음 두는 허브 =
#        표시 mcphub-ca.d\<이름표>.own-tokens + 제 파일(<이름표>.device-token · .script-token · 도우미 <이름표>.auth-header.ps1)
#   3) settings.json env.NODE_EXTRA_CA_CERTS(원본 백업 · 그 칸만 · BOM 없이 · 이미 다른 파일이면
#      덮지 않는다 — 이 허브 CA 가 든 파일이면 그대로 · 아니면 잇는 명령을 알리고 5 · 데스크톱 항목도 같다 · 11-13 sh 판과 같이)
#   4) MCP 서버(user 범위 · 기본 mcp-agent-hub — 다른 허브가 쓰면 이 허브의 기록 이름 · 없으면 mcp-agent-hub-<이름표> · sh 판과 같다) 주소 https — claude CLI(찾는 차례 = HUB_SETUP_CLAUDE → PATH → ~\.local\bin\claude.exe →
#      ~\.claude\local\claude.exe · .cmd → ~\.claude\remote\ccd-cli\* 가장 새 것 → 데스크톱 앱 자리) · CLI 가 없거나 넣지 못하면 node 로
#      ~/.claude.json 의 그 항목만 직접(sh 판 user-write 와 같은 일 · 11-18 2a-3 09) · 둘 다 안 되면 넣을 줄(5) — 이미 그 주소면 안 건드린다 · 다른 칸(headers ·
#      oauth …)은 claude mcp add-json 으로 옮긴다(B15-b · claude 가 .exe 일 때만 — PowerShell 5.1 은 인자 속 따옴표를 깨고 .cmd 는
#      cmd.exe 가 & 등을 명령으로 읽는다 → 명령 줄을 직접 만들어 넘긴다) · 다시 읽어 칸마다 본다 · 못 옮기면 원래 항목을 남기고 5
#   5) 허브의 옛 주소가 남은 다른 자리(B3) — 주소를 찔러 허브인지 본다(옛 http 주소면 허브가 https_required 로 답한다).
#      데스크톱 앱 설정(claude_desktop_config.json)은 고친다(백업 · 허브 항목만 · 주소 = 이 스크립트를 받은 https 주소 · --allow-http
#      빼기 · 그 항목 env.NODE_EXTRA_CA_CERTS · node 가 있으면 node 로 쓴다 — PowerShell 5.1 ConvertTo-Json 은 < > & ' 를 \u00XX 로
#      바꾸고 들여쓰기를 바꾼다) · 저장소 .mcp.json · local 범위 · user 의 다른 이름은 알려 주기만 · 쓰이는 옛 주소가 남으면 5
#      · 다른 허브의 옛 주소(그 안내의 CA 지문이 다르다 · D17)는 그대로 둔다
#   6) 인증서로 https /health 의 tls:true 확인
#   -Pair 면 더(sh 판 --pair 와 같다): 3-0) 4) 에서 쓸 길(CLI · node 직접)과 ~/.claude.json 쓰기 가능을 먼저 — 없으면 요청 전에 멈춘다(5)
#      3-1) POST /pair → 번호 → 3초마다 GET /pair/<id>(비밀은 머리 파일로) → 허용되면 기기 토큰 한 번 →
#      %USERPROFILE%\.claude\mcphub-device-token · 머리 도우미 mcphub-auth-header.ps1(허브별로 둔 허브 = mcphub-ca.d\<이름표>.device-token ·
#      <이름표>.auth-header.ps1)  4) user 항목에 headersHelper =
#      "<powershell.exe>" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "<도우미>"(claude 가 .exe 일 때 add-json)  7) claude mcp list 의 Connected
#   -OAuth · -OAuthOff · -TrustBrowser · -Check 의 더 본 줄 = sh 판 --oauth · --oauth-off · --trust-browser · --check 와 같다
#      (-Check 도 허브가 둘 이상이면 허브마다 한 줄 · 묶음이 허브별 파일과 어긋나면 ⚠️ — sh 판과 같다)
#      (-OAuth · -OAuthOff 는 데스크톱 앱(mcp-remote)의 허브 항목 args 끝의 --header X-Hub-Auth:oauth 도 넣고 뺀다 — K6 · sh 판 desk-auth)
#      (신뢰 저장소 = certutil -user -addstore Root · 보기 = .NET 저장소(현재 사용자 Root) 읽기만)
# 종료: 0 끝 · 1 사용법(-Forget 의 그런 허브 없음 · 같은 이름 둘 포함) · 3 허브에 못 닿음 · 4 지문 다름 · 5 설정을 다 쓰지 못함(덮지 않은 다른 인증서 파일 포함) · 쓰이는 옛 주소가 남음
#       (-Check 면 할 일이 남음) · 6 https 확인 실패 · 7 짝짓기 거절(요청을 허브가 안 받음(4xx) · 번호 틀림 · 대시보드 거절 · 다른 주소 ·
#       이미 받아 감) · 8 짝짓기 시간 초과(10분 · 허브 재기동)
# 환경(선택): HUB · HUB_MCP_PORT · HUB_SETUP_NAME(없으면 위 4) 차례) · HUB_SETUP_CLAUDE(경로 · none = CLI 없이 — node 로 직접 쓰기) · HUB_EXPECT_FP · HUB_SETUP_HOME(시험용 — 기본 USERPROFILE)
#             · HUB_SETUP_NODE(node 경로 · none = PowerShell 내장으로만 쓴다 · ~/.claude.json 직접 쓰기도 안 한다) · HUB_PAIR_NAME(짝짓기 이름 · 기본 COMPUTERNAME) · HUB_PAIR_WAIT_S(기본 600)
#             · HUB_TRUST_CMD · HUB_TRUST_CHECK_CMD(시험용 — 신뢰 저장소에 넣기 · 보기 대신 부를 명령 · 인자 = 인증서 파일)
#             · HUB_SCRIPT_LANG(글 언어 ko · en — sh 판과 같은 이름 · 대소문자 무시)
# 글 언어(다국어 3단계 · sh 판과 같다): 사람이 읽는 줄은 한국어 · 영어 둘 — 허브가 내줄 때 고른다(받는 주소의 ?lang=ko|en › 허브 언어) ·
#   HUB_SCRIPT_LANG 이 이긴다 · 허브에서 안 받은 사본은 영어 · 종료 코드 · 표시 · 지문 · 칸 이름 · 명령 줄은 같다 ·
#   사람에게 옮길 줄의 머리 = "👉 사용자에게 전한다:"(영어 "👉 Tell the user:").
# 위치 인자를 받지 않는다(-Forget 의 값이 맨 글자로 들어오지 않게 — 옛 판처럼 이름 없는 인자는 거절)
[CmdletBinding(PositionalBinding = $false)]
param([switch]$Check, [switch]$Pair, [switch]$PairStart, [switch]$PairFinish, [switch]$OAuth, [switch]$OAuthOff, [switch]$TrustBrowser, [string]$Forget)
# ⛔ 잘림 방지(#1117 ⑦): param 뒤 본문 전체를 Main 으로 감싸 맨 끝 줄에서만 부른다 — 받다가 끊긴 파일은 Main 이 닫히지 않거나
#    불리지 않아 아무것도 실행하지 않는다(test/agent-scripts.test.ts ⑤). 본문은 들여쓰지 않았다 · $script: 를 쓰지 않는다(스코프가 한 칸 안쪽).
function Main {
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # 한글 출력이 셸 · 툴에서 깨지지 않게
# 사람이 읽는 글의 언어(머리 주석 "글 언어") — 허브가 내줄 때 아래 자리를 ko · en 으로 바꾼다 · 안 바뀐 사본은 영어
$MsgLang = '__HUB_LANG__'
if ($env:HUB_SCRIPT_LANG -eq 'ko') { $MsgLang = 'ko' } elseif ($env:HUB_SCRIPT_LANG -eq 'en') { $MsgLang = 'en' }
if ($MsgLang -cne 'ko') { $MsgLang = 'en' }
# Tx '<한국어>' '<영어>' = 고른 글(Write-Output · [Console]::Error.WriteLine · 값에 그대로)
function Tx([string]$ko, [string]$en) { if ($MsgLang -ceq 'ko') { $ko } else { $en } }
$Hub = if ($env:HUB) { $env:HUB } else { '__HUB_REST_BASE__' }
$ExpectFp = if ($env:HUB_EXPECT_FP) { $env:HUB_EXPECT_FP } else { '__HUB_TLS_FP__' }
$Name = if ($env:HUB_SETUP_NAME) { $env:HUB_SETUP_NAME } else { 'mcp-agent-hub' }
$McpPort = if ($env:HUB_MCP_PORT) { $env:HUB_MCP_PORT } else { '4000' }
$UserHome = if ($env:HUB_SETUP_HOME) { $env:HUB_SETUP_HOME } else { $env:USERPROFILE }

# -Forget <이름표|항목 이름> — 이 기기에서 허브 하나 빼기(허브에 닿지 않는다 · 허브 주소가 없어도 된다) · 빈 값이면 아래 사용법(-Forget '')
$FMode = $PSCmdlet.MyInvocation.BoundParameters.ContainsKey('Forget')   # $PSCmdlet = 이 스크립트의 것(Main 은 보통 함수라 제 것이 없다)
if ($Hub -notmatch '^https://') { if (-not $FMode) { [Console]::Error.WriteLine((Tx "HUB 는 허브의 https REST 주소여야 한다 — 지금: $Hub" "HUB must be the hub's https REST address — now: $Hub")); exit 1 } }
$modes = @($Pair, $PairStart, $PairFinish, $OAuth, $OAuthOff | Where-Object { $_ }).Count
if ($modes -gt 1 -or ($Check -and ($modes + [int][bool]$TrustBrowser) -gt 0)) {
  [Console]::Error.WriteLine((Tx '사용법: setup-hub-tls.ps1 [-Check | -Pair | -PairStart | -PairFinish | -OAuth | -OAuthOff] [-TrustBrowser] — -Pair · -PairStart · -PairFinish · -OAuth · -OAuthOff 는 하나만 · -Check 는 혼자' 'Usage: setup-hub-tls.ps1 [-Check | -Pair | -PairStart | -PairFinish | -OAuth | -OAuthOff] [-TrustBrowser] — only one of -Pair · -PairStart · -PairFinish · -OAuth · -OAuthOff · -Check goes alone')); exit 1
}
if ($FMode -and (-not $Forget -or $modes -gt 0 -or $Check -or $TrustBrowser)) {
  [Console]::Error.WriteLine((Tx '사용법: setup-hub-tls.ps1 -Forget <이름표|항목 이름> — -Forget 는 뺄 허브 하나와 혼자' 'Usage: setup-hub-tls.ps1 -Forget <label|entry name> — -Forget takes one hub to remove and goes alone')); exit 1
}
if ($PairStart -or $PairFinish) { $Pair = $true }   # 두 단계 짝짓기도 짝짓기(3-0 · 4) 의 도우미 갈래)
$u = [Uri]$Hub
$HostName = $u.Host
$HttpBase = 'http://' + $u.Authority
$McpUrl = "https://${HostName}:$McpPort/mcp"
$Dir = Join-Path $UserHome '.claude'
$Pem = Join-Path $Dir 'mcphub-ca.pem'
$CaDir = Join-Path $Dir 'mcphub-ca.d'   # 허브마다 CA 하나(<이름표>.pem) · 기록(<이름표>.hub) — 아래 "여러 허브"
$PemFwd = $Pem -replace '\\', '/'
$Settings = Join-Path $Dir 'settings.json'
$Cj = Join-Path $UserHome '.claude.json'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Incomplete = $false

function Fp([string]$path) {
  $b64 = (Get-Content -LiteralPath $path | Where-Object { $_ -notmatch '-----' }) -join ''
  $der = [Convert]::FromBase64String($b64)
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash($der)
  ($h | ForEach-Object { $_.ToString('X2') }) -join ':'
}
# 인증서 파일에 허브 CA(PEM 한 장)가 들었나 — 여러 장을 이은 파일도(본문 base64 를 공백 없이 대조 · sh 판 has_ca 와 같은 뜻)
function HasCa([string]$file, [string]$caPem) {
  try {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
    # every certificate of $caPem, each on its own (the bundle of several hubs too) — like the sh has_ca; the first one
    # alone gave a false "already there" when only the first hub's CA was in $file
    $want = @(PemBodies $caPem)
    if ($want.Count -eq 0) { return $false }
    $have = [IO.File]::ReadAllText($file) -replace '\s', ''
    foreach ($b in $want) { if (-not $have.Contains($b)) { return $false } }
    return $true
  } catch { return $false }
}
# A by-hand add-json line without header values (an old fixed token, for one) in the output — like the sh hand_json:
# a JSON with headers or oauth goes to a file in ~/.claude and the line names that file
function HandJson([string]$json) {
  if ($json -match '"headers"|"oauth"') {
    $f = Join-Path $Dir ("hubtls-add-json-$Name-" + (Get-Date -Format 'yyyyMMddHHmmss') + '.json')
    try {
      [IO.File]::WriteAllText($f, $json + "`n", (New-Object Text.UTF8Encoding($false)))
      [Console]::Error.WriteLine((Tx "      claude mcp add-json -s user $Name '<$(Show $f) 의 JSON>'   (머리 값이 들어 있어 여기 찍지 않는다 · 넣은 뒤 그 파일을 지운다)" "      claude mcp add-json -s user $Name '<the JSON in $(Show $f)>'   (it holds header values, so it is not printed here · delete that file once added)"))
    } catch {
      [Console]::Error.WriteLine((Tx "      claude mcp add-json -s user $Name '<그 항목 JSON — 주소만 $McpUrl 로>'   (머리 값이 들어 있어 여기 찍지 않는다)" "      claude mcp add-json -s user $Name '<the entry JSON with only the address changed to $McpUrl>'   (it holds header values, so it is not printed here)"))
    }
  } else { [Console]::Error.WriteLine("      claude mcp add-json -s user $Name '$json'") }
}
# 같은 파일 자리인가 — 역슬래시 · 대소문자 무시
function SamePath([string]$a, [string]$b) { $a.Replace('\', '/').ToLowerInvariant() -eq $b.Replace('\', '/').ToLowerInvariant() }
# JSON text -> object. ConvertFrom-Json of Windows PowerShell 5.1 refuses an object whose keys differ only by case. That is valid JSON, and
#   ~/.claude.json has it under `projects` once a folder was opened as D:/x and as d:/x. JavaScriptSerializer tells case apart, so it reads
#   the text then; only the objects with such keys become case-sensitive dictionaries — use Prop · Entries · IsObj on parsed JSON, not PSObject.
function FromJson([string]$text) {
  try { return (ConvertFrom-Json -InputObject $text) } catch { $why = $_ }
  try {
    Add-Type -AssemblyName System.Web.Extensions
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $v = $ser.DeserializeObject($text)
  } catch { throw $why }
  CaseJson $v $ser
}
# Parsed value -> what ConvertFrom-Json would give · parts without such keys go through ConvertFrom-Json itself (fast, same types)
function CaseJson($v, $ser) {
  if (-not ($v -is [Collections.IDictionary] -or $v -is [array])) { return $v }
  try { return ,(ConvertFrom-Json -InputObject $ser.Serialize($v)) } catch {}
  if ($v -is [array]) {
    $a = New-Object object[] $v.Count
    for ($i = 0; $i -lt $a.Count; $i++) { $a[$i] = CaseJson $v[$i] $ser }
    return ,$a
  }
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  $twins = @($v.Keys | Where-Object { $_ -eq '' -or -not $seen.Add($_) }).Count -gt 0
  $o = if ($twins) { New-Object Collections.Specialized.OrderedDictionary ([StringComparer]::Ordinal) } else { New-Object psobject }
  foreach ($k in @($v.Keys)) {
    $x = CaseJson $v[$k] $ser
    if ($twins) { $o.Add($k, $x) } else { Add-Member -InputObject $o -MemberType NoteProperty -Name $k -Value $x }
  }
  $o
}
function LoadJson([string]$path) { FromJson ([IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)) }
function Show([string]$p) { $p.Replace('\', '/') }
function IsObj($o) { $o -is [Management.Automation.PSCustomObject] -or $o -is [Collections.IDictionary] }
function Prop($o, [string]$n) {
  if ($o -is [Collections.IDictionary]) { $o[$n] }
  elseif ($o -is [Management.Automation.PSCustomObject] -and $o.PSObject.Properties[$n]) { $o.PSObject.Properties[$n].Value } else { $null }
}
function Entries($o) {
  if ($o -is [Collections.IDictionary]) { foreach ($k in @($o.Keys)) { [pscustomobject]@{ Name = $k; Value = $o[$k] } } }
  elseif ($o -is [Management.Automation.PSCustomObject]) { $o.PSObject.Properties }
}
# (배열은 파이프라인으로 풀어 낸다 — 부르는 쪽이 @( ) 로 받는다)
function ArgsOf($v) { $a = Prop $v 'args'; if ($a -is [array]) { $a } }
# 항목(url · args)에서 MCP 포트를 가리키는 주소
function UrlsOf($v) {
  $vals = @()
  $url = Prop $v 'url'
  if ($url -is [string]) { $vals += $url }
  $vals += @(@(ArgsOf $v) | Where-Object { $_ -is [string] })
  foreach ($s in $vals) {
    foreach ($m in [regex]::Matches($s, 'https?://[^\s"'']+')) {
      $au = ($m.Value -split '://', 2)[1].Split('/')[0]
      $i = $au.LastIndexOf(':')
      $p = if ($i -ge 0 -and -not $au.EndsWith(']')) { $au.Substring($i + 1) } else { '' }
      if ($p -eq $McpPort) { $m.Value }
    }
  }
}
# 주소를 찔러 본다 → hub(옛 http 주소 — 허브의 평문 갈래가 https_required 로 답한다) · other(그 안내의 CA 지문이 이 허브와 다르다 =
#   다른 허브의 옛 주소 · D17 — 지문을 안 알리는 옛 허브는 hub) · tls(받은 CA 로 https 가 통한다 = 이 허브) · no
$Probed = @{}
function Probe([string]$url) {
  if ($Probed.ContainsKey($url)) { return $Probed[$url] }
  $r = 'no'
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($url -like 'http://*') {
      $o = (& curl.exe -s -m 3 $url 2>$null) | Out-String
      if ($o.Contains('"https_required"')) {
        $fm = [regex]::Match($o, '"fingerprint_sha256":"([0-9A-Fa-f:]*)"')
        $r = if (-not $fm.Success -or -not $fm.Groups[1].Value -or $fm.Groups[1].Value.ToUpperInvariant() -ceq $Got) { 'hub' } else { 'other' }
      }
    } elseif ($url -like 'https://*') {
      # TLS 만 보면 된다 — 경로 없이(/mcp 를 세션 없이 GET 하면 라이브 로그에 "GET stream rejected" 가 남는다)
      $origin = 'https://' + ([Uri]$url).Authority + '/'
      $c = & curl.exe -s -m 3 --cacert $tmp -o NUL -w '%{http_code}' $origin 2>$null
      if ($c -and [string]$c -ne '000') { $r = 'tls' }
    }
  } catch {} finally { $ErrorActionPreference = $prev }
  $Probed[$url] = $r
  $r
}
# ── 여러 허브(D17 · sh 판 "여러 허브"와 같은 일 · 같은 바이트 — 허브마다 CA 하나 = mcphub-ca.d\<이름표>.pem · 기록 = <이름표>.hub 한 줄
#   (REST 주소 TAB MCP 주소 TAB 항목 이름 · 모르면 -) → 묶음 mcphub-ca.pem = 이름표 차례로 이은 것 · 이름표 = CA 지문 앞 8자) ──
#   함께 쓰는 값은 $Hubs(해시 — 안쪽 함수가 바꿔도 Main 의 것이 바뀐다 · $script: 를 쓰지 않는다)
$Hubs = @{ Others = (New-Object 'System.Collections.Generic.List[object]'); Stale = (New-Object 'System.Collections.Generic.List[string]'); NewRec = (New-Object 'System.Collections.Generic.List[object]'); Inherit = ''; RotFrom = '' }
function LabelOf([string]$fp) { $h = ($fp -replace ':', '').ToLowerInvariant(); if ($h.Length -gt 8) { $h.Substring(0, 8) } else { $h } }
function IsLabel([string]$l) { $l -cmatch '^[0-9a-f]{8}$' }
# 인증서 파일 → 장마다 본문(base64 · 공백 없이)
function PemBodies([string]$path) {
  try { $t = [IO.File]::ReadAllText($path) } catch { return }
  foreach ($m in [regex]::Matches($t, '-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----')) { $m.Groups[1].Value -replace '\s', '' }
}
function HubLabels {
  if (-not (Test-Path -LiteralPath $CaDir -PathType Container)) { return }
  $n = [string[]]@(Get-ChildItem -LiteralPath $CaDir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -cmatch '^[0-9a-f]{8}\.pem$' } | ForEach-Object { $_.Name.Substring(0, 8) })
  [Array]::Sort($n, [StringComparer]::Ordinal)
  $n
}
function RecGet([string]$l, [int]$i) {
  $f = Join-Path $CaDir "$l.hub"
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { return '' }
  $p = (([IO.File]::ReadAllText($f) -split "`n")[0].TrimEnd("`r")).Split("`t")
  if ($p.Count -gt $i) { $p[$i] } else { '' }
}
function RecPut([string]$l, [string]$rest, [string]$url, [string]$name) {
  $f = Join-Path $CaDir "$l.hub"
  $want = "$rest`t$url`t$name`n"
  if ((Test-Path -LiteralPath $f -PathType Leaf) -and ([IO.File]::ReadAllText($f) -ceq $want)) { return }
  [IO.File]::WriteAllText($f, $want, $Utf8NoBom)
}
function SameBytes([byte[]]$a, [string]$file) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
  [Convert]::ToBase64String($a) -ceq [Convert]::ToBase64String([IO.File]::ReadAllBytes($file))
}
# 묶음 바이트 — 허브별 CA 를 이름표 차례로(앞 파일 끝에 줄바꿈이 없으면 사이에 하나 · sh 판 build_bundle)
function BundleBytes {
  $ms = New-Object IO.MemoryStream
  $prev = $null
  foreach ($l in @(HubLabels)) {
    $b = [IO.File]::ReadAllBytes((Join-Path $CaDir "$l.pem"))
    if ($null -ne $prev -and $prev.Length -gt 0 -and $prev[$prev.Length - 1] -ne 10) { $ms.WriteByte(10) }
    $ms.Write($b, 0, $b.Length)
    $prev = $b
  }
  , $ms.ToArray()
}
function KnownBodies { foreach ($l in @(HubLabels)) { PemBodies (Join-Path $CaDir "$l.pem") } }
# $want 의 장 중 $have 에 없는 것 수(본문은 대소문자를 가린다)
function CountMissing($want, $have) {
  $set = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  foreach ($x in @($have)) { if ($x) { [void]$set.Add($x) } }
  @(@($want) | Where-Object { $_ -and -not $set.Contains($_) }).Count
}
# 주소에 CA 파일로 TLS 가 통하나(경로 없이 — Probe 와 같은 까닭)
function TlsWith([string]$url, [string]$ca) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $origin = 'https://' + ([Uri]$url).Authority + '/'
    $c = & curl.exe -s -m 3 --cacert $ca -o NUL -w '%{http_code}' $origin 2>$null
    return [bool]($c -and [string]$c -ne '000')
  } catch { return $false } finally { $ErrorActionPreference = $prev }
}
function UserUrl([string]$n) { foreach ($x in $UserList) { if ($x.Name -ceq $n) { return $x.Url } }; '' }
# 기록이 없는 이름표(옛 판에서 옮긴 것) → 그 허브의 MCP 주소 · 이름(sh 판 infer — 그 CA 로 통하는 user 항목 · 없으면 mcp-agent-hub 가 https 로
#   이 허브가 아닌 곳 · 아니면 $null = 이 허브의 옛 CA 로 보고 뺀다)
function Infer([string]$l) {
  $ca = Join-Path $CaDir "$l.pem"
  foreach ($x in $UserList) { if ($x.Url -clike 'https://*' -and (TlsWith $x.Url $ca)) { return [pscustomobject]@{ Url = $x.Url; Name = $x.Name } } }
  $u = UserUrl 'mcp-agent-hub'
  if ($u -clike 'https://*' -and $u -cne $McpUrl -and (Probe $u) -ne 'tls') { return [pscustomobject]@{ Url = $u; Name = 'mcp-agent-hub' } }
  $null
}
# 다른 이름표의 MCP 주소 → 이 허브의 옛 CA 인가(주소를 모른다 · 이 허브의 MCP 주소 · 그 주소가 지금 이 허브 CA 로 닿는다)
function HubIsOld([string]$u) {
  if (-not $u -or $u -ceq '-' -or $u -ceq $McpUrl) { return $true }
  if ($u -clike 'https://*') { return ((Probe $u) -eq 'tls') }
  $true
}
function HubsScan {
  $Hubs.Others.Clear(); $Hubs.Stale.Clear(); $Hubs.NewRec.Clear(); $Hubs.Inherit = ''
  foreach ($l in @(HubLabels)) {
    if ($l -ceq $Label) { continue }
    $u = RecGet $l 1
    $n = RecGet $l 2
    if (-not $u -or $u -ceq '-') {
      $f = Infer $l
      $u = if ($f) { $f.Url } else { '' }
      $n = if ($f) { $f.Name } else { '' }
      if (-not (HubIsOld $u)) { $Hubs.NewRec.Add([pscustomobject]@{ Label = $l; Url = $u; Name = $n }) }
    }
    if (HubIsOld $u) {
      $Hubs.Stale.Add($l)
      if (-not $Hubs.Inherit -and $n -and $n -cne '-') { $Hubs.Inherit = $n }
    } else {
      $Hubs.Others.Add([pscustomobject]@{ Label = $l; Url = $u; Name = $(if ($n) { $n } else { '-' }) })
    }
  }
}
# 2) 를 쓴다(sh 판 hubs_store) — 이 스크립트가 묶지 않은 인증서가 든 묶음이면 알리고 여기서 5(덮지 않는다)
function HubsStore {
  if (Test-Path -LiteralPath $Pem -PathType Leaf) {
    $bodies = @(PemBodies $Pem)
    $nb = if (@(HubLabels).Count -gt 0) { CountMissing $bodies @(KnownBodies) } elseif ($bodies.Count -ge 2) { $bodies.Count } else { 0 }   # 옛 판은 한 장만 썼다
    if ($nb -gt 0) {
      [Console]::Error.WriteLine((Tx "🔴 $Pem 에 이 스크립트가 묶지 않은 인증서가 있다($($nb)장) — 덮지 않는다(그 CA 를 잃지 않게). 그 인증서를 다른 파일로 옮기고 $Pem 을 지운 뒤 다시: setup-hub-tls.ps1(다른 CA 와 허브 CA 를 함께 쓰는 법은 그때 3) 이 알린다)" "🔴 $Pem has certificates this script did not bundle ($nb) — not overwritten (so that CA is not lost). Move those certificates to another file, delete $Pem, then again: setup-hub-tls.ps1 (step 3) then says how to use another CA together with the hub CAs)"))
      exit 5
    }
    # 옛 판(허브별 자리 없음)이 둔 한 장 → 그 허브의 파일로(이 허브면 아래에서 받은 바이트로 둔다)
    if (@(HubLabels).Count -eq 0 -and $bodies.Count -eq 1) {
      $l = LabelOf (Fp $Pem)
      if ((IsLabel $l) -and $l -cne $Label) {
        New-Item -ItemType Directory -Force -Path $CaDir | Out-Null
        Copy-Item -LiteralPath $Pem -Destination (Join-Path $CaDir "$l.pem") -Force
      }
    }
  }
  New-Item -ItemType Directory -Force -Path $CaDir | Out-Null
  $mine = Join-Path $CaDir "$Label.pem"
  if (-not (SameBytes ([IO.File]::ReadAllBytes($tmp)) $mine)) { Copy-Item -LiteralPath $tmp -Destination $mine -Force }
  $wasNew = -not (Test-Path -LiteralPath (Join-Path $CaDir "$Label.hub") -PathType Leaf)   # 이 기기에 처음 두는 허브(토큰 — 머리 주석)
  $n = RecGet $Label 2
  if (-not $n) { $n = '-' }
  RecPut $Label $Hub $McpUrl $n   # 이름은 4) 앞에서 정해 다시 적는다
  HubsScan
  # ⚠️ 목록은 그대로 돈다 — PowerShell 5.1 은 빈 List[object] 를 @( ) 로 감싸면 "Argument types do not match" 로 던진다(11-27 실측)
  foreach ($x in $Hubs.NewRec) { RecPut $x.Label '-' $x.Url $(if ($x.Name) { $x.Name } else { '-' }) }
  # 토큰(sh 판 hubs_store 와 같다) — CA 를 새로 만든 허브는 옛 이름표의 표시 · 토큰 · 도우미를 새 이름표로(도우미 안의 토큰 자리도 · 인코딩 그대로) ·
  #   다른 허브가 이미 있는 기기에 처음 두는 허브는 표시를 붙인다(옛 한 파일 = 그 기기의 첫 허브 것)
  foreach ($l in $Hubs.Stale) {
    foreach ($x in @('own-tokens', 'device-token', 'script-token', 'auth-header.sh', 'auth-header.ps1')) {
      $from = Join-Path $CaDir "$l.$x"
      $to = Join-Path $CaDir "$Label.$x"
      if (-not (Test-Path -LiteralPath $from -PathType Leaf) -or (Test-Path -LiteralPath $to)) { continue }
      if ($x -like 'auth-header.*') {
        $hb = [IO.File]::ReadAllBytes($from)
        $bom = $hb.Length -ge 3 -and $hb[0] -eq 0xEF -and $hb[1] -eq 0xBB -and $hb[2] -eq 0xBF
        $ht = [IO.File]::ReadAllText($from).Replace("$l.device-token", "$Label.device-token")
        [IO.File]::WriteAllText($to, $ht, (New-Object System.Text.UTF8Encoding($bom)))
        $Hubs.RotFrom = $l
      } else { Move-Item -LiteralPath $from -Destination $to }
    }
    foreach ($x in @('own-tokens', 'device-token', 'script-token', 'auth-header.sh', 'auth-header.ps1')) { Remove-Item -LiteralPath (Join-Path $CaDir "$l.$x") -Force -ErrorAction SilentlyContinue }
  }
  if ($wasNew -and $Hubs.Stale.Count -eq 0 -and $Hubs.Others.Count -gt 0) { [IO.File]::WriteAllText((Join-Path $CaDir "$Label.own-tokens"), '') }
  foreach ($l in $Hubs.Stale) { Remove-Item -LiteralPath (Join-Path $CaDir "$l.pem"), (Join-Path $CaDir "$l.hub") -Force -ErrorAction SilentlyContinue }
  # 묶음 — 바꿀 게 없으면 안 쓴다(있던 파일에 쓰면 권한 그대로 · 옛 판 Copy-Item 과 같이)
  $bb = BundleBytes
  if (-not (SameBytes $bb $Pem)) { [IO.File]::WriteAllBytes($Pem, $bb) }
  if ($Hubs.Stale.Count -gt 0) { Write-Output (Tx "   ℹ️ 이 허브의 옛 CA 를 뺐다 — $($Hubs.Stale -join ' ')(같은 MCP 주소인데 CA 가 바뀌었다)" "   ℹ️ Removed this hub's old CA — $($Hubs.Stale -join ' ') (same MCP address, but the CA changed)") }
  if ($Hubs.Stale.Count -gt 0 -and (Test-Path -LiteralPath (Join-Path $CaDir "$Label.own-tokens") -PathType Leaf)) { Write-Output (Tx "   ℹ️ 옛 CA 의 허브별 토큰 · 도우미를 새 이름표로 옮겼다 — $($Hubs.Stale -join ' ') → $Label" "   ℹ️ Moved the old CA's per-hub tokens · helper to the new label — $($Hubs.Stale -join ' ') → $Label") }
}
# 허브가 둘 이상이면 허브마다 한 줄(sh 판 hubs_lines)
function HubsLines {
  $ls = @(HubLabels)
  if ($ls.Count -lt 2) { return }
  Write-Output (Tx "   ℹ️ 허브 $($ls.Count)곳의 CA 를 한 파일로 묶는다 — 허브별 = $(Show $CaDir)" "   ℹ️ Bundling the CAs of $($ls.Count) hubs into one file — per hub = $(Show $CaDir)")
  foreach ($l in $ls) {
    if ($l -ceq $Label) { Write-Output "      $l · $McpUrl · $(Tx '(이 허브)' '(this hub)')"; continue }
    if ($Hubs.Stale -ccontains $l) { Write-Output "      $l · $(RecGet $l 1) · $(Tx '(이 허브의 옛 CA — 다시 설정하면 뺀다)' "(this hub's old CA — removed on the next setup)")"; continue }
    $u = '-'
    $n = '-'
    foreach ($o in $Hubs.Others) { if ($o.Label -ceq $l) { $u = $o.Url; $n = $o.Name } }
    Write-Output "      $l · $u · $n"
  }
}
# 주소가 다른 허브의 것인가(4) 의 이름 · sh 판 other_hub) → 그 허브(이름표 · 또는 지문이 다른 허브) · 아니면 ''
function OtherHub([string]$u) {
  if (-not $u -or $u -ceq '-' -or $u -ceq $McpUrl) { return '' }
  if ($u -clike 'http://*') { if ((Probe $u) -eq 'other') { return (Tx '지문이 다른 허브' 'a hub with another fingerprint') }; return '' }
  if (-not ($u -clike 'https://*') -or (Probe $u) -eq 'tls') { return '' }
  foreach ($o in $Hubs.Others) { if ($o.Url -ceq $u -or (TlsWith $u (Join-Path $CaDir "$($o.Label).pem"))) { return $o.Label } }
  ''
}
# 데스크톱 설정 고치기 — node 판(모양을 지킨다 · setup-hub-tls.sh 의 fix-desktop 과 같은 일)
$FixJs = @'
const fs=require("fs");const [f,mcp,pem,...hubs]=process.argv.slice(2);
const d=JSON.parse(fs.readFileSync(f,"utf8").replace(/^﻿/,""));const done=[],kept=[];
const same=(x)=>typeof x==="string"&&x.replace(/\\/g,"/").toLowerCase()===pem.replace(/\\/g,"/").toLowerCase();
const servers=d&&typeof d.mcpServers==="object"&&d.mcpServers&&!Array.isArray(d.mcpServers)?d.mcpServers:{};
for(const [k,v] of Object.entries(servers)){if(!v||typeof v!=="object"||Array.isArray(v))continue;
  let url=typeof v.url==="string"?v.url:null;let args=Array.isArray(v.args)?v.args:[];
  const strs=[...(url?[url]:[]),...args.filter((x)=>typeof x==="string")];
  if(!hubs.some((h)=>strs.some((s)=>s.includes(h))))continue;
  const cur=v.env&&typeof v.env==="object"&&!Array.isArray(v.env)?v.env.NODE_EXTRA_CA_CERTS:undefined;if(cur&&!same(cur)){kept.push(k);continue}
  for(const h of hubs)if(h.startsWith("http://")){if(url)url=url.split(h).join(mcp);args=args.map((x)=>typeof x==="string"?x.split(h).join(mcp):x)}
  if(url)v.url=url;if(Array.isArray(v.args))v.args=args.filter((x)=>x!=="--allow-http");
  const env=v.env&&typeof v.env==="object"&&!Array.isArray(v.env)?v.env:{};env.NODE_EXTRA_CA_CERTS=pem;v.env=env;done.push(k)}
if(done.length){let real=f;try{real=fs.realpathSync(f)}catch(e){}const t=real+".tmp-hubtls";fs.writeFileSync(t,JSON.stringify(d,null,2)+"\n");try{fs.chmodSync(t,fs.statSync(real).mode&0o777)}catch(e){}fs.renameSync(t,real)}
console.log([...done,...kept.map((k)=>"!"+k)].join(" "));
'@
function FixDesktop([string]$f, [string[]]$hubs) {
  $node = $env:HUB_SETUP_NODE
  if (-not $node) { $c = Get-Command node -ErrorAction SilentlyContinue; if ($c) { $node = $c.Source } }
  if ($node -and $node -ne 'none') {
    $js = Join-Path ([IO.Path]::GetTempPath()) ('hubtls-' + [guid]::NewGuid().ToString('N') + '.js')
    [IO.File]::WriteAllText($js, $FixJs, $Utf8NoBom)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $out = & $node $js $f $McpUrl $PemFwd @hubs 2>$null
      if ($LASTEXITCODE -ne 0) { throw (Tx "node 종료 $LASTEXITCODE" "node exit $LASTEXITCODE") }
      return (($out | Out-String).Trim())
    } finally {
      $ErrorActionPreference = $prev
      Remove-Item -LiteralPath $js -Force -ErrorAction SilentlyContinue
    }
  }
  # node 가 없다 — PowerShell 내장으로(뜻은 같고 모양만 바뀐다)
  $d = LoadJson $f
  $done = @()
  $kept = @()
  foreach ($e in @(Entries (Prop $d 'mcpServers'))) {
    $v = $e.Value
    if (-not ($v -is [Management.Automation.PSCustomObject])) { continue }
    $url = Prop $v 'url'
    $argv = @(ArgsOf $v)
    $strs = @()
    if ($url -is [string]) { $strs += $url }
    $strs += @($argv | Where-Object { $_ -is [string] })
    $hit = $false
    foreach ($h in $hubs) { foreach ($s in $strs) { if ($s.Contains($h)) { $hit = $true } } }
    if (-not $hit) { continue }
    # 다른 인증서 파일이면 그 항목은 건드리지 않는다(덮으면 그 CA 를 잃는다 · sh 판 fix-desktop 과 같은 뜻)
    $cur = Prop (Prop $v 'env') 'NODE_EXTRA_CA_CERTS'
    if ($cur -and -not ($cur -is [string] -and (SamePath $cur $PemFwd))) { $kept += $e.Name; continue }
    foreach ($h in $hubs) {
      if ($h -like 'http://*') {
        if ($url -is [string]) { $url = $url.Replace($h, $McpUrl) }
        $argv = @($argv | ForEach-Object { if ($_ -is [string]) { $_.Replace($h, $McpUrl) } else { $_ } })
      }
    }
    if ($url -is [string]) { $v.url = $url }
    if ((Prop $v 'args') -is [array]) { $v.args = @($argv | Where-Object { $_ -ne '--allow-http' }) }
    $envObj = Prop $v 'env'
    if (-not ($envObj -is [Management.Automation.PSCustomObject])) {
      $envObj = New-Object psobject
      $v | Add-Member -NotePropertyName env -NotePropertyValue $envObj -Force
    }
    $envObj | Add-Member -NotePropertyName NODE_EXTRA_CA_CERTS -NotePropertyValue $PemFwd -Force
    $done += $e.Name
  }
  if ($done.Count -gt 0) {
    $t = "$f.tmp-hubtls"
    [IO.File]::WriteAllText($t, ($d | ConvertTo-Json -Depth 50) + "`n", $Utf8NoBom)
    Move-Item -LiteralPath $t -Destination $f -Force
  }
  @($done) + @($kept | ForEach-Object { '!' + $_ }) -join ' '
}
# 인자 하나 → Windows 명령 줄 글자(CommandLineToArgvW · C 런타임 규칙) — 따옴표 앞 역슬래시는 두 배 + \" · 끝 역슬래시도 두 배
function ArgvQuote([string]$a) {
  if ($a -and $a -notmatch '[\s"]') { return $a }
  $sb = New-Object Text.StringBuilder
  [void]$sb.Append('"')
  $bs = 0
  foreach ($ch in $a.ToCharArray()) {
    if ($ch -eq '\') { $bs++; continue }
    if ($ch -eq '"') { [void]$sb.Append('\' * ($bs * 2 + 1)) } else { [void]$sb.Append('\' * $bs) }
    [void]$sb.Append($ch)
    $bs = 0
  }
  [void]$sb.Append('\' * ($bs * 2))
  [void]$sb.Append('"')
  $sb.ToString()
}
# .exe 를 명령 줄을 직접 만들어 부른다(PowerShell 의 인자 넘기기를 거치지 않는다) → 종료 코드
function RunExe([string]$exe, [string[]]$argv) {
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = (@($argv | ForEach-Object { ArgvQuote $_ }) -join ' ')
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $p = [Diagnostics.Process]::Start($psi)
  $o = $p.StandardOutput.ReadToEndAsync()
  $e = $p.StandardError.ReadToEndAsync()
  $p.WaitForExit()
  [void]$o.Result
  [void]$e.Result
  $p.ExitCode
}
# 값 → 키를 정렬한 JSON(칸 비교용)
function Canon($v) {
  if (IsObj $v) {
    $names = [string[]]@(Entries $v | ForEach-Object { $_.Name })
    [Array]::Sort($names, [StringComparer]::Ordinal)
    $parts = foreach ($k in $names) { (ConvertTo-Json -InputObject $k -Compress) + ':' + (Canon (Prop $v $k)) }
    return '{' + (@($parts) -join ',') + '}'
  }
  if ($v -is [array]) { $parts = foreach ($x in $v) { Canon $x }; return '[' + (@($parts) -join ',') + ']' }
  ConvertTo-Json -InputObject $v -Compress
}
# 데스크톱 앱 항목(mcp-remote)의 로그인 머리(K6 · -OAuth · -OAuthOff) — node 판(sh 판 desk-auth 와 같은 일 · 같은 바이트) ·
#   없으면 PowerShell 내장(뜻은 같고 모양만) · 허브 주소가 args 에 든 항목만 · 바꾼 항목 이름(없으면 =) · 바꿀 게 없으면 파일을 안 쓴다
$DeskAuthJs = @'
const fs=require("fs");const [f,mode,...hubs]=process.argv.slice(2);
const d=JSON.parse(fs.readFileSync(f,"utf8").replace(/^\uFEFF/,""));const done=[];
const servers=d&&typeof d.mcpServers==="object"&&d.mcpServers&&!Array.isArray(d.mcpServers)?d.mcpServers:{};
const hdr=(x,y)=>x==="--header"&&typeof y==="string"&&y.split(":")[0].trim().toLowerCase()==="x-hub-auth";
for(const [k,v] of Object.entries(servers)){if(!v||typeof v!=="object"||Array.isArray(v)||!Array.isArray(v.args))continue;
  const args=v.args;if(!hubs.some((h)=>args.some((x)=>typeof x==="string"&&x.includes(h))))continue;
  const out=[];for(let i=0;i<args.length;i++){if(hdr(args[i],args[i+1])){i++;continue}if(typeof args[i]==="string"&&args[i].toLowerCase().startsWith("--header=x-hub-auth"))continue;out.push(args[i])}
  if(mode==="oauth")out.push("--header","X-Hub-Auth:oauth");
  if(JSON.stringify(out)!==JSON.stringify(args)){v.args=out;done.push(k)}}
if(done.length){let real=f;try{real=fs.realpathSync(f)}catch(e){}const t=real+".tmp-hubtls";fs.writeFileSync(t,JSON.stringify(d,null,2)+"\n");try{fs.chmodSync(t,fs.statSync(real).mode&0o777)}catch(e){}fs.renameSync(t,real)}
console.log(done.length?done.join(" "):"=");
'@
function DeskAuth([string]$f, [string]$mode, [string[]]$hubs) {
  $node = $env:HUB_SETUP_NODE
  if (-not $node) { $c = Get-Command node -ErrorAction SilentlyContinue; if ($c) { $node = $c.Source } }
  if ($node -and $node -ne 'none') {
    $js = Join-Path ([IO.Path]::GetTempPath()) ('hubtls-' + [guid]::NewGuid().ToString('N') + '.js')
    [IO.File]::WriteAllText($js, $DeskAuthJs, $Utf8NoBom)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $out = & $node $js $f $mode @hubs 2>$null
      if ($LASTEXITCODE -ne 0) { throw (Tx "node 종료 $LASTEXITCODE" "node exit $LASTEXITCODE") }
      return (($out | Out-String).Trim())
    } finally {
      $ErrorActionPreference = $prev
      Remove-Item -LiteralPath $js -Force -ErrorAction SilentlyContinue
    }
  }
  # node 가 없다 — PowerShell 내장으로
  $d = LoadJson $f
  $done = @()
  foreach ($e in @(Entries (Prop $d 'mcpServers'))) {
    $v = $e.Value
    if (-not ($v -is [Management.Automation.PSCustomObject])) { continue }
    if (-not ((Prop $v 'args') -is [array])) { continue }
    $argv = @(ArgsOf $v)
    $hit = $false
    foreach ($h in $hubs) { foreach ($x in $argv) { if ($x -is [string] -and $x.Contains($h)) { $hit = $true } } }
    if (-not $hit) { continue }
    $keep = New-Object System.Collections.Generic.List[object]
    for ($i = 0; $i -lt $argv.Count; $i++) {
      $x = $argv[$i]
      $y = if ($i + 1 -lt $argv.Count) { $argv[$i + 1] } else { $null }
      if ($x -is [string] -and $x -ceq '--header' -and $y -is [string] -and $y.Split(':')[0].Trim().ToLowerInvariant() -eq 'x-hub-auth') { $i++; continue }
      if ($x -is [string] -and $x.ToLowerInvariant().StartsWith('--header=x-hub-auth')) { continue }
      $keep.Add($x)
    }
    if ($mode -eq 'oauth') { $keep.Add('--header'); $keep.Add('X-Hub-Auth:oauth') }
    $new = $keep.ToArray()
    if ((Canon $new) -cne (Canon $argv)) { $v.args = $new; $done += $e.Name }
  }
  if ($done.Count -gt 0) {
    $t = "$f.tmp-hubtls"
    [IO.File]::WriteAllText($t, ($d | ConvertTo-Json -Depth 50) + "`n", $Utf8NoBom)
    Move-Item -LiteralPath $t -Destination $f -Force
    return ($done -join ' ')
  }
  '='
}
# claude CLI 없이 ~/.claude.json 의 그 항목만(setup-hub-tls.sh 의 user-write 와 같은 일 · 같은 바이트 · 11-18 2a-3 09) — 넣을 JSON 은 파일로
#   받는다(PowerShell 5.1 은 인자 속 따옴표를 깬다) · ok · 아니면 fail: 까닭(원래 파일 그대로)
$UserWriteJs = @'
const fs=require("fs"),path=require("path");const [cj,name,wantFile,bak]=process.argv.slice(2);
try{let real=cj;try{real=fs.realpathSync(cj)}catch(e){}
  const ex=fs.existsSync(real);const txt=ex?fs.readFileSync(real,"utf8").replace(/^\uFEFF/,""):"";
  const parse=()=>txt.trim()?JSON.parse(txt):{};const d=parse(),o=parse();const mode=ex?fs.statSync(real).mode&0o777:0o600;
  const isObj=(x)=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  if(!isObj(d))throw new Error("not-object");
  if(d.mcpServers===undefined||d.mcpServers===null)d.mcpServers={};
  if(!isObj(d.mcpServers))throw new Error("mcpServers-not-object");
  const w=JSON.parse(fs.readFileSync(wantFile,"utf8").replace(/^\uFEFF/,""));
  if(bak!=="-"&&Object.prototype.hasOwnProperty.call(d.mcpServers,name))fs.writeFileSync(bak,JSON.stringify(d.mcpServers[name])+"\n",{mode:0o600});
  d.mcpServers[name]=w;
  const c=(x)=>Array.isArray(x)?"["+x.map(c).join(",")+"]":x&&typeof x==="object"?"{"+Object.keys(x).sort().map((k)=>JSON.stringify(k)+":"+c(x[k])).join(",")+"}":JSON.stringify(x);
  const rest=(x)=>{const y=Object.assign({},x);const s=Object.assign({},isObj(y.mcpServers)?y.mcpServers:{});delete s[name];y.mcpServers=s;return c(y)};
  const t=path.join(path.dirname(real),path.basename(real)+".tmp-hubtls-"+process.pid);
  const fd=fs.openSync(t,"wx",0o600);let open=true;
  try{fs.writeSync(fd,JSON.stringify(d,null,2)+"\n");fs.closeSync(fd);open=false;
    const n=JSON.parse(fs.readFileSync(t,"utf8"));
    if(rest(n)!==rest(o)||c(n.mcpServers[name])!==c(w))throw new Error("verify");
    fs.chmodSync(t,mode);fs.renameSync(t,real)}
  catch(e){if(open){try{fs.closeSync(fd)}catch(x){}}try{fs.unlinkSync(t)}catch(x){}throw e}
  console.log("ok")}
catch(e){console.log("fail: "+String((e&&e.message)||e).split("\n")[0].slice(0,120))}
'@
# → 'ok'(바꿔 넣고 다시 읽어 칸마다 같다) · 아니면 까닭 한 줄 — $bak = 원래 항목을 남길 자리(빈 값 = 이미 남김)
function DirectUser([string]$json, [string]$bak) {
  $js = Join-Path ([IO.Path]::GetTempPath()) ('hubtls-' + [guid]::NewGuid().ToString('N') + '.js')
  $wf = Join-Path ([IO.Path]::GetTempPath()) ('hubtls-' + [guid]::NewGuid().ToString('N') + '.json')
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    [IO.File]::WriteAllText($js, $UserWriteJs, $Utf8NoBom)
    [IO.File]::WriteAllText($wf, $json, $Utf8NoBom)
    $b = if ($bak) { $bak } else { '-' }
    $r = ((& $NodeExe $js $Cj $Name $wf $b 2>$null) | Out-String).Trim()
    if ($r -ne 'ok') { if ($r) { return $r } else { return (Tx 'node 응답 없음' 'no node response') } }
    $lost = @(UserDiff $json)
    if ($lost.Count -gt 0) { return (Tx "다시 읽으니 다른 칸: $($lost -join ' ')" "fields differ on rereading: $($lost -join ' ')") }
    'ok'
  } finally {
    $ErrorActionPreference = $prev
    Remove-Item -LiteralPath $js, $wf -Force -ErrorAction SilentlyContinue
  }
}
# ~/.claude.json 을 바꿔 넣을 수 있나 — 파일(있으면 · 읽기 전용 아님)과 그 폴더(임시 파일 → 바꿔 넣기)에 쓸 수 있어야(CLI 도 같은 파일을 쓴다)
function CjWritable {
  try {
    if (Test-Path -LiteralPath $Cj) { $it = Get-Item -LiteralPath $Cj -Force; if ($it.PSIsContainer -or $it.IsReadOnly) { return $false } }
    $probe = Join-Path (Split-Path -Parent $Cj) ('.claude.json.hubtls-probe-' + [guid]::NewGuid().ToString('N'))
    [IO.File]::WriteAllText($probe, '')
    Remove-Item -LiteralPath $probe -Force
    $true
  } catch { $false }
}
# 넣은 갈래마다 끝 줄(CLI · 직접 같은 줄)
function Ok4([string]$keyList) {
  if ($AuthMode -eq 'helper') { Write-Output (Tx "   ✅ 머리 도우미(headersHelper)를 넣었다 — 칸: $keyList" "   ✅ Added the header helper (headersHelper) — fields: $keyList") }
  elseif ($AuthMode -eq 'oauth') { Write-Output (Tx "   ✅ 로그인 머리(X-Hub-Auth: oauth)를 넣었다 — 칸: $keyList" "   ✅ Added the sign-in header (X-Hub-Auth: oauth) — fields: $keyList") }
  elseif ($AuthMode -eq 'oauth-off') { $shownKeys = if ($keyList) { $keyList } else { Tx '없음' 'none' }; Write-Output (Tx "   ✅ 로그인 머리(X-Hub-Auth)를 뺐다 — 칸: $shownKeys" "   ✅ Removed the sign-in header (X-Hub-Auth) — fields: $shownKeys") }
  else { Write-Output (Tx "   ✅ 다른 칸 그대로 옮김 — $keyList" "   ✅ Other fields carried over as is — $keyList") }
}
# 넣은 JSON 과 지금 user 항목의 값이 다른 칸 이름들(setup-hub-tls.sh 의 user-diff)
function UserDiff([string]$json) {
  $want = $json | ConvertFrom-Json
  $now = $null
  try { $now = Prop (Prop (LoadJson $Cj) 'mcpServers') $Name } catch {}
  foreach ($p in $want.PSObject.Properties) {
    $cur = if ($now -is [Management.Automation.PSCustomObject]) { $now.PSObject.Properties[$p.Name] } else { $null }
    if (-not $cur -or (Canon $cur.Value) -cne (Canon $p.Value)) { $p.Name }
  }
}
# 갈래(helper · oauth · oauth-off)에 맞춘 headers — 뺄 머리를 빼고(대소문자 안 가림) oauth 면 X-Hub-Auth: oauth (sh 판 user-entry 의 want)
function WantHeaders($ue, [string]$mode) {
  $drop = if ($mode -eq 'helper' -or $mode -eq 'oauth') { @('authorization', 'x-hub-auth') } elseif ($mode -eq 'oauth-off') { @('x-hub-auth') } else { @() }
  $hk = [ordered]@{}
  $hv = Prop $ue 'headers'
  foreach ($p in @(Entries $hv)) { if (-not ($drop -contains $p.Name.ToLowerInvariant())) { $hk[$p.Name] = $p.Value } }
  if ($mode -eq 'oauth') { $hk['X-Hub-Auth'] = 'oauth' }
  $hk
}
# 지금 headers(객체가 아니면 빈 것) ↔ 바랄 headers — 키 순서 무관
function HeadersSame($ue, [string]$mode) {
  $cur = Prop $ue 'headers'
  if (-not (IsObj $cur)) { $cur = New-Object psobject }
  (Canon $cur) -ceq (Canon ([pscustomobject](WantHeaders $ue $mode)))
}
# 브라우저 CA 신뢰(현재 사용자 Root · 로컬 컴퓨터 Root) — yes · no · unknown · 읽기만
function TrustState([string]$pem) {
  if ($env:HUB_TRUST_CHECK_CMD) { & $env:HUB_TRUST_CHECK_CMD $pem *> $null; if ($LASTEXITCODE -eq 0) { return 'yes' } else { return 'no' } }
  try {
    $thumb = (New-Object Security.Cryptography.X509Certificates.X509Certificate2($pem)).Thumbprint
    foreach ($loc in @('CurrentUser', 'LocalMachine')) {
      $st = New-Object Security.Cryptography.X509Certificates.X509Store('Root', $loc)
      $st.Open('ReadOnly')
      $hit = @($st.Certificates | Where-Object { $_.Thumbprint -eq $thumb }).Count -gt 0
      $st.Close()
      if ($hit) { return 'yes' }
    }
    'no'
  } catch { 'unknown' }
}
# 주소만 다시 넣는다(옮길 다른 칸이 없을 때 · add-json 이 안 됐을 때) → 됐나(PlainTry = 알리지 않고)
function PlainTry {
  & $Claude mcp remove -s user $Name *> $null
  & $Claude mcp add -s user --transport http $Name $McpUrl *> $null
  $LASTEXITCODE -eq 0
}
function PlainUser {
  if (-not (PlainTry)) { [Console]::Error.WriteLine((Tx "   ⚠️ claude mcp add 실패 — 손으로: claude mcp add -s user --transport http $Name $McpUrl" "   ⚠️ claude mcp add failed — by hand: claude mcp add -s user --transport http $Name $McpUrl")); return $false }
  $true
}

# 허브 빼기의 JSON 일(sh 판 user-remove · drop-env 의 node 판과 같은 일 · 같은 바이트) — node 로만(PowerShell 5.1 ConvertTo-Json 은 모양을 바꾼다)
$ForgetJs = @'
const fs=require("fs"),path=require("path");const [cmd,...a]=process.argv.slice(2);
const load=(p)=>JSON.parse(fs.readFileSync(p,"utf8").replace(/^\uFEFF/,""));
if(cmd==="user-remove"){
  const [cj,name,url]=a;
  try{let real=cj;try{real=fs.realpathSync(cj)}catch(e){}
    if(!fs.existsSync(real)){console.log("none")}
    else{const txt=fs.readFileSync(real,"utf8").replace(/^\uFEFF/,"");const parse=()=>txt.trim()?JSON.parse(txt):{};const d=parse(),o=parse();
      const isObj=(x)=>x!==null&&typeof x==="object"&&!Array.isArray(x);
      const s=isObj(d)&&isObj(d.mcpServers)?d.mcpServers:null;const v=s&&Object.prototype.hasOwnProperty.call(s,name)?s[name]:null;
      if(!isObj(v))console.log("none");
      else if(v.url!==url)console.log("other:"+(typeof v.url==="string"?v.url:"-"));
      else{const mode=fs.statSync(real).mode&0o777;delete s[name];
        const c=(x)=>Array.isArray(x)?"["+x.map(c).join(",")+"]":x&&typeof x==="object"?"{"+Object.keys(x).sort().map((k)=>JSON.stringify(k)+":"+c(x[k])).join(",")+"}":JSON.stringify(x);
        const rest=(x)=>{const y=Object.assign({},x);const m=Object.assign({},isObj(y.mcpServers)?y.mcpServers:{});delete m[name];y.mcpServers=m;return c(y)};
        const t=path.join(path.dirname(real),path.basename(real)+".tmp-hubtls-"+process.pid);
        const fd=fs.openSync(t,"wx",0o600);let open=true;
        try{fs.writeSync(fd,JSON.stringify(d,null,2)+"\n");fs.closeSync(fd);open=false;
          const n=JSON.parse(fs.readFileSync(t,"utf8"));
          if(rest(n)!==rest(o)||(isObj(n.mcpServers)&&Object.prototype.hasOwnProperty.call(n.mcpServers,name)))throw new Error("verify");
          fs.chmodSync(t,mode);fs.renameSync(t,real)}
        catch(e){if(open){try{fs.closeSync(fd)}catch(x){}}try{fs.unlinkSync(t)}catch(x){}throw e}
        console.log("ok")}}}
  catch(e){console.log("fail: "+String((e&&e.message)||e).split("\n")[0].slice(0,120))}
}
else if(cmd==="drop-env"){
  try{if(!fs.existsSync(a[0]))console.log("none");
    else{const d=load(a[0]);const e=d&&typeof d==="object"&&d.env&&typeof d.env==="object"&&!Array.isArray(d.env)?d.env:null;
      if(!e||!Object.prototype.hasOwnProperty.call(e,"NODE_EXTRA_CA_CERTS"))console.log("none");
      else{delete e.NODE_EXTRA_CA_CERTS;fs.writeFileSync(a[0],JSON.stringify(d,null,2)+"\n");console.log("ok")}}}
  catch(e){console.log("fail: "+String((e&&e.message)||e).split("\n")[0].slice(0,120))}
}
'@
function ForgetDo([string]$node, [string[]]$argv) {
  $js = Join-Path ([IO.Path]::GetTempPath()) ('hubtls-' + [guid]::NewGuid().ToString('N') + '.js')
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    [IO.File]::WriteAllText($js, $ForgetJs, $Utf8NoBom)
    $r = ((& $node $js @argv 2>$null) | Out-String).Trim()
    if ($r) { $r } else { 'fail: ' + (Tx 'node 응답 없음' 'no node response') }
  } finally {
    $ErrorActionPreference = $prev
    Remove-Item -LiteralPath $js -Force -ErrorAction SilentlyContinue
  }
}
# ── 허브 빼기(-Forget · sh 판 --forget 과 같다 — 머리 주석 "허브 빼기") — 허브에 닿지 않는다 · 지울 수 있는지 먼저 보고 안 되면 아무것도 안 지운다 ──
if ($FMode) {
  function HubList { foreach ($l in @(HubLabels)) { [Console]::Error.WriteLine("      $l · $(RecGet $l 1) · $(RecGet $l 2)") } }
  Write-Output (Tx "허브 빼기 — $Forget" "Remove a hub — $Forget")
  $node = $env:HUB_SETUP_NODE
  if (-not $node) { $c = Get-Command node -ErrorAction SilentlyContinue; if ($c) { $node = $c.Source } }
  if (-not $node -or $node -eq 'none') { [Console]::Error.WriteLine((Tx '🔴 빼기는 node 가 있어야 한다(~/.claude.json 의 그 항목만 지운다)' '🔴 Removing needs node (only that entry in ~/.claude.json is removed)')); exit 1 }
  $fl = ''
  if ((IsLabel $Forget) -and (Test-Path -LiteralPath (Join-Path $CaDir "$Forget.pem") -PathType Leaf)) { $fl = $Forget }
  else {
    $hits = @(@(HubLabels) | Where-Object { (RecGet $_ 2) -ceq $Forget })
    if ($hits.Count -gt 1) {
      [Console]::Error.WriteLine((Tx "🔴 그 이름의 허브가 둘 이상이다 — $($hits -join ' ') → 이름표로: setup-hub-tls.ps1 -Forget <이름표>" "🔴 More than one hub has that name — $($hits -join ' ') → by label: setup-hub-tls.ps1 -Forget <label>"))
      HubList
      exit 1
    }
    if ($hits.Count -eq 1) { $fl = $hits[0] }
  }
  if (-not $fl) {
    [Console]::Error.WriteLine((Tx "🔴 이 기기에 그런 허브가 없다($Forget) — 이름표(CA 지문 앞 8자) · 항목 이름으로 고른다. 있는 허브:" "🔴 No such hub on this device ($Forget) — choose by label (first 8 of the CA fingerprint) · entry name. Hubs here:"))
    if (@(HubLabels).Count -gt 0) { HubList }
    elseif (Test-Path -LiteralPath $Pem -PathType Leaf) { [Console]::Error.WriteLine((Tx '      (허브별 자리가 아직 없다 — 그 허브에서 받은 설정 스크립트를 한 번 돌리면 허브별로 옮긴다)' '      (no per-hub files yet — running the setup script from that hub once moves them to per-hub files)')) }
    else { [Console]::Error.WriteLine((Tx '      (없음)' '      (none)')) }
    exit 1
  }
  $fu = RecGet $fl 1
  $fn = RecGet $fl 2
  $fown = Test-Path -LiteralPath (Join-Path $CaDir "$fl.own-tokens") -PathType Leaf
  $leftL = @(@(HubLabels) | Where-Object { $_ -cne $fl })
  # 묶음에 이 스크립트가 묶지 않은 인증서가 있으면 멈춘다(다시 묶으면 그 CA 를 잃는다 — 2) 와 같은 규칙)
  if ((Test-Path -LiteralPath $Pem -PathType Leaf) -and (CountMissing @(PemBodies $Pem) @(KnownBodies)) -gt 0) {
    [Console]::Error.WriteLine((Tx "🔴 $Pem 에 이 스크립트가 묶지 않은 인증서가 있다 — 아무것도 안 지웠다(다시 묶으면 그 CA 를 잃는다). 그 인증서를 다른 파일로 옮긴 뒤 다시" "🔴 $Pem has certificates this script did not bundle — nothing was removed (bundling again would lose that CA). Move them to another file, then again"))
    exit 5
  }
  $shownU = if ($fu) { $fu } else { '-' }
  $shownN = if ($fn) { $fn } else { '-' }
  Write-Output "   $fl · $shownU · $shownN"
  # 1) user 항목 — 그 기록의 이름이 그 기록의 MCP 주소를 가리킬 때만(남이 바꾼 항목 · 다른 허브는 그대로)
  if (-not $fn -or $fn -ceq '-') { Write-Output (Tx '   ℹ️ 기록에 항목 이름이 없다 — user 항목은 건드리지 않는다' '   ℹ️ The record has no entry name — user entries are not touched') }
  else {
    $r = if ($fu -and $fu -cne '-') { ForgetDo $node @('user-remove', $Cj, $fn, $fu) } else { 'none' }
    if ($r -ceq 'ok') { Write-Output (Tx "   ✅ user 항목 $fn 을 지웠다($fu) — ~/.claude.json 의 그 항목만 · 다시 읽어 대조" "   ✅ Removed the user entry $fn ($fu) — only that entry in ~/.claude.json · reread and checked") }
    elseif ($r -ceq 'none') { Write-Output (Tx "   ℹ️ user 항목 $fn 이 없다 — 그대로" "   ℹ️ No user entry $fn — nothing to do") }
    elseif ($r.StartsWith('other:')) { $ou = $r.Substring(6); Write-Output (Tx "   ℹ️ user 항목 $fn 은 다른 곳($ou)을 가리킨다 — 그대로 둔다(이 허브 기록의 주소가 아니다)" "   ℹ️ The user entry $fn points elsewhere ($ou) — left as is (not this hub's recorded address)") }
    else {
      $why = $r -replace '^fail: ', ''
      [Console]::Error.WriteLine((Tx "🔴 user 항목 $fn 을 못 지웠다($why) — 아무것도 안 지웠다 · 권한을 고친 뒤 다시(또는 손으로 claude mcp remove -s user $fn 뒤 다시)" "🔴 Could not remove the user entry $fn ($why) — nothing was removed · fix the permissions and again (or by hand claude mcp remove -s user $fn, then again)"))
      exit 5
    }
  }
  # 2) 그 허브의 파일(CA · 기록 · 토큰 · 도우미) — 옛 한 파일은 그 허브가 쓰던 것이고(허브별 표시 없음) 남은 허브가 모두 허브별일 때만
  $fca = @(PemBodies (Join-Path $CaDir "$fl.pem")) -join ''
  foreach ($x in @('pem', 'hub', 'own-tokens', 'device-token', 'script-token', 'auth-header.sh', 'auth-header.ps1')) { Remove-Item -LiteralPath (Join-Path $CaDir "$fl.$x") -Force -ErrorAction SilentlyContinue }
  Write-Output (Tx "   ✅ $(Show $CaDir)/$fl.* 를 지웠다(CA · 기록 · 토큰 · 도우미)" "   ✅ Removed $(Show $CaDir)/$fl.* (CA · record · tokens · helper)")
  if (-not $fown) {
    $lmine = @($leftL | Where-Object { -not (Test-Path -LiteralPath (Join-Path $CaDir "$_.own-tokens") -PathType Leaf) }).Count -eq 0
    $lfiles = @(@('hub-script-token', 'mcphub-device-token', 'mcphub-auth-header.sh', 'mcphub-auth-header.ps1') | Where-Object { Test-Path -LiteralPath (Join-Path $Dir $_) })
    if ($lfiles.Count -gt 0 -and $lmine) {
      foreach ($x in $lfiles) { Remove-Item -LiteralPath (Join-Path $Dir $x) -Force -ErrorAction SilentlyContinue }
      Write-Output (Tx "   ✅ 이 허브가 쓰던 옛 한 파일(토큰 · 도우미)도 지웠다 — $($lfiles -join ' ')" "   ✅ Also removed the old single files this hub used (tokens · helper) — $($lfiles -join ' ')")
    } elseif ($lfiles.Count -gt 0) { Write-Output (Tx '   ℹ️ 옛 한 파일(토큰 · 도우미)은 남긴다 — 남은 허브도 쓸 수 있다(허브별로 두지 않은 허브가 있다)' '   ℹ️ The old single files (tokens · helper) are kept — a remaining hub may use them (a hub without per-hub files remains)') }
  }
  # 3) 묶음 — 남은 허브로 다시(허브 하나면 그 CA 의 받은 바이트) · 마지막 허브면 묶음 · 자리 · settings 의 env 도(묶음을 가리킬 때만)
  if ($leftL.Count -gt 0) {
    try { $bb = BundleBytes; if (-not (SameBytes $bb $Pem)) { [IO.File]::WriteAllBytes($Pem, $bb) } }
    catch { [Console]::Error.WriteLine((Tx "🔴 $Pem 을 다시 묶지 못했다 — setup-hub-tls.ps1(남은 허브)로 다시 묶는다" "🔴 Could not rebuild $Pem — rebuild it with setup-hub-tls.ps1 (a remaining hub)")); exit 5 }
    Write-Output (Tx "   ✅ 묶음 $PemFwd = 남은 허브 $($leftL.Count)곳의 CA" "   ✅ Bundle $PemFwd = the CAs of the $($leftL.Count) remaining hubs")
  } else {
    Remove-Item -LiteralPath $Pem -Force -ErrorAction SilentlyContinue
    if ((Test-Path -LiteralPath $CaDir -PathType Container) -and @(Get-ChildItem -LiteralPath $CaDir -Force).Count -eq 0) { Remove-Item -LiteralPath $CaDir -Force -ErrorAction SilentlyContinue }
    Write-Output (Tx "   ✅ 마지막 허브 — 묶음 $PemFwd · $(Show $CaDir) 도 지웠다" "   ✅ Last hub — also removed the bundle $PemFwd · $(Show $CaDir)")
    $cur = ''
    try { if (Test-Path -LiteralPath $Settings) { $cur = [string](Prop (Prop (LoadJson $Settings) 'env') 'NODE_EXTRA_CA_CERTS') } } catch {}
    if ($cur -and (SamePath $cur $PemFwd)) {
      Copy-Item -LiteralPath $Settings -Destination ("$Settings.bak-hubtls-" + (Get-Date -Format 'yyyyMMddHHmmss'))
      $r = ForgetDo $node @('drop-env', $Settings)
      if ($r -ceq 'ok') { Write-Output (Tx '   ✅ settings.json env.NODE_EXTRA_CA_CERTS 를 뺐다(백업 있음)' '   ✅ Removed env.NODE_EXTRA_CA_CERTS from settings.json (backup kept)') }
      else { $why = $r -replace '^fail: ', ''; [Console]::Error.WriteLine((Tx "   ⚠️ settings.json 의 env.NODE_EXTRA_CA_CERTS 를 못 뺐다($why) — 손으로 뺀다(그 파일은 이제 없다)" "   ⚠️ Could not remove env.NODE_EXTRA_CA_CERTS from settings.json ($why) — remove it by hand (that file no longer exists)")); exit 5 }
    } elseif ($cur -and $fca -and (Test-Path -LiteralPath $cur -PathType Leaf) -and ([IO.File]::ReadAllText($cur) -replace '\s', '').Contains($fca)) {
      Write-Output (Tx "   ℹ️ settings 의 NODE_EXTRA_CA_CERTS($cur)는 다른 파일이라 그대로 — 그 안의 이 허브 CA 는 손으로 뺀다" "   ℹ️ NODE_EXTRA_CA_CERTS in settings ($cur) is another file, so it is left as is — remove this hub's CA from it by hand")
    }
  }
  $who = if ($fn -and $fn -cne '-') { $fn } else { $fl }
  Write-Output (Tx "👉 사용자에게 전한다: 이 기기에서 허브 $who($fl · $shownU)를 뺐습니다 — 열려 있는 Claude Code 를 다시 시작해 주세요(그 세션은 뺀 항목을 그대로 쥐고 있다) · 이 기기의 짝짓기 기기 토큰 · 스크립트 토큰은 그 허브 대시보드의 접속 기기에서 회수" "👉 Tell the user: Removed the hub $who ($fl · $shownU) from this device — please restart any open Claude Code (those sessions still hold the removed entry) · revoke this device's paired device token · script token in that hub dashboard's Devices")
  exit 0
}

$tmp = [IO.Path]::GetTempFileName()
try {
  Write-Output (Tx "1) 허브 CA 인증서 받기 — $HttpBase/tls/ca.pem" "1) Get the hub CA certificate — $HttpBase/tls/ca.pem")
  # Continue: under Stop, Windows PowerShell 5.1 turns curl's stderr line into a terminating error (exit 1, not 3)
  $ErrorActionPreference = 'Continue'
  & curl.exe -fsS -m 15 "$HttpBase/tls/ca.pem" -o $tmp 2>$null
  $rc = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($rc -ne 0) { [Console]::Error.WriteLine((Tx "허브에 못 닿았다($HttpBase) — 허브 주소 · 허브가 떠 있는지 확인한다" "Could not reach the hub ($HttpBase) — check the hub address · whether the hub is up")); exit 3 }
  if (-not ((Get-Content -LiteralPath $tmp -TotalCount 1) -match '-----BEGIN CERTIFICATE-----')) { [Console]::Error.WriteLine((Tx '받은 것이 인증서가 아니다' 'What was received is not a certificate')); exit 3 }
  $Got = Fp $tmp
  Write-Output (Tx "   지문(SHA-256): $Got" "   Fingerprint (SHA-256): $Got")
  # 자리표시 글자를 비교식에 쓰면 내려줄 때 그 글자까지 실제 지문으로 바뀐다(B15 · 10-21) → 모양으로 본다(sh 판과 같다)
  if ($ExpectFp -and $ExpectFp -notlike '__HUB_*__' -and $ExpectFp -ne $Got) {
    [Console]::Error.WriteLine((Tx "🔴 지문이 허브가 알린 값과 다르다 — 멈춘다(받은 $Got · 허브가 알린 $ExpectFp). 사용자에게 알리고 허브 PC 의 값을 확인받는다" "🔴 The fingerprint differs from the value the hub announced — stopping (received $Got · announced by the hub $ExpectFp). Tell the user and have them check the value on the hub PC"))
    exit 4
  }
  $Label = LabelOf $Got   # 이 허브의 이름표(위 "여러 허브")
  # user 범위 항목(이름 · 주소 — 포트 무관 · sh 판 user-list) — 2) · 4) 의 이름이 쓴다
  $UserList = New-Object 'System.Collections.Generic.List[object]'
  try {
    if (Test-Path -LiteralPath $Cj) {
      foreach ($e in @(Entries (Prop (LoadJson $Cj) 'mcpServers'))) { $uv = Prop $e.Value 'url'; if ($uv -is [string]) { $UserList.Add([pscustomobject]@{ Name = $e.Name; Url = $uv }) } }
    }
  } catch {}
  if ($Check) { Write-Output (Tx '   (-Check — 점검만 한다 · 아무것도 안 쓴다)' '   (-Check — check only · writes nothing)') }

  Write-Output (Tx "2) 인증서 두기 — $Pem" "2) Put the certificate in place — $Pem")
  if ($Check) {
    # 묶음에 이 허브 CA 가 들었나(허브가 여럿이면 첫 장이 다른 허브일 수 있다 — 장마다 본다)
    if ((Test-Path -LiteralPath $Pem) -and (HasCa $Pem $tmp)) { Write-Output (Tx '   ✅ 있다(지문 같음)' '   ✅ Present (same fingerprint)') }
    else { Write-Output (Tx '   ⚠️ 없거나 이 허브 CA 가 아니다' "   ⚠️ Missing or not this hub's CA"); $Incomplete = $true }
    if (@(HubLabels).Count -gt 0) {
      HubsScan
      HubsLines
      if (Test-Path -LiteralPath $Pem -PathType Leaf) {
        $nbForeign = CountMissing @(PemBodies $Pem) @(KnownBodies)
        $nbLost = CountMissing @(KnownBodies) @(PemBodies $Pem)
        if ($nbForeign -gt 0) { Write-Output (Tx "   ⚠️ 묶음에 이 스크립트가 묶지 않은 인증서 $($nbForeign)장 — 설정은 그 파일을 덮지 않는다(그 인증서를 다른 파일로 옮긴 뒤 setup-hub-tls.ps1)" "   ⚠️ The bundle has $nbForeign certificates this script did not bundle — setup does not overwrite that file (move them to another file, then setup-hub-tls.ps1)"); $Incomplete = $true }
        elseif ($nbLost -gt 0) { Write-Output (Tx "   ⚠️ 묶음이 허브별 파일과 어긋난다(묶음에 없는 허브 CA $($nbLost)장) — setup-hub-tls.ps1 이 다시 묶는다" "   ⚠️ The bundle does not match the per-hub files ($nbLost hub CAs missing from the bundle) — setup-hub-tls.ps1 bundles them again"); $Incomplete = $true }
      }
    }
    $ts = TrustState $tmp
    if ($ts -eq 'yes') { Write-Output (Tx '   ℹ️ 브라우저 CA 신뢰(운영체제 저장소): 있다' '   ℹ️ Browser CA trust (operating system store): present') }
    elseif ($ts -eq 'no') { Write-Output (Tx '   ℹ️ 브라우저 CA 신뢰(운영체제 저장소): 없다 — MCP 로그인 승인 화면 · 대시보드가 경고를 띄운다(setup-hub-tls.ps1 -TrustBrowser)' '   ℹ️ Browser CA trust (operating system store): missing — the MCP sign-in approval page · dashboard show a warning (setup-hub-tls.ps1 -TrustBrowser)') }
    else { Write-Output (Tx '   ℹ️ 브라우저 CA 신뢰: 이 머신에선 확인 못 함' '   ℹ️ Browser CA trust: cannot be checked on this machine') }
  } else {
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    try { HubsStore } catch { [Console]::Error.WriteLine((Tx "$Pem 에 못 썼다($($_.Exception.Message))" "Could not write $Pem ($($_.Exception.Message))")); exit 5 }
    HubsLines
  }
  # 이 허브의 토큰 자리(머리 주석 "토큰" · sh 판과 같다) — 허브별 표시가 있으면 mcphub-ca.d\<이름표>.* · 없으면 옛 한 파일
  $Split = Test-Path -LiteralPath (Join-Path $CaDir "$Label.own-tokens") -PathType Leaf
  $DevTok = if ($Split) { Join-Path $CaDir "$Label.device-token" } else { Join-Path $Dir 'mcphub-device-token' }
  if ($Split) { Write-Output (Tx "   ℹ️ 이 허브의 토큰 = 허브별 자리 $(Show $CaDir)/$Label.*(이 기기의 첫 허브가 쓰는 옛 한 파일은 이 허브에 쓰지도 보내지도 않는다)" "   ℹ️ This hub's tokens = per-hub files $(Show $CaDir)/$Label.* (the old single files used by this device's first hub are never written for or sent to this hub)") }

  if ($TrustBrowser) {
    Write-Output (Tx "2-1) 브라우저가 허브 인증서를 믿게 — 운영체제 신뢰 저장소에 $Pem" "2-1) Make the browser trust the hub certificate — into the operating system trust store: $Pem")
    Write-Output (Tx '   ⚠️ 이 CA 는 IP 주소를 묶지 않는다 — 이름 제한은 허브 이름(DNS)만 묶어서, 허브 CA 키(허브 PC 의 mcphub-tls/ca.key)를 가진 쪽은 아무 IP 주소의 인증서도 만들 수 있다. 허브 PC 의 ca.key 를 지키는 것이 전제다(Windows 는 확인 창이 뜬다).' "   ⚠️ This CA does not restrict IP addresses — its name constraints cover only the hub name (DNS), so whoever holds the hub CA key (mcphub-tls/ca.key on the hub PC) can issue a certificate for any IP address. This relies on keeping the hub PC's ca.key safe (Windows shows a confirmation dialog).")
    if ((TrustState $Pem) -eq 'yes') { Write-Output (Tx '   ✅ 이미 있다 — 그대로 둔다' '   ✅ Already present — left as is') }
    else {
      $ErrorActionPreference = 'Continue'
      if ($env:HUB_TRUST_CMD) { & $env:HUB_TRUST_CMD $Pem *> $null } else { & certutil.exe -user -addstore Root $Pem *> $null }
      $rc = $LASTEXITCODE
      $ErrorActionPreference = 'Stop'
      if ($rc -ne 0) { Write-Output (Tx "   ⚠️ 신뢰 저장소에 못 넣었다 — 브라우저 설정 → 인증서 → 가져오기: $PemFwd" "   ⚠️ Could not add it to the trust store — browser settings → Certificates → Import: $PemFwd"); $Incomplete = $true }
      elseif ((TrustState $Pem) -eq 'no') { Write-Output (Tx '   ⚠️ 넣었다는데 다시 보니 없다 — 확인 창에서 거절했나?' '   ⚠️ Reported as added, but it is not there on a second look — was it refused in the confirmation dialog?'); $Incomplete = $true }
      else { Write-Output (Tx '   ✅ 넣었다(Firefox 는 자기 저장소 — 설정 → 인증서 → 가져오기)' '   ✅ Added (Firefox uses its own store — Settings → Certificates → Import)') }
    }
  }

  Write-Output "3) settings.json env.NODE_EXTRA_CA_CERTS = $PemFwd"
  $cur = ''
  try { if (Test-Path -LiteralPath $Settings) { $cur = [string](Prop (Prop (LoadJson $Settings) 'env') 'NODE_EXTRA_CA_CERTS') } } catch {}
  if ($Check) {
    # 이 허브 CA 가 든 파일이면 끝(여러 장을 이은 파일도 — 아래 덮지 않는 길)
    if ($cur -and (HasCa $cur $tmp)) { Write-Output "   ✅ $cur" }
    else { $shown = if ($cur) { $cur } else { Tx '없음' 'none' }; Write-Output (Tx "   ⚠️ 없거나 이 허브 CA 가 아니다(지금: $shown)" "   ⚠️ Missing or not this hub's CA (now: $shown)"); $Incomplete = $true }
  } elseif ($cur -and -not (SamePath $cur $PemFwd) -and (HasCa $cur $Pem)) {
    Write-Output (Tx "   ✅ 이미 이 허브 CA 가 든 파일이다 — 그대로 둔다: $cur" "   ✅ Already a file with this hub's CA in it — left as is: $cur")
  } elseif ($cur -and -not (SamePath $cur $PemFwd)) {
    # ⛔ 덮지 않는다(sh 판과 같은 까닭 — 이 env 는 파일 하나만 받는다 · 사내 CA 를 잃는다 · 11-13 리포트 #2211 하 8.6)
    $bundle = (Join-Path $Dir 'mcphub-ca-bundle.pem') -replace '\\', '/'
    [Console]::Error.WriteLine((Tx "   ⚠️ 이미 다른 인증서 파일이 있다(지금: $cur) — 덮지 않았다(덮으면 그 CA 를 잃는다). 두 파일을 한 파일로 이어 그 값으로:" "   ⚠️ Another certificate file is already set (now: $cur) — not overwritten (overwriting would lose that CA). Join the two files into one and use it as the value:"))
    if (SamePath $cur $bundle) {
      # 이미 그 묶음이다(둘째 허브 · 허브 CA 가 바뀜 — D17) — 같은 파일에 바로 쓰면 읽기 전에 비울 수 있다 → 새 파일에 이어 바꿔 넣는다(sh 판과 같다)
      [Console]::Error.WriteLine((Tx "      Get-Content -Raw '$cur', '$PemFwd' | Set-Content -Encoding ascii '$cur.new'; Move-Item -Force '$cur.new' '$cur' → 다시 setup-hub-tls.ps1" "      Get-Content -Raw '$cur', '$PemFwd' | Set-Content -Encoding ascii '$cur.new'; Move-Item -Force '$cur.new' '$cur' → setup-hub-tls.ps1 again"))
    } else {
    [Console]::Error.WriteLine((Tx "      Get-Content -Raw '$cur', '$PemFwd' | Set-Content -Encoding ascii '$bundle' → $Settings 의 env.NODE_EXTRA_CA_CERTS = $bundle → 다시 setup-hub-tls.ps1" "      Get-Content -Raw '$cur', '$PemFwd' | Set-Content -Encoding ascii '$bundle' → env.NODE_EXTRA_CA_CERTS in $Settings = $bundle → setup-hub-tls.ps1 again"))
    }
    $Incomplete = $true
  } else {
    try {
      if (Test-Path -LiteralPath $Settings) {
        Copy-Item -LiteralPath $Settings -Destination ("$Settings.bak-hubtls-" + (Get-Date -Format 'yyyyMMddHHmmss'))
        $raw = [IO.File]::ReadAllText($Settings, [Text.Encoding]::UTF8)
        $s = $raw | ConvertFrom-Json
      } else {
        $s = New-Object psobject
      }
      if (-not ($s.PSObject.Properties.Name -contains 'env') -or $null -eq $s.env) { $s | Add-Member -NotePropertyName env -NotePropertyValue (New-Object psobject) -Force }
      $s.env | Add-Member -NotePropertyName NODE_EXTRA_CA_CERTS -NotePropertyValue $PemFwd -Force
      [IO.File]::WriteAllText($Settings, ($s | ConvertTo-Json -Depth 50) + "`n", $Utf8NoBom)
    } catch {
      [Console]::Error.WriteLine((Tx "   ⚠️ $Settings 를 못 합쳤다($($_.Exception.Message)) — `"env`" 에 `"NODE_EXTRA_CA_CERTS`": `"$PemFwd`" 를 손으로 넣는다" "   ⚠️ Could not merge $Settings ($($_.Exception.Message)) — add `"NODE_EXTRA_CA_CERTS`": `"$PemFwd`" to `"env`" by hand"))
      $Incomplete = $true
    }
  }

  # 3-0) 4) 에서 ~/.claude.json 에 쓸 길을 짝짓기(3-1) · -OAuth 쓰기 전에 정한다(sh 판 3-0 · 11-18 2a-3 09): cli = claude CLI ·
  #   direct = CLI 없이 node 로 그 항목만 · none = 둘 다 안 됨(넣을 줄만 · 짝짓기면 허브에 요청하기 전에 멈춘다)
  $Claude = ''
  $ClaudeFrom = ''
  $Write = 'none'
  $DirectDone = $false
  $NodeExe = $env:HUB_SETUP_NODE
  if (-not $NodeExe) { $c = Get-Command node -ErrorAction SilentlyContinue; if ($c) { $NodeExe = $c.Source } }
  if ($NodeExe -eq 'none') { $NodeExe = '' }
  if (-not $Check) {
    $Claude = [string]$env:HUB_SETUP_CLAUDE
    if ($Claude -eq 'none') { $Claude = '' }
    elseif (-not $Claude) {
      $c = Get-Command claude -ErrorAction SilentlyContinue
      if ($c) { $Claude = $c.Source }
      else {
        # PATH 밖 — 설치기 자리 · 옛 로컬 설치 · 데스크톱 앱 SSH 원격(판마다 · 가장 새 것) · 데스크톱 앱(판 폴더 중 가장 새 것)
        $cands = @((Join-Path $UserHome '.local\bin\claude.exe'), (Join-Path $UserHome '.claude\local\claude.exe'), (Join-Path $UserHome '.claude\local\claude.cmd'))
        $cands += @(Get-ChildItem -LiteralPath (Join-Path $UserHome '.claude\remote\ccd-cli') -ErrorAction SilentlyContinue |
          Sort-Object { try { [version]$_.Name } catch { [version]'0.0' } } -Descending |
          ForEach-Object { if ($_.PSIsContainer) { Join-Path $_.FullName 'claude.exe' } else { $_.FullName } })
        if ($env:APPDATA) {
          $cands += @(Get-ChildItem -Path (Join-Path $env:APPDATA 'Claude\claude-code') -Directory -ErrorAction SilentlyContinue |
            Sort-Object { try { [version]$_.Name } catch { [version]'0.0' } } -Descending |
            ForEach-Object { Get-ChildItem -Path $_.FullName -Recurse -Filter claude.exe -ErrorAction SilentlyContinue } | Select-Object -First 1 | ForEach-Object { $_.FullName })
        }
        foreach ($x in $cands) { if ($x -and (Test-Path -LiteralPath $x -PathType Leaf)) { $Claude = $x; $ClaudeFrom = Tx 'PATH 밖에서 찾음' 'found outside PATH'; break } }
      }
    }
    if (CjWritable) { if ($Claude) { $Write = 'cli' } elseif ($NodeExe) { $Write = 'direct' } }
    if ($Pair -and $Write -eq 'none') {
      [Console]::Error.WriteLine((Tx "🔴 짝짓기 전에 멈춘다 — ~/.claude.json 에 쓸 길이 없다($(Show $Cj) · claude CLI 도 node 도 없거나 그 파일이나 폴더에 못 쓴다) · 허브에 짝짓기를 요청하지 않았다(받은 토큰을 버리지 않게) → 고친 뒤 다시: setup-hub-tls.ps1 -Pair" "🔴 Stopping before pairing — no way to write ~/.claude.json ($(Show $Cj) · no claude CLI and no node, or that file or folder is not writable) · pairing was not requested from the hub (so no received token is wasted) → after fixing it, again: setup-hub-tls.ps1 -Pair"))
      exit 5
    }
  }

  # 4) 의 항목 이름(여러 허브 · D17 · sh 판과 같은 차례) — 짝짓기 전에 정한다. HUB_SETUP_NAME 이 이긴다 · 아니면 이 허브의 기록 이름 →
  #   뺀 옛 CA 의 이름 → mcp-agent-hub → mcp-agent-hub-<이름표> 중 다른 허브를 가리키지 않는 첫 이름(허브 하나뿐인 기기 = 옛 판과 같이 mcp-agent-hub)
  $nameNotes = New-Object 'System.Collections.Generic.List[string]'
  if ($env:HUB_SETUP_NAME) {
    $oh = OtherHub (UserUrl $Name)
    if ($oh) { $nameNotes.Add((Tx "   ℹ️ $Name 은 다른 허브($oh · $(UserUrl $Name))를 가리켰다 — HUB_SETUP_NAME 대로 이 허브 주소로 바꾼다" "   ℹ️ $Name pointed to another hub ($oh · $(UserUrl $Name)) — changed to this hub's address as HUB_SETUP_NAME says")) }
  } else {
    $Name = ''
    foreach ($c in @((RecGet $Label 2), $Hubs.Inherit, 'mcp-agent-hub', "mcp-agent-hub-$Label")) {
      if (-not $c -or $c -ceq '-') { continue }
      $cu = UserUrl $c
      $oh = OtherHub $cu
      if ($oh) {
        $line = Tx "   ℹ️ $c 은 다른 허브($oh · $cu)를 가리킨다 — 덮지 않는다" "   ℹ️ $c points to another hub ($oh · $cu) — not overwritten"
        if (-not $nameNotes.Contains($line)) { $nameNotes.Add($line) }
        continue
      }
      $Name = $c
      break
    }
    if ($nameNotes.Count -gt 0 -and $Name) { $nameNotes.Add((Tx "   ℹ️ 이 허브 = $Name(이름을 고르려면 `$env:HUB_SETUP_NAME='<이름>'; setup-hub-tls.ps1)" "   ℹ️ This hub = $Name (to choose the name: `$env:HUB_SETUP_NAME='<name>'; setup-hub-tls.ps1)")) }
    if (-not $Name) {
      foreach ($x in $nameNotes) { [Console]::Error.WriteLine($x) }
      [Console]::Error.WriteLine((Tx "🔴 이 허브의 MCP 항목 이름을 못 정했다 — 위 이름이 모두 다른 허브의 것이다 → 이름을 골라 다시: `$env:HUB_SETUP_NAME='<이름>'; setup-hub-tls.ps1" "🔴 Could not choose this hub's MCP entry name — the names above all belong to other hubs → choose a name and again: `$env:HUB_SETUP_NAME='<name>'; setup-hub-tls.ps1"))
      $nameNotes.Clear()
      $Name = "mcp-agent-hub-$Label"
      if (-not $Check) { exit 5 }
      $Incomplete = $true
    }
  }
  if (-not $Check) { try { RecPut $Label $Hub $McpUrl $Name } catch { [Console]::Error.WriteLine((Tx "$(Show $CaDir) 에 못 썼다" "Could not write $(Show $CaDir)")); exit 5 } }

  $HelperCmd = ''
  # 두 단계 짝짓기(-PairStart → -PairFinish · sh 판 --pair-start · --pair-finish 와 같은 파일 · 11-18 2a-3 10) — 에이전트의 셸 툴은 명령이 끝나야 출력을 본다
  $PState = Join-Path $Dir 'mcphub-pair-pending.json'
  $again = if ($PairStart -or $PairFinish) { 'setup-hub-tls.ps1 -PairStart' } else { 'setup-hub-tls.ps1 -Pair' }
  $pendClear = { if ($PairFinish) { Remove-Item -LiteralPath $PState -Force -ErrorAction SilentlyContinue } }
  if ($Pair) {
    if ($PairFinish) { Write-Output (Tx '3-1) 짝짓기 받기 — -PairStart 의 요청이 허용되기를 기다려 기기 토큰을 받는다' '3-1) Pairing pickup — waits for the -PairStart request to be allowed and receives the device token') }
    else { Write-Output (Tx '3-1) 짝짓기 — 이 머신을 기기 토큰으로 붙인다(대시보드에서 번호를 넣고 허용 · 최대 10분)' '3-1) Pairing — connects this machine with a device token (enter the number in the dashboard and allow · up to 10 minutes)') }
    $pname = if ($env:HUB_PAIR_NAME) { $env:HUB_PAIR_NAME } else { $env:COMPUTERNAME }
    $powner = "$env:USERNAME@$env:COMPUTERNAME"
    $bodyFile = [IO.Path]::GetTempFileName()
    $hdrFile = [IO.Path]::GetTempFileName()
    $respFile = [IO.Path]::GetTempFileName()
    $token = ''
    $texp = ''
    try {
      if ($PairFinish) {
        if (-not (Test-Path -LiteralPath $PState)) { [Console]::Error.WriteLine((Tx "🔴 기다리는 짝짓기가 없다($(Show $PState)) — 먼저: setup-hub-tls.ps1 -PairStart" "🔴 No pairing is waiting ($(Show $PState)) — first: setup-hub-tls.ps1 -PairStart")); exit 1 }
        $pst = $null
        try { $pst = LoadJson $PState } catch {}
        if ([string](Prop $pst 'hub') -cne $Hub) { [Console]::Error.WriteLine((Tx "🔴 그 짝짓기는 다른 허브($(Prop $pst 'hub'))에 한 요청이다 — 이 허브로 처음부터: setup-hub-tls.ps1 -PairStart" "🔴 That pairing was requested from a different hub ($(Prop $pst 'hub')) — start over with this hub: setup-hub-tls.ps1 -PairStart")); exit 1 }
        $pid_ = [string](Prop $pst 'id')
        $pname = [string](Prop $pst 'name')
        $pollS = [Math]::Max(1, [int](Prop $pst 'pollS'))
        $deadline = [DateTimeOffset]::FromUnixTimeSeconds([int64](Prop $pst 'until')).LocalDateTime
        [IO.File]::WriteAllText($hdrFile, 'Authorization: Bearer ' + [string](Prop $pst 'secret') + "`n", $Utf8NoBom)
        $pst = $null
        Write-Output (Tx "   요청 '짝짓기 · $pname' 의 허용을 기다린다(남은 $([int](($deadline - (Get-Date)).TotalSeconds))초 · ${pollS}초마다)" "   Waiting for the request 'Pairing · $pname' to be allowed ($([int](($deadline - (Get-Date)).TotalSeconds))s left · every ${pollS}s)")
      } else {
      [IO.File]::WriteAllText($bodyFile, (ConvertTo-Json -InputObject ([ordered]@{ name = $pname; owner = $powner }) -Compress), $Utf8NoBom)
      $ErrorActionPreference = 'Continue'
      $code = [string](& curl.exe -sS -m 15 --cacert $Pem -H 'content-type: application/json' --data-binary "@$bodyFile" -o $respFile -w '%{http_code}' "$Hub/pair" 2>$null)
      $ErrorActionPreference = 'Stop'
      $j = $null
      try { $j = [IO.File]::ReadAllText($respFile, [Text.Encoding]::UTF8) | ConvertFrom-Json } catch {}
      if ($code -ne '201' -or -not $j) {
        $msg = if ($j -and (Prop $j 'message')) { Prop $j 'message' } else { Tx '응답 없음' 'no response' }
        [Console]::Error.WriteLine((Tx "🔴 짝짓기 요청이 안 됐다(HTTP $code) — $msg" "🔴 The pairing request failed (HTTP $code) — $msg"))
        # 4xx = 허브가 답하고 거절했다 → 7(거절) · 못 닿음 · 5xx 만 3(sh 판과 같다 · 11-13 리포트 #2211 하 8.5)
        if ($code -like '4??') { exit 7 } else { exit 3 }
      }
      $pid_ = [string](Prop $j 'id')
      $pnum = [string](Prop $j 'number')
      $pollS = [Math]::Max(1, [int]([int](Prop $j 'pollMs') / 1000))
      $pip = [string](Prop $j 'ip')   # 허브가 본 이 머신의 주소(대시보드 줄과 같은 값 · 옛 허브는 없다)
      # 비밀은 머리 파일로만(명령 인자 · 출력에 안 남긴다)
      [IO.File]::WriteAllText($hdrFile, 'Authorization: Bearer ' + [string](Prop $j 'secret') + "`n", $Utf8NoBom)
      $waitS = if ($env:HUB_PAIR_WAIT_S) { [int]$env:HUB_PAIR_WAIT_S } else { 600 }
      $deadline = (Get-Date).AddSeconds($waitS)
      if ($PairStart) {
        $st = [ordered]@{ hub = $Hub; name = $pname; until = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + $waitS; pollS = $pollS; id = $pid_; secret = [string](Prop $j 'secret') }
        try { New-Item -ItemType Directory -Force -Path $Dir | Out-Null; [IO.File]::WriteAllText($PState, (ConvertTo-Json -InputObject $st -Compress) + "`n", $Utf8NoBom) }
        catch { Remove-Item -LiteralPath $PState -Force -ErrorAction SilentlyContinue; [Console]::Error.WriteLine((Tx "🔴 $(Show $PState) 에 못 썼다 — 그 요청은 10분 뒤 허브에서 끝난다 · 고친 뒤 다시: setup-hub-tls.ps1 -PairStart" "🔴 Could not write $(Show $PState) — that request ends on the hub in 10 minutes · after fixing it, again: setup-hub-tls.ps1 -PairStart")); exit 5 }
        $st = $null
      }
      $j = $null
      $where = if ($pip) { Tx "(주소 $pip)" " (address $pip)" } else { '' }
      Write-Output ''
      Write-Output '   ┌──────────────────────────┐'
      Write-Output (Tx "   │   짝짓기 번호   ▶  $pnum  ◀   │" "   │  Pairing number  ▶  $pnum  ◀  │")
      Write-Output '   └──────────────────────────┘'
      Write-Output (Tx "   이 머신: $pname · $powner(자기신고)" "   This machine: $pname · $powner (self-reported)")
      # 에이전트가 사람에게 그대로 옮길 한 줄(sh 판과 같은 글 · 11-18 2a-3 10)
      Write-Output (Tx "👉 사용자에게 전한다: 허브 대시보드 → 접속 기기 → 기다리는 요청 '짝짓기 · $pname'$where 에 번호 $pnum 을 넣고 [허용](6자리 다시) — 10분 안에 · 허용 전에 이름 · 주소가 이 서버인지 확인" "👉 Tell the user: Hub dashboard → Devices → Pending requests → in 'Pairing · $pname'$where enter the number $pnum and [Allow] (6-digit code again) — within 10 minutes · before allowing, check that the name · address are this server")
      Write-Output ''
      if ($PairStart) {
        Write-Output (Tx '   다음: 사람이 허용한 뒤 setup-hub-tls.ps1 -PairFinish — 10분 안(허용 전에 돌려도 허용을 기다린다 · 끊겨도 다시 돌리면 이어서)' '   Next: after a person allows it, setup-hub-tls.ps1 -PairFinish — within 10 minutes (run before the allow, it waits for it · if cut off, running it again continues)')
        exit 0
      }
      }
      while ($true) {
        if ((Get-Date) -ge $deadline) { & $pendClear; [Console]::Error.WriteLine((Tx "🔴 10분 안에 허용되지 않았다 — 처음부터 다시: $again" "🔴 Not allowed within 10 minutes — start over: $again")); exit 8 }
        Start-Sleep -Seconds $pollS
        $ErrorActionPreference = 'Continue'
        $code = [string](& curl.exe -sS -m 10 --cacert $Pem -H "@$hdrFile" -o $respFile -w '%{http_code}' "$Hub/pair/$pid_" 2>$null)
        $ErrorActionPreference = 'Stop'
        if ($code -eq '200') {
          $j = $null
          try { $j = [IO.File]::ReadAllText($respFile, [Text.Encoding]::UTF8) | ConvertFrom-Json } catch {}
          $st = [string](Prop $j 'state')
          if ($st -eq 'approved') { $token = [string](Prop $j 'token'); $texp = [string](Prop $j 'tokenExpiresAt'); $j = $null; break }
          if ($st -eq 'denied') { & $pendClear; [Console]::Error.WriteLine((Tx "🔴 거절됐다 — 번호가 틀렸거나 대시보드에서 거절했다. 처음부터: $again" "🔴 Refused — the number was wrong or it was refused in the dashboard. Start over: $again")); exit 7 }
          if ($st -eq 'delivered') { & $pendClear; [Console]::Error.WriteLine((Tx "🔴 이 짝짓기의 토큰은 이미 받아 갔다 — 처음부터 다시: $again" "🔴 The token for this pairing was already picked up — start over: $again")); exit 7 }
        } elseif ($code -eq '404' -or $code -eq '410') {
          & $pendClear; [Console]::Error.WriteLine((Tx "🔴 짝짓기 요청이 끝났다(10분이 지났거나 허브가 다시 떴다) — 처음부터 다시: $again" "🔴 The pairing request has ended (10 minutes passed or the hub restarted) — start over: $again")); exit 8
        } elseif ($code -eq '403') {
          [Console]::Error.WriteLine((Tx "🔴 요청할 때와 다른 주소로 보인다(네트워크 · VPN 이 바뀌었나) — 처음부터 다시: $again" "🔴 Seen from a different address than at the request (did the network · VPN change?) — start over: $again")); exit 7
        }
      }
      & $pendClear   # 받았다 — 그 요청은 이제 delivered(다시 받을 수 없다)
    } finally {
      foreach ($f in @($bodyFile, $hdrFile, $respFile)) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
    }
    if ($token -notlike 'hubdev_*') { [Console]::Error.WriteLine((Tx '🔴 허브가 기기 토큰 꼴이 아닌 것을 줬다 — 허브 판을 확인한다' '🔴 The hub returned something that is not a device token — check the hub version')); exit 5 }
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    $tokF = Join-Path $Dir 'mcphub-device-token'
    $helper = Join-Path $Dir 'mcphub-auth-header.ps1'
    # 허브별로 둔 허브(머리 주석 "토큰")는 제 파일 — 이 기기의 첫 허브가 쓰는 옛 한 파일을 덮지 않는다
    if ($Split) { $tokF = $DevTok; $helper = Join-Path $CaDir "$Label.auth-header.ps1" }
    [IO.File]::WriteAllText($tokF, $token + "`n", $Utf8NoBom)
    $token = ''
    $helperText = @(
      '# 허브 기기 토큰 머리 — setup-hub-tls.ps1 -Pair 가 만들었다(2a-1 ⑥). Claude Code 의 headersHelper 가 부른다 · 토큰은 옆 파일',
      ('$t = ([IO.File]::ReadAllText(''' + ($tokF -replace "'", "''") + ''')).Trim()'),
      'if (-not $t) { exit 1 }',
      '[Console]::Out.Write(''{"Authorization":"Bearer '' + $t + ''"}'')'
    ) -join "`r`n"
    [IO.File]::WriteAllText($helper, $helperText + "`r`n", (New-Object System.Text.UTF8Encoding($true)))
    $psExe = (Get-Process -Id $PID).Path
    $HelperCmd = '"' + ($psExe -replace '\\', '/') + '" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ($helper -replace '\\', '/') + '"'
    Write-Output (Tx "   ✅ 기기 토큰을 받았다 — $(Show $tokF)(끝 $texp · 끝 7일 전부터 대시보드가 알린다 · 연장은 대시보드)" "   ✅ Received the device token — $(Show $tokF) (ends $texp · the dashboard warns from 7 days before the end · extend it in the dashboard)")
    Write-Output (Tx "   ✅ 머리 도우미 — $(Show $helper)(headersHelper 가 부른다 · 토큰은 ~/.claude.json 에 안 들어간다)" "   ✅ Header helper — $(Show $helper) (called by headersHelper · the token is not put in ~/.claude.json)")
  }

  # 이름표가 바뀐 허브(CA 를 새로 만들었다)의 허브별 도우미를 옮겼다 — user 항목의 headersHelper 가 옛 도우미면 새 자리로(짝짓기 · -OAuth 가 아닐 때 · sh 판과 같다)
  $rotHelper = $false
  if (-not $HelperCmd -and $Hubs.RotFrom -and -not $OAuth -and -not $OAuthOff) {
    $oldHh = ''
    try { $oldHh = [string](Prop (Prop (Prop (LoadJson $Cj) 'mcpServers') $Name) 'headersHelper') } catch {}
    if ($oldHh.Contains("$($Hubs.RotFrom).auth-header.")) { $HelperCmd = $oldHh.Replace("$($Hubs.RotFrom).auth-header.", "$Label.auth-header."); $rotHelper = $true }
  }
  # user 항목의 인증 갈래(4) — 짝짓기 = 도우미 · -OAuth = 로그인 머리 · -OAuthOff = 그 머리 빼기 · 그 밖 = 손대지 않는다
  $AuthMode = if ($HelperCmd) { 'helper' } elseif ($OAuth) { 'oauth' } elseif ($OAuthOff) { 'oauth-off' } else { '' }

  # 허브 주소가 들어 있을 수 있는 설정을 한 번에 읽는다(4 · 5 가 함께 쓴다 — 4 는 user 범위만 바꾸니 나머지는 그대로다)
  $scan = New-Object System.Collections.Generic.List[object]
  function Emit($kind, $file, $key, $url, $flag) { $scan.Add([pscustomobject]@{ Kind = $kind; File = $file; Key = $key; Url = $url; Flag = $flag }) }
  $userSettings = $null
  try { if (Test-Path -LiteralPath $Settings) { $userSettings = LoadJson $Settings } } catch {}
  $d = $null
  $cjBad = $false
  if (Test-Path -LiteralPath $Cj) { try { $d = LoadJson $Cj } catch { $cjBad = $true; Emit 'bad' (Show $Cj) '' '' '' } }
  foreach ($e in @(Entries (Prop $d 'mcpServers'))) { foreach ($x in @(UrlsOf $e.Value)) { Emit 'user' (Show $Cj) $e.Name $x '-' } }
  $projs = Prop $d 'projects'
  foreach ($pe in @(Entries $projs)) { foreach ($e in @(Entries (Prop $pe.Value 'mcpServers'))) { foreach ($x in @(UrlsOf $e.Value)) { Emit 'local' (Show $pe.Name) $e.Name $x '-' } } }
  function State([string]$p, $pv, [string]$k) {
    $srcs = @($pv, $userSettings)
    foreach ($f in @((Join-Path $p '.claude\settings.json'), (Join-Path $p '.claude\settings.local.json'))) {
      try { if (Test-Path -LiteralPath $f) { $srcs += LoadJson $f } } catch {}
    }
    foreach ($s in $srcs) { if (@(Prop $s 'disabledMcpjsonServers') -contains $k) { return 'disabled' } }
    foreach ($s in $srcs) { if ((@(Prop $s 'enabledMcpjsonServers') -contains $k) -or ((Prop $s 'enableAllProjectMcpServers') -eq $true)) { return 'approved' } }
    'pending'
  }
  $seen = @{}
  $dirs = @(@(Entries $projs) | ForEach-Object { $_.Name }) + @((Get-Location).Path)
  foreach ($p in $dirs) {
    try { $n = [IO.Path]::GetFullPath($p).ToLowerInvariant() } catch { continue }
    if ($seen.ContainsKey($n)) { continue }
    $seen[$n] = $true
    $f = Join-Path $p '.mcp.json'
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { continue }
    Emit 'seen-project' (Show $f) '' '' ''
    try { $m = LoadJson $f } catch { Emit 'bad' (Show $f) '' '' ''; continue }
    foreach ($e in @(Entries (Prop $m 'mcpServers'))) { foreach ($x in @(UrlsOf $e.Value)) { Emit 'project' (Show $f) $e.Name $x (State $p (Prop $projs $p) $e.Name) } }
  }
  $desks = New-Object System.Collections.Generic.List[string]
  $cands = @()
  if ($env:APPDATA) { $cands += Join-Path $env:APPDATA 'Claude\claude_desktop_config.json' }   # 설치판
  if ($env:LOCALAPPDATA) {   # 스토어(MSIX)판 — 둘째 자리는 10-20 허브 PC 실측(문서의 두 자리엔 없었다)
    $cands += @(Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Packages') -Directory -Filter 'Claude_*' -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName 'LocalCache\Roaming\Claude\claude_desktop_config.json' })
    $cands += @(Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Claude-Data') -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName 'claude_desktop_config.json' })
  }
  foreach ($c in $cands) { if ((Test-Path -LiteralPath $c -PathType Leaf) -and -not $desks.Contains($c)) { $desks.Add($c) } }
  foreach ($f in $desks) {
    Emit 'seen-desktop' (Show $f) '' '' ''
    try { $m = LoadJson $f } catch { Emit 'bad' (Show $f) '' '' ''; continue }
    foreach ($e in @(Entries (Prop $m 'mcpServers'))) {
      $flag = if (Prop (Prop $e.Value 'env') 'NODE_EXTRA_CA_CERTS') { 'ca' } else { 'noca' }
      foreach ($x in @(UrlsOf $e.Value)) { Emit 'desktop' $f $e.Name $x $flag }
    }
  }

  Write-Output (Tx "4) MCP 서버 $Name(user 범위) = $McpUrl" "4) MCP server $Name (user scope) = $McpUrl")
  foreach ($x in $nameNotes) { Write-Output $x }
  if ($rotHelper) { Write-Output (Tx "   ℹ️ headersHelper 가 옛 CA 의 도우미($($Hubs.RotFrom))다 — 새 이름표($Label)의 도우미로 바꾼다" "   ℹ️ headersHelper is the old CA's helper ($($Hubs.RotFrom)) — switching it to the new label's helper ($Label)") }
  if ($Check) {
    $userOk = $false
    foreach ($r in $scan) {
      if ($r.Kind -ne 'user' -or $r.Key -ne $Name) { continue }
      if ((Probe $r.Url) -eq 'tls') { Write-Output "   ✅ $($r.Url)"; $userOk = $true }
      else { Write-Output (Tx "   ⚠️ $($r.Url) — 옛 주소이거나 이 허브 CA 로 안 닿는다" "   ⚠️ $($r.Url) — an old address, or not reachable with this hub's CA") }
    }
    if (-not $userOk) { Write-Output (Tx "   ⚠️ user 범위 $Name 이 이 허브의 https 주소가 아니다 — setup-hub-tls.ps1 로 바꾼다" "   ⚠️ user scope $Name is not this hub's https address — change it with setup-hub-tls.ps1"); $Incomplete = $true }
    $ua = Prop (Prop $d 'mcpServers') $Name
    if ($ua -is [Management.Automation.PSCustomObject]) {
      $hs = @()
      $hv = Prop $ua 'headers'
      $hs = @(Entries $hv | ForEach-Object { $_.Name.ToLowerInvariant() })
      $af = @()
      if ($hs -contains 'x-hub-auth') { $af += 'X-Hub-Auth' }
      if ($hs -contains 'authorization') { $af += 'Authorization' }
      if ($ua.PSObject.Properties.Name -ccontains 'headersHelper') { $af += 'headersHelper' }
      if ($af.Count -eq 0) { Write-Output (Tx '   ℹ️ 인증 칸: 없다(로그인이 켜진 허브(HTTPS · 계정)는 401 → Claude Code 가 /mcp 로그인을 묻는다 — 머리를 넣으려면 -OAuth · 화면 없는 머신은 -Pair)' '   ℹ️ Auth field: none (a hub with sign-in on (HTTPS · account) answers 401 → Claude Code asks for a /mcp sign-in — to add the header: -OAuth · machines without a screen: -Pair)') }
      else { Write-Output (Tx "   ℹ️ 인증 칸: $($af -join ' ')(값은 안 찍는다 · X-Hub-Auth = MCP 로그인 · headersHelper = 짝짓기 기기 토큰 · Authorization = 고정 머리)" "   ℹ️ Auth field: $($af -join ' ') (values are not printed · X-Hub-Auth = MCP sign-in · headersHelper = paired device token · Authorization = fixed header)") }
      # 낸 머리가 거절되면(401) Claude Code 는 로그인으로 넘어가지 않고 failed 로 둔다(OAuth fallback is disabled — 2a-0 K8 · 11-18 2a-3 08)
      if ($af -contains 'Authorization') { Write-Output (Tx '   ⚠️ 고정 Authorization 머리 — 허브가 거절하면 Claude Code 는 로그인으로 넘어가지 않는다(failed) → -OAuth 가 그 머리를 빼고 로그인 길로 바꾼다(화면 없는 머신은 -Pair)' '   ⚠️ Fixed Authorization header — if the hub refuses it, Claude Code does not move on to sign-in (failed) → -OAuth removes that header and switches to the sign-in path (machines without a screen: -Pair)') }
      if ($af -contains 'headersHelper') { Write-Output (Tx '   ℹ️ 짝짓기 기기 토큰이 끝났거나 회수됐으면 Claude Code 가 failed — 대시보드 접속 기기에서 그 토큰을 보고 끝났으면 -Pair 다시' "   ℹ️ If the paired device token ended or was revoked, Claude Code shows failed — check that token in the dashboard's Devices, and if it ended, -Pair again") }
    }
  } else {
    if ($ClaudeFrom) { Write-Output "   ℹ️ claude CLI = $(Show $Claude)($ClaudeFrom)" }
    if ($Write -eq 'none') {
      if ($Claude -or $NodeExe) { [Console]::Error.WriteLine((Tx "   ⚠️ ~/.claude.json 에 쓸 수 없다($(Show $Cj) · 그 파일이나 폴더의 권한) — 고친 뒤 다시 돌리거나 이 둘을:" "   ⚠️ Cannot write ~/.claude.json ($(Show $Cj) · permissions of that file or folder) — fix them and run again, or run these two:")) }
      else { [Console]::Error.WriteLine((Tx '   ⚠️ claude CLI 를 못 찾았다(node 도 없어 직접 쓰지도 못한다) — 이 둘을 실행하거나 ~/.claude.json 의 mcpServers 주소를 바꾼다:' '   ⚠️ claude CLI not found (and no node to write it directly) — run these two, or change the mcpServers address in ~/.claude.json:')) }
      [Console]::Error.WriteLine("      claude mcp remove -s user $Name")
      if ($AuthMode -eq 'helper' -or $AuthMode -eq 'oauth') {
        $pn = [ordered]@{ type = 'http'; url = $McpUrl }
        if ($AuthMode -eq 'oauth') { $pn['headers'] = [ordered]@{ 'X-Hub-Auth' = 'oauth' } } else { $pn['headersHelper'] = $HelperCmd }
        [Console]::Error.WriteLine("      claude mcp add-json -s user $Name '$(ConvertTo-Json -InputObject $pn -Depth 5 -Compress)'")
      } else {
        [Console]::Error.WriteLine("      claude mcp add -s user --transport http $Name $McpUrl")
      }
      $Incomplete = $true
    } elseif ($cjBad) {
      # remove + add would drop the other fields (headers · headersHelper · oauth) of an entry this script never saw
      [Console]::Error.WriteLine((Tx "   ⚠️ $(Show $Cj) 을 읽지 못해 $Name 항목을 그대로 뒀다(지우고 다시 넣으면 그 항목의 다른 칸이 사라진다) → 그 파일을 고친 뒤 다시 돌리거나, 옮길 칸이 없으면 이 둘을:" "   ⚠️ Could not read $(Show $Cj), so the entry $Name was left as is (remove + add would drop its other fields) → fix that file and run again, or, if it has no other fields, run these two:"))
      [Console]::Error.WriteLine("      claude mcp remove -s user $Name")
      [Console]::Error.WriteLine("      claude mcp add -s user --transport http $Name $McpUrl")
      $Incomplete = $true
    } else {
      $ErrorActionPreference = 'Continue'
      # remove 뒤 add 는 그 항목의 다른 칸(headers · oauth …)을 지운다(B15-b) → 칸이 있으면 add-json 으로 통째로 · 다시 읽어 칸마다 본다
      $ue = Prop (Prop $d 'mcpServers') $Name
      $state = 'plain'
      $keys = @()
      if ($ue -is [Management.Automation.PSCustomObject] -and (Prop $ue 'url') -is [string]) {
        $same = (Prop $ue 'type') -ceq 'http' -and (Prop $ue 'url') -ceq $McpUrl
        if ($AuthMode) {
          $hasHelper = $ue.PSObject.Properties.Name -ccontains 'headersHelper'
          $helperOk = if ($AuthMode -eq 'helper') { (Prop $ue 'headersHelper') -ceq $HelperCmd } elseif ($AuthMode -eq 'oauth') { -not $hasHelper } else { $true }
          $same = $same -and (HeadersSame $ue $AuthMode) -and $helperOk
        }
        if ($same) { $state = 'same' }
        else {
          $dropHelper = $AuthMode -eq 'helper' -or $AuthMode -eq 'oauth'
          $keys = @($ue.PSObject.Properties | Where-Object { $_.Name -cne 'type' -and $_.Name -cne 'url' -and -not ($dropHelper -and $_.Name -ceq 'headersHelper') } | ForEach-Object { $_.Name })
          if ($keys.Count -gt 0 -or $AuthMode) { $state = 'carry' }
        }
      } elseif ($AuthMode -eq 'helper' -or $AuthMode -eq 'oauth') { $state = 'carry' }
      $fall = $false
      $json = ConvertTo-Json -InputObject ([ordered]@{ type = 'http'; url = $McpUrl }) -Compress
      $keyList = ''
      # 원래 항목(토큰이 있을 수 있다) — 다 옮긴 게 확인되면 지운다
      $bak = Join-Path $Dir ("mcp-user-$Name.json.bak-hubtls-" + (Get-Date -Format 'yyyyMMddHHmmss'))
      if ($state -eq 'same') { Write-Output (Tx '   ✅ 이미 이 주소다 — 그대로 둔다' '   ✅ Already this address — left as is') }
      elseif ($state -eq 'carry') {
        $n = [ordered]@{ type = 'http'; url = $McpUrl }
        foreach ($k in $keys) { $n[$k] = $ue.PSObject.Properties[$k].Value }
        if ($AuthMode) {
          # 갈래에 맞춘 머리(뺄 것은 빼고 · oauth 면 X-Hub-Auth: oauth) · 다른 머리 · 칸은 그대로
          $hk = WantHeaders $ue $AuthMode
          if ($hk.Count -gt 0) { $n['headers'] = $hk } elseif ($n.Contains('headers')) { $n.Remove('headers') }
          if ($AuthMode -eq 'helper') { $n['headersHelper'] = $HelperCmd }
          $keys = @($n.Keys | Where-Object { $_ -cne 'type' -and $_ -cne 'url' })
        }
        $json = ConvertTo-Json -InputObject $n -Depth 50 -Compress
        $keyList = $keys -join ' '
        if ($Write -eq 'cli') { try { [IO.File]::WriteAllText($bak, (ConvertTo-Json -InputObject $ue -Depth 50 -Compress) + "`n", $Utf8NoBom) } catch { $bak = '' } }
        $shownBak = if ($bak) { Show $bak } else { Tx '못 남김' 'not kept' }
        if ($Write -ne 'cli') { }
        elseif ($Claude -like '*.exe') {
          & $Claude mcp remove -s user $Name *> $null
          [void](RunExe $Claude @('mcp', 'add-json', '-s', 'user', $Name, $json))
          $lost = @(UserDiff $json)
          if ($lost.Count -eq 0) {
            if ($bak) { Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue }
            Ok4 $keyList
          } elseif ((($lost -ccontains 'url') -or ($lost -ccontains 'type')) -and $NodeExe) {
            $fall = $true   # CLI 가 넣지 못했다 → 직접(원래 항목은 위에서 남겼다)
          } elseif (($lost -ccontains 'url') -or ($lost -ccontains 'type')) {
            [void](PlainUser)
            [Console]::Error.WriteLine((Tx "   ⚠️ 그 항목의 다른 칸($keyList)을 못 옮겼다(claude mcp add-json 이 안 됐다) — 원래 항목 $shownBak · 주소만 바꿔 claude mcp add-json -s user $Name '<그 JSON>' 으로 다시 넣는다" "   ⚠️ Could not carry over that entry's other fields ($keyList) (claude mcp add-json failed) — original entry $shownBak · change only the address and add it again with claude mcp add-json -s user $Name '<that JSON>'"))
            $Incomplete = $true
          } else {
            [Console]::Error.WriteLine((Tx "   ⚠️ 다른 칸 중 못 옮긴 것: $($lost -join ' ') — 원래 항목 $shownBak(Claude Code 가 모르는 칸이면 버려도 된다)" "   ⚠️ Other fields not carried over: $($lost -join ' ') — original entry $shownBak (fields Claude Code does not know may be dropped)"))
            $Incomplete = $true
          }
        } else {
          [void](PlainUser)
          [Console]::Error.WriteLine((Tx "   ⚠️ claude 가 .exe 가 아니라($Claude) 그 항목의 다른 칸($keyList)을 못 옮겼다 — 원래 항목 $shownBak · 주소만 바꿔 claude mcp add-json -s user $Name '<그 JSON>' 으로 다시 넣는다" "   ⚠️ claude is not an .exe ($Claude), so that entry's other fields ($keyList) were not carried over — original entry $shownBak · change only the address and add it again with claude mcp add-json -s user $Name '<that JSON>'"))
          if ($AuthMode) { [Console]::Error.WriteLine((Tx "      넣을 JSON(토큰 없음): $json" "      JSON to add (no token): $json")) }
          $Incomplete = $true
        }
      } elseif ($Write -eq 'cli' -and -not (PlainTry)) {
        if ($NodeExe) { $fall = $true } else { [Console]::Error.WriteLine((Tx "   ⚠️ claude mcp add 실패 — 손으로: claude mcp add -s user --transport http $Name $McpUrl" "   ⚠️ claude mcp add failed — by hand: claude mcp add -s user --transport http $Name $McpUrl")); $Incomplete = $true }
      }
      if ($state -ne 'same' -and ($Write -eq 'direct' -or $fall)) {
        $why = if ($fall) { Tx 'claude CLI 가 그 항목을 못 넣음' 'claude CLI could not add the entry' } else { Tx 'claude CLI 없음' 'no claude CLI' }
        $dbak = if ($fall -and $state -eq 'carry') { '' } else { $bak }
        $dr = DirectUser $json $dbak
        if ($dr -eq 'ok') {
          $DirectDone = $true
          if ($bak) { Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue }
          if ($state -eq 'carry') { Ok4 $keyList }
          Write-Output (Tx "   ✅ ~/.claude.json 에 직접 썼다($why) — 그 항목만 · 다른 칸 · 다른 서버 그대로 · 다시 읽어 칸마다 확인" "   ✅ Wrote ~/.claude.json directly ($why) — only that entry · other fields · other servers unchanged · reread and checked field by field")
        } else {
          $shownBak = if ($bak -and (Test-Path -LiteralPath $bak)) { Show $bak } else { Tx '없음' 'none' }
          [Console]::Error.WriteLine((Tx "   ⚠️ ~/.claude.json 에 직접 쓰지 못했다($why · $dr) — 원래 항목 $shownBak · 손으로:" "   ⚠️ Could not write ~/.claude.json directly ($why · $dr) — original entry $shownBak · by hand:"))
          HandJson $json
          $Incomplete = $true
        }
      }
      $ErrorActionPreference = 'Stop'
    }
  }

  Write-Output (Tx '5) 허브의 옛 주소가 남은 다른 자리 — 데스크톱 앱 설정 · 저장소 .mcp.json · local 범위 · user 의 다른 이름' "5) Other places with the hub's old address — desktop app settings · repository .mcp.json · local scope · other names in user")
  $nProj = 0
  $nDesk = 0
  $left = $false
  $deskChanged = $false
  $deskAuthChanged = $false
  $fix = [ordered]@{}   # 데스크톱 파일 → 허브 주소들
  $authFix = [ordered]@{}   # 로그인 머리를 넣거나 뺄 데스크톱 파일 → 허브 주소들(-OAuth · -OAuthOff · K6)
  # ⚠️ switch 안의 continue 는 바깥 foreach 로 가지 않는다 · 맞는 갈래를 다 돈다 — 그래서 앞은 if · 갈래마다 break
  foreach ($r in $scan) {
    if ($r.Kind -eq 'seen-project') { $nProj++; continue }
    if ($r.Kind -eq 'seen-desktop') { $nDesk++; continue }
    if ($r.Kind -eq 'bad') { Write-Output (Tx "   ⚠️ 못 읽음(JSON 이 아닌가?) — $($r.File) · 손으로 본다" "   ⚠️ Could not read (not JSON?) — $($r.File) · check it by hand"); continue }
    if ($r.Kind -eq 'user' -and $r.Key -eq $Name) { continue }   # 4) 가 맡는다
    $pr = Probe $r.Url
    $file = $r.File; $key = $r.Key; $url = $r.Url
    if ($r.Kind -eq 'desktop' -and ($pr -eq 'hub' -or $pr -eq 'tls') -and ($AuthMode -eq 'oauth' -or $AuthMode -eq 'oauth-off')) {
      if (-not $authFix.Contains($file)) { $authFix[$file] = New-Object System.Collections.Generic.List[string] }
      $authFix[$file].Add($url)
    }
    $deskFix = $r.Kind -eq 'desktop' -and ($pr -eq 'hub' -or ($pr -eq 'tls' -and $r.Flag -eq 'noca'))
    if ($deskFix) {
      $why = if ($pr -eq 'hub') { Tx '옛 주소' 'old address' } else { Tx 'https 지만 CA 가 없다' 'https but no CA' }
      if ($Check) { Write-Output (Tx "   ⚠️ 데스크톱 앱 설정 $(Show $file) · $key · $url — $why → 고칠 것(setup-hub-tls.ps1 이 고친다)" "   ⚠️ desktop app settings $(Show $file) · $key · $url — $why → to fix (setup-hub-tls.ps1 fixes it)"); $left = $true }
      else {
        Write-Output (Tx "   🔧 데스크톱 앱 설정 $(Show $file) · $key · $url — $why → 고친다" "   🔧 desktop app settings $(Show $file) · $key · $url — $why → fixing")
        if (-not $fix.Contains($file)) { $fix[$file] = New-Object System.Collections.Generic.List[string] }
        $fix[$file].Add($url)
      }
      continue
    }
    # 다른 허브의 옛 주소(그 안내의 CA 지문이 다르다 · D17) — 이 허브 주소로 바꾸면 그 허브를 잃는다
    if ($pr -eq 'other') { Write-Output (Tx "   ℹ️ $($r.Kind) · $key · $url — 다른 허브(CA 지문이 다르다)의 옛 주소 · 그대로 둔다(그 허브의 설정 스크립트가 고친다)" "   ℹ️ $($r.Kind) · $key · $url — an old address of another hub (different CA fingerprint) · left as is (that hub's setup script fixes it)"); continue }
    switch ("$($r.Kind):$pr") {
      'user:hub' { Write-Output (Tx "   ⚠️ user · $key · $url — 같은 허브를 다른 이름으로 둔 옛 주소 → 지운다: claude mcp remove -s user $key" "   ⚠️ user · $key · $url — an old address for the same hub under another name → remove it: claude mcp remove -s user $key"); $left = $true; break }
      'local:hub' { Write-Output (Tx "   ⚠️ local($file) · $key · $url — 그 폴더에서: cd `"$file`" && claude mcp remove -s local $key && claude mcp add -s local --transport http $key $McpUrl" "   ⚠️ local($file) · $key · $url — in that folder: cd `"$file`" && claude mcp remove -s local $key && claude mcp add -s local --transport http $key $McpUrl"); $left = $true; break }
      'project:hub' {
        if ($r.Flag -eq 'approved') { Write-Output (Tx "   ⚠️ 저장소 $file · $key · $url — 이 폴더에서 쓰인다(승인됨) → 그 파일의 주소를 $McpUrl 로 바꾼다(저장소 파일이라 스크립트는 안 고친다)" "   ⚠️ repository $file · $key · $url — used in this folder (approved) → change the address in that file to $McpUrl (a repository file, so the script does not change it)"); $left = $true }
        elseif ($r.Flag -eq 'disabled') { Write-Output (Tx "   ℹ️ 저장소 $file · $key · $url — 꺼져 있다 · 켜기 전에 주소를 $McpUrl 로" "   ℹ️ repository $file · $key · $url — disabled · change the address to $McpUrl before enabling it") }
        else { Write-Output (Tx "   ⚠️ 저장소 $file · $key · $url — 승인 전이어도 쓰일 수 있다(claude -p · Agent SDK 세션은 묻지 않고 쓴다 — 문서) → 그 파일의 주소를 $McpUrl 로 바꾼다(저장소 파일이라 스크립트는 안 고친다)" "   ⚠️ repository $file · $key · $url — may be used even before approval (claude -p · Agent SDK sessions use it without asking — docs) → change the address in that file to $McpUrl (a repository file, so the script does not change it)"); $left = $true }   # 승인 전도 센다(소유자 10-20)
        if ($key -eq $Name) { Write-Output (Tx "      (이름이 user 의 $Name 과 같다 — 그 폴더에선 이 항목이 user 항목보다 먼저 쓰인다)" "      (same name as $Name in user — in that folder this entry is used before the user entry)") }
        break
      }
      'desktop:tls' { Write-Output (Tx "   ✅ 데스크톱 앱 설정 · $key · $url" "   ✅ desktop app settings · $key · $url"); break }
      default {
        if ($pr -eq 'no' -and $url -like 'http://*') { Write-Output (Tx "   ℹ️ $($r.Kind) · $key · $url — $McpPort 포트 http 지만 허브 안내가 안 왔다(허브가 아니거나 지금 안 닿음) · 그대로 둔다" "   ℹ️ $($r.Kind) · $key · $url — http on port $McpPort but no hub notice came back (not a hub, or not reachable now) · left as is") }
      }
    }
  }
  if (-not $Check) {
    $stamp = Get-Date -Format 'yyyyMMddHHmmss'
    foreach ($f in @($fix.Keys)) {
      try {
        Copy-Item -LiteralPath $f -Destination "$f.bak-hubtls-$stamp"
        $names = FixDesktop $f ([string[]]$fix[$f].ToArray())
        if (-not $names) { throw (Tx '고친 항목 없음' 'no entry fixed') }
        $toks = @("$names".Split(' ', [StringSplitOptions]::RemoveEmptyEntries))
        $keptN = @($toks | Where-Object { $_.StartsWith('!') } | ForEach-Object { $_.Substring(1) })
        $fixedN = @($toks | Where-Object { -not $_.StartsWith('!') })
        if ($keptN.Count -gt 0) {
          Write-Output (Tx "   ⚠️ 데스크톱 앱 설정 $(Show $f) · 항목 $($keptN -join ' ') — env 의 NODE_EXTRA_CA_CERTS 가 이미 다른 인증서 파일이라 그 항목은 건드리지 않았다(덮으면 그 CA 를 잃는다) → 그 파일과 $PemFwd 를 한 파일로 이어 그 값으로 · 주소를 $McpUrl 로 · --allow-http 빼기" "   ⚠️ desktop app settings $(Show $f) · entries $($keptN -join ' ') — env NODE_EXTRA_CA_CERTS is already another certificate file, so those entries were not touched (overwriting would lose that CA) → join that file and $PemFwd into one file and use it as the value · change the address to $McpUrl · remove --allow-http")
          $left = $true
        }
        if ($fixedN.Count -gt 0) {
          Write-Output (Tx "   ✅ 데스크톱 앱 설정 고침 — $(Show $f) · 항목 $($fixedN -join ' ') · 백업 $(Split-Path -Leaf $f).bak-hubtls-$stamp" "   ✅ Fixed the desktop app settings — $(Show $f) · entries $($fixedN -join ' ') · backup $(Split-Path -Leaf $f).bak-hubtls-$stamp")
          $deskChanged = $true
        }
      } catch {
        Write-Output (Tx "   ⚠️ 데스크톱 앱 설정을 못 고쳤다($($_.Exception.Message)) — $(Show $f)(원본 그대로) · 위 항목의 주소를 $McpUrl 로 · --allow-http 빼기 · env NODE_EXTRA_CA_CERTS = $PemFwd" "   ⚠️ Could not fix the desktop app settings ($($_.Exception.Message)) — $(Show $f) (original unchanged) · change the address of the entries above to $McpUrl · remove --allow-http · env NODE_EXTRA_CA_CERTS = $PemFwd")
        $left = $true
      }
    }
    # 데스크톱 앱 항목(mcp-remote)의 로그인 머리(K6) — 위에서 고친 주소 = $McpUrl 이라 그 주소로도 찾는다 · 파일마다 백업 한 번
    #   (위에서 이미 백업한 파일은 그 백업이 원본이다 — 다시 덮지 않는다 · 바꿀 게 없으면 새로 만든 백업은 지운다)
    foreach ($f in @($authFix.Keys)) {
      $bak = "$f.bak-hubtls-$stamp"
      $fresh = $false
      try {
        if (-not (Test-Path -LiteralPath $bak)) { Copy-Item -LiteralPath $f -Destination $bak; $fresh = $true }
        $names = DeskAuth $f $AuthMode ([string[]](@($McpUrl) + @($authFix[$f].ToArray())))
        if (-not $names) { throw (Tx '결과 없음' 'no result') }
        if ($names -eq '=') {
          if ($fresh) { Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue }
          Write-Output (Tx "   ✅ 데스크톱 앱 설정 · 로그인 머리 그대로(이미 그 꼴) — $(Show $f)" "   ✅ desktop app settings · sign-in header unchanged (already in that form) — $(Show $f)")
        } else {
          $deskChanged = $true
          $deskAuthChanged = $true
          if ($AuthMode -eq 'oauth') { Write-Output (Tx "   ✅ 데스크톱 앱 설정 — 로그인 머리(--header X-Hub-Auth:oauth)를 넣었다 — $(Show $f) · 항목 $names · 백업 $(Split-Path -Leaf $bak)" "   ✅ desktop app settings — added the sign-in header (--header X-Hub-Auth:oauth) — $(Show $f) · entries $names · backup $(Split-Path -Leaf $bak)") }
          else { Write-Output (Tx "   ✅ 데스크톱 앱 설정 — 로그인 머리(--header X-Hub-Auth)를 뺐다 — $(Show $f) · 항목 $names · 백업 $(Split-Path -Leaf $bak)" "   ✅ desktop app settings — removed the sign-in header (--header X-Hub-Auth) — $(Show $f) · entries $names · backup $(Split-Path -Leaf $bak)") }
        }
      } catch {
        if ($fresh) { Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue }
        Write-Output (Tx "   ⚠️ 데스크톱 앱 설정의 로그인 머리를 못 바꿨다 — $(Show $f)(원본 그대로) · 그 허브 항목 `"args`" 끝에 `"--header`", `"X-Hub-Auth:oauth`" 를 손으로 넣거나 뺀다" "   ⚠️ Could not change the sign-in header in the desktop app settings — $(Show $f) (original unchanged) · add or remove `"--header`", `"X-Hub-Auth:oauth`" at the end of that hub entry's `"args`" by hand")
        $left = $true
      }
    }
  }
  Write-Output (Tx "   본 자리: ~/.claude.json(user · local) · 저장소 .mcp.json $($nProj)곳(Claude Code 를 연 폴더 + 지금 폴더) · 데스크톱 앱 설정 $($nDesk)곳" "   Checked: ~/.claude.json (user · local) · repository .mcp.json in $($nProj) places (folders Claude Code opened + the current folder) · desktop app settings in $($nDesk) places")
  if ($left) {
    $Incomplete = $true
    Write-Output (Tx '   ⚠️ 표시가 쓰이는 옛 주소다 — 그 줄대로 고친다(옛 주소로는 허브 안내만 받는다)' '   ⚠️ The marked lines are old addresses in use — fix them as each line says (an old address only gets the hub notice)')
  } else { Write-Output (Tx '   쓰이는 옛 주소 없음' '   No old address in use') }

  Write-Output (Tx "6) https 로 닿는지 — $Hub/health" "6) Reachable over https? — $Hub/health")
  $checkCa = if ($Check) { $tmp } else { $Pem }
  $ErrorActionPreference = 'Continue'
  $health = & curl.exe -fsS -m 10 --cacert $checkCa "$Hub/health" 2>$null
  $ErrorActionPreference = 'Stop'
  if ($LASTEXITCODE -ne 0 -or -not ([string]$health).Contains('"tls":true')) { [Console]::Error.WriteLine((Tx '🔴 인증서로 https 허브에 닿지 못했다 — 지문 · 허브 주소를 확인한다' '🔴 Could not reach the https hub with the certificate — check the fingerprint · hub address')); exit 6 }

  if ($HelperCmd) {
    Write-Output (Tx "7) 기기 토큰으로 붙는지 — claude mcp list 의 $Name" "7) Connected with the device token? — $Name in claude mcp list")
    if (-not $Claude -and $DirectDone) { Write-Output (Tx "   ℹ️ claude CLI 가 없어 붙는지는 못 봤다 — ~/.claude.json 에 직접 썼다(위 4) · 다시 읽어 칸마다 확인) → Claude Code 를 다시 시작한 뒤 /mcp 의 $Name · setup-hub-tls.ps1 -Check 의 인증 칸 = headersHelper" "   ℹ️ No claude CLI, so the connection was not checked — wrote ~/.claude.json directly (4) above · reread and checked field by field) → after restarting Claude Code, $Name in /mcp · auth field of setup-hub-tls.ps1 -Check = headersHelper") }
    elseif (-not $Claude) { Write-Output (Tx '   ⚠️ claude CLI 가 없어 확인 못 함 — 위 줄대로 넣은 뒤 claude mcp list' '   ⚠️ No claude CLI, so it could not be checked — add it as the lines above say, then claude mcp list'); $Incomplete = $true }
    else {
      $prevCa = $env:NODE_EXTRA_CA_CERTS
      $env:NODE_EXTRA_CA_CERTS = $PemFwd
      $ErrorActionPreference = 'Continue'
      $line = @(& $Claude mcp list 2>$null | Where-Object { ([string]$_).Contains("${Name}:") }) | Select-Object -First 1
      $ErrorActionPreference = 'Stop'
      $env:NODE_EXTRA_CA_CERTS = $prevCa
      if ([string]$line -match '[Cc]onnected') { Write-Output "   ✅ $line" }
      else {
        $shownLine = if ($line) { $line } else { Tx '그 줄이 없다' 'no such line' }
        Write-Output (Tx "   ⚠️ 아직 안 붙는다 — $shownLine(Claude Code 를 다시 시작한 뒤 claude mcp list · 대시보드 접속 기기에서 이 머신의 기기 토큰을 본다)" "   ⚠️ Not connected yet — $shownLine (restart Claude Code, then claude mcp list · check this machine's device token in the dashboard's Devices)")
        $Incomplete = $true
      }
    }
  }

  Write-Output ''
  Write-Output (Tx "허브 CA 지문(SHA-256): $Got" "Hub CA fingerprint (SHA-256): $Got")
  if ($Check) {
    if ($Incomplete) { [Console]::Error.WriteLine((Tx '⚠️ 할 일이 남았다(위 ⚠️ 줄) — setup-hub-tls.ps1 로 고치거나 그 줄대로 손으로 한다' '⚠️ Work is left (⚠️ lines above) — fix it with setup-hub-tls.ps1 or by hand as those lines say')); exit 5 }
    Write-Output (Tx '✅ 이 머신의 허브 HTTPS 설정 끝 — 아무것도 안 바꿨다(-Check)' "✅ This machine's hub HTTPS setup is done — nothing was changed (-Check)")
    exit 0
  }
  $restart = if ($deskChanged) { Tx 'Claude Code 와 데스크톱 앱(트레이에서 완전히 종료)을' 'Claude Code and the desktop app (fully quit from the tray)' } else { Tx 'Claude Code 를' 'Claude Code' }
  # 데스크톱 설정은 이미 고쳤을 수 있다 — 5 로 끝나도 무엇을 다시 시작할지는 말한다
  if ($Incomplete) { [Console]::Error.WriteLine((Tx "⚠️ 설정을 다 쓰지 못했다 — 위 ⚠️ 줄대로 마저 한 뒤 $restart 다시 시작한다" "⚠️ Not all settings were written — finish as the ⚠️ lines above say, then restart $restart")); exit 5 }
  Write-Output (Tx "✅ 허브 HTTPS 설정 끝 — 인증서 $PemFwd · settings env NODE_EXTRA_CA_CERTS · MCP $Name = $McpUrl" "✅ Hub HTTPS setup done — certificate $PemFwd · settings env NODE_EXTRA_CA_CERTS · MCP $Name = $McpUrl")
  if ($HelperCmd -and $Pair) { Write-Output (Tx '✅ 짝짓기 끝 — 기기 토큰(30일 · 이 머신 주소에 묶임 · 머리 도우미) · 옛 기기 토큰이 있었다면 대시보드에서 회수한다' "✅ Pairing done — device token (30 days · bound to this machine's address · header helper) · if there was an old device token, revoke it in the dashboard") }
  if ($OAuth) {
    Write-Output (Tx "✅ MCP 로그인으로 옮김 — 다시 시작한 뒤 Claude Code 에서 /mcp → $Name → 인증(Authenticate) → 이 머신 브라우저에서 허브 로그인 · 허용" "✅ Moved to MCP sign-in — after the restart, in Claude Code /mcp → $Name → Authenticate → sign in to the hub in this machine's browser · allow")
    if (Test-Path -LiteralPath $DevTok) { Write-Output (Tx '   (짝짓기 기기 토큰 파일 · 도우미는 이제 안 쓴다 — 지워도 된다 · 그 기기 토큰은 대시보드 접속 기기에서 회수한다)' "   (the paired device token file · helper are no longer used — they may be deleted · revoke that device token in the dashboard's Devices)") }
    if ($deskAuthChanged) { Write-Output (Tx '   데스크톱 앱(채팅 · 로컬 에이전트 모드 — mcp-remote)도 — 다시 시작하면 이 머신 브라우저에 허브 로그인이 뜬다(같은 승인 화면 · 둘이 한 로그인을 나눈다)' "   The desktop app (chat · local agent mode — mcp-remote) too — after a restart, the hub sign-in opens in this machine's browser (same approval page · both share one sign-in)") }
  }
  if ($OAuthOff) { Write-Output (Tx '✅ 로그인 머리를 뺐다 — 로그인이 켜진 허브(HTTPS · 계정)엔 그래도 로그인이 있어야 한다(401 이면 Claude Code /mcp · 이미 받은 로그인을 지우려면 /mcp → Clear authentication)' '✅ Removed the sign-in header — a hub with sign-in on (HTTPS · account) still needs a sign-in (on 401, Claude Code /mcp · to clear a sign-in already received, /mcp → Clear authentication)') }
  Write-Output (Tx "ℹ️ 로그인 안내: $Hub/help/login" "ℹ️ Sign-in guide: $Hub/help/login")
  # 끝 줄 = 에이전트가 사람에게 그대로 옮길 한 줄(sh 판과 같은 글 · 같은 고르기 — CLAUDECODE · CLAUDE_CODE_ENTRYPOINT · CLAUDE_CODE_EXECPATH · 모르면 넷 다)
  $howRemote = Tx '데스크톱 앱에서 이 서버로 새 세션을 연다(앱만 다시 열면 원격의 Claude Code 프로세스가 옛 설정으로 남는다)' 'open a new session to this server in the desktop app (reopening only the app leaves the remote Claude Code process on the old settings)'
  $howDesktop = Tx '데스크톱 앱을 트레이에서 완전히 종료한 뒤 다시 연다' 'fully quit the desktop app from the tray, then open it again'
  $howVscode = Tx 'VS Code 창을 다시 연다(명령 팔레트 → Developer: Reload Window)' 'reload the VS Code window (Command Palette → Developer: Reload Window)'
  $howCli = Tx '터미널의 claude 를 끝내고(/exit) 다시 실행한다' 'quit claude in the terminal (/exit) and run it again'
  $howAll = Tx '터미널 CLI = claude 를 끝내고 다시 실행 · VS Code = 창 다시 열기 · 데스크톱 앱 = 트레이에서 완전히 종료 후 다시 · 데스크톱 앱 SSH 원격 = 이 서버로 새 세션(앱만 다시 열면 원격 프로세스가 남는다)' 'terminal CLI = quit claude and run it again · VS Code = reload the window · desktop app = fully quit from the tray, then open again · desktop app SSH remote = a new session to this server (reopening only the app leaves the remote process)'
  $ep = ''
  $ex = ([string]$env:CLAUDE_CODE_EXECPATH).Replace('\', '/')
  if ($env:CLAUDECODE -eq '1') {
    $ep = [string]$env:CLAUDE_CODE_ENTRYPOINT
    if ($ex -like '*/.claude/remote/ccd-cli/*') { $ep = 'remote' }
    elseif ($ep -eq 'claude-desktop' -and -not $ex -and (Test-Path -LiteralPath (Join-Path $Dir 'remote') -PathType Container)) { $ep = 'remote' }
  }
  $how = if ($ep -eq 'remote') { $howRemote }
    elseif (@('claude-desktop', 'claude-desktop-3p', 'local-agent') -contains $ep) { $howDesktop }
    elseif ($ep -eq 'claude-vscode') { $howVscode }
    elseif (@('cli', 'sdk-cli') -contains $ep) { $howCli }
    else { $howAll }
  if ($deskChanged -and $how -ne $howDesktop) { $how = "$how · $(Tx '데스크톱 앱(채팅)도 설정을 바꿨다 — 트레이에서 완전히 종료 후 다시' 'the desktop app (chat) settings changed too — fully quit it from the tray, then open again')" }
  $after = Tx '다시 시작한 뒤 허브 툴이 보이면 끝' 'done when the hub tools show up after the restart'
  if (-not $HelperCmd) { $after = "$after$(Tx "(안 보이면 /mcp → $Name → 인증 → 브라우저에서 허브 로그인 · [허용])" " (if not, /mcp → $Name → Authenticate → sign in to the hub in the browser · [Allow])")" }
  Write-Output (Tx "👉 사용자에게 전한다: 설정이 끝났습니다 — 이 기기의 Claude Code 를 다시 시작해 주세요: $how · $after · 허브 인증서 지문 $Got 이 허브 PC 의 값과 같은지 확인" "👉 Tell the user: Setup is done — please restart Claude Code on this device: $how · $after · check that the hub certificate fingerprint $Got matches the value on the hub PC")
  exit 0
} finally {
  Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
}
}
Main
