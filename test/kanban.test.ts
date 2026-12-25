// Kanban — tools (agents) and REST (a person) on one board: moves, refusals, the reject notice, stalls and the history.
// Boards themselves (owners, participants, archive, the 0051 default board) are in test/kanban-boards.test.ts.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { buildApiApp } from '../src/api/index';
import { STALL_AFTER_MS } from '../src/kanban/rules';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness([registerRegisterAgent, ...TOOL_REGISTRARS]);
const callIn = async (sid: string | undefined, name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid })).content[0].text);
const call = (name: string, args: Record<string, unknown>) => callIn(undefined, name, args);

const WS = 'kb';
const A = 'kb-p-a';
const B = 'kb-p-b';
let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  // one open board with both agents taking part — card tools may then leave board_id out
  const board = await call('create_kanban_board', { workspace: WS, from_agent_id: A, name: 'main', participants: [B] });
  assert.equal(board.error, undefined, JSON.stringify(board));
  app = await buildApiApp();
  await app.ready();
});
after(async () => {
  await app?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const rest = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as never, remoteAddress: '192.168.1.7' });
const decide = (id: number, verdict: string, note?: string) =>
  rest('POST', `/workspaces/${WS}/kanban/cards/${id}/decide`, { verdict, ...(note ? { note } : {}) });
const events = (id: number) =>
  (sqlite.prepare('SELECT action, actor, via, from_lane, to_lane, note FROM kanban_card_events WHERE card_id = ? ORDER BY id').all(id) as {
    action: string;
    actor: string;
    via: string;
    from_lane: string | null;
    to_lane: string | null;
    note: string | null;
  }[]);
const newCard = async (title: string, by = A) => {
  const r = await call('create_kanban_card', { workspace: WS, from_agent_id: by, title, why: 'needed for the test', checklist: ['one', 'two'] });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.card.id as number;
};

test('no tool lets an agent approve, reject or drop — the kanban tools are exactly these eleven', () => {
  const kanbanTools = Object.keys(handlers).filter((n) => n.includes('kanban')).sort();
  assert.deepEqual(kanbanTools, [
    'archive_kanban_board',
    'claim_kanban_card',
    'create_kanban_board',
    'create_kanban_card',
    'get_kanban_card',
    'list_kanban_boards',
    'list_kanban_cards',
    'release_kanban_card',
    'submit_kanban_card',
    'update_kanban_board',
    'update_kanban_card',
  ]);
  assert.equal(Object.keys(handlers).some((n) => /unarchive/.test(n)), false, 'taking a board out of the archive is a person\'s');
  assert.equal(Object.keys(handlers).some((n) => /approve|reject|drop|decide/.test(n)), false);
});

test('create needs why; a new card is in todo with nobody holding it', async () => {
  const bad = await call('create_kanban_card', { workspace: WS, from_agent_id: A, title: 'x', why: '  ' });
  assert.equal(bad.error, 'field_required');
  const id = await newCard('first card');
  const got = await call('get_kanban_card', { workspace: WS, card_id: id });
  assert.equal(got.card.lane, 'todo');
  assert.equal(got.card.holder, null);
  assert.equal(got.card.origin, 'agent');
  assert.equal(got.card.checklist_total, 2);
  assert.deepEqual(got.events.map((e: { action: string }) => e.action), ['create']);
});

test('claim, then only the holder updates and submits; a second claim is refused', async () => {
  const id = await newCard('claim me');
  const c = await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  assert.equal(c.card.lane, 'doing');
  assert.equal(c.card.holder, A);
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: id })).error, 'card_already_claimed');
  assert.equal((await call('update_kanban_card', { workspace: WS, from_agent_id: B, card_id: id, body: 'mine now' })).error, 'not_card_holder');
  assert.equal((await call('update_kanban_card', { workspace: WS, from_agent_id: A, card_id: id })).error, 'nothing_to_update');
  const u = await call('update_kanban_card', {
    workspace: WS,
    from_agent_id: A,
    card_id: id,
    checklist: [
      { text: 'one', done: true },
      { text: 'two', done: false },
    ],
  });
  assert.equal(u.card.checklist_done, 1);
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: id })).error, 'field_required');
  const s = await call('submit_kanban_card', {
    workspace: WS,
    from_agent_id: A,
    card_id: id,
    summary: 'done it',
    evidence: ['tests 12/12'],
    links: ['report #12'],
  });
  assert.equal(s.card.lane, 'review');
  assert.deepEqual(s.card.evidence, ['tests 12/12']);
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: id, summary: 'again' })).error, 'card_not_in_progress');
});

test('release frees the card for anyone', async () => {
  const id = await newCard('release me');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  const r = await call('release_kanban_card', { workspace: WS, from_agent_id: A, card_id: id, note: 'blocked on a decision' });
  assert.equal(r.card.lane, 'todo');
  assert.equal(r.card.holder, null);
  const c = await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: id });
  assert.equal(c.card.holder, B);
});

test('identity_mismatch — a session working as one agent cannot act as another', async () => {
  const id = await newCard('identity');
  pinSessionAgent('kb-s1', { method: 'tools/call', params: { name: 'claim_kanban_card', arguments: { from_agent_id: B } } });
  const r = await callIn('kb-s1', 'claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  assert.equal(r.error, 'identity_mismatch');
});

test('reject notice — reject needs a comment, sends the holder a hub notice and puts the card back in doing', async () => {
  const id = await newCard('reject me');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: id, summary: 'first try' });
  const noNote = await decide(id, 'reject');
  assert.equal(noNote.statusCode, 400);
  assert.equal(noNote.json().error, 'note_required');
  const before = (sqlite.prepare("SELECT COUNT(*) AS n FROM messages WHERE from_system = 'hub:kanban'").get() as { n: number }).n;
  const r = await decide(id, 'reject', 'use 422 instead of 409');
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().card.lane, 'doing');
  assert.equal(r.json().card.holder, A);
  const notices = sqlite
    .prepare("SELECT m.content, t.to_agent_id, t.status FROM messages m JOIN message_targets t ON t.message_id = m.id WHERE m.from_system = 'hub:kanban' ORDER BY m.id")
    .all() as { content: string; to_agent_id: string; status: string }[];
  assert.equal(notices.length, before + 1);
  const last = notices[notices.length - 1];
  assert.equal(last.to_agent_id, A);
  assert.equal(last.status, 'pending');
  assert.match(last.content, /use 422 instead of 409/);
  assert.match(last.content, new RegExp(`#${id}`));
  const ev = events(id).at(-1)!;
  assert.deepEqual([ev.action, ev.actor, ev.via, ev.from_lane, ev.to_lane, ev.note], ['reject', 'user', 'dashboard', 'review', 'doing', 'use 422 instead of 409']);
});

const lastNotice = () =>
  sqlite
    .prepare("SELECT m.content, t.to_agent_id FROM messages m JOIN message_targets t ON t.message_id = m.id WHERE m.from_system = 'hub:kanban' ORDER BY m.id DESC LIMIT 1")
    .get() as { content: string; to_agent_id: string };

test('drop proposal — a participant proposes dropping a card nobody claimed; a person drops it without writing a reason', async () => {
  const id = await newCard('nobody needs this');
  const noWhy = await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: id, propose_drop: true, summary: ' ' });
  assert.equal(noWhy.error, 'field_required');
  // an ordinary submit still needs the card to be claimed
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: id, summary: 'x' })).error, 'card_not_in_progress');
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'outsider' });
  const outsider = await call('submit_kanban_card', { workspace: WS, from_agent_id: 'kb-p-outsider', card_id: id, propose_drop: true, summary: 'x' });
  assert.equal(outsider.error, 'not_board_participant');

  const p = await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: id, propose_drop: true, summary: 'solved another way' });
  assert.deepEqual([p.card.lane, p.card.holder, p.card.drop_from, p.card.summary], ['review', B, 'todo', 'solved another way']);
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: id, propose_drop: true, summary: 'again' })).error, 'card_not_in_progress');
  assert.equal((await call('list_kanban_cards', { workspace: WS, lane: 'review' })).cards.find((c: { id: number }) => c.id === id).drop_from, 'todo');

  const approve = await decide(id, 'approve');
  assert.deepEqual([approve.statusCode, approve.json().error], [409, 'card_is_drop_proposal']);
  const total = (await rest('GET', `/workspaces/${WS}/kanban`)).json().progress.total;
  const dropped = await decide(id, 'drop');
  assert.equal(dropped.statusCode, 200, dropped.body);
  assert.deepEqual([dropped.json().card.lane, dropped.json().card.holder, dropped.json().card.dropFrom], ['dropped', null, null]);
  assert.equal((await rest('GET', `/workspaces/${WS}/kanban`)).json().progress.total, total - 1, 'a dropped card is not counted');
  assert.deepEqual(events(id).map((e) => [e.action, e.actor, e.from_lane, e.to_lane, e.note]), [
    ['create', A, null, 'todo', null],
    ['propose_drop', B, 'todo', 'review', 'solved another way'],
    ['drop', 'user', 'review', 'dropped', null],
  ]);
});

test('drop proposal kept — a comment is needed, the card goes back to the lane it came from and the proposer gets a notice', async () => {
  const mine = await newCard('half done');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: mine });
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: mine, propose_drop: true, summary: 'x' })).error, 'not_card_holder');
  await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: mine, propose_drop: true, summary: 'out of scope' });
  assert.equal((await decide(mine, 'reject')).json().error, 'note_required');
  const kept = (await decide(mine, 'reject', 'still needed for v2')).json().card;
  assert.deepEqual([kept.lane, kept.holder, kept.dropFrom], ['doing', A, null]);
  assert.equal(lastNotice().to_agent_id, A);
  assert.match(lastNotice().content, /계속하기[\s\S]*still needed for v2/);
  // submitted as finished later: an ordinary card in review again, and the old reason stays in the history
  const done = await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: mine, summary: 'finished' });
  assert.deepEqual([done.card.drop_from, done.card.summary], [null, 'finished']);
  assert.equal((await decide(mine, 'approve')).json().card.lane, 'done');
  assert.ok(events(mine).some((e) => e.action === 'propose_drop' && e.note === 'out of scope'));

  const free = await newCard('unclaimed');
  await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: free, propose_drop: true, summary: 'duplicate' });
  const back = (await decide(free, 'reject', 'not a duplicate')).json().card;
  assert.deepEqual([back.lane, back.holder, back.dropFrom], ['todo', null, null]);
  assert.equal(lastNotice().to_agent_id, B);
  assert.match(lastNotice().content, /claim_kanban_card/);
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: free })).card.lane, 'doing');
});

test('a card by its number alone — found in any workspace with its board; an unknown number is a 404', async () => {
  await call('register_agent', { workspace: 'kb2', project: 'p', laptop: 'a' });
  const board = await call('create_kanban_board', { workspace: 'kb2', from_agent_id: 'kb2-p-a', name: 'elsewhere' });
  const made = await call('create_kanban_card', { workspace: 'kb2', from_agent_id: 'kb2-p-a', title: 'far away', why: 'w' });
  const r = await rest('GET', `/kanban/cards/${made.card.id}`);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual([r.json().workspace, r.json().card.title, r.json().card.lane, r.json().board.id, r.json().board.name], ['kb2', 'far away', 'todo', board.board.id, 'elsewhere']);
  assert.equal(r.json().card.why, undefined, 'a summary, not the whole card');
  // the same number inside another workspace stays unknown — agents and the workspace route do not reach across
  assert.equal((await rest('GET', `/workspaces/${WS}/kanban/cards/${made.card.id}`)).statusCode, 404);
  assert.equal((await call('get_kanban_card', { workspace: WS, card_id: made.card.id })).error, 'card_not_found');
  for (const bad of ['999999', '0', 'abc', '-1']) {
    const x = await rest('GET', `/kanban/cards/${bad}`);
    assert.deepEqual([x.statusCode, x.json().error], [404, 'card_not_found'], bad);
  }
});

test("a person's approve, drop and reopen — with the history kept", async () => {
  const id = await newCard('approve me');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  await call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: id, summary: 'ok' });
  assert.equal((await decide(id, 'approve')).json().card.lane, 'done');
  assert.equal((await decide(id, 'approve')).json().error, 'card_not_in_review');
  const reopenNoNote = await rest('POST', `/workspaces/${WS}/kanban/cards/${id}/reopen`, {});
  assert.equal(reopenNoNote.json().error, 'note_required');
  const re = await rest('POST', `/workspaces/${WS}/kanban/cards/${id}/reopen`, { note: 'clicked approve by mistake' });
  assert.equal(re.json().card.lane, 'review');
  assert.equal(re.json().card.holder, A);
  assert.equal((await decide(id, 'drop')).json().error, 'note_required');
  assert.equal((await decide(id, 'drop', 'not needed after all')).json().card.lane, 'dropped');
  const back = await rest('POST', `/workspaces/${WS}/kanban/cards/${id}/reopen`, { note: 'needed again' });
  assert.equal(back.json().card.lane, 'todo');
  assert.equal(back.json().card.holder, null);
  assert.deepEqual(
    events(id).map((e) => e.action),
    ['create', 'claim', 'submit', 'approve', 'reopen', 'drop', 'reopen'],
  );
  assert.equal((await decide(id, 'bless')).json().error, 'invalid_verdict');
  assert.equal((await decide(999999, 'approve')).statusCode, 404);
  assert.equal((await rest('POST', `/workspaces/${WS}/kanban/cards/abc/decide`, { verdict: 'approve' })).statusCode, 404);
});

test('history is append-only — card events cannot be changed or deleted', async () => {
  const id = await newCard('history');
  assert.throws(() => sqlite.prepare("UPDATE kanban_card_events SET note = 'x' WHERE card_id = ?").run(id), /kanban_card_event_immutable/);
  assert.throws(() => sqlite.prepare('DELETE FROM kanban_card_events WHERE card_id = ?').run(id), /kanban_card_event_delete_forbidden/);
});

test('stall — a silent holder marks the card, outage time does not count, and a person can unstall it', async () => {
  const id = await newCard('stall me');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: id });
  const notYet = await rest('POST', `/workspaces/${WS}/kanban/cards/${id}/unstall`, {});
  assert.equal(notYet.json().error, 'card_not_stalled');
  const old = new Date(Date.now() - STALL_AFTER_MS - 2 * 3600_000).toISOString();
  sqlite.prepare('UPDATE kanban_cards SET touched_at = ? WHERE id = ?').run(old, id);
  sqlite.prepare('UPDATE agents SET last_seen = ? WHERE id = ?').run(old, B);
  const board = (await rest('GET', `/workspaces/${WS}/kanban?holder=${B}`)).json();
  assert.equal(board.cards.find((c: { id: number }) => c.id === id).stalled, true);
  // a hub outage covering most of the silence: no longer stalled (hub uptime only)
  const down = new Date(Date.now() - STALL_AFTER_MS).toISOString();
  const up = new Date(Date.now() - 3600_000).toISOString();
  sqlite.prepare("INSERT INTO hub_boots (started_at, boot_kind, prev_alive_at) VALUES (?, 'tsx', ?)").run(up, down);
  const board2 = (await rest('GET', `/workspaces/${WS}/kanban?holder=${B}`)).json();
  assert.equal(board2.cards.find((c: { id: number }) => c.id === id).stalled, false);
  // hub_boots is append-only: make the silence longer than the outage plus the limit instead
  const older = new Date(Date.now() - 3 * STALL_AFTER_MS).toISOString();
  sqlite.prepare('UPDATE kanban_cards SET touched_at = ? WHERE id = ?').run(older, id);
  sqlite.prepare('UPDATE agents SET last_seen = ? WHERE id = ?').run(older, B);
  const r = await rest('POST', `/workspaces/${WS}/kanban/cards/${id}/unstall`, {});
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().card.lane, 'todo');
  assert.equal(r.json().card.holder, null);
});

test('the board — counts, progress, WIP warning and lane filter; tool and REST give the same numbers', async () => {
  for (let i = 0; i < 4; i += 1) {
    const id = await newCard(`wip ${i}`);
    await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id });
  }
  const viaRest = (await rest('GET', `/workspaces/${WS}/kanban`)).json();
  const viaTool = await call('list_kanban_cards', { workspace: WS });
  assert.deepEqual(viaTool.counts, viaRest.counts);
  assert.deepEqual(viaTool.progress, viaRest.progress);
  assert.ok(viaRest.wip.doingOver.some((w: { agent: string; count: number }) => w.agent === A && w.count > 3));
  const total = Object.values(viaRest.counts as Record<string, number>).reduce((a, b) => a + b, 0);
  assert.equal(viaRest.progress.total, total - viaRest.counts.dropped);
  const onlyReview = await call('list_kanban_cards', { workspace: WS, lane: 'review' });
  assert.ok(onlyReview.cards.every((c: { lane: string }) => c.lane === 'review'));
  assert.equal((await rest('GET', `/workspaces/${WS}/kanban?lane=nope`)).statusCode, 400);
  assert.equal((await rest('GET', '/workspaces/no-such-ws/kanban')).statusCode, 404);
});

test("a person's instruction card — origin user, any agent may claim it", async () => {
  const r = await rest('POST', `/workspaces/${WS}/kanban/cards`, { title: 'from the owner', why: 'the owner wants it', checklist: ['a'] });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().card.origin, 'user');
  assert.equal(r.json().card.createdBy, 'user');
  const c = await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: r.json().card.id });
  assert.equal(c.card.holder, B);
  const detail = (await rest('GET', `/workspaces/${WS}/kanban/cards/${r.json().card.id}`)).json();
  assert.deepEqual(detail.events.map((e: { action: string }) => e.action), ['create', 'claim']);
  assert.equal(detail.events[0].via, 'dashboard');
});
