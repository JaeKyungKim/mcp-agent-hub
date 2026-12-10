#!/usr/bin/env bash
# 허브 HTTPS 설정 — 이 머신의 Claude Code 가 HTTPS 허브를 믿고 붙게 한다(docs/DESIGN-hub-auth.md 0-1 · 소유자 10-20).
#   받기: curl -fsS http://<허브>:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh   (HTTPS 전환 뒤 옛 http 주소로도 받는다)
#   실행: bash setup-hub-tls.sh            (맥 · 리눅스 · Windows Git Bash)
#   점검: bash setup-hub-tls.sh --check    (아무것도 안 쓴다 — 0 = 이 머신 설정 끝 · 5 = 할 일이 남았다(⚠️ 줄))
#   짝짓기: bash setup-hub-tls.sh --pair   (화면 없는 머신 · 2a-1 ⑥ — 아래 3-1) · 번호를 크게 보이고 대시보드의 허용을 최대 10분 기다린다)
#   에이전트가 짝짓기를 할 때(사람이 시키면 · 셸 툴은 명령이 끝나야 출력을 본다 — 11-18 2a-3 10): bash setup-hub-tls.sh --pair-start(요청 → 번호를
#     찍고 바로 끝 · 요청 id · 비밀 = ~/.claude/mcphub-pair-pending.json 나만 읽게 · 10분) → 사람이 허용한 뒤 bash setup-hub-tls.sh --pair-finish(허용을
#     기다려 토큰 → 4) ~ 7) · 받았거나 거절 · 시간 초과면 그 파일을 지운다 · 끊겨도 10분 안이면 다시 돌려 이어서)
#   "👉 사용자에게 전한다:" 로 시작하는 줄 = 에이전트가 사람에게 그대로 옮길 한 줄(짝짓기 시작 때 번호 · 설정이 끝날 때 다시 시작하는 법 — 하나씩)
#   로그인: bash setup-hub-tls.sh --oauth  (브라우저가 있는 머신 · 2a-1 ⑦ — user 항목에 머리 X-Hub-Auth: oauth · 되돌리기 --oauth-off)
#   브라우저: --trust-browser 를 함께(허브 CA 를 운영체제 신뢰 저장소에 — MCP 로그인 승인 화면 · 대시보드가 경고 없이 열린다)
#   안내: <허브 https REST 주소>/help/login(머신 종류마다 첫 로그인 · 다시 로그인 · 짝짓기 · 문제가 생기면)
#   빼기: bash setup-hub-tls.sh --forget <이름표|항목 이름>(이 기기에서 허브 하나를 뺀다 · 허브에 닿지 않아도 된다 — 아래 "허브 빼기")
# 하는 일:
#   1) 허브 CA 인증서(공개 · GET http://<허브>:4001/tls/ca.pem)를 받아 SHA-256 지문을 허브가 알린 값과 대조한다 — 다르면 멈춘다.
#      ⚠️ HTTP 로 받은 것이라 둘 다 바꿔치기될 수 있다 → 끝에 찍는 지문을 **사용자에게 보여 주고 허브 PC 의 값과 같은지 확인받는다**
#   2) ~/.claude/mcphub-ca.d/<이름표>.pem 에 둔다(허브마다 하나 · 이름표 = CA 지문 앞 8자 · 받은 바이트 그대로) → 그 CA 들을 이어
#      ~/.claude/mcphub-ca.pem 을 다시 만든다(한 기기가 허브 여럿에 붙는다 — D17 · 허브 하나면 받은 그 바이트 그대로 · 바꿀 게 없으면 안 쓴다)
#      · 옛 판이 둔 한 장은 그 허브의 파일로 옮긴다 · 이 스크립트가 묶지 않은 인증서가 든 파일이면 덮지 않는다(5)
#      · 같은 MCP 주소에 이름표가 다른 옛 CA(그 허브가 CA 를 새로 만들었다)는 뺀다
#      · 토큰도 허브마다(아래 "토큰"): 그 기기의 첫 허브는 옛 한 파일 그대로 · 다른 허브가 이미 있는 기기에 처음 두는 허브는
#        mcphub-ca.d/<이름표>.own-tokens 를 붙이고 제 파일(<이름표>.device-token · .script-token · .auth-header.sh)을 쓴다
#   3) ~/.claude/settings.json 의 env.NODE_EXTRA_CA_CERTS 를 그 파일로 — 원본 백업 · 그 칸만 합친다(python3 · python · node 중 하나)
#      · 이미 다른 파일이면 덮지 않는다(11-13 · 사내 CA 를 잃지 않게): 이 허브 CA 가 든 파일이면 그대로 · 아니면 잇는 명령을 알리고 5
#   4) Claude Code 의 MCP 서버(user 범위 · 기본 이름 mcp-agent-hub — 그 이름이 다른 허브를 가리키면 덮지 않고 이 허브의 기록 이름 ·
#      없으면 mcp-agent-hub-<이름표> · HUB_SETUP_NAME 이 이긴다) 주소를 https 로 — claude CLI 로 쓴다(찾는 차례 = HUB_SETUP_CLAUDE → PATH →
#      ~/.local/bin/claude → ~/.claude/local/claude → ~/.claude/remote/ccd-cli/* 가장 새 것(데스크톱 앱 SSH 원격) → Windows 데스크톱 앱 자리)
#      · CLI 가 없거나 넣지 못하면 JSON 도구로 ~/.claude.json 의 mcpServers.<이름> 만 직접 쓴다(같은 폴더 임시 파일 → 바꿔 넣기 · 다른 칸 ·
#        다른 서버 그대로 — 바꿔 넣기 전에 대조 · 다시 읽어 칸마다 본다 · 11-18 2a-3 09) · 둘 다 안 되면 넣을 줄을 보여 준다(5)
#      · 이미 그 주소면 안 건드린다 · 그 항목의 다른 칸(headers · oauth …)은 claude mcp add-json 으로 그대로 옮긴다(B15-b)
#        — 다시 읽어 칸마다 같은지 본다 · 못 옮기면 원래 항목을 ~/.claude/mcp-user-<이름>.json.bak-hubtls-* 로 남기고 5
#   5) 허브의 옛 주소가 남은 다른 자리를 찾는다(B3 · 10-20) — 허브인지는 **주소를 찔러 본다**(옛 http 주소면 허브가
#      https_required 안내로 답한다 · localhost · IP · 이름 어느 꼴로 적었든).
#      · 데스크톱 앱 설정(claude_desktop_config.json · 데스크톱 채팅 · mcp-remote) → **고친다**: 백업 · 허브로 확인된 항목만 ·
#        주소 = 이 스크립트를 받은 https 주소 · --allow-http 빼기 · 그 항목 env.NODE_EXTRA_CA_CERTS · 다른 칸 그대로 · 바꿀 게 없으면 안 쓴다
#        (데스크톱 채팅 모델은 명령을 못 돌려 스스로 못 고친다)
#      · 저장소 .mcp.json(project 범위 · Claude Code 를 연 폴더 + 지금 폴더) · local 범위 · user 의 다른 이름 → 알려 주기만(바꿀 줄)
#        (.mcp.json 은 git 으로 남과 나누는 파일이다)
#      · 다른 허브의 옛 주소(그 안내의 CA 지문이 이 허브와 다르다 · D17)는 어느 자리든 그대로 둔다(그 허브의 설정 스크립트가 고친다)
#      · 쓰이는 옛 주소가 남으면 5
#   6) 인증서로 https 허브에 닿는지 확인한다
#   --pair 면 더(docs/DESIGN-auth-2a-1.md 7 · 9 절 · P9 = K9 로 headersHelper):
#   3-0) 4) 에서 쓸 길(claude CLI · 직접)과 ~/.claude.json 쓰기 가능을 먼저 본다 — 쓸 길이 없으면 허브에 요청하기 전에 멈춘다(5 · 토큰을 버리지 않게)
#   3-1) POST $HUB/pair(이 머신 이름 · 주인 = 자기신고) → 두 자리 번호를 보이고 3초마다 GET $HUB/pair/<id>(비밀은 머리 파일로 — 명령 인자에 안 남는다)
#        → 승인된 기기의 대시보드에서 번호를 넣고 허용하면 기기 토큰을 한 번 받는다(30일 · 이 머신 주소에 묶임)
#        → ~/.claude/mcphub-device-token(나만 읽게) · 머리 도우미 ~/.claude/mcphub-auth-header.sh(그 파일을 읽어 머리 JSON 한 줄)
#        · 허브별로 둔 허브(<이름표>.own-tokens)면 ~/.claude/mcphub-ca.d/<이름표>.device-token · 도우미 <이름표>.auth-header.sh — 첫 허브의 토큰을 덮지 않는다
#   4) user 범위 항목에 headersHelper = "<sh>" "<도우미>"(토큰은 ~/.claude.json 에도 명령 인자에도 없다 · 옛 Authorization · X-Hub-Auth 머리는 뺀다)
#   7) claude mcp list 로 그 항목이 붙는지(Connected) · CLI 없이 직접 썼으면 그렇다고 알린다(종료 0 · 확인 = 다시 시작한 뒤 /mcp · --check 의 인증 칸)
#   --oauth 면 4) user 항목 headers 에 X-Hub-Auth: oauth(옛 Authorization · headersHelper 는 뺀다) → 다시 시작한 뒤 /mcp → 인증 → 브라우저 로그인
#     · 5) 데스크톱 앱(mcp-remote)의 허브 항목 args 끝에도 --header X-Hub-Auth:oauth(K6 · 백업 · 이미 그 꼴이면 안 쓴다 ·
#       빈칸 없이 — Windows 데스크톱 앱은 args 속 빈칸을 안 지켜 npx 에 넘긴다) → 데스크톱 앱을 다시 시작하면 브라우저에 허브 로그인
#     --oauth-off = 그 머리만 뺀다(다른 칸 그대로 · 데스크톱 앱 항목의 --header X-Hub-Auth 도) · --pair · --oauth · --oauth-off 는 하나만 · --check 와 함께 쓰지 않는다
#   --trust-browser 면 2-1) ⚠️ 이 CA 는 IP 주소를 묶지 않는다(이름 제한 = 허브 이름 DNS 만)를 알리고 운영체제 신뢰 저장소에 넣는다
#     (Windows certutil -user -addstore Root · 맥 security add-trusted-cert 로그인 키체인 · 리눅스 NSS certutil 이 있으면 ~/.pki/nssdb ·
#     없으면 안내만 — 외부 도구 설치는 보류) · Firefox 는 자기 저장소(설정 → 인증서 가져오기)
#   --check 는 더 본다(정보 줄 · 종료 코드에 안 센다): 2) 브라우저 CA 신뢰(되는 운영체제만) · 4) 그 항목의 인증 칸 이름(값은 안 찍는다)
#     · 2) 허브가 둘 이상이면 허브마다 한 줄(이름표 · 항목 이름 · MCP 주소) · 묶음이 허브별 파일과 어긋나면 ⚠️(종료 5)
# 토큰(D17 남은 것 · 11-28): 그 기기의 첫 허브(옛 판에서 옮긴 허브도)는 옛 한 파일(~/.claude/mcphub-device-token · hub-script-token ·
#   도우미 mcphub-auth-header.sh)을 그대로 쓴다 — 허브 하나뿐인 기기는 아무것도 안 바뀐다(옮기지 않는다). 다른 허브가 이미 있는 기기에 처음 두는
#   허브는 표시 mcphub-ca.d/<이름표>.own-tokens 를 붙이고 제 파일만 쓴다(짝짓기 = <이름표>.device-token · 도우미 <이름표>.auth-header.sh ·
#   스크립트 토큰 = 허브의 받는 명령이 <이름표>.script-token 에 둔다) — 옛 한 파일은 그 허브에 보내지도 쓰지도 않는다(wait-inbox.sh ·
#   run-on-machine.sh 도 같은 규칙으로 고른다). 그 허브가 CA 를 새로 만들면 옛 이름표의 표시 · 토큰 · 도우미를 새 이름표로 옮긴다
#   (user 항목의 headersHelper 가 옛 도우미면 새 도우미로 — 4)).
# 허브 빼기(--forget <이름표|항목 이름> · 11-28): 허브에 닿지 않는다(꺼진 허브도) · 그 허브 기록에 적힌 user 항목(그 기록의 MCP 주소를
#   가리킬 때만 — 남이 바꾼 항목 · 다른 허브는 그대로) → mcphub-ca.d/<이름표>.*(CA · 기록 · 토큰 · 도우미) → 묶음을 남은 허브로 다시
#   (허브 하나 남으면 그 CA 의 받은 바이트 = 옛 판과 같은 파일). 그 허브가 옛 한 파일을 쓰던 허브이고 남은 허브가 모두 허브별이면 옛 한 파일도
#   지운다. 마지막 허브면 묶음 · mcphub-ca.d · settings 의 env.NODE_EXTRA_CA_CERTS(묶음을 가리킬 때만 · 백업)도 — 설정하기 전처럼.
#   먼저 묶음에 이 스크립트가 묶지 않은 인증서가 있는지 · user 항목을 지울 수 있는지 보고 안 되면 아무것도 안 지우고 5.
# 종료: 0 끝(→ 사용자에게 Claude Code 재시작 요청) · 1 사용법(--forget 의 그런 허브 없음 · 같은 이름 둘 포함) · 도구 없음 · 3 허브에 못 닿음 · 4 지문이 허브가 알린 값과 다름(멈춤)
#       · 5 설정을 다 쓰지 못했다(덮지 않은 다른 인증서 파일 포함) · 쓰이는 옛 주소가 남았다(⚠️ 줄대로) — --check 면 할 일이 남았다
#       · 6 https 확인 실패 · 7 짝짓기 거절(요청을 허브가 안 받음(4xx — 이름 · 계정 없음 · 요청 상한) · 번호가 틀림 · 대시보드에서 거절 ·
#       다른 주소로 보임 · 이미 받아 감) · 8 짝짓기 시간 초과(10분 · 허브가 다시 떴다)
# 환경(선택): HUB(https REST 주소) · HUB_MCP_PORT(4000) · HUB_SETUP_NAME(MCP 항목 이름 · 없으면 위 4) 차례) · HUB_SETUP_CLAUDE(claude CLI 경로 · none = CLI 없이 — 직접 쓰기)
#             · HUB_PAIR_NAME(짝짓기 때 이 머신 이름 · 기본 hostname) · HUB_PAIR_WAIT_S(짝짓기 기다림 · 기본 600 — 시험용)
#             · HUB_TRUST_CMD · HUB_TRUST_CHECK_CMD(시험용 — 신뢰 저장소에 넣기 · 보기 대신 부를 명령 · 인자 = 인증서 파일)
#             · HUB_EXPECT_FP(대조할 지문 — 기본 = 허브가 알린 값) · HUB_SETUP_JSON_TOOL(python3 · python · node 고정 ·
#             none = 없는 것으로 — 시험)
#             · CLAUDECODE · CLAUDE_CODE_ENTRYPOINT · CLAUDE_CODE_EXECPATH(읽기만 — Claude Code 가 자기 셸에 넣는다 · 끝 줄의 다시 시작하는 법을 고른다)
#             · HUB_SCRIPT_LANG(글 언어 ko · en — 아래 "글 언어")
# 글 언어(다국어 3단계): 사람이 읽는 줄은 한국어 · 영어 둘 — 허브가 내줄 때 고른다(받는 주소의 ?lang=ko|en › 허브 언어) ·
#   HUB_SCRIPT_LANG=ko|en 이 이긴다 · 허브에서 안 받은 사본(자리표 그대로)은 영어. 종료 코드 · 표시(✅ ⚠️ 🔴 ℹ️ 🔧) · 지문 · 칸 이름 ·
#   명령 줄은 같다 · 사람에게 옮길 줄의 머리 = "👉 사용자에게 전한다:"(영어 "👉 Tell the user:" · 👉 는 둘 다).
# ⛔ 잘림 방지(#1117 ⑦): 본문 전체를 main 으로 감싸 맨 끝 줄에서만 부른다 — 받다가 끊긴 파일은 main 이 닫히지 않거나
#    불리지 않아 아무것도 실행하지 않는다(test/agent-scripts.test.ts ⑤). 부르는 줄은 { …; } 묶음이다 — `main` 까지만 받아져도
#    인자 없이 돌지 않게(닫는 } 까지 읽어야 실행된다). 본문은 들여쓰지 않았다(heredoc 내용이 바뀌지 않게).
main() {
set -u

# 사람이 읽는 글의 언어(머리 주석 "글 언어") — 허브가 내줄 때 아래 자리를 ko · en 으로 바꾼다 · 안 바뀐 사본은 영어
MSG_LANG='__HUB_LANG__'
case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac
[ "$MSG_LANG" = ko ] || MSG_LANG=en
# tx '<한국어>' '<영어>' = 고른 글(줄바꿈 없이 — 변수에 넣을 때) · msg = 그 글 한 줄(표준 출력) · note = 한 줄(표준 오류)
tx() { if [ "$MSG_LANG" = ko ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
msg() { if [ "$MSG_LANG" = ko ]; then echo "$1"; else echo "$2"; fi; }
note() { msg "$1" "$2" >&2; }

CHECK=0
PAIR=0
PSTAGE=""   # 두 단계 짝짓기 — start(--pair-start) · finish(--pair-finish) · 빈 값 = 한 번에(--pair)
OAUTH=""
TRUST=0
MODES=0
FMODE=0     # --forget <이름표|항목 이름> — 이 기기에서 허브 하나 빼기(머리 주석 "허브 빼기")
FORGET=""
FWANT=0
USAGE="$(tx "사용법: bash setup-hub-tls.sh [--check | --pair | --pair-start | --pair-finish | --oauth | --oauth-off] [--trust-browser] · bash setup-hub-tls.sh --forget <이름표|항목 이름>" \
  "Usage: bash setup-hub-tls.sh [--check | --pair | --pair-start | --pair-finish | --oauth | --oauth-off] [--trust-browser] · bash setup-hub-tls.sh --forget <label|entry name>")"
for arg in "$@"; do
  if [ "$FWANT" = 1 ]; then FORGET=$arg; FWANT=0; continue; fi
  case "$arg" in
    --forget) FMODE=1; FWANT=1; MODES=$((MODES + 1)) ;;
    --forget=*) FMODE=1; FORGET=${arg#--forget=}; MODES=$((MODES + 1)) ;;
    --check) CHECK=1 ;;
    --pair) PAIR=1; MODES=$((MODES + 1)) ;;
    --pair-start) PAIR=1; PSTAGE=start; MODES=$((MODES + 1)) ;;
    --pair-finish) PAIR=1; PSTAGE=finish; MODES=$((MODES + 1)) ;;
    --oauth) OAUTH=on; MODES=$((MODES + 1)) ;;
    --oauth-off) OAUTH=off; MODES=$((MODES + 1)) ;;
    --trust-browser) TRUST=1 ;;
    *) echo "$USAGE" >&2; exit 1 ;;
  esac
done
if [ "$MODES" -gt 1 ] || { [ "$CHECK" = 1 ] && [ $((MODES + TRUST)) -gt 0 ]; }; then note "$USAGE — --pair · --pair-start · --pair-finish · --oauth · --oauth-off 는 하나만 · --check 는 혼자" "$USAGE — only one of --pair · --pair-start · --pair-finish · --oauth · --oauth-off · --check goes alone"; exit 1; fi
if [ "$FMODE" = 1 ] && { [ -z "$FORGET" ] || [ "$TRUST" = 1 ]; }; then note "$USAGE — --forget 는 뺄 허브(이름표 · 항목 이름) 하나와 혼자" "$USAGE — --forget takes one hub to remove (label · entry name) and goes alone"; exit 1; fi

HUB="${HUB:-__HUB_REST_BASE__}"
EXPECT_FP="${HUB_EXPECT_FP:-__HUB_TLS_FP__}"
NAME="${HUB_SETUP_NAME:-mcp-agent-hub}"
MCP_PORT="${HUB_MCP_PORT:-4000}"

[ "$FMODE" = 1 ] || case "$HUB" in   # 빼기는 허브 주소가 없어도 된다(허브에 닿지 않는다)
  https://*) ;;
  __HUB_*__ | *) note "HUB 는 허브의 https REST 주소여야 한다(예: https://192.168.1.200:4001) — 지금: $HUB" "HUB must be the hub's https REST address (e.g. https://192.168.1.200:4001) — now: $HUB"; exit 1 ;;
esac
command -v curl > /dev/null 2>&1 || { note "curl 이 없다" "curl is not installed"; exit 1; }
HOSTPORT=${HUB#https://}
HOSTPORT=${HOSTPORT%%/*}
case "$HOSTPORT" in
  \[*\]:*) HOST=${HOSTPORT%:*} ;;
  *:*) HOST=${HOSTPORT%%:*} ;;
  *) HOST=$HOSTPORT ;;
esac
HTTP_BASE="http://$HOSTPORT"
MCP_URL="https://$HOST:$MCP_PORT/mcp"
DIR="$HOME/.claude"
PEM="$DIR/mcphub-ca.pem"
CAD="$DIR/mcphub-ca.d"   # 허브마다 CA 하나(<이름표>.pem) · 기록(<이름표>.hub) — 아래 "여러 허브"
BTMP=""
SETTINGS="$DIR/settings.json"
CJ="$HOME/.claude.json"
TAB="$(printf '\t')"
NL='
'
# Claude Code(Windows)는 C:/… 모양의 경로를 읽는다 — Git Bash 면 바꿔 넣는다
native() { if command -v cygpath > /dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

# JSON 을 다룰 도구 — python3 · python(3) · node 중 먼저 있는 것
# (Windows 의 python3 는 스토어로 보내는 가짜일 수 있다 — 실제로 돌아가는지까지 본다)
JSON_TOOL="${HUB_SETUP_JSON_TOOL:-}"   # 시험 · 고정용(python3 · python · node)
for t in python3 python; do
  [ -n "$JSON_TOOL" ] && break
  if command -v "$t" > /dev/null 2>&1 && "$t" -c 'import sys,json,ssl; sys.exit(0 if sys.version_info[0] == 3 else 1)' > /dev/null 2>&1; then JSON_TOOL=$t; break; fi
done
if [ -z "$JSON_TOOL" ] && command -v node > /dev/null 2>&1 && node -e '0' > /dev/null 2>&1; then JSON_TOOL=node; fi
[ "$JSON_TOOL" = none ] && JSON_TOOL=""

# 설정 파일 읽기 — 같은 일을 파이썬 · node 로(둘 중 있는 것). 줄 = 종류 TAB 파일 TAB 이름 TAB 주소 TAB 표시(빈 칸은 -)
#   get-env <settings.json>  → env.NODE_EXTRA_CA_CERTS
#   scan <~/.claude.json> <이름> <MCP 포트> <지금 폴더> <~/.claude/settings.json> <데스크톱 설정…>
#     → MCP 포트를 가리키는 주소(url · args)를 자리마다: user · local · project(표시 approved · pending · disabled) · desktop(ca · noca)
#       · 본 파일(seen-project · seen-desktop) · 못 읽은 파일(bad)
#   fix-desktop <데스크톱 설정> <https MCP 주소> <CA 파일> <허브 주소…>
#     → 허브 주소가 든 항목만: http 허브 주소 → https 주소 · --allow-http 빼기 · env.NODE_EXTRA_CA_CERTS · 다른 칸 그대로
#       · 고친 항목 이름을 찍는다 · 바꿀 게 없으면 파일을 안 쓴다(쓸 때는 임시 파일 → 바꿔 넣기)
#       · env.NODE_EXTRA_CA_CERTS 가 이미 다른 파일이면 그 항목은 건드리지 않고 이름 앞에 ! 를 붙여 찍는다(덮으면 그 CA 를 잃는다 · 11-13 #2211 하 8.6)
#   desk-auth <데스크톱 설정> <oauth · oauth-off> <허브 주소…>
#     → 허브 주소가 args 에 든 항목만: 옛 --header X-Hub-Auth(… · =꼴) 를 빼고 oauth 면 끝에 --header X-Hub-Auth:oauth · 다른 칸 그대로
#       · 바꾼 항목 이름(없으면 =) · 바꿀 게 없으면 파일을 안 쓴다(K6 · 데스크톱 채팅 · 로컬 에이전트 모드의 다리 mcp-remote)
#   user-entry <~/.claude.json> <이름> <https MCP 주소> [인증 갈래 - · helper · oauth · oauth-off] [headersHelper 명령]
#     → 네 줄: 상태(same = 이미 그 꼴 · carry = 옮길 다른 칸이 있다 · plain) · 칸 이름들 · 넣을 JSON · 원래 항목 JSON
#     · helper(--pair) = headersHelper 를 넣고 옛 Authorization · X-Hub-Auth 머리를 뺀다 · oauth(--oauth) = 머리 X-Hub-Auth: oauth 를 넣고
#       옛 Authorization 머리 · headersHelper 를 뺀다 · oauth-off = X-Hub-Auth 머리만 뺀다 — 다른 칸은 그대로 · 이미 그 꼴이면 same
#   user-auth <~/.claude.json> <이름> → 그 항목의 인증 칸 이름(X-Hub-Auth · Authorization · headersHelper · 없으면 none · 항목이 없으면 -) — 값은 안 찍는다
#     · 옮길 칸 이름들 · 넣을 JSON(type http · 그 주소 · 다른 칸 그대로) · 원래 항목 JSON(carry 가 아니면 셋 다 -)
#   user-diff <~/.claude.json> <이름> <넣은 JSON> → 지금 항목과 값이 다른 칸 이름들(같으면 빈 줄)
#   user-write <~/.claude.json> <이름> <넣을 JSON> <백업 자리 · -> → mcpServers.<이름> 만 그 JSON 으로(claude CLI 없이 · 11-18 2a-3 09)
#     · 같은 폴더 임시 파일(나만 읽게) → 다시 읽어 그 항목 밖(다른 칸 · 다른 서버)이 원래와 같고 그 항목이 넣을 JSON 인지 대조 → 원래 권한 →
#       바꿔 넣기(링크면 가리키는 파일) · 원래 항목이 있으면 백업 자리에(나만 읽게) · ok · 아니면 fail: 까닭(원래 파일 그대로)
#   pair-body <이름> <주인> → POST /pair 본문 JSON · pair-field <칸> → 표준 입력의 JSON 의 그 칸(없으면 -) — 응답(토큰)은 인자가 아니라 입력으로
#   pair-state <허브> <이름> <끝 epoch 초> <폴링 초> → 표준 입력(POST /pair 응답)의 id · secret 과 함께 두 단계 짝짓기 파일 JSON 한 줄(없으면 빈 줄)
#   user-list <~/.claude.json> → user 범위 항목마다 이름 TAB 주소(url 이 글자인 것만 · 포트 무관 — 여러 허브 · D17)
#   user-hh <~/.claude.json> <이름> → 그 항목의 headersHelper 명령(글자가 아니거나 없으면 -) — 이름표가 바뀐 허브의 도우미 자리(토큰)
#   user-remove <~/.claude.json> <이름> <MCP 주소> → 그 항목이 그 주소를 가리킬 때만 지운다(--forget · user-write 와 같은 길 — 같은 폴더 임시
#     파일 → 다시 읽어 그 항목 밖이 원래와 같고 그 항목이 없는지 대조 → 원래 권한 → 바꿔 넣기) · ok · none(없다) · other:<주소>(다른 곳 — 그대로) · fail: 까닭
#   drop-env <settings.json> → env.NODE_EXTRA_CA_CERTS 만 뺀다(--forget 마지막 허브 · 3) 과 같은 꼴로 쓴다) · ok · none · fail: 까닭
PY_PROG='import json,os,re,sys
a=sys.argv[1:]
cmd=a[0]
def load(p):
  with open(p,encoding="utf-8-sig") as f: return json.load(f)
def show(p): return str(p).replace("\\","/")
def emit(*f): print("\t".join("-" if x in ("",None) else str(x) for x in f))
def obj(d,k):
  v=d.get(k) if isinstance(d,dict) else None
  return v if isinstance(v,dict) else {}
def lst(d,k):
  v=d.get(k) if isinstance(d,dict) else None
  return v if isinstance(v,list) else []
def save_keep(f,d):
  real=os.path.realpath(f)
  t=real+".tmp-hubtls"
  with open(t,"w",encoding="utf-8",newline="\n") as o:
    json.dump(d,o,ensure_ascii=False,indent=2)
    o.write("\n")
  try: os.chmod(t,os.stat(real).st_mode&0o777)
  except OSError: pass
  os.replace(t,real)
if cmd=="get-env":
  try: print(obj(load(a[1]),"env").get("NODE_EXTRA_CA_CERTS") or "")
  except Exception: print("")
elif cmd=="scan":
  cj,name,port,cwd,us=a[1:6]
  desks=a[6:]
  def urls(v):
    vals=[]
    if isinstance(v,dict):
      if isinstance(v.get("url"),str): vals.append(v["url"])
      vals+=[x for x in lst(v,"args") if isinstance(x,str)]
    r=[]
    for s in vals:
      for u in re.findall(r"https?://[^\s\x22\x27]+",s):
        au=u.split("://",1)[1].split("/",1)[0]
        p=au.rsplit(":",1)[1] if ":" in au and not au.endswith("]") else ""
        if p==port: r.append(u)
    return r
  d={}
  if os.path.exists(cj):
    try: d=load(cj)
    except Exception: emit("bad",show(cj))
  for k,v in obj(d,"mcpServers").items():
    for u in urls(v): emit("user",show(cj),k,u,"-")
  projs=obj(d,"projects")
  for p,pv in projs.items():
    for k,v in obj(pv,"mcpServers").items():
      for u in urls(v): emit("local",show(p),k,u,"-")
  usd={}
  try: usd=load(us) if os.path.exists(us) else {}
  except Exception: usd={}
  def state(p,pv,k):
    srcs=[pv,usd]
    for f in (os.path.join(p,".claude","settings.json"),os.path.join(p,".claude","settings.local.json")):
      try:
        if os.path.exists(f): srcs.append(load(f))
      except Exception: pass
    if any(k in lst(s,"disabledMcpjsonServers") for s in srcs): return "disabled"
    if any(k in lst(s,"enabledMcpjsonServers") or (isinstance(s,dict) and s.get("enableAllProjectMcpServers") is True) for s in srcs): return "approved"
    return "pending"
  seen=set()
  for p in list(projs.keys())+[cwd]:
    n=os.path.normcase(os.path.abspath(p))
    if n in seen: continue
    seen.add(n)
    f=os.path.join(p,".mcp.json")
    if not os.path.isfile(f): continue
    emit("seen-project",show(f))
    try: m=load(f)
    except Exception:
      emit("bad",show(f))
      continue
    for k,v in obj(m,"mcpServers").items():
      for u in urls(v): emit("project",show(f),k,u,state(p,obj(projs,p),k))
  for f in desks:
    emit("seen-desktop",show(f))
    try: m=load(f)
    except Exception:
      emit("bad",show(f))
      continue
    for k,v in obj(m,"mcpServers").items():
      for u in urls(v): emit("desktop",show(f),k,u,"ca" if obj(v,"env").get("NODE_EXTRA_CA_CERTS") else "noca")
elif cmd=="fix-desktop":
  f,mcp,pem=a[1:4]
  hubs=a[4:]
  d=load(f)
  done=[]
  kept=[]
  same=lambda x: isinstance(x,str) and x.replace("\\","/").lower()==pem.replace("\\","/").lower()
  for k,v in obj(d,"mcpServers").items():
    if not isinstance(v,dict): continue
    url=v["url"] if isinstance(v.get("url"),str) else None
    args=lst(v,"args")
    strs=([url] if url else [])+[x for x in args if isinstance(x,str)]
    if not any(h in s for h in hubs for s in strs): continue
    cur=obj(v,"env").get("NODE_EXTRA_CA_CERTS")
    if cur and not same(cur):
      kept.append(k)
      continue
    for h in hubs:
      if h.startswith("http://"):
        if url: url=url.replace(h,mcp)
        args=[x.replace(h,mcp) if isinstance(x,str) else x for x in args]
    if url: v["url"]=url
    if isinstance(v.get("args"),list): v["args"]=[x for x in args if x!="--allow-http"]
    env=obj(v,"env")
    env["NODE_EXTRA_CA_CERTS"]=pem
    v["env"]=env
    done.append(k)
  if done: save_keep(f,d)
  print(" ".join(done+["!"+k for k in kept]))
elif cmd=="desk-auth":
  f,mode=a[1:3]
  hubs=a[3:]
  d=load(f)
  done=[]
  def hdr(x,y): return x=="--header" and isinstance(y,str) and y.split(":",1)[0].strip().lower()=="x-hub-auth"
  for k,v in obj(d,"mcpServers").items():
    if not isinstance(v,dict) or not isinstance(v.get("args"),list): continue
    args=v["args"]
    if not any(h in x for h in hubs for x in args if isinstance(x,str)): continue
    out=[]
    i=0
    while i<len(args):
      if hdr(args[i],args[i+1] if i+1<len(args) else None):
        i+=2
        continue
      if isinstance(args[i],str) and args[i].lower().startswith("--header=x-hub-auth"):
        i+=1
        continue
      out.append(args[i])
      i+=1
    if mode=="oauth": out+=["--header","X-Hub-Auth:oauth"]
    if out!=args:
      v["args"]=out
      done.append(k)
  if done: save_keep(f,d)
  print(" ".join(done) if done else "=")
elif cmd=="user-entry":
  cj,name,mcp=a[1:4]
  mode=a[4] if len(a)>4 and a[4] not in ("","-") else None
  hh=a[5] if mode=="helper" and len(a)>5 else None
  try: v=obj(load(cj),"mcpServers").get(name) if os.path.exists(cj) else None
  except Exception: v=None
  drop={"helper":("authorization","x-hub-auth"),"oauth":("authorization","x-hub-auth"),"oauth-off":("x-hub-auth",)}.get(mode,())
  strip=lambda h: {k:x for k,x in h.items() if k.lower() not in drop}
  def want(h):
    w=strip(h)
    if mode=="oauth": w["X-Hub-Auth"]="oauth"
    return w
  st,ks,n="plain",[],None
  if isinstance(v,dict) and isinstance(v.get("url"),str):
    same=v.get("type")=="http" and v["url"]==mcp
    if mode is not None:
      same=same and obj(v,"headers")==want(obj(v,"headers")) and (v.get("headersHelper")==hh if mode=="helper" else (mode!="oauth" or "headersHelper" not in v))
    if same: st="same"
    else:
      ks=[k for k in v if k not in ("type","url") and not (mode in ("helper","oauth") and k=="headersHelper")]
      if ks or mode is not None:
        st,n="carry",{"type":"http","url":mcp}
        for k in ks: n[k]=v[k]
        if mode is not None:
          h=want(obj(v,"headers"))
          if h: n["headers"]=h
          else: n.pop("headers",None)
          if mode=="helper": n["headersHelper"]=hh
        ks=[k for k in n if k not in ("type","url")]
  elif mode in ("helper","oauth"):
    st,n="carry",{"type":"http","url":mcp}
    if mode=="oauth": n["headers"]={"X-Hub-Auth":"oauth"}
    else: n["headersHelper"]=hh
    ks=[k for k in n if k not in ("type","url")]
  dump=lambda x: json.dumps(x,ensure_ascii=False,separators=(",",":"))
  print("\n".join([st," ".join(ks) if n else "-",dump(n) if n else "-",dump(v) if n else "-"]))
elif cmd=="user-diff":
  cj,name,want=a[1:4]
  w=json.loads(want)
  try: v=obj(load(cj),"mcpServers").get(name)
  except Exception: v=None
  if not isinstance(v,dict): v={}
  c=lambda x: json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"))
  print(" ".join(k for k in w if k not in v or c(v[k])!=c(w[k])))
elif cmd=="user-write":
  cj,name,want,bak=a[1:5]
  try:
    real=os.path.realpath(cj)
    txt=""
    if os.path.exists(real):
      with open(real,encoding="utf-8-sig") as f: txt=f.read()
    parse=lambda: json.loads(txt) if txt.strip() else {}
    d,o=parse(),parse()
    mode=os.stat(real).st_mode&0o777 if os.path.exists(real) else 0o600
    if not isinstance(d,dict): raise ValueError("not-object")
    if d.get("mcpServers") is None: d["mcpServers"]={}
    if not isinstance(d["mcpServers"],dict): raise ValueError("mcpServers-not-object")
    w=json.loads(want)
    if bak!="-" and name in d["mcpServers"]:
      fd=os.open(bak,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
      with os.fdopen(fd,"w",encoding="utf-8",newline="\n") as b: b.write(json.dumps(d["mcpServers"][name],ensure_ascii=False,separators=(",",":"))+"\n")
    d["mcpServers"][name]=w
    c=lambda x: json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"))
    def rest(x):
      y=dict(x)
      s=dict(y["mcpServers"]) if isinstance(y.get("mcpServers"),dict) else {}
      s.pop(name,None)
      y["mcpServers"]=s
      return c(y)
    t=os.path.join(os.path.dirname(real),os.path.basename(real)+".tmp-hubtls-"+str(os.getpid()))
    fd=os.open(t,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    try:
      with os.fdopen(fd,"w",encoding="utf-8",newline="\n") as f2:
        json.dump(d,f2,ensure_ascii=False,indent=2)
        f2.write("\n")
      with open(t,encoding="utf-8") as f3: n=json.load(f3)
      if rest(n)!=rest(o) or c(n["mcpServers"].get(name))!=c(w): raise ValueError("verify")
      os.chmod(t,mode)
      os.replace(t,real)
    except BaseException:
      try: os.remove(t)
      except OSError: pass
      raise
    print("ok")
  except Exception as e:
    print("fail: "+(str(e) or type(e).__name__).splitlines()[0][:120])
elif cmd=="user-auth":
  cj,name=a[1:3]
  try: v=obj(load(cj),"mcpServers").get(name) if os.path.exists(cj) else None
  except Exception: v=None
  if not isinstance(v,dict): print("-")
  else:
    hs=[k.lower() for k in obj(v,"headers")]
    f=[x for x,ok in (("X-Hub-Auth","x-hub-auth" in hs),("Authorization","authorization" in hs),("headersHelper","headersHelper" in v)) if ok]
    print(" ".join(f) if f else "none")
elif cmd=="pair-body":
  print(json.dumps({"name":a[1],"owner":a[2]},ensure_ascii=False,separators=(",",":")))
elif cmd=="pair-field":
  try: v=json.loads(sys.stdin.read())
  except Exception: v=None
  x=v.get(a[1]) if isinstance(v,dict) else None
  print("-" if x in ("",None) else str(x))
elif cmd=="pair-state":
  try: v=json.loads(sys.stdin.read())
  except Exception: v=None
  if isinstance(v,dict) and v.get("id") and v.get("secret"):
    print(json.dumps({"hub":a[1],"name":a[2],"until":int(a[3]),"pollS":int(a[4]),"id":v["id"],"secret":v["secret"]},ensure_ascii=False,separators=(",",":")))
elif cmd=="user-list":
  try: d=load(a[1]) if os.path.exists(a[1]) else {}
  except Exception: d={}
  for k,v in obj(d,"mcpServers").items():
    if isinstance(v,dict) and isinstance(v.get("url"),str): emit(k,v["url"])
elif cmd=="user-hh":
  try: v=obj(load(a[1]),"mcpServers").get(a[2]) if os.path.exists(a[1]) else None
  except Exception: v=None
  print(v["headersHelper"] if isinstance(v,dict) and isinstance(v.get("headersHelper"),str) and v["headersHelper"] else "-")
elif cmd=="user-remove":
  cj,name,url=a[1:4]
  try:
    real=os.path.realpath(cj)
    if not os.path.exists(real): print("none")
    else:
      with open(real,encoding="utf-8-sig") as f: txt=f.read()
      parse=lambda: json.loads(txt) if txt.strip() else {}
      d,o=parse(),parse()
      s=d.get("mcpServers") if isinstance(d,dict) else None
      v=s.get(name) if isinstance(s,dict) else None
      if not isinstance(v,dict): print("none")
      elif v.get("url")!=url: print("other:"+(v["url"] if isinstance(v.get("url"),str) else "-"))
      else:
        mode=os.stat(real).st_mode&0o777
        del s[name]
        c=lambda x: json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"))
        def rest(x):
          y=dict(x)
          m=dict(y["mcpServers"]) if isinstance(y.get("mcpServers"),dict) else {}
          m.pop(name,None)
          y["mcpServers"]=m
          return c(y)
        t=os.path.join(os.path.dirname(real),os.path.basename(real)+".tmp-hubtls-"+str(os.getpid()))
        fd=os.open(t,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        try:
          with os.fdopen(fd,"w",encoding="utf-8",newline="\n") as f2:
            json.dump(d,f2,ensure_ascii=False,indent=2)
            f2.write("\n")
          with open(t,encoding="utf-8") as f3: n=json.load(f3)
          if rest(n)!=rest(o) or name in n.get("mcpServers",{}): raise ValueError("verify")
          os.chmod(t,mode)
          os.replace(t,real)
        except BaseException:
          try: os.remove(t)
          except OSError: pass
          raise
        print("ok")
  except Exception as e:
    print("fail: "+(str(e) or type(e).__name__).splitlines()[0][:120])
elif cmd=="drop-env":
  p=a[1]
  try:
    if not os.path.exists(p): print("none")
    else:
      d=json.load(open(p,encoding="utf-8-sig"))
      e=d.get("env") if isinstance(d,dict) else None
      if not isinstance(e,dict) or "NODE_EXTRA_CA_CERTS" not in e: print("none")
      else:
        del e["NODE_EXTRA_CA_CERTS"]
        f=open(p,"w",encoding="utf-8",newline="\n");json.dump(d,f,ensure_ascii=False,indent=2);f.write("\n");f.close()
        print("ok")
  except Exception as e:
    print("fail: "+(str(e) or type(e).__name__).splitlines()[0][:120])
'
NODE_PROG='const fs=require("fs"),path=require("path");
const a=process.argv.slice(1),cmd=a[0];
const load=(p)=>JSON.parse(fs.readFileSync(p,"utf8").replace(/^\uFEFF/,""));
const show=(p)=>String(p).replace(/\\/g,"/");
const emit=(...f)=>console.log(f.map((x)=>x===""||x==null?"-":String(x)).join("\t"));
const obj=(d,k)=>{const v=d&&typeof d==="object"?d[k]:null;return v&&typeof v==="object"&&!Array.isArray(v)?v:{}};
const lst=(d,k)=>{const v=d&&typeof d==="object"?d[k]:null;return Array.isArray(v)?v:[]};
const isFile=(f)=>{try{return fs.statSync(f).isFile()}catch(e){return false}};
const saveKeep=(f,d)=>{let real=f;try{real=fs.realpathSync(f)}catch(e){}const t=real+".tmp-hubtls";fs.writeFileSync(t,JSON.stringify(d,null,2)+"\n");try{fs.chmodSync(t,fs.statSync(real).mode&0o777)}catch(e){}fs.renameSync(t,real)};
if(cmd==="get-env"){let v="";try{v=obj(load(a[1]),"env").NODE_EXTRA_CA_CERTS||""}catch(e){}console.log(v)}
else if(cmd==="scan"){
  const [cj,name,port,cwd,us]=a.slice(1,6),desks=a.slice(6);
  const urls=(v)=>{const vals=[];if(v&&typeof v==="object"){if(typeof v.url==="string")vals.push(v.url);for(const x of lst(v,"args"))if(typeof x==="string")vals.push(x)}
    const r=[];for(const s of vals)for(const m of s.matchAll(/https?:\/\/[^\s\x22\x27]+/g)){const u=m[0],au=u.split("://")[1].split("/")[0],i=au.lastIndexOf(":");
      const p=i>=0&&!au.endsWith("]")?au.slice(i+1):"";if(p===port)r.push(u)}return r};
  let d={};if(fs.existsSync(cj)){try{d=load(cj)}catch(e){emit("bad",show(cj))}}
  for(const [k,v] of Object.entries(obj(d,"mcpServers")))for(const u of urls(v))emit("user",show(cj),k,u,"-");
  const projs=obj(d,"projects");
  for(const [p,pv] of Object.entries(projs))for(const [k,v] of Object.entries(obj(pv,"mcpServers")))for(const u of urls(v))emit("local",show(p),k,u,"-");
  let usd={};try{if(fs.existsSync(us))usd=load(us)}catch(e){}
  const state=(p,pv,k)=>{const srcs=[pv,usd];
    for(const f of [path.join(p,".claude","settings.json"),path.join(p,".claude","settings.local.json")]){try{if(fs.existsSync(f))srcs.push(load(f))}catch(e){}}
    if(srcs.some((s)=>lst(s,"disabledMcpjsonServers").includes(k)))return "disabled";
    if(srcs.some((s)=>lst(s,"enabledMcpjsonServers").includes(k)||(s&&s.enableAllProjectMcpServers===true)))return "approved";
    return "pending"};
  const seen=new Set();
  for(const p of [...Object.keys(projs),cwd]){const r=path.resolve(p),n=process.platform==="win32"?r.toLowerCase():r;if(seen.has(n))continue;seen.add(n);
    const f=path.join(p,".mcp.json");if(!isFile(f))continue;emit("seen-project",show(f));
    let m;try{m=load(f)}catch(e){emit("bad",show(f));continue}
    for(const [k,v] of Object.entries(obj(m,"mcpServers")))for(const u of urls(v))emit("project",show(f),k,u,state(p,obj(projs,p),k))}
  for(const f of desks){emit("seen-desktop",show(f));let m;try{m=load(f)}catch(e){emit("bad",show(f));continue}
    for(const [k,v] of Object.entries(obj(m,"mcpServers")))for(const u of urls(v))emit("desktop",show(f),k,u,obj(v,"env").NODE_EXTRA_CA_CERTS?"ca":"noca")}
}
else if(cmd==="fix-desktop"){
  const [f,mcp,pem]=a.slice(1,4),hubs=a.slice(4);const d=load(f);const done=[],kept=[];
  const same=(x)=>typeof x==="string"&&x.replace(/\\/g,"/").toLowerCase()===pem.replace(/\\/g,"/").toLowerCase();
  for(const [k,v] of Object.entries(obj(d,"mcpServers"))){if(!v||typeof v!=="object"||Array.isArray(v))continue;
    let url=typeof v.url==="string"?v.url:null;let args=lst(v,"args");
    const strs=[...(url?[url]:[]),...args.filter((x)=>typeof x==="string")];
    if(!hubs.some((h)=>strs.some((s)=>s.includes(h))))continue;
    const cur=obj(v,"env").NODE_EXTRA_CA_CERTS;if(cur&&!same(cur)){kept.push(k);continue}
    for(const h of hubs)if(h.startsWith("http://")){if(url)url=url.split(h).join(mcp);args=args.map((x)=>typeof x==="string"?x.split(h).join(mcp):x)}
    if(url)v.url=url;if(Array.isArray(v.args))v.args=args.filter((x)=>x!=="--allow-http");
    const env=obj(v,"env");env.NODE_EXTRA_CA_CERTS=pem;v.env=env;done.push(k)}
  if(done.length)saveKeep(f,d)
  console.log([...done,...kept.map((k)=>"!"+k)].join(" "))
}
else if(cmd==="desk-auth"){
  const [f,mode]=a.slice(1,3),hubs=a.slice(3);const d=load(f);const done=[];
  const hdr=(x,y)=>x==="--header"&&typeof y==="string"&&y.split(":")[0].trim().toLowerCase()==="x-hub-auth";
  for(const [k,v] of Object.entries(obj(d,"mcpServers"))){if(!v||typeof v!=="object"||Array.isArray(v)||!Array.isArray(v.args))continue;
    const args=v.args;if(!hubs.some((h)=>args.some((x)=>typeof x==="string"&&x.includes(h))))continue;
    const out=[];for(let i=0;i<args.length;i++){if(hdr(args[i],args[i+1])){i++;continue}if(typeof args[i]==="string"&&args[i].toLowerCase().startsWith("--header=x-hub-auth"))continue;out.push(args[i])}
    if(mode==="oauth")out.push("--header","X-Hub-Auth:oauth");
    if(JSON.stringify(out)!==JSON.stringify(args)){v.args=out;done.push(k)}}
  if(done.length)saveKeep(f,d)
  console.log(done.length?done.join(" "):"=")
}
else if(cmd==="user-entry"){
  const [cj,name,mcp]=a.slice(1,4);const mode=a.length>4&&a[4]!==""&&a[4]!=="-"?a[4]:null;const hh=mode==="helper"&&a.length>5?a[5]:null;
  let v=null;try{if(fs.existsSync(cj))v=obj(load(cj),"mcpServers")[name]}catch(e){v=null}
  const drop={"helper":["authorization","x-hub-auth"],"oauth":["authorization","x-hub-auth"],"oauth-off":["x-hub-auth"]}[mode]||[];
  const strip=(h)=>Object.fromEntries(Object.entries(h).filter(([k])=>!drop.includes(k.toLowerCase())));
  const want=(h)=>{const w=strip(h);if(mode==="oauth")w["X-Hub-Auth"]="oauth";return w};
  const canon=(x)=>Array.isArray(x)?"["+x.map(canon).join(",")+"]":x&&typeof x==="object"?"{"+Object.keys(x).sort().map((k)=>JSON.stringify(k)+":"+canon(x[k])).join(",")+"}":JSON.stringify(x);
  let st="plain",ks=[],n=null;
  if(v&&typeof v==="object"&&!Array.isArray(v)&&typeof v.url==="string"){
    let same=v.type==="http"&&v.url===mcp;
    if(mode!==null)same=same&&canon(obj(v,"headers"))===canon(want(obj(v,"headers")))&&(mode==="helper"?v.headersHelper===hh:(mode!=="oauth"||!("headersHelper" in v)));
    if(same)st="same";
    else{ks=Object.keys(v).filter((k)=>k!=="type"&&k!=="url"&&!((mode==="helper"||mode==="oauth")&&k==="headersHelper"));
      if(ks.length||mode!==null){st="carry";n={type:"http",url:mcp};for(const k of ks)n[k]=v[k];
        if(mode!==null){const h=want(obj(v,"headers"));if(Object.keys(h).length)n.headers=h;else delete n.headers;if(mode==="helper")n.headersHelper=hh}
        ks=Object.keys(n).filter((k)=>k!=="type"&&k!=="url")}}}
  else if(mode==="helper"||mode==="oauth"){st="carry";n={type:"http",url:mcp};if(mode==="oauth")n.headers={"X-Hub-Auth":"oauth"};else n.headersHelper=hh;ks=Object.keys(n).filter((k)=>k!=="type"&&k!=="url")}
  console.log([st,n?ks.join(" "):"-",n?JSON.stringify(n):"-",n?JSON.stringify(v):"-"].join("\n"))
}
else if(cmd==="user-auth"){
  const [cj,name]=a.slice(1,3);let v=null;try{if(fs.existsSync(cj))v=obj(load(cj),"mcpServers")[name]}catch(e){v=null}
  if(!v||typeof v!=="object"||Array.isArray(v))console.log("-");
  else{const hs=Object.keys(obj(v,"headers")).map((k)=>k.toLowerCase());
    const f=[["X-Hub-Auth",hs.includes("x-hub-auth")],["Authorization",hs.includes("authorization")],["headersHelper","headersHelper" in v]].filter((x)=>x[1]).map((x)=>x[0]);
    console.log(f.length?f.join(" "):"none")}
}
else if(cmd==="user-diff"){
  const [cj,name,want]=a.slice(1,4);const w=JSON.parse(want);let v=null;try{v=obj(load(cj),"mcpServers")[name]}catch(e){v=null}
  if(!v||typeof v!=="object"||Array.isArray(v))v={};
  const c=(x)=>Array.isArray(x)?"["+x.map(c).join(",")+"]":x&&typeof x==="object"?"{"+Object.keys(x).sort().map((k)=>JSON.stringify(k)+":"+c(x[k])).join(",")+"}":JSON.stringify(x);
  console.log(Object.keys(w).filter((k)=>!Object.prototype.hasOwnProperty.call(v,k)||c(v[k])!==c(w[k])).join(" "))
}
else if(cmd==="user-write"){
  const [cj,name,want,bak]=a.slice(1,5);
  try{let real=cj;try{real=fs.realpathSync(cj)}catch(e){}
    const ex=fs.existsSync(real);const txt=ex?fs.readFileSync(real,"utf8").replace(/^\uFEFF/,""):"";
    const parse=()=>txt.trim()?JSON.parse(txt):{};const d=parse(),o=parse();const mode=ex?fs.statSync(real).mode&0o777:0o600;
    const isObj=(x)=>x!==null&&typeof x==="object"&&!Array.isArray(x);
    if(!isObj(d))throw new Error("not-object");
    if(d.mcpServers===undefined||d.mcpServers===null)d.mcpServers={};
    if(!isObj(d.mcpServers))throw new Error("mcpServers-not-object");
    const w=JSON.parse(want);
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
}
else if(cmd==="pair-body"){console.log(JSON.stringify({name:a[1],owner:a[2]}))}
else if(cmd==="pair-field"){let v=null;try{v=JSON.parse(fs.readFileSync(0,"utf8"))}catch(e){v=null}
  const x=v&&typeof v==="object"&&!Array.isArray(v)?v[a[1]]:undefined;console.log(x===undefined||x===null||x===""?"-":String(x))}
else if(cmd==="pair-state"){let v=null;try{v=JSON.parse(fs.readFileSync(0,"utf8"))}catch(e){v=null}
  if(v&&typeof v==="object"&&v.id&&v.secret)console.log(JSON.stringify({hub:a[1],name:a[2],until:Number(a[3]),pollS:Number(a[4]),id:v.id,secret:v.secret}))}
else if(cmd==="user-list"){let d={};try{if(fs.existsSync(a[1]))d=load(a[1])}catch(e){}
  for(const [k,v] of Object.entries(obj(d,"mcpServers")))if(v&&typeof v==="object"&&!Array.isArray(v)&&typeof v.url==="string")emit(k,v.url)}
else if(cmd==="user-hh"){let v=null;try{if(fs.existsSync(a[1]))v=obj(load(a[1]),"mcpServers")[a[2]]}catch(e){v=null}
  console.log(v&&typeof v==="object"&&!Array.isArray(v)&&typeof v.headersHelper==="string"&&v.headersHelper?v.headersHelper:"-")}
else if(cmd==="user-remove"){
  const [cj,name,url]=a.slice(1,4);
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
  try{if(!fs.existsSync(a[1]))console.log("none");
    else{const d=load(a[1]);const e=d&&typeof d==="object"&&d.env&&typeof d.env==="object"&&!Array.isArray(d.env)?d.env:null;
      if(!e||!Object.prototype.hasOwnProperty.call(e,"NODE_EXTRA_CA_CERTS"))console.log("none");
      else{delete e.NODE_EXTRA_CA_CERTS;fs.writeFileSync(a[1],JSON.stringify(d,null,2)+"\n");console.log("ok")}}}
  catch(e){console.log("fail: "+String((e&&e.message)||e).split("\n")[0].slice(0,120))}
}'
json_do() { # 위 두 프로그램 중 JSON_TOOL 로 — 출력의 CR 은 지운다(Windows 파이썬은 \r\n 으로 쓴다)
  if [ "$JSON_TOOL" = node ]; then node -e "$NODE_PROG" "$@"; else PYTHONIOENCODING=utf-8 "$JSON_TOOL" -c "$PY_PROG" "$@"; fi | tr -d '\r'
}

fp_of() { # PEM 파일 → AA:BB:… (대문자 · 콜론)
  if command -v openssl > /dev/null 2>&1; then
    openssl x509 -in "$1" -noout -fingerprint -sha256 2> /dev/null | sed 's/^[^=]*=//' | tr 'a-f' 'A-F'
  elif [ "$JSON_TOOL" = node ]; then
    node -e 'const c=new (require("crypto").X509Certificate)(require("fs").readFileSync(process.argv[1]));console.log(c.fingerprint256)' "$(native "$1")"
  elif [ -n "$JSON_TOOL" ]; then
    PYTHONIOENCODING=utf-8 "$JSON_TOOL" -c 'import ssl,hashlib,sys;h=hashlib.sha256(ssl.PEM_cert_to_DER_cert(open(sys.argv[1]).read())).hexdigest().upper();print(":".join(h[i:i+2] for i in range(0,64,2)))' "$(native "$1")"
  fi
}

# 인증서 파일 $1 에 허브 CA($2 — PEM 한 장)가 들었나 — 여러 장을 이은 파일(사내 CA + 허브 CA)도 본다: 본문(base64)을 공백 없이 대조
# Every certificate of $2 is in $1, each on its own — a bundle of several hubs too (joined, the bodies never matched a
# file with two or more, because the BEGIN · END lines sit between them)
has_ca() {
  [ -f "$1" ] || return 1
  local have b n=0
  have="$(tr -d ' \r\n\t' < "$1" 2> /dev/null)"
  while IFS= read -r b; do
    [ -n "$b" ] || continue
    n=$((n + 1))
    case "$have" in *"$b"*) ;; *) return 1 ;; esac
  done << EOF
$(pem_bodies "$2")
EOF
  [ "$n" -gt 0 ]
}
# 같은 파일 자리인가 — 역슬래시 · 대소문자 무시(settings 에 C:\… 로 적힌 옛 값도 같은 자리로)
same_path() { [ "$(printf '%s' "$1" | tr '\\' '/' | tr 'A-Z' 'a-z')" = "$(printf '%s' "$2" | tr '\\' '/' | tr 'A-Z' 'a-z')" ]; }

# ── 여러 허브(D17 · ADR-005 05b R6 — 옛 판은 CA 를 한 파일에 덮어써 둘째 허브를 설정하면 첫 허브의 TLS 가 깨졌다) ──
#   허브마다 CA 하나 = $CAD/<이름표>.pem(받은 바이트 그대로) · 기록 = $CAD/<이름표>.hub 한 줄(REST 주소 TAB MCP 주소 TAB MCP 항목 이름 · 모르면 -)
#   → 묶음 $PEM = 그 CA 들을 이름표 차례로 이은 것(settings 의 NODE_EXTRA_CA_CERTS · wait-inbox · run-on-machine 이 그대로 이 파일을 쓴다 ·
#   허브 하나면 그 CA 의 받은 바이트 그대로 = 옛 판과 같은 파일). 묶는 것은 이 스크립트가 받은 허브 CA 뿐 — 남의 CA 는 지금처럼 안 건드린다.
#   이름표 = CA 지문(SHA-256) 앞 8자(소문자): 허브 PC 의 IP 가 바뀌어도(서버 인증서만 다시 — make-hub-tls --renew-server) 같고 · 허브 이름(CA 의
#   CN = 허브 PC 이름)은 겹칠 수 있다 · 8자 = MCP 항목 이름 mcp-agent-hub-<이름표> 의 툴 이름(mcp__<항목>__<툴>)이 64자 안에 든다.
#   CA 를 새로 만든 허브 = 새 이름표 — 같은 MCP 주소(또는 그 주소가 지금 이 허브 CA 로 닿는)의 옛 이름표는 그 허브의 옛 CA 라 뺀다.
label_of() { printf '%s' "$1" | tr -d ':' | tr 'A-F' 'a-f' | cut -c1-8; }
is_label() { case "$1" in '' | *[!0-9a-f]*) return 1 ;; esac; [ "${#1}" = 8 ]; }
# 인증서 파일 → 장마다 본문(base64 · 공백 없이) 한 줄
pem_bodies() { tr -d '\r' < "$1" 2> /dev/null | awk '/-----BEGIN CERTIFICATE-----/ { b = ""; on = 1; next } /-----END CERTIFICATE-----/ { if (on) print b; on = 0; next } on { gsub(/[ \t]/, ""); b = b $0 }'; }
hub_labels() { # 허브별 자리의 이름표(차례대로) — <8자>.pem 만
  local f b
  for f in "$CAD"/*.pem; do
    [ -f "$f" ] || continue
    b=${f##*/}
    b=${b%.pem}
    is_label "$b" && printf '%s\n' "$b"
  done
}
rec_get() { # $1 이름표 · $2 rest · url · name → 기록의 그 칸(없으면 빈 값)
  [ -f "$CAD/$1.hub" ] || return 0
  local r u n
  IFS="$TAB" read -r r u n < "$CAD/$1.hub"
  case "$2" in rest) printf '%s' "$r" ;; url) printf '%s' "$u" ;; name) printf '%s' "$n" ;; esac
}
rec_put() { # $1 이름표 · $2 REST · $3 MCP 주소 · $4 항목 이름 — 같으면 안 쓴다
  local want="$2$TAB$3$TAB$4"
  if [ -f "$CAD/$1.hub" ] && [ "$(cat "$CAD/$1.hub")" = "$want" ]; then return 0; fi
  printf '%s\n' "$want" > "$CAD/$1.hub"
}
build_bundle() { # $1 = 만들 파일 — 허브별 CA 를 이름표 차례로 잇는다(앞 파일 끝에 줄바꿈이 없으면 사이에 하나)
  local l prev=""
  : > "$1" || return 1
  for l in $(hub_labels); do
    if [ -n "$prev" ] && [ -n "$(tail -c 1 "$prev")" ]; then printf '\n' >> "$1"; fi
    cat "$CAD/$l.pem" >> "$1" || return 1
    prev="$CAD/$l.pem"
  done
}
known_bodies() { local l; for l in $(hub_labels); do pem_bodies "$CAD/$l.pem"; done; }
# 묶음 $1 의 장 중 허브별 파일에 없는 것 · 허브별 파일 중 묶음 $1 에 없는 것 — 수
count_missing() { # $1 = 찾을 장들(줄마다) · $2 = 있는 장들(줄마다)
  local b n=0
  while IFS= read -r b; do
    [ -n "$b" ] || continue
    case "$NL$2$NL" in *"$NL$b$NL"*) ;; *) n=$((n + 1)) ;; esac
  done << EOF
$1
EOF
  echo "$n"
}
tls_with() { # 주소 $1 에 CA 파일 $2 로 TLS 가 통하나(경로 없이 — probe 와 같은 까닭)
  local c="${1#https://}"
  c="$(curl -s -m 3 --cacert "$2" -o /dev/null -w '%{http_code}' "https://${c%%/*}/" < /dev/null 2> /dev/null)"
  [ -n "$c" ] && [ "$c" != 000 ]
}
ulist_url() { # user 범위 항목 $1 의 주소(없으면 빈 값 · ULIST = user-list 를 한 번 읽어 둔 것)
  local k u
  while IFS="$TAB" read -r k u; do
    if [ -n "$k" ] && [ "$k" = "$1" ]; then printf '%s' "$u"; return 0; fi
  done << EOF
$ULIST
EOF
}

fp1_of() { # PEM 파일 → SHA-1 16진(소문자 · 콜론 없음) — Windows 신뢰 저장소에서 찾을 때
  if command -v openssl > /dev/null 2>&1; then
    openssl x509 -in "$1" -noout -fingerprint -sha1 2> /dev/null | sed 's/^[^=]*=//' | tr -d ':' | tr 'A-F' 'a-f'
  elif [ "$JSON_TOOL" = node ]; then
    node -e 'const c=new (require("crypto").X509Certificate)(require("fs").readFileSync(process.argv[1]));console.log(c.fingerprint.replace(/:/g,"").toLowerCase())' "$(native "$1")"
  elif [ -n "$JSON_TOOL" ]; then
    PYTHONIOENCODING=utf-8 "$JSON_TOOL" -c 'import ssl,hashlib,sys;print(hashlib.sha1(ssl.PEM_cert_to_DER_cert(open(sys.argv[1]).read())).hexdigest())' "$(native "$1")"
  fi
}
NSS_NICK="mcp-agent-hub CA"
# 브라우저 CA 신뢰(운영체제 저장소)에 있나 → yes · no · unknown(못 본다) — 읽기만
trust_state() {
  if [ -n "${HUB_TRUST_CHECK_CMD:-}" ]; then if "$HUB_TRUST_CHECK_CMD" "$(native "$1")" > /dev/null 2>&1; then echo yes; else echo no; fi; return; fi
  case "$(uname -s 2> /dev/null)" in
    MINGW* | MSYS* | CYGWIN*)
      local t
      t="$(fp1_of "$1")"
      if [ -z "$t" ] || ! command -v certutil > /dev/null 2>&1; then echo unknown
      elif certutil -user -verifystore Root "$t" > /dev/null 2>&1; then echo yes
      else echo no; fi ;;
    Darwin) if security verify-cert -c "$1" > /dev/null 2>&1; then echo yes; else echo no; fi ;;
    Linux)
      if command -v certutil > /dev/null 2>&1 && [ -d "$HOME/.pki/nssdb" ]; then
        if certutil -d "sql:$HOME/.pki/nssdb" -L -n "$NSS_NICK" > /dev/null 2>&1; then echo yes; else echo no; fi
      else echo unknown; fi ;;
    *) echo unknown ;;
  esac
}
# 운영체제 신뢰 저장소에 넣는다 → 0 넣음 · 1 실패 · 2 이 운영체제는 손으로(안내를 찍었다)
trust_add() {
  if [ -n "${HUB_TRUST_CMD:-}" ]; then "$HUB_TRUST_CMD" "$(native "$1")"; return $?; fi
  case "$(uname -s 2> /dev/null)" in
    MINGW* | MSYS* | CYGWIN*) certutil -user -addstore Root "$(native "$1")" ;;
    Darwin) security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "$1" ;;
    Linux)
      if command -v certutil > /dev/null 2>&1; then
        if [ ! -d "$HOME/.pki/nssdb" ]; then mkdir -p "$HOME/.pki/nssdb" && certutil -d "sql:$HOME/.pki/nssdb" -N --empty-password || return 1; fi
        certutil -d "sql:$HOME/.pki/nssdb" -A -t "C,," -n "$NSS_NICK" -i "$1"
      else
        msg "   ⚠️ NSS certutil(libnss3-tools)이 없다 — 설치하지 않는다(외부 도구 설치는 보류). Chrome · Firefox 설정 → 인증서 → 가져오기: $1" \
          "   ⚠️ NSS certutil (libnss3-tools) is not installed — the script does not install it (installing outside tools is on hold). Chrome · Firefox settings → Certificates → Import: $1"
        return 2
      fi ;;
    *) msg "   ⚠️ 이 운영체제는 손으로 — 브라우저 설정 → 인증서 → 가져오기: $1" "   ⚠️ On this operating system, do it by hand — browser settings → Certificates → Import: $1"; return 2 ;;
  esac
}

# ── 허브 빼기(--forget · 머리 주석 "허브 빼기") — 허브에 닿지 않는다 · 지울 수 있는지 먼저 보고 안 되면 아무것도 안 지운다 ──
if [ "$FMODE" = 1 ]; then
  hub_list() { local l; for l in $(hub_labels); do echo "      $l · $(rec_get "$l" url) · $(rec_get "$l" name)"; done; }
  msg "허브 빼기 — $FORGET" "Remove a hub — $FORGET"
  [ -n "$JSON_TOOL" ] || { note "🔴 빼기는 python3 · node 중 하나가 있어야 한다(~/.claude.json 의 그 항목만 지운다)" "🔴 Removing needs one of python3 · node (only that entry in ~/.claude.json is removed)"; exit 1; }
  FL=""
  if is_label "$FORGET" && [ -f "$CAD/$FORGET.pem" ]; then FL=$FORGET
  else
    FN_HITS=""
    for l in $(hub_labels); do [ "$(rec_get "$l" name)" = "$FORGET" ] && FN_HITS="$FN_HITS $l"; done
    set -- $FN_HITS
    if [ "$#" -gt 1 ]; then
      note "🔴 그 이름의 허브가 둘 이상이다 —$FN_HITS → 이름표로: bash setup-hub-tls.sh --forget <이름표>" "🔴 More than one hub has that name —$FN_HITS → by label: bash setup-hub-tls.sh --forget <label>"
      hub_list >&2
      exit 1
    fi
    FL=${1:-}
  fi
  if [ -z "$FL" ]; then
    note "🔴 이 기기에 그런 허브가 없다($FORGET) — 이름표(CA 지문 앞 8자) · 항목 이름으로 고른다. 있는 허브:" "🔴 No such hub on this device ($FORGET) — choose by label (first 8 of the CA fingerprint) · entry name. Hubs here:"
    if [ -n "$(hub_labels)" ]; then hub_list >&2
    elif [ -f "$PEM" ]; then note "      (허브별 자리가 아직 없다 — 그 허브에서 받은 설정 스크립트를 한 번 돌리면 허브별로 옮긴다)" "      (no per-hub files yet — running the setup script from that hub once moves them to per-hub files)"
    else note "      (없음)" "      (none)"; fi
    exit 1
  fi
  FU="$(rec_get "$FL" url)"
  FN="$(rec_get "$FL" name)"
  FOWN=0
  [ -f "$CAD/$FL.own-tokens" ] && FOWN=1
  LEFT_L=""
  for l in $(hub_labels); do [ "$l" = "$FL" ] || LEFT_L="$LEFT_L $l"; done
  # 묶음에 이 스크립트가 묶지 않은 인증서가 있으면 멈춘다(다시 묶으면 그 CA 를 잃는다 — 2) 와 같은 규칙)
  if [ -f "$PEM" ] && [ "$(count_missing "$(pem_bodies "$PEM")" "$(known_bodies)")" -gt 0 ]; then
    note "🔴 $PEM 에 이 스크립트가 묶지 않은 인증서가 있다 — 아무것도 안 지웠다(다시 묶으면 그 CA 를 잃는다). 그 인증서를 다른 파일로 옮긴 뒤 다시" "🔴 $PEM has certificates this script did not bundle — nothing was removed (bundling again would lose that CA). Move them to another file, then again"
    exit 5
  fi
  echo "   $FL · ${FU:--} · ${FN:--}"
  # 1) user 항목 — 그 기록의 이름이 그 기록의 MCP 주소를 가리킬 때만(남이 바꾼 항목 · 다른 허브는 그대로)
  case "$FN" in
    '' | -) msg "   ℹ️ 기록에 항목 이름이 없다 — user 항목은 건드리지 않는다" "   ℹ️ The record has no entry name — user entries are not touched" ;;
    *)
      case "$FU" in '' | -) R=none ;; *) R="$(json_do user-remove "$(native "$CJ")" "$FN" "$FU")" ;; esac
      case "$R" in
        ok) msg "   ✅ user 항목 $FN 을 지웠다($FU) — ~/.claude.json 의 그 항목만 · 다시 읽어 대조" "   ✅ Removed the user entry $FN ($FU) — only that entry in ~/.claude.json · reread and checked" ;;
        none) msg "   ℹ️ user 항목 $FN 이 없다 — 그대로" "   ℹ️ No user entry $FN — nothing to do" ;;
        other:*) msg "   ℹ️ user 항목 $FN 은 다른 곳(${R#other:})을 가리킨다 — 그대로 둔다(이 허브 기록의 주소가 아니다)" "   ℹ️ The user entry $FN points elsewhere (${R#other:}) — left as is (not this hub's recorded address)" ;;
        *)
          note "🔴 user 항목 $FN 을 못 지웠다(${R#fail: }) — 아무것도 안 지웠다 · 권한을 고친 뒤 다시(또는 손으로 claude mcp remove -s user $FN 뒤 다시)" "🔴 Could not remove the user entry $FN (${R#fail: }) — nothing was removed · fix the permissions and again (or by hand claude mcp remove -s user $FN, then again)"
          exit 5 ;;
      esac ;;
  esac
  # 2) 그 허브의 파일(CA · 기록 · 토큰 · 도우미) — 옛 한 파일은 그 허브가 쓰던 것이고(허브별 표시 없음) 남은 허브가 모두 허브별일 때만
  FCA="$(pem_bodies "$CAD/$FL.pem")"
  rm -f "$CAD/$FL".pem "$CAD/$FL".hub "$CAD/$FL".own-tokens "$CAD/$FL".device-token "$CAD/$FL".script-token "$CAD/$FL".auth-header.sh "$CAD/$FL".auth-header.ps1
  msg "   ✅ $(native "$CAD")/$FL.* 를 지웠다(CA · 기록 · 토큰 · 도우미)" "   ✅ Removed $(native "$CAD")/$FL.* (CA · record · tokens · helper)"
  if [ "$FOWN" = 0 ]; then
    LMINE=1
    for l in $LEFT_L; do [ -f "$CAD/$l.own-tokens" ] || LMINE=0; done
    LFILES=""
    for f in hub-script-token mcphub-device-token mcphub-auth-header.sh mcphub-auth-header.ps1; do [ -e "$DIR/$f" ] && LFILES="$LFILES $f"; done
    if [ -n "$LFILES" ] && [ "$LMINE" = 1 ]; then
      for f in $LFILES; do rm -f "$DIR/$f"; done
      msg "   ✅ 이 허브가 쓰던 옛 한 파일(토큰 · 도우미)도 지웠다 —$LFILES" "   ✅ Also removed the old single files this hub used (tokens · helper) —$LFILES"
    elif [ -n "$LFILES" ]; then
      msg "   ℹ️ 옛 한 파일(토큰 · 도우미)은 남긴다 — 남은 허브도 쓸 수 있다(허브별로 두지 않은 허브가 있다)" "   ℹ️ The old single files (tokens · helper) are kept — a remaining hub may use them (a hub without per-hub files remains)"
    fi
  fi
  # 3) 묶음 — 남은 허브로 다시(허브 하나면 그 CA 의 받은 바이트) · 마지막 허브면 묶음 · 자리 · settings 의 env 도(묶음을 가리킬 때만)
  PEM_NATIVE="$(native "$PEM")"
  if [ -n "$LEFT_L" ]; then
    BTMP="$PEM.tmp-hubtls-$$"
    build_bundle "$BTMP" && { cmp -s "$BTMP" "$PEM" || cp -f "$BTMP" "$PEM"; } || { rm -f "$BTMP"; note "🔴 $PEM 을 다시 묶지 못했다 — bash setup-hub-tls.sh(남은 허브)로 다시 묶는다" "🔴 Could not rebuild $PEM — rebuild it with bash setup-hub-tls.sh (a remaining hub)"; exit 5; }
    rm -f "$BTMP"
    set -- $LEFT_L
    msg "   ✅ 묶음 $PEM_NATIVE = 남은 허브 $#곳의 CA" "   ✅ Bundle $PEM_NATIVE = the CAs of the $# remaining hubs"
  else
    rm -f "$PEM"
    rmdir "$CAD" 2> /dev/null
    msg "   ✅ 마지막 허브 — 묶음 $PEM_NATIVE · $(native "$CAD") 도 지웠다" "   ✅ Last hub — also removed the bundle $PEM_NATIVE · $(native "$CAD")"
    CUR="$(json_do get-env "$(native "$SETTINGS")")"
    if [ -n "$CUR" ] && same_path "$CUR" "$PEM_NATIVE"; then
      cp "$SETTINGS" "$SETTINGS.bak-hubtls-$(date +%Y%m%d%H%M%S)"
      R="$(json_do drop-env "$(native "$SETTINGS")")"
      case "$R" in
        ok) msg "   ✅ settings.json env.NODE_EXTRA_CA_CERTS 를 뺐다(백업 있음)" "   ✅ Removed env.NODE_EXTRA_CA_CERTS from settings.json (backup kept)" ;;
        *) note "   ⚠️ settings.json 의 env.NODE_EXTRA_CA_CERTS 를 못 뺐다(${R#fail: }) — 손으로 뺀다(그 파일은 이제 없다)" "   ⚠️ Could not remove env.NODE_EXTRA_CA_CERTS from settings.json (${R#fail: }) — remove it by hand (that file no longer exists)"; exit 5 ;;
      esac
    elif [ -n "$CUR" ] && [ -n "$FCA" ] && tr -d ' \r\n\t' < "$CUR" 2> /dev/null | grep -qF -e "$FCA"; then
      msg "   ℹ️ settings 의 NODE_EXTRA_CA_CERTS($CUR)는 다른 파일이라 그대로 — 그 안의 이 허브 CA 는 손으로 뺀다" "   ℹ️ NODE_EXTRA_CA_CERTS in settings ($CUR) is another file, so it is left as is — remove this hub's CA from it by hand"
    fi
  fi
  msg "👉 사용자에게 전한다: 이 기기에서 허브 ${FN:-$FL}($FL · ${FU:--})를 뺐습니다 — 열려 있는 Claude Code 를 다시 시작해 주세요(그 세션은 뺀 항목을 그대로 쥐고 있다) · 이 기기의 짝짓기 기기 토큰 · 스크립트 토큰은 그 허브 대시보드의 접속 기기에서 회수" \
    "👉 Tell the user: Removed the hub ${FN:-$FL} ($FL · ${FU:--}) from this device — please restart any open Claude Code (those sessions still hold the removed entry) · revoke this device's paired device token · script token in that hub dashboard's Devices"
  exit 0
fi

TMP="$(mktemp 2> /dev/null || echo "${TMPDIR:-/tmp}/hub-tls-$$.pem")"
trap 'rm -f "$TMP"' EXIT

# 주소를 찔러 본다 → PROBE = hub(옛 http 주소 — 허브의 평문 갈래가 https_required 로 답한다) · other(그 안내의 CA 지문이 이 허브와
# 다르다 = 다른 허브의 옛 주소 · D17 — 지문을 안 알리는 옛 허브는 hub) · tls(받은 CA 로 https 가 통한다 = 이 허브) · no(아님 · 안 닿음).
# 같은 주소는 한 번만.
PROBED=""
probe() {
  local u r c
  while IFS="$TAB" read -r u r; do
    if [ -n "$u" ] && [ "$u" = "$1" ]; then PROBE=$r; return 0; fi
  done << EOF
$PROBED
EOF
  case "$1" in
    http://*)
      r="$(curl -s -m 3 "$1" < /dev/null 2> /dev/null)"
      case "$r" in
        *'"https_required"'*)
          c="$(printf '%s' "$r" | grep -o '"fingerprint_sha256":"[0-9A-Fa-f:]*"' | head -1 | sed 's/.*:"//; s/"$//' | tr 'a-f' 'A-F')"
          if [ -z "$c" ] || [ "$c" = "$GOT" ]; then PROBE=hub; else PROBE=other; fi ;;
        *) PROBE=no ;;
      esac ;;
    https://*)
      # TLS 만 보면 된다 — 경로 없이(/mcp 를 세션 없이 GET 하면 라이브 로그에 "GET stream rejected" 가 남는다)
      c="${1#https://}"
      c="$(curl -s -m 3 --cacert "$TMP" -o /dev/null -w '%{http_code}' "https://${c%%/*}/" < /dev/null 2> /dev/null)"
      if [ -n "$c" ] && [ "$c" != 000 ]; then PROBE=tls; else PROBE=no; fi ;;
    *) PROBE=no ;;
  esac
  PROBED="$PROBED$1$TAB$PROBE$NL"
}

# 여러 허브 — 다른 이름표를 본다(2) · 4) 의 이름이 함께 쓴다 · 읽기만): OTHERS = 다른 허브(이름표 TAB MCP 주소 TAB 이름 · 줄마다) ·
#   STALE = 이 허브의 옛 CA 이름표 · INHERIT = 그 옛 CA 의 항목 이름(이 허브가 이어 쓴다) · NEWREC = 기록이 없어 찾아낸 것(2) 가 쓴다)
OTHERS=""
STALE=""
INHERIT=""
NEWREC=""
ROT_FROM=""   # 옛 CA 의 이름표 — 그 허브별 도우미를 새 이름표로 옮겼다(4) 가 headersHelper 를 바꾼다)
infer() { # 기록이 없는 이름표 $1(옛 판에서 옮긴 것) → IU · IN = 그 허브의 MCP 주소 · 항목 이름(모르면 빈 값)
  #   그 CA 로 TLS 가 통하는 user 항목(https) → 없으면 user 의 mcp-agent-hub 가 https 로 이 허브가 아닌 곳(꺼진 그 허브로 본다 — 옛 판은
  #   CA 와 그 항목을 함께 썼다) → 아니면 모른다(= 이 허브의 옛 CA 로 보고 뺀다 · 옛 판이 덮어쓰던 것과 같다)
  IU=""
  IN=""
  local k u
  while IFS="$TAB" read -r k u; do
    case "$u" in https://*) ;; *) continue ;; esac
    if tls_with "$u" "$CAD/$1.pem"; then IU=$u; IN=$k; return 0; fi
  done << EOF
$ULIST
EOF
  u="$(ulist_url mcp-agent-hub)"
  case "$u" in
    https://*) if [ "$u" != "$MCP_URL" ]; then probe "$u"; [ "$PROBE" = tls ] || { IU=$u; IN=mcp-agent-hub; }; fi ;;
  esac
}
hub_is_old() { # 다른 이름표의 MCP 주소 $1 → 이 허브의 옛 CA 인가(주소를 모른다 · 이 허브의 MCP 주소 · 그 주소가 지금 이 허브 CA 로 닿는다)
  case "$1" in
    '' | - | "$MCP_URL") return 0 ;;
    https://*) probe "$1"; [ "$PROBE" = tls ] ;;
    *) return 0 ;;
  esac
}
hubs_scan() {
  local l u n
  OTHERS=""
  STALE=""
  INHERIT=""
  NEWREC=""
  for l in $(hub_labels); do
    [ "$l" = "$LABEL" ] && continue
    u="$(rec_get "$l" url)"
    n="$(rec_get "$l" name)"
    if [ -z "$u" ] || [ "$u" = - ]; then
      infer "$l"
      u=$IU
      n=$IN
      hub_is_old "$u" || NEWREC="$NEWREC$l$TAB$u$TAB$n$NL"
    fi
    if hub_is_old "$u"; then
      STALE="$STALE $l"
      if [ -z "$INHERIT" ] && [ -n "$n" ] && [ "$n" != - ]; then INHERIT=$n; fi
    else
      OTHERS="$OTHERS$l$TAB$u$TAB${n:--}$NL"
    fi
  done
}
# 2) 를 쓴다 → 0 · 1 못 씀 · 이 스크립트가 묶지 않은 인증서가 든 묶음이면 알리고 여기서 5(덮지 않는다 — 11-13 규칙과 같은 까닭)
hubs_store() {
  local nb l u n
  if [ -f "$PEM" ]; then
    if [ -n "$(hub_labels)" ]; then nb="$(count_missing "$(pem_bodies "$PEM")" "$(known_bodies)")"
    else
      nb="$(pem_bodies "$PEM" | grep -c .)"   # 옛 판은 한 장만 썼다
      [ "$nb" -ge 2 ] || nb=0
    fi
    if [ "$nb" -gt 0 ]; then
      note "🔴 $PEM 에 이 스크립트가 묶지 않은 인증서가 있다(${nb}장) — 덮지 않는다(그 CA 를 잃지 않게). 그 인증서를 다른 파일로 옮기고 $PEM 을 지운 뒤 다시: bash setup-hub-tls.sh(다른 CA 와 허브 CA 를 함께 쓰는 법은 그때 3) 이 알린다)" \
        "🔴 $PEM has certificates this script did not bundle (${nb}) — not overwritten (so that CA is not lost). Move those certificates to another file, delete $PEM, then again: bash setup-hub-tls.sh (step 3) then says how to use another CA together with the hub CAs)"
      exit 5
    fi
    # 옛 판(허브별 자리 없음)이 둔 한 장 → 그 허브의 파일로(이 허브면 아래에서 받은 바이트로 둔다)
    if [ -z "$(hub_labels)" ] && [ "$(pem_bodies "$PEM" | grep -c .)" = 1 ]; then
      l="$(label_of "$(fp_of "$PEM" | tr -d '\r')")"
      if is_label "$l" && [ "$l" != "$LABEL" ]; then mkdir -p "$CAD" && cp "$PEM" "$CAD/$l.pem" || return 1; fi
    fi
  fi
  mkdir -p "$CAD" || return 1
  cmp -s "$TMP" "$CAD/$LABEL.pem" || cp "$TMP" "$CAD/$LABEL.pem" || return 1
  local wasnew=0 x
  [ -f "$CAD/$LABEL.hub" ] || wasnew=1   # 이 기기에 처음 두는 허브(토큰 — 머리 주석 "토큰")
  n="$(rec_get "$LABEL" name)"
  rec_put "$LABEL" "$HUB" "$MCP_URL" "${n:--}" || return 1   # 이름은 4) 앞에서 정해 다시 적는다
  hubs_scan
  while IFS="$TAB" read -r l u n; do
    [ -n "$l" ] && { rec_put "$l" - "$u" "${n:--}" || return 1; }
  done << EOF
$NEWREC
EOF
  # 토큰 — CA 를 새로 만든 허브(옛 CA 를 뺀다)는 옛 이름표의 표시 · 토큰 · 도우미를 새 이름표로(도우미 안의 토큰 자리도) · 다른 허브가 이미 있는
  #   기기에 처음 두는 허브는 표시를 붙인다(옛 한 파일 = 그 기기의 첫 허브 것)
  for l in $STALE; do
    for x in own-tokens device-token script-token auth-header.sh auth-header.ps1; do
      [ -f "$CAD/$l.$x" ] && [ ! -e "$CAD/$LABEL.$x" ] || continue
      case "$x" in
        auth-header.*) sed "s/$l\.device-token/$LABEL.device-token/g" "$CAD/$l.$x" > "$CAD/$LABEL.$x" && chmod 700 "$CAD/$LABEL.$x" || return 1; ROT_FROM=$l ;;
        *) mv "$CAD/$l.$x" "$CAD/$LABEL.$x" || return 1 ;;
      esac
    done
    rm -f "$CAD/$l".own-tokens "$CAD/$l".device-token "$CAD/$l".script-token "$CAD/$l".auth-header.sh "$CAD/$l".auth-header.ps1
  done
  if [ "$wasnew" = 1 ] && [ -z "$STALE" ] && [ -n "$OTHERS" ]; then : > "$CAD/$LABEL.own-tokens" || return 1; fi
  for l in $STALE; do rm -f "$CAD/$l.pem" "$CAD/$l.hub"; done
  # 묶음 — 바꿀 게 없으면 안 쓴다(있던 파일에 cp = 권한 그대로 · 옛 판과 같이)
  BTMP="$TMP.bundle"
  build_bundle "$BTMP" && { cmp -s "$BTMP" "$PEM" || cp "$BTMP" "$PEM"; } || { rm -f "$BTMP"; return 1; }
  rm -f "$BTMP"
  if [ -n "$STALE" ]; then
    msg "   ℹ️ 이 허브의 옛 CA 를 뺐다 —$STALE(같은 MCP 주소인데 CA 가 바뀌었다)" "   ℹ️ Removed this hub's old CA —$STALE (same MCP address, but the CA changed)"
  fi
  if [ -f "$CAD/$LABEL.own-tokens" ] && [ -n "$STALE" ]; then
    msg "   ℹ️ 옛 CA 의 허브별 토큰 · 도우미를 새 이름표로 옮겼다 —$STALE → $LABEL" "   ℹ️ Moved the old CA's per-hub tokens · helper to the new label —$STALE → $LABEL"
  fi
}
# 허브가 둘 이상이면 허브마다 한 줄(2) — 이름표 · MCP 주소 · 항목 이름(이 허브는 4) 에서 정한다)
hubs_lines() {
  local l u n k u2 n2
  set -- $(hub_labels)
  [ "$#" -ge 2 ] || return 0
  msg "   ℹ️ 허브 $#곳의 CA 를 한 파일로 묶는다 — 허브별 = $(native "$CAD")" \
    "   ℹ️ Bundling the CAs of $# hubs into one file — per hub = $(native "$CAD")"
  for l in "$@"; do
    if [ "$l" = "$LABEL" ]; then echo "      $l · $MCP_URL · $(tx '(이 허브)' '(this hub)')"; continue; fi
    case " $STALE " in *" $l "*) echo "      $l · $(rec_get "$l" url) · $(tx '(이 허브의 옛 CA — 다시 설정하면 뺀다)' "(this hub's old CA — removed on the next setup)")"; continue ;; esac
    u=-
    n=-
    while IFS="$TAB" read -r k u2 n2; do
      if [ "$k" = "$l" ]; then u=$u2; n=$n2; fi
    done << EOF
$OTHERS
EOF
    echo "      $l · $u · $n"
  done
}
# 주소 $1 이 다른 허브의 것인가(4) 의 이름) → 0 이면 OTHER = 그 허브(이름표 · 또는 지문이 다른 허브) — 이 허브 · 옛 주소 · 모르는 곳이면 1
#   (그 이름을 이 허브가 쓴다 — 옛 판과 같다). 다른 허브 = http 안내의 지문이 다르다 · https 가 다른 허브의 CA 로 통한다 · 다른 허브의 기록 주소
other_hub() {
  OTHER=""
  local l u n
  case "$1" in
    '' | - | "$MCP_URL") return 1 ;;
    http://*)
      probe "$1"
      if [ "$PROBE" = other ]; then OTHER="$(tx '지문이 다른 허브' 'a hub with another fingerprint')"; return 0; fi
      return 1 ;;
    https://*) probe "$1"; [ "$PROBE" = tls ] && return 1 ;;
    *) return 1 ;;
  esac
  while IFS="$TAB" read -r l u n; do
    [ -n "$l" ] || continue
    if [ "$u" = "$1" ] || tls_with "$1" "$CAD/$l.pem"; then OTHER=$l; return 0; fi
  done << EOF
$OTHERS
EOF
  return 1
}

msg "1) 허브 CA 인증서 받기 — $HTTP_BASE/tls/ca.pem" \
  "1) Get the hub CA certificate — $HTTP_BASE/tls/ca.pem"
if ! curl -fsS -m 15 "$HTTP_BASE/tls/ca.pem" -o "$TMP"; then
  note "허브에 못 닿았다($HTTP_BASE) — 허브 주소 · 허브가 떠 있는지 확인한다" \
    "Could not reach the hub ($HTTP_BASE) — check the hub address · whether the hub is up"
  exit 3
fi
head -1 "$TMP" | grep -q -- '-----BEGIN CERTIFICATE-----' || { note "받은 것이 인증서가 아니다" "What was received is not a certificate"; exit 3; }
GOT="$(fp_of "$TMP" | tr -d '\r')"
[ -n "$GOT" ] || { note "지문을 셀 도구가 없다(openssl · python3 · node 중 하나가 필요하다)" "No tool to compute the fingerprint (one of openssl · python3 · node is needed)"; exit 1; }
msg "   지문(SHA-256): $GOT" \
  "   Fingerprint (SHA-256): $GOT"
# 대조를 건너뛰는 것은 둘뿐 — 빈 값(허브가 지문을 안 알렸다) · 자리표시 그대로(허브에서 안 받은 원본). 자리표시 글자를
# 비교식에 그대로 쓰면 내려줄 때 그 글자까지 실제 지문으로 바뀌어 기본값에선 늘 건너뛴다(B15 · 10-21) → 모양으로 본다
case "$EXPECT_FP" in
  '' | __HUB_*__ | "$GOT") ;;
  *)
    note "🔴 지문이 허브가 알린 값과 다르다 — 멈춘다(받은 $GOT · 허브가 알린 $EXPECT_FP). 사용자에게 알리고 허브 PC 의 값을 확인받는다" \
      "🔴 The fingerprint differs from the value the hub announced — stopping (received $GOT · announced by the hub $EXPECT_FP). Tell the user and have them check the value on the hub PC"
    exit 4
    ;;
esac
LABEL="$(label_of "$GOT")"   # 이 허브의 이름표(위 "여러 허브")
ULIST=""
[ -n "$JSON_TOOL" ] && ULIST="$(json_do user-list "$(native "$CJ")")"
[ "$CHECK" = 1 ] && msg "   (--check — 점검만 한다 · 아무것도 안 쓴다)" "   (--check — check only · writes nothing)"

PEM_NATIVE="$(native "$PEM")"
INCOMPLETE=0
DESK_CHANGED=0
msg "2) 인증서 두기 — $PEM" \
  "2) Put the certificate in place — $PEM"
if [ "$CHECK" = 1 ]; then
  # 묶음에 이 허브 CA 가 들었나(허브가 여럿이면 첫 장이 다른 허브일 수 있다 — 장마다 본다)
  if [ -f "$PEM" ] && has_ca "$PEM" "$TMP"; then msg "   ✅ 있다(지문 같음)" "   ✅ Present (same fingerprint)"
  else msg "   ⚠️ 없거나 이 허브 CA 가 아니다" "   ⚠️ Missing or not this hub's CA"; INCOMPLETE=1; fi
  if [ -n "$(hub_labels)" ]; then
    hubs_scan
    hubs_lines
    if [ -f "$PEM" ]; then
      NB_FOREIGN="$(count_missing "$(pem_bodies "$PEM")" "$(known_bodies)")"
      NB_LOST="$(count_missing "$(known_bodies)" "$(pem_bodies "$PEM")")"
      if [ "$NB_FOREIGN" -gt 0 ]; then
        msg "   ⚠️ 묶음에 이 스크립트가 묶지 않은 인증서 ${NB_FOREIGN}장 — 설정은 그 파일을 덮지 않는다(그 인증서를 다른 파일로 옮긴 뒤 bash setup-hub-tls.sh)" \
          "   ⚠️ The bundle has ${NB_FOREIGN} certificates this script did not bundle — setup does not overwrite that file (move them to another file, then bash setup-hub-tls.sh)"
        INCOMPLETE=1
      elif [ "$NB_LOST" -gt 0 ]; then
        msg "   ⚠️ 묶음이 허브별 파일과 어긋난다(묶음에 없는 허브 CA ${NB_LOST}장) — bash setup-hub-tls.sh 가 다시 묶는다" \
          "   ⚠️ The bundle does not match the per-hub files (${NB_LOST} hub CAs missing from the bundle) — bash setup-hub-tls.sh bundles them again"
        INCOMPLETE=1
      fi
    fi
  fi
  case "$(trust_state "$TMP")" in
    yes) msg "   ℹ️ 브라우저 CA 신뢰(운영체제 저장소): 있다" "   ℹ️ Browser CA trust (operating system store): present" ;;
    no) msg "   ℹ️ 브라우저 CA 신뢰(운영체제 저장소): 없다 — MCP 로그인 승인 화면 · 대시보드가 경고를 띄운다(bash setup-hub-tls.sh --trust-browser)" "   ℹ️ Browser CA trust (operating system store): missing — the MCP sign-in approval page · dashboard show a warning (bash setup-hub-tls.sh --trust-browser)" ;;
    *) msg "   ℹ️ 브라우저 CA 신뢰: 이 머신에선 확인 못 함" "   ℹ️ Browser CA trust: cannot be checked on this machine" ;;
  esac
else
  mkdir -p "$DIR" && hubs_store || { note "$PEM 에 못 썼다" "Could not write $PEM"; exit 5; }
  hubs_lines
fi
# 이 허브의 토큰 자리(머리 주석 "토큰") — 허브별 표시가 있으면 mcphub-ca.d/<이름표>.* · 없으면 옛 한 파일
SPLIT=0
[ -f "$CAD/$LABEL.own-tokens" ] && SPLIT=1
DEVTOK="$DIR/mcphub-device-token"
[ "$SPLIT" = 1 ] && DEVTOK="$CAD/$LABEL.device-token"
[ "$SPLIT" = 1 ] && msg "   ℹ️ 이 허브의 토큰 = 허브별 자리 $(native "$CAD")/$LABEL.*(이 기기의 첫 허브가 쓰는 옛 한 파일은 이 허브에 쓰지도 보내지도 않는다)" \
  "   ℹ️ This hub's tokens = per-hub files $(native "$CAD")/$LABEL.* (the old single files used by this device's first hub are never written for or sent to this hub)"

if [ "$TRUST" = 1 ]; then
  msg "2-1) 브라우저가 허브 인증서를 믿게 — 운영체제 신뢰 저장소에 $PEM" \
    "2-1) Make the browser trust the hub certificate — into the operating system trust store: $PEM"
  msg "   ⚠️ 이 CA 는 IP 주소를 묶지 않는다 — 이름 제한은 허브 이름(DNS)만 묶어서, 허브 CA 키(허브 PC 의 mcphub-tls/ca.key)를 가진 쪽은 아무 IP 주소의 인증서도 만들 수 있다. 허브 PC 의 ca.key 를 지키는 것이 전제다(Windows · 맥은 확인 창이 뜬다)." \
    "   ⚠️ This CA does not restrict IP addresses — its name constraints cover only the hub name (DNS), so whoever holds the hub CA key (mcphub-tls/ca.key on the hub PC) can issue a certificate for any IP address. This relies on keeping the hub PC's ca.key safe (Windows · macOS show a confirmation dialog)."
  if [ "$(trust_state "$PEM")" = yes ]; then msg "   ✅ 이미 있다 — 그대로 둔다" "   ✅ Already present — left as is"
  else
    trust_add "$PEM"
    case $? in
      0) if [ "$(trust_state "$PEM")" = no ]; then msg "   ⚠️ 넣었다는데 다시 보니 없다 — 확인 창에서 거절했나?" "   ⚠️ Reported as added, but it is not there on a second look — was it refused in the confirmation dialog?"; INCOMPLETE=1; else msg "   ✅ 넣었다(Firefox 는 자기 저장소 — 설정 → 인증서 → 가져오기)" "   ✅ Added (Firefox uses its own store — Settings → Certificates → Import)"; fi ;;
      2) INCOMPLETE=1 ;;
      *) msg "   ⚠️ 신뢰 저장소에 못 넣었다 — 브라우저 설정 → 인증서 → 가져오기: $PEM_NATIVE" "   ⚠️ Could not add it to the trust store — browser settings → Certificates → Import: $PEM_NATIVE"; INCOMPLETE=1 ;;
    esac
  fi
fi

echo "3) settings.json env.NODE_EXTRA_CA_CERTS = $PEM_NATIVE"
CUR=""
[ -n "$JSON_TOOL" ] && CUR="$(json_do get-env "$(native "$SETTINGS")")"
if [ "$CHECK" = 1 ]; then
  # 이 허브 CA 가 든 파일이면 끝(여러 장을 이은 파일도 — 아래 덮지 않는 길)
  if [ -n "$CUR" ] && has_ca "$CUR" "$TMP"; then echo "   ✅ $CUR"
  else msg "   ⚠️ 없거나 이 허브 CA 가 아니다(지금: ${CUR:-없음})" "   ⚠️ Missing or not this hub's CA (now: ${CUR:-none})"; INCOMPLETE=1; fi
elif [ -z "$JSON_TOOL" ]; then
  note "   ⚠️ python3 · node 가 없어 못 합쳤다 — $SETTINGS 의 \"env\" 에 \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\" 를 넣는다" \
    "   ⚠️ Could not merge (no python3 · node) — add \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\" to \"env\" in $SETTINGS"
  INCOMPLETE=1
elif [ -n "$CUR" ] && ! same_path "$CUR" "$PEM_NATIVE" && has_ca "$CUR" "$PEM"; then
  msg "   ✅ 이미 이 허브 CA 가 든 파일이다 — 그대로 둔다: $CUR" \
    "   ✅ Already a file with this hub's CA in it — left as is: $CUR"
elif [ -n "$CUR" ] && ! same_path "$CUR" "$PEM_NATIVE"; then
  # ⛔ 덮지 않는다(11-13 리포트 #2211 하 8.6) — 이 env 는 파일 하나만 받는다: 사내 프록시 CA 같은 것을 쓰던 머신이면 덮는 순간
  #    그 CA 를 잃고 Claude Code · npx 의 다른 https 가 끊긴다. 묶음 파일을 대신 만들지도 않는다 — 남의 CA 를 베껴 두면 그쪽이
  #    바뀔 때 조용히 낡는다. 그래서 멈추고 잇는 명령을 알린다(5).
  note "   ⚠️ 이미 다른 인증서 파일이 있다(지금: $CUR) — 덮지 않았다(덮으면 그 CA 를 잃는다). 두 파일을 한 파일로 이어 그 값으로:" \
    "   ⚠️ Another certificate file is already set (now: $CUR) — not overwritten (overwriting would lose that CA). Join the two files into one and use it as the value:"
  if same_path "$CUR" "$(native "$DIR/mcphub-ca-bundle.pem")"; then
    # 이미 그 묶음이다(둘째 허브 · 허브 CA 가 바뀜 — D17) — 같은 파일로 바로 이으면 셸이 먼저 비워 그 CA 를 잃는다 → 새 파일에 이어 바꿔 넣는다
    note "      cat \"$CUR\" \"$PEM\" > \"$CUR.new\" && mv \"$CUR.new\" \"$CUR\" → 다시 bash setup-hub-tls.sh" \
      "      cat \"$CUR\" \"$PEM\" > \"$CUR.new\" && mv \"$CUR.new\" \"$CUR\" → bash setup-hub-tls.sh again"
  else
  note "      cat \"$CUR\" \"$PEM\" > \"$DIR/mcphub-ca-bundle.pem\" → $SETTINGS 의 env.NODE_EXTRA_CA_CERTS = $(native "$DIR/mcphub-ca-bundle.pem") → 다시 bash setup-hub-tls.sh" \
    "      cat \"$CUR\" \"$PEM\" > \"$DIR/mcphub-ca-bundle.pem\" → env.NODE_EXTRA_CA_CERTS in $SETTINGS = $(native "$DIR/mcphub-ca-bundle.pem") → bash setup-hub-tls.sh again"
  fi
  INCOMPLETE=1
else
  [ -f "$SETTINGS" ] && cp "$SETTINGS" "$SETTINGS.bak-hubtls-$(date +%Y%m%d%H%M%S)"
  if [ "$JSON_TOOL" = node ]; then
    node -e 'const fs=require("fs");const [p,v]=process.argv.slice(1);let d={};if(fs.existsSync(p)){d=JSON.parse(fs.readFileSync(p,"utf8").replace(/^\uFEFF/,""));}d.env=d.env||{};d.env.NODE_EXTRA_CA_CERTS=v;fs.writeFileSync(p,JSON.stringify(d,null,2)+"\n");' "$(native "$SETTINGS")" "$PEM_NATIVE"
  else
    PYTHONIOENCODING=utf-8 "$JSON_TOOL" -c 'import json,os,sys
p,v=sys.argv[1],sys.argv[2]
d=json.load(open(p,encoding="utf-8-sig")) if os.path.exists(p) else {}
d.setdefault("env",{})["NODE_EXTRA_CA_CERTS"]=v
f=open(p,"w",encoding="utf-8",newline="\n");json.dump(d,f,ensure_ascii=False,indent=2);f.write("\n");f.close()' "$(native "$SETTINGS")" "$PEM_NATIVE"
  fi
  if [ $? -ne 0 ]; then
    note "   ⚠️ $SETTINGS 를 못 합쳤다(JSON 이 아닌가?) — 원본은 그대로다. \"env\" 에 \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\" 를 손으로 넣는다" \
      "   ⚠️ Could not merge $SETTINGS (not JSON?) — the original is unchanged. Add \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\" to \"env\" by hand"
    INCOMPLETE=1
  fi
fi

# 3-0) 4) 에서 ~/.claude.json 에 쓸 길을 짝짓기(3-1) · --oauth 쓰기 **전에** 정한다(11-18 2a-3 09 — 데스크톱 앱 SSH 원격은 PATH 에
#   claude 가 없어 짝지은 뒤 5 로 끝났고 받은 기기 토큰은 한 번도 안 쓰였다): cli = claude CLI · direct = CLI 없이 JSON 도구로 그 항목만
#   · none = 둘 다 안 됨(넣을 줄만 보여 준다 · 짝짓기면 허브에 요청하기 전에 멈춘다)
CLAUDE=""
CLAUDE_FROM=""
WRITE=none
if [ "$CHECK" != 1 ]; then
  CLAUDE="${HUB_SETUP_CLAUDE:-}"
  if [ "$CLAUDE" = none ]; then CLAUDE=""
  elif [ -z "$CLAUDE" ]; then
    if command -v claude > /dev/null 2>&1; then CLAUDE=claude
    else
      # PATH 밖 — 설치기 자리 · 옛 로컬 설치 · 데스크톱 앱 SSH 원격(판마다 · 가장 새 것 · 판이 폴더면 그 안의 claude) ·
      #   Windows 데스크톱 앱(판 폴더 중 가장 새 것) — 줄마다 하나(빈칸이 든 경로도)
      CANDS="$HOME/.local/bin/claude$NL$HOME/.claude/local/claude$NL$(ls -d "$DIR"/remote/ccd-cli/* 2> /dev/null | sort -V -r)"
      [ -n "${APPDATA:-}" ] && CANDS="$CANDS$NL$(ls -d "$APPDATA"/Claude/claude-code/*/*/claude.exe 2> /dev/null | sort -V -r)"
      while IFS= read -r c; do
        [ -n "$c" ] || continue
        [ -d "$c" ] && c="$c/claude"
        if [ -f "$c" ] && [ -x "$c" ]; then CLAUDE=$c; CLAUDE_FROM="$(tx 'PATH 밖에서 찾음' 'found outside PATH')"; break; fi
      done << EOF
$CANDS
EOF
    fi
  fi
  # 바꿔 넣을 수 있나 — 파일(있으면)과 그 폴더(임시 파일 → 바꿔 넣기)에 쓸 수 있어야(CLI 도 같은 파일을 쓴다)
  if [ -w "$(dirname "$CJ")" ] && { [ ! -e "$CJ" ] || { [ -f "$CJ" ] && [ -w "$CJ" ]; }; }; then
    if [ -n "$CLAUDE" ]; then WRITE=cli
    elif [ -n "$JSON_TOOL" ]; then WRITE=direct
    fi
  fi
  if [ "$PAIR" = 1 ] && [ "$WRITE" = none ]; then
    note "🔴 짝짓기 전에 멈춘다 — ~/.claude.json 에 쓸 길이 없다($(native "$CJ") · 그 파일이나 폴더에 못 쓴다) · 허브에 짝짓기를 요청하지 않았다(받은 토큰을 버리지 않게) → 권한을 고친 뒤 다시: bash setup-hub-tls.sh --pair" \
      "🔴 Stopping before pairing — no way to write ~/.claude.json ($(native "$CJ") · that file or folder is not writable) · pairing was not requested from the hub (so no received token is wasted) → fix the permissions, then again: bash setup-hub-tls.sh --pair"
    exit 5
  fi
fi

# 4) 의 항목 이름(여러 허브 · D17) — 짝짓기 전에 정한다(못 정하면 허브에 요청하지 않는다). HUB_SETUP_NAME 이 이긴다 · 아니면 차례대로
#   이 허브의 기록 이름 → 뺀 옛 CA 의 이름 → mcp-agent-hub → mcp-agent-hub-<이름표> 중 다른 허브를 가리키지 않는 첫 이름(없음 · 이 허브 ·
#   옛 주소 · 모르는 곳이면 이 허브가 쓴다 — 허브 하나뿐인 기기는 옛 판과 같이 mcp-agent-hub)
NAME_NOTES=""
if [ -n "${HUB_SETUP_NAME:-}" ]; then
  if other_hub "$(ulist_url "$NAME")"; then
    NAME_NOTES="$(tx "   ℹ️ $NAME 은 다른 허브($OTHER · $(ulist_url "$NAME"))를 가리켰다 — HUB_SETUP_NAME 대로 이 허브 주소로 바꾼다" "   ℹ️ $NAME pointed to another hub ($OTHER · $(ulist_url "$NAME")) — changed to this hub's address as HUB_SETUP_NAME says")$NL"
  fi
else
  NAME=""
  for c in "$(rec_get "$LABEL" name)" "$INHERIT" mcp-agent-hub "mcp-agent-hub-$LABEL"; do
    case "$c" in '' | -) continue ;; esac
    cu="$(ulist_url "$c")"
    if other_hub "$cu"; then
      case "$NAME_NOTES" in *"ℹ️ $c "*) ;; *) NAME_NOTES="$NAME_NOTES$(tx "   ℹ️ $c 은 다른 허브($OTHER · $cu)를 가리킨다 — 덮지 않는다" "   ℹ️ $c points to another hub ($OTHER · $cu) — not overwritten")$NL" ;; esac
      continue
    fi
    NAME=$c
    break
  done
  [ -n "$NAME_NOTES" ] && [ -n "$NAME" ] && NAME_NOTES="$NAME_NOTES$(tx "   ℹ️ 이 허브 = $NAME(이름을 고르려면 HUB_SETUP_NAME=<이름> bash setup-hub-tls.sh)" "   ℹ️ This hub = $NAME (to choose the name: HUB_SETUP_NAME=<name> bash setup-hub-tls.sh)")$NL"
  if [ -z "$NAME" ]; then
    printf '%s' "$NAME_NOTES" >&2
    note "🔴 이 허브의 MCP 항목 이름을 못 정했다 — 위 이름이 모두 다른 허브의 것이다 → 이름을 골라 다시: HUB_SETUP_NAME=<이름> bash setup-hub-tls.sh" \
      "🔴 Could not choose this hub's MCP entry name — the names above all belong to other hubs → choose a name and again: HUB_SETUP_NAME=<name> bash setup-hub-tls.sh"
    NAME_NOTES=""
    NAME="mcp-agent-hub-$LABEL"
    [ "$CHECK" = 1 ] || exit 5
    INCOMPLETE=1
  fi
fi
[ "$CHECK" = 1 ] || rec_put "$LABEL" "$HUB" "$MCP_URL" "$NAME" || { note "$CAD 에 못 썼다" "Could not write $CAD"; exit 5; }

HELPER_CMD=""
# 두 단계 짝짓기(--pair-start → --pair-finish · 11-18 2a-3 10) — 에이전트의 셸 툴은 명령이 끝나야 출력을 본다: 한 번에(--pair) 돌리면 허용될 때까지
#   번호를 사람에게 못 전하고(교착) · 툴 시간 제한에 죽으면 허용된 토큰을 아무도 안 받아 간다 → 요청(번호를 찍고 끝) · 받기(허용을 기다려 토큰)로 나눈다.
#   둘이 나누는 파일 = 허브 · 이름 · 끝 시각 · 폴링 · 요청 id · 비밀(나만 읽게 · 받았거나 거절 · 이미 받아 감 · 시간 초과 · 끝난 요청이면 지운다 — 다른 주소(403)는 남긴다)
PSTATE="$DIR/mcphub-pair-pending.json"
PAGAIN="bash setup-hub-tls.sh --pair"
[ -n "$PSTAGE" ] && PAGAIN="bash setup-hub-tls.sh --pair-start"
pend_clear() { [ "$PSTAGE" = finish ] && rm -f "$PSTATE"; return 0; }
if [ "$PAIR" = 1 ]; then
if [ "$PSTAGE" = finish ]; then msg "3-1) 짝짓기 받기 — --pair-start 의 요청이 허용되기를 기다려 기기 토큰을 받는다" "3-1) Pairing pickup — waits for the --pair-start request to be allowed and receives the device token"
else msg "3-1) 짝짓기 — 이 머신을 기기 토큰으로 붙인다(대시보드에서 번호를 넣고 허용 · 최대 10분)" "3-1) Pairing — connects this machine with a device token (enter the number in the dashboard and allow · up to 10 minutes)"; fi
[ -n "$JSON_TOOL" ] || { note "짝짓기는 python3 · node 중 하나가 있어야 한다" "Pairing needs one of python3 · node"; exit 1; }
sq() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
PHDR="$(mktemp 2> /dev/null || echo "${TMPDIR:-/tmp}/hub-pair-$$")"
trap 'rm -f "$TMP" "$PHDR"' EXIT
if [ "$PSTAGE" = finish ]; then
  [ -f "$PSTATE" ] || { note "🔴 기다리는 짝짓기가 없다($(native "$PSTATE")) — 먼저: bash setup-hub-tls.sh --pair-start" "🔴 No pairing is waiting ($(native "$PSTATE")) — first: bash setup-hub-tls.sh --pair-start"; exit 1; }
  pst() { json_do pair-field "$1" < "$PSTATE"; }
  if [ "$(pst hub)" != "$HUB" ]; then note "🔴 그 짝짓기는 다른 허브($(pst hub))에 한 요청이다 — 이 허브로 처음부터: bash setup-hub-tls.sh --pair-start" "🔴 That pairing was requested from a different hub ($(pst hub)) — start over with this hub: bash setup-hub-tls.sh --pair-start"; exit 1; fi
  PID_="$(pst id)"
  PNAME="$(pst name)"
  POLL_S="$(pst pollS | tr -cd '0-9')"
  DEADLINE="$(pst until | tr -cd '0-9')"
  [ -n "$POLL_S" ] && [ "$POLL_S" -ge 1 ] || POLL_S=3
  [ -n "$DEADLINE" ] || DEADLINE=0
  (umask 077 && printf 'Authorization: Bearer %s\n' "$(pst secret)" > "$PHDR") || { note "임시 파일을 못 썼다" "Could not write a temporary file"; exit 5; }
  msg "   요청 '짝짓기 · $PNAME' 의 허용을 기다린다(남은 $(( DEADLINE - $(date +%s) ))초 · ${POLL_S}초마다)" \
    "   Waiting for the request 'Pairing · $PNAME' to be allowed ($(( DEADLINE - $(date +%s) ))s left · every ${POLL_S}s)"
fi
if [ "$PSTAGE" != finish ]; then
PNAME="${HUB_PAIR_NAME:-$(hostname 2> /dev/null || uname -n 2> /dev/null || echo machine)}"
POWNER="$(id -un 2> /dev/null || echo "${USER:-${USERNAME:-?}}")@$(hostname 2> /dev/null || uname -n 2> /dev/null || echo '?')"
R="$(json_do pair-body "$PNAME" "$POWNER" | curl -sS -m 15 --cacert "$PEM" -H 'content-type: application/json' --data-binary @- -w "$NL%{http_code}" "$HUB/pair" 2> /dev/null)"
CODE="${R##*"$NL"}"
BODY="${R%"$NL"*}"
if [ "$CODE" != 201 ]; then
  MSG="$(printf '%s' "$BODY" | json_do pair-field message)"
  [ "$MSG" = - ] && MSG="$(tx '응답 없음' 'no response')"
  note "🔴 짝짓기 요청이 안 됐다(HTTP ${CODE:-없음}) — $MSG" \
    "🔴 The pairing request failed (HTTP ${CODE:-none}) — $MSG"
  # 4xx = 허브가 답하고 거절했다(이름 · 계정 없음 · 요청 상한 · 로그인 모드) → 7(거절) · 못 닿음 · 5xx 만 3(11-13 리포트 #2211 하 8.5)
  case "$CODE" in 4??) exit 7 ;; *) exit 3 ;; esac
fi
PID_="$(printf '%s' "$BODY" | json_do pair-field id)"
PNUM="$(printf '%s' "$BODY" | json_do pair-field number)"
PIP="$(printf '%s' "$BODY" | json_do pair-field ip)"   # 허브가 본 이 머신의 주소(대시보드 줄과 같은 값 · 옛 허브는 없다)
POLL_S=$(( $(printf '%s' "$BODY" | json_do pair-field pollMs | tr -cd '0-9' | sed 's/^$/3000/') / 1000 ))
[ "$POLL_S" -ge 1 ] || POLL_S=1
# 비밀은 머리 파일로만(나만 읽게 · 명령 인자 · 출력에 안 남긴다)
(umask 077 && printf 'Authorization: Bearer %s\n' "$(printf '%s' "$BODY" | json_do pair-field secret)" > "$PHDR") || { note "임시 파일을 못 썼다" "Could not write a temporary file"; exit 5; }
DEADLINE=$(( $(date +%s) + ${HUB_PAIR_WAIT_S:-600} ))
if [ "$PSTAGE" = start ]; then
  { (umask 077 && printf '%s' "$BODY" | json_do pair-state "$HUB" "$PNAME" "$DEADLINE" "$POLL_S" > "$PSTATE") && [ "$(json_do pair-field id < "$PSTATE")" = "$PID_" ]; } ||
    { rm -f "$PSTATE"; note "🔴 $(native "$PSTATE") 에 못 썼다 — 그 요청은 10분 뒤 허브에서 끝난다 · 고친 뒤 다시: bash setup-hub-tls.sh --pair-start" "🔴 Could not write $(native "$PSTATE") — that request ends on the hub in 10 minutes · after fixing it, again: bash setup-hub-tls.sh --pair-start"; exit 5; }
fi
BODY=""
WHERE=""
[ "$PIP" != - ] && WHERE="$(tx "(주소 $PIP)" " (address $PIP)")"
echo
echo "   ┌──────────────────────────┐"
msg "   │   짝짓기 번호   ▶  $PNUM  ◀   │" \
  "   │  Pairing number  ▶  $PNUM  ◀  │"
echo "   └──────────────────────────┘"
msg "   이 머신: $PNAME · $POWNER(자기신고)" \
  "   This machine: $PNAME · $POWNER (self-reported)"
# 에이전트가 사람에게 그대로 옮길 한 줄(11-18 2a-3 10) — 허용은 사람(승인된 기기의 대시보드 + 번호 + 6자리) · 토큰은 요청한 주소에 묶인다
msg "👉 사용자에게 전한다: 허브 대시보드 → 접속 기기 → 기다리는 요청 '짝짓기 · $PNAME'$WHERE 에 번호 $PNUM 을 넣고 [허용](6자리 다시) — 10분 안에 · 허용 전에 이름 · 주소가 이 서버인지 확인" \
  "👉 Tell the user: Hub dashboard → Devices → Pending requests → in 'Pairing · $PNAME'$WHERE enter the number $PNUM and [Allow] (6-digit code again) — within 10 minutes · before allowing, check that the name · address are this server"
echo
if [ "$PSTAGE" = start ]; then
  msg "   다음: 사람이 허용한 뒤 bash setup-hub-tls.sh --pair-finish — 10분 안(허용 전에 돌려도 허용을 기다린다 · 끊겨도 다시 돌리면 이어서)" \
    "   Next: after a person allows it, bash setup-hub-tls.sh --pair-finish — within 10 minutes (run before the allow, it waits for it · if cut off, running it again continues)"
  exit 0
fi
fi
TOKEN=""
TEXP=""
while :; do
  [ "$(date +%s)" -lt "$DEADLINE" ] || { pend_clear; note "🔴 10분 안에 허용되지 않았다 — 처음부터 다시: $PAGAIN" "🔴 Not allowed within 10 minutes — start over: $PAGAIN"; exit 8; }
  sleep "$POLL_S"
  R="$(curl -sS -m 10 --cacert "$PEM" -H @"$PHDR" -w "$NL%{http_code}" "$HUB/pair/$PID_" 2> /dev/null)"
  CODE="${R##*"$NL"}"
  BODY="${R%"$NL"*}"
  case "$CODE" in
    200)
      ST="$(printf '%s' "$BODY" | json_do pair-field state)"
      case "$ST" in
        approved)
          TOKEN="$(printf '%s' "$BODY" | json_do pair-field token)"
          TEXP="$(printf '%s' "$BODY" | json_do pair-field tokenExpiresAt)"
          BODY=""
          break ;;
        denied) pend_clear; note "🔴 거절됐다 — 번호가 틀렸거나 대시보드에서 거절했다. 처음부터: $PAGAIN" "🔴 Refused — the number was wrong or it was refused in the dashboard. Start over: $PAGAIN"; exit 7 ;;
        delivered) pend_clear; note "🔴 이 짝짓기의 토큰은 이미 받아 갔다 — 처음부터 다시: $PAGAIN" "🔴 The token for this pairing was already picked up — start over: $PAGAIN"; exit 7 ;;
        *) ;;
      esac ;;
    404 | 410) pend_clear; note "🔴 짝짓기 요청이 끝났다(10분이 지났거나 허브가 다시 떴다) — 처음부터 다시: $PAGAIN" "🔴 The pairing request has ended (10 minutes passed or the hub restarted) — start over: $PAGAIN"; exit 8 ;;
    403) note "🔴 요청할 때와 다른 주소로 보인다(네트워크 · VPN 이 바뀌었나) — 처음부터 다시: $PAGAIN" "🔴 Seen from a different address than at the request (did the network · VPN change?) — start over: $PAGAIN"; exit 7 ;;
    *) ;; # 못 닿음 · 5xx — 끝까지 다시 본다
  esac
done
rm -f "$PHDR"
pend_clear   # 받았다 — 그 요청은 이제 delivered(다시 받을 수 없다)
case "$TOKEN" in
  hubdev_*) ;;
  *) note "🔴 허브가 기기 토큰 꼴이 아닌 것을 줬다 — 허브 판을 확인한다" "🔴 The hub returned something that is not a device token — check the hub version"; exit 5 ;;
esac
TOKF="$DIR/mcphub-device-token"
HELPER="$DIR/mcphub-auth-header.sh"
# 허브별로 둔 허브(머리 주석 "토큰")는 제 파일 — 이 기기의 첫 허브가 쓰는 옛 한 파일을 덮지 않는다
[ "$SPLIT" = 1 ] && { TOKF="$DEVTOK"; HELPER="$CAD/$LABEL.auth-header.sh"; }
mkdir -p "$DIR" || { note "$DIR 를 못 만들었다" "Could not create $DIR"; exit 5; }
(umask 077 && printf '%s\n' "$TOKEN" > "$TOKF") || { note "🔴 $TOKF 에 못 썼다" "🔴 Could not write $TOKF"; exit 5; }
TOKEN=""
(umask 077 && {
  printf '%s\n' '#!/bin/sh'
  printf '%s\n' '# 허브 기기 토큰 머리 — setup-hub-tls.sh --pair 가 만들었다(2a-1 ⑥). Claude Code 의 headersHelper 가 부른다 · 토큰은 옆 파일(나만 읽게)'
  printf 't=$(cat %s 2> /dev/null) || exit 1\n' "$(sq "$TOKF")"
  printf '%s\n' '[ -n "$t" ] || exit 1'
  printf '%s\n' "printf '{\"Authorization\":\"Bearer %s\"}' \"\$t\""
} > "$HELPER") && chmod 700 "$HELPER" || { note "🔴 $HELPER 에 못 썼다" "🔴 Could not write $HELPER"; exit 5; }
HELPER_CMD="\"$(native "$(command -v sh)")\" \"$(native "$HELPER")\""
msg "   ✅ 기기 토큰을 받았다 — $(native "$TOKF")(나만 읽게 · 끝 $TEXP · 끝 7일 전부터 대시보드가 알린다 · 연장은 대시보드)" \
  "   ✅ Received the device token — $(native "$TOKF") (readable only by you · ends $TEXP · the dashboard warns from 7 days before the end · extend it in the dashboard)"
msg "   ✅ 머리 도우미 — $(native "$HELPER")(headersHelper 가 부른다 · 토큰은 ~/.claude.json 에 안 들어간다)" \
  "   ✅ Header helper — $(native "$HELPER") (called by headersHelper · the token is not put in ~/.claude.json)"
fi

# 이름표가 바뀐 허브(CA 를 새로 만들었다)의 허브별 도우미를 옮겼다 — user 항목의 headersHelper 가 옛 도우미면 새 자리로(짝짓기 · --oauth 가 아닐 때)
ROT_HELPER=0
if [ -z "$HELPER_CMD" ] && [ -n "$ROT_FROM" ] && [ -z "$OAUTH" ] && [ -n "$JSON_TOOL" ]; then
  OLD_HH="$(json_do user-hh "$(native "$CJ")" "$NAME")"
  case "$OLD_HH" in
    *"$ROT_FROM.auth-header."*) HELPER_CMD="${OLD_HH//$ROT_FROM.auth-header./$LABEL.auth-header.}"; ROT_HELPER=1 ;;
  esac
fi
# user 항목의 인증 갈래(4) — 짝짓기 = 도우미 · --oauth = 로그인 머리 · --oauth-off = 그 머리 빼기 · 그 밖 = 손대지 않는다
AUTHMODE=-
if [ -n "$HELPER_CMD" ]; then AUTHMODE=helper
elif [ "$OAUTH" = on ]; then AUTHMODE=oauth
elif [ "$OAUTH" = off ]; then AUTHMODE=oauth-off
fi
if [ "$AUTHMODE" != - ] && [ -z "$JSON_TOOL" ]; then note "--oauth · --oauth-off 는 python3 · node 중 하나가 있어야 한다" "--oauth · --oauth-off need one of python3 · node"; exit 1; fi

# 허브 주소가 들어 있을 수 있는 설정을 한 번에 읽는다(4 · 5 가 함께 쓴다 — 4 는 user 범위만 바꾸니 나머지는 그대로다)
DESKS=()
DESK_SEEN="$NL"
add_desk() {
  local n
  [ -f "$1" ] || return 0
  n="$(native "$1")"
  case "$DESK_SEEN" in *"$NL$n$NL"*) return 0 ;; esac
  DESK_SEEN="$DESK_SEEN$n$NL"
  DESKS+=("$n")
}
add_desk "$HOME/Library/Application Support/Claude/claude_desktop_config.json"   # 맥
add_desk "${XDG_CONFIG_HOME:-$HOME/.config}/Claude/claude_desktop_config.json"   # 리눅스
[ -n "${APPDATA:-}" ] && add_desk "$APPDATA/Claude/claude_desktop_config.json"   # Windows 설치판
if [ -n "${LOCALAPPDATA:-}" ]; then   # Windows 스토어(MSIX)판 — 둘째 자리는 10-20 허브 PC 실측(문서의 두 자리엔 없었다)
  for f in "$LOCALAPPDATA"/Packages/Claude_*/LocalCache/Roaming/Claude/claude_desktop_config.json \
    "$LOCALAPPDATA"/Claude-Data/*/claude_desktop_config.json; do
    add_desk "$f"
  done
fi
SCAN=""
[ -n "$JSON_TOOL" ] && SCAN="$(json_do scan "$(native "$CJ")" "$NAME" "$MCP_PORT" "$(native "$PWD")" "$(native "$SETTINGS")" ${DESKS[@]+"${DESKS[@]}"})"

msg "4) MCP 서버 $NAME(user 범위) = $MCP_URL" \
  "4) MCP server $NAME (user scope) = $MCP_URL"
printf '%s' "$NAME_NOTES"
[ "$ROT_HELPER" = 1 ] && msg "   ℹ️ headersHelper 가 옛 CA 의 도우미($ROT_FROM)다 — 새 이름표($LABEL)의 도우미로 바꾼다" "   ℹ️ headersHelper is the old CA's helper ($ROT_FROM) — switching it to the new label's helper ($LABEL)"
if [ "$CHECK" = 1 ]; then
  USER_OK=0
  while IFS="$TAB" read -r kind file key url flag; do
    [ "$kind" = user ] && [ "$key" = "$NAME" ] || continue
    probe "$url"
    if [ "$PROBE" = tls ]; then echo "   ✅ $url"; USER_OK=1; else msg "   ⚠️ $url — 옛 주소이거나 이 허브 CA 로 안 닿는다" "   ⚠️ $url — an old address, or not reachable with this hub's CA"; fi
  done << EOF
$SCAN
EOF
  [ "$USER_OK" = 1 ] || { [ -n "$JSON_TOOL" ] || msg "   ⚠️ 확인 못 함(JSON 도구 없음)" "   ⚠️ Could not check (no JSON tool)"; msg "   ⚠️ user 범위 $NAME 이 이 허브의 https 주소가 아니다 — bash setup-hub-tls.sh 로 바꾼다" "   ⚠️ user scope $NAME is not this hub's https address — change it with bash setup-hub-tls.sh"; INCOMPLETE=1; }
  if [ -n "$JSON_TOOL" ]; then
    AF="$(json_do user-auth "$(native "$CJ")" "$NAME")"
    case "$AF" in
      -) ;;
      none) msg "   ℹ️ 인증 칸: 없다(로그인이 켜진 허브(HTTPS · 계정)는 401 → Claude Code 가 /mcp 로그인을 묻는다 — 머리를 넣으려면 --oauth · 화면 없는 머신은 --pair)" "   ℹ️ Auth field: none (a hub with sign-in on (HTTPS · account) answers 401 → Claude Code asks for a /mcp sign-in — to add the header: --oauth · machines without a screen: --pair)" ;;
      *) msg "   ℹ️ 인증 칸: $AF(값은 안 찍는다 · X-Hub-Auth = MCP 로그인 · headersHelper = 짝짓기 기기 토큰 · Authorization = 고정 머리)" "   ℹ️ Auth field: $AF (values are not printed · X-Hub-Auth = MCP sign-in · headersHelper = paired device token · Authorization = fixed header)" ;;
    esac
    # 낸 머리가 거절되면(401) Claude Code 는 로그인으로 넘어가지 않고 failed 로 둔다(OAuth fallback is disabled — 2a-0 K8 · 11-18 2a-3 08)
    case " $AF " in
      *' Authorization '*) msg "   ⚠️ 고정 Authorization 머리 — 허브가 거절하면 Claude Code 는 로그인으로 넘어가지 않는다(failed) → bash setup-hub-tls.sh --oauth 가 그 머리를 빼고 로그인 길로 바꾼다(화면 없는 머신은 --pair)" "   ⚠️ Fixed Authorization header — if the hub refuses it, Claude Code does not move on to sign-in (failed) → bash setup-hub-tls.sh --oauth removes that header and switches to the sign-in path (machines without a screen: --pair)" ;;
    esac
    case " $AF " in
      *' headersHelper '*) msg "   ℹ️ 짝짓기 기기 토큰이 끝났거나 회수됐으면 Claude Code 가 failed — 대시보드 접속 기기에서 그 토큰을 보고 끝났으면 bash setup-hub-tls.sh --pair 다시" "   ℹ️ If the paired device token ended or was revoked, Claude Code shows failed — check that token in the dashboard's Devices, and if it ended, bash setup-hub-tls.sh --pair again" ;;
    esac
  fi
else
  [ -n "$CLAUDE_FROM" ] && echo "   ℹ️ claude CLI = $(native "$CLAUDE")($CLAUDE_FROM)"
  # A by-hand add-json line without header values (an old fixed token, for one) in the output: a JSON with headers or
  # oauth goes to a file only this user can read, and the line names that file — the values never reach the terminal
  hand_json() { # $1 = JSON → one line on stderr
    case "$1" in
      *'"headers"'* | *'"oauth"'*)
        local f
        f="$DIR/hubtls-add-json-$NAME-$(date +%Y%m%d%H%M%S).json"
        if (umask 077 && printf '%s\n' "$1" > "$f") 2> /dev/null; then
          note "      claude mcp add-json -s user $NAME '<$(native "$f") 의 JSON>'   (머리 값이 들어 있어 여기 찍지 않는다 · 넣은 뒤 그 파일을 지운다)" \
            "      claude mcp add-json -s user $NAME '<the JSON in $(native "$f")>'   (it holds header values, so it is not printed here · delete that file once added)"
        else
          note "      claude mcp add-json -s user $NAME '<그 항목 JSON — 주소만 $MCP_URL 로>'   (머리 값이 들어 있어 여기 찍지 않는다)" \
            "      claude mcp add-json -s user $NAME '<the entry JSON with only the address changed to $MCP_URL>'   (it holds header values, so it is not printed here)"
        fi ;;
      *) echo "      claude mcp add-json -s user $NAME '$1'" >&2 ;;
    esac
  }
  if [ "$WRITE" = none ]; then
    if [ -n "$CLAUDE" ] || [ -n "$JSON_TOOL" ]; then note "   ⚠️ ~/.claude.json 에 쓸 수 없다($(native "$CJ") · 그 파일이나 폴더의 권한) — 고친 뒤 다시 돌리거나 이 둘을:" "   ⚠️ Cannot write ~/.claude.json ($(native "$CJ") · permissions of that file or folder) — fix them and run again, or run these two:"
    else note "   ⚠️ claude CLI 를 못 찾았다(python3 · node 도 없어 직접 쓰지도 못한다) — 이 둘을 실행하거나 ~/.claude.json 의 mcpServers.$NAME.url 을 바꾼다:" "   ⚠️ claude CLI not found (and no python3 · node to write it directly) — run these two, or change mcpServers.$NAME.url in ~/.claude.json:"
    fi
    echo "      claude mcp remove -s user $NAME" >&2
    if [ "$AUTHMODE" != - ]; then
      hand_json "$(json_do user-entry "$(native "$CJ")" "$NAME" "$MCP_URL" "$AUTHMODE" "${HELPER_CMD:--}" | sed -n 3p)"
    else
      echo "      claude mcp add -s user --transport http $NAME $MCP_URL" >&2
    fi
    INCOMPLETE=1
  else
    user_plain() { # 주소만 다시 넣는다(옮길 다른 칸이 없을 때 · add-json 이 안 됐을 때) → 0 됨 · 1 claude mcp add 실패
      "$CLAUDE" mcp remove -s user "$NAME" > /dev/null 2>&1
      "$CLAUDE" mcp add -s user --transport http "$NAME" "$MCP_URL" > /dev/null 2>&1
    }
    plain_failed() { note "   ⚠️ claude mcp add 실패 — 손으로: claude mcp add -s user --transport http $NAME $MCP_URL" "   ⚠️ claude mcp add failed — by hand: claude mcp add -s user --transport http $NAME $MCP_URL"; INCOMPLETE=1; }
    # No python3 · node: the entry's other fields (headers · oauth and others) cannot be read, and remove + add would drop
    # them without a copy → never remove an existing entry here. No entry = add only · a user entry already at this
    # address = leave it · anything else = leave it, print the commands, exit 5. The output of mcp get (header values)
    # stays in a variable and is never printed.
    nojson_cli() {
      local got url
      if ! got="$("$CLAUDE" mcp get "$NAME" 2> /dev/null)"; then
        "$CLAUDE" mcp add -s user --transport http "$NAME" "$MCP_URL" > /dev/null 2>&1 || plain_failed
        return 0
      fi
      url="$(printf '%s\n' "$got" | sed -n 's/^[[:space:]]*URL:[[:space:]]*//p' | head -n 1 | tr -d '\r')"
      if [ "$url" = "$MCP_URL" ] && printf '%s\n' "$got" | grep -q '^[[:space:]]*Scope:[[:space:]]*User'; then
        msg "   ✅ 이미 이 주소다 — 그대로 둔다" "   ✅ Already this address — left as is"
        return 0
      fi
      note "   ⚠️ 이미 있는 항목 $NAME 을 그대로 뒀다 — python3 · node 가 없어 그 항목의 다른 칸(headers · oauth 등)을 읽지 못한다(지우고 다시 넣으면 그 칸이 사라진다) → python3 또는 node 를 둔 뒤 다시 돌리거나, 다른 칸이 없으면 이 둘을:" \
        "   ⚠️ Left the existing entry $NAME as is — without python3 · node its other fields (headers · oauth and others) cannot be read (remove + add would drop them) → install python3 or node and run again, or, if it has no other fields, run these two:"
      echo "      claude mcp remove -s user $NAME" >&2
      echo "      claude mcp add -s user --transport http $NAME $MCP_URL" >&2
      INCOMPLETE=1
    }
    ok4() { # 넣은 갈래마다 끝 줄(CLI · 직접 같은 줄)
      case "$AUTHMODE" in
        helper) msg "   ✅ 머리 도우미(headersHelper)를 넣었다 — 칸: $UKEYS" "   ✅ Added the header helper (headersHelper) — fields: $UKEYS" ;;
        oauth) msg "   ✅ 로그인 머리(X-Hub-Auth: oauth)를 넣었다 — 칸: $UKEYS" "   ✅ Added the sign-in header (X-Hub-Auth: oauth) — fields: $UKEYS" ;;
        oauth-off) msg "   ✅ 로그인 머리(X-Hub-Auth)를 뺐다 — 칸: ${UKEYS:-없음}" "   ✅ Removed the sign-in header (X-Hub-Auth) — fields: ${UKEYS:-none}" ;;
        *) msg "   ✅ 다른 칸 그대로 옮김 — $UKEYS" "   ✅ Other fields carried over as is — $UKEYS" ;;
      esac
    }
    # CLI 없이 그 항목만 직접 — $1 = 넣을 JSON · $2 = 원래 항목 백업 자리(- = 이미 남김) → 0 = 바꿔 넣고 다시 읽어 칸마다 같다
    direct_user() {
      DFAIL="$(json_do user-write "$(native "$CJ")" "$NAME" "$1" "$2")"
      [ "$DFAIL" = ok ] || return 1
      DFAIL="$(json_do user-diff "$(native "$CJ")" "$NAME" "$1")"
      [ -z "$DFAIL" ] || { DFAIL="$(tx "다시 읽으니 다른 칸: $DFAIL" "fields differ on rereading: $DFAIL")"; return 1; }
    }
    DIRECT=0
    FALL=0
    # remove 뒤 add 는 그 항목의 다른 칸(headers · oauth …)을 지운다(B15-b · 맥 team_a 제보 #7753) → 칸이 있으면
    # add-json 으로 통째로 넣고 다시 읽어 칸마다 본다(CLI 는 모르는 칸을 말없이 버린다 · 같은 이름이 있으면 거절 — 10-22 실측)
    UST=plain UKEYS=- UJSON=- UORIG=-
    if [ -n "$JSON_TOOL" ]; then
      U="$(json_do user-entry "$(native "$CJ")" "$NAME" "$MCP_URL" "$AUTHMODE" "${HELPER_CMD:--}")"
      UST="${U%%"$NL"*}" && U="${U#*"$NL"}"
      UKEYS="${U%%"$NL"*}" && U="${U#*"$NL"}"
      UJSON="${U%%"$NL"*}" && UORIG="${U#*"$NL"}"
    fi
    # 원래 항목(토큰이 있을 수 있다 — 나만 읽게) — 다 옮긴 게 확인되면 지운다
    BAK="$DIR/mcp-user-$NAME.json.bak-hubtls-$(date +%Y%m%d%H%M%S)"
    case "$UST" in
      same) msg "   ✅ 이미 이 주소다 — 그대로 둔다" "   ✅ Already this address — left as is" ;;
      carry)
        if [ "$WRITE" = cli ]; then
          (umask 077 && printf '%s\n' "$UORIG" > "$BAK") || BAK=""
          "$CLAUDE" mcp remove -s user "$NAME" > /dev/null 2>&1
          "$CLAUDE" mcp add-json -s user "$NAME" "$UJSON" > /dev/null 2>&1
          LOST="$(json_do user-diff "$(native "$CJ")" "$NAME" "$UJSON")"
          case " $LOST " in
            '  ')
              [ -n "$BAK" ] && rm -f "$BAK"
              ok4 ;;
            *' url '* | *' type '*)
              # CLI 가 넣지 못했다 → 직접(원래 항목은 위에서 남겼다)
              FALL=1 ;;
            *)
              note "   ⚠️ 다른 칸 중 못 옮긴 것: $LOST — 원래 항목 ${BAK:-못 남김}(Claude Code 가 모르는 칸이면 버려도 된다)" \
                "   ⚠️ Other fields not carried over: $LOST — original entry ${BAK:-not kept} (fields Claude Code does not know may be dropped)"
              INCOMPLETE=1 ;;
          esac
        fi ;;
      *)
        UJSON="{\"type\":\"http\",\"url\":\"$MCP_URL\"}"
        if [ "$WRITE" = cli ]; then
          if [ -n "$JSON_TOOL" ]; then user_plain || FALL=1; else nojson_cli; fi
        fi ;;
    esac
    if [ "$UST" != same ] && { [ "$WRITE" = direct ] || [ "$FALL" = 1 ]; }; then
      if [ "$FALL" = 1 ]; then WHY="$(tx 'claude CLI 가 그 항목을 못 넣음' 'claude CLI could not add the entry')"; DBAK=-; [ "$UST" = carry ] || DBAK="$(native "$BAK")"
      else WHY="$(tx 'claude CLI 없음' 'no claude CLI')"; DBAK="$(native "$BAK")"; fi
      if direct_user "$UJSON" "$DBAK"; then
        DIRECT=1
        rm -f "$BAK"
        [ "$UST" = carry ] && ok4
        msg "   ✅ ~/.claude.json 에 직접 썼다($WHY) — 그 항목만 · 다른 칸 · 다른 서버 그대로 · 다시 읽어 칸마다 확인" \
          "   ✅ Wrote ~/.claude.json directly ($WHY) — only that entry · other fields · other servers unchanged · reread and checked field by field"
      else
        [ -f "$BAK" ] || BAK=""
        note "   ⚠️ ~/.claude.json 에 직접 쓰지 못했다($WHY · ${DFAIL:-까닭 모름}) — 원래 항목 ${BAK:-없음} · 손으로:" \
          "   ⚠️ Could not write ~/.claude.json directly ($WHY · ${DFAIL:-unknown reason}) — original entry ${BAK:-none} · by hand:"
        hand_json "$UJSON"
        INCOMPLETE=1
      fi
    fi
  fi
fi

msg "5) 허브의 옛 주소가 남은 다른 자리 — 데스크톱 앱 설정 · 저장소 .mcp.json · local 범위 · user 의 다른 이름" \
  "5) Other places with the hub's old address — desktop app settings · repository .mcp.json · local scope · other names in user"
if [ -z "$JSON_TOOL" ]; then
  msg "   (확인 못 함 — JSON 도구 없음: python3 · node 중 하나가 필요하다)" \
    "   (could not check — no JSON tool: one of python3 · node is needed)"
else
  NPROJ=0
  NDESK=0
  LEFT=0
  FIX=""   # 고칠 데스크톱 항목: 파일 TAB 허브 주소(줄마다)
  AUTHFIX=""   # 로그인 머리를 넣거나 뺄 데스크톱 항목(--oauth · --oauth-off · K6): 파일 TAB 허브 주소
  while IFS="$TAB" read -r kind file key url flag; do
    case "$kind" in
      '') continue ;;
      seen-project) NPROJ=$((NPROJ + 1)); continue ;;
      seen-desktop) NDESK=$((NDESK + 1)); continue ;;
      bad) msg "   ⚠️ 못 읽음(JSON 이 아닌가?) — $file · 손으로 본다" "   ⚠️ Could not read (not JSON?) — $file · check it by hand"; continue ;;
      user) [ "$key" = "$NAME" ] && continue ;;   # 4) 가 맡는다
    esac
    probe "$url"
    case "$kind:$PROBE" in
      user:hub)
        msg "   ⚠️ user · $key · $url — 같은 허브를 다른 이름으로 둔 옛 주소 → 지운다: claude mcp remove -s user $key" \
          "   ⚠️ user · $key · $url — an old address for the same hub under another name → remove it: claude mcp remove -s user $key"
        LEFT=1 ;;
      local:hub)
        msg "   ⚠️ local($file) · $key · $url — 그 폴더에서: cd \"$file\" && claude mcp remove -s local $key && claude mcp add -s local --transport http $key $MCP_URL" \
          "   ⚠️ local($file) · $key · $url — in that folder: cd \"$file\" && claude mcp remove -s local $key && claude mcp add -s local --transport http $key $MCP_URL"
        LEFT=1 ;;
      project:hub)
        case "$flag" in
          approved)
            msg "   ⚠️ 저장소 $file · $key · $url — 이 폴더에서 쓰인다(승인됨) → 그 파일의 주소를 $MCP_URL 로 바꾼다(저장소 파일이라 스크립트는 안 고친다)" \
              "   ⚠️ repository $file · $key · $url — used in this folder (approved) → change the address in that file to $MCP_URL (a repository file, so the script does not change it)"
            LEFT=1 ;;
          disabled) msg "   ℹ️ 저장소 $file · $key · $url — 꺼져 있다 · 켜기 전에 주소를 $MCP_URL 로" "   ℹ️ repository $file · $key · $url — disabled · change the address to $MCP_URL before enabling it" ;;
          *)   # 승인 전도 남은 옛 주소로 센다(소유자 10-20) — claude -p · Agent SDK 세션은 묻지 않고 쓴다(Claude Code 문서)
            msg "   ⚠️ 저장소 $file · $key · $url — 승인 전이어도 쓰일 수 있다(claude -p · Agent SDK 세션은 묻지 않고 쓴다 — 문서) → 그 파일의 주소를 $MCP_URL 로 바꾼다(저장소 파일이라 스크립트는 안 고친다)" \
              "   ⚠️ repository $file · $key · $url — may be used even before approval (claude -p · Agent SDK sessions use it without asking — docs) → change the address in that file to $MCP_URL (a repository file, so the script does not change it)"
            LEFT=1 ;;
        esac
        if [ "$key" = "$NAME" ]; then msg "      (이름이 user 의 $NAME 과 같다 — 그 폴더에선 이 항목이 user 항목보다 먼저 쓰인다)" "      (same name as $NAME in user — in that folder this entry is used before the user entry)"; fi ;;
      desktop:hub | desktop:tls)
        case "$AUTHMODE" in oauth | oauth-off) AUTHFIX="$AUTHFIX$file$TAB$url$NL" ;; esac
        if [ "$PROBE" = tls ] && [ "$flag" = ca ]; then msg "   ✅ 데스크톱 앱 설정 · $key · $url" "   ✅ desktop app settings · $key · $url"; continue; fi
        why="$(tx '옛 주소' 'old address')"
        [ "$PROBE" = tls ] && why="$(tx 'https 지만 CA 가 없다' 'https but no CA')"
        if [ "$CHECK" = 1 ]; then
          msg "   ⚠️ 데스크톱 앱 설정 $file · $key · $url — $why → 고칠 것(bash setup-hub-tls.sh 가 고친다)" \
            "   ⚠️ desktop app settings $file · $key · $url — $why → to fix (bash setup-hub-tls.sh fixes it)"
          LEFT=1
        else
          msg "   🔧 데스크톱 앱 설정 $file · $key · $url — $why → 고친다" \
            "   🔧 desktop app settings $file · $key · $url — $why → fixing"
          FIX="$FIX$file$TAB$url$NL"
        fi ;;
      *:other)   # 다른 허브의 옛 주소(그 안내의 CA 지문이 다르다 · D17) — 이 허브 주소로 바꾸면 그 허브를 잃는다
        msg "   ℹ️ $kind · $key · $url — 다른 허브(CA 지문이 다르다)의 옛 주소 · 그대로 둔다(그 허브의 설정 스크립트가 고친다)" \
          "   ℹ️ $kind · $key · $url — an old address of another hub (different CA fingerprint) · left as is (that hub's setup script fixes it)" ;;
      *:no)
        case "$url" in
          http://*) msg "   ℹ️ $kind · $key · $url — $MCP_PORT 포트 http 지만 허브 안내가 안 왔다(허브가 아니거나 지금 안 닿음) · 그대로 둔다" "   ℹ️ $kind · $key · $url — http on port $MCP_PORT but no hub notice came back (not a hub, or not reachable now) · left as is" ;;
        esac ;;
    esac
  done << EOF
$SCAN
EOF
  # 데스크톱 설정 고치기 — 파일마다 백업 한 번 · 그 파일의 허브 주소를 모아 한 번에
  DONE_FILES="$NL"
  STAMP="$(date +%Y%m%d%H%M%S)"
  while IFS="$TAB" read -r df du; do
    [ -n "$df" ] || continue
    case "$DONE_FILES" in *"$NL$df$NL"*) continue ;; esac
    DONE_FILES="$DONE_FILES$df$NL"
    HU=()
    while IFS="$TAB" read -r f2 u2; do
      if [ "$f2" = "$df" ]; then HU+=("$u2"); fi
    done << EOF2
$FIX
EOF2
    names=""
    if cp "$df" "$df.bak-hubtls-$STAMP"; then
      names="$(json_do fix-desktop "$df" "$MCP_URL" "$PEM_NATIVE" ${HU[@]+"${HU[@]}"} < /dev/null)"
    fi
    fixed=""
    kept=""
    for n in $names; do
      case "$n" in '!'*) kept="$kept ${n#!}" ;; *) fixed="$fixed $n" ;; esac
    done
    if [ -n "$kept" ]; then
      msg "   ⚠️ 데스크톱 앱 설정 $df · 항목$kept — env 의 NODE_EXTRA_CA_CERTS 가 이미 다른 인증서 파일이라 그 항목은 건드리지 않았다(덮으면 그 CA 를 잃는다) → 그 파일과 $PEM_NATIVE 를 한 파일로 이어 그 값으로 · 주소를 $MCP_URL 로 · --allow-http 빼기" \
        "   ⚠️ desktop app settings $df · entries$kept — env NODE_EXTRA_CA_CERTS is already another certificate file, so those entries were not touched (overwriting would lose that CA) → join that file and $PEM_NATIVE into one file and use it as the value · change the address to $MCP_URL · remove --allow-http"
      LEFT=1
    fi
    if [ -n "$fixed" ]; then
      msg "   ✅ 데스크톱 앱 설정 고침 — $df · 항목$fixed · 백업 ${df##*/}.bak-hubtls-$STAMP" \
        "   ✅ Fixed the desktop app settings — $df · entries$fixed · backup ${df##*/}.bak-hubtls-$STAMP"
      DESK_CHANGED=1
    elif [ -z "$kept" ]; then
      msg "   ⚠️ 데스크톱 앱 설정을 못 고쳤다 — $df(원본 그대로) · 위 항목의 주소를 $MCP_URL 로 · --allow-http 빼기 · 그 항목 \"env\" 에 \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\"" \
        "   ⚠️ Could not fix the desktop app settings — $df (original unchanged) · change the address of the entries above to $MCP_URL · remove --allow-http · add \"NODE_EXTRA_CA_CERTS\": \"$PEM_NATIVE\" to that entry's \"env\""
      LEFT=1
    fi
  done << EOF
$FIX
EOF
  # 데스크톱 앱 항목(mcp-remote)의 로그인 머리(K6) — 위에서 고친 주소 = $MCP_URL 이라 그 주소로도 찾는다 · 파일마다 백업 한 번
  #   (위에서 이미 백업한 파일은 그 백업이 원본이다 — 다시 덮지 않는다 · 바꿀 게 없으면 새로 만든 백업은 지운다)
  if [ -n "$AUTHFIX" ] && [ "$CHECK" != 1 ]; then
    DONE_AUTH="$NL"
    while IFS="$TAB" read -r df du; do
      [ -n "$df" ] || continue
      case "$DONE_AUTH" in *"$NL$df$NL"*) continue ;; esac
      DONE_AUTH="$DONE_AUTH$df$NL"
      HU=("$MCP_URL")
      while IFS="$TAB" read -r f2 u2; do
        if [ "$f2" = "$df" ]; then HU+=("$u2"); fi
      done << EOF2
$AUTHFIX
EOF2
      BAK="$df.bak-hubtls-$STAMP"
      FRESH=0
      names=""
      if [ -e "$BAK" ]; then names="$(json_do desk-auth "$df" "$AUTHMODE" "${HU[@]}" < /dev/null)"
      elif cp "$df" "$BAK"; then FRESH=1; names="$(json_do desk-auth "$df" "$AUTHMODE" "${HU[@]}" < /dev/null)"; fi
      case "$names" in
        '')
          [ "$FRESH" = 1 ] && rm -f "$BAK"
          msg "   ⚠️ 데스크톱 앱 설정의 로그인 머리를 못 바꿨다 — $df(원본 그대로) · 그 허브 항목 \"args\" 끝에 \"--header\", \"X-Hub-Auth:oauth\" 를 손으로 넣거나 뺀다" \
            "   ⚠️ Could not change the sign-in header in the desktop app settings — $df (original unchanged) · add or remove \"--header\", \"X-Hub-Auth:oauth\" at the end of that hub entry's \"args\" by hand"
          LEFT=1 ;;
        =)
          [ "$FRESH" = 1 ] && rm -f "$BAK"
          msg "   ✅ 데스크톱 앱 설정 · 로그인 머리 그대로(이미 그 꼴) — $df" \
            "   ✅ desktop app settings · sign-in header unchanged (already in that form) — $df" ;;
        *)
          DESK_CHANGED=1
          DESK_AUTH_CHANGED=1
          if [ "$AUTHMODE" = oauth ]; then
            msg "   ✅ 데스크톱 앱 설정 — 로그인 머리(--header X-Hub-Auth:oauth)를 넣었다 — $df · 항목 $names · 백업 ${BAK##*/}" \
              "   ✅ desktop app settings — added the sign-in header (--header X-Hub-Auth:oauth) — $df · entries $names · backup ${BAK##*/}"
          else
            msg "   ✅ 데스크톱 앱 설정 — 로그인 머리(--header X-Hub-Auth)를 뺐다 — $df · 항목 $names · 백업 ${BAK##*/}" \
              "   ✅ desktop app settings — removed the sign-in header (--header X-Hub-Auth) — $df · entries $names · backup ${BAK##*/}"
          fi ;;
      esac
    done << EOF
$AUTHFIX
EOF
  fi
  msg "   본 자리: ~/.claude.json(user · local) · 저장소 .mcp.json ${NPROJ}곳(Claude Code 를 연 폴더 + 지금 폴더) · 데스크톱 앱 설정 ${NDESK}곳" \
    "   Checked: ~/.claude.json (user · local) · repository .mcp.json in ${NPROJ} places (folders Claude Code opened + the current folder) · desktop app settings in ${NDESK} places"
  if [ "$LEFT" = 1 ]; then
    INCOMPLETE=1
    msg "   ⚠️ 표시가 쓰이는 옛 주소다 — 그 줄대로 고친다(옛 주소로는 허브 안내만 받는다)" \
      "   ⚠️ The marked lines are old addresses in use — fix them as each line says (an old address only gets the hub notice)"
  else
    msg "   쓰이는 옛 주소 없음" \
      "   No old address in use"
  fi
fi

msg "6) https 로 닿는지 — $HUB/health" \
  "6) Reachable over https? — $HUB/health"
CHECK_CA="$PEM"
[ "$CHECK" = 1 ] && CHECK_CA="$TMP"
if ! curl -fsS -m 10 --cacert "$CHECK_CA" "$HUB/health" 2> /dev/null | grep -q '"tls":true'; then
  note "🔴 인증서로 https 허브에 닿지 못했다 — 지문 · 허브 주소를 확인한다" \
    "🔴 Could not reach the https hub with the certificate — check the fingerprint · hub address"
  exit 6
fi

if [ -n "$HELPER_CMD" ]; then
  msg "7) 기기 토큰으로 붙는지 — claude mcp list 의 $NAME" \
    "7) Connected with the device token? — $NAME in claude mcp list"
  if [ -z "$CLAUDE" ] && [ "${DIRECT:-0}" = 1 ]; then
    msg "   ℹ️ claude CLI 가 없어 붙는지는 못 봤다 — ~/.claude.json 에 직접 썼다(위 4) · 다시 읽어 칸마다 확인) → Claude Code 를 다시 시작한 뒤 /mcp 의 $NAME · bash setup-hub-tls.sh --check 의 인증 칸 = headersHelper" \
      "   ℹ️ No claude CLI, so the connection was not checked — wrote ~/.claude.json directly (4) above · reread and checked field by field) → after restarting Claude Code, $NAME in /mcp · auth field of bash setup-hub-tls.sh --check = headersHelper"
  elif [ -z "$CLAUDE" ]; then
    msg "   ⚠️ claude CLI 가 없어 확인 못 함 — 위 줄대로 넣은 뒤 claude mcp list" \
      "   ⚠️ No claude CLI, so it could not be checked — add it as the lines above say, then claude mcp list"
    INCOMPLETE=1
  else
    LINE="$(NODE_EXTRA_CA_CERTS="$PEM_NATIVE" "$CLAUDE" mcp list 2> /dev/null | grep -F "$NAME:" | head -1)"
    case "$LINE" in
      *[Cc]onnected*) echo "   ✅ $LINE" ;;
      *) msg "   ⚠️ 아직 안 붙는다 — ${LINE:-그 줄이 없다}(Claude Code 를 다시 시작한 뒤 claude mcp list · 대시보드 접속 기기에서 이 머신의 기기 토큰을 본다)" "   ⚠️ Not connected yet — ${LINE:-no such line} (restart Claude Code, then claude mcp list · check this machine's device token in the dashboard's Devices)"; INCOMPLETE=1 ;;
    esac
  fi
fi

echo
msg "허브 CA 지문(SHA-256): $GOT" \
  "Hub CA fingerprint (SHA-256): $GOT"
if [ "$CHECK" = 1 ]; then
  if [ "$INCOMPLETE" = 1 ]; then
    note "⚠️ 할 일이 남았다(위 ⚠️ 줄) — bash setup-hub-tls.sh 로 고치거나 그 줄대로 손으로 한다" \
      "⚠️ Work is left (⚠️ lines above) — fix it with bash setup-hub-tls.sh or by hand as those lines say"
    exit 5
  fi
  msg "✅ 이 머신의 허브 HTTPS 설정 끝 — 아무것도 안 바꿨다(--check)" \
    "✅ This machine's hub HTTPS setup is done — nothing was changed (--check)"
  exit 0
fi
RESTART="$(tx 'Claude Code 를' 'Claude Code')"
[ "$DESK_CHANGED" = 1 ] && RESTART="$(tx 'Claude Code 와 데스크톱 앱(트레이에서 완전히 종료)을' 'Claude Code and the desktop app (fully quit from the tray)')"
if [ "$INCOMPLETE" = 1 ]; then
  # 데스크톱 설정은 이미 고쳤을 수 있다 — 5 로 끝나도 무엇을 다시 시작할지는 말한다
  note "⚠️ 설정을 다 쓰지 못했다 — 위 ⚠️ 줄대로 마저 한 뒤 $RESTART 다시 시작한다" \
    "⚠️ Not all settings were written — finish as the ⚠️ lines above say, then restart $RESTART"
  exit 5
fi
msg "✅ 허브 HTTPS 설정 끝 — 인증서 $PEM_NATIVE · settings env NODE_EXTRA_CA_CERTS · MCP $NAME = $MCP_URL" \
  "✅ Hub HTTPS setup done — certificate $PEM_NATIVE · settings env NODE_EXTRA_CA_CERTS · MCP $NAME = $MCP_URL"
[ -n "$HELPER_CMD" ] && [ "$PAIR" = 1 ] && msg "✅ 짝짓기 끝 — 기기 토큰(30일 · 이 머신 주소에 묶임 · 머리 도우미) · 옛 기기 토큰이 있었다면 대시보드에서 회수한다" "✅ Pairing done — device token (30 days · bound to this machine's address · header helper) · if there was an old device token, revoke it in the dashboard"
if [ "$OAUTH" = on ]; then
  msg "✅ MCP 로그인으로 옮김 — 다시 시작한 뒤 Claude Code 에서 /mcp → $NAME → 인증(Authenticate) → 이 머신 브라우저에서 허브 로그인 · 허용" \
    "✅ Moved to MCP sign-in — after the restart, in Claude Code /mcp → $NAME → Authenticate → sign in to the hub in this machine's browser · allow"
  [ -f "$DEVTOK" ] && msg "   (짝짓기 기기 토큰 파일 · 도우미는 이제 안 쓴다 — 지워도 된다 · 그 기기 토큰은 대시보드 접속 기기에서 회수한다)" "   (the paired device token file · helper are no longer used — they may be deleted · revoke that device token in the dashboard's Devices)"
  [ "${DESK_AUTH_CHANGED:-0}" = 1 ] && msg "   데스크톱 앱(채팅 · 로컬 에이전트 모드 — mcp-remote)도 — 다시 시작하면 이 머신 브라우저에 허브 로그인이 뜬다(같은 승인 화면 · 둘이 한 로그인을 나눈다)" "   The desktop app (chat · local agent mode — mcp-remote) too — after a restart, the hub sign-in opens in this machine's browser (same approval page · both share one sign-in)"
fi
[ "$OAUTH" = off ] && msg "✅ 로그인 머리를 뺐다 — 로그인이 켜진 허브(HTTPS · 계정)엔 그래도 로그인이 있어야 한다(401 이면 Claude Code /mcp · 이미 받은 로그인을 지우려면 /mcp → Clear authentication)" "✅ Removed the sign-in header — a hub with sign-in on (HTTPS · account) still needs a sign-in (on 401, Claude Code /mcp · to clear a sign-in already received, /mcp → Clear authentication)"
msg "ℹ️ 로그인 안내: $HUB/help/login" \
  "ℹ️ Sign-in guide: $HUB/help/login"
# 끝 줄 = 에이전트가 사람에게 그대로 옮길 한 줄(11-18 2a-3 10 · 설정을 바꾼 모든 길 — 그냥 · --pair · --pair-finish · --oauth · 직접 쓰기). 다시 시작하는 법은
#   이 스크립트를 부른 Claude Code 로 고른다 — 에이전트 셸이면 Claude Code 가 넣는 CLAUDECODE=1 · CLAUDE_CODE_ENTRYPOINT(cli · claude-vscode ·
#   claude-desktop · local-agent — 2.1.3xx 실측) · CLAUDE_CODE_EXECPATH(데스크톱 앱 SSH 원격 = ~/.claude/remote/ccd-cli/… — 앱만 다시 열면 원격 프로세스가
#   옛 설정으로 남는다 · 11-18 원격 서버 짝짓기) · 모르면(사람이 터미널에서) 넷 다. 지문 확인(HTTP 로 받은 CA)은 같은 줄에.
HOW_REMOTE="$(tx '데스크톱 앱에서 이 서버로 새 세션을 연다(앱만 다시 열면 원격의 Claude Code 프로세스가 옛 설정으로 남는다)' \
  'open a new session to this server in the desktop app (reopening only the app leaves the remote Claude Code process on the old settings)')"
HOW_DESKTOP="$(tx '데스크톱 앱을 트레이에서 완전히 종료한 뒤 다시 연다' 'fully quit the desktop app from the tray, then open it again')"
HOW_VSCODE="$(tx 'VS Code 창을 다시 연다(명령 팔레트 → Developer: Reload Window)' 'reload the VS Code window (Command Palette → Developer: Reload Window)')"
HOW_CLI="$(tx '터미널의 claude 를 끝내고(/exit) 다시 실행한다' 'quit claude in the terminal (/exit) and run it again')"
HOW_ALL="$(tx '터미널 CLI = claude 를 끝내고 다시 실행 · VS Code = 창 다시 열기 · 데스크톱 앱 = 트레이에서 완전히 종료 후 다시 · 데스크톱 앱 SSH 원격 = 이 서버로 새 세션(앱만 다시 열면 원격 프로세스가 남는다)' \
  'terminal CLI = quit claude and run it again · VS Code = reload the window · desktop app = fully quit from the tray, then open again · desktop app SSH remote = a new session to this server (reopening only the app leaves the remote process)')"
EP=""
EX="$(printf '%s' "${CLAUDE_CODE_EXECPATH:-}" | tr '\\' '/')"
if [ "${CLAUDECODE:-}" = 1 ]; then
  EP="${CLAUDE_CODE_ENTRYPOINT:-}"
  case "$EX" in */.claude/remote/ccd-cli/*) EP=remote ;; esac
  [ "$EP" = claude-desktop ] && [ -z "$EX" ] && [ -d "$DIR/remote" ] && EP=remote
fi
case "$EP" in
  remote) HOW="$HOW_REMOTE" ;;
  claude-desktop | claude-desktop-3p | local-agent) HOW="$HOW_DESKTOP" ;;
  claude-vscode) HOW="$HOW_VSCODE" ;;
  cli | sdk-cli) HOW="$HOW_CLI" ;;
  *) HOW="$HOW_ALL" ;;
esac
[ "$DESK_CHANGED" = 1 ] && [ "$HOW" != "$HOW_DESKTOP" ] && HOW="$HOW · $(tx '데스크톱 앱(채팅)도 설정을 바꿨다 — 트레이에서 완전히 종료 후 다시' 'the desktop app (chat) settings changed too — fully quit it from the tray, then open again')"
AFTER="$(tx '다시 시작한 뒤 허브 툴이 보이면 끝' 'done when the hub tools show up after the restart')"
[ -z "$HELPER_CMD" ] && AFTER="$AFTER$(tx "(안 보이면 /mcp → $NAME → 인증 → 브라우저에서 허브 로그인 · [허용])" " (if not, /mcp → $NAME → Authenticate → sign in to the hub in the browser · [Allow])")"
msg "👉 사용자에게 전한다: 설정이 끝났습니다 — 이 기기의 Claude Code 를 다시 시작해 주세요: $HOW · $AFTER · 허브 인증서 지문 $GOT 이 허브 PC 의 값과 같은지 확인" \
  "👉 Tell the user: Setup is done — please restart Claude Code on this device: $HOW · $AFTER · check that the hub certificate fingerprint $GOT matches the value on the hub PC"
exit 0
}
{ main "$@"; }
