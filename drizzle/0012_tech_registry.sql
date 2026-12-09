-- FEAT: tech-registry (기술 레지스트리) — ORG-GLOBAL 4테이블 (context/entries/feature_guides에 이은 4번째 지식 타입).
-- tech_nodes는 의도적으로 workspace_id 없음(조직 전역 Tech Radar). tech_key = 조직 전역 UNIQUE 슬러그(멱등 핸들).
-- status는 링 Adopt|Trial|Assess|Hold(툴 레이어 강제 — DB CHECK 없음). supersedes_id self-ref 정정/대체 계보.
-- 나머지 3개는 M:N 조인: categories(다중분류·파생 택소노미)·usage(워크스페이스/프로젝트 자기범위)·
-- guide_links(feature_guides 노드 id 링크 — 조직 '무엇/왜' → 앱 '어디/유효한가'). 전부 additive · CREATE ... IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS `tech_nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`tech_key` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`rationale` text,
	`tradeoffs` text,
	`refs` text,
	`status` text DEFAULT 'Assess' NOT NULL,
	`review_date` text,
	`supersedes_id` text,
	`author` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`supersedes_id`) REFERENCES `tech_nodes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `idx_tech_nodes_key` ON `tech_nodes` (`tech_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_tech_nodes_status` ON `tech_nodes` (`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `tech_node_categories` (
	`tech_id` text NOT NULL,
	`category` text NOT NULL,
	PRIMARY KEY(`tech_id`, `category`),
	FOREIGN KEY (`tech_id`) REFERENCES `tech_nodes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_tech_node_categories_category` ON `tech_node_categories` (`category`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `tech_usage` (
	`tech_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`project` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`tech_id`, `workspace_id`, `project`),
	FOREIGN KEY (`tech_id`) REFERENCES `tech_nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_tech_usage_ws_project` ON `tech_usage` (`workspace_id`, `project`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `tech_guide_links` (
	`tech_id` text NOT NULL,
	`feature_guide_id` text NOT NULL,
	PRIMARY KEY(`tech_id`, `feature_guide_id`),
	FOREIGN KEY (`tech_id`) REFERENCES `tech_nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`feature_guide_id`) REFERENCES `feature_guides`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_tech_guide_links_guide` ON `tech_guide_links` (`feature_guide_id`);
