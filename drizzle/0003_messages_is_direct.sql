-- Direct message marker: cross-workspace 1:1 messages sent via send_direct_message.
-- is_direct=1 means the message intentionally crosses workspace isolation and
-- does NOT create flow_edges (to avoid corrupting per-workspace flow graphs).
ALTER TABLE `messages` ADD `is_direct` integer DEFAULT 0;
