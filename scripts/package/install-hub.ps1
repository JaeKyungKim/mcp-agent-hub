# 개발자용 설치 내비게이터 — 허브 꾸러미를 이 Windows PC 에 까는 일을 명령 한 줄로(ADR-005 #3171 ③ 뒤 · 프리뷰 리포트 hub-dev-install-navigator #3346 · 11-28 소유자 "권고대로 시작").
#   오는 길(N1): 꾸러미를 만들 때 zip 옆에 같이 나온다(scripts/build-package.ts — 결과 = 폴더 · <이름>.zip · <이름>.zip.sha256 · install-hub.ps1) · 옮길 것 = 그중 셋(zip · sha256 · 이 파일)
#   실행: powershell -NoProfile -ExecutionPolicy Bypass -File .\install-hub.ps1            (처음 · 다시 · 판 올리기 모두 이 한 줄)
#         … -Check   상태만 본다(아무것도 안 바꾼다 · 로그 파일도 안 쓴다 — pm2 목록을 읽으면 pm2 데몬이 뜰 수는 있다)
#         … -Yes     묻는 곳마다 기본값(에이전트가 돌릴 때 · Enter 기다림 없음 · 일회용 코드를 화면에 안 보인다)
#   더(선택): -Lang ko|en · -Zip <파일> · -Into <풀 자리> · -Data · -Keys · -Logs <폴더> · -Lan | -Local · -PortMcp · -PortApi · -PortUi <포트> · -UpgradeFrom <옛 꾸러미 폴더>
#
# 단계(명세 04 절 · 0 ~ 15): 단계마다 확인 → 이미 됐으면 ✅ 건너뜀 → 아니면 까닭 + 할 일 + [Y/n](대문자 = Enter 기본 · 되돌리기 어려운 것 = N 기본)
#   0 꾸러미(zip · 도장 · OS — Node 없이) → 1 sha256 대조(다르면 멈춤 · 묻지 않는다) → 2 풀기(같은 도장이면 건너뜀 · 다른 폴더가 있으면 덮지 않는다)
#   → 3 Node(도장의 지원 목록 + N-API 하한 · 12-05 — 옛 도장은 ABI · 없거나 맞지 않으면 winget 에서 도장의 만든 판과 같은 큰 판의 최신 판 · 이름 = OpenJS.NodeJS.<큰 판> › LTS › NodeJS · N2 · 12-02 Q4) → 4 openssl(인증서가 없을 때만 · 설치기와 같은 검사 tools/make-hub-tls.cjs
#   --check-openssl · Git for Windows 를 winget 으로 · N3) → 5 pm2(pm2.cmd · npm.cmd — 실행 정책 피하기) → 6 이미 깔렸나(pm2 의 앱 · 어느 폴더 —
#   같은 이름의 다른 꾸러미 = 판 올리기 [Y/n] · 이 폴더 = 다시 띄우기 [y/N] · 그 밖 = 덮지 않고 멈춤) → 7 꼴(새 설치만 · 이 PC 만 / LAN)
#   → 8 node install.cjs --yes …(줄 그대로 보인다 · 종료 코드 뜻) → 9 로그온 띄우기(사용자 Run 키 = pm2 resurrect · N4) → 10 방화벽 안내(LAN)
#   → 11 이 PC 의 Claude Code(로컬 허브 평문 4001 에서 받은 setup-hub-tls.ps1 -TrustBrowser · 확인 = -Check) → 12 첫 계정(LAN · /setup · 코드 · N5)
#   → 13 첫 MCP 로그인(LAN · 첫 기기 코드) → 14 확인(/health · pm2 · 꾸러미 규칙 · 설정 -Check) → 15 요약
# 새로 깐 Node · Git · pm2 는 레지스트리의 PATH 를 다시 읽어 같은 창에서 이어 간다.
# ⛔ 규칙을 다시 짜지 않는다 — 설치 규칙 = install.cjs(그대로 부른다 · 검사는 그 파일 · start.cjs 의 내보내기를 node 로 부른다) · ~/.claude = 설정 스크립트만 고친다.
# ⛔ pm2 restart 를 쓰지 않는다 · 다른 폴더의 mcp-hub · hub-ui 를 덮지 않는다(설치기 규칙 그대로).
# ⛔ 일회용 코드(키 폴더 setup-code.txt) · 첫 기기 코드(device-code.txt)는 **화면에만**(Write-Host) — 로그 파일 · 요약 줄 · -Yes · 화면 아님(출력을 받는 쪽)엔 안 싣는다.
# 로그 = 이 파일 옆 install-hub.log(코드 없음 · -Check 면 안 쓴다).
# 종료: 0 끝(-Check = 할 일 없음) · 1 단계 실패(설치기 1 · winget · npm · 풀기) · 2 꾸러미(zip · sha256 · 도장) · 인자 · 설치기 2 · 3 거절(다른 허브 · 폴더 ·
#       설치기 3) · 4 앞 조건(Node · openssl · pm2 를 깔지 않음 · winget 없음 · Windows PowerShell 5.1 아님 · 설치기 4) · 5 끝났지만 할 일이 남음(⚠️ 줄 ·
#       -Check 면 할 일이 있다 · 풀기 · 판 올리기를 안 함). PowerShell 이 모르는 인자는 PowerShell 이 1 로 끝낸다.
# 글 언어(D19): -Lang › HUB_SCRIPT_LANG(설정 스크립트와 같은 이름) › 깔린 허브의 언어(꾸러미 .env 의 HUB_LANG — 이 폴더의 꾸러미 › -UpgradeFrom › pm2 dump 가
#   가리키는 꾸러미 폴더 · 12-07 소유자 "설치 때 고른 언어") › Windows 표시 언어(한국어면 ko · 아니면 en) — 설치기 install.cjs 에도 HUB_SCRIPT_LANG 으로
#   넘긴다(12-05 · 1c · 새 설치면 그 언어가 꾸러미 .env 의 HUB_LANG = 허브 언어).
# 시험용 바꿔 끼울 자리(env · 진짜 레지스트리 · 브라우저를 시험에서 부르지 않게 — test/package-navigator.test.ts):
#   HUB_NAV_PATH_FILE  레지스트리 PATH 대신 이 파일의 글(; 로 나눈 폴더들)을 "새로 읽은 PATH" 로
#   HUB_NAV_RUN_FILE   사용자 Run 키 대신 이 JSON 파일(이름 → 명령)
#   HUB_NAV_OPEN       주소를 여는 명령(인자 = 주소 · none = 안 연다) — 없으면 Start-Process
#   HUB_NAV_TTY=1      출력을 받는 쪽이어도 사람이 화면 앞에 있다고 본다(코드를 보이고 Enter 를 기다린다)
#   winget · npm · pm2 · node = PATH 에서 찾는다(시험 = PATH 맨 앞의 가짜 .cmd) · 설정 스크립트 env(HUB_SETUP_HOME · HUB_SETUP_CLAUDE · HUB_TRUST_CMD …)는 그대로 넘긴다.
[CmdletBinding(PositionalBinding = $false)]
param(
  [switch]$Check, [switch]$Yes, [string]$Lang = '',
  [string]$Zip = '', [string]$Into = '',
  [string]$Data = '', [string]$Keys = '', [string]$Logs = '',
  [switch]$Lan, [switch]$Local,
  [string]$PortMcp = '', [string]$PortApi = '', [string]$PortUi = '',
  [string]$UpgradeFrom = ''
)
# ⛔ 잘림 방지(setup-hub-tls.ps1 과 같은 꼴): param 뒤 본문 전체를 Main 으로 감싸 맨 끝 줄에서만 부른다 — 옮기다 끊긴 파일은 아무것도 안 한다.
#    본문은 들여쓰지 않았다(here-string 이 바뀌지 않게) · $script: 를 쓰지 않는다(스코프가 한 칸 안쪽 — 함께 고치는 값은 $St 표에).
function Main {
$ErrorActionPreference = 'Stop'
# PowerShell 7 창에서 부르면 이 Windows PowerShell 5.1 이 PS7 의 모듈 자리(PSModulePath)를 물려받아 5.1 용 모듈을 못 싣는다(Get-FileHash 가 없다고
# 멈춘다 — 12-02 CI 러너의 pwsh 에서 실측 · PS7 창에서 돌린 사람도 같다) → 이 창에서만 PS7 자리를 걷는다(5.1 자리는 그대로 · 자식에게도 이 값이 간다)
if ($PSVersionTable.PSEdition -eq 'Desktop' -and $env:PSModulePath) {
  $env:PSModulePath = (($env:PSModulePath -split ';') | Where-Object { $_ -and $_ -notmatch '[\\/]PowerShell[\\/]7|[\\/]Documents[\\/]PowerShell[\\/]Modules|[\\/]Program Files[\\/]PowerShell[\\/]Modules' }) -join ';'
}
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # node · 설정 스크립트의 UTF-8 출력을 그대로 읽는다 · 한글이 깨지지 않게
$OutputEncoding = New-Object Text.UTF8Encoding($false)
$Utf8NoBom = New-Object Text.UTF8Encoding($false)

# 이 파일과 짝인 꾸러미 이름 — 꾸러미를 만들 때 scripts/build-package.ts 가 이 자리를 바꾼다(모양으로 본다 · 글자 비교는 그 글자도 바뀐다)
$PkgName = '__HUB_PKG_NAME__'
$Here = $PSScriptRoot

# ─── 글 언어 ─────────────────────────────────────────
# 깔린 허브의 언어 = 꾸러미 .env 의 HUB_LANG(설치 때 고른 언어 · 12-07 소유자) — 이 폴더의 꾸러미(다시 돌리기) › -UpgradeFrom › pm2 dump 의 앱 폴더 중
# 꾸러미 도장이 있는 곳(판 올리기 — 옛 폴더) · 값이 갈리면 안 고른다 · pm2 dump 는 파일로만 읽는다(pm2 를 부르면 데몬이 뜬다)
function EnvLang([string]$dir) {
  if (-not $dir) { return '' }
  $f = Join-Path $dir '.env'
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { return '' }
  $v = ''
  foreach ($line in [IO.File]::ReadAllLines($f)) { if ($line -match '^HUB_LANG=(.*)$') { $v = $Matches[1].Trim().ToLowerInvariant() } }
  if ($v -ceq 'ko' -or $v -ceq 'en') { return $v }
  return ''
}
function HubLang {
  $name = if ($Zip) { [IO.Path]::GetFileNameWithoutExtension($Zip) } elseif ($PkgName -notlike '__*__') { $PkgName } else { '' }
  $into = if ($Into) { $Into } else { $Here }
  if ($name) { $v = EnvLang (Join-Path $into $name); if ($v) { return $v } }
  if ($UpgradeFrom) { $v = EnvLang $UpgradeFrom; if ($v) { return $v } }
  $pm2Home = if ($env:PM2_HOME) { $env:PM2_HOME } else { Join-Path $env:USERPROFILE '.pm2' }
  $dump = Join-Path $pm2Home 'dump.pm2'
  if (-not (Test-Path -LiteralPath $dump -PathType Leaf)) { return '' }
  # PS 5.1 의 ConvertFrom-Json 은 파이프에서 배열을 한 덩어리로 낸다(@(… | ConvertFrom-Json) = 배열 하나를 든 배열) → 먼저 받고 foreach 로 편다
  try { $parsed = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($dump)) } catch { return '' }
  $dirs = @(@(foreach ($a in @($parsed)) { "$($a.pm_cwd)" }) | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'stamp.json') -PathType Leaf) } | Sort-Object -Unique)
  $vals = @($dirs | ForEach-Object { EnvLang $_ } | Where-Object { $_ } | Sort-Object -Unique)
  if ($vals.Count -eq 1) { return $vals[0] }
  return ''
}
$envLang = "$env:HUB_SCRIPT_LANG".Trim().ToLowerInvariant()
$L = if ($Lang) { $Lang.ToLowerInvariant() } elseif ($envLang -eq 'ko' -or $envLang -eq 'en') { $envLang } else { HubLang }
if (-not $L) { $L = if ((Get-UICulture).TwoLetterISOLanguageName -eq 'ko') { 'ko' } else { 'en' } }
if ($L -cne 'ko' -and $L -cne 'en') { [Console]::Error.WriteLine("-Lang 은 ko | en — $Lang"); exit 2 }
function T([string]$ko, [string]$en) { if ($L -ceq 'ko') { $ko } else { $en } }
# 설치기(install.cjs) · 상태 읽기(node -) · 설정 스크립트가 같은 언어로 — 이 프로세스의 env 라 내비게이터가 끝나면 사라진다(12-05 · 공개 계획 1c).
# 새 설치면 설치기가 이 언어를 꾸러미 .env 의 HUB_LANG(허브 언어)으로 쓴다(P3)
$env:HUB_SCRIPT_LANG = $L
$Tty = ($env:HUB_NAV_TTY -eq '1') -or (-not [Console]::IsInputRedirected -and -not [Console]::IsOutputRedirected)
$ShowCodes = $Tty -and -not $Yes -and -not $Check
$St = @{ Log = $null; Left = (New-Object Collections.ArrayList); Todo = (New-Object Collections.ArrayList); Pkg = $null; Node = $null; Pm2 = $null; State = $null; Cc = $false; Account = $false; Mode = ''; Lan = $false }

# ─── 출력 · 로그 ─────────────────────────────────────
function Log([string]$s) {
  if (-not $St.Log) { return }
  try { [IO.File]::AppendAllText($St.Log, ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $s + "`n"), $Utf8NoBom) } catch { $St.Log = $null }
}
function Say([string]$s = '') { Write-Host $s; Log $s }
function Head([string]$mark, [int]$n, [string]$msg) { Say ('{0} {1,2} {2} — {3}' -f $mark, $n, (StepName $n), $msg) }
# 남은 것 — Left = ⚠️ 아직 안 됐다(종료 5) · Todo = ➡️ 사람이 이어서 할 일(된 설치 · 종료 그대로)
function Left([int]$n, [string]$msg) { [void]$St.Left.Add(('{0,2} {1} — {2}' -f $n, (StepName $n), $msg)) }
function Todo([int]$n, [string]$msg) { [void]$St.Todo.Add(('{0,2} {1} — {2}' -f $n, (StepName $n), $msg)) }
function StepName([int]$n) {
  $ko = @('꾸러미', '대조', '풀기', 'Node', 'openssl', 'pm2', '이미 깔렸나', '설치 꼴', '설치', '로그온 띄우기', '방화벽', '이 PC 의 Claude Code', '첫 계정', '첫 MCP 로그인', '확인', '요약')
  $en = @('Package', 'Verify', 'Extract', 'Node', 'openssl', 'pm2', 'Installed?', 'Install type', 'Install', 'Start at logon', 'Firewall', "This PC's Claude Code", 'First account', 'First MCP sign-in', 'Check', 'Summary')
  if ($L -ceq 'ko') { $ko[$n] } else { $en[$n] }
}
# ⛔ 코드는 이 함수로만 — 화면(Write-Host)에만 · Log 를 부르지 않는다
function ShowSecret([string]$label, [string]$code) {
  $big = (($code.Trim().ToCharArray() | ForEach-Object { [string]$_ }) -join ' ')
  Write-Host ''
  Write-Host '    ════════════════════════════════════════'
  Write-Host "      $label"
  Write-Host ''
  Write-Host "         $big" -ForegroundColor Yellow
  Write-Host ''
  Write-Host '    ════════════════════════════════════════'
  Write-Host ''
}
function Ask([string]$q, [bool]$def) {
  $hint = if ($def) { '[Y/n]' } else { '[y/N]' }
  $dl = if ($def) { 'Y' } else { 'N' }
  if ($Yes) { Say "   ? $q $hint → $dl (-Yes)"; return $def }
  $r = $def
  $echo = [Console]::IsInputRedirected   # 받은 답이 화면에 안 찍힌다(시험 · 파이프) — 고른 답을 그 줄에 적는다
  for ($i = 0; $i -lt 3; $i++) {
    Write-Host -NoNewline "   ? $q $hint "
    $a = [Console]::In.ReadLine()
    if ($null -eq $a) { $r = $def; break }
    $a = $a.Trim()
    if ($a -eq '') { $r = $def; break }
    if ($a -match '^(y|yes|예|네|응|ㅇ)$') { $r = $true; break }
    if ($a -match '^(n|no|아니오|아니요|아니|ㄴ)$') { $r = $false; break }
    Write-Host $(if ($echo) { "$a" } else { '' })
    Write-Host (T '     y 또는 n' '     y or n')
  }
  $rl = if ($r) { 'Y' } else { 'N' }
  if ($echo) { Write-Host "→ $rl" } elseif ($null -eq $a -or $a -eq '') { Write-Host "     → $rl" }
  Log "   ? $q $hint → $rl"
  return $r
}
function WaitEnter([string]$q) {
  if (-not $ShowCodes) { return $false }
  Write-Host -NoNewline "   ⏎ $q "
  [void][Console]::In.ReadLine()
  Write-Host ''
  Log "   ⏎ $q"
  return $true
}
function OpenUrl([string]$url) {
  if ($env:HUB_NAV_OPEN -eq 'none') { return }
  try {
    if ($env:HUB_NAV_OPEN) { [void](Native $env:HUB_NAV_OPEN @($url)) } else { Start-Process $url }
    Say ('     ' + (T "브라우저로 열었다: $url" "Opened in the browser: $url"))
  } catch { Say ('     ' + (T "브라우저를 못 열었다 — 손으로: $url" "Could not open the browser — open by hand: $url")) }
}
# 멈춘다 — 까닭 줄은 부른 쪽이 이미 찍었다 · 남은 할 일 · 로그 자리
function Finish([int]$code) {
  Say ''
  # 위 단계의 ➡️ · ⚠️ 를 한곳에 다시 모은다 — 머리가 없으면 같은 줄이 두 번 나온 것처럼 보였다(12-05 실기기)
  if ($St.Todo.Count -or $St.Left.Count) { Say (T '남은 일 — 위 단계에서 모음:' 'Still to do — gathered from the steps above:') }
  foreach ($x in $St.Todo) { Say ('➡️ ' + $x) }
  foreach ($x in $St.Left) { Say ('⚠️ ' + $x) }
  $what = switch ($code) {
    0 { T '끝' 'Done' }
    1 { T '단계 실패 — 위 🔴 줄의 까닭을 고친 뒤 이 스크립트를 다시(된 단계는 건너뛴다)' 'A step failed — fix the cause in the 🔴 line above, then run this script again (done steps are skipped)' }
    2 { T '꾸러미 · 인자 문제 — 위 🔴 줄대로' 'Package · argument problem — see the 🔴 line above' }
    3 { T '거절 — 아무것도 덮지 않았다(위 🔴 줄)' 'Refused — nothing was overwritten (🔴 line above)' }
    4 { T '앞 조건이 없다 — 위 🔴 줄대로 깐 뒤 이 스크립트를 다시(새 창이 아니어도 된다)' 'A prerequisite is missing — install it as the 🔴 line above says, then run this script again' }
    5 { T '할 일이 남았다(위 ⚠️ 줄) — 한 뒤 이 스크립트를 다시' 'Work is left (⚠️ lines above) — do it, then run this script again' }
  }
  Say ("$(if ($code -eq 0) { '✅' } elseif ($code -eq 5) { '⚠️' } else { '🔴' }) " + (T "종료 $code — $what" "exit $code — $what"))
  if ($St.Log) { Say (T "로그: $($St.Log)" "Log: $($St.Log)") }
  exit $code
}
function Stop([int]$code, [int]$n, [string]$msg) { Head '🔴' $n $msg; Finish $code }

# ─── 명령 ────────────────────────────────────────────
# 셸 없이 부르고 표준 오류까지 한 줄씩 받는다(PowerShell 5.1 은 표준 오류를 오류 기록으로 감싼다 — 여기서만 Continue)
function Native([string]$exe, [string[]]$a, [switch]$Show) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $lines = New-Object Collections.ArrayList
  $code = 1
  try {
    & $exe @a 2>&1 | ForEach-Object { $t = "$_"; [void]$lines.Add($t); if ($Show) { Say ('    ' + $t) } }
    $code = $LASTEXITCODE
    if ($null -eq $code) { $code = 0 }
  } catch { [void]$lines.Add("$_"); if ($Show) { Say ('    ' + "$_") } }
  finally { $ErrorActionPreference = $prev }
  return @{ Code = [int]$code; Lines = $lines }
}
function Last($r) { $x = @($r.Lines | Where-Object { "$_".Trim() }); if ($x.Count) { "$($x[-1])".Trim() } else { '' } }
function Find([string]$name) { $c = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $c.Source } else { $null } }
function ArgLine([string[]]$a) { ($a | ForEach-Object { if ($_ -match '[\s"]') { '"' + $_ + '"' } else { $_ } }) -join ' ' }
# 새로 깐 것이 같은 창에서 보이게 — 레지스트리(기계 · 사용자)의 PATH 를 다시 읽는다.
#   -Front = 깐 직후(레지스트리 것을 앞에 — 방금 깐 판이 이긴다) · 없으면 = 시작할 때(이 창에 없는 것만 뒤에 — 이 창의 차례는 그대로).
#   시작할 때도 읽는 까닭: 앞 실행이 깐 Node · pm2 는 그 스크립트 안에서만 보였다 — 같은 창에서 다시 돌리면 창의 PATH 는 옛것이다(손 확인 11-28 ·
#   다시 돌릴 때마다 pm2 를 또 깔고 -Check 가 "pm2 없음" 이라 했다)
function RefreshPath([switch]$Front) {
  $reg = if ($env:HUB_NAV_PATH_FILE) {
    if (Test-Path -LiteralPath $env:HUB_NAV_PATH_FILE) { [IO.File]::ReadAllText($env:HUB_NAV_PATH_FILE).Trim() } else { '' }
  } else { [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
  $seen = @{}
  $parts = New-Object Collections.ArrayList
  $order = if ($Front) { @($reg -split ';') + @("$env:Path" -split ';') } else { @("$env:Path" -split ';') + @($reg -split ';') }
  foreach ($p in $order) {
    $t = [Environment]::ExpandEnvironmentVariables("$p".Trim())
    $k = $t.TrimEnd('\').ToLowerInvariant()
    if ($t -and -not $seen.ContainsKey($k)) { $seen[$k] = 1; [void]$parts.Add($t) }
  }
  $env:Path = $parts -join ';'
}

# node 로 꾸러미의 검사를 부른다(start.cjs · install.cjs 의 내보내기 — 규칙을 다시 짜지 않는다) · 값은 env 로 · 결과는 JSON 한 줄
$NodeJs = @'
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const pkg = process.env.NAV_PKG;
const op = process.env.NAV_OP;
const out = (o) => process.stdout.write(JSON.stringify(o));
const S = require(path.join(pkg, 'start.cjs'));
const I = require(path.join(pkg, 'install.cjs'));
const rs = S.readStamp(pkg);
const envOf = (dir) => S.loadEnv(path.join(dir, '.env'));
const KEEP = I.OURS.concat(['HUB_TLS_DIR', 'DB_PATH']);
const pick = (e) => (e ? Object.fromEntries(KEEP.filter((k) => e[k]).map((k) => [k, e[k]])) : null);
// 꾸러미 이름 꼴(<이름>-<판>-<짧은 커밋>[-dirty]-<OS> — build-package.ts packageName) — 도장을 못 읽어도 옛 꾸러미 폴더였는지 가른다
//   (12-01 ④ 실기기: 옛 폴더를 지운 뒤 새 꾸러미를 돌리니 "같은 이름의 꾸러미 폴더가 아니다" 로 잘못 안내했다 · 실행 폴더 같은 다른 이름은 그대로)
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pkgLike = (dir) => !!rs.stamp && new RegExp(`^${esc(rs.stamp.name)}-.+-[0-9a-f]{7}(-dirty)?-${esc(rs.stamp.os)}$`, 'i').test(path.basename(path.resolve(dir)));
function owner(dir) {
  if (!dir) return null;
  const same = S.inside(dir, pkg) && S.inside(pkg, dir);
  const r = S.readStamp(dir);
  if (r.problem) return { dir, pkg: false, same, sameName: false, pkgLike: pkgLike(dir), gone: !fs.existsSync(dir) };
  const sameName = !!rs.stamp && r.stamp.name === rs.stamp.name;
  return { dir, pkg: true, same, sameName, version: r.stamp.version, commit: r.stamp.commit, env: sameName ? pick(envOf(dir)) : null };
}
// 저장된 pm2 목록(dump.pm2 — 파일로만 · pm2 를 부르지 않는다)의 허브 폴더 — 지금 목록이 비었을 때(로그온 띄우기 없이 다시 켠 PC · pm2 kill 뒤)
//   옛 꾸러미를 찾는 단서(12-08 설치 꾸러미 리뷰 I4: 빈 목록이면 새 설치로 가서 옛 .env(LAN · 포트)를 안 잇고 · 다른 자리를 썼던 설치면 빈 DB · 새 CA 가 생겼다)
function savedOwner() {
  const home = process.env.PM2_HOME || path.join(require('os').homedir(), '.pm2');
  let apps;
  try {
    apps = JSON.parse(fs.readFileSync(path.join(home, 'dump.pm2'), 'utf8'));
  } catch {
    return null;
  }
  if (!Array.isArray(apps)) return null;
  const a = apps.find((x) => x && x.name === 'mcp-hub' && x.pm_cwd) || apps.find((x) => x && x.name === 'hub-ui' && x.pm_cwd);
  return a ? owner(String(a.pm_cwd)) : null;
}
async function main() {
  if (op === 'state') {
    const env = envOf(pkg);
    const pm2 = { bin: I.onPath('pm2') };
    if (pm2.bin) {
      try {
        Object.assign(pm2, I.pm2States(pm2.bin));
      } catch (e) {
        pm2.error = String((e && e.message) || e);
      }
    }
    const owners = { hub: pm2.cwd ? owner(pm2.cwd.hub) : null, ui: pm2.cwd ? owner(pm2.cwd.ui) : null };
    const from = pick(env) || (owners.hub && owners.hub.env) || (owners.ui && owners.ui.env) || {};
    const d = I.defaultPlaces(process.env);
    const data = from.HUB_DATA_DIR || process.env.NAV_DATA || d.data;
    const keys = from.HUB_KEYS_DIR || process.env.NAV_KEYS || d.keys;
    const tls = from.HUB_TLS_DIR || path.join(data, 'tls');
    const have = ['ca.pem', 'hub.pem', 'hub.key'].filter((f) => fs.existsSync(path.join(tls, f)));
    const saved = (pm2.hub || 'none') === 'none' && (pm2.ui || 'none') === 'none' ? savedOwner() : null;
    return out({ problem: rs.problem || null, machine: rs.stamp ? S.machineProblem(rs.stamp) : null, envFile: env !== null, env: pick(env), defaults: d, data, keys, tls, have, pm2, owners, saved });
  }
  if (op === 'verify') {
    const bad = rs.stamp ? I.verifyFiles(pkg, rs.stamp) : ['stamp'];
    return out({ bad: bad.length, first: bad.slice(0, 3), settings: S.settingsProblem(envOf(pkg) || {}, pkg), machine: rs.stamp ? S.machineProblem(rs.stamp) : rs.problem });
  }
  if (op === 'health') {
    try {
      const r = await fetch(`https://127.0.0.1:${process.env.NAV_PORT}/health`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      return out({ status: r.status, commit: j.commit, boot: j.boot, tls: j.tls, version: j.version, san: j.tls_san || null });
    } catch (e) {
      return out({ error: String((e && e.cause && e.cause.code) || (e && e.message) || e) });
    }
  }
  if (op === 'lanips') {
    const { X509Certificate } = require('crypto');
    const san = new X509Certificate(fs.readFileSync(path.join(process.env.NAV_TLS, 'hub.pem'))).subjectAltName || '';
    return out({ ips: [...san.matchAll(/IP Address:(\d+\.\d+\.\d+\.\d+)/g)].map((m) => m[1]).filter((ip) => !ip.startsWith('127.')) });
  }
  if (op === 'guide') {
    const port = Number(process.env.NAV_PORT);
    return new Promise((ok) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `${process.env.NAV_HOST}:${port}` }, timeout: 5000 }, (res) => {
        let b = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (b += c));
        res.on('end', () => {
          try {
            ok(out({ setup: JSON.parse(b).setup }));
          } catch {
            ok(out({ error: 'not json' }));
          }
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', (e) => ok(out({ error: String(e.message) })));
    });
  }
  return out({ error: `op ${op}` });
}
main().catch((e) => out({ error: String((e && e.message) || e) }));
'@
function NodeOp([string]$op, [hashtable]$vars = @{}) {
  $all = @{ NAV_OP = $op; NAV_PKG = $St.Pkg }
  foreach ($k in $vars.Keys) { $all[$k] = [string]$vars[$k] }
  $keep = @{}
  foreach ($k in $all.Keys) { $keep[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $(if ($all[$k]) { $all[$k] } else { $null })) }
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $o = ($NodeJs | & $St.Node - 2>$null) -join "`n" } finally {
    $ErrorActionPreference = $prev
    foreach ($k in $keep.Keys) { [Environment]::SetEnvironmentVariable($k, $keep[$k]) }
  }
  if (-not $o) { return $null }
  try { return ($o | ConvertFrom-Json) } catch { return $null }
}

# ─── 앞뒤 검사 ───────────────────────────────────────
if ($env:OS -ne 'Windows_NT' -or $PSVersionTable.PSVersion.Major -lt 5) {
  [Console]::Error.WriteLine((T '이 내비게이터는 Windows PowerShell 5.1 이상(Windows)용이다' 'This navigator is for Windows PowerShell 5.1+ (Windows)')); exit 4
}
foreach ($p in @(@('-PortMcp', $PortMcp), @('-PortApi', $PortApi), @('-PortUi', $PortUi))) {
  if ($p[1] -and ($p[1] -notmatch '^\d+$' -or [int]$p[1] -lt 1 -or [int]$p[1] -gt 65535)) { [Console]::Error.WriteLine((T "$($p[0]) 는 1 ~ 65535" "$($p[0]) must be 1 - 65535")); exit 2 }
}
if ($Lan -and $Local) { [Console]::Error.WriteLine((T '-Lan 과 -Local 은 하나만' 'Only one of -Lan · -Local')); exit 2 }
$full = { param([string]$p) if (-not $p) { '' } elseif ([IO.Path]::IsPathRooted($p)) { [IO.Path]::GetFullPath($p) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location).Path $p)) } }
if (-not $Check) {
  $St.Log = Join-Path $Here 'install-hub.log'
  Log ('──── install-hub.ps1 ' + $(if ($Yes) { '-Yes ' } else { '' }) + "(lang $L) · $Here")
}
Say (T "MCP Agent Hub 설치 내비게이터$(if ($Check) { ' — 점검만(-Check · 아무것도 안 바꾼다)' }) · $Here" "MCP Agent Hub install navigator$(if ($Check) { ' — check only (-Check · changes nothing)' }) · $Here")
RefreshPath   # 앞 실행이 깐 Node · Git · pm2 를 이 창(옛 PATH)에서도 — 이 창에 없는 폴더만 뒤에 더한다

# ─── 0 꾸러미 ────────────────────────────────────────
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zipPath = ''
if ($Zip) { $zipPath = & $full $Zip }
elseif ($PkgName -notlike '__*__') { $zipPath = Join-Path $Here "$PkgName.zip" }
else {
  $zs = @(Get-ChildItem -LiteralPath $Here -Filter 'mcphub-*.zip' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
  if ($zs.Count -gt 0) { $zipPath = $zs[0].FullName }
  if ($zs.Count -gt 1) { Say ('   ' + (T "zip 이 여럿이다 — 가장 새 파일 $($zs[0].Name) 를 쓴다(-Zip 로 고른다)" "Several zips — using the newest $($zs[0].Name) (pick with -Zip)")) }
}
if (-not $zipPath -or -not (Test-Path -LiteralPath $zipPath -PathType Leaf)) {
  $want = if ($PkgName -notlike '__*__') { "$PkgName.zip" } else { 'mcphub-<판>-<커밋>-win32-x64.zip' }
  Stop 2 0 (T "꾸러미 압축이 없다 — $want · 그 .zip.sha256 · install-hub.ps1 셋을 같은 폴더에 두고 거기서(지금 $Here)" "No package zip — put $want · its .zip.sha256 · install-hub.ps1 in one folder and run there (now $Here)")
}
$top = [IO.Path]::GetFileNameWithoutExtension($zipPath)
$stampText = $null
$maxEntry = 0
try {
  $za = [IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $e = $za.GetEntry("$top/stamp.json")
    if ($e) { $sr = New-Object IO.StreamReader($e.Open(), $Utf8NoBom); try { $stampText = $sr.ReadToEnd() } finally { $sr.Dispose() } }
    foreach ($x in $za.Entries) { if ($x.FullName.Length -gt $maxEntry) { $maxEntry = $x.FullName.Length } }
  } finally { $za.Dispose() }
} catch { Stop 2 0 (T "압축을 못 읽었다($zipPath) — 깨졌다 · 다시 옮길 것: $($_.Exception.Message)" "Could not read the zip ($zipPath) — broken · copy it again: $($_.Exception.Message)") }
$Stamp = $null
if ($stampText) { try { $Stamp = $stampText | ConvertFrom-Json } catch { $Stamp = $null } }
if (-not $Stamp -or "$($Stamp.commit)" -notmatch '^[0-9a-f]{40}$' -or -not $Stamp.node -or -not $Stamp.node.abi -or -not $Stamp.os) {
  Stop 2 0 (T "압축 안에 꾸러미 도장($top/stamp.json)이 없거나 깨졌다 — 꾸러미 압축이 아니다" "No valid package stamp ($top/stamp.json) in the zip — not a package zip")
}
$arch = switch ("$(if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE })".ToUpperInvariant()) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } 'X86' { 'ia32' } default { $_.ToLowerInvariant() } }
$c7 = "$($Stamp.commit)".Substring(0, 7)
$nodeWant = "$($Stamp.node.version)".TrimStart('v')
if ("$($Stamp.os)" -cne "win32-$arch") { Stop 4 0 (T "이 꾸러미는 $($Stamp.os) 용이다 — 이 PC = win32-$arch. 이 PC 의 꾸러미를 받을 것" "This package is for $($Stamp.os) — this PC = win32-$arch. Get the package for this PC") }
Head '✅' 0 ("$($Stamp.name) $($Stamp.version) · $c7$(if ($Stamp.dirty) { ' · dirty' }) · $($Stamp.os) · Node $($Stamp.node.version)(ABI $($Stamp.node.abi)) — $zipPath")

# ─── 1 대조 ──────────────────────────────────────────
$shaFile = "$zipPath.sha256"
if (-not (Test-Path -LiteralPath $shaFile -PathType Leaf)) { Stop 2 1 (T "옆에 $([IO.Path]::GetFileName($shaFile)) 가 없다 — zip 과 함께 옮길 것(대조 없이 풀지 않는다)" "No $([IO.Path]::GetFileName($shaFile)) next to it — copy it with the zip (no extracting without the check)") }
$shaWant = ([regex]::Match([IO.File]::ReadAllText($shaFile), '\b[0-9a-fA-F]{64}\b')).Value.ToLowerInvariant()
$shaGot = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
if (-not $shaWant -or $shaGot -cne $shaWant) {
  Stop 2 1 (T "sha256 이 다르다(압축 $($shaGot.Substring(0, 12))… · 적힌 값 $(if ($shaWant) { $shaWant.Substring(0, 12) + '…' } else { '없음' })) — 옮기다 깨졌거나 다른 판이다 · 셋을 다시 옮길 것(아무것도 풀지 않았다)" "sha256 differs (zip $($shaGot.Substring(0, 12))… · recorded $(if ($shaWant) { $shaWant.Substring(0, 12) + '…' } else { 'none' })) — broken in transfer or another version · copy the three files again (nothing extracted)")
}
Head '✅' 1 ("sha256 $($shaGot.Substring(0, 12))… = $([IO.Path]::GetFileName($shaFile))")

# ─── 2 풀기 ──────────────────────────────────────────
$intoDir = if ($Into) { & $full $Into } else { $Here }
$St.Pkg = Join-Path $intoDir $top
$extracted = $false
if (Test-Path -LiteralPath $St.Pkg) {
  $have = Join-Path $St.Pkg 'stamp.json'
  $same = (Test-Path -LiteralPath $have -PathType Leaf) -and ([IO.File]::ReadAllText($have, $Utf8NoBom) -ceq $stampText)
  if (-not $same) { Stop 3 2 (T "$($St.Pkg) 가 이미 있는데 도장이 이 압축과 다르다(또는 없다) — 덮지 않는다(설치된 폴더가 아니면 지우거나 -Into 로 다른 자리)" "$($St.Pkg) already exists but its stamp differs from this zip (or is missing) — not overwriting (delete it if it is not an installed folder, or use -Into)") }
  $extracted = $true
  Head '✅' 2 (T "이미 풀었다(도장 같음) $($St.Pkg)" "Already extracted (same stamp) $($St.Pkg)")
} else {
  $longest = $intoDir.TrimEnd('\').Length + 1 + $maxEntry
  if ($longest -ge 250) { Say ('   ' + (T "⚠️ 가장 긴 파일 자리가 $longest 자 — Windows 의 260 자 한도에 가깝다(풀다 실패하면 -Into C:\mcphub 처럼 짧은 자리)" "⚠️ The longest file path would be $longest chars — close to the Windows 260 limit (if extracting fails, use a short place like -Into C:\mcphub)")) }
  if ($Check) {
    Head '⚠️' 2 (T "아직 안 풀었다 → $($St.Pkg)" "Not extracted yet → $($St.Pkg)"); Left 2 (T '풀기(이 스크립트를 -Check 없이)' 'extract (run this script without -Check)')
  } else {
    Head '➡️' 2 (T "아직 안 풀었다 → $($St.Pkg)" "Not extracted yet → $($St.Pkg)")
    if (-not (Ask (T '풀까요?' 'Extract?') $true)) { Head '⚠️' 2 (T '풀지 않았다 — 끝(다시 돌리면 이어 간다)' 'Not extracted — stopping (run again to continue)'); Left 2 (T '풀기' 'extract'); Finish 5 }
    $tmp = Join-Path $intoDir (".$top.partial-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
    try {
      [void](New-Item -ItemType Directory -Force -Path $tmp)
      [IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $tmp)
      Move-Item -LiteralPath (Join-Path $tmp $top) -Destination $St.Pkg
    } catch {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
      Stop 1 2 (T "풀기 실패: $($_.Exception.Message) — 자리가 길면 -Into C:\mcphub 처럼 짧은 자리" "Extract failed: $($_.Exception.Message) — if the path is long, use a short place like -Into C:\mcphub")
    }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    $extracted = $true
    Head '✅' 2 (T "풀었다 $($St.Pkg)" "Extracted $($St.Pkg)")
  }
}

# ─── 3 Node ──────────────────────────────────────────
$msi = "https://nodejs.org/dist/v$nodeWant/node-v$nodeWant-$arch.msi"
function NodeNow {
  $n = Find 'node'
  if (-not $n) { return @{ Path = $null; V = ''; Abi = ''; Napi = '' } }
  return @{ Path = $n; V = (Last (Native $n @('-v'))); Abi = (Last (Native $n @('-p', 'process.versions.modules'))); Napi = (Last (Native $n @('-p', 'process.versions.napi'))) }
}
# 이 PC 의 Node 가 꾸러미에 맞나 — ⭐ 정본 = start.cjs machineProblem(같은 규칙 · 바꾸면 둘 다): 도장에 지원 목록(node.supported)이 있으면
# 큰 판 ∈ 목록 + N-API ≥ node.napiMin(12-05 · #3566 ② — better-sqlite3 13.x 는 N-API 라 한 .node 가 24 · 26 에서 돈다) · 없거나 꼴이 틀리면 ABI 가 같아야
$nodeSupported = @()
if ($Stamp.node.supported -is [array] -and @($Stamp.node.supported).Count -gt 0 -and -not (@($Stamp.node.supported) | Where-Object { -not ($_ -is [int] -or $_ -is [long]) -or $_ -le 0 })) {
  $nodeSupported = @($Stamp.node.supported | ForEach-Object { [int]$_ } | Sort-Object)
}
$napiMin = if ("$($Stamp.node.napiMin)" -match '^\d+$') { [int]"$($Stamp.node.napiMin)" } else { 0 }
function NodeFits($nn) {
  if (-not $nn.Path) { return $false }
  if ($nodeSupported.Count -gt 0) {
    $m = if ("$($nn.V)" -match '^v?(\d+)\.') { [int]$Matches[1] } else { -1 }
    $p = if ("$($nn.Napi)" -match '^\d+$') { [int]"$($nn.Napi)" } else { -1 }
    return ($nodeSupported -contains $m) -and ($p -ge $napiMin)
  }
  return "$($nn.Abi)" -ceq "$($Stamp.node.abi)"
}
$nodeRule = if ($nodeSupported.Count -gt 0) { ($nodeSupported | ForEach-Object { "$_.x" }) -join ' · ' } else { '' }
# winget 에서 도장의 만든 판과 같은 큰 판의 가장 새 판 — @{ Id; Version } · 없으면 $null(12-02 소유자 Q4 "같은 큰 판 최신 허용" — 같은 ABI 라 꾸러미가
# 그대로 뜨고 그동안 나온 보안 판을 받는다 · 깔 때는 지원 목록의 가장 새 판 = 만든 판 하나만 고른다). 이름 차례 = OpenJS.NodeJS.<큰 판> › OpenJS.NodeJS.LTS › OpenJS.NodeJS —
# LTS 이름은 최근 판 몇 개만 싣고, 큰 판이 거기서 밀려나면 제 이름(OpenJS.NodeJS.24 꼴)으로 옮겨진다(옛 차례 LTS › NodeJS 는 24 를 못 찾아 새 PC 에서 4 · #3514 04 ⑤)
function WingetNode([string]$wg, [int]$major) {
  foreach ($id in @("OpenJS.NodeJS.$major", 'OpenJS.NodeJS.LTS', 'OpenJS.NodeJS')) {
    $r = Native $wg @('show', '--id', $id, '-e', '--versions', '--source', 'winget', '--accept-source-agreements')
    if ($r.Code -ne 0) { continue }
    $vs = @($r.Lines | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^(\d+)\.\d+\.\d+$' -and [int]$Matches[1] -eq $major })
    if ($vs.Count -gt 0) { return @{ Id = $id; Version = [string]($vs | Sort-Object { [version]$_ } -Descending | Select-Object -First 1) } }
  }
  return $null
}
$nodeMajor = [int]("$nodeWant".Split('.')[0])
$nn = NodeNow
$nodeOk = NodeFits $nn
if ($nodeOk) { Head '✅' 3 "$($nn.V)(ABI $($nn.Abi)) — $($nn.Path)" }
else {
  $why = if (-not $nn.Path) { T 'Node 가 없다' 'Node is not installed' }
  elseif ($nodeRule) { T "Node $($nn.V)(N-API $($nn.Napi)) — 꾸러미는 Node $nodeRule 에서 돈다(만든 판 $($Stamp.node.version) · N-API $napiMin 이상)" "Node $($nn.V) (N-API $($nn.Napi)) — the package runs on Node $nodeRule (built with $($Stamp.node.version) · N-API $napiMin or newer)" }
  else { T "Node $($nn.V)(ABI $($nn.Abi)) — 꾸러미는 Node $($Stamp.node.version)(ABI $($Stamp.node.abi))로 만들었다(better-sqlite3 의 .node 는 ABI 마다 다르다)" "Node $($nn.V) (ABI $($nn.Abi)) — the package was built with Node $($Stamp.node.version) (ABI $($Stamp.node.abi)) (better-sqlite3's .node differs per ABI)" }
  if ($Check) { Head '⚠️' 3 $why; Left 3 (T "Node $nodeMajor.x(winget · 같은 큰 판의 최신 판 또는 $msi)" "Node $nodeMajor.x (winget · latest of the same major, or $msi)") }
  else {
    Head '➡️' 3 $why
    $wg = Find 'winget'
    if (-not $wg) { Stop 4 3 (T "winget 이 없다 — 공식 설치 파일 $msi 로 Node $nodeWant 을 깔고 이 스크립트를 다시" "winget is not available — install Node $nodeWant from $msi, then run this script again") }
    $w = WingetNode $wg $nodeMajor
    if (-not $w) { Stop 4 3 (T "winget 에 Node $nodeMajor.x 가 없다(OpenJS.NodeJS.$nodeMajor · LTS · NodeJS 모두 — 같은 큰 판만 받는다 · 다른 큰 판은 ABI 가 달라 꾸러미가 못 뜬다) — 공식 설치 파일 $msi 로 깔고 다시" "winget has no Node $nodeMajor.x (OpenJS.NodeJS.$nodeMajor · LTS · NodeJS — only the same major works · another major has a different ABI) — install from $msi, then run again") }
    $id = $w.Id
    if (-not (Ask (T "Node $($w.Version) 을 winget 으로 깔까요?($id · 꾸러미의 판 $nodeWant 과 같은 큰 판의 최신 판 · 관리자 승인 창이 한 번 뜬다 · winget 의 원본 · 꾸러미 약관을 받는다)" "Install Node $($w.Version) with winget? ($id · latest of the package's major $nodeWant · one admin prompt · accepts winget source · package agreements)") $true)) {
      Stop 4 3 (T "Node 를 깔지 않았다 — 공식 설치 파일 $msi 로 깔고 이 스크립트를 다시" "Node not installed — install from $msi, then run this script again")
    }
    $r = Native $wg @('install', '--id', $id, '--version', $w.Version, '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements') -Show
    RefreshPath -Front
    $nn = NodeNow
    if (-not (NodeFits $nn)) {
      Stop 4 3 (T "winget(종료 $($r.Code)) 뒤에도 Node 가 맞지 않다(지금 $(if ($nn.Path) { "$($nn.V) · $($nn.Path)" } else { '없음' })) — 새 창에서 node -v · where.exe node 를 보고, 다른 Node(nvm 등)가 앞서면 PATH 를 고친 뒤 다시" "Node still does not match after winget (exit $($r.Code)) (now $(if ($nn.Path) { "$($nn.V) · $($nn.Path)" } else { 'none' })) — check node -v · where.exe node in a new window; if another Node (nvm …) comes first, fix PATH and run again")
    }
    Head '✅' 3 (T "깔았다 $($nn.V)(ABI $($nn.Abi)) — $($nn.Path)" "Installed $($nn.V) (ABI $($nn.Abi)) — $($nn.Path)")
  }
}
$St.Node = $nn.Path
if ($Check -and -not ($extracted -and $nodeOk)) {
  foreach ($n in 4..14) { Head '➡️' $n (T '못 본다(풀기 · Node 가 먼저)' 'cannot check (extract · Node first)') }
  Finish 5
}
# pm2 데몬을 먼저 띄운다 — Start-Process(셸 실행)로 띄운 데몬은 이 창의 출력 파이프를 물려받지 않는다. node · cmd 를 거쳐 처음 뜬 데몬은
#   부른 쪽의 표준 출력 핸들까지 물려받아(Windows 핸들 상속), 에이전트의 셸 툴이 이 스크립트가 끝난 뒤에도 출력 끝을 못 본다(시험의 진짜 허브가 그랬다 ·
#   진짜 pm2 로는 재 보지 않았다 — 이미 떠 있으면 ping 만 한다)
# ⛔ -Wait 금지 — Windows PowerShell 의 -Wait 는 띄운 것의 자손까지 기다린다: ping 이 새로 띄운 데몬(끝나지 않는다)까지 기다려 여기서 멈췄다
#   (12-01 ④ 실기기 · 데몬이 없던 PC · 흉내 실측 -Wait 9.4초 대 WaitForExit 0.2초). ping 프로세스만 기다린다(60초 상한).
function Pm2Up {
  if ($St.Pm2Up -or -not $St.Pm2) { return }
  $St.Pm2Up = $true
  try {
    $p = Start-Process -FilePath $St.Pm2 -ArgumentList 'ping' -WindowStyle Hidden -PassThru
    if (-not $p.WaitForExit(60000)) { Log 'pm2 ping: 60초 안에 안 끝났다 — 기다리지 않고 간다' }
  } catch { Log "pm2 ping: $($_.Exception.Message)" }
}
function State([int]$n) { $s = NodeOp 'state' @{ NAV_DATA = (& $full $Data); NAV_KEYS = (& $full $Keys) }; if (-not $s) { Stop 1 $n (T 'node 로 꾸러미 상태를 못 읽었다(start.cjs · install.cjs)' 'Could not read the package state with node (start.cjs · install.cjs)') }; $St.State = $s; return $s }

# ─── 4 openssl ───────────────────────────────────────
$St.Pm2 = Find 'pm2.cmd'
Pm2Up
$s = State 4
if (@($s.have).Count -eq 3) { Head '✅' 4 (T "인증서가 이미 있다($($s.tls)) — openssl 은 필요 없다" "Certificates already exist ($($s.tls)) — openssl not needed") }
else {
  $tool = Join-Path $St.Pkg 'tools\make-hub-tls.cjs'
  $chk = Native $St.Node @($tool, '--check-openssl')
  if ($chk.Code -eq 0) { Head '✅' 4 (Last $chk) }
  elseif ($chk.Code -ne 2) { Stop 1 4 (T "openssl 확인 실패(tools/make-hub-tls.cjs 종료 $($chk.Code)): $(Last $chk)" "openssl check failed (tools/make-hub-tls.cjs exit $($chk.Code)): $(Last $chk)") }
  else {
    $why = T "openssl 이 없다 — 허브 인증서(HTTPS)를 만들려면 있어야 한다(인증서 자리 $($s.tls) 가 비었다)" "openssl is missing — needed to make the hub certificates (HTTPS) ($($s.tls) is empty)"
    if ($Check) { Head '⚠️' 4 $why; Left 4 (T 'Git for Windows(그 안의 openssl)' 'Git for Windows (its openssl)') }
    else {
      Head '➡️' 4 $why
      $wg = Find 'winget'
      if (-not $wg) { Stop 4 4 (T 'winget 이 없다 — Git for Windows(https://git-scm.com/download/win)를 깔고 이 스크립트를 다시' 'winget is not available — install Git for Windows (https://git-scm.com/download/win), then run this script again') }
      if (-not (Ask (T 'Git for Windows 를 winget 으로 깔까요?(Git.Git · 그 안의 openssl 을 쓴다 · 관리자 승인 창 · winget 약관을 받는다)' 'Install Git for Windows with winget? (Git.Git · its openssl is used · admin prompt · accepts winget agreements)') $true)) {
        Stop 4 4 (T 'Git for Windows 를 깔지 않았다 — https://git-scm.com/download/win 또는 PATH 에 openssl 을 둔 뒤 다시' 'Git for Windows not installed — install from https://git-scm.com/download/win or put openssl on PATH, then run again')
      }
      $r = Native $wg @('install', '--id', 'Git.Git', '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements') -Show
      RefreshPath -Front
      $chk = Native $St.Node @($tool, '--check-openssl')
      if ($chk.Code -ne 0) { Stop 4 4 (T "winget(종료 $($r.Code)) 뒤에도 openssl 을 못 찾았다 — 새 창에서 다시" "openssl still not found after winget (exit $($r.Code)) — run again in a new window") }
      Head '✅' 4 (T "깔았다 — $(Last $chk)" "Installed — $(Last $chk)")
    }
  }
}

# ─── 5 pm2 ───────────────────────────────────────────
if ($St.Pm2) { Head '✅' 5 "pm2 $(Last (Native $St.Pm2 @('-v'))) — $($St.Pm2)" }
elseif ($Check) { Head '⚠️' 5 (T 'pm2 가 없다' 'pm2 is not installed'); Left 5 'npm.cmd install -g pm2' }
else {
  Head '➡️' 5 (T 'pm2 가 없다 — 허브 · 대시보드를 띄우고 지킨다(D11)' 'pm2 is not installed — it starts and keeps the hub · dashboard (D11)')
  $npm = Find 'npm.cmd'
  if (-not $npm) { Stop 4 5 (T 'npm.cmd 가 없다(Node 와 함께 온다) — Node 를 다시 깐 뒤 다시' 'npm.cmd is missing (it comes with Node) — reinstall Node, then run again') }
  if (-not (Ask (T 'npm 으로 pm2 를 깔까요?(npm.cmd install -g pm2)' 'Install pm2 with npm? (npm.cmd install -g pm2)') $true)) { Stop 4 5 (T 'pm2 를 깔지 않았다 — npm.cmd install -g pm2 뒤 다시' 'pm2 not installed — npm.cmd install -g pm2, then run again') }
  $r = Native $npm @('install', '-g', 'pm2') -Show
  RefreshPath -Front
  $St.Pm2 = Find 'pm2.cmd'
  if (-not $St.Pm2) { Stop 4 5 (T "npm(종료 $($r.Code)) 뒤에도 pm2.cmd 가 없다 — 새 창에서 pm2 -v 를 본 뒤 다시" "pm2.cmd still missing after npm (exit $($r.Code)) — check pm2 -v in a new window, then run again") }
  Head '✅' 5 (T "깔았다 pm2 $(Last (Native $St.Pm2 @('-v'))) — $($St.Pm2)" "Installed pm2 $(Last (Native $St.Pm2 @('-v'))) — $($St.Pm2)")
  Pm2Up
}
if ($Check -and -not $St.Pm2) { foreach ($n in 6..14) { Head '➡️' $n (T '못 본다(pm2 가 먼저)' 'cannot check (pm2 first)') }; Finish 5 }

# ─── 6 이미 깔렸나 ───────────────────────────────────
$s = State 6
if ($s.pm2.error) { Stop 3 6 (T "pm2 목록을 못 읽었다 — 덮지 않는다: $($s.pm2.error)" "Could not read the pm2 list — not overwriting: $($s.pm2.error)") }
$where = @{ hub = "$($s.pm2.hub)".Split(':')[0]; ui = "$($s.pm2.ui)".Split(':')[0] }
$old = $null
$relaunch = $false
foreach ($k in @('hub', 'ui')) {
  if ($where[$k] -ne 'other') { continue }
  $o = $s.owners.$k
  $app = if ($k -eq 'hub') { 'mcp-hub' } else { 'hub-ui' }
  if (-not $o -or -not $o.sameName) {
    if ($o -and $o.pkgLike -and -not $o.pkg) {
      # 옛 꾸러미 폴더가 지워졌거나 도장이 없다(12-01 ④ 실기기) — 판 올리기는 옛 도장 · .env 가 있어야 한다 · 자료는 꾸러미 밖이라 남는다
      #   → 사람이 옛 앱을 내린 뒤 새 설치 · 지난 설정은 pm2 가 쥔 값(install.cjs pm2States 의 env)으로 다시 돌릴 줄을 만든다(못 읽으면 7 에서 같게)
      $e = $s.pm2.env.$k
      $ra = New-Object Collections.ArrayList
      if ($e) {
        if ("$($e.HUB_HOST)" -eq '0.0.0.0') { [void]$ra.Add('-Lan') } elseif ("$($e.HUB_HOST)" -eq '127.0.0.1') { [void]$ra.Add('-Local') }
        foreach ($p in @(@('PORT_MCP', '-PortMcp'), @('PORT_API', '-PortApi'), @('PORT_UI', '-PortUi'), @('HUB_DATA_DIR', '-Data'), @('HUB_KEYS_DIR', '-Keys'), @('LOG_DIR', '-Logs'))) {
          $v = "$($e.($p[0]))"; if ($v) { [void]$ra.Add($p[1]); [void]$ra.Add($v) }
        }
      }
      $again = "powershell -NoProfile -ExecutionPolicy Bypass -File .\install-hub.ps1$(if ($ra.Count) { ' ' + (ArgLine $ra) })"
      Todo 6 (T "사람이: pm2.cmd delete hub-ui · pm2.cmd delete mcp-hub(옛 허브가 멈춘다 · 세션이 끊긴다)" "By a human: pm2.cmd delete hub-ui · pm2.cmd delete mcp-hub (the old hub stops · sessions drop)")
      Todo 6 ((T '그다음 새 설치' 'Then a new install') + $(if ($ra.Count) { T '(pm2 가 쥔 지난 설정 그대로): ' ' (the last settings pm2 holds): ' } else { T '(지난 설정을 pm2 에서 못 읽었다 — 7 에서 지난번과 같게): ' ' (could not read the last settings from pm2 — answer 7 as last time): ' }) + $again)
      Stop 3 6 (T "pm2 의 $app 은 옛 꾸러미 폴더($($o.dir))의 것인데 $(if ($o.gone) { '그 폴더가 없다' } else { '그 폴더에 꾸러미 도장(stamp.json)이 없다' }) — 지워졌거나 깨졌다. 판 올리기는 옛 폴더(도장 · .env)가 있어야 한다 · 덮지 않는다. 자료(DB · 인증서 · 키)는 꾸러미 밖이라 남는다 — 옛 앱을 내리고 새 설치로(아래 ➡️)" "pm2's $app belongs to the old package folder ($($o.dir)) but $(if ($o.gone) { 'that folder is gone' } else { 'that folder has no package stamp (stamp.json)' }) — deleted or broken. An upgrade needs the old folder (stamp · .env) · not overwriting. Data (DB · certificates · keys) lives outside the package and stays — take the old apps down and install anew (➡️ below)")
    }
    Stop 3 6 (T "pm2 의 $app 은 다른 폴더의 것이다($(if ($o) { $o.dir } else { '?' })) — 이 꾸러미와 같은 이름의 꾸러미 폴더가 아니다(실행 폴더 · 다른 허브) · 덮지 않는다. 그 허브를 내릴지는 사람이 정한다(pm2 delete $app)" "pm2's $app belongs to another folder ($(if ($o) { $o.dir } else { '?' })) — not a package folder of this name (a run folder · another hub) · not overwriting. Whether to remove that hub is a human decision (pm2 delete $app)")
  }
  if ($old -and $old.dir -ne $o.dir) { Stop 3 6 (T "pm2 의 mcp-hub · hub-ui 가 서로 다른 옛 폴더의 것이다($($old.dir) · $($o.dir)) — 덮지 않는다" "pm2's mcp-hub · hub-ui come from two different old folders ($($old.dir) · $($o.dir)) — not overwriting") }
  $old = $o
}
if ($UpgradeFrom -and $old -and -not ((& $full $UpgradeFrom).TrimEnd('\') -ieq "$($old.dir)".TrimEnd('\'))) {
  Stop 3 6 (T "-UpgradeFrom $UpgradeFrom 인데 pm2 의 허브는 $($old.dir) 것이다 — 덮지 않는다" "-UpgradeFrom $UpgradeFrom but pm2's hub belongs to $($old.dir) — not overwriting")
}
# pm2 에 허브가 없다 · 이 폴더에 설정이 없다 · -UpgradeFrom 없음 — 저장된 pm2 목록(dump)이 옛 꾸러미(같은 이름 · 도장 있음)를 띄우던 PC 면 판 올리기로
#   (12-08 리뷰 I4: 로그온 띄우기 없이 다시 켠 PC 는 목록이 비어 새 설치로 갔다 — 옛 .env(LAN · 포트)를 안 잇고 · 다른 자리를 썼던 설치면 빈 DB · 새 CA)
$fromDump = $false
if (-not $old -and $where.hub -ne 'here' -and $where.ui -ne 'here' -and -not $UpgradeFrom -and -not $s.envFile -and $s.saved -and $s.saved.pkg -and $s.saved.sameName -and -not $s.saved.same) {
  $old = $s.saved; $fromDump = $true
}
$appsLine = "mcp-hub $($s.pm2.hub) · hub-ui $($s.pm2.ui)"
if ($old) {
  $St.Mode = 'upgrade'
  $why = if ($fromDump) { T "pm2 에 앱이 없다 · 저장된 pm2 목록(dump)의 허브는 옛 꾸러미 $($old.dir)($($old.version) · $("$($old.commit)".Substring(0, 7)))의 것이다" "No apps in pm2 · the saved pm2 list (dump) has the hub of the old package $($old.dir) ($($old.version) · $("$($old.commit)".Substring(0, 7)))" }
    else { T "pm2 의 허브는 옛 꾸러미 $($old.dir)($($old.version) · $("$($old.commit)".Substring(0, 7)))의 것이다" "pm2's hub belongs to the old package $($old.dir) ($($old.version) · $("$($old.commit)".Substring(0, 7)))" }
  if ($Check) { Head '⚠️' 6 $why; Left 6 (T "판 올리기(이 스크립트를 -Check 없이 — --upgrade-from $($old.dir))" "upgrade (run this script without -Check — --upgrade-from $($old.dir))") }
  else {
    Head '➡️' 6 $why
    if (-not (Ask (T '판 올리기로 갈까요?(--upgrade-from · 설정은 옛 .env 그대로 · 옛 앱 내림 → DB 백업 → 빠진 SQL → 이 폴더로 띄움 · 옛 폴더 · 백업은 남긴다)' 'Upgrade? (--upgrade-from · settings = the old .env · old apps down → DB backup → missing SQL → start from this folder · the old folder · backup are kept)') $true)) {
      Head '⚠️' 6 (T '판 올리기를 안 했다 — 아무것도 바꾸지 않았다' 'Did not upgrade — nothing changed')
      Left 6 $(if ($fromDump) { T '판 올리기(새 설치로 가려면 저장된 pm2 목록을 비운 뒤 다시 — pm2.cmd save --force)' 'upgrade (for a new install, clear the saved pm2 list and run again — pm2.cmd save --force)' } else { T '판 올리기' 'upgrade' }); Finish 5
    }
  }
} elseif ($where.hub -eq 'here' -or $where.ui -eq 'here') {
  $St.Mode = 'rerun'
  if ("$($s.pm2.hub)" -eq 'here:online' -and "$($s.pm2.ui)" -eq 'here:online') {
    Head '✅' 6 (T "이 폴더의 허브가 떠 있다($appsLine)" "This folder's hub is running ($appsLine)")
    if (-not $Check) { $relaunch = Ask (T '다시 띄울까요?(--relaunch · pm2 delete + start — 세션이 한 번 끊긴다)' 'Relaunch? (--relaunch · pm2 delete + start — sessions drop once)') $false }
  } else {
    Head '➡️' 6 (T "이 폴더의 앱이 온전히 떠 있지 않다($appsLine) — 설치기가 다시 띄운다" "This folder's apps are not fully running ($appsLine) — the installer starts them again")
    if ($Check) { Left 6 (T '다시 띄우기(이 스크립트를 -Check 없이)' 'start again (run this script without -Check)') }
  }
} elseif ($UpgradeFrom) {
  $St.Mode = 'upgrade'
  $old = @{ dir = (& $full $UpgradeFrom) }
  Head '➡️' 6 (T "pm2 에 앱이 없다 · -UpgradeFrom $($old.dir) — 판 올리기(설치기가 그 폴더를 본다)" "No apps in pm2 · -UpgradeFrom $($old.dir) — upgrade (the installer checks that folder)")
} elseif ($s.envFile) {
  $St.Mode = 'rerun'
  Head '➡️' 6 (T "pm2 에 앱이 없다 · 이 폴더에 설정(.env)이 있다 — 다시 설치(지난 설정 그대로)" "No apps in pm2 · this folder has settings (.env) — install again (same settings)")
  if ($Check) { Left 6 (T '띄우기(이 스크립트를 -Check 없이)' 'start (run this script without -Check)') }
} else {
  $St.Mode = 'new'
  Head $(if ($Check) { '⚠️' } else { '➡️' }) 6 (T '새 설치 — pm2 에 허브가 없다 · 이 폴더에 설정이 없다' 'New install — no hub in pm2 · no settings in this folder')
  if ($Check) { Left 6 (T '설치(이 스크립트를 -Check 없이)' 'install (run this script without -Check)') }
}

# ─── 7 설치 꼴 ───────────────────────────────────────
$ia = New-Object Collections.ArrayList
[void]$ia.Add((Join-Path $St.Pkg 'install.cjs')); [void]$ia.Add('--yes')
if ($St.Mode -eq 'new') {
  if ($Check) { Head '➡️' 7 (T "새 설치 때 묻는다(이 PC 만 / LAN) · 자리 기본 = $(Split-Path $s.defaults.data)\{data,keys,logs}" "Asked on a new install (this PC only / LAN) · places default = $(Split-Path $s.defaults.data)\{data,keys,logs}") }
  else {
    $St.Lan = if ($Lan) { $true } elseif ($Local) { $false } else { Ask (T '다른 PC 도 이 허브에 붙나요?(y = LAN · 0.0.0.0 · 로그인 켜짐 · 첫 계정 / N = 이 PC 만 · 127.0.0.1 · 로그인 꺼짐)' 'Will other PCs connect to this hub? (y = LAN · 0.0.0.0 · sign-in on · first account / N = this PC only · 127.0.0.1 · sign-in off)') $false }
    $pl = @{ data = $(if ($Data) { & $full $Data } else { $s.defaults.data }); keys = $(if ($Keys) { & $full $Keys } else { $s.defaults.keys }); logs = $(if ($Logs) { & $full $Logs } else { $s.defaults.logs }) }
    Head '✅' 7 ("$(if ($St.Lan) { T 'LAN(0.0.0.0)' 'LAN (0.0.0.0)' } else { T '이 PC 만(127.0.0.1)' 'this PC only (127.0.0.1)' }) · " + (T "자료 $($pl.data) · 키 $($pl.keys) · 로그 $($pl.logs)$(if (-not ($Data -or $Keys -or $Logs)) { '(기본 — 바꾸려면 -Data · -Keys · -Logs)' })" "data $($pl.data) · keys $($pl.keys) · logs $($pl.logs)$(if (-not ($Data -or $Keys -or $Logs)) { ' (default — change with -Data · -Keys · -Logs)' })"))
    [void]$ia.Add($(if ($St.Lan) { '--lan' } else { '--local' }))
  }
} else {
  $prevHost = if ($s.env -and $s.env.HUB_HOST) { $s.env.HUB_HOST } elseif ($old -and $old.env -and $old.env.HUB_HOST) { $old.env.HUB_HOST } else { '127.0.0.1' }
  $St.Lan = if ($Lan) { $true } elseif ($Local) { $false } else { $prevHost -notin @('127.0.0.1', 'localhost', '::1') }
  Head '✅' 7 (T "건너뜀 — $(if ($St.Mode -eq 'upgrade') { '옛 .env' } else { '지난 .env' }) 그대로(받는 주소 $prevHost)" "Skipped — $(if ($St.Mode -eq 'upgrade') { 'the old .env' } else { 'the last .env' }) as is (listen $prevHost)")
  if ($Lan) { [void]$ia.Add('--lan') } elseif ($Local) { [void]$ia.Add('--local') }
}
foreach ($p in @(@('--data', $Data), @('--keys', $Keys), @('--logs', $Logs))) { if ($p[1]) { [void]$ia.Add($p[0]); [void]$ia.Add((& $full $p[1])) } }
foreach ($p in @(@('--port-mcp', $PortMcp), @('--port-api', $PortApi), @('--port-ui', $PortUi))) { if ($p[1]) { [void]$ia.Add($p[0]); [void]$ia.Add($p[1]) } }
if ($relaunch) { [void]$ia.Add('--relaunch') }
if ($St.Mode -eq 'upgrade') { [void]$ia.Add('--upgrade-from'); [void]$ia.Add("$($old.dir)") }

# ─── 8 설치 ──────────────────────────────────────────
if ($Check) {
  Head '➡️' 8 (T "점검만 — 돌리면: node $(ArgLine ([string[]]$ia))" "Check only — would run: node $(ArgLine ([string[]]$ia))")
} else {
  Head '➡️' 8 "node $(ArgLine ([string[]]$ia))"
  Push-Location -LiteralPath $St.Pkg
  try { $r = Native $St.Node ([string[]]$ia) -Show } finally { Pop-Location }
  if ($r.Code -ne 0) {
    $m = switch ($r.Code) {
      1 { T '설치기의 한 단계가 실패했다 — 위 ✗ 줄의 까닭을 고친 뒤 이 스크립트를 다시(설치기도 된 단계는 그대로 둔다)' "An installer step failed — fix the cause in the ✗ line above, then run this script again (the installer keeps done steps)" }
      2 { T '꾸러미가 온전하지 않거나 인자가 틀렸다 — 꾸러미 폴더를 지우고 이 스크립트를 다시(풀기부터)' 'The package is incomplete or an argument is wrong — delete the package folder and run this script again (from extracting)' }
      3 { T '설치기가 거절했다(다른 허브 · 자리 · 포트 · 판 올리기 조건) — 위 ✗ 줄대로 · 덮은 것은 없다' 'The installer refused (another hub · places · ports · upgrade conditions) — see the ✗ line above · nothing was overwritten' }
      4 { T '앞 조건이 없다(Node · openssl · pm2) — 위 ✗ 줄대로 깐 뒤 다시' 'A prerequisite is missing (Node · openssl · pm2) — install it as the ✗ line says, then run again' }
      default { T "설치기 종료 $($r.Code)" "installer exit $($r.Code)" }
    }
    Stop $(if ($r.Code -ge 1 -and $r.Code -le 4) { $r.Code } else { 1 }) 8 (T "설치기 종료 $($r.Code) — $m" "installer exit $($r.Code) — $m")
  }
  Head '✅' 8 (T '설치기 끝(종료 0)' 'Installer finished (exit 0)')
  $s = State 8
}
$env8 = if ($s.env) { $s.env } else { $null }
$api = if ($env8 -and $env8.PORT_API) { $env8.PORT_API } else { '4001' }
$mcp = if ($env8 -and $env8.PORT_MCP) { $env8.PORT_MCP } else { '4000' }
$ui = if ($env8 -and $env8.PORT_UI) { $env8.PORT_UI } else { '5173' }
if ($env8 -and $env8.HUB_HOST) { $St.Lan = $env8.HUB_HOST -notin @('127.0.0.1', 'localhost', '::1') }
$installed = [bool]$env8

# ─── 9 로그온 띄우기 ─────────────────────────────────
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$RunName = 'MCPHub-pm2-resurrect'
function RunGet {
  $h = @{}
  if ($env:HUB_NAV_RUN_FILE) {
    if (Test-Path -LiteralPath $env:HUB_NAV_RUN_FILE) { $j = [IO.File]::ReadAllText($env:HUB_NAV_RUN_FILE) | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $h[$p.Name] = [string]$p.Value } }
    return $h
  }
  $k = Get-ItemProperty -LiteralPath $RunKey -ErrorAction SilentlyContinue
  if ($k) { foreach ($p in $k.PSObject.Properties) { if ($p.Name -notlike 'PS*') { $h[$p.Name] = [string]$p.Value } } }
  return $h
}
function RunSet([string]$name, [string]$value) {
  if ($env:HUB_NAV_RUN_FILE) {
    $h = RunGet
    $h[$name] = $value
    [IO.File]::WriteAllText($env:HUB_NAV_RUN_FILE, ($h | ConvertTo-Json -Compress), $Utf8NoBom)
    return
  }
  if (-not (Test-Path -LiteralPath $RunKey)) { [void](New-Item -Path $RunKey -Force) }
  Set-ItemProperty -LiteralPath $RunKey -Name $name -Value $value
}
$runs = RunGet
$runHave = @($runs.Keys | Where-Object { $runs[$_] -match 'pm2' -and $runs[$_] -match 'resurrect|pm2_startup|pm2-startup|pm2-windows-startup' })
if ($runHave.Count) { Head '✅' 9 (T "있다(사용자 Run 키 $($runHave[0]))" "Present (user Run key $($runHave[0]))") }
elseif ($Check) { Head '⚠️' 9 (T '없다 — PC 를 다시 켜면 로그온 뒤에도 허브가 없다' 'Missing — after a restart the hub does not come back at logon'); Left 9 (T '로그온 띄우기(이 스크립트를 -Check 없이)' 'start at logon (run this script without -Check)') }
else {
  Head '➡️' 9 (T 'pm2 는 로그온 때 스스로 뜨지 않는다 — PC 를 다시 켜면 허브가 없다' 'pm2 does not start by itself at logon — after a restart the hub is gone')
  $cmd = '"' + (Join-Path $PSHOME 'powershell.exe') + '" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "& ''' + $St.Pm2.Replace("'", "''") + ''' resurrect"'
  if (Ask (T "PC 를 다시 켜도 뜨게 할까요?(사용자 Run 키 $RunName = pm2 resurrect · 관리자 불필요)" "Start at logon after a restart? (user Run key $RunName = pm2 resurrect · no admin)") $true) {
    RunSet $RunName $cmd
    Head '✅' 9 (T "넣었다 — 사용자 Run 키 $RunName" "Added — user Run key $RunName")
  } else { Head '⚠️' 9 (T '넣지 않았다 — 다시 켠 뒤엔 손으로 pm2 resurrect' 'Not added — after a restart run pm2 resurrect by hand'); Left 9 (T '로그온 띄우기' 'start at logon') }
}

# ─── 10 방화벽 ───────────────────────────────────────
if (-not $St.Lan) { Head '✅' 10 (T '건너뜀 — 이 PC 만(127.0.0.1)' 'Skipped — this PC only (127.0.0.1)') }
else { Head '➡️' 10 (T '처음 뜰 때 Windows 방화벽이 node.exe 를 물으면 "개인 네트워크" 를 허용한다(이미 떴을 수 있다 · 포트 규칙은 넣지 않는다)' 'If Windows Firewall asks about node.exe on first start, allow "Private networks" (it may already be up · no port rules)') }

# ─── 11 이 PC 의 Claude Code ─────────────────────────
$ps = Join-Path $PSHOME 'powershell.exe'
$setupTmp = Join-Path ([IO.Path]::GetTempPath()) ('mcphub-setup-hub-tls-' + [Guid]::NewGuid().ToString('N').Substring(0, 8) + '.ps1')
$setupCheck = -1
# 설정 스크립트를 부를 때의 env — 이 허브를 가리키게(셸에 다른 허브의 HUB · 지문이 있어도) · 시험용 env(HUB_SETUP_HOME …)는 그대로
function Setup([string[]]$a, [switch]$Show) {
  $keep = @{ HUB = $env:HUB; HUB_EXPECT_FP = $env:HUB_EXPECT_FP; HUB_MCP_PORT = $env:HUB_MCP_PORT; HUB_SCRIPT_LANG = $env:HUB_SCRIPT_LANG }
  Remove-Item -LiteralPath env:HUB, env:HUB_EXPECT_FP -ErrorAction SilentlyContinue
  $env:HUB_MCP_PORT = $mcp
  $env:HUB_SCRIPT_LANG = $L
  try { return (Native $ps (@('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $setupTmp) + $a) -Show:$Show) } finally {
    foreach ($k in $keep.Keys) { if ($null -eq $keep[$k]) { Remove-Item -LiteralPath "env:$k" -ErrorAction SilentlyContinue } else { Set-Item -LiteralPath "env:$k" -Value $keep[$k] } }
  }
}
if (-not $installed) { Head '➡️' 11 (T '못 본다(설치 전)' 'cannot check (not installed yet)') }
else {
  $curl = Find 'curl.exe'
  $got = $false
  $url = "http://127.0.0.1:$api/scripts/setup-hub-tls.ps1"
  try {
    if ($curl) { $g = Native $curl @('-fsS', '-m', '20', '-o', $setupTmp, $url); $got = $g.Code -eq 0 }
    else { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $setupTmp -TimeoutSec 20; $got = $true }
  } catch { $got = $false }
  if (-not $got -or -not (Test-Path -LiteralPath $setupTmp)) {
    Head '⚠️' 11 (T "허브에서 설정 스크립트를 못 받았다($url) — 허브가 떠 있나(pm2 logs mcp-hub)" "Could not get the setup script from the hub ($url) — is the hub up? (pm2 logs mcp-hub)"); Left 11 (T '이 PC 의 Claude Code 를 허브에 붙이기(허브가 뜬 뒤 이 스크립트를 다시)' "attach this PC's Claude Code (run this script again once the hub is up)")
  } else {
    try {
      $c = Setup @('-Check')
      $setupCheck = $c.Code
      if ($c.Code -eq 0) { Head '✅' 11 (T '이미 이 허브에 붙어 있다(설정 스크립트 -Check 0)' 'Already attached to this hub (setup script -Check 0)') }
      else {
        Head $(if ($Check) { '⚠️' } else { '➡️' }) 11 (T "아직 이 허브에 다 붙지 않았다(설정 스크립트 -Check $($c.Code)):" "Not fully attached to this hub yet (setup script -Check $($c.Code)):")
        foreach ($x in @($c.Lines | Where-Object { "$_" -match '⚠️|🔴|ℹ️' } | Select-Object -First 6)) { Say "     $x" }
        if ($Check) { Left 11 (T '이 PC 의 Claude Code 를 허브에 붙이기' "attach this PC's Claude Code") }
        elseif (Ask (T '이 PC 의 Claude Code 를 이 허브에 붙일까요?(허브가 내준 setup-hub-tls.ps1 -TrustBrowser — ~/.claude 설정 · 인증서 신뢰 창이 뜨면 [예])' "Attach this PC's Claude Code to this hub? (the hub's setup-hub-tls.ps1 -TrustBrowser — ~/.claude settings · answer [Yes] to the certificate trust prompt)") $true) {
          $r = Setup @('-TrustBrowser') -Show
          $St.Cc = $true
          if ($r.Code -eq 0) { Head '✅' 11 (T '붙였다(설정 스크립트 0)' 'Attached (setup script 0)') }
          else { Head '⚠️' 11 (T "설정 스크립트 종료 $($r.Code) — 위 ⚠️ · 🔴 줄대로" "Setup script exit $($r.Code) — see the ⚠️ · 🔴 lines above"); Left 11 (T "설정 스크립트 종료 $($r.Code)(위 줄대로 · 이 스크립트를 다시)" "setup script exit $($r.Code) (as the lines say · run this script again)") }
        } else { Head '⚠️' 11 (T '붙이지 않았다' 'Not attached'); Left 11 (T "이 PC 의 Claude Code 를 붙이기 — curl.exe -fsS $url -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -TrustBrowser" "attach this PC's Claude Code — curl.exe -fsS $url -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -TrustBrowser") }
      }
    } finally { if (-not $St.Cc) { Remove-Item -LiteralPath $setupTmp -Force -ErrorAction SilentlyContinue } }
  }
}

# ─── 12 첫 계정(LAN) ─────────────────────────────────
# 이 PC 의 주소 이름 = 127.0.0.1 — 이 PC 의 Claude Code(설정 스크립트를 받은 주소)와 같은 이름이라야 승인 기기 쿠키가 같이 간다(쿠키 = 주소 이름마다)
$codeFile = Join-Path "$($s.keys)" 'setup-code.txt'
$devFile = Join-Path "$($s.keys)" 'device-code.txt'
$setupUrl = "https://127.0.0.1:$api/setup"
if (-not $installed) { Head '➡️' 12 (T '못 본다(설치 전)' 'cannot check (not installed yet)') }
elseif (-not $St.Lan) { Head '✅' 12 (T '건너뜀 — 이 PC 만(127.0.0.1)이라 로그인이 꺼져 있다(계정이 필요 없다)' 'Skipped — this PC only (127.0.0.1), sign-in is off (no account needed)') }
elseif (-not (Test-Path -LiteralPath $codeFile)) { Head '✅' 12 (T '계정이 있다(등록이 닫혔다 — 키 폴더에 setup-code.txt 없음)' 'An account exists (registration closed — no setup-code.txt in the key folder)') }
elseif (-not $ShowCodes) {
  Head '⚠️' 12 (T "계정이 아직 없다 — 사람이 이 PC 에서: 브라우저 $setupUrl · 일회용 코드 = $codeFile(이 화면엔 안 보인다)" "No account yet — a person on this PC: browser $setupUrl · one-time code = $codeFile (not shown here)")
  Left 12 (T "첫 계정 — 이 PC 브라우저 $setupUrl · 코드 = $codeFile" "first account — this PC's browser $setupUrl · code = $codeFile")
} else {
  Head '➡️' 12 (T "계정이 아직 없다 — 브라우저로 $setupUrl 을 연다: ① 아래 코드 ② ID · 비밀번호 ③ 인증 앱으로 QR · 6자리" "No account yet — opening $setupUrl in the browser: ① the code below ② ID · password ③ QR with an authenticator app · 6 digits")
  $codeNow = ''; try { $codeNow = [IO.File]::ReadAllText($codeFile) } catch { $codeNow = '' }   # 브라우저를 열기 전에 읽는다(등록이 끝나면 허브가 파일을 지운다)
  OpenUrl $setupUrl
  if ($codeNow) { ShowSecret (T '첫 계정 일회용 코드(한 번 쓰면 끝)' 'First-account one-time code (single use)') $codeNow }
  else { Say ('     ' + (T "코드 파일을 못 읽었다 — $codeFile" "Could not read the code file — $codeFile")) }
  [void](WaitEnter (T '인증 앱에 QR 을 찍고 등록이 끝나면 Enter' 'Scan the QR with the authenticator app; press Enter when registration is done'))
  if (-not (Test-Path -LiteralPath $codeFile)) { $St.Account = $true; Head '✅' 12 (T '계정을 만들었다(등록이 닫혔다)' 'Account created (registration closed)') }
  else { Head '⚠️' 12 (T '아직 등록이 끝나지 않았다(setup-code.txt 가 남았다) — 끝낸 뒤 이 스크립트를 다시' 'Registration not finished yet (setup-code.txt still there) — finish it, then run this script again'); Left 12 (T "첫 계정 — $setupUrl" "first account — $setupUrl") }
}

# ─── 13 첫 MCP 로그인 ────────────────────────────────
if (-not $installed) { Head '➡️' 13 (T '못 본다(설치 전)' 'cannot check (not installed yet)') }
elseif (-not $St.Cc -and -not $St.Account) { Head '✅' 13 (T '건너뜀 — 이번에 바꾼 것이 없다(로그인이 필요하면 Claude Code 의 /mcp)' 'Skipped — nothing changed this run (if sign-in is needed: /mcp in Claude Code)') }
elseif (-not $St.Lan) { Head '➡️' 13 (T 'Claude Code 를 다시 시작하면 허브 툴이 보인다(로그인 없음)' 'Restart Claude Code and the hub tools appear (no sign-in)'); Todo 13 (T 'Claude Code 다시 시작' 'restart Claude Code') }
elseif (Test-Path -LiteralPath $codeFile) { Head '⚠️' 13 (T '계정부터(12) — 그 뒤 Claude Code 다시 시작 → /mcp → 인증' 'Account first (12) — then restart Claude Code → /mcp → Authenticate'); Left 13 (T '첫 MCP 로그인(계정 뒤)' 'first MCP sign-in (after the account)') }
else {
  Head '➡️' 13 (T '① Claude Code 다시 시작 ② /mcp → 이 허브 → 인증(Authenticate) ③ 브라우저 승인 화면 — 계정 로그인(ID · 비밀번호 · 6자리) ④ 처음 보는 브라우저라 첫 기기 코드를 물으면 아래 코드 ⑤ [허용]' '① restart Claude Code ② /mcp → this hub → Authenticate ③ browser approval page — sign in (ID · password · 6 digits) ④ if it asks for the first-device code (new browser), the code below ⑤ [Allow]')
  $devNow = ''; if ($ShowCodes) { try { $devNow = [IO.File]::ReadAllText($devFile) } catch { $devNow = '' } }
  if ($devNow) {
    ShowSecret (T '첫 기기 코드' 'First-device code') $devNow
    [void](WaitEnter (T '로그인이 끝나면 Enter' 'Press Enter when sign-in is done'))
    Head '✅' 13 (T '사람이 끝냈다고 했다(Enter)' 'Marked done by the person (Enter)')
  } else { Todo 13 (T "첫 MCP 로그인 — Claude Code 다시 시작 → /mcp · 첫 기기 코드 = $devFile" "first MCP sign-in — restart Claude Code → /mcp · first-device code = $devFile") }
}

# ─── 14 확인 ─────────────────────────────────────────
if (-not $installed) { Head '➡️' 14 (T '못 본다(설치 전)' 'cannot check (not installed yet)') }
else {
  $h = NodeOp 'health' @{ NAV_PORT = $api; NODE_EXTRA_CA_CERTS = (Join-Path "$($s.tls)" 'ca.pem') }
  if ($h -and -not $h.error -and $h.status -eq 200 -and $h.tls -eq $true -and "$($h.boot)" -eq 'package' -and "$($h.commit)" -eq $c7) { Head '✅' 14 "/health — $(T '커밋' 'commit') $($h.commit) · tls · boot package · $($h.version)" }
  else {
    $what = if (-not $h) { T 'node 가 답하지 않았다' 'node gave no answer' } elseif ($h.error) { $h.error } else { "status $($h.status) · tls $($h.tls) · boot $($h.boot) · $(T '커밋' 'commit') $($h.commit)($(T '도장' 'stamp') $c7)" }
    Head '⚠️' 14 "/health — $what"; Left 14 (T "/health 가 이 꾸러미를 말하지 않는다($what) — pm2 logs mcp-hub" "/health does not report this package ($what) — pm2 logs mcp-hub")
  }
  # 인증서 ↔ 이 PC 의 주소 = 허브가 잰 /health 의 tls_san(LAN · HTTPS 일 때만 온다 · 다시 재지 않는다) — 12-08 실기기: DHCP 로 주소가 바뀌어
  # SAN 에 없으면 다른 PC 가 TLS 이름 검사에서 거절된다
  if ($h -and $h.san -and "$($h.san.address)") {
    $sa = "$($h.san.address)"
    if ($h.san.in_san -eq $true) { Head '✅' 14 (T "인증서 — 이 PC 의 주소 $sa 가 서버 인증서에 있다" "Certificate — this PC's address $sa is in the server certificate") }
    else {
      $fix = 'node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch'
      Head '⚠️' 14 (T "인증서 — 이 PC 의 주소 $sa 가 서버 인증서에 없다(주소가 바뀌었나 — DHCP)" "Certificate — this PC's address $sa is not in the server certificate (did the address change? — DHCP)")
      Left 14 (T "인증서에 이 PC 의 주소 $sa 넣기 — 꾸러미 폴더에서 $fix(CA 그대로 · 다른 PC 무변화) · 그 전엔 다른 PC 가 $sa 로 붙으면 거절된다" "put this PC's address $sa in the certificate — in the package folder: $fix (CA unchanged · other PCs unchanged) · until then other PCs connecting to $sa are refused")
    }
  }
  $s = State 14
  if ("$($s.pm2.hub)" -eq 'here:online' -and "$($s.pm2.ui)" -eq 'here:online') { Head '✅' 14 (T 'pm2 — mcp-hub · hub-ui 가 이 폴더로 떠 있다' 'pm2 — mcp-hub · hub-ui run from this folder') }
  else { Head '⚠️' 14 "pm2 — mcp-hub $($s.pm2.hub) · hub-ui $($s.pm2.ui)"; Left 14 (T "pm2 — mcp-hub $($s.pm2.hub) · hub-ui $($s.pm2.ui)(pm2 list · pm2 logs)" "pm2 — mcp-hub $($s.pm2.hub) · hub-ui $($s.pm2.ui) (pm2 list · pm2 logs)") }
  $v = NodeOp 'verify'
  if ($v -and $v.bad -eq 0 -and -not $v.settings -and -not $v.machine) { Head '✅' 14 (T '꾸러미 — 파일 = 도장 · 자리 규칙 · 이 PC(Node ABI · OS)' 'Package — files = stamp · place rules · this PC (Node ABI · OS)') }
  else {
    $what = if (-not $v) { '?' } else { (@($(if ($v.bad) { (T "도장과 다른 파일 $($v.bad)" "files differing from the stamp $($v.bad)") }), $v.settings, $v.machine) | Where-Object { $_ }) -join ' · ' }
    Head '⚠️' 14 (T "꾸러미 — $what" "Package — $what"); Left 14 (T "꾸러미 — $what" "package — $what")
  }
  if ($St.Cc -and (Test-Path -LiteralPath $setupTmp)) { $c = Setup @('-Check'); $setupCheck = $c.Code; Remove-Item -LiteralPath $setupTmp -Force -ErrorAction SilentlyContinue }
  if ($setupCheck -eq 0) { Head '✅' 14 (T '설정 스크립트 -Check 0 — 이 PC 의 Claude Code 설정이 이 허브를 가리킨다' "Setup script -Check 0 — this PC's Claude Code settings point at this hub") }
  elseif ($setupCheck -gt 0) { Head '⚠️' 14 (T "설정 스크립트 -Check $setupCheck" "Setup script -Check $setupCheck") }
}

# ─── 15 요약 ─────────────────────────────────────────
Say ''
Head '➡️' 15 (T "$(switch ($St.Mode) { 'upgrade' { '판 올리기' } 'rerun' { '다시 돌리기' } default { '새 설치' } }) · $(if ($St.Lan) { 'LAN' } else { '이 PC 만' })" "$(switch ($St.Mode) { 'upgrade' { 'upgrade' } 'rerun' { 'run again' } default { 'new install' } }) · $(if ($St.Lan) { 'LAN' } else { 'this PC only' })")
if ($installed) {
  Say (T "     대시보드 https://127.0.0.1:$ui · MCP https://127.0.0.1:$mcp/mcp · REST https://127.0.0.1:$api/health" "     Dashboard https://127.0.0.1:$ui · MCP https://127.0.0.1:$mcp/mcp · REST https://127.0.0.1:$api/health")
  if ($St.Lan) {
    # 붙는 줄의 주소 = 허브가 잰 이 PC 의 주소(SAN 에 있을 때) › SAN 의 첫 LAN 주소(잰 값이 없을 때) · 잰 주소가 SAN 에 없으면 줄을 내지 않는다
    # (SAN 의 첫 주소 = 옛 주소였다 — 12-08 실기기)
    $sanOff = $h -and $h.san -and "$($h.san.address)" -and $h.san.in_san -ne $true
    $ip = $null
    if ($h -and $h.san -and $h.san.in_san -eq $true) { $ip = "$($h.san.address)" }
    elseif (-not $sanOff) {
      $ips = NodeOp 'lanips' @{ NAV_TLS = "$($s.tls)" }
      $ip = if ($ips -and @($ips.ips).Count) { @($ips.ips)[0] } else { $null }
    }
    $g = if ($ip) { NodeOp 'guide' @{ NAV_PORT = $api; NAV_HOST = $ip } } else { $null }
    if ($g -and $g.setup) {
      Say (T '     다른 PC 를 붙이는 한 줄(그 PC 에서):' '     One line to attach another PC (run there):')
      Say "       bash · zsh: $($g.setup.bash)"
      Say "       PowerShell: $($g.setup.powershell)"
    } elseif ($sanOff) {
      Say (T "     다른 PC: 붙이는 줄을 내지 않는다 — 인증서에 이 PC 의 주소 $($h.san.address) 가 없다(위 14 인증서 ⚠️ 먼저)" "     Other PCs: no attach line — this PC's address $($h.san.address) is not in the certificate (fix 14 Certificate ⚠️ first)")
    } else { Say (T "     다른 PC: http://<이 PC 주소>:$api/scripts 의 설정 스크립트(인증서에 LAN 주소가 없으면 tools/make-hub-tls.cjs --renew-server)" "     Other PCs: the setup script at http://<this PC address>:$api/scripts (if the certificate has no LAN address: tools/make-hub-tls.cjs --renew-server)") }
    Say (T "     새 브라우저 · 짝짓기 허용은 이 PC 에서 https://127.0.0.1:$ui 로 연 대시보드에서(승인 기기 쿠키는 주소 이름마다 — 이 PC 의 Claude Code 승인 = 127.0.0.1)" "     Allow new browsers · pairing from the dashboard opened at https://127.0.0.1:$ui on this PC (approved-device cookies are per host name — this PC's Claude Code approval = 127.0.0.1)")
  }
  Say (T '     판 올리기 = 새 zip · sha256 · install-hub.ps1 셋을 옮겨 그 옆에서 이 스크립트를 다시(설정 · 자료는 그대로 잇는다)' '     Upgrade = copy the new zip · sha256 · install-hub.ps1 and run this script next to them (settings · data carry over)')
}
Finish $(if ($St.Left.Count) { 5 } else { 0 })
}
Main
