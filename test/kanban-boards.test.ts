// Kanban boards (dev plan v4 · step 2c) — any agent creates and owns a board, its participants raise and claim cards on it,
// a person manages any board, boards are archived and never deleted; and drizzle/0051 moves the cards that existed before
// boards onto a default board of their workspace.
import './setup-testdb';
import { MIGRATIONS, TEST_TMP_DIR } from './setup-testdb';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness([registerRegisterAgent, ...TOOL_REGISTRARS]);
const call = async (name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {})).content[0].text);

const WS = 'kbb';
const A = 'kbb-p-a';
const B = 'kbb-p-b';
const C = 'kbb-p-c';
const X = 'kbo-p-x'; // another workspace
let app: FastifyInstance;
let release = 0; // A's board (participants A · B at first)
let tests = 0; // C's board

before(async () => {
  for (const laptop of ['a', 'b', 'c']) await call('register_agent', { workspace: WS, project: 'p', laptop });
  await call('register_agent', { workspace: 'kbo', project: 'p', laptop: 'x' });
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

const rest = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as never, remoteAddress: '192.168.1.7' });
const newCard = async (by: string, board: number | undefined, title: string) => {
  const r = await call('create_kanban_card', { workspace: WS, from_agent_id: by, ...(board ? { board_id: board } : {}), title, why: 'needed for the test', images: 'none' });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.card.id as number;
};
const boardEvents = (id: number) =>
  sqlite.prepare('SELECT action, actor, via, agent, note FROM kanban_board_events WHERE board_id = ? ORDER BY id').all(id) as {
    action: string;
    actor: string;
    via: string;
    agent: string | null;
    note: string | null;
  }[];

test('no board yet — a card needs one; the creator owns the new board and takes part in it', async () => {
  assert.equal((await call('create_kanban_card', { workspace: WS, from_agent_id: A, title: 't', why: 'w', images: 'none' })).error, 'no_board');
  const r = await call('create_kanban_board', { workspace: WS, from_agent_id: A, name: 'release', purpose: 'the next release', participants: [B] });
  assert.equal(r.error, undefined, JSON.stringify(r));
  release = r.board.id;
  assert.equal(r.board.owner, A);
  assert.deepEqual(r.board.participants, [A, B]);
  assert.equal(r.board.is_default, false);
  assert.equal(r.board.archived, false);
  assert.equal((await call('create_kanban_board', { workspace: WS, from_agent_id: B, name: 'release' })).error, 'board_name_taken');
  const outsider = await call('create_kanban_board', { workspace: WS, from_agent_id: A, name: 'mixed', participants: [X] });
  assert.equal(outsider.error, 'agent_not_in_workspace');
  assert.deepEqual(outsider.agents, [X]);
  assert.equal((await call('create_kanban_board', { workspace: WS, from_agent_id: A, name: 'ghost', participants: ['kbb-p-nobody'] })).error, 'agent_not_in_workspace');
  // a single open board — board_id may be left out
  const id = await newCard(B, undefined, 'on the only board');
  assert.equal((await call('get_kanban_card', { workspace: WS, card_id: id })).card.board_id, release);
});

test('board participants — only participants raise and claim cards on a board; every agent reads it', async () => {
  const r = await call('create_kanban_board', { workspace: WS, from_agent_id: C, name: 'tests' });
  tests = r.board.id;
  assert.deepEqual(r.board.participants, [C]);
  const pick = await call('create_kanban_card', { workspace: WS, from_agent_id: A, title: 't', why: 'w', images: 'none' });
  assert.equal(pick.error, 'board_required');
  assert.deepEqual(pick.boards.map((b: { id: number }) => b.id).sort(), [release, tests].sort());
  const notIn = await call('create_kanban_card', { workspace: WS, from_agent_id: A, board_id: tests, title: 't', why: 'w', images: 'none' });
  assert.equal(notIn.error, 'not_board_participant');
  assert.equal(notIn.owner, C);
  const id = await newCard(C, tests, 'regression run');
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: id })).error, 'not_board_participant');
  const read = await call('get_kanban_card', { workspace: WS, card_id: id });
  assert.equal(read.board.name, 'tests');
  assert.deepEqual(read.board.participants, [C]);
  const list = await call('list_kanban_cards', { workspace: WS, board_id: tests });
  assert.equal(list.board.id, tests);
  assert.ok(list.cards.every((c: { board_id: number }) => c.board_id === tests));
  assert.equal((await call('create_kanban_card', { workspace: WS, from_agent_id: C, board_id: 999999, title: 't', why: 'w', images: 'none' })).error, 'board_not_found');
});

test('board owner — only the owner agent manages its board; a person manages any board', async () => {
  assert.equal((await call('update_kanban_board', { workspace: WS, from_agent_id: B, board_id: release, add: [C] })).error, 'not_board_owner');
  const add = await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, add: [C] });
  assert.deepEqual(add.changed, { renamed: false, purpose: false, added: [C], removed: [] });
  assert.deepEqual(add.board.participants, [A, B, C]);
  const before = boardEvents(release).length;
  const same = await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, name: 'release', add: [C] });
  assert.deepEqual(same.changed, { renamed: false, purpose: false, added: [], removed: [] });
  assert.equal(boardEvents(release).length, before, 'nothing changed — nothing written');
  assert.equal((await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, remove: [A] })).error, 'cannot_remove_owner');
  assert.equal((await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, name: 'tests' })).error, 'board_name_taken');
  assert.equal((await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release })).error, 'nothing_to_update');
  const cleared = await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, purpose: '' });
  assert.equal(cleared.board.purpose, null);
  assert.equal(cleared.changed.purpose, true);
  // a person — any board, through REST
  const byPerson = await rest('PATCH', `/workspaces/${WS}/kanban/boards/${tests}`, { add: [A] });
  assert.equal(byPerson.statusCode, 200, byPerson.body);
  assert.deepEqual(byPerson.json().board.participants, [A, C]);
  assert.equal((await rest('PATCH', `/workspaces/${WS}/kanban/boards/${tests}`, { add: [X] })).json().error, 'agent_not_in_workspace');
  assert.equal((await rest('PATCH', `/workspaces/${WS}/kanban/boards/abc`, { add: [A] })).statusCode, 404);
  assert.equal((await rest('PATCH', `/workspaces/${WS}/kanban/boards/999999`, { add: [A] })).statusCode, 404);
});

test('a removed participant keeps working the card it holds, but claims nothing new', async () => {
  const held = await newCard(A, release, 'held by B');
  const other = await newCard(A, release, 'left for later');
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: held })).card.holder, B);
  const out = await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, remove: [B] });
  assert.deepEqual(out.changed.removed, [B]);
  assert.equal((await call('update_kanban_card', { workspace: WS, from_agent_id: B, card_id: held, body: 'still mine' })).error, undefined);
  assert.equal((await call('submit_kanban_card', { workspace: WS, from_agent_id: B, card_id: held, summary: 'done', images: 'none' })).card.lane, 'review');
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: B, card_id: other })).error, 'not_board_participant');
});

test('archive — owner only, waits for doing and review, read only afterwards; only a person takes it out', async () => {
  assert.equal((await call('archive_kanban_board', { workspace: WS, from_agent_id: A, board_id: release })).error, 'board_busy');
  const review = (await call('list_kanban_cards', { workspace: WS, board_id: release, lane: 'review' })).cards as { id: number }[];
  for (const c of review) assert.equal((await rest('POST', `/workspaces/${WS}/kanban/cards/${c.id}/decide`, { verdict: 'approve' })).statusCode, 200);
  assert.equal((await call('archive_kanban_board', { workspace: WS, from_agent_id: C, board_id: release })).error, 'not_board_owner');
  const done = await call('archive_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, note: 'released' });
  assert.equal(done.board.archived, true);
  assert.equal((await call('archive_kanban_board', { workspace: WS, from_agent_id: A, board_id: release })).error, 'board_archived');
  assert.equal((await call('create_kanban_card', { workspace: WS, from_agent_id: A, board_id: release, title: 't', why: 'w', images: 'none' })).error, 'board_archived');
  const todo = (await call('list_kanban_cards', { workspace: WS, board_id: release, lane: 'todo' })).cards as { id: number }[];
  assert.ok(todo.length > 0);
  assert.equal((await call('claim_kanban_card', { workspace: WS, from_agent_id: A, card_id: todo[0].id })).error, 'board_archived');
  const reopen = await rest('POST', `/workspaces/${WS}/kanban/cards/${review[0].id}/reopen`, { note: 'again' });
  assert.equal(reopen.statusCode, 409);
  assert.equal(reopen.json().error, 'board_archived');
  assert.equal((await call('update_kanban_board', { workspace: WS, from_agent_id: A, board_id: release, add: [B] })).error, 'board_archived');
  const open = await call('list_kanban_boards', { workspace: WS });
  assert.equal(open.boards.some((b: { id: number }) => b.id === release), false);
  assert.equal(open.archived_count, 1);
  const all = await call('list_kanban_boards', { workspace: WS, include_archived: true });
  assert.equal(all.boards.at(-1).id, release);
  // only a person takes it out of the archive
  const back = await rest('POST', `/workspaces/${WS}/kanban/boards/${release}/unarchive`, {});
  assert.equal(back.statusCode, 200, back.body);
  assert.equal(back.json().board.archived, false);
  assert.equal((await rest('POST', `/workspaces/${WS}/kanban/boards/${release}/unarchive`, {})).json().error, 'board_not_archived');
  await newCard(A, release, 'after the archive');
  const again = await rest('POST', `/workspaces/${WS}/kanban/boards/${release}/archive`, { note: 'by a person' });
  assert.equal(again.statusCode, 200, again.body);
  assert.equal((await rest('POST', `/workspaces/${WS}/kanban/boards/${release}/unarchive`, {})).statusCode, 200);
});

test('board list — boards with cards waiting come first; per-board numbers; the tool and REST agree', async () => {
  const id = await newCard(C, tests, 'waits for a person');
  await call('claim_kanban_card', { workspace: WS, from_agent_id: C, card_id: id });
  await call('submit_kanban_card', { workspace: WS, from_agent_id: C, card_id: id, summary: 'ok', images: 'none' });
  const viaTool = await call('list_kanban_boards', { workspace: WS });
  const viaRest = (await rest('GET', `/workspaces/${WS}/kanban/boards`)).json();
  assert.equal(viaTool.boards[0].id, tests);
  assert.equal(viaTool.boards[0].counts.review, 1);
  assert.deepEqual(viaRest.boards.map((b: { id: number }) => b.id), viaTool.boards.map((b: { id: number }) => b.id));
  const one = (await rest('GET', `/workspaces/${WS}/kanban?board=${tests}`)).json();
  assert.equal(one.board.name, 'tests');
  assert.ok(one.cards.every((c: { boardId: number }) => c.boardId === tests));
  const whole = (await rest('GET', `/workspaces/${WS}/kanban`)).json();
  assert.equal(whole.board, null);
  assert.ok(new Set(whole.cards.map((c: { boardId: number }) => c.boardId)).size >= 2);
  assert.equal((await rest('GET', `/workspaces/${WS}/kanban?board=999999`)).statusCode, 404);
  assert.equal((await rest('GET', `/workspaces/${WS}/kanban?board=abc`)).statusCode, 404);
  assert.equal((await rest('GET', '/workspaces/no-such-ws/kanban/boards')).statusCode, 404);
  // every workspace at once (the dashboard's picker and board list) — each board names its workspace, same numbers
  const hub = (await rest('GET', '/kanban/boards')).json();
  assert.ok(hub.boards.length >= viaRest.boards.length);
  const mine = hub.boards.filter((b: { workspace: string }) => b.workspace === WS);
  assert.deepEqual(mine.map((b: { id: number }) => b.id), viaRest.boards.map((b: { id: number }) => b.id));
  assert.deepEqual(mine[0].counts, viaRest.boards[0].counts);
});

test("a person's board and cards — owner user; a card without a board goes to the default board when there are several", async () => {
  const made = await rest('POST', `/workspaces/${WS}/kanban/boards`, { name: 'ops', participants: [B] });
  assert.equal(made.statusCode, 201, made.body);
  assert.equal(made.json().board.owner, 'user');
  assert.deepEqual(made.json().board.participants, [B]);
  const noDefault = await rest('POST', `/workspaces/${WS}/kanban/cards`, { title: 'from the owner', why: 'w' });
  assert.equal(noDefault.json().error, 'board_required');
  const now = new Date().toISOString();
  const def = Number(
    sqlite
      .prepare("INSERT INTO kanban_boards (workspace_id, name, owner, is_default, created_at, updated_at) VALUES (?, 'default', 'user', 1, ?, ?)")
      .run(WS, now, now).lastInsertRowid,
  );
  const r = await rest('POST', `/workspaces/${WS}/kanban/cards`, { title: 'from the owner', why: 'w' });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().card.boardId, def);
  assert.equal((await call('create_kanban_card', { workspace: WS, from_agent_id: A, title: 't', why: 'w', images: 'none' })).error, 'board_required');
  const named = await rest('POST', `/workspaces/${WS}/kanban/cards`, { board: tests, title: 'for the tests board', why: 'w' });
  assert.equal(named.json().card.boardId, tests);
});

test('board events are append-only and keep who added and removed whom', () => {
  const ev = boardEvents(release);
  assert.deepEqual(ev.slice(0, 3).map((e) => [e.action, e.actor, e.agent]), [
    ['create', A, null],
    ['add', A, A],
    ['add', A, B],
  ]);
  assert.ok(ev.some((e) => e.action === 'remove' && e.agent === B));
  assert.ok(ev.some((e) => e.action === 'archive' && e.actor === A && e.note === 'released'));
  assert.ok(ev.some((e) => e.action === 'unarchive' && e.actor === 'user' && e.via === 'dashboard'));
  assert.throws(() => sqlite.prepare("UPDATE kanban_board_events SET note = 'x' WHERE board_id = ?").run(release), /kanban_board_event_immutable/);
  assert.throws(() => sqlite.prepare('DELETE FROM kanban_board_events WHERE board_id = ?').run(release), /kanban_board_event_delete_forbidden/);
});

test('0051 — the cards that existed before boards move onto a default board with their agents as participants', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcphub-0051-'));
  const db = new Database(join(dir, 'm.db'));
  try {
    const upto = MIGRATIONS.indexOf('0050_kanban');
    assert.ok(upto > 0);
    for (const name of MIGRATIONS.slice(0, upto + 1)) db.exec(readFileSync(join(process.cwd(), 'drizzle', `${name}.sql`), 'utf8'));
    for (const ws of ['m1', 'm2', 'm3']) db.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(ws, ws);
    const at = '2026-12-21T00:00:00.000Z';
    const card = (ws: string, by: string, origin: string) =>
      Number(
        db
          .prepare(
            "INSERT INTO kanban_cards (workspace_id, title, why, lane, origin, created_by, created_at, updated_at, lane_at, touched_at) VALUES (?, 't', 'w', 'todo', ?, ?, ?, ?, ?, ?)",
          )
          .run(ws, origin, by, at, at, at, at).lastInsertRowid,
      );
    const event = (id: number, ws: string, actor: string, via: string, action: string) =>
      db.prepare('INSERT INTO kanban_card_events (card_id, workspace_id, at, actor, via, action) VALUES (?, ?, ?, ?, ?, ?)').run(id, ws, at, actor, via, action);
    const c1 = card('m1', 'm1-p-a', 'agent');
    event(c1, 'm1', 'm1-p-a', 'mcp', 'create');
    event(c1, 'm1', 'm1-p-b', 'mcp', 'claim');
    event(c1, 'm1', 'm1-p-b', 'mcp', 'release');
    const c2 = card('m1', 'user', 'user');
    event(c2, 'm1', 'user', 'dashboard', 'create');
    event(c2, 'm1', 'm1-p-c', 'mcp', 'update'); // not a create or a claim — not a participant
    const c3 = card('m2', 'm2-p-a', 'agent');
    event(c3, 'm2', 'm2-p-a', 'mcp', 'create');
    db.exec(readFileSync(join(process.cwd(), 'drizzle', '0051_kanban_boards.sql'), 'utf8'));
    const boards = db.prepare('SELECT id, workspace_id AS ws, name, owner, is_default AS def, archived_at AS archived FROM kanban_boards ORDER BY workspace_id').all() as {
      id: number;
      ws: string;
      name: string;
      owner: string;
      def: number;
      archived: string | null;
    }[];
    assert.deepEqual(boards.map((b) => [b.ws, b.name, b.owner, b.def, b.archived]), [
      ['m1', 'default', 'user', 1, null],
      ['m2', 'default', 'user', 1, null],
    ]);
    const boardOf = (id: number) => (db.prepare('SELECT board_id AS b FROM kanban_cards WHERE id = ?').get(id) as { b: number }).b;
    assert.equal(boardOf(c1), boards[0].id);
    assert.equal(boardOf(c2), boards[0].id);
    assert.equal(boardOf(c3), boards[1].id);
    const members = (id: number) => (db.prepare('SELECT agent_id FROM kanban_board_members WHERE board_id = ? ORDER BY agent_id').all(id) as { agent_id: string }[]).map((m) => m.agent_id);
    assert.deepEqual(members(boards[0].id), ['m1-p-a', 'm1-p-b']);
    assert.deepEqual(members(boards[1].id), ['m2-p-a']);
    const ev = db.prepare('SELECT action, actor, via, agent FROM kanban_board_events WHERE board_id = ? ORDER BY id').all(boards[0].id) as { action: string; actor: string; via: string; agent: string | null }[];
    assert.deepEqual(ev.map((e) => [e.action, e.actor, e.via, e.agent]), [
      ['create', 'user', 'migration', null],
      ['add', 'user', 'migration', 'm1-p-a'],
      ['add', 'user', 'migration', 'm1-p-b'],
    ]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
