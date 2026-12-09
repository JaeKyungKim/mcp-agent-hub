// 설치 꾸러미로 떴나(ADR-005 #3171 ③ · D9) — 꾸러미를 묶을 때만 esbuild 가 `__HUB_PACKAGE__` 를 true 로 넣는다(scripts/build-package.ts).
// tsx · 실행 폴더의 묶은 판(src/boot/live-bundle.cjs)에는 값이 없다 → false — 이 PC 의 라이브 길은 이 값으로 아무것도 바뀌지 않는다.
// 꾸러미에서 달라지는 것(이 값을 읽는 곳 · 늘리면 여기 적는다):
//   src/util/build-info.ts   /health 의 판 · 커밋 = 꾸러미 도장(stamp.json) · git 을 부르지 않는다 · boot = 'package'
//   src/db/sqlite-open.ts    better-sqlite3 의 nativeBinding = 꾸러미의 .node(prebuilds/<os>-<arch>.node · 그 OS 판만 싣는다)
//   src/git/freshness.ts     mcp_hub 의 기본 저장소(이 파일의 두 단계 위)를 두지 않는다 — 꾸러미 폴더는 git 저장소가 아니다
//   scripts/make-hub-tls.ts  끝 안내 "다음:" 줄 — 꾸러미엔 배포가 없다(install.cjs 가 띄운다 · 손으로 돌렸으면 --relaunch)
//   src/auth/reset-command.ts 다시 정하기 명령 글(/help/login 8 절 · 첫 등록 화면 · TOTP 상자 로그 · auth-reset 사용법) = 꾸러미 폴더의 node tools/auth-reset.cjs
//   src/util/tls-command.ts  인증서 만들기 명령 글(HTTPS 안내 · 인증서 경고 · /auth/me tlsCmd → 대시보드) = node tools/make-hub-tls.cjs · 다시 띄우기 = node install.cjs --relaunch
//   src/admin/ops.ts         관리 탭 운영 카드 = 꾸러미 규칙(꾸러미 .env · 자리 규칙 · 꾸러미 파일 ↔ 도장 · 도장의 OS · Node — 꾸러미 start.cjs 의 검사로)
// 자리(__dirname)는 이 값이 아니라 묶기가 맡는다 — 꾸러미 판은 파일마다 __dirname 을 "꾸러미 자리 + 상대 경로"로 바꾼다(build-package.ts relPaths).
declare const __HUB_PACKAGE__: boolean | undefined;

export const IN_PACKAGE: boolean = typeof __HUB_PACKAGE__ !== 'undefined' && __HUB_PACKAGE__ === true;
