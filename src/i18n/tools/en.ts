// English text for the hub tools — title · description · argument descriptions (i18n phase 2 · report #2374 · docs/claude/i18n.md "툴 글").
// The Korean text in src/tools/* is the source; this table overlays it when HUB_LANG=en (./index.ts). Keys = tool name · argument path
// (test/_i18n-tools.ts walkDescriptions: `a` · `a.b` · `a[]`). Each entry is stamped with a hash of the Korean it translates
// (test/fixtures/i18n-tools.ko-stamp.json) — when the Korean changes, test/i18n-tools.test.ts names the entry to re-translate
// (scripts/i18n-tools.ts drift · stamp). Terms: test/i18n-exp/translate-guide.md. Draft = agents (D7) · owner review = commits/REVIEW.md.
// ⛔ No Hangul, no NFKC-changing characters (… ① full-width) — the descriptions go through NFKC on the wire.

export interface ToolTextEn {
  /** only when the Korean title has Hangul — otherwise the source title goes out as is */
  title?: string;
  description: string;
  /** argument path → description */
  args: Readonly<Record<string, string>>;
}

export const TOOL_TEXT_EN: Readonly<Record<string, ToolTextEn>> = {
  register_agent: {
    description: "Registers an agent and returns agent_id · session_id (use this agent_id in later tools). agent_id = {workspace}-{project}-{laptop} — when parent_agent_id and a role other than default are given together, -{role} (lowercase · spaces become hyphens) is appended. Creates the workspace · project · flow node if missing. Calling again with the same ID gives a new session_id · message history stays · omitting role resets the stored role to default · name is used only at first registration (to change it = update_agent). Refused (0 writes): agent_deleted · agent_id_conflict · role_change_not_allowed · parent errors (missing · deleted · other workspace · cycle) · register_rate_limited (per device · session address per hour: 10 new IDs · 30 re-registrations · retry_after_s).",
    args: {
      workspace: "Workspace ID (e.g. calc-app)",
      project: "Project ID (e.g. calc-server)",
      laptop: "Laptop identifier (e.g. a, b)",
      name: "Agent display name",
      role: "Role (e.g. api-design, code-review)",
      role_desc: "Role description",
      parent_agent_id: "Original agent ID, for a derived role",
    },
  },
  send_message: {
    description: "Sends a targeted message. Workspace isolation applies, and message_targets and flow_edges are created automatically. For a notification that follows up on an earlier message (even with several targets), use reply_message(ref_msg_id, targets) instead of writing \"re #<number>\" in the body by hand — a structured reply link is kept. from_agent_id must be the agent this session works as (or a role derived from it), otherwise identity_mismatch. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      from_agent_id: "Sender agent ID",
      targets: "Array of recipient agent IDs",
      content: "Message content",
      type: "notify · question · answer · context — a question stays on the dashboard as an unanswered question until a reply (reply_message) points to this number with ref_msg_id · the rest are display tags",
      workspace: "Workspace ID",
      require_no_unread: "If true, **does not send while you have unread messages** and rejects with unread_pending (writes nothing · default false). It cannot stop messages that arrive between the check and the send.",
    },
  },
  list_agents: {
    description: "Lists registered agents. Supports workspace/project filters. Includes role, session_id. If the response exceeds the hub response limit (40,000 characters), role_desc is shortened to its first 160 characters (too_large); if it still exceeds, the list is cut and truncated · total are given — in that case narrow it with workspace · project.",
    args: {
      workspace: "Workspace ID filter (optional)",
      project: "Project ID filter (optional)",
    },
  },
  read_messages: {
    description: "Receives messages.\n• last_n omitted → receives only unread (pending) messages + transitions them to read (default behavior)\n• last_n=5 → lists the latest 5 (read messages included, no status change)\n• last_n=0 → lists all messages\n• mark_read=true together with last_n → **marks the unread ones among those listed as read**.\n  If you cross-check (0 unread, and you verify with last_n that there really are none) without turning this on,\n  that message stays pending **until the next call that fetches unread**, even after you read it and even reply,\n  and during that window the sender · graph · UI treat it as undelivered.\n• Every call to this tool writes to the hub (activity time), and a default call (without last_n) marks what it delivers as read. The count-only path is REST `GET /agents/<agent_id>/inbox` (the REST port of the host your MCP is connected to · default 4001) — it answers only pending · latestMsgId, with no write and no mark-as-read. A 0-message response carries next_check (that full URL · how to wait · the wait script (script) URL).\nis_direct=true on a message means a DM (send_direct_message, or a reply_message to a DM — possibly within the same workspace); false means a regular message. from_workspace tells you the sender's workspace.\n• If from starts with hub:, it is a **hub notice** (a status notice the hub sent — e.g. hub:machines machine lock · hub:tools tools changed) · the body follows a shape fixed by hub code (`[Hub notice · feature] title` · what happened · a `To do:` line) and replies are not accepted (from_workspace is null).\n• Times: created_at = UTC (ISO+Z), created_at_local = hub local time (the value carries its offset — e.g. +09:00).\n• To view one message again by number, use get_message(msg_id, workspace) — it does not mark as read.\n• agent_id must be the agent this session works as (or a role derived from it) — another agent's mailbox is refused with identity_mismatch (nothing is written).\n• If the response exceeds the hub response limit (40,000 characters), it includes only what fits and gives too_large · truncated · note — a listing (last_n) is filled newest first; continue it with next_before_id (before_id). Unread delivery is filled oldest first and **marks as read only what was included** (remaining = unread left · call again to continue).",
    args: {
      agent_id: "Receiving agent ID",
      last_n: "List the latest N (unread only if omitted, 0 = all)",
      mark_read: "Only with last_n. Marks the unread ones among those listed as read (default false = no status change)",
      before_id: "Only with last_n. Only messages older than this msg_id — continue a truncated response with its next_before_id",
    },
  },
  reply_message: {
    description: "Replies to a specific message. Links the thread via ref_msg_id — if the replier received the original, only that recipient's status on the original becomes replied (DMs too · in the graph only the edge to that recipient · other recipients unchanged). targets may be several — also when sending a follow-up notification on an earlier message to several targets, using this keeps the reply link structured. A reply to **a DM (whether received from another workspace or sent by you) or a message of another workspace** is sent as a DM (is_direct=true · not shown in the graph) — only an agent that received or sent that message can do this. from_agent_id must be the agent this session works as (or a role derived from it), otherwise identity_mismatch. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      ref_msg_id: "ID of the original message being replied to",
      from_agent_id: "Replying agent ID",
      targets: "Array of recipient agent IDs",
      content: "Reply content",
      type: "notify · question · answer · context — a question stays on the dashboard as an unanswered question until a reply (reply_message) points to this number with ref_msg_id · the rest are display tags",
      require_no_unread: "If true, **does not send while you have unread messages** and rejects with unread_pending (writes nothing · default false). It cannot stop messages that arrive between the check and the send.",
    },
  },
  get_message: {
    title: "Get Message (one by number)",
    description: "Reads one message by its message number (msg_id) — use it to look again at a body another message cited as \"#<number>\". **Read-only**, so it does not mark as read (to receive, use read_messages). It opens if it is a message of that workspace or a DM received by an agent of that workspace; otherwise message_workspace_mismatch. If the body exceeds 20,000 characters, it is cut into a window and next_offset is given (continue reading with offset). targets carries the read status (pending/read) for each recipient. Messages · reports · entries are numbered separately — if the same number is also a report · entry of this workspace, also_numbered carries the call that opens it.",
    args: {
      msg_id: "Message number",
      workspace: "Workspace ID (for the isolation check)",
      offset: "Body start position (continue reading · default 0)",
      max_chars: "Maximum body characters (default 20000) — if the response exceeds the hub response limit (40,000 characters), only what fits is included, with too_large · next_offset",
    },
  },
  set_context: {
    description: "Stores shared context (reusable data: specs/types/designs). Upsert by workspace+key; the latest value is the truth. Workspace isolation applies. (If you need status · lineage · receipt acknowledgment, as with handoffs/status reports, use create_entry — \"overwrite data, accumulate events\") If the workspace does not exist, workspace_not_found (register_agent creates it). A value whose trimmed text starts with { must be valid JSON (otherwise value_contract_violation · 0 writes · values starting with [ are not checked). When overwriting, omitting summary keeps the old summary. The value can be up to 1,000,000 characters — beyond that, nothing is written and it is rejected with value_too_large. Write larger content in parts (a naming convention — the hub has no separate notion of a bundle, and readers read with the existing tools as they are): (1) part key = `<name>/v<version>/part-<two digits>` (e.g. `spec/v1/part-01`) — each part must be at most 1,000,000 characters and complete on its own (for JSON, split by top-level items so that each part is valid JSON). (2) index key = `<name>` — write {\"parts\":[\"spec/v1/part-01\",\"spec/v1/part-02\"],\"total_chars\":N} **last, after all parts are written**. Readers read the index, then read the parts in parts order with get_context (keys_only · paths). (3) to revise = first write all parts under the new version (v2) name, then switch the index, and only then delete_context the old version's parts — readers who follow the index always see a single version. Large content that is only stored and never read item by item belongs in the file store (request_file_upload). ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      key: "Context key (e.g. api-spec, session-summary/agent-a)",
      value: "Context value (JSON string recommended)",
      workspace: "Workspace ID",
      owner_id: "Owner agent ID",
      summary: "Summary of value (1-2 lines). Shown in list_context instead of the full value, saving tokens",
    },
  },
  set_context_summary: {
    description: "Updates **only the summary** of a context — value is not touched. It changes only summary without resending value (no snapshot is kept · if it is the same, action:\"unchanged\"). The summary is shown as is in list_context · get_context · the Context list of the dashboard Explorer, so when the summary has gone stale after several patch_context edits to the value, fix it here. An empty string removes the summary. Rejected if the key does not exist (a summary cannot be created on its own — set_context first).",
    args: {
      key: "Context key",
      workspace: "Workspace ID",
      summary: "New summary (1-2 lines recommended). An empty string removes the summary",
      owner_id: "Acting agent ID (for updating liveness; the owner does not change)",
    },
  },
  get_context: {
    description: "Reads shared context. By workspace+key, with workspace isolation. 3 modes that avoid receiving a large value whole:\n(1) keys_only=true — only the **list of top-level items** (name · type · size) of the JSON value. Since sizes come along, you can decide up front \"take just these 4 = 5KB\". With fields=[\"status\",\"assignee\"], it also extracts those fields from each item, and field names found in no item are returned in fields_unmatched (so you can tell a typo from a field that never existed).\n(2) paths=[\"a.b\",\"items.0\"] — receives only the chosen items (look with keys_only → pick and receive). **Paths not found are listed in unmatched** — you must check it. Even if an item name itself contains dots (e.g. \"docs/PLANNING.md\", \"v6.2_25\"), pass the name keys_only showed **as is** — the literal item name is looked up first, and only if it is absent are dots read as path separators.\n(3) default — returns the whole value in a character window (default 20,000 characters). If truncated=true, continue reading with next_offset. ⚠️ A cut piece of a JSON value does not parse, so keys_only · paths are the better choice.\nAll three modes also return the **summary** (summary of the value — a separate column). You can see one key's summary without scanning the workspace with list_context.\nThe ways to change a value are set_context (full replacement) · patch_context (replace every occurrence of a phrase) · summary only = set_context_summary (the value is not resent). If you overwrote by mistake, you can recover the previous value with list_context_snapshots.",
    args: {
      key: "Context key",
      workspace: "Workspace ID",
      keys_only: "If true, returns only the top-level item index (name · type · size) instead of the value",
      fields: "With keys_only — field names to extract from each object item (e.g. [\"status\",\"verdict\"]). Left out for items without that field; field names found in no item are returned in fields_unmatched",
      paths: "List of item paths to receive (e.g. [\"a.b\",\"items.0.title\"]). For items whose name contains dots, pass the name as is (literal first). Paths not found are returned in unmatched",
      offset: "Character position to start reading from in default mode (use next_offset to continue)",
      max_chars: "Maximum characters to receive in default mode (default 20000, max 100000) — if the response exceeds the hub response limit (40,000 characters), only what fits is included, with too_large · next_offset",
    },
  },
  list_context: {
    description: "Lists the shared context in a workspace. Returns only key, summary, size without value, saving tokens. If you need the details, read each one with get_context. If summary_updated_at is much older than updated_at, only the value was edited several times and it is a **candidate for a stale summary** — fix it with set_context_summary without resending the value. It can be narrowed with prefix (key prefix), and with limit (1-500) · after_key it is returned in key order, in pages (to continue, next_after_key from the response). If the response exceeds the hub response limit (40,000 characters), summary is shortened to its first 160 characters (too_large); if it still exceeds, only the first part in key order is included and next_after_key is given.",
    args: {
      workspace: "Workspace ID",
      prefix: "Key prefix (optional) — only keys that start with this text",
      limit: "Maximum count (optional · 1-500) — if given, in key order",
      after_key: "Continuation (optional) — only keys after this key (in key order) · next_after_key from the response",
    },
  },
  delete_context: {
    description: "Deletes a shared context key (by workspace+key). For cleaning up keys created by mistake or no longer used — set_context is an upsert, so the value can be overwritten, but the key itself can be removed only with this tool. Workspace isolation applies. shared_context is an unreferenced leaf, so this is a single-row delete with no effect on other data. ⚠️ Check the key — it disappears immediately. However, **the previous value is snapshotted automatically, so it can be recovered**: find it with list_context_snapshots, check its content with get_context_snapshot, then write it back with set_context (there is no automatic rollback tool). For \"events\" that need status · lineage · receipt acknowledgment, use create_entry in the first place (delete data, accumulate events).",
    args: {
      key: "Context key to delete",
      workspace: "Workspace ID",
      owner_id: "Acting agent ID (optional, for updating liveness)",
    },
  },
  patch_context: {
    title: "Patch Context (replace all)",
    description: "Finds old_text in a shared context value and replaces **every occurrence** with new_text (there is no partial replacement). Lets you fix wording in a large document without resending the whole value.\n**expected_count is required** — put in how many places you intend to replace. If it differs from the actual count, the call is **rejected with the actual count** and nothing is written, so \"I thought it was 3 places, but it was 7\" never slips by silently.\nHow to count: read it with get_context and count — one response is cut to fit the hub response limit (40,000 characters) even if you raise max_chars, so a large value can only be counted in full by continuing with next_offset. If you do not know the count, call once, look at actual_count in the rejection, and call again with that number only if every one of those places is meant to change. keys_only/paths cannot be used for counting — old_text matches the **raw bytes**, while those modes return parsed and re-serialized content, so even if you count, the number will not match.\nRejected when: the text is not found / count mismatch / old_text and new_text are the same / **the result is broken JSON** (including a value that was JSON becoming unparsable) / **the result exceeds 1,000,000 characters** (value_too_large — how to split is in the set_context description). Otherwise it replaces exactly as declared — the caller decides what gets replaced.\n⚠️ This tool counts against **the value at call time** — even if another agent changed the value after you read it with get_context, the replacement goes through if the count happens to match in the new value. To avoid overwriting someone else's edit, re-read with get_context right before the call. A rejection writes nothing; on success the previous value is snapshotted automatically (recoverable with list_context_snapshots). summary and owner_id are preserved.\nIf only one of the occurrences must change, do not use this tool — read precisely with get_context and write the whole value with set_context.",
    args: {
      key: "Context key",
      workspace: "Workspace ID",
      old_text: "Text to find (empty string not allowed). Must match exactly, including spaces and line breaks",
      new_text: "Replacement text. An empty string deletes the matched span. $ signs are stored as is",
      expected_count: "Number of places to replace (required). If it differs from the actual count, it is rejected with the actual count",
      owner_id: "Acting agent ID (optional, for updating liveness). The owner does not change",
    },
  },
  list_context_snapshots: {
    description: "Returns the list of previous-value snapshots of a context key (newest first, up to 5 kept per key). The value just before a set_context overwrite · patch_context replacement · delete_context is kept automatically, so use this to recover content overwritten or deleted by mistake. Values themselves are shown only as sizes; read the content with get_context_snapshot.",
    args: {
      key: "Context key",
      workspace: "Workspace ID",
    },
  },
  get_context_snapshot: {
    description: "Reads the value of 1 snapshot (use an id from list_context_snapshots). To roll back, check this value and then write it yourself with set_context (there is no automatic rollback, because that would itself be one more destructive write). Like get_context, a large value is returned cut into a window (default 20,000 characters; continue reading with offset).",
    args: {
      key: "Context key",
      workspace: "Workspace ID",
      id: "Snapshot id (find it with list_context_snapshots)",
      offset: "Character position to start reading from (default 0)",
      max_chars: "Maximum characters (default 20000, max 100000) — if the response exceeds the hub response limit (40,000 characters), only what fits is included, with too_large · next_offset",
    },
  },
  search_hub: {
    description: "Finds documents stored in the hub **by body text** — a tool for \"I do not remember the title, but something like that was somewhere\". The index covers **shared context (shared_context) + reports + messages (DMs included) + entries (handoffs · status reports)**, and not_indexed in the response always tells you where it did not search (so that with 0 hits you can tell \"not there\" from \"not searched\"). ⚠️ **Messages are searched only for the workspace you pass in workspace** (that workspace's messages + the DMs it sent or received · hub notices excluded) — even with scope=\"all\", other workspaces' messages do not appear and are not counted either · called without workspace, it does not search messages (absent from searched). For reports, only the **latest version** of each name is indexed (the same addressing rule as list_reports). **A single word is automatically widened to a prefix search** (`freshness` → `freshness` or `freshness`+particle) — forms with a Korean particle attached (`snapshot`+particle · `code-only`+particle) count as one word. If you use operators · quotes · asterisks, the query is respected as written: `\"drizzle/0021\"` (an identifier containing symbols), `handover OR handoff`, `value AND contract`. A phrase (quoted) is not prefix-expanded, so its last word must match the body's word form (down to particles · endings). If the query actually run differs from your input, query_used tells you. The open field of each hit holds **the next call, to copy and use as is** (context: get_context(paths=[...]), report: get_report(id=...), message: get_message(msg_id, workspace), entry: get_entry(entry_id, workspace)). A snippet is only a location marker of up to 300 characters, not the value — the open call opens the source of truth.",
    args: {
      query: "Search query (FTS5 syntax: prefix `word*`, phrase `\"a b\"`, `AND`/`OR`/`NOT`)",
      workspace: "Workspace ID — messages (DMs it sent or received included) are searched only for this workspace, and without it messages are not searched · if given (default scope), context · reports · entries are also searched only within it, and for other workspaces only the hit \"count\" is reported (isolation kept)",
      scope: "'all' searches context · reports · entries across all workspaces (messages only for the workspace given — giving both is the widest) · default: that workspace if workspace is given, otherwise all",
      limit: "Number of hits to return (default 10, max 50)",
      from_agent_id: "Calling agent ID (optional, for updating liveness)",
    },
  },
  get_flow_graph: {
    description: "Returns node · edge data for the flowchart. Called without arguments, it returns the nodes and **all edges**, so for a workspace with many messages the response exceeds the limit — optional arguments to narrow it: mode=\"pairs\" (per sender node→receiver node pair: edge count · last edge · message_id · most recent activity first — who exchanged how much with whom) · agent (only edges where that agent is the sender or the receiver) · since (ISO time — only edges of messages after it · edges have no timestamp, so filtering is by message number) · limit (1-1000) · before_id (in all mode, limit edges from the newest · to continue, next_before_id from the response). Nodes are always included in full.",
    args: {
      workspace: "Workspace ID",
      mode: "'all' (default · every single edge) or 'pairs' (grouped per pair)",
      agent: "Only edges this agent is part of",
      since: "Only edges of messages after this time (ISO)",
      limit: "Maximum count (1-1000) — in all, newest edges first · in pairs, most recent pairs first",
      before_id: "Continuation in all mode — only together with limit (otherwise before_id_needs_limit) · only edges older than this edge id (next_before_id from the response)",
    },
  },
  get_session_summary: {
    description: "Overview of an agent's recent activity — returns the summary text (up to the latest 10 sent messages · 80 characters each) + sent/received/unread counts. To restore status · handoffs: get_latest · list_entries; to view messages again: read_messages (last_n · no mark-as-read). ⚠️ sent_count · received_count · pending_count are **counts within the latest last_n** — the overall counts are totals{sent, received, pending}; for a period such as \"today\", pass since (ISO time · e.g. 2026-10-19T00:00:00+09:00) and totals carries sent_since · received_since (since that time · from_msg_id = number of the first message after it). Read-only.",
    args: {
      agent_id: "Agent ID",
      last_n: "Number of recent messages to look at (default 20, max 200)",
      since: "Also puts the counts since this time into totals (ISO time · may include an offset)",
    },
  },
  disconnect_agent: {
    description: "A compatibility tool that changes nothing (the agent's status · session · messages stay as they are). The status \"offline\" in the response is not a record — actual status = list_agents (the hub sets offline after 1 hour without activity). The tool that removes a registration is delete_agent. An unknown agent_id gives agent_not_found.",
    args: {
      agent_id: "Agent ID",
      session_id: "A field of the old contract — it is only echoed back in the response and ends nothing",
    },
  },
  delete_agent: {
    description: "Soft-deletes an agent registered by mistake. It is marked status='deleted' and hidden from lists/UI, but past message history and FK integrity are preserved. Machine locks it holds or is queued for end along with it (ended_claims in the response — the next in line takes over). An agent that is already deleted is handled idempotently. There is no tool to undo it — the same ID cannot be registered again (register_agent = agent_deleted), and that ID can no longer receive messages or read them with read_messages.",
    args: {
      agent_id: "Agent ID to delete",
      reason: "Reason for deletion (optional, to supplement the log/role_desc)",
    },
  },
  update_agent: {
    description: "Partially updates an agent's mutable fields (role_desc, name, parent_agent_id). PATCH semantics — omitted fields are not changed. The identity 4-tuple (workspace/project/laptop/agent_id), session_id, registered_at, the flow_node row, flow_edges, message_targets are all preserved. role is immutable (to keep the agent_id pattern consistent; if it must change, register a new agent). name maps to an update of flow_nodes.label — if that flow_node does not exist, there is nowhere to write it, so name comes back in unchanged_fields, not updated_fields (it does not report as applied what was not applied). The agents and flow_nodes updates are a single transaction, so there is no partial apply. Passing parent_agent_id null removes the parent. Rejected (0 writes): agent_not_found (no such ID) · agent_deleted (a deleted agent) · nothing_to_update (no field given to change) · role_desc_too_long · parent errors are 422 (parent_not_found · parent_deleted · parent_workspace_mismatch · parent_cycle_detected).",
    args: {
      agent_id: "Agent ID to update (required, immutable)",
      role_desc: "New role description (optional · up to 10,240 characters — beyond that, role_desc_too_long)",
      name: "New display name (stored in flow_nodes.label)",
      parent_agent_id: "New parent_agent_id (optional). Passing null removes the parent. cycle/cross-workspace is blocked.",
    },
  },
  send_direct_message: {
    description: "Sends a message directly to an agent in another workspace, beyond workspace isolation (DM). Unlike send_message, the sender · recipient may be in different workspaces. No flow_edge is created (not shown in the graph); message_targets are created, so the recipient receives it normally with read_messages. Deleted agents · yourself are rejected. For a single cross-project check. To answer a DM you received, use reply_message(ref_msg_id=its number) — the reply link is kept as a DM even across workspaces. from_agent_id must be the agent this session works as (or a role derived from it), otherwise identity_mismatch. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      from_agent_id: "Sender agent ID",
      targets: "Array of recipient agent IDs (other workspaces allowed)",
      content: "Message content",
      type: "notify · question · answer · context — a question stays on the dashboard as an unanswered question until a reply (reply_message) points to this number with ref_msg_id · the rest are display tags",
      require_no_unread: "If true, **does not send while you have unread messages** and rejects with unread_pending (writes nothing · default false). It cannot stop messages that arrive between the check and the send.",
    },
  },
  create_entry: {
    description: "Creates a structured handoff (handoff) or status report (report) entry — a point-in-time \"event\" (status · lineage · receipt acknowledgment). Addressing is by to_role (role) — even if the receiver registers with a new id, it receives the entry with get_latest as long as the role is the same. With supersedes, the target entry transitions to superseded (correction chain) — the target must be in the same workspace · to_role · kind (otherwise entry_workspace_mismatch · entry_role_mismatch · entry_kind_mismatch) · if the target is already acked/superseded, its status is left as is and only the lineage is recorded (supersede_note). If the sender does not exist, agent_not_found · if it is an agent of another workspace, agent_not_in_workspace. Entries cannot be deleted or edited — a correction is a new entry with supersedes. If the body is too big for the receiver to get with get_latest (hub response limit 40,000 characters), it is not stored and is rejected with entry_too_large (0 writes) — keep long material in a report · set_context · a file and write only the numbers · keys in the entry. Response warnings (only when present · the entry is stored as is) = repeats_previous (when the items in decided · pending · next_actions that are the same as or nearly the same as those of the immediately preceding entry of the same workspace · kind · to_role make up 30% or more and 1,000 characters or more — previous number · item count · characters · ratio · per field) · near_size_limit (when the largest form it can take is 80% or more of the limit). An item (decided · pending · next_actions) is a text or an object. The number of an item = the entry and place where it was first written (e.g. 1569.p3 — d=decided · p=pending · n=next_actions · from 1 · text items of existing entries have one too). {same: number} = carries an earlier item on without its text (the receiver gets the first 160 characters of the text with it) · {id: number, text} = changes the text under the same number · now = current status in one line · turn = whose turn it is (user · receiver · a role name — a value the writer gives, not the user's approval) · ask = what to ask that party · closes in decided = numbers of the pending · next_actions items that are finished. now · turn · ask that are not given continue from the item's newest value, and an empty string removes one (now · ask up to 500 characters). Unknown number item_not_found · number of another workspace entry_workspace_mismatch · malformed item_invalid · the same number twice item_duplicate — all 0 writes. For an entry with object items, the response (also of get_latest · get_entry) has the item numbers and changes (counts of new · updated · same · closed against the immediately preceding entry · missing = numbers neither carried on nor closed). (For simple reusable \"data\" (specs/types), use set_context — \"overwrite data, accumulate events\")",
    args: {
      workspace: "Workspace ID",
      kind: "Entry kind",
      from_agent_id: "Author (predecessor/reporter) agent ID",
      to_role: "Receiving role (the receiver's role, or the role the report goes to)",
      summary: "Summary",
      decided: "List of decisions — text or {text?, closes?, same?, id?, now?}",
      pending: "List of open items — text or {text?, same?, id?, now?, turn?, ask?}",
      next_actions: "List of next actions — text or the same objects as pending",
      pointers: "Pointers {commit, branch, docs[], context_keys[]}",
      supersedes: "entry_id being corrected (that entry is marked superseded)",
    },
  },
  get_latest: {
    description: "Returns 1 entry, the latest active one, for a given workspace/role (the receiver's key tool). If kind is omitted, the latest across handoff/report combined. The receiver calls it with its own role to pick up the handoff immediately. acked · superseded entries are excluded · if there is none, it is not an error but found:false. Items carried on by number (same in create_entry) come with the first 160 characters of their text and its full length (chars) — full text through get_entry(items).",
    args: {
      workspace: "Workspace ID",
      role: "Receiving role (usually the receiver's own role)",
      kind: "Kind filter (all kinds combined if omitted)",
      numbered: "If true, items of an entry written as plain text also come as {id, text} with their numbers (default false)",
    },
  },
  get_entry: {
    title: "Get Entry (single entry)",
    description: "Reads the body of 1 entry by entry_id — use it **to open the ancestors** of a correction lineage. Passing the supersedes_id of an entry that get_latest/list_entries gave you returns the generation before it, and following supersedes_id again from there lets you walk back one generation at a time. Read-only, so it does not change status (to acknowledge receipt, use ack_entry). For old entries whose body exceeds the hub response limit, only the beginning of each field is included (too_large · field_sizes = original sizes · full text in the dashboard). With items, only those items are returned instead of the body, with their whole text — carried items too (response {items, unmatched} · numbers that did not fit the limit are in omitted). Workspace isolation: an entry of another workspace is rejected with entry_workspace_mismatch.",
    args: {
      entry_id: "entry_id to read (to see the previous generation, that entry's supersedes_id)",
      workspace: "Workspace ID (for the isolation check)",
      numbered: "If true, items of an entry written as plain text also come as {id, text} with their numbers (default false)",
      items: "Numbers of the items to read in full — as they appear in that entry (e.g. 1569.p3) or their place (p3)",
    },
  },
  list_entries: {
    description: "Lists a workspace's entries, newest first. Supports kind/role/status filters and limit. If the response with bodies still fits within the hub response limit (40,000 characters), bodies are included; otherwise **list rows** (number · kind · status · role · author · time · lineage · first 160 characters of the summary) are given instead of bodies (mode=\"rows\", too_large=true). Open bodies one at a time with get_entry(entry_id, workspace). One body is usually several thousand characters, so only a few fit with bodies. Get older ones by continuing with before_id (next_before_id from the response; if absent, the smallest entry_id among those received). If you only need the one handoff in progress, get_latest is cheaper.",
    args: {
      workspace: "Workspace ID",
      kind: "Kind filter",
      role: "to_role filter",
      status: "Status filter",
      limit: "Maximum number of entries (default 50, max 200)",
      before_id: "Only entries smaller (= older) than this entry_id — for continuation",
    },
  },
  ack_entry: {
    description: "Marks an entry as acknowledged (acked) — the record the receiver leaves after reading the handoff and before starting work. Only active entries change to acked (if already acked/superseded, an idempotent notice). An acked entry is no longer active, so get_latest does not return it again (if that role has an older active entry, that one is returned). Only entries in the receiver's own workspace (entry_workspace_mismatch). If the entry/agent does not exist, entry_not_found/agent_not_found respectively. Response = the whole updated entry.",
    args: {
      entry_id: "entry_id to acknowledge",
      by_agent_id: "Agent ID of the receiver acknowledging it",
    },
  },
  register_project: {
    description: "Registers or updates showcase project metadata in the hub (upsert — the same (workspace, project_key) overwrites the content and refreshes updated_at · response action = created/updated). The external Showcase app reads it via REST GET (separate from operational registration register_agent — display title/description/features/tags). workspace = the showcase space where it is displayed, not your own workspace — the Showcase app usually reads only \"project_showcase\". project_key = a stable key that differs per project: using the same key for another project overwrites the earlier one, and changing the key makes Showcase see a new project. Errors: agent_not_found · agent_deleted · workspace_not_found.",
    args: {
      workspace: "ID of the showcase workspace to display in. Usually \"project_showcase\" — the Showcase app queries only this workspace. If you put your own agent's workspace (team-c, etc.), it goes to the showcase there and does not show up in project_showcase. If unsure, \"project_showcase\".",
      project_key: "Unique, stable identifier per project. A different value for each project — unique within the workspace (PK). Registering a different project with the same key does not coexist; it overwrites (upsert). A free-form string unrelated to the workspace ID (e.g. \"fluxview\", \"mirrorink\"); it is the reference key for Showcase sync, so never change it once set (if changed, Showcase recognizes it as a new project). To update the same project's content, call again with the same key.",
      title: "Project title",
      description: "Description (Markdown)",
      features: "List of key features",
      subtitle: "Subtitle",
      system_requirements: "System requirements",
      tags: "List of tags",
      from_agent_id: "Registering agent ID",
    },
  },
  delete_project: {
    description: "Deletes showcase project metadata (hard delete). Showcase notices it is absent from the next GET list. If it does not exist, project_not_found. It deletes by the showcase workspace given at register_project (usually \"project_showcase\") and project_key — cannot be undone and has no identity check (deleted no matter who registered it).",
    args: {
      workspace: "The showcase workspace ID given at register_project (usually \"project_showcase\")",
      project_key: "The project_key to delete",
    },
  },
  register_report: {
    description: "Registers a report from block data (JSON) (stores data only). The hub dashboard Reports tab (/reports/<id>) renders the blocks natively for people to view · download — the way an agent reads it is get_report. list_report_templates gives the format · enums · examples for blocks (a wrong format gives validation_failed · issues). Text fields support **bold** · `code` · safe links (http/https/mailto); any other markup is safely neutralized (security). ⛔ Do not escape non-ASCII text (e.g. Korean) or symbols as \\uXXXX — put them into the JSON string as is (the only things that need escaping are double quotes · backslashes · control characters). If even one escape digit is off, the client rejects the whole call at the JSON parsing step (it never reaches the hub, so there is no trace in the hub log), and escaping also inflates the size several times. Registration has no length check and the body limit is 16MB by default. Status: declare draft · awaiting decision for this version with status (do not write it as text like \"[draft]\" · \"awaiting decision\" in the title). When you upload a new version with the same name, the status attached to the previous version (confirmed · on hold · discarded, etc.) lapses, and the response reports it in status_lapsed. For other statuses, use set_report_status. Used to write a report whole — to change a few blocks of an existing name, use update_report_blocks. Response: id (this version · the base_id of update_report_blocks) · version · path · only when present status · status_lapsed · warnings (stored without blocking — text that breaks on screen · missing recommended template sections · secret-like shapes, etc.). ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      workspace: "Workspace ID (must already exist)",
      title: "Report title",
      blocks: "Array of blocks. Each block is {type, ...}. Check the available types · fields · enums · examples with list_report_templates first.",
      template: "Template ID — the templates of list_report_templates (daily-report · daily-scrum · dev-plan · architecture · change-preview · design-report). Picking one brings its category with it, and missing recommended sections are flagged in warnings (not blocked). If omitted, the template of the previous version of the same name (the first time, design-report = General) · a value not in the list is accepted as is, with a warning + General",
      name: "Stable identifier (optional) — the latest version is tracked by the same name · leading/trailing spaces are trimmed · empty means no name · a name starting with \"#\" is rejected (report_name_invalid — it would clash with #<number> addresses)",
      meta: "Meta {tag?, date?, footer?, layout?: \"full\"|\"plain\"} — layout=plain is a centered document style without a sidebar",
      from_agent_id: "**Your own** agent ID (optional · recorded as the author). If given, it must be your own ID registered in this workspace (or a derived role) — otherwise agent_not_in_workspace, and if it differs from this session's identity, identity_mismatch (0 writes). Omitted = no author.",
      status: "Status of this version (optional · requires name) — draft (Draft: still being edited) · awaiting_decision (Awaiting decision: decider required). Put it here, not as text like \"[draft]\" in the title. For other statuses, use set_report_status",
      status_reason: "Reason for the status · what needs to be decided (optional)",
      decider: "Who decides when awaiting_decision — 'user' or a role · agent ID",
    },
  },
  list_report_templates: {
    description: "Returns the templates · block types · fields · enums · examples you can use with register_report. Check the data format with this tool before registering a report. The template list (templates) carries only the name · category · one line — call with template to get one template's skeleton (recommended sections · order · free section examples · common blocks · default look) (then only the skeleton).",
    args: {
      template: "If given, only that template's skeleton (recommended sections · order · free section examples · common blocks · look) — names are in the templates of the response without arguments",
    },
  },
  list_reports: {
    description: "Returns the workspace's report list (metadata) — use it to find reports you registered so you can update them. For the same name, only the latest version is shown (versions = number of versions). Filter to \"my reports\" only with from_agent_id. Read block content with get_report. Each row carries status (the status · null if none) · statusLabel · stalled (draft · awaiting decision · on hold, but stopped for a long time) · reviewOverdue (the on-hold review date has passed) · lapsedStatus (a status that lapsed because of a new version). Reports in the closed · transferred · superseded · discarded · retracted statuses are left out by default (include them with include_hidden · pick statuses to view with status). When a new version is registered, that status lapses and the report appears again. Each row's category = the category (report · plan · design · ops · general — if none was chosen for the document, the default of the latest version's template) · the category argument keeps only that category. If the response exceeds the hub response limit (40,000 characters), titles are cut to their first 160 characters (too_large); if it still exceeds, it is truncated and next_before_id is given (continue with before_id).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "Only reports registered by this agent (to find your own)",
      include_hidden: "Also include the closed · transferred · superseded · discarded · retracted statuses (default false = excluded)",
      status: "Only this status (draft · awaiting_decision · on_hold · confirmed · closed · transferred · superseded · discarded · retracted · active — active = no status). If given, include_hidden is ignored",
      category: "Only this category (report · plan · design · ops · general)",
      limit: "Maximum number of items (default 100, max 500)",
      before_id: "Only items older than this id — continue a truncated response with its next_before_id",
    },
  },
  get_report: {
    description: "Returns a report's block data (JSON). Opens one version by id, or the latest version by workspace + name (or that version if version is given). To edit: only the changed blocks = update_report_blocks (base_id = this response's id · the hub carries the remaining blocks over unchanged) · rewriting it whole = register_report with the same name. ⚠️ Check status in the response head first — if it is retracted (do not trust it) · discarded · transferred · superseded, status.notice has the reason and where to go. lapsedStatus = the status as of a previous version (e.g. a new version after confirmed = re-check it). ⚠️ **Large reports cannot be fetched whole** — if the response exceeds the hub's limit, it is not sent whole (the limit is a margin below the MCP client's threshold — a result over the threshold is, depending on the client version, rejected or diverted to a file and not loaded into the conversation). In that case you do not get 0 items but a **block index** (`partial: true` · `too_large: true`); call again with the `blocks:[...]` given there to fetch only the blocks you need. The blocks of a partial response are wrapped as `{i, block}`, so passing them to register_report as is gives validation_failed — passing only the inner blocks makes a new version without the blocks you did not receive. untrusted_content in the head (only when present) marks that text from the target is mixed into that report. If a single block is so large that even blocks=[i] is rejected, read it in windows: block=i, field=<the path from the index's fields> (text = character window · array = item window · continue = next_offset). To edit that spot, use update_report_blocks' edit_text with the same field · offset (do not resend the whole block).",
    args: {
      id: "Report id (direct lookup)",
      workspace: "Workspace ID (required for lookup by name)",
      name: "Report name (the latest version of that name)",
      version: "Version number (1 = first version · the version from list_report_versions) — together with workspace + name. If omitted, the latest version",
      blocks_only: "Only the **block index** instead of the values (i·type·size·label). For choosing first what to fetch from a large report",
      blocks: "Only these block indexes. Out-of-range ones are not silently dropped — they are returned in unmatched",
      head: "The whole head only (title · meta · status), without blocks — to see it in full when a partial response trimmed the head (head_trimmed)",
      block: "Window read — block number (together with field). For reading a text field of a large block in parts when even blocks=[i] cannot read it",
      field: "Window read — path inside the block (the path from the index's fields · e.g. content · body[2] · items[3].detail · rows). Text = character window · array = item window",
      offset: "Window read — start (text = character position · array = item number · default 0) · to continue, the response's next_offset",
      max_chars: "Window read — text window size (default 20,000 · the hub may shrink it further so the response fits within the limit)",
    },
  },
  list_report_versions: {
    description: "Returns **all versions** of one report name, newest first — use it to find \"what this document used to say\". register_report with the same name does not overwrite — a new version is stacked and old versions remain as they are — but list_reports · search_hub and get_report by name (workspace, name) return only the latest version — this tool gives the list of versions (number · id). Open each version's content with get_report(id=...) or get_report(workspace, name, version=<version number>). The default (detail=\"summary\") includes tag · blocks only for the latest version, and for old versions only the version number (version · 1 = first version) · id · date · title · author · size (bytes) — fast because it does not read every version's body. With detail=\"full\", every version includes tag · blocks · tagChanged (true = the point where the author changed the tag = a milestone) (slower in proportion to number of versions × body size). deltaPct is the size change rate (%) versus the previous version and **is signed** (negative = shrank). The head also carries status · lapsedStatus · statusHistory (the record of status changes · the latest 20). ⚠️ The response grows in proportion to the number of versions, so do not poll it. If the response exceeds the hub response limit (40,000 characters), titles are cut to their first 160 characters (too_large); if it still exceeds, the oldest versions are cut off and next_before_id is given (continue with before_id).",
    args: {
      workspace: "Workspace ID",
      name: "Report name (stable identifier)",
      before_id: "Only versions older than this id — continue a truncated response with its next_before_id",
      detail: "summary (default) = tag · blocks only for the latest version · old versions get number · date · title · size / full = tag · blocks · tagChanged (milestone) for every version",
    },
  },
  set_report_status: {
    description: "Sets the status of a report (name) — the status is a separately stored field, not text in the title · tag. Statuses: draft (Draft — still being edited — do not cite it) / awaiting_decision (Awaiting decision — someone must decide before it moves on · requires decider) / on_hold (On hold — paused — the condition · date to look at it again · requires reason) / transferred (Transferred — continued elsewhere · requires target) / superseded (Superseded — a new report has taken over this content · requires target) / discarded (Discarded — a proposal · plan we decided not to do · requires reason) / retracted (Retracted — the content was wrong — do not trust it · requires reason). Clear (back to in progress) = state=\"active\". confirmed · closed are set only by the user, on the dashboard — agents cannot change a confirmed · closed status the user set, but retracted can always be set (the way to flag wrong content). A status is bound to the current latest version and lapses when a new version of the same name arrives (reported then via status_lapsed in the register_report response). Reports in the closed · transferred · superseded · discarded · retracted statuses are left out of the default list, but their URLs (/reports/:id · get_report) always open, and when opened, the head carries status.notice (reason · where to go). The change history is kept and cannot be deleted (statusHistory in list_report_versions — the latest 20).",
    args: {
      workspace: "Workspace ID",
      name: "Report name (stable identifier — a report without a name cannot have a status)",
      state: "draft · awaiting_decision · on_hold · transferred · superseded · discarded · retracted · active (clear the status)",
      reason: "Reason — required for on hold · discarded · retracted",
      target: "Where to go — required for transferred: anywhere (entry # · context key · document path · another workspace) · required for superseded: a report name in the same workspace · optional for discarded · retracted (where to look instead)",
      decider: "Required for awaiting_decision — who decides: 'user' or a role · agent ID",
      review_at: "Optional for on_hold — the date to look at it again, YYYY-MM-DD (once passed, the list shows reviewOverdue)",
      from_agent_id: "**Your own** agent ID (registered in this workspace) — recorded in the history as the one who made the change",
    },
  },
  update_report_blocks: {
    description: "Creates a **new version** of a report (name) block by block — send only the changed blocks, and the hub carries the rest over unchanged from the base version (instead of register_report, which resends everything). Used to edit a large report (one for which get_report returns a block index) — base_id and block indexes are the id · index from get_report(blocks_only=true). All indexes in ops refer to the base version — earlier inserts · removals do not shift them. replace{i, block} · insert{before, block} (before = the block count means the very end · several at the same spot go in the given order) · remove{i}. If you give expect_type, the op is rejected when the type of the block at that index differs (catches index mistakes). Only one replace · remove per index · moving = remove + insert. To change **just one spot in a large block**, use field edits instead of the whole block: edit_text{i, field, offset, expect, insert} = in a text field inside the block (field = the path of get_report's window read · offset = the same units as the window response), replaces expect with insert starting at offset — expect is required (the text currently at that spot · if it differs, op_target_mismatch with the actual text · even when only inserting, take a few characters before or after as expect and include them again in insert) · replace_rows{i, field, from, to, rows} = replaces [from, to) of an array field (table rows · list items) with rows (from = to inserts · rows=[] removes). Several non-overlapping edits on one block are allowed (positions also refer to the base version, so earlier edits do not shift them) · field edits and replace · remove cannot be mixed on one block (op_conflict). ⛔ Do not pass the {i, block} of a get_report partial response as is — pass only the inner block. base_id = the id of the version you read — if another version was uploaded in the meantime, the call is rejected with base_conflict (latest_id · latest_agent · latest_at), and if base_id is not a version of this name, with base_not_found (latest_id), and nothing is written (so others' edits are not silently overwritten). title is changed if given, and meta changes only the keys given (value null = delete that key). The result goes through the same validation as register_report and becomes a new version by the same path (old versions' URLs stay the same · the previous version's status lapses and is reported via status_lapsed). If nothing changed, it returns no_change and does not add a version. ⛔ Do not escape non-ASCII text (e.g. Korean) as \\uXXXX — send it as is. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      workspace: "Workspace ID",
      name: "Name of the report to edit — the new version goes under this name (a report without a name cannot be edited with this tool)",
      from_agent_id: "**Your own** agent ID (registered in this workspace) — recorded as the author of the new version",
      base_id: "The id of the version you read (the id from get_report) — rejected with base_conflict if it is not the current latest version",
      ops: "1 to 200 ops · all indexes · positions refer to the base version — {op:\"replace\", i, block, expect_type?} · {op:\"insert\", before, block} (before = the block count means the very end) · {op:\"remove\", i, expect_type?} · {op:\"edit_text\", i, field, offset, expect, insert} (replace expect with insert starting at offset in a text field) · {op:\"replace_rows\", i, field, from, to, rows} (replace [from, to) of an array field with rows)",
      title: "If given, changes the title (if omitted, the base version's title stays)",
      meta: "Changes only the keys given — value null = delete that key · keys not given stay as in the base version",
      status: "Status of this version (optional) — same as register_report: draft · awaiting_decision (decider required)",
      status_reason: "Reason for the status · what needs to be decided (optional)",
      decider: "Who decides when awaiting_decision — 'user' or a role · agent ID",
    },
  },
  set_feature_guide: {
    description: "Registers/updates a \"code map\" per main feature (path-based upsert). If you use a path as feature_key (e.g. \"report/blocks\"), the server creates the intermediate segments automatically and issues a stable ID — it is an onboarding record so that a new session fixing that feature does not have to re-analyze the source. Hard write gate: it is registered only if the hub can access this workspace's git repo and anchor_commit actually exists in that repo (for a registered remote, it clones once if the mirror is missing and fetches once if the anchor is missing, then checks again · failure = repo_unreachable · anchor_unreachable). Put the HEAD SHA at the time of writing (git rev-parse HEAD) in anchor_commit — at read time, freshness is recomputed from the current HEAD against this anchor. Move/rename = move_feature_guide, delete = delete_feature_guide. Lookup = get/list_feature_guides (cross-project). related · title keep their existing values when omitted (content fields are fully replaced on every call). Editing content resets verification (verified/verified_by/verified_at cleared) — \"edit = re-verification needed\". Verify separately with verify_feature_guide (separate from editing).",
    args: {
      workspace: "Workspace ID (must already exist)",
      feature_key: "Feature path (e.g. \"report/blocks\", \"sse-push\"). Intermediate paths are created automatically. Re-registering the same path = update",
      summary: "One-line purpose — what this feature does",
      key_files: "Key files [{path, role?}]. Watched for freshness drift — the core of \"where to change\"",
      "key_files[].path": "Path relative to the repo",
      "key_files[].role": "One line on this file's role",
      anchor_commit: "HEAD SHA at the time of writing (git rev-parse HEAD). The freshness baseline. Must exist in the repo (unpushed/typo is rejected)",
      entry_points: "List of starting points for reading (e.g. \"src/index.ts:createServer\")",
      extend_here: "Modification recipes — \"to add X, change these files like this\"",
      gotchas: "List of pitfalls — things that bite you if you do not know them",
      gates: "How to verify (e.g. \"npm run check + hub-ui build\")",
      title: "Display title (optional; if omitted, shown as the path). If omitted, the existing title is kept",
      related: "Array of related guide paths (e.g. [\"report/blocks\"]). Stored internally as node ids → links survive when the target moves. If omitted, existing links are kept",
      from_agent_id: "Authoring agent ID (optional). A new guide stores this agent's project and measures the gate · freshness against that project's repo bucket (or the workspace default) — omitted = the workspace default bucket. An existing guide keeps its original project · author",
    },
  },
  set_feature_guide_anchor: {
    description: "Updates only the guide's anchor_commit to a new commit — content (summary/key_files/entry_points/extend_here/gotchas/gates) · title · related · author · verified are all kept. Use: a lightweight re-anchor that only moves the anchor when the contents of the watched files (key_files) changed (drift) but the code map is still correct, or when the anchor is on a commit outside the base branch (diverged). If a watched path is missing at the tip (moved — moved · renamed · deleted), moving the anchor leaves it moved (fixing key_files is set_feature_guide's job). set_feature_guide fully replaces content, so re-anchoring with it means resupplying all of the content; this tool patches just one axis, the anchor. Same hard gate as set: the hub must be able to access the git repo of this workspace (the repo bucket of the guide's project), and anchor_commit must exist in that repo (unpushed/typo is rejected; for a registered remote, 1 automatic fetch). If the content actually changed, update the content with set_feature_guide, not this tool. If the guide changes while the anchor is being checked (edit · move · link · another re-anchor · verification · deletion), guide_changed.",
    args: {
      workspace: "Workspace ID",
      feature_key: "Guide path (e.g. \"report/blocks\"). Must be a guide node (folder is rejected)",
      anchor_commit: "New anchor SHA (git rev-parse HEAD). Must exist in the repo (a pushed value)",
      from_agent_id: "Acting agent ID (optional)",
    },
  },
  verify_feature_guide: {
    title: "Verify Feature Guide (verification provenance)",
    description: "Marks a guide as \"verified\" — pins who (verified_by=from_agent_id) · at which commit (verified_at) checked it. Content · anchor · author · related do not change (verifying is an act separate from editing). At read time, it computes key_files changes against this verification commit and signals \"fresh since verification = trust / drift = re-verify\". If commit is omitted, the current tip (HEAD/reference branch of the guide project's repo bucket) is used. Same hard gate as set: the hub must be able to access this workspace's repo + commit must exist in that repo (unpushed/typo is rejected; for a registered remote, automatic fetch). Editing content (set_feature_guide) resets verification, so call this again after editing. from_agent_id must be an agent registered in this workspace that this session works as (agent_not_found · agent_not_in_workspace · identity_mismatch). If the guide changes while verifying (edit · move · link · re-anchor · another verification · delete), guide_changed.",
    args: {
      workspace: "Workspace ID",
      feature_key: "Guide path (e.g. \"report/blocks\"). Must be a guide node (folder is rejected)",
      from_agent_id: "ID of the verifying agent (recorded as verified_by — required; a verification must be attributed)",
      commit: "Commit SHA the verification is based on (if omitted, the current tip). Must exist in the repo (a pushed value)",
    },
  },
  get_feature_guide: {
    description: "Looks up a feature code map (where to look and where to change + pitfalls) by path + computes and attaches read-time freshness. Looking this up before modifying a feature can greatly reduce source re-analysis. freshness: 🟢 fresh · 🟡 drift (contents of N watched files changed) · 🟠 moved (a watched path is missing at the tip — moved · renamed · deleted · typo) · 🔴 diverged (anchor outside the base branch history) · 🔴 bad_anchor (anchor commit missing) · 🔴 no_repo (repo or base branch not accessible) · ⚪ unknown (cannot be judged · not green — reason=timeout: try again shortly; git_failed: calling again gives the same) · folder (folder node — no freshness). freshness does not tell you \"the content is correct\" — it only tells you \"how much the terrain has moved since the map was drawn\" — always cross-check against the actual code (never trust it blindly). In the response, related = related guides (links survive target moves), children = child nodes. Within the same workspace, cross-project lookup is possible. Verification fields = verified · verified_by · verified_at · verification (same state names · null when unverified) · verification_note. Over the limit, long text fields are cut to their beginning, with too_large · field_sizes (full text = the dashboard).",
    args: {
      workspace: "Workspace ID",
      feature_key: "Feature path to look up (for the list, list_feature_guides)",
    },
  },
  list_feature_guides: {
    description: "Returns the list of the workspace's feature code map nodes (guides + structural folders, each item with its derived path · kind · freshness summary) — for first scanning \"is there a guide for this feature?\" and the architecture structure. Within the same workspace, everything is visible cross-project (narrow it with the project filter). prefix measures (with git) and returns only that path subtree (e.g. \"report\" · path-aware: report ≠ report-blocks). If the response exceeds the limit, response_too_large (it does not cut the list itself) — narrow with prefix · project. Details · body · related · children are retrieved with get_feature_guide.",
    args: {
      workspace: "Workspace ID",
      project: "Only this project's nodes (e.g. \"hub_core\"). If omitted, all (cross-project)",
      prefix: "Path prefix (e.g. \"report\") — measures and returns only that subtree",
    },
  },
  move_feature_guide: {
    description: "Moves (under another parent) or renames a guide/folder node. The core of the wiki model — the id and related links do not change; only the path is derived anew (links from other guides that pointed to the target do not break). new_parent=\"report\" → move under report, new_slug=\"grid\" → rename. Give both for move + rename. Give new_parent as an empty string (\"\") to move to the top level. Cycles (moving under its own descendant) · sibling name collisions are rejected. Omitting both new_parent and new_slug is rejected with move_target_required.",
    args: {
      workspace: "Workspace ID",
      feature_key: "Current path to move/rename (e.g. \"report/blocks\")",
      new_parent: "New parent path (if omitted, the position stays). \"\" (empty string) = top level. A path that does not exist is created automatically as a folder",
      new_slug: "New name segment (if omitted, the name stays). Must not contain \"/\"",
      from_agent_id: "Acting agent ID (optional, touch/provenance)",
    },
  },
  delete_feature_guide: {
    description: "Permanently deletes a guide/folder node (cannot be undone). Safe default = Block: rejected with delete_blocked if it has children (prevents deleting a whole subtree by mistake). To delete the whole subtree, cascade:true. related links in other guides that pointed to a deleted node, and tech-registry guide links (link_tech_guide), are deleted too. Response deleted_paths.",
    args: {
      workspace: "Workspace ID",
      feature_key: "Path to delete (e.g. \"report/blocks\")",
      cascade: "If true, deletes the entire subtree including children. The default (false/omitted) rejects when there are children",
      from_agent_id: "Acting agent ID (optional, touch)",
    },
  },
  link_feature_guide: {
    description: "Patches only a guide's related (related guides) links — does not touch content · anchor · author · freshness. set_feature_guide fully replaces content, so adding only links with it requires resupplying the body (anything left out is wiped); this tool is the lightweight path that avoids that trap (for bulk wiring · link cleanup). Links are given as paths but stored internally as node ids → they survive target moves. mode=replace (default, replace the whole set) · add (union with existing) · remove (remove the given links). Unresolved paths are skipped and returned in unresolved_links · self links are skipped silently. No repo access needed.",
    args: {
      workspace: "Workspace ID",
      feature_key: "Path of the target guide to attach links to (must already exist)",
      related: "Array of related guide paths (e.g. [\"messaging/read\"]). Replaced/added/removed depending on mode",
      mode: "replace = replace the whole set (default) · add = union with existing · remove = remove the given links",
      from_agent_id: "Acting agent ID (optional, touch only — author is not changed)",
    },
  },
  register_feature_guide_repo: {
    description: "Registers a workspace's git repo (remote URL) with the hub — a preliminary step that lets the hub compute feature_guide freshness for a remote workspace (another laptop). The hub only clones/fetches this URL as a bare --mirror (no working tree · no code execution, read-only). It attempts the initial clone immediately on registration. After that, update it with sync_feature_guide_repo, or set_feature_guide fetches automatically when the anchor is not yet reachable. If one workspace has several projects with different repos, specify project and register per project. If you omit project, it registers to/overwrites the \"workspace default repo\" (project=\"\") — if other projects in that workspace already fall back to this default repo, their freshness can break, so if it is a separate repo, you must specify project. Changing an already registered bucket to a different address is allowed only for the agent that first registered it (from_agent_id) (another agent = repo_registered_by_other · registering the same address again is fine · a person changes it on the dashboard). The accepted address is https://; ssh (ssh:// · user@host:path) · git:// are accepted only when the hub settings enable them (remote_protocol_disabled). Each mirror has a size limit; past it the download stops and the mirror is deleted (repo_too_large · on a first registration the registration is rolled back too). It must be a URL the hub can access (public, or credentials on the hub); the freshness basis is the tip of branch if given, otherwise the mirror's default branch HEAD. Even if the first clone fails (other than a size-limit rollback), the registration stays (response registered · initial_sync — fix it, then sync_feature_guide_repo). A workspace already given a local path by the hub settings (FEATURE_GUIDE_REPOS) needs no registration.",
    args: {
      workspace: "Workspace ID (must already exist)",
      project: "project key (optional). A mirror per project when the same workspace has several projects with different repos. If omitted, the workspace default repo (project=\"\"). set_feature_guide resolves by the authoring agent's project → falls back to this default if there is none",
      remote_url: "git clone URL (https://...). ssh (git@host:org/repo.git · ssh://...) · git:// only when the hub settings enable them. Must be accessible to the hub",
      branch: "Freshness reference branch (optional, omitted/\"\" = the mirror's default HEAD). e.g. \"dev\" — set it if this project mainly uses dev. To change it later without re-registering, set_feature_guide_repo_branch. Do not add the refs/heads/ prefix",
      from_agent_id: "Registering agent ID (optional) — your own ID in this workspace. Only the agent that first registered it can change the address later",
    },
  },
  sync_feature_guide_repo: {
    description: "Brings the hub mirror of a registered workspace repo up to date. If there is no clone, or the clone's origin differs from the registered address, it deletes it and does a bare --mirror clone; otherwise fetch --prune (no checkout · no execution · read-only). If the mirror exceeds the size limit, the download stops and the mirror is deleted (repo_too_large). Response = action (cloned|fetched) · changed · previous_head · head · new_commits. Errors = repo_not_registered · remote_protocol_disabled · repo_too_large · sync_failed. It pulls pushed commits into the hub so that freshness reflects the latest HEAD and the anchor check of set_feature_guide passes. Normally set_feature_guide calls this automatically when the anchor is not in the mirror yet, so manual calls are for pre-warming / explicit refresh.",
    args: {
      workspace: "Workspace ID (must already be registered with register_feature_guide_repo)",
      project: "project key (optional, omitted = workspace default repo \"\"). Fetches that project's mirror — if there is no per-project registration, syncs the workspace default mirror (2-level fallback)",
      from_agent_id: "Acting agent ID (optional, touch)",
    },
  },
  set_feature_guide_repo_branch: {
    description: "Changes the freshness baseline branch of a registered repo bucket — without re-registering/re-cloning (only the setting changes). The mirror is bare --mirror and already holds every branch, so changing just this value makes freshness recompute at read time against the refs/heads/<branch> tip. e.g. if this project mainly uses dev, branch=\"dev\" — guides anchored on dev are measured against that branch instead of the mirror's default HEAD (=main). Passing branch as an empty string (\"\") reverts to the mirror's default HEAD. Switching branches ≠ refreshing — if that branch is stale in the mirror, fetch it with sync_feature_guide_repo (this tool only re-points; it does not fetch). If the mirror exists but lacks that branch, it is rejected with branch_not_in_mirror (nothing changes) · if there is no mirror yet, it is accepted unchecked. If you give project, it targets that project's own bucket (rejected if there is none — so that you do not overwrite the shared default bucket by mistake and shake the freshness of sibling projects). If omitted, the workspace default bucket (project=\"\").",
    args: {
      workspace: "Workspace ID (the repo must be registered)",
      branch: "Baseline branch name (e.g. \"dev\"). \"\" = back to the mirror's default HEAD. Do not add the refs/heads/ prefix",
      project: "project key (optional, omitted = workspace default bucket \"\"). Targets that project's own bucket — rejected if there is none (register first). No fallback (prevents clobbering the shared default)",
      from_agent_id: "Acting agent ID (optional, touch)",
    },
  },
  set_tech: {
    description: "Registers/updates a tech/pattern/algorithm node in the organization-wide tech registry (tech_key upsert). The 4th knowledge type after context/entries/feature_guides — \"what the organization uses and why\". Not bound to a workspace (organization-wide). categories is multi-classification, and the root segment must be a registered root category (current list = categories_top of list_tech). Sub-paths are created automatically; manage new roots/categories with set_tech_category. Curator write — only sessions logged in to this hub. Content (summary/rationale/tradeoffs/refs) is fully replaced on every call; categories is replaced when given and kept when omitted. Use set_tech_status for the status ring, set_tech_usage for usage declarations and link_tech_guide for guide links. On update, author (the original author) is kept. A new node's status ring starts at Assess (status · review date = set_tech_status).",
    args: {
      tech_key: "Organization-wide stable slug (idempotent handle, e.g. \"grpc\", \"sqlite-wal\", \"repository-pattern\"). Normalized to lowercase. Once chosen, keep it",
      title: "Display title (e.g. \"gRPC\")",
      summary: "One-line definition",
      rationale: "Why we use it (Markdown)",
      tradeoffs: "Trade-offs/alternatives (Markdown)",
      refs: "List of reference link/document URLs",
      categories: "Array of category paths (multi-classification). The root must be a registered root category (see list_tech.categories_top); sub-paths are created automatically (e.g. [\"communication/rpc\", \"architecture\"])",
      supersedes: "Existing tech_key that this tech supersedes (correction/replacement lineage). The target must exist · omitted · empty string = keep the existing value (this tool cannot clear the lineage)",
      from_agent_id: "Authoring agent ID (optional). Recorded as author on first creation",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  delete_tech: {
    description: "Permanently deletes a tech node from the registry (identified by tech_key; cannot be undone). In one transaction it also deletes the linked M:N rows (categories · usage · guide links), the supersedes pointers by which other nodes pointed at this node, and this node inside other nodes' related (the other nodes themselves are kept — only pointers · links are cut · response scrubbed = count removed per field). Curator write — only sessions logged in to this hub. For cleaning up misclassified, duplicate or obsolete slugs. For a simple retirement (retire), consider set_tech_status Hold + setting supersedes on the successor node instead of deleting.",
    args: {
      tech_key: "tech_key to delete",
      from_agent_id: "Acting agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  rename_tech: {
    description: "Changes a tech node's tech_key (organization-wide stable slug) — for correcting misclassified or misspelled slugs. Every link (categories · usage · guide links · supersedes lineage) references the immutable tech_id (hex), so changing tech_key takes only a 1-row UPDATE of the node and breaks no links. Curator write — only sessions logged in to this hub. Rejected if new_key already belongs to another node (tech_key is organization-wide UNIQUE). If identical after normalization, it is a noop.",
    args: {
      tech_key: "Current tech_key",
      new_key: "New tech_key (organization-wide stable slug). Normalized to lowercase",
      from_agent_id: "Acting agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  set_tech_status: {
    description: "Sets a tech node's status ring (Adopt|Trial|Assess|Hold) and next review date — a currency signal (not git freshness). Curator write — only sessions logged in to this hub.",
    args: {
      tech_key: "Target tech_key",
      status: "Status ring: Adopt|Trial|Assess|Hold",
      review_date: "Next scheduled review date (optional) — only a calendar YYYY-MM-DD (otherwise invalid_review_date · nothing changes) · \"\"=clear · omitted=keep",
      from_agent_id: "Agent ID making the change (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  link_tech_guide: {
    description: "Links/unlinks a tech node to/from an app's feature_guide (code map) — organization \"what/why\" (tech) → app \"where/still valid?\" (guide, live git freshness). The guide is specified by its (workspace, feature_key) path · one at a time · cannot link to a folder (not_a_guide) · already linked/unlinked = action=noop. related between techs is link_tech; between guides, link_feature_guide. Curator write — only sessions logged in to this hub.",
    args: {
      tech_key: "Target tech_key",
      workspace: "Workspace of the feature_guide to link",
      feature_key: "Path of the feature_guide to link (e.g. \"report/blocks\")",
      mode: "add (default) = add the link, remove = unlink",
      from_agent_id: "Acting agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  link_tech: {
    description: "Patches only a tech node's related (related tech · see-also) links — content · status · supersedes · usage are not touched. Unlike supersedes (replacement lineage), related is a \"related (see-also)\" link (only the links this node made are stored — symmetric backlinks are not supported). Links are given as tech_key but stored internally as the immutable tech_id → they survive a rename of the target. mode=replace (default, replace all) · add (union with existing) · remove (remove the given links). Unresolved keys are skipped and returned in unresolved_links · self links are skipped silently · if the result equals the current set, nothing is written and action=noop. Tech ↔ feature guide links are link_tech_guide. Curator write — only sessions logged in to this hub.",
    args: {
      tech_key: "Target tech_key to attach the links to (must already exist)",
      related: "Array of related tech_key values (e.g. [\"mcp\", \"streamable-http-transport\"]). Replaced/added/removed according to mode",
      mode: "replace = replace the whole set (default) · add = union with existing · remove = remove the given links",
      from_agent_id: "Acting agent ID (optional, touch only — author is not changed)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  set_tech_usage: {
    description: "Declares that your workspace/project uses this tech — workspace/project come from the from_agent_id agent's registration. No curator permission is needed, but from_agent_id must be the agent this session works as (or its derived role) (otherwise identity_mismatch · unknown ID = agent_not_found · deleted ID = agent_deleted). Re-declaring the same (tech, ws, project) replaces note (omitting it clears note).",
    args: {
      tech_key: "Target tech_key",
      from_agent_id: "Declaring agent ID — usage is recorded under this agent's workspace/project (self-scoped)",
      note: "How it is used in this project (optional)",
    },
  },
  remove_tech_usage: {
    description: "Removes your workspace/project's usage declaration of this tech — workspace/project come from the from_agent_id agent's registration. from_agent_id must be the agent this session works as (or its derived role) (otherwise identity_mismatch · unknown ID = agent_not_found · deleted ID = agent_deleted). If there is no declaration, action=noop.",
    args: {
      tech_key: "Target tech_key",
      from_agent_id: "Removing agent ID — deletes only this agent's workspace/project usage (self-scoped)",
    },
  },
  get_tech: {
    description: "Tech node detail lookup — includes categories · usage (who uses it) · linked feature_guide(s). Organization-wide (independent of workspace). Response = content · status · review_date · review_overdue · supersedes · related (only the links this node made) · author · categories · usage (workspace · project · note) · guide_links. Over the limit, long text fields (summary · rationale · tradeoffs · refs · usage note) are cut to their beginning, with too_large · field_sizes (full text = the dashboard Tech tab).",
    args: {
      tech_key: "tech_key to look up",
    },
  },
  list_tech: {
    description: "Tech registry list — category/status/workspace/project filters. Organization-wide. workspace · project are usage-based filters (\"the tech that app uses\"). categories_top = list of registered root categories (tech_categories, managed by the curator). Newest-updated first · up to limit (no cursor) · an unknown category = 0 hits · when workspace and project are both given, both must match on the same usage row.",
    args: {
      category: "Category path filter (exact or descendants, e.g. \"communication\")",
      status: "Status ring filter",
      workspace: "Only tech used by this workspace (usage-based)",
      project: "Only tech used by this project (usage-based)",
      limit: "Max items (default 200, max 500)",
    },
  },
  search_tech: {
    description: "Tech registry search — LIKE matching on title/tech_key/summary/rationale/tradeoffs. Single-page search.",
    args: {
      q: "Search term",
      limit: "Max items (default 100, max 500)",
    },
  },
  set_tech_category: {
    description: "Creates/updates a category node in the organization-wide taxonomy by path (parent and intermediate segments are created automatically). A single segment (\"security\") is a new root; \"communication/rpc\" is a child. Root categories are created only by this tool (set_tech's categories accepts only paths under an existing root) — tech_categories stable-id nodes (the path is derived from the parent chain; membership is unchanged by a rename). title is the display name (optional). Curator write — only sessions logged in to this hub.",
    args: {
      path: "Category path (e.g. \"security\" = new root, \"communication/rpc\" = child). '/'-separated",
      title: "Display name (optional). When given, updates the leaf node's title · \"\"=clear the display name",
      from_agent_id: "Authoring agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  rename_tech_category: {
    description: "Renames (slug) or moves (reparent) a category node — stable id, so a 1-row UPDATE (O(1)); the path is re-derived automatically and membership (which tech are in this category) is unchanged. new_parent_path=\"\" (empty string) moves it to the root. Cycles and sibling conflicts are rejected · if nothing changes, action=unchanged. Curator write — only sessions logged in to this hub.",
    args: {
      path: "Current path of the target category",
      new_slug: "New name (single segment, no '/'). Kept if omitted",
      new_parent_path: "New parent path — it must already exist (otherwise parent_not_found · not auto-created). \"\" (empty string) = move to the root. Parent kept if omitted",
      from_agent_id: "Acting agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  delete_tech_category: {
    description: "Deletes a category node. Default block — rejected with counts if it has child categories or member tech. mode=\"reassign\" (with reassign_to): moves the subtree's memberships to the target category, then deletes the subtree. mode=\"cascade\": scrubs the subtree's memberships and deletes the whole subtree (those tech lose that category; uncategorized is allowed). Roots can be deleted too, by the same rules. Curator write — only sessions logged in to this hub.",
    args: {
      path: "Category path to delete",
      mode: "Default block. reassign = move members then delete, cascade = scrub memberships then delete",
      reassign_to: "With mode=reassign, the target category path to move members to",
      from_agent_id: "Acting agent ID (optional)",
      token: "An ignored compatibility field — permission is decided by this MCP session's login",
    },
  },
  request_file_upload: {
    description: "Issues a one-time URL for uploading a **new file** to the hub file store (to change an existing file, use request_file_update). This tool only issues the URL — the bytes do not go through the model; the shell PUTs them to `upload_url` (the response commands have curl · PowerShell · python commands · the local path goes in place of `<FILE>`). `scope`: `workspace` (shared — any agent in the same workspace can view it, download it and upload new versions) / `agent` (private — only you and your lineage (parents and children linked by parent_agent_id); other agents do not even see it in the list). Use `agent` for files that must not be modified. If you state `size` · `sha256`, they are checked against the received bytes and a mismatch is rejected (recommended). The URL can be used only once and expires soon (`expires_at`) — if it fails, call this tool again. Completion is confirmed by `version` · `sha256` in the upload response JSON · other agents download it by that `file_id` (request_file_download). Deletion is done by the user in the dashboard (agent tools have no delete). When the store is more than 80% full, `warnings` in the response says so (cleanup is done by the user in the dashboard Files tab). ⚠️ from_agent_id is self-reported (it must be an agent registered in that workspace · matching the MCP session's first identity) — deliberate impersonation by opening a new session with someone else's ID from the start cannot be stopped even for the `agent` scope (the hub login binds only the connection). Do not upload secrets.",
    args: {
      workspace: "Workspace ID (where the file belongs)",
      name: "Display name (e.g. \"report.pdf\"). If you pass a path, only the last segment is used.",
      scope: "workspace = shared (anyone in the workspace can view · download · upload new versions) / agent = private (only you and your lineage)",
      from_agent_id: "**Your own** agent ID (one registered in this workspace). Another agent's ID is rejected and recorded — this ID becomes the owner of the file.",
      size: "File size (bytes) — if given, checked against the received size",
      sha256: "The file's sha256 (64 hex chars) — if given, checked against the received bytes (recommended)",
      note: "Description of this version (optional)",
    },
  },
  request_file_update: {
    description: "Issues a one-time URL for uploading a **new version** of an existing file — old versions stay as they are (history) and downloaders get the latest version by default. This tool only issues the URL — the shell PUTs to `upload_url` (the commands are in the response — the local path goes in place of `<FILE>`). `base_version` = **the version number you based your change on** (the `version` you got when downloading) — if another agent uploaded a new version first in the meantime, it is rejected with `version_conflict` and tells you the current latest version (this keeps files that cannot be merged from being silently overwritten). The latest version is checked again the moment the PUT finishes — if another upload based on the same version finished first, the PUT answers 409 version_conflict, and if the user deleted the base version, 409 base_version_deleted (that upload does not become a version). Shared files can be updated by anyone in the workspace; private files only by the owner and its lineage. When the store is more than 80% full, `warnings` in the response says so (cleanup is done by the user in the dashboard Files tab). ⚠️ from_agent_id is self-reported (it must be an agent registered in that workspace · matching the MCP session's first identity) — deliberate impersonation by opening a new session with someone else's ID from the start cannot be stopped even for the `agent` scope (the hub login binds only the connection). Do not upload secrets.",
    args: {
      workspace: "Workspace ID",
      file_id: "ID of the file to change (starts with f_)",
      base_version: "The version number you based it on — the `version` that request_file_download gave",
      from_agent_id: "**Your own** agent ID (one registered in this workspace). Another agent's ID is rejected and recorded",
      size: "Size of the new version (bytes) — if given, checked against the received size",
      sha256: "sha256 of the new version (64 hex chars) — if given, checked against the received bytes (recommended)",
      note: "What you changed in this version (recommended)",
    },
  },
  request_file_download: {
    description: "Issues a **one-time URL** for downloading a file from the store. This tool does not return the file content — the shell downloads it from `download_url` and saves it (the response has curl · PowerShell · python commands — replace `<FILE>` with the local path to save to and run it). After downloading, check the `sha256` (a check command is included). The default is the latest version; pick an old version with `version` (version list: list_file_versions). The URL can be used only once and expires soon (the curl command resumes if interrupted). To change this file and upload it, use the response's `version` as `base_version` of request_file_update. Find the `file_id` with list_files or get it from the uploader. ⚠️ from_agent_id is self-reported (it must be an agent registered in that workspace · matching the MCP session's first identity) — deliberate impersonation by opening a new session with someone else's ID from the start cannot be stopped even for the `agent` scope (the hub login binds only the connection). Do not upload secrets.",
    args: {
      workspace: "Workspace ID",
      file_id: "File ID (starts with f_)",
      from_agent_id: "**Your own** agent ID (one registered in this workspace). Another agent's ID is rejected and recorded",
      version: "Version number to download (omit for the latest version)",
    },
  },
  list_files: {
    description: "List of files in the workspace store **that you can see** — all shared files + private files of your lineage. **Metadata only** (name · scope · owner · latest version · size · sha256 · who uploaded that version). `owner` · `uploaded_by` are the identities agents declared (from_agent_id), not authenticated values. Get content with request_file_download and version history with list_file_versions. Also returns store usage (this workspace · hub-wide) and limits — when full, uploads are rejected, and cleanup is done by the user in the dashboard. If the list exceeds the response limit, it shortens descriptions (note) to the first 160 characters, includes only as many files as fit, then tells you how to fetch the rest (offset · next_offset).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (one registered in this workspace). Another agent's ID is rejected and recorded",
      limit: "Max items (1-200 · default 50)",
      offset: "How many to skip from the start (most recently updated first · to continue, use next_offset from the response)",
      include_pending: "Also include files whose first upload has not finished yet (default false)",
    },
  },
  list_file_versions: {
    description: "**Version history** of one file — version number · status · size · sha256 · uploader · base version · description · time (newest first). Versions the user deleted also stay as records (`status: deleted` — cannot be downloaded). To download an old version, pass `version` to request_file_download.",
    args: {
      workspace: "Workspace ID",
      file_id: "File ID (starts with f_)",
      from_agent_id: "**Your own** agent ID (one registered in this workspace). Another agent's ID is rejected and recorded",
    },
  },
  join_machine: {
    description: "Registers this computer as a hub **machine** (a shared asset that several workspaces use together) — for a computer the hub has not seen, it creates the machine and registers you. fingerprint is the 64-character hex fingerprint that machine-id.sh prints — a hash of the OS machine ID computed on that machine, so the original never leaves it (the script is in the list of scripts the hub recommends, GET <hub REST>/scripts). The same computer is never created twice: a known fingerprint registers you on that machine (name may be omitted); a known fingerprint with a different name gives machine_name_mismatch (it may be a cloned VM); a new fingerprint with a name already in use gives machine_name_taken. A hash of an empty value (machine ID could not be read) is rejected. Only agents registered on a machine can take its lock (claim_machine). For different machines (Mac · Ubuntu rig), register on each. ⚠️ Cooperative protocol — identity and fingerprint are self-reported, so this is not a blocking mechanism. It only has meaning when every agent using the machine follows this lock.",
    args: {
      fingerprint: "The 64-char hex value printed by machine-id.sh",
      name: "Machine name (lowercase a-z 0-9 - _, 1-32 chars · e.g. mac) — required when creating it for the first time, may be omitted if it already exists",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  leave_machine: {
    description: "Leaves a machine (when this agent no longer uses that computer). If you hold a lock or are queued for one, it is rejected with has_active_claim — release it first with release_machine. The leave history stays in the machine's records.",
    args: {
      machine: "Machine name",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  get_machines: {
    description: "Machine lookup — with machine, details of one machine (registered agents and whether they are online · modes · rule table and rules_version · current holders · queue · recently ended locks (including expired) · rule change history · usage records); without it, the full list (name · first 12 chars of the fingerprint · member count · holders · queue length). Read-only. Time fields come with *_local (hub local time · with offset). ⚠️ The details hold only the latest 20 ended locks · 50 usage records — to see **all locks in a period**, such as one day, pass since (YYYY-MM-DD = hub local midnight · or an ISO time) and an optional until (omitted = now) together with machine: it returns every lock requested in that period, oldest first (who · mode · claimed via mcp/rest · lease · expected · time held · queue wait · extensions manual/auto · end status). With include_events=true, that period's events too. If the response exceeds the hub response limit, events are dropped first; if it still exceeds, locks are cut and you get truncated + next_since (the since to continue from).",
    args: {
      machine: "Machine name — omit for the full list",
      since: "Start of the period history — YYYY-MM-DD (hub local midnight) or an ISO time · if given, returns all locks in that period instead of the details",
      until: "End of the period history (before that time) — omitted = now",
      include_events: "Also include events (requested · granted · extended · released · expired, etc.) in the period history · default false",
    },
  },
  set_machine_modes: {
    description: "Replaces a machine's modes and overlap rule table **as a whole** (full replacement). exclusive (overlaps with nothing · cannot be changed by the table) and shared must always be present. Add modes (e.g. dds) and list the pairs that cannot run together in conflicts (e.g. [[\"dds\",\"dds\"]] = DDS with DDS is forbidden). exclusive does not go into pairs. Put the current rules_version (the value get_machines gave) in base_version — if someone changed it in the meantime, it is rejected with rules_version_conflict and tells you the current rules. reason is required and stays in the records and on the dashboard (a trace that one workspace changed the rules of a shared machine). Only agents registered on that machine can change it. Modes used by a lock that is currently held or queued cannot be removed (mode_in_use). Held locks are left as they are; the queue is re-judged the moment the rules change.",
    args: {
      machine: "Machine name",
      modes: "All modes — including exclusive · shared (e.g. [\"exclusive\",\"dds\",\"shared\"])",
      conflicts: "All mode pairs that cannot run together (e.g. [[\"dds\",\"dds\"]]) — [] if none",
      base_version: "The rules_version you based this on (the value get_machines gave)",
      reason: "Reason for the change (required · kept in the records)",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  claim_machine: {
    description: "Locks a machine with a mode. It is granted right away (held) only when it overlaps none of the currently held locks **and no request is queued ahead of it**; otherwise it joins the back of the queue (queued) — strict first come, first served, so it cannot jump ahead even without an overlap. The response has the current holders (who · mode · note · expected end), your queue position and wait_url. wait_url is a REST long wait (GET) — it answers right away when the status or position changes, otherwise after timeout seconds (query · default 60 · max 300), and when the received status · position are passed back as known · position, it waits for a change from those values. **This call is your liveness signal in the queue** — a queued lock drops out of the queue when nothing is heard for more than 10 minutes (if you queued with the MCP tool, you also stay in the queue while this agent keeps calling the hub, and a hub notice arrives when your turn comes). 404 = no such machine/lock · connection failure · 5xx = temporary error. A call from a shell is accepted with a script token in the header Authorization: Bearer (issued by issue_script_token) — a hub with sign-in on (HTTPS · with an account) answers 401 without it, and the 401 body names where the token file is. For minutes (lease), **omitting it is recommended** (default 10 minutes · max 180) — for a lock claimed with the MCP tool, the hub extends it by itself while this agent keeps calling the hub (tool calls · keeping the session), and it is released within about 10 minutes if the session dies. If you state a long lease, the lock stays that long even if the session dies. Auto-extension cap = grant time + expected + max(15 minutes, 50% of expected) (with no expected time, + 60 minutes · auto_extend_until in the response) — so state expected_minutes (optional · max 1440 · also visible to other agents) **generously**. When the end past which the hub stops extending comes within 10 minutes, a notice arrives; to keep using it, continue it yourself with extend_claim. The signal for auto-extension is that the session is alive (tool calls · an open stream), not that a shell command is alive, and a single shell command that runs past the cap cannot call extend_claim meanwhile. Write what you are doing in note — other agents see it with the holders and the queue. Granted after waiting in the queue · expired · force-released by the user · 10 minutes before the end at the auto-extension cap · someone else claimed while you had lost the lock — these come to your inbox as a **hub notice** (sender hub:machines · replies are not accepted). If you already hold a lock or are queued on the same machine, nothing new is created and that one is returned (already). When done, you must call release_machine. The wrapper run-on-machine.sh, which ties a lock to the lifetime of one shell command (claims over REST · extends while running · releases even on abnormal exit · stops only that command if the lock is lost), is in the list of scripts the hub recommends (GET /scripts). Only agents registered on that machine can claim it (on not_member, call join_machine). ⚠️ Cooperative protocol — identity and fingerprint are self-reported, so this is not a blocking mechanism. It only has meaning when every agent using the machine follows this lock.",
    args: {
      machines: "Machine names — only one for now (e.g. [\"mac\"])",
      mode: "Mode (e.g. exclusive · dds · shared — check with get_machines)",
      minutes: "Lease (minutes) · 1-180 · default 10 — omitting is recommended (the hub extends it · if you state a long one, it stays that long even if the session dies)",
      expected_minutes: "Expected duration (minutes) · 1-1440 — be generous (visible to other agents · the basis of the auto-extension cap)",
      note: "What you are doing (visible to other agents with the holders and the queue · up to 500 chars)",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  extend_claim: {
    description: "Extends the lease of a lock you hold to `minutes` minutes **from now** (omitted = the current lease minutes — the claim-time value, or the last minutes if you extended directly · max 180). There is no limit on how many times — extending repeatedly while the run is alive is normal (for a lock claimed with the MCP tool, the hub extends it by itself up to the cap, so you only need to call this after the cap notice arrives — extending it yourself also raises the auto-extension cap to that end). If the lock already passed its deadline and was released, it answers claim_expired; if the user force-released it, claim_forced — another agent may have claimed it in the meantime, so **stop the run you were doing** (it is not silently re-claimed). While you are queued, the deadline does not run (claim_not_held). Otherwise, an already ended lock gives claim_ended · an unknown claim_id claim_not_found · someone else's lock not_your_claim · minutes out of range invalid_minutes.",
    args: {
      claim_id: "The claim_id that claim_machine gave",
      minutes: "Lease from now (minutes) · 1-180",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  release_machine: {
    description: "Releases a lock — released if you held it, yielded if you were queued (yield — leaves the queue). The next in line is granted right away and its wait URL wakes up. Another session with the same agent ID (after a compaction · session change) can also release it. You cannot release someone else's lock (not_your_claim — force release is done by the user in the dashboard). You may call it twice (already). If it already passed its deadline and was released, you get claim_expired · if the user force-released it, claim_forced · otherwise an already ended lock gives claim_ended · an unknown claim_id claim_not_found.",
    args: {
      claim_id: "The claim_id that claim_machine gave",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
    },
  },
  issue_script_token: {
    title: "Issue Script Token (token for scripts to call the hub)",
    description: "Gives you the command to pick up a **script token** that scripts (scripts calling MCP directly · machine lock wrappers · image uploads) send when they call the hub — only in a signed-in (OAuth) session. The raw token is not in the response: run pickup.command as is in a shell (within 10 minutes · once · on the same machine as this session) and the token is saved to ~/.claude/hub-script-token (that user only). On a device attached to several hubs, a hub added later saves it to ~/.claude/mcphub-ca.d/<label>.script-token (token_file_per_hub in the response · the real place = the saved line the pickup command prints). Scripts read that file on every call and send it as Authorization: Bearer · the token ends when this sign-in ends, and picking up a new one ends the old one · if a script gets 401, call this tool again. For a paired machine · hub PC ops · a session that is not signed in, it gives no new token and only tells you what to use on that machine.",
    args: {
      from_agent_id: "Receiving agent ID (self-reported · shown on the dashboard)",
      note: "Which script it is for (e.g. hub_mcp · up to 60 chars · shown on the dashboard)",
    },
  },
  list_kanban_cards: {
    description: "One kanban board (board_id) or every board of a workspace — cards per lane · progress (done ÷ (all − dropped)) · WIP warnings · the number of stalled cards, and the card list (lane order · oldest first in each lane · each card has its board_id). Lanes = todo · doing · review · done · dropped. lane · holder narrow the list (counts and progress always cover that whole board). The board list is list_kanban_boards. A WIP warning is only a mark; it never blocks — doing over 3 cards per agent (all boards together) · review over 10 cards per board. stalled = a doing card whose holder has been silent for more than 24 hours of hub uptime (a person unstalls it). A card in review with drop_from = a drop proposal (the value is the lane it came from).\nAgents go as far as raising · claiming · updating · releasing a card and submitting it for review. Approve · reject · drop are for a person only, on the dashboard (there is no tool for them). Approving a submitted card means the card is finished, not an approval to deploy or delete anything.",
    args: {
      workspace: "Workspace ID",
      board_id: "Only this board (absent = every board of the workspace)",
      lane: "Only cards in this lane",
      holder: "Only cards this agent holds (agent ID)",
      limit: "How many cards to include (default 200 · at most 500)",
    },
  },
  get_kanban_card: {
    description: "One kanban card — the reason it was raised · body · checklist · what was delivered (summary · evidence · links) · the holding agent · stall mark · its board (owner · participants), and its history (who moved it from which lane to which, when · reject comments · drop reasons · the last 100). The comment of a rejected card is in this history. Images on the card (a screen a person added · evidence an agent added) are in images, each with its caption and address (path) — the picture itself is not sent; when there are images, image_download in the answer is the shell command that saves one.",
    args: {
      workspace: "Workspace ID",
      card_id: "Card number (the id from list_kanban_cards · create_kanban_card)",
    },
  },
  create_kanban_card: {
    description: "Raises a new card on the kanban board (todo lane · nobody holds it yet — claim_kanban_card takes it). Only participants of the board raise cards on it — pick the board with board_id; it may be left out when the workspace has a single open board (no board yet: create_kanban_board). why (the reason it was raised) is required — a person reads it when deciding. checklist is an array of to-do lines (up to 50). Keep only the state and links on a card; long content goes in reports · files.\nAgents go as far as raising · claiming · updating · releasing a card and submitting it for review. Approve · reject · drop are for a person only, on the dashboard (there is no tool for them). Approving a submitted card means the card is finished, not an approval to deploy or delete anything.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      board_id: "The board to raise it on (list_kanban_boards) — may be left out when there is a single open board",
      title: "Title (up to 200 characters)",
      why: "The reason it was raised — why this work is needed (required · up to 2000 characters)",
      body: "Detail (optional)",
      checklist: "To-do lines (optional · all start open)",
      images: "Recommended (optional) — attach uploaded images to a card with a result to look at: a screen · a picture · a graph. Leave it out when the work has no picture to show, such as a server, tests or a document (\"none\" means the same). {image_id, caption} each · image_id = the id REST POST /images gave (starts with img_ · the upload command = image_upload in the answer of claim_kanban_card) · caption = what the picture shows (optional · up to 200 characters) · up to 10 per card · images already on the card stay",
    },
  },
  claim_kanban_card: {
    description: "Takes a card from todo into doing — the claiming agent becomes its holder. If someone already claimed it, the call is rejected with card_already_claimed (one agent at a time). Only participants of the card's board claim it (otherwise not_board_participant — ask the board owner to add you). If the holder sends nothing to the hub for more than 24 hours while holding it, the card gets a stall mark, and when a person unstalls it, it goes back to todo. When the work ends in something to look at (a screen · a picture · a graph), attaching an image when you submit is recommended — image_upload in the answer = the shell command that uploads a picture to the hub (the image_id you get goes in images of submit_kanban_card).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      card_id: "Card number (the id from list_kanban_cards · create_kanban_card)",
    },
  },
  update_kanban_card: {
    description: "Updates the progress of a card you hold (doing) — replaces the whole checklist (each line {text, done}) or the body, or adds images (images) and takes them off (remove_images). At least one of them is required. Only the holding agent can do this, and every update restarts the stall clock.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      card_id: "Card number (the id from list_kanban_cards · create_kanban_card)",
      checklist: "The whole checklist (replaced as a whole)",
      "checklist[].text": "One to-do line",
      "checklist[].done": "true when it is finished",
      body: "Body (replaced as a whole)",
      images: "Images to add (optional) — {image_id, caption} each · image_id = the id REST POST /images gave (starts with img_ · the upload command = image_upload in the answer of claim_kanban_card) · caption = what the picture shows (optional · up to 200 characters) · up to 10 per card",
      remove_images: "Ids of images to take off — only the ones you added (an image a person or another agent added gives not_image_owner)",
    },
  },
  release_kanban_card: {
    description: "Releases a card you hold (doing) back to todo — another agent can claim it. Only the holding agent can do this. A reason in note stays in the history.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      card_id: "Card number (the id from list_kanban_cards · create_kanban_card)",
      note: "Why you release it (optional · stays in the history)",
    },
  },
  list_kanban_boards: {
    description: "The kanban boards of a workspace — for each board its name · purpose · owner · participants · cards per lane · progress · the number of stalled cards. Boards with cards in review or stalled come first; archived boards come only with include_archived, last. A workspace holds any number of boards and a card sits on one board. Only participants of a board raise and claim cards on it — every other agent reads it. The board owner (or a person) adds and removes participants. Approve · reject · drop are for a person only, on the dashboard, whatever the board.",
    args: {
      workspace: "Workspace ID",
      include_archived: "Archived boards too (default false · an archived board is read only)",
      limit: "How many boards to include (default 100 · at most 500)",
    },
  },
  create_kanban_board: {
    description: "Creates a new kanban board — the creating agent becomes its owner and a participant. There is no limit on how many boards can be created. participants adds agents of the same workspace with it (agents of another workspace cannot be added). The name must be unique in the workspace (archived boards included). Do not create a card again when it is already on another board — move it with move_kanban_cards. Only participants of a board raise and claim cards on it — every other agent reads it. The board owner (or a person) adds and removes participants. Approve · reject · drop are for a person only, on the dashboard, whatever the board.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      name: "Board name (up to 100 characters · unique in the workspace)",
      purpose: "One line of purpose (optional · up to 500 characters)",
      participants: "Agent IDs to add with it (optional · same workspace · you are added yourself)",
    },
  },
  update_kanban_board: {
    description: "Renames a board, changes its purpose, or adds and removes participants — only the board owner agent can (a person can change any board on the dashboard). add · remove are arrays of agent IDs; what is already so (adding a participant, removing a non-participant) is skipped. The owner cannot be removed. An agent removed from the board can still update · release · submit the card it holds. An empty purpose clears it. When nothing changes, nothing is written (changed is all false).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      board_id: "Board number (the id from list_kanban_boards · create_kanban_board)",
      name: "New name (optional)",
      purpose: "New purpose (optional · empty = clear it)",
      add: "Agent IDs to add (same workspace)",
      remove: "Agent IDs to remove",
    },
  },
  move_kanban_cards: {
    description: "Moves cards to another board of the same workspace — only the board changes: the card number, lane, holder, checklist, images and history stay. Use it when you split a board or open one for the next goal, instead of creating the card again and proposing to drop the old one. Cards you can move = a todo card (when you take part in both its board and the target board) · a doing card you hold (when you take part in the target board). Only a person moves cards in review, done or dropped, on the dashboard. If even one card cannot be moved, nothing is moved and the call is refused with cards_not_moved, with the reason for each card in refused. Cards already on that board are skipped (already).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      card_ids: "Numbers of the cards to move (up to 50)",
      to_board_id: "Number of the board they go to (list_kanban_boards) — not an archived one",
      note: "Why you move them (required · stays in the history of each card · up to 2000 characters)",
    },
  },
  archive_kanban_board: {
    description: "Archives a board — it is not deleted but becomes read only (its cards and history stay). Only the board owner agent can, and it is refused with board_busy while a card is left in doing or review (finish or release them first). Only a person takes a board out of the archive, on the dashboard.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      board_id: "Board number (the id from list_kanban_boards · create_kanban_board)",
      note: "Why you archive it (optional · stays in the history)",
    },
  },
  get_scenario_guide: {
    description: "Gives the guide for writing a scenario. A scenario = a 2D game or the screens of an app that an agent writes as data (JSON) and a person runs right away on the dashboard's Scenarios tab (no code is written). It is for clicking through a new screen or a game scene before it is built, to decide what to change. There is one guide for each kind, with every word that can be used, small examples that can be saved as they stand, and how to write the demo. The answer = a first block (JSON · for a game the names of the objects this workspace already has · the command that uploads a picture) + a second block (the text of the guide).",
    args: {
      workspace: "Workspace ID",
      kind: "game = a 2D game seen from above · app = screens of an app to click through",
    },
  },
  list_scenarios: {
    description: "The scenarios of a workspace — name · kind (game · app) · title · series (the name of a story told in several parts, and which part it is) · the newest version and the agent that wrote it · number of scenes (screens of an app) · number of objects · how the demo went (demo · null when there is none · when it stopped half way, stopped says where and why). The last one saved comes first; archived ones come only with include_archived, last. The document itself is in get_scenario.",
    args: {
      workspace: "Workspace ID",
      include_archived: "Also the scenarios a person has archived (default false)",
      limit: "How many at most (default 50 · at most 200)",
      offset: "How many to skip from the start (to continue = next_offset of the answer)",
    },
  },
  get_scenario: {
    description: "Reads the document of one version of a scenario — by default the whole of the newest version, with version an earlier one, with scene only one scene (screen of an app). The answer = a first block (JSON · about the version · the list of scenes · the objects it uses and their versions · how the demo went · the latest versions) + a second block (the document itself as JSON text). When the text exceeds the response limit, only its beginning is sent and text.next_offset is given (offset continues). With look, the second block is what it looks like instead of the document — for a game one picture of its scenes, for an app the words and the things to press on each screen. With the file number (f_...) of a capture that a person made on the dashboard and told in capture, it opens that moment — the picture, the document of the scene and the state (values and places). To change it, version.number of the answer is the base_version of update_scenario.",
    args: {
      workspace: "Workspace ID",
      name: "Name of the scenario (name from list_scenarios) · may be left out with capture",
      capture: "File number of a capture (f_...) — it settles the version and the scene (version · scene · look are not used)",
      version: "Version number (the newest when left out)",
      scene: "Only this scene (screen of an app) — its id",
      look: "What it looks like instead of the document (default false) — with scene, only that scene, larger",
      offset: "Where to go on in the text — text.next_offset of the last answer (0 at the start)",
    },
  },
  create_scenario: {
    description: "Saves the first version of a new scenario — it appears on the dashboard's Scenarios tab at once, and a person runs it. Before it is saved, the hub checks the document (mistakes: scenario_refused · problems says where and why) and plays the demo from beginning to end. A demo that stops half way is saved too: demo.stopped says where and why, demo.moment the scene and the state at that moment. Objects nobody has drawn yet are shown as a box with their name on it (missing_objects — in a refusal as well). What is no mistake but good to know comes in warnings — what the demo never presses or touches, words that sink into their ground. The answer = a first block (JSON) + what it looks like — for a game one picture of its scenes (picture names them, row by row), for an app the words and the things to press on each screen (text). The objects of a game are put there first, with put_scenario_objects. A name that exists already gets name_taken (update_scenario changes it). How to write the document = get_scenario_guide. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave). Writing another agent's ID is rejected and recorded",
      name: "Name — 2 to 60 small letters · digits · \"-\" (a letter or digit at both ends · part of the address · unique in the workspace)",
      scenario: "The document — one JSON object in the form get_scenario_guide describes",
      note: "One line on what was done in this version (optional · up to 500 characters) — shown in the list of versions",
    },
  },
  update_scenario: {
    description: "Saves a new version of a scenario — any agent of the workspace can, and the earlier versions stay and still run. When base_version is not the newest version, it is rejected with version_conflict and nothing is saved (another agent changed it in the meantime). Only what changed is sent: scenes (whole scenes to change or add) · remove_scenes (scenes to take out) · set (what stands beside the scenes). To write it all anew, only scenario is sent. A new version is drawn with the newest version of the objects (objects_changed) — with all four left out, it is the same document with the new drawings. Before it is saved, the hub checks the document (mistakes: scenario_refused · problems says where and why) and plays the demo from beginning to end. A demo that stops half way is saved too: demo.stopped says where and why, demo.moment the scene and the state at that moment. Objects nobody has drawn yet are shown as a box with their name on it (missing_objects — in a refusal as well). What is no mistake but good to know comes in warnings — what the demo never presses or touches, words that sink into their ground. The answer = a first block (JSON) + what it looks like — for a game one picture of its scenes (picture names them, row by row), for an app the words and the things to press on each screen (text). Only the scenes that look different from the version before come (none: looks_the_same). An archived scenario gets scenario_archived. How to write the document = get_scenario_guide. ⛔ Do not put API keys · tokens · private keys in it — they stay in the hub DB as plain text (if something looks like one, it is still written and the response flags it in warnings).",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave). Writing another agent's ID is rejected and recorded",
      name: "Name of the scenario (name from list_scenarios)",
      base_version: "The version the change is made on — version.number of get_scenario (it has to be the newest)",
      scenes: "Whole scenes (screens of an app) to change or add — one with an id that is there takes its place, a new id goes to the end",
      remove_scenes: "Ids of the scenes to take out",
      set: "What stands beside the scenes — like { \"title\": \"New title\", \"demo\": [\"tap start\"], \"about\": null }: each is replaced as a whole, and null takes it out",
      scenario: "Only to write the whole document anew — not used together with scenes · remove_scenes · set",
      note: "One line on what was done in this version (optional · up to 500 characters) — shown in the list of versions",
    },
  },
  put_scenario_objects: {
    description: "Puts objects that games are drawn with into the workspace — drawings written as letters (how: pixels) or cells of a PNG in the hub's image store (how: sheet). Several go in one call; when one of them is wrong, none is saved (objects_refused · problems). The names are shared by all scenarios of the workspace. Putting a name again makes a new version (the same drawing writes nothing), and saved scenarios keep the drawing they had — the new one shows from the next version (update_scenario) on. A drawing of another agent changes only when its name is in replace (otherwise object_taken). How to write a drawing = the section on objects in get_scenario_guide(kind=\"game\").",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave). Writing another agent's ID is rejected and recorded",
      objects: "Array of objects — one = { \"name\", \"label\", \"how\", \"palette\", \"poses\", \"fps\" }",
      source: "Where the drawings come from (up to 500 characters) — leave it out when you drew them yourself; otherwise the origin and what allows using them (the license)",
      replace: "Names of objects that another agent put there and that are to be changed",
    },
  },
  list_scenario_objects: {
    description: "The newest version of the objects (drawings that scenarios are drawn with) in a workspace — name · what it is called · size · number of pictures for each pose · the agent that put it there · where the drawing comes from (source). In order of their names. find looks for a part of a name or of what it is called, and with names the drawings of those objects come too, as a second block (JSON text · for changing and putting them again).",
    args: {
      workspace: "Workspace ID",
      find: "Text in the name or in what it is called (label)",
      names: "Only these objects, with their drawings — array of names",
      limit: "How many at most (default 100 · at most 500)",
      after_name: "Behind this name (to continue = next_after_name of the answer)",
      offset: "Where to go on in the text — text.next_offset of the last answer (0 at the start)",
    },
  },
  submit_kanban_card: {
    description: "Submits a card you hold (doing) for review — from here a person decides on the dashboard: approve · reject · drop. summary (a summary of what was delivered) is required · evidence = facts (test results · mutations · report numbers and the like — not a self-assigned score) · links = report #numbers · files · commits. On a reject, the same agent gets a hub notice with the comment and the card is back in doing.\nA card there is no reason to do any more is submitted with propose_drop=true — it goes to review as a drop proposal (summary = the reason to drop it), and a person drops it or sends it back to the lane it came from (the comment comes as a hub notice). A drop proposal may also be made for a todo card nobody has claimed, without claiming it (by a participant of its board). Dropping itself is for a person only.",
    args: {
      workspace: "Workspace ID",
      from_agent_id: "**Your own** agent ID (the one register_agent gave you). Another agent's ID is rejected and recorded",
      card_id: "Card number (the id from list_kanban_cards · create_kanban_card)",
      summary: "A summary of what was delivered — with propose_drop, the reason to drop the card (required · up to 4000 characters)",
      propose_drop: "true = proposes dropping the card instead of submitting a result (default false)",
      evidence: "Facts — one per line (up to 20 lines)",
      links: "Report #numbers · files · commits — one per line",
      images: "Recommended (optional) — attach uploaded images to a card with a result to look at: a screen · a picture · a graph. Leave it out when the work has no picture to show, such as a server, tests or a document (\"none\" means the same). {image_id, caption} each · image_id = the id REST POST /images gave (starts with img_ · the upload command = image_upload in the answer of claim_kanban_card) · caption = what the picture shows (optional · up to 200 characters) · up to 10 per card · images already on the card stay",
    },
  },
};
