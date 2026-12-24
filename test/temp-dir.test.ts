// Tests leave no folder behind (./temp-dir.ts · ./setup-testdb.ts): a test file run on its own, with an empty temporary folder, ends
// with that folder empty again — although it never cleans up, its database is still open and one of its tests fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './temp-dir';

const REPO = join(__dirname, '..');
const from = (rel: string) => JSON.stringify(join(REPO, rel));

/** Runs a test file with a temporary folder of its own · `left` = what is still in it afterwards (tsx keeps its compile cache there) */
function run(source: string) {
  const base = tempDir('temp-dir-test-');
  const temp = join(base, 'temp');
  mkdirSync(temp);
  const file = join(base, 'child.test.ts');
  writeFileSync(file, source);
  const env: NodeJS.ProcessEnv = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  delete env['NODE_TEST_CONTEXT'];
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--import', './test/_env.ts', '--test', file], { cwd: REPO, env, encoding: 'utf8', timeout: 60_000 });
  return { out: r.stdout + r.stderr, status: r.status, left: readdirSync(temp).filter((n) => !/^(tsx-|node-compile-cache)/.test(n)) };
}

test('a test database is gone after the run — nothing cleans it up, the hub connection is open, a test fails', () => {
  const r = run(`
    import { test } from 'node:test';
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { TEST_TMP_DIR } from ${from('test/setup-testdb')};
    import { sqlite } from ${from('src/db')};
    test('uses the database', () => { sqlite.prepare('select 1').get(); writeFileSync(join(TEST_TMP_DIR, 'more.txt'), 'x'); console.log('FOLDER ' + TEST_TMP_DIR); });
    test('fails', () => { throw new Error('on purpose'); });
  `);
  assert.match(r.out, /FOLDER .*mcphub-test-/, r.out);
  assert.equal(r.status, 1, 'the failed test still fails the run');
  assert.deepEqual(r.left, []);
});

test('tempDir() — every folder with what is in it, and one that cannot be closed does not change the result', () => {
  const r = run(`
    import { test } from 'node:test';
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { beforeCleanup, tempDir } from ${from('test/temp-dir')};
    beforeCleanup(() => { throw new Error('cannot close'); });
    test('makes two', () => { for (const p of ['one-', 'two-']) { const d = tempDir(p); mkdirSync(join(d, 'a', 'b'), { recursive: true }); writeFileSync(join(d, 'a', 'b', 'c'), 'x'); console.log('FOLDER ' + d); } });
  `);
  assert.equal(r.out.match(/FOLDER .*(one|two)-/g)?.length, 2, r.out);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.left, []);
});

test('a test file that calls mkdtemp itself also removes a folder somewhere — otherwise use tempDir()', () => {
  const files = ['test', 'hub-ui/test'].flatMap((d) =>
    readdirSync(join(REPO, d))
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => `${d}/${f}`),
  );
  const code = (f: string) => readFileSync(join(REPO, f), 'utf8');
  const makes = files.filter((f) => /\bmkdtemp(Sync)?\(/.test(code(f)));
  assert.ok(makes.length > 50, 'the check looks at the right files');
  assert.deepEqual(makes.filter((f) => !/\brm(Sync)?\(/.test(code(f))), []);
});
