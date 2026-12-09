// 테스트 실행 환경 — `npm test` 가 `--import` 로 **모든 테스트 프로세스보다 먼저** 로드한다.
//
// ⚠️ freshness 캐시를 끈다. 기존 테스트들은 "커밋했으면 즉시 반영된다"를 단언하는데, 그건
// **밑단 freshness 의미**를 시험하는 것이지 캐시를 시험하는 게 아니다. 캐시가 켜져 있으면
// 그 테스트들이 캐시의 유계 낡음(기본 5초) 때문에 빨개지고, 그러면 원래 지키려던 의미가
// 무엇이었는지가 가려진다.
//
// 캐시 자체의 동작(적중·무효화·유계 낡음)은 test/freshness-cache.test.ts 가 **env 를 직접
// 조절해가며** 따로 시험한다. 즉 여기서 끈다고 캐시가 무검증이 되는 게 아니다.
process.env['FRESHNESS_TIP_TTL_MS'] = '0';

// ⚠️ 허브 언어를 지운다(다국어 2단계 · src/i18n/lang.ts) — 시험은 늘 기본(한국어)으로 시작한다. 셸에 HUB_LANG=en 이 있어도
// 한국어 글을 붙잡는 시험이 빨개지지 않게. 영어를 보는 시험은 setHubLangForTest 나 자식 프로세스 env 로 따로 켠다.
delete process.env['HUB_LANG'];
// 같은 까닭으로 스크립트 글 언어(다국어 3단계 · src/agent-scripts/*.sh 의 HUB_SCRIPT_LANG — 돌리는 셸이 고른다)도 지운다 — 시험이 띄우는 스크립트는
// 이 env 를 물려받는다. 영어 · 한국어를 고르는 시험(test/i18n-scripts.test.ts)은 자식 env 로 따로 준다.
delete process.env['HUB_SCRIPT_LANG'];

// ⚠️ Tools started by tests (make-hub-tls · auth-reset) read the shell only — scripts/use-hub-env.ts would otherwise copy this
// checkout's .env over their env (a developer's HUB_LANG · PORT_API · DB_PATH), and a test that hands a tool an empty value
// would see the .env value instead (test/ports.test.ts ④). test/use-hub-env.test.ts removes it for its own child processes.
process.env['HUB_ENV_SHELL_ONLY'] = '1';

// ⚠️ 로컬 git 시간 제한을 넓힌다(60초 · 허브 기본 10초 = src/git/run.ts). 전체 시험(`npm run check`)은 시험 파일을 한꺼번에
// 돌려 git 한 번이 10초를 넘기도 한다 — 그러면 freshness 가 설계대로 "판정 불가(unknown)"로 답해 신선도 의미를 보는 시험이
// 빨개진다(11-19 합친 check · test/one-source-g3.test.ts B1 · 로그 git.timeout). 시간 제한 자체는 test/git-run.test.ts ·
// test/git-local-timeout.test.ts 가 env 를 직접 정하거나 지워 따로 시험한다 — 여기서 넓힌다고 무검증이 되지 않는다.
process.env['GIT_LOCAL_TIMEOUT_MS'] = '60000';
