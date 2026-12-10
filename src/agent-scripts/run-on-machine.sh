#!/usr/bin/env bash
# run-on-machine.sh — 머신 잠금으로 셸 명령 하나를 감싼다: 잡기 → (줄이면 차례를 기다림) → 실행 → 풀기. MCP Agent Hub 가 권하는 스크립트다.
#   받기: curl -fsS __HUB_REST_BASE__/scripts/run-on-machine.sh -o run-on-machine.sh
#
# 사용: bash run-on-machine.sh <내 에이전트 ID> <머신> <모드> <예상분> -- <명령…>
#   예: bash run-on-machine.sh team_a-proj_x-mac mac exclusive 45 -- ./run_h120.sh --seal abc
#   먼저 그 머신에 등록돼 있어야 한다(MCP join_machine — 지문은 machine-id.sh). 모드는 get_machines 로 본다.
#   다른 에이전트에게 보일 설명: RUN_ON_MACHINE_NOTE="H-120 판정 · 봉인 md5 …"(기본 = 명령 이름만 — 인자는 싣지 않는다)
#
# 하는 일(설계 docs/DESIGN-machine-lock.md §8.2 · 소유자 결정 D9·D10):
#  1. 잡는다 — 임대 10분(짧게: 강제로 죽은 실행이 잠금을 오래 쥐지 않게) · <예상분> 은 다른 에이전트에게 보일 예상 끝.
#     줄에 서면 대기 주소(긴 폴링)를 돌며 차례를 기다린다 — 이 호출이 줄의 생존 신호다(10분 넘게 안 부르면 줄에서 빠진다).
#     이 ID 로 이미 쥐었거나 줄에 선 잠금이 있으면(MCP claim_machine · 다른 실행 · kill -9 로 남은 것 — 허브는 모드를 안 보고 그
#     잠금을 돌려준다) 돌리지도 풀지도 않고 4 — 그 아래서 돌면 남의 모드로 돌고 끝에 남의 잠금을 푼다.
#  2. 잡히면 명령을 실행하고, 명령이 살아 있는 동안 5분마다 연장한다. 1초씩 자며 명령이 끝났는지와 벽시계를 본다 — 명령이 끝나면
#     바로 풀고(잠금을 쓸데없이 쥐지 않게), 컴퓨터가 잠들었다 깨면 바로 연장한다.
#  3. 연장의 답에 따라:
#       성공 → 계속
#       허브에 못 닿음(연결 실패·5xx) → 잠금을 잃은 게 아니다. 명령은 그대로 두고 15초마다 다시 연장(허브가 다시 뜨면 10분 유예 안에 잇는다)
#       로그인 없음 · 끝남(401) → 아직 잃은 게 아니다(잠금은 임대 끝까지 이 실행의 것이다). 명령은 그대로 두고 15초마다 다시 연장 —
#       부를 때마다 토큰 파일을 다시 읽으니 그 사이 다시 로그인해 새 토큰을 받으면 이어진다. 임대 끝 45초 전(RUN_ON_MACHINE_LOGIN_MARGIN_S ·
#       기본 = curl 최대 15초 + 명령 끝내기 유예 + 여유 20초)까지 401 이 이어지면 아래 거절과 같이 명령을 끝내고 6. 표준 오류엔
#       처음(LOGIN_REQUIRED — 언제까지 · 할 일)과 끝(LOGIN_OK 이어짐 · 또는 LOCK_LOST) 한 줄씩만.
#       거절(그 밖의 4xx — 기한이 지나 풀림·사용자 강제 해제·남의 잠금·없음) → 잠금을 잃었다. **자기 명령만**(이 스크립트가 띄운
#       프로세스와 그 그룹) TERM → 10초 → KILL 로 끝내고 종료 6. 다른 프로세스는 건드리지 않는다.
#  4. 명령이 끝나면 정상이든 비정상이든(trap EXIT·INT·TERM·HUP·QUIT) 푼다. kill -9 처럼 trap 이 못 도는 죽음은 짧은 임대가 정리한다
#     (최대 10분 + 허브 쓸기 1분).
#  5. 로그인 머리(허브 docs/DESIGN-auth-2a-2.md 6-2): 에이전트가 MCP issue_script_token 으로 받아 둔 ~/.claude/hub-script-token
#     (짝지은 머신이면 ~/.claude/mcphub-device-token · 다른 자리는 HUB_TOKEN_FILE=<파일>)이 있으면 부를 때마다 읽어 Authorization
#     머리로 싣는다 — 0600 임시 머리 파일(-H @파일 · 부른 뒤 지움 · 명령 인자 · 출력에 토큰 0). 없으면 머리 없이. 로그인이 켜진 허브
#     (계정이 있는 HTTPS 허브)는 넷 길(잡기 · 대기 · 연장 · 풀기) 모두 토큰을 요구한다(사람 로그인 2a-3 · 11-20 — 그 전은 세기만).
#     머리가 없거나 로그인이 끝났으면 401 — 잡기 · 대기면 4(본문 = 할 일) · 실행 중 연장이면 위 3. 의 401 길(임대 끝 직전까지 다시
#     연장 · 못 이으면 6) · 풀기면 RELEASE_FAILED 한 줄(잠금은 임대가 끝날 때 풀린다). 로그인을 요구하지 않는 허브(루프백 · 평문 ·
#     계정 0개)는 머리 없이도 그대로 된다. 한 기기가 허브 여럿이면 토큰도 허브마다(11-28): 설정 스크립트가 허브별로 둔 허브(그 기기에
#     나중에 더한 허브)는 ~/.claude/mcphub-ca.d/<이름표>.script-token › .device-token 만 싣는다(아래 "토큰을 고르는 자리").
#  6. 표준 오류를 읽던 쪽(이 스크립트를 띄운 에이전트 · 도구)이 먼저 죽어도 위 3. 4. 는 그대로다 — 명령을 띄운 뒤 SIGPIPE 를
#     무시한다(trap '' PIPE). 무시하지 않으면 알림 한 줄을 쓰는 순간 bash 가 SIGPIPE 로 죽어 명령이 잠금 없이 남는다(11-23 실측 ·
#     Git Bash). 명령은 무시를 물려받지 않는다(무시는 fork · exec 로 물려지니 띄운 **뒤**에 건다 — 명령은 기본 SIGPIPE 그대로).
#     띄우기 전(잡기 · 대기)은 예전 그대로다 — 그때 죽으면 돌던 것이 없고 잠금은 짧은 임대가 정리한다.
#
# 종료 코드 — 다음에 할 일:
#   <명령의 코드>  명령이 끝났다(잠금은 풀었다)
#   6  LOCK_LOST        실행 중 잠금을 잃었다 → 명령을 끝냈다. 다른 에이전트가 이 머신을 쓰고 있을 수 있다 — 결과를 믿지 말고 다시 잡는다
#                       · 연장이 401(로그인 없음 · 끝남)로 임대 끝 직전까지 이어져도 6 → 다시 로그인(사람 /mcp → issue_script_token)한 뒤 다시 잡는다
#   4  CLAIM_REFUSED    잡기·대기가 거절됐다(등록 안 함 → join_machine · 없는 모드·머신 · 줄에서 빠짐) → 메시지대로 고친다
#                       · 이 ID 로 이미 쥐었거나 줄 선 잠금이 있다(그 잠금은 그대로 둔다) → 그것이 끝나거나 풀린 뒤 다시 돌린다
#   3  HUB_UNREACHABLE  잡기 전에 허브에 못 닿았다(연속 실패 · 기본 20회) → 허브 상태를 확인한다
#   1  사용법 오류(눈금 · 다시 시도 간격 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음 → 메시지대로 고친다
# 스크립트의 알림은 표준 오류에, 명령의 출력은 그대로 표준 출력에 나온다.
# 글 언어(다국어 3단계): 사람이 읽는 알림은 한국어 · 영어 둘 — 허브가 내줄 때 고른다(받는 주소의 ?lang=ko|en › 허브 언어) ·
#   HUB_SCRIPT_LANG=ko|en 이 이긴다 · 허브에서 안 받은 사본(플러그인 사본 등 — 자리표 그대로)은 영어. 종료 코드 · 알림 줄의 머리
#   (태그 · 시각 — HELD · LOCK_LOST …) · [상태 코드] · 칸(claim= mode= …) · 허브 응답은 언어와 상관없이 같다.
#
# ⚠️ 협조 규약이다 — 허브는 막지 않는다. 이 머신을 쓰는 실행이 모두 이 스크립트(또는 claim_machine)를 거칠 때 뜻이 있다.
# 정본은 허브 저장소의 src/agent-scripts/ 다 — 고칠 일이 생기면 거기를 고치고 다시 받는다(사본은 갈라진다).
# ⛔ 잘림 방지(#1117 ⑦): 본문 전체를 main 으로 감싸 맨 끝 줄에서만 부른다 — 받다가 끊긴 파일은 main 이 닫히지 않거나
#    불리지 않아 아무것도 실행하지 않는다(test/agent-scripts.test.ts ⑤). 부르는 줄은 { …; } 묶음이다 — `main` 까지만 받아져도
#    인자 없이 돌지 않게(닫는 } 까지 읽어야 실행된다). 본문은 들여쓰지 않았다(heredoc 내용이 바뀌지 않게).
main() {
set -u
LC_ALL=C
export LC_ALL

HUB="${HUB:-__HUB_REST_BASE__}"
# HTTPS 허브(자체 서명 인증서 — 허브의 src/util/hub-tls.ts)면 그 인증서로 확인한다:
#   HUB_CA → NODE_EXTRA_CA_CERTS(Claude Code 설정과 같은 파일) → ~/.claude/mcphub-ca.pem
CA=''
case "$HUB" in https://*) CA="${HUB_CA:-${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}}" ;; esac
LEASE="${RUN_ON_MACHINE_LEASE_MIN:-10}"
EXTEND_S="${RUN_ON_MACHINE_EXTEND_S:-300}"
TICK="${RUN_ON_MACHINE_TICK_S:-1}"
EXTEND_RETRY_S="${RUN_ON_MACHINE_EXTEND_RETRY_S:-15}"
RETRY="${RUN_ON_MACHINE_RETRY_S:-15}"
WAIT_S="${RUN_ON_MACHINE_WAIT_S:-60}"
MAX_FAILS="${RUN_ON_MACHINE_MAX_FAILS:-20}"
GRACE="${RUN_ON_MACHINE_KILL_GRACE_S:-10}"
# 연장 401 이 이어질 때 명령을 끝내는 때 = 임대 끝 − 이만큼(초). 기본 = 그때 날아가던 연장(curl 최대 15초) + 명령 끝내기 유예(GRACE)
# + 여유 20초(허브가 임대를 센 때와 이 스크립트 시계의 차이 · 눈금) — 잠금이 풀리기 전에 명령이 끝나 있게.
LOGIN_MARGIN="${RUN_ON_MACHINE_LOGIN_MARGIN_S:-}"
NL='
'
# 사람이 읽는 글의 언어(머리 주석 "글 언어") — 허브가 내줄 때 아래 자리를 ko · en 으로 바꾼다 · 안 바뀐 사본은 영어
MSG_LANG='__HUB_LANG__'
case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac
[ "$MSG_LANG" = ko ] || MSG_LANG=en
# note '<한국어>' '<영어>' — 고른 언어로 한 줄(표준 오류)
note() { if [ "$MSG_LANG" = ko ]; then echo "$1" >&2; else echo "$2" >&2; fi; }

usage() {
  note "사용: bash run-on-machine.sh <내 에이전트 ID> <머신> <모드> <예상분> -- <명령…>" \
    "Usage: bash run-on-machine.sh <your agent ID> <machine> <mode> <expected_minutes> -- <command…>"
  exit 1
}
[ "$#" -ge 6 ] || usage
AGENT=$1
MACHINE=$2
MODE=$3
EXPECT=$4
[ "$5" = "--" ] || usage
shift 5
[ -n "$AGENT" ] && [ -n "$MACHINE" ] && [ -n "$MODE" ] || usage
case "$EXPECT" in '' | *[!0-9]*) usage ;; esac
[ "$EXPECT" -ge 1 ] && [ "$EXPECT" -le 1440 ] || {
  note "<예상분> 은 1~1440 의 정수다" "<expected_minutes> must be an integer from 1 to 1440"
  exit 1
}
for v in "$LEASE" "$EXTEND_S" "$EXTEND_RETRY_S" "$MAX_FAILS" "$GRACE" "$WAIT_S"; do
  case "$v" in '' | *[!0-9]*) usage ;; esac
done
[ -n "$LOGIN_MARGIN" ] || LOGIN_MARGIN=$((15 + GRACE + 20))
case "$LOGIN_MARGIN" in *[!0-9]*) usage ;; esac
# 눈금 · 다시 시도 간격(초 · 소수 가능) — 0 · 글자면 쉬지 않고 돈다(sleep 0 · sleep 실패 · 11-13 리포트 #2211 하 8.7)
for v in "$TICK" "$RETRY"; do
  case "$v" in '' | . | *[!0-9.]* | *.*.*) usage ;; esac
  case "$v" in *[1-9]*) ;; *) usage ;; esac
done
case "$HUB" in
  __HUB_*__)
    note "허브 주소가 없다 — 허브에서 받거나(GET <허브>/scripts/run-on-machine.sh) HUB=http://<허브>:4001 로 준다" \
      "No hub address — download this script from the hub (GET <hub>/scripts/run-on-machine.sh) or set HUB=http://<hub>:4001"
    exit 1
    ;;
esac
command -v curl >/dev/null 2>&1 || {
  note "curl 이 없다 — 이 스크립트는 curl 로 허브를 부른다" \
    "curl not found — this script calls the hub with curl"
  exit 1
}
if [ -n "$CA" ] && [ ! -f "$CA" ]; then
  # 1(설정) — 3 은 "허브에 못 닿음 → 허브 상태를 확인"이라 허브는 멀쩡한데 다시 잡기만 되풀이한다(11-13 리포트 #2211 하 8.5)
  note "HTTPS 허브인데 허브 인증서 파일이 없다: $CA — 받아 두거나(설정 스크립트) HUB_CA=<파일> 로 준다" \
    "HTTPS hub but the hub certificate file is missing: $CA — get it (setup script) or set HUB_CA=<file>"
  exit 1
fi
NOTE="${RUN_ON_MACHINE_NOTE:-run-on-machine: ${1##*/}}"
NOTE=$(printf '%s' "$NOTE" | cut -c1-400)

# 주소에 넣을 수 있게 바이트 단위로 인코딩한다(허브의 encodeURIComponent 와 같은 결과).
urlenc() {
  local s=$1 out='' c i=0
  while [ "$i" -lt "${#s}" ]; do
    c=${s:$i:1}
    case "$c" in
      [A-Za-z0-9._~-]) out="$out$c" ;;
      *) out="$out%$(printf '%s' "$c" | od -An -tx1 | tr -d ' \n' | tr 'a-f' 'A-F')" ;;
    esac
    i=$((i + 1))
  done
  printf '%s' "$out"
}
# JSON 문자열 — 역슬래시·따옴표를 이스케이프하고 제어문자는 뺀다.
jstr() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=$(printf '%s' "$s" | tr -d '\000-\037')
  printf '"%s"' "$s"
}
CODE=''
BODY=''
# 토큰을 고르는 자리(허브마다 — 설정 스크립트 setup-hub-tls 의 "토큰" · 11-28): 이 허브의 이름표(CA 지문 앞 8자) = 받은 허브가 알린 지문
# (받은 그 주소 그대로 부를 때) › ~/.claude/mcphub-ca.d/<이름표>.hub 의 REST 주소. 그 이름표에 허브별 표시(<이름표>.own-tokens)가 있으면
# 그 허브의 제 파일만(<이름표>.script-token › .device-token) · 아니면 옛 한 파일(~/.claude/hub-script-token › mcphub-device-token — 그 기기의
# 첫 허브 · 허브 하나뿐인 기기는 옛 판 그대로). 한 번만 본다(파일은 부를 때마다 다시 읽는다).
CAD="$HOME/.claude/mcphub-ca.d"
TOK_LABEL=''
tok_label() {
  local fp='__HUB_TLS_FP__' from='__HUB_REST_BASE__' f r='' rest
  case "$fp" in __HUB_*__) fp='' ;; esac
  case "$from" in __HUB_*__) from='' ;; esac
  if [ -n "$fp" ] && [ -n "$from" ] && [ "${HUB%/}" = "${from%/}" ]; then
    r=$(printf '%s' "$fp" | tr -d ':' | tr 'A-F' 'a-f' | cut -c1-8)
  else
    for f in "$CAD"/*.hub; do
      [ -f "$f" ] || continue
      rest=$(head -n 1 "$f" | cut -f1)
      if [ -n "$rest" ] && [ "${rest%/}" = "${HUB%/}" ]; then r=${f##*/}; r=${r%.hub}; break; fi
    done
  fi
  case "$r" in '' | *[!0-9a-f]*) return 0 ;; esac
  [ "${#r}" = 8 ] && [ -f "$CAD/$r.own-tokens" ] && TOK_LABEL=$r
  return 0
}
tok_label

# 로그인 머리(하는 일 5) — 부를 때마다 토큰 파일을 읽어 0600 머리 파일로(printf 는 셸 안이라 토큰이 명령 인자에 안 남는다) ·
# 토큰이 없으면 AUTH_HDR 은 빈 글(머리 없이) · 머리 파일은 부른 뒤 지우고 자리(AUTH_DIR)는 끝날 때 지운다.
AUTH_DIR=''
AUTH_HDR=''
auth_header() {
  AUTH_HDR=''
  local f tok=''
  if [ -n "$TOK_LABEL" ]; then set -- "$CAD/$TOK_LABEL.script-token" "$CAD/$TOK_LABEL.device-token"
  else set -- "$HOME/.claude/hub-script-token" "$HOME/.claude/mcphub-device-token"; fi
  for f in ${HUB_TOKEN_FILE:+"$HUB_TOKEN_FILE"} "$@"; do
    [ -r "$f" ] || continue
    tok=$(tr -d '\r\n' < "$f")
    [ -n "$tok" ] && break
  done
  [ -n "$tok" ] || return 0
  if [ -z "$AUTH_DIR" ]; then
    AUTH_DIR=$(mktemp -d 2>/dev/null) || { AUTH_DIR=''; return 0; }
    chmod 700 "$AUTH_DIR" 2>/dev/null
  fi
  AUTH_HDR="$AUTH_DIR/h"
  ( umask 077; printf 'Authorization: Bearer %s\n' "$tok" > "$AUTH_HDR" ) || AUTH_HDR=''
  return 0
}
auth_cleanup() {
  [ -n "$AUTH_DIR" ] && rm -rf "$AUTH_DIR"
  AUTH_DIR=''
  return 0
}
# http <METHOD> <URL> <최대초> [JSON] — CODE·BODY 를 채운다(연결 실패면 CODE=000).
http() {
  local out
  auth_header
  if [ -n "${4:-}" ]; then
    out=$(curl -s --max-time "$3" ${CA:+--cacert "$CA"} ${AUTH_HDR:+-H "@$AUTH_HDR"} -X "$1" -H 'Content-Type: application/json' -d "$4" -w "$NL%{http_code}" "$2")
  else
    out=$(curl -s --max-time "$3" ${CA:+--cacert "$CA"} ${AUTH_HDR:+-H "@$AUTH_HDR"} -X "$1" -w "$NL%{http_code}" "$2")
  fi
  [ -n "$AUTH_HDR" ] && rm -f "$AUTH_HDR"
  CODE=${out##*"$NL"}
  BODY=${out%"$NL"*}
}
# 응답 JSON 의 맨 앞(최상위) 칸 하나 — 문자열 / 숫자.
jget() {
  case "$BODY" in
    *"\"$1\":\""*)
      local v=${BODY#*\"$1\":\"}
      printf '%s' "${v%%\"*}"
      ;;
  esac
}
jnum() {
  case "$BODY" in
    *"\"$1\":"[0-9]*)
      local v=${BODY#*\"$1\":}
      printf '%s' "${v%%[!0-9]*}"
      ;;
  esac
}
# say <태그> <글> — 태그 · 시각 · 글 한 줄(표준 오류) · say <태그> '<한국어>' '<영어>' = 글을 고른 언어로(태그 · 시각은 언어와 상관없이 같다)
say() {
  local m=$2
  [ "$#" -lt 3 ] || [ "$MSG_LANG" = ko ] || m=$3
  echo "$1 $(date '+%H:%M:%S') $m" >&2
}
# 초(epoch) → 그 시각 HH:MM:SS(GNU date -d · BSD date -r · 둘 다 안 되면 몇 초 뒤)
hms() {
  date -d "@$1" '+%H:%M:%S' 2>/dev/null || date -r "$1" '+%H:%M:%S' 2>/dev/null ||
    if [ "$MSG_LANG" = ko ]; then printf '%s초 뒤' "$(($1 - $(date +%s)))"; else printf 'in %ss' "$(($1 - $(date +%s)))"; fi
}

M=$(urlenc "$MACHINE")
A=$(urlenc "$AGENT")
ID=''
RELEASED=0
CHILD=''

release() {
  [ -n "$ID" ] && [ "$RELEASED" = 0 ] || return 0
  RELEASED=1
  http DELETE "$HUB/machines/$M/claims/$(urlenc "$ID")?agentId=$A" 10
  [ "$CODE" = 200 ] && say RELEASED "$MACHINE claim=$ID" || say RELEASE_FAILED "[$CODE] $BODY"
}
# 자기 명령만 끝낸다 — 이 스크립트가 띄운 프로세스와 그 프로세스 그룹(set -m 으로 따로 세웠다).
stop_child() {
  [ -n "$CHILD" ] || return 0
  kill -0 "$CHILD" 2>/dev/null || return 0
  kill -TERM -- "-$CHILD" 2>/dev/null || kill -TERM "$CHILD" 2>/dev/null
  local i=0
  while kill -0 "$CHILD" 2>/dev/null && [ "$i" -lt $((GRACE * 5)) ]; do
    sleep 0.2
    i=$((i + 1))
  done
  if kill -0 "$CHILD" 2>/dev/null; then
    kill -KILL -- "-$CHILD" 2>/dev/null || kill -KILL "$CHILD" 2>/dev/null
  fi
  wait "$CHILD" 2>/dev/null
  return 0
}
on_signal() {
  stop_child
  release
  exit "$1"
}
trap 'on_signal 130' INT
trap 'on_signal 143' TERM
# HUP (terminal or SSH closed) · QUIT: same path — otherwise only this wrapper dies, the command (its own process
# group, set -m) runs on and the extend stops, so the lock is released while the command still runs
trap 'on_signal 129' HUP
trap 'on_signal 131' QUIT
trap 'release; auth_cleanup' EXIT

# ── 1. 잡기 ──────────────────────────────────────────────
fails=0
while :; do
  http POST "$HUB/machines/$M/claims" 15 \
    "{\"agentId\":$(jstr "$AGENT"),\"mode\":$(jstr "$MODE"),\"minutes\":$LEASE,\"expectedMinutes\":$EXPECT,\"note\":$(jstr "$NOTE")}"
  case "$CODE" in
    200) break ;;
    4??)
      say CLAIM_REFUSED "[$CODE] $BODY"
      exit 4
      ;;
    *)
      fails=$((fails + 1))
      if [ "$fails" -ge "$MAX_FAILS" ]; then
        say HUB_UNREACHABLE "[$CODE] $BODY"
        exit 3
      fi
      sleep "$RETRY"
      ;;
  esac
done
ID=$(jget claimId)
STATUS=$(jget status)
POS=$(jnum position)
[ -n "$ID" ] || {
  say CLAIM_REFUSED "응답에 claimId 가 없다: $BODY" "no claimId in the response: $BODY"
  exit 4
}
# 이 ID 로 이미 쥐었거나 줄에 선 잠금(MCP claim_machine · 다른 실행)이 있으면 허브는 모드를 안 보고 그 잠금을 준다(already — 멱등).
# 그 아래서 돌리면 남의 모드로 돌고 끝에 이 스크립트가 잡지 않은 잠금을 푼다(리포트 #2211 중-2) → 돌리지도 풀지도 않고 4.
GOT=$(jget mode)
ALREADY=0
case "$BODY" in *'"already":true'*) ALREADY=1 ;; esac
if [ "$ALREADY" = 1 ] || [ "$GOT" != "$MODE" ]; then
  RELEASED=1
  say CLAIM_REFUSED "이 ID 로 이미 쥐었거나 줄에 선 잠금이 있다: claim=$ID mode=$GOT status=$STATUS(요청 mode=$MODE) — 이 스크립트가 잡은 것이 아니라 돌리지도 풀지도 않는다. 그 잠금이 끝나거나 풀린 뒤(release_machine) 다시 돌린다" \
    "this ID already holds or is queued for a lock: claim=$ID mode=$GOT status=$STATUS (requested mode=$MODE) — this script did not claim it, so it neither runs nor releases. Run again after that lock ends or is released (release_machine)"
  exit 4
fi

# ── 2. 줄이면 차례를 기다린다(대기 주소 — 생존 신호) ───────────────
fails=0
while [ "$STATUS" = queued ]; do
  say QUEUED "$MACHINE #${POS:-?} claim=$ID"
  http GET "$HUB/machines/$M/wait?claim=$(urlenc "$ID")&known=queued&position=${POS:-0}&timeout=$WAIT_S" $((WAIT_S + 15))
  case "$CODE" in
    200)
      fails=0
      STATUS=$(jget status)
      POS=$(jnum position)
      ;;
    4??)
      say CLAIM_REFUSED "[$CODE] $BODY"
      exit 4
      ;;
    *)
      fails=$((fails + 1))
      if [ "$fails" -ge "$MAX_FAILS" ]; then
        say HUB_UNREACHABLE "[$CODE] $BODY"
        exit 3
      fi
      sleep "$RETRY"
      ;;
  esac
done
if [ "$STATUS" != held ]; then
  say CLAIM_REFUSED "잡히지 않았다(status=$STATUS) $BODY" "not held (status=$STATUS) $BODY"
  RELEASED=1
  exit 4
fi
say HELD "$MACHINE $MODE claim=$ID"

# ── 3. 실행 + 연장 ────────────────────────────────────────
set -m 2>/dev/null
"$@" &
CHILD=$!
set +m 2>/dev/null
# 표준 오류를 읽던 쪽이 먼저 죽어도 살아서 명령을 지킨다(하는 일 6) — 무시는 명령을 띄운 **뒤**에 건다(무시는 fork · exec 로
# 물려진다 — 먼저 걸면 명령의 파이프 앞 프로그램이 신호 대신 쓰기 오류를 받는다 · 오류를 안 보는 프로그램은 끝나지 않는다).
trap '' PIPE
last=$(date +%s)
tried=0
# 연장 401(로그인 없음 · 끝남)이 이어지는 동안(하는 일 3) — 시작한 때(0 = 아님) · 명령을 끝낼 때(임대 끝 − LOGIN_MARGIN)
AUTH_SINCE=0
STOP_AT=0
login_lost() {
  local end
  end=$(hms $((last + LEASE * 60)))
  say LOCK_LOST "[401] 임대 끝($end) 전까지 로그인이 이어지지 않았다 — 잠금은 곧 풀린다. 다시 로그인(사람 /mcp → issue_script_token)한 뒤 다시 잡는다" \
    "[401] sign-in did not resume before the lease end ($end) — the lock will be released soon. Sign in again (a person runs /mcp → issue_script_token), then claim again"
  note "잠금을 잃는다 — 다른 에이전트가 곧 이 머신을 쓸 수 있다. 내 명령(pid $CHILD)을 끝낸다." \
    "Losing the lock — another agent may soon use this machine. Stopping my command (pid $CHILD)."
  RELEASED=1
  stop_child
  exit 6
}
while kill -0 "$CHILD" 2>/dev/null; do
  sleep "$TICK" &
  wait $! 2>/dev/null
  kill -0 "$CHILD" 2>/dev/null || break
  now=$(date +%s)
  # 401 이 이어지는 동안은 연장 차례가 아니어도 끝낼 때를 본다(잠들었다 깨도 바로)
  [ "$AUTH_SINCE" = 0 ] || [ "$now" -lt "$STOP_AT" ] || login_lost
  [ $((now - last)) -ge "$EXTEND_S" ] || continue
  [ $((now - tried)) -ge "$EXTEND_RETRY_S" ] || continue
  tried=$now
  http POST "$HUB/machines/$M/claims/$(urlenc "$ID")/extend" 15 "{\"agentId\":$(jstr "$AGENT"),\"minutes\":$LEASE}"
  case "$CODE" in
    200)
      [ "$AUTH_SINCE" = 0 ] || say LOGIN_OK "연장이 다시 됐다 — 로그인이 이어졌다($((now - AUTH_SINCE))초 만) · 잠금 그대로 · 명령 계속" \
        "extend works again — sign-in resumed (after $((now - AUTH_SINCE))s) · lock kept · command continues"
      AUTH_SINCE=0
      last=$now
      ;;
    401)
      # 로그인 없음 · 끝남 — 잠금은 아직 이 실행의 것(허브엔 임대 끝까지 남는다). 명령을 두고 EXTEND_RETRY_S 뒤 다시(토큰 파일을 다시 읽는다)
      if [ "$AUTH_SINCE" = 0 ]; then
        AUTH_SINCE=$now
        STOP_AT=$((last + LEASE * 60 - LOGIN_MARGIN))
        stop_hms=$(hms "$STOP_AT")
        say LOGIN_REQUIRED "[401] 연장이 로그인 없이 거절됐다 — 잠금은 아직 이 실행의 것이다. 명령은 그대로 두고 ${EXTEND_RETRY_S}초마다 다시 연장한다(토큰 파일을 다시 읽는다). $stop_hms 까지 못 이으면 명령을 끝내고 6. 할 일 = 다시 로그인(사람 /mcp → issue_script_token 으로 새 토큰) · $BODY" \
          "[401] extend refused without sign-in — the lock still belongs to this run. Leaving the command running and retrying the extend every ${EXTEND_RETRY_S}s (re-reading the token file). If not resumed by $stop_hms, the command is stopped with exit 6. To do = sign in again (a person runs /mcp → a new token from issue_script_token) · $BODY"
      fi
      [ "$(date +%s)" -lt "$STOP_AT" ] || login_lost
      ;;
    4??)
      say LOCK_LOST "[$CODE] $BODY"
      note "잠금을 잃었다 — 다른 에이전트가 이 머신을 쓰고 있을 수 있다. 내 명령(pid $CHILD)을 끝낸다." \
        "Lost the lock — another agent may be using this machine. Stopping my command (pid $CHILD)."
      RELEASED=1
      stop_child
      exit 6
      ;;
    *) : ;; # 허브에 못 닿음 — 잃은 게 아니다. EXTEND_RETRY_S 뒤에 다시
  esac
done
wait "$CHILD"
RC=$?
CHILD=''
# 푸는 것은 EXIT trap 하나가 한다(정상 종료·사용법 밖의 종료 모두 같은 길).
exit "$RC"
}
{ main "$@"; }
