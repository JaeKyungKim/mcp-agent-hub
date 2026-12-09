-- FEAT: 워크스페이스별 repo 레지스트리 (feature_guide_repos) — cross-machine freshness.
-- feature_guides의 freshness는 허브가 git으로 계산하므로 원격 워크스페이스(다른 랩탑)의
-- repo를 허브가 접근할 매핑이 필요하다. 정적 env 대신 DB에 두어 에이전트가 셀프 등록
-- (재시작 불요). 허브는 remote_url을 --mirror(bare, 워킹트리 없음)로 clone/fetch만
-- (read-only). sync가 최신화, set_feature_guide는 anchor 미도달 시 자동 fetch 1회 후 재확인.
CREATE TABLE IF NOT EXISTS `feature_guide_repos` (
	`workspace_id` text PRIMARY KEY NOT NULL,
	`remote_url` text NOT NULL,
	`local_path` text,
	`last_synced_at` text,
	`last_head` text,
	`registered_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`registered_by`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
