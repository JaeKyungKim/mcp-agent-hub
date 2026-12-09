// DB 죽은 칸 · 표 ① — 코드에서 걷기(리포트 #2211 ⑨ · 11-14 결정 · 묶음 L · 11-16) · DB 는 L2 drizzle(다음 배포)이 걷는다.
//   ① list_agents 응답 · 설명에 sse_connected 가 없다(tools/list 와 같은 manifest) · GET /agents 엔 sseConnected · sseConnectedAt 이 없다(api.test.ts)
//   ② 선언(schema.ts)에서 걷었다 — sse_connected · sse_connected_at · sse_connections · report_closed · feature_guides.ord
//   ③ L2(drizzle/0044) 뒤 — 칸 · 표가 DB 에서도 없다 · 등록 · 목록이 그대로 돈다(시험 DB = 라이브와 같은 차례)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerListAgents } from '../src/tools/list-agents';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerListAgents]);
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

test('⭐ ① list_agents — 응답 · 설명에 sse_connected 가 없다', async () => {
  await call('register_agent', { workspace: 'dc', project: 'p', laptop: 'a' });
  const r = await call('list_agents', { workspace: 'dc' });
  assert.equal(r.count, 1);
  assert.deepEqual(Object.keys(r.agents[0]), ['id', 'workspace_id', 'project_id', 'laptop', 'status', 'session_id', 'role', 'role_desc', 'parent_agent_id', 'last_seen']);
  const t = TOOL_MANIFEST.find((x) => x.name === 'list_agents')!;
  assert.doesNotMatch(t.description ?? '', /sse/i);
});

test('② 선언에서 걷었다(schema.ts — 트리거 · 표는 SQL 에 그대로 · L2 가 걷는다)', () => {
  const schema = readFileSync(join(__dirname, '..', 'src', 'db', 'schema.ts'), 'utf8');
  for (const dead of ["integer('sse_connected')", "text('sse_connected_at')", "sqliteTable('sse_connections'", "sqliteTable('report_closed'", "integer('ord')"])
    assert.ok(!schema.includes(dead), dead);
});

test('③ L2(0044) 뒤 — 칸 · 표가 DB 에서도 없다 · 등록 · 목록은 그대로(①)', () => {
  const cols = (t: string) => (sqlite.prepare(`SELECT name FROM pragma_table_info('${t}')`).all() as { name: string }[]).map((c) => c.name);
  for (const c of ['sse_connected', 'sse_connected_at']) assert.ok(!cols('agents').includes(c), c);
  assert.ok(!cols('feature_guides').includes('ord'));
  for (const t of ['sse_connections', 'report_closed', 'feature_guides_legacy', 'tech_node_categories_legacy'])
    assert.equal(sqlite.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(t), undefined, t);
  assert.ok(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'reports_no_delete'").get(), '본문에 report_closed 글이 있는 트리거는 그대로');
});
