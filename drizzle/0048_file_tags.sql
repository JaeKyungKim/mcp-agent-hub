-- 관리 탭 3단계 — 파일 꼬리표 = 사람만 대시보드(2026-11-21 · 기획 3판 #2721 09 절 D4 · 11-21 소유자 "권고대로")
--
-- ── 왜 ───────────────────────────────────────────────────────────────────────────
-- Files 탭에서 사람이 파일에 꼬리표를 달고 떼고, 꼬리표로 거른다. ⛔ 에이전트 MCP 툴(request_file_* · list_files · list_file_versions)은
-- 설명 · 인자 · 응답 모두 그대로 — 꼬리표는 이 표에만 있고 툴은 이 표를 읽지 않는다(기동 때 hub:tools 알림 0).
--
-- ── 표 하나 ─────────────────────────────────────────────────────────────────────
-- · hub_file_tags — (파일 × 꼬리표) 한 줄 · 단 시각. hub_files 칸을 늘리지 않는다(FileRow 가 그대로여야 툴 응답이 그대로라는 것이 코드로 보인다).
--     규칙(글자 정리 · 길이 · 파일당 수)은 코드(src/files/tags.ts — DB CHECK 없음) · 쓰는 길 = PATCH /files/:id/tags(대시보드 · 사람) 하나 ·
--     immediate 트랜잭션 · 파일은 지우지 않으므로(상태만 deleted) 꼬리표 줄도 남는다(목록은 active 파일만 본다).
-- · 색인 (tag, file_id) — "이 꼬리표의 파일"(거르기)을 표 전체를 훑지 않고.
--
-- ── 감시 표(write_gen) ───────────────────────────────────────────────────────────
-- Files 목록(GET /files)이 꼬리표를 싣고 싼 변경 토큰을 건다 → 감시 대상(0035 와 같은 트리거 · 짝 = src/api/change-token.ts WATCHED_TABLES ·
-- hub-ui/src/live/changes.ts LIVE_DEPS.files) — 다른 브라우저에서 단 꼬리표도 changed 로 온다.
--
-- ── 배포 ────────────────────────────────────────────────────────────────────────
-- 새 표 하나(IF NOT EXISTS) + 세대 행 · 트리거 — 옛 코드는 이 표를 모른다 → DB 를 먼저 적용해도 안전 · 되돌리기 = 앞 커밋으로 같은 배포 명령(표는 남아도 무해).
-- 거꾸로(새 코드 + 이 파일 없는 DB)면 GET /files 가 꼬리표를 못 읽어 500 — 그래서 DB 먼저(백업 hub.db.pre-0048-<커밋> → apply-sql → --migrated).
-- ⚠️ 트리거는 schema.ts 에 없다(SQL 에만).
CREATE TABLE IF NOT EXISTS `hub_file_tags` (
  `file_id` text NOT NULL REFERENCES `hub_files`(`id`),
  `tag` text NOT NULL,                            -- 정리된 꼬리표(src/files/tags.ts normalizeTag)
  `created_at` text NOT NULL,                     -- 단 시각 ISO+Z
  PRIMARY KEY (`file_id`, `tag`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_file_tags_tag` ON `hub_file_tags` (`tag`, `file_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('hub_file_tags', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_tags_ai` AFTER INSERT ON `hub_file_tags` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_tags', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_tags_au` AFTER UPDATE ON `hub_file_tags` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_tags', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_hub_file_tags_ad` AFTER DELETE ON `hub_file_tags` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('hub_file_tags', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
