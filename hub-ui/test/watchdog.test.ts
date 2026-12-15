// The watchdog of the dashboard tests (./_watchdog.ts): a process that something keeps open ends as a failure and names it · one that closes
// everything ends by itself · the test script loads it and does not force the exit (that cut results off on Linux)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const UI = join(import.meta.dirname, '..')
const run = (code: string) =>
  spawnSync(process.execPath, ['--import', 'tsx', '--import', './test/_watchdog.ts', '--input-type=module', '-e', code], {
    cwd: UI,
    env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8', HUB_UI_TEST_LIMIT_MS: '1500' },
    encoding: 'utf8',
    timeout: 15_000,
  })

test('a process with something left open ends as a failure and says what', () => {
  const r = run("import http from 'node:http'; http.createServer().listen(0, '127.0.0.1')")
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /still alive after 1\.5 s .*TCPSERVERWRAP/i)
})

test('a process that closes everything ends by itself', () => {
  const r = run("console.log('done')")
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), 'done')
})

test('the test script loads the watchdog and does not force the exit', () => {
  const script = (JSON.parse(readFileSync(join(UI, 'package.json'), 'utf8')) as { scripts: { test: string } }).scripts.test
  assert.match(script, /--import \.\/test\/_watchdog\.ts --test /)
  assert.doesNotMatch(script, /--test-force-exit/)
})
