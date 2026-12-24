// The folder with the sign-in keys (src/auth/key-folder.ts) — at start the hub limits it to its own user, and the files in it inherit that.
// Windows: the user is given to icacls by SID. By name it needs the domain, and USERDOMAIN is not always this PC's name: a hub started over
// SSH has WORKGROUP there, icacls finds no such user, and every start warned (auth.key_acl_failed) without limiting the folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { prepareKeysDir, readKeyFile, writeKeyFile } from '../src/auth/key-folder';
import { setLogSinksForTest } from '../src/util/log';
import { tempDir } from './temp-dir';

const WIN = process.platform === 'win32';
const icacls = (...args: string[]) => execFileSync(join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'icacls.exe'), args, { stdio: 'pipe' });

/** Who may do what, as SDDL entries like `A;OICI;FA;;;S-1-…` — the words icacls prints are in the language of the PC, these are not */
function entries(dir: string, file: string): string[] {
  const out = join(tempDir('key-folder-sddl-'), 'acl.txt');
  icacls(join(dir, file), '/save', out);
  const sddl = readFileSync(out, 'utf16le');
  return [...sddl.slice(sddl.indexOf('D:')).matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!);
}

/** prepareKeysDir() with the lines it logs */
async function prepare(env: NodeJS.ProcessEnv): Promise<string[]> {
  const lines: string[] = [];
  const keep = (line: string) => void lines.push(line);
  const restore = setLogSinksForTest({ out: keep, err: keep });
  try {
    await prepareKeysDir(env);
  } finally {
    restore();
  }
  return lines;
}

/** Every start leaves the folder and the files in it to one user, without a warning · `root` = a folder everyone may read */
async function limits(root: string, name: string, env: NodeJS.ProcessEnv): Promise<void> {
  const dir = join(root, name);
  env = { ...env, HUB_KEYS_DIR: dir };
  for (const start of ['first', 'second']) {
    assert.deepEqual(await prepare(env), [], `${name}: no warning at the ${start} start`);
    writeKeyFile('some.key', 'secret', env);
    assert.equal(readKeyFile('some.key', env)?.toString(), 'secret', 'the hub itself can');
    const [folder, file] = [entries(root, name), entries(dir, 'some.key')];
    assert.equal(folder.length, 1, `${name}: ${folder.join(' ')}`);
    assert.match(folder[0]!, /^A;OICI;FA;;;/);
    assert.equal(file.length, 1, `${name}: ${file.join(' ')}`);
    assert.match(file[0]!, /^A;ID;FA;;;/);
    assert.equal(file[0]!.split(';').at(-1), folder[0]!.split(';').at(-1), 'the file inherits it');
  }
}

function openRoot(): string {
  const root = tempDir('key-folder-');
  icacls(root, '/grant', '*S-1-1-0:(OI)(CI)R'); // everyone may read what is made in here
  return root;
}

test('Windows — only the user of the hub can open the folder, whatever USERDOMAIN says', { skip: !WIN }, async () => {
  const root = openRoot();
  await limits(root, 'as-it-is', process.env);
  await limits(root, 'over-ssh', { ...process.env, USERDOMAIN: 'WORKGROUP' });
  await limits(root, 'not-set', { ...process.env, USERDOMAIN: undefined });
});

test('Windows — the tools are those of Windows, not what PATH finds first (Git Bash has a whoami of its own)', { skip: !WIN }, async () => {
  const root = openRoot();
  const old = process.env['PATH'];
  process.env['PATH'] = tempDir('key-folder-path-');
  try {
    await limits(root, 'no-path', process.env);
  } finally {
    process.env['PATH'] = old;
  }
});

test('Linux · macOS — 0700, also for a folder that was open before', { skip: WIN }, async () => {
  const dir = join(tempDir('key-folder-'), 'keys');
  mkdirSync(dir);
  chmodSync(dir, 0o755);
  assert.deepEqual(await prepare({ ...process.env, HUB_KEYS_DIR: dir }), []);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(statSync(writeKeyFile('some.key', 'secret', { HUB_KEYS_DIR: dir })).mode & 0o777, 0o600);
});
