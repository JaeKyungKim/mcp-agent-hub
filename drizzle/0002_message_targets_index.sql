-- Index for read_messages hot path: WHERE to_agent_id = ? AND status = 'pending'
-- Reduces SELECT pending scan to O(matching rows) and shrinks race window.
CREATE INDEX IF NOT EXISTS `idx_message_targets_to_agent_status`
  ON `message_targets` (`to_agent_id`, `status`);
--> statement-breakpoint
-- Index for messages.from_agent_id (used by /agents, send_message)
CREATE INDEX IF NOT EXISTS `idx_messages_from_agent_id`
  ON `messages` (`from_agent_id`);
--> statement-breakpoint
-- Index for flow_edges status updates (read_messages transition)
CREATE INDEX IF NOT EXISTS `idx_flow_edges_message_status`
  ON `flow_edges` (`message_id`, `status`);
