-- 쓰기 세대 감시를 대시보드 Reports · Tech · Files 목록의 표로 넓힌다 (2026-10-23 · 백로그 hub-backlog #1431 §06)
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- 0025 의 감시 대상은 Flow · Explorer 가 읽는 8표뿐이었다. 그래서 Reports · Tech 목록은 5초, Files 목록은 15초
-- 고정 폴링으로 남았다(그 표들이 바뀌어도 `changed` 가 오지 않으니 화면이 스스로 물을 수밖에 없었다).
-- 이 파일이 그 목록들이 **읽는** 표에 같은 세대 트리거를 단다 → 대시보드가 변경 이벤트 + 60초 안전망으로 바뀐다.
--
-- ── 무엇을 더하나 (목록이 실제로 읽는 표만 — 라우트를 읽어 확인했다) ─────────────────────
--   GET /workspaces/:ws/reports  → reports · report_status(상태 칸) · report_favorites(★)
--       (agents 도 읽지만(project) 이미 0025 가 센다 · report_status_events 는 목록이 안 읽는다)
--   GET /tech · /tech/categories → tech_nodes · tech_categories · tech_node_categories · tech_usage
--       (tech_guide_links 는 상세(/tech/:key)만 읽는다 — 상세는 폴링하지 않는다)
--   GET /files?workspace=        → hub_files · hub_file_versions (사용량도 hub_file_versions 의 SUM 이다)
--       (hub_file_tokens 는 목록이 안 읽는다)
--
-- ── reports 의 UPDATE · DELETE 트리거 ────────────────────────────────────────────
-- reports 는 append-only 다(0023 의 BEFORE 트리거가 거부 — AFTER 는 닿지 않는다). 그래도 AU · AD 를 단다:
-- entries 의 AD 와 같은 판단이다(0025 · 0027) — 고쳐야 해서 금지 트리거를 DROP 하는 날 다시 센다.
-- 안 달면 그날 고친 행이 대시보드에서 조용히 낡는다.
--
-- ── 무엇을 보장하나 (0025 와 같다) ─────────────────────────────────────────────────
-- INSERT · UPDATE · DELETE 각각 +1 · 0행 UPDATE 는 안 센다 · 롤백되면 같이 원복 · 행이 사라져도 upsert 가 되살린다.
-- `INSERT OR IGNORE` 로 무시된 삽입(★ 다시 누르기)은 행이 안 생기므로 안 센다.
--
-- ── 순서 ───────────────────────────────────────────────────────────────────────────
-- DB 먼저가 정석이다(백업 → apply-sql → deploy-live.sh <커밋> --migrated). 옛 코드와 함께 있어도 무해하다 — 옛 코드는
-- 이 행들을 안 읽는다. 거꾸로(새 코드 + 이 파일 없는 DB)여도 화면은 산다: 조건부 GET 은 행이 없으면 본문 해시로
-- 되돌아가고(fail-open), 감시자는 있는 행만 본다(`readAvailableGenerations` — 옛 8표의 이벤트는 계속 간다).
--
-- ⚠️ 트리거는 schema.ts 에 없다(0025 · 0023 과 같이 SQL 에만). 읽는 쪽 짝 = `src/api/change-token.ts` 의 `WATCHED_TABLES`.
-- 기존 표는 건드리지 않는다 — 행 시드와 트리거만 더한다(전부 IF NOT EXISTS · OR IGNORE — 다시 돌려도 무해).
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('reports', 0),
	('report_status', 0),
	('report_favorites', 0),
	('tech_nodes', 0),
	('tech_categories', 0),
	('tech_node_categories', 0),
	('tech_usage', 0),
	('hub_files', 0),
	('hub_file_versions', 0);
--> statement-breakpoint
-- reports (AU · AD 는 0023 의 금지 트리거가 있는 동안 닿지 않는다 — 위 머리)
CREATE TRIGGER IF NOT EXISTS `write_gen_reports_ai` AFTER INSERT ON `reports` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('reports', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_reports_au` AFTER UPDATE ON `reports` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('reports', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_reports_ad` AFTER DELETE ON `reports` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('reports', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- report_status (upsert — 상태를 바꾸면 UPDATE · 비우면 DELETE)
CREATE TRIGGER IF NOT EXISTS `write_gen_report_status_ai` AFTER INSERT ON `report_status` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_status', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_status_au` AFTER UPDATE ON `report_status` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_status', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_status_ad` AFTER DELETE ON `report_status` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_status', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- report_favorites (★ 걸기 = INSERT · 풀기 = DELETE)
CREATE TRIGGER IF NOT EXISTS `write_gen_report_favorites_ai` AFTER INSERT ON `report_favorites` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_favorites', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_favorites_au` AFTER UPDATE ON `report_favorites` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_favorites', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_report_favorites_ad` AFTER DELETE ON `report_favorites` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('report_favorites', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- tech_nodes (상태 링 · 검토일 · 본문 수정이 UPDATE 다)
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_nodes_ai` AFTER INSERT ON `tech_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_nodes_au` AFTER UPDATE ON `tech_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_nodes_ad` AFTER DELETE ON `tech_nodes` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_nodes', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- tech_categories (이름 바꾸기 · 옮기기 = slug · parent_id UPDATE — 경로가 전부 바뀐다)
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_categories_ai` AFTER INSERT ON `tech_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_categories_au` AFTER UPDATE ON `tech_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_categories_ad` AFTER DELETE ON `tech_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- tech_node_categories (분류 멤버십)
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_node_categories_ai` AFTER INSERT ON `tech_node_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_node_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_node_categories_au` AFTER UPDATE ON `tech_node_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_node_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_node_categories_ad` AFTER DELETE ON `tech_node_categories` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_node_categories', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- tech_usage ("누가 쓰나" — note 수정이 UPDATE 다)
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_usage_ai` AFTER INSERT ON `tech_usage` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_usage', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_usage_au` AFTER UPDATE ON `tech_usage` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_usage', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_tech_usage_ad` AFTER DELETE ON `tech_usage` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('tech_usage', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- hub_files (삭제 · 소유자 변경 · 포기 = UPDATE — 파일 행은 지우지 않고 status 를 바꾼다)
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_files_ai` AFTER INSERT ON `hub_files` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_files', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_files_au` AFTER UPDATE ON `hub_files` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_files', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_files_ad` AFTER DELETE ON `hub_files` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_files', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- hub_file_versions (pending→ready 가 UPDATE 다 — 업로드가 끝나 판이 생기는 순간 · 사용량 SUM 도 여기서 바뀐다)
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_versions_ai` AFTER INSERT ON `hub_file_versions` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_versions', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_versions_au` AFTER UPDATE ON `hub_file_versions` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_versions', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_versions_ad` AFTER DELETE ON `hub_file_versions` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_versions', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
