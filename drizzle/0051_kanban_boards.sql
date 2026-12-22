-- Kanban boards — many boards in a workspace, made by agents (dev plan report hub-kanban-plan, v4, step 2c = server).
--
-- ── Why ─────────────────────────────────────────────────────────────────────────
-- Up to 0050 a workspace had one board. A workspace often holds several agents with their own goals (planning, front end,
-- back end, testing), so any agent of the workspace — or a person — may now create a board, with no limit on how many.
-- The creator owns it and adds participants: agents of the same workspace only. Only participants raise and claim cards
-- on a board; everyone else in the workspace reads it. A person still makes every decision (approve · reject · drop ·
-- reopen · unstall) on the dashboard. Boards are never deleted: an archived board is read only.
--
-- ── Tables ──────────────────────────────────────────────────────────────────────
-- · kanban_boards — one row per board. owner = agent ID, or 'user' for a board a person created. is_default = 1 for the
--     board this file makes for the cards that existed before boards. archived_at = NULL while open. Names are unique in
--     a workspace (archived boards included).
-- · kanban_board_members — the participants. The owner agent is one of them. Removing a participant deletes its row;
--     the board events keep who added and removed whom.
-- · kanban_board_events — append-only history of a board (create · rename · purpose · add · remove · archive · unarchive ·
--     agent = the participant added or removed). The triggers below refuse UPDATE and DELETE, like kanban_card_events.
-- · kanban_cards.board_id — the card's board. Filled below for the existing cards; every new card gets one.
--
-- ── Rules ──────────────────────────────────────────────────────────────────────
-- Who may do what is decided in src/kanban/rules.ts only; writers = src/kanban/store.ts (immediate transactions). A board
-- change, its event rows and a touch of kanban_boards.updated_at commit together, so the watched table (write_gen below)
-- moves when only the members change (pair = src/api/change-token.ts WATCHED_TABLES and hub-ui/src/live/changes.ts).
--
-- ── Existing cards ─────────────────────────────────────────────────────────────
-- Each workspace that has cards gets one default board: name 'default', owner 'user' (a person), participants = the agents
-- that created or claimed a card there (from the card events). Its cards move onto it; nothing else changes.
--
-- ── Deploy ──────────────────────────────────────────────────────────────────────
-- Old code on this DB is safe: it never reads the new tables or the new column. New code on a DB without this file fails
-- the kanban tools → DB first (backup hub.db.pre-<commit> → apply-sql → deploy with --migrated).
-- ⚠️ ALTER TABLE ADD COLUMN and the default-board inserts run once — the migration ledger (_migrations) applies this file once.
-- ⚠️ Triggers and indexes are not in schema.ts (SQL only).
CREATE TABLE IF NOT EXISTS `kanban_boards` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,
  `purpose` text,                                 -- one line, optional
  `owner` text NOT NULL,                          -- agent ID, or 'user'
  `is_default` integer NOT NULL DEFAULT 0,        -- 1 = made by this file for the cards that existed before boards
  `created_at` text NOT NULL,                     -- ISO+Z
  `updated_at` text NOT NULL,                     -- every board change (members included) touches it
  `archived_at` text                              -- NULL = open
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `kanban_boards_ws_name` ON `kanban_boards` (`workspace_id`, `name`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kanban_board_members` (
  `board_id` integer NOT NULL REFERENCES `kanban_boards`(`id`),
  `agent_id` text NOT NULL,
  `added_by` text NOT NULL,                       -- agent ID, or 'user'
  `added_at` text NOT NULL,
  PRIMARY KEY (`board_id`, `agent_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_board_members_agent` ON `kanban_board_members` (`agent_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kanban_board_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `board_id` integer NOT NULL REFERENCES `kanban_boards`(`id`),
  `workspace_id` text NOT NULL,
  `at` text NOT NULL,                             -- ISO+Z
  `actor` text NOT NULL,                          -- agent ID, or 'user'
  `via` text NOT NULL,                            -- mcp · dashboard · migration
  `action` text NOT NULL,                         -- create · rename · purpose · add · remove · archive · unarchive
  `agent` text,                                   -- add · remove: the participant
  `note` text,                                    -- rename: the old name · purpose: the old purpose
  `who` text                                      -- dashboard requests: ip · user agent
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_board_events_board` ON `kanban_board_events` (`board_id`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `kanban_board_events_no_update`
BEFORE UPDATE ON `kanban_board_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'kanban_board_event_immutable: board events are append-only');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `kanban_board_events_no_delete`
BEFORE DELETE ON `kanban_board_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'kanban_board_event_delete_forbidden: board events are append-only');
END;
--> statement-breakpoint
ALTER TABLE `kanban_cards` ADD COLUMN `board_id` integer REFERENCES `kanban_boards`(`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_cards_board_lane` ON `kanban_cards` (`board_id`, `lane`);
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('kanban_boards', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_boards_ai` AFTER INSERT ON `kanban_boards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_boards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_boards_au` AFTER UPDATE ON `kanban_boards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_boards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_boards_ad` AFTER DELETE ON `kanban_boards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_boards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
-- The cards that existed before boards: one default board per workspace that has cards
INSERT INTO `kanban_boards` (`workspace_id`, `name`, `purpose`, `owner`, `is_default`, `created_at`, `updated_at`, `archived_at`)
	SELECT `workspace_id`, 'default', NULL, 'user', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL
	FROM `kanban_cards` GROUP BY `workspace_id`;
--> statement-breakpoint
UPDATE `kanban_cards` SET `board_id` = (
	SELECT `b`.`id` FROM `kanban_boards` `b` WHERE `b`.`workspace_id` = `kanban_cards`.`workspace_id` AND `b`.`is_default` = 1
) WHERE `board_id` IS NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `kanban_board_members` (`board_id`, `agent_id`, `added_by`, `added_at`)
	SELECT DISTINCT `c`.`board_id`, `e`.`actor`, 'user', `b`.`created_at`
	FROM `kanban_card_events` `e`
	JOIN `kanban_cards` `c` ON `c`.`id` = `e`.`card_id`
	JOIN `kanban_boards` `b` ON `b`.`id` = `c`.`board_id`
	WHERE `e`.`via` = 'mcp' AND `e`.`action` IN ('create', 'claim') AND `b`.`is_default` = 1;
--> statement-breakpoint
INSERT INTO `kanban_board_events` (`board_id`, `workspace_id`, `at`, `actor`, `via`, `action`, `agent`, `note`, `who`)
	SELECT `id`, `workspace_id`, `created_at`, 'user', 'migration', 'create', NULL, 'the cards that existed before boards', NULL
	FROM `kanban_boards` WHERE `is_default` = 1;
--> statement-breakpoint
INSERT INTO `kanban_board_events` (`board_id`, `workspace_id`, `at`, `actor`, `via`, `action`, `agent`, `note`, `who`)
	SELECT `m`.`board_id`, `b`.`workspace_id`, `m`.`added_at`, 'user', 'migration', 'add', `m`.`agent_id`, NULL, NULL
	FROM `kanban_board_members` `m` JOIN `kanban_boards` `b` ON `b`.`id` = `m`.`board_id`
	WHERE `b`.`is_default` = 1
	ORDER BY `m`.`board_id`, `m`.`agent_id`;
