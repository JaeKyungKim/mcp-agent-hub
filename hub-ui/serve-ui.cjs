// pm2 의 hub-ui 입구 — 대시보드 운영 서버(ui-server.ts · Node 기본 모듈만)를 이 프로세스 안에서 띄운다(11-26 · ADR-005 #3171 D8).
// 옛 입구 start-ui.cjs 는 vite preview 를 자식으로 띄웠다(vite · rolldown · lightningcss 네이티브가 운영에 필요했다) — 이제 vite 는
// 개발(vite dev) · 빌드(vite build)에만 쓴다.
// TypeScript 는 tsx 의 tsImport 로 싣는다(저장소 뿌리 node_modules 의 tsx — 허브 start-server.js 의 tsx 길과 같은 꾸러미 · 전역 등록 없이
// 이 파일 하나만). 자식 프로세스 · 셸 없음 — pm2 의 pid 가 곧 서버다(배포의 hub-ui 멈춤 확인이 그 pid 를 본다).
// 포트 · 받는 주소 · 인증서 · /api 의 REST 포트 = env(PORT_UI · HUB_HOST · HUB_TLS_DIR | HUB_DATA_DIR · PORT_API · HUB_TLS · HUB_UI_TLS) —
// 읽는 곳은 ui-server.ts 의 uiServerConfig 하나(기본값 = src/util/ports.ts · bind-host.ts · data-dir.ts — 여기 다시 적지 않는다).
// 내줄 빌드 = 이 폴더의 dist(npm --prefix hub-ui run build) — 요청마다 읽으므로 배포의 UI 빌드는 다시 띄우지 않아도 나간다.
// 꾸러미(③)는 ui-server.ts 를 허브처럼 한 파일로 묶어 같은 runFromEnv 를 부르면 된다(그 파일은 import.meta · __dirname 을 안 쓴다).
const path = require('path');
const { tsImport } = require('tsx/esm/api');

tsImport('./ui-server.ts', __filename)
  .then((m) => m.runFromEnv({ distDir: path.join(__dirname, 'dist') }))
  .catch((err) => {
    console.error(`[UI] 대시보드 서버를 싣지 못했다 — ${err && err.stack ? err.stack : err} code=ui.load_failed`);
    process.exit(1);
  });
