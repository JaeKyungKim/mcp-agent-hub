-- 읽기 셋의 머리 갈래 하루 셈 (2026-11-20 · 사람 로그인 3단계 ① 세기 · 계획 리포트 #2584 Q1 "먼저 센다")
--
-- ── 무엇을 ────────────────────────────────────────────────────────────
-- · read_auth_daily — 검사 없이 열린 비공개 REST 셋(`GET /agents/:id/inbox` · `GET /machines` · `GET /machines/:name` —
--   test/access-unchecked.test.ts 목록)이 부를 때 무슨 머리를 실었는지를 날 · 경로 · 갈래 · 주소별로 센다(응답은 그대로 · 막지 않는다).
--   3단계 ② 가 이 수가 0 이 된 갈래부터 토큰을 필수로 한다(허브 PC 운영 예외는 그대로).
-- · 꼴은 shell_auth_daily(0040 · 셸 쓰기)와 같다 — 따로 둔 까닭 = 셸 쓰기 셈은 2a-3 이 거절한 수로 읽는다(대시보드 "셸은 거절한 수")
--   · 이 셋은 지금 막지 않는 읽기라 섞으면 그 수가 부풀고, 되돌린 옛 코드도 이 표를 모른 채 그대로 돈다.
--
-- ── 칸 ──────────────────────────────────────────────────────────────
-- route = inbox | machines | machine · kind = none | script | device | ops | hub_pc | session | invalid | other
--   (hub_pc = 허브 PC 직접 · 머리 없음 — 잠금 확인 · 배포 · 예행 기동의 운영 예외 · session = 대시보드 쿠키)
-- 쓰는 쪽 = src/auth/read-auth.ts — 요청마다 DB 에 쓰지 않고 메모리에 모아 1분마다 한 번(inbox 는 하루 수천 번이다) · 기동 · 끝날 때 남은 것.
--
-- ── 배포 ────────────────────────────────────────────────────────────
-- 새 표 하나(IF NOT EXISTS · 감시 표 아님 · 외래 키 · 트리거 0) — 옛 코드는 이 표를 모른다 → 되돌리기 = 앞 커밋으로 같은 배포 명령(표는 남아도 무해).
-- 배포 = 백업(hub.db.pre-0045-<커밋>) → `DB_PATH=<라이브 DB> npx tsx scripts/apply-sql.ts drizzle/0045_read_auth_daily.sql` → `deploy-live.sh <커밋> --migrated`.
CREATE TABLE IF NOT EXISTS `read_auth_daily` (
  `day` text NOT NULL,                            -- 허브 현지 날짜 YYYY-MM-DD(mcp_auth_daily · shell_auth_daily 와 같은 시계)
  `route` text NOT NULL,                          -- inbox | machines | machine
  `kind` text NOT NULL,                           -- none | script | device | ops | hub_pc | session | invalid | other
  `ip` text NOT NULL,
  `requests` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `route`, `kind`, `ip`)
);
