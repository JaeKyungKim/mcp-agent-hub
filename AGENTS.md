# AGENTS.md

Guidance for coding agents (and people) working on this repository. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the
pull request flow; this file is the short list of commands and rules that keep the build green.

## What this is

MCP Agent Hub — a self-hosted server that lets Claude agents on one LAN exchange targeted messages, handoffs, shared
context and block reports. Three parts, one repository:

| Path | What |
|---|---|
| `src/` | The hub: MCP server on port 4000 (`/mcp`, Streamable HTTP) and REST API on 4001 (Fastify), TypeScript run by tsx |
| `hub-ui/` | The dashboard (React + Vite, its own `package.json`), served in production by `hub-ui/ui-server.ts` |
| `drizzle/` | SQL migrations, applied in order — including triggers that are **not** in `src/db/schema.ts` |
| `scripts/` | Operational and build scripts (certificates, backups, install package, export manifest, mutation runner) |
| `test/` | Server tests (`node:test`) and mutation bundles (`test/mutations/`) |
| `docs/` | Design notes (mostly Korean) — index in `docs/README.md` |

Workspace → project → agent is the data model; workspaces never see each other's messages except through direct
messages.

Code comments that cite a folder `CLAUDE.md`, other maintainer notes or an internal hub number (`#2211`,
`리포트 #3780`) point to things that are not published (see [docs/README.md](docs/README.md)) — the code and the tests
are the reference.

## Setup and commands

Node.js (the version range in `package.json` `engines`) and npm. On Windows, Git for Windows provides the bash and openssl some tests use.

```bash
npm ci && npm --prefix hub-ui ci     # install both projects
npm test                              # server tests
npm run test:ui                       # dashboard tests
npm run check                         # typecheck → lint → tests, both projects (CI runs this)
npm run typecheck && npm run lint     # quicker static checks
npm run mutate -- --list              # mutation bundles; `npm run mutate -- <bundle>` runs one
```

One test file: `node --import tsx --import ./test/_env.ts --test --test-force-exit test/<name>.test.ts`.

Development hub: `bash init.sh` once (creates the tables from `drizzle/*.sql`), then `npm run dev`. It uses `./hub.db`
unless `DB_PATH` or `HUB_DATA_DIR` is set.

## Rules the tests enforce

Breaking one of these turns a test red — fix the code, not the test.

- **Write transactions are immediate:** `db.transaction(fn, { behavior: 'immediate' })`. A deferred transaction that
  upgrades from read to write fails with `SQLITE_BUSY` without waiting. (`test/tx-immediate-gate.test.ts`)
- **Some rules live only in SQL triggers** (`drizzle/*.sql`): append-only reports, entries that cannot be deleted or
  edited, append-only event tables, write-generation counters, search-index sync. Read the migrations before changing a
  table. Create databases by running `drizzle/*.sql` in order (`scripts/apply-sql.ts`) — never with `drizzle-kit migrate`,
  which skips the triggers.
- **Register tools through `registerAllTools`** (`src/tools/registry.ts`) only. It adds the response-size budget,
  rejects unknown arguments by name and records reads.
- **Every new MCP tool or REST route gets a row in `src/auth/access.ts`.** (`test/access-gate.test.ts`) Read the caller
  only through `src/auth/principal.ts`.
- **One service function per job:** a REST route and the MCP tool that do the same thing call the same function — no
  copied queries.
- **Logging:** `log(EV.…)` from `src/util/log.ts`, with the message text in `src/util/log-events.ts`. No direct
  `console.error` / `console.warn`. (`test/log.test.ts`)
- **Change tokens:** when the dashboard should watch a new table, add it to `WATCHED_TABLES` in
  `src/api/change-token.ts` and add its trigger in the same change. Responses that read outside the database (git, the
  clock, environment, files) do not get a change token.
- **Machine-lock decisions** are made only in `src/machines/rules.ts`; the dashboard displays them, it does not re-implement them.
- **Messages:** never scan the whole `messages` table reading columns after `content` (large rows spill to overflow pages);
  use the per-agent indexes.
- **Tool descriptions** are NFKC-normalized in transit — avoid characters that change under NFKC (for example `…`).
- **No counts in docs:** do not write tool counts or measured numbers into documentation; point to the command or
  endpoint that measures them (`/health` reports the tool count).
- **Every released version has its news:** a version in CHANGELOG.md needs an entry with the same date in
  `hub-ui/src/news/entries.ts`, in Korean and English — the News tab ships in every install package.
  (`hub-ui/test/news-entries.test.ts`)
- **Public-tree hygiene:** tracked files must not contain real private network addresses, personal absolute paths,
  machine names or private keys. Use documentation addresses (`192.0.2.x`), example LAN addresses (`192.168.1.x`) and
  relative paths. (`test/tree-hygiene.test.ts`)

## Writing tests

- Import `./setup-testdb` before anything that loads `src/` — otherwise `src/db` opens `./hub.db` in the working folder.
- Never start a real pm2 (on Windows a different `PM2_HOME` still reaches the user's daemon); use the fake in
  `test/package-kit.ts`. Never open a database or certificate folder outside a temporary directory.
- Make temporary folders with `tempDir()` (`test/temp-dir.ts`): it removes them when the test's process ends. A file that calls
  `mkdtemp` itself removes the folder itself.
- Do not print secrets (tokens, codes, passwords) in assertion messages.
- Tests that need a platform tool (Windows PowerShell, bash) skip themselves when it is missing.
- A new gate (a test that guards a rule) comes with a mutation bundle in `test/mutations/` that shows the test catches a
  broken version: `npm run mutate -- --check <bundle>`, then `npm run mutate -- <bundle>`. Do not run mutations and
  `npm test` at the same time, and never wrap the runner in a shell timeout — it restores the source files itself.

## Style

- TypeScript with ESLint (`npm run lint`, part of `npm run check`). Do not reformat code you are not changing — many
  files are not Prettier-formatted, and whole-file reformatting buries the real change in review.
- Text files use LF line endings (`.gitattributes`).
- Commit messages in English: `type(scope): summary` — see CONTRIBUTING.md.
