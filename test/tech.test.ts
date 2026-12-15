import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  registerSetTech,
  registerDeleteTech,
  registerRenameTech,
  registerSetTechStatus,
  registerLinkTechGuide,
  registerLinkTech,
} from '../src/tools/tech/curate';
import { registerSetTechUsage, registerRemoveTechUsage } from '../src/tools/tech/usage';
import { registerGetTech, registerListTech, registerSearchTech } from '../src/tools/tech/read';
import {
  registerSetTechCategory,
  registerRenameTechCategory,
  registerDeleteTechCategory,
} from '../src/tools/tech/categories';
import { registerDeleteFeatureGuide } from '../src/tools/feature-guide/structure';
import { isReviewOverdue } from '../src/tech/nodes';
import { db, sqlite } from '../src/db';
import { featureGuides } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';
import { forgetSessionAuth, setSessionAuth, type SessionAuth } from '../src/mcp/session-auth';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerSetTech,
  registerDeleteTech,
  registerRenameTech,
  registerSetTechStatus,
  registerLinkTechGuide,
  registerLinkTech,
  registerSetTechUsage,
  registerRemoveTechUsage,
  registerGetTech,
  registerListTech,
  registerSearchTech,
  registerSetTechCategory,
  registerRenameTechCategory,
  registerDeleteTechCategory,
  registerDeleteFeatureGuide,
]);

// 큐레이터 문(사람 로그인 3단계 ② B · src/auth/principal.ts curatorLoginOk) — 세션 로그인 갈래로 부른다.
//   FRIEND = 허용 목록 밖 갈래(허브끼리 대화의 친구 연결 꼴) · LOGIN = 이 허브의 MCP 로그인. HUB_TOKEN 은 읽지 않는다.
const FRIEND = 'tech-friend';
const LOGIN = 'tech-login';
setSessionAuth(FRIEND, { kind: 'friend' as SessionAuth['kind'], ip: '192.168.0.9' });
setSessionAuth(LOGIN, { kind: 'oauth', userId: 'u1', familyId: 'f1', clientId: 'c1', ip: '192.168.0.9' });
const callAs = async (sid: string, name: string, args: Record<string, unknown> = {}) =>
  JSON.parse((await (handlers[name] as (a: unknown, e: unknown) => Promise<{ content: Array<{ text: string }> }>)(args, { sessionId: sid })).content[0].text);

let app: FastifyInstance;

const keysOf = (r: { tech?: { tech_key: string }[] }): string[] => (r.tech ?? []).map((t) => t.tech_key);

before(async () => {
  await call('register_agent', { workspace: 'tw', project: 'a', laptop: 'x' }); // -> tw-a-x (project a)
  await call('register_agent', { workspace: 'tw', project: 'b', laptop: 'x' }); // -> tw-b-x (project b, self-scoping)
  // set_feature_guide는 git 하드게이트(repo+anchor 실재 요구)라 유닛에선 노드를 직접 삽입해
  // link_tech_guide의 경로 해석만 검증한다.
  const now = new Date().toISOString();
  db.insert(featureGuides)
    .values({ id: 'fg_techtest', workspaceId: 'tw', parentId: null, slug: 'sqlite-wal', title: 'SQLite WAL', kind: 'guide', createdAt: now, updatedAt: now })
    .run();
  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  forgetSessionAuth(FRIEND);
  forgetSessionAuth(LOGIN);
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('tech — CRUD + taxonomy', () => {
  test('set_tech creates then updates (tech_key normalized, author + categories preserved on update)', async () => {
    const r = await call('set_tech', {
      tech_key: 'gRPC',
      title: 'gRPC',
      summary: 'RPC 프레임워크',
      categories: ['communication/rpc', 'architecture'],
      from_agent_id: 'tw-a-x',
    });
    assert.equal(r.action, 'created');
    assert.equal(r.tech_key, 'grpc', 'tech_key lowercased');

    const g = await call('get_tech', { tech_key: 'grpc' });
    assert.equal(g.title, 'gRPC');
    assert.equal(g.status, 'Assess', 'new node defaults to Assess ring');
    assert.deepEqual(g.categories.slice().sort(), ['architecture', 'communication/rpc']);
    assert.equal(g.author, 'tw-a-x');

    // update by a DIFFERENT agent, omitting categories → author + categories preserved
    const r2 = await call('set_tech', { tech_key: 'grpc', title: 'gRPC v2', summary: 'updated', from_agent_id: 'tw-b-x' });
    assert.equal(r2.action, 'updated');
    const g2 = await call('get_tech', { tech_key: 'grpc' });
    assert.equal(g2.title, 'gRPC v2');
    assert.equal(g2.author, 'tw-a-x', 'original author preserved on edit');
    assert.deepEqual(g2.categories.slice().sort(), ['architecture', 'communication/rpc'], 'categories preserved when omitted');
  });

  test('invalid category root rejected', async () => {
    const r = await call('set_tech', { tech_key: 'badcat', title: 'Bad', categories: ['nonsense/foo'] });
    assert.equal(r.error, 'invalid_category');
    assert.ok(Array.isArray(r.valid_roots));
  });

  test('get_tech on missing → tech_not_found', async () => {
    const r = await call('get_tech', { tech_key: 'does-not-exist' });
    assert.equal(r.error, 'tech_not_found');
  });

  test('supersedes resolves an existing tech_key, rejects a missing one', async () => {
    await call('set_tech', { tech_key: 'soap', title: 'SOAP', categories: ['communication'] });
    const ok = await call('set_tech', { tech_key: 'grpc', title: 'gRPC v2', supersedes: 'soap' });
    assert.ok(!ok.error);
    const bad = await call('set_tech', { tech_key: 'grpc', title: 'gRPC v2', supersedes: 'ghost-tech' });
    assert.equal(bad.error, 'supersedes_not_found');
  });

  test('get_tech surfaces the supersedes target as {tech_key,title,status} (현재 대안 join, MCP + REST)', async () => {
    await call('set_tech', { tech_key: 'ss-old', title: 'Old Thing', categories: ['practices'] });
    await call('set_tech_status', { tech_key: 'ss-old', status: 'Adopt' });
    await call('set_tech', { tech_key: 'ss-new', title: 'New Thing', categories: ['practices'], supersedes: 'ss-old' });

    // MCP wire (snake_case): supersedes = 대상 노드의 title + status 조인
    const g = await call('get_tech', { tech_key: 'ss-new' });
    assert.ok(g.supersedes, 'supersedes target resolved');
    assert.equal(g.supersedes.tech_key, 'ss-old');
    assert.equal(g.supersedes.title, 'Old Thing');
    assert.equal(g.supersedes.status, 'Adopt', 'target status joined (not the successor status)');

    // 계보 없는 노드 → supersedes null (supersedes_id null)
    const g2 = await call('get_tech', { tech_key: 'ss-old' });
    assert.equal(g2.supersedes, null, 'no lineage → null');

    // REST 상세(camelCase)도 동일 조인 노출
    const res = await app.inject({ method: 'GET', url: '/tech/ss-new' });
    const body = res.json().data;
    assert.equal(body.supersedes.techKey, 'ss-old', 'REST camelCase join');
    assert.equal(body.supersedes.status, 'Adopt');
  });

  test('list filters by category (exact + descendant) and status', async () => {
    await call('set_tech', { tech_key: 'postgres', title: 'PostgreSQL', categories: ['dbms'] });
    await call('set_tech', { tech_key: 'redis', title: 'Redis', categories: ['dbms/cache'] });
    await call('set_tech_status', { tech_key: 'postgres', status: 'Adopt' });

    const dbmsList = await call('list_tech', { category: 'dbms' });
    const dbmsKeys = keysOf(dbmsList);
    assert.ok(dbmsKeys.includes('postgres') && dbmsKeys.includes('redis'), 'dbms matches exact + descendant');
    assert.ok(!dbmsKeys.includes('grpc'), 'grpc excluded from dbms');

    const cacheList = await call('list_tech', { category: 'dbms/cache' });
    assert.deepEqual(keysOf(cacheList), ['redis']);

    const adoptList = await call('list_tech', { status: 'Adopt' });
    assert.ok(keysOf(adoptList).includes('postgres'));
    assert.ok(!keysOf(adoptList).includes('redis'), 'redis is Assess, not Adopt');

    // categories_top는 이제 DB(tech_categories 루트) 파생·정렬순 — 하드코딩 6 상수 대신 라이브 루트 목록.
    assert.deepEqual(dbmsList.categories_top, [
      'algorithms',
      'architecture',
      'communication',
      'dbms',
      'design-patterns',
      'practices',
    ]);
  });

  test('multi-category node appears under EACH of its category filters', async () => {
    const comm = keysOf(await call('list_tech', { category: 'communication' }));
    const arch = keysOf(await call('list_tech', { category: 'architecture' }));
    assert.ok(comm.includes('grpc'), 'under communication');
    assert.ok(arch.includes('grpc'), 'under architecture');
  });

  test('search_tech matches title/summary/tech_key; empty q rejected', async () => {
    const hit = await call('search_tech', { q: 'postgre' });
    assert.ok(keysOf(hit).includes('postgres'));
    const empty = await call('search_tech', { q: '   ' });
    assert.equal(empty.error, 'invalid_query');
  });
});

describe('tech — status ring', () => {
  // its own node, so every test here also runs alone (--test-name-pattern, which the mutation runner uses)
  before(async () => {
    const r = await call('set_tech', { tech_key: 'ring-demo', title: 'Ring demo', categories: ['practices'], from_agent_id: 'tw-a-x' });
    assert.equal(r.action, 'created', JSON.stringify(r));
  });

  test('set_tech_status sets ring + review_date', async () => {
    const r = await call('set_tech_status', { tech_key: 'ring-demo', status: 'Trial', review_date: '2026-12-01' });
    assert.equal(r.status, 'Trial');
    const g = await call('get_tech', { tech_key: 'ring-demo' });
    assert.equal(g.status, 'Trial');
    assert.equal(g.review_date, '2026-12-01');
  });

  test('set_tech_status on missing tech → tech_not_found', async () => {
    const r = await call('set_tech_status', { tech_key: 'nope', status: 'Adopt' });
    assert.equal(r.error, 'tech_not_found');
  });

  test('⭐ review_date 는 달력에 있는 YYYY-MM-DD 만 — 아니면 invalid_review_date · 아무것도 안 바꾼다(리포트 #2211 리포트-7)', async () => {
    await call('set_tech_status', { tech_key: 'ring-demo', status: 'Trial', review_date: '2026-12-01' });
    // "2026/10/30" 은 문자열 비교라 영영 "검토 지남"이 안 되고 · 2026-02-30 은 없는 날이다(리포트 review_at 과 같은 검사)
    for (const bad of ['2026/10/30', '2026-02-30', '2026-13-01', '30-10-2026', 'next week', ' 2026-12-01']) {
      const r = await call('set_tech_status', { tech_key: 'ring-demo', status: 'Hold', review_date: bad });
      assert.equal(r.error, 'invalid_review_date', bad);
    }
    const g = await call('get_tech', { tech_key: 'ring-demo' });
    assert.equal(g.status, 'Trial', '거절한 호출은 링도 안 바꾼다');
    assert.equal(g.review_date, '2026-12-01');
    // 빈 값은 예전 그대로 받는다(검토일 비우기)
    const cleared = await call('set_tech_status', { tech_key: 'ring-demo', status: 'Trial', review_date: '' });
    assert.equal(cleared.error, undefined, JSON.stringify(cleared));
  });
});

describe('tech — usage self-scoping', () => {
  test('usage is scoped to the caller agent; each agent removes only its own', async () => {
    await call('set_tech', { tech_key: 'usagetech', title: 'UsageTech', categories: ['practices'] });
    await call('set_tech_usage', { tech_key: 'usagetech', from_agent_id: 'tw-a-x', note: 'a uses it' });
    await call('set_tech_usage', { tech_key: 'usagetech', from_agent_id: 'tw-b-x' });

    const g = await call('get_tech', { tech_key: 'usagetech' });
    assert.equal(g.usage.length, 2);
    const scopes = g.usage.map((u: { workspace: string; project: string }) => `${u.workspace}/${u.project}`).sort();
    assert.deepEqual(scopes, ['tw/a', 'tw/b']);

    // agent A removes → only B's usage remains (self-scoped)
    const rm = await call('remove_tech_usage', { tech_key: 'usagetech', from_agent_id: 'tw-a-x' });
    assert.equal(rm.action, 'removed');
    const g2 = await call('get_tech', { tech_key: 'usagetech' });
    assert.equal(g2.usage.length, 1);
    assert.equal(g2.usage[0].project, 'b');
  });

  test('list filter by workspace/project is usage-based', async () => {
    const byB = keysOf(await call('list_tech', { workspace: 'tw', project: 'b' }));
    assert.ok(byB.includes('usagetech'), 'b still uses usagetech');
    const byA = keysOf(await call('list_tech', { project: 'a' }));
    assert.ok(!byA.includes('usagetech'), "a's usage was removed");
  });

  test('usage with a ghost agent → agent_not_found', async () => {
    const r = await call('set_tech_usage', { tech_key: 'usagetech', from_agent_id: 'ghost-agent' });
    assert.equal(r.error, 'agent_not_found');
  });
});

describe('tech — feature_guide link', () => {
  test('link_tech_guide adds then removes a link (resolved to current path)', async () => {
    await call('set_tech', { tech_key: 'sqlite-wal', title: 'SQLite WAL', categories: ['dbms'] });
    const r = await call('link_tech_guide', { tech_key: 'sqlite-wal', workspace: 'tw', feature_key: 'sqlite-wal', from_agent_id: 'tw-a-x' });
    assert.equal(r.action, 'added');
    assert.equal(r.feature_guide_id, 'fg_techtest');

    const g = await call('get_tech', { tech_key: 'sqlite-wal' });
    assert.equal(g.guide_links.length, 1);
    assert.equal(g.guide_links[0].path, 'sqlite-wal');
    assert.equal(g.guide_links[0].workspace, 'tw');
    assert.equal(g.guide_links[0].exists, true);

    const rm = await call('link_tech_guide', { tech_key: 'sqlite-wal', workspace: 'tw', feature_key: 'sqlite-wal', mode: 'remove' });
    assert.equal(rm.action, 'removed');
    const g2 = await call('get_tech', { tech_key: 'sqlite-wal' });
    assert.equal(g2.guide_links.length, 0);
  });

  test('link to a missing guide → guide_not_found', async () => {
    const r = await call('link_tech_guide', { tech_key: 'sqlite-wal', workspace: 'tw', feature_key: 'no/such/guide' });
    assert.equal(r.error, 'guide_not_found');
  });
});

describe('tech — related links (link_tech)', () => {
  const relKeys = (r: { related?: { tech_key: string }[] }): string[] =>
    (r.related ?? []).map((x) => x.tech_key);

  // 격리된 노드 집합('rel-*') — 다른 describe 블록의 상태와 충돌하지 않도록.
  before(async () => {
    await call('set_tech', { tech_key: 'rel-mcp', title: 'MCP', categories: ['communication/protocol'], from_agent_id: 'tw-a-x' });
    await call('set_tech', { tech_key: 'rel-http', title: 'Streamable HTTP', categories: ['communication/transport'] });
    await call('set_tech_status', { tech_key: 'rel-http', status: 'Adopt' });
    await call('set_tech', { tech_key: 'rel-node', title: 'MCP Node Server', categories: ['architecture'] });
  });

  test('link_tech resolves related to {tech_key,title,status}; self + unknown ignored (MCP + REST)', async () => {
    const r = await call('link_tech', {
      tech_key: 'rel-node',
      related: ['rel-mcp', 'rel-http', 'rel-node', 'ghost-tech'], // self + unknown mixed in
      mode: 'add',
      from_agent_id: 'tw-a-x',
    });
    assert.equal(r.related_count, 2, 'self-link + unknown key dropped');
    assert.deepEqual(relKeys(r), ['rel-mcp', 'rel-http'], 'input order preserved');
    assert.deepEqual(r.unresolved_links, ['ghost-tech']);

    // MCP get_tech join = 대상 노드의 title + 현재 status
    const g = await call('get_tech', { tech_key: 'rel-node' });
    assert.equal(g.related.length, 2);
    const http = g.related.find((x: { tech_key: string }) => x.tech_key === 'rel-http');
    assert.equal(http.title, 'Streamable HTTP');
    assert.equal(http.status, 'Adopt', 'target status joined (read-time)');

    // REST 상세(camelCase)도 동일 조인 노출
    const res = await app.inject({ method: 'GET', url: '/tech/rel-node' });
    const body = res.json().data;
    assert.equal(body.related.length, 2);
    assert.equal(body.related[0].techKey, 'rel-mcp', 'REST camelCase');
  });

  test('mode replace / add / remove', async () => {
    const rep = await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp'], mode: 'replace' });
    assert.deepEqual(relKeys(rep), ['rel-mcp'], 'replace = 통째 교체');
    const add = await call('link_tech', { tech_key: 'rel-node', related: ['rel-http'], mode: 'add' });
    assert.deepEqual(relKeys(add).slice().sort(), ['rel-http', 'rel-mcp'], 'add = 합집합');
    const rm = await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp'], mode: 'remove' });
    assert.deepEqual(relKeys(rm), ['rel-http'], 'remove = 지정 제거');
    const def = await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp', 'rel-http'] });
    assert.equal(def.mode, 'replace', 'default mode = replace');
    assert.equal(def.related_count, 2);
  });

  test('no-op link (unchanged set) skips the write — action noop, updatedAt unchanged', async () => {
    await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp'], mode: 'replace' });
    const before = (await call('get_tech', { tech_key: 'rel-node' })).updated_at;
    assert.equal((await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp'], mode: 'replace' })).action, 'noop', 'identical replace');
    assert.equal((await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp'], mode: 'add' })).action, 'noop', 'add already-present');
    assert.equal((await call('link_tech', { tech_key: 'rel-node', related: ['ghost-x'], mode: 'remove' })).action, 'noop', 'remove absent/unresolved');
    assert.equal((await call('get_tech', { tech_key: 'rel-node' })).updated_at, before, 'updatedAt unchanged across no-ops');
    // a genuine change bumps updatedAt + action updated
    assert.equal((await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp', 'rel-http'], mode: 'replace' })).action, 'updated', 'real change bumps');
  });

  test('related link survives rename of the target (stored as immutable tech_id)', async () => {
    await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp', 'rel-http'], mode: 'replace' });
    await call('rename_tech', { tech_key: 'rel-mcp', new_key: 'rel-mcp-renamed' });
    const g = await call('get_tech', { tech_key: 'rel-node' });
    const keys = relKeys(g);
    assert.ok(keys.includes('rel-mcp-renamed'), 'related renders the renamed key (id link survived)');
    assert.ok(!keys.includes('rel-mcp'), 'old key gone');
    await call('rename_tech', { tech_key: 'rel-mcp-renamed', new_key: 'rel-mcp' }); // restore for later tests
  });

  test('delete_tech scrubs related pointers in other nodes (related_from count)', async () => {
    await call('link_tech', { tech_key: 'rel-node', related: ['rel-mcp', 'rel-http'], mode: 'replace' });
    await call('set_tech', { tech_key: 'rel-doomed', title: 'Doomed' });
    await call('link_tech', { tech_key: 'rel-node', related: ['rel-doomed'], mode: 'add' });
    assert.ok(relKeys(await call('get_tech', { tech_key: 'rel-node' })).includes('rel-doomed'), 'linked before delete');

    const del = await call('delete_tech', { tech_key: 'rel-doomed' });
    assert.equal(del.scrubbed.related_from, 1, 'one holder scrubbed');
    const keys = relKeys(await call('get_tech', { tech_key: 'rel-node' }));
    assert.ok(!keys.includes('rel-doomed'), 'deleted target removed from related');
    assert.deepEqual(keys.slice().sort(), ['rel-http', 'rel-mcp'], 'survivors intact');
  });

  test('link_tech is curator-gated (login session — stage 3 ② B)', async () => {
    assert.equal((await callAs(FRIEND, 'link_tech', { tech_key: 'rel-node', related: ['rel-mcp'] })).error, 'unauthorized', 'gated for a non-login kind');
    assert.ok(!(await callAs(LOGIN, 'link_tech', { tech_key: 'rel-node', related: ['rel-mcp'] })).error, 'accepts a login session without any key');
  });

  test('link_tech on a missing source node → tech_not_found', async () => {
    const r = await call('link_tech', { tech_key: 'no-such-node', related: ['rel-mcp'] });
    assert.equal(r.error, 'tech_not_found');
  });
});

describe('tech — curator write gate (login session · stage 3 ② B · HUB_TOKEN ignored)', () => {
  test('login session = curator (no key) · non-login kind rejected · HUB_TOKEN changes nothing · usage stays open', async () => {
    const saved = process.env.HUB_TOKEN;
    try {
      process.env.HUB_TOKEN = 'secret';
      assert.ok(!(await callAs(LOGIN, 'set_tech', { tech_key: 'g1', title: 'G1', from_agent_id: 'tw-a-x' })).error, 'login session, no key');
      assert.ok(!(await callAs(LOGIN, 'set_tech', { tech_key: 'g2', title: 'G2', token: 'nope' })).error, 'a stray old key is ignored');
      assert.equal((await callAs(FRIEND, 'set_tech', { tech_key: 'g3', title: 'G3', token: 'secret' })).error, 'unauthorized', 'non-login kind rejected even with the old key');
      // curator gate also protects status + link
      assert.equal((await callAs(FRIEND, 'set_tech_status', { tech_key: 'g2', status: 'Adopt' })).error, 'unauthorized', 'status gated');
      // usage writes are OPEN for any session
      assert.ok(!(await callAs(FRIEND, 'set_tech_usage', { tech_key: 'g2', from_agent_id: 'tw-a-x' })).error, 'usage open');
    } finally {
      if (saved === undefined) delete process.env.HUB_TOKEN;
      else process.env.HUB_TOKEN = saved;
    }
  });
});

describe('tech — review-fix regressions', () => {
  test('deleting a tech-linked feature_guide scrubs the link (no FK violation)', async () => {
    const now = new Date().toISOString();
    db.insert(featureGuides)
      .values({ id: 'fg_del', workspaceId: 'tw', parentId: null, slug: 'del-target', title: 'Del', kind: 'guide', createdAt: now, updatedAt: now })
      .run();
    await call('set_tech', { tech_key: 'deltech', title: 'DelTech', categories: ['practices'] });
    const linked = await call('link_tech_guide', { tech_key: 'deltech', workspace: 'tw', feature_key: 'del-target' });
    assert.equal(linked.action, 'added');
    // before the fix this raised a FOREIGN KEY constraint (guide undeletable); now it scrubs + deletes.
    const del = await call('delete_feature_guide', { workspace: 'tw', feature_key: 'del-target' });
    assert.ok(!del.error, `delete should succeed, got ${JSON.stringify(del)}`);
    assert.equal(del.deleted, true);
    const g = await call('get_tech', { tech_key: 'deltech' });
    assert.equal(g.guide_links.length, 0, 'link scrubbed on guide delete');
  });

  test('category filter escapes LIKE wildcards (underscore is literal, no over-match)', async () => {
    await call('set_tech', { tech_key: 'kv', title: 'KV', categories: ['dbms/key_value'] });
    await call('set_tech', { tech_key: 'kx', title: 'KX', categories: ['dbms/keyxvalue/store'] });
    const hit = keysOf(await call('list_tech', { category: 'dbms/key_value' }));
    assert.ok(hit.includes('kv'), 'key_value exact/descendant matches kv');
    assert.ok(!hit.includes('kx'), 'underscore must not wildcard-match keyxvalue');
  });

  test('search escapes LIKE wildcards (a_b does not match axb)', async () => {
    await call('set_tech', { tech_key: 'axb-node', title: 'axb', categories: ['practices'] });
    const res = keysOf(await call('search_tech', { q: 'a_b' }));
    assert.ok(!res.includes('axb-node'), 'underscore must not match the literal x');
  });

  test('supersedes="" preserves an existing lineage (no silent wipe)', async () => {
    await call('set_tech', { tech_key: 'sup-a', title: 'A', categories: ['practices'] });
    await call('set_tech', { tech_key: 'sup-b', title: 'B', categories: ['practices'], supersedes: 'sup-a' });
    const before = await call('get_tech', { tech_key: 'sup-b' });
    assert.ok(before.supersedes_id, 'lineage set');
    await call('set_tech', { tech_key: 'sup-b', title: 'B2', supersedes: '' }); // empty → preserve, not wipe
    const after = await call('get_tech', { tech_key: 'sup-b' });
    assert.equal(after.supersedes_id, before.supersedes_id, 'empty supersedes preserves lineage');
  });
});

describe('tech — delete', () => {
  test('delete_tech removes the node and scrubs its M:N rows (categories, usage, guide link)', async () => {
    const now = new Date().toISOString();
    db.insert(featureGuides)
      .values({ id: 'fg_delfull', workspaceId: 'tw', parentId: null, slug: 'del-full-guide', title: 'DelFull', kind: 'guide', createdAt: now, updatedAt: now })
      .run();
    await call('set_tech', { tech_key: 'del-full', title: 'DelFull', categories: ['practices', 'dbms'], from_agent_id: 'tw-a-x' });
    await call('set_tech_usage', { tech_key: 'del-full', from_agent_id: 'tw-a-x' });
    await call('link_tech_guide', { tech_key: 'del-full', workspace: 'tw', feature_key: 'del-full-guide' });

    const del = await call('delete_tech', { tech_key: 'del-full', from_agent_id: 'tw-a-x' });
    assert.ok(!del.error, `delete should succeed, got ${JSON.stringify(del)}`);
    assert.equal(del.action, 'deleted');
    assert.equal(del.scrubbed.categories, 2, 'both categories scrubbed');
    assert.equal(del.scrubbed.usage, 1, 'usage row scrubbed');
    assert.equal(del.scrubbed.guide_links, 1, 'guide link scrubbed');

    assert.equal((await call('get_tech', { tech_key: 'del-full' })).error, 'tech_not_found', 'node gone');
    assert.ok(!keysOf(await call('list_tech', {})).includes('del-full'), 'not listed after delete');
  });

  test('delete_tech nulls out dangling supersedes pointers (deleting a superseded predecessor keeps its successor)', async () => {
    await call('set_tech', { tech_key: 'del-pred', title: 'Predecessor', categories: ['practices'] });
    await call('set_tech', { tech_key: 'del-succ', title: 'Successor', categories: ['practices'], supersedes: 'del-pred' });
    assert.ok((await call('get_tech', { tech_key: 'del-succ' })).supersedes_id, 'lineage established');

    // before the self-ref scrub this raised a FOREIGN KEY constraint (predecessor undeletable).
    const del = await call('delete_tech', { tech_key: 'del-pred' });
    assert.ok(!del.error, `delete should succeed, got ${JSON.stringify(del)}`);
    assert.equal(del.scrubbed.superseded_by, 1, 'one dangling supersedes pointer cleared');

    const succ = await call('get_tech', { tech_key: 'del-succ' });
    assert.ok(!succ.error, 'successor survives the predecessor delete');
    assert.equal(succ.supersedes_id, null, 'successor supersedes pointer nulled, not left dangling');
  });

  test('delete_tech on a missing key → tech_not_found', async () => {
    assert.equal((await call('delete_tech', { tech_key: 'never-existed' })).error, 'tech_not_found');
  });

  test('delete_tech is curator-gated (login session)', async () => {
    await callAs(LOGIN, 'set_tech', { tech_key: 'del-gated', title: 'Gated' });
    assert.equal((await callAs(FRIEND, 'delete_tech', { tech_key: 'del-gated' })).error, 'unauthorized', 'delete rejected for a non-login kind');
    assert.ok((await call('get_tech', { tech_key: 'del-gated' })).error !== 'tech_not_found', 'still present after rejected delete');
    assert.equal((await callAs(LOGIN, 'delete_tech', { tech_key: 'del-gated' })).action, 'deleted', 'delete accepted for a login session');
  });
});

describe('tech — rename', () => {
  test('rename_tech changes tech_key and preserves all links (joins on tech_id, not tech_key)', async () => {
    const now = new Date().toISOString();
    db.insert(featureGuides)
      .values({ id: 'fg_rntest', workspaceId: 'tw', parentId: null, slug: 'rn-guide', title: 'RnGuide', kind: 'guide', createdAt: now, updatedAt: now })
      .run();
    await call('set_tech', { tech_key: 'rn-old', title: 'RenameMe', categories: ['practices', 'dbms'], from_agent_id: 'tw-a-x' });
    await call('set_tech_usage', { tech_key: 'rn-old', from_agent_id: 'tw-a-x', note: 'a uses it' });
    await call('link_tech_guide', { tech_key: 'rn-old', workspace: 'tw', feature_key: 'rn-guide' });
    const id = (await call('get_tech', { tech_key: 'rn-old' })).id;

    const r = await call('rename_tech', { tech_key: 'rn-old', new_key: 'rn-kept', from_agent_id: 'tw-a-x' });
    assert.equal(r.action, 'renamed');
    assert.equal(r.id, id, 'identity (tech_id) unchanged across rename');

    assert.equal((await call('get_tech', { tech_key: 'rn-old' })).error, 'tech_not_found', 'old key gone');
    const after = await call('get_tech', { tech_key: 'rn-kept' });
    assert.equal(after.id, id, 'same node under new key');
    assert.deepEqual(after.categories.slice().sort(), ['dbms', 'practices'], 'categories preserved');
    assert.equal(after.usage.length, 1, 'usage preserved');
    assert.equal(after.guide_links.length, 1, 'guide link preserved across rename');
    assert.equal(after.author, 'tw-a-x', 'author preserved');
  });

  test('rename_tech normalizes the new key (spaces/case → slug)', async () => {
    await call('set_tech', { tech_key: 'rn-norm', title: 'Norm', categories: ['practices'] });
    const r = await call('rename_tech', { tech_key: 'rn-norm', new_key: 'RN Normed' });
    assert.equal(r.action, 'renamed');
    assert.equal(r.new_key, 'rn-normed', 'new_key normalized');
    assert.ok(!(await call('get_tech', { tech_key: 'rn-normed' })).error, 'reachable under normalized key');
  });

  test('rename to an existing key → tech_key_conflict (UNIQUE), leaves source untouched', async () => {
    await call('set_tech', { tech_key: 'rn-x', title: 'X', categories: ['practices'] });
    await call('set_tech', { tech_key: 'rn-y', title: 'Y', categories: ['practices'] });
    const r = await call('rename_tech', { tech_key: 'rn-x', new_key: 'rn-y' });
    assert.equal(r.error, 'tech_key_conflict');
    assert.ok(r.existing_id, 'reports the occupying node id');
    assert.ok(!(await call('get_tech', { tech_key: 'rn-x' })).error, 'rn-x untouched after rejected rename');
  });

  test('rename to the same key (after normalization) → noop', async () => {
    await call('set_tech', { tech_key: 'rn-noop', title: 'Noop', categories: ['practices'] });
    const r = await call('rename_tech', { tech_key: 'rn-noop', new_key: 'RN-NOOP' });
    assert.equal(r.action, 'noop');
    assert.ok(!(await call('get_tech', { tech_key: 'rn-noop' })).error, 'still present');
  });

  test('rename a missing node → tech_not_found', async () => {
    assert.equal((await call('rename_tech', { tech_key: 'rn-ghost', new_key: 'rn-z' })).error, 'tech_not_found');
  });

  test('rename_tech is curator-gated (login session)', async () => {
    await callAs(LOGIN, 'set_tech', { tech_key: 'rn-gated', title: 'Gated' });
    assert.equal((await callAs(FRIEND, 'rename_tech', { tech_key: 'rn-gated', new_key: 'rn-gated2' })).error, 'unauthorized', 'rename rejected for a non-login kind');
    assert.equal((await callAs(LOGIN, 'rename_tech', { tech_key: 'rn-gated', new_key: 'rn-gated2' })).action, 'renamed', 'rename accepted for a login session');
  });
});

describe('tech — review-date overdue signal', () => {
  test('isReviewOverdue: past→true; today/future/null→false (pure, explicit today, strict <)', () => {
    const today = '2026-07-11';
    assert.equal(isReviewOverdue('2020-01-01', today), true, 'past date is overdue');
    assert.equal(isReviewOverdue('2999-01-01', today), false, 'future date not overdue');
    assert.equal(isReviewOverdue(today, today), false, 'exactly today is not overdue (strict <)');
    assert.equal(isReviewOverdue(null, today), false, 'no review date → not overdue');
    assert.equal(isReviewOverdue(undefined, today), false, 'undefined → not overdue');
  });

  test('review_overdue surfaces through get_tech, list_tech, and REST (camelCase)', async () => {
    await call('set_tech', { tech_key: 'ovd-past', title: 'Past', categories: ['practices'] });
    await call('set_tech_status', { tech_key: 'ovd-past', status: 'Assess', review_date: '2020-01-01' });
    await call('set_tech', { tech_key: 'ovd-future', title: 'Future', categories: ['practices'] });
    await call('set_tech_status', { tech_key: 'ovd-future', status: 'Adopt', review_date: '2999-12-31' });
    await call('set_tech', { tech_key: 'ovd-none', title: 'None', categories: ['practices'] });

    assert.equal((await call('get_tech', { tech_key: 'ovd-past' })).review_overdue, true, 'past → overdue');
    assert.equal((await call('get_tech', { tech_key: 'ovd-future' })).review_overdue, false, 'future → not overdue');
    assert.equal((await call('get_tech', { tech_key: 'ovd-none' })).review_overdue, false, 'no date → not overdue');

    const list = await call('list_tech', {});
    const byKey = Object.fromEntries(
      (list.tech ?? []).map((t: { tech_key: string; review_overdue: boolean }) => [t.tech_key, t.review_overdue]),
    );
    assert.equal(byKey['ovd-past'], true, 'summary carries overdue for past');
    assert.equal(byKey['ovd-future'], false, 'summary not overdue for future');

    const res = await app.inject({ method: 'GET', url: '/tech/ovd-past' });
    assert.equal(res.json().data.reviewOverdue, true, 'REST exposes reviewOverdue (camelCase)');
  });
});

describe('tech — REST read surface', () => {
  test('GET /tech lists with facets + categoriesTop', async () => {
    const res = await app.inject({ method: 'GET', url: '/tech' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.ok(Array.isArray(body.data));
    assert.equal(body.categoriesTop.length, 6);
  });

  test('GET /tech says when the list is cut at the limit — total · limit · truncated (audit #3780 D-5)', async () => {
    // Its own rows — the test also runs alone (the mutation runner picks tests by name)
    for (const k of ['cut-a', 'cut-b']) await call('set_tech', { tech_key: k, title: k, categories: ['practices'] });
    const whole = (await app.inject({ method: 'GET', url: '/tech?limit=500' })).json();
    assert.ok(whole.total >= 2);
    assert.deepEqual([whole.data.length, whole.limit, whole.truncated], [whole.total, 500, false]);
    const cut = (await app.inject({ method: 'GET', url: '/tech?limit=1' })).json();
    assert.deepEqual([cut.data.length, cut.total, cut.limit, cut.truncated], [1, whole.total, 1, true]);
  });

  test('GET /tech/:key → detail (camelCase) + 404', async () => {
    const ok = await app.inject({ method: 'GET', url: '/tech/grpc' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().data.techKey, 'grpc');

    const missing = await app.inject({ method: 'GET', url: '/tech/nope' });
    assert.equal(missing.statusCode, 404);
  });

  test('GET /tech/search?q= filters; missing q → 400', async () => {
    const hit = await app.inject({ method: 'GET', url: '/tech/search?q=postgre' });
    assert.equal(hit.statusCode, 200);
    assert.ok(hit.json().data.some((t: { techKey: string }) => t.techKey === 'postgres'));

    const bad = await app.inject({ method: 'GET', url: '/tech/search' });
    assert.equal(bad.statusCode, 400);
  });

  test('GET /tech/categories includes the 6 roots', async () => {
    const res = await app.inject({ method: 'GET', url: '/tech/categories' });
    assert.equal(res.statusCode, 200);
    const data = res.json().data as { category: string; count: number }[];
    const cats = data.map((c) => c.category);
    for (const root of ['communication', 'dbms', 'design-patterns', 'algorithms', 'architecture', 'practices']) {
      assert.ok(cats.includes(root), `root ${root} present`);
    }
    // count is descendant-inclusive: grpc lives under communication/rpc, so 'communication' > 0
    const comm = data.find((c) => c.category === 'communication');
    assert.ok(comm && comm.count >= 1, 'communication count includes descendants (grpc under communication/rpc)');
  });

  test('GET /tech/:key/usage returns usage rows', async () => {
    const res = await app.inject({ method: 'GET', url: '/tech/usagetech/usage' });
    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(res.json().data));
  });
});

// ─── 카테고리 택소노미 CRUD (하드코딩 6루트 제거 — tech_categories 노드 큐레이터 관리) ──
describe('tech — category taxonomy CRUD (data-driven roots)', () => {
  test('set_tech_category creates a NEW root, enabling set_tech to use it', async () => {
    const created = await call('set_tech_category', { path: 'security' });
    assert.equal(created.action, 'created');
    assert.equal(created.path, 'security');
    assert.equal(created.parent_id, null);

    const list = await call('list_tech', {});
    assert.ok(list.categories_top.includes('security'), 'new root surfaces in categories_top');

    // set_tech can now attach under the new root; sub-path auto-created
    const t = await call('set_tech', { tech_key: 'jwt', title: 'JWT', categories: ['security/auth'] });
    assert.equal(t.action, 'created');
    const got = await call('get_tech', { tech_key: 'jwt' });
    assert.deepEqual(got.categories, ['security/auth']);
  });

  test('set_tech rejects a category whose root is not a registered root', async () => {
    const res = await call('set_tech', { tech_key: 'zzz', title: 'ZZZ', categories: ['nope/foo'] });
    assert.equal(res.error, 'invalid_category');
    assert.ok(Array.isArray(res.valid_roots));
    assert.ok(!res.valid_roots.includes('nope'));
  });

  test('set_tech_category upserts (idempotent) + preserves title', async () => {
    const a = await call('set_tech_category', { path: 'architecture/patterns', title: 'Patterns' });
    assert.equal(a.action, 'created');
    const b = await call('set_tech_category', { path: 'architecture/patterns' });
    assert.equal(b.action, 'updated');
    assert.equal(b.title, 'Patterns'); // title 미지정 → 보존
  });

  test('rename_tech_category (slug) is O(1): membership stable, path re-derives', async () => {
    await call('set_tech', { tech_key: 'grpc2', title: 'gRPC2', categories: ['communication/rpc'] });
    const before = await call('get_tech', { tech_key: 'grpc2' });
    assert.ok(before.categories.includes('communication/rpc'));

    const r = await call('rename_tech_category', { path: 'communication/rpc', new_slug: 'remote-call' });
    assert.equal(r.action, 'renamed');
    assert.equal(r.new_path, 'communication/remote-call');

    const after = await call('get_tech', { tech_key: 'grpc2' });
    assert.ok(after.categories.includes('communication/remote-call'), 'tech shows renamed path (membership unchanged)');
    assert.ok(!after.categories.includes('communication/rpc'), 'old path gone');

    const filtered = keysOf(await call('list_tech', { category: 'communication/remote-call' }));
    assert.ok(filtered.includes('grpc2'), 'filter by new path finds the tech');
  });

  test('rename_tech_category rejects sibling conflict and cycle', async () => {
    await call('set_tech_category', { path: 'architecture/aaa' });
    await call('set_tech_category', { path: 'architecture/bbb' });
    const conflict = await call('rename_tech_category', { path: 'architecture/aaa', new_slug: 'bbb' });
    assert.equal(conflict.error, 'sibling_conflict');

    const cycle = await call('rename_tech_category', { path: 'architecture', new_parent_path: 'architecture/bbb' });
    assert.equal(cycle.error, 'category_cycle');
  });

  test('rename_tech_category reparents (to root, then under another)', async () => {
    await call('set_tech_category', { path: 'practices/movable' });
    const toRoot = await call('rename_tech_category', { path: 'practices/movable', new_parent_path: '' });
    assert.equal(toRoot.action, 'renamed');
    assert.equal(toRoot.new_path, 'movable');
    const under = await call('rename_tech_category', { path: 'movable', new_parent_path: 'dbms' });
    assert.equal(under.new_path, 'dbms/movable');
  });

  test('delete_tech_category blocks a non-empty category by default', async () => {
    await call('set_tech', { tech_key: 'pgcat', title: 'PgCat', categories: ['dbms/cachething'] });
    const blocked = await call('delete_tech_category', { path: 'dbms' });
    assert.equal(blocked.error, 'category_not_empty');
    assert.ok(blocked.blocked === true);
    assert.ok(blocked.child_count >= 1 || blocked.member_count >= 1);
  });

  test('delete_tech_category cascade scrubs memberships + subtree', async () => {
    await call('set_tech_category', { path: 'toremove/child' });
    await call('set_tech', { tech_key: 'trtech', title: 'TR', categories: ['toremove/child'] });
    const del = await call('delete_tech_category', { path: 'toremove', mode: 'cascade' });
    assert.equal(del.action, 'deleted');
    assert.equal(del.mode, 'cascade');
    assert.ok(del.deleted_nodes >= 2, 'root + child deleted');
    const got = await call('get_tech', { tech_key: 'trtech' });
    assert.deepEqual(got.categories, [], 'tech left uncategorized (allowed)');
    const list = await call('list_tech', {});
    assert.ok(!list.categories_top.includes('toremove'), 'category gone from taxonomy');
  });

  test('delete_tech_category reassign moves members then deletes', async () => {
    await call('set_tech_category', { path: 'oldcat' });
    await call('set_tech_category', { path: 'newcat' });
    await call('set_tech', { tech_key: 'ratech', title: 'RA', categories: ['oldcat'] });
    const del = await call('delete_tech_category', { path: 'oldcat', mode: 'reassign', reassign_to: 'newcat' });
    assert.equal(del.action, 'deleted');
    assert.equal(del.reassigned_to, 'newcat');
    const got = await call('get_tech', { tech_key: 'ratech' });
    assert.ok(got.categories.includes('newcat'), 'member reassigned');
    assert.ok(!got.categories.includes('oldcat'));
  });

  test('delete_tech_category can delete an empty root (no hard 6-root lock)', async () => {
    await call('set_tech_category', { path: 'emptyroot' });
    const del = await call('delete_tech_category', { path: 'emptyroot' });
    assert.equal(del.action, 'deleted');
    const list = await call('list_tech', {});
    assert.ok(!list.categories_top.includes('emptyroot'));
  });

  test('curator gate: category writes 401 for a non-login kind · a login session needs no key', async () => {
    const noLogin = await callAs(FRIEND, 'set_tech_category', { path: 'gated' });
    assert.equal(noLogin.error, 'unauthorized');
    assert.equal(noLogin.status, 401);
    const ok = await callAs(LOGIN, 'set_tech_category', { path: 'gated' });
    assert.equal(ok.action, 'created');
  });

  test('REST POST/PATCH/DELETE /tech/categories (curator CRUD, kernel-shared)', async () => {
    const created = await app.inject({ method: 'POST', url: '/tech/categories', payload: { path: 'restroot/sub' } });
    assert.equal(created.statusCode, 200);
    assert.equal(created.json().ok, true);
    assert.equal(created.json().action, 'created');

    const cats = ((await app.inject({ method: 'GET', url: '/tech/categories' })).json().data as { category: string }[]).map((c) => c.category);
    assert.ok(cats.includes('restroot') && cats.includes('restroot/sub'), 'new root + sub surface in taxonomy');

    const renamed = await app.inject({ method: 'PATCH', url: '/tech/categories', payload: { path: 'restroot/sub', newSlug: 'child' } });
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().newPath, 'restroot/child');

    const deleted = await app.inject({ method: 'DELETE', url: '/tech/categories', payload: { path: 'restroot', mode: 'cascade' } });
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.json().action, 'deleted');
    const after = ((await app.inject({ method: 'GET', url: '/tech/categories' })).json().data as { category: string }[]).map((c) => c.category);
    assert.ok(!after.includes('restroot'), 'cascade removed the subtree');
  });

  test('REST DELETE block on non-empty → 409', async () => {
    await app.inject({ method: 'POST', url: '/tech/categories', payload: { path: 'blockme/kid' } });
    const blocked = await app.inject({ method: 'DELETE', url: '/tech/categories', payload: { path: 'blockme' } });
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().error, 'category_not_empty');
  });

  // M7(리포트 #2211 "3차 코드 점검" 01 절 · 11-12) — REST 는 body 의 mode 를 검사 없이 넘겼고 서비스는 block · reassign 이 아닌
  // 값을 전부 cascade(서브트리 삭제 + 멤버십 스크럽 · 되돌릴 수 없음)로 보냈다: 대소문자 "Block" 하나가 "막아라"를 "지워라"로.
  // MCP 는 zod enum 으로 막혀 있었다 — 이제 서비스(src/tech/category-nodes.ts)가 표로 검사한다(두 입구가 같은 판정).
  test('⭐ REST DELETE 모르는 mode(대소문자 · 오타 · 빈 글 · 숫자) = 400 unknown_mode · 서브트리 · 멤버십 그대로 (M7)', async () => {
    await app.inject({ method: 'POST', url: '/tech/categories', payload: { path: 'modeguard/kid' } });
    await call('set_tech', { tech_key: 'mgtech', title: 'MG', categories: ['modeguard/kid'] });
    for (const mode of ['Block', 'CASCADE', 'force', 'delete', '', 1, true, ['cascade']]) {
      const r = await app.inject({ method: 'DELETE', url: '/tech/categories', payload: { path: 'modeguard', mode } });
      assert.equal(r.statusCode, 400, `mode=${JSON.stringify(mode)} → ${r.statusCode} ${r.body}`);
      assert.equal(r.json().error, 'unknown_mode', JSON.stringify(mode));
      assert.deepEqual(r.json().modes, ['block', 'reassign', 'cascade']);
    }
    const cats = ((await app.inject({ method: 'GET', url: '/tech/categories' })).json().data as { category: string }[]).map((c) => c.category);
    assert.ok(cats.includes('modeguard') && cats.includes('modeguard/kid'), '서브트리가 지워졌다');
    assert.deepEqual((await call('get_tech', { tech_key: 'mgtech' })).categories, ['modeguard/kid'], '멤버십이 스크럽됐다');
    // mode 없음 · null = 기본 block(예전 그대로 — 비어 있지 않으면 409)
    for (const payload of [{ path: 'modeguard' }, { path: 'modeguard', mode: null }]) {
      const r = await app.inject({ method: 'DELETE', url: '/tech/categories', payload });
      assert.equal(r.statusCode, 409, JSON.stringify(payload));
      assert.equal(r.json().error, 'category_not_empty');
    }
    // 아는 mode 는 예전 그대로 — cascade 는 지운다
    const ok = await app.inject({ method: 'DELETE', url: '/tech/categories', payload: { path: 'modeguard', mode: 'cascade' } });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().mode, 'cascade');
  });

  test('REST category writes: HUB_TOKEN is ignored (the door is the session gate — this app is login mode off)', async () => {
    const prev = process.env.HUB_TOKEN;
    process.env.HUB_TOKEN = 'sek';
    try {
      const noTok = await app.inject({ method: 'POST', url: '/tech/categories', payload: { path: 'restgated' } });
      assert.equal(noTok.statusCode, 200);
    } finally {
      if (prev === undefined) delete process.env.HUB_TOKEN;
      else process.env.HUB_TOKEN = prev;
    }
  });
});
