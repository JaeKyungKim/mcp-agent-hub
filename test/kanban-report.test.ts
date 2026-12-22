// Kanban report — the live report of one board (plan section 09 · K1 ~ K4): the 14-day flow, the numbers it shares with
// the board, valid report blocks, never stored, no change token, one workspace only, the reader's language.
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
import { REPORT_DAYS, dailyFlow, dayKey, type FlowEvent } from '../src/kanban/rules';
import { reportDataSchema } from '../src/reports/schema';
import { countAxisMax } from '../src/kanban/report';
import { lintReport } from '../src/reports/lint';
import { computeEtag } from '../src/api/etag';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness([registerRegisterAgent, ...TOOL_REGISTRARS]);
const call = async (name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: undefined })).content[0].text);

const WS = 'kr';
const OTHER = 'kr-other';
const A = 'kr-p-a';
const B = 'kr-p-b';
const O = 'kr-other-p-a';
let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: OTHER, project: 'p', laptop: 'a' });
  // one open board per workspace (plan v4) — the card tools may then leave board_id out
  await call('create_kanban_board', { workspace: WS, from_agent_id: A, name: 'main', participants: [B] });
  await call('create_kanban_board', { workspace: OTHER, from_agent_id: O, name: 'main' });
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

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers, remoteAddress: '192.168.1.7' });
const post = (url: string, payload: unknown) =>
  app.inject({ method: 'POST', url, payload: payload as never, remoteAddress: '192.168.1.7' });

const newCard = async (ws: string, by: string, title: string, checklist = ['one', 'two']) => {
  const r = await call('create_kanban_card', { workspace: ws, from_agent_id: by, title, why: 'needed for the report test', checklist });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.card.id as number;
};
const claim = (ws: string, by: string, id: number) => call('claim_kanban_card', { workspace: ws, from_agent_id: by, card_id: id });
const submit = (ws: string, by: string, id: number) =>
  call('submit_kanban_card', { workspace: ws, from_agent_id: by, card_id: id, summary: 'done and tested', evidence: ['test 3/3'] });

// ─── the 14-day flow (pure) ─────────────────────────────

const DAY = 24 * 3600 * 1000;
/** Noon of a local day, `back` days before the day of `now` — far from midnight in any zone. */
const noon = (now: number, back: number) => {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime();
};

test('daily flow — 14 local days, today last; lanes at each day end; approvals on their own day only', () => {
  const now = noon(Date.now(), 0) + 3600 * 1000;
  const ev: FlowEvent[] = [
    // card 1: created long before the window, approved 3 days ago
    { cardId: 1, at: noon(now, 40), from: null, to: 'todo' },
    { cardId: 1, at: noon(now, 39), from: 'todo', to: 'doing' },
    { cardId: 1, at: noon(now, 5), from: 'doing', to: 'review' },
    { cardId: 1, at: noon(now, 3), from: 'review', to: 'done' },
    // card 2: approved before the window, reopened 2 days ago (done → review) — not an approval
    { cardId: 2, at: noon(now, 30), from: null, to: 'todo' },
    { cardId: 2, at: noon(now, 20), from: 'review', to: 'done' },
    { cardId: 2, at: noon(now, 2), from: 'done', to: 'review' },
    // card 3: created today
    { cardId: 3, at: noon(now, 0), from: null, to: 'todo' },
  ];
  const days = dailyFlow(ev, now);
  assert.equal(days.length, REPORT_DAYS);
  assert.equal(days[REPORT_DAYS - 1].day, dayKey(now), 'today is the last day');
  assert.equal(days[0].day, dayKey(noon(now, REPORT_DAYS - 1)));
  const at = (back: number) => days[REPORT_DAYS - 1 - back];
  // cards from before the window still count in the lanes
  assert.deepEqual(at(13).lanes, { todo: 0, doing: 1, review: 0, done: 1, dropped: 0 });
  assert.deepEqual(at(4).lanes, { todo: 0, doing: 0, review: 1, done: 1, dropped: 0 });
  assert.deepEqual(at(3).lanes, { todo: 0, doing: 0, review: 0, done: 2, dropped: 0 });
  assert.deepEqual(at(2).lanes, { todo: 0, doing: 0, review: 1, done: 1, dropped: 0 });
  assert.deepEqual(at(0).lanes, { todo: 1, doing: 0, review: 1, done: 1, dropped: 0 });
  // approvals: only card 1, on its day — the one before the window and the reopen are not
  assert.deepEqual(
    days.map((d) => d.approved),
    days.map((_, i) => (i === REPORT_DAYS - 1 - 3 ? 1 : 0)),
  );
  assert.equal(
    dailyFlow([], now).every((d) => d.approved === 0 && Object.values(d.lanes).every((n) => n === 0)),
    true,
    'an empty board is all zeros',
  );
  assert.ok(Math.abs(noon(now, 1) - (now - DAY)) < 2 * 3600 * 1000);
});

test('card-count axes end on a multiple of 4 — whole-card ticks', () => {
  assert.deepEqual([[], [0], [1], [4], [5], [9]].map((v) => countAxisMax(v)), [4, 4, 4, 4, 8, 12]);
});

// ─── the report over REST ─────────────────────────────

test('the report — same numbers as the board, valid report blocks, never stored, no change token, one workspace only', async () => {
  const c1 = await newCard(WS, A, 'paging for the list');
  const c2 = await newCard(WS, A, 'error codes in one place');
  const c3 = await newCard(WS, B, 'scroll position kept', ['a', 'b', 'c', 'd']);
  const c4 = await newCard(WS, B, 'drop me');
  await newCard(WS, A, 'still to do');
  await newCard(OTHER, O, 'a card of another workspace');
  for (const [by, id] of [[A, c1], [A, c2], [B, c3]] as const) assert.equal((await claim(WS, by, id)).error, undefined);
  assert.equal((await submit(WS, A, c1)).error, undefined);
  assert.equal((await submit(WS, A, c2)).error, undefined);
  assert.equal((await post(`/workspaces/${WS}/kanban/cards/${c1}/decide`, { verdict: 'approve' })).statusCode, 200);
  assert.equal((await post(`/workspaces/${WS}/kanban/cards/${c4}/decide`, { verdict: 'drop', note: 'not needed' })).statusCode, 200);

  const reportsBefore = (sqlite.prepare('SELECT COUNT(*) AS n FROM reports').get() as { n: number }).n;
  const res = await get(`/workspaces/${WS}/kanban/report`);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.headers.etag, computeEtag(res.body), 'a body-hash ETag, not a change token — the report reads the clock');
  const r = res.json() as { workspace: string; at: string; title: string; data: { meta: Record<string, string>; blocks: Record<string, unknown>[] } };
  assert.equal(r.workspace, WS);
  assert.match(r.title, new RegExp(WS));
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM reports').get() as { n: number }).n, reportsBefore, 'never stored');

  // valid report data — the same schema and lint every stored report passes
  const parsed = reportDataSchema.safeParse(r.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? '' : parsed.error.issues.slice(0, 3)));
  assert.deepEqual(lintReport({ title: r.title, blocks: r.data.blocks, readLimit: 45000 } as never).warnings, []);

  // the hero numbers are the board's numbers
  const board = (await get(`/workspaces/${WS}/kanban`)).json() as { counts: Record<string, number>; progress: { percent: number | null }; stalledCount: number };
  const hero = r.data.blocks[0] as { type: string; stats: { value: string }[] };
  assert.equal(hero.type, 'hero');
  const total = Object.values(board.counts).reduce((a, b) => a + b, 0);
  assert.deepEqual(
    hero.stats.map((s) => s.value),
    [String(total), String(board.counts.doing), String(board.counts.review), String(board.counts.done), String(board.stalledCount), `${board.progress.percent}%`],
  );
  assert.deepEqual(board.counts, { todo: 1, doing: 1, review: 1, done: 1, dropped: 1 }, 'the other workspace is not on this board');
  assert.equal(board.progress.percent, 25, 'done ÷ (all − dropped) = 1 ÷ 4');

  const text = JSON.stringify(r.data);
  assert.ok(!text.includes('a card of another workspace'), 'one workspace only');
  // per-agent chart: A holds one review and one done card, B one doing card
  const sections = r.data.blocks.filter((b) => b.type === 'section') as { num: string; blocks: Record<string, unknown>[] }[];
  assert.deepEqual(sections.map((s) => s.num), ['01', '02', '03', '04', '05']);
  const bar = sections[2].blocks.find((b) => b.type === 'chart') as { xLabels: string[]; series: { data: number[] }[] };
  assert.deepEqual(bar.xLabels, [A, B]);
  assert.deepEqual(bar.series.map((s) => s.data), [[0, 1], [1, 0], [1, 0]]);
  // 14 days, today: one approval
  const lines = sections[3].blocks.filter((b) => b.type === 'chart') as { xLabels: string[]; series: { data: number[] }[] }[];
  assert.equal(lines[0].xLabels.length, REPORT_DAYS);
  assert.equal(lines[0].series[0].data.at(-1), 1);
  assert.deepEqual(lines[1].series.map((s) => s.data.at(-1)), [1, 1, 1, 1], 'today = the board now (todo · doing · review · done)');
  // the waiting table lists the card in review
  assert.ok(text.includes('error codes in one place') && text.includes(`K-${c2}`));
  // the doing card's checklist bar
  assert.ok(text.includes(`K-${c3} scroll position kept`));
});

test('the report — unknown workspace is a 404; the reader gets the report in their language', async () => {
  const missing = await get('/workspaces/no-such-ws/kanban/report');
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error, 'workspace_not_found');

  const en = await get(`/workspaces/${OTHER}/kanban/report`, { 'accept-language': 'en' });
  assert.equal(en.statusCode, 200);
  const body = en.json() as { title: string; data: unknown };
  assert.equal(body.title, `Kanban status — ${OTHER}`);
  assert.doesNotMatch(JSON.stringify(body.data), /[가-힣]/, 'no Korean left in the English report');
});
