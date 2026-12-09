// 설치 꾸러미의 pm2 설정 — 꾸러미 뿌리에 ecosystem.config.js 로 실린다(ADR-005 #3171 D10 · D11 · 만드는 곳 = scripts/build-package.ts).
// 저장소 뿌리의 ecosystem.config.js(이 허브 PC 의 실행 폴더용 — 실행 폴더 가드 · start-server.js · serve-ui.cjs)와 다른 파일이다.
//
// 값 = 이 폴더의 .env(node install.cjs 가 쓴다 · 손으로 고쳐도 된다) — 해석은 start.cjs 의 loadEnv(루트 ecosystem 과 같은 꼴).
// 앱 둘: mcp-hub(./start.cjs → hub.cjs · MCP + REST) · hub-ui(./ui-server.cjs · 대시보드 · Node 기본 모듈만).
// 자리 셋은 꾸러미 밖(D10): HUB_DATA_DIR(자료 · DB · 인증서 · 파일 · 백업) · HUB_KEYS_DIR(키 · 자료와 다른 자리) · LOG_DIR(pm2 로그) —
//   셋 다 허브에 넘긴다(루트 ecosystem 이 넘기는 넷 DB_PATH · FEATURE_GUIDE_REPOS · HUB_DATA_DIR · HUB_LANG 에는 HUB_KEYS_DIR 가 없다 — 05e).
// .env 가 없거나 자리가 규칙에 어긋나면 **던진다** — pm2 는 던지는 설정 파일을 거절하고 아무 앱도 띄우지 않는다(꾸러미 폴더 안에 빈 DB 가
//   생기지 않게 · start.cjs 도 같은 규칙으로 멈춘다).
// ⛔ pm2 restart 금지 — env 는 pm2 delete + start 로만 바뀐다(stop · start 는 옛 env 그대로) · 바꾼 뒤 pm2 save(D11). node install.cjs 를
//   다시 돌리면 그것을 한다. 메모리 상한(max_memory_restart)은 Windows 에서 돌지 않았다(10-28 실측) — 넣지 않는다.
// 앱의 node(interpreter) = install.cjs 가 넘긴 자기 node(HUB_INSTALL_NODE — 도장의 Node 판 검사를 지난 것) · 없으면(손으로 pm2 start) 이 설정을 읽는 node —
//   둘 다 링크를 풀어 실제 자리로 적는다. 안 주면 pm2 는 .cjs 앱에 pm2 를 부른 node 의 전체 경로를 dump 에 적는데, fnm 은 그것이 셸마다
//   만드는 임시 링크(fnm_multishells 아래)라 로그온 때 pm2 resurrect 가 못 찾을 수 있다(12-01 ④ 실기기). 뜨는 꼴은 전과 같다(pm2 는
//   interpreter 가 node 로 끝날 때만 감싸개를 쓴다 — Windows 의 전체 경로 node.exe 는 전에도 감싸개 없이 떴다).
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv, settingsProblem, SHELL_DROP } = require('./start.cjs');

/** 링크를 푼 실제 자리 — 못 풀면 그대로(없는 자리면 pm2 가 거절한다) */
function realNode(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}
const NODE = realNode(process.env.HUB_INSTALL_NODE || process.execPath);

const env = loadEnv(path.join(__dirname, '.env'));
if (env === null) throw new Error(`${path.join(__dirname, '.env')} 가 없다 — 먼저 이 폴더에서 node install.cjs`);
const bad = settingsProblem(env, __dirname);
if (bad) throw new Error(bad);
if (!env.LOG_DIR) throw new Error('LOG_DIR 가 없다 — node install.cjs 로 로그 자리를 고른다(기본 = 꾸러미 안 logs 는 판을 바꾸면 사라진다)');

/** .env 에 값이 있는 것만 */
const pick = (keys) => Object.fromEntries(keys.filter((k) => env[k]).map((k) => [k, env[k]]));
const HUB_HOST = env.HUB_HOST || '127.0.0.1';
const PORT_MCP = env.PORT_MCP || '4000';
const PORT_API = env.PORT_API || '4001';
const PORT_UI = env.PORT_UI || '5173';
const logFile = (name) => path.join(env.LOG_DIR, name);

/** 허브가 읽는 자리 · 동작 env(있을 때만) — 개별 자리(HUB_TLS_DIR · HUB_FILES_DIR …)는 HUB_DATA_DIR 아래 기본을 바꿀 때만 */
const HUB_PASS = ['HUB_DATA_DIR', 'HUB_KEYS_DIR', 'LOG_DIR', 'HUB_LANG', 'DB_PATH', 'HUB_TLS_DIR', 'HUB_FILES_DIR', 'FEATURE_GUIDE_CLONES_DIR', 'FEATURE_GUIDE_REPOS', 'HUB_ALLOWED_HOSTS', 'HUB_TRUSTED_PROXIES', 'HUB_TLS', 'MCP_BODY_LIMIT'];
/** 대시보드 서버가 읽는 것 — 인증서 자리(HUB_TLS_DIR › HUB_DATA_DIR/tls) · 평문일 때의 Host 규칙 */
// HUB_TLS · MCP_BODY_LIMIT: README Configuration lists them, so a value in .env is passed (a shell value is still dropped — SHELL_DROP).
const UI_PASS = ['HUB_DATA_DIR', 'HUB_TLS_DIR', 'LOG_DIR', 'HUB_ALLOWED_HOSTS', 'HUB_TLS'];
/**
 * pm2 start 를 부른 셸의 env 에서 걷는 칸(start.cjs SHELL_DROP — 이름에 들어 있으면) — pm2 는 그 셸 env 를 앱 env 아래에 깔고 pm2 save 로
 * dump 에 남긴다(셸의 DB_PATH 가 HUB_DATA_DIR 를 이기고 · HUB_TLS=off 가 LAN 을 평문으로 · 12-08 리뷰 I1). 값은 위 env(.env)에서만 온다.
 */
const FILTER_ENV = [...SHELL_DROP];

module.exports = {
  apps: [
    {
      name: 'mcp-hub',
      script: './start.cjs',
      interpreter: NODE,
      cwd: __dirname,
      filter_env: FILTER_ENV,
      watch: false,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      env: { NODE_ENV: 'production', PORT_MCP, PORT_API, HUB_HOST, ...pick(HUB_PASS) },
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: logFile('mcp-hub-error.log'),
      out_file: logFile('mcp-hub-out.log'),
      merge_logs: true,
    },
    {
      name: 'hub-ui',
      script: './ui-server.cjs',
      interpreter: NODE,
      cwd: __dirname,
      filter_env: FILTER_ENV,
      watch: false,
      autorestart: true,
      max_restarts: 5,
      restart_delay: 3000,
      env: { NODE_ENV: 'production', HUB_HOST, PORT_UI, PORT_API, ...pick(UI_PASS) },
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: logFile('hub-ui-error.log'),
      out_file: logFile('hub-ui-out.log'),
      merge_logs: true,
    },
  ],
};
