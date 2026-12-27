// Kanban report — the live report of one board (plan section 09 · K1 ~ K4 · M6): the 14-day flow, the numbers it shares with
// the board, valid report blocks, never stored, no change token, one board only, archived boards, the reader's language.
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
/** Board ids: WS 'main' (A · B) · OTHER 'main' */
let main = 0;
let otherMain = 0;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: OTHER, project: 'p', laptop: 'a' });
  main = await newBoard(WS, A, 'main', [B]);
  otherMain = await newBoard(OTHER, O, 'main');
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

const newBoard = async (ws: string, by: string, name: string, participants: string[] = []) => {
  const r = await call('create_kanban_board', { workspace: ws, from_agent_id: by, name, participants });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.board.id as number;
};
const reportUrl = (ws: string, board: number | string) => `/workspaces/${ws}/kanban/boards/${board}/report`;
const newCard = async (ws: string, board: number, by: string, title: string, checklist = ['one', 'two']) => {
  const r = await call('create_kanban_card', { workspace: ws, from_agent_id: by, board_id: board, title, why: 'needed for the report test', checklist, images: 'none' });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return r.card.id as number;
};
const claim = (ws: string, by: string, id: number) => call('claim_kanban_card', { workspace: ws, from_agent_id: by, card_id: id });
const submit = (ws: string, by: string, id: number) =>
  call('submit_kanban_card', { workspace: ws, from_agent_id: by, card_id: id, summary: 'done and tested', evidence: ['test 3/3'], images: 'none' });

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

test('the report — same numbers as the board, valid report blocks, never stored, no change token, one board only', async () => {
  const c1 = await newCard(WS, main, A, 'paging for the list');
  const c2 = await newCard(WS, main, A, 'error codes in one place');
  const c3 = await newCard(WS, main, B, 'scroll position kept', ['a', 'b', 'c', 'd']);
  const c4 = await newCard(WS, main, B, 'drop me');
  await newCard(WS, main, A, 'still to do');
  await newCard(OTHER, otherMain, O, 'a card of another workspace');
  const second = await newBoard(WS, B, 'second');
  const c5 = await newCard(WS, second, B, 'a card of another board');
  assert.equal((await claim(WS, B, c5)).error, undefined);
  for (const [by, id] of [[A, c1], [A, c2], [B, c3]] as const) assert.equal((await claim(WS, by, id)).error, undefined);
  assert.equal((await submit(WS, A, c1)).error, undefined);
  assert.equal((await submit(WS, A, c2)).error, undefined);
  assert.equal((await post(`/workspaces/${WS}/kanban/cards/${c1}/decide`, { verdict: 'approve' })).statusCode, 200);
  assert.equal((await post(`/workspaces/${WS}/kanban/cards/${c4}/decide`, { verdict: 'drop', note: 'not needed' })).statusCode, 200);

  const reportsBefore = (sqlite.prepare('SELECT COUNT(*) AS n FROM reports').get() as { n: number }).n;
  const res = await get(reportUrl(WS, main));
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.headers.etag, computeEtag(res.body), 'a body-hash ETag, not a change token — the report reads the clock');
  const r = res.json() as { workspace: string; board: unknown; at: string; title: string; data: { meta: Record<string, string>; blocks: Record<string, unknown>[] } };
  assert.equal(r.workspace, WS);
  assert.deepEqual(r.board, { id: main, name: 'main', isDefault: false, archived: false });
  assert.match(r.title, /main$/, 'the title names the board');
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM reports').get() as { n: number }).n, reportsBefore, 'never stored');

  // valid report data — the same schema and lint every stored report passes
  const parsed = reportDataSchema.safeParse(r.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? '' : parsed.error.issues.slice(0, 3)));
  assert.deepEqual(lintReport({ title: r.title, blocks: r.data.blocks, readLimit: 45000 } as never).warnings, []);

  // the hero numbers are the board's numbers
  const board = (await get(`/workspaces/${WS}/kanban?board=${main}`)).json() as { counts: Record<string, number>; progress: { percent: number | null }; stalledCount: number };
  const hero = r.data.blocks[0] as { type: string; eyebrow: string; titleEm: string; stats: { value: string }[] };
  assert.equal(hero.type, 'hero');
  assert.equal(hero.titleEm, 'main');
  assert.ok(hero.eyebrow.endsWith(` · ${WS}`), 'the workspace is named above the board');
  const total = Object.values(board.counts).reduce((a, b) => a + b, 0);
  assert.deepEqual(
    hero.stats.map((s) => s.value),
    [String(total), String(board.counts.doing), String(board.counts.review), String(board.counts.done), String(board.stalledCount), `${board.progress.percent}%`],
  );
  assert.deepEqual(board.counts, { todo: 1, doing: 1, review: 1, done: 1, dropped: 1 }, 'neither the other board nor the other workspace');
  // without a board the card list still covers the workspace (the chip on the Reports tab counts it) — and only that one
  const whole = (await get(`/workspaces/${WS}/kanban`)).json() as { counts: Record<string, number> };
  assert.deepEqual(whole.counts, { todo: 1, doing: 2, review: 1, done: 1, dropped: 1 }, 'every board of one workspace');
  assert.equal(board.progress.percent, 25, 'done ÷ (all − dropped) = 1 ÷ 4');

  const text = JSON.stringify(r.data);
  assert.ok(!text.includes('a card of another workspace') && !text.includes('a card of another board'), 'one board only');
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

test('the report — an unknown workspace, an unknown board and a board of another workspace are a 404', async () => {
  for (const [url, error] of [
    [reportUrl('no-such-ws', main), 'workspace_not_found'],
    [reportUrl(WS, 999_999), 'board_not_found'],
    [reportUrl(WS, 'abc'), 'board_not_found'],
    [reportUrl(WS, otherMain), 'board_not_found'],
    [reportUrl(OTHER, main), 'board_not_found'],
  ] as const) {
    const r = await get(url);
    assert.equal(r.statusCode, 404, url);
    assert.equal(r.json().error, error, url);
  }
});

test('the report — an archived board stays readable and says so; the default board has a name people read', async () => {
  const old = await newBoard(WS, A, 'old work');
  await newCard(WS, old, A, 'left on the shelf');
  assert.equal((await post(`/workspaces/${WS}/kanban/boards/${old}/archive`, {})).statusCode, 200);
  const r = (await get(reportUrl(WS, old))).json() as { board: { archived: boolean }; data: { blocks: { eyebrow?: string }[] } };
  assert.equal(r.board.archived, true);
  assert.match(r.data.blocks[0].eyebrow ?? '', /보관한 보드$/);

  // the board migration 0051 makes for the older cards is named 'default' in the data
  const id = sqlite
    .prepare("INSERT INTO kanban_boards (workspace_id, name, owner, is_default, created_at, updated_at) VALUES (?, 'default', 'user', 1, ?, ?)")
    .run(WS, new Date().toISOString(), new Date().toISOString()).lastInsertRowid;
  const d = (await get(reportUrl(WS, Number(id)))).json() as { title: string; board: { name: string } };
  assert.equal(d.title, '칸반 현황 — 기본 보드');
  assert.equal(d.board.name, 'default');
});

test('the report — the reader gets it in their language', async () => {
  // over the WIP line: 4 cards in doing for one agent
  for (let i = 0; i < 4; i += 1) assert.equal((await claim(OTHER, O, await newCard(OTHER, otherMain, O, `wip ${i}`))).error, undefined);
  const en = await get(reportUrl(OTHER, otherMain), { 'accept-language': 'en' });
  assert.equal(en.statusCode, 200);
  const body = en.json() as { title: string; data: unknown };
  assert.equal(body.title, 'Kanban status — main');
  assert.ok(JSON.stringify(body.data).includes(`${O} doing 4 (all boards)`), 'the WIP line counts every board');
  assert.doesNotMatch(JSON.stringify(body.data), /[가-힣]/, 'no Korean left in the English report');
});
