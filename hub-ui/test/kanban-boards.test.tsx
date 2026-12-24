// Kanban boards drawn (kanban plan v4 · step 2d): the board list (one workspace or every one, archived folded), a board card,
// the head of one board and an archived board read only. JSX, so outside the mutation runner — addresses, grouping and
// participant changes are in kanban-view.test.ts (with a bundle).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  NO_NOTES,
  boardName,
  hashForBoard,
  laneShares,
  NO_FILTER,
  type BoardSummary,
  type BoardView,
  type CardDetail,
  type HubBoardList,
} from '../src/components/kanban/kanbanView';
import { BoardCard, BoardHead, BoardListView } from '../src/components/kanban/Boards';
import { CardPanelView, KanbanBoard } from '../src/components/kanban/KanbanPage';

const AT = '2026-12-22T09:30:00.000Z';
const noop = () => {};
const b = (over: Partial<BoardSummary>): BoardSummary => ({
  id: 1,
  workspace: 'kb',
  name: 'release',
  purpose: null,
  owner: 'kb-p-a',
  isDefault: false,
  archived: false,
  archivedAt: null,
  createdAt: AT,
  updatedAt: AT,
  participants: ['kb-p-a', 'kb-p-b'],
  counts: { todo: 1, doing: 2, review: 1, done: 4, dropped: 0 },
  progress: { done: 4, total: 8, percent: 50 },
  stalledCount: 0,
  ...over,
});
const HUB: HubBoardList = {
  at: AT,
  truncated: false,
  archivedCount: 1,
  boards: [
    b({ id: 3, workspace: 'kb', name: 'tests', owner: 'kb-p-c', participants: ['kb-p-c'], counts: { todo: 0, doing: 0, review: 2, done: 0, dropped: 0 } }),
    b({ id: 1, workspace: 'kb', name: 'default', isDefault: true, owner: 'user', participants: ['kb-p-a'] }),
    b({ id: 7, workspace: 'other', name: 'ops', owner: 'user', participants: [] }),
    b({ id: 5, workspace: 'kb', name: 'old', archived: true, archivedAt: AT }),
  ],
};

describe('the board list', () => {
  test('drawn — waiting boards say so, a new board only for one workspace, archived folded', () => {
    const one = renderToStaticMarkup(createElement(BoardListView, { hub: HUB, workspace: 'kb', showArchived: false, onToggleArchived: noop, onNew: noop }));
    for (const s of ['보드 목록', '+ 새 보드', '결정 대기 2', '기본 보드', '보관한 보드 1 ▸']) assert.ok(one.includes(s), s);
    assert.ok(!one.includes('data-board="5"'), 'archived stays folded');
    assert.ok(one.indexOf('data-board="3"') < one.indexOf('data-board="1"'));
    const all = renderToStaticMarkup(createElement(BoardListView, { hub: HUB, workspace: null, showArchived: true, onToggleArchived: noop }));
    assert.ok(!all.includes('+ 새 보드'), 'every workspace — pick one to make a board');
    assert.ok(all.includes('>other</h3>') && all.includes('data-board="5"'));
  });
  test('empty — how boards arrive', () => {
    const none = renderToStaticMarkup(createElement(BoardListView, { hub: { ...HUB, boards: [] }, workspace: 'kb', showArchived: false, onToggleArchived: noop, onNew: noop }));
    assert.ok(none.includes('create_kanban_board'));
  });
  test('a board card — lane bar shares, cards, progress, owner and participants; it opens the board', () => {
    const h = renderToStaticMarkup(createElement(BoardCard, { board: b({ id: 4 }) }));
    assert.ok(h.includes(`href="${hashForBoard('kb', 4)}"`));
    for (const s of ['카드 8', '진행률 50%', '주인 kb-p-a', '참여자 2', '등록/대기 1 · 실행 중 2 · 결정 대기 1 · 승인 완료 4 · 드랍/폐기 0']) assert.ok(h.includes(s), s);
    assert.deepEqual(laneShares({ todo: 0, doing: 0, review: 0, done: 0, dropped: 0 }).map((s) => s.pct), [0, 0, 0, 0, 0]);
    assert.equal(laneShares({ todo: 1, doing: 1, review: 0, done: 2, dropped: 0 })[3].pct, 50);
  });
  test('the default board reads as "기본 보드" · a board a person made is owned by "사람"', () => {
    assert.equal(boardName({ name: 'default', isDefault: true }), '기본 보드');
    assert.equal(boardName({ name: 'default', isDefault: false }), 'default');
    assert.ok(renderToStaticMarkup(createElement(BoardCard, { board: b({ owner: 'user' }) })).includes('주인 사람'));
  });
});

describe('one board', () => {
  test('the head — owner, participants (+ more), purpose, edit and archive', () => {
    const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
    const h = renderToStaticMarkup(createElement(BoardHead, { board: b({ participants: many, purpose: 'ship the next release' }), onEdit: noop, onArchive: noop }));
    for (const s of ['← 보드 목록', 'release', 'kb-p-a', 'a1, a2, a3, a4, a5, a6 +2', 'ship the next release', '>고치기<', '>보관<']) assert.ok(h.includes(s), s);
  });
  test('an archived board — no edit, "unarchive" instead of "archive", and it says it is read only', () => {
    const h = renderToStaticMarkup(createElement(BoardHead, { board: b({ archived: true, archivedAt: AT }), onEdit: noop, onArchive: noop }));
    assert.ok(!h.includes('>고치기<') && h.includes('>꺼내기<') && h.includes('읽기만'));
  });
  test('an archived board has no new card button and its cards no decision buttons', () => {
    const view: BoardView = {
      workspace: 'kb',
      board: b({ archived: true }),
      at: AT,
      counts: { todo: 0, doing: 0, review: 0, done: 0, dropped: 0 },
      progress: { done: 0, total: 0, percent: null },
      wip: { doingOver: [], reviewOver: null },
      stalledCount: 0,
      truncated: false,
      cards: [],
    };
    const props = { board: view, filter: NO_FILTER, onFilter: noop, selected: null, onOpen: noop };
    assert.ok(!renderToStaticMarkup(createElement(KanbanBoard, props)).includes('>+ 사람 지시 카드</button>'));
    assert.ok(renderToStaticMarkup(createElement(KanbanBoard, { ...props, onNewCard: noop })).includes('>+ 사람 지시 카드</button>'));
    const detail: CardDetail = {
      ok: true,
      board: b({ archived: true }),
      events: [],
      eventsTruncated: false,
      card: {
        id: 9,
        boardId: 1,
        title: 'in review',
        lane: 'review',
        origin: 'agent',
        createdBy: 'kb-p-a',
        holder: 'kb-p-a',
        checklistDone: 0,
        checklistTotal: 0,
        laneAt: AT,
        updatedAt: AT,
        stalled: false,
        silentHours: null,
        workspace: 'kb',
        why: 'w',
        body: null,
        checklist: [],
        summary: 'done',
        evidence: [],
        links: [],
        createdAt: AT,
        touchedAt: AT,
      },
    };
    const panel = (readOnly: boolean) =>
      renderToStaticMarkup(createElement(CardPanelView, { detail, error: null, notes: NO_NOTES, onNote: noop, busy: false, msg: null, onAct: noop, onClose: noop, readOnly }));
    assert.ok(panel(false).includes('>승인<'));
    const ro = panel(true);
    assert.ok(!ro.includes('>승인<') && !ro.includes('>반려<') && ro.includes('보관한 보드의 카드'));
  });
});

describe('the server answer has the shape the tab reads', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const keysOf = (src: string, start: string) => {
    const at = src.indexOf(start);
    assert.ok(at >= 0, start);
    const rest = src.slice(at + start.length);
    return [...rest.slice(0, rest.search(/^}/m)).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]).sort();
  };
  const store = read('../../src/kanban/store.ts');
  const ui = read('../src/components/kanban/kanbanView.ts');
  for (const start of ['export interface BoardSummary extends BoardInfo {', 'export interface HubBoardList {']) {
    test(`${start} — same keys`, () => assert.deepEqual(keysOf(ui, start), keysOf(store, start)));
  }
});
