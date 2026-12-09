#!/usr/bin/env bash
# init.sh — 새로 받은 허브 소스를 쓸 수 있게 준비하고 띄운다(2026-10-29 소유자: "init.sh · 단계마다 (Y/n) · DB 는 복사하지 말고
# 표를 새로 만든다" → 같은 날 "설치 한 번으로 바로 실행 · 정해진 시작 순서(pm2) · 설치할 때 로컬 CA").
#
#   ① 서버 의존성      npm ci
#   ② 대시보드 의존성  hub-ui 에서 npm ci
#   ③ DB 표 만들기     drizzle/*.sql 전부를 번호 순서대로 빈 DB 에 실행(scripts/apply-sql.ts · 파일마다 트랜잭션 + _migrations 원장)
#   ④ HTTPS 인증서     로컬 CA + 서버 인증서(scripts/make-hub-tls.ts · 기본 n = 평문 http · 이미 있으면 그대로)
#   ⑤ 대시보드 빌드    hub-ui 에서 npm run build(pm2 의 대시보드 = 운영 서버 hub-ui/ui-server.ts 가 dist 를 내준다 · 빌드 전엔 503 안내)
#   ⑥ pm2 로 띄우기    ecosystem.config.js — 순서 = 허브(mcp-hub) → 포트가 열렸나 → 대시보드(hub-ui) → 포트
#
# 단계마다 [Y/n] · [y/N] 을 묻는다(엔터 = 기본값 · 입력이 끝났으면 기본값).
#
# ⭐ DB 는 **복사하지 않는다** — 다른 허브의 hub.db 를 가져오지 않고 스키마(표 · 트리거 · 색인 · 검색 색인)만 새로 만든다(데이터 0).
#    시험 DB(test/setup-testdb.ts)와 같은 파일 · 같은 순서 — test/init-sh.test.ts 가 둘의 sqlite_master 를 견준다.
# ⛔ 옛 길 drizzle-kit generate + migrate 를 쓰지 마라 — 그 원장은 0000 · 0001 만 알아서 schema.ts 로 새 파일을 만들고
#    트리거가 0 이 된다(10-29 실측: 라이브 62 — 리포트 append-only · 엔트리 보호 · 검색 색인 동기화 · 변경 토큰이 빠진다).
#
# 이미 표가 있는 DB: 기본은 **건드리지 않는다**. "비우고 새로" [y/N] 에 y 면 옛 파일(-wal · -shm 까지)을
#   <DB>.before-init-<시각> 으로 **옮기고**(지우지 않는다) 새로 만든다. 그 전에 PORT_MCP · PORT_API(기본 4000 · 4001)에서
#   무엇이 받으면 거절한다 — 떠 있는 허브가 쥔 DB 를 옮기지 않게(허브 PC 개발 폴더의 hub.db 는 라이브 DB 다).
# ⑥ 이 거절하는 것(종료 3): .env 에 HUB_TOKEN 값(허브 PC 개발 폴더 — 그 ecosystem 으로 pm2 를 띄우지 않는다 · 루트 CLAUDE.local.md) ·
#   pm2 의 mcp-hub · hub-ui 가 **다른 폴더**의 것(다른 허브를 덮지 않는다) · 띄울 포트에서 무엇이 받음. pm2 가 없으면 설치 명령만 보여 준다.
#
# ⭐ 다시 돌려도 된다(10-30 소유자 "설치된 상태에서 다시 실행하면 오류 같은 것이 나온다 — 매끄럽게") — 이미 된 단계는 알아보고 기본을 n 으로:
#   ① ② 깔린 의존성이 package-lock.json 과 같으면(npm 이 남긴 node_modules/.package-lock.json 과 견준다) 기본 n · 다르면 Y.
#        이 폴더의 그 앱이 pm2 로 떠 있으면 npm ci 를 하지 않는다 — Windows 에선 떠 있는 프로세스가 쥔 네이티브 모듈 때문에 EPERM 으로
#        node_modules 를 반쯤 지운 채 멈춘다(10-28 배포에서 겪은 것 · docs/claude/deploy.md)
#   ③ 표가 있으면 그대로 두고, 아직 안 들어간 drizzle 파일(소스를 새로 받은 뒤)만 백업(VACUUM INTO) 뒤 넣는다 — 허브가 떠 있거나
#        허브 PC 개발 폴더(.env HUB_TOKEN · 라이브 DB 는 배포가 넣는다)면 알리기만
#   ⑤ 빌드가 대시보드 소스보다 새것이면 기본 n
#   ⑥ 이 폴더의 mcp-hub · hub-ui 가 이미 떠 있으면 그대로(다시 띄우기 = pm2 delete + start · 기본 n) · 멈춰 있거나 하나만 있으면 나머지만
#   ⚠️ pm2 의 포트 · 받는 주소는 ecosystem 이 .env 에서 읽은 값이다(PORT_MCP · PORT_API · PORT_UI · HUB_HOST — 없으면 4000 · 4001 · 5173 ·
#      127.0.0.1 = 이 PC 안에서만 · 10-29) — 셸에 준 같은 이름은 pm2 에 안 실린다. 다른 PC 가 붙게 하려면 .env 에 HUB_HOST=0.0.0.0(인증 없음).
#   ⚠️ Windows 에서는 PM2_HOME 을 바꿔도 **같은 pm2 데몬**에 붙는다(10-29 실측 — 다른 PM2_HOME 의 jlist 가 라이브 앱 그대로였다) —
#      허브 PC 에서 이 단계를 "따로 떼어" 시험할 수 없다. 이름 겹침 거절이 라이브(mcp-hub · hub-ui)를 지킨 것이 그 실측이다.
#
# 자리(11-12 · 리포트 #2211 중-7) = **pm2 가 허브에 줄 값** — scripts/hub-env.cjs 가 ecosystem.config.js(그 파일이 .env 를 읽는다)를 그대로
#   불러 셸 env 위에 덮는다(pm2 와 같은 순서 · 규칙은 src/util/data-dir.ts 와 같다): DB = DB_PATH › HUB_DATA_DIR/hub.db › ./hub.db · 인증서 =
#   HUB_TLS_DIR › HUB_DATA_DIR/tls › ../mcphub-tls. 예전엔 셸 env 만 봐서 .env 에 HUB_DATA_DIR 를 두면 ③ 은 ./hub.db 에 표를 깔고 ⑥ 의 허브는
#   빈 DB 로 떴다(모든 툴 no such table 인데 "떴습니다"). 셸이 DB_PATH · HUB_DATA_DIR 를 밝혔는데 그 자리가 pm2 의 것과 다르면 **멈춘다**(3).
#   ③ 의 "허브가 떠 있나" 포트 확인은 셸 포트(앞에서 띄우기)와 pm2 포트(.env) 둘 다 본다. 파일 보관소 = HUB_FILES_DIR › HUB_DATA_DIR/files ›
#   ../mcphub-files · 앞에서 띄울 포트 = PORT_MCP · PORT_API · PORT_UI(셸)
# 쓰는 법: bash init.sh
# 종료: 0 끝 · 1 단계 실패 · 3 거절(떠 있는 허브 · 겹치는 pm2 · 개발 폴더 · 셸과 .env 의 DB 자리가 다름)
# 시험용(test/init-sh.test.ts): INIT_NPM · INIT_PM2(가짜) · INIT_ECOSYSTEM · INIT_ENV_FILE · INIT_UI_DIST ·
#   INIT_ROOT_MODULES · INIT_UI_MODULES(① ② 가 "깔려 있나"를 볼 자리 — 실제로 쓰는 의존성 자리는 그대로)
set -u
cd "$(dirname "$0")" || exit 1

NPM=${INIT_NPM:-npm}
PM2=${INIT_PM2:-pm2}
ECOSYSTEM=${INIT_ECOSYSTEM:-ecosystem.config.js}
ENV_FILE=${INIT_ENV_FILE:-.env}
UI_DIST=${INIT_UI_DIST:-hub-ui/dist}
ROOT_MODULES=${INIT_ROOT_MODULES:-node_modules}
UI_MODULES=${INIT_UI_MODULES:-hub-ui/node_modules}
# DB · DATA · TLS_DIR · pm2 포트(P_MCP · P_API · P_UI) = 아래 "자리"(scripts/hub-env.cjs) · PORT_* = 셸(앞에서 띄우기)
PORT_MCP=${PORT_MCP:-4000}
PORT_API=${PORT_API:-4001}
PORT_UI=${PORT_UI:-5173}

fail() {
  echo "✗ $1 — 멈춥니다"
  exit 1
}

# ask "질문" Y|N — 예면 0. 엔터 = 기본값 · 입력이 끝났으면(파이프 · /dev/null) 기본값 · 다른 답은 다시 묻는다.
ask() {
  local hint='[Y/n]' a
  [ "$2" = N ] && hint='[y/N]'
  while :; do
    printf '%s %s ' "$1" "$hint"
    if ! IFS= read -r a; then
      a=''
      echo
    elif [ ! -t 0 ]; then
      echo "$a" # 파이프로 받은 답도 화면 기록에 남긴다
    fi
    a=${a%$'\r'}
    case "$a" in
      '')
        [ "$2" = Y ]
        return
        ;;
      [Yy] | [Yy][Ee][Ss]) return 0 ;;
      [Nn] | [Nn][Oo]) return 1 ;;
      *) echo "  y 또는 n 으로 답하세요" ;;
    esac
  done
}

# 표 수 — 파일이 없으면 0(서버 의존성이 있어야 한다)
db_tables() {
  INIT_DB="$DB" node -e '
const fs = require("fs");
const p = process.env.INIT_DB;
if (!fs.existsSync(p)) { console.log(0); process.exit(0); }
const db = new (require("better-sqlite3"))(p, { readonly: true, fileMustExist: true });
console.log(db.prepare("select count(*) n from sqlite_master where type = ? and name not like ?").get("table", "sqlite_%").n);
'
}

# 포트 확인은 127.0.0.1 과 ::1 둘 다 — vite dev 는 localhost 를 IPv6(::1)로만 열 때가 있다(10-29 실측)
PORT_JS='
const one = (port, host) => new Promise((ok) => {
  const s = require("net").connect(port, host);
  s.setTimeout(2000, () => { s.destroy(); ok(false); });
  s.on("connect", () => { s.destroy(); ok(true); });
  s.on("error", () => ok(false));
});
const busy = async (port) => (await one(port, "127.0.0.1")) || (await one(port, "::1"));
'

# 그 포트에서 무엇이 받으면 0
port_busy() {
  node -e "$PORT_JS"'
busy(Number(process.argv[1])).then((b) => process.exit(b ? 0 : 1));
' "$1"
}

# wait_port 포트 초 — 그 안에 받기 시작하면 0
wait_port() {
  node -e "$PORT_JS"'
const [port, secs] = process.argv.slice(1).map(Number);
const end = Date.now() + secs * 1000;
(async function once() {
  if (await busy(port)) process.exit(0);
  if (Date.now() > end) process.exit(1);
  setTimeout(once, 500);
})();
' "$1" "$2"
}

tls_have() { [ -e "$TLS_DIR/hub.pem" ] && [ -e "$TLS_DIR/hub.key" ] && [ -e "$TLS_DIR/ca.pem" ]; }

# 그 포트들 중 하나라도 무엇이 받으면 0(그 포트 = BUSY_PORT)
any_busy() {
  local p
  for p in "$@"; do
    if port_busy "$p"; then
      BUSY_PORT=$p
      return 0
    fi
  done
  return 1
}

# wait_free 초 포트… — 그 안에 모두 비면 0
wait_free() {
  local end=$(($(date +%s) + $1))
  shift
  while any_busy "$@"; do
    [ "$(date +%s)" -ge "$end" ] && return 1
    sleep 0.5
  done
}

# 깔린 의존성이 lock 과 같으면 0 — npm 이 설치 때 남긴 <node_modules>/.package-lock.json 을 package-lock.json 과 견준다
# (이 PC 에 안 깔리는 optional 은 없어도 같다고 본다)
deps_current() {
  node -e '
const fs = require("fs"), p = require("path");
const [dir, mods] = process.argv.slice(1);
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")).packages || null; } catch { return null; } };
const want = read(p.join(dir, "package-lock.json")), have = read(p.join(mods, ".package-lock.json"));
if (!want || !have) process.exit(1);
for (const [k, v] of Object.entries(want)) {
  if (!k) continue;
  const h = have[k];
  if (h ? h.version !== v.version : !(v.optional || v.devOptional || v.peer)) process.exit(1);
}
for (const [k, v] of Object.entries(have)) if (!want[k] || want[k].version !== v.version) process.exit(1);
' "$1" "$2"
}

# pm2 의 mcp-hub · hub-ui 가 어디서 도나(한 번만 묻는다) — S_HUB · S_UI = none · here:<상태> · other:<상태> · unknown(pm2 없음 · 목록을 못 읽음)
S_HUB='' S_UI=''
pm2_state() {
  [ -n "$S_HUB" ] && return 0
  S_HUB=unknown S_UI=unknown
  command -v "${PM2%% *}" > /dev/null 2>&1 || return 0
  local got
  got=$($PM2 jlist 2> /dev/null | node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const path = require("path");
  let list;
  try { list = JSON.parse(s.slice(s.indexOf("["))); } catch { process.exit(1); }
  if (!Array.isArray(list)) process.exit(1);
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  const one = ([name, dir]) => {
    const a = list.find((x) => x && x.name === name);
    if (!a) return "none";
    const env = a.pm2_env || {};
    return (env.pm_cwd && same(path.resolve(env.pm_cwd), path.resolve(dir)) ? "here" : "other") + ":" + (env.status || "?");
  };
  console.log([["mcp-hub", "."], ["hub-ui", "hub-ui"]].map(one).join(" "));
});
') || return 0
  read -r S_HUB S_UI <<< "$got"
}

dev_folder() { [ -f "$ENV_FILE" ] && grep -qE '^[[:space:]]*HUB_TOKEN[[:space:]]*=[[:space:]]*[^[:space:]#]' "$ENV_FILE"; }

# deps_step 번호 이름 폴더 깔린자리 앱 물음 — npm ci. 깔려 있고 lock 과 같으면 기본 n · 이 폴더의 그 앱이 pm2 로 떠 있으면 하지 않는다
deps_step() {
  local num=$1 what=$2 dir=$3 mods=$4 app=$5 how=$6 state ports
  if [ ! -d "$mods" ]; then
    ask "$num $what 설치($how)" Y || return 0
  else
    if deps_current "$dir" "$mods"; then
      echo "$num $what — 이미 깔려 있습니다(package-lock.json 과 같음)"
      ask "  다시 설치할까요(npm ci)?" N || return 0
    else
      echo "$num $what — 깔린 것이 package-lock.json 과 다릅니다(소스를 새로 받은 뒤 바뀜)"
      ask "  다시 설치할까요(npm ci)?" Y || {
        echo "  ⚠️ 그대로 둡니다 — 옛 의존성으로 뜹니다"
        return 0
      }
    fi
    pm2_state
    if [ "$app" = mcp-hub ]; then
      state=$S_HUB ports="$P_MCP $P_API"
    else
      state=$S_UI ports=$P_UI
    fi
    if [ "$state" = here:online ]; then
      echo "  ⚠️ 이 폴더의 $app 이 pm2 로 떠 있어 하지 않습니다 — 떠 있는 프로세스가 쥔 파일 때문에 npm ci 가 node_modules 를"
      echo "     반쯤 지운 채 멈출 수 있습니다(Windows). pm2 stop mcp-hub hub-ui 뒤 다시 bash init.sh(⑥ 이 다시 띄웁니다)"
      return 0
    fi
    # shellcheck disable=SC2086 # ports 는 포트 낱말들
    if [ "${state%%:*}" != other ] && any_busy $ports; then
      echo "  ⚠️ 포트 $BUSY_PORT 에서 무엇이 받고 있습니다 — 이 폴더에서 npm run dev 로 띄운 것이면 먼저 멈추세요(Ctrl+C)"
      ask "  그래도 설치할까요?" N || return 0
    fi
  fi
  # 오류만 보인다 — 딸려 오는 옛 패키지의 "npm warn deprecated" · 후원 · 감사 안내가 노랗게 떠 오류처럼 읽혔다(10-30)
  (cd "$dir" && $NPM ci --no-fund --no-audit --loglevel=error) || fail "$what 설치"
}

# 원장에 파일마다 한 줄 — 하나라도 빠지면 실패(개수는 적지 않는다 · 늘 지금 파일과 견준다)
ledger_check() {
  INIT_DB="$DB" node -e '
const db = new (require("better-sqlite3"))(process.env.INIT_DB, { readonly: true, fileMustExist: true });
const done = new Set(db.prepare("select name from _migrations").all().map((r) => r.name));
const want = process.argv.slice(1).map((f) => require("path").basename(f).replace(/\.sql$/i, ""));
const missing = want.filter((n) => !done.has(n));
const n = (t) => db.prepare("select count(*) n from sqlite_master where type = ? and name not like ?").get(t, "sqlite_%").n;
console.log("  표 " + n("table") + " · 트리거 " + n("trigger") + " · 색인 " + n("index") + " · 적용 " + (want.length - missing.length) + "/" + want.length);
if (missing.length) { console.log("  빠짐: " + missing.join(" · ")); process.exit(1); }
' "${SQLS[@]}" || fail "DB 표 확인"
}

# 표가 있는 DB 에 아직 안 들어간 drizzle 파일(소스를 새로 받은 뒤) — 원장(_migrations)과 견주고, 넣을 수 있으면 백업 뒤 넣는다
pending_sql() {
  local miss bak out
  miss=$(INIT_DB="$DB" node -e '
const db = new (require("better-sqlite3"))(process.env.INIT_DB, { readonly: true, fileMustExist: true });
if (!db.prepare("select 1 from sqlite_master where type = ? and name = ?").get("table", "_migrations")) { console.log("?"); process.exit(0); }
const done = new Set(db.prepare("select name from _migrations").all().map((r) => r.name));
console.log(process.argv.slice(1).filter((f) => !done.has(require("path").basename(f).replace(/\.sql$/i, ""))).join(" "));
' "${SQLS[@]}") || fail "$DB 를 읽을 수 없습니다"
  if [ "$miss" = '?' ]; then
    echo "  ⚠️ 적용 원장(_migrations)이 없는 DB 입니다 — init.sh · scripts/apply-sql.ts 로 만든 것이 아니라 손대지 않습니다"
    return 0
  fi
  if [ -z "$miss" ]; then
    echo "  drizzle/*.sql 은 모두 들어가 있습니다"
    return 0
  fi
  local -a todo
  read -r -a todo <<< "$miss"
  echo "  아직 안 들어간 파일 ${#todo[@]}개(소스를 새로 받은 뒤): ${todo[*]##*/}"
  if dev_folder; then
    echo "  허브 PC 개발 폴더(.env HUB_TOKEN) — 라이브 DB 는 배포가 넣습니다(scripts/deploy-live.sh 종료 2 · 백업 뒤 apply-sql) · 여기선 그대로"
    return 0
  fi
  if any_busy "$PORT_MCP" "$PORT_API" "$P_MCP" "$P_API"; then # 앞에서 띄운 허브(셸 포트) · pm2 허브(.env 포트) 둘 다
    echo "  ⚠️ 포트 $BUSY_PORT 에서 허브가 받고 있어 넣지 않습니다 — 허브를 내리고(pm2 stop mcp-hub · npm run dev 는 Ctrl+C) 다시 bash init.sh"
    return 0
  fi
  ask "  넣을까요? 먼저 백업합니다($DB.pre-init-<시각> · VACUUM INTO)" Y || {
    echo "  ⚠️ 그대로 둡니다 — 새 코드가 없는 표 · 칸을 찾다 실패할 수 있습니다"
    return 0
  }
  bak="$DB.pre-init-$(date +%Y%m%d-%H%M%S)"
  INIT_DB="$DB" INIT_BAK="$bak" node -e '
const db = new (require("better-sqlite3"))(process.env.INIT_DB, { fileMustExist: true });
db.prepare("VACUUM INTO ?").run(process.env.INIT_BAK);
db.close();
' || fail "백업 $bak"
  echo "  백업 → $bak"
  out=$(DB_PATH="$DB" npx tsx scripts/apply-sql.ts "${todo[@]}" 2>&1) || {
    echo "$out"
    fail "빠진 drizzle 넣기(백업 = $bak)"
  }
  ledger_check
}

# 빌드가 있고 대시보드 소스보다 새것이면 0
ui_built() {
  [ -f "$UI_DIST/index.html" ] || return 1
  [ -z "$(find hub-ui/src hub-ui/public hub-ui/index.html hub-ui/vite.config.ts hub-ui/package-lock.json -newer "$UI_DIST/index.html" -print -quit 2> /dev/null)" ]
}

# start_app 앱 상태 기다릴포트 — 이미 떠 있으면 그대로 · 멈춰 있으면 pm2 start <앱>(저장된 env) · 없으면 ecosystem 으로
start_app() {
  case "$2" in
    here:online)
      echo "  $1 — 이미 떠 있습니다(그대로)"
      return 0
      ;;
    here:*) $PM2 start "$1" || fail "pm2 로 $1 다시 띄우기" ;;
    *) $PM2 start "$ECOSYSTEM" --only "$1" || fail "pm2 로 $1 띄우기" ;;
  esac
  wait_port "$3" 60 || fail "$1 이 60초 안에 포트 $3 을 열지 않았습니다 — pm2 logs $1 로 까닭을 보세요"
}

command -v node > /dev/null 2>&1 || fail "node 가 없습니다 — Node.js 를 먼저 설치하세요(package.json engines 의 판 이상)"

# 자리 · pm2 포트(머리 "자리" · 11-12 리포트 #2211 중-7) — scripts/hub-env.cjs 가 ecosystem 을 불러(그 파일이 .env 를 읽는다) 셸 env 위에 덮은 값
HUB_ENV=$(node scripts/hub-env.cjs "$ECOSYSTEM" --shell 2>&1) || fail "$ECOSYSTEM 을 읽을 수 없습니다: $HUB_ENV"
hub_env() { printf '%s\n' "$HUB_ENV" | sed -n "s/^$1=//p" | head -n 1; }
DB=$(hub_env DB)
DB_FROM=$(hub_env DB_FROM)
DATA=$(hub_env DATA)
TLS_DIR=$(hub_env TLS)
P_MCP=$(hub_env PORT_MCP) P_API=$(hub_env PORT_API) P_UI=$(hub_env PORT_UI)
# 같은 자리인가 — Windows(Git Bash)는 경로의 대소문자를 가리지 않는다(셸 d:/… · .env D:/… 처럼 드라이브 글자만 달라도 3 으로 멈추던 것 ·
# 11-13 리포트 #2211 묶음 E 남은 위험) · 그 밖의 OS 는 글자 그대로
same_place() {
  case "$(uname -s 2> /dev/null)" in
    MINGW* | MSYS* | CYGWIN*) [ "$(printf '%s' "$1" | tr 'A-Z' 'a-z')" = "$(printf '%s' "$2" | tr 'A-Z' 'a-z')" ] ;;
    *) [ "$1" = "$2" ] ;;
  esac
}
if [ -n "$(hub_env SHELL_DB_SET)" ] && ! same_place "$(hub_env DB_SHELL)" "$DB"; then
  echo "✗ 셸이 준 DB 자리($(hub_env DB_SHELL))와 pm2 가 허브에 줄 자리($DB — $ECOSYSTEM 이 읽는 .env 의 $DB_FROM)가 다릅니다"
  echo "  하나로 맞추고 다시(셸의 DB_PATH · HUB_DATA_DIR 를 지우거나 .env 를 고친다) — 이대로면 표를 까는 DB 와 허브가 여는 DB 가 갈린다"
  exit 3
fi

echo "MCP Agent Hub 준비 — $(pwd) · node $(node -v)"
# Node major required = package.json "engines" (read, not copied here). npm ci only warns about it, and the install step
# below hides warnings (--loglevel=error), so the check happens here: below it, native modules and the dashboard build can
# fail half-way — ask before going on (default: stop).
# INIT_PACKAGE_JSON = test hook (test/init-sh.test.ts) — another package.json to read the requirement from
NODE_NEED=$(node -p 'const m = /[0-9]+/.exec(String((require(require("path").resolve(process.argv[1])).engines || {}).node || "")); m ? m[0] : ""' "${INIT_PACKAGE_JSON:-package.json}")
if [ -n "$NODE_NEED" ] && [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_NEED" ]; then
  echo "⚠️ Node $(node -v) — 이 저장소는 Node $NODE_NEED 이상이 필요합니다(package.json engines) · 네이티브 모듈 · 대시보드 빌드가 실패할 수 있습니다"
  ask "  그래도 계속할까요?" N || fail "Node $NODE_NEED 이상으로 올린 뒤 다시"
fi
[ -n "$DATA" ] && echo "자료 폴더(HUB_DATA_DIR) = $DATA"
echo

deps_step ① "서버 의존성" . "$ROOT_MODULES" mcp-hub "npm ci"
deps_step ② "대시보드 의존성" hub-ui "$UI_MODULES" hub-ui "hub-ui 에서 npm ci"

SQLS=(drizzle/0*.sql)
[ -e "${SQLS[0]}" ] || fail "drizzle/*.sql 이 없습니다"
db_done=''
if ask "③ DB 표 만들기 — $DB 에 drizzle/*.sql ${#SQLS[@]}개를 순서대로(복사 아님 · 빈 DB 에 스키마만)" Y; then
  { [ -d node_modules/better-sqlite3 ] && [ -d node_modules/tsx ]; } || fail "서버 의존성이 없습니다 — ① 을 먼저"
  tables=$(db_tables) || fail "$DB 를 열 수 없습니다"
  make=1
  if [ "$tables" -gt 0 ]; then
    echo "  $DB 에 이미 표가 ${tables}개 있습니다 — 기본은 그대로 둡니다"
    if ask "  비우고 새로 만들까요? 옛 파일은 지우지 않고 $DB.before-init-<시각> 으로 옮깁니다" N; then
      for p in "$PORT_MCP" "$PORT_API" "$P_MCP" "$P_API"; do # 앞에서 띄운 허브(셸 포트) · pm2 허브(.env 포트) 둘 다
        if port_busy "$p"; then
          echo "✗ 포트 $p 에서 무엇이 받고 있습니다 — 떠 있는 허브의 DB 일 수 있어 옮기지 않습니다(허브를 내리거나 PORT_MCP · PORT_API 를 맞추고 다시)"
          exit 3
        fi
      done
      old="$DB.before-init-$(date +%Y%m%d-%H%M%S)"
      mv "$DB" "$old" || fail "$DB 를 옮기지 못했습니다(그 DB 를 연 프로세스가 있나요?)"
      # -wal 을 남기면 새 DB 가 남의 WAL 을 읽는다 — 못 옮기면 되돌린다
      if [ -e "$DB-wal" ] && ! mv "$DB-wal" "$old-wal"; then
        mv "$old" "$DB"
        fail "$DB-wal 을 옮기지 못해 되돌렸습니다"
      fi
      if [ -e "$DB-shm" ] && ! mv "$DB-shm" "$old-shm"; then
        if [ -e "$old-wal" ]; then mv "$old-wal" "$DB-wal"; fi
        mv "$old" "$DB"
        fail "$DB-shm 을 옮기지 못해 되돌렸습니다"
      fi
      echo "  옛 DB → $old"
    else
      echo "  건너뜀(그대로 둠)"
      make=''
      db_done=kept
      pending_sql
    fi
  fi
  if [ -n "$make" ]; then
    mkdir -p "$(dirname "$DB")" || fail "$(dirname "$DB") 를 만들 수 없습니다"
    out=$(DB_PATH="$DB" npx tsx scripts/apply-sql.ts --create "${SQLS[@]}" 2>&1) || { # 새 DB 는 --create 로만 생긴다(apply-sql 머리)
      echo "$out"
      fail "DB 표 만들기"
    }
    ledger_check
    db_done=made
  fi
fi

if tls_have; then
  echo "④ HTTPS 인증서 — $TLS_DIR 에 이미 있습니다(그대로 씀 · 허브와 대시보드가 HTTPS 로 뜹니다)"
elif ask "④ HTTPS 인증서(로컬 CA) 만들기 — $TLS_DIR · 안 만들면 평문 http" N; then
  [ -d node_modules/tsx ] || fail "서버 의존성이 없습니다 — ① 을 먼저"
  tls_args='--loopback-only'
  if ask "  다른 PC 에서도 붙나요? 이 PC 의 LAN 주소를 인증서에 넣습니다(아니면 127.0.0.1 · localhost 만)" N; then
    tls_args=''
  fi
  # shellcheck disable=SC2086 # tls_args 는 비었거나 한 낱말
  HUB_TLS_DIR="$TLS_DIR" npx tsx scripts/make-hub-tls.ts $tls_args --crl-port "$P_API"
  case $? in
    0) ;;
    2) echo "  ⚠️ openssl 이 없어 건너뜁니다 — 평문 http 로 뜹니다" ;;
    *) fail "HTTPS 인증서 만들기" ;;
  esac
fi

build_q="⑤ 대시보드 빌드(hub-ui 에서 npm run build — pm2 로 띄울 때 필요 · 앞에서 npm run dev 만 쓰면 없어도 됨)" build_d=Y
if ui_built; then
  echo "⑤ 대시보드 빌드 — 이미 있습니다(대시보드 소스보다 새것)"
  build_q="  다시 빌드할까요?" build_d=N
fi
if ask "$build_q" "$build_d"; then
  [ -d hub-ui/node_modules ] || fail "대시보드 의존성이 없습니다 — ② 를 먼저"
  # vite 의 "다음 큰 판의 native 설정 로더로는 못 읽는다" 안내를 끈다 — 개발 서버(dev.cjs)와 같다 · 오류처럼 읽혔다(10-30)
  (cd hub-ui && VITE_CONFIG_NATIVE_IGNORE_WARNING=true $NPM run build) || fail "대시보드 빌드"
fi

pm2_up=''
go='' relaunch=''
if ! command -v "${PM2%% *}" > /dev/null 2>&1; then
  if ask "⑥ pm2 로 띄우기(뒤에서 · 순서 = 허브 → 포트 확인 → 대시보드)" Y; then
    echo "  pm2 가 없습니다 — npm install -g pm2 뒤 다시(또는 아래 '앞에서 띄우기')"
  fi
else
  pm2_state
  if [ "$S_HUB" = here:online ] && [ "$S_UI" = here:online ]; then
    echo "⑥ pm2 — 이 폴더의 허브(mcp-hub)와 대시보드(hub-ui)가 이미 떠 있습니다"
    if ask "  다시 띄울까요? pm2 delete + start — .env 를 다시 읽습니다(pm2 restart 는 옛 env 그대로)" N; then
      go=1 relaunch=1
    else
      pm2_up=1
    fi
  elif ask "⑥ pm2 로 띄우기(뒤에서 · 순서 = 허브 → 포트 확인 → 대시보드)" Y; then
    go=1
  fi
fi
if [ -n "$go" ]; then
  if dev_folder; then
    echo "✗ $ENV_FILE 에 HUB_TOKEN 값이 있습니다 — 이 폴더의 ecosystem 으로 pm2 를 띄우지 않습니다(허브 PC 개발 폴더 규칙 · 배포는 scripts/deploy-live.sh)"
    exit 3
  fi
  for pair in "mcp-hub $S_HUB" "hub-ui $S_UI"; do
    read -r app st <<< "$pair"
    case "$st" in
      other:*)
        echo "✗ pm2 의 $app 은 다른 폴더의 것입니다 — 다른 허브를 덮지 않습니다(그 허브면 거기서 · 지우려면 pm2 delete $app)"
        exit 3
        ;;
      unknown)
        if $PM2 describe "$app" > /dev/null 2>&1; then
          echo "✗ pm2 에 $app 이 이미 있는데 어느 폴더 것인지 못 읽었습니다(pm2 jlist) — 덮지 않습니다(지우려면 pm2 delete $app)"
          exit 3
        fi
        ;;
    esac
  done
  if [ -n "$relaunch" ]; then
    $PM2 delete hub-ui > /dev/null 2>&1
    $PM2 delete mcp-hub > /dev/null 2>&1
    wait_free 30 "$P_MCP" "$P_API" "$P_UI" || fail "옛 허브 · 대시보드가 30초 안에 포트를 놓지 않았습니다"
    S_HUB=none S_UI=none
  fi
  # 띄울 앱의 포트만 본다 — 이미 떠 있는 이 폴더의 앱은 제 포트를 쥐고 있다
  want=()
  [ "$S_HUB" = here:online ] || want+=("$P_MCP" "$P_API")
  [ "$S_UI" = here:online ] || want+=("$P_UI")
  if [ ${#want[@]} -gt 0 ] && any_busy "${want[@]}"; then
    echo "✗ 포트 $BUSY_PORT 에서 무엇이 받고 있습니다 — 다른 허브가 떠 있으면 겹쳐 띄우지 않습니다"
    exit 3
  fi
  { [ -d node_modules/tsx ] && [ "$(db_tables 2> /dev/null || echo 0)" != 0 ]; } || fail "DB 표가 없습니다 — ③ 을 먼저"
  [ -f "$UI_DIST/index.html" ] || fail "대시보드 빌드가 없습니다 — ⑤ 를 먼저"
  # 허브 먼저 — REST(PORT_API)는 MCP 다음에 열리므로 그것을 기다린다
  start_app mcp-hub "$S_HUB" "$P_API"
  echo "  허브 떴음(포트 $P_MCP · $P_API)"
  start_app hub-ui "$S_UI" "$P_UI"
  echo "  대시보드 떴음(포트 $P_UI)"
  pm2_up=1
fi

echo
if [ -z "$db_done" ] && [ -d node_modules/better-sqlite3 ] && [ "$(db_tables 2> /dev/null || echo 0)" = 0 ]; then
  echo "⚠️ $DB 에 표가 없습니다 — 이대로 띄우면 모든 기능이 no such table 로 실패합니다(③ 을 하세요)"
fi
scheme=http
tls_have && scheme=https
if [ -n "$pm2_up" ]; then
  echo "떴습니다(pm2): MCP $scheme://<이 PC>:$P_MCP/mcp · REST :$P_API · 대시보드 $scheme://127.0.0.1:$P_UI"
  echo "  상태 = curl $scheme://127.0.0.1:$P_API/health · 로그 = pm2 logs · 멈춤 = pm2 stop mcp-hub hub-ui"
  echo "  pm2 save 로 목록을 저장하면 pm2 resurrect 로 다시 띄웁니다(재부팅 때 자동 시작 = pm2 startup — OS 마다 다름)"
else
  pre=''
  [ "$DB_FROM" = DB_PATH ] && pre="DB_PATH=$DB " # .env 에서 온 자리도 앞에서 띄울 때 실린다(허브는 .env 를 안 읽는다)
  [ -n "$DATA" ] && pre="${pre}HUB_DATA_DIR=$DATA "
  [ "$PORT_MCP" != 4000 ] && pre="${pre}PORT_MCP=$PORT_MCP "
  [ "$PORT_API" != 4001 ] && pre="${pre}PORT_API=$PORT_API "
  ui=''
  [ "$PORT_API" != 4001 ] && ui="PORT_API=$PORT_API "
  [ "$PORT_UI" != 5173 ] && ui="${ui}PORT_UI=$PORT_UI "
  [ -n "$DATA" ] && ui="${ui}HUB_DATA_DIR=$DATA "
  if [ "$scheme" = https ]; then off=''; else off='HUB_TLS=off '; fi
  devenv=$pre
  [ "$PORT_UI" != 5173 ] && devenv="${devenv}PORT_UI=$PORT_UI "
  echo "앞에서 띄우기($scheme) — 허브 → 포트 확인 → 대시보드 · Ctrl+C 로 둘 다(scripts/dev.cjs):"
  echo "  ${devenv}${off}npm run dev   # MCP $scheme://<이 PC>:$PORT_MCP/mcp · REST :$PORT_API · 대시보드 $scheme://127.0.0.1:$PORT_UI(이 PC 에서만)"
  echo "  따로 띄우려면: ${pre}${off}npx tsx src/index.ts · cd hub-ui && ${ui}npm run dev"
fi
if [ -n "$pm2_up" ]; then bind_at=".env 에 HUB_HOST=0.0.0.0 뒤 pm2 delete + start"; else bind_at="명령 앞에 HUB_HOST=0.0.0.0"; fi
if [ "$scheme" = https ]; then
  api=$PORT_API
  [ -n "$pm2_up" ] && api=$P_API
  echo "  받는 주소 기본 = 127.0.0.1(이 PC 안에서만) — 다른 PC 가 붙게 하려면 $bind_at(src/util/bind-host.ts)"
  echo "  → 그 뒤 곧바로 첫 계정: 이 PC 브라우저 https://127.0.0.1:$api/setup · 일회용 코드 = 기동 로그 \"계정이 아직 없다\" 줄의 파일(계정이 0 인 동안은 인증이 없어 같은 LAN 의 누구나 붙는다 · README \"첫 계정\")"
  echo "  HTTPS — 클라이언트는 $TLS_DIR/ca.pem 을 믿어야 합니다(NODE_EXTRA_CA_CERTS · 다른 PC 는 setup-hub-tls.sh)"
else
  echo "  받는 주소 기본 = 127.0.0.1(이 PC 안에서만) — 다른 PC 가 붙게 하려면 $bind_at(평문 = 인증이 없다 · 로그인은 HTTPS 허브만 · src/util/bind-host.ts)"
fi
if [ -z "${HUB_FILES_DIR:-}" ] && [ -z "$DATA" ] && [ -d ../mcphub-files ]; then
  echo "  ⚠️ 옆의 ../mcphub-files 를 다른 허브와 함께 쓰게 됩니다 — 따로 두려면 HUB_FILES_DIR 또는 HUB_DATA_DIR"
fi
