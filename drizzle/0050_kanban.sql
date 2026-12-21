-- Kanban board — agents do the work, a person decides (dev plan report hub-kanban-plan, v3, step 1 = server).
--
-- ── Why ─────────────────────────────────────────────────────────────────────────
-- Agents raise, claim, work and submit cards; only a person approves, rejects or drops them (dashboard REST only — there is
-- no MCP tool for those three). One board per workspace. Cards are never deleted: dropping is a lane, and every move is an
-- event row that cannot be changed.
--
-- ── Two tables ──────────────────────────────────────────────────────────────────
-- · kanban_cards — one row per card, the current state. lane = todo · doing · review · done · dropped (checked in code —
--     src/kanban/rules.ts, the only place that decides a move). holder = the agent working on it (kept through review,
--     done and dropped so the board can say who did it; cleared when released or unstalled). Lists (checklist · evidence ·
--     links) are JSON text. Writers: src/kanban/store.ts only (immediate transactions).
-- · kanban_card_events — append-only history (who moved which card from where to where, and why). The triggers below
--     refuse UPDATE and DELETE, like report_status_events (0030) and machine_claim_events (0028).
--
-- ── Watched table (write_gen) ───────────────────────────────────────────────────
-- kanban_cards is watched (same triggers as 0048 · 0049; pair = src/api/change-token.ts WATCHED_TABLES and
-- hub-ui/src/live/changes.ts). The board response itself carries no change token (stall marks read the clock).
--
-- ── Deploy ──────────────────────────────────────────────────────────────────────
-- New tables only (IF NOT EXISTS) — old code never reads them, so applying the DB first is safe; rolling back the code
-- leaves harmless empty tables. New code on a DB without this file fails the kanban tools → DB first
-- (backup hub.db.pre-0050-<commit> → apply-sql → deploy with --migrated).
-- ⚠️ Triggers and indexes are not in schema.ts (SQL only).
CREATE TABLE IF NOT EXISTS `kanban_cards` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `workspace_id` text NOT NULL REFERENCES `workspaces`(`id`),
  `title` text NOT NULL,
  `why` text NOT NULL,                            -- the reason it was raised (required)
  `body` text,                                    -- detail, optional
  `lane` text NOT NULL,                           -- todo · doing · review · done · dropped
  `origin` text NOT NULL,                         -- agent · user (a person's instruction card)
  `created_by` text NOT NULL,                     -- agent ID, or 'user'
  `holder` text,                                  -- agent working on it (see header)
  `checklist` text NOT NULL DEFAULT '[]',         -- JSON [{ "text": …, "done": bool }]
  `summary` text,                                 -- what was delivered (set on submit)
  `evidence` text NOT NULL DEFAULT '[]',          -- JSON [string] — facts, not a self-score
  `links` text NOT NULL DEFAULT '[]',             -- JSON [string] — report #, file, commit
  `created_at` text NOT NULL,                     -- ISO+Z
  `updated_at` text NOT NULL,
  `lane_at` text NOT NULL,                        -- when it entered the current lane
  `touched_at` text NOT NULL                      -- last agent work on it (claim · update · submit) — stall marks
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_cards_ws_lane` ON `kanban_cards` (`workspace_id`, `lane`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_cards_holder` ON `kanban_cards` (`holder`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `kanban_card_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `card_id` integer NOT NULL REFERENCES `kanban_cards`(`id`),
  `workspace_id` text NOT NULL,
  `at` text NOT NULL,                             -- ISO+Z
  `actor` text NOT NULL,                          -- agent ID, or 'user'
  `via` text NOT NULL,                            -- mcp · dashboard
  `action` text NOT NULL,                         -- create · claim · update · release · submit · approve · reject · drop · reopen · unstall
  `from_lane` text,
  `to_lane` text,
  `note` text,                                    -- comment, reason or release note
  `who` text                                      -- dashboard requests: ip · user agent (like machine force-release)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_card_events_card` ON `kanban_card_events` (`card_id`, `id`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `kanban_card_events_no_update`
BEFORE UPDATE ON `kanban_card_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'kanban_card_event_immutable: card events are append-only');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `kanban_card_events_no_delete`
BEFORE DELETE ON `kanban_card_events`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'kanban_card_event_delete_forbidden: card events are append-only');
END;
--> statement-breakpoint
INSERT OR IGNORE INTO `write_gen` (`name`, `gen`) VALUES
	('kanban_cards', 0);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_cards_ai` AFTER INSERT ON `kanban_cards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_cards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_cards_au` AFTER UPDATE ON `kanban_cards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_cards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `write_gen_kanban_cards_ad` AFTER DELETE ON `kanban_cards` BEGIN
	INSERT INTO `write_gen` (`name`, `gen`) VALUES ('kanban_cards', 1)
		ON CONFLICT(`name`) DO UPDATE SET `gen` = `write_gen`.`gen` + 1;
END;
