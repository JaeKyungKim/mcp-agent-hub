// Feature Guide Repo registry — register / sync + the set_feature_guide AUTO-PATCH path.
//
// A throwaway "remote" repo stands in for a repo on another machine; the hub mirror-clones it
// into a temp FEATURE_GUIDE_CLONES_DIR. The key case: an anchor that was just pushed to the
// remote is missing from the hub's stale mirror, and set_feature_guide auto-fetches once and
// succeeds — i.e. the flow collapses to "push → set_feature_guide".
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetFeatureGuide } from '../src/tools/feature-guide/write';
import { registerSetFeatureGuideAnchor, registerVerifyFeatureGuide } from '../src/tools/feature-guide/patch';
import { registerGetFeatureGuide } from '../src/tools/feature-guide/read';
import { registerRegisterFeatureGuideRepo, registerSyncFeatureGuideRepo, registerSetFeatureGuideRepoBranch } from '../src/tools/feature-guide-repos';
import { allowLocalRemotesForTest, cloneDirFor, upsertRepo, resolveWorkspaceRepo, resolveWorkspaceRepoRef, ensureCloneAndFetch } from '../src/feature-guides/repo-registry';
import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';
import type { FastifyInstance } from 'fastify';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetFeatureGuide,
  registerSetFeatureGuideAnchor,
  registerVerifyFeatureGuide,
  registerGetFeatureGuide,
  registerRegisterFeatureGuideRepo,
  registerSyncFeatureGuideRepo,
  registerSetFeatureGuideRepoBranch,
]);

// Build a throwaway "remote" with a default branch + a `dev` branch one commit ahead. Returns the
// two tips. Mirror-clones (bare --mirror) capture EVERY branch, so freshness can target dev.
function makeRemoteWithDevBranch(prefix: string): { dir: string; base: string; devTip: string } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  runGit(dir, ['init', '-q']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n');
  const base = commitAll(dir, 'base');
  const def = runGit(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  runGit(dir, ['checkout', '-q', '-b', 'dev']);
  writeFileSync(join(dir, 'a.ts'), 'export const a = 2;\n');
  const devTip = commitAll(dir, 'dev-work');
  runGit(dir, ['checkout', '-q', def]); // remote HEAD → default branch, so the mirror HEAD = default
  return { dir, base, devTip };
}

function runGit(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}
function commitAll(dir: string, msg: string): string {
  runGit(dir, ['add', '-A']);
  runGit(dir, ['-c', 'user.email=t@t.local', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', msg]);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

const WS = 'repows';
let remoteDir = '';
let clonesDir = '';
let C1 = '';
let C2 = '';
// 이 파일의 "원격"은 임시 로컬 bare repo 다 — 허브는 https · ssh · git · scp 꼴만 받으므로(11-12 · #2211 중-14) 시험 스위치로만 로컬을 연다
// (운영 env 스위치 없음 · 시험은 test/feature-guide-repo-url.test.ts ④).
let restoreLocalRemotes: () => void = () => {};

before(async () => {
  restoreLocalRemotes = allowLocalRemotesForTest(true);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' }); // → repows-p-a

  // a "remote" repo the hub will mirror-clone (stands in for another laptop's repo)
  remoteDir = mkdtempSync(join(tmpdir(), 'fgrepo-remote-'));
  runGit(remoteDir, ['init', '-q']);
  writeFileSync(join(remoteDir, 'a.ts'), 'export const a = 1;\n');
  C1 = commitAll(remoteDir, 'c1');

  clonesDir = mkdtempSync(join(tmpdir(), 'fgrepo-clones-'));
  process.env.FEATURE_GUIDE_CLONES_DIR = clonesDir; // isolate hub clones to a temp dir
});

after(() => {
  restoreLocalRemotes();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    if (remoteDir) rmSync(remoteDir, { recursive: true, force: true });
    if (clonesDir) rmSync(clonesDir, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('feature guide repos — register / sync / auto-patch', () => {
  test('register mirror-clones the remote and enables set_feature_guide', async () => {
    const reg = await call('register_feature_guide_repo', { workspace: WS, remote_url: remoteDir, from_agent_id: 'repows-p-a' });
    assert.equal(reg.registered, true);
    assert.ok(reg.initial_sync && reg.initial_sync.action === 'cloned', `expected initial clone, got ${JSON.stringify(reg.initial_sync)}`);

    // set now passes the hard gate — C1 is present in the fresh mirror
    const set = await call('set_feature_guide', {
      workspace: WS, feature_key: 'x', summary: 's', key_files: [{ path: 'a.ts' }], anchor_commit: C1, from_agent_id: 'repows-p-a',
    });
    assert.equal(set.action, 'created');
    assert.equal(set.freshness, 'fresh');
  });

  test('AUTO-PATCH: a just-pushed anchor missing from the stale mirror triggers an auto-fetch', async () => {
    // advance the remote (dev pushes a new commit) — the hub mirror is now stale / lacks C2
    writeFileSync(join(remoteDir, 'a.ts'), 'export const a = 2;\n');
    C2 = commitAll(remoteDir, 'c2');

    const set = await call('set_feature_guide', {
      workspace: WS, feature_key: 'y', summary: 's', key_files: [{ path: 'a.ts' }], anchor_commit: C2, from_agent_id: 'repows-p-a',
    });
    assert.ok(!set.error, `expected success via auto-fetch, got: ${set.error}`);
    assert.equal(set.action, 'created');
    assert.equal(set.freshness, 'fresh', 'C2 == mirror HEAD after auto-fetch');
  });

  test('bad anchor: still absent after auto-fetch → bad_anchor', async () => {
    const set = await call('set_feature_guide', {
      workspace: WS, feature_key: 'z', summary: 's', key_files: [{ path: 'a.ts' }],
      anchor_commit: '1234567890abcdef1234567890abcdef12345678', from_agent_id: 'repows-p-a',
    });
    assert.equal(set.gate, 'bad_anchor');
    assert.ok(set.error);
  });

  test('sync fetches on demand and returns HEAD', async () => {
    const s = await call('sync_feature_guide_repo', { workspace: WS, from_agent_id: 'repows-p-a' });
    assert.ok(!s.error, s.error);
    assert.ok(s.action === 'fetched' || s.action === 'cloned');
    assert.ok(typeof s.head === 'string' && s.head.length > 0);
  });

  test('register rejects a non-git URL', async () => {
    const r = await call('register_feature_guide_repo', { workspace: WS, remote_url: 'not a url' });
    assert.ok(r.error);
  });

  test('sync without a registered repo errors', async () => {
    const r = await call('sync_feature_guide_repo', { workspace: 'never-registered' });
    assert.ok(r.error);
  });
});

// Change detection (fetch 전후 HEAD 비교) + the REST sync surface that the hub-ui 동기화 button calls.
// Reuses the same registered mirror (WS) — the earlier tests leave it fetched to the latest remote commit.
describe('feature guide repos — sync change-detection + REST', () => {
  let app: FastifyInstance;
  before(async () => {
    app = await buildApiApp();
    await app.ready();
  });
  after(async () => {
    await app?.close();
  });

  test('MCP sync: changed=false when the mirror is already current', async () => {
    const s = await call('sync_feature_guide_repo', { workspace: WS, from_agent_id: 'repows-p-a' });
    assert.equal(s.changed, false, 'no new remote commit → no change');
    assert.equal(s.new_commits, 0);
  });

  test('MCP sync: changed=true + new_commits when the remote advances', async () => {
    writeFileSync(join(remoteDir, 'a.ts'), 'export const a = 3;\n');
    commitAll(remoteDir, 'c3');
    const s = await call('sync_feature_guide_repo', { workspace: WS, from_agent_id: 'repows-p-a' });
    assert.equal(s.changed, true);
    assert.equal(s.new_commits, 1);
    assert.ok(s.previous_head && s.head && s.previous_head !== s.head, 'HEAD moved');
  });

  test('REST GET repo status → registered + syncable', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guide-repo` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.registered, true);
    assert.equal(d.syncable, true);
    assert.equal(typeof d.remoteUrl, 'string');
  });

  test('REST POST sync → no change on a repeat', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS}/feature-guide-repo/sync` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.ok, true);
    assert.equal(d.changed, false);
    assert.equal(d.newCommits, 0);
  });

  test('REST POST sync → reports change when the remote advances', async () => {
    writeFileSync(join(remoteDir, 'a.ts'), 'export const a = 4;\n');
    commitAll(remoteDir, 'c4');
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS}/feature-guide-repo/sync` });
    const d = res.json();
    assert.equal(d.changed, true);
    assert.equal(d.newCommits, 1);
    assert.ok(d.previousHead && d.head && d.previousHead !== d.head);
  });

  test('REST status + sync on an unregistered workspace → syncable:false', async () => {
    const g = await app.inject({ method: 'GET', url: `/workspaces/nope-ws/feature-guide-repo` });
    assert.equal(g.json().syncable, false);
    const p = await app.inject({ method: 'POST', url: `/workspaces/nope-ws/feature-guide-repo/sync` });
    assert.equal(p.json().syncable, false);
    assert.ok(p.json().reason);
  });
});

// (0013) Per-project keying: one workspace with two projects backed by DIFFERENT repos. The
// default bucket (project="") backs any project without its own repo (2-tier fallback); a
// project WITH its own repo resolves that repo. Also exercises the Q2 re-clone bug fix
// (re-registering a bucket with a new URL actually switches the mirror).
describe('feature guide repos — per-project keying + re-clone (0013)', () => {
  const WS2 = 'multirepo';
  let remoteA = ''; // workspace default repo (project="")
  let remoteB = ''; // projB-specific repo
  let remoteC = ''; // projB re-registered target (Q2) — kept alive for later tests, cleaned in after()
  let A1 = '';
  let B1 = '';

  before(async () => {
    await call('register_agent', { workspace: WS2, project: 'projA', laptop: 'a' }); // → multirepo-projA-a
    await call('register_agent', { workspace: WS2, project: 'projB', laptop: 'a' }); // → multirepo-projB-a

    remoteA = mkdtempSync(join(tmpdir(), 'fgrepo-A-'));
    runGit(remoteA, ['init', '-q']);
    writeFileSync(join(remoteA, 'a.ts'), 'export const a = 1;\n');
    A1 = commitAll(remoteA, 'A1');

    remoteB = mkdtempSync(join(tmpdir(), 'fgrepo-B-'));
    runGit(remoteB, ['init', '-q']);
    writeFileSync(join(remoteB, 'b.ts'), 'export const b = 1;\n');
    B1 = commitAll(remoteB, 'B1');
  });
  after(() => {
    try {
      if (remoteA) rmSync(remoteA, { recursive: true, force: true });
      if (remoteB) rmSync(remoteB, { recursive: true, force: true });
      if (remoteC) rmSync(remoteC, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('cloneDirFor: project="" keeps <ws>.git; a named project gets <ws>__<project>.git', async () => {
    assert.ok(cloneDirFor('multirepo', '').endsWith('multirepo.git'), 'default bucket reuses the legacy path');
    assert.ok(cloneDirFor('multirepo', 'projB').endsWith('multirepo__projB.git'), 'project bucket is distinct');
    assert.notEqual(cloneDirFor('multirepo', ''), cloneDirFor('multirepo', 'projB'));
  });

  test('default repo backs projA (fallback); a project-specific repo backs projB', async () => {
    const ra = await call('register_feature_guide_repo', { workspace: WS2, remote_url: remoteA, from_agent_id: 'multirepo-projA-a' });
    assert.equal(ra.registered, true);
    assert.equal(ra.project, '', 'omitted project → workspace default bucket');

    const rb = await call('register_feature_guide_repo', { workspace: WS2, project: 'projB', remote_url: remoteB, from_agent_id: 'multirepo-projB-a' });
    assert.equal(rb.registered, true);
    assert.equal(rb.project, 'projB');

    // projA has no dedicated repo → resolves the (ws,"") default where A1 lives.
    const gA = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'fa', summary: 's', key_files: [{ path: 'a.ts' }], anchor_commit: A1, from_agent_id: 'multirepo-projA-a',
    });
    assert.equal(gA.action, 'created');
    assert.equal(gA.freshness, 'fresh', 'projA resolves the (ws,"") default mirror via fallback');

    // projB resolves ITS OWN mirror where B1 lives.
    const gB = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'fb', summary: 's', key_files: [{ path: 'b.ts' }], anchor_commit: B1, from_agent_id: 'multirepo-projB-a',
    });
    assert.equal(gB.action, 'created');
    assert.equal(gB.freshness, 'fresh', 'projB resolves its own mirror where B1 exists');
  });

  test('cross-repo isolation: projB anchor is NOT reachable from the projA default repo', async () => {
    const bad = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'fx', summary: 's', key_files: [{ path: 'b.ts' }], anchor_commit: B1, from_agent_id: 'multirepo-projA-a',
    });
    assert.equal(bad.gate, 'bad_anchor', 'B1 lives in remoteB, not the projA default remoteA');
  });

  // Review HIGH #1: a cross-project EDIT must validate the anchor against the STORED project's repo
  // (what reads resolve), not the editor's — else a validly-passing write silently flips to red on read.
  test('cross-project edit validates against the STORED project repo, not the editor project', async () => {
    // projB creates 'shared' — anchor B1 lives in projB's remoteB, stored project=projB.
    const create = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'shared', summary: 's', key_files: [{ path: 'b.ts' }], anchor_commit: B1, from_agent_id: 'multirepo-projB-a',
    });
    assert.equal(create.action, 'created');
    assert.equal(create.project, 'projB');

    // a projA agent edits the SAME guide with A1 (exists ONLY in projA's default remoteA). The gate
    // must resolve projB's repo (remoteB) where A1 is absent → REJECT, not store-then-flip-to-red.
    const crossBad = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'shared', summary: 's2', key_files: [{ path: 'b.ts' }], anchor_commit: A1, from_agent_id: 'multirepo-projA-a',
    });
    assert.equal(crossBad.gate, 'bad_anchor', 'gate resolves the stored projB repo → A1 absent → rejected');

    // re-anchoring to a projB-valid commit (B1) succeeds AND reads stay fresh — gate and read agree.
    const crossOk = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'shared', summary: 's3', key_files: [{ path: 'b.ts' }], anchor_commit: B1, from_agent_id: 'multirepo-projA-a',
    });
    assert.equal(crossOk.action, 'updated');
    assert.equal(crossOk.project, 'projB', 'stored project preserved as the original author projB');
    const read = await call('get_feature_guide', { workspace: WS2, feature_key: 'shared' });
    assert.equal(read.freshness.state, 'fresh', 'read resolves projB repo (remoteB) where B1 exists — consistent with the gate');
  });

  // Review HIGH #2: after a URL re-registration nulls localPath, reads must NOT trust a stale clone
  // still on disk — resolveWorkspaceRepo returns null (no_repo) until a verified re-sync re-sets localPath.
  test('stale clone is not trusted on read after a URL re-registration (localPath invalidation)', async () => {
    // clone a fresh bucket so a valid git dir exists on disk with localPath set.
    const reg = await call('register_feature_guide_repo', { workspace: WS2, project: 'projFixB', remote_url: remoteB, from_agent_id: 'multirepo-projB-a' });
    assert.equal(reg.registered, true);
    assert.equal((await resolveWorkspaceRepo(WS2, 'projFixB')), cloneDirFor(WS2, 'projFixB'), 'cloned + localPath set → resolves the mirror');

    // re-point the URL WITHOUT syncing (upsertRepo nulls localPath; the old clone dir stays on disk).
    upsertRepo(WS2, 'projFixB', 'file:///bogus-not-yet-synced.git');
    assert.equal((await resolveWorkspaceRepo(WS2, 'projFixB')), null, 'localPath nulled → stale on-disk clone is NOT trusted');
  });

  test('sync targets the resolved bucket; projA falls back to the workspace default', async () => {
    // projB → its own mirror (remoteB, still alive here — the Q2 re-clone test runs AFTER this).
    const sb = await call('sync_feature_guide_repo', { workspace: WS2, project: 'projB', from_agent_id: 'multirepo-projB-a' });
    assert.ok(!sb.error, sb.error);
    assert.equal(sb.project, 'projB');

    const sa = await call('sync_feature_guide_repo', { workspace: WS2, project: 'projA', from_agent_id: 'multirepo-projA-a' });
    assert.ok(!sa.error, sa.error);
    assert.equal(sa.project, '', 'projA has no dedicated repo → falls back to the (ws,"") default bucket');
  });

  test('Q2 re-clone: re-registering projB with a NEW url switches the mirror', async () => {
    remoteC = mkdtempSync(join(tmpdir(), 'fgrepo-C-')); // describe-scoped → cleaned in after()
    runGit(remoteC, ['init', '-q']);
    writeFileSync(join(remoteC, 'c.ts'), 'export const c = 1;\n');
    const C1 = commitAll(remoteC, 'C1');

    const re = await call('register_feature_guide_repo', { workspace: WS2, project: 'projB', remote_url: remoteC, from_agent_id: 'multirepo-projB-a' });
    assert.equal(re.registered, true);

    // the mirror must now serve C1 (new remote)…
    const gC = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'fc', summary: 's', key_files: [{ path: 'c.ts' }], anchor_commit: C1, from_agent_id: 'multirepo-projB-a',
    });
    assert.equal(gC.action, 'created');
    assert.equal(gC.freshness, 'fresh', 'mirror switched to remoteC (Q2 fix: origin mismatch → re-clone)');

    // …and B1 (old remote) must be GONE — proving it re-cloned, not just fetched the stale mirror.
    const stale = await call('set_feature_guide', {
      workspace: WS2, feature_key: 'fb2', summary: 's', key_files: [{ path: 'b.ts' }], anchor_commit: B1, from_agent_id: 'multirepo-projB-a',
    });
    assert.equal(stale.gate, 'bad_anchor', 'old anchor B1 absent after re-clone to remoteC');
  });
});

// hub-ui repo-management REST surface: POST register/change (session-gated — login stage 3 ② B removed the HUB_TOKEN key gate) + GET repos[] + per-project sync.
describe('feature guide repos — REST repo-management (register/change · HUB_TOKEN ignored)', () => {
  let app: FastifyInstance;
  const WS3 = 'restrepo';
  let remR = ''; // default-bucket repo
  let remR2 = ''; // a second repo for the "change URL" case
  let R1 = '';

  before(async () => {
    app = await buildApiApp();
    await app.ready();
    await call('register_agent', { workspace: WS3, project: 'p', laptop: 'a' });
    remR = mkdtempSync(join(tmpdir(), 'fgrepo-restR-'));
    runGit(remR, ['init', '-q']);
    writeFileSync(join(remR, 'r.ts'), 'export const r = 1;\n');
    R1 = commitAll(remR, 'R1');
    remR2 = mkdtempSync(join(tmpdir(), 'fgrepo-restR2-'));
    runGit(remR2, ['init', '-q']);
    writeFileSync(join(remR2, 's.ts'), 'export const s = 1;\n');
    commitAll(remR2, 'S1');
  });
  after(async () => {
    await app?.close();
    delete process.env.HUB_TOKEN; // safety: never leak the gate into later suites
    try {
      if (remR) rmSync(remR, { recursive: true, force: true });
      if (remR2) rmSync(remR2, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('POST register (default bucket) clones and shows up in GET repos[]', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo`, payload: { remoteUrl: remR } });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.ok, true);
    assert.equal(d.project, '');
    assert.equal(d.action, 'cloned');

    const g = (await app.inject({ method: 'GET', url: `/workspaces/${WS3}/feature-guide-repo` })).json();
    assert.ok(Array.isArray(g.repos));
    assert.ok(g.repos.some((r: { project: string; remoteUrl: string }) => r.project === '' && r.remoteUrl === remR));
  });

  test('POST register (project bucket) creates a DISTINCT bucket', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo`, payload: { remoteUrl: remR2, project: 'sub' } });
    assert.equal(res.json().ok, true);
    const g = (await app.inject({ method: 'GET', url: `/workspaces/${WS3}/feature-guide-repo` })).json();
    assert.equal(g.repos.length, 2, 'default + sub');
  });

  test('POST register with a NEW url switches the mirror (Q2 via REST)', async () => {
    // point 'sub' from remR2 → remR; the on-disk mirror must actually switch (origin-mismatch re-clone).
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo`, payload: { remoteUrl: remR, project: 'sub' } });
    assert.equal(res.json().ok, true);
    const dir = (await resolveWorkspaceRepo(WS3, 'sub'));
    assert.ok(dir, 'sub bucket resolves a mirror');
    // R1 (from remR) must be present now; the old remR2 commit must be gone.
    assert.doesNotThrow(() => execFileSync('git', ['-C', dir as string, 'cat-file', '-e', `${R1}^{commit}`]), 'R1 present after switch to remR');
  });

  test('POST register rejects a bad URL (400) and a missing workspace (404)', async () => {
    const bad = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo`, payload: { remoteUrl: 'not a url' } });
    assert.equal(bad.statusCode, 400);
    const nows = await app.inject({ method: 'POST', url: `/workspaces/nope-ws/feature-guide-repo`, payload: { remoteUrl: remR } });
    assert.equal(nows.statusCode, 404);
  });

  test('per-project sync targets the named bucket', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo/sync`, payload: { project: 'sub' } });
    const d = res.json();
    assert.equal(d.syncable, true);
    assert.equal(d.project, 'sub');
    assert.equal(d.ok, true);
  });

  // stage 3 ② B (11-23): the key gate is gone — the door is the human login session (REST gate · test/auth-gate.test.ts); this app is login mode off
  test('HUB_TOKEN is ignored: set or not, no key is needed (the session gate is the door)', async () => {
    process.env.HUB_TOKEN = 'sekret';
    try {
      const noTok = await app.inject({ method: 'POST', url: `/workspaces/${WS3}/feature-guide-repo`, payload: { remoteUrl: remR } });
      assert.equal(noTok.statusCode, 200);
      assert.equal(noTok.json().ok, true);
    } finally {
      delete process.env.HUB_TOKEN;
    }
  });
});

// (0014) Branch-field: freshness basis can be pinned to a branch instead of the mirror's default
// HEAD, WITHOUT re-cloning/re-registering (the bare --mirror already holds every branch). Exercises
// the proj_x/Q3 case: a dev-branch anchor that reads "diverged" on HEAD flips to "fresh" on dev.
describe('feature guide repos — freshness branch (0014, MCP)', () => {
  const WS4 = 'branchws';
  let rem = '';
  let devTip = '';

  before(async () => {
    await call('register_agent', { workspace: WS4, project: 'p', laptop: 'a' }); // → branchws-p-a
    const r = makeRemoteWithDevBranch('fgrepo-branch-');
    rem = r.dir;
    devTip = r.devTip;
  });
  after(() => {
    try {
      if (rem) rmSync(rem, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('a dev-branch anchor reads diverged on the default HEAD basis', async () => {
    const reg = await call('register_feature_guide_repo', { workspace: WS4, remote_url: rem, from_agent_id: 'branchws-p-a' });
    assert.equal(reg.registered, true);
    // the bare --mirror has refs/heads/dev, so the commit object exists → the write gate passes…
    const set = await call('set_feature_guide', {
      workspace: WS4, feature_key: 'g', summary: 's', key_files: [{ path: 'a.ts' }], anchor_commit: devTip, from_agent_id: 'branchws-p-a',
    });
    assert.equal(set.action, 'created');
    // …but devTip is off the default branch → diverged on the HEAD basis (the Q3 case).
    assert.equal(set.freshness, 'diverged');
    const read = await call('get_feature_guide', { workspace: WS4, feature_key: 'g' });
    assert.equal(read.freshness.state, 'diverged');
  });

  test('set_feature_guide_repo_branch=dev flips the SAME guide to fresh (no re-clone)', async () => {
    const b = await call('set_feature_guide_repo_branch', { workspace: WS4, branch: 'dev', from_agent_id: 'branchws-p-a' });
    assert.ok(!b.error, b.error);
    assert.equal(b.project, '', 'default bucket');
    assert.equal(b.basis, 'refs/heads/dev');
    const read = await call('get_feature_guide', { workspace: WS4, feature_key: 'g' });
    assert.equal(read.freshness.state, 'fresh', 'dev basis → the dev anchor is fresh');
    assert.ok(read.freshness_note.includes('기준 브랜치=dev'), 'note surfaces the branch basis');
    // C: a 🟢 fresh on a hub MIRROR still warns freshness is bounded by the last sync (unpushed /
    // un-synced remote commits are invisible) — the con1 "fresh 배지 오독" trap.
    assert.ok(read.freshness_note.includes('미러 기준'), 'mirror-backed note carries the sync-basis caveat');
    // the resolver reports the branch ref (what callers hand to freshness). Guide project 'p' has no
    // dedicated bucket → falls back to the (ws,'') default, which now carries branch=dev.
    const rr = (await resolveWorkspaceRepoRef(WS4, 'p'));
    assert.equal(rr.ref, 'refs/heads/dev');
    assert.equal(rr.branch, 'dev');
  });

  test('branch back to "" restores the HEAD basis (diverged again) — re-point only', async () => {
    const b = await call('set_feature_guide_repo_branch', { workspace: WS4, branch: '', from_agent_id: 'branchws-p-a' });
    assert.equal(b.basis, 'HEAD(미러 기본)');
    const read = await call('get_feature_guide', { workspace: WS4, feature_key: 'g' });
    assert.equal(read.freshness.state, 'diverged');
  });

  test('rejects a branch absent from the mirror (typo guard) and leaves the basis unchanged', async () => {
    const b = await call('set_feature_guide_repo_branch', { workspace: WS4, branch: 'ghost-xyz', from_agent_id: 'branchws-p-a' });
    assert.ok(b.error, 'absent branch rejected');
    const read = await call('get_feature_guide', { workspace: WS4, feature_key: 'g' });
    assert.equal(read.freshness.state, 'diverged', 'basis stayed HEAD (rejected write did not apply)');
  });

  test('branch-set on a project WITHOUT its own bucket is rejected (no default-bucket clobber)', async () => {
    // WS4 has only the (WS4,'') default bucket. Pinning a branch for an unregistered project must NOT
    // fall back and repoint the shared default — that would skew every SIBLING project's freshness.
    const b = await call('set_feature_guide_repo_branch', { workspace: WS4, project: 'other', branch: 'dev', from_agent_id: 'branchws-p-a' });
    assert.ok(b.error, 'no exact bucket for project=other → rejected (no fallback)');
    assert.equal((await resolveWorkspaceRepoRef(WS4, '')).branch, '', 'the default bucket branch stays unchanged');
  });

  test('branch on an unregistered workspace errors', async () => {
    const b = await call('set_feature_guide_repo_branch', { workspace: 'no-such-ws', branch: 'dev' });
    assert.ok(b.error);
  });
});

// hub-ui repo-management: PATCH branch (re-registration-free) + register branch param + repos[].branch.
describe('feature guide repos — REST branch (PATCH + register param · HUB_TOKEN ignored)', () => {
  let app: FastifyInstance;
  const WS5 = 'restbranch';
  let rem = '';
  let devTip = '';

  before(async () => {
    app = await buildApiApp();
    await app.ready();
    await call('register_agent', { workspace: WS5, project: 'p', laptop: 'a' }); // → restbranch-p-a
    const r = makeRemoteWithDevBranch('fgrepo-restbranch-');
    rem = r.dir;
    devTip = r.devTip;
  });
  after(async () => {
    await app?.close();
    delete process.env.HUB_TOKEN;
    try {
      if (rem) rmSync(rem, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('POST register with branch=dev pins the basis and shows on GET repos[]', async () => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS5}/feature-guide-repo`, payload: { remoteUrl: rem, branch: 'dev' } });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.ok, true);
    assert.equal(d.branch, 'dev');
    const g = (await app.inject({ method: 'GET', url: `/workspaces/${WS5}/feature-guide-repo` })).json();
    assert.ok(g.repos.some((r: { project: string; branch: string }) => r.project === '' && r.branch === 'dev'));
  });

  test('a dev-branch guide reads fresh under the dev basis (REST detail note)', async () => {
    const set = await call('set_feature_guide', {
      workspace: WS5, feature_key: 'rg', summary: 's', key_files: [{ path: 'a.ts' }], anchor_commit: devTip, from_agent_id: 'restbranch-p-a',
    });
    assert.equal(set.action, 'created');
    assert.equal(set.freshness, 'fresh', 'the set gate already uses the pinned dev basis');
    const d = (await app.inject({ method: 'GET', url: `/workspaces/${WS5}/feature-guides/rg` })).json();
    assert.equal(d.freshness.state, 'fresh');
    assert.ok(d.freshnessNote.includes('기준 브랜치=dev'));
  });

  test('PATCH branch="" → HEAD basis → diverged; PATCH dev → fresh again', async () => {
    const toHead = await app.inject({ method: 'PATCH', url: `/workspaces/${WS5}/feature-guide-repo/branch`, payload: { branch: '' } });
    assert.equal(toHead.statusCode, 200);
    assert.equal(toHead.json().basis, 'HEAD(미러 기본)');
    assert.equal((await app.inject({ method: 'GET', url: `/workspaces/${WS5}/feature-guides/rg` })).json().freshness.state, 'diverged');

    const toDev = await app.inject({ method: 'PATCH', url: `/workspaces/${WS5}/feature-guide-repo/branch`, payload: { branch: 'dev' } });
    assert.equal(toDev.json().ok, true);
    assert.equal((await app.inject({ method: 'GET', url: `/workspaces/${WS5}/feature-guides/rg` })).json().freshness.state, 'fresh');
  });

  test('PATCH rejects an absent branch (400) and an unregistered workspace (404)', async () => {
    const ghost = await app.inject({ method: 'PATCH', url: `/workspaces/${WS5}/feature-guide-repo/branch`, payload: { branch: 'ghost' } });
    assert.equal(ghost.statusCode, 400);
    const nows = await app.inject({ method: 'PATCH', url: `/workspaces/none-ws/feature-guide-repo/branch`, payload: { branch: 'dev' } });
    assert.equal(nows.statusCode, 404);
    // a registered workspace but a project with no own bucket → 404, NOT a silent default-bucket clobber.
    const noProj = await app.inject({ method: 'PATCH', url: `/workspaces/${WS5}/feature-guide-repo/branch`, payload: { project: 'ghostproj', branch: 'dev' } });
    assert.equal(noProj.statusCode, 404);
  });

  test('PATCH: HUB_TOKEN is ignored — no key needed (session gate is the door)', async () => {
    process.env.HUB_TOKEN = 'sekret';
    try {
      const noTok = await app.inject({ method: 'PATCH', url: `/workspaces/${WS5}/feature-guide-repo/branch`, payload: { branch: 'dev' } });
      assert.equal(noTok.statusCode, 200);
    } finally {
      delete process.env.HUB_TOKEN;
    }
  });

  test('GET branches enumerates the mirror refs/heads/* (dropdown pick-list)', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS5}/feature-guide-repo/branches` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.ok(Array.isArray(d.branches) && d.branches.includes('dev'), 'dev branch listed');
    assert.ok(d.branches.length >= 2, 'default + dev enumerated');
    assert.equal(typeof d.current, 'string');
  });
});

// audit #3780 C1-8 — both doors follow one rule (pinRegisteredBranch): the registration outlives a failed first clone, and so does its branch.
describe('feature guide repos — the branch given with a registration whose clone fails (MCP · REST)', () => {
  const WS6 = 'failedclone';
  let app: FastifyInstance;
  let dir = '';
  before(async () => {
    app = await buildApiApp();
    await app.ready();
    await call('register_agent', { workspace: WS6, project: 'p', laptop: 'a' }); // → failedclone-p-a
    dir = mkdtempSync(join(tmpdir(), 'fgrepo-failed-'));
  });
  after(async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const viaMcp = async (project: string, url: string, branch: string) => {
    const r = await call('register_feature_guide_repo', { workspace: WS6, project, remote_url: url, branch, from_agent_id: 'failedclone-p-a' });
    return { registered: r.registered, cloned: r.initial_sync?.ok !== false, branch: r.freshness_branch, text: String(r.note) };
  };
  const viaRest = async (project: string, url: string, branch: string) => {
    const res = await app.inject({ method: 'POST', url: `/workspaces/${WS6}/feature-guide-repo`, payload: { project, remoteUrl: url, branch } });
    const d = res.json();
    assert.equal(res.statusCode, d.ok ? 200 : 502, res.body);
    return { registered: d.registered, cloned: d.ok, branch: d.branch, text: String(d.branchWarning ?? '') };
  };

  for (const [door, register] of [['MCP', viaMcp], ['REST', viaRest]] as const) {
    test(`${door}: the chosen branch stays after a failed first clone and the next sync measures against it`, async () => {
      const project = `late-${door.toLowerCase()}`;
      const url = join(dir, project); // nothing there yet → the clone fails
      const r = await register(project, url, 'dev');
      assert.deepEqual([r.registered, r.cloned, r.branch], [true, false, 'dev']);
      const g = (await app.inject({ method: 'GET', url: `/workspaces/${WS6}/feature-guide-repo` })).json();
      assert.equal(g.repos.find((x: { project: string }) => x.project === project)?.branch, 'dev', 'the dashboard row carries it');

      renameSync(makeRemoteWithDevBranch('fgrepo-late-').dir, url); // the remote becomes reachable
      const s = await call('sync_feature_guide_repo', { workspace: WS6, project });
      assert.equal(s.action, 'cloned', JSON.stringify(s));
      const rr = await resolveWorkspaceRepoRef(WS6, project);
      assert.ok(rr.repoPath);
      assert.equal(rr.ref, 'refs/heads/dev');
    });

    test(`${door}: a fetch that fails on an existing mirror still refuses a branch that mirror does not have`, async () => {
      const project = `gone-${door.toLowerCase()}`;
      const url = join(dir, project);
      renameSync(makeRemoteWithDevBranch('fgrepo-gone-').dir, url);
      assert.equal((await register(project, url, '')).cloned, true);
      renameSync(url, `${url}-away`); // the remote goes away — the mirror stays
      const r = await register(project, url, 'ghost');
      assert.deepEqual([r.registered, r.cloned, r.branch], [true, false, '']);
      assert.match(r.text, /'ghost'/, 'the caller is told');
      assert.equal((await resolveWorkspaceRepoRef(WS6, project)).branch, '', 'nothing stored');
    });
  }
});

// set_feature_guide_anchor — 앵커만 패치(콘텐츠 재공급 없이 re-anchor). set과 동일 하드 게이트.
describe('set_feature_guide_anchor — re-anchor without re-supplying content', () => {
  const AWS = 'anchorws';
  let aRemote = '';
  let aC1 = '';
  let aC2 = '';

  before(async () => {
    await call('register_agent', { workspace: AWS, project: 'p', laptop: 'a' }); // → anchorws-p-a
    aRemote = mkdtempSync(join(tmpdir(), 'fganchor-remote-'));
    runGit(aRemote, ['init', '-q']);
    writeFileSync(join(aRemote, 'a.ts'), 'export const a = 1;\n');
    aC1 = commitAll(aRemote, 'ac1');
    await call('register_feature_guide_repo', { workspace: AWS, remote_url: aRemote, from_agent_id: 'anchorws-p-a' });
    // related 링크 대상 하나 먼저
    await call('set_feature_guide', {
      workspace: AWS, feature_key: 'other', summary: 'link target', key_files: [{ path: 'a.ts' }],
      anchor_commit: aC1, from_agent_id: 'anchorws-p-a',
    });
    // 재앵커가 보존해야 할 모든 축(title·related·검증·gotchas·author)을 가진 가이드를 aC1에 앵커
    await call('set_feature_guide', {
      workspace: AWS, feature_key: 'grp/leaf', summary: 'orig summary', title: 'Leaf Guide',
      key_files: [{ path: 'a.ts', role: 'r' }], entry_points: ['a.ts:x'], gotchas: ['g1'],
      related: ['other'],
      anchor_commit: aC1, from_agent_id: 'anchorws-p-a',
    });
    // 검증은 이제 별개 행위(E) — verify_feature_guide로 aC1에서 검증. 재앵커가 이 검증을 보존해야 한다.
    await call('verify_feature_guide', { workspace: AWS, feature_key: 'grp/leaf', from_agent_id: 'anchorws-p-a', commit: aC1 });
    // 원격 전진(감시 파일 a.ts 변경) → 미러는 stale
    writeFileSync(join(aRemote, 'a.ts'), 'export const a = 2;\n');
    aC2 = commitAll(aRemote, 'ac2');
  });

  after(() => {
    try { if (aRemote) rmSync(aRemote, { recursive: true, force: true }); } catch { /* best-effort */ }
  });

  test('re-anchors to the new commit + recomputes freshness, preserving ALL content', async () => {
    const r = await call('set_feature_guide_anchor', {
      workspace: AWS, feature_key: 'grp/leaf', anchor_commit: aC2, from_agent_id: 'anchorws-p-a',
    });
    assert.ok(!r.error, `expected success via auto-fetch, got ${r.error}`);
    assert.equal(r.action, 'reanchored');
    assert.equal(r.previous_anchor, aC1, 'reports the old anchor');
    assert.equal(r.anchor, aC2, 'anchor advanced');
    assert.equal(r.freshness, 'fresh', 'aC2 == mirror HEAD after auto-fetch');

    // 콘텐츠 전부 보존 — set은 전체대체지만 이 툴은 앵커 한 축만 패치. 계약이 약속한 모든 축을 검증.
    const g = await call('get_feature_guide', { workspace: AWS, feature_key: 'grp/leaf' });
    assert.equal(g.summary, 'orig summary', 'summary preserved');
    assert.deepEqual(g.key_files, [{ path: 'a.ts', role: 'r' }], 'key_files preserved');
    assert.deepEqual(g.entry_points, ['a.ts:x'], 'entry_points preserved');
    assert.deepEqual(g.gotchas, ['g1'], 'gotchas preserved');
    assert.equal(g.title, 'Leaf Guide', 'title preserved');
    assert.equal(g.author_agent_id, 'anchorws-p-a', 'author preserved');
    assert.equal(g.verified, true, 'verified preserved');
    assert.equal(g.verified_by, 'anchorws-p-a', 'verified_by preserved through re-anchor');
    assert.equal(g.verified_at, aC1, 'verified_at (검증 커밋) preserved — re-anchor does not touch it');
    assert.equal((g.related ?? []).length, 1, 'related link preserved');
    assert.equal(g.anchor_commit, aC2, 'stored anchor advanced');
    assert.equal(g.freshness.state, 'fresh');
  });

  test('a bogus anchor is rejected (bad_anchor) and leaves the stored anchor unchanged', async () => {
    const r = await call('set_feature_guide_anchor', {
      workspace: AWS, feature_key: 'grp/leaf',
      anchor_commit: '1234567890abcdef1234567890abcdef12345678', from_agent_id: 'anchorws-p-a',
    });
    assert.equal(r.gate, 'bad_anchor');
    assert.ok(r.error);
    const g = await call('get_feature_guide', { workspace: AWS, feature_key: 'grp/leaf' });
    assert.equal(g.anchor_commit, aC2, 'a rejected re-anchor did not corrupt the stored anchor');
  });

  test('re-anchoring a folder node → not_a_guide', async () => {
    const r = await call('set_feature_guide_anchor', {
      workspace: AWS, feature_key: 'grp', anchor_commit: aC2, from_agent_id: 'anchorws-p-a',
    });
    assert.equal(r.error, 'not_a_guide');
  });

  test('re-anchoring a missing guide → guide_not_found', async () => {
    const r = await call('set_feature_guide_anchor', {
      workspace: AWS, feature_key: 'nope', anchor_commit: aC2, from_agent_id: 'anchorws-p-a',
    });
    assert.equal(r.error, 'guide_not_found');
  });
});

describe('미러 clone · fetch — 같은 자리에 동시에 오면 한 번만(리포트 #2211 리포트-8)', () => {
  test('⭐ 첫 clone 둘이 동시에 와도 둘 다 성공 · 같은 결과(한 번 돌았다) · fetch 둘도 한 번 · 끝나면 다시 돈다', async () => {
    const WSX = 'repows-sf';
    await call('register_agent', { workspace: WSX, project: 'p', laptop: 'a' });
    upsertRepo(WSX, '', remoteDir);
    // 고치기 전: 둘이 같은 자리를 지우고 각자 clone 해 하나가 깨지거나(이미 있는 폴더) 서로의 미러를 지웠다
    const [a, b] = await Promise.all([ensureCloneAndFetch(WSX), ensureCloneAndFetch(WSX)]);
    assert.equal(a.ok, true, JSON.stringify(a));
    assert.equal(a.action, 'cloned');
    assert.strictEqual(b, a, '같은 자리의 두 번째 호출은 도는 것을 기다려 같은 결과를 받는다');
    const [c, d] = await Promise.all([ensureCloneAndFetch(WSX), ensureCloneAndFetch(WSX)]);
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.equal(c.action, 'fetched');
    assert.strictEqual(d, c);
    const e = await ensureCloneAndFetch(WSX);
    assert.notStrictEqual(e, c, '끝난 뒤의 호출은 새로 돈다(결과를 묶어 두지 않는다)');
    assert.equal(e.ok, true);
  });
});
