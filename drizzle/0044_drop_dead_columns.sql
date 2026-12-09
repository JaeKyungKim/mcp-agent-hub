-- 죽은 칸 · 표를 걷는다 (2026-11-16 · 3차 코드 점검 리포트 #2211 ⑨ · 11-14 결정 "걷음" · 묶음 L2 — 시작 계획서 #2451)
--
-- ── 무엇을 ─────────────────────────────────────────────────────────────────────────────────
-- · agents.sse_connected · agents.sse_connected_at — 옛 에이전트 /sse(4000 · 10-26 닫힘) 연결 상태. 쓰는 코드 10-28 · 11-13 걷음 · 11-16 L 이 선언 ·
--   list_agents 칸 · 설명 · GET /agents 칸을 걷었다. 라이브(11-16 읽기 전용) = 0 이 아닌 옛 값 5행(10-26 전 기록 · 아무도 안 읽는다).
-- · sse_connections — 같은 연결 표(10-28 부터 0행 · 11-16 L 이 GET /agents/:id/sessions · DELETE …/sessions/:sid 를 걷었다).
-- · report_closed — 0019 의 "종료" 표. 0030 이 report_status(state='closed')로 행을 옮겼고 그 뒤 읽는 · 쓰는 코드 0(라이브 6행 = 옮긴 원본).
-- · feature_guides.ord — 형제 정렬(선택 · S2) · 쓰는 코드 0 · 라이브 모두 NULL.
-- · feature_guides_legacy(0009) · tech_node_categories_legacy(0017) — 이관 때 남긴 안전 백업(검증 끝 · 라이브 2 · 7행 · 읽는 코드 0).
--
-- ── 확인(11-16 라이브 hub.db 읽기 전용 · SQLite 3.51.3) ────────────────────────────────────────
-- · 이 칸 · 표를 가리키는 외래 키 0(pragma_foreign_key_list 전수) · 뷰 0 · 칸을 쓰는 색인 · 트리거 0 — 트리거 reports_no_delete 의 본문에
--   'report_closed' 가 있지만 RAISE 의 글(문자열)이라 표 참조가 아니다(DROP COLUMN 의 스키마 다시 읽기를 지난다 — 백업 사본으로 실측).
-- · 감시(write_gen · WATCHED_TABLES)에 이 표들은 없다 · 검색 색인 무관.
-- · DROP COLUMN 은 다시 돌리면 "no such column" 이다 — apply-sql 원장이 두 번 안 돌린다(새 DB = init.sh 가 0000 부터 차례로라 칸이 있다).
--
-- ── 순서 — ⛔ 코드 먼저(L) · 그 다음 이 파일(L2) ─────────────────────────────────────────────────
-- L(11-16 묶음 L 배포)이 선언 · 응답 칸 · 경로를 걷은 뒤에만 — L 전 코드는 GET /agents 가 agents 행을 통째로(…a) 싣고 /agents/:id/sessions 가
-- sse 칸을 읽어서, 이 파일 뒤 옛 코드로 되돌리면 그 길이 깨진다(되돌리기는 L 이후 커밋으로만 · 칸 · 표는 배포 전 백업에 남는다).
-- 배포 = 백업(hub.db.pre-0044-<커밋>) → `DB_PATH=<라이브 DB> npx tsx scripts/apply-sql.ts drizzle/0044_drop_dead_columns.sql` →
-- `deploy-live.sh <커밋> --migrated`. 그 사이 L 코드는 그대로 돈다(선언하지 않은 칸 · 표를 안 읽는다).
DROP TABLE IF EXISTS `sse_connections`;
DROP TABLE IF EXISTS `report_closed`;
DROP TABLE IF EXISTS `feature_guides_legacy`;
DROP TABLE IF EXISTS `tech_node_categories_legacy`;
ALTER TABLE `agents` DROP COLUMN `sse_connected`;
ALTER TABLE `agents` DROP COLUMN `sse_connected_at`;
ALTER TABLE `feature_guides` DROP COLUMN `ord`;
