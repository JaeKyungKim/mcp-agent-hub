// GET /waiting (src/flow/waiting.ts) — what waits for the user in every workspace, shown at the top of the Flow tab.
//   ① reports awaiting the user's decision, in all workspaces, oldest first · not those others decide · not lapsed ones
//   ② change token: 304 while nothing changed, a new answer as soon as a status is set or a new version arrives
//   ③ only a dashboard session may read it (it crosses workspaces)
//   ④ kanban cards submitted for review, in every workspace, oldest first — 304 until one is submitted or decided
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
import { createBoard, createCard, decideCard, moveCard } from '../src/kanban/store';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerSetReportStatus]);
let app: FastifyInstance;

const report = async (workspace: string, name: string, extra: Record<string, unknown> = {}): Promise<number> =>
  (await call('register_report', { workspace, name, title: `title ${name}`, from_agent_id: `${workspace}-p-a`, blocks: [{ type: 'callout', kind: 'info', text: 'SECRET BODY' }], ...extra })).id;
const ask = { status: 'awaiting_decision', decider: 'user', status_reason: 'A or B' };
const setAt = (name: string, at: string) => sqlite.prepare('UPDATE report_status SET set_at = ? WHERE name = ?').run(at, name);
const get = (headers: Record<string, string> = {}) => app.inject({ method: 'GET', url: '/waiting', headers });
const names = async () => ((await get()).json() as { reports: { name: string }[] }).reports.map((r) => r.name);

before(async () => {
  for (const workspace of ['wa', 'wb']) {
    await call('register_agent', { workspace, project: 'p', laptop: 'a' });
    // one open board per workspace (plan v4) — cards need a board
    assert.ok(createBoard({ ws: workspace, actor: { kind: 'agent', id: `${workspace}-p-a` }, via: 'mcp', name: 'main' }).ok);
  }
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
    cards: [],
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

test('④ kanban — only cards in review, every workspace, oldest first · a card submitted for review shows at once', async () => {
  const agent = (ws: string) => ({ kind: 'agent' as const, id: `${ws}-p-a` });
  const card = (ws: string, title: string) => {
    const r = createCard({ ws, actor: agent(ws), via: 'mcp', title, why: 'test', images: 'none' });
    assert.ok(r.ok);
    return r.card.id;
  };
  const submit = (ws: string, id: number, now: number) => {
    assert.ok(moveCard('claim', { ws, cardId: id, actor: agent(ws), via: 'mcp' }, now).ok);
    assert.ok(moveCard('submit', { ws, cardId: id, actor: agent(ws), via: 'mcp', summary: 'done', images: 'none' }, now).ok);
  };
  const later = card('wa', 'card later');
  const earlier = card('wb', 'card earlier');
  card('wa', 'still in todo');
  const cards = async () => ((await get()).json() as { cards: { workspace: string; cardId: number; title: string; holder: string; dropFrom: string | null }[] }).cards;
  const etag = String((await get()).headers.etag);
  submit('wa', later, Date.parse('2026-02-02T00:00:00.000Z'));
  const changed = await get({ 'if-none-match': etag });
  assert.equal(changed.statusCode, 200, 'a card submitted for review shows at once');
  submit('wb', earlier, Date.parse('2026-02-01T00:00:00.000Z'));
  assert.deepEqual(
    (await cards()).map((c) => [c.workspace, c.cardId, c.title, c.holder]),
    [
      ['wb', earlier, 'card earlier', 'wb-p-a'],
      ['wa', later, 'card later', 'wa-p-a'],
    ],
    'only cards in review — oldest first',
  );
  assert.ok(decideCard('approve', { ws: 'wb', cardId: earlier }).ok);
  assert.deepEqual((await cards()).map((c) => c.cardId), [later]);
  // a drop proposal waits here too, and says so
  const extra = card('wb', 'not needed');
  assert.ok(moveCard('propose_drop', { ws: 'wb', cardId: extra, actor: agent('wb'), via: 'mcp', summary: 'why', images: 'none' }, Date.parse('2026-02-03T00:00:00.000Z')).ok);
  assert.deepEqual((await cards()).map((c) => [c.cardId, c.dropFrom]), [[later, null], [extra, 'todo']]);
});
