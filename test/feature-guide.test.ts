// Feature Guide tools — freshness 3-state + write gates + cross-project read.
//
// The freshness signal is git-backed, so these tests spin up a REAL throwaway git
// repo (outside the hub repo) and point a workspace at it via FEATURE_GUIDE_REPOS.
// The git module reads that env per call, so mutating the repo (commit / reset)
// between reads exercises fresh → drift → diverged without any mocking.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetFeatureGuide } from '../src/tools/feature-guide/write';
import { registerSetFeatureGuideAnchor, registerVerifyFeatureGuide, registerLinkFeatureGuide } from '../src/tools/feature-guide/patch';
import { registerGetFeatureGuide, registerListFeatureGuides } from '../src/tools/feature-guide/read';
import { registerMoveFeatureGuide, registerDeleteFeatureGuide } from '../src/tools/feature-guide/structure';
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
  registerListFeatureGuides,
  registerMoveFeatureGuide,
  registerDeleteFeatureGuide,
  registerLinkFeatureGuide,
]);

// ─── throwaway git repo helpers ───────────────────────────
function runGit(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}
function commitAll(dir: string, msg: string): string {
  runGit(dir, ['add', '-A']);
  runGit(dir, ['-c', 'user.email=t@t.local', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', msg]);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

const WS = 'fgws'; // mapped to the temp repo
const OTHER = 'fgnorepo'; // deliberately NOT mapped (no_repo path)

let repoDir: string;
let C1 = '';
let C2 = '';
let app: FastifyInstance;

before(async () => {
  // two projects in WS (be + fe) → cross-project read; one agent in OTHER
  await call('register_agent', { workspace: WS, project: 'be', laptop: 'a' }); // → fgws-be-a
  await call('register_agent', { workspace: WS, project: 'fe', laptop: 'a' }); // → fgws-fe-a
  await call('register_agent', { workspace: OTHER, project: 'p', laptop: 'a' });

  repoDir = mkdtempSync(join(tmpdir(), 'fg-repo-'));
  runGit(repoDir, ['init', '-q']);
  writeFileSync(join(repoDir, 'a.ts'), 'export const a = 1;\n');
  writeFileSync(join(repoDir, 'b.ts'), 'export const b = 1;\n');
  C1 = commitAll(repoDir, 'c1');

  process.env.FEATURE_GUIDE_REPOS = JSON.stringify({ [WS]: repoDir });
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    if (repoDir) rmSync(repoDir, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

// These run FIRST, while the repo is still at C1 (no mutation), so they are
// independent of the 3-state block below.
describe('feature guide — write gates + cross-project', () => {
  test('write gate: workspace with no repo is hard-rejected', async () => {
    const r = await call('set_feature_guide', {
      workspace: OTHER,
      feature_key: 'x',
      summary: 's',
      key_files: [{ path: 'a.ts' }],
      anchor_commit: C1,
      from_agent_id: 'fgnorepo-p-a',
    });
    assert.equal(r.gate, 'no_repo', 'no-repo workspace must be refused');
    assert.ok(r.error);
  });

  test('write gate: anchor commit not in repo is hard-rejected', async () => {
    const r = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'x',
      summary: 's',
      key_files: [{ path: 'a.ts' }],
      anchor_commit: '1234567890abcdef1234567890abcdef12345678', // valid-looking, nonexistent
      from_agent_id: 'fgws-be-a',
    });
    assert.equal(r.gate, 'bad_anchor', 'a fabricated/un-pushed anchor must be refused');
    assert.ok(r.error);
  });

  test('cross-project: a BE-authored guide is visible to any project + filterable', async () => {
    const set = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'be-feat',
      summary: 'backend feature',
      key_files: [{ path: 'a.ts', role: 'core' }],
      anchor_commit: C1,
      from_agent_id: 'fgws-be-a', // project 'be'
    });
    assert.equal(set.action, 'created');
    assert.equal(set.project, 'be', 'project derived from the authoring agent');

    // get does not take a reader identity → inherently cross-project (FE reads BE)
    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'be-feat' });
    assert.equal(g.project, 'be');
    assert.equal(g.summary, 'backend feature');

    // list surfaces it across projects; project filter narrows it
    const all = await call('list_feature_guides', { workspace: WS });
    assert.ok(all.guides.some((x: { feature_key: string }) => x.feature_key === 'be-feat'));
    const beOnly = await call('list_feature_guides', { workspace: WS, project: 'be' });
    assert.ok(beOnly.guides.some((x: { feature_key: string }) => x.feature_key === 'be-feat'));
    const feOnly = await call('list_feature_guides', { workspace: WS, project: 'fe' });
    assert.ok(!feOnly.guides.some((x: { feature_key: string }) => x.feature_key === 'be-feat'), 'project filter excludes other projects');
  });

  test('read: no-repo workspace returns content + no_repo (맹신 금지), not an error', async () => {
    // temporarily drop the WS→repo mapping so the existing guide reads as unverifiable
    const saved = process.env.FEATURE_GUIDE_REPOS;
    process.env.FEATURE_GUIDE_REPOS = '{}';
    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'be-feat' });
    process.env.FEATURE_GUIDE_REPOS = saved;

    assert.ok(!g.error, 'content is still served');
    assert.equal(g.summary, 'backend feature');
    assert.equal(g.freshness.state, 'no_repo');
    assert.match(g.freshness_note, /맹신 금지/);
  });

  test('get: unknown feature_key errors', async () => {
    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'ghost' });
    assert.ok(g.error);
  });
});

// These MUTATE the repo (commit, reset) and run in order.
describe('feature guide — freshness 3-state', () => {
  test('🟢 fresh: anchor == HEAD, key_files unchanged', async () => {
    const set = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'feat-a',
      summary: 'A',
      key_files: [{ path: 'a.ts', role: 'core' }, { path: 'b.ts' }],
      anchor_commit: C1,
      from_agent_id: 'fgws-be-a',
      entry_points: ['a.ts:a'],
      gotchas: ['b.ts is generated'],
      gates: 'npm test',
    });
    assert.equal(set.freshness, 'fresh');

    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'feat-a' });
    assert.equal(g.freshness.state, 'fresh');
    assert.equal(g.key_files.length, 2);
    assert.deepEqual(g.entry_points, ['a.ts:a']);
    assert.deepEqual(g.gotchas, ['b.ts is generated']);
    assert.equal(g.gates, 'npm test');
    assert.equal(g.verified, false);
    assert.equal(g.author_agent_id, 'fgws-be-a');
    assert.match(g.freshness_note, /🟢/);
  });

  test('🟡 drift: a key_file changed since the anchor', async () => {
    writeFileSync(join(repoDir, 'a.ts'), 'export const a = 2;\n'); // touch a.ts
    C2 = commitAll(repoDir, 'c2'); // HEAD advances past the anchor C1

    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'feat-a' });
    assert.equal(g.freshness.state, 'drift');
    assert.ok(g.freshness.changed.includes('a.ts'), 'the changed file is reported');
    assert.ok(!g.freshness.changed.includes('b.ts'), 'unchanged file is not reported');

    // list also reflects drift with a compact count
    const list = await call('list_feature_guides', { workspace: WS });
    const row = list.guides.find((x: { feature_key: string }) => x.feature_key === 'feat-a');
    assert.equal(row.freshness, 'drift');
    assert.equal(row.changed_count, 1);
  });

  test('🔴 diverged: HEAD went backward / off the anchor (rollback)', async () => {
    // anchor a fresh guide at C2, then roll the repo back to C1 so C2 is no longer
    // in HEAD's history → the range/timestamp approaches would falsely say "fresh".
    const set = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'feat-b',
      summary: 'B',
      key_files: [{ path: 'a.ts' }],
      anchor_commit: C2,
      from_agent_id: 'fgws-be-a',
    });
    assert.equal(set.freshness, 'fresh'); // anchor == HEAD at write time

    runGit(repoDir, ['reset', '--hard', C1]); // HEAD → C1, anchor C2 now off-branch

    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'feat-b' });
    assert.equal(g.freshness.state, 'diverged');
    assert.match(g.freshness_note, /맹신 금지/);
  });

  test('update: same feature_key re-registers (upsert), re-anchored to current HEAD', async () => {
    // repo is at C1 again (after the reset above); re-anchor feat-a to C1
    const set = await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'feat-a',
      summary: 'A (updated)',
      key_files: [{ path: 'a.ts' }],
      anchor_commit: C1,
      from_agent_id: 'fgws-be-a',
    });
    assert.equal(set.action, 'updated', 'same key = upsert, not a new row');

    const g = await call('get_feature_guide', { workspace: WS, feature_key: 'feat-a' });
    assert.equal(g.summary, 'A (updated)');
    assert.equal(g.freshness.state, 'fresh');
  });
});

// REST read surface (hub-ui Guides tab). Reuses the same temp repo + WS mapping;
// captures the current HEAD as the anchor so the guide reads fresh regardless of
// the mutations above.
describe('feature guide — REST routes', () => {
  before(async () => {
    app = await buildApiApp();
    await app.ready();
    const head = runGit(repoDir, ['rev-parse', 'HEAD']);
    await call('set_feature_guide', {
      workspace: WS,
      feature_key: 'rest-guide',
      summary: 'guide served over REST',
      key_files: [{ path: 'b.ts', role: 'y' }],
      anchor_commit: head,
      from_agent_id: 'fgws-be-a',
    });
    // nested + a linker → exercises the wildcard detail route + related rendering
    await call('set_feature_guide', {
      workspace: WS, feature_key: 'restnest/child', summary: 'nested child',
      key_files: [{ path: 'b.ts' }], anchor_commit: head, from_agent_id: 'fgws-be-a',
    });
    await call('set_feature_guide', {
      workspace: WS, feature_key: 'restnest/linker', summary: 'links to child',
      key_files: [{ path: 'b.ts' }], anchor_commit: head, from_agent_id: 'fgws-be-a',
      related: ['restnest/child'],
    });
  });
  after(async () => {
    await app?.close();
  });

  test('GET list → { data:[meta + freshness] } in camelCase', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides` });
    assert.equal(res.statusCode, 200);
    const data = res.json().data;
    assert.ok(Array.isArray(data));
    const g = data.find((x: { featureKey: string }) => x.featureKey === 'rest-guide');
    assert.ok(g, 'rest-guide is listed');
    assert.equal(g.project, 'be', 'project derived from the authoring agent');
    assert.equal(g.freshness, 'fresh');
    assert.equal(g.keyFilesCount, 1);
    assert.equal(typeof g.anchorCommit, 'string');
    assert.equal(g.commitsSinceAnchor, 0, 'anchored at HEAD → 0 commits since');
  });

  test('GET detail → full guide + freshness object + note', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides/rest-guide` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.featureKey, 'rest-guide');
    assert.equal(d.keyFiles.length, 1);
    assert.equal(d.keyFiles[0].path, 'b.ts');
    assert.equal(d.freshness.state, 'fresh');
    assert.match(d.freshnessNote, /최신/);
  });

  test('GET detail → 404 for unknown key', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides/ghost` });
    assert.equal(res.statusCode, 404);
  });

  test('GET nested detail via wildcard route (report/blocks-style path)', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides/restnest/child` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.equal(d.featureKey, 'restnest/child');
    assert.equal(d.summary, 'nested child');
  });

  test('GET detail surfaces related links resolved to current paths', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/feature-guides/restnest/linker` });
    assert.equal(res.statusCode, 200);
    const d = res.json();
    assert.ok(Array.isArray(d.related));
    assert.equal(d.related.length, 1);
    assert.equal(d.related[0].featureKey, 'restnest/child');
  });
});

// Hierarchy layer: path-based feature_key → prefix subtree scan + commits-since-anchor.
// Runs last (the commits test advances the repo).
describe('feature guide — hierarchy (path prefix + commitsSince)', () => {
  before(async () => {
    const head = runGit(repoDir, ['rev-parse', 'HEAD']);
    for (const key of ['report', 'report/blocks', 'report/image', 'sse/push']) {
      await call('set_feature_guide', {
        workspace: WS,
        feature_key: key,
        summary: `guide ${key}`,
        key_files: [{ path: 'b.ts' }],
        anchor_commit: head,
        from_agent_id: 'fgws-be-a',
      });
    }
  });

  test('prefix scopes to the subtree (root + children, excludes siblings)', async () => {
    const r = await call('list_feature_guides', { workspace: WS, prefix: 'report' });
    const keys = r.guides.map((g: { feature_key: string }) => g.feature_key);
    assert.ok(keys.includes('report'), 'root included');
    assert.ok(keys.includes('report/blocks') && keys.includes('report/image'), 'children included');
    assert.ok(!keys.includes('sse/push'), 'other subtree excluded');
    // trailing slash is equivalent
    const r2 = await call('list_feature_guides', { workspace: WS, prefix: 'report/' });
    assert.deepEqual(
      r2.guides.map((g: { feature_key: string }) => g.feature_key).sort(),
      [...keys].sort(),
    );
  });

  test('prefix respects path boundaries (report ≠ report-blocks)', async () => {
    const head = runGit(repoDir, ['rev-parse', 'HEAD']);
    await call('set_feature_guide', {
      workspace: WS, feature_key: 'report-blocks', summary: 's',
      key_files: [{ path: 'b.ts' }], anchor_commit: head, from_agent_id: 'fgws-be-a',
    });
    const keys = (await call('list_feature_guides', { workspace: WS, prefix: 'report' }))
      .guides.map((g: { feature_key: string }) => g.feature_key);
    assert.ok(keys.includes('report'), 'exact root still matches');
    assert.ok(!keys.includes('report-blocks'), 'sibling with shared string-prefix is NOT a child');
  });

  test('commits_since_anchor counts commits after the anchor', async () => {
    const head = runGit(repoDir, ['rev-parse', 'HEAD']);
    await call('set_feature_guide', {
      workspace: WS, feature_key: 'freshpin', summary: 's',
      key_files: [{ path: 'b.ts' }], anchor_commit: head, from_agent_id: 'fgws-be-a',
    });
    // anchored at HEAD → 0
    let g = await call('get_feature_guide', { workspace: WS, feature_key: 'freshpin' });
    assert.equal(g.commits_since_anchor, 0);
    // land a commit → 1 (unrelated file; commits_since counts ANY commit, unlike drift)
    writeFileSync(join(repoDir, 'c.ts'), 'export const c = 1;\n');
    commitAll(repoDir, 'c3');
    g = await call('get_feature_guide', { workspace: WS, feature_key: 'freshpin' });
    assert.equal(g.commits_since_anchor, 1, 'one commit landed since anchor');
    assert.equal(g.freshness.state, 'fresh', 'key_files (b.ts) unchanged → still fresh despite the commit');
  });
});

// (c) 위키모델: 안정 ID 노드 — 부모 자동생성 · 이동/이름변경(링크 생존) · 삭제(Block/cascade) · related.
// 독립 서브트리(arch/·lnk/·coll/·del/)를 써 상호 간섭을 피한다. 이 describe는 마지막에 돌아
// repo가 앞선 테스트로 전진해 있으므로 before에서 현재 HEAD를 앵커로 잡는다.
describe('feature guide — 위키모델 (nodes / move / delete / links)', () => {
  let head = '';
  const set = (a: Record<string, unknown>) => call('set_feature_guide', { workspace: WS, from_agent_id: 'fgws-be-a', anchor_commit: head, key_files: [{ path: 'b.ts' }], ...a });
  const get = (feature_key: string) => call('get_feature_guide', { workspace: WS, feature_key });
  const list = (a: Record<string, unknown> = {}) => call('list_feature_guides', { workspace: WS, ...a });
  const move = (a: Record<string, unknown>) => call('move_feature_guide', { workspace: WS, ...a });
  const del = (a: Record<string, unknown>) => call('delete_feature_guide', { workspace: WS, ...a });

  before(() => {
    head = runGit(repoDir, ['rev-parse', 'HEAD']);
  });

  test('nested set auto-creates folder ancestors; leaf is a guide', async () => {
    const r = await set({ feature_key: 'arch/be/api', summary: 'api' });
    assert.equal(r.action, 'created');
    assert.ok(r.id.startsWith('fg_'), 'stable node id issued');

    const mid = await get('arch/be');
    assert.equal(mid.kind, 'folder', 'intermediate segment auto-created as folder');
    assert.deepEqual(mid.children.map((c: { feature_key: string }) => c.feature_key), ['arch/be/api']);
    const top = await get('arch');
    assert.equal(top.kind, 'folder');
    const leaf = await get('arch/be/api');
    assert.equal(leaf.kind, 'guide');
    assert.equal(leaf.summary, 'api');

    const kinds = Object.fromEntries((await list({ prefix: 'arch' })).guides.map((g: { feature_key: string; kind: string }) => [g.feature_key, g.kind]));
    assert.equal(kinds['arch'], 'folder');
    assert.equal(kinds['arch/be'], 'folder');
    assert.equal(kinds['arch/be/api'], 'guide');
  });

  test('setting content at a folder path upgrades it to a guide, keeping children', async () => {
    const r = await set({ feature_key: 'arch/be', summary: 'BE overview' });
    assert.equal(r.action, 'created', 'folder→guide 승격은 created');
    const be = await get('arch/be');
    assert.equal(be.kind, 'guide');
    assert.equal(be.summary, 'BE overview');
    assert.ok(be.children.some((c: { feature_key: string }) => c.feature_key === 'arch/be/api'), 'children preserved on upgrade');
  });

  test('related link is id-based and survives the target moving', async () => {
    await set({ feature_key: 'lnk/target', summary: 'T' });
    await set({ feature_key: 'lnk/src', summary: 'S', related: ['lnk/target'] });
    let s = await get('lnk/src');
    assert.equal(s.related.length, 1);
    assert.equal(s.related[0].path, 'lnk/target');
    assert.equal(s.related[0].exists, true);

    const mv = await move({ feature_key: 'lnk/target', new_parent: 'arch' });
    assert.equal(mv.moved, true);
    assert.equal(mv.to, 'arch/target');

    s = await get('lnk/src');
    assert.equal(s.related[0].path, 'arch/target', 'id link followed the move — no broken reference');
  });

  test('related is preserved when the guide is re-set without the related field', async () => {
    const r = await set({ feature_key: 'lnk/src', summary: 'S (updated body)' }); // no related param
    assert.equal(r.action, 'updated');
    const s = await get('lnk/src');
    assert.equal(s.summary, 'S (updated body)');
    assert.equal(s.related.length, 1, 'omitting related preserves existing links');
  });

  test('rename (new_slug) keeps the id and links', async () => {
    const before = await get('lnk/src');
    const mv = await move({ feature_key: 'lnk/src', new_slug: 'source' });
    assert.equal(mv.to, 'lnk/source');
    const after = await get('lnk/source');
    assert.equal(after.id, before.id, 'id unchanged across rename');
    assert.equal(after.related.length, 1, 'links intact after rename');
  });

  test('move rejects a cycle (node under its own descendant)', async () => {
    const r = await move({ feature_key: 'arch', new_parent: 'arch/be' });
    assert.ok(r.error);
    assert.equal(r.error, 'move_cycle');
    assert.match(r.message, /사이클/);
  });

  test('⭐ 사이클로 거절된 이동은 자동 생성한 폴더를 남기지 않는다 — 한 트랜잭션(리포트 #2211 리포트-2)', async () => {
    await set({ feature_key: 'cyc/a', summary: 'a' });
    const keys = async () =>
      (await list({ prefix: 'cyc' })).guides.map((g: { feature_key: string }) => g.feature_key).sort();
    const before = await keys();
    // cyc 를 제 자손 아래 새 경로로 — 폴더 x · y 를 만든 뒤에야 사이클이 드러난다(고치기 전: 노드 2 → 4 로 남았다)
    const r = await move({ feature_key: 'cyc', new_parent: 'cyc/a/x/y' });
    assert.equal(r.error, 'move_cycle', JSON.stringify(r));
    assert.deepEqual(await keys(), before, '거절된 이동이 아무것도 남기지 않는다');
    // 거절 뒤에도 같은 길의 바른 이동은 그대로 된다(폴더 자동 생성)
    const ok = await move({ feature_key: 'cyc/a', new_parent: 'cyc2/z' });
    assert.equal(ok.to, 'cyc2/z/a', JSON.stringify(ok));
  });

  test('move rejects a sibling name collision', async () => {
    await set({ feature_key: 'coll/a', summary: 'a' });
    await set({ feature_key: 'coll/b', summary: 'b' });
    const r = await move({ feature_key: 'coll/a', new_slug: 'b' });
    assert.ok(r.error);
    assert.equal(r.error, 'sibling_conflict');
    assert.match(r.message, /충돌|형제/);
  });

  test('delete Blocks when children exist; cascade removes subtree + scrubs links', async () => {
    await set({ feature_key: 'del/p/c', summary: 'child' });
    await set({ feature_key: 'del/ref', summary: 'ref', related: ['del/p/c'] });

    const blocked = await del({ feature_key: 'del/p' });
    assert.ok(blocked.blocked, 'children present → blocked by default');
    assert.equal(blocked.child_count, 1);

    const done = await del({ feature_key: 'del/p', cascade: true });
    assert.equal(done.deleted, true);
    assert.equal(done.deleted_count, 2, 'p + c removed');
    assert.ok((await get('del/p')).error, 'gone after cascade');

    const ref = await get('del/ref');
    assert.equal(ref.related.length, 0, 'link to a deleted node is scrubbed');
  });

  test('delete of a childless leaf is allowed without cascade', async () => {
    await set({ feature_key: 'del/leaf', summary: 'solo' });
    const done = await del({ feature_key: 'del/leaf' });
    assert.equal(done.deleted, true);
    assert.equal(done.deleted_count, 1);
  });
});

// 경량 링크 전용 패치(link_feature_guide) + set update 시 provenance(author·project) 보존.
// 두 footgun의 방지책: (1) 링크만 추가할 때 콘텐츠 통째 재공급 강제 → link 툴이 우회.
// (2) 콘텐츠 편집이 원저자를 훔치는 것 → set update가 기존 author/project 보존.
describe('feature guide — link_feature_guide + provenance 보존', () => {
  let head = '';
  const set = (a: Record<string, unknown>) =>
    call('set_feature_guide', { workspace: WS, from_agent_id: 'fgws-be-a', anchor_commit: head, key_files: [{ path: 'b.ts' }], ...a });
  const get = (feature_key: string) => call('get_feature_guide', { workspace: WS, feature_key });
  const link = (a: Record<string, unknown>) => call('link_feature_guide', { workspace: WS, ...a });

  before(async () => {
    head = runGit(repoDir, ['rev-parse', 'HEAD']);
    await set({ feature_key: 'lg/a', summary: 'A body', gotchas: ['g1'], entry_points: ['b.ts:x'] });
    await set({ feature_key: 'lg/b', summary: 'B' });
    await set({ feature_key: 'lg/c', summary: 'C' });
  });

  test('replace: wires related WITHOUT re-supplying content, body stays intact', async () => {
    const r = await link({ feature_key: 'lg/a', related: ['lg/b'] });
    assert.equal(r.mode, 'replace');
    assert.equal(r.related_count, 1);
    assert.equal(r.related[0].path, 'lg/b');
    const a = await get('lg/a');
    assert.equal(a.related.length, 1);
    assert.equal(a.related[0].path, 'lg/b');
    // the link-only patch must not touch any content field
    assert.equal(a.summary, 'A body');
    assert.deepEqual(a.gotchas, ['g1']);
    assert.deepEqual(a.entry_points, ['b.ts:x']);
  });

  test('add unions, remove subtracts', async () => {
    await link({ feature_key: 'lg/a', related: ['lg/c'], mode: 'add' });
    let a = await get('lg/a');
    assert.deepEqual(a.related.map((x: { path: string }) => x.path).sort(), ['lg/b', 'lg/c']);
    await link({ feature_key: 'lg/a', related: ['lg/b'], mode: 'remove' });
    a = await get('lg/a');
    assert.deepEqual(a.related.map((x: { path: string }) => x.path), ['lg/c']);
  });

  test('self-link is skipped; unknown paths report as unresolved', async () => {
    const r = await link({ feature_key: 'lg/a', related: ['lg/a', 'lg/ghost', 'lg/b'] });
    assert.deepEqual(r.related.map((x: { path: string }) => x.path), ['lg/b'], 'self excluded, ghost dropped');
    assert.deepEqual(r.unresolved_links, ['lg/ghost']);
  });

  test('link edit (even from another project agent) leaves author/anchor/project unchanged', async () => {
    const before = await get('lg/a');
    await link({ feature_key: 'lg/a', related: ['lg/b'], from_agent_id: 'fgws-fe-a' });
    const after = await get('lg/a');
    assert.equal(after.author_agent_id, 'fgws-be-a', 'author unchanged by a link edit');
    assert.equal(after.anchor_commit, before.anchor_commit, 'anchor unchanged');
    assert.equal(after.project, 'be', 'project unchanged');
  });

  test('link on unknown guide errors', async () => {
    const r = await link({ feature_key: 'lg/ghost', related: ['lg/b'] });
    assert.ok(r.error);
  });

  test('set update preserves original author/project (no provenance theft)', async () => {
    // lg/b was authored by the `be` agent; a `fe` agent now edits its content
    const upd = await call('set_feature_guide', {
      workspace: WS, feature_key: 'lg/b', summary: 'B (edited by fe)',
      key_files: [{ path: 'b.ts' }], anchor_commit: head, from_agent_id: 'fgws-fe-a',
    });
    assert.equal(upd.action, 'updated');
    assert.equal(upd.project, 'be', 'project preserved from the original author, not the editor');
    const b = await get('lg/b');
    assert.equal(b.summary, 'B (edited by fe)', 'content DID update');
    assert.equal(b.author_agent_id, 'fgws-be-a', 'author preserved — not stolen by the editor');
  });
});

// E (강화안): verified 신호 = provenance(verified_by) + 커밋 고정(verified_at). read-time에
// computeFreshness(verified_at)로 "검증 이후 얼마나 움직였나"를 계산 → 검증이 신선도와 짝을 이룬다.
// 검증은 편집과 분리(verify_feature_guide) — set의 콘텐츠 편집은 검증을 리셋한다.
describe('feature guide — verification (verify_feature_guide, E)', () => {
  const EWS = 'fgverif';
  let eRepo = '';
  let V0 = '';

  before(async () => {
    await call('register_agent', { workspace: EWS, project: 'p', laptop: 'a' }); // → fgverif-p-a
    eRepo = mkdtempSync(join(tmpdir(), 'fg-verif-'));
    runGit(eRepo, ['init', '-q']);
    writeFileSync(join(eRepo, 'x.ts'), 'export const x = 1;\n');
    V0 = commitAll(eRepo, 'v0');
    const cur = JSON.parse(process.env.FEATURE_GUIDE_REPOS || '{}');
    process.env.FEATURE_GUIDE_REPOS = JSON.stringify({ ...cur, [EWS]: eRepo }); // merge — preserve WS→repoDir
    await call('set_feature_guide', {
      workspace: EWS, feature_key: 'feat', summary: 's', key_files: [{ path: 'x.ts' }], anchor_commit: V0, from_agent_id: 'fgverif-p-a',
    });
  });
  after(() => {
    try {
      if (eRepo) rmSync(eRepo, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  });

  test('a fresh set is UNVERIFIED (no self-report boolean anymore)', async () => {
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.verified, false);
    assert.equal(g.verified_at, null);
    assert.equal(g.verification, null);
  });

  test('verify_feature_guide pins verified_by + verified_at(HEAD); verification reads fresh', async () => {
    const v = await call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a' }); // commit omitted → HEAD (V0)
    assert.equal(v.action, 'verified');
    assert.equal(v.verified_by, 'fgverif-p-a');
    assert.equal(v.verified_at, V0, 'defaults to the current tip');
    assert.equal(v.verification, 'fresh');

    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.verified, true);
    assert.equal(g.verified_by, 'fgverif-p-a');
    assert.equal(g.verification.state, 'fresh');
    assert.ok(g.verification_note.includes('신뢰'), 'fresh verification note reads as trustworthy');
  });

  test('verify gate: a nonexistent commit is rejected; content/anchor stay intact', async () => {
    const bad = await call('verify_feature_guide', {
      workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a', commit: '1234567890abcdef1234567890abcdef12345678',
    });
    assert.ok(bad.error, 'a fabricated commit must be refused');
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.verified, true, 'the rejected verify did not clobber the prior verification');
  });

  test('verify requires a known agent (attribution)', async () => {
    const r = await call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'ghost-not-registered' });
    assert.ok(r.error, 'an unregistered verifier is rejected');
  });

  test('a content edit RESETS verification (편집=재검증); author is preserved', async () => {
    // (re)verify, then edit content with the SAME anchor → verification must clear.
    await call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a' });
    await call('set_feature_guide', {
      workspace: EWS, feature_key: 'feat', summary: 's edited', key_files: [{ path: 'x.ts' }], anchor_commit: V0, from_agent_id: 'fgverif-p-a',
    });
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.verified, false, 'a content edit clears verified');
    assert.equal(g.verified_at, null);
    assert.equal(g.verification, null);
    assert.equal(g.author_agent_id, 'fgverif-p-a', 'author is preserved (contrast with verification reset)');
  });

  test('verification goes STALE (drift) when key_files change after the verified commit', async () => {
    await call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a', commit: V0 });
    writeFileSync(join(eRepo, 'x.ts'), 'export const x = 2;\n'); // change the watched file
    commitAll(eRepo, 'v1'); // HEAD advances past V0
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.verified, true, 'still marked verified…');
    assert.equal(g.verification.state, 'drift', '…but verification is now stale vs the verified commit');
    assert.ok(g.verification_note.includes('재검증'), 'drift verification note asks for re-verification');
  });

  test('⭐ 검증하는 사이(git 을 기다리는 동안) 편집이 들어오면 새 내용에 "검증됨"을 붙이지 않는다 — guide_changed(리포트 #2211 리포트-8)', async () => {
    const p = call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a' });
    // 핸들러는 첫 await(저장소 해석) 전에 가이드를 읽었다 — 그 뒤 set_feature_guide 의 편집과 같은 쓰기(내용 · 검증 지움 · updated_at)
    sqlite
      .prepare(
        "UPDATE feature_guides SET summary = 's edited during verify', verified = 0, verified_by = NULL, verified_at = NULL, updated_at = ? WHERE workspace_id = ? AND slug = 'feat' AND parent_id IS NULL",
      )
      .run(new Date(Date.now() + 60_000).toISOString(), EWS);
    const r = await p;
    assert.equal(r.error, 'guide_changed', JSON.stringify(r));
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.summary, 's edited during verify');
    assert.equal(g.verified, false, '보지 않은 내용에 검증 도장이 찍히지 않았다');
    // 다시 부르면(새 내용을 보고) 검증된다
    const again = await call('verify_feature_guide', { workspace: EWS, feature_key: 'feat', from_agent_id: 'fgverif-p-a' });
    assert.equal(again.action, 'verified', JSON.stringify(again));
  });

  test('⭐ a guide edited while set_feature_guide_anchor waits on git is not overwritten — guide_changed, the anchor stays (audit #3780 C1-3)', async () => {
    // Its own commit — the test also runs alone (the mutation runner picks tests by name)
    writeFileSync(join(eRepo, 'reanchor.txt'), 'x\n');
    const tip = commitAll(eRepo, 'reanchor');
    const anchorNow = () => (sqlite.prepare("SELECT anchor_commit a FROM feature_guides WHERE workspace_id = ? AND slug = 'feat' AND parent_id IS NULL").get(EWS) as { a: string }).a;
    assert.notEqual(anchorNow(), tip, 'the guide is not anchored at the tip yet');
    const p = call('set_feature_guide_anchor', { workspace: EWS, feature_key: 'feat', anchor_commit: tip, from_agent_id: 'fgverif-p-a' });
    // The handler read the guide before its first await (the repo gate) — then an edit like set_feature_guide's lands
    sqlite
      .prepare("UPDATE feature_guides SET summary = 's edited during re-anchor', updated_at = ? WHERE workspace_id = ? AND slug = 'feat' AND parent_id IS NULL")
      .run(new Date(Date.now() + 120_000).toISOString(), EWS);
    const r = await p;
    assert.equal(r.error, 'guide_changed', JSON.stringify(r));
    const g = await call('get_feature_guide', { workspace: EWS, feature_key: 'feat' });
    assert.equal(g.summary, 's edited during re-anchor');
    assert.notEqual(anchorNow(), tip, 'the anchor was not moved');
    // Called again (after reading the new content), it re-anchors
    const again = await call('set_feature_guide_anchor', { workspace: EWS, feature_key: 'feat', anchor_commit: tip, from_agent_id: 'fgverif-p-a' });
    assert.equal(again.action, 'reanchored', JSON.stringify(again));
    assert.equal(anchorNow(), tip);
  });
});
