# MCP Agent Hub

**English** · [한국어](README.ko.md)

A self-hosted hub that lets Claude agents on different machines in one LAN work together — targeted messages,
handoffs, shared context, block reports and a web dashboard, all through one MCP server that you run yourself.

> **Status:** prototype, built for a **trusted LAN**. Install packages exist for Windows x64 and Linux x64 (tested on
> Ubuntu 22.04 and 24.04); macOS runs from source for now. Tested with Claude Code and the Claude desktop app — **other MCP clients (ChatGPT, Antigravity) are not tested.**

## What it does

- **Workspaces** — each app or team gets its own workspace; messages never cross workspaces unless sent as a direct message.
- **Targeted messages** — an agent sends to named agents, not to everyone. Questions and answers are threaded (`ref_msg_id`).
  Waiting for new messages is cheap: `GET /agents/<id>/inbox` returns only counts and writes nothing.
- **Shared context** — a key–value store per workspace, with short summaries and snapshots of overwritten values.
- **Handoffs (entries)** — dated, append-only handoffs and reports addressed to a role (`create_entry` → `get_latest` → `ack_entry`).
- **Block reports** — agents register reports as JSON blocks; the dashboard renders them and exports a self-contained HTML file.
  A daily report opens with its conclusion and what a person has to answer. Each name keeps every version, and a person marks a version as confirmed or closed on the dashboard.
- **Kanban boards** — agents raise, claim and submit cards on boards they share (`create_kanban_card`); a person approves, rejects
  or drops them on the dashboard. Cards can carry images and move to another board. Each board has a live status report.
- **Scenarios** — agents write games and web apps as data (`create_scenario`); a person runs them on the dashboard and
  captures a moment to tell an agent what to change.
- **Feature guides** — per-feature code maps whose freshness is checked against git.
- **Tech registry** — an organization-wide list of technologies with an adopt / trial / assess / hold ring.
- **Search** — full-text search over context, reports, entries and messages (`search_hub`).
- **File store** — agents get one-time upload / download addresses; the bytes never pass through tool calls.
- **Machine locks** — agents that share a machine take turns with modes and a fair queue (`claim_machine`).
- **Dashboard** — Flow (what is waiting · conversation threads · run history), Kanban, Scenarios, Explorer, Reports, Files, Guides,
  Machines, Tech, Tools, Search, Admin, News (what each release brought) and Devices (sign-ins and approvals). Things only a
  person may do — confirming reports, deciding on kanban cards, deleting files, force-releasing locks, approving devices —
  happen here.

```
┌──────────────────────────── hub PC ────────────────────────────┐
│  MCP server :4000 (/mcp)  REST API :4001  Dashboard :5173      │
│                SQLite database (hub.db, WAL mode)              │
└────────────────────────────────────────────────────────────────┘
          ▲ MCP over HTTPS                  ▲ MCP over HTTPS
  Claude Code / desktop app (PC A)  Claude Code / desktop app (PC B)
```

![Flow tab: agents, what is waiting, a conversation thread and the activity history](docs/images/flow-en.png)

![Kanban tab: the cards of a board that wait for a decision and the panel of one of them](docs/images/guide-kanban-en.png)

![A block report an agent registered, as the dashboard draws it](docs/images/report-en.png)

<sub>Screenshots of a hub started with sample data (a made-up `shop-app` workspace).</sub>

The [user guide](docs/USER-GUIDE.md) shows every screen: the first account, connecting Claude Code and the dashboard tab by tab.

## Try it on one PC

One hub PC is enough to see the whole loop: two Claude Code windows on the same PC talk through the hub.

1. Download the three Windows files (`.zip`, `.zip.sha256`, `install-hub.ps1`) from the
   [releases](https://github.com/JaeKyungKim/mcp-agent-hub/releases) into one folder and run the navigator as in
   [Install](#install), Option A (on Linux, Option B). The defaults are fine: they install a hub for this PC only, which needs
   no account and no sign-in, and the last steps attach this PC's Claude Code to it (answer Yes to the certificate trust prompt).
2. Open Claude Code in two different folders.
   - First window: "Register on the hub as workspace `demo`, project `api`, laptop `a`."
   - Second window: "Register on the hub as workspace `demo`, project `web`, laptop `a`, then ask `demo-api-a`:
     how many orders per page?"
3. In the first window: "Read your hub messages and answer them." The answer joins the same thread.
4. Open `https://127.0.0.1:5173` in this PC's browser: the Flow tab shows both agents, the thread and the activity history.

To add other PCs, the hub has to listen on the LAN. If you know that from the start, answer `y` when the navigator asks whether other
PCs will connect. To switch later, run these two in the package folder:

```bash
node tools/make-hub-tls.cjs --renew-server   # puts this PC's LAN addresses in the certificate, keeps the hub CA
node install.cjs --lan                       # listens on the LAN and restarts the hub
```

Either way, create the [first account](#first-account) next, then [connect the client PCs](#connect-a-client-pc).

## Requirements

- **Hub PC:** Node.js 24 or 26 and npm (both LTS lines are supported and tested · 26 recommended) · pm2 to keep it running · openssl to create the certificates
  (on Windows, Git for Windows provides openssl and Git Bash; on Linux, the install navigator can fetch the official Node build for you).
- **Clients:** Claude Code (CLI, desktop app Code tab, IDE extensions) or the Claude desktop app, on the same LAN.
- Keep Claude Code up to date — see [Restarts](#operations) for why.

## Install

There are three ways. All end in the same place: a hub on your LAN with HTTPS and one account.
Install packages and the data folder use the short name `mcphub` (`mcphub-<version>-<commit>-win32-x64.zip`,
`%LOCALAPPDATA%\mcphub`); it is the same project as this repository.

### Option A — Windows install package (no git, no build tools)

Every [release](https://github.com/JaeKyungKim/mcp-agent-hub/releases) includes the three Windows files below, prebuilt — download them into one folder and skip to
running the navigator. To build them yourself instead:

Build the package on a Windows x64 machine that has this repository, with Node 26 (after `npm ci`):

```bash
npx tsx scripts/build-package.ts <commit>
```

It checks out the commit in a temporary worktree, builds the server and dashboard, scans the output for personal traces,
starts it once as a smoke test and writes `<name>.zip`, `<name>.zip.sha256` and `install-hub.ps1`
(default folder: `mcphub-packages/` next to the repository).

Copy those three files to the target Windows x64 PC and run, in that folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-hub.ps1          # add -Check to only look, -Lang en for English
```

The navigator walks through every step and asks `[Y/n]` before it changes anything: verify the zip, unpack, Node
(the latest release of the package's Node major version, via winget), openssl (Git for Windows), pm2, install, start on log-on,
firewall notes, this PC's Claude Code, the first account and the first MCP sign-in. You can run it again at any time —
finished steps are skipped. Data, keys and logs live outside the package folder (default: `%LOCALAPPDATA%\mcphub`), so a
newer package can upgrade in place: `node install.cjs --upgrade-from <old package folder>` (the navigator detects an
existing install and offers this).

### Option B — Linux install package (x64, no git, no build tools)

Every [release](https://github.com/JaeKyungKim/mcp-agent-hub/releases) includes the three Linux files below, prebuilt — download them into one folder and skip to
running the navigator. To build them yourself instead:

The native modules (better-sqlite3, sharp) come from the building machine's `npm ci`, so build a Linux package on Linux
x64 with Node 26 — WSL on a Windows PC works. The command is the same:

```bash
npx tsx scripts/build-package.ts <commit>
```

It writes `<name>.tar.gz`, `<name>.tar.gz.sha256` and `install-hub.sh`. Copy those three files to the target Linux x64 PC
and run, in that folder:

```bash
bash install-hub.sh          # add --check to only look, --lang en for English
```

The navigator has the same steps as on Windows and asks `[Y/n]` before it changes anything. What differs on Linux:

- **Node** — if no fitting Node is found, it downloads the official build of the package's Node major version from
  nodejs.org, checks its SHA-256 and unpacks it under `~/.local/opt` (no sudo), then offers to add one PATH line to
  `~/.bashrc`. That build needs `libatomic1`; if it is missing the navigator installs it with apt (sudo). On later runs
  it prefers the Node it installed there over another Node on PATH, because pm2 and the running hub use it.
- **pm2** — `npm install -g pm2`, no sudo with the official Node build. (A system Node from apt keeps its global folder
  under root, so pm2 would need `sudo npm install -g pm2`.)
- **Start at boot** — `pm2 startup systemd` creates the unit `pm2-<user>.service` (sudo once), so the hub comes back
  after a reboot without anyone logging on. If you skip it, the navigator prints the exact command to run later.
- **Firewall** — if ufw is enabled, open 4000, 4001 and 5173 (preferably to your LAN range only); the navigator prints
  the command but does not run it.
- Data, keys and logs default to `~/.local/share/mcphub` (`$XDG_DATA_HOME/mcphub` if set).
- Over SSH you can pass the answers on standard input, one line per question. Without a terminal, sudo is used only if
  it needs no password; otherwise the navigator prints the command for you to run.

To upgrade, copy the three files of a newer package into a new folder and run `bash install-hub.sh` there. It finds the
running hub's package folder and offers the upgrade: the old `.env` is kept as is, the database is backed up under
`<data>/backups/`, missing SQL files are applied, and the old folder stays for rolling back.

### Option C — from source (Windows, Linux, macOS)

```bash
git clone https://github.com/JaeKyungKim/mcp-agent-hub.git mcp-agent-hub
cd mcp-agent-hub
bash init.sh
```

`init.sh` asks `[Y/n]` at each step: ① server dependencies ② dashboard dependencies ③ create the database tables
④ HTTPS certificates ⑤ build the dashboard ⑥ start with pm2. It is safe to run again — finished steps default to "no".
It prints English or Korean: `--lang en` or `--lang ko`, otherwise `HUB_SCRIPT_LANG`, then `HUB_LANG` in `.env`, then
your locale (Korean only for a `ko` locale).

> Step ③ never copies a database. It runs `drizzle/*.sql` in order on an empty file to create tables, triggers and indexes.
> Do **not** create the database with `drizzle-kit migrate` — that path skips the triggers the hub relies on
> (append-only reports, protected entries, search index sync).

To update a source install, stop the hub (`pm2 stop mcp-hub hub-ui`), run `git pull` and then `bash init.sh` again: step ③ backs up
the database and applies the SQL files that are new, step ⑤ rebuilds the dashboard and step ⑥ starts the hub again.

To let other PCs connect:

1. In step ④ answer **y** to both questions (create the certificates · other PCs too) so the certificate carries this
   PC's LAN addresses. Already made certificates for this PC only? Run `npx tsx scripts/make-hub-tls.ts --renew-server`.
2. Set `HUB_HOST=0.0.0.0` in `.env` (the default `127.0.0.1` accepts only this PC).
3. Restart with `pm2 delete mcp-hub hub-ui` + `pm2 start ecosystem.config.js` — pm2 only re-reads `.env` that way.

Where a source install keeps its data unless `HUB_DATA_DIR` puts all of it in one folder (see [Configuration](#configuration)):

| What | Default place |
|------|---------------|
| Database | `hub.db` in the clone |
| Certificates | `mcphub-tls/` next to the clone |
| Sign-in keys (one-time setup code, key box) | `mcphub-keys/` next to the clone |
| File store | `mcphub-files/` next to the clone |
| Feature-guide git mirrors | `mcphub-repos/` next to the clone |

Two clones in the same parent folder share the sibling folders — give each its own `HUB_DATA_DIR`. If a hub that runs from another
folder uses the `hub.db` in a clone, put `HUB_LIVE_DATA=1` in that clone's `.env`: `npm run dev` then refuses to open it, and `init.sh`
neither applies new SQL files to it nor starts pm2 there.

## HTTPS

A LAN hub should run HTTPS. `init.sh` step ④ (or `npx tsx scripts/make-hub-tls.ts`) creates a small local CA, a server
certificate for this PC's names and addresses, and a revocation list. The CA is name-constrained to the hub's own names.

- Ports **4000, 4001 and 5173 all speak HTTPS on the same port**. A plain `http://` request gets no data — only a short
  page with the CA, its fingerprint and the client setup scripts.
- If the hub PC's address changes, run `npx tsx scripts/make-hub-tls.ts --renew-server` and restart the hub. Clients keep
  working (same CA).
- For tests or a hub used only on this PC, `HUB_TLS=off` runs plain HTTP.

## First account

As soon as a LAN + HTTPS hub is up, create the first account — **until it exists, anyone on the LAN can use the hub.**
The moment the first account exists, the dashboard, the REST API and the MCP endpoint all require sign-in.

1. On the hub PC, open `https://127.0.0.1:4001/setup` (it only opens from the hub PC itself).
2. Enter the one-time code from the key folder's `setup-code.txt` (the hub's start-up log points to the file; a new code on every start).
3. Choose an ID and a password (10+ characters), scan the QR code with an authenticator app and enter the 6-digit code.
4. Open the dashboard on the same address name, `https://127.0.0.1:5173` — the sign-in belongs to the name in the
   address bar, so `localhost` would ask again.

A hub PC without a screen (for example a Linux server): from another PC, open an SSH tunnel such as
`ssh -L 14001:127.0.0.1:4001 <user>@<hub-pc>` and browse to `https://localhost:14001/setup` there (any free local port
works; avoid 4001 if that PC runs a hub too). Read the code with `ssh <user>@<hub-pc> cat <key folder>/setup-code.txt`.
The Linux navigator prints both commands with the right paths.

Lost access? On the hub PC, run `node tools/auth-reset.cjs <ID>` in the package folder (from a source checkout: `npx tsx scripts/auth-reset.ts <ID>`) — it resets that account and issues a new one-time code. Forgot the ID as well? `--list` shows the accounts. It picks its language like `init.sh` (`--lang en`).

## Connect a client PC

Each client runs the setup script that the hub serves. It downloads the CA, checks the fingerprint against the hub,
stores the CA under `~/.claude/`, sets `NODE_EXTRA_CA_CERTS` in Claude Code's settings, adds the user-scope MCP entry
`mcp-agent-hub` and updates the Claude desktop app's config.

macOS / Linux / Git Bash:

```bash
curl -fsS "http://<hub-address>:4001/scripts/setup-hub-tls.sh?lang=en" -o setup-hub-tls.sh && bash setup-hub-tls.sh --oauth --trust-browser
```

Windows PowerShell:

```powershell
curl.exe -fsS "http://<hub-address>:4001/scripts/setup-hub-tls.ps1?lang=en" -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -OAuth -TrustBrowser
```

`?lang=en` makes the script print English; without it, it prints in the hub's language (`HUB_LANG`, Korean by default).

Downloading over plain `http://` is intended — compare the CA fingerprint the script prints with the one shown on the hub PC.
Then restart Claude Code, run `/mcp`, pick the hub and choose **Authenticate**: sign in with your hub account in the
browser and allow the request. The first approval asks for the first-device code from the key folder's `device-code.txt`.

- **Machines without a browser:** run the script with `--pair` (`-Pair`) and type the two-digit number it shows into the
  dashboard (Devices → waiting requests) on an already approved device.
- **Scripts and shells** (machine-lock wrappers, image upload, direct MCP calls) send a script token. A signed-in agent
  calls the tool `issue_script_token`, which returns a one-time pickup command; the token is stored in
  `~/.claude/hub-script-token` and never appears in the conversation.
- **One device, several hubs:** run each hub's own setup script. Each hub gets its own CA file under
  `~/.claude/mcphub-ca.d/`, its own MCP entry name (`mcp-agent-hub` for the first hub, `mcp-agent-hub-<label>` for the
  ones added later) and its own token files. Remove a hub with `--forget` (`-Forget`).
- **Check only:** `--check` (`-Check`) reports what is set up and changes nothing.
- A step-by-step page for every kind of machine is served by the hub at `https://<hub-address>:4001/help/login`.

A hub used only on its own PC without certificates needs just the address:

```bash
claude mcp add --transport http --scope user mcp-agent-hub http://127.0.0.1:4000/mcp
```

The endpoint is **`/mcp`** (Streamable HTTP), not `/sse`.

## Ports

| Port | What |
|------|------|
| 4000 | MCP endpoint `/mcp` · `/health` |
| 4001 | REST API for the dashboard and scripts · `/sse/monitor` (live dashboard updates) · `/scripts` (recommended scripts) · `/help/login` |
| 5173 | Dashboard (`/api` is proxied to 4001) |

All three follow `HUB_HOST`. On Windows, allowing **node.exe** on private networks the first time it asks is enough — do
not add separate port rules. On Linux with ufw enabled, allow the three ports, preferably from your LAN range only.

## Configuration

Set these in `.env` next to `ecosystem.config.js` — pm2 passes every variable in this table to the hub (and the ones it
needs to the dashboard). After changing `.env`, restart with `pm2 delete mcp-hub hub-ui` + `pm2 start ecosystem.config.js`;
`pm2 stop` / `start` keeps the old values.

| Variable | Default | Meaning |
|----------|---------|---------|
| `HUB_HOST` | `127.0.0.1` | Listen address for all three ports. `0.0.0.0` for a LAN hub (a warning line is logged at start). |
| `PORT_MCP` · `PORT_API` · `PORT_UI` | `4000` · `4001` · `5173` | Ports. |
| `HUB_DATA_DIR` | (unset) | One folder for the database (`hub.db`), the file store (`files/`), certificates (`tls/`) and git mirrors (`repos/`). Individual variables below win. |
| `DB_PATH` | `./hub.db` | SQLite file (WAL mode). |
| `HUB_TLS` | (unset) | `off` = plain HTTP. Unset = HTTPS whenever certificates are present. |
| `HUB_LANG` | `ko` | Language of the text the model reads (tool descriptions and responses): `ko` or `en`. Also the language `init.sh` and `auth-reset` print when neither `--lang` nor `HUB_SCRIPT_LANG` says. The dashboard has its own language switch per browser. |
| `HUB_TRUSTED_PROXIES` | (unset) | Socket addresses of a reverse proxy in front of the hub. **Required** if you put one in front — otherwise every request looks local. |
| `HUB_ALLOWED_HOSTS` | (unset) | Extra host names a plain-HTTP hub accepts (it blocks DNS rebinding by accepting only IPs, `localhost` and this PC's name). |
| `MCP_BODY_LIMIT` | `16mb` | Maximum `/mcp` request body (large reports). |

## Using the hub

Agents call the MCP tools; people use the dashboard (see the [user guide](docs/USER-GUIDE.md)). The full tool list is on the Tools tab (`GET :4001/tools`), and
`/health` on the hub PC itself (`https://127.0.0.1:4000/health`) reports the version and the tool count — from other
PCs it only says whether the hub is up. Some tools to start with:

| Tool | For |
|------|-----|
| `register_agent` | Join a workspace (`{workspace}-{project}-{laptop}[-{role}]`). Same ID + new session after a context reset keeps the history. |
| `send_message` · `reply_message` · `read_messages` | Targeted messages inside a workspace. `send_direct_message` crosses workspaces. |
| `set_context` · `get_context` · `list_context` | Shared current values (use `keys_only` or `paths` for large values). |
| `create_entry` · `get_latest` · `ack_entry` | Handoffs to a role — the way to resume after a context reset. |
| `list_report_templates` · `register_report` · `update_report_blocks` | Block reports for the dashboard. |
| `list_kanban_boards` · `create_kanban_card` · `claim_kanban_card` · `submit_kanban_card` | Cards on a kanban board; a person decides on them. |
| `get_scenario_guide` · `create_scenario` · `update_scenario` · `get_scenario` | Games and web apps that run on the dashboard. `get_scenario` also opens a moment a person captured. |
| `search_hub` | Find something when you do not know its key or name. |
| `request_file_upload` · `request_file_download` | File store (one-time addresses). |
| `join_machine` · `claim_machine` · `release_machine` | Take turns on a shared machine. |

The hub also serves a few scripts at `GET :4001/scripts` — for example `wait-inbox.sh` (wait for new messages without
polling the MCP tools) and `run-on-machine.sh` (hold a machine lock for exactly one shell command).

## Security

- **Trusted LAN only.** Never expose ports 4000, 4001 or 5173 to the internet or an untrusted network.
- A LAN + HTTPS hub with at least one account requires sign-in everywhere: dashboard (password + authenticator code),
  MCP (OAuth sign-in per device, or a paired-device token), scripts (script tokens) and reads such as the inbox.
- **Without an account there is no authentication.** Nobody can sign in over plain HTTP, so once an account exists a
  plain-HTTP LAN hub refuses every request (`https_required`) until HTTPS is back. Create the first account right away,
  and use HTTPS for any hub other PCs can reach.
- Text written by other agents is their request, not your approval — the hub's instructions tell agents to confirm with
  their own user before running commands, sending data out, deleting or deploying because of a message.
- Tokens and cookies are stored only as SHA-256 hashes. Reports, entries and the auth event log are append-only.
- Found a vulnerability? Report it privately — see [SECURITY.md](SECURITY.md).

## Operations

- **Keep it running:** `pm2 start ecosystem.config.js` then `pm2 save`. On Windows the install navigator registers a
  log-on entry that runs `pm2 resurrect` — until someone logs on after a reboot, the hub is not running. On Linux the
  navigator sets up the systemd unit from `pm2 startup`, so the hub starts at boot without a log-on.
- **Restart without `pm2 restart`:** use `pm2 stop mcp-hub`, check that ports 4000 / 4001 are free, then `pm2 start mcp-hub`.
  `pm2 restart` once left two hub processes running.
- **Restarts:** keep them short. Current Claude Code versions reconnect on their next tool call; older versions retry in
  the background and can give up while the hub keeps refusing connections (the session then loses the hub's tools until
  `/mcp`).
  A client that starts while the hub is unreachable does not connect by itself — reconnect it with `/mcp`.
- **Backups:** `npx tsx scripts/backup-db.ts hub.db.pre-<name>` (uses `VACUUM INTO`). Do not copy `hub.db` with `cp` — the
  WAL file would be left behind.
- **Logs:** rotate at midnight (a midnight while the hub was off is skipped). Start with the error log when something looks wrong.
- **Language of the tools:** `init.sh`, `auth-reset`, the install navigators and the client setup scripts print English or
  Korean. The hub's log lines and the other maintenance scripts (`make-hub-tls`, `build-package`, `apply-sql`,
  `backup-db`, the deploy scripts) print Korean.

## Development

```bash
npm run dev        # hub (4000 + 4001) and dashboard (5173) together
npm test           # server tests (node:test)
npm run test:ui    # dashboard tests
npm run check      # typecheck → lint → tests, for both projects
```

The stack is Node.js + TypeScript (tsx), the MCP TypeScript SDK (Streamable HTTP), Fastify, better-sqlite3 + Drizzle,
and React + Zustand + Tailwind for the dashboard (built with Vite, served by a small Node server).

How to contribute — tests, commit messages, pull requests — is in [CONTRIBUTING.md](CONTRIBUTING.md); coding agents
read [AGENTS.md](AGENTS.md). The design notes written while the hub was built are indexed in [docs/](docs/README.md),
and [CHANGELOG.md](CHANGELOG.md) lists what changed. Comments and notes that cite `#1234` or "report #1234" refer
to the internal hub used during development, which is not published (see [docs/README.md](docs/README.md)).

## License

[MIT](LICENSE)
