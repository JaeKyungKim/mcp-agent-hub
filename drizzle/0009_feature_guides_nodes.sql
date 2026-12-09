-- FEAT (c) 위키모델: feature_guides를 안정 ID 노드 모델로 전환.
-- path=자연키의 취약함(입력자마다 다른 단어·이동 시 참조 깨짐·링크된 다중문서)을 벗어나
-- id(불변 정체성 PK)·parent_id(위치=이동)·slug(이름) 노드로. path는 parent 체인에서 파생
-- (저장 안 함). related는 node id로 저장 → 대상 이동에도 링크 생존. 콘텐츠 컬럼은 folder
-- 노드를 허용하려 NULLABLE(kind='guide' 필수성은 툴 레이어가 강제).
--
-- 마이그레이션 = 기존 데이터를 그대로 노드로 싹틔움(데이터 난비 없음):
--   1) 기존 테이블을 feature_guides_legacy로 rename(안전 백업 — 검증 후 별도 drop).
--   2) 노드형 feature_guides 신규 생성 + 형제 유일성 인덱스(NULL 루트 정규화).
--   3) flat(경로에 '/' 없는) 기존 가이드를 최상위 노드로 직접 이관(라이브=이 경우뿐).
--   nested(feature_key에 '/')는 legacy에 남고 scripts/backfill-feature-guide-nodes.ts가
--   부모 체인(folder 노드)까지 만들어 이관한다(멱등).
ALTER TABLE `feature_guides` RENAME TO `feature_guides_legacy`;
--> statement-breakpoint
CREATE TABLE `feature_guides` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`parent_id` text,
	`slug` text NOT NULL,
	`title` text,
	`kind` text DEFAULT 'guide' NOT NULL,
	`ord` integer,
	`project` text,
	`summary` text,
	`entry_points` text,
	`key_files` text,
	`extend_here` text,
	`gotchas` text,
	`gates` text,
	`anchor_commit` text,
	`related` text,
	`author_agent_id` text,
	`verified` integer DEFAULT 0,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `feature_guides`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`author_agent_id`) REFERENCES `agents`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feature_guides_sibling_ux` ON `feature_guides` (`workspace_id`, IFNULL(`parent_id`, ''), `slug`);
--> statement-breakpoint
CREATE INDEX `feature_guides_parent_idx` ON `feature_guides` (`workspace_id`, `parent_id`);
--> statement-breakpoint
INSERT INTO `feature_guides` (`id`,`workspace_id`,`parent_id`,`slug`,`kind`,`project`,`summary`,`entry_points`,`key_files`,`extend_here`,`gotchas`,`gates`,`anchor_commit`,`related`,`author_agent_id`,`verified`,`created_at`,`updated_at`)
SELECT 'fg_' || lower(hex(randomblob(9))), `workspace_id`, NULL, `feature_key`, 'guide', `project`, `summary`, `entry_points`, `key_files`, `extend_here`, `gotchas`, `gates`, `anchor_commit`, NULL, `author_agent_id`, `verified`, `updated_at`, `updated_at`
FROM `feature_guides_legacy`
WHERE `feature_key` NOT LIKE '%/%';
