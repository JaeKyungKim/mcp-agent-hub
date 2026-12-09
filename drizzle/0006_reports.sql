CREATE TABLE `reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workspace_id` text NOT NULL,
	`agent_id` text,
	`template` text NOT NULL,
	`name` text,
	`title` text NOT NULL,
	`data` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_reports_ws_created` ON `reports` (`workspace_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_reports_ws_name` ON `reports` (`workspace_id`,`name`);
