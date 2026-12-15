// Loaded into every dashboard test process (`--import ./test/_watchdog.ts` in package.json). A test that fails with a server still open would
// keep its process — and the whole run — alive for ever. `--test-force-exit` ends it too, but it also cuts off the last results of healthy
// files on Linux, and `--test-timeout` does not end such a process at all. The timer does not hold the process open by itself, so a file
// that closes what it opened ends as usual and never sees it.
const LIMIT_MS = Number(process.env.HUB_UI_TEST_LIMIT_MS ?? 120_000)

// Only the per-file processes — the runner that waits for all of them has no such variable
if (process.env.NODE_TEST_CONTEXT) {
  setTimeout(() => {
    console.error(`test process still alive after ${LIMIT_MS / 1000} s — something was left open: ${[...new Set(process.getActiveResourcesInfo())].join(', ')}`)
    process.exit(1)
  }, LIMIT_MS).unref()
}

export {}
