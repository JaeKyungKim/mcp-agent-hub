#!/usr/bin/env bash
# 예행 기동 — 실행 폴더의 새 코드를 옆 포트·DB 사본으로 한 번 띄워 `/health` 가 그 커밋을 말하는지 보고 끈다.
# deploy-live.sh 가 **옛 허브를 멈추기 전에** 부른다.
#
# 왜: 10-12 06:32 배포 때 새 프로세스가 뜨는 데 19초가 걸려 허브가 약 24초 비었다(평소 기동 3초).
#     격리 재현(같은 커밋 · 배포 때와 같은 tsx 캐시 미스 11개)에서 코드·캐시는 원인이 아니었고, **그날 첫 node 적재만**
#     14.5초였다(이후 6회 모두 3.0초). 배포는 허브 기계가 대기 상태(Modern Standby)에서 깬 지 2분 뒤였고 그 사이
#     Defender 정의가 갱신돼 있었다 — 파일을 처음 읽는 비용이다(Defender 재검사인지 파일 캐시인지는 가르지 못했다).
#     Claude Code 2.1.325 이하는 거절되는 부재가 약 16초를 넘으면 늦게 붙거나 포기한다(test/reconnect 기준표 · 2.1.326+ 는
#     다음 툴 호출에 다시 붙는다) → 그 비용을 부재 밖에서 치른다.
#     덤: 새 코드가 아예 안 뜨면 라이브를 멈추기 **전에** 안다.
#
# 로그인 모드(11-09 · 리포트 #2211 중-5): 예행은 **라이브와 같은 로그인 모드**로 뜬다. 그 전엔 받는 주소(HUB_HOST)를 넘기지 않아
#     루프백 = 로그인 off 로만 떴다 — 라이브(LAN + HTTPS = session)에서만 도는 기동 길(MCP 로그인 길 · 키 폴더 · 일회용 코드 둘 ·
#     운영 토큰 · REST 관문 훅 — src/index.ts · src/api/index.ts startApiServer)을 예행이 안 거쳐, 그 코드를 바꾼 배포는 예행을 통과하고
#     라이브 재기동에서 멈출 수 있었다(종료 4). 실행 폴더 .env 는 pm2 설정(ecosystem.config.js)만 읽는다(src 에 .env 읽기 없음).
#   · 받는 주소 = pm2 가 라이브에 줄 값 — <env 폴더>/ecosystem.config.js 를 node 로 불러 mcp-hub 앱 env 의 HUB_HOST(그 파일이 .env 를
#     읽는다 — .env 해석을 셸에서 다시 짜지 않는다). 부르는 쪽 셸의 HUB_HOST 는 이어받지 않는다. 그 파일이 없거나 못 읽으면 넘기지
#     않는다(허브 기본 = 루프백 · 예전과 같다) + 까닭 한 줄. <env 폴더> = WARM_ENV_DIR(기본 <폴더>) — 의존성이 바뀐 배포는 옆 폴더
#     (git worktree 라 .env 가 없다)를 띄우므로 deploy-live 가 실행 폴더를 준다.
#   · 키 폴더(HUB_KEYS_DIR) = 늘 임시(<임시>/keys · 끝나면 함께 지운다) — session 길이 운영 토큰 · 첫 기기 코드를 새로 쓴다. 부르는 쪽
#     값은 버린다(진짜 키 폴더를 덮지 않게).
#   · HUB_DATA_DIR = 비운다 — 예행에서 그 값이 정하는 자리는 인증서뿐이다(DB · 보관소 · 미러 · 키는 칸마다 임시로 준다 · 칸이 늘
#     이긴다 — src/util/data-dir.ts). 인증서 자리는 대신 HUB_TLS_DIR 로 준다: ecosystem 이 HUB_DATA_DIR 를 넘기면 그 아래 tls/ 를
#     띄운 허브와 확인 curl 에 같이(라이브와 같은 인증서 · 같은 모드 — 11-13 · 그 전엔 그 자리를 잃었다) · 부르는 쪽 HUB_TLS_DIR 가 이긴다.
#   · 모드 줄 "예행 기동 모드: session|off|https_required|모름" — 기동 로그의 MCP 로그인 길 줄(src/util/log-events.ts hub.oauthRoutes ·
#     시험 ⑨ 가 진짜 로거로 만든 줄에 묶는다)에서 · 모름 = 그 줄을 모르는 옛 커밋. 실패할 때도 사유 위에 찍는다.
#   · REST 기동 실패 줄(code=rest.start_failed)이 보이면 시간 초과를 기다리지 않고 5 — MCP 만 살아 /health 가 영영 안 온다
#     (src/index.ts 가 startApiServer 의 실패를 기록만 한다).
#   · "LAN 에 열었는데 off 면 5"는 두지 않았다 — 루프백 판정(src/util/bind-host.ts isLoopbackHost)과 "LAN 이면 로그인" 정책(src/auth/mode.ts)을
#     셸에 한 벌 더 두게 되고, 갈라지면 모든 배포가 5 로 막힌다. 그 판정은 그 파일들의 시험이 지킨다.
#
# 사용: bash scripts/warm-boot.sh <폴더> <기대 커밋(짧은 해시)> <DB 원본>
#       bash scripts/warm-boot.sh --check        포트가 비었는지만 본다(deploy-live --dry-run 용)
#   DB 원본 = VACUUM INTO 사본(scripts/backup-db.ts 가 만든 것 — 닫힌 파일 · WAL 없음). **복사해서 띄운다** —
#   원본을 직접 띄우면 기동이 거기에 쓴다(백업 파일 직접 부팅 금지).
#   격리: 포트 WARM_PORT_MCP·WARM_PORT_API · 파일 보관소·미러·키 폴더 = 임시 폴더 · FEATURE_GUIDE_REPOS={} · HUB_TOKEN · HUB_DATA_DIR 없음.
# env: WARM_PORT_MCP(4190) · WARM_PORT_API(4191) · WARM_TIMEOUT_S(90) · WARM_ENV_DIR(<폴더> — ecosystem.config.js 를 읽을 폴더)
#      · WARM_HUB_HOST(시험용 — 있으면 ecosystem 대신 그 값 · 빈 값 = 넘기지 않음 = 루프백)
# 종료: 0 떴다(그 커밋) · 1 사용법·준비 실패(포트가 쓰이는 중 · DB 원본 없음 · 폴더 없음) · 5 안 떴다(죽음·REST 기동 실패·시간 초과·다른 커밋)
# 마지막 줄: 성공이면 "예행 기동: <ms>ms · <커밋>"(그 위 "예행 기동 스킴: https|http" · "예행 기동 길: bundle|tsx|모름" · "예행 기동 모드: …")
#           · 실패면 사유(그 위에 기동 로그 꼬리 · 모드 줄). 띄우기 전에 "예행 기동 받는 주소: …" 한 줄.
set -u
MCP_PORT="${WARM_PORT_MCP:-4190}"
API_PORT="${WARM_PORT_API:-4191}"
TIMEOUT_S="${WARM_TIMEOUT_S:-90}"

listening() { netstat -ano 2>/dev/null | grep -Eq "[:.]$1[[:space:]].*LISTENING"; }
ports_free() {
  local p busy=0
  for p in "$MCP_PORT" "$API_PORT"; do
    if listening "$p"; then echo "예행 포트 $p 가 쓰이는 중이다"; busy=1; fi
  done
  return $busy
}

if [ "${1:-}" = "--check" ]; then
  ports_free || exit 1
  echo "예행 포트 $MCP_PORT/$API_PORT 비어 있음"
  exit 0
fi

DIR="${1:-}"; EXPECT="${2:-}"; SRC_DB="${3:-}"
[ -n "$DIR" ] && [ -n "$EXPECT" ] && [ -n "$SRC_DB" ] || {
  echo "사용: warm-boot.sh <폴더> <기대 커밋> <DB 원본> | --check"; exit 1; }
case "$TIMEOUT_S" in '' | *[!0-9]* | 0) echo "WARM_TIMEOUT_S 는 양의 정수"; exit 1 ;; esac
[ -f "$DIR/start-server.js" ] || { echo "$DIR 에 start-server.js 가 없다"; exit 1; }
[ -f "$SRC_DB" ] || { echo "DB 원본 $SRC_DB 가 없다"; exit 1; }
ports_free || exit 1

# 허브 HTTPS(src/util/hub-tls.ts · 10-20): 띄운 허브는 제 자리의 인증서(HUB_TLS_DIR › 그 저장소 옆 mcphub-tls — HUB_DATA_DIR 는 비운다)를
# 읽어 HTTPS 로 뜰 수 있다 — 그 CA 로 https 를 먼저 묻고 안 되면 http. HUB_TLS_DIR 가 없으면 CA 후보 둘을 차례로(같으면 하나):
#   ① 띄우는 폴더 옆(띄운 허브의 기본 자리) — 11-09: 이것이 없던 때 worktree 의 이 스크립트로 실행 폴더를 띄우자 허브는 HTTPS 인데
#      curl 이 다른 자리의 CA 를 찾아(평문은 안내만) 90초 시간 초과였다(시험 ⑪)
#   ② 이 스크립트 저장소 옆(예전 길) — 묶은 판은 **묶은 소스 자리**의 인증서를 읽는다(test/live-bundle.test.ts ⑥ 은 이 저장소 소스로
#      묶은 판을 다른 폴더에서 띄운다 · 시험 ⑪-b). 배포는 개발 폴더 · 실행 폴더 · 옆 폴더가 형제라 둘이 같다.
# --ssl-no-revoke: 전환 배포 때 폐기 목록 주소(4001)는 옛 HTTP 허브라 목록이 없다 → Windows curl 이 실패한다(10-20 · 시험 ①-c).
if [ -n "${HUB_TLS_DIR:-}" ]; then CAS=("$HUB_TLS_DIR/ca.pem")
else
  CAS=("$(cd "$DIR/.." && pwd)/mcphub-tls/ca.pem")
  CA_OLD="$(cd "$(dirname "$0")/../.." && pwd)/mcphub-tls/ca.pem"
  [ "$CA_OLD" = "${CAS[0]}" ] || CAS+=("$CA_OLD")
fi

now_ms() { date +%s%3N; }
winpath() { cygpath -m "$1" 2>/dev/null || echo "$1"; }

# 받는 주소 — pm2 가 라이브에 줄 값(머리 "로그인 모드"). node 가 ecosystem.config.js 를 불러(그 파일이 옆 .env 를 읽는다)
# mcp-hub 앱 env 의 HUB_HOST · HUB_DATA_DIR 가 있나(1) 두 줄을 낸다 · 3 = mcp-hub 앱이 없다 · 4 = 못 읽었다(까닭 한 줄).
ENV_DIR="${WARM_ENV_DIR:-$DIR}"
ECO="$ENV_DIR/ecosystem.config.js"
ECO_JS='try{const p=require("path");const m=require(process.argv[1]);const a=((m&&m.apps)||[]).find((x)=>x&&x.name==="mcp-hub");if(!a)process.exit(3);const e=a.env||{};const d=String(e.HUB_DATA_DIR||"").trim();process.stdout.write(String(e.HUB_HOST||"")+"\n"+(d?p.resolve(a.cwd||p.dirname(process.argv[1]),d).replace(/\\/g,"/"):"")+"\n")}catch(e){process.stdout.write(String((e&&e.message)||e).split("\n")[0]+"\n");process.exit(4)}'
HOST=""; ECO_DATA=""
if [ "${WARM_HUB_HOST+set}" = set ]; then
  HOST="$WARM_HUB_HOST"; HOST_FROM="WARM_HUB_HOST"
  [ -n "$HOST" ] || HOST_FROM="WARM_HUB_HOST 가 비었다"
elif [ ! -f "$ECO" ]; then
  HOST_FROM="$ECO 가 없다"
else
  ECO_OUT=$(node -e "$ECO_JS" "$(winpath "$ECO")" 2> /dev/null)
  case $? in
    0)
      { IFS= read -r HOST; IFS= read -r ECO_DATA; } <<< "$ECO_OUT"
      if [ -n "$HOST" ]; then HOST_FROM="ecosystem.config.js 의 mcp-hub env(pm2 가 라이브에 주는 값)"
      else HOST_FROM="ecosystem.config.js 의 mcp-hub env 에 HUB_HOST 가 없다(그 커밋)"; fi
      [ -f "$ENV_DIR/.env" ] || HOST_FROM="$HOST_FROM · ⚠️ $ENV_DIR/.env 가 없다 — ecosystem 기본값이다"
      ;;
    3) HOST_FROM="$ECO 에 mcp-hub 앱이 없다" ;;
    *) HOST_FROM="$ECO 를 못 읽었다: $(printf '%s\n' "$ECO_OUT" | head -n 1)" ;;
  esac
fi
if [ -n "$HOST" ]; then echo "예행 기동 받는 주소: $HOST — $HOST_FROM"
else echo "예행 기동 받는 주소: 넘기지 않음(허브 기본 · 지금 코드는 루프백) — $HOST_FROM"; fi
# 인증서 자리 — ecosystem 이 HUB_DATA_DIR 를 넘기면 라이브 허브는 그 아래 tls/ 를 읽는다(src/util/data-dir.ts hubTlsDir) → 예행도 그 자리를
# 띄운 허브(HUB_TLS_DIR)와 확인 curl(CA)에 같이 준다(부르는 쪽 HUB_TLS_DIR 가 있으면 그것이 이긴다). 그 전엔 HUB_DATA_DIR 를 비우며 인증서
# 자리까지 잃어 예행이 라이브와 다른 모드 · 다른 CA 로 떴다(11-13 리포트 #2211 묶음 E 남은 위험). HUB_DATA_DIR 자체는 여전히 비운다(DB 등은 칸마다 임시).
WARM_TLS=""
if [ -z "${HUB_TLS_DIR:-}" ] && [ -n "$ECO_DATA" ]; then
  WARM_TLS="$ECO_DATA/tls"
  CAS=("$WARM_TLS/ca.pem")
  echo "예행 기동 인증서 자리: $WARM_TLS — ecosystem 의 HUB_DATA_DIR(라이브와 같게 · HUB_DATA_DIR 자체는 비운다)"
fi

WORK=$(mktemp -d) || { echo "임시 폴더를 못 만들었다"; exit 1; }
LOG="$WORK/boot.log"
PID=""

stop_boot() {
  [ -n "$PID" ] || return 0
  local w
  w=$(cat "/proc/$PID/winpid" 2>/dev/null)
  if [ -n "$w" ]; then taskkill //PID "$w" //T //F > /dev/null 2>&1; fi
  kill "$PID" 2> /dev/null
  wait "$PID" 2> /dev/null
  PID=""
  local _
  for _ in $(seq 1 50); do
    listening "$MCP_PORT" || listening "$API_PORT" || return 0
    sleep 0.2
  done
  echo "⚠️ 예행 프로세스를 끈 뒤에도 포트 $MCP_PORT/$API_PORT 가 열려 있다"
  return 1
}
cleanup() {
  stop_boot
  local _
  for _ in 1 2 3 4 5; do rm -rf "$WORK" 2> /dev/null && [ ! -e "$WORK" ] && return 0; sleep 0.5; done
}
trap cleanup EXIT
# 로그인 모드 — 기동 로그의 MCP 로그인 길 줄(src/util/log-events.ts hub.oauthRoutes: 켬 = session · "끔 — 로그인 모드 X" = X)
login_mode() {
  local m
  if grep -qF 'MCP 로그인(OAuth) 길: 켬' "$LOG" 2> /dev/null; then echo session; return; fi
  m=$(grep -oE 'MCP 로그인\(OAuth\) 길: 끔 — 로그인 모드 [a-z_]+' "$LOG" 2> /dev/null | head -n 1)
  if [ -n "$m" ]; then echo "${m##* }"; else echo 모름; fi
}
fail() {
  echo "--- 예행 기동 로그(끝 20줄) ---"
  tail -n 20 "$LOG" 2> /dev/null
  echo "예행 기동 모드: $(login_mode)"
  echo "예행 기동 실패: $1"
  exit 5
}

cp "$SRC_DB" "$WORK/hub.db" || { echo "DB 사본을 못 만들었다"; exit 1; }
mkdir -p "$WORK/files" "$WORK/repos"

T0=$(now_ms)
cd "$DIR" || exit 1
(
  # 부르는 쪽 셸의 값은 버린다 — 받는 주소는 위에서 고른 값만 · 키 폴더는 늘 임시(머리 "로그인 모드")
  unset HUB_TOKEN HUB_HOST HUB_DATA_DIR
  [ -z "$HOST" ] || export HUB_HOST="$HOST"
  [ -z "$WARM_TLS" ] || export HUB_TLS_DIR="$(winpath "$WARM_TLS")"
  export DB_PATH="$(winpath "$WORK/hub.db")" PORT_MCP="$MCP_PORT" PORT_API="$API_PORT" \
    HUB_FILES_DIR="$(winpath "$WORK/files")" FEATURE_GUIDE_CLONES_DIR="$(winpath "$WORK/repos")" \
    HUB_KEYS_DIR="$(winpath "$WORK/keys")" FEATURE_GUIDE_REPOS='{}'
  exec node start-server.js
) > "$LOG" 2>&1 &
PID=$!

DEADLINE=$(( T0 + TIMEOUT_S * 1000 ))
# 포트가 열린 뒤에만 /health 를 묻는다 — 닫힌 포트에 curl 하면 이 PC 에서 한 번에 약 1.1초(https → http 두 번 = 한 바퀴
# 약 2.4초)라 기동 시간이 실제보다 길게 찍혔다(10-22 실측 · netstat 은 약 0.1초).
while :; do
  body=''
  SCHEME=https
  if listening "$API_PORT"; then
    for ca in "${CAS[@]}"; do
      [ -f "$ca" ] || continue
      body=$(curl -s -m 1 --ssl-no-revoke --cacert "$ca" "https://127.0.0.1:$API_PORT/health" 2> /dev/null)
      [ -z "$body" ] || break
    done
    [ -n "$body" ] || { SCHEME=http; body=$(curl -s -m 1 "http://127.0.0.1:$API_PORT/health" 2> /dev/null); }
  fi
  if [ -n "$body" ]; then
    case "$body" in
      *"\"commit\":\"$EXPECT\""*) break ;;
      *'"commit":'*) fail "/health 가 다른 커밋을 말한다 — $body (기대 $EXPECT)" ;;
    esac
  fi
  kill -0 "$PID" 2> /dev/null || { PID=""; fail "프로세스가 떠 보기도 전에 죽었다"; }
  # REST 가 못 떴다 — 프로세스는 MCP 만으로 살아 있어 /health 가 영영 안 온다(문구 = src/util/log-events.ts rest.startFailed · 시험 ⑩)
  if grep -qF 'code=rest.start_failed' "$LOG" 2> /dev/null; then
    fail "REST 가 뜨지 못했다(기동 로그 rest.start_failed) — /health 가 오지 않는다"
  fi
  [ "$(now_ms)" -lt "$DEADLINE" ] || fail "${TIMEOUT_S}초 안에 /health 가 $EXPECT 를 말하지 않았다"
  sleep 0.1
done
MS=$(( $(now_ms) - T0 ))
stop_boot || exit 5
echo "예행 기동 스킴: $SCHEME"
BOOT_KIND=$(printf '%s' "$body" | grep -o '"boot":"[a-z]*"' | cut -d'"' -f4)
echo "예행 기동 길: ${BOOT_KIND:-모름}" # bundle = 묶은 판(src/boot/live-bundle.cjs) · tsx = 예전 길 · 모름 = boot 를 모르는 옛 커밋
echo "예행 기동 모드: $(login_mode)" # session = LAN + HTTPS(허브 PC 라이브) · off = 루프백 · https_required = LAN + 평문 · 모름 = 옛 커밋
echo "예행 기동: ${MS}ms · $EXPECT"
exit 0
