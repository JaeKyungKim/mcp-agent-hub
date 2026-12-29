-- Kanban card transfers — a card goes to another board of its workspace and stays the same card.
--
-- ── Why ─────────────────────────────────────────────────────────────────────────
-- A card could not leave its board. When agents opened a board for the next goal they wrote the card again there and asked a
-- person to drop the old one, so the number changed and the history broke in two.
--
-- ── Columns ─────────────────────────────────────────────────────────────────────
-- · kanban_card_events.from_board · to_board — set only on a 'transfer' event: the boards the card went between. NULL on every
--     other event. kanban_cards.board_id (0051) is where the card is now. Who may move which card is decided in
--     src/kanban/rules.ts only (decideTransfer).
-- · Why columns and not text in the note: the 14-day flow of a board's report replays the events. Without them a board would
--     lose the past of a card that left, and gain the past of one that came in.
--
-- ── Deploy ──────────────────────────────────────────────────────────────────────
-- Two nullable columns and one index: old code never names them, so applying the DB first is safe. After a rollback a moved
-- card stays on its new board. New code on a DB without this file fails the kanban tools → DB first
-- (backup hub.db.pre-<commit> → apply-sql → deploy with --migrated).
-- ⚠️ ALTER TABLE ADD COLUMN runs once — the migration ledger (_migrations) applies this file once.
-- ⚠️ The index is not in schema.ts (SQL only).
ALTER TABLE `kanban_card_events` ADD COLUMN `from_board` integer REFERENCES `kanban_boards`(`id`);
--> statement-breakpoint
ALTER TABLE `kanban_card_events` ADD COLUMN `to_board` integer REFERENCES `kanban_boards`(`id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `kanban_card_events_from_board` ON `kanban_card_events` (`from_board`) WHERE `from_board` IS NOT NULL;
