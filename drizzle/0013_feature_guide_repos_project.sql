-- FEAT: feature_guide_repos를 (workspace_id, project) 키로 — 한 워크스페이스에 repo 다른 project 복수 지원.
-- 기존 PK=workspace_id → 워크스페이스당 미러 1개라, 같은 워크스페이스의 project가 서로 다른 repo면
-- 구조적으로 등록 불가였다(설계한계). project 컬럼(기본 '')을 추가하고 PK를 (workspace_id, project)로
-- 재구성한다. 기존 행은 project=''(워크스페이스 기본 repo)로 백필 — resolve가 (ws,project)→(ws,'')→static
-- 2단 fallback이라 비파괴(기존 등록/클론 <ws>.git 그대로 동작).
--
-- SQLite는 PRIMARY KEY 변경을 ALTER로 못 하므로 테이블 재생성(new 생성 → INSERT SELECT(project='') →
-- DROP old → RENAME)한다. apply-sql이 FK OFF + 단일 트랜잭션으로 실행하고, feature_guide_repos를
-- 참조하는 다른 테이블은 없으므로(이 테이블이 workspaces/agents를 참조하는 방향) inbound FK 파손 없음.
CREATE TABLE `feature_guide_repos__new` (
	`workspace_id` text NOT NULL,
	`project` text DEFAULT '' NOT NULL,
	`remote_url` text NOT NULL,
	`local_path` text,
	`last_synced_at` text,
	`last_head` text,
	`registered_by` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY(`workspace_id`, `project`),
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`registered_by`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `feature_guide_repos__new`
	(`workspace_id`, `project`, `remote_url`, `local_path`, `last_synced_at`, `last_head`, `registered_by`, `created_at`, `updated_at`)
	SELECT `workspace_id`, '', `remote_url`, `local_path`, `last_synced_at`, `last_head`, `registered_by`, `created_at`, `updated_at`
	FROM `feature_guide_repos`;
--> statement-breakpoint
DROP TABLE `feature_guide_repos`;
--> statement-breakpoint
ALTER TABLE `feature_guide_repos__new` RENAME TO `feature_guide_repos`;
