-- FEAT: 기능별 코드맵/온보딩 기록 (feature_guides).
-- 메인 기능별 고정 스키마 기록 — 신규 세션 콜드스타트 재분석 방지. workspace 단위
-- 열람(cross-project open). freshness는 저장 안 하고 read-time에 git merge-base로
-- anchor_commit vs HEAD를 3-state(fresh/drift/diverged) 계산. 쓰기는 repo+anchor 하드 게이트.
-- PK=(workspace_id, feature_key) → 동일 키 재등록 = upsert.
CREATE TABLE IF NOT EXISTS `feature_guides` (
	`workspace_id` text NOT NULL,
	`feature_key` text NOT NULL,
	`project` text,
	`summary` text NOT NULL,
	`entry_points` text,
	`key_files` text NOT NULL,
	`extend_here` text,
	`gotchas` text,
	`gates` text,
	`anchor_commit` text NOT NULL,
	`author_agent_id` text,
	`verified` integer DEFAULT 0,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`workspace_id`, `feature_key`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
