-- FEAT: update_report — 리포트에 **정정 경로**를 낸다 + 히스토리를 DB 레벨에서 잠근다.
--
-- 배경: reports 는 이 저장소에서 **정정 경로가 없는 유일한 지식 타입**이었다.
--   context      : set_context      + patch_context
--   feature_guide: set_feature_guide + set_feature_guide_anchor / verify / link
--   tech         : set_tech          + set_tech_status / link_tech / rename_tech
--   report       : register_report   + (없음)   ← 아웃라이어
-- src 전체에서 reports 에 대한 쓰기가 insert 한 곳뿐이라, 오타 하나도 되돌릴 수 없고
-- 정정 성격의 편집이 온전한 새 판이 됐다(라이브 실측: 변화율 5% 미만이 연속 판 쌍의 16%).
--
-- 이 마이그레이션이 하는 일은 셋이다.
--   ① report_snapshots  — 덮이기 직전 값 보관. UPDATE 를 여는 이상 복구 수단이 없으면 안 된다.
--   ② 히스토리 잠금     — 그 name 의 최신본이 아닌 행은 UPDATE 거부.
--   ③ 정체성 잠금       — id/workspace/name/created_at 은 UPDATE 로 못 바꾼다.
--
-- ⚠️ ③이 왜 필요한가: name 변경(rename)은 **의도적으로 P1 범위 밖**이다(기획서 §03-2).
-- 계보가 name 에 매달려 있고 favorites·closed 도 name 을 키로 쓰므로 rename 은 연쇄를 만든다.
-- "안 만들었으니 안 되겠지"로 두지 않고 DB 가 거부하게 해서, 나중에 누가 열더라도
-- 이 트리거를 먼저 마주치게 한다(= 조용히 새는 경로를 남기지 않는다).
--
-- ⚠️ DELETE 를 전면 금지한다. 정말 지워야 할 때(비밀 정보 유출 등)는 트리거를 먼저 DROP 한다 —
-- 그 한 단계가 "실수로 지움"과 "지우기로 결정함"을 가른다.
CREATE TABLE IF NOT EXISTS `report_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report_id` integer NOT NULL,      -- 덮인 리포트 행
	`workspace_id` text NOT NULL,
	`name` text,                       -- 덮이기 전 name (P1 에선 불변이지만 사실대로 남긴다)
	`title` text NOT NULL,             -- 덮이기 전 title
	`template` text NOT NULL,
	`data` text NOT NULL,              -- 덮이기 전 {meta, blocks}
	`created_at` text,                 -- 덮이기 전 행의 created_at
	`snapshot_at` text NOT NULL,       -- 보관 시각
	`reason` text NOT NULL,            -- 현재: update_report
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- 리포트별 최신순 조회 + prune 핫패스 (context_snapshots 의 (ws,key,id DESC) 와 같은 결).
CREATE INDEX IF NOT EXISTS `idx_report_snapshots_report` ON `report_snapshots` (`report_id`, `id` DESC);
--> statement-breakpoint
-- ② 히스토리 잠금 — 그 name 의 MAX(id) 가 아닌 행은 수정 불가.
--    name 이 NULL 인 행은 형제가 없어 항상 자기 자신이 최신본이므로 대상에서 제외한다.
--    앱에서도 같은 검사를 하지만(더 나은 에러 메시지) 여기가 **경로와 무관한** 방어다 —
--    sqlite3 셸이든 백필 스크립트든 통과 못 한다.
CREATE TRIGGER IF NOT EXISTS `reports_no_update_history`
BEFORE UPDATE ON `reports`
FOR EACH ROW
WHEN OLD.`name` IS NOT NULL
 AND OLD.`id` <> (SELECT MAX(`id`) FROM `reports` WHERE `workspace_id` = OLD.`workspace_id` AND `name` = OLD.`name`)
BEGIN
	SELECT RAISE(ABORT, 'report_history_immutable: 히스토리 판은 수정할 수 없습니다 — 그 name 의 최신본만 정정 가능합니다');
END;
--> statement-breakpoint
-- ③ 정체성 잠금 — 무엇이 바뀌든 이 넷은 못 바꾼다. `IS NOT` 은 NULL 안전 비교다.
CREATE TRIGGER IF NOT EXISTS `reports_immutable_identity`
BEFORE UPDATE ON `reports`
FOR EACH ROW
WHEN NEW.`id` <> OLD.`id`
  OR NEW.`workspace_id` <> OLD.`workspace_id`
  OR NEW.`name` IS NOT OLD.`name`
  OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'report_identity_immutable: id/workspace/name/created_at 은 변경할 수 없습니다 (rename 은 P1 범위 밖)');
END;
--> statement-breakpoint
-- ④ 삭제 금지 — reports 는 append-only 다. 지우려면 이 트리거를 먼저 DROP 해야 한다.
CREATE TRIGGER IF NOT EXISTS `reports_no_delete`
BEFORE DELETE ON `reports`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'report_delete_forbidden: 리포트 행은 삭제할 수 없습니다 — 목록에서 감추려면 종료(report_closed)를 쓰세요');
END;
