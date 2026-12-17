// Item numbers of entries (src/entries/items.ts) — carry items on without writing them again. Called the way the live hub is called
// (registerAllTools, a real MCP client).
//   ① an entry written as plain text is stored and returned exactly as before
//   ② same · now · id+text · turn · ask: one number through any number of entries, the newest state wins
//   ③ changes: new · updated · same · closed · missing
//   ④ a wrong number writes nothing
//   ⑤ what the receiver gets always fits the response limit · get_entry(items) gives the rest
//   ⑥ the repeat warning and the search index do not count a carried item as text
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { buildApiApp } from '../src/api/index';
import { registerAllTools } from '../src/tools/registry';
import { sqlite } from '../src/db';
import { ENTRY_SAFE_CHARS } from '../src/entries/fit';
import { ITEM_HEAD, ITEM_LINE_MAX, parseRef } from '../src/entries/items';

const server = new McpServer({ name: 'entry-items-test', version: '1' });
registerAllTools(server);
const client = new Client({ name: 'c', version: '1' });

type Json = any;
const raw = async (name: string, args: Record<string, unknown>): Promise<string> =>
  ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text;
const call = async (name: string, args: Record<string, unknown>): Promise<Json> => JSON.parse(await raw(name, args));

const WS = 'ei';
const ME = 'ei-p-a';
const count = () => (sqlite.prepare('SELECT COUNT(*) c FROM entries').get() as { c: number }).c;
const stored = (id: number) => sqlite.prepare('SELECT decided, pending, next_actions FROM entries WHERE id = ?').get(id) as Record<string, string>;
const write = (role: string, body: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  call('create_entry', { workspace: WS, kind: 'handoff', from_agent_id: ME, to_role: role, summary: 's', ...body, ...extra });
const open = (id: number, extra: Record<string, unknown> = {}) => call('get_entry', { entry_id: id, workspace: WS, ...extra });
/** Text that shares no letter pairs with another seed */
const prose = (seed: number, len: number) => {
  let h = seed * 7919 + 17;
  let s = '';
  for (let i = 0; i < len; i++) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    s += String.fromCodePoint(0xac00 + ((h >>> 8) % 4000));
  }
  return s;
};

before(async () => {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
});
after(async () => {
  try {
    await client.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① plain text — exactly as before', () => {
  test('stored and returned byte for byte, without numbers and without changes', async () => {
    await write('plain', { pending: ['an earlier entry'] });
    const body = { decided: ['a', ''], pending: ['b "quoted"'], next_actions: [] };
    const e = await write('plain', body);
    assert.deepEqual(stored(e.entry_id), { decided: '["a",""]', pending: '["b \\"quoted\\""]', next_actions: '[]' });
    const row = sqlite.prepare('SELECT created_at FROM entries WHERE id = ?').get(e.entry_id) as { created_at: string };
    const legacy = {
      entry_id: e.entry_id, workspace: WS, kind: 'handoff', from_agent_id: ME, to_role: 'plain', summary: 's',
      ...body, pointers: null, status: 'active', supersedes_id: null, created_at: row.created_at, acked_at: null, acked_by: null,
    };
    assert.equal(await raw('get_entry', { entry_id: e.entry_id, workspace: WS }), JSON.stringify(legacy, null, 2));
    assert.equal(
      await raw('get_latest', { workspace: WS, role: 'plain' }),
      JSON.stringify({ workspace: WS, role: 'plain', kind: null, found: true, entry: legacy }, null, 2),
    );
  });

  test('numbered — the same entry with the numbers its items have anyway', async () => {
    const e = await write('plain2', { decided: ['a'], pending: ['b', 'c'] });
    const n = await open(e.entry_id, { numbered: true });
    assert.deepEqual(n.decided, [{ id: `${e.entry_id}.d1`, text: 'a' }]);
    assert.deepEqual(n.pending, [{ id: `${e.entry_id}.p1`, text: 'b' }, { id: `${e.entry_id}.p2`, text: 'c' }]);
    assert.equal(n.next_actions, null);
    assert.equal('changes' in n, false);
    assert.equal((await call('get_latest', { workspace: WS, role: 'plain2', numbered: true })).entry.pending[1].id, `${e.entry_id}.p2`);
  });
});

describe('② one number, the newest state', () => {
  const LONG = prose(1, 400);

  test('carried through three entries: the text is stored once, the receiver gets its beginning', async () => {
    const a = await write('chain', { pending: ['short', LONG], next_actions: ['do it'] });
    const [short, long, act] = [`${a.entry_id}.p1`, `${a.entry_id}.p2`, `${a.entry_id}.n1`];
    const b = await write('chain', { pending: [{ same: long, now: 'half done', turn: 'user', ask: 'go on?' }, { same: short }], next_actions: [{ same: act }] });
    assert.equal(stored(b.entry_id).pending, JSON.stringify([{ same: long, now: 'half done', turn: 'user', ask: 'go on?' }, { same: short }]));
    assert.deepEqual(b.pending, [
      { id: long, text: LONG.slice(0, ITEM_HEAD) + '\u2026', chars: 400, now: 'half done', turn: 'user', ask: 'go on?' },
      { id: short, text: 'short' },
    ]);

    // Written by its place in the entry before, it is still the same item — and what is not given continues
    const c = await write('chain', { pending: [{ same: `#${b.entry_id}.p1`, now: 'nearly done', ask: '' }] });
    assert.equal(stored(c.entry_id).pending, JSON.stringify([{ same: long, now: 'nearly done', turn: 'user' }]));
    assert.equal((await call('get_latest', { workspace: WS, role: 'chain' })).entry.pending[0].id, long);
  });

  test('id + text: new text under the same number — later entries point to it', async () => {
    const a = await write('rewrite', { pending: ['old text'] });
    const id = `${a.entry_id}.p1`;
    const b = await write('rewrite', { pending: ['another', { id, text: 'new text' }] });
    assert.deepEqual(b.pending[1], { id, text: 'new text' });
    const c = await write('rewrite', { next_actions: [{ same: id }] });
    assert.equal(stored(c.entry_id).next_actions, JSON.stringify([{ same: id, at: `${b.entry_id}.p2` }]));
    assert.deepEqual(c.next_actions, [{ id, text: 'new text' }]);
  });

  test('the newest state counts even when another role wrote it or an entry in between left the item out', async () => {
    const a = await write('r1', { pending: ['item'] });
    const id = `${a.entry_id}.p1`;
    await write('r2', { pending: [{ same: id, now: 'moved to r2' }] });
    await write('r1', { pending: ['something else'] });
    const d = await write('r1', { pending: [{ same: id }] });
    assert.equal(d.pending[0].now, 'moved to r2');
  });
});

describe('③ changes', () => {
  test('counts against the entry before, and names what was neither carried on nor closed', async () => {
    const a = await write('chg', { pending: ['one', 'two', 'three', prose(2, 80)], next_actions: ['four', 'five'] });
    const n = a.entry_id;
    const b = await write('chg', {
      decided: [{ text: 'shipped', closes: [`${n}.p1`, `${n}.n1`] }, { closes: [`${n}.n2`] }, 'a fact'],
      pending: [{ same: `${n}.p2` }, { same: `${n}.p3`, now: 'x' }, 'brand new'],
    });
    assert.deepEqual(b.changes, { previous: n, new: 1, updated: 1, same: 1, closed: 3, missing: [`${n}.p4`] });
    assert.deepEqual(b.decided, [
      { id: `${b.entry_id}.d1`, text: 'shipped', closes: [`${n}.p1`, `${n}.n1`] },
      { id: `${b.entry_id}.d2`, closes: [`${n}.n2`] },
      { id: `${b.entry_id}.d3`, text: 'a fact' },
    ]);
    // Read again later it is the same — newer entries do not change it
    await write('chg', { pending: ['later'] });
    assert.deepEqual((await open(b.entry_id)).changes, b.changes);
  });

  test('an item written out again is not new, nor is the old one missing', async () => {
    const text = prose(3, 200);
    const a = await write('mix', { pending: ['carried', text, text.slice(0, 100) + prose(4, 60)] });
    const b = await write('mix', { pending: [{ same: `${a.entry_id}.p1` }, text, `${text.slice(0, 100)}${prose(4, 60)} now`] });
    assert.deepEqual(b.changes, { previous: a.entry_id, new: 0, updated: 1, same: 2, closed: 0, missing: [] });
  });

  test('the first entry of a role has nothing before it', async () => {
    const b = await write('first', { pending: [{ text: 'x', turn: 'receiver' }] });
    assert.deepEqual(b.changes, { previous: null, new: 1, updated: 0, same: 0, closed: 0, missing: [] });
  });
});

describe('④ refused — nothing is written', () => {
  test('every wrong number or shape', async () => {
    await call('register_agent', { workspace: 'ei2', project: 'p', laptop: 'a' });
    const far = (await (async () => {
      // the session works as ei-p-a, so the other workspace's entry goes in directly
      const r = sqlite.prepare("INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, pending, status) VALUES ('ei2','handoff','ei2-p-a','x','s','[\"theirs\"]','active')").run();
      return Number(r.lastInsertRowid);
    })());
    const a = await write('bad', { decided: ['d'], pending: ['p'] });
    const n = a.entry_id;
    const cases: Array<[string, Record<string, unknown>, string]> = [
      ['malformed', { pending: [{ same: 'p1' }] }, 'item_invalid'],
      ['no such place', { pending: [{ same: `${n}.p2` }] }, 'item_not_found'],
      ['no such entry', { pending: [{ same: '999999.p1' }] }, 'item_not_found'],
      ['another workspace', { pending: [{ same: `${far}.p1` }] }, 'entry_workspace_mismatch'],
      ['another workspace, closed', { decided: [{ closes: [`${far}.p1`] }] }, 'entry_workspace_mismatch'],
      ['twice', { pending: [{ same: `${n}.p1` }], next_actions: [{ same: `${n}.p1` }] }, 'item_duplicate'],
      ['carried and closed', { pending: [{ same: `${n}.p1` }], decided: [{ closes: [`${n}.p1`] }] }, 'item_duplicate'],
      ['closed twice', { decided: [{ closes: [`${n}.p1`] }, { closes: [`${n}.p1`] }] }, 'item_duplicate'],
      ['a decision among open items', { pending: [{ same: `${n}.d1` }] }, 'item_invalid'],
      ['an open item among decisions', { decided: [{ same: `${n}.p1` }] }, 'item_invalid'],
      ['closing a decision', { decided: [{ closes: [`${n}.d1`] }] }, 'item_invalid'],
      ['same with a text', { pending: [{ same: `${n}.p1`, text: 'x' }] }, 'item_invalid'],
      ['id without a text', { pending: [{ id: `${n}.p1` }] }, 'item_invalid'],
      ['nothing in it', { pending: [{ now: 'x' }] }, 'item_invalid'],
      ['empty text', { pending: [{ text: ' ' }] }, 'item_invalid'],
      ['now too long', { pending: [{ text: 'x', now: 'x'.repeat(ITEM_LINE_MAX + 1) }] }, 'item_invalid'],
    ];
    const before = count();
    for (const [name, body, code] of cases) {
      const r = await write('bad', body, { supersedes: n });
      assert.equal(r.error, code, `${name}: ${JSON.stringify(r)}`);
      assert.match(r.where, /^(decided|pending|next_actions)\[\d+\]$/, name);
      assert.ok(!JSON.stringify(r).includes('theirs'), name);
    }
    assert.equal(count(), before);
    assert.equal((await open(n)).status, 'active', 'the entry to be superseded is untouched');
  });

  test('a field that does not exist is refused by name', async () => {
    const before = count();
    for (const body of [{ pending: [{ text: 'x', owner: 'user' }] }, { decided: [{ text: 'x', turn: 'user' }] }]) {
      const r = await raw('create_entry', { workspace: WS, kind: 'handoff', from_agent_id: ME, to_role: 'bad', summary: 's', ...body });
      assert.match(r, /Unrecognized key: "(owner|turn)" at (pending|decided)\[0\]/, r);
    }
    assert.equal(count(), before);
  });

  test('parseRef — only a whole number', () => {
    assert.deepEqual(parseRef(' #1569.p3 '), { entry: 1569, field: 'pending', index: 3, ref: '1569.p3' });
    for (const s of ['1569.p0', '0.p1', '1569.x1', '1569p3', '1569.p3x', 'p3', '', null, 3]) assert.equal(parseRef(s), null, String(s));
  });
});

describe('⑤ size and the whole text', () => {
  test('the beginnings count: what cannot be received is not stored, what is stored can be received', async () => {
    const texts = Array.from({ length: 90 }, (_, i) => prose(100 + i, 380));
    const a = await write('big', { pending: texts });
    assert.ok(a.entry_id, JSON.stringify(a).slice(0, 300));
    const more = await write('big', { next_actions: Array.from({ length: 90 }, (_, i) => prose(300 + i, 380)) });
    const refs = (id: number, f: string, k: number) => Array.from({ length: k }, (_, i) => ({ same: `${id}.${f}${i + 1}` }));

    const before = count();
    const tooBig = await write('big', { pending: refs(a.entry_id, 'p', 90), next_actions: refs(more.entry_id, 'n', 90) });
    assert.equal(tooBig.error, 'entry_too_large');
    assert.equal(count(), before);

    const b = await write('big', { pending: refs(a.entry_id, 'p', 90) });
    const got = await raw('get_latest', { workspace: WS, role: 'big' });
    assert.ok(got.length <= ENTRY_SAFE_CHARS, String(got.length));
    assert.equal(JSON.parse(got).entry.too_large, undefined);
    assert.equal(JSON.parse(got).entry.pending.length, 90);

    // the whole text, as many as fit
    const some = await open(b.entry_id, { items: [`${a.entry_id}.p2`, 'p3', 'p3', '1.p1', 'p91'] });
    assert.deepEqual(some, { entry_id: b.entry_id, workspace: WS, items: [{ id: `${a.entry_id}.p2`, text: texts[1] }, { id: `${a.entry_id}.p3`, text: texts[2] }], unmatched: ['1.p1', 'p91'] });
    const all = await raw('get_entry', { entry_id: b.entry_id, workspace: WS, items: [...Array(90)].map((_, i) => `p${i + 1}`) });
    const parsed = JSON.parse(all);
    assert.ok(all.length <= ENTRY_SAFE_CHARS, String(all.length));
    assert.equal(parsed.items.length + (parsed.omitted?.length ?? 0), 90);
  });

  test('ack_entry and list_entries show the items the same way', async () => {
    const a = await write('same-view', { pending: ['x'] });
    const b = await write('same-view', { pending: [{ same: `${a.entry_id}.p1` }] });
    const listed = await call('list_entries', { workspace: WS, role: 'same-view' });
    assert.deepEqual(listed.entries[0].pending, b.pending);
    assert.deepEqual(listed.entries[1].pending, ['x']);
    assert.deepEqual((await call('ack_entry', { entry_id: b.entry_id, by_agent_id: ME })).pending, b.pending);
  });
});

describe('⑥ what counts as text', () => {
  const texts = Array.from({ length: 6 }, (_, i) => prose(500 + i, 300));

  test('carrying on is no repetition · writing it out again after a numbered entry is', async () => {
    const a = await write('rep', { pending: texts });
    const b = await write('rep', { pending: texts.map((_, i) => ({ same: `${a.entry_id}.p${i + 1}` })) });
    assert.equal(b.warnings, undefined);
    const c = await write('rep', { pending: texts });
    assert.equal(c.warnings[0].code, 'repeats_previous');
    assert.equal(c.warnings[0].items, 6);
  });

  test('search finds a carried item in the entry that holds its text, and the status line where it was written', async () => {
    const a = await write('find', { pending: ['zebracrossing is open'] });
    const b = await write('find', { pending: [{ same: `${a.entry_id}.p1`, now: 'giraffeneck measured' }] });
    const hits = async (q: string) => (await call('search_hub', { workspace: WS, query: q })).hits.map((h: Json) => h.doc_id);
    assert.deepEqual(await hits('zebracrossing'), [String(a.entry_id)]);
    assert.deepEqual(await hits('giraffeneck'), [String(b.entry_id)]);
  });
});

test('⑦ GET /entries/:id — the dashboard gets the whole texts and where they are from; plain text adds nothing', async () => {
  const app = await buildApiApp();
  try {
    const get = async (id: number) => (await app.inject({ method: 'GET', url: `/entries/${id}?workspace=${WS}` })).json();
    const long = prose(900, 400);
    const a = await write('rest', { pending: [long] });
    const b = await write('rest', { pending: [{ same: `${a.entry_id}.p1`, now: 'x' }, 'own'] });
    const plain = await get(a.entry_id);
    assert.equal('items' in plain || 'changes' in plain, false);
    const numbered = await get(b.entry_id);
    assert.deepEqual(numbered.items, {
      decided: null,
      pending: [{ id: `${a.entry_id}.p1`, text: long, from: a.entry_id, now: 'x' }, { id: `${b.entry_id}.p2`, text: 'own' }],
      nextActions: null,
    });
    assert.deepEqual(numbered.changes, b.changes);
  } finally {
    await app.close();
  }
});
