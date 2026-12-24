// Temporary folders for tests: tempDir() makes one and removes it when the test's process ends — also when a test failed.
//
// A bare mkdtemp stays for ever unless the file removes it itself, and many did not: every run left dozens of folders in the temporary
// folder of whoever ran it. An after() hook that removes the folder earlier is still fine.
//
// Windows does not delete a folder with an open file in it: close what keeps one open with beforeCleanup() (setup-testdb.ts does it
// for the hub's own database connection). A process that is killed cannot clean up.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dirs: string[] = [];
const closers: (() => void)[] = [];

/** A new empty folder, gone when this process ends. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** Runs when the process ends, before the folders are removed. */
export function beforeCleanup(close: () => void): void {
  closers.push(close);
}

/** The result of a test must not depend on its clean-up. */
function quietly(fn: () => void): void {
  try {
    fn();
  } catch {
    // already closed or gone, or another process still holds a file
  }
}

process.on('exit', () => {
  for (const close of closers) quietly(close);
  for (const dir of dirs) quietly(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }));
});
