// computeFreshnessBatch must be byte-for-byte equivalent to calling computeFreshness() +
// commitsSince() per item — it only removes redundant git spawns (hoisted HEAD/isGitRepo,
// per-anchor memo, diff-skip when anchor==HEAD). This test pins that equivalence across
// every freshness state, plus the standalone states. No DB needed — pure git.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { computeFreshness, commitsSince, computeFreshnessBatch, revParse } from '../src/git/freshness';

function runGit(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}
function commitAll(dir: string, msg: string): string {
  runGit(dir, ['add', '-A']);
  runGit(dir, ['-c', 'user.email=t@t.local', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', msg]);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

let repo: string;
let C1 = '';
let C2 = '';
let C3 = '';

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'fgbatch-'));
  runGit(repo, ['init', '-q']);
  writeFileSync(join(repo, 'a.ts'), 'export const a = 1;\n');
  writeFileSync(join(repo, 'b.ts'), 'export const b = 1;\n');
  C1 = commitAll(repo, 'c1');
  writeFileSync(join(repo, 'a.ts'), 'export const a = 2;\n'); // touch a.ts only
  C2 = commitAll(repo, 'c2'); // HEAD = C2
  writeFileSync(join(repo, 'c.ts'), 'export const c = 1;\n');
  C3 = commitAll(repo, 'c3'); // C3 is a child of C2
  runGit(repo, ['reset', '--hard', C2]); // HEAD back to C2 → C3 exists but is off-branch (diverged)
});

after(() => {
  try {
    if (repo) rmSync(repo, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('computeFreshnessBatch ≡ per-item computeFreshness + commitsSince', () => {
  test('matches every freshness state item-by-item', async () => {
    const BAD = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
    const items = [
      { anchor: C2, keyFiles: ['a.ts'] }, // fresh @ HEAD (anchor == HEAD → diff skipped)
      { anchor: C1, keyFiles: ['a.ts'] }, // drift (a.ts changed C1→C2)
      { anchor: C1, keyFiles: ['b.ts'] }, // fresh-behind (diff runs, empty → fresh)
      { anchor: C1, keyFiles: [] }, // no watched files → fresh
      { anchor: C3, keyFiles: ['a.ts'] }, // diverged (C3 off-branch)
      { anchor: BAD, keyFiles: ['a.ts'] }, // bad_anchor
    ];

    const batch = (await computeFreshnessBatch(repo, items));
    assert.equal(batch.length, items.length);

    // 1) exact equivalence with the per-item functions
    for (const [i, it] of items.entries()) {
      assert.deepEqual(batch[i].freshness, (await computeFreshness(repo, it.anchor, it.keyFiles)), `freshness[${i}]`);
      assert.equal(batch[i].commitsSince, (await commitsSince(repo, it.anchor)), `commitsSince[${i}]`);
    }

    // 2) explicit states (guards against both sides being wrong the same way)
    assert.equal(batch[0].freshness.state, 'fresh');
    assert.equal(batch[0].commitsSince, 0);
    assert.equal(batch[1].freshness.state, 'drift');
    assert.ok(batch[1].freshness.state === 'drift' && batch[1].freshness.changed.includes('a.ts'));
    assert.equal(batch[1].commitsSince, 1);
    assert.equal(batch[2].freshness.state, 'fresh'); // b.ts unchanged despite 1 commit
    assert.equal(batch[2].commitsSince, 1);
    assert.equal(batch[3].freshness.state, 'fresh');
    assert.equal(batch[4].freshness.state, 'diverged');
    assert.equal(batch[5].freshness.state, 'bad_anchor');
    assert.equal(batch[5].commitsSince, null);
  });

  test('null repo → all no_repo (matches computeFreshness(null,…))', async () => {
    const items = [{ anchor: C1, keyFiles: ['a.ts'] }, { anchor: C2, keyFiles: [] }];
    const batch = (await computeFreshnessBatch(null, items));
    assert.equal(batch.length, 2);
    for (const r of batch) {
      assert.deepEqual(r.freshness, { state: 'no_repo' });
      assert.equal(r.commitsSince, null);
    }
  });

  test('non-repo path → no_repo', async () => {
    const batch = (await computeFreshnessBatch(join(tmpdir(), 'definitely-not-a-git-repo-xyz'), [{ anchor: C1, keyFiles: [] }]));
    assert.equal(batch[0].freshness.state, 'no_repo');
  });

  test('empty item list → empty result', async () => {
    assert.deepEqual((await computeFreshnessBatch(repo, [])), []);
  });
});

// The `ref` arg lets freshness measure against a branch tip instead of HEAD (0014 branch-field).
// A dev-branch anchor is "diverged" vs the mirror's default HEAD but "fresh" vs refs/heads/dev —
// the exact Q3/proj_x case. HEAD-basis behavior must be byte-identical (default ref='HEAD').
describe('computeFreshness with a branch ref (freshness basis override)', () => {
  let brepo = '';
  let def = ''; // default branch name (master|main — git version dependent)
  let base = ''; // tip of the default branch
  let devTip = ''; // tip of dev, one commit ahead of base and OFF the default branch

  before(() => {
    brepo = mkdtempSync(join(tmpdir(), 'fgbranch-'));
    runGit(brepo, ['init', '-q']);
    writeFileSync(join(brepo, 'a.ts'), 'export const a = 1;\n');
    base = commitAll(brepo, 'base');
    def = runGit(brepo, ['rev-parse', '--abbrev-ref', 'HEAD']);
    runGit(brepo, ['checkout', '-q', '-b', 'dev']);
    writeFileSync(join(brepo, 'a.ts'), 'export const a = 2;\n');
    devTip = commitAll(brepo, 'dev-work');
    runGit(brepo, ['checkout', '-q', def]); // HEAD back to the default branch (= base)
  });
  after(() => {
    try {
      if (brepo) rmSync(brepo, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('dev-branch anchor: diverged vs HEAD(default), fresh vs refs/heads/dev', async () => {
    assert.equal((await computeFreshness(brepo, devTip, ['a.ts'])).state, 'diverged'); // default ref = HEAD
    assert.equal((await computeFreshness(brepo, devTip, ['a.ts'], 'HEAD')).state, 'diverged');
    assert.equal((await computeFreshness(brepo, devTip, ['a.ts'], 'refs/heads/dev')).state, 'fresh');
  });

  test('base anchor drifts vs dev (a.ts changed); commitsSince counts against the ref', async () => {
    const f = (await computeFreshness(brepo, base, ['a.ts'], 'refs/heads/dev'));
    assert.equal(f.state, 'drift');
    assert.ok(f.state === 'drift' && f.changed.includes('a.ts'));
    assert.equal((await commitsSince(brepo, base, 'refs/heads/dev')), 1);
    assert.equal((await commitsSince(brepo, base, 'HEAD')), 0, 'base == default HEAD → 0 on the HEAD basis');
  });

  test('batch with a branch ref ≡ per-item computeFreshness(...,ref)', async () => {
    const items = [
      { anchor: devTip, keyFiles: ['a.ts'] }, // fresh @ dev tip
      { anchor: base, keyFiles: ['a.ts'] }, // drift base→dev
      { anchor: base, keyFiles: [] }, // fresh (no watched files)
    ];
    const batch = (await computeFreshnessBatch(brepo, items, 'refs/heads/dev'));
    for (const [i, it] of items.entries()) {
      assert.deepEqual(batch[i].freshness, (await computeFreshness(brepo, it.anchor, it.keyFiles, 'refs/heads/dev')), `item ${i}`);
      assert.equal(batch[i].commitsSince, (await commitsSince(brepo, it.anchor, 'refs/heads/dev')), `commitsSince ${i}`);
    }
    assert.equal(batch[0].freshness.state, 'fresh');
    assert.equal(batch[1].freshness.state, 'drift');
    assert.equal(batch[2].freshness.state, 'fresh');
  });

  test('an unresolvable branch ref → no_repo (single + batch); HEAD path unaffected', async () => {
    assert.equal((await computeFreshness(brepo, base, ['a.ts'], 'refs/heads/does-not-exist')).state, 'no_repo');
    const batch = (await computeFreshnessBatch(brepo, [{ anchor: base, keyFiles: ['a.ts'] }], 'refs/heads/does-not-exist'));
    assert.equal(batch[0].freshness.state, 'no_repo');
    assert.equal(batch[0].commitsSince, null);
    assert.equal((await computeFreshness(brepo, base, ['a.ts'])).state, 'fresh', 'HEAD basis still resolves base as fresh');
  });
});

// B: freshness distinguishes "watched file unchanged" (→ fresh) from "watched path absent at tip"
// (→ moved) — a moved/renamed/deleted file, a typo, or a symbol crammed into the path like
// "foo.ts:bar". That last case used to read as a silent 🟢 fresh (git diff returns empty for a path
// that matches nothing). Batch must stay byte-identical to per-item computeFreshness for these too.
describe('computeFreshness — moved (watched path absent at tip)', () => {
  let mrepo = '';
  let A0 = ''; // anchor: a.ts, dir/inner.ts, gone.ts
  let A1 = ''; // tip:   a.ts changed, gone.ts deleted, dir/inner.ts unchanged

  before(() => {
    mrepo = mkdtempSync(join(tmpdir(), 'fgmoved-'));
    runGit(mrepo, ['init', '-q']);
    writeFileSync(join(mrepo, 'a.ts'), 'export const a = 1;\n');
    mkdirSync(join(mrepo, 'dir'));
    writeFileSync(join(mrepo, 'dir', 'inner.ts'), 'export const inner = 1;\n');
    writeFileSync(join(mrepo, 'gone.ts'), 'export const gone = 1;\n');
    A0 = commitAll(mrepo, 'a0');
    writeFileSync(join(mrepo, 'a.ts'), 'export const a = 2;\n'); // change a.ts
    rmSync(join(mrepo, 'gone.ts')); // delete gone.ts (commitAll's `add -A` stages the deletion)
    A1 = commitAll(mrepo, 'a1'); // HEAD = A1
  });
  after(() => {
    try {
      if (mrepo) rmSync(mrepo, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('present+unchanged → fresh; present+changed → drift', async () => {
    assert.equal((await computeFreshness(mrepo, A0, ['dir/inner.ts'])).state, 'fresh');
    const d = (await computeFreshness(mrepo, A0, ['a.ts']));
    assert.equal(d.state, 'drift');
    assert.ok(d.state === 'drift' && d.changed.includes('a.ts'));
  });

  test('a watched file deleted before the tip → moved (missing, not drift)', async () => {
    const f = (await computeFreshness(mrepo, A0, ['gone.ts']));
    assert.equal(f.state, 'moved');
    assert.ok(f.state === 'moved' && f.missing.includes('gone.ts') && f.changed.length === 0);
  });

  test('a typo / symbol-in-path watched path → moved (the silent-fresh footgun)', async () => {
    assert.equal((await computeFreshness(mrepo, A0, ['nope.ts'])).state, 'moved');
    assert.equal((await computeFreshness(mrepo, A0, ['a.ts:someSymbol'])).state, 'moved');
  });

  test('a directory watch (present) is NOT moved', async () => {
    assert.equal((await computeFreshness(mrepo, A0, ['dir'])).state, 'fresh'); // dir tracked, unchanged
    assert.equal((await computeFreshness(mrepo, A0, ['dir/'])).state, 'fresh'); // trailing slash tolerated
  });

  test('missing + surviving-changed → moved carries both, in key_files order', async () => {
    const f = (await computeFreshness(mrepo, A0, ['a.ts', 'gone.ts']));
    assert.equal(f.state, 'moved');
    assert.ok(f.state === 'moved');
    assert.deepEqual(f.missing, ['gone.ts']);
    assert.deepEqual(f.changed, ['a.ts']);
  });

  test('batch ≡ per-item computeFreshness across moved/fresh/drift (incl. count-0 typo)', async () => {
    const items = [
      { anchor: A0, keyFiles: ['dir/inner.ts'] }, // fresh
      { anchor: A0, keyFiles: ['a.ts'] }, // drift
      { anchor: A0, keyFiles: ['gone.ts'] }, // moved (deleted)
      { anchor: A0, keyFiles: ['nope.ts'] }, // moved (typo)
      { anchor: A0, keyFiles: ['a.ts', 'gone.ts'] }, // moved + surviving changed
      { anchor: A0, keyFiles: ['dir'] }, // fresh (directory)
      { anchor: A1, keyFiles: ['nope.ts'] }, // moved even at anchor == tip (count 0)
    ];
    const batch = (await computeFreshnessBatch(mrepo, items));
    for (const [i, it] of items.entries()) {
      assert.deepEqual(batch[i].freshness, (await computeFreshness(mrepo, it.anchor, it.keyFiles)), `item ${i}`);
      assert.equal(batch[i].commitsSince, (await commitsSince(mrepo, it.anchor)), `commitsSince ${i}`);
    }
    assert.equal(batch[6].freshness.state, 'moved', 'typo path is moved even when anchor == tip (count 0)');
    assert.equal(batch[6].commitsSince, 0);
  });
});

// Review fix: git `diff --name-only` octal-quotes non-ASCII paths by default (core.quotePath), so a
// changed non-ASCII key_file would miss the raw `changed` intersection and mis-report as fresh. The
// diff uses -z (raw, unquoted) to match treePresence + key_files. Without the fix this reads 'fresh'.
describe('computeFreshness — non-ASCII key_file paths (quotePath)', () => {
  let nrepo = '';
  let N0 = '';
  before(() => {
    nrepo = mkdtempSync(join(tmpdir(), 'fgnonascii-'));
    runGit(nrepo, ['init', '-q']);
    writeFileSync(join(nrepo, '한글.ts'), 'export const x = 1;\n');
    N0 = commitAll(nrepo, 'n0');
    writeFileSync(join(nrepo, '한글.ts'), 'export const x = 2;\n');
    commitAll(nrepo, 'n1'); // 한글.ts changed
  });
  after(() => {
    try {
      if (nrepo) rmSync(nrepo, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('a changed non-ASCII key_file → drift, not a silent fresh', async () => {
    const f = (await computeFreshness(nrepo, N0, ['한글.ts']));
    assert.equal(f.state, 'drift');
    assert.ok(f.state === 'drift' && f.changed.includes('한글.ts'));
  });

  test('batch ≡ single for the non-ASCII path', async () => {
    const b = (await computeFreshnessBatch(nrepo, [{ anchor: N0, keyFiles: ['한글.ts'] }]));
    assert.deepEqual(b[0].freshness, (await computeFreshness(nrepo, N0, ['한글.ts'])));
  });
});

// revParse resolves a ref to a commit SHA for verify_feature_guide's HEAD default. It MUST return null
// (not the echoed ref) on a bad ref — plain `git rev-parse <bad>` prints the input to stdout, so the
// --verify guard is what keeps a bogus ref from becoming a stored verified_at.
describe('revParse (ref → commit SHA, --verify guard)', () => {
  test('HEAD → 40-hex SHA; bad/absent refs → null (not the echoed ref); null repo → null', async () => {
    const sha = (await revParse(repo, 'HEAD'));
    assert.match(sha ?? '', /^[0-9a-f]{40}$/, 'HEAD resolves to a full SHA');
    assert.equal((await revParse(repo, 'refs/heads/no-such-branch')), null, 'absent branch → null');
    assert.equal((await revParse(repo, 'totally-bogus-ref')), null, 'a bogus ref → null (plain rev-parse would echo it)');
    assert.equal((await revParse(null, 'HEAD')), null, 'null repo → null');
  });
});
