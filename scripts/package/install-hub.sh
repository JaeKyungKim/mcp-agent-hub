#!/usr/bin/env bash
# 개발자용 설치 내비게이터(Linux) — 허브 꾸러미를 이 Linux PC 에 까는 일을 명령 한 줄로(공개 계획 #3452 2단계 · P8 = Windows install-hub.ps1 과 같은 단계).
#   오는 길: 꾸러미를 만들 때 tar.gz 옆에 같이 나온다(scripts/build-package.ts — 결과 = 폴더 · <이름>.tar.gz · <이름>.tar.gz.sha256 · install-hub.sh)
#            옮길 것 = 그중 셋(tar.gz · sha256 · 이 파일)
#   실행: bash install-hub.sh            (처음 · 다시 · 판 올리기 모두 이 한 줄)
#         … --check   상태만 본다(아무것도 안 바꾼다 · 로그 파일도 안 쓴다 — pm2 목록을 읽으면 pm2 데몬이 뜰 수는 있다)
#         … --yes     묻는 곳마다 기본값(에이전트가 돌릴 때 · Enter 기다림 없음 · 일회용 코드를 화면에 안 보인다 · sudo 는 비밀번호 없이 될 때만)
#   더(선택): --lang ko|en · --archive <파일> · --into <풀 자리> · --data · --keys · --logs <폴더> · --lan | --local · --port-mcp · --port-api · --port-ui <포트> ·
#             --upgrade-from <옛 꾸러미 폴더>
#
# 단계(0 ~ 15 · Windows 내비게이터와 같은 번호 · 같은 뜻): 단계마다 확인 → 이미 됐으면 ✅ 건너뜀 → 아니면 까닭 + 할 일 + [Y/n](되돌리기 어려운 것 = N 기본)
#   0 꾸러미(tar.gz · 도장 · OS — Node 없이) → 1 sha256 대조 → 2 풀기(같은 도장이면 건너뜀 · 다른 폴더가 있으면 덮지 않는다)
#   → 3 Node(규칙 = 꾸러미 start.cjs machineProblem 을 그 node 로 그대로 · 없거나 맞지 않으면 **공식 판(nodejs.org)** — 도장의 만든 판과 같은 큰 판의
#     가장 새 판(latest-v<큰 판>.x 의 SHASUMS256.txt) · sha256 대조 · ~/.local/opt 에 · sudo 없음 · 12-05 소유자 "Official tarball" ·
#     Node 26 공식 판은 libatomic1 이 있어야 한다(없으면 apt · sudo 한 번) · PATH 는 ~/.bashrc 에 한 줄(묻는다))
#   → 4 openssl(인증서가 없을 때만 · 설치기와 같은 검사 tools/make-hub-tls.cjs --check-openssl · 없으면 apt) → 5 pm2(npm install -g pm2 ·
#     공식 판 Node 면 sudo 없음) → 6 이미 깔렸나(Windows 와 같은 판정) → 7 꼴(새 설치만 · 이 PC 만 / LAN) → 8 node install.cjs --yes …
#   → 9 부팅 띄우기(pm2 startup systemd — sudo 한 번 · pm2 save · 확인 = install.cjs bootUnit · #3452 P7) → 10 방화벽 안내(LAN · ufw)
#   → 11 이 PC 의 Claude Code(로컬 허브 평문 4001 에서 받은 setup-hub-tls.sh --trust-browser · 확인 = --check) → 12 첫 계정(LAN · /setup · 코드 ·
#     화면 없는 PC = SSH 터널) → 13 첫 MCP 로그인(LAN · 첫 기기 코드) → 14 확인(/health · pm2 · 꾸러미 규칙 · 설정 --check) → 15 요약
# ⛔ 규칙을 다시 짜지 않는다 — 설치 규칙 = install.cjs(그대로 부른다) · 검사 = start.cjs · install.cjs 의 내보내기를 node 로(아래 NODE_JS 는
#   install-hub.ps1 의 것과 **같은 글자** — test/package-navigator-sh.test.ts 가 맞춘다) · ~/.claude = 설정 스크립트만 고친다.
# ⛔ pm2 restart 를 쓰지 않는다 · 다른 폴더의 mcp-hub · hub-ui 를 덮지 않는다(설치기 규칙 그대로).
# ⛔ WSL 이면 PATH 의 /mnt/… 를 건너뛴다 — Windows 쪽 pm2 · npm(그 PC 의 라이브 데몬일 수 있다)을 Linux 것으로 잡지 않는다(12-05).
# ⛔ 일회용 코드(키 폴더 setup-code.txt) · 첫 기기 코드(device-code.txt)는 **화면에만** — 로그 파일 · 요약 줄 · --yes · 화면 아님(출력을 받는 쪽)엔 안 싣는다.
# 로그 = 이 파일 옆 install-hub.log(코드 없음 · --check 면 안 쓴다).
# 종료: 0 끝(--check = 할 일 없음) · 1 단계 실패 · 2 꾸러미(압축 · sha256 · 도장) · 인자 · 설치기 2 · 3 거절(다른 허브 · 폴더 · 설치기 3) ·
#       4 앞 조건(Node · openssl · pm2 · libatomic1 · sudo · Linux 아님 · bash 4 아님 · 설치기 4) · 5 끝났지만 할 일이 남음(⚠️ 줄 · --check 면 할 일이 있다)
# 글 언어: --lang › HUB_SCRIPT_LANG › 깔린 허브의 언어(꾸러미 .env 의 HUB_LANG — 이 폴더의 꾸러미 › --upgrade-from › pm2 dump 가 가리키는 꾸러미 폴더 ·
#   12-07 소유자 "설치 때 고른 언어") › LC_ALL · LC_MESSAGES · LANG(ko 로 시작하면 ko · 아니면 en) — 설치기 · 설정 스크립트에도 HUB_SCRIPT_LANG 으로 넘긴다
#   (새 설치면 그 언어가 꾸러미 .env 의 HUB_LANG = 허브 언어 · 1c). pm2 dump 는 파일로만 읽는다(pm2 를 부르면 데몬이 뜬다).
# 시험용 바꿔 끼울 자리(env — test/package-navigator-sh.test.ts · 진짜 nodejs.org · ~/.bashrc · 브라우저를 시험에서 부르지 않게):
#   HUB_NAV_NODE_DIST  Node 공식 판 자리(기본 https://nodejs.org/dist · file:// 도 — curl 이 읽는다)
#   HUB_NAV_NODE_HOME  Node 를 풀 자리(기본 ~/.local/opt) · HUB_NAV_RC = PATH 한 줄을 더할 파일(기본 ~/.bashrc)
#   HUB_NAV_OPEN       주소를 여는 명령(인자 = 주소 · none = 안 연다) — 없으면 화면이 있을 때만 xdg-open
#   HUB_NAV_SYSTEMD_FILE  부팅 띄우기 상태(install.cjs bootUnit 이 읽는다) · HUB_NAV_TTY=1 = 사람이 화면 앞에 있다고 본다
#   curl · wget · sudo · apt-get · ldconfig · node · npm · pm2 = PATH 에서 찾는다(시험 = PATH 맨 앞의 가짜) · 설정 스크립트 env(HUB_SETUP_* · HUB_TRUST_*)는 그대로 넘긴다.
# ⛔ 잘림 방지: 본문 전체를 main 으로 감싸 맨 끝 줄에서만 부른다 — 옮기다 끊긴 파일은 bash 가 문법 오류로 아무것도 안 한다.

main() {
set -u
umask 022

# ─── 인자 ────────────────────────────────────────────
CHECK=0; YES=0; LANG_ARG=''; ARCHIVE=''; INTO=''; DATA=''; KEYS=''; LOGS=''; LAN=0; LOCAL=0; PORT_MCP=''; PORT_API=''; PORT_UI=''; UPGRADE_FROM=''
need_val() { if [ "$2" -lt 2 ]; then printf '%s\n' "$1 needs a value · $1 에 값이 없다" >&2; exit 2; fi; }
while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK=1 ;;
    --yes) YES=1 ;;
    --lan) LAN=1 ;;
    --local) LOCAL=1 ;;
    --lang) need_val "$1" $#; LANG_ARG=$2; shift ;;
    --archive) need_val "$1" $#; ARCHIVE=$2; shift ;;
    --into) need_val "$1" $#; INTO=$2; shift ;;
    --data) need_val "$1" $#; DATA=$2; shift ;;
    --keys) need_val "$1" $#; KEYS=$2; shift ;;
    --logs) need_val "$1" $#; LOGS=$2; shift ;;
    --port-mcp) need_val "$1" $#; PORT_MCP=$2; shift ;;
    --port-api) need_val "$1" $#; PORT_API=$2; shift ;;
    --port-ui) need_val "$1" $#; PORT_UI=$2; shift ;;
    --upgrade-from) need_val "$1" $#; UPGRADE_FROM=$2; shift ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) printf '%s\n' "unknown argument · 모르는 인자: $1" >&2; exit 2 ;;
  esac
  shift
done

# 이 파일과 짝인 꾸러미 이름 — 꾸러미를 만들 때 scripts/build-package.ts 가 이 자리를 바꾼다(모양으로 본다)
PKG_NAME='__HUB_PKG_NAME__'
pkg_name_set() { case "$PKG_NAME" in __*__) return 1 ;; *) return 0 ;; esac; }
HERE=$(cd "$(dirname "$0")" && pwd)

# ─── 글 언어 ─────────────────────────────────────────
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]'; }
env_lang() { [ -f "$1/.env" ] || return 0; lower "$(sed -n 's/^HUB_LANG=//p' "$1/.env" | tail -n 1)"; }
# 깔린 허브의 언어 = 꾸러미 .env 의 HUB_LANG(설치 때 고른 언어) — 이 폴더의 꾸러미(다시 돌리기) › --upgrade-from › pm2 dump 의 앱 폴더 중
# 꾸러미 도장이 있는 곳(판 올리기 — 옛 폴더) · 값이 갈리면 안 고른다 · 없으면 빈 글
hub_lang() {
  local name='' v d vals=''
  if [ -n "$ARCHIVE" ]; then name=$(basename "$ARCHIVE" .tar.gz); elif pkg_name_set; then name=$PKG_NAME; fi
  if [ -n "$name" ]; then v=$(env_lang "${INTO:-$HERE}/$name"); case "$v" in ko|en) printf '%s' "$v"; return 0 ;; esac; fi
  if [ -n "$UPGRADE_FROM" ]; then v=$(env_lang "$UPGRADE_FROM"); case "$v" in ko|en) printf '%s' "$v"; return 0 ;; esac; fi
  local dump="${PM2_HOME:-$HOME/.pm2}/dump.pm2"
  [ -f "$dump" ] || return 0
  while IFS= read -r d; do
    [ -n "$d" ] && [ -f "$d/stamp.json" ] || continue
    v=$(env_lang "$d")
    case "$v" in ko|en) case " $vals " in *" $v "*) ;; *) vals="$vals $v" ;; esac ;; esac
  done < <(grep -o '"pm_cwd": *"[^"]*"' "$dump" 2>/dev/null | sed 's/^"pm_cwd": *"//; s/"$//' | sort -u)
  case "${vals# }" in ko|en) printf '%s' "${vals# }" ;; esac
}
envl=$(lower "${HUB_SCRIPT_LANG-}")
if [ -n "$LANG_ARG" ]; then L=$(lower "$LANG_ARG")
elif [ "$envl" = ko ] || [ "$envl" = en ]; then L=$envl
else
  L=$(hub_lang)
  if [ -z "$L" ]; then case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in ko*) L=ko ;; *) L=en ;; esac; fi
fi
if [ "$L" != ko ] && [ "$L" != en ]; then printf '%s\n' "--lang 은 ko | en — $LANG_ARG" >&2; exit 2; fi
T() { if [ "$L" = ko ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }
# 설치기(install.cjs) · 상태 읽기(node -) · 설정 스크립트가 같은 언어로 — 새 설치면 설치기가 이 언어를 꾸러미 .env 의 HUB_LANG 으로 쓴다(1c · P3)
export HUB_SCRIPT_LANG=$L

TTY=0
if [ "${HUB_NAV_TTY-}" = 1 ] || { [ -t 0 ] && [ -t 1 ]; }; then TTY=1; fi
SHOW_CODES=0
if [ "$TTY" = 1 ] && [ "$YES" = 0 ] && [ "$CHECK" = 0 ]; then SHOW_CODES=1; fi
IS_WSL=0
if [ -n "${WSL_DISTRO_NAME-}" ] || grep -qi microsoft /proc/sys/kernel/osrelease 2>/dev/null; then IS_WSL=1; fi
LOG=''; LEFT=(); TODO=(); PKG=''; NODE=''; PM2=''; MODE=''; IS_LAN=0; CC=0; ACCOUNT=0; OUT=''; STATE=''
ME=$(id -un 2>/dev/null || printf '%s' "${USER:-user}")

# ─── 출력 · 로그 ─────────────────────────────────────
log() {
  [ -n "$LOG" ] || return 0
  if ! printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG" 2>/dev/null; then LOG=''; fi
}
say() { printf '%s\n' "$*"; log "$*"; }
step_name() {
  local ko=('꾸러미' '대조' '풀기' 'Node' 'openssl' 'pm2' '이미 깔렸나' '설치 꼴' '설치' '부팅 띄우기' '방화벽' '이 PC 의 Claude Code' '첫 계정' '첫 MCP 로그인' '확인' '요약')
  local en=('Package' 'Verify' 'Extract' 'Node' 'openssl' 'pm2' 'Installed?' 'Install type' 'Install' 'Start at boot' 'Firewall' "This PC's Claude Code" 'First account' 'First MCP sign-in' 'Check' 'Summary')
  if [ "$L" = ko ]; then printf '%s' "${ko[$1]}"; else printf '%s' "${en[$1]}"; fi
}
head_() { say "$(printf '%s %2d %s — %s' "$1" "$2" "$(step_name "$2")" "$3")"; }
# 남은 것 — LEFT = ⚠️ 아직 안 됐다(종료 5) · TODO = ➡️ 사람이 이어서 할 일(된 설치 · 종료 그대로)
left() { LEFT+=("$(printf '%2d %s — %s' "$1" "$(step_name "$1")" "$2")"); }
todo() { TODO+=("$(printf '%2d %s — %s' "$1" "$(step_name "$1")" "$2")"); }
# ⛔ 코드는 이 함수로만 — 화면에만 · log 를 부르지 않는다
show_secret() {
  local big; big=$(printf '%s' "$2" | tr -d '[:space:]' | sed 's/./& /g; s/ $//')
  printf '\n    ════════════════════════════════════════\n      %s\n\n         %s\n\n    ════════════════════════════════════════\n\n' "$1" "$big"
}
ask() {
  local q=$1 def=$2 hint dl a='' r i=0 rl echo_=0 eof=0
  if [ "$def" = 1 ]; then hint='[Y/n]'; dl=Y; else hint='[y/N]'; dl=N; fi
  if [ "$YES" = 1 ]; then say "   ? $q $hint → $dl (--yes)"; [ "$def" = 1 ]; return; fi
  r=$def
  [ -t 0 ] || echo_=1   # 받은 답이 화면에 안 찍힌다(시험 · 파이프) — 고른 답을 그 줄에 적는다
  while [ $i -lt 3 ]; do
    printf '   ? %s %s ' "$q" "$hint"
    if ! IFS= read -r a && [ -z "$a" ]; then eof=1; r=$def; break; fi
    a=$(printf '%s' "$a" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
    if [ -z "$a" ]; then r=$def; break; fi
    case "$a" in y|Y|yes|Yes|YES|예|네|응|ㅇ) r=1; break ;; n|N|no|No|NO|아니오|아니요|아니|ㄴ) r=0; break ;; esac
    if [ $echo_ = 1 ]; then printf '%s\n' "$a"; else printf '\n'; fi
    printf '%s\n' "     $(T 'y 또는 n' 'y or n')"
    i=$((i + 1))
  done
  if [ "$r" = 1 ]; then rl=Y; else rl=N; fi
  if [ $echo_ = 1 ]; then printf '→ %s\n' "$rl"; elif [ $eof = 1 ] || [ -z "$a" ]; then printf '     → %s\n' "$rl"; fi
  log "   ? $q $hint → $rl"
  [ "$r" = 1 ]
}
wait_enter() {
  [ "$SHOW_CODES" = 1 ] || return 1
  printf '   ⏎ %s ' "$1"
  IFS= read -r _ || true
  printf '\n'
  log "   ⏎ $1"
}
open_url() {
  local opener=${HUB_NAV_OPEN-}
  if [ "$opener" = none ]; then return 0; fi
  if [ -z "$opener" ]; then
    if [ -z "${DISPLAY-}" ] && [ -z "${WAYLAND_DISPLAY-}" ]; then return 1; fi
    opener=$(find_cmd xdg-open) || return 1
  fi
  if "$opener" "$1" > /dev/null 2>&1; then say "     $(T "브라우저로 열었다: $1" "Opened in the browser: $1")"; else say "     $(T "브라우저를 못 열었다 — 손으로: $1" "Could not open the browser — open by hand: $1")"; fi
}
# 멈춘다 — 까닭 줄은 부른 쪽이 이미 찍었다 · 남은 할 일 · 로그 자리
finish() {
  local code=$1 what mark x
  say ''
  if [ ${#TODO[@]} -gt 0 ] || [ ${#LEFT[@]} -gt 0 ]; then say "$(T '남은 일 — 위 단계에서 모음:' 'Still to do — gathered from the steps above:')"; fi
  for x in "${TODO[@]}"; do say "➡️ $x"; done
  for x in "${LEFT[@]}"; do say "⚠️ $x"; done
  case "$code" in
    0) what=$(T '끝' 'Done') ;;
    1) what=$(T '단계 실패 — 위 🔴 줄의 까닭을 고친 뒤 이 스크립트를 다시(된 단계는 건너뛴다)' 'A step failed — fix the cause in the 🔴 line above, then run this script again (done steps are skipped)') ;;
    2) what=$(T '꾸러미 · 인자 문제 — 위 🔴 줄대로' 'Package · argument problem — see the 🔴 line above') ;;
    3) what=$(T '거절 — 아무것도 덮지 않았다(위 🔴 줄)' 'Refused — nothing was overwritten (🔴 line above)') ;;
    4) what=$(T '앞 조건이 없다 — 위 🔴 줄대로 깐 뒤 이 스크립트를 다시' 'A prerequisite is missing — install it as the 🔴 line above says, then run this script again') ;;
    *) what=$(T '할 일이 남았다(위 ⚠️ 줄) — 한 뒤 이 스크립트를 다시' 'Work is left (⚠️ lines above) — do it, then run this script again') ;;
  esac
  if [ "$code" = 0 ]; then mark='✅'; elif [ "$code" = 5 ]; then mark='⚠️'; else mark='🔴'; fi
  say "$mark $(T "종료 $code — $what" "exit $code — $what")"
  if [ -n "$LOG" ]; then say "$(T "로그: $LOG" "Log: $LOG")"; fi
  exit "$code"
}
stop() { head_ '🔴' "$2" "$3"; finish "$1"; }

# ─── 명령 ────────────────────────────────────────────
# PATH 에서 찾기 — WSL 이면 /mnt/… 를 건너뛴다(Windows 의 npm · pm2 shim 이 Linux 것인 척 잡힌다 · 그 pm2 는 라이브 데몬일 수 있다)
find_cmd() {
  local d parts
  IFS=: read -r -a parts <<< "$PATH"
  for d in "${parts[@]}"; do
    [ -n "$d" ] || continue
    case "$d" in /mnt/*) if [ "$IS_WSL" = 1 ]; then continue; fi ;; esac
    if [ -f "$d/$1" ] && [ -x "$d/$1" ]; then printf '%s\n' "$d/$1"; return 0; fi
  done
  return 1
}
# PATH 맨 앞에 한 번만 — 이미 있으면 그 자리를 빼고 앞으로(옛 판은 3 · 4 에서 같은 자리를 두 번 넣어 부팅 줄의 PATH 에 Node 자리가 둘 · 12-05 실기기)
path_front() {
  local d parts out=$1
  IFS=: read -r -a parts <<< "$PATH"
  for d in "${parts[@]}"; do [ "$d" = "$1" ] || out="$out:$d"; done
  PATH=$out; export PATH
}
# 보이며 돌린다(줄마다 네 칸 · 로그에도) — 종료 코드 그대로
run_show() {
  "$@" 2>&1 | while IFS= read -r line || [ -n "$line" ]; do say "    $line"; done
  return "${PIPESTATUS[0]}"
}
# 받아 둔다(OUT) — 종료 코드 그대로
run_cap() { OUT=$("$@" 2>&1); }
last_line() { printf '%s\n' "$1" | awk 'NF { l = $0 } END { print l }' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//'; }
arg_line() { local a s=''; for a in "$@"; do case "$a" in *[[:space:]\"]*) s="$s \"$a\"" ;; *) s="$s $a" ;; esac; done; printf '%s' "${s# }"; }
abspath() { [ -n "$1" ] || return 0; realpath -m -- "$1"; }
fetch() {  # $1 = 주소 → 표준 출력(curl › wget)
  local c
  if c=$(find_cmd curl); then "$c" -fsSL --max-time 300 "$1"; return; fi
  if c=$(find_cmd wget); then "$c" -qO- --timeout=300 "$1"; return; fi
  return 127
}
fetch_to() {  # $1 = 주소 · $2 = 파일
  local c
  if c=$(find_cmd curl); then "$c" -fsSL --max-time 600 -o "$2" "$1"; return; fi
  if c=$(find_cmd wget); then "$c" -qO "$2" --timeout=600 "$1"; return; fi
  return 127
}
sha256_of() {
  local c
  if c=$(find_cmd sha256sum); then "$c" -- "$1" | awk '{ print tolower($1) }'; return; fi
  if c=$(find_cmd shasum); then "$c" -a 256 -- "$1" | awk '{ print tolower($1) }'; return; fi
  return 127
}
# root 로 돌릴 명령 — root 면 그대로 · 아니면 sudo(화면 앞이면 비밀번호를 묻는다 · --yes 나 화면 아님이면 비밀번호 없이 될 때만)
as_root() {
  if [ "$(id -u)" = 0 ]; then run_show "$@"; return; fi
  local s; s=$(find_cmd sudo) || return 126
  if [ "$TTY" = 1 ] && [ "$YES" = 0 ]; then run_show "$s" "$@"; return; fi
  if "$s" -n true > /dev/null 2>&1; then run_show "$s" -n "$@"; return; fi
  return 125
}
root_line() { if [ "$(id -u)" = 0 ]; then arg_line "$@"; else arg_line sudo "$@"; fi; }
# 패키지 깔기(apt) — $1 = 단계 · 나머지 = 꾸러미 이름들. 못 깔면 4 로 멈춘다(무엇을 손으로 할지 글에)
apt_install() {
  local n=$1; shift
  local line; line=$(root_line apt-get install -y "$@")
  if ! find_cmd apt-get > /dev/null; then stop 4 "$n" "$(T "apt-get 이 없다 — 이 배포판의 패키지 관리자로 $* 을 깐 뒤 다시" "apt-get is not available — install $* with this distribution's package manager, then run again")"; fi
  if ! ask "$(T "$* 을 apt 로 깔까요?($line — 관리자 권한)" "Install $* with apt? ($line — admin rights)")" 1; then stop 4 "$n" "$(T "깔지 않았다 — $line 뒤 다시" "Not installed — $line, then run again")"; fi
  as_root apt-get install -y "$@"
  local rc=$?
  if [ $rc = 125 ] || [ $rc = 126 ]; then stop 4 "$n" "$(T "sudo 를 쓸 수 없다(비밀번호를 물을 화면이 없다 · --yes) — 사람이: $line" "Cannot use sudo (no screen to ask the password · --yes) — by a human: $line")"; fi
  if [ $rc != 0 ]; then stop 1 "$n" "$(T "apt-get 종료 $rc — 위 줄대로" "apt-get exit $rc — see the lines above")"; fi
}
has_libatomic() {
  local c
  for c in "$(find_cmd ldconfig)" /sbin/ldconfig /usr/sbin/ldconfig; do
    [ -n "$c" ] && [ -x "$c" ] || continue
    if "$c" -p 2>/dev/null | grep -q 'libatomic\.so\.1'; then return 0; fi
    return 1
  done
  return 1
}

# node 로 꾸러미의 검사를 부른다(start.cjs · install.cjs 의 내보내기 — 규칙을 다시 짜지 않는다) · 값은 env 로 · 결과는 JSON 한 줄
# ⛔ 아래 글은 install-hub.ps1 의 $NodeJs 와 같은 글자다(시험이 맞춘다) — 고치면 둘 다
NODE_JS=$(cat <<'NAV_JS'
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
NAV_JS
)
node_op() {  # $1 = 일 · 나머지 = VAR=값 → JSON 한 줄(못 읽으면 빈 글)
  local op=$1; shift
  printf '%s' "$NODE_JS" | env NAV_OP="$op" NAV_PKG="$PKG" "$@" "$NODE" - 2>/dev/null
}
jget() {  # $1 = JSON · $2 = 점 경로 → 값(객체 · 배열 = JSON · 없음 = 빈 글)
  printf '%s' "$1" | "$NODE" -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{let v;try{v=JSON.parse(s)}catch{v=undefined}for(const k of process.argv[1].split(".").filter(Boolean))v=v==null?undefined:v[k];process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$2" 2>/dev/null
}
state() {  # $1 = 단계 → STATE
  STATE=$(node_op state NAV_DATA="$(abspath "$DATA")" NAV_KEYS="$(abspath "$KEYS")")
  if [ -z "$STATE" ]; then stop 1 "$1" "$(T 'node 로 꾸러미 상태를 못 읽었다(start.cjs · install.cjs)' 'Could not read the package state with node (start.cjs · install.cjs)')"; fi
}

# ─── 앞뒤 검사 ───────────────────────────────────────
if [ "$(uname -s)" != Linux ]; then printf '%s\n' "$(T '이 내비게이터는 Linux 용이다(Windows = install-hub.ps1)' 'This navigator is for Linux (Windows = install-hub.ps1)')" >&2; exit 4; fi
if [ "${BASH_VERSINFO[0]}" -lt 4 ]; then printf '%s\n' "$(T 'bash 4 이상이 있어야 한다' 'Needs bash 4 or newer')" >&2; exit 4; fi
for p in "--port-mcp:$PORT_MCP" "--port-api:$PORT_API" "--port-ui:$PORT_UI"; do
  v=${p#*:}
  if [ -n "$v" ]; then case "$v" in *[!0-9]*) bad=1 ;; *) if [ "$v" -lt 1 ] || [ "$v" -gt 65535 ]; then bad=1; else bad=0; fi ;; esac
    if [ "$bad" = 1 ]; then printf '%s\n' "$(T "${p%%:*} 는 1 ~ 65535" "${p%%:*} must be 1 - 65535")" >&2; exit 2; fi
  fi
done
if [ "$LAN" = 1 ] && [ "$LOCAL" = 1 ]; then printf '%s\n' "$(T '--lan 과 --local 은 하나만' 'Only one of --lan · --local')" >&2; exit 2; fi
if [ "$CHECK" = 0 ]; then LOG="$HERE/install-hub.log"; log "──── install-hub.sh $( [ "$YES" = 1 ] && printf -- '--yes ')(lang $L) · $HERE"; fi
say "$(T "MCP Agent Hub 설치 내비게이터$( [ "$CHECK" = 1 ] && printf ' — 점검만(--check · 아무것도 안 바꾼다)') · $HERE" "MCP Agent Hub install navigator$( [ "$CHECK" = 1 ] && printf ' — check only (--check · changes nothing)') · $HERE")"

# ─── 0 꾸러미 ────────────────────────────────────────
TGZ=''
if [ -n "$ARCHIVE" ]; then TGZ=$(abspath "$ARCHIVE")
elif pkg_name_set; then TGZ="$HERE/$PKG_NAME.tar.gz"
else
  mapfile -t tgzs < <(ls -1t "$HERE"/mcphub-*.tar.gz 2>/dev/null)
  if [ ${#tgzs[@]} -gt 0 ]; then TGZ=${tgzs[0]}; fi
  if [ ${#tgzs[@]} -gt 1 ]; then say "   $(T "압축이 여럿이다 — 가장 새 파일 $(basename "$TGZ") 를 쓴다(--archive 로 고른다)" "Several archives — using the newest $(basename "$TGZ") (pick with --archive)")"; fi
fi
if [ -z "$TGZ" ] || [ ! -f "$TGZ" ]; then
  if pkg_name_set; then want="$PKG_NAME.tar.gz"; else want='mcphub-<판>-<커밋>-linux-x64.tar.gz'; fi
  stop 2 0 "$(T "꾸러미 압축이 없다 — $want · 그 .tar.gz.sha256 · install-hub.sh 셋을 같은 폴더에 두고 거기서(지금 $HERE)" "No package archive — put $want · its .tar.gz.sha256 · install-hub.sh in one folder and run there (now $HERE)")"
fi
TOP=$(basename "$TGZ" .tar.gz)
STAMP_TEXT=$(tar -xzOf "$TGZ" "$TOP/stamp.json" 2>/dev/null) || STAMP_TEXT=''
# 도장 = JSON.stringify(…, null, 1)(scripts/build-package.ts writeStamp) — 맨 위 칸 = 한 칸 들여쓰기 · node 칸 = " \"node\": {" 아래 두 칸
s_top() { printf '%s\n' "$STAMP_TEXT" | sed -n "s/^ \"$1\": \"\([^\"]*\)\".*/\1/p" | head -1; }
s_node() { printf '%s\n' "$STAMP_TEXT" | awk '/^ "node": \{/ { f = 1; next } f && /^ \}/ { f = 0 } f' | sed -n "s/^  \"$1\": \"\([^\"]*\)\".*/\1/p" | head -1; }
S_NAME=$(s_top name); S_VERSION=$(s_top version); S_COMMIT=$(s_top commit); S_OS=$(s_top os); S_NODE=$(s_node version); S_ABI=$(s_node abi)
S_DIRTY=0; if printf '%s\n' "$STAMP_TEXT" | grep -q '^ "dirty": true'; then S_DIRTY=1; fi
if ! printf '%s' "$S_COMMIT" | grep -Eq '^[0-9a-f]{40}$' || [ -z "$S_OS" ] || [ -z "$S_NODE" ] || [ -z "$S_ABI" ]; then
  stop 2 0 "$(T "압축 안에 꾸러미 도장($TOP/stamp.json)이 없거나 깨졌다 — 꾸러미 압축이 아니다" "No valid package stamp ($TOP/stamp.json) in the archive — not a package archive")"
fi
case "$(uname -m)" in x86_64|amd64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; *) ARCH=$(uname -m) ;; esac
C7=${S_COMMIT:0:7}
NODE_WANT=${S_NODE#v}
if [ "$S_OS" != "linux-$ARCH" ]; then stop 4 0 "$(T "이 꾸러미는 $S_OS 용이다 — 이 PC = linux-$ARCH. 이 PC 의 꾸러미를 받을 것" "This package is for $S_OS — this PC = linux-$ARCH. Get the package for this PC")"; fi
head_ '✅' 0 "$S_NAME $S_VERSION · $C7$( [ "$S_DIRTY" = 1 ] && printf ' · dirty') · $S_OS · Node $S_NODE(ABI $S_ABI) — $TGZ"

# ─── 1 대조 ──────────────────────────────────────────
SHA_FILE="$TGZ.sha256"
if [ ! -f "$SHA_FILE" ]; then stop 2 1 "$(T "옆에 $(basename "$SHA_FILE") 가 없다 — 압축과 함께 옮길 것(대조 없이 풀지 않는다)" "No $(basename "$SHA_FILE") next to it — copy it with the archive (no extracting without the check)")"; fi
SHA_WANT=$(grep -oE '[0-9a-fA-F]{64}' "$SHA_FILE" | head -1 | tr '[:upper:]' '[:lower:]')
SHA_GOT=$(sha256_of "$TGZ") || stop 4 1 "$(T 'sha256sum 이 없다(coreutils)' 'sha256sum is missing (coreutils)')"
if [ -z "$SHA_WANT" ] || [ "$SHA_GOT" != "$SHA_WANT" ]; then
  stop 2 1 "$(T "sha256 이 다르다(압축 ${SHA_GOT:0:12}… · 적힌 값 ${SHA_WANT:0:12}${SHA_WANT:+…}) — 옮기다 깨졌거나 다른 판이다 · 셋을 다시 옮길 것(아무것도 풀지 않았다)" "sha256 differs (archive ${SHA_GOT:0:12}… · recorded ${SHA_WANT:0:12}${SHA_WANT:+…}) — broken in transfer or another version · copy the three files again (nothing extracted)")"
fi
head_ '✅' 1 "sha256 ${SHA_GOT:0:12}… = $(basename "$SHA_FILE")"

# ─── 2 풀기 ──────────────────────────────────────────
if [ -n "$INTO" ]; then INTO_DIR=$(abspath "$INTO"); else INTO_DIR=$HERE; fi
PKG="$INTO_DIR/$TOP"
EXTRACTED=0
if [ -e "$PKG" ]; then
  if [ ! -f "$PKG/stamp.json" ] || [ "$(cat "$PKG/stamp.json")" != "$STAMP_TEXT" ]; then
    stop 3 2 "$(T "$PKG 가 이미 있는데 도장이 이 압축과 다르다(또는 없다) — 덮지 않는다(설치된 폴더가 아니면 지우거나 --into 로 다른 자리)" "$PKG already exists but its stamp differs from this archive (or is missing) — not overwriting (delete it if it is not an installed folder, or use --into)")"
  fi
  EXTRACTED=1
  head_ '✅' 2 "$(T "이미 풀었다(도장 같음) $PKG" "Already extracted (same stamp) $PKG")"
elif [ "$CHECK" = 1 ]; then
  head_ '⚠️' 2 "$(T "아직 안 풀었다 → $PKG" "Not extracted yet → $PKG")"; left 2 "$(T '풀기(이 스크립트를 --check 없이)' 'extract (run this script without --check)')"
else
  head_ '➡️' 2 "$(T "아직 안 풀었다 → $PKG" "Not extracted yet → $PKG")"
  if ! ask "$(T '풀까요?' 'Extract?')" 1; then head_ '⚠️' 2 "$(T '풀지 않았다 — 끝(다시 돌리면 이어 간다)' 'Not extracted — stopping (run again to continue)')"; left 2 "$(T '풀기' 'extract')"; finish 5; fi
  mkdir -p "$INTO_DIR" || stop 1 2 "$(T "자리를 못 만들었다: $INTO_DIR" "Could not create: $INTO_DIR")"
  tmp=$(mktemp -d "$INTO_DIR/.$TOP.partial-XXXXXXXX") || stop 1 2 "$(T "임시 자리를 못 만들었다: $INTO_DIR" "Could not create a temporary folder in $INTO_DIR")"
  if ! tar -xzf "$TGZ" -C "$tmp" || ! mv "$tmp/$TOP" "$PKG"; then rm -rf "$tmp"; stop 1 2 "$(T '풀기 실패 — 위 줄대로(자리 · 남은 공간)' 'Extract failed — see the lines above (place · free space)')"; fi
  rm -rf "$tmp"
  EXTRACTED=1
  head_ '✅' 2 "$(T "풀었다 $PKG" "Extracted $PKG")"
fi

# ─── 3 Node ──────────────────────────────────────────
NODE_HOME=${HUB_NAV_NODE_HOME:-$HOME/.local/opt}
NODE_DIST=${HUB_NAV_NODE_DIST:-https://nodejs.org/dist}
NODE_MAJOR=${NODE_WANT%%.*}
# 이 node 가 꾸러미에 맞나 — ⭐ 정본 = 꾸러미 start.cjs 의 machineProblem 을 그 node 로 그대로 부른다(Windows 는 node 없이 다시 짠 NodeFits)
NODE_WHY=''
node_fits() {
  NODE_WHY=''
  if [ -z "$1" ]; then NODE_WHY=$(T 'Node 가 없다' 'Node is not installed'); return 1; fi
  local v p
  v=$("$1" -v 2>/dev/null)
  if [ "$EXTRACTED" != 1 ]; then NODE_WHY="$v"; return 2; fi
  if ! p=$("$1" -e 'const p=require("path");const S=require(p.join(process.argv[1],"start.cjs"));const r=S.readStamp(process.argv[1]);process.stdout.write(r.problem||S.machineProblem(r.stamp)||"")' "$PKG" 2>/dev/null); then
    NODE_WHY=$(T "Node $v — 이 node 로 꾸러미 검사를 못 돌렸다(너무 옛 판)" "Node $v — could not run the package check with this node (too old)"); return 1
  fi
  if [ -n "$p" ]; then NODE_WHY=$p; return 1; fi
  return 0
}
NODE=$(find_cmd node || true)
# 이 스크립트가 까는 자리(같은 큰 판의 가장 새 것)에 맞는 node 가 있으면 PATH 의 node 보다 먼저 쓴다 — 거기 깐 적이 있으면 pm2 도 그 옆이고 허브도 그 node 로 떠 있다.
#   ~/.bashrc 의 PATH 줄(그 자리를 맨 앞에)은 대화형 셸에만 먹는다(Ubuntu 기본 .bashrc 머리 = 대화형이 아니면 return) → SSH 명령 · 에이전트로 다시 돌리면
#   그 자리가 PATH 에 없거나 다른 node 가 먼저다. 12-05 실기기 = PATH 에 node 없음 → 옛 판은 "Node 가 없다" · 또 받을지 물었다.
#   12-07 실기기 = PATH 에 apt Node 24(지원 목록 안) → 9e9e024 는 그것을 골라 pm2(깐 자리 옆)를 못 찾고 npm -g 를 권했다(apt 전역 자리 = root · 됐어도 허브 node 가 바뀐다).
NODE_NOTE=''; OWN_OK=1
OWN_DIR=$(for d in "$NODE_HOME"/node-v"$NODE_MAJOR".*-linux-"$ARCH"; do if [ -x "$d/bin/node" ]; then printf '%s\n' "$d"; fi; done | sort -V | tail -n 1)
if [ -n "$OWN_DIR" ] && [ "$OWN_DIR/bin/node" != "$NODE" ]; then node_fits "$OWN_DIR/bin/node"; OWN_OK=$?; fi
if [ $OWN_OK != 1 ]; then
  if [ -n "$NODE" ]; then NODE_NOTE=" · $(T "이 스크립트가 깐 자리 — PATH 의 $NODE($("$NODE" -v 2>/dev/null))보다 먼저" "where this script installs Node — ahead of $NODE ($("$NODE" -v 2>/dev/null)) on PATH")"
  else NODE_NOTE=" · $(T 'PATH 밖 — 이 스크립트가 깐 자리' 'not on PATH — where this script installs Node')"; fi
  NODE="$OWN_DIR/bin/node"; NODE_OK=$OWN_OK; path_front "$OWN_DIR/bin"
else
  node_fits "$NODE"; NODE_OK=$?
fi
if [ $NODE_OK = 0 ]; then head_ '✅' 3 "$("$NODE" -v)(ABI $("$NODE" -p process.versions.modules)) — $NODE$NODE_NOTE"
elif [ $NODE_OK = 2 ]; then head_ '➡️' 3 "$(T "$NODE_WHY — 맞는지는 풀고 본다" "$NODE_WHY — checked after extracting")$NODE_NOTE"
elif [ "$CHECK" = 1 ]; then head_ '⚠️' 3 "$NODE_WHY"; left 3 "$(T "Node $NODE_MAJOR.x(공식 판 $NODE_DIST/latest-v$NODE_MAJOR.x/ · 이 스크립트가 깔 수 있다)" "Node $NODE_MAJOR.x (official $NODE_DIST/latest-v$NODE_MAJOR.x/ · this script can install it)")"
else
  head_ '➡️' 3 "$NODE_WHY"
  if ! find_cmd xz > /dev/null; then apt_install 3 xz-utils; fi
  if ! has_libatomic; then
    say "   $(T 'Node 공식 Linux 판은 libatomic.so.1 이 있어야 뜬다 — 이 PC 엔 없다' 'The official Node Linux build needs libatomic.so.1 — this PC does not have it')"
    apt_install 3 libatomic1
  fi
  sums=$(fetch "$NODE_DIST/latest-v$NODE_MAJOR.x/SHASUMS256.txt") || stop 1 3 "$(T "Node 판 목록을 못 받았다($NODE_DIST/latest-v$NODE_MAJOR.x/SHASUMS256.txt) — 인터넷 · curl 을 본 뒤 다시" "Could not get the Node release list ($NODE_DIST/latest-v$NODE_MAJOR.x/SHASUMS256.txt) — check the network · curl, then run again")"
  nline=$(printf '%s\n' "$sums" | grep -E "  node-v$NODE_MAJOR\.[0-9]+\.[0-9]+-linux-$ARCH\.tar\.xz\$" | head -1)
  if [ -z "$nline" ]; then stop 4 3 "$(T "그 목록에 Node $NODE_MAJOR.x linux-$ARCH 판이 없다 — 손으로 Node $NODE_MAJOR.x 를 깔고 다시" "No Node $NODE_MAJOR.x linux-$ARCH in that list — install Node $NODE_MAJOR.x by hand, then run again")"; fi
  nsha=$(printf '%s' "$nline" | awk '{ print tolower($1) }'); nfile=$(printf '%s' "$nline" | awk '{ print $2 }')
  nver=${nfile#node-}; nver=${nver%-linux-*}
  ndir="$NODE_HOME/node-$nver-linux-$ARCH"
  if ! ask "$(T "Node $nver 을 공식 판으로 받아 $ndir 에 풀까요?(nodejs.org · sha256 대조 · 이 사용자 자리 · sudo 없음 · 꾸러미의 판 $NODE_WANT 과 같은 큰 판의 최신 판)" "Download Node $nver (official build) into $ndir? (nodejs.org · sha256 check · this user's folder · no sudo · latest of the package's major $NODE_WANT)")" 1; then
    stop 4 3 "$(T "Node 를 깔지 않았다 — Node $NODE_MAJOR.x 를 깐 뒤 이 스크립트를 다시" "Node not installed — install Node $NODE_MAJOR.x, then run this script again")"
  fi
  if [ ! -x "$ndir/bin/node" ]; then
    dl=$(mktemp -d) || stop 1 3 'mktemp'
    say "    $(T "받는다: $NODE_DIST/$nver/$nfile" "Downloading: $NODE_DIST/$nver/$nfile")"
    if ! fetch_to "$NODE_DIST/$nver/$nfile" "$dl/$nfile"; then rm -rf "$dl"; stop 1 3 "$(T "받기 실패: $NODE_DIST/$nver/$nfile" "Download failed: $NODE_DIST/$nver/$nfile")"; fi
    got=$(sha256_of "$dl/$nfile")
    if [ "$got" != "$nsha" ]; then rm -rf "$dl"; stop 1 3 "$(T "받은 Node 의 sha256 이 목록과 다르다(${got:0:12}… · 목록 ${nsha:0:12}…) — 풀지 않았다" "The downloaded Node's sha256 differs from the list (${got:0:12}… · list ${nsha:0:12}…) — not extracted")"; fi
    mkdir -p "$NODE_HOME" && tar -xJf "$dl/$nfile" -C "$NODE_HOME"
    rc=$?
    rm -rf "$dl"
    if [ $rc != 0 ] || [ ! -x "$ndir/bin/node" ]; then stop 1 3 "$(T "Node 를 못 풀었다($ndir)" "Could not extract Node ($ndir)")"; fi
    say "    $(T "sha256 같음 · 풀었다 $ndir" "sha256 matches · extracted $ndir")"
  fi
  path_front "$ndir/bin"
  NODE="$ndir/bin/node"
  if ! node_fits "$NODE"; then stop 4 3 "$(T "깐 Node 도 맞지 않다: $NODE_WHY" "The installed Node does not fit either: $NODE_WHY")"; fi
  head_ '✅' 3 "$(T "깔았다 $("$NODE" -v)(ABI $("$NODE" -p process.versions.modules)) — $NODE" "Installed $("$NODE" -v) (ABI $("$NODE" -p process.versions.modules)) — $NODE")"
  RC=${HUB_NAV_RC:-$HOME/.bashrc}
  rcline="export PATH=\"$ndir/bin:\$PATH\"  # MCP Agent Hub — install-hub.sh"
  if [ -f "$RC" ] && grep -qF "$ndir/bin" "$RC"; then say "    $(T "PATH 는 이미 $RC 에 있다" "PATH is already in $RC")"
  elif ask "$(T "새 셸에서도 이 Node · pm2 가 잡히게 $RC 끝에 PATH 한 줄을 더할까요?($rcline)" "Add one PATH line to the end of $RC so new shells find this Node · pm2? ($rcline)")" 1; then
    printf '\n%s\n' "$rcline" >> "$RC" && say "    $(T "더했다 — $RC" "Added — $RC")"
  else todo 3 "$(T "새 셸에서 이 Node 를 쓰려면: $rcline" "To use this Node in new shells: $rcline")"
  fi
fi
if [ "$CHECK" = 1 ] && { [ "$EXTRACTED" != 1 ] || [ $NODE_OK != 0 ]; }; then
  for n in 4 5 6 7 8 9 10 11 12 13 14; do head_ '➡️' $n "$(T '못 본다(풀기 · Node 가 먼저)' 'cannot check (extract · Node first)')"; done
  finish 5
fi
path_front "$(dirname "$NODE")"   # 이 node 의 npm · 그 옆 전역 bin(pm2)이 먼저
pm2_up() { if [ -n "$PM2" ]; then timeout 60 "$PM2" ping > /dev/null 2>&1 || true; fi; }   # 데몬을 먼저(첫 명령의 데몬 띄움 줄이 목록 앞에 섞이지 않게)

# ─── 4 openssl ───────────────────────────────────────
PM2=$(find_cmd pm2 || true)
pm2_up
state 4
if [ "$(jget "$STATE" have.length)" = 3 ]; then head_ '✅' 4 "$(T "인증서가 이미 있다($(jget "$STATE" tls)) — openssl 은 필요 없다" "Certificates already exist ($(jget "$STATE" tls)) — openssl not needed")"
else
  run_cap "$NODE" "$PKG/tools/make-hub-tls.cjs" --check-openssl; rc=$?
  if [ $rc = 0 ]; then head_ '✅' 4 "$(last_line "$OUT")"
  elif [ $rc != 2 ]; then stop 1 4 "$(T "openssl 확인 실패(tools/make-hub-tls.cjs 종료 $rc): $(last_line "$OUT")" "openssl check failed (tools/make-hub-tls.cjs exit $rc): $(last_line "$OUT")")"
  elif [ "$CHECK" = 1 ]; then head_ '⚠️' 4 "$(T 'openssl 이 없다 — 허브 인증서(HTTPS)를 만들려면 있어야 한다' 'openssl is missing — needed to make the hub certificates (HTTPS)')"; left 4 'apt-get install openssl'
  else
    head_ '➡️' 4 "$(T 'openssl 이 없다 — 허브 인증서(HTTPS)를 만들려면 있어야 한다' 'openssl is missing — needed to make the hub certificates (HTTPS)')"
    apt_install 4 openssl
    run_cap "$NODE" "$PKG/tools/make-hub-tls.cjs" --check-openssl || stop 4 4 "$(T 'apt 뒤에도 openssl 을 못 찾았다' 'openssl still not found after apt')"
    head_ '✅' 4 "$(T "깔았다 — $(last_line "$OUT")" "Installed — $(last_line "$OUT")")"
  fi
fi

# ─── 5 pm2 ───────────────────────────────────────────
if [ -n "$PM2" ]; then head_ '✅' 5 "pm2 $("$PM2" -v 2>/dev/null | tail -1) — $PM2"
elif [ "$CHECK" = 1 ]; then head_ '⚠️' 5 "$(T 'pm2 가 없다' 'pm2 is not installed')"; left 5 'npm install -g pm2'
else
  head_ '➡️' 5 "$(T 'pm2 가 없다 — 허브 · 대시보드를 띄우고 지킨다(D11)' 'pm2 is not installed — it starts and keeps the hub · dashboard (D11)')"
  NPM=$(find_cmd npm || true)
  if [ -z "$NPM" ]; then stop 4 5 "$(T 'npm 이 없다(Node 와 함께 온다) — Node 를 다시 깐 뒤 다시' 'npm is missing (it comes with Node) — reinstall Node, then run again')"; fi
  if ! ask "$(T 'npm 으로 pm2 를 깔까요?(npm install -g pm2)' 'Install pm2 with npm? (npm install -g pm2)')" 1; then stop 4 5 "$(T 'pm2 를 깔지 않았다 — npm install -g pm2 뒤 다시' 'pm2 not installed — npm install -g pm2, then run again')"; fi
  run_show "$NPM" install -g pm2; rc=$?
  PM2=$(find_cmd pm2 || true)
  if [ -z "$PM2" ]; then
    stop 4 5 "$(T "npm(종료 $rc) 뒤에도 pm2 가 없다 — 시스템 Node(apt)면 전역 자리가 root 것이다: sudo npm install -g pm2 · 또는 이 스크립트가 공식 판 Node 를 깔게(3 · 지금 Node 를 PATH 에서 빼고 다시)" "pm2 still missing after npm (exit $rc) — with a system Node (apt) the global folder belongs to root: sudo npm install -g pm2 · or let this script install the official Node (step 3 · take the current Node off PATH and run again)")"
  fi
  head_ '✅' 5 "$(T "깔았다 pm2 $("$PM2" -v 2>/dev/null | tail -1) — $PM2" "Installed pm2 $("$PM2" -v 2>/dev/null | tail -1) — $PM2")"
  pm2_up
fi
if [ "$CHECK" = 1 ] && [ -z "$PM2" ]; then for n in 6 7 8 9 10 11 12 13 14; do head_ '➡️' $n "$(T '못 본다(pm2 가 먼저)' 'cannot check (pm2 first)')"; done; finish 5; fi

# ─── 6 이미 깔렸나 ───────────────────────────────────
state 6
e=$(jget "$STATE" pm2.error)
if [ -n "$e" ]; then stop 3 6 "$(T "pm2 목록을 못 읽었다 — 덮지 않는다: $e" "Could not read the pm2 list — not overwriting: $e")"; fi
HUB_AT=$(jget "$STATE" pm2.hub); UI_AT=$(jget "$STATE" pm2.ui)
OLD_DIR=''; OLD_VERSION=''; OLD_COMMIT=''; OLD_HOST=''; RELAUNCH=0
for k in hub ui; do
  if [ "$k" = hub ]; then at=${HUB_AT%%:*}; app=mcp-hub; else at=${UI_AT%%:*}; app=hub-ui; fi
  [ "$at" = other ] || continue
  odir=$(jget "$STATE" "owners.$k.dir")
  if [ "$(jget "$STATE" "owners.$k.sameName")" != true ]; then
    if [ "$(jget "$STATE" "owners.$k.pkgLike")" = true ] && [ "$(jget "$STATE" "owners.$k.pkg")" != true ]; then
      # 옛 꾸러미 폴더가 지워졌거나 도장이 없다(12-01 ④ 실기기와 같은 판정) — 사람이 옛 앱을 내린 뒤 새 설치 · 지난 설정은 pm2 가 쥔 값으로 다시 돌릴 줄
      ra=()
      h=$(jget "$STATE" "pm2.env.$k.HUB_HOST")
      if [ "$h" = 0.0.0.0 ]; then ra+=(--lan); elif [ "$h" = 127.0.0.1 ]; then ra+=(--local); fi
      for pair in PORT_MCP:--port-mcp PORT_API:--port-api PORT_UI:--port-ui HUB_DATA_DIR:--data HUB_KEYS_DIR:--keys LOG_DIR:--logs; do
        v=$(jget "$STATE" "pm2.env.$k.${pair%%:*}"); if [ -n "$v" ]; then ra+=("${pair#*:}" "$v"); fi
      done
      again="bash install-hub.sh$( [ ${#ra[@]} -gt 0 ] && printf ' %s' "$(arg_line "${ra[@]}")")"
      todo 6 "$(T '사람이: pm2 delete hub-ui · pm2 delete mcp-hub(옛 허브가 멈춘다 · 세션이 끊긴다)' 'By a human: pm2 delete hub-ui · pm2 delete mcp-hub (the old hub stops · sessions drop)')"
      if [ ${#ra[@]} -gt 0 ]; then todo 6 "$(T "그다음 새 설치(pm2 가 쥔 지난 설정 그대로): $again" "Then a new install (the last settings pm2 holds): $again")"
      else todo 6 "$(T "그다음 새 설치(지난 설정을 pm2 에서 못 읽었다 — 7 에서 지난번과 같게): $again" "Then a new install (could not read the last settings from pm2 — answer 7 as last time): $again")"; fi
      if [ "$(jget "$STATE" "owners.$k.gone")" = true ]; then why=$(T '그 폴더가 없다' 'that folder is gone'); else why=$(T '그 폴더에 꾸러미 도장(stamp.json)이 없다' 'that folder has no package stamp (stamp.json)'); fi
      stop 3 6 "$(T "pm2 의 $app 은 옛 꾸러미 폴더($odir)의 것인데 $why — 지워졌거나 깨졌다. 판 올리기는 옛 폴더(도장 · .env)가 있어야 한다 · 덮지 않는다. 자료(DB · 인증서 · 키)는 꾸러미 밖이라 남는다 — 옛 앱을 내리고 새 설치로(아래 ➡️)" "pm2's $app belongs to the old package folder ($odir) but $why — deleted or broken. An upgrade needs the old folder (stamp · .env) · not overwriting. Data (DB · certificates · keys) lives outside the package and stays — take the old apps down and install anew (➡️ below)")"
    fi
    stop 3 6 "$(T "pm2 의 $app 은 다른 폴더의 것이다(${odir:-?}) — 이 꾸러미와 같은 이름의 꾸러미 폴더가 아니다(실행 폴더 · 다른 허브) · 덮지 않는다. 그 허브를 내릴지는 사람이 정한다(pm2 delete $app)" "pm2's $app belongs to another folder (${odir:-?}) — not a package folder of this name (a run folder · another hub) · not overwriting. Whether to remove that hub is a human decision (pm2 delete $app)")"
  fi
  if [ -n "$OLD_DIR" ] && [ "$OLD_DIR" != "$odir" ]; then stop 3 6 "$(T "pm2 의 mcp-hub · hub-ui 가 서로 다른 옛 폴더의 것이다($OLD_DIR · $odir) — 덮지 않는다" "pm2's mcp-hub · hub-ui come from two different old folders ($OLD_DIR · $odir) — not overwriting")"; fi
  OLD_DIR=$odir; OLD_VERSION=$(jget "$STATE" "owners.$k.version"); OLD_COMMIT=$(jget "$STATE" "owners.$k.commit"); OLD_HOST=$(jget "$STATE" "owners.$k.env.HUB_HOST")
done
if [ -n "$UPGRADE_FROM" ] && [ -n "$OLD_DIR" ] && [ "$(abspath "$UPGRADE_FROM")" != "$(abspath "$OLD_DIR")" ]; then
  stop 3 6 "$(T "--upgrade-from $UPGRADE_FROM 인데 pm2 의 허브는 $OLD_DIR 것이다 — 덮지 않는다" "--upgrade-from $UPGRADE_FROM but pm2's hub belongs to $OLD_DIR — not overwriting")"
fi
# pm2 에 허브가 없다 · 이 폴더에 설정이 없다 · --upgrade-from 없음 — 저장된 pm2 목록(dump)이 옛 꾸러미(같은 이름 · 도장 있음)를 띄우던 PC 면 판 올리기로
#   (12-08 리뷰 I4: 부팅 띄우기 없이 다시 켠 PC 는 목록이 비어 새 설치로 갔다 — 옛 .env(LAN · 포트)를 안 잇고 · 다른 자리를 썼던 설치면 빈 DB · 새 CA)
FROM_DUMP=0
if [ -z "$OLD_DIR" ] && [ "${HUB_AT%%:*}" != here ] && [ "${UI_AT%%:*}" != here ] && [ -z "$UPGRADE_FROM" ] && [ "$(jget "$STATE" envFile)" != true ] &&
  [ "$(jget "$STATE" saved.pkg)" = true ] && [ "$(jget "$STATE" saved.sameName)" = true ] && [ "$(jget "$STATE" saved.same)" != true ]; then
  FROM_DUMP=1
  OLD_DIR=$(jget "$STATE" saved.dir); OLD_VERSION=$(jget "$STATE" saved.version); OLD_COMMIT=$(jget "$STATE" saved.commit); OLD_HOST=$(jget "$STATE" saved.env.HUB_HOST)
fi
APPS_LINE="mcp-hub $HUB_AT · hub-ui $UI_AT"
if [ -n "$OLD_DIR" ]; then
  MODE=upgrade
  if [ "$FROM_DUMP" = 1 ]; then why=$(T "pm2 에 앱이 없다 · 저장된 pm2 목록(dump)의 허브는 옛 꾸러미 $OLD_DIR($OLD_VERSION · ${OLD_COMMIT:0:7})의 것이다" "No apps in pm2 · the saved pm2 list (dump) has the hub of the old package $OLD_DIR ($OLD_VERSION · ${OLD_COMMIT:0:7})")
  else why=$(T "pm2 의 허브는 옛 꾸러미 $OLD_DIR($OLD_VERSION · ${OLD_COMMIT:0:7})의 것이다" "pm2's hub belongs to the old package $OLD_DIR ($OLD_VERSION · ${OLD_COMMIT:0:7})"); fi
  if [ "$CHECK" = 1 ]; then head_ '⚠️' 6 "$why"; left 6 "$(T "판 올리기(이 스크립트를 --check 없이 — --upgrade-from $OLD_DIR)" "upgrade (run this script without --check — --upgrade-from $OLD_DIR)")"
  else
    head_ '➡️' 6 "$why"
    if ! ask "$(T '판 올리기로 갈까요?(--upgrade-from · 설정은 옛 .env 그대로 · 옛 앱 내림 → DB 백업 → 빠진 SQL → 이 폴더로 띄움 · 옛 폴더 · 백업은 남긴다)' 'Upgrade? (--upgrade-from · settings = the old .env · old apps down → DB backup → missing SQL → start from this folder · the old folder · backup are kept)')" 1; then
      head_ '⚠️' 6 "$(T '판 올리기를 안 했다 — 아무것도 바꾸지 않았다' 'Did not upgrade — nothing changed')"
      if [ "$FROM_DUMP" = 1 ]; then left 6 "$(T '판 올리기(새 설치로 가려면 저장된 pm2 목록을 비운 뒤 다시 — pm2 save --force)' 'upgrade (for a new install, clear the saved pm2 list and run again — pm2 save --force)')"
      else left 6 "$(T '판 올리기' 'upgrade')"; fi
      finish 5
    fi
  fi
elif [ "${HUB_AT%%:*}" = here ] || [ "${UI_AT%%:*}" = here ]; then
  MODE=rerun
  if [ "$HUB_AT" = here:online ] && [ "$UI_AT" = here:online ]; then
    head_ '✅' 6 "$(T "이 폴더의 허브가 떠 있다($APPS_LINE)" "This folder's hub is running ($APPS_LINE)")"
    if [ "$CHECK" = 0 ] && ask "$(T '다시 띄울까요?(--relaunch · pm2 delete + start — 세션이 한 번 끊긴다)' 'Relaunch? (--relaunch · pm2 delete + start — sessions drop once)')" 0; then RELAUNCH=1; fi
  else
    head_ '➡️' 6 "$(T "이 폴더의 앱이 온전히 떠 있지 않다($APPS_LINE) — 설치기가 다시 띄운다" "This folder's apps are not fully running ($APPS_LINE) — the installer starts them again")"
    if [ "$CHECK" = 1 ]; then left 6 "$(T '다시 띄우기(이 스크립트를 --check 없이)' 'start again (run this script without --check)')"; fi
  fi
elif [ -n "$UPGRADE_FROM" ]; then
  MODE=upgrade
  OLD_DIR=$(abspath "$UPGRADE_FROM")
  head_ '➡️' 6 "$(T "pm2 에 앱이 없다 · --upgrade-from $OLD_DIR — 판 올리기(설치기가 그 폴더를 본다)" "No apps in pm2 · --upgrade-from $OLD_DIR — upgrade (the installer checks that folder)")"
elif [ "$(jget "$STATE" envFile)" = true ]; then
  MODE=rerun
  head_ '➡️' 6 "$(T 'pm2 에 앱이 없다 · 이 폴더에 설정(.env)이 있다 — 다시 설치(지난 설정 그대로)' 'No apps in pm2 · this folder has settings (.env) — install again (same settings)')"
  if [ "$CHECK" = 1 ]; then left 6 "$(T '띄우기(이 스크립트를 --check 없이)' 'start (run this script without --check)')"; fi
else
  MODE=new
  if [ "$CHECK" = 1 ]; then m='⚠️'; else m='➡️'; fi
  head_ "$m" 6 "$(T '새 설치 — pm2 에 허브가 없다 · 이 폴더에 설정이 없다' 'New install — no hub in pm2 · no settings in this folder')"
  if [ "$CHECK" = 1 ]; then left 6 "$(T '설치(이 스크립트를 --check 없이)' 'install (run this script without --check)')"; fi
fi

# ─── 7 설치 꼴 ───────────────────────────────────────
IA=("$PKG/install.cjs" --yes)
if [ "$MODE" = new ]; then
  dd=$(jget "$STATE" defaults.data)
  if [ "$CHECK" = 1 ]; then head_ '➡️' 7 "$(T "새 설치 때 묻는다(이 PC 만 / LAN) · 자리 기본 = $(dirname "$dd")/{data,keys,logs}" "Asked on a new install (this PC only / LAN) · places default = $(dirname "$dd")/{data,keys,logs}")"
  else
    if [ "$LAN" = 1 ]; then IS_LAN=1; elif [ "$LOCAL" = 1 ]; then IS_LAN=0
    elif ask "$(T '다른 PC 도 이 허브에 붙나요?(y = LAN · 0.0.0.0 · 로그인 켜짐 · 첫 계정 / N = 이 PC 만 · 127.0.0.1 · 로그인 꺼짐)' 'Will other PCs connect to this hub? (y = LAN · 0.0.0.0 · sign-in on · first account / N = this PC only · 127.0.0.1 · sign-in off)')" 0; then IS_LAN=1; else IS_LAN=0; fi
    pd=${DATA:+$(abspath "$DATA")}; pk=${KEYS:+$(abspath "$KEYS")}; pl=${LOGS:+$(abspath "$LOGS")}
    pd=${pd:-$dd}; pk=${pk:-$(jget "$STATE" defaults.keys)}; pl=${pl:-$(jget "$STATE" defaults.logs)}
    if [ "$IS_LAN" = 1 ]; then kind=$(T 'LAN(0.0.0.0)' 'LAN (0.0.0.0)'); else kind=$(T '이 PC 만(127.0.0.1)' 'this PC only (127.0.0.1)'); fi
    if [ -z "$DATA$KEYS$LOGS" ]; then note=$(T '(기본 — 바꾸려면 --data · --keys · --logs)' ' (default — change with --data · --keys · --logs)'); else note=''; fi
    head_ '✅' 7 "$kind · $(T "자료 $pd · 키 $pk · 로그 $pl$note" "data $pd · keys $pk · logs $pl$note")"
    if [ "$IS_LAN" = 1 ]; then IA+=(--lan); else IA+=(--local); fi
  fi
else
  prev=$(jget "$STATE" env.HUB_HOST); prev=${prev:-$OLD_HOST}; prev=${prev:-127.0.0.1}
  if [ "$LAN" = 1 ]; then IS_LAN=1; elif [ "$LOCAL" = 1 ]; then IS_LAN=0; else case "$prev" in 127.0.0.1|localhost|::1) IS_LAN=0 ;; *) IS_LAN=1 ;; esac; fi
  if [ "$MODE" = upgrade ]; then what=$(T '옛 .env' 'the old .env'); else what=$(T '지난 .env' 'the last .env'); fi
  head_ '✅' 7 "$(T "건너뜀 — $what 그대로(받는 주소 $prev)" "Skipped — $what as is (listen $prev)")"
  if [ "$LAN" = 1 ]; then IA+=(--lan); elif [ "$LOCAL" = 1 ]; then IA+=(--local); fi
fi
[ -n "$DATA" ] && IA+=(--data "$(abspath "$DATA")")
[ -n "$KEYS" ] && IA+=(--keys "$(abspath "$KEYS")")
[ -n "$LOGS" ] && IA+=(--logs "$(abspath "$LOGS")")
[ -n "$PORT_MCP" ] && IA+=(--port-mcp "$PORT_MCP")
[ -n "$PORT_API" ] && IA+=(--port-api "$PORT_API")
[ -n "$PORT_UI" ] && IA+=(--port-ui "$PORT_UI")
[ "$RELAUNCH" = 1 ] && IA+=(--relaunch)
[ "$MODE" = upgrade ] && IA+=(--upgrade-from "$OLD_DIR")

# ─── 8 설치 ──────────────────────────────────────────
if [ "$CHECK" = 1 ]; then head_ '➡️' 8 "$(T "점검만 — 돌리면: node $(arg_line "${IA[@]}")" "Check only — would run: node $(arg_line "${IA[@]}")")"
else
  head_ '➡️' 8 "node $(arg_line "${IA[@]}")"
  (cd "$PKG" && run_show "$NODE" "${IA[@]}"); rc=$?
  if [ $rc != 0 ]; then
    case $rc in
      1) m=$(T '설치기의 한 단계가 실패했다 — 위 ✗ 줄의 까닭을 고친 뒤 이 스크립트를 다시(설치기도 된 단계는 그대로 둔다)' 'An installer step failed — fix the cause in the ✗ line above, then run this script again (the installer keeps done steps)') ;;
      2) m=$(T '꾸러미가 온전하지 않거나 인자가 틀렸다 — 꾸러미 폴더를 지우고 이 스크립트를 다시(풀기부터)' 'The package is incomplete or an argument is wrong — delete the package folder and run this script again (from extracting)') ;;
      3) m=$(T '설치기가 거절했다(다른 허브 · 자리 · 포트 · 판 올리기 조건) — 위 ✗ 줄대로 · 덮은 것은 없다' 'The installer refused (another hub · places · ports · upgrade conditions) — see the ✗ line above · nothing was overwritten') ;;
      4) m=$(T '앞 조건이 없다(Node · openssl · pm2) — 위 ✗ 줄대로 깐 뒤 다시' 'A prerequisite is missing (Node · openssl · pm2) — install it as the ✗ line says, then run again') ;;
      *) m=$(T "설치기 종료 $rc" "installer exit $rc") ;;
    esac
    if [ $rc -ge 1 ] && [ $rc -le 4 ]; then c=$rc; else c=1; fi
    stop "$c" 8 "$(T "설치기 종료 $rc — $m" "installer exit $rc — $m")"
  fi
  head_ '✅' 8 "$(T '설치기 끝(종료 0)' 'Installer finished (exit 0)')"
  state 8
fi
API=$(jget "$STATE" env.PORT_API); API=${API:-4001}
MCP=$(jget "$STATE" env.PORT_MCP); MCP=${MCP:-4000}
UI=$(jget "$STATE" env.PORT_UI); UI=${UI:-5173}
h=$(jget "$STATE" env.HUB_HOST)
if [ -n "$h" ]; then case "$h" in 127.0.0.1|localhost|::1) IS_LAN=0 ;; *) IS_LAN=1 ;; esac; fi
INSTALLED=0; if [ "$(jget "$STATE" envFile)" = true ]; then INSTALLED=1; fi
KEYS_DIR=$(jget "$STATE" keys); TLS_DIR=$(jget "$STATE" tls)

# ─── 9 부팅 띄우기 ───────────────────────────────────
# 상태 = 설치기 bootUnit(systemd 단위 pm2-<사용자>.service · 끝 안내와 같은 함수) — 단위 이름 · "-" 없음 · "?" 모름(systemd 없음)
boot_now() { "$NODE" -e 'const I=require(require("path").join(process.argv[1],"install.cjs"));const u=I.bootUnit();process.stdout.write(u===null?"?":u===""?"-":u)' "$PKG" 2>/dev/null || printf '?'; }
B=$(boot_now)
STARTUP=(env "PATH=$PATH" "$PM2" startup systemd -u "$ME" --hp "$HOME")
startup_line=$(root_line "${STARTUP[@]}")
if [ "$B" != - ] && [ "$B" != '?' ]; then head_ '✅' 9 "$(T "있다(systemd 단위 $B — 부팅 때 pm2 resurrect)" "Present (systemd unit $B — pm2 resurrect at boot)")"
elif [ "$B" = '?' ]; then
  head_ '⚠️' 9 "$(T 'systemd 를 못 읽었다(systemctl 없음 · systemd 아님 — WSL 이면 /etc/wsl.conf 의 systemd=true) — 부팅 띄우기를 확인 · 설정하지 못한다' 'Could not read systemd (no systemctl · not systemd — on WSL set systemd=true in /etc/wsl.conf) — cannot check · set up starting at boot')"
  left 9 "$(T "부팅 띄우기 — systemd 가 되면: $startup_line → pm2 save" "start at boot — once systemd works: $startup_line → pm2 save")"
elif [ "$CHECK" = 1 ]; then head_ '⚠️' 9 "$(T '없다 — PC 를 다시 켜면 허브가 없다' 'Missing — after a restart the hub is gone')"; left 9 "$(T '부팅 띄우기(이 스크립트를 --check 없이)' 'start at boot (run this script without --check)')"
else
  head_ '➡️' 9 "$(T 'pm2 는 부팅 때 스스로 뜨지 않는다 — PC 를 다시 켜면 허브가 없다' 'pm2 does not start by itself at boot — after a restart the hub is gone')"
  if ask "$(T "PC 를 다시 켜도 뜨게 할까요?(pm2 startup systemd — 단위 pm2-$ME · 관리자 권한 한 번: $startup_line)" "Start at boot after a restart? (pm2 startup systemd — unit pm2-$ME · admin rights once: $startup_line)")" 1; then
    as_root "${STARTUP[@]}"; rc=$?
    if [ $rc = 125 ] || [ $rc = 126 ]; then head_ '⚠️' 9 "$(T 'sudo 를 쓸 수 없다(비밀번호를 물을 화면이 없다 · --yes)' 'Cannot use sudo (no screen to ask the password · --yes)')"; left 9 "$(T "사람이: $startup_line → pm2 save" "By a human: $startup_line → pm2 save")"
    else
      run_cap "$PM2" save
      B=$(boot_now)
      if [ "$B" != - ] && [ "$B" != '?' ]; then head_ '✅' 9 "$(T "넣었다 — systemd 단위 $B · pm2 save" "Added — systemd unit $B · pm2 save")"
      else head_ '⚠️' 9 "$(T "pm2 startup(종료 $rc) 뒤에도 단위가 켜지지 않았다" "The unit is still not enabled after pm2 startup (exit $rc)")"; left 9 "$(T "부팅 띄우기 — $startup_line → pm2 save" "start at boot — $startup_line → pm2 save")"; fi
    fi
  else head_ '⚠️' 9 "$(T '넣지 않았다 — 다시 켠 뒤엔 손으로 pm2 resurrect' 'Not added — after a restart run pm2 resurrect by hand')"; left 9 "$(T "부팅 띄우기 — $startup_line → pm2 save" "start at boot — $startup_line → pm2 save")"; fi
fi

# ─── 10 방화벽 ───────────────────────────────────────
if [ "$IS_LAN" != 1 ]; then head_ '✅' 10 "$(T '건너뜀 — 이 PC 만(127.0.0.1)' 'Skipped — this PC only (127.0.0.1)')"
else head_ '➡️' 10 "$(T "방화벽(ufw)을 켰으면 포트를 연다: sudo ufw allow $MCP,$API,$UI/tcp(LAN 대역만 = sudo ufw allow from <대역> to any port $MCP,$API,$UI proto tcp)" "If the firewall (ufw) is on, open the ports: sudo ufw allow $MCP,$API,$UI/tcp (LAN range only = sudo ufw allow from <range> to any port $MCP,$API,$UI proto tcp)")"
fi

# ─── 11 이 PC 의 Claude Code ─────────────────────────
SETUP_TMP=$(mktemp "${TMPDIR:-/tmp}/mcphub-setup-hub-tls-XXXXXXXX") || SETUP_TMP=''
SETUP_CHECK=-1
# 설정 스크립트를 부를 때의 env — 이 허브를 가리키게(셸에 다른 허브의 HUB · 지문이 있어도) · 시험용 env(HUB_SETUP_HOME …)는 그대로
setup() { env -u HUB -u HUB_EXPECT_FP HUB_MCP_PORT="$MCP" HUB_SCRIPT_LANG="$L" bash "$SETUP_TMP" "$@"; }
if [ "$INSTALLED" != 1 ]; then head_ '➡️' 11 "$(T '못 본다(설치 전)' 'cannot check (not installed yet)')"
else
  url="http://127.0.0.1:$API/scripts/setup-hub-tls.sh"
  if [ -z "$SETUP_TMP" ] || ! fetch "$url" > "$SETUP_TMP" 2>/dev/null || [ ! -s "$SETUP_TMP" ]; then
    head_ '⚠️' 11 "$(T "허브에서 설정 스크립트를 못 받았다($url) — 허브가 떠 있나(pm2 logs mcp-hub)" "Could not get the setup script from the hub ($url) — is the hub up? (pm2 logs mcp-hub)")"; left 11 "$(T '이 PC 의 Claude Code 를 허브에 붙이기(허브가 뜬 뒤 이 스크립트를 다시)' "attach this PC's Claude Code (run this script again once the hub is up)")"
  else
    run_cap setup --check; SETUP_CHECK=$?
    if [ $SETUP_CHECK = 0 ]; then head_ '✅' 11 "$(T '이미 이 허브에 붙어 있다(설정 스크립트 --check 0)' 'Already attached to this hub (setup script --check 0)')"
    else
      if [ "$CHECK" = 1 ]; then m='⚠️'; else m='➡️'; fi
      head_ "$m" 11 "$(T "아직 이 허브에 다 붙지 않았다(설정 스크립트 --check $SETUP_CHECK):" "Not fully attached to this hub yet (setup script --check $SETUP_CHECK):")"
      printf '%s\n' "$OUT" | grep -E '⚠️|🔴|ℹ️' | head -6 | while IFS= read -r x; do say "     $x"; done
      if [ "$CHECK" = 1 ]; then left 11 "$(T '이 PC 의 Claude Code 를 허브에 붙이기' "attach this PC's Claude Code")"
      elif ask "$(T '이 PC 의 Claude Code 를 이 허브에 붙일까요?(허브가 내준 setup-hub-tls.sh --trust-browser — ~/.claude 설정 · 브라우저 신뢰는 NSS certutil 이 있을 때)' "Attach this PC's Claude Code to this hub? (the hub's setup-hub-tls.sh --trust-browser — ~/.claude settings · browser trust when NSS certutil exists)")" 1; then
        run_show setup --trust-browser; rc=$?
        CC=1
        if [ $rc = 0 ]; then head_ '✅' 11 "$(T '붙였다(설정 스크립트 0)' 'Attached (setup script 0)')"
        else head_ '⚠️' 11 "$(T "설정 스크립트 종료 $rc — 위 ⚠️ · 🔴 줄대로" "Setup script exit $rc — see the ⚠️ · 🔴 lines above")"; left 11 "$(T "설정 스크립트 종료 $rc(위 줄대로 · 이 스크립트를 다시)" "setup script exit $rc (as the lines say · run this script again)")"; fi
      else head_ '⚠️' 11 "$(T '붙이지 않았다' 'Not attached')"; left 11 "$(T "이 PC 의 Claude Code 를 붙이기 — curl -fsS $url -o setup-hub-tls.sh && bash setup-hub-tls.sh --trust-browser" "attach this PC's Claude Code — curl -fsS $url -o setup-hub-tls.sh && bash setup-hub-tls.sh --trust-browser")"; fi
    fi
  fi
fi

# ─── 12 첫 계정(LAN) ─────────────────────────────────
CODE_FILE="$KEYS_DIR/setup-code.txt"
DEV_FILE="$KEYS_DIR/device-code.txt"
SETUP_URL="https://127.0.0.1:$API/setup"
# 터널의 그 PC 쪽 포트 = 허브 포트와 다른 번호(그 PC 에도 허브가 떠 있으면 같은 번호는 겹친다 · 12-05 실기기) — install.cjs finishNotes 와 같은 셈
case "$API" in ''|*[!0-9]*) LP=$API ;; *) LP=$(( API < 55536 ? API + 10000 : API - 10000 )) ;; esac
TUNNEL=$(T "화면이 없는 PC 면: 다른 PC 에서 ssh -L $LP:127.0.0.1:$API $ME@<이 PC 주소> → 그 PC 브라우저 https://localhost:$LP/setup(인증서 경고 = 이 허브 CA · $LP = 그 PC 의 빈 포트 아무거나 — 그 PC 에도 허브가 있으면 같은 번호는 겹친다)" "No screen on this PC: from another PC ssh -L $LP:127.0.0.1:$API $ME@<this PC address> → in that PC's browser https://localhost:$LP/setup (certificate warning = this hub's CA · $LP = any free port on that PC — the same number clashes if that PC runs a hub too)")
if [ "$INSTALLED" != 1 ]; then head_ '➡️' 12 "$(T '못 본다(설치 전)' 'cannot check (not installed yet)')"
elif [ "$IS_LAN" != 1 ]; then head_ '✅' 12 "$(T '건너뜀 — 이 PC 만(127.0.0.1)이라 로그인이 꺼져 있다(계정이 필요 없다)' 'Skipped — this PC only (127.0.0.1), sign-in is off (no account needed)')"
elif [ ! -f "$CODE_FILE" ]; then head_ '✅' 12 "$(T '계정이 있다(등록이 닫혔다 — 키 폴더에 setup-code.txt 없음)' 'An account exists (registration closed — no setup-code.txt in the key folder)')"
elif [ "$SHOW_CODES" != 1 ]; then
  head_ '⚠️' 12 "$(T "계정이 아직 없다 — 사람이 이 PC 에서: 브라우저 $SETUP_URL · 일회용 코드 = $CODE_FILE(이 화면엔 안 보인다)" "No account yet — a person on this PC: browser $SETUP_URL · one-time code = $CODE_FILE (not shown here)")"
  say "     $TUNNEL"
  left 12 "$(T "첫 계정 — 이 PC 브라우저 $SETUP_URL · 코드 = $CODE_FILE" "first account — this PC's browser $SETUP_URL · code = $CODE_FILE")"
else
  head_ '➡️' 12 "$(T "계정이 아직 없다 — 브라우저로 $SETUP_URL: ① 아래 코드 ② ID · 비밀번호 ③ 인증 앱으로 QR · 6자리" "No account yet — in the browser $SETUP_URL: ① the code below ② ID · password ③ QR with an authenticator app · 6 digits")"
  code_now=$(cat "$CODE_FILE" 2>/dev/null || true)   # 브라우저를 열기 전에 읽는다(등록이 끝나면 허브가 파일을 지운다)
  if ! open_url "$SETUP_URL"; then say "     $TUNNEL"; fi
  if [ -n "$code_now" ]; then show_secret "$(T '첫 계정 일회용 코드(한 번 쓰면 끝)' 'First-account one-time code (single use)')" "$code_now"
  else say "     $(T "코드 파일을 못 읽었다 — $CODE_FILE" "Could not read the code file — $CODE_FILE")"; fi
  wait_enter "$(T '인증 앱에 QR 을 찍고 등록이 끝나면 Enter' 'Scan the QR with the authenticator app; press Enter when registration is done')" || true
  if [ ! -f "$CODE_FILE" ]; then ACCOUNT=1; head_ '✅' 12 "$(T '계정을 만들었다(등록이 닫혔다)' 'Account created (registration closed)')"
  else head_ '⚠️' 12 "$(T '아직 등록이 끝나지 않았다(setup-code.txt 가 남았다) — 끝낸 뒤 이 스크립트를 다시' 'Registration not finished yet (setup-code.txt still there) — finish it, then run this script again')"; left 12 "$(T "첫 계정 — $SETUP_URL" "first account — $SETUP_URL")"; fi
fi

# ─── 13 첫 MCP 로그인 ────────────────────────────────
if [ "$INSTALLED" != 1 ]; then head_ '➡️' 13 "$(T '못 본다(설치 전)' 'cannot check (not installed yet)')"
elif [ "$CC" != 1 ] && [ "$ACCOUNT" != 1 ]; then head_ '✅' 13 "$(T '건너뜀 — 이번에 바꾼 것이 없다(로그인이 필요하면 Claude Code 의 /mcp)' 'Skipped — nothing changed this run (if sign-in is needed: /mcp in Claude Code)')"
elif [ "$IS_LAN" != 1 ]; then head_ '➡️' 13 "$(T 'Claude Code 를 다시 시작하면 허브 툴이 보인다(로그인 없음)' 'Restart Claude Code and the hub tools appear (no sign-in)')"; todo 13 "$(T 'Claude Code 다시 시작' 'restart Claude Code')"
elif [ -f "$CODE_FILE" ]; then head_ '⚠️' 13 "$(T '계정부터(12) — 그 뒤 Claude Code 다시 시작 → /mcp → 인증' 'Account first (12) — then restart Claude Code → /mcp → Authenticate')"; left 13 "$(T '첫 MCP 로그인(계정 뒤)' 'first MCP sign-in (after the account)')"
else
  head_ '➡️' 13 "$(T '① Claude Code 다시 시작 ② /mcp → 이 허브 → 인증(Authenticate) ③ 브라우저 승인 화면 — 계정 로그인(ID · 비밀번호 · 6자리) ④ 처음 보는 브라우저라 첫 기기 코드를 물으면 아래 코드 ⑤ [허용]' '① restart Claude Code ② /mcp → this hub → Authenticate ③ browser approval page — sign in (ID · password · 6 digits) ④ if it asks for the first-device code (new browser), the code below ⑤ [Allow]')"
  dev_now=''; if [ "$SHOW_CODES" = 1 ]; then dev_now=$(cat "$DEV_FILE" 2>/dev/null || true); fi
  if [ -n "$dev_now" ]; then
    show_secret "$(T '첫 기기 코드' 'First-device code')" "$dev_now"
    wait_enter "$(T '로그인이 끝나면 Enter' 'Press Enter when sign-in is done')" || true
    head_ '✅' 13 "$(T '사람이 끝냈다고 했다(Enter)' 'Marked done by the person (Enter)')"
  else todo 13 "$(T "첫 MCP 로그인 — Claude Code 다시 시작 → /mcp · 첫 기기 코드 = $DEV_FILE" "first MCP sign-in — restart Claude Code → /mcp · first-device code = $DEV_FILE")"; fi
fi

# ─── 14 확인 ─────────────────────────────────────────
SAN_AT=''; SAN_IN=''
if [ "$INSTALLED" != 1 ]; then head_ '➡️' 14 "$(T '못 본다(설치 전)' 'cannot check (not installed yet)')"
else
  H=$(node_op health NAV_PORT="$API" NODE_EXTRA_CA_CERTS="$TLS_DIR/ca.pem")
  if [ -n "$H" ] && [ -z "$(jget "$H" error)" ] && [ "$(jget "$H" status)" = 200 ] && [ "$(jget "$H" tls)" = true ] && [ "$(jget "$H" boot)" = package ] && [ "$(jget "$H" commit)" = "$C7" ]; then
    head_ '✅' 14 "/health — $(T '커밋' 'commit') $(jget "$H" commit) · tls · boot package · $(jget "$H" version)"
  else
    if [ -z "$H" ]; then what=$(T 'node 가 답하지 않았다' 'node gave no answer'); elif [ -n "$(jget "$H" error)" ]; then what=$(jget "$H" error)
    else what="status $(jget "$H" status) · tls $(jget "$H" tls) · boot $(jget "$H" boot) · $(T '커밋' 'commit') $(jget "$H" commit)($(T '도장' 'stamp') $C7)"; fi
    head_ '⚠️' 14 "/health — $what"; left 14 "$(T "/health 가 이 꾸러미를 말하지 않는다($what) — pm2 logs mcp-hub" "/health does not report this package ($what) — pm2 logs mcp-hub")"
  fi
  # 인증서 ↔ 이 PC 의 주소 = 허브가 잰 /health 의 tls_san(LAN · HTTPS 일 때만 온다 · 다시 재지 않는다) — 12-08 실기기: DHCP 로 주소가 바뀌어
  # SAN 에 없으면 다른 PC 가 TLS 이름 검사에서 거절된다
  SAN_AT=$(jget "$H" san.address); SAN_IN=$(jget "$H" san.in_san)
  if [ -n "$SAN_AT" ]; then
    if [ "$SAN_IN" = true ]; then head_ '✅' 14 "$(T "인증서 — 이 PC 의 주소 $SAN_AT 가 서버 인증서에 있다" "Certificate — this PC's address $SAN_AT is in the server certificate")"
    else
      fix='node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch'
      head_ '⚠️' 14 "$(T "인증서 — 이 PC 의 주소 $SAN_AT 가 서버 인증서에 없다(주소가 바뀌었나 — DHCP)" "Certificate — this PC's address $SAN_AT is not in the server certificate (did the address change? — DHCP)")"
      left 14 "$(T "인증서에 이 PC 의 주소 $SAN_AT 넣기 — 꾸러미 폴더에서 $fix(CA 그대로 · 다른 PC 무변화) · 그 전엔 다른 PC 가 $SAN_AT 로 붙으면 거절된다" "put this PC's address $SAN_AT in the certificate — in the package folder: $fix (CA unchanged · other PCs unchanged) · until then other PCs connecting to $SAN_AT are refused")"
    fi
  fi
  state 14
  HUB_AT=$(jget "$STATE" pm2.hub); UI_AT=$(jget "$STATE" pm2.ui)
  if [ "$HUB_AT" = here:online ] && [ "$UI_AT" = here:online ]; then head_ '✅' 14 "$(T 'pm2 — mcp-hub · hub-ui 가 이 폴더로 떠 있다' 'pm2 — mcp-hub · hub-ui run from this folder')"
  else head_ '⚠️' 14 "pm2 — mcp-hub $HUB_AT · hub-ui $UI_AT"; left 14 "$(T "pm2 — mcp-hub $HUB_AT · hub-ui $UI_AT(pm2 list · pm2 logs)" "pm2 — mcp-hub $HUB_AT · hub-ui $UI_AT (pm2 list · pm2 logs)")"; fi
  V=$(node_op verify)
  vb=$(jget "$V" bad); vs=$(jget "$V" settings); vm=$(jget "$V" machine)
  if [ -n "$V" ] && [ "$vb" = 0 ] && [ -z "$vs" ] && [ -z "$vm" ]; then head_ '✅' 14 "$(T '꾸러미 — 파일 = 도장 · 자리 규칙 · 이 PC(Node · OS)' 'Package — files = stamp · place rules · this PC (Node · OS)')"
  else
    what=''
    if [ -z "$V" ]; then what='?'; fi
    if [ -n "$vb" ] && [ "$vb" != 0 ]; then what="$(T "도장과 다른 파일 $vb" "files differing from the stamp $vb")"; fi
    for x in "$vs" "$vm"; do if [ -n "$x" ]; then what="${what:+$what · }$x"; fi; done
    head_ '⚠️' 14 "$(T "꾸러미 — $what" "Package — $what")"; left 14 "$(T "꾸러미 — $what" "package — $what")"
  fi
  if [ "$CC" = 1 ] && [ -s "$SETUP_TMP" ]; then run_cap setup --check; SETUP_CHECK=$?; fi
  if [ "$SETUP_CHECK" = 0 ]; then head_ '✅' 14 "$(T '설정 스크립트 --check 0 — 이 PC 의 Claude Code 설정이 이 허브를 가리킨다' "Setup script --check 0 — this PC's Claude Code settings point at this hub")"
  elif [ "$SETUP_CHECK" -gt 0 ]; then head_ '⚠️' 14 "$(T "설정 스크립트 --check $SETUP_CHECK" "Setup script --check $SETUP_CHECK")"; fi
fi
[ -n "$SETUP_TMP" ] && rm -f "$SETUP_TMP"

# ─── 15 요약 ─────────────────────────────────────────
say ''
case "$MODE" in upgrade) mk=$(T '판 올리기' 'upgrade') ;; rerun) mk=$(T '다시 돌리기' 'run again') ;; *) mk=$(T '새 설치' 'new install') ;; esac
if [ "$IS_LAN" = 1 ]; then where=LAN; else where=$(T '이 PC 만' 'this PC only'); fi
head_ '➡️' 15 "$mk · $where"
if [ "$INSTALLED" = 1 ]; then
  say "$(T "     대시보드 https://127.0.0.1:$UI · MCP https://127.0.0.1:$MCP/mcp · REST https://127.0.0.1:$API/health" "     Dashboard https://127.0.0.1:$UI · MCP https://127.0.0.1:$MCP/mcp · REST https://127.0.0.1:$API/health")"
  if [ "$IS_LAN" = 1 ]; then
    # 붙는 줄의 주소 = 허브가 잰 이 PC 의 주소(SAN 에 있을 때) › SAN 의 첫 LAN 주소(잰 값이 없을 때) · 잰 주소가 SAN 에 없으면 줄을 내지 않는다
    # (SAN 의 첫 주소 = 옛 주소였다 — 12-08 실기기)
    ip=''
    if [ -n "$SAN_AT" ] && [ "$SAN_IN" = true ]; then ip=$SAN_AT
    elif [ -z "$SAN_AT" ]; then IPS=$(node_op lanips NAV_TLS="$TLS_DIR"); ip=$(jget "$IPS" ips.0); fi
    G=''; if [ -n "$ip" ]; then G=$(node_op guide NAV_PORT="$API" NAV_HOST="$ip"); fi
    gb=$(jget "$G" setup.bash); gp=$(jget "$G" setup.powershell)
    if [ -n "$gb" ]; then
      say "$(T '     다른 PC 를 붙이는 한 줄(그 PC 에서):' '     One line to attach another PC (run there):')"
      say "       bash · zsh: $gb"
      say "       PowerShell: $gp"
    elif [ -n "$SAN_AT" ] && [ "$SAN_IN" != true ]; then say "$(T "     다른 PC: 붙이는 줄을 내지 않는다 — 인증서에 이 PC 의 주소 $SAN_AT 가 없다(위 14 인증서 ⚠️ 먼저)" "     Other PCs: no attach line — this PC's address $SAN_AT is not in the certificate (fix 14 Certificate ⚠️ first)")"
    else say "$(T "     다른 PC: http://<이 PC 주소>:$API/scripts 의 설정 스크립트(인증서에 LAN 주소가 없으면 node tools/make-hub-tls.cjs --renew-server)" "     Other PCs: the setup script at http://<this PC address>:$API/scripts (if the certificate has no LAN address: node tools/make-hub-tls.cjs --renew-server)")"; fi
    say "$(T "     새 브라우저 · 짝짓기 허용은 이 PC 에서 https://127.0.0.1:$UI 로 연 대시보드에서(승인 기기 쿠키는 주소 이름마다)" "     Allow new browsers · pairing from the dashboard opened at https://127.0.0.1:$UI on this PC (approved-device cookies are per host name)")"
  fi
  say "$(T '     판 올리기 = 새 tar.gz · sha256 · install-hub.sh 셋을 옮겨 그 옆에서 이 스크립트를 다시(설정 · 자료는 그대로 잇는다)' '     Upgrade = copy the new tar.gz · sha256 · install-hub.sh and run this script next to them (settings · data carry over)')"
fi
if [ ${#LEFT[@]} -gt 0 ]; then finish 5; else finish 0; fi
}
main "$@"
