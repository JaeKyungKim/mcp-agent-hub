// pm2 launcher for Windows: 그 커밋의 묶은 판이 있으면 그것을(실행 폴더 · 기동 단축 10-22), 아니면 tsx CJS 훅 + TypeScript 입구.
// 고르기 = src/boot/live-bundle.cjs pick() — 던지지 않는다(모르면 tsx) · 개발 폴더(브랜치 HEAD)는 늘 tsx.
// 기동 구간 계측(10-22): node 가 뜬 시각 · 여기까지 · 적재 끝을 process.uptime() 으로 — pm2 의 pm_uptime 과 견주면
// 띄우기 → node 시작 → 첫 줄(pm2 감싸개까지) → 적재 끝 → listening(src/util/boot-timing.ts)으로 갈린다.
const up = () => process.uptime().toFixed(2);
const nodeStart = new Date(Date.now() - process.uptime() * 1000).toISOString();
const boot = require('./src/boot/live-bundle.cjs').pick(__dirname);
console.log(`${boot.line} · node 시작 ${nodeStart} · 여기까지 ${up()}s`);
if (boot.file) {
  process.setSourceMapsEnabled(true); // 오류 스택을 TS 파일 · 줄로(묶은 판 옆 .map · +0.07초)
  require(boot.file);
} else {
  require('tsx/cjs');
  require('./src/index.ts');
}
console.log(`[Boot] 적재 끝 · node 뜬 뒤 ${up()}s`);
