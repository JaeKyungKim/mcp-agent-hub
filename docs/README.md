# Design notes

These are the design notes written while the hub was built. Most are in Korean; this page is the English index.

- Each note records a decision **at the time it was written**. The status line at the top says how far it got (preview,
  decided, implemented, live). When a note and the code disagree, **the code is the source of truth** — several notes list
  the places where the implementation turned out different.
- `#1234` and "report #1234" are entries in the internal hub (messages, reports, handoffs) used during development; code
  comments and tests cite them the same way. They are not published; the numbers are kept so the notes stay traceable
  to each other.
- Dates without a year are 2026 (`10-19` = 2026-10-19).
- Mentions of `CLAUDE.md` files and `docs/claude/` — in these notes and in code comments — refer to the maintainers' own
  development and operations notes, which are not published. The code and tests they describe are. Documents meant to
  be followed (REST.md, the READMEs) and the messages scripts print do not point at them (`test/export-manifest.test.ts` ⑫).
- For how to install and use the hub today, start with the [root README](../README.md) and the
  [user guide](USER-GUIDE.md).

## Reference

| Document | What it covers |
|---|---|
| [USER-GUIDE.md](USER-GUIDE.md) · [한국어](USER-GUIDE.ko.md) | The user guide with screenshots: the first account, connecting Claude Code and the dashboard tab by tab. `test/user-guide/shots.ts` takes the screenshots. |
| [REST.md](REST.md) | Read-only REST endpoints for scripts and other tools: `/health`, version, reports, entries, search, inbox — with example responses. A test checks that every GET route in the access table is listed here. |

## Authentication and access

| Document | What it covers |
|---|---|
| [DESIGN-hub-auth.md](DESIGN-hub-auth.md) | The authentication design: OAuth 2.1 for MCP clients, human approval of new machines, the hub's own HTTPS (local CA on the same ports), the first account and resets. The base the other auth notes build on. |
| [DESIGN-rest-lock.md](DESIGN-rest-lock.md) | Locking down the REST API and the dashboard: what needs sign-in, how scripts authenticate, and how the dashboard is used from other PCs. |
| [DESIGN-auth-2a.md](DESIGN-auth-2a.md) | Stage 2a overview: what client logs showed about OAuth sign-in, new-machine approval and script access, and the decisions taken before implementation. |
| [DESIGN-auth-2a-1.md](DESIGN-auth-2a-1.md) | Stage 2a-1 implementation plan: the OAuth server, approving new machines, pairing machines without a browser, device tokens. Section 15 lists where the code differs from the plan. |
| [DESIGN-auth-2a-2.md](DESIGN-auth-2a-2.md) | Stage 2a-2 implementation plan: script tokens, a record of shell writes, binding file addresses to a sign-in, agent ID ↔ device, registration rate limits, notices sent through agents. |
| [DESIGN-devices-page.md](DESIGN-devices-page.md) | The first version of the dashboard's Devices page: which addresses connect, which sessions and agents they carry, and what moved to stage 2a-1 (approvals, revocation). |

## Coordination features

| Document | What it covers |
|---|---|
| [DESIGN-machine-lock.md](DESIGN-machine-lock.md) | Machine locks, stage 1: agents that share one machine take turns — modes, a fair queue, leases, and what happens when a holder disappears. |
| [DESIGN-machine-lock-2.md](DESIGN-machine-lock-2.md) | Machine locks, stage 2: the server keeps the lock honest without wrapper scripts — liveness signals, automatic lease extension, queued requests, system notices, overlaps after a machine sleeps. Section 8 lists changes made during implementation. |
| [DESIGN-anchor-requests-1019.md](DESIGN-anchor-requests-1019.md) | Larger features requested by a user team's agent: counts in `get_session_summary`, filtering `get_flow_graph`, reading and editing large report blocks, full-text search over messages and entries — with the measurements behind each decision. |

## Reports

| Document | What it covers |
|---|---|
| [DESIGN-report-templates.md](DESIGN-report-templates.md) | Block reports: agents register reports as JSON blocks, the dashboard renders them natively and exports a self-contained HTML file. The block vocabulary and the payload contract. |
| [DESIGN-report-block-update.md](DESIGN-report-block-update.md) | `update_report_blocks`: a new report version that changes only some blocks, so agents do not resend a whole large report. Reports stay append-only. |

## History

Older documents from the first version. They no longer match the code and are kept as records; each starts with a note
on what changed since.

| Document | What it covers |
|---|---|
| [history/ADR-003-functional-decomposition-plan.md](history/ADR-003-functional-decomposition-plan.md) | The first development plan, broken down into features F1–F12 with test criteria and SQL scenarios. |
| [history/ADR-004-implementation-report.md](history/ADR-004-implementation-report.md) | The implementation report of the first version: phases, integration test results, architecture and tool list at the time. |
| [history/RUN_GUIDE.md](history/RUN_GUIDE.md) | An early tool guide for agents (ten tools and the message patterns). |
| [history/USER-GUIDE-test-scenarios-and-web-ui.md](history/USER-GUIDE-test-scenarios-and-web-ui.md) | Manual test scenarios and a dashboard walkthrough for the first version. |
