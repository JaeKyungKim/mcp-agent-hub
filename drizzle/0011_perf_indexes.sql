-- Perf indexes for hot-path workspace scans (Tier2 #5). All additive
-- (CREATE INDEX IF NOT EXISTS) → idempotent, no data change, no locking beyond
-- the index build itself. Purely read-path acceleration.

-- get_flow_graph runs `WHERE workspace_id = ?` on flow_edges on every Flow-tab
-- poll, and flow_edges grows unbounded (one row per delivered message edge), so
-- this was a full table scan that worsens over time. (message_id, status is
-- already indexed by 0002 for the read_messages edge-flip; workspace_id was not.)
CREATE INDEX IF NOT EXISTS `idx_flow_edges_workspace`
  ON `flow_edges` (`workspace_id`);
--> statement-breakpoint
-- send/reply/register/update look up flow nodes by (agent_id + workspace_id) and by
-- (workspace_id + agent_id IN (...)); get_flow_graph by workspace_id alone. The
-- composite (workspace_id, agent_id) serves all three — workspace_id is the common
-- prefix, and both filters are equality/IN on these columns.
CREATE INDEX IF NOT EXISTS `idx_flow_nodes_workspace_agent`
  ON `flow_nodes` (`workspace_id`, `agent_id`);
--> statement-breakpoint
-- list_context runs `WHERE workspace_id = ?`; the shared_context PK is
-- (key, workspace_id) so a workspace-only filter can't use it (workspace_id is not
-- the leftmost column) and fell back to a full scan.
CREATE INDEX IF NOT EXISTS `idx_shared_context_workspace`
  ON `shared_context` (`workspace_id`);
