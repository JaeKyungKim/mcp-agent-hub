// English — the hub's recommended script list (src/agent-scripts/catalog.ts · GET /scripts · i18n stage 3 B1)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source with npx tsx scripts/i18n-msgs.ts missing src/agent-scripts ·
// terms = test/i18n-exp/translate-guide.md (machine lock · claim · queue · extend · release · lease · sign in · pairing) · check = npx tsx scripts/i18n-msgs.ts check.
// The text the scripts themselves print is in the scripts (note · say pairs) — not here.
import type { Msgs } from '.';

export const scripts: Msgs = {
  // ── wait-inbox.sh ──
  "새 메시지가 올 때까지 기다린다 — 받은편지함 개수(GET /agents/<ID>/inbox)를 보다가 1건 이상이면 끝난다":
    "Waits until a new message arrives — watches the inbox count (GET /agents/<ID>/inbox) and ends at 1 or more",
  "bash wait-inbox.sh <내 에이전트 ID> [간격초=30] [최대초=7000] — 백그라운드로 띄우고 끝나기를 기다린다":
    "bash wait-inbox.sh <your agent ID> [interval_s=30] [max_s=7000] — start it in the background and wait for it to end",
  "NEW — 새 메시지가 있다. read_messages(기본 모드)로 받고 다시 띄운다":
    "NEW — there is a new message. Receive it with read_messages (default mode) and start the script again",
  "사용법 오류(간격 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음(설정 스크립트로 받는다) — 메시지대로 고친다(다시 띄워도 안 된다)":
    "Usage error (interval 0 included) · no curl · no hub address · HTTPS hub but no certificate file (get it with the setup script) — fix it as the message says (starting it again does not help)",
  "사용법 오류(간격 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음(설정 스크립트로 받는다) · HTTPS 허브를 http 주소로 부름(426) — 메시지대로 고친다(다시 띄워도 안 된다)":
    "Usage error (interval 0 included) · no curl · no hub address · HTTPS hub but no certificate file (get it with the setup script) · an HTTPS hub called at an http address (426) — fix it as the message says (starting it again does not help)",
  "TIMEOUT — 최대초 동안 없었다. 다시 띄운다":
    "TIMEOUT — nothing arrived within max_s. Start the script again",
  "HUB_UNREACHABLE — 연속 실패(연결 실패·5xx). 허브 상태를 확인한다":
    "HUB_UNREACHABLE — consecutive failures (connection failure · 5xx). Check the hub's status",
  "BAD_AGENT — 404(그런 에이전트가 없다). ID 를 고친다":
    "BAD_AGENT — 404 (no such agent). Fix the ID",
  "LOGIN_REQUIRED — 401(토큰이 없거나 그 기기의 로그인이 끝났다). 사람이 그 기기에서 /mcp 로 다시 로그인하고 토큰을 다시 받는다(다시 띄워도 안 된다)":
    "LOGIN_REQUIRED — 401 (no token, or that device's sign-in has ended). A person signs in again on that device with /mcp and the token is fetched again (starting it again does not help)",

  // ── machine-id.sh ──
  "이 컴퓨터의 지문(머신 잠금 join_machine 의 fingerprint)을 낸다 — OS 머신 ID 를 그 기계 안에서 해시한 64자 16진(원본은 안 나간다)":
    "Prints this computer's fingerprint (the fingerprint for the machine lock join_machine) — 64 hex characters hashed from the OS machine ID on that computer (the raw ID never leaves it)",
  "bash machine-id.sh — 한 줄을 join_machine(fingerprint=…) 에 그대로 넣는다":
    "bash machine-id.sh — pass the one line as is to join_machine(fingerprint=...)",
  "sha256sum 또는 shasum":
    "sha256sum or shasum",
  "성공 — 출력을 join_machine 에 넣는다":
    "Success — pass the output to join_machine",
  "사용법 오류 · 지원하지 않는 OS · 해시 도구 없음":
    "Usage error · unsupported OS · no hash tool",
  "ID 를 못 읽음·형식 틀림 — 해시를 내지 않는다(빈 값의 해시는 다른 기계와 섞인다). 샌드박스·컨테이너가 아닌 그 기계의 셸에서 돌린다":
    "Could not read the ID · wrong format — no hash is printed (a hash of an empty value mixes with other computers). Run it in that computer's own shell, not in a sandbox · container",

  // ── run-on-machine.sh ──
  "셸 명령 하나를 머신 잠금으로 감싼다 — 잡기(줄이면 대기 주소로 차례를 기다림) → 실행(5분마다 연장) → 풀기(비정상 종료에도). 실행 중 잠금을 잃으면 자기 명령만 끝낸다":
    "Wraps one shell command in a machine lock — claim (if queued, waits its turn on the wait address) → run (extend every 5 minutes) → release (also on abnormal exit). If the lock is lost while running, it stops only its own command",
  "bash run-on-machine.sh <내 에이전트 ID> <머신> <모드> <예상분> -- <명령…> — 먼저 join_machine 으로 그 머신에 등록. 설명은 RUN_ON_MACHINE_NOTE · ":
    "bash run-on-machine.sh <your agent ID> <machine> <mode> <expected_minutes> -- <command...> — register on that machine with join_machine first. Note = RUN_ON_MACHINE_NOTE · ",
  "로그인한 머신이면 ~/.claude/hub-script-token(MCP issue_script_token 으로 받음)을 Authorization 머리로 싣는다(없으면 머리 없이 · 허브 여럿에 붙은 기기가 이 허브를 허브별로 두었으면 ~/.claude/mcphub-ca.d/<이름표>.script-token)":
    "on a signed-in machine it sends ~/.claude/hub-script-token (from the MCP tool issue_script_token) as the Authorization header (without it, no header · on a device connected to several hubs that keeps this hub's files per hub, ~/.claude/mcphub-ca.d/<label>.script-token)",
  "명령이 0 으로 끝났다(그 밖의 코드도 명령의 코드를 그대로 낸다) — 잠금은 풀었다":
    "The command ended with 0 (other codes are also the command's own code) — the lock was released",
  "HUB_UNREACHABLE — 잡기 전에 허브에 못 닿았다(연속 실패). 허브 상태를 확인한다":
    "HUB_UNREACHABLE — could not reach the hub before the claim (consecutive failures). Check the hub's status",
  "CLAIM_REFUSED — 잡기·대기 거절(등록 안 함 → join_machine · 없는 모드·머신 · 줄에서 빠짐) · 이 ID 로 이미 쥐었거나 줄 선 잠금이 있음(돌리지도 풀지도 않는다 — 그것이 끝나거나 release_machine 으로 푼 뒤 다시)":
    "CLAIM_REFUSED — claim · wait refused (not registered → join_machine · unknown mode · machine · dropped from the queue) · this ID already holds or is queued for a lock (it neither runs nor releases — again after that one ends or is released with release_machine)",
  "LOCK_LOST — 실행 중 잠금을 잃어(기한 만료·강제 해제) 명령을 끝냈다. 다른 에이전트가 이 머신을 쓰고 있을 수 있다 — 다시 잡는다 · ":
    "LOCK_LOST — the lock was lost while running (lease expired · force release) and the command was stopped. Another agent may be using this machine — claim again · ",
  "연장이 401(로그인 없음 · 끝남)로 임대 끝 직전까지 이어져도 6 — 다시 로그인(사람 /mcp → issue_script_token)한 뒤 다시 잡는다":
    "also 6 when the extend keeps getting 401 (no sign-in · ended) until just before the lease end — sign in again (a person runs /mcp → issue_script_token), then claim again",

  // ── setup-hub-tls.sh ──
  "허브가 HTTPS 로 옮겼을 때 이 머신을 맞춘다 — 허브 인증서 받기 · 지문 대조 · ~/.claude/mcphub-ca.pem(허브마다 mcphub-ca.d 에 두고 묶는다 — 한 기기가 허브 여럿에 · 항목 이름 · 토큰도 허브마다 · 허브 빼기 --forget) · settings.json env NODE_EXTRA_CA_CERTS · MCP 주소 https · 데스크톱 앱 설정(claude_desktop_config.json) 고치기 · 남은 옛 주소 알리기(저장소 .mcp.json · local · user 의 다른 이름) · https 확인":
    "Sets this machine up after the hub moved to HTTPS — get the hub certificate · compare the fingerprint · ~/.claude/mcphub-ca.pem (one per hub in mcphub-ca.d, bundled — one device can join several hubs · entry name · tokens per hub · remove a hub: --forget) · settings.json env NODE_EXTRA_CA_CERTS · MCP address https · fix the desktop app settings (claude_desktop_config.json) · report old addresses left (repository .mcp.json · local · other names in user) · check https",
  "bash setup-hub-tls.sh(점검만: --check · 화면 없는 머신의 짝짓기: --pair — 번호를 대시보드(승인된 기기)에서 허용하면 기기 토큰 · 머리 도우미 headersHelper · 브라우저가 있는 머신의 MCP 로그인: --oauth(되돌리기 --oauth-off) · 브라우저가 허브 인증서를 믿게: --trust-browser 를 함께 · 이 기기에서 허브 하나 빼기: --forget <이름표|항목 이름>(허브에 닿지 않아도 된다) · 안내 = <허브>/help/login) — 끝에 찍는 지문을 사용자에게 보여 주고 허브 PC 값과 같은지 확인받은 뒤, 마지막 줄대로 다시 시작을 요청한다(맥 · 리눅스 · Git Bash)":
    "bash setup-hub-tls.sh (check only: --check · pairing for a machine without a screen: --pair — once the code is allowed in the dashboard (approved device): device token · header helper headersHelper · MCP sign-in on a machine with a browser: --oauth (undo: --oauth-off) · make the browser trust the hub certificate: add --trust-browser · remove one hub from this device: --forget <label|entry name> (the hub need not be reachable) · guide = <hub>/help/login) — show the user the fingerprint printed at the end, have them confirm it equals the value on the hub PC, then ask for a restart as the last line says (macOS · Linux · Git Bash)",
  "openssl · python3 · node 중 하나(지문)":
    "one of openssl · python3 · node (fingerprint)",
  "python3 또는 node(settings.json · 데스크톱 설정 · 남은 옛 주소 찾기 · --pair · --oauth)":
    "python3 or node (settings.json · desktop settings · finding old addresses left · --pair · --oauth)",
  "claude CLI(없으면 넣을 줄을 보여 준다)":
    "claude CLI (without it, the line to add is shown)",
  "--trust-browser: Windows certutil · 맥 security(기본) · 리눅스 NSS certutil(있을 때만 — 설치하지 않는다)":
    "--trust-browser: Windows certutil · macOS security (built in) · Linux NSS certutil (only if present — it does not install it)",
  "끝 — 지문을 사용자에게 확인받고 다시 시작을 요청한다(데스크톱 설정을 바꿨으면 데스크톱 앱도) · --check 면 이 머신 설정이 끝났다":
    "Done — have the user confirm the fingerprint and ask for a restart (the desktop app too if its settings changed) · with --check: this machine is set up",
  "사용법 · curl 없음 · 지문 셀 도구 없음 · --forget 의 그런 허브가 없다(같은 이름이 둘이면 이름표로)":
    "Usage · no curl · no tool to compute the fingerprint · --forget: no such hub (if two share the name, use the label)",
  "허브에 못 닿음(http 로 인증서를 못 받음) — 허브 주소 · 허브가 떠 있는지":
    "Could not reach the hub (could not get the certificate over http) — check the hub address · whether the hub is up",
  "지문이 허브가 알린 값과 다르다 — 멈춤 · 사용자에게 알리고 허브 PC 의 값을 확인받는다":
    "The fingerprint differs from the value the hub announced — stopped · tell the user and have them check the value on the hub PC",
  "설정을 다 쓰지 못했다(이미 있던 다른 인증서 파일 NODE_EXTRA_CA_CERTS 는 덮지 않는다 — 한 파일로 이으라는 줄 · 이 스크립트가 묶지 않은 인증서가 든 mcphub-ca.pem 도 덮지 않는다) · 쓰이는 옛 주소가 남았다(저장소 .mcp.json · local · user 의 다른 이름 — 스크립트는 안 고친다) — 출력의 ⚠️ 줄대로 · --check 면 할 일이 남았다":
    "Not all settings were written (an existing other certificate file in NODE_EXTRA_CA_CERTS is not overwritten — a line says how to join them into one file · nor is a mcphub-ca.pem holding certificates this script did not bundle) · an old address still in use is left (repository .mcp.json · local · other names in user — the script does not change them) — follow the ⚠️ lines of the output · with --check: work is left",
  "설정 뒤 https 확인 실패 — 지문 · 허브 주소를 확인한다":
    "The https check after setup failed — check the fingerprint · hub address",
  "--pair 거절 — 요청을 허브가 안 받음(4xx — 이름 · 계정 없음 · 요청 상한 · 메시지대로) · 번호가 틀렸거나 대시보드에서 거절 · 요청할 때와 다른 주소 · 이미 받아 감 → 처음부터 다시":
    "--pair refused — the hub did not accept the request (4xx — name · no account · request limit · as the message says) · wrong code or denied in the dashboard · a different address from the request · already picked up → start over",
  "--pair 시간 초과 — 10분 안에 허용되지 않았거나 허브가 다시 떴다 → 처음부터 다시":
    "--pair timed out — not allowed within 10 minutes, or the hub restarted → start over",

  // ── setup-hub-tls.ps1 ──
  "setup-hub-tls.sh 와 같은 일을 Windows PowerShell 로 — 인증서(허브마다 · 묶음) · 지문 대조 · settings.json(BOM 없이) · MCP 주소 https · 데스크톱 앱 설정 고치기(node 가 있으면 node 로 — 모양을 지킨다) · 남은 옛 주소 알리기 · https 확인":
    "The same as setup-hub-tls.sh in Windows PowerShell — certificate (one per hub · bundled) · fingerprint comparison · settings.json (without BOM) · MCP address https · fix the desktop app settings (with node if present — keeps the layout) · report old addresses left · check https",
  "powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1(점검만: -Check · 화면 없는 머신의 짝짓기: -Pair · MCP 로그인: -OAuth(되돌리기 -OAuthOff) · 브라우저 신뢰: -TrustBrowser 를 함께 · 허브 하나 빼기: -Forget <이름표|항목 이름>) — 끝에 찍는 지문을 사용자에게 확인받고 마지막 줄대로 다시 시작을 요청한다":
    "powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1 (check only: -Check · pairing for a machine without a screen: -Pair · MCP sign-in: -OAuth (undo: -OAuthOff) · browser trust: add -TrustBrowser · remove one hub: -Forget <label|entry name>) — have the user confirm the fingerprint printed at the end, then ask for a restart as the last line says",
  "curl.exe(Windows 10+ 기본)":
    "curl.exe (built into Windows 10+)",
  "node(선택 — 데스크톱 설정을 모양 그대로 쓴다)":
    "node (optional — writes the desktop settings keeping their layout)",
  "끝 — 지문을 사용자에게 확인받고 다시 시작을 요청한다(데스크톱 설정을 바꿨으면 데스크톱 앱도) · -Check 면 이 머신 설정이 끝났다":
    "Done — have the user confirm the fingerprint and ask for a restart (the desktop app too if its settings changed) · with -Check: this machine is set up",
  "사용법 · -Forget 의 그런 허브가 없다(같은 이름이 둘이면 이름표로)":
    "Usage · -Forget: no such hub (if two share the name, use the label)",
  "허브에 못 닿음(http 로 인증서를 못 받음)":
    "Could not reach the hub (could not get the certificate over http)",
  "지문이 허브가 알린 값과 다르다 — 멈춤 · 사용자에게 알린다":
    "The fingerprint differs from the value the hub announced — stopped · tell the user",
  "설정을 다 쓰지 못했다(이미 있던 다른 인증서 파일 · 이 스크립트가 묶지 않은 인증서가 든 mcphub-ca.pem 은 덮지 않는다) · 쓰이는 옛 주소가 남았다 — 출력의 ⚠️ 줄대로 · -Check 면 할 일이 남았다":
    "Not all settings were written (an existing other certificate file · a mcphub-ca.pem holding certificates this script did not bundle is not overwritten) · an old address still in use is left — follow the ⚠️ lines of the output · with -Check: work is left",
  "설정 뒤 https 확인 실패":
    "The https check after setup failed",
  "-Pair 거절(요청을 허브가 안 받음(4xx) · 번호 틀림 · 대시보드 거절 · 다른 주소 · 이미 받아 감)":
    "-Pair refused (the hub did not accept the request (4xx) · wrong code · denied in the dashboard · a different address · already picked up)",
  "-Pair 시간 초과(10분 · 허브 재기동)":
    "-Pair timed out (10 minutes · hub restart)",

  // ── the list itself ──
  "각 항목의 url 을 받아(curl -fsS <url> -o <file>) 셸로 돌린다. 쓰는 법은 usage, 끝난 뒤 할 일은 exitCodes. ":
    "Download each entry's url (curl -fsS <url> -o <file>) and run it in a shell. How to use = usage, what to do after it ends = exitCodes. ",
  "sha256 은 이 주소로 받은 본문의 값이다.":
    "sha256 is the value of the body downloaded from that address.",
  " 스크립트가 찍는 글의 언어 = lang(받는 주소의 ?lang=ko|en · 없으면 허브 언어 · 돌릴 때 HUB_SCRIPT_LANG=ko|en 이 이긴다) — 종료 코드 · 줄 머리 태그는 언어와 상관없이 같다.":
    " Language of the text the scripts print = lang (?lang=ko|en on the download address · without it the hub language · HUB_SCRIPT_LANG=ko|en wins when running) — exit codes · line tags are the same in every language.",
};
