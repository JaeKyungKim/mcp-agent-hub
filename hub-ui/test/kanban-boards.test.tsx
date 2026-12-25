// Kanban boards drawn (kanban plan v4 · step 2d): the board list (one workspace or every one, archived folded), a board card,
// the head of one board and an archived board read only. JSX, so outside the mutation runner — addresses, grouping and
// participant changes are in kanban-view.test.ts (with a bundle).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  LIST_VIEW,
  NO_FILTER,
  NO_NOTES,
  boardName,
  hashForBoard,
  type BoardSummary,
  type BoardView,
  type CardDetail,
  type CardLookup,
  type HubBoardList,
  type ListView,
} from '../src/components/kanban/kanbanView';
import { BoardCard, BoardListView, BoardRow } from '../src/components/kanban/BoardList';
import { BoardHead } from '../src/components/kanban/Boards';
import { CardPanelView } from '../src/components/kanban/CardPanel';
import { KanbanBoard } from '../src/components/kanban/KanbanPage';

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
  const draw = (workspace: string | null, over: Partial<Parameters<typeof BoardListView>[0]> = {}, view: Partial<ListView> = {}) =>
    renderToStaticMarkup(createElement(BoardListView, { hub: HUB, workspace, showArchived: false, onToggleArchived: noop, view: { ...LIST_VIEW, ...view }, onView: noop, ...over }));
  const drawn = (h: string) => [...h.matchAll(/data-board="(\d+)"/g)].map((m) => Number(m[1]));
  test('drawn — waiting boards say so and come first, a new board only for one workspace, archived folded', () => {
    const one = draw('kb', { onNew: noop });
    for (const s of ['보드 목록', '보드 2개', '새 보드</button>', '결정 대기 2', '기본 보드', '보관한 보드 1']) assert.ok(one.includes(s), s);
    assert.deepEqual(drawn(one), [3, 1], 'archived stays folded');
    const all = draw(null, { showArchived: true });
    assert.ok(!all.includes('새 보드</button>'), 'every workspace — pick one to make a board');
    assert.ok(all.includes('워크스페이스 2곳, 보드 3개') && all.includes('data-group="other"'));
    assert.deepEqual(drawn(all), [3, 1, 7, 5]);
  });
  test('chips count the boards by state — amber where something waits for a person', () => {
    const chips = [...draw('kb').matchAll(/<button type="button" data-pick="(\w+)" aria-pressed="(\w+)" class="([^"]*)">([^<]*)<span[^>]*>(\d+)<\/span>/g)].map((m) => [m[4], Number(m[5]), m[2] === 'true', m[3].includes('bg-notice-bg')]);
    assert.deepEqual(chips, [
      ['전체', 2, true, false],
      ['결정 대기', 2, false, true],
      ['멈춤', 0, false, false],
      ['하는 중', 2, false, false],
      ['쉬는 중', 0, false, false],
      ['시작 전', 0, false, false],
      ['다 끝남', 0, false, false],
    ]);
  });
  test('search, chip, fold and lines — what is drawn, how many of how many, and a way out when nothing matches', () => {
    const found = draw(null, {}, { query: 'ops' });
    assert.deepEqual(drawn(found), [7]);
    assert.ok(found.includes('보드 3개 가운데 1개'));
    const folded = draw(null, {}, { folded: ['kb'] });
    assert.deepEqual(drawn(folded), [7]);
    assert.ok(folded.includes('aria-expanded="false"') && folded.includes('결정 대기 카드 3장'), 'a folded workspace still says what waits');
    const none = draw('kb', {}, { pick: 'end' });
    assert.ok(none.includes('맞는 보드가 없습니다') && none.includes('조건 모두 지우기'));
    assert.deepEqual(drawn(draw('kb', {}, { rows: true })), [3, 1]);
  });
  test('a card number — the card it names, in any workspace, with the way to it; nothing says "no board" beside it', () => {
    const look = (over: Partial<Extract<CardLookup, { state: 'found' }>['place']['card']> = {}): CardLookup => ({
      no: 142,
      state: 'found',
      place: {
        workspace: 'other',
        board: b({ id: 7, workspace: 'other', name: 'ops' }),
        card: { id: 142, boardId: 7, title: 'macOS build', lane: 'todo', origin: 'agent', createdBy: 'other-p-a', holder: null, checklistDone: 0, checklistTotal: 0, laneAt: AT, updatedAt: AT, stalled: false, silentHours: null, dropFrom: null, images: [], ...over },
      },
    });
    const h = draw('kb', { look: look() }, { query: 'K-142' });
    assert.ok(h.includes('href="#/kanban/board/other/7/142"'), 'the workspace that is picked does not matter');
    for (const s of ['K-142', 'macOS build', 'other › ops', '등록/대기']) assert.ok(h.includes(s), s);
    assert.ok(!h.includes('맞는 보드가 없습니다') && !h.includes('승인 요청') && !h.includes('폐기 요청'));
    assert.ok(draw('kb', { look: look({ lane: 'review', dropFrom: 'todo' }) }, { query: '142' }).includes('>폐기 요청<'));
    const none = draw('kb', { look: { no: 999, state: 'none' } }, { query: '999' });
    assert.ok(none.includes('K-999 카드는 없습니다') && none.includes('맞는 보드가 없습니다'));
    assert.ok(draw('kb', { look: { no: 9, state: 'asking' } }, { query: '9' }).includes('K-9 찾는 중'));
    assert.ok(draw('kb', { look: { no: 9, state: 'failed' } }, { query: '9' }).includes('허브에 닿지 않았습니다'));
  });
  test('without a view to change (the Reports tab) — the boards only, no tools', () => {
    const h = draw('kb', { onView: undefined });
    assert.ok(!h.includes('type="search"') && !h.includes('data-pick=') && drawn(h).length === 2);
  });
  test('empty — how boards arrive', () => {
    assert.ok(draw('kb', { hub: { ...HUB, boards: [] }, onNew: noop }).includes('create_kanban_board'));
  });
  test('a board as a card and as a line — progress, what waits, owner and participants; both open the board', () => {
    for (const View of [BoardCard, BoardRow]) {
      const h = renderToStaticMarkup(createElement(View, { board: b({ id: 4, purpose: 'ship it', stalledCount: 1 }) }));
      assert.ok(h.includes(`href="${hashForBoard('kb', 4)}"`));
      for (const s of ['>50<', '8장 중 4장 승인 완료', '결정 대기 1', '멈춤 1', '실행 중 2', '주인 p-a', '참여자 2', 'ship it', '승인 완료 4 · 결정 대기 1 · 실행 중 2 · 등록/대기 1']) assert.ok(h.includes(s), s);
      assert.deepEqual([...h.matchAll(/data-lane="(\w+)"[^>]*style="flex:(\d+) 1 0"/g)].map((m) => [m[1], Number(m[2])]), [['done', 4], ['review', 1], ['doing', 2], ['todo', 1]], 'finished first, each as long as its cards');
    }
  });
  test('the default board reads as "기본 보드" · a board a person made is owned by "사람"', () => {
    assert.equal(boardName({ name: 'default', isDefault: true }), '기본 보드');
    assert.equal(boardName({ name: 'default', isDefault: false }), 'default');
    assert.ok(renderToStaticMarkup(createElement(BoardCard, { board: b({ owner: 'user' }) })).includes('주인 사람'));
  });
});

describe('one board', () => {
  const NUMBERS = { counts: b({}).counts, progress: b({}).progress };
  test('the head — owner, participants (+ more), purpose, edit and archive', () => {
    const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'];
    const h = renderToStaticMarkup(createElement(BoardHead, { ...NUMBERS, board: b({ participants: many, purpose: 'ship the next release' }), onEdit: noop, onArchive: noop }));
    for (const s of ['href="#/kanban"', '보드 목록', 'release', 'title="kb-p-a"', 'a1, a2, a3, a4, a5, a6 +2', 'ship the next release', '50%', '8장 중 4장 승인 완료', '>고치기<', '>보관<']) assert.ok(h.includes(s), s);
  });
  test('an archived board — no edit, "unarchive" instead of "archive", and it says it is read only', () => {
    const h = renderToStaticMarkup(createElement(BoardHead, { ...NUMBERS, board: b({ archived: true, archivedAt: AT }), onEdit: noop, onArchive: noop }));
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
    const props = { board: view, filter: NO_FILTER, onFilter: noop, tab: 'todo' as const, onTab: noop, selected: null, onOpen: noop, onEdit: noop, onArchive: noop, onImages: noop };
    assert.ok(!renderToStaticMarkup(createElement(KanbanBoard, props)).includes('사람 지시 카드</button>'));
    assert.ok(renderToStaticMarkup(createElement(KanbanBoard, { ...props, onNewCard: noop })).includes('사람 지시 카드</button>'));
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
        dropFrom: null,
        workspace: 'kb',
        why: 'w',
        body: null,
        checklist: [],
        summary: 'done',
        evidence: [],
        links: [],
        images: [{ id: 'img_a', caption: 'before', by: 'user', at: AT, width: 800, height: 600, mime: 'image/png', path: '/x' }],
        createdAt: AT,
        touchedAt: AT,
      },
    };
    const panel = (readOnly: boolean) =>
      renderToStaticMarkup(createElement(CardPanelView, { detail, error: null, notes: NO_NOTES, onNote: noop, form: null, onForm: noop, busy: false, msg: null, onAct: noop, onClose: noop, waiting: 0, onNext: noop, readOnly, onImages: noop, imageEdit: readOnly ? undefined : { busy: null, removing: null, onPick: noop, onRemoving: noop, onRemove: noop } }));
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
