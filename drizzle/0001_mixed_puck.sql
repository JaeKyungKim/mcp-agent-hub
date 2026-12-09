-- SQLite forbids non-constant DEFAULT on ALTER TABLE ADD COLUMN.
-- Add without default; register_agent now writes registered_at explicitly.
ALTER TABLE `agents` ADD `registered_at` text;--> statement-breakpoint
-- Backfill existing rows from last_seen (best-effort approximation)
UPDATE `agents` SET `registered_at` = `last_seen` WHERE `registered_at` IS NULL;--> statement-breakpoint
ALTER TABLE `shared_context` ADD `summary` text;