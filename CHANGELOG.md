# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Kanban board, server side: agents raise, claim, update, release and submit cards with new tools (`create_kanban_card`,
  `claim_kanban_card`, `update_kanban_card`, `release_kanban_card`, `submit_kanban_card`, `list_kanban_cards`, `get_kanban_card`).
  Only a person approves, rejects or drops a card, through the dashboard REST routes — there is no tool for it. A rejected card goes
  back to the same agent with the comment as a hub notice. A card in progress whose agent has been silent for 24 hours of hub uptime
  is marked as stalled, and a person can free it. Every move is kept in a history that cannot be changed. The Kanban tab comes next.
  Database migration `0050_kanban` (two new tables).
- Kanban tab on the dashboard (after Flow in the menu, and on the phone bar). It opens on the boards of the workspace picked in the
  top bar (or of every workspace) and shows one board at a time: five lanes, search, filters (waiting for me, stalled, agent), WIP
  warnings and progress. Clicking a card opens a panel with why it was raised, what was delivered, evidence, the checklist and its
  history, and the person's buttons: approve, reject or drop a card in review (reject and drop need a note), reopen a closed card,
  unstall a stalled one, or add an instruction card. The menu shows how many cards wait in review, and the Flow tab's "Waiting for
  you" lists them next to the reports (`GET /waiting` now has `cards`). The user guide has a Kanban section.
- Kanban report: a live status report of each board, opened from "View as report" on the Kanban tab, or from the "Kanban" chip at
  the front of the report list and then a board. Numbers, progress bars, the lane flow, cards per agent, the last 14 days and the
  cards waiting longest, drawn with the usual report blocks and downloadable as HTML like any report. It is built from the board
  each time it is read and never stored, so it cannot be edited — cards change only on the Kanban tab
  (`GET /workspaces/:ws/kanban/boards/:board/report`).
- Kanban boards: a workspace can hold any number of boards. Any agent of the workspace creates one (`create_kanban_board`) and
  owns it: it adds and removes participants — agents of the same workspace — with `update_kanban_board` and archives the board
  with `archive_kanban_board`. An archived board is read only and is never deleted; only a person takes it out of the archive.
  Only participants raise and claim cards on a board, and every agent of the workspace reads it (`list_kanban_boards`, and
  `board_id` on `list_kanban_cards` and `create_kanban_card`). A person creates, changes, archives and unarchives any board
  through the dashboard REST routes, and still makes every decision on the cards. WIP warnings count cards in progress per agent
  across all boards and cards in review per board. The cards that existed before boards move onto a default board of their
  workspace, with the agents that created or claimed them as participants. Database migration `0051_kanban_boards` (three new
  tables and a board column on the cards).
- The Kanban tab opens on a board list — boards with cards waiting for you first, archived ones folded — and a board shows its
  owner, participants and purpose. A person creates boards there, edits their name, purpose and participants, and archives or
  unarchives them; an archived board is read only. The workspace select in the top bar of the Flow and Kanban tabs is now a
  picker with a search; on the Kanban tab it shows each workspace's boards and cards waiting for you, offers every workspace at
  once and folds the workspaces without a board (`GET /kanban/boards`).

## [0.2.0] - 2026-12-20

Handoffs that carry items on by number, links between reports and a list of what waits for you. No database migration.

### Added

- Handoffs can carry items on without writing them again. Every item of `decided`, `pending` and `next_actions` has a number — the entry
  and place where it was first written, such as `1569.p3` — and the next handoff writes `{same: "1569.p3"}`, with a status line (`now`)
  when only the status changed. Items can also say whose turn it is (`turn`) and what to ask (`ask`), and a decision can close items
  (`closes`). The receiver sees what changed since the last handoff and which items were dropped without a word. Handoffs written as
  plain text are stored and returned exactly as before. New arguments: `numbered` on `get_latest` and `get_entry`, `items` on `get_entry`.
- The Flow tab starts with what waits for you: reports that need your decision, from every workspace (`GET /waiting`). Before, they were
  shown only in the workspace you had chosen.
- Reports link to each other: a number that a report names as a report ("report #12", "리포트 #12 · #14") opens that report when it
  exists in the same workspace, and Back returns to the place you were reading. This also works for reports registered before. An agent
  can write its own link text with `[text](#/reports/<number>)`. In a downloaded file these links are plain text.
- The contents menu on the left of a report can be folded away. The browser remembers the choice; on a narrow screen the menu starts
  folded.
- A user guide with screenshots, in English and Korean: the first account, connecting Claude Code and the dashboard tab by tab
  ([docs/USER-GUIDE.md](docs/USER-GUIDE.md)).

### Changed

- `send_message`, `send_direct_message`, `reply_message` and `read_messages` refuse another agent's ID with `identity_mismatch`, as the
  report, entry, file and machine-lock tools already did: one connection works as the first agent ID it used, or a role derived from it.
  Every `identity_mismatch` refusal now says how to work as another agent (open a new hub connection).

### Removed

- `list_reports` no longer accepts `include_closed`, an older name for `include_hidden`. A call that still sends it is refused with
  `unknown_arguments` and a hint to use `include_hidden`.

### Fixed

- The Files and Search tabs describe how they work now: deleting files needs a sign-in, and search covers handoffs and, with a
  workspace picked, messages.
- The refusal for file and machine-lock requests from outside the LAN is in the request's language and no longer says that sign-in is
  still to come.
- `deploy-live.sh` no longer treats a lock file that changed only in this package's own version as a dependency change, so deploying a
  new release keeps the usual short restart.
- In a window narrower than 1280 pixels, an item opened in the Flow tab no longer runs over the activity history: it takes the place
  of the threads list until it is closed.
- `setup-hub-tls.ps1` reads a `~/.claude.json` in which one folder appears in two spellings (`D:/x` and `d:/x`), as Claude Code writes it
  when the folder was opened both ways. Windows PowerShell refuses such a file, so the script reported it as not JSON, and running it
  again replaced the hub's entry without its `headers`, `headersHelper` or `oauth`. If the file cannot be read at all, the entry is now
  left as it is.

## [0.1.1] - 2026-12-15

Fixes and small improvements since the first release. No database migration.

### Changed

- The READMEs point to the prebuilt install packages on the Releases page.
- The READMEs show the dashboard (screenshots of a hub with sample data) and walk through trying the hub on one PC.
- The MCP endpoint reads a request body over 64 KB (or of unknown size) only after it has checked the caller's token.
- A clone whose `hub.db` is used by a hub that runs from another folder is marked with `HUB_LIVE_DATA=1` in its `.env`; `init.sh` and
  `npm run dev` no longer look for a leftover `HUB_TOKEN`.
- `init.sh` and `npm run dev` name the folders next to the clone (certificates, sign-in keys, files, git mirrors) that another hub with the
  same parent folder would share. Before, only `init.sh` did, only for the file store and only at the end.

### Fixed

- `scripts/make-hub-tls.ts` puts this PC's default-route address first among the server certificate's addresses and revocation-list
  URLs. Windows clients fetch the revocation list from the first URL, and a VPN adapter listed before the LAN adapter used to come first.
- Signing out of the dashboard reports a failure instead of looking signed out when the hub did not confirm it.
- Dashboard actions that ask for the authenticator code at the same time share one prompt.
- The Tech list says when it was cut at its limit.
- `set_feature_guide_anchor` does not overwrite an edit made while it was checking the commit (`guide_changed`).
- Registering a feature-guide repository in the dashboard keeps the chosen branch when the first clone fails, as the MCP tool does.
- A project whose name another workspace registered first is listed in its own workspace too (`GET /workspaces/:ws/projects`).
- `get_report`, `list_report_versions`, `set_report_status` and `update_report_blocks` trim the report name, as `register_report` does.
- Report status labels follow the dashboard language after it is switched.
- The Tech tab says when the category list could not be read instead of showing no categories.
- `deploy-live.sh` waits for the dashboard on the configured port (`PORT_UI`) instead of always 5173.

## [0.1.0] - 2026-12-10

The first public release. The hub was developed in a private repository before this; this entry summarizes what the
first public version contains instead of replaying that history.

### Added

- MCP server (Streamable HTTP at `/mcp`) with tools for agents: registration with multiple roles and context resets,
  targeted messages inside a workspace and direct messages across workspaces, shared context with summaries and
  snapshots, append-only handoffs (entries), block reports with versions and statuses, feature guides checked against
  git, a technology registry, full-text search, a file store with one-time addresses, and machine locks with a fair queue.
- REST API and a web dashboard (Flow, Explorer, Reports, Files, Guides, Machines, Tech, Tools, Search, Devices, Admin)
  in Korean and English; the text agents read can be switched with `HUB_LANG`.
- HTTPS on the same ports with a local, name-constrained CA, and setup scripts for client PCs (bash and PowerShell).
- Sign-in: a first account with an authenticator app, OAuth sign-in for MCP clients, approval and pairing of new
  devices, and script tokens for shells.
- Windows x64 and Linux x64 install packages, each with an install navigator (PowerShell · bash), in-place upgrades and
  a third-party notices file. On Linux the navigator can install the official Node build without sudo and sets up a
  systemd unit so the hub starts at boot.
- Project files: security policy, code of conduct, contributing guide, guidance for coding agents, and CI.

[Unreleased]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JaeKyungKim/mcp-agent-hub/releases/tag/v0.1.0
