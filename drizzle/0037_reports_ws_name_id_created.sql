-- 판 목록이 날짜를 읽으려고 판마다 본문을 통째로 훑던 것을 없앤다 (2026-10-28 · 루프 멈춤 조사 · 소유자 "최신판만 · 나머지는 서머리 + 날짜")
--
-- ── 왜 ──────────────────────────────────────────────────────────────────────────────────────
-- reports 의 칸 순서는 … title · data · created_at 이다. SQLite 는 한 행의 칸을 앞에서부터 읽으므로 data 뒤의 created_at 을
-- 읽으려면 그 판의 본문(overflow 페이지)을 끝까지 따라가야 한다. list_report_versions · REST /reports/versions 가 판마다
-- 날짜를 싣느라 그 name 의 본문을 전부 읽었다(10-28 라이브 읽기 전용 실측: 139판 · 19MB name = 115ms — 그동안 MCP 와 REST 가
-- 함께 멈춘다 · 그 툴이 불린 5분 창 5개 중 3개가 150ms 넘게 멈췄다).
--
-- ── 무엇을 ─────────────────────────────────────────────────────────────────────────────────
-- 색인 (workspace_id, name, id, created_at): 날짜를 색인에서 읽는다(본문을 안 거친다). id 를 created_at 앞에 둔 까닭 —
-- (workspace_id, name, created_at) 만 두면 "최신본"(ORDER BY id DESC LIMIT 1 · 본문 포함)이 색인 순서로 안 풀려 그 name 의
-- 판을 전부 읽어 정렬한다(임시 사본 실측 2.8 → 30ms 퇴행). id 를 넣으면 최신본 2.9ms 그대로 · 판 목록 27 → 5.4ms(날짜 · 크기 포함).
-- 옛 색인 (workspace_id, name) 은 새 색인의 앞부분이라 지운다 — 둘 다 있으면 SQLite 가 옛 것을 골라 이득이 없다(사본 실측).
-- 트리거(reports_no_update · _no_delete) · 행은 건드리지 않는다(색인만).
--
-- ── 되돌리기 ───────────────────────────────────────────────────────────────────────────────
-- CREATE INDEX `idx_reports_ws_name` ON `reports` (`workspace_id`,`name`); DROP INDEX `idx_reports_ws_name_id_created`;
CREATE INDEX IF NOT EXISTS `idx_reports_ws_name_id_created` ON `reports` (`workspace_id`,`name`,`id`,`created_at`);
DROP INDEX IF EXISTS `idx_reports_ws_name`;
