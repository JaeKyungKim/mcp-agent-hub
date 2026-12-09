-- 리포트 카테고리(대분류) — 문서 단위 한 줄(2026-11-23 · 기획 리포트 #2785 hub-report-templates-plan 3판 · P1 · P2 · P3)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 템플릿이 design-report 하나뿐이라 모든 문서가 같은 꼴로 등록되고, 종류는 meta.tag 글로 제각각 적혔다(11-21 실측 · 문서 924).
-- 대분류 다섯(리포트 · 기획서 · 설계 · 운영/안내 · 일반)으로 목록을 거르게 한다.
--
-- ── 표 하나 ─────────────────────────────────────────────────────────────────────
-- · report_categories — (workspace, name) 한 줄 = **고른 대분류만**(상태 · ★ 와 같은 꼴 · 판은 그대로 · reports 는 append-only 0023).
--     줄이 없으면 대분류 = 그 name 최신 판의 템플릿이 정한 기본값(src/reports/templates.ts categoryOfTemplate · 목록 밖 템플릿 = 일반) —
--     그래서 등록은 이 표에 쓰지 않는다(템플릿을 고르면 대분류가 따라온다). 줄이 있으면 판이 바뀌어도 그 값(문서 단위 · 상태처럼 풀리지 않는다).
--     이름 검사는 코드(REPORT_CATEGORIES — DB CHECK 없음 · tech 상태 링 · report_status 선례) · 쓰는 곳 = src/reports/category-store.ts 하나
--     (immediate 트랜잭션) — 부르는 길 = 대시보드 카드(사람만 · PUT /workspaces/:ws/reports/category · 11-23 소유자 A안 · 지우기 = 'default')
--     · 옛 문서 분류 넣기(scripts/import-report-categories.ts). MCP 툴은 없다 — 에이전트는 템플릿으로만.
--     name 없는 리포트는 줄을 못 가진다(템플릿 기본값만).
--
-- ── 감시 표(write_gen) ───────────────────────────────────────────────────────────
-- Reports 목록(GET /workspaces/:ws/reports · MCP list_reports)이 이 표를 읽는다 → 감시 대상(0035 · 0048 과 같은 트리거 · 짝 =
-- src/api/change-token.ts WATCHED_TABLES · hub-ui/src/live/changes.ts LIVE_DEPS.reports) — 분류를 넣으면 열린 대시보드가 changed 로 다시 읽는다.
--
-- ── 배포 ────────────────────────────────────────────────────────────────────────
-- 새 표 하나(IF NOT EXISTS) + 세대 행 · 트리거 — 옛 코드는 이 표를 모른다 → DB 를 먼저 적용해도 안전 · 되돌리기 = 앞 커밋으로 같은 배포 명령(표는 남아도 무해).
-- 거꾸로(새 코드 + 이 파일 없는 DB)면 리포트 목록이 이 표를 못 읽어 500 — 그래서 DB 먼저(백업 hub.db.pre-0049-<커밋> → apply-sql → --migrated).
-- ⚠️ 트리거는 schema.ts 에 없다(SQL 에만).
CREATE TABLE IF NOT EXISTS `report_categories` (
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,                           -- reports.name (안정 식별자)
  `category` text NOT NULL,                       -- report · plan · design · ops · general (코드가 검사)
  `set_by` text NOT NULL,                         -- 'import' · 'user'(대시보드 — 상태 PUT 과 같은 꼴)
  `set_via` text NOT NULL,                        -- import(옛 문서 분류 넣기) · dashboard(사람만 · 11-23 소유자 A안)
  `set_at` text NOT NULL,                         -- ISO+Z
  PRIMARY KEY (`workspace_id`, `name`)
);
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('report_categories', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_categories_ai` AFTER INSERT ON `report_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_categories_au` AFTER UPDATE ON `report_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_categories_ad` AFTER DELETE ON `report_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
