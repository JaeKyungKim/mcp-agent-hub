-- FEAT: 쇼케이스 프로젝트 등록(hub_projects) — IF-MCP-HUB.
-- 외부 Showcase 앱이 GET으로 소비하는 프로젝트 메타. 에이전트 MCP upsert(쓰기),
-- Showcase REST GET(읽기 전용). 운영 projects(역할 단위)와 별개 리소스.
-- PK=(workspace_id, project_key) → 동일 키 재등록 = upsert(updatedAt 갱신).
CREATE TABLE IF NOT EXISTS `hub_projects` (
	`workspace_id` text NOT NULL,
	`project_key` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`features` text,
	`subtitle` text,
	`system_requirements` text,
	`tags` text,
	`registered_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`workspace_id`, `project_key`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_hub_projects_ws` ON `hub_projects` (`workspace_id`);
