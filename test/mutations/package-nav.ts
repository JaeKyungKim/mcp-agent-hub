// 개발자용 설치 내비게이터(scripts/package/install-hub.ps1 · 리포트 #3346 · scripts/build-package.ts navigatorBytes)
// 지키는 것: (D) 단계 판정 — sha256 · 다른 도장 폴더 · Node ABI · 다른 폴더의 허브 · 풀기 전 -Check · 지워진 옛 꾸러미 폴더(12-01) (K) 건너뜀 — 있는 Run 키 · 계정 있음
//   (Q) 묻기 기본값 — 다시 띄우기 N · LAN N · 판 올리기 Y · 답 줄(받은 답이 안 찍히는 입력) (P) 판 — winget 이름 차례(큰 판 › LTS › NodeJS) · 같은 큰 판의 최신 판(12-02 Q4) · --version ·
//   레지스트리 PATH 다시 읽기 (S) 코드 — 로그에 없다 · -Yes 면 화면에도 없다 (C) -Check 는 설치기 · 로그를 안 쓴다 (B) 꾸러미를 만들 때 이름 · BOM
//   (W) PowerShell 7 창에서 불려도 5.1 모듈을 싣는다(PS7 모듈 자리 걷기 · 12-02 CI 러너)
//   (L) 글 언어 — 내비게이터의 언어를 설치기에 넘긴다 · 끝 목록 머리(12-05 · 1c) · 깔린 허브의 언어(꾸러미 .env · pm2 dump 의 옛 꾸러미 · 12-07)
//   (R) pm2 목록이 비었는데 저장된 목록(dump)의 허브가 옛 꾸러미 = 판 올리기(12-08 리뷰 I4)
// ⚠️ 시험은 진짜 pm2 · winget · Run 키 · 신뢰 저장소 · 브라우저를 부르지 않는다(test/package-nav-kit.ts) · 라이브 무관 · Windows 만(PowerShell 5.1).
// 돌리기 = npm run mutate -- package-nav
import type { MutationBundle } from './types';

const NAV = 'scripts/package/install-hub.ps1';
// 시험 파일 넷(① ⑤ ⑧ ⑪ · ② · ③ ④ ⑨ · ⑥ ⑦ ⑩) — 돌연변이마다 그것을 지키는 파일만(② 하나가 약 1분)
const MAIN = ['test/package-navigator.test.ts'];
const FLOW = ['test/package-navigator-flow.test.ts'];
const PRE = ['test/package-navigator-prereq.test.ts'];
const GUARD = ['test/package-navigator-guard.test.ts'];

export default {
  about: '개발자용 설치 내비게이터 — 단계 판정 · 건너뜀 · 묻기 기본값 · Node 판 고정 · PATH 다시 읽기 · 코드가 로그에 없다 · -Check · 꾸러미를 만들 때 이름 · BOM',
  tests: [...MAIN, ...FLOW, ...PRE, ...GUARD],
  mutations: [
    // ─── (D) 단계 판정 ───
    {
      id: 'D1',
      name: 'sha256 이 달라도 푼다',
      edits: [{ file: NAV, from: 'if (-not $shaWant -or $shaGot -cne $shaWant) {', to: 'if ($false) {' }],
      tests: MAIN,
      expect: [/^⑤ /],
    },
    {
      id: 'D2',
      name: '같은 이름의 다른 도장 폴더를 "이미 풀었다" 로 읽는다',
      edits: [{ file: NAV, from: '  if (-not $same) { Stop 3 2', to: '  if ($false) { Stop 3 2' }],
      tests: MAIN,
      expect: [/^⑤ /],
    },
    {
      id: 'D3',
      name: 'Node 가 있기만 하면 맞다고 본다(옛 도장의 ABI 안 봄)',
      edits: [{ file: NAV, from: '  return "$($nn.Abi)" -ceq "$($Stamp.node.abi)"', to: '  return $true' }],
      tests: PRE,
      expect: [/^④ /],
    },
    {
      id: 'D10',
      name: '지원 목록 밖 큰 판도 맞다고 본다(N-API 만)',
      edits: [{ file: NAV, from: 'return ($nodeSupported -contains $m) -and ($p -ge $napiMin)', to: 'return ($p -ge $napiMin)' }],
      tests: PRE,
      expect: [/^④ /],
    },
    {
      id: 'D11',
      name: '목록이 있어도 ABI 로 본다(24 PC 가 26 으로 만든 꾸러미에 Node 를 또 깐다)',
      edits: [{ file: NAV, from: '  if ($nodeSupported.Count -gt 0) {\n    $m = ', to: '  if ($false) {\n    $m = ' }],
      tests: PRE,
      expect: [/^④ /],
    },
    {
      id: 'D12',
      name: '글자 목록도 목록으로 받는다(start.cjs 는 옛 규칙)',
      edits: [{ file: NAV, from: '-not ($_ -is [int] -or $_ -is [long]) -or $_ -le 0', to: '$_ -le 0' }],
      tests: PRE,
      expect: [/^④ /],
    },
    {
      id: 'D13',
      name: '목록 밖일 때 옛 ABI 글을 낸다(목록 · 만든 판 · N-API 가 안 보인다)',
      edits: [{ file: NAV, from: '  elseif ($nodeRule) {', to: '  elseif ($false) {' }],
      tests: PRE,
      expect: [/^④ /],
    },
    {
      id: 'D4',
      name: 'pm2 의 허브가 꾸러미 아닌 다른 폴더여도 판 올리기로 간다',
      edits: [{ file: NAV, from: '  if (-not $o -or -not $o.sameName) {', to: '  if ($false) {' }],
      tests: GUARD,
      expect: [/^⑥ /],
    },
    {
      id: 'D5',
      name: '풀기 전 -Check 가 풀어 버린다',
      edits: [{ file: NAV, from: "  if ($Check) {\n    Head '⚠️' 2", to: "  if ($false) {\n    Head '⚠️' 2" }],
      tests: MAIN,
      expect: [/^⑤ /],
    },
    {
      id: 'D6',
      name: '옛 꾸러미 폴더가 지워져도 "같은 이름의 꾸러미 폴더가 아니다" 로 안내한다(12-01 ④ 실기기)',
      edits: [{ file: NAV, from: '    if ($o -and $o.pkgLike -and -not $o.pkg) {', to: '    if ($false) {' }],
      tests: GUARD,
      expect: [/^⑩ /],
    },
    {
      id: 'D7',
      name: '지난 설정을 pm2 에서 안 읽는다(다시 돌릴 줄에 -Lan · 포트 · 자리가 빠진다)',
      edits: [{ file: 'scripts/package/install.cjs', from: 'env: { hub: settings(APPS.hub), ui: settings(APPS.ui) } };', to: 'env: { hub: {}, ui: {} } };' }],
      tests: GUARD,
      expect: [/^⑩ /],
    },
    {
      id: 'D8',
      name: '폴더째 없어도 "도장이 없다" 로 적는다',
      edits: [{ file: NAV, from: 'gone: !fs.existsSync(dir) };', to: 'gone: false };' }],
      tests: GUARD,
      expect: [/^⑩ /],
    },
    {
      id: 'D9',
      name: '꾸러미 이름 꼴이 아닌 폴더(실행 폴더)도 "옛 꾸러미가 지워졌다" 로 — 사람에게 다른 허브를 내리라 한다',
      edits: [{ file: NAV, from: 'const pkgLike = (dir) => !!rs.stamp && new RegExp(', to: 'const pkgLike = (dir) => true || new RegExp(' }],
      tests: GUARD,
      expect: [/^⑥ /],
    },
    // ─── (K) 건너뜀 ───
    {
      id: 'K1',
      name: '로그온 띄우기가 있어도 다시 쓴다',
      edits: [{ file: NAV, from: 'if ($runHave.Count) {', to: 'if ($false) {' }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'K2',
      name: '계정이 있어도(코드 파일 없음) 등록을 묻는다 — 판정 뒤집기',
      edits: [{ file: NAV, from: "elseif (-not (Test-Path -LiteralPath $codeFile)) { Head '✅' 12", to: "elseif ((Test-Path -LiteralPath $codeFile)) { Head '✅' 12" }],
      tests: GUARD,
      expect: [/^⑦ /],
    },
    // ─── (Q) 묻기 기본값 ───
    {
      id: 'Q1',
      name: '다시 띄우기 기본이 Y(엔터 한 번에 세션이 끊긴다)',
      edits: [{ file: NAV, from: "'Relaunch? (--relaunch · pm2 delete + start — sessions drop once)') $false }", to: "'Relaunch? (--relaunch · pm2 delete + start — sessions drop once)') $true }" }],
      tests: FLOW,
      expect: [/^② /],
    },
    {
      id: 'Q2',
      name: 'LAN 기본이 y(엔터 한 번에 0.0.0.0)',
      edits: [{ file: NAV, from: "N = this PC only · 127.0.0.1 · sign-in off)') $false }", to: "N = this PC only · 127.0.0.1 · sign-in off)') $true }" }],
      tests: FLOW,
      expect: [/^② /],
    },
    {
      id: 'Q3',
      name: '판 올리기 기본이 N',
      edits: [{ file: NAV, from: "the old folder · backup are kept)') $true)) {", to: "the old folder · backup are kept)') $false)) {" }],
      tests: FLOW,
      expect: [/^② /],
    },
    {
      id: 'Q4',
      name: '받은 답이 안 찍히는 입력에서 고른 답을 그 줄에 안 적는다',
      edits: [{ file: NAV, from: '  if ($echo) { Write-Host "→ $rl" }', to: '  if ($false) { Write-Host "→ $rl" }' }],
      tests: PRE,
      expect: [/^④ /],
    },
    // ─── (P) 판 고정 · PATH ───
    {
      id: 'P1',
      name: 'winget 에 판을 안 준다(그냥 LTS — 지금 Node 26)',
      edits: [{ file: NAV, from: "@('install', '--id', $id, '--version', $w.Version, '-e',", to: "@('install', '--id', $id, '-e'," }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'P2',
      name: 'winget 에 같은 큰 판이 없어도 다른 큰 판을 받는다(ABI 가 달라 꾸러미가 못 뜬다)',
      edits: [{ file: NAV, from: "-and [int]$Matches[1] -eq $major })", to: '-and $true })' }],
      tests: PRE,
      expect: [/^④ /],
    },
    // ─── (P) winget 이름 차례 · 같은 큰 판의 최신 판(12-02 Q4 · #3514 04 ⑤) ───
    {
      id: 'P6',
      name: '같은 큰 판의 가장 새 판 대신 가장 옛 판을 고른다(보안 판을 못 받는다)',
      edits: [{ file: NAV, from: 'Sort-Object { [version]$_ } -Descending', to: 'Sort-Object { [version]$_ }' }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'P7',
      name: '이름 차례가 옛 꼴(큰 판 이름 없음 — LTS 에서 밀려난 판을 못 찾아 새 PC 에서 4)',
      edits: [{ file: NAV, from: "@(\"OpenJS.NodeJS.$major\", 'OpenJS.NodeJS.LTS', 'OpenJS.NodeJS')", to: "@('OpenJS.NodeJS.LTS', 'OpenJS.NodeJS')" }],
      tests: PRE,
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'P8',
      name: '고른 판 대신 도장의 판 그대로 깐다(옛 고정 — 같은 큰 판 최신 허용이 아니다)',
      edits: [{ file: NAV, from: "'--version', $w.Version, '-e',", to: "'--version', $nodeWant, '-e'," }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'P3',
      name: '깐 뒤 레지스트리 PATH 를 다시 안 읽는다(같은 창에서 못 이음)',
      edits: [{ file: NAV, from: '  $reg = if ($env:HUB_NAV_PATH_FILE) {', to: '  return\n  $reg = if ($env:HUB_NAV_PATH_FILE) {' }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'P4',
      name: '시작할 때 레지스트리 PATH 를 안 읽는다(같은 창에서 다시 돌리면 앞 실행이 깐 pm2 를 또 깐다)',
      edits: [{ file: NAV, from: 'RefreshPath   # 앞 실행이', to: '# RefreshPath   # 앞 실행이' }],
      tests: PRE,
      expect: [/^③ /],
    },
    {
      id: 'P5',
      name: 'pm2 데몬 띄우기가 자손(새로 뜬 데몬)까지 기다린다(-Wait — 12-01 ④ 실기기에서 4단계 멈춤)',
      edits: [{ file: NAV, from: "-ArgumentList 'ping' -WindowStyle Hidden -PassThru", to: "-ArgumentList 'ping' -WindowStyle Hidden -PassThru -Wait" }],
      tests: GUARD,
      expect: [/^⑥ /],
    },
    // ─── (S) 코드 ───
    {
      id: 'S1',
      name: '코드를 로그에도 적는다',
      edits: [{ file: NAV, from: 'function ShowSecret([string]$label, [string]$code) {', to: 'function ShowSecret([string]$label, [string]$code) {\n  Log "$label $code"' }],
      tests: GUARD,
      expect: [/^⑦ /],
    },
    {
      id: 'S2',
      name: '-Yes(에이전트)여도 코드를 화면에 싣는다',
      edits: [{ file: NAV, from: '$ShowCodes = $Tty -and -not $Yes -and -not $Check', to: '$ShowCodes = $Tty' }],
      tests: GUARD,
      expect: [/^⑦ /],
    },
    // ─── (C) -Check ───
    {
      id: 'C1',
      name: '-Check 가 설치기를 돌린다',
      edits: [{ file: NAV, from: "if ($Check) {\n  Head '➡️' 8", to: "if ($false) {\n  Head '➡️' 8" }],
      tests: FLOW,
      expect: [/^② /],
    },
    {
      id: 'C2',
      name: '-Check 도 로그를 쓴다',
      edits: [{ file: NAV, from: "if (-not $Check) {\n  $St.Log = Join-Path $Here 'install-hub.log'", to: "if ($true) {\n  $St.Log = Join-Path $Here 'install-hub.log'" }],
      tests: MAIN,
      expect: [/^⑤ /],
    },
    // ─── (B) 꾸러미를 만들 때 ───
    {
      id: 'B1',
      name: '내비게이터에 짝 꾸러미 이름을 안 넣는다',
      edits: [{ file: 'scripts/build-package.ts', from: "src.subarray(0, 3), Buffer.from(text.replace(NAV_SLOT, `'${name}'`), 'utf8')", to: "src.subarray(0, 3), Buffer.from(text, 'utf8')" }],
      tests: MAIN,
      expect: [/^⑧ /],
    },
    {
      id: 'B2',
      name: '만든 내비게이터에서 BOM 을 뺀다(PowerShell 5.1 이 한글을 깨뜨린다)',
      edits: [{ file: 'scripts/build-package.ts', from: 'return Buffer.concat([src.subarray(0, 3), Buffer.from(', to: 'return Buffer.concat([Buffer.from(' }],
      tests: MAIN,
      expect: [/^⑧ /],
    },
    // ─── (W) PowerShell 7 창에서 불렸을 때(12-02 CI 러너) ───
    {
      id: 'W1',
      name: 'PS7 의 모듈 자리를 걷지 않는다(Get-FileHash 가 없다고 멈춘다)',
      edits: [{ file: NAV, from: "if ($PSVersionTable.PSEdition -eq 'Desktop' -and $env:PSModulePath) {", to: 'if ($false) {' }],
      tests: MAIN,
      expect: [/^⑪ PowerShell 7/],
    },
    // ─── (L) 글 언어(12-05 · 1c) ───
    {
      id: 'L1',
      name: '내비게이터가 고른 언어를 설치기에 안 넘긴다(-Lang en 인데 설치기 글은 셸의 언어)',
      edits: [{ file: NAV, from: '$env:HUB_SCRIPT_LANG = $L\n$Tty = ', to: '\n$Tty = ' }],
      tests: FLOW,
      expect: [/^⑫ -Lang en/],
    },
    {
      id: 'L3',
      name: '판 올리기 때 pm2 dump 가 가리키는 옛 꾸러미 .env 의 언어를 안 본다(표시 언어로 · 12-07)',
      edits: [{ file: NAV, from: "  if (-not (Test-Path -LiteralPath $dump -PathType Leaf)) { return '' }", to: "  return ''" }],
      tests: FLOW,
      expect: [/^⑫ -Lang en/],
    },
    {
      id: 'L4',
      name: '다시 돌리기 때 이 폴더 꾸러미 .env 의 언어를 안 본다',
      edits: [{ file: NAV, from: '  if ($name) { $v = EnvLang (Join-Path $into $name); if ($v) { return $v } }', to: '  # 이 폴더 안 봄' }],
      tests: FLOW,
      expect: [/^⑫ -Lang en/],
    },
    {
      id: 'L2',
      name: '끝에 다시 모은 할 일에 머리가 없다(같은 줄이 두 번 나온 것처럼 보인다 — 12-05 실기기)',
      edits: [{ file: NAV, from: "if ($St.Todo.Count -or $St.Left.Count) { Say (T '남은 일", to: "if ($false) { Say (T '남은 일" }],
      tests: FLOW,
      expect: [/^② 처음부터/, /^⑫ -Lang en/],
    },
    // ─── (R) 12-08 리뷰 I4 ───
    {
      id: 'R1',
      name: '저장된 pm2 목록(dump)을 안 본다(빈 목록 = 새 설치 — 옛 .env 를 안 잇고 다른 자리면 빈 DB · 새 CA)',
      edits: [{ file: NAV, from: '  $old = $s.saved; $fromDump = $true', to: '  $fromDump = $false' }],
      tests: GUARD,
      expect: [/^⑬ /],
    },
    // ─── (A) 서버 인증서 ↔ 이 PC 의 주소(허브가 잰 /health.tls_san · 12-08 실기기 — DHCP 로 바뀐 주소가 SAN 에 없었고 요약은 옛 주소 줄을 냈다) ───
    {
      id: 'A1',
      name: '/health 의 tls_san 을 안 읽는다',
      edits: [{ file: NAV, from: 'version: j.version, san: j.tls_san || null });', to: 'version: j.version, san: null });' }],
      tests: FLOW,
      expect: [/^⑭ /],
    },
    {
      id: 'A2',
      name: 'SAN 에 없어도 14 를 ⚠️ 로 안 둔다(남은 일 없음)',
      edits: [{ file: NAV, from: '      Left 14 (T "인증서에 이 PC 의 주소 $sa 넣기', to: '      $null = (T "인증서에 이 PC 의 주소 $sa 넣기' }],
      tests: FLOW,
      expect: [/^⑭ /],
    },
    {
      id: 'A3',
      name: '허브가 잰 주소가 SAN 에 없어도 SAN 의 첫 주소로 붙는 줄(12-08 = 옛 주소 줄)',
      edits: [{ file: NAV, from: '    $sanOff = $h -and $h.san -and "$($h.san.address)" -and $h.san.in_san -ne $true', to: '    $sanOff = $false' }],
      tests: FLOW,
      expect: [/^⑭ /],
    },
    {
      id: 'A4',
      name: '붙는 줄 주소 = SAN 의 첫 주소(허브가 잰 이 PC 의 주소를 안 쓴다)',
      edits: [{ file: NAV, from: '    if ($h -and $h.san -and $h.san.in_san -eq $true) { $ip = "$($h.san.address)" }\n    elseif (-not $sanOff) {', to: '    if (-not $sanOff) {' }],
      tests: FLOW,
      expect: [/^⑭ /],
    },
  ],
} satisfies MutationBundle;
