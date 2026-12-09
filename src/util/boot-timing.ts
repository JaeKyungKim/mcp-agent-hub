/**
 * 기동 구간 계측 — "node 가 뜬 뒤 몇 초"를 기동 줄 끝에 붙인다(2026-10-22).
 *
 * 왜: 10-22 69506f4 배포 때 pm2 가 자식을 띄운 시각(pm_uptime)부터 허브가 빌드 정보를 셀 때까지 5.9초였는데, 같은 실행 폴더를
 * 옆 포트로 띄우면 1.3~1.9초였다. pm2 로그의 시각은 초 단위 · 데몬이 받은 시각이라 어느 구간이 긴지 가를 수 없었다.
 * process.uptime() 은 그 프로세스 안에서 재므로 로그가 늦게 찍혀도 값은 그대로다.
 * 구간: start-server.js 의 `[Boot] … · node 시작 <ISO> · 여기까지 N.NNs`(pm2 감싸개까지) → `[Boot] 적재 끝 · node 뜬 뒤`
 * (묶은 판 · tsx 입구 평가) → listening 줄 끝(여기). 읽는 법 = docs/claude/commands.md `[Boot]`.
 */
export const sinceNodeStart = (): string => `node 뜬 뒤 ${process.uptime().toFixed(2)}s`;
