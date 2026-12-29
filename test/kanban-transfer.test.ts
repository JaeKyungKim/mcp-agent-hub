// Kanban transfers (0054) — taking cards to another board of the workspace: who may take which card, all or none, what stays with the
// card, who joins the new board, the notice to the holder, and a board's 14-day flow, whose past days do not change.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { buildApiApp } from '../src/api/index';
import { boardFacts } from '../src/kanban/store';
import { LANES, TRANSFER_MAX, decideTransfer, eventsOnBoard, joinsWith, type Actor, type BoardFlowEvent, type BoardState, type CardState, type Lane } from '../src/kanban/rules';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness([registerRegisterAgent, ...TOOL_REGISTRARS]);
const call = async (name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {})).content[0].text);

const WS = 'kbt';
const A = 'kbt-p-a';
const B = 'kbt-p-b';
const C = 'kbt-p-c';
let app: FastifyInstance;
let one = 0; // A's board · A and B take part
let two = 0; // A's board · A alone
let far = 0; // a board of another workspace

const board = async (by: string, name: string, participants: string[] = [], ws = WS) => {
  const r = await call('create_kanban_board', { workspace: ws, from_agent_id: by, name, participants });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.board.id as number;
};
before(async () => {
  for (const laptop of ['a', 'b', 'c']) await call('register_agent', { workspace: WS, project: 'p', laptop });
  await call('register_agent', { workspace: 'kbu', project: 'p', laptop: 'x' });
  one = await board(A, 'one', [B]);
  two = await board(A, 'two');
  far = await board('kbu-p-x', 'far', [], 'kbu');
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

const post = (url: string, payload: unknown) => app.inject({ method: 'POST', url, payload: payload as never, remoteAddress: '192.168.1.7' });
const byPerson = (cards: unknown, to: unknown, note?: string) => post(`/workspaces/${WS}/kanban/cards/move`, { cards, board: to, ...(note ? { note } : {}) });
const byAgent = (who: string, cards: number[], to: number, note = 'belongs to the next goal') =>
  call('move_kanban_cards', { workspace: WS, from_agent_id: who, card_ids: cards, to_board_id: to, note });
const newCard = async (title: string, on = one, by = A) => {
  const r = await call('create_kanban_card', { workspace: WS, from_agent_id: by, board_id: on, title, why: 'needed for the test', checklist: ['x', 'y'] });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.card.id as number;
};
const claim = (by: string, id: number) => call('claim_kanban_card', { workspace: WS, from_agent_id: by, card_id: id });
const submit = (by: string, id: number, more = {}) => call('submit_kanban_card', { workspace: WS, from_agent_id: by, card_id: id, summary: 'done', ...more });
const row = (id: number) => sqlite.prepare('SELECT * FROM kanban_cards WHERE id = ?').get(id) as Record<string, string | number | null>;
const events = (id: number) =>
  sqlite.prepare('SELECT action, actor, via, from_lane, to_lane, note, from_board, to_board FROM kanban_card_events WHERE card_id = ? ORDER BY id').all(id) as Record<string, string | number | null>[];
const notices = (to: string) =>
  (sqlite.prepare("SELECT m.content FROM messages m JOIN message_targets t ON t.message_id = m.id WHERE t.to_agent_id = ? AND m.from_system = 'hub:kanban' ORDER BY m.id").all(to) as { content: string }[]).map((m) => m.content);

// ─── the rules (pure) ─────────────────────────────

const AGENT: Actor = { kind: 'agent', id: 'me' };
const PERSON: Actor = { kind: 'user', id: 'user' };
const on = (participants: string[], archived = false): BoardState => ({ owner: 'boss', archived, participants: new Set(participants) });
const verdict = (who: Actor, card: CardState, from: BoardState, to: BoardState) => {
  const v = decideTransfer(who, card, from, to);
  return v.ok ? 'ok' : v.error;
};

test('who may take a card — a person any lane; an agent an unclaimed card or one it holds', () => {
  const both = on(['me']);
  const agent = (lane: Lane, holder: string | null) => verdict(AGENT, { lane, holder }, both, both);
  assert.deepEqual(
    [agent('todo', null), agent('doing', 'me'), agent('doing', 'other'), agent('review', 'me'), agent('done', 'me'), agent('dropped', null)],
    ['ok', 'ok', 'not_card_holder', 'person_only', 'person_only', 'person_only'],
  );
  for (const lane of LANES) assert.equal(verdict(PERSON, { lane, holder: 'other' }, on([]), on([])), 'ok', lane);
});

test('who may take a card — an agent takes part in the new board, and in the old one for a card nobody claimed', () => {
  const todo: CardState = { lane: 'todo', holder: null };
  const mine: CardState = { lane: 'doing', holder: 'me' };
  assert.equal(verdict(AGENT, todo, on([]), on(['me'])), 'not_board_participant');
  assert.equal(verdict(AGENT, todo, on(['me']), on([])), 'not_board_participant');
  assert.equal(verdict(AGENT, mine, on([]), on(['me'])), 'ok', 'removed from the old board, it still holds the card');
  assert.equal(verdict(AGENT, mine, on(['me']), on([])), 'not_board_participant');
  // read only is read only, for a person too
  for (const who of [AGENT, PERSON]) {
    assert.equal(verdict(who, todo, on(['me'], true), on(['me'])), 'board_archived');
    assert.equal(verdict(who, todo, on(['me']), on(['me'], true)), 'board_archived');
  }
});

test('who joins the new board — the holder of a card at work or in review, unless it is there or never worked on it', () => {
  const to = on(['there']);
  const joins = (card: CardState) => joinsWith(card, to);
  assert.equal(joins({ lane: 'doing', holder: 'h' }), 'h');
  assert.equal(joins({ lane: 'review', holder: 'h' }), 'h');
  assert.equal(joins({ lane: 'review', holder: 'h', dropFrom: 'doing' }), 'h');
  assert.equal(joins({ lane: 'review', holder: 'h', dropFrom: 'todo' }), null, 'it only proposed to drop a card nobody claimed');
  assert.equal(joins({ lane: 'doing', holder: 'there' }), null);
  for (const lane of ['todo', 'done', 'dropped'] as const) assert.equal(joins({ lane, holder: 'h' }), null, lane);
});

test('the events of a board — only what happened while the card was there, with its coming and leaving', () => {
  const e = (cardId: number, from: Lane | null, to: Lane | null, boards?: [number | null, number]): BoardFlowEvent => ({ cardId, at: 0, from, to, fromBoard: boards?.[0] ?? null, toBoard: boards?.[1] ?? null });
  const history = [e(1, null, 'todo'), e(2, null, 'todo'), e(1, 'todo', 'doing'), e(1, 'doing', 'doing', [7, 8]), e(1, 'doing', 'review'), e(1, 'review', 'review', [8, 9]), e(1, 'review', 'done')];
  const seen = (board: number, cards: number[]) => eventsOnBoard(history.filter((h) => cards.includes(h.cardId)), board).map((x) => [x.cardId, x.from, x.to, x.transfer ?? false]);
  assert.deepEqual(seen(7, [1, 2]), [[1, null, 'todo', false], [2, null, 'todo', false], [1, 'todo', 'doing', false], [1, 'doing', null, true]]);
  assert.deepEqual(seen(8, [1]), [[1, null, 'doing', true], [1, 'doing', 'review', false], [1, 'review', null, true]]);
  assert.deepEqual(seen(9, [1]), [[1, null, 'review', true], [1, 'review', 'done', false]]);
});

// ─── agents (the tool) ─────────────────────────────

test('an agent takes unclaimed cards to the next board — the same cards: number, lane, wait and history stay', async () => {
  const ids = [await newCard('first'), await newCard('second')];
  const was = ids.map(row);
  const r = await byAgent(A, ids, two);
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.deepEqual([r.board.id, r.moved.map((m: { id: number; from_board: number }) => [m.id, m.from_board]), r.already, r.joined], [two, ids.map((i) => [i, one]), [], []]);
  ids.forEach((id, i) => {
    const now = row(id);
    assert.equal(now.board_id, two);
    for (const k of ['title', 'why', 'lane', 'holder', 'checklist', 'images', 'created_at', 'lane_at']) assert.equal(now[k], was[i][k], k);
    assert.deepEqual(events(id).map((e) => [e.action, e.actor, e.from_lane, e.to_lane, e.note, e.from_board, e.to_board]), [
      ['create', A, null, 'todo', null, null, null],
      ['transfer', A, 'todo', 'todo', 'belongs to the next goal', one, two],
    ]);
  });
  const read = await call('get_kanban_card', { workspace: WS, card_id: ids[0] });
  assert.equal(read.board.id, two);
  assert.deepEqual([read.events[1].from_board, read.events[1].to_board], [{ id: one, name: 'one', is_default: false }, { id: two, name: 'two', is_default: false }]);
  assert.equal('from_board' in read.events[0], false, 'other lines name no board');
  assert.deepEqual((await call('list_kanban_cards', { workspace: WS, board_id: one })).cards.filter((c: { id: number }) => ids.includes(c.id)), []);

  // the same call again writes nothing
  const again = await byAgent(A, ids, two);
  assert.deepEqual([again.error, again.moved, again.already], [undefined, [], ids]);
  assert.equal(events(ids[0]).length, 2);
});

test('an agent gives a reason, real card numbers and a board of its workspace', async () => {
  const id = await newCard('stays');
  assert.equal((await byAgent(A, [id], two, '  ')).error, 'field_required');
  assert.equal((await byAgent(A, [], two)).error, 'invalid_field');
  assert.equal((await byAgent(A, Array.from({ length: TRANSFER_MAX + 1 }, (_, i) => i + 1), two)).error, 'too_many_cards');
  assert.equal((await byAgent(A, [id], far)).error, 'board_not_found');
  assert.equal((await byAgent(A, [id], 999999)).error, 'board_not_found');
  assert.equal(row(id).board_id, one);
});

test('all or none — one card that may not go keeps the others, and the answer names each', async () => {
  const good = await newCard('may go');
  const held = await newCard('held by another agent');
  await claim(B, held);
  const theirs = (await call('create_kanban_card', { workspace: 'kbu', from_agent_id: 'kbu-p-x', board_id: far, title: 't', why: 'w' })).card.id as number;
  const r = await byAgent(A, [good, held, theirs, 999999], two);
  assert.equal(r.error, 'cards_not_moved');
  assert.deepEqual(r.refused.map((x: { card_id: number; error: string }) => [x.card_id, x.error]), [[held, 'not_card_holder'], [theirs, 'card_not_found'], [999999, 'card_not_found']]);
  assert.ok(r.message.includes(`#${held}`), 'the message names the card');
  assert.deepEqual([row(good).board_id, events(good).length, row(theirs).board_id], [one, 1, far]);
  // B takes part in the first board only
  assert.deepEqual((await byAgent(B, [good], two)).refused.map((x: { error: string }) => x.error), ['not_board_participant']);
  assert.deepEqual((await byAgent(C, [good], two)).refused.map((x: { error: string }) => x.error), ['not_board_participant']);
});

test('the holder takes the card it works on, and submits it with the same number; in review it waits for a person', async () => {
  const id = await newCard('at work');
  await claim(A, id);
  assert.equal((await byAgent(A, [id], two)).error, undefined);
  assert.deepEqual([row(id).lane, row(id).holder, row(id).board_id], ['doing', A, two]);
  assert.equal((await submit(A, id)).card.lane, 'review');
  assert.deepEqual((await byAgent(A, [id], one)).refused.map((x: { error: string }) => x.error), ['person_only']);
  assert.equal(notices(A).length, 0, 'an agent is not told about its own move');
});

// ─── a person (the dashboard) ─────────────────────────────

test('a person takes a card at work — its agent joins the new board, is told once, and its silence still counts', async () => {
  const third = await board(C, 'three');
  const ids = [await newCard('b works on this'), await newCard('and on this')];
  for (const id of ids) await claim(B, id);
  const was = ids.map(row);
  const before = notices(B).length;
  // the window asks first — the answer names who would join, and nothing changes
  const asked = (await post(`/workspaces/${WS}/kanban/cards/move`, { cards: ids, board: third, dry: true })).json();
  assert.deepEqual([asked.joined, asked.moved.length, asked.board.participants], [[B], 2, [C]]);
  assert.deepEqual([ids.map(row), events(ids[0]).length, notices(B).length], [was, 2, before]);
  const r = (await byPerson(ids, third, 'the third goal')).json();
  assert.deepEqual([r.ok, r.joined, r.board.participants], [true, [B], [B, C]]);
  ids.forEach((id, i) => assert.deepEqual([row(id).lane, row(id).holder, row(id).touched_at], ['doing', B, was[i].touched_at], 'the stall clock does not start again'));
  assert.deepEqual(events(ids[0]).at(-1), { action: 'transfer', actor: 'user', via: 'dashboard', from_lane: 'doing', to_lane: 'doing', note: 'the third goal', from_board: one, to_board: third });
  assert.deepEqual(sqlite.prepare("SELECT action, actor, agent FROM kanban_board_events WHERE board_id = ? AND action = 'add' ORDER BY id").all(third), [
    { action: 'add', actor: C, agent: C },
    { action: 'add', actor: 'user', agent: B },
  ]);
  const told = notices(B).slice(before);
  assert.equal(told.length, 1, 'one notice for both cards');
  for (const part of [`#${ids[0]}`, `#${ids[1]}`, 'three', 'the third goal']) assert.ok(told[0].includes(part), part);
  // it can let the card go and take it again there
  await call('release_kanban_card', { workspace: WS, from_agent_id: B, card_id: ids[0] });
  assert.equal((await claim(B, ids[0])).error, undefined);
});

test('a person takes cards of any lane, without a reason — a finished one brings nobody along and tells nobody', async () => {
  const next = await board(C, 'four');
  const [todo, review, done] = [await newCard('todo'), await newCard('review'), await newCard('done')];
  for (const id of [review, done]) {
    await claim(B, id);
    await submit(B, id);
  }
  await post(`/workspaces/${WS}/kanban/cards/${done}/decide`, { verdict: 'approve' });
  const before = notices(B).length;
  const finished = await byPerson([done, todo], next);
  assert.deepEqual([finished.statusCode, finished.json().joined], [200, []]);
  assert.deepEqual((await byPerson([review], next)).json().joined, [B], 'a rejected card goes back to its agent');
  assert.equal(notices(B).length, before);
  assert.deepEqual([todo, review, done].map((id) => [row(id).lane, row(id).board_id]), [['todo', next], ['review', next], ['done', next]]);
});

test('a person — an archived board, a wrong list and a board of another workspace are refused', async () => {
  const id = await newCard('stays here');
  const old = await board(A, 'old');
  const left = await newCard('left on the old board', old);
  await call('archive_kanban_board', { workspace: WS, from_agent_id: A, board_id: old });
  assert.deepEqual((await byPerson([id], old)).json().refused.map((x: { error: string }) => x.error), ['board_archived']);
  assert.deepEqual((await byPerson([left], one)).json().refused.map((x: { error: string }) => x.error), ['board_archived']);
  for (const bad of [undefined, [], 'all', ['1'], [0], [1.5]]) assert.equal((await byPerson(bad, two)).json().error, 'invalid_field', JSON.stringify(bad));
  assert.equal((await byPerson([id], far)).statusCode, 404);
  assert.equal((await byPerson([id], undefined)).json().error, 'board_required');
  assert.deepEqual([row(id).board_id, row(left).board_id], [one, old]);
});

// ─── the 14-day flow ─────────────────────────────

test("a board's past days keep their numbers when a card leaves or comes; a finished card that comes is no approval", async () => {
  const from = await board(A, 'flow-from');
  const to = await board(A, 'flow-to');
  const DAY = 24 * 3600 * 1000;
  const now = Date.now();
  // raised five days ago, approved three days ago
  const id = Number(
    sqlite
      .prepare("INSERT INTO kanban_cards (workspace_id, board_id, title, why, lane, origin, created_by, holder, created_at, updated_at, lane_at, touched_at) VALUES (?, ?, 'old', 'w', 'done', 'agent', ?, ?, ?, ?, ?, ?)")
      .run(WS, from, A, A, ...Array(4).fill(new Date(now - 5 * DAY).toISOString())).lastInsertRowid,
  );
  const past = (days: number, action: string, a: string | null, b: string) =>
    sqlite.prepare("INSERT INTO kanban_card_events (card_id, workspace_id, at, actor, via, action, from_lane, to_lane) VALUES (?, ?, ?, ?, 'mcp', ?, ?, ?)").run(id, WS, new Date(now - days * DAY).toISOString(), A, action, a, b);
  past(5, 'create', null, 'todo');
  past(4, 'claim', 'todo', 'doing');
  past(3, 'approve', 'review', 'done');
  const days = (b: number) => {
    const f = boardFacts(WS, b);
    assert.ok(!('ok' in f));
    return f.days;
  };
  const [fromWas, toWas] = [days(from), days(to)];
  assert.equal(fromWas.at(-4)?.approved, 1, 'the approval is there before the move');
  assert.equal((await byPerson([id], to)).statusCode, 200);
  assert.deepEqual(days(from).slice(0, -1), fromWas.slice(0, -1));
  assert.deepEqual(days(to).slice(0, -1), toWas.slice(0, -1));
  assert.deepEqual([days(from).at(-1)?.lanes.done, days(to).at(-1)?.lanes.done, days(to).at(-1)?.approved], [0, 1, 0]);
  // and back again
  assert.equal((await byPerson([id], from)).statusCode, 200);
  assert.deepEqual([days(from), days(to)], [fromWas, toWas]);
});
