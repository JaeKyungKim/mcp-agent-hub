-- 관리 탭 2단계 — 이용 통계(하루 집계) · 오류 · 경고 요약(5분 창) (2026-11-21 · 기획 리포트 `hub-admin-page-plan` #2411 04 · 06 · 08 절 · D3)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 이용(툴 · 에이전트 · REST 경로 · 주소)과 오류 · 경고는 로그 5분 요약(`[MCP] Calls(5m)` · `[HTTP] Reqs(5m)` · `[HTTP] Clients(5m)` ·
-- `[Log] Issues(5m)`)에만 있었다 — 지난 날은 로그 파일을 열어야 보고, 에이전트별 툴 수는 어디에도 없었다. 같은 셈을 DB 에 남긴다
-- (기획 04 ⓐ — 로그 글을 읽어 그리면 문구가 바뀔 때 조용히 깨진다).
--
-- ── 표 둘 ───────────────────────────────────────────────────────────────────────
-- · usage_daily — 하루(허브 현지 날짜) × 종류 × 이름 × 갈래 → 수. 보관 90일(D3).
--     kind = tool → name = 툴 이름 · sub = 에이전트 ID(호출자 칸이 세션 신원과 맞으면 그것 · 아니면 세션 첫 신원 · 모르면 '')
--                   (Calls(5m) 와 같은 자리 · 같은 셈 = 허브에 닿은 tools/call)
--     kind = rest → name = 'GET /reports/:id'(경로 패턴 · Reqs(5m) 와 같은 키) · sub = ''
--     kind = ip   → name = 주소(MCP = 세션 주소 · REST = Clients(5m) 와 같은 주소) · sub = mcp | rest
-- · log_issues_5m — 5분 창 끝(at) × 사건 키 → 수준 · 수(`[Log] Issues(5m)` 와 같은 창 · 같은 셈 · 경고 이상만). 보관 30일(D3).
--     ⛔ 묶음(group — 주소 · 경로 · 에이전트가 섞인다)은 싣지 않는다 · 수준 × 키 × 수만.
-- 쓰는 쪽 = src/admin/stats.ts — ⛔ 요청마다 DB 에 쓰지 않는다: 메모리에 모아 5분 요약 때(창마다) 한 번 · immediate 트랜잭션 ·
--   실패하면 그 수를 다음 창에 다시(호출 · 응답은 그대로) · 끝날 때 남은 것. 정리 = 같은 파일 하루 한 번(90일 · 30일 지난 줄).
--
-- ── 감시 표(write_gen) ───────────────────────────────────────────────────────────
-- 두 표 다 감시 대상이다(0025 · 0035 와 같은 트리거 · 짝 = src/api/change-token.ts WATCHED_TABLES · hub-ui/src/live/changes.ts) —
-- 관리 탭이 changed 이벤트 + 60초 안전망으로 다시 읽고(기획 05), 두 REST 가 싼 변경 토큰을 건다(시계는 날짜로만 읽어 identity 에).
-- 쓰기는 5분에 한 번 묶음(수십 ~ 수백 줄)이라 세대 +1 도 그만큼이다.
--
-- ── 배포 ────────────────────────────────────────────────────────────────────────
-- 새 표 둘(IF NOT EXISTS · 외래 키 0) + 세대 행 · 트리거 — 옛 코드는 이 표를 모른다 → DB 를 먼저 적용해도 안전 · 되돌리기 = 앞 커밋으로 같은 배포 명령(표는 남아도 무해).
-- 거꾸로(새 코드 + 이 파일 없는 DB)면 쓰기가 실패해 error 줄이 남고 수는 메모리에 남는다(응답은 그대로 · 변경 토큰은 본문 해시로 되돌아간다).
-- 배포 = 백업(hub.db.pre-0047-<커밋>) → `DB_PATH=<라이브 DB> npx tsx scripts/apply-sql.ts drizzle/0047_admin_stats.sql` → `deploy-live.sh <커밋> --migrated`.
-- ⚠️ 트리거는 schema.ts 에 없다(SQL 에만).
CREATE TABLE IF NOT EXISTS `usage_daily` (
  `day` text NOT NULL,                            -- 허브 현지 날짜 YYYY-MM-DD(read_auth_daily 와 같은 시계)
  `kind` text NOT NULL,                           -- tool | rest | ip
  `name` text NOT NULL,                           -- 툴 이름 · 'GET /경로/:패턴' · 주소
  `sub` text NOT NULL DEFAULT '',                 -- tool = 에이전트 ID('' = 모름) · rest = '' · ip = mcp | rest
  `n` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `kind`, `name`, `sub`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `log_issues_5m` (
  `at` text NOT NULL,                             -- 창 끝 ISO+Z
  `day` text NOT NULL,                            -- 창 끝의 허브 현지 날짜
  `level` text NOT NULL,                          -- warn | error | critical
  `key` text NOT NULL,                            -- 사건 키(src/util/log-events.ts)
  `n` integer NOT NULL DEFAULT 0,
  PRIMARY KEY (`at`, `key`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_log_issues_5m_day` ON `log_issues_5m` (`day`);
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('usage_daily', 0),
	('log_issues_5m', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_usage_daily_ai` AFTER INSERT ON `usage_daily` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('usage_daily', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_usage_daily_au` AFTER UPDATE ON `usage_daily` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('usage_daily', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_usage_daily_ad` AFTER DELETE ON `usage_daily` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('usage_daily', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_log_issues_5m_ai` AFTER INSERT ON `log_issues_5m` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('log_issues_5m', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_log_issues_5m_au` AFTER UPDATE ON `log_issues_5m` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('log_issues_5m', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_log_issues_5m_ad` AFTER DELETE ON `log_issues_5m` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('log_issues_5m', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
