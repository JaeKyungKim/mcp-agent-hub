// GET /waiting (src/flow/waiting.ts) — what waits for the user in every workspace, shown at the top of the Flow tab.
//   ① reports awaiting the user's decision, in all workspaces, oldest first · not those others decide · not lapsed ones
//   ② change token: 304 while nothing changed, a new answer as soon as a status is set or a new version arrives
//   ③ only a dashboard session may read it (it crosses workspaces)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { REST_ACCESS } from '../src/auth/access';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerSetReportStatus } from '../src/tools/report';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerSetReportStatus]);
let app: FastifyInstance;

const report = async (workspace: string, name: string, extra: Record<string, unknown> = {}): Promise<number> =>
  (await call('register_report', { workspace, name, title: `title ${name}`, from_agent_id: `${workspace}-p-a`, blocks: [{ type: 'callout', kind: 'info', text: 'SECRET BODY' }], ...extra })).id;
const ask = { status: 'awaiting_decision', decider: 'user', status_reason: 'A or B' };
const setAt = (name: string, at: string) => sqlite.prepare('UPDATE report_status SET set_at = ? WHERE name = ?').run(at, name);
const get = (headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: '/waiting', headers });
const names = async () => ((await get()).json() as { reports: { name: string }[] }).reports.map((r) => r.name);

before(async () => {
  for (const workspace of ['wa', 'wb']) await call('register_agent', { workspace, project: 'p', laptop: 'a' });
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

test('① every workspace, oldest first — not what others decide, not a status a new version lapsed', async () => {
  const second = await report('wa', 'second', ask);
  const first = await report('wb', 'first', ask);
  await report('wa', 'pm-decides', { ...ask, decider: 'pm' });
  await report('wa', 'a-draft', { status: 'draft' });
  await report('wb', 'lapsed', ask);
  await report('wb', 'lapsed');
  setAt('first', '2026-01-01T00:00:00.000Z');
  setAt('second', '2026-01-02T00:00:00.000Z');

  const r = await get();
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), {
    reports: [
      { workspace: 'wb', name: 'first', title: 'title first', reportId: first, setAt: '2026-01-01T00:00:00.000Z', setBy: 'wb-p-a', reason: 'A or B' },
      { workspace: 'wa', name: 'second', title: 'title second', reportId: second, setAt: '2026-01-02T00:00:00.000Z', setBy: 'wa-p-a', reason: 'A or B' },
    ],
  });
  assert.ok(!r.body.includes('SECRET BODY'));
});

test('② 304 while nothing changed · a new version or a status change shows at once', async () => {
  const etag = String((await get()).headers.etag);
  assert.equal((await get({ 'if-none-match': etag })).statusCode, 304);
  await report('wa', 'third', ask);
  const changed = await get({ 'if-none-match': etag });
  assert.equal(changed.statusCode, 200);
  assert.deepEqual(await names(), ['first', 'second', 'third']);
  await report('wa', 'second'); // a new version without a status — the question no longer stands
  assert.deepEqual(await names(), ['first', 'third']);
  await call('set_report_status', { workspace: 'wb', name: 'first', state: 'on_hold', reason: 'later', from_agent_id: 'wb-p-a' });
  assert.deepEqual(await names(), ['third']);
});

test('③ dashboard session only', () => {
  assert.deepEqual(REST_ACCESS['GET /waiting'].today, ['session']);
});
