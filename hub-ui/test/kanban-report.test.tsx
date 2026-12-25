// Kanban report on the Reports tab — the reply turned into a report, the chip, the board list, and the server's blocks drawn by
// the shared report renderer (ReportBody). The blocks come from the server's pure builder (src/kanban/report.ts), so a
// block the renderer or the report schema does not know fails here.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { hashForKanbanReport } from '../src/nav/menu';
import { boardTotal, clockOf, kanbanFileName, kanbanReportData } from '../src/components/reports/kanbanReport';
import { KanbanChipButton } from '../src/components/reports/KanbanReportChip';
import { KanbanReportBoardsView } from '../src/components/reports/KanbanReportBoards';
import { ReportBody } from '../src/components/reports/ReportView';
import { KanbanBoard } from '../src/components/kanban/KanbanPage';
import { NO_FILTER, type BoardSummary, type BoardView } from '../src/components/kanban/kanbanView';
import { buildKanbanReport, type BoardFacts, type ReportCard } from '../../src/kanban/report';
import { dailyFlow } from '../../src/kanban/rules';
import { reportDataSchema } from '../../src/reports/schema';

const AT = '2026-12-21T09:30:00.000Z';
const NOW = Date.parse(AT);
const ago = (hours: number) => new Date(NOW - hours * 3600_000).toISOString();
const rc = (over: Partial<ReportCard>): ReportCard => ({
  id: 1,
  title: 'card',
  lane: 'doing',
  holder: 'kb-p-a',
  checklistDone: 0,
  checklistTotal: 0,
  laneAt: AT,
  stalled: false,
  silentHours: null,
  dropFrom: null,
  ...over,
});
const facts: BoardFacts = {
  workspace: 'kb',
  board: { id: 7, name: 'release', isDefault: false, archived: false },
  at: AT,
  counts: { todo: 2, doing: 2, review: 1, done: 3, dropped: 1 },
  progress: { done: 3, total: 8, percent: 38 },
  wip: { doingOver: [], reviewOver: null },
  stalledCount: 1,
  byAgent: [
    { agent: 'kb-p-a', doing: 1, review: 1, done: 2 },
    { agent: 'kb-p-b', doing: 1, review: 0, done: 1 },
  ],
  doing: [
    rc({ id: 17, title: 'Refund API', checklistDone: 3, checklistTotal: 5 }),
    rc({ id: 18, title: 'Retry queue', holder: 'kb-p-b', stalled: true, silentHours: 30 }),
  ],
  review: [rc({ id: 14, title: 'API design', lane: 'review', laneAt: ago(50) })],
  stalled: [rc({ id: 18, title: 'Retry queue', holder: 'kb-p-b', stalled: true, silentHours: 30 })],
  days: dailyFlow(
    [
      { cardId: 1, at: NOW - 3 * 86_400_000, from: null, to: 'todo' },
      { cardId: 1, at: NOW - 2 * 86_400_000, from: 'review', to: 'done' },
    ],
    NOW,
  ),
};

describe('the reply as a report', () => {
  test('kanbanReportData — no number, name or status; the server title, meta and blocks', () => {
    const built = buildKanbanReport(facts, NOW);
    const r = kanbanReportData({ workspace: built.workspace, board: built.board, at: built.at, title: built.title, data: built.data as never });
    assert.equal(r.id, 0);
    assert.equal(r.name, null);
    assert.equal(r.status, undefined);
    assert.equal(r.workspaceId, 'kb');
    assert.equal(r.blocks.length, built.data.blocks.length);
  });
  test('boardTotal counts every lane; nothing = 0 (an older hub, no board)', () => {
    assert.equal(boardTotal(facts.counts), 9);
    assert.equal(boardTotal(undefined), 0);
    assert.equal(boardTotal({ todo: 0, doing: 0 }), 0);
  });
  test('clock and file name carry the moment, and the file name its board', () => {
    assert.match(clockOf(AT), /^\d\d:\d\d:\d\d$/);
    assert.equal(clockOf('not a date'), '');
    assert.match(kanbanFileName('mcp hub/x', 7, AT), /^kanban-mcp-hub-x-board-7-\d{8}-\d{4}\.html$/);
  });
});

describe('the server blocks, drawn', () => {
  const built = buildKanbanReport(facts, NOW);
  test('valid report data — the schema every stored report passes', () => {
    const parsed = reportDataSchema.safeParse(built.data);
    assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3)));
  });
  test('the six pictures render — numbers, bars, flow, agent chart, 14 days, the waiting tables', () => {
    const html = renderToStaticMarkup(
      createElement(ReportBody, {
        report: kanbanReportData({ workspace: 'kb', board: built.board, at: AT, title: built.title, data: built.data as never }),
      }),
    );
    // hero numbers: all 9 · doing 2 · review 1 · done 3 · stalled 1 · 38%
    for (const v of ['>9<', '>2<', '>1<', '>3<', '38%']) assert.ok(html.includes(v), v);
    // the doing cards' checklist bars, the stalled one marked
    assert.ok(html.includes('K-17 Refund API') && html.includes('3 / 5'));
    assert.ok(html.includes('K-18 Retry queue'));
    // charts are inline svg (bar: agents · line: 14 days), counted in whole cards — no 0.25 · 0.5 ticks
    assert.ok((html.match(/<svg/g) ?? []).length >= 3, 'three charts');
    assert.doesNotMatch(html, />\d+\.\d+</, 'whole-number ticks');
    assert.ok(html.includes('kb-p-a') && html.includes('kb-p-b'));
    assert.ok(html.includes('release'), 'the board is named');
    // the waiting tables: the review card with its wait, the stalled card with its silence
    assert.ok(html.includes('API design') && html.includes('K-14'));
    assert.ok(html.includes('Retry queue'));
    // five numbered sections in the menu
    for (const n of ['01', '02', '03', '04', '05']) assert.ok(html.includes(`>${n}<`), n);
  });
});

describe('where it opens', () => {
  test('the chip shows the card count and opens the report', () => {
    const html = renderToStaticMarkup(createElement(KanbanChipButton, { count: 12, title: 'live report', label: 'Kanban 12', onOpen: () => {} }));
    assert.ok(html.includes('Kanban 12') && html.includes('data-count="12"') && html.includes('title="live report"'));
  });
  const info = (over: Partial<BoardSummary>): BoardSummary => ({
    id: 7,
    workspace: 'kb',
    name: 'release',
    purpose: null,
    owner: 'kb-p-a',
    isDefault: false,
    archived: false,
    archivedAt: null,
    createdAt: AT,
    updatedAt: AT,
    participants: ['kb-p-a'],
    counts: { todo: 1, doing: 0, review: 0, done: 0, dropped: 0 },
    progress: { done: 0, total: 1, percent: 0 },
    stalledCount: 0,
    ...over,
  });
  test('the board list — a card leads to the report of its board, archived ones too, and nothing is made here', () => {
    const hub = {
      at: AT,
      boards: [info({}), info({ id: 1, name: 'default', isDefault: true }), info({ id: 9, name: 'old', archived: true, archivedAt: AT })],
      truncated: false,
      archivedCount: 1,
    };
    const draw = (h: typeof hub, showArchived: boolean) =>
      renderToStaticMarkup(createElement(KanbanReportBoardsView, { hub: h, workspace: 'kb', showArchived, onToggleArchived: () => {}, onOpen: () => {} }));
    const folded = draw(hub, false);
    assert.ok(folded.includes('href="#/reports/kanban/kb/7"') && folded.includes('href="#/reports/kanban/kb/1"'));
    assert.ok(!folded.includes('#/kanban/board/'), 'no card leads to the Kanban tab');
    assert.ok(folded.includes('aria-label="release 보드의 현황 리포트 열기"') && folded.includes('기본 보드'));
    assert.ok(!folded.includes('#/reports/kanban/kb/9') && draw(hub, true).includes('href="#/reports/kanban/kb/9"'), 'archived boards unfold');
    const none = draw({ ...hub, boards: [], archivedCount: 0 }, false);
    for (const html of [folded, none]) assert.ok(!html.includes('새 보드</button>') && !html.includes('type="search"'), 'read only — no new board, no tools');
  });
  test('the Kanban tab links to the report of its own board', () => {
    const board: BoardView = {
      workspace: 'kb',
      board: info({}),
      at: AT,
      counts: { todo: 0, doing: 0, review: 0, done: 0, dropped: 0 },
      progress: { done: 0, total: 0, percent: null },
      wip: { doingOver: [], reviewOver: null },
      stalledCount: 0,
      truncated: false,
      cards: [],
    };
    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(KanbanBoard, { board, filter: NO_FILTER, onFilter: noop, tab: 'todo', onTab: noop, selected: null, onOpen: noop, onNewCard: noop, onEdit: noop, onArchive: noop, onImages: noop }),
    );
    assert.ok(html.includes(`href="${hashForKanbanReport('kb', 7)}"`));
  });
});
