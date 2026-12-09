// .env 로더 (의존성 없음) — 비밀값은 git 추적되는 이 파일에 넣지 않고 .env(gitignore)에서 읽음
const fs = require('fs');
const path = require('path');

// ⛔ 이 파일로 pm2 를 부를 수 있는 곳은 실행 폴더뿐이다 — 이 저장소 본체 옆 mcphub-live(이 저장소의 worktree · scripts/deploy-live.sh 의
// 실행 폴더 · MCPHUB_LIVE_DIR 로 바꿈)가 있을 때(허브 PC 의 배포 구조 · 2026-11-12 리포트 #2211 중-6). 같은 이름 앱(mcp-hub)이 이미 있으면
// pm2 는 이 파일의 cwd · script · env 로 **그 앱을 다시 띄운다**(pm2 6: `pm2 start <이 파일>` → restartProcessId + updateEnv · 앱 설정을
// pm2_env 에 덮는다) — 개발 폴더 · worktree 에서 한 줄이면 라이브가 그 폴더의 코드(커밋 안 한 수정까지) + 그 .env(
// HUB_HOST 없음 = 127.0.0.1 = 다른 PC 가 허브를 잃는다)로 다시 뜬다. **pm2 가 이 파일을 읽을 때만** 던진다 — pm2 는 던지는 파일을
// "malformated" 로 거절하고 아무 앱도 건드리지 않는다. init.sh · 예행 기동 · 배포(scripts/hub-env.cjs)는 읽기만 해서 그대로 된다.
// 배포 구조가 없는 곳(공개 저장소를 받은 PC)은 해당 없음. 시험 = test/hub-env.test.ts(가짜 배포 구조 + pm2 자리의 가짜 입구).
(function liveFolderOnly() {
  const loader = String((require.main && require.main.filename) || process.argv[1] || '');
  if (!/[\\/]pm2[\\/](bin|lib)[\\/]/i.test(loader)) return; // pm2 가 읽는 때만
  const commonGitDir = (dir) => {
    // 그 폴더가 속한 저장소의 .git — 본체면 <폴더>/.git · worktree 면 .git 파일의 gitdir(<본체>/.git/worktrees/<이름>)의 두 단계 위
    try {
      const g = path.join(dir, '.git');
      if (fs.statSync(g).isDirectory()) return path.resolve(g);
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(g, 'utf8'));
      const wt = m ? path.resolve(dir, m[1]) : '';
      return wt && path.basename(path.dirname(wt)) === 'worktrees' ? path.dirname(path.dirname(wt)) : null;
    } catch {
      return null;
    }
  };
  // 견주기 전에 실제 자리로 푼다 — git 이 적은 gitdir 은 긴 이름인데 __dirname 은 8.3 짧은 이름(RUNNER~1 꼴)일 수 있다(12-02 CI 러너)
  const real = (p) => {
    try {
      return fs.realpathSync.native(p);
    } catch {
      return path.resolve(p);
    }
  };
  const same = (a, b) => {
    const [x, y] = [real(a), real(b)];
    return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
  };
  const common = commonGitDir(__dirname);
  if (!common) return;
  const live = path.resolve(process.env.MCPHUB_LIVE_DIR || path.join(path.dirname(path.dirname(common)), 'mcphub-live'));
  const liveCommon = commonGitDir(live);
  if (!liveCommon || !same(liveCommon, common) || same(live, __dirname)) return;
  throw new Error(
    `이 폴더(${__dirname})의 ecosystem.config.js 로 pm2 를 부르지 않는다 — 라이브는 실행 폴더 ${live} 의 것을 쓴다 ` +
      `(배포 = bash scripts/deploy-live.sh <커밋> · env 를 바꿀 때 = pm2 delete mcp-hub → pm2 start "${live}/ecosystem.config.js" --only mcp-hub → pm2 save · 루트 CLAUDE.md ⛔ · 리포트 #2211 중-6)`,
  );
})();

function loadEnv(file) {
  try {
    const txt = fs.readFileSync(path.join(__dirname, file), 'utf8');
    const out = {};
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
      if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    return out;
  } catch {
    return {};
  }
}
const secrets = loadEnv('.env');

// 실행 전용 폴더(2026-10-11 · 소유자 결정) — pm2 는 개발 폴더가 아니라 배포한 커밋에 고정된 폴더(git worktree --detach)를
// 띄운다. 그래야 절전 복귀·재부팅 때 작업 중인 코드가 배포되지 않는다(10-11 07:20 실제 사고).
// 데이터·로그는 개발 폴더 자리를 그대로 쓴다 — 그 폴더의 .env 가 경로를 준다(없으면 예전과 같은 기본값):
//   DB_PATH             = hub.db 위치(없으면 cwd/hub.db — 실행 폴더에선 빈 DB 가 생긴다)
//   FEATURE_GUIDE_REPOS = mcp_hub 가이드 freshness 를 볼 저장소(없으면 실행 폴더 = 배포한 커밋)
//   LOG_DIR             = 로그 폴더(없으면 cwd/logs)
//   HUB_DATA_DIR        = 자료 폴더 하나(10-29 · src/util/data-dir.ts — 위 둘과 같이 쓰면 개별 칸이 이긴다)
//   HUB_LANG            = 모델에게 가는 글의 언어 ko | en(11-14 · src/i18n/lang.ts · 없으면 ko) — .env 에 없으면 앱 설정이 예전과 같다
//                         (넣거나 바꾸면 배포가 종료 3 = pm2 delete + start · 영어로 바꾸면 툴 지문이 바뀌어 hub:tools 알림 — docs/claude/i18n.md)
//   FEATURE_GUIDE_REPO_PROTOCOLS = 기능 가이드 repo 등록이 https 밖에 받을 전송(ssh · git — 쉼표 · 12-01 공개 계획 #3466 1b ② · 없으면 https 만)
//                         ⭐ 이 허브는 ssh 등록이 있다 → 실행 폴더 .env 에 =ssh (없으면 그 등록의 동기화 · 자동 fetch 가 거절된다)
//   FEATURE_GUIDE_REPO_MAX_MB    = 미러 하나의 크기 상한(MB · 0 = 끔 · 없으면 1024 · #3466 1b ③)
//                         (두 칸 모두 .env 에 없으면 앱 설정이 예전과 같다 — 넣으면 배포가 종료 3 = pm2 delete + start · src/feature-guides/repo-registry.ts)
// The README "Configuration" table is the contract: every variable listed there is passed when .env sets it
// (HUB_TLS · HUB_TRUSTED_PROXIES · HUB_ALLOWED_HOSTS · MCP_BODY_LIMIT were silently dropped before — test/ecosystem-env.test.ts).
// Unset keys add nothing, so a .env without them leaves the app settings (and the deploy's settings hash) unchanged.
const HUB_KEYS = [
  'DB_PATH',
  'FEATURE_GUIDE_REPOS',
  'FEATURE_GUIDE_REPO_PROTOCOLS',
  'FEATURE_GUIDE_REPO_MAX_MB',
  'HUB_DATA_DIR',
  'HUB_LANG',
  'HUB_TLS',
  'HUB_TRUSTED_PROXIES',
  'HUB_ALLOWED_HOSTS',
  'MCP_BODY_LIMIT',
];
/** The dashboard server reads the certificate folder, HTTPS on/off and the plain-HTTP Host rule. */
const UI_KEYS = ['HUB_DATA_DIR', 'HUB_TLS', 'HUB_ALLOWED_HOSTS'];
const passThrough = {};
for (const k of HUB_KEYS) if (secrets[k]) passThrough[k] = secrets[k];
const uiPassThrough = {};
for (const k of UI_KEYS) if (secrets[k]) uiPassThrough[k] = secrets[k];
// 받는 주소 · 포트(10-29 · src/util/bind-host.ts) — .env 에 없으면 이 PC 안에서만(127.0.0.1) · 4000 · 4001 · 5173.
// ⭐ 허브 PC(LAN 허브)는 실행 폴더 .env 에 HUB_HOST=0.0.0.0 — 없으면 scripts/deploy-live.sh 가 멈춘다(다른 PC 가 허브를 잃는다).
const HUB_HOST = secrets.HUB_HOST || '127.0.0.1';
const PORT_MCP = secrets.PORT_MCP || '4000';
const PORT_API = secrets.PORT_API || '4001';
const PORT_UI = secrets.PORT_UI || '5173';
const LOG_DIR = secrets.LOG_DIR || 'logs';
const logFile = (name) => path.join(LOG_DIR, name);

/** @type {import('pm2').StartOptions[]} */
module.exports = {
  apps: [
    {
      // MCP 서버 (port 4000) + REST API (port 4001) — 단일 프로세스
      name: 'mcp-hub',
      script: './start-server.js',
      cwd: __dirname,
      watch: false,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        PORT_MCP,
        PORT_API,
        HUB_HOST,
        ...passThrough,
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: logFile('mcp-hub-error.log'),
      out_file: logFile('mcp-hub-out.log'),
      merge_logs: true,
    },
    {
      // 대시보드(5173) — 운영 서버 hub-ui/ui-server.ts(Node 기본 모듈만 · dist 를 내주고 /api 를 허브로 · 11-26 ADR-005 D8).
      // 옛 ./start-ui.cjs(vite preview)를 바꿨다 — 이 줄이 바뀐 배포는 종료 3(pm2 delete hub-ui → pm2 start <실행 폴더>/ecosystem.config.js --only hub-ui → pm2 save)
      name: 'hub-ui',
      script: './serve-ui.cjs',
      cwd: `${__dirname}/hub-ui`,
      watch: false,
      autorestart: true,
      max_restarts: 5,
      restart_delay: 3000,
      env: {
        NODE_ENV: 'production',
        // 받는 주소 · 포트 · /api 프록시가 붙을 REST 포트 · 인증서 자리(HUB_DATA_DIR/tls) — 허브와 같은 값(10-29)
        HUB_HOST,
        PORT_UI,
        PORT_API,
        ...uiPassThrough,
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: logFile('hub-ui-error.log'),
      out_file: logFile('hub-ui-out.log'),
      merge_logs: true,
    },
  ],
};
