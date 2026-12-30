#!/usr/bin/env bash
# 실행 전용 폴더로 배포한다 (2026-10-11 · 소유자 결정).
#
# 왜: pm2 가 개발 폴더를 그대로 띄우면 **다시 뜨는 순간 디스크에 있는 코드가 돈다** — 커밋하지 않은 수정까지.
#     10-11 07:20 허브 기계가 절전에서 깨어날 때 pm2 가 새로 떠서, 배포를 보류했던 두 묶음이 그대로 라이브가 됐다.
#     그래서 pm2 는 배포한 커밋에 고정된 폴더(`git worktree add --detach` — 브랜치를 만들지 않는다)를 띄우고,
#     개발은 이 폴더에서 한다. 배포 = 실행 폴더를 새 커밋으로 옮기고 재기동하는 것이다.
#
# 데이터·로그는 개발 폴더 자리를 그대로 쓴다 — 실행 폴더의 .env 가 DB_PATH·LOG_DIR·FEATURE_GUIDE_REPOS 를 준다
# (ecosystem.config.js 머리). 실행 폴더 .env 에는 HUB_TOKEN 이 없다(소유자 결정 — 꺼진 채 유지 · 값이 있으면 이 스크립트가 멈춘다).
#
# 실행 폴더 허브의 설정(11-12 · 리포트 #2211 03 절): 포트 · 인증서 자리 · DB · HUB_TOKEN 여부 = scripts/hub-env.cjs 가 **실행 폴더의
# ecosystem.config.js(+ 그 .env)를 불러** 읽은 값 — pm2 가 허브에 주는 값 그대로다. 예전엔 4000 · 4001 · 저장소 옆 mcphub-tls ·
# ./hub.db 를 글자로 봐서 .env 로 바꿀 수 있게 된 자리(PORT_* · HUB_DATA_DIR · DB_PATH)를 안 따랐다(지금 실행 폴더 .env 에는 그 키가 없어 잠복).
# 인증서 자리는 부르는 쪽 HUB_TLS_DIR 가 덮는다(예전과 같다).
#
# 예행 기동(10-12 · scripts/warm-boot.sh): 옛 허브를 멈추기 **전에** 실행 폴더의 새 코드를 옆 포트(4190/4191)·DB 사본
# (방금 만든 백업)으로 한 번 띄워 /health 가 그 커밋을 말하는지 보고 끈다. 파일을 처음 읽는 비용(10-12 06:32 배포 때
# 기동 19초 · 평소 3초)을 부재 밖에서 치르고, 새 코드가 아예 안 뜨면 라이브를 멈추기 전에 안다 — 그때는 실행 폴더를
# 옛 커밋으로 되돌리고 5 로 끝난다(라이브는 옛 코드 그대로 돈다).
# 11-09(리포트 #2211 중-5): 예행은 라이브와 같은 로그인 모드로 뜬다 — 받는 주소를 실행 폴더의 ecosystem.config.js(+ 그 .env)에서
# 읽게 WARM_ENV_DIR="$LIVE" 를 준다(의존성 배포는 옆 폴더를 띄우는데 거기엔 .env 가 없다) · 키 폴더는 예행의 임시 폴더.
# 예행이 찍은 모드(session|off|https_required|모름)를 재기동 줄에 싣는다.
#
# 쥔 잠금(10-13 · 머신 잠금 2단계 · scripts/held-locks.sh): 재기동이 필요한 배포는 라이브 허브가 **머신 잠금을 쥐고 있으면
# 멈춘다**. MCP 툴로 잡은 잠금은 허브가 그 에이전트의 허브 호출(생존 신호)로 늘리는데, 재기동 뒤 새 세션은 툴을 한 번
# 부르기 전까지 누구 것인지 몰라 신호가 끊긴다 — 셸에서 긴 명령을 돌리는 쪽은 유예 10분 뒤 잠금을 잃는다.
# 넘기려면 --allow-held(쥔 쪽과 합의했을 때). **허브가 없으면**(held-locks 3 — 그 포트에 아무도 없다) 경고만 하고 잇는다 — 그때
# 세션은 이미 끊겼다. **허브는 떠 있는데 잠금을 확인 못 하면**(held-locks 4 — 인증서 · HTTP 오류 · 시간 초과 · 응답 모양) 멈춘다(7) —
# 예전엔 이것도 "못 닿음"으로 잇다가 CA 교체 직후 잠금을 확인 못 한 채 재기동으로 넘어갔다(10-20 B1). 넘기려면 --allow-unverified.
# held-locks 에는 실행 폴더 설정의 REST 포트(HELD_LOCKS_PORT) · 인증서 자리(HUB_TLS_DIR)를 준다.
#
# 묶은 판(10-22 · src/boot/live-bundle.cjs): 체크아웃 뒤 실행 폴더에서 그 커밋을 한 파일로 묶는다(node_modules/.cache/hub-bundle)
# — start-server.js 가 도장이 맞으면 그것을 싣는다(기동 3.7~4.0초 → 1.0~1.2초 · 배포 부재가 그만큼 준다). 예행 기동보다 **앞**이라
# 예행 기동이 묶은 판을 그대로 확인한다. 묶기에 실패하면 낡은 판을 지우고 잇는다(tsx = 예전 길 · 느릴 뿐).
# 묶은 판이 뜨기는 하는데 이상하면 --no-bundle(지우고 tsx 로).
#
# 의존성(10-28 · scripts/stage-deps.sh): package-lock 의 의존성이 바뀌면(판 번호만 바뀐 것은 아니다 — deps_changed) 실행 폴더에서 `npm ci` 를 **돌지 않는다** — Windows 는 떠 있는 허브가
# 올린 네이티브 모듈을 못 지우게 해 npm 이 EPERM 으로 멈추고 그 사이 node_modules 를 반쯤 지운다(10-28 da26b38 · 최상위 16개만 남음).
# 대신 그 커밋의 옆 폴더(worktree · 같은 드라이브)에서 npm ci → 예행 기동은 그 폴더(새 코드 + 새 의존성 · tsx) → pm2 stop 뒤 이름
# 바꾸기로 바꿔 끼우고 start(이번 기동은 tsx) → 묶은 판은 바꿔 낀 실행 폴더에서 만들어 예행 기동으로 확인(안 되면 지운다 — 다음 기동 tsx).
# hub-ui 의 lock 이 바뀌면 hub-ui 를 멈춘 동안 바꿔 끼우고 빌드한 뒤 다시 띄운다(그때만 배포가 hub-ui 를 띄운다). 옆 폴더 · 옛 것은 성공하면 치운다.
#
# 다시 돌리기 · 진행 표(11-12 · 리포트 #2211 중-4): 예전엔 바뀐 것을 실행 폴더 HEAD 로만 쟀는데 체크아웃이 재기동 · UI 빌드 · 바꿔
# 끼우기보다 앞이라, 그 뒤에서 실패(4 · 1)한 배포를 같은 커밋으로 다시 돌리면 "바뀐 것 없음 · 완료"였다 — 허브는 내려간 채 · 옛 dist ·
# 새 코드 + 옛 node_modules 로 남았다. 이제 셋을 본다:
#   ① 진행 표 <실행 폴더>.deploy(실행 폴더 밖 · 배포 전 커밋 · 목표) — 체크아웃 직전에 쓰고 끝까지 가야 지운다. 남아 있으면 다음 배포가
#      바뀐 것을 **그 배포 전 커밋부터** 잰다(되돌린 실패 — 5 · 옆 폴더 준비 실패 1 · 바꿔 끼우기 실패 4 — 는 시작 때로 돌려 둔다).
#   ② pm2 의 mcp-hub 가 멈춰 있으면(stopped · errored = pid 0) 끌 것 없이 띄운다(포트가 비었을 때만).
#   ③ /health 의 commit 이 목표와 코드(src · start-server.js · package*)가 다르면 재기동 — 문서 · scripts 만 바뀐 배포 뒤 /health 가 옛
#      커밋인 것(다음 기동까지 · 정상)은 코드가 같아 재기동으로 보지 않는다. 거꾸로 허브가 이미 목표를 돌리고(멈추지 않았고 · 루트 의존성이
#      그대로) 진행 표 때문에만 재기동이 걸렸으면 건너뛴다(UI 빌드만 남은 재실행).
#   백업 이름이 이미 있으면(같은 커밋 재실행 · --restart) -r<시각> 을 붙인다.
# 동시 배포(11-12 · 03 절): 잠금 = <실행 폴더>.deploy.lock(폴더 · 안에 pid) — 그 pid 가 살아 있으면 1 · 죽었으면 남은 잠금을 넘겨받는다.
#   --dry-run 도 잡는다(돌고 있는 배포의 중간 상태를 검사로 보이지 않게). 끝날 때(성공 · 실패) 지운다.
# pm2 가 띄우는 것(11-12 · 리포트 #2211 중-6): pm2 의 mcp-hub 가 실행 폴더가 아닌 곳을 띄우거나 env 에 HUB_TOKEN 값이 실렸으면 멈춘다(1) —
#   개발 폴더 · worktree 의 ecosystem 으로 `pm2 start` 한 흔적이다(같은 이름 앱이면 pm2 는 그 파일의 env 로 라이브를 다시 띄운다 ·
#   없으면 그 폴더를 새로 띄운다). 막음은 ecosystem.config.js 머리(pm2 가 읽을 때 실행 폴더가 아니면 던진다)가 먼저 한다 — 여기는 지난 일의 확인.
# ecosystem 이 바뀐 배포(11-12): 옛 · 새 판을 실행 폴더 .env 와 함께 같은 임시 폴더에서 풀어(scripts/hub-env.cjs --apps) pm2 에 실릴 앱
#   설정이 같으면 잇는다(주석 · 가드만 바뀐 판) · 다르거나 못 풀면 3(env 는 pm2 delete + start 로만 바뀐다).
# --migrated(11-12 · 03 절): 라이브 DB(실행 폴더 설정의 DB)의 원장(_migrations)에 새 drizzle/*.sql 이 **모두** 있어야 잇는다(읽기 전용) —
#   빠지면 무엇이 빠졌는지와 함께 2. worktree 에서 적용하고 --migrated 로 배포하면 라이브 DB 에 표가 없던 함정을 막는다.
#
# 대시보드 운영 서버(11-26 · ADR-005 D8 · hub-ui/ui-server.ts): 그 서버가 **뜰 때만** 읽는 파일(목록 = hub-ui/ui-server-files.txt — 목표 커밋의
#   것 · 없으면 바탕의 것)이 바뀌면 경고 한 줄 — 배포는 UI 만 빌드하고 hub-ui 를 다시 띄우지 않는다(src 쪽이면 허브는 재기동되지만 hub-ui 는
#   그대로). 멈추지 않는다(종료 코드 그대로) · 띄우기는 손으로(pm2 delete hub-ui → pm2 start <실행 폴더>/ecosystem.config.js --only hub-ui →
#   pm2 save) · --dry-run 에도 찍는다 · hub-ui 의존성을 바꿔 끼우는 배포는 hub-ui 를 다시 띄우니 그 말만.
# 처음 한 번(실행 폴더 만들기 — 이 스크립트는 있는 실행 폴더를 새 커밋으로 옮길 뿐이다):
#   ① git worktree add --detach <실행 폴더> <커밋>   (기본 자리 = 저장소 옆 mcphub-live · MCPHUB_LIVE_DIR 로 바꾼다)
#   ② 실행 폴더 .env — 허브가 쓸 자리 · 받는 주소(DB_PATH · LOG_DIR · HUB_HOST 들 · 뜻 = ecosystem.config.js 머리) · HUB_TOKEN 은 넣지 않는다
#   ③ 실행 폴더에서 npm ci → npm --prefix hub-ui ci → npm --prefix hub-ui run build
#   ④ pm2 start <실행 폴더>/ecosystem.config.js → /health 의 commit 이 그 커밋인지 → pm2 save(재부팅 · 절전 복귀 뒤 같은 앱)
#   그 뒤 배포는 이 스크립트로. pm2 에 실린 앱 설정(env)은 pm2 delete <앱> → pm2 start <실행 폴더>/ecosystem.config.js --only <앱> →
#   pm2 save 로만 바뀐다(⛔ pm2 restart · stop · start 는 옛 env 그대로).
# 사용: bash scripts/deploy-live.sh <커밋> [--migrated] [--dry-run] [--allow-held] [--allow-unverified] [--restart] [--no-bundle]
#   --migrated  새 drizzle/*.sql 이 있을 때 — 백업과 apply-sql(DB_PATH=<라이브 DB>)을 먼저 한 뒤 이 표시로 다시 부른다(원장을 확인한다)
#   --dry-run   검사만(백업·체크아웃·예행 기동·재기동·빌드를 하지 않는다 — 예행 포트가 비었는지·쥔 잠금·pm2 상태·/health 는 본다)
#   --allow-held  쥔 머신 잠금이 있어도 재기동한다
#   --allow-unverified  쥔 잠금을 확인하지 못해도(허브는 떠 있다) 재기동한다 — 멈춘 허브를 배포로 살릴 때 · 까닭을 고칠 수 없을 때만
#   --restart   코드가 그대로여도 허브를 다시 띄운다 — **인증서를 바꿨을 때**(make-hub-tls --force · --renew-server · 허브는 기동 때만
#               인증서를 읽는다). 예행 기동 · 백업 · 쥔 잠금 확인은 같다 · 같은 커밋이면 백업 이름에 -r<시각>을 붙인다(이미 있으니).
#               대시보드(hub-ui)는 따로 다시 띄운다(위 '대시보드 운영 서버')
#   --no-bundle 묶은 판을 만들지 않고 지운다 — 다음 기동은 tsx(예전 길)
# pm2 데몬(12-07 · 백로그 §07 배포 게이트 · 리포트 #3673 08 절): Windows 에서 데몬이 없을 때 부르는 아무 pm2 명령은 그 셸에 데몬을 새로 띄운다 —
#   데스크톱 앱 셸이면 앱을 다시 켤 때 허브째 꺼진다(12-05 약 2시간). 그래서 pm2 를 처음 부르기 전에 데몬 프로세스(node … Daemon.js)를 보고
#   없으면 1(라이브 무변경 · 로그온 명령 안내). 보는 법 = PowerShell Get-CimInstance · 못 보면(PowerShell 없음 · 오류) 경고만 하고 잇는다 ·
#   Windows 밖은 보지 않는다. 시험 = HUB_DEPLOY_PM2_DAEMON_CMD(데몬 수를 찍는 sh 명령 — 이 PC 의 진짜 데몬 · CI 러너의 데몬 없음에 기대지 않게).
#   띄우기 = 앱 바깥에서 로그온 명령으로 — 로그온 때 데몬을 띄우는 명령(pm2-windows-startup 이면 사용자 Run 키 PM2)을 WMI 로(PowerShell):
#     Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run').PM2 }
#   확인 = 데몬 프로세스(node … Daemon.js)의 부모가 앱이 아니다 · /health. 앱 안에 이미 떴으면 pm2 kill(허브가 내려간다) 뒤 곧바로 위 명령.
# 종료: 0 성공 · 1 사용법·검사 실패(라이브 무변경 — 다른 배포 · HUB_TOKEN · pm2 앱 자리 · pm2 데몬 없음 포함) — ⚠️ 단 재기동 **뒤** 대시보드 단계(hub-ui
#       의존성 바꿔 끼우기 · UI 빌드)의 실패도 1 이다: 허브는 이미 배포됐다(줄이 말한다 · 진행 표가 남아 같은 명령이 거기부터 · 11-13 리포트
#       #2211 하 8.5 — 코드를 새 번호로 가르지 않고 머리를 맞췄다) · 2 새 마이그레이션(먼저 적용 · --migrated 인데
#       원장에 빠짐) · 3 ecosystem 이 pm2 에 실을 앱 설정을 바꿈(pm2 delete+start 필요) · 4 재기동 확인 실패(진행 표가 남는다 — 고치고 같은 명령)
#       · 5 예행 기동 실패(라이브 무변경 · 실행 폴더 되돌림) · 6 쥔 머신 잠금이 있다(라이브 무변경 · --allow-held 로 넘긴다)
#       · 7 쥔 잠금을 확인하지 못했다 — 허브는 떠 있다(라이브 무변경 · 까닭을 고치거나 --allow-unverified 로 넘긴다)
# ⛔ pm2 restart 는 쓰지 않는다(10-06 허브가 둘 떴다) — stop → 옛 pid 소멸·포트 비움 확인 → start.
set -u
REPO="$(cd "$(dirname "$0")/.." && pwd)"
winpath() { cygpath -m "$1" 2> /dev/null || printf '%s' "$1"; }
LIVE="${MCPHUB_LIVE_DIR:-$(dirname "$REPO")/mcphub-live}"
LIVE="${LIVE%/}" # 진행 표 · 잠금(<실행 폴더>.deploy*)이 실행 폴더 **옆**에 생기게(끝 슬래시면 안쪽이 돼 실행 폴더가 dirty 가 된다)
TARGET=""
MIGRATED=0
DRY=0
ALLOW_HELD=0
ALLOW_UNVERIFIED=0
FORCE_RESTART=0
NO_BUNDLE=0
for a in "$@"; do
  case "$a" in
    --migrated) MIGRATED=1 ;;
    --dry-run) DRY=1 ;;
    --allow-held) ALLOW_HELD=1 ;;
    --allow-unverified) ALLOW_UNVERIFIED=1 ;;
    --restart) FORCE_RESTART=1 ;;
    --no-bundle) NO_BUNDLE=1 ;;
    -*) echo "모르는 옵션: $a"; exit 1 ;;
    *) TARGET="$a" ;;
  esac
done
[ -n "$TARGET" ] || { echo "사용: deploy-live.sh <커밋> [--migrated] [--dry-run] [--allow-held] [--allow-unverified] [--restart] [--no-bundle]"; exit 1; }
cd "$REPO" || exit 1

FULL=$(git rev-parse --verify --quiet "${TARGET}^{commit}") || { echo "커밋 $TARGET 이 없다"; exit 1; }
SHORT=$(git rev-parse --short "$FULL")
[ -d "$LIVE" ] || { echo "실행 폴더 $LIVE 가 없다 — 처음 한 번은 이 스크립트 머리 '처음 한 번' 절차로 만든다"; exit 1; }

# 동시 배포 막기(머리 "동시 배포") — mkdir 은 원자적이다
LOCK="$LIVE.deploy.lock"
if ! mkdir "$LOCK" 2> /dev/null; then
  LOCK_PID=$(cat "$LOCK/pid" 2> /dev/null)
  [ -n "$LOCK_PID" ] || { sleep 1; LOCK_PID=$(cat "$LOCK/pid" 2> /dev/null); } # 막 잡은 쪽이 pid 를 쓰기 전일 수 있다
  if [ -n "$LOCK_PID" ] && kill -0 "$LOCK_PID" 2> /dev/null; then
    echo "다른 배포(pid $LOCK_PID)가 돌고 있다 — 끝난 뒤 다시. 멈춘다(라이브 무변경 · 잠금 $LOCK)"
    exit 1
  fi
  echo "⚠️ 남은 배포 잠금을 넘겨받는다(pid ${LOCK_PID:-?} 는 이제 없다 — 앞 배포가 중간에 끊겼다 · $LOCK)"
  rm -rf "$LOCK"
  mkdir "$LOCK" 2> /dev/null || { echo "배포 잠금 $LOCK 을 못 만들었다 — 멈춘다"; exit 1; }
fi
echo "$$" > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

if [ -n "$(git -C "$LIVE" status --porcelain)" ]; then
  echo "실행 폴더가 깨끗하지 않다 — 누가 손으로 고쳤다. 멈춘다:"
  git -C "$LIVE" status --short
  exit 1
fi
[ -f "$LIVE/.env" ] || { echo "실행 폴더에 .env 가 없다 — DB_PATH 없이 뜨면 빈 DB 가 생긴다. 멈춘다"; exit 1; }
grep -q '^DB_PATH=' "$LIVE/.env" || { echo "실행 폴더 .env 에 DB_PATH 가 없다 — 멈춘다"; exit 1; }
# 받는 주소(10-29 · src/util/bind-host.ts) — 이 기능이 든 커밋은 HUB_HOST 가 없으면 127.0.0.1(이 PC 안에서만)로 뜬다 = 다른 PC 가 허브를 잃는다
if git cat-file -e "$FULL:src/util/bind-host.ts" 2> /dev/null && ! grep -q '^HUB_HOST=' "$LIVE/.env"; then
  echo "실행 폴더 .env 에 HUB_HOST 가 없다 — $SHORT 부터 기본은 127.0.0.1 이라 다른 PC 가 허브를 잃는다(LAN 허브면 HUB_HOST=0.0.0.0). 멈춘다"
  exit 1
fi

# 실행 폴더 허브의 설정(머리 "실행 폴더 허브의 설정") — pm2 가 허브에 주는 값
LIVE_ENV=$(node "$REPO/scripts/hub-env.cjs" "$(winpath "$LIVE/ecosystem.config.js")" 2>&1) || {
  echo "실행 폴더 ecosystem.config.js 를 못 읽었다 — 멈춘다: $LIVE_ENV"
  exit 1
}
live_env() { printf '%s\n' "$LIVE_ENV" | sed -n "s/^$1=//p" | head -n 1; }
PORT_MCP=$(live_env PORT_MCP)
PORT_API=$(live_env PORT_API)
PORT_UI=$(live_env PORT_UI)
LIVE_DB=$(live_env DB)
TLS_DIR=$(live_env TLS)
if [ "$(live_env HUB_TOKEN)" != unset ]; then
  echo "실행 폴더 .env 에 HUB_TOKEN 값이 있다 — 실행 폴더는 꺼진 채 유지한다(소유자 결정 · 이 스크립트 머리). 그 줄을 지우고 다시. 멈춘다(라이브 무변경)"
  exit 1
fi
# 허브 HTTPS(src/util/hub-tls.ts · 10-20): 인증서가 있으면 https 로 먼저 묻고 안 되면 http — 전환 배포에서는 옛 허브가 HTTP,
# 새 허브가 HTTPS 다. 인증서 자리 = 허브와 같은 규칙(HUB_TLS_DIR › HUB_DATA_DIR/tls › 실행 폴더 옆 mcphub-tls — 위 설정).
# --ssl-no-revoke: 자기 허브(루프백) 확인이다 — 전환 배포 때 서버 인증서의 폐기 목록 주소(4001)는 아직 옛 HTTP 허브라 목록이
# 없고(404) Windows curl 이 "(60) revocation status unknown" 으로 실패한다(10-20 실측 · test/warm-boot.test.ts ①-c).
TLS_PEM="$TLS_DIR/ca.pem"
health() { # health <최대초> — 라이브 REST /health 본문(못 닿으면 빈 문자열)
  local b=''
  [ -f "$TLS_PEM" ] && b=$(curl -s -m "$1" --ssl-no-revoke --cacert "$TLS_PEM" "https://127.0.0.1:$PORT_API/health" 2> /dev/null)
  [ -n "$b" ] || b=$(curl -s -m "$1" "http://127.0.0.1:$PORT_API/health" 2> /dev/null)
  printf '%s' "$b"
}

OLD=$(git -C "$LIVE" rev-parse HEAD) # 지금 실행 폴더 — 되돌릴 자리
OLD_SHORT=$(git -C "$LIVE" rev-parse --short HEAD)
# 진행 표(머리 "다시 돌리기 · 진행 표" ①) — 바뀐 것을 잴 바탕(BASE) = 끝나지 않은 배포가 있으면 그 배포 전 커밋 · 없으면 실행 폴더 HEAD
STATE="$LIVE.deploy"
STATE_WAS=''
BASE="$OLD"
if [ -f "$STATE" ]; then
  STATE_WAS=$(cat "$STATE")
  S_BASE=$(sed -n 's/^base=//p' "$STATE" | head -n 1)
  S_TARGET=$(sed -n 's/^target=//p' "$STATE" | head -n 1)
  S_AT=$(sed -n 's/^at=//p' "$STATE" | head -n 1)
  if S_FULL=$(git rev-parse --verify --quiet "${S_BASE}^{commit}"); then
    BASE="$S_FULL"
    echo "⚠️ 끝나지 않은 배포가 있다(${S_AT:-?} · $(git rev-parse --short "$BASE") → ${S_TARGET:0:7}) — 바뀐 것을 그 배포 전 $(git rev-parse --short "$BASE") 부터 잰다($STATE)"
  else
    echo "⚠️ 진행 표 $STATE 의 커밋을 못 읽었다 — 실행 폴더 HEAD 부터 잰다"
  fi
fi
mark_state() { printf 'base=%s\ntarget=%s\nat=%s\n' "$BASE" "$FULL" "$(date '+%Y-%m-%d %H:%M:%S')" > "$STATE"; }
restore_state() { if [ -n "$STATE_WAS" ]; then printf '%s\n' "$STATE_WAS" > "$STATE"; else rm -f "$STATE"; fi; }
BASE_SHORT=$(git rev-parse --short "$BASE")
echo "실행 폴더 $LIVE : $OLD_SHORT → $SHORT$([ "$BASE" = "$OLD" ] || echo " (바뀐 것은 $BASE_SHORT 부터)")"

changed() { ! git diff --quiet "$BASE" "$FULL" -- "$@"; }

NEWSQL=$(git diff --name-only --diff-filter=A "$BASE" "$FULL" -- drizzle/ | grep '\.sql$' || true)
if [ -n "$NEWSQL" ] && [ "$MIGRATED" != 1 ]; then
  # ⚠️ 마이그레이션 전 백업 이름은 hub.db.pre-<번호>-<커밋> — --migrated 배포가 hub.db.pre-<커밋> 을 **따로** 만들므로
  #    같은 이름을 쓰면 그 배포가 "이미 있다"로 멈춘다(10-15 e3c6136 에서 이 안내대로 했다가 실제로 멈췄다).
  #    DB_PATH 를 밝힌다 — 백업 · apply-sql 은 DB_PATH › HUB_DATA_DIR › ./hub.db 를 연다(11-12 묶음 D 배포 때 손으로 밝혔다)
  MIG=$(basename "$(printf '%s\n' "$NEWSQL" | head -1)" | cut -c1-4)
  echo "새 마이그레이션이 있다 — 먼저 백업(DB_PATH=$LIVE_DB npx tsx scripts/backup-db.ts hub.db.pre-$MIG-$SHORT) 뒤 apply-sql(DB_PATH=$LIVE_DB npx tsx scripts/apply-sql.ts <파일>) 하고 --migrated 로 다시:"
  echo "$NEWSQL"
  exit 2
fi
if [ -n "$NEWSQL" ]; then
  # --migrated — 라이브 DB 원장에 새 파일이 다 있나(머리 "--migrated" · 읽기 전용 · better-sqlite3 는 이 저장소의 node_modules)
  # shellcheck disable=SC2086 # NEWSQL 은 줄마다 파일 하나(공백 없는 이름)
  LEDGER=$(node -e '
const fs = require("fs"), path = require("path");
const [db, ...files] = process.argv.slice(1);
if (!fs.existsSync(db)) { console.log("DB 파일이 없다: " + db); process.exit(4); }
const d = new (require("better-sqlite3"))(db, { readonly: true, fileMustExist: true });
const has = d.prepare("select 1 from sqlite_master where type = ? and name = ?").get("table", "_migrations");
const done = new Set(has ? d.prepare("select name from _migrations").all().map((r) => r.name) : []);
d.close();
const miss = files.map((f) => path.basename(f).replace(/\.sql$/i, "")).filter((n) => !done.has(n));
console.log(miss.length ? miss.join(" · ") : files.length + "개");
process.exit(miss.length ? 3 : 0);
' "$(winpath "$LIVE_DB")" $NEWSQL 2>&1)
  case $? in
    0) echo "원장 확인: 새 drizzle $LEDGER 모두 라이브 DB($LIVE_DB)에 적용됨" ;;
    3)
      echo "--migrated 인데 라이브 DB($LIVE_DB) 원장(_migrations)에 없다: $LEDGER — 먼저 백업 뒤 DB_PATH=$LIVE_DB npx tsx scripts/apply-sql.ts <파일>. 멈춘다(라이브 무변경)"
      exit 2
      ;;
    *) echo "라이브 DB 원장을 못 읽었다 — 멈춘다: $LEDGER"; exit 1 ;;
  esac
fi
# ecosystem 이 바뀐 배포(머리) — 옛(BASE) · 새(FULL) 판을 실행 폴더 .env 와 함께 같은 임시 폴더에서 풀어 pm2 에 실릴 앱 설정(sha256)을 견준다
eco_same() {
  local d a='' b='' rc
  d=$(mktemp -d) || return 1
  cp "$LIVE/.env" "$d/.env" &&
    git show "$BASE:ecosystem.config.js" > "$d/ecosystem.config.js" 2> /dev/null &&
    a=$(node "$REPO/scripts/hub-env.cjs" --apps "$(winpath "$d/ecosystem.config.js")" 2> /dev/null) &&
    git show "$FULL:ecosystem.config.js" > "$d/ecosystem.config.js" 2> /dev/null &&
    b=$(node "$REPO/scripts/hub-env.cjs" --apps "$(winpath "$d/ecosystem.config.js")" 2> /dev/null)
  rc=$?
  rm -rf "$d"
  [ "$rc" = 0 ] && [ -n "$a" ] && [ "$a" = "$b" ]
}
if changed ecosystem.config.js; then
  if eco_same; then
    echo "ecosystem.config.js 가 바뀌었지만 pm2 에 실릴 앱 설정은 같다(실행 폴더 .env 로 옛 · 새 판을 풀어 견줌) — 잇는다(pm2 delete + start 불요)"
  else
    echo "ecosystem.config.js 가 바뀌었다 — 재기동으로는 env 가 안 바뀐다(pm2 delete + start 필요). 멈춘다"
    exit 3
  fi
fi
NEED_RESTART=0
# 폴더 CLAUDE.md(에이전트용 안내 · 10-15 루트에서 옮김)는 실행되지 않는다 — 그것만 바뀐 배포가 재기동·UI 빌드를 부르지 않게 뺀다.
NOT_CODE=':(exclude,glob)**/CLAUDE.md'
changed src start-server.js package.json package-lock.json "$NOT_CODE" && NEED_RESTART=1
# 의존성 — 옆 폴더 · 옛 것 둘 곳은 실행 폴더와 같은 드라이브(이름 바꾸기가 즉시다 · scripts/stage-deps.sh 머리)
DEPS_PARTS=()
# A release changes only this package's own version in the lock (the top "version" and packages[""].version). That is not a dependency
# change: npm ci and the node_modules swap would only lengthen the outage (0.1.1: about 8.5 s instead of 3.6 s). Any other
# difference, or a lock that cannot be read, still counts as a change.
LOCK_SAME_DEPS_JS='
const { execFileSync } = require("child_process");
const [base, full, file] = process.argv.slice(1);
const read = (commit) => {
  const lock = JSON.parse(execFileSync("git", ["show", commit + ":" + file], { encoding: "utf8", maxBuffer: 2 ** 28, windowsHide: true }));
  delete lock.version;
  delete lock.packages[""].version;
  return JSON.stringify(lock);
};
process.exit(read(base) === read(full) ? 0 : 1);'
deps_changed() { # deps_changed <package-lock.json>
  changed "$1" || return 1
  node -e "$LOCK_SAME_DEPS_JS" "$BASE" "$FULL" "$1" 2> /dev/null || return 0
  echo "$1 은 판 번호만 바뀌었다 — 의존성은 그대로(npm ci · 바꿔 끼우기 없음)"
  return 1
}
deps_changed package-lock.json && DEPS_PARTS+=(.)
deps_changed hub-ui/package-lock.json && DEPS_PARTS+=(hub-ui)
ROOT_DEPS=0; UI_DEPS=0
for p in "${DEPS_PARTS[@]}"; do if [ "$p" = . ]; then ROOT_DEPS=1; else UI_DEPS=1; fi; done

# pm2 의 mcp-hub(머리 "pm2 가 띄우는 것" · "다시 돌리기" ②) — 상태 · 띄우는 자리 · HUB_TOKEN 여부(값은 안 본다)
PM2_JS='
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const path = require("path");
  let list;
  try { list = JSON.parse(s.slice(s.indexOf("["))); } catch { return console.log("unknown"); }
  if (!Array.isArray(list)) return console.log("unknown");
  const a = list.find((x) => x && x.name === "mcp-hub");
  if (!a) return console.log("none");
  const e = a.pm2_env || {};
  const same = (x, y) => (process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y);
  const here = e.pm_cwd && same(path.resolve(e.pm_cwd), path.resolve(process.argv[1])) ? "here" : "other";
  const tok = e.env && e.env.HUB_TOKEN !== undefined ? e.env.HUB_TOKEN : e.HUB_TOKEN;
  console.log([e.status || "?", here, String(tok || "").trim() ? "token" : "notoken", e.pm_cwd || "?"].join(" "));
});'
# pm2 데몬(머리 "pm2 데몬") — 이 뒤로 처음 pm2 를 부른다
pm2_daemon_count() {
  if [ -n "${HUB_DEPLOY_PM2_DAEMON_CMD:-}" ]; then bash -c "$HUB_DEPLOY_PM2_DAEMON_CMD" 2> /dev/null | tr -d '\r[:space:]'; return; fi
  powershell.exe -NoProfile -NonInteractive -Command \
    "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { \$_.CommandLine -match 'Daemon\.js' }).Count" 2> /dev/null | tr -d '\r[:space:]'
}
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*)
    PM2_DAEMONS=$(pm2_daemon_count)
    case "$PM2_DAEMONS" in
      0)
        echo "pm2 데몬이 없다 — 여기서 pm2 를 부르면 이 셸에 데몬이 새로 뜬다(데스크톱 앱 셸이면 앱을 다시 켤 때 허브째 꺼진다 · 12-05)."
        echo "  앱 바깥에서 로그온 명령으로 데몬을 먼저 띄운 뒤 다시(이 스크립트 머리 'pm2 데몬'). 멈춘다(라이브 무변경)"
        exit 1
        ;;
      '' | *[!0-9]*) echo "⚠️ pm2 데몬을 확인하지 못했다(PowerShell) — 잇는다" ;;
    esac
    ;;
esac
PM2_STATE=$(pm2 jlist 2> /dev/null | node -e "$PM2_JS" "$(winpath "$LIVE")" 2> /dev/null)
read -r PM2_STATUS PM2_WHERE PM2_TOKEN PM2_CWD <<< "${PM2_STATE:-unknown}"
HUB_STOPPED=0
case "$PM2_STATUS" in
  none | unknown) ;;
  *)
    if [ "$PM2_WHERE" != here ]; then
      echo "pm2 의 mcp-hub 가 실행 폴더($LIVE)가 아닌 $PM2_CWD 를 띄운다 — 개발 폴더 · worktree 의 ecosystem 으로 pm2 start 한 흔적(이 스크립트 머리 'pm2 가 띄우는 것')."
      echo "  손 절차로 바로잡고 다시: pm2 delete mcp-hub → pm2 start \"$LIVE/ecosystem.config.js\" --only mcp-hub → pm2 save. 멈춘다(라이브 무변경)"
      exit 1
    fi
    if [ "$PM2_TOKEN" != notoken ]; then
      echo "pm2 의 mcp-hub env 에 HUB_TOKEN 값이 실려 있다 — 개발 폴더 .env 로 pm2 start 한 흔적(실행 폴더는 꺼진 채 유지 · 이 스크립트 머리 'pm2 가 띄우는 것')."
      echo "  손 절차로 바로잡고 다시: pm2 delete mcp-hub → pm2 start \"$LIVE/ecosystem.config.js\" --only mcp-hub → pm2 save. 멈춘다(라이브 무변경)"
      exit 1
    fi
    case "$PM2_STATUS" in online | launching) ;; *) HUB_STOPPED=1 ;; esac
    ;;
esac
# 허브가 지금 돌리는 커밋(머리 "다시 돌리기" ③) — /health 의 commit(모르면 빈 값)
RUN_NOTE=''
if [ "$HUB_STOPPED" = 1 ]; then
  NEED_RESTART=1
  RUN_NOTE="허브가 멈춰 있다(pm2 $PM2_STATUS) — 띄운다"
else
  RUNNING=$(health 2 | grep -o '"commit":"[0-9a-f]*"' | head -n 1 | cut -d'"' -f4)
  if [ -n "$RUNNING" ]; then
    if ! RUNNING_FULL=$(git rev-parse --verify --quiet "${RUNNING}^{commit}"); then
      NEED_RESTART=1
      RUN_NOTE="허브가 말하는 커밋 $RUNNING 을 이 저장소가 모른다 — 다시 띄운다"
    elif [ "$RUNNING_FULL" != "$FULL" ] && ! git diff --quiet "$RUNNING_FULL" "$FULL" -- src start-server.js package.json package-lock.json "$NOT_CODE"; then
      NEED_RESTART=1
      RUN_NOTE="허브가 돌리는 $RUNNING 과 코드가 다르다"
    elif [ "$RUNNING_FULL" = "$FULL" ] && [ "$NEED_RESTART" = 1 ] && [ "$ROOT_DEPS" != 1 ]; then
      NEED_RESTART=0
      RUN_NOTE="허브는 이미 $SHORT 를 돌린다(/health) — 재기동은 건너뛴다"
    fi
  fi
fi
[ "$FORCE_RESTART" = 1 ] && NEED_RESTART=1 # 인증서만 바뀌었을 때(--restart)
# 백업 이름 — 같은 커밋으로 다시 띄우면(--restart · 실패한 배포 다시) hub.db.pre-<커밋> 이 이미 있어 backup-db 가 멈추므로 시각을 붙인다
BACKUP="hub.db.pre-$SHORT"
if [ -e "$REPO/$BACKUP" ]; then BACKUP="hub.db.pre-$SHORT-r$(date +%Y%m%d-%H%M%S)"; fi
NEED_UI=0
# The dashboard is built from hub-ui and from what it shares with the hub (hub-ui/src/components/scenarios: engine.ts · samples.ts · wire.ts) — the
# scenario engine, the two samples, and what the two sides exchange. With only the hub restarted, the two would play a scenario by different rules.
# The same list is in init.sh (ui_built); test/deploy-live.test.ts ⑰ compares both with what hub-ui/src imports.
changed hub-ui src/scenarios/engine src/scenarios/samples src/scenarios/wire.ts "$NOT_CODE" && NEED_UI=1
if ! git cat-file -e "$FULL:src/boot/live-bundle.cjs" 2> /dev/null; then BUNDLE_PLAN="없음(이 커밋)"
elif [ "$NO_BUNDLE" = 1 ]; then BUNDLE_PLAN="지운다(--no-bundle)"
else BUNDLE_PLAN="만든다"; fi
echo "재기동 필요=$NEED_RESTART${RUN_NOTE:+($RUN_NOTE)} · UI 빌드 필요=$NEED_UI · 새 마이그레이션=${NEWSQL:-없음} · 묶은 판=$BUNDLE_PLAN"
# 대시보드 운영 서버가 뜰 때만 읽는 파일(머리 "대시보드 운영 서버") — 바뀌었으면 경고 한 줄(멈추지 않는다)
UI_FILES_LIST=hub-ui/ui-server-files.txt
UI_FILES=$({ git show "$FULL:$UI_FILES_LIST" 2> /dev/null || git show "$BASE:$UI_FILES_LIST" 2> /dev/null; } | tr -d '\r' | sed -e 's/#.*//' -e 's/[[:space:]]*$//' | grep -v '^$')
UI_PATHS=()
while IFS= read -r f; do [ -n "$f" ] && UI_PATHS+=("$f"); done <<< "$UI_FILES"
if [ ${#UI_PATHS[@]} -gt 0 ]; then
  UI_CHANGED=$(git diff --name-only "$BASE" "$FULL" -- "${UI_PATHS[@]}")
  if [ -n "$UI_CHANGED" ]; then
    UI_N=$(printf '%s\n' "$UI_CHANGED" | wc -l | tr -d ' ')
    UI_NAMES=$(printf '%s\n' "$UI_CHANGED" | head -n 3 | awk 'NR > 1 { printf " · " } { printf "%s", $0 }')
    [ "$UI_N" -gt 3 ] && UI_NAMES="$UI_NAMES 외 $((UI_N - 3))"
    if [ "$UI_DEPS" = 1 ]; then
      echo "hub-ui 가 뜰 때만 읽는 파일 ${UI_N}개가 바뀌었다($UI_NAMES) — 이번 배포는 hub-ui 의존성을 바꿔 끼우며 hub-ui 를 다시 띄우니 그때 실린다"
    else
      echo "⚠️ hub-ui 가 뜰 때만 읽는 파일 ${UI_N}개가 바뀌었다($UI_NAMES) — 배포는 UI 만 빌드하고 hub-ui 를 다시 띄우지 않는다. 실으려면: pm2 delete hub-ui → pm2 start \"$(winpath "$LIVE")/ecosystem.config.js\" --only hub-ui → pm2 save(⛔ pm2 restart 아님 · 이 스크립트 머리 '대시보드 운영 서버')"
    fi
  fi
fi
STAGE="${MCPHUB_DEPS_STAGE:-$(dirname "$LIVE")/mcphub-live-deps}"
DEPS_OLD="$STAGE-old"
if [ ${#DEPS_PARTS[@]} -gt 0 ]; then
  echo "의존성 바뀜(루트=$ROOT_DEPS · hub-ui=$UI_DEPS) — 옆 폴더 $STAGE 에서 npm ci · 멈춘 동안 바꿔 끼운다(실행 폴더에서 npm ci 를 돌지 않는다)"
  if [ -e "$STAGE" ] || [ -e "$DEPS_OLD" ]; then
    echo "앞 배포가 남긴 옆 폴더가 있다 — 확인하고 bash scripts/stage-deps.sh drop \"$REPO\" \"$STAGE\" \"$DEPS_OLD\" 로 치운 뒤 다시. 멈춘다"
    exit 1
  fi
fi
WARM_DIR="$LIVE"
[ "$ROOT_DEPS" = 1 ] && WARM_DIR="$STAGE" # 새 의존성은 옆 폴더에만 있다 — 실행 폴더의 옛 node_modules 로 띄우면 새 의존성을 못 본다
if [ "$NEED_RESTART" = 1 ]; then
  if [ "$PM2_STATUS" = none ]; then
    echo "pm2 에 mcp-hub 가 없다 — 다시 띄울 앱이 없다(처음 한 번은 이 스크립트 머리 '처음 한 번'). 멈춘다(라이브 무변경)"
    exit 1
  fi
  [ "$PM2_STATUS" = unknown ] && echo "⚠️ pm2 목록을 못 읽었다 — 재기동 단계의 pid 확인에 맡긴다"
  bash "$REPO/scripts/warm-boot.sh" --check || { echo "예행 기동 포트가 막혀 있다 — 멈춘다(WARM_PORT_MCP·WARM_PORT_API 로 바꿀 수 있다)"; exit 1; }
  HELD_LOCKS_PORT="$PORT_API" HUB_TLS_DIR="$TLS_DIR" bash "$REPO/scripts/held-locks.sh" ${DEPLOY_HUB_REST:+"$DEPLOY_HUB_REST"}
  case $? in
    0) ;;
    6) if [ "$ALLOW_HELD" = 1 ]; then echo "--allow-held — 쥔 잠금이 있지만 잇는다(쥔 쪽은 재기동 뒤 툴을 한 번 불러야 신호가 이어진다)"
       else echo "쥔 머신 잠금이 있다 — 재기동하면 셸에 묶인 쪽이 유예 10분 뒤 잠금을 잃는다. 멈춘다(풀린 뒤 다시 · 합의했으면 --allow-held)"; exit 6; fi ;;
    3) echo "⚠️ 허브가 없다(그 포트에 아무도 없다) — 쥔 잠금을 확인하지 못했지만 세션은 이미 끊겼다. 잇는다" ;;
    *) if [ "$ALLOW_UNVERIFIED" = 1 ]; then echo "--allow-unverified — 쥔 잠금을 확인하지 못했지만 잇는다(쥔 쪽이 있었다면 재기동 뒤 유예 10분 안에 툴을 불러야 잠금이 이어진다)"
       else echo "쥔 잠금을 확인하지 못했다 — 허브는 떠 있다(위 까닭). 멈춘다(라이브 무변경 · 까닭을 고치고 다시 — CA 를 새로 만든 직후면 위 안내대로 옛 CA 를 · 합의했으면 --allow-unverified)"; exit 7; fi ;;
  esac
fi
if [ "$DRY" = 1 ]; then
  echo "--dry-run — 여기서 멈춘다"
  exit 0
fi

if [ "$NEED_RESTART" = 1 ]; then
  DB_PATH="$LIVE_DB" npx tsx scripts/backup-db.ts "$BACKUP" || { echo "백업 실패 — 멈춘다"; exit 1; }
fi
mark_state # 여기서부터 실패하면 진행 표가 남는다 — 다음 배포가 BASE 부터 다시 잰다
git -C "$LIVE" checkout --quiet --detach "$FULL" || { echo "체크아웃 실패"; exit 1; }
# ⛔ 실행 폴더에서 npm ci 를 돌지 않는다(머리 "의존성") — 옆 폴더에서 만들고 멈춘 동안 바꿔 끼운다
if [ ${#DEPS_PARTS[@]} -gt 0 ]; then
  if ! bash "$REPO/scripts/stage-deps.sh" prepare "$REPO" "$FULL" "$STAGE" "${DEPS_PARTS[@]}"; then
    git -C "$LIVE" checkout --quiet --detach "$OLD"
    restore_state
    echo "옆 폴더 npm ci 실패 — 라이브 무변경(실행 폴더는 $OLD_SHORT 로 되돌렸다 · node_modules 는 손대지 않았다)"
    exit 1
  fi
fi

# 묶은 판 — 실행 폴더가 지금 가리키는 커밋으로. 그 커밋에 live-bundle.cjs 가 없으면 아무것도 안 한다(그 start-server.js 는
# 묶은 판을 모른다 · 남은 판은 도장이 달라 쓰이지 않는다). 재기동이 없는 배포도 묶는다 — 절전 복귀 · 재부팅 때 pm2 가 이 판으로 뜬다.
bundle_live() {
  [ -f "$LIVE/src/boot/live-bundle.cjs" ] || return 0
  if [ "$NO_BUNDLE" = 1 ]; then
    (cd "$LIVE" && node src/boot/live-bundle.cjs clear)
    return 0
  fi
  (cd "$LIVE" && node src/boot/live-bundle.cjs build) && return 0
  echo "⚠️ 묶은 판을 못 만들었다 — 지우고 잇는다(다음 기동은 tsx · 예전 길 · 기동이 느리다)"
  (cd "$LIVE" && node src/boot/live-bundle.cjs clear)
}
# 루트 의존성이 바뀌면 지금 묶지 않는다 — 옛 node_modules 를 묶게 되고, 옆 폴더에서 묶은 판은 자리를 절대 경로로 박아 못 옮긴다
# → 바꿔 끼우고 띄운 뒤 실행 폴더에서 묶어 예행 기동으로 확인한다(아래 "묶은 판(의존성)")
[ "$ROOT_DEPS" = 1 ] || bundle_live

rollback_live() {
  git -C "$LIVE" checkout --quiet --detach "$OLD" || { echo "⚠️ 실행 폴더 되돌리기 실패 — $SHORT 에 있다(pm2 가 다시 뜨면 이 코드가 돈다)"; return 1; }
  restore_state # 이번 배포는 아무것도 안 바꿨다 — 진행 표도 시작 때로
  # 의존성은 옆 폴더에만 깔았다 — 실행 폴더 node_modules 는 그대로라 되돌릴 것이 없다(옆 폴더만 치운다)
  [ ${#DEPS_PARTS[@]} -gt 0 ] && bash "$REPO/scripts/stage-deps.sh" drop "$REPO" "$STAGE" "$DEPS_OLD"
  # 옛 커밋의 묶은 판으로(그 커밋에 live-bundle.cjs 가 없으면 그대로 — 남은 판은 도장이 달라 쓰이지 않는다) · 루트 의존성이
  # 바뀐 배포는 묶지 않았으니 옛 판이 그대로 있다
  [ "$ROOT_DEPS" = 1 ] || bundle_live
  echo "실행 폴더를 $OLD_SHORT 로 되돌렸다"
}

if [ "$NEED_RESTART" = 1 ]; then
  # 받는 주소 · 로그인 모드 = 실행 폴더의 ecosystem.config.js(+ .env) — 예행 폴더가 옆 폴더여도(머리 "예행 기동" 11-09)
  WARM_OUT=$(WARM_ENV_DIR="$LIVE" bash "$REPO/scripts/warm-boot.sh" "$WARM_DIR" "$SHORT" "$REPO/$BACKUP" 2>&1)
  WARM_RC=$?
  printf '%s\n' "$WARM_OUT"
  if [ "$WARM_RC" != 0 ]; then
    echo "라이브는 멈추지 않았다(그대로 도는 중)"
    rollback_live
    echo "같은 커밋으로 다시 하면 백업 이름에 -r<시각> 이 붙는다"
    exit 5
  fi
  WARM_MODE=$(printf '%s\n' "$WARM_OUT" | sed -n 's/^예행 기동 모드: //p' | tail -n 1)
fi

if [ "$NEED_RESTART" = 1 ]; then
  OLD_PID=$(pm2 pid mcp-hub 2>/dev/null | tr -d '\r')
  [ -n "$OLD_PID" ] || { echo "옛 pid 를 못 읽었다 — 멈춘다(실행 폴더는 이미 $SHORT · 진행 표가 남는다 — 까닭을 고치고 같은 명령으로 다시)"; exit 4; }
  now_ms() { date +%s%3N; }
  T0=$(now_ms)
  if [ "$OLD_PID" = 0 ]; then
    # 멈춘 허브(pm2 stopped · errored — 머리 "다시 돌리기" ②): 끌 프로세스가 없다 · 포트를 다른 프로세스가 쥐었으면 띄우지 않는다
    if netstat -ano | grep -Eq ":($PORT_MCP|$PORT_API)\s.*LISTENING"; then
      echo "pm2 의 mcp-hub 는 멈춰 있는데 포트 $PORT_MCP/$PORT_API 를 무엇이 쥐고 있다 — start 하지 않는다"
      exit 4
    fi
    echo "허브가 멈춰 있다(pm2 pid 0) — 끌 것 없이 띄운다"
  else
    pm2 stop mcp-hub > /dev/null 2>&1
    gone=0
    for _ in $(seq 1 50); do
      alive=$(tasklist //FI "PID eq $OLD_PID" //NH 2>/dev/null | grep -c " $OLD_PID ")
      listen=$(netstat -ano | grep -E ":($PORT_MCP|$PORT_API)\s.*LISTENING" | wc -l)
      if [ "$alive" = 0 ] && [ "$listen" = 0 ]; then gone=1; break; fi
      sleep 0.2
    done
    [ "$gone" = 1 ] || { echo "옛 pid·포트가 안 비었다 — start 하지 않는다"; exit 4; }
  fi
  if [ "$ROOT_DEPS" = 1 ] && ! bash "$REPO/scripts/stage-deps.sh" swap "$LIVE" "$STAGE" "$DEPS_OLD" .; then
    # 바꿔 끼우지 못했다 — 실행 폴더 node_modules 는 옛 것 그대로 → 옛 커밋으로 되돌려 띄운다(새 코드를 옛 의존성으로 띄우지 않는다 ·
    # 묶지 않았으니 옛 묶은 판이 그대로다)
    git -C "$LIVE" checkout --quiet --detach "$OLD"
    restore_state
    pm2 start mcp-hub > /dev/null 2>&1
    echo "의존성을 바꿔 끼우지 못했다 — 실행 폴더를 $OLD_SHORT 로 되돌려 다시 띄웠다(옆 폴더는 남겼다: $STAGE)"
    exit 4
  fi
  pm2 start mcp-hub > /dev/null 2>&1
  # REST 포트가 열린 뒤에만 /health 를 묻는다 — 닫힌 포트에 curl 하면 이 PC 에서 한 번에 약 1.1초(https → http 두 번 = 한 바퀴
  # 약 2.4초)라 부재가 실제보다 길게 찍혔다(10-22 실측 · netstat 은 약 0.1초 · 시험 = test/warm-boot.test.ts ⑥).
  ok=0
  BOOT_DEADLINE=$(( $(now_ms) + ${DEPLOY_BOOT_TIMEOUT_S:-90} * 1000 ))
  while [ "$(now_ms)" -lt "$BOOT_DEADLINE" ]; do
    if netstat -ano | grep -Eq ":$PORT_API\s.*LISTENING" && health 1 | grep -q "\"commit\":\"$SHORT\""; then ok=1; break; fi
    sleep 0.1
  done
  [ "$ok" = 1 ] || { echo "/health 가 $SHORT 를 말하지 않는다(${DEPLOY_BOOT_TIMEOUT_S:-90}초 · 진행 표가 남는다 — 까닭을 고치고 같은 명령으로 다시)"; exit 4; }
  ABSENT_MS=$(( $(now_ms) - T0 ))
  NEW_PID=$(pm2 pid mcp-hub | tr -d '\r')
  PORT_PID=$(netstat -ano | grep -E ":$PORT_MCP\s.*LISTENING" | awk '{print $NF}' | head -1)
  BOOT_KIND=$(health 1 | grep -o '"boot":"[a-z]*"' | cut -d'"' -f4)
  echo "재기동: 부재 약 ${ABSENT_MS}ms · 기동 ${BOOT_KIND:-모름} · 예행 모드 ${WARM_MODE:-모름} · pm2 pid $NEW_PID · $PORT_MCP pid $PORT_PID"
  [ "$NEW_PID" = "$PORT_PID" ] || { echo "⚠️ pm2 pid 와 포트 pid 가 다르다"; exit 4; }
fi
# 묶은 판(의존성) — 바꿔 낀 실행 폴더에서 묶고 예행 기동으로 확인한다(이번 기동은 tsx · 묶은 판은 다음 기동부터) · 안 되면 지운다
if [ "$ROOT_DEPS" = 1 ]; then
  bundle_live
  if [ "$NO_BUNDLE" != 1 ] && [ -f "$LIVE/src/boot/live-bundle.cjs" ]; then
    WARM_OUT=$(WARM_ENV_DIR="$LIVE" bash "$REPO/scripts/warm-boot.sh" "$LIVE" "$SHORT" "$REPO/$BACKUP" 2>&1)
    if [ $? = 0 ] && printf '%s' "$WARM_OUT" | grep -q "예행 기동 길: bundle"; then
      echo "묶은 판 확인: $(printf '%s' "$WARM_OUT" | tail -1) · 모드 $(printf '%s\n' "$WARM_OUT" | sed -n 's/^예행 기동 모드: //p' | tail -n 1)"
    else
      printf '%s\n' "$WARM_OUT" | tail -n 5
      echo "⚠️ 묶은 판이 예행 기동에서 뜨지 않았다 — 지운다(다음 기동은 tsx · 허브는 지금 떠 있다)"
      (cd "$LIVE" && node src/boot/live-bundle.cjs clear)
    fi
  fi
fi
if [ "$UI_DEPS" = 1 ]; then
  # hub-ui 의 의존성 — 그것을 쓰는 hub-ui 를 멈춘 동안 바꿔 끼우고 빌드한 뒤 다시 띄운다(옛 것을 치우려면 그 프로세스가 없어야 한다)
  UI_PID=$(pm2 pid hub-ui 2>/dev/null | tr -d '\r')
  pm2 stop hub-ui > /dev/null 2>&1
  ui_gone=0
  for _ in $(seq 1 50); do
    ui_alive=0
    if [ -n "$UI_PID" ] && [ "$UI_PID" != 0 ]; then ui_alive=$(tasklist //FI "PID eq $UI_PID" //NH 2>/dev/null | grep -c " $UI_PID "); fi
    if [ "$ui_alive" = 0 ] && ! netstat -ano | grep -Eq ":${PORT_UI:-5173}\s.*LISTENING"; then ui_gone=1; break; fi
    sleep 0.2
  done
  if [ "$ui_gone" != 1 ] || ! bash "$REPO/scripts/stage-deps.sh" swap "$LIVE" "$STAGE" "$DEPS_OLD" hub-ui; then
    pm2 start hub-ui > /dev/null 2>&1
    echo "hub-ui 의존성을 바꿔 끼우지 못했다(hub-ui 가 안 멈췄거나 옮기기 실패) — hub-ui 는 옛 의존성으로 다시 띄웠다 · 허브는 배포됐다(옆 폴더는 남겼다: $STAGE)"
    exit 1
  fi
  npm --prefix "$LIVE/hub-ui" run build || { pm2 start hub-ui > /dev/null 2>&1; echo "UI 빌드 실패(hub-ui 는 다시 띄웠다 · 옆 폴더 남김)"; exit 1; }
  pm2 start hub-ui > /dev/null 2>&1
  echo "hub-ui: 의존성 바꿔 끼움 · 빌드 · 다시 띄움"
elif [ "$NEED_UI" = 1 ]; then
  npm --prefix "$LIVE/hub-ui" run build || { echo "UI 빌드 실패(진행 표가 남는다 — 같은 명령으로 다시 하면 빌드한다)"; exit 1; }
fi
if [ ${#DEPS_PARTS[@]} -gt 0 ]; then
  bash "$REPO/scripts/stage-deps.sh" drop "$REPO" "$STAGE" "$DEPS_OLD" || echo "⚠️ 옆 폴더 · 옛 node_modules 를 다 못 치웠다(배포는 끝났다) — $STAGE · $DEPS_OLD"
fi
health 2
echo
rm -f "$STATE" # 끝까지 왔다 — 진행 표를 지운다
echo "완료 — 실행 폴더 = $SHORT"
