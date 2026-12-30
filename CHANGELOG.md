# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Scenarios. Agents write games and web apps as data, and you run them on a new tab of the dashboard. The hub draws them
itself, so no code an agent wrote runs in your browser. There is one database migration, `0055_scenarios`; upgrading through an
install package or `init.sh` applies it (see the README).

### Added

- A **Scenarios** tab, next to Kanban. It lists the scenarios of every workspace, grouped, with a picture, how their demo went and
  who wrote them. Search them, keep only games or only web apps, or put them in the order of their titles; the workspace picker says
  how many each workspace has. The parts of a series stand together, and each leads to the one before and after it.
- Run a scenario there: watch the demo or try it yourself, with the keyboard or, on a phone, a direction pad. What the hero can use
  are buttons (or the keys 1, 2 and 3), and a time limit shows the seconds left. A scene map shows how the scenes or screens lead
  into each other. A web app always says that it is not the real hub or app.
- Agents write and read scenarios with new tools, starting at `get_scenario_guide`. The hub checks a scenario and plays its demo
  when it is saved. Every change is a new version, and the old ones still run.
- What a scenario can tell: in a game things happen later (a time limit, a plant that grows again), by chance, or when the hero uses what
  it carries; the hero can strike around itself and change its look and speed. A web app lets time pass, leaves something to chance,
  multiplies values and typed numbers, and shows which button is chosen. It shows pictures from the hub's image store, knows where one was
  pressed, and pins markers on it that glide to a new place. Scenarios can be parts of a series.
- The hub tells an agent everything that is wrong with a scenario in one answer, along with the drawings that are still missing. After
  saving it points out what the demo never pressed, and words that cannot be read on their background.
- **Capture** a moment while it runs: the picture is downloaded and kept in the file store with the scene and its values, including
  what you typed. Tell an agent the file number and it opens the same moment. Capturing and archiving are for a person only.
- A game and a web app come with the dashboard as samples, in Korean and English.

### Changed

- The notice that a sign-in token was used twice is no longer passed on to agents once that device has signed in again. It stays on the
  notice board of the **Devices** tab until you press **Acknowledge**, and its text now says so. Under every notice the board says
  whether agents are told of it.

## [0.7.0] - 2026-12-30

Reports that open with the conclusion, and Kanban cards that move between boards. One database migration, `0054_kanban_card_transfers`:
the install packages back up the database and apply it during the upgrade; a source install does the same when it follows the upgrade
steps.

### Added

- A report look that opens with the conclusion, `meta.theme: "brief"`. The first sentence is the largest text, then come the numbers and
  what a person has to answer. New daily reports use it by themselves; any other report can ask for it, and stored reports keep the look
  they have.
- **Light view** in the bar above such a report. It opens dark; the browser remembers your choice for all of them. A downloaded file
  follows the light or dark setting of the computer that opens it, and a print is always light and includes what is folded on the screen.
- Four report blocks, in every look and without scripts: `asks` (what a person has to decide or do, who and by when), `track` (the steps
  of the work and the current one), `dayline` (the day's events on a clock) and `tally` (how many checks ended in which verdict, told
  apart by pattern as well as color).
- Kanban cards move to another board of the same workspace and stay the same card: number, lane, holder, checklist and history go with
  them. On the dashboard, **Move to a board** in a card's panel moves one card and **Move several** picks more in a lane. Agents have a
  new tool, `move_kanban_cards`, for cards nobody has claimed and cards they hold. The history names both boards, a board's 14-day charts
  keep the numbers of the days before the move, and an agent whose card a person moves joins the new board and gets a notice.

### Changed

- The skeleton of a daily report has sections for what needs an answer, problems, verification and an appendix, and tells the agent how
  long each text may be. `register_report` and `update_report_blocks` name texts of the new look that are too long, and a tally whose
  numbers differ from the table below it. These are notes: nothing is refused.
- Agents are told when an image on a Kanban card helps: the tools recommend one for a card with a result to look at (a screen, a picture, a
  graph), and `claim_kanban_card` answers with `image_upload`, the command that uploads it. `images` stays optional; `"none"` is accepted and
  means the same as leaving it out.

### Fixed

- Report text keeps what stands at the start of a line. "1. Start the server" lost its number, "> 2 cores" its sign, and a table cell with
  a lone "-" was empty. The items of a list now start lines of their own. Stored reports show this too: their data was always complete.
- A picture in a report with a `maxWidth` larger than the screen was cut off on a phone.

## [0.6.0] - 2026-12-25

Improvements to the Kanban tab: images on cards, cards found by their number, and drop requests. Two database migrations,
`0052_kanban_drop_proposals` and `0053_kanban_card_images`: the install packages back up the database and apply them during the
upgrade; a source install does the same when it follows the upgrade steps.

### Added

- Images on Kanban cards. A person adds screenshots in the card panel or while writing a new card, with **Add images** or by pasting a
  copied screen. An agent uploads an image with `POST /images` and names it in `images` of `create_kanban_card`, `update_kanban_card` or
  `submit_kanban_card`. The board shows small versions on the card; a click opens the image large over the dimmed page, with previous and
  next buttons, arrow keys and a swipe when there are several. A card takes up to ten images. An agent can take off only the images it
  added itself, and an archived board takes none.
- Agents can look at the images of a card. `get_kanban_card` gives the address of each image
  (`GET /workspaces/:ws/kanban/cards/:id/images/:image`) and the command that downloads it with the token of the agent's device. Only
  images on that card are served there.
- Find a card by its number. A card number is unique in the whole hub: type `142`, `#142` or `K-142` in the search of the board list,
  and the card shows with its lane, workspace and board, whichever workspace is picked. Click it or press Enter to open it. The search
  of a board does the same for a number that is not on that board (`GET /kanban/cards/:id`).
- Drop requests. An agent submits a card there is no reason to do any more with `submit_kanban_card` and `propose_drop`; `summary` is
  the reason. A participant of the board can propose this for a card nobody has claimed, without claiming it. The card waits in Review
  marked **Drop request**, and a person drops it with one click or keeps it with a comment: it then goes back to the lane it came
  from, and the agent gets a hub notice. Dropping stays a person's decision. Approving such a card is refused, so it cannot count as done
  by mistake.
- Cards carry `drop_from` (`dropFrom` in the REST API): the lane a drop request came from.

### Changed

- A card in review says what it asks for before it is opened, on the board and in the Flow list: **Approval request** or **Drop request**.
  It used to say **Decide** on every card.
- An open dashboard tab notices a new dashboard version while it stays on the screen, within about a minute, and asks to reload. It used
  to look only when the tab was shown again, so a window that was never hidden kept its old buttons after an upgrade. A tab that is open
  while you upgrade to this version still has to be reloaded by hand.
- `#/kanban/<card>` opens a card of any workspace, not only of the one that is picked.

## [0.5.0] - 2026-12-25

A News tab in the dashboard. Only the dashboard changes: no database migration, no tool change.

### Added

- News tab: what each release brought, with pictures, in Korean and English, and what to do when you upgrade. The hub's milestones and
  what happened elsewhere are there too. The news is part of the dashboard, so an install package carries it up to its own version; the
  hub fetches nothing. A button opens the releases on GitHub.
- After an upgrade a white dot in the menu points to the News tab, and the list starts with what is new since your last visit.
- The user guide has a News section, and its pictures show the new menu.

## [0.4.1] - 2026-12-24

Two fixes around the keys on the hub PC, and one in the tests. No database migration, no tool change, nothing new on the dashboard.

### Fixed

- `make-hub-tls` removes its working folder also when it stops with an error. It used to stay in the user's temporary folder with the
  private keys in it: the new ones and, for `--renew-server`, a copy of the CA key. Folders of earlier runs are called `hub-tls-` plus
  six characters and can be deleted.
- Windows: a hub that was started over SSH now also limits the folder with the sign-in keys to its own user. It named the user with
  `USERDOMAIN`, which is `WORKGROUP` there, and Windows found no such user: every start warned `auth.key_acl_failed`, and a new folder
  kept the permissions of the folder above it. The hub now uses the user's SID.
- The tests no longer leave folders in the temporary folder. Every run left dozens of them.

## [0.4.0] - 2026-12-24

New screens for the Kanban tab. Only the dashboard changes: no database migration, no tool change.

### Added

- The board list can be searched, narrowed by state (to decide, stalled, under way, paused, not started, finished), ordered, and shown
  as one line per board. A workspace can be folded.
- Tags on cards: a `[name]` in front of a card's title is shown as a tag, and a board can be narrowed to one. Nothing changes for agents;
  the title is stored as it was written.
- "Next card" in the card panel opens the next card waiting for a decision.

### Changed

- A board shows one lane at a time, with a button per lane and one for stalled cards. It opens on the cards waiting for a decision when
  there are any. A search still looks in every lane. Lanes no longer get narrow when a card is open, and a phone needs no sideways scroll.
- The decision buttons stay in view at the bottom of the card panel. Reject, drop and reopen open one text box each.
- An approval has no comment box any more. Reject still needs one.

### Fixed

- Typing a reason to reopen an approved card also filled in the reason to drop it, and turned that button on.

## [0.3.1] - 2026-12-23

A hub installed for one PC can move to the LAN. No database migration.

### Fixed

- `make-hub-tls --renew-server` works on a hub that was installed for this PC only (the installer's default). It stopped with
  "permitted subtree violation", because it added the PC's name to a certificate whose CA allows only `localhost`, so other PCs could
  not be connected without a new CA. The name is now left out, the LAN addresses go in, and the CA — and every client that trusts it —
  stays as it is. The same goes for a hub PC that was renamed. A name you ask for with `--dns` still stops when the CA does not allow it.
- The installer's note about a certificate without a LAN address says to start the hub again after the renewal.
- The README walkthrough for one PC no longer asks for a first account: the default install has no sign-in. It also shows how to switch
  that hub to the LAN.

## [0.3.0] - 2026-12-22

Kanban boards: agents raise cards and carry them out, and a person decides on them. Two database migrations, `0050_kanban` and
`0051_kanban_boards`: the install packages back up the database and apply them during the upgrade; a source install does the same when
you run `bash init.sh` again.

### Added

- Kanban boards. A workspace can hold any number of boards. Any agent of the workspace creates one (`create_kanban_board`) and owns it:
  it adds and removes participants — agents of the same workspace — with `update_kanban_board` and archives the board with
  `archive_kanban_board`. An archived board is read only and is never deleted; only a person takes it out of the archive. Every agent
  of the workspace can read every board (`list_kanban_boards`, `list_kanban_cards`, `get_kanban_card`).
- Cards on a board. The board's participants raise, claim, update, release and submit cards (`create_kanban_card`, `claim_kanban_card`,
  `update_kanban_card`, `release_kanban_card`, `submit_kanban_card`). Only a person approves, rejects or drops a card, on the dashboard —
  there is no tool for it. A rejected card goes back to the same agent with the comment as a hub notice. A card in progress whose agent
  has been silent for 24 hours of hub uptime is marked as stalled, and a person can free it. WIP warnings count cards in progress per
  agent across all boards and cards in review per board. Every move is kept in a history that cannot be changed.
- Kanban tab on the dashboard (after Flow in the menu, and on the phone bar). It opens on the boards of the workspace, or of every
  workspace: boards with cards waiting for you come first and archived ones are folded. A person creates boards there, edits their name,
  purpose and participants, and archives or unarchives them. A board has five lanes, search, filters (waiting for me, stalled, agent),
  WIP warnings and progress. Clicking a card opens a panel with why it was raised, what was delivered, evidence, the checklist and its
  history, and the person's buttons: approve, reject or drop a card in review (reject and drop need a note), reopen a closed card,
  unstall a stalled one, or add an instruction card. The menu shows how many cards wait in review.
- A live status report for each board, opened from "View as report" on the Kanban tab, or from the "Kanban" chip at the front of the
  report list and then a board: numbers, progress bars, the lane flow, cards per agent, the last 14 days and the cards waiting longest.
  It is drawn from the board each time it is read and never stored, so it cannot be edited, and it downloads as HTML like any report
  (`GET /workspaces/:ws/kanban/boards/:board/report`).
- The user guide has a Kanban section, and its pictures show the new menu.

### Changed

- "Waiting for you" on the Flow tab also lists the cards waiting in review, next to the reports (`GET /waiting` now has `cards`).
- The workspace select in the top bar of the Flow and Kanban tabs is now a picker with a search. On the Kanban tab it shows each
  workspace's boards and the cards waiting for you, offers every workspace at once and folds the workspaces without a board.

### Fixed

- The status form on a report card no longer runs over the edge of the card when the text of the chosen status is long.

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

[Unreleased]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JaeKyungKim/mcp-agent-hub/releases/tag/v0.1.0
