#!/usr/bin/env bash
# wait-inbox.sh — 새 메시지가 올 때까지 기다린다. MCP Agent Hub 가 권하는 스크립트다.
#   받기: curl -fsS __HUB_REST_BASE__/scripts/wait-inbox.sh -o wait-inbox.sh
#
# 하는 일: 허브 받은편지함의 개수(GET <허브>/agents/<ID>/inbox — 개수만 답하고 쓰기·읽음 처리·MCP 세션이 없다)를
# 간격초마다 보다가, 안 읽은 메시지가 1건 이상이면 끝난다. 끝나면 MCP 툴 read_messages(기본 모드)로 받아 처리하고
# 이 스크립트를 다시 띄운다. read_messages 를 반복해서 부르는 것보다 허브에 훨씬 가볍다.
#
# 사용: bash wait-inbox.sh <내 에이전트 ID> [간격초=30] [최대초=7000]
#   백그라운드로 띄우고 끝나기를 기다린다. 허브 주소는 받은 곳으로 채워져 있다 — 바꾸려면 HUB=http://<허브>:4001
#
# 로그인 머리: 에이전트가 MCP issue_script_token 으로 받아 둔 ~/.claude/hub-script-token(짝지은 머신이면 ~/.claude/mcphub-device-token ·
#   다른 자리는 HUB_TOKEN_FILE=<파일>)이 있으면 부를 때마다 읽어 Authorization: Bearer 로 싣는다 — 0600 임시 머리 파일(curl -H @파일 ·
#   부른 뒤 지움 · 명령 인자 · 출력에 토큰 0 · run-on-machine.sh 와 같은 길). 없으면 머리 없이. 로그인이 켜진 허브(계정이 있는
#   HTTPS 허브)는 이 주소에도 토큰을 요구한다(사람 로그인 3단계 ② · 11-23 — 그 전 11-20 ~ 22 는 세기만). 머리가 없거나 로그인이
#   끝났으면 401 — 다시 해도 풀리지 않으니 세지 않고 바로 5 로 끝난다(옛 판은 일반 실패로 세어 20번 뒤 3 "허브 상태 확인"이라 했다).
#   로그인을 요구하지 않는 허브(루프백 · 평문 · 계정 0개)는 머리 없이도 그대로 된다.
#   한 기기가 허브 여럿이면 토큰도 허브마다(11-28): 설정 스크립트가 허브별로 둔 허브(그 기기에 나중에 더한 허브)는
#   ~/.claude/mcphub-ca.d/<이름표>.script-token › .device-token 만 싣는다 — 첫 허브의 옛 한 파일을 다른 허브에 보내지 않는다(아래 "토큰을 고르는 자리").
#
# 종료 코드 — 다음에 할 일:
#   0  NEW              새 메시지가 있다 → read_messages 로 받는다 → 다시 띄운다
#   2  TIMEOUT          최대초 동안 없었다 → 다시 띄운다
#   3  HUB_UNREACHABLE  연속 실패(연결 실패·5xx · 기본 20회) → 허브 상태를 확인한다
#   4  BAD_AGENT        404 = 그런 에이전트가 없다(ID 오타·미등록) → ID 를 고친다(다시 띄워도 안 된다)
#   5  LOGIN_REQUIRED   401 = 토큰이 없거나 그 기기의 로그인이 끝났다 → 사람이 그 기기에서 /mcp 로 다시 로그인하고
#                       토큰을 다시 받는다(다시 띄워도 안 된다 · 할 일은 허브 응답 본문에)
#   1  사용법 오류(간격초 0 포함) · curl 없음 · 허브 주소 없음 · HTTPS 허브인데 인증서 파일 없음 · HTTPS 허브를 http 주소로 부름(426) → 메시지대로 고친다(다시 띄워도 안 된다)
# 마지막 줄 하나만 표준 출력에 찍는다: "<결과> <시각> <허브 응답>".
# 글 언어(다국어 3단계): 사람이 읽는 알림(표준 오류)은 한국어 · 영어 둘 — 허브가 내줄 때 고른다(받는 주소의 ?lang=ko|en › 허브 언어) ·
#   HUB_SCRIPT_LANG=ko|en 이 이긴다 · 허브에서 안 받은 사본(플러그인 사본 등 — 자리표 그대로)은 영어. 종료 코드 · 표준 출력의 줄(결과 태그 ·
#   시각 · 허브 응답)은 언어와 상관없이 같다.
#
# ⚠️ 받을 때 read_messages 를 last_n 으로 부르면(mark_read 없이) 읽음 처리가 안 돼 pending 이 그대로다 — 다시 띄우자마자
#    NEW 로 끝난다. 기본 모드로 받는다.
# ⚠️ 404 와 일시 오류를 가르는 것은 HTTP 상태다. 본문의 "error" 칸으로 가르면 허브의 일반 오류(5xx)도 BAD_AGENT 가 된다.
#    반대로 404 를 "0건" 으로 읽으면 없는 ID 로 영원히 기다린다.
# 종료 코드는 에이전트들이 먼저 쓰던 wait_inbox.sh(proj-x → team_a sims-a)를 따랐다. 정본은 허브 저장소의
# src/agent-scripts/ 다 — 고칠 일이 생기면 거기를 고치고 다시 받는다(사본은 갈라진다).
# ⛔ 잘림 방지(#1117 ⑦): 본문 전체를 main 으로 감싸 맨 끝 줄에서만 부른다 — 받다가 끊긴 파일은 main 이 닫히지 않거나
#    불리지 않아 아무것도 실행하지 않는다(test/agent-scripts.test.ts ⑤). 부르는 줄은 { …; } 묶음이다 — `main` 까지만 받아져도
#    인자 없이 돌지 않게(닫는 } 까지 읽어야 실행된다). 본문은 들여쓰지 않았다(heredoc 내용이 바뀌지 않게).
main() {
set -u
LC_ALL=C
export LC_ALL

AGENT="${1:-}"
INTERVAL="${2:-30}"
MAX="${3:-7000}"
MAX_FAILS="${WAIT_INBOX_MAX_FAILS:-20}"
HUB="${HUB:-__HUB_REST_BASE__}"
# HTTPS 허브(자체 서명 인증서 — 허브의 src/util/hub-tls.ts)면 그 인증서로 확인한다:
#   HUB_CA → NODE_EXTRA_CA_CERTS(Claude Code 설정과 같은 파일) → ~/.claude/mcphub-ca.pem
CA=''
case "$HUB" in https://*) CA="${HUB_CA:-${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}}" ;; esac
NL='
'
# 사람이 읽는 글의 언어(머리 주석 "글 언어") — 허브가 내줄 때 아래 자리를 ko · en 으로 바꾼다 · 안 바뀐 사본은 영어
MSG_LANG='__HUB_LANG__'
case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac
[ "$MSG_LANG" = ko ] || MSG_LANG=en
# note '<한국어>' '<영어>' — 고른 언어로 한 줄(표준 오류)
note() { if [ "$MSG_LANG" = ko ]; then echo "$1" >&2; else echo "$2" >&2; fi; }

usage() {
  note "사용: bash wait-inbox.sh <내 에이전트 ID> [간격초=30] [최대초=7000]" \
    "Usage: bash wait-inbox.sh <your agent ID> [interval_s=30] [max_s=7000]"
  exit 1
}
[ -n "$AGENT" ] || usage
case "$INTERVAL" in '' | . | *[!0-9.]* | *.*.*) usage ;; esac
case "$INTERVAL" in *[1-9]*) ;; *) usage ;; esac # 0 · 0.0 = 쉬지 않고 허브를 친다(11-13 리포트 #2211 하 8.7)
case "$MAX" in '' | *[!0-9]*) usage ;; esac
case "$MAX_FAILS" in '' | *[!0-9]* | 0) usage ;; esac
case "$HUB" in
  __HUB_*__)
    note "허브 주소가 없다 — 허브에서 받거나(GET <허브>/scripts/wait-inbox.sh) HUB=http://<허브>:4001 로 준다" \
      "No hub address — download this script from the hub (GET <hub>/scripts/wait-inbox.sh) or set HUB=http://<hub>:4001"
    exit 1
    ;;
esac
command -v curl >/dev/null 2>&1 || {
  note "curl 이 없다 — 이 스크립트는 curl 로 허브를 부른다" \
    "curl not found — this script calls the hub with curl"
  exit 1
}
if [ -n "$CA" ] && [ ! -f "$CA" ]; then
  # 1(설정) — 3 은 "허브에 못 닿음 → 허브 상태를 확인"이라 허브는 멀쩡한데 다시 띄우기만 되풀이한다(11-13 리포트 #2211 하 8.5)
  note "HTTPS 허브인데 허브 인증서 파일이 없다: $CA — 받아 두거나(설정 스크립트) HUB_CA=<파일> 로 준다" \
    "HTTPS hub but the hub certificate file is missing: $CA — get it (setup script) or set HUB_CA=<file>"
  exit 1
fi

# 주소에 넣을 수 있게 ID 를 바이트 단위로 인코딩한다(허브의 encodeURIComponent 와 같은 결과 — 공백·# 등이 든 ID).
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
URL="$HUB/agents/$(urlenc "$AGENT")/inbox"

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

# 로그인 머리(머리 주석) — 부를 때마다 토큰 파일을 읽어 0600 머리 파일로(printf 는 셸 안이라 토큰이 명령 인자에 안 남는다) ·
# 토큰이 없으면 AUTH_HDR 은 빈 글(머리 없이) · 머리 파일은 부른 뒤 지우고 자리(AUTH_DIR)는 끝날 때(trap) 지운다.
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
trap auth_cleanup EXIT

end=$((SECONDS + MAX))
fails=0
body=''
last=''
while [ "$SECONDS" -lt "$end" ]; do
  auth_header
  out=$(curl -s --max-time 5 ${CA:+--cacert "$CA"} ${AUTH_HDR:+-H "@$AUTH_HDR"} -w "\n%{http_code}" "$URL")
  [ -n "$AUTH_HDR" ] && rm -f "$AUTH_HDR"
  code=${out##*"$NL"}
  body=${out%"$NL"*}
  case "$code" in
    200)
      pending=''
      case "$body" in
        *'"pending":'[0-9]*)
          pending=${body#*'"pending":'}
          pending=${pending%%[!0-9]*}
          ;;
      esac
      if [ -n "$pending" ]; then
        fails=0
        if [ "$pending" -ge 1 ]; then
          echo "NEW $(date '+%H:%M:%S') $body"
          exit 0
        fi
      else
        fails=$((fails + 1))
        last="[200] $body"
      fi
      ;;
    401)
      echo "LOGIN_REQUIRED $(date '+%H:%M:%S') $body"
      exit 5
      ;;
    404)
      echo "BAD_AGENT $(date '+%H:%M:%S') $body"
      exit 4
      ;;
    426)
      # the hub has moved to HTTPS: this http address only gets a guide (no data), so retrying cannot help → 1 at once
      note "허브가 HTTPS 로 바뀌었다(426) — HUB=${HUB/#http:/https:} 로 준다 · 허브 인증서 = 설정 스크립트가 둔 ~/.claude/mcphub-ca.pem(또는 HUB_CA=<파일>)" \
        "The hub has moved to HTTPS (426) — set HUB=${HUB/#http:/https:} · hub certificate = ~/.claude/mcphub-ca.pem from the setup script (or HUB_CA=<file>)"
      exit 1
      ;;
    *)
      fails=$((fails + 1))
      last="[$code] $body"
      ;;
  esac
  if [ "$fails" -ge "$MAX_FAILS" ]; then
    echo "HUB_UNREACHABLE $(date '+%H:%M:%S') last=$last"
    exit 3
  fi
  sleep "$INTERVAL"
done
echo "TIMEOUT $(date '+%H:%M:%S') $body"
exit 2
}
{ main "$@"; }
