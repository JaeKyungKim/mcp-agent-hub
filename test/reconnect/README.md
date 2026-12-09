# Reconnect test harness (test/reconnect)

When the hub restarts, the network drops, or the hub forgets a session, **can the client call tools again without a human stepping in?**
This harness answers that as a table of scenario × timing × client.

## Why it exists

On 2026-10-08 the project owner wrote: "Several patches went in but it is still not solved · a serious hurdle for an open-source release · I worry the
stacked patches will make the problem even harder to find". Until then, each patch reproduced and fixed one incident. With no harness that ran everything
at once, there was no evidence for which patches actually worked or whether they interfered with each other.

**Principles (agreed)**
- Reconnect-related changes are accepted **only if they change a cell in this table**.
- A patch that changes no cell becomes a candidate for removal.

## How to run

```bash
npx tsx test/reconnect/run.ts --quick        # one scenario per group (about 10 min)
npx tsx test/reconnect/run.ts                # everything (about 35 min · long scenarios excluded)
npx tsx test/reconnect/run.ts --only A6,E    # selected scenarios only
npx tsx test/reconnect/run.ts --list         # scenario list (tags: [긴 장면] = long · [2층만] = layer 2 only · [--tls hub 에선 못 돔] = cannot run under --tls hub)
npx tsx test/reconnect/run.ts --quick --tls proxy   # HTTPS (see "HTTPS" below)
```

- **HTTPS (`--tls`)** — the live hub has used HTTPS since 10-20 (the older baselines were all measured over http).
  - `off` (default): http — the same path as the older baselines.
  - `proxy`: client ↔ proxy is HTTPS, proxy ↔ hub is plaintext. The proxy terminates TLS, so it can still read requests and **every scenario** runs.
    Faults are injected on the TCP socket (refusals and RSTs live below TLS — calling `resetAndDestroy()` on the TLS socket itself throws, so it would have ended up as a FIN · measured 10-27).
  - `hub`: the hub itself speaks TLS (the live setup). The proxy only forwards ciphertext and cannot count requests, sessions, or streams → D, E, and the mid-call timing are skipped, and named as skipped.
  - Certificates are created fresh in a temp folder on every run (`test/tls-helper.ts` · loopback only · openssl). Client child processes (mcp-remote · Claude Code) get
    `NODE_EXTRA_CA_CERTS` = the test CA (overriding any live CA inherited from the shell); the in-harness sdk drivers use `tls.setDefaultCACertificates`.
  - Silent scenarios (AH · BRH · CH) behave like the http version: **the TLS handshake completes, then the request hangs** (on a real LAN it hangs from the SYN — see "Limits of the simulation" below).
- **Long scenarios (`--long`)** — the outage lasts minutes, so they are not in the default run: A120 · A300 · A900 · AH120 · AH300 and the **watch-to-the-end** scenarios AW (refused) ·
  AHW (silent). A watch scenario does not fix the outage length; it keeps the hub down **until every cell has finished reconnecting** (the final give-up line `Reconnect gave up …` · process exit)
  and then restores it (cap 60 min · `--watch-cap <minutes>`) — to see when the background retries introduced in 2.1.299 stop (the "not yet confirmed" item in #101280).
  If the run includes layer-1 columns that have no line signalling the end, `--long` skips only the watch scenarios (naming them), and `--only AW` aborts.
  - **Layer-2 late-recovery observation** (after the 10-27 AW probe): once Claude Code has used up its retry ladder, it reconnects only **at its next background attempt**, even after the hub is back (probe
    intervals 29 to 206 s). The old cadence (+2 · 20 · 45 s after recovery · 60 s deadline) counts that late recovery as ❌ → for layer-2 cells in long scenarios the harness waits after recovery
    for a **reconnect line** (connection success · `Reconnected` · final give-up · exit), then calls on the same cadence from that moment, with the deadline set by `--late-deadline <seconds>`
    (default 300). If the final give-up happened **before** recovery (as in A900), it does not wait. The evidence line records what was seen and when.
    **It waits only if the client is reconnecting at the moment of recovery** (fixed after the 10-27 main run): in a silent outage (AH120 · AH300 · AHW) the client does not notice the outage
    until it sends a request, so no reconnect line ever appears — waiting burned the whole deadline, and that time was recorded as if it were recovery time ("✅ +259s", although the first call
    reconnected within 1 s). If there are no ladder or background lines after the fault (even if `SSE GET-stream reconnection exhausted; leaving transport up` is present), the cell is
    recorded as "재접속 중이 아님" ("not reconnecting") and calls start at the recovery moment.

- Results are written to `test/reconnect/results/<timestamp>-<commit>/` (not committed).
  - `table.md`: the table, with evidence for each cell
  - `raw.json`: every event, request, and response
  - `hub-<scenario>.log`: the isolated hub's log
- **Baselines** are recorded in `baselines/<hub commit>.md` (the table measured against that hub at that time — never updated).
  Baseline records are kept in the private development repository and are not part of the public tree.
  - `baselines/4778b26.md` — layer 1, 17 scenarios (10-08).
  - `baselines/4778b26-stage2.md` — layer 1 + layer 2 (real Claude Code, 4 columns), 13 scenarios, 231 cells (10-09). Regardless of version or MCP implementation, Claude Code
    gave up **only in A30 (a 30 s outage with refusals) and C10 (an unreachable start with refusals)**, and recovered in every LAN variant of the same length (AH30 · BRH60 · CH10 · CH30).
  - `baselines/81c3753-stage3.md` — HTTPS (`--tls proxy`) · layer 1: 29 scenarios, 225 cells + layer 2 (Claude Code 2.1.310 · 2.1.299): 21 scenarios, 42 cells (10-27).
    The two versions match in all 21 scenarios. With a refused outage, once the 16 s ladder is exhausted the client can still reconnect late through **background retries** (at the next attempt · up to +180 s),
    until it gives up for good at about 10 to 13 min (no tools after that — AW) · a silent outage recovers on the first call even after 60 min (AHW) · an unreachable start (refused C10 · C30 · C60) is still ❌.
    In layer 1, all 168 cells that overlap the older table are identical.
  - `baselines/d92160e-cc2.1.332.md` — HTTPS (`--tls proxy`) · layer 2 only (Claude Code 2.1.332): 10 scenarios, 10 cells (11-30 · after upstream #101280 was
    closed as "fixed in 2.1.326"). For refused outages from 20 s to 15 min, and even after the final give-up (AW), the client **reconnects on the next tool call** (+4 to 7 s) ·
    an unreachable start (C10 · C30) is still ❌.
  To evaluate a patch, rerun the same scenarios and compare against these tables cell by cell. If no cell changes, the patch is a candidate for removal.
- **To measure a different commit**, check it out into another folder (e.g. a worktree), run `npm ci`, and pass `--repo <that folder>`.
  The client side (the drivers in this folder) stays the same and only the hub changes, so the two tables can be compared cell by cell.
- The live hub (4000/4001 · `hub.db`) is never touched.
  - What it uses: ports 4100/4101, plus 4110/4111 for restarts, and a fresh DB per scenario (with `drizzle/*.sql` applied).
  - If a port is already in use, the run does not start.
  - **Isolation guard** (`hub.ts` · 10-27): the hub is not started if DB_PATH is empty or points at the live `hub.db`, if the file folder is the live `mcphub-files/`, or if TLS is on and
    `HUB_TLS_DIR` is missing or is the live `mcphub-tls/`. `HUB_*` · `DB_PATH` · `LOG_DIR` · `PORT_*` from the parent shell are removed and only harness values are passed
    (the removed names are listed in the table header). Temp folders (DB · test certificates) are deleted even if the run stops partway.
- At the end, the following cases are treated as **a fault in the harness itself**, and the run fails (exit code 1). A ❌ cell is not a fault; it is a finding.
  - no cells
  - a scenario was aborted
  - the control scenario N0 has a cell that is not ✅

## Verdicts

The first tool call (`list_agents`) is made +2 s after the hub becomes reachable again (recovery). On failure it retries every 5 s,
up to 60 s (`--deadline`).

| Mark | Meaning |
|---|---|
| ✅ | The first call after recovery succeeded. The user notices nothing. |
| 🟡 | The first call failed, but a retry succeeded. The user sees at least one error. |
| ❌ | No call succeeded within the deadline. A human has to reattach the session. |
| — | The test was not valid (setup failed, or the fault never actually took effect). Counted as neither ✅ nor ❌. |

Each cell records its evidence:
- setup state
- what happened to the in-flight call
- the calls after recovery
- errors raised by the client (SDK `onerror` · mcp-remote log)
- **requests and responses seen by the proxy**: recorded in the same shape even when the client has no log or its log differs between versions.
- the number of new sessions created on the hub

## Clients (layer 1 — no model)

| Column | What | Why |
|---|---|---|
| `sdk-raw` | The official SDK 1.28 client as is. No app-level recovery. | Baseline for which errors the transport layer raises. Apps like Claude Code receive these errors and decide what to do under their own policies. |
| `sdk-ref` | The SDK plus what the spec requires: if a request carrying a session id gets 404, start a new session; if there is no session, reconnect on the next call. | Baseline for "a correctly built client". **If this column is ❌, the problem is in the hub (or the spec).** |
| `mcp-remote` | The bridge the desktop app's chat uses to reach the hub (`npx mcp-remote <url>` · default 0.15.2 = the version seen in the 10-26 hub log · `--allow-http` for http URLs). | A real client. The driver stands in for the desktop app and launches the real mcp-remote as a child process. |

mcp-remote is looked up by version in the npx cache (`--mcp-remote <version>` · or point to it with `MCP_REMOTE_PROXY_JS`). The 4778b26 baseline used 0.14.3
(that version is no longer in the cache). **If the selected version cannot be found, the run does not start** (10-27 — previously the column was silently dropped, so the 10-20 quick run ended with only 44 cells).

## Layer 2 — real headless Claude Code (`cc-<version>`)

An app's reconnect policy (retry count · giving up · new sessions) lives only in the app, not in the SDK. This is the layer that failed in production.
**Every cell costs model calls** (subscription usage), so these columns are not in the default set and run only when selected by name.

```bash
npx tsx test/reconnect/run.ts --only N0 --timings idle --drivers cc-2.1.293
npx tsx test/reconnect/run.ts --only A6 --timings idle,fresh --drivers cc-2.1.284-v1,cc-2.1.284-v2
```

- Column names: `cc-<version>` (the MCP runtime is chosen by a remote flag) · `cc-<version>-v1|v2` (pinned via `MCP_SDK_GENERATION` in the child environment — pin it when comparing tables).
- Usage caps: per cell `--cc-budget` (default $0.5 → Claude Code's `--max-budget-usd`) · per run `--cc-total-budget` (default $8 — after each scenario the
  cumulative estimate is checked; if it is over the cap, the remaining scenarios are skipped and the run fails).
- Concurrent Claude Code processes = columns × timings. On the test machine (16 GB RAM · usually 15 Claude Code instances running) we ran two columns (6 processes) at a time.

- **Version pinning**: only copies saved under `~/.cache/mcphub-reconnect/claude-code/<version>/claude.exe` (`RECONNECT_CC_DIR`) are used.
  The desktop app's updater deletes old versions (2.1.288 is already gone). If a different version sits at that path, the run does not start.
  - Copies (10-27): 2.1.284 · 289 · 293 · 299 · **310** (copied from `~/.local/share/claude/versions/2.1.310` installed on the test machine · first 16 hex chars of sha256
    `f9a3920634ae3b96`). New versions are copied from an existing install — never downloaded.
- **Reconnect lines** (10-27): for each cell, the debug-log lines for ladder failure · background-retry notice · background attempts (with intervals) · giving up · recovery are collected into one evidence line
  (`drivers.ts parseReconnectLine` · the wording was read from the 2.1.310 binary), and the table cell gets `· 배경 N` (N background attempts) · `· 포기줄` (give-up line seen) appended.
  A `… still in progress; leaving it to finish` give-up means another reconnect is still running, so it is not counted as the end.
  - Why `~/.cache` and not AppData: when running inside the desktop app, writes to AppData are virtualized into the app package folder (`…\Packages\Claude_…\LocalCache`),
    so from outside they are not at that path.
- **Auth**: at startup the harness runs `claude auth status` for each version and stops unless it reports `claude.ai` (subscription login). This prevents charges against an API key.
  `CLAUDE*` · `ANTHROPIC_*` · `MCP_*` are removed from the child environment (so children do not inherit the messaging socket or auth-refresh path of a session launched by the desktop app).
  The removed names are listed in the table header.
- **One cell = one process = one session**. Prompts are sent via stream-json.
  - Sequence: one baseline call → fault → prompts only at **+2 · +20 · +45 s** after recovery (a single call takes several seconds · limit 45 s).
  - Prompt: "call `list_agents` once and answer with a single OK/FAIL line". Retries are paced by the harness, not the model.
  - Success = in that turn, the `list_agents` tool result is not an error and has the hub's response shape (`"agents"`). The success time is when the tool result arrived.
- **ToolSearch is the only built-in tool**: the 62 hub tools are lazy-loaded, as in a real session.
  With `--tools ""` tool search is disabled too, and about 80,000 tokens of hub tool descriptions are loaded in full into the context on every call.
  In the trial run (10-08), the per-cell cost at API prices dropped from $0.19 to $0.027.
- **MCP runtime v1/v2**: Claude Code's MCP client has two implementations, selected by a remote feature flag (`tengu_brindle_causeway`, default v2).
  If the environment variable `MCP_SDK_GENERATION=v1|v2` is set, it wins. The debug line `mcp runtime arm: … (source: …)` is recorded in each cell's evidence.
  The same version can differ by machine or account. A production machine's value is in that machine's client log.
- **Three sources of evidence**
  - conversation output: `tool_use` · `tool_result` · `is_error`
  - MCP lines in `results/<…>/cc/<cell>/debug.log`: disconnect detection, reconnect attempts and their intervals, new sessions
  - requests and responses seen by the proxy
- **Cost**: $0.006–0.035 per cell (2–4 turns · at API prices · not actually billed, since it runs on a subscription · back-to-back runs are cheaper because the cache stays warm).
  The evidence line records Claude Code's own cumulative session estimate (`total_cost_usd`).
- **Hub status per turn**: at the start of each turn, the hub status reported by init (connected · pending · failed) and the number of hub tools are recorded. For a turn with 0 hub tools
  the failure reason is "허브 툴 없음(허브 failed)" ("no hub tools (hub failed)") — not the model's fault; there was no tool to call.
- **Side effect**: Claude Code leaves one entry in `~/.claude.json` for the working folder (`~/.cache/mcphub-reconnect/cwd`, shared by all cells).
- **Limits of the simulation**
  - The UA is `claude-code/<version> (sdk-cli)`. A session launched by the desktop app has `(claude-desktop, …)` and receives environment variables
    set by the app (`MCP_CONNECTION_NONBLOCKING`, etc.).
  - The path by which the model calls the tool (ToolSearch → tool) is also part of the result. This too matches a real session.

## Timings

| Timing | Client state when the fault is injected |
|---|---|
| Idle | 2.5 s after connecting and completing one baseline call. The GET stream is open. |
| Mid-call | Same as above, and the proxy is holding the response to a tool call that was just sent. |
| Just connected | Right after initialize finishes. No baseline call, and the stream may still be opening (the 10-07 .115 session, 4 s in). In layer 2 the fault is injected only once the GET stream is up (Claude Code opens the GET after its "connected" line, so otherwise it would be a race). |

## Scenarios (`scenarios.ts`)

| id | Scenario | Real incident it simulates |
|---|---|---|
| N0 | No fault (control) | Checks that the harness does not mark a healthy connection ❌. |
| A1·A6·A15·A20·A30·A60 | Restart: port closed for N s | Deploy · pm2 restart (about 6 s on 10-07 20:39) · A20 measures the 16 s boundary directly (10-27 · the older layer-2 value was calculated) |
| A120·A300·A900 *(long)* | Restart: port closed for 2 · 5 · 15 min | How long background retries (2.1.299+) hold out · a short version of the overnight shutdown |
| AH6·AH30 · AH120·AH300 *(long)* | Restart, but meanwhile new connections **hang without being refused** (proxy "hold, then hand over") | What a LAN actually looks like — a closed port on the hub machine stays silent (10-08, from another machine `curl -m 10` → hung 9.3 s, then timed out). The 10-07 .115 GET 404 ×2 with an old session id |
| AW · AHW *(long · layer 2 only)* | Watch to the end — refused (AW) · silent (AHW), until the client finishes reconnecting (cap 60 min) | When do background retries stop? · in the 10-20 field case, 2.1.299 gave up on EHOSTUNREACH without any background retry (why the difference?) |
| B10·B60·B300 | Network cut for N s. Hub and session unchanged. | Client-side Wi-Fi drop · sleep |
| BR60·BR300 | Hub machine reboot: network cut + a new hub in the meantime | 09-29 reboot for a Windows update |
| BRH60 | Reboot, LAN version: existing connections go silent, new connections hang without being refused | 09-29 .115 client log (each attempt: 30 s connect timeout · 5 s probe) |
| C2·C10·C30·C60 | Start while the hub is unreachable; it becomes reachable after N s | 09-29 .110 · 10-08 Mac `EHOSTUNREACH` |
| CH10·CH30 | Unreachable start, LAN version: at startup the connection hangs without being refused, then gets through once the hub is up | 09-29 .110 (55–66 s from hub-machine logon to hub start) |
| D | The hub forgets only the session (the process keeps running) | 08-14 sweeper incident (`close()` = DELETE path) |
| E | Half-open stream: the hub still holds the old GET stream | 09-17 zombie stream · 409 |
| F | 6 s restart + 40 extra clients | Load from simultaneous reconnects |

## Limits of the simulation (read alongside the table)

- **A restart hands over to a new hub that was started in advance.** tsx startup takes several seconds, so startup time has to be kept out of the outage
  to control the outage to the second. A real pm2 restart's outage includes startup time (about 6 s).
- **New connections during a network cut are approximated as immediate refusals.** In reality they end in `EHOSTUNREACH` or a connect timeout, which takes several seconds.
  So the client's retries are used up faster than in reality (pessimistic).
- **During an A-scenario restart, new connections are refused immediately (loopback).** On a LAN no refusal comes back (confirmed 10-08) — that shape is simulated by the **AH scenarios**.
  - The hub machine's Windows Firewall uses stealth mode by default, and the only rule that opens the hub is the node.exe program rule (no 4000/4001 port rules).
    From another machine, `curl -m 10` to a closed port → hangs 9.3 s, then times out (curl 28 · a refusal would be an immediate curl 7).
  - So the client's retries do not end in a refusal; they hang, and when the new hub comes up they **arrive still carrying the old session id**
    (on 10-07, .115 logged `GET stream rejected: unknown session_id` ×2, then went silent).
  - The AH simulation accepts the connection immediately and holds the request. In reality the connection setup (SYN) itself hangs and gets through on a retransmit — the client
    hits a different timeout (connect vs response). When the outage is longer than the connect timeout, the two can diverge.
    - **TCP-level connect timeouts never fire**: the SDK · mcp-remote (undici) 10 s connect timeout, and the OS SYN retries (about 21 s on Windows, etc.).
      So layer-1 AH · BRH · CH results are **more optimistic than reality** when the outage is longer than those limits (e.g. layer-1 CH30 is ✅ in all 9 cells).
    - **Claude Code's timeouts do fire**: the 30 s connect timeout (`Starting connection with timeout of 30000ms`) and the 5 s version probe are per request.
  - Layer 2 (Claude Code 2.1.284 · v1 · v2): in A6, on receiving a refusal it dropped the old session within 1 s and moved to a new one; in AH6, after GET 404 ×2 it
    released only the stream (`leaving transport up (POST still works)`), then **on the POST 404 of the next tool call it opened a new session and resent the same call**, which succeeded.
- **TCP keepalive cannot be simulated**, because the proxy's socket answers in the hub's place. So at the moment of recovery the old connections are cut with an RST.
  In reality the client may only notice a dead connection tens of seconds to several minutes later (optimistic).
- **All clients run on the same machine (127.0.0.1).** LAN latency, macOS/Linux TCP behavior, and what the desktop app shows on screen are not covered by
  this table.

## Extending the harness

- **Adding a scenario**: add one entry with `fault` and `restore` to `scenarios.ts`. Setup, timings, observation, and verdicts are
  handled by `run.ts` identically for every scenario.
- **Adding a driver**: implement `Driver` (`connect` · `call` · `alive` · `close` · `events`) in `drivers.ts`.
  A client whose single call takes a long time provides `pace` (baseline call timeout · call times after recovery · time until a call reaches the wire).
- **Instrument tests**: `test/reconnect-harness.test.ts` guards the proxy's behavior and the verdict logic as part of `npm test`. If the instrument is wrong,
  the whole table is wrong.
