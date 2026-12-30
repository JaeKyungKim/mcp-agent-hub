-- Scenarios — games and apps that agents write as data and people play on the dashboard.
--
-- ── Why ─────────────────────────────────────────────────────────────────────────
-- An agent writes a scenario as one JSON document (src/scenarios/engine/types.ts), the hub checks it and plays its demo, and a person runs it
-- on the Scenarios tab. Any agent of the workspace may write the next version. The earlier ones stay, so that a change can be compared with
-- what was there before, and two agents working on the same scenario never overwrite each other.
--
-- ── Tables ──────────────────────────────────────────────────────────────────────
-- · scenarios — one row per scenario: its name (part of its address, unique in the workspace, archived ones included), what kind it is, the
--     number of the newest version, and whether a person has archived it. The only one of the four that changes, apart from captures that go.
-- · scenario_versions — one row per version, numbered 1, 2, 3 … title · about · device · places repeat what the document says, so that a list
--     never has to read whole documents; `doc` is the last column because SQLite walks through everything in front of the one it is asked for.
--     objects = JSON { "<object>": <its version> }, null for a name nobody had drawn when this version was saved. demo = JSON DemoResult
--     (src/scenarios/wire.ts), NULL without a demo.
-- · scenario_objects — one row per version of a drawing (points written as letters, or cells of a PNG in the hub's image store), shared by the
--     whole workspace. source = where the drawing comes from.
-- · scenario_captures — the moment a person captured: which version, which scene or screen, and its state (JSON). The number a person tells an
--     agent is the hub file (hub_files) made with it. When a person deletes that file the row goes too (src/files/store.ts), because the state
--     holds what they typed.
--
-- ── Rules ──────────────────────────────────────────────────────────────────────
-- Versions and objects are append-only: the triggers below refuse UPDATE and DELETE, like reports (0023). An old version therefore runs as it
-- always did, with the objects it was saved with. Writer = src/scenarios/store.ts (immediate transactions).
--
-- ── Watched table (write_gen) ───────────────────────────────────────────────────
-- scenarios is watched (pair = src/api/change-token.ts WATCHED_TABLES and hub-ui/src/live/changes.ts). A new version changes its row in the
-- same transaction, and the other three tables never change what a page already shows.
--
-- ── Deploy ──────────────────────────────────────────────────────────────────────
-- New tables only (IF NOT EXISTS) — old code never reads them, so applying the DB first is safe, and rolling back the code leaves them unread.
-- New code on a DB without this file fails the scenario tools → DB first (backup hub.db.pre-<commit> → apply-sql → deploy with --migrated).
-- ⚠️ Triggers and indexes are not in schema.ts (SQL only).
CREATE TABLE IF NOT EXISTS `scenarios` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,                           -- src/scenarios/wire.ts SCENARIO_NAME
  `kind` text NOT NULL,                           -- game · app — the same for all its versions
  `version` integer NOT NULL,                     -- the newest one
  `created_at` text NOT NULL,                     -- ISO+Z
  `updated_at` text NOT NULL,                     -- when the newest version was saved
  `archived_at` text                              -- NULL = in use
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `scenarios_ws_name` ON `scenarios` (`workspace_id`, `name`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `scenario_versions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `scenario_id` integer NOT NULL REFERENCES `scenarios`(`id`),
  `number` integer NOT NULL,
  `agent_id` text NOT NULL,                       -- who wrote it
  `created_at` text NOT NULL,
  `title` text NOT NULL,
  `about` text,
  `device` text,                                  -- an app's frame: hub · phone · window
  `places` integer NOT NULL,                      -- how many scenes or screens
  `note` text,                                    -- what changed
  `demo` text,                                    -- JSON (see header)
  `objects` text NOT NULL,                        -- JSON (see header)
  `doc` text NOT NULL                             -- JSON ScenarioDoc
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `scenario_versions_number` ON `scenario_versions` (`scenario_id`, `number`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `scenario_versions_no_update`
BEFORE UPDATE ON `scenario_versions`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'scenario_version_immutable: a change is a new version');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `scenario_versions_no_delete`
BEFORE DELETE ON `scenario_versions`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'scenario_version_delete_forbidden: versions are append-only');
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `scenario_objects` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `name` text NOT NULL,                           -- what a document calls it
  `version` integer NOT NULL,
  `agent_id` text NOT NULL,                       -- who put it there
  `created_at` text NOT NULL,
  `source` text,                                  -- where the drawing comes from, and what allows its use
  `data` text NOT NULL                            -- JSON LookObject
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `scenario_objects_version` ON `scenario_objects` (`workspace_id`, `name`, `version`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `scenario_objects_no_update`
BEFORE UPDATE ON `scenario_objects`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'scenario_object_immutable: a change is a new version');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `scenario_objects_no_delete`
BEFORE DELETE ON `scenario_objects`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'scenario_object_delete_forbidden: objects are append-only');
END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `scenario_captures` (
  `file_id` text PRIMARY KEY NOT NULL REFERENCES `hub_files`(`id`),
  `scenario_id` integer NOT NULL REFERENCES `scenarios`(`id`),
  `version` integer NOT NULL,
  `place` text NOT NULL,                          -- the scene or screen
  `created_at` text NOT NULL,
  `state` text NOT NULL                           -- JSON GameState · AppState
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `scenario_captures_scenario` ON `scenario_captures` (`scenario_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('scenarios', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_scenarios_ai` AFTER INSERT ON `scenarios` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('scenarios', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_scenarios_au` AFTER UPDATE ON `scenarios` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('scenarios', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_scenarios_ad` AFTER DELETE ON `scenarios` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('scenarios', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
