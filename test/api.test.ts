// REST API smoke tests — drive the refactored route modules via Fastify's
// app.inject() (no open socket). Verifies the Phase 2 split preserved behavior:
// status codes, the agent-card badge fields, the showcase auth gate, and the
// {data:...} envelope.
//
// `./setup-testdb` MUST be first (binds the db singleton to a temp migrated DB).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

// HUB_TOKEN is set on purpose: since login stage 3 ② B (11-23) the hub never reads it — showcase is a public read, so the key must change nothing.
// Set before the app is built so the requests below see it.
process.env.HUB_TOKEN = 'test-secret';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';

let app: FastifyInstance;

before(async () => {
  // Seed one agent (creates workspace 'ws1' + project + flow node).
  const { call } = makeToolHarness([registerRegisterAgent]);
  await call('register_agent', { workspace: 'ws1', project: 'p', laptop: 'a', role: 'maintainer' });

  app = await buildApiApp();
  await app.ready();
});

after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('REST API (post-split, via inject)', () => {
  test('GET /health → 200 ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().status, 'ok');
  });

  // ─── 빌드 스탬프 ─────────────────────────────────────────────────────────
  // 왜: 2026-08-03 pm2 프로세스가 설명 없이 재시작됐는데 **"지금 무슨 코드가 도는가"에
  // 답할 수단이 없었다.** /health가 {status, port}만 줬기 때문이다. 서버가 스스로 말하게 한다.
  test('GET /health가 빌드 스탬프를 준다 (실행 중 코드를 물을 수 있다)', async () => {
    const j = (await app.inject({ method: 'GET', url: '/health' })).json();
    // ⚠️ 값이 아니라 **필드의 존재와 타입**을 잠근다 — 값은 환경마다 다르다.
    assert.ok('commit' in j, 'commit 필드가 있어야 한다');
    assert.ok('dirty' in j, 'dirty 필드가 있어야 한다');
    assert.ok(typeof j.started_at === 'string', 'started_at은 문자열');
    assert.equal(typeof j.tools, 'number', 'tools 수를 준다');
    // 어느 길로 떴나(src/boot/live-bundle.cjs · 10-22) — 시험은 tsx 로 돈다(묶은 판 쪽은 test/live-bundle.test.ts ④)
    assert.equal(j.boot, 'tsx');
    // 버전 = package.json(10-29 — 그 전엔 4000 만 '1.0.0' 을 글자로 박았고 4001 엔 없었다 · docs/REST.md)
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
      version: string;
    };
    assert.equal(j.version, pkg.version);
  });

  test('⭐ 빌드 스탬프는 모르면 null이다 — 추측해 채우지 않는다', async () => {
    const j = (await app.inject({ method: 'GET', url: '/health' })).json();
    // git이 있으면 문자열, 없으면 null. **그 사이는 없다** — "아마 이거일 것"을 채우면
    // 스탬프가 존재 이유를 잃는다.
    assert.ok(
      j.commit === null || typeof j.commit === 'string',
      `commit=${JSON.stringify(j.commit)}`,
    );
    assert.ok(j.dirty === null || typeof j.dirty === 'boolean', `dirty=${JSON.stringify(j.dirty)}`);
    // ⚠️ commit을 모르면 dirty도 몰라야 한다 — 커밋을 모르는데 "깨끗하다"고 말할 수 없다.
    if (j.commit === null) assert.equal(j.dirty, null, 'commit이 null이면 dirty도 null');
  });

  test('⭐ 빌드 스탬프는 기동 시 1회 — 두 번 불러도 같다 (요청마다 git 실행 아님)', async () => {
    const a = (await app.inject({ method: 'GET', url: '/health' })).json();
    const b = (await app.inject({ method: 'GET', url: '/health' })).json();
    assert.equal(a.commit, b.commit);
    assert.equal(a.dirty, b.dirty);
    assert.equal(a.started_at, b.started_at, 'started_at이 요청마다 바뀌면 기동 시각이 아니다');
  });

  test('GET /workspaces includes the seeded workspace', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces' });
    assert.equal(res.statusCode, 200);
    const ids = res.json().map((w: { id: string }) => w.id);
    assert.ok(ids.includes('ws1'));
  });

  test('GET /workspaces/summary reports agentCount', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/summary' });
    assert.equal(res.statusCode, 200);
    const ws1 = res.json().find((w: { id: string }) => w.id === 'ws1');
    assert.ok(ws1);
    assert.ok(ws1.agentCount >= 1);
  });

  test('GET /workspaces/:ws/projects lists projects (envelope), empty for unknown ws', async () => {
    const res = await app.inject({ method: 'GET', url: '/workspaces/ws1/projects' });
    assert.equal(res.statusCode, 200);
    const data = res.json().data;
    assert.ok(Array.isArray(data), 'uses {data:[...]} envelope');
    assert.ok(data.map((p: { id: string }) => p.id).includes('p'), 'seeded project p is listed');
    const empty = await app.inject({ method: 'GET', url: '/workspaces/does-not-exist/projects' });
    assert.equal(empty.statusCode, 200);
    assert.deepEqual(empty.json().data, [], 'unknown workspace → empty list, not error');
  });

  // audit #3780 C1-7 — a projects row is keyed by the name alone, so the second workspace to use a name gets no row of its own
  test('GET /workspaces/:ws/projects lists a project whose name another workspace registered first', async () => {
    const { call } = makeToolHarness([registerRegisterAgent]);
    await call('register_agent', { workspace: 'sn-first', project: 'shared-name', laptop: 'a', role: 'maintainer' });
    await call('register_agent', { workspace: 'sn-second', project: 'shared-name', laptop: 'b' });
    await call('register_agent', { workspace: 'sn-second', project: 'shared-name', laptop: 'c', role: 'reviewer' });
    await call('register_agent', { workspace: 'sn-second', project: 'own-name', laptop: 'b' });
    const list = async (ws: string) => (await app.inject({ method: 'GET', url: `/workspaces/${ws}/projects` })).json().data;
    assert.deepEqual(await list('sn-first'), [{ id: 'shared-name', name: 'shared-name', role: 'maintainer', laptop: 'a' }], 'the first workspace is unchanged');
    const second = await list('sn-second');
    assert.deepEqual(second.map((p: { id: string }) => p.id), ['own-name', 'shared-name'], 'both, once each');
    assert.deepEqual(second[1], { id: 'shared-name', name: 'shared-name', role: null, laptop: 'b' }, "this workspace's first agent — not the other one's role and laptop");
  });

  test('GET /agents exposes badge fields (live feature survived split)', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents?workspace=ws1' });
    assert.equal(res.statusCode, 200);
    const a = res.json()[0];
    assert.ok(a, 'expected at least one agent');
    for (const field of ['handoffActive', 'handoffAcked', 'unreadCount']) {
      assert.ok(field in a, `missing badge field: ${field}`);
    }
  });

  test('GET /context requires workspace (400) and returns array when given', async () => {
    const bad = await app.inject({ method: 'GET', url: '/context' });
    assert.equal(bad.statusCode, 400);
    const ok = await app.inject({ method: 'GET', url: '/context?workspace=ws1' });
    assert.equal(ok.statusCode, 200);
    assert.ok(Array.isArray(ok.json()));
  });

  test('GET /context keeps its order and sizes without reading every value (audit #3780 C1-8)', async () => {
    const put = sqlite.prepare("INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES (?, 'ws1', ?, '2026-01-01 12:00:00')");
    for (const [k, v] of [['ord-z', 'plain'], ['ord-a', `two ${String.fromCodePoint(0x1f600)} units`], ['ord-m', '한글']]) put.run(k, v);
    const old = sqlite.prepare("SELECT key, value FROM shared_context WHERE workspace_id = 'ws1'").all() as { key: string; value: string | null }[];
    const got = (await app.inject({ method: 'GET', url: '/context?workspace=ws1' })).json() as { key: string; size: number; workspaceId: string }[];
    assert.deepEqual(got.map((r) => [r.key, r.size]), old.map((r) => [r.key, r.value?.length ?? 0]));
    assert.ok(got.findIndex((r) => r.key === 'ord-z') < got.findIndex((r) => r.key === 'ord-a'), 'not key order');
    assert.deepEqual(Object.keys(got[0]), ['key', 'workspaceId', 'summary', 'summaryUpdatedAt', 'ownerId', 'updatedAt', 'size']);
    sqlite.prepare("DELETE FROM shared_context WHERE workspace_id = 'ws1' AND key LIKE 'ord-%'").run();
  });

  test('GET /flow-graph requires workspace (400) and returns nodes/edges', async () => {
    const bad = await app.inject({ method: 'GET', url: '/flow-graph' });
    assert.equal(bad.statusCode, 400);
    const ok = await app.inject({ method: 'GET', url: '/flow-graph?workspace=ws1' });
    assert.equal(ok.statusCode, 200);
    assert.ok(Array.isArray(ok.json().nodes));
    assert.ok(Array.isArray(ok.json().edges));
  });

  // 리포트 #2211 하 1.8 · 하 7.7(11-13 묶음 G1) — 죽은 길을 걷었다: 그래프 노드 위치 PATCH(대시보드가 11-07 부터 안 부른다) ·
  // 옛 에이전트 /sse 의 빈 표 읽기와 0 쓰기. 응답 모양 · 값은 그대로여야 한다(칸 · 순서 · 늘 빈 목록 · 칸 기본값 0).
  test('PATCH /flow-nodes/:id/position 은 없다(걷음) — 노드가 있어도 404', async () => {
    const node = sqlite.prepare('SELECT id FROM flow_nodes LIMIT 1').get() as
      | { id: number }
      | undefined;
    assert.ok(node, '등록이 그래프 노드를 만들었다');
    const res = await app.inject({
      method: 'PATCH',
      url: `/flow-nodes/${node.id}/position`,
      payload: { posX: 1, posY: 2 },
    });
    assert.equal(res.statusCode, 404);
  });

  test('옛 /agents/:id/sessions 둘은 걷었다(404) · /agents 에 sse 칸이 없다(리포트 #2211 ⑨ · 11-16 묶음 L)', async () => {
    const agents = (await app.inject({ method: 'GET', url: '/agents?workspace=ws1' })).json() as Array<Record<string, unknown>>;
    const id = agents[0].id as string;
    for (const k of ['sseConnected', 'sseConnectedAt']) assert.ok(!(k in agents[0]), k);
    const get = await app.inject({ method: 'GET', url: `/agents/${encodeURIComponent(id)}/sessions` });
    assert.equal(get.statusCode, 404);
    const del = await app.inject({ method: 'DELETE', url: `/agents/${encodeURIComponent(id)}/sessions/x` });
    assert.equal(del.statusCode, 404);
  });

  test('showcase-projects is a public read (stage 3 ② B · plan #2584 Q3) — no key needed even with HUB_TOKEN set, any key changes nothing', async () => {
    const noAuth = await app.inject({ method: 'GET', url: '/workspaces/ws1/showcase-projects' });
    assert.equal(noAuth.statusCode, 200);
    assert.ok(Array.isArray(noAuth.json().data), 'list must use {data:[...]} envelope');
    for (const url of ['/workspaces/ws1/showcase-projects?token=nope', '/workspaces/ws1/showcase-projects?token=test-secret']) {
      const r = await app.inject({ method: 'GET', url });
      assert.equal(r.statusCode, 200, url);
      assert.equal(r.body, noAuth.body, `${url}: same body as without a key`);
    }
    const wrongBearer = await app.inject({ method: 'GET', url: '/workspaces/ws1/showcase-projects', headers: { authorization: 'Bearer nope' } });
    assert.equal(wrongBearer.statusCode, 200, 'a wrong Bearer is ignored, not rejected');
  });

  test('preSerialization hook normalizes raw SQLite timestamps to ISO+Z (routes carry no explicit call)', async () => {
    // A row whose updated_at is raw SQLite format ("YYYY-MM-DD HH:MM:SS", no Z). No route
    // normalizes explicitly anymore — the global preSerialization hook must ISO+Z it.
    sqlite
      .prepare(
        "INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES (?, 'ws1', 'v', '2026-01-01 12:00:00')",
      )
      .run('ts-norm-check');
    const res = await app.inject({ method: 'GET', url: '/context?workspace=ws1' });
    assert.equal(res.statusCode, 200);
    const item = res.json().find((c: { key: string }) => c.key === 'ts-norm-check');
    assert.ok(item, 'inserted context row present');
    assert.equal(
      item.updatedAt,
      '2026-01-01T12:00:00Z',
      'raw SQLite timestamp normalized to ISO+Z by the global hook',
    );
  });
});
