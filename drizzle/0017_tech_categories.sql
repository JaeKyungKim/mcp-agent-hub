-- FEAT: tech_categories — 조직 전역 카테고리를 하드코딩 6루트(TOP_CATEGORIES 코드 상수)에서
-- 1급 노드 데이터로 승격(추가·수정·삭제 = 큐레이터 CRUD, 코드 배포 불요). feature_guides 위키모델
-- (0009) 차용: 안정 id 노드(id·parent_id·slug) → 경로는 parent 체인 파생(저장 안 함). 멤버십
-- tech_node_categories를 (tech_id, 경로문자열) → (tech_id, category_id) 안정참조로 이전 → 카테고리
-- rename이 노드 slug 1행 UPDATE(O(1))로 끝나고 멤버십 경로 재작성 불요. feature_guides와 3가지 차이:
-- ① workspace 축 없음(조직 전역) ② 노드에 콘텐츠 없음(구조 라벨) ③ M:N 멤버십 레이어(다중분류).
--
-- 마이그레이션(0009 패턴 — fresh 테스트 DB는 SQL만으로 최종 형태, 라이브는 SQL+TS 백필):
--   1) tech_categories 노드 테이블 + 6고정 루트 시드(id='tc_<slug>') + 형제 유일 인덱스.
--   2) tech_node_categories(경로 문자열) → tech_node_categories_legacy 로 rename(안전 백업).
--   3) 신규 tech_node_categories(tech_id, category_id) + FK.
--   4) flat(단일 루트 세그먼트) 멤버십을 SQL로 직접 이관(category_id='tc_'||category — 루트 slug는
--      categoryRootOk가 6고정을 강제했으므로 곧 시드 루트 id). fresh=0행·라이브=대부분.
--   nested('/' 포함, 예 communication/transport)는 legacy에 남고 scripts/backfill-tech-category-nodes.ts
--   가 부모(루트)+중간 노드 체인을 만들어 (tech_id, leaf_category_id)로 이관한다(멱등).
-- legacy 테이블은 검증 후 별도 drop(0009와 동일 — 안전 백업 유지).
CREATE TABLE IF NOT EXISTS `tech_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`slug` text NOT NULL,
	`title` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP,
	FOREIGN KEY (`parent_id`) REFERENCES `tech_categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `tech_categories_sibling_ux` ON `tech_categories` (IFNULL(`parent_id`, ''), `slug`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `tech_categories_parent_idx` ON `tech_categories` (`parent_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `tech_categories` (`id`,`parent_id`,`slug`) VALUES
	('tc_communication', NULL, 'communication'),
	('tc_dbms', NULL, 'dbms'),
	('tc_design-patterns', NULL, 'design-patterns'),
	('tc_algorithms', NULL, 'algorithms'),
	('tc_architecture', NULL, 'architecture'),
	('tc_practices', NULL, 'practices');
--> statement-breakpoint
ALTER TABLE `tech_node_categories` RENAME TO `tech_node_categories_legacy`;
--> statement-breakpoint
CREATE TABLE `tech_node_categories` (
	`tech_id` text NOT NULL,
	`category_id` text NOT NULL,
	PRIMARY KEY(`tech_id`, `category_id`),
	FOREIGN KEY (`tech_id`) REFERENCES `tech_nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `tech_categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_tech_node_categories_cat` ON `tech_node_categories` (`category_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `tech_node_categories` (`tech_id`, `category_id`)
SELECT `tech_id`, 'tc_' || `category`
FROM `tech_node_categories_legacy`
WHERE `category` NOT LIKE '%/%'
  AND `category` IN (SELECT `slug` FROM `tech_categories` WHERE `parent_id` IS NULL);
