-- FEAT: 구조화 인계/보고(entries). handoff/report 1급 엔트리.
-- role 기반 주소(to_role)로 인수자 신규 id여도 get_latest(workspace, role)로 수령.
-- 상태: active → acked | superseded. supersedes_id는 self-ref 정정 체인.
CREATE TABLE IF NOT EXISTS `entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` text NOT NULL,
	`kind` text NOT NULL,
	`from_agent_id` text,
	`to_role` text NOT NULL,
	`summary` text,
	`decided` text,
	`pending` text,
	`next_actions` text,
	`pointers` text,
	`status` text DEFAULT 'active',
	`supersedes_id` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`acked_at` text,
	`acked_by` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`acked_by`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_entries_ws_role_kind_status` ON `entries` (`workspace_id`, `to_role`, `kind`, `status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_entries_ws_status` ON `entries` (`workspace_id`, `status`);
