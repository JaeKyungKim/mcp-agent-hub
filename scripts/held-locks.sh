#!/usr/bin/env bash
# 라이브 허브가 지금 쥔 머신 잠금 — deploy-live.sh 가 재기동 **전에** 본다(2026-10-13 · docs/DESIGN-machine-lock-2.md §1).
#
# 왜: 2단계부터 MCP 툴로 잡은 잠금은 허브가 생존 신호(그 에이전트의 허브 호출 · 그 ID 로 부른 세션의 열린 스트림)로 늘린다. 그런데
#     재기동하면 MCP 세션이 전부 새로 열리고, 새 세션은 **그 ID 로 툴을 부르기 전까지 누구의 세션인지 모른다**(세션 신원은 툴 인자로
#     고정된다). 한 번 불러도 다시 붙을 때 툴이 간 세션과 창이 스트림을 쥔 세션이 갈리면 창의 스트림은 여전히 몰랐다(리포트 #2211 M1 ·
#     11-07 — 11-12 부터 허브가 결속 뒤 곧 끊긴 세션의 ID 를 같은 주소 · clientInfo 의 그 무렵 스트림에 넘긴다 · src/machines/signals.ts).
#     그래서 셸에서 긴 명령을 돌리며 툴을 안 부르는 쪽은 신호가 끊겨 유예(10분) 뒤 만료될 수 있다. 재기동 자체를 그때 안 하는 것이 대책이다.
#
# 사용: bash scripts/held-locks.sh [REST 주소 — 기본 https://127.0.0.1:4001(허브 인증서가 있으면) → http://127.0.0.1:4001]
#   https 주소면 HUB_CA(없으면 허브 인증서 자리의 ca.pem)로 확인한다(src/util/hub-tls.ts · 10-20) · 폐기 확인은 끈다
#   (--ssl-no-revoke — 자기 허브 확인 · 폐기 목록 주소가 아직 옛 허브일 수 있다 · test/warm-boot.test.ts ①-c·①-d).
#   인자 없이 부를 때의 포트 · 인증서 자리 = HELD_LOCKS_PORT · HUB_TLS_DIR(배포가 실행 폴더 설정에서 읽어 넘긴다) › 둘 다 없으면(손으로 부를 때)
#   실행 폴더(MCPHUB_LIVE_DIR · 없으면 저장소 옆 mcphub-live)의 설정 › 그것도 못 읽으면 4001 · 저장소 옆 mcphub-tls.
# 출력: 쥔 잠금마다 한 줄 "머신 · 모드 · 에이전트 · claim" + 줄이 있는 머신은 "머신 · 줄 N" · 실패면 까닭 한 줄
# 종료: 0 쥔 잠금 없음 · 6 있음 · **3 허브 없음**(그 포트에 아무도 없다 — curl 7) · **4 닿았지만 확인 못 함**(인증서 · HTTP 오류 ·
#       시간 초과 · 머신 목록이 아닌 응답)
#   ⭐ 3 과 4 를 가르는 까닭(2026-10-20 B1 · 백로그 #1219): 예전엔 모든 실패가 3 이었고 deploy-live.sh 는 3 이면 "허브가 이미
#   멈췄다면 세션도 끊겼다"며 재기동했다. 그 근거는 **허브가 없을 때만** 맞다 — CA 를 새로 만든 직후(옛 CA 인증서를 든 라이브에
#   새 CA 로 물음 → curl 60)에는 허브가 떠 있는데도 확인 못 함 → 재기동으로 넘어갔다(10-20 dry-run 실측). 이제 4 면 배포가 멈춘다.
#   https → http 로 다시 묻는 것은 **TLS 악수 실패(curl 35 = 평문 HTTP 허브)일 때만**이다 — 인증서 실패 뒤에 http 로 가면 HTTPS
#   허브의 평문 갈래가 426 안내를 주고, 그것이 "못 닿음"으로 둔갑했다.
# ⚠️ JSON 을 python·jq 없이 읽는다(이 기계엔 없다) — HolderView 의 앞 네 칸 순서(claimId·agentId·workspace·mode)에 기댄다.
#    그 순서가 바뀌면 test/held-locks.test.ts 가 진짜 허브에 대고 빨개진다.
#    글 칸은 이스케이프(\" · \\)째 읽는다 — ID 는 글자 검사 없이 만들어져 `\"` 가 들 수 있는데, 옛 [^"]* 는 거기서 끊겨 그 잠금을
#    안 셌다(쥔 잠금이 있는데 0 = 배포가 잇는다 · 11-13 리포트 #2211 하 2.2). 그리고 읽은 잠금 수가 응답의 "claimId": 수와 다르면
#    0 이 아니라 **4**(확인 못 함)다 — 모양이 바뀌어 못 읽은 잠금을 "없음"으로 세지 않는다.
set -u
# 손으로 부를 때 = 실행 폴더 설정(ecosystem.config.js + 그 .env)의 REST 포트 · 인증서 자리 — 배포와 같은 scripts/hub-env.cjs(리포트 #2211 운영 꼬리 ·
#   11-14 — 옛 판은 4001 · 저장소 옆 mcphub-tls 를 글자로 봐서 .env 가 PORT_API · HUB_DATA_DIR 를 바꾸면 다른 허브 · 인증서를 물었다) · 배포는 둘을 넘기므로
#   이 줄을 안 탄다(종료 코드 · 동작 그대로) · 시험 = test/held-locks-env.test.ts
[ -z "${1:-}${HELD_LOCKS_PORT:-}" ] && LIVE_ENV=$(node "$(dirname "$0")/hub-env.cjs" "${MCPHUB_LIVE_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/mcphub-live}/ecosystem.config.js" 2> /dev/null) && HELD_LOCKS_PORT=$(printf '%s\n' "$LIVE_ENV" | sed -n 's/^PORT_API=//p') && HUB_TLS_DIR=$(printf '%s\n' "$LIVE_ENV" | sed -n 's/^TLS=//p')
TLS_PEM="${HUB_TLS_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/mcphub-tls}/ca.pem"
PORT="${HELD_LOCKS_PORT:-4001}"
ERRF=$(mktemp)
trap 'rm -f "$ERRF"' EXIT
BODY=''
RC=0
fetch() { # fetch <REST 주소> — /machines 본문 → BODY · curl 종료 코드 → RC · curl 오류 문구 → $ERRF
  case "$1" in
    https://*) BODY=$(curl -s -S -f -m 5 --ssl-no-revoke --cacert "${HUB_CA:-$TLS_PEM}" "$1/machines" 2> "$ERRF") ;;
    *) BODY=$(curl -s -S -f -m 5 "$1/machines" 2> "$ERRF") ;;
  esac
  RC=$?
}
why() { # why <curl 종료 코드> — 까닭 한 줄
  case "$1" in
    7) echo "연결 거부 — 그 포트에 아무도 없다" ;;
    28) echo "시간 초과(5초) — 연결은 됐는데 답이 없다(멈춘 허브?)" ;;
    22) echo "HTTP 오류 — $(sed -E 's/^curl: \([0-9]+\) //' "$ERRF" | head -1)" ;;
    35) echo "TLS 악수 실패 — 평문 HTTP 허브인가" ;;
    51 | 53 | 54 | 58 | 59 | 60 | 66 | 77 | 80 | 82 | 83 | 90 | 91) echo "인증서 확인 실패(curl $1) — 허브는 떠 있다 · CA 가 다르다" ;;
    *) echo "curl $1 — $(head -1 "$ERRF")" ;;
  esac
}
unverified() { # unverified <주소> — 닿았지만 확인 못 함 → 4 (인증서 실패면 옛 CA 백업 후보를 알려만 준다 · 자동으로 쓰지 않는다)
  echo "허브 $1 에 닿았지만 쥔 잠금을 확인하지 못했다 — $(why "$RC")"
  case "$RC" in
    51 | 53 | 54 | 58 | 59 | 60 | 66 | 77 | 80 | 82 | 83 | 90 | 91)
      local old
      old=$(ls -1d "$(dirname "$TLS_PEM")".bak-*/ca.pem 2> /dev/null | sort | tail -1)
      if [ -n "$old" ] && [ -z "${HUB_CA:-}" ]; then # HUB_CA 를 직접 줬으면 이미 고른 것이다
        echo "  CA 를 새로 만든 직후면 라이브는 아직 옛 CA 인증서다 — 옛 CA 후보: $old"
        echo "  → HUB_CA=$old bash scripts/held-locks.sh https://127.0.0.1:$PORT  (배포면 HUB_CA=$old DEPLOY_HUB_REST=https://127.0.0.1:$PORT 를 붙인다)"
      fi
      ;;
  esac
  exit 4
}
absent() { # absent <주소> — 그 포트에 아무도 없다 → 3
  echo "허브 $1 가 없다 — $(why "$RC") · 쥔 잠금을 확인하지 못했다(허브가 멈췄다면 세션도 이미 끊겼다)"
  exit 3
}

if [ -n "${1:-}" ]; then
  BASE="$1"
  fetch "$BASE"
  [ "$RC" = 0 ] || { [ "$RC" = 7 ] && absent "$BASE"; unverified "$BASE"; }
else
  BASE=''
  if [ -f "$TLS_PEM" ]; then
    fetch "https://127.0.0.1:$PORT"
    case "$RC" in
      0) BASE="https://127.0.0.1:$PORT" ;;
      7) absent "127.0.0.1:$PORT" ;;
      35) ;; # 평문 HTTP 허브(HTTPS 전환 배포 — 옛 허브는 HTTP) → 아래 http 로
      *) unverified "https://127.0.0.1:$PORT" ;;
    esac
  fi
  if [ -z "$BASE" ]; then
    BASE="http://127.0.0.1:$PORT"
    fetch "$BASE"
    [ "$RC" = 0 ] || { [ "$RC" = 7 ] && absent "$BASE"; unverified "$BASE"; }
  fi
fi
body="$BODY"
case "$body" in
  *'"machines":['*) ;;
  *) echo "허브 $BASE 에 닿았지만 응답 모양이 다르다(머신 목록이 아니다): ${body:0:120}"; exit 4 ;;
esac
held=0
machine=""
# JSON 글 하나 — 이스케이프째(머리 ⚠️). 값 안에서는 따옴표가 늘 \" 라 아래 ","agentId":" 같은 칸 사이 글은 값 안에 못 생긴다.
S='"([^"\\]|\\.)*"'
while IFS= read -r tok; do
  case "$tok" in
    '"name":"'*)
      machine=${tok#'"name":"'}; machine=${machine%'"'} ;;
    '"claimId":"'*)
      rest=${tok#'"claimId":"'}
      claim=${rest%%'","agentId":"'*}
      rest=${rest#*'","agentId":"'}
      agent=${rest%%'","workspace":"'*}
      rest=${rest#*'","mode":"'}
      mode=${rest%'"'}
      echo "쥔 잠금: $machine · $mode · $agent · $claim"
      held=$((held + 1)) ;;
    '"queueLength":'*)
      n=${tok#'"queueLength":'}
      [ "$n" != 0 ] && echo "줄: $machine · $n" ;;
  esac
done < <(printf '%s' "$body" | grep -oE "\"name\":$S|\"claimId\":$S,\"agentId\":$S,\"workspace\":$S,\"mode\":$S|\"queueLength\":[0-9]+")
keys=$(printf '%s' "$body" | grep -o '"claimId":' | wc -l | tr -d ' ')
if [ "$held" != "$keys" ]; then
  echo "허브 $BASE 에 닿았지만 쥔 잠금을 다 읽지 못했다 — 응답의 잠금 ${keys}개 중 ${held}개(칸 순서 · 모양이 바뀌었나) · 쥔 잠금을 확인하지 못했다"
  exit 4
fi
[ "$held" = 0 ] && { echo "쥔 잠금 없음"; exit 0; }
exit 6
