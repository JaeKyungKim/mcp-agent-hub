// Phase 3 — correctness (/messages filter-before-limit) + SQL aggregation
// (/agents unread & handoff counts). Scenario: wsOld has ONE old message; wsNew
// has THREE newer ones. The old code applied `limit` before filtering, so a
// workspace/agent query whose rows weren't in the global latest-N came back empty.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { db, sqlite } from '../src/db';
import { entries } from '../src/db/schema';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage]);

let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: 'wsOld', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'wsOld', project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: 'wsNew', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'wsNew', project: 'p', laptop: 'b' });
  // A maintainer-role agent in wsOld to receive a handoff.
  await call('register_agent', {
    workspace: 'wsOld',
    project: 'ops',
    laptop: 'm',
    role: 'maintainer',
    parent_agent_id: 'wsOld-p-a',
  });

  // ONE old message in wsOld (lowest ids), then THREE newer in wsNew.
  await call('send_message', {
    from_agent_id: 'wsOld-p-a',
    targets: ['wsOld-p-b'],
    content: 'old',
    type: 'notify',
    workspace: 'wsOld',
  });
  for (let i = 0; i < 3; i++) {
    await call('send_message', {
      from_agent_id: 'wsNew-p-a',
      targets: ['wsNew-p-b'],
      content: `new${i}`,
      type: 'notify',
      workspace: 'wsNew',
    });
  }

  // One active handoff addressed to role 'maintainer' in wsOld.
  db.insert(entries)
    .values({
      workspaceId: 'wsOld',
      kind: 'handoff',
      fromAgentId: 'wsOld-p-a',
      toRole: 'maintainer',
      summary: 'h',
      status: 'active',
      createdAt: new Date().toISOString(),
    })
    .run();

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

describe('Phase 3 — /messages correctness + /agents aggregation', () => {
  test('workspace filter applies before limit', async () => {
    const res = await app.inject({ method: 'GET', url: '/messages?workspace=wsOld&limit=2' });
    assert.equal(res.statusCode, 200);
    const rows = res.json();
    assert.equal(rows.length, 1, 'must return wsOld message despite newer wsNew messages');
    assert.equal(rows[0].workspaceId, 'wsOld');
  });

  test('agent filter applies before limit', async () => {
    // wsOld-p-b only received the single OLD message; newer wsNew messages exist.
    const res = await app.inject({ method: 'GET', url: '/messages?agent_id=wsOld-p-b&limit=2' });
    assert.equal(res.statusCode, 200);
    const rows = res.json();
    assert.equal(rows.length, 1, 'agent filter must run before limit');
    assert.equal(rows[0].workspaceId, 'wsOld');
  });

  test('unreadCount aggregated correctly (GROUP BY)', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents?workspace=wsOld' });
    const recipient = res.json().find((a: { id: string }) => a.id === 'wsOld-p-b');
    assert.ok(recipient);
    assert.equal(recipient.unreadCount, 1);
  });

  test('handoffActive aggregated correctly (GROUP BY)', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents?workspace=wsOld' });
    const maintainer = res.json().find((a: { role: string }) => a.role === 'maintainer');
    assert.ok(maintainer, 'maintainer agent present');
    assert.equal(maintainer.handoffActive, 1);
    assert.equal(maintainer.handoffAcked, 0);
  });
});
