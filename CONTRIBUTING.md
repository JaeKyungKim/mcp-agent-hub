# Contributing to MCP Agent Hub

Thanks for your interest. The hub is a prototype maintained on a best-effort basis, so small, focused changes are the
easiest to review and merge.

- **Bugs and ideas:** open an issue first for anything larger than a small fix, so we can agree on the approach before
  you write code.
- **Security problems:** never in a public issue — see [SECURITY.md](SECURITY.md).
- **Conduct:** everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Coding agents:** [AGENTS.md](AGENTS.md) has the build, test and code rules in one place.

## Get the source and run it

You need Node.js 24 or 26 (the `engines` range in `package.json`; 26 recommended) with npm and Git. Some tests run shell scripts: on Windows install Git for Windows (it brings Git
Bash and openssl); Windows PowerShell 5.1 is used by the install-navigator tests.

```bash
git clone https://github.com/JaeKyungKim/mcp-agent-hub.git mcp-agent-hub
cd mcp-agent-hub
npm ci
npm --prefix hub-ui ci
```

To run a hub for development, create the database tables once and start both servers:

```bash
bash init.sh        # answer "n" to the pm2 step if you only want a development hub
npm run dev         # hub (4000 + 4001) and dashboard (5173); Ctrl+C stops both
```

`npm run dev` uses `./hub.db` unless `DB_PATH` or `HUB_DATA_DIR` says otherwise. Set `HUB_TLS=off` for plain HTTP when
certificates are present but you do not want them.

## Tests

```bash
npm test            # server tests (node:test)
npm run test:ui     # dashboard tests
npm run check       # typecheck → lint → tests, for both projects (what CI runs)
```

- Tests never start a real pm2 and never open a hub database outside their own temporary folder. Keep it that way: use
  the fakes in `test/` (for example the fake pm2 in `test/package-kit.ts`).
- A few tests are platform-specific (Windows PowerShell, Git Bash) and skip themselves where the tool is missing.
- **Gates need proof.** When you add a test that guards a rule, also show that it catches a broken version of the code:
  add a mutation bundle under `test/mutations/` and run it.

  ```bash
  npm run mutate -- --list            # bundles
  npm run mutate -- <bundle>          # exit 0 = every mutation was caught
  ```

  Do not run mutations and `npm test` at the same time — the runner edits source files while it works and restores them
  afterwards.
- `npm test` also checks the mutation catalog itself, so a mutation whose target text no longer exists fails the suite.
  Update its `from` text to the same place in the new code.

## Code rules (short version)

The full list is in [AGENTS.md](AGENTS.md). The ones reviews catch most often:

- Write transactions use `db.transaction(fn, { behavior: 'immediate' })`.
- Some database rules live only in SQL triggers (`drizzle/*.sql`), not in `src/db/schema.ts` — read the migrations before
  changing a table.
- Register MCP tools through `registerAllTools` only; every new tool or REST route also gets a row in the access table
  `src/auth/access.ts`.
- A REST route and the MCP tool that do the same job call the same service function.
- Log through `log(EV.…)` (`src/util/log.ts`), not `console.*`.
- Do not write counts or measured numbers into documentation — give the command that measures them.

## Commit messages

Write commit messages in English, in the imperative mood:

```
fix(files): reject upload addresses after the first use

Why the change is needed, what it changes, and how you tested it.
```

Start the subject with a type — `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci` or `chore` — and an
optional scope (the folder or feature). Keep the subject under about 72 characters.

## Pull requests

1. Fork the repository and branch from `main`.
2. Keep one change per pull request; split unrelated fixes.
3. Run `npm run check` before you push. CI runs the same checks, but not on its own — to save GitHub Actions minutes
   a maintainer starts it (the `run-ci` label on the pull request, or a manual run).
4. Update the documentation the change affects (`README.md`, `docs/`) and add a line under **Unreleased** in
   [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.
5. Fill in the pull request template: what changed, why, and how you tested it.

A maintainer reviews and merges. Changes that touch authentication, the database schema or the install package get a
closer look and may take longer.

## Version numbers

While the project is at 0.x, the entries under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) decide the next number:

- A release that only fixes or improves what is already there raises the last number (0.1.0 → 0.1.1).
- A release with a new feature raises the middle number (0.1.0 → 0.2.0).

To prepare a release, raise the version in `package.json`, give **Unreleased** its number and date in CHANGELOG.md (and add the
comparison link at the bottom), and write the release's entry in `hub-ui/src/news/entries.ts`: what a user notices, in Korean and
English, with one or two pictures when a screen changed. The dashboard's News tab shows it, and the tests fail without it.

## Documentation language

Write issues, pull requests and commit messages in English. Many code comments and the design notes in `docs/` are in
Korean (`docs/README.md` is an English index of them); write new comments in English, and you do not need to translate
the surrounding text.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE), the same license as the
project.
