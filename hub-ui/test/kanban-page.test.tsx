// Kanban tab drawn (../src/components/kanban/KanbanPage.tsx · the Flow waiting list · the menu badge).
// JSX, so outside the mutation runner — the button rules themselves are in kanban-view.test.ts (with a bundle).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Children, createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { KanbanBoard, CardPanelView } from '../src/components/kanban/KanbanPage';
import UserWaitingPanel from '../src/components/main/UserWaitingPanel';
import { ReviewBadge } from '../src/nav/NavRail';
import { NO_FILTER, NO_NOTES, type BoardView, type CardDetail, type CardSummary, type NoteBox, type Notes } from '../src/components/kanban/kanbanView';

const AT = '2026-12-21T09:30:00.000Z';
const ago = (hours: number) => new Date(Date.parse(AT) - hours * 3600_000).toISOString();
const card = (over: Partial<CardSummary>): CardSummary => ({
  id: 1,
  boardId: 1,
  title: 'card',
  lane: 'todo',
  origin: 'agent',
  createdBy: 'kb-p-a',
  holder: null,
  checklistDone: 0,
  checklistTotal: 0,
  laneAt: AT,
  updatedAt: AT,
  stalled: false,
  silentHours: null,
  ...over,
});
const board: BoardView = {
  workspace: 'kb',
  board: null,
  at: AT,
  counts: { todo: 1, doing: 4, review: 1, done: 0, dropped: 0 },
  progress: { done: 0, total: 6, percent: 0 },
  wip: { doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: null },
  stalledCount: 1,
  truncated: false,
  cards: [
    card({ id: 21, title: 'Owner wish', origin: 'user', createdBy: 'user', checklistTotal: 3 }),
    card({ id: 17, title: 'Refund API', lane: 'doing', holder: 'kb-p-a', checklistDone: 3, checklistTotal: 5 }),
    card({ id: 22, title: 'Deploy log', lane: 'doing', holder: 'kb-p-a', stalled: true, silentHours: 26.5 }),
    card({ id: 23, title: 'Retry', lane: 'doing', holder: 'kb-p-a' }),
    card({ id: 26, title: 'Masking', lane: 'doing', holder: 'kb-p-a' }),
    card({ id: 14, title: 'API design', lane: 'review', holder: 'kb-p-a', laneAt: ago(48) }),
  ],
};
const noop = () => undefined;
const drawBoard = (b = board) => renderToStaticMarkup(createElement(KanbanBoard, { board: b, filter: NO_FILTER, onFilter: noop, selected: 14, onOpen: noop, onNewCard: noop }));
const detail = (over: Partial<CardDetail['card']>, events: CardDetail['events'] = []): CardDetail => ({
  ok: true,
  card: {
    ...card({ id: 14, title: 'API design', lane: 'review', holder: 'kb-p-a' }),
    workspace: 'kb',
    why: 'needed before v2',
    body: null,
    checklist: [{ text: 'spec', done: true }],
    summary: 'six endpoints',
    evidence: ['tests 48/48'],
    links: ['report #12'],
    createdAt: AT,
    touchedAt: AT,
    checklistDone: 1,
    checklistTotal: 1,
    ...over,
  },
  events,
  board: null,
  eventsTruncated: false,
});
const drawPanel = (d: CardDetail, notes: Partial<Notes> = {}) =>
  renderToStaticMarkup(createElement(CardPanelView, { detail: d, error: null, notes: { ...NO_NOTES, ...notes }, onNote: noop, busy: false, msg: null, onAct: noop, onClose: noop }));
/** What typing in each textarea of the panel writes — the element tree itself (the panel body has no hooks) */
const typeInEach = (d: CardDetail): Record<string, NoteBox> => {
  const wrote: Record<string, NoteBox> = {};
  let last: NoteBox | null = null;
  const walk = (n: ReactNode): void =>
    Children.forEach(n, (x) => {
      if (!isValidElement<{ id?: string; children?: ReactNode; onChange?: (e: unknown) => void }>(x)) return;
      if (x.type === 'textarea') {
        last = null;
        x.props.onChange?.({ target: { value: 'typed' } });
        if (last) wrote[x.props.id ?? ''] = last;
      }
      walk(x.props.children);
    });
  walk(CardPanelView({ detail: d, error: null, notes: NO_NOTES, onNote: (box) => { last = box; }, busy: false, msg: null, onAct: noop, onClose: noop }));
  return wrote;
};
const disabled = (html: string, label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`).test(html);

describe('the board', () => {
  test('five lanes with counts · review lane counts in amber · filters carry the numbers', () => {
    const h = drawBoard();
    for (const s of ['등록/대기 1', '실행 중 4', '결정 대기 1', '승인 완료 0', '드랍/폐기 0']) assert.ok(h.includes(`aria-label="${s}"`), s);
    for (const s of ['전체 6', '내 결정 대기 1', '멈춤 1']) assert.ok(h.includes(s), s);
  });
  test('card tiles — number, instruction tag, waiting age, stall mark, checklist', () => {
    const h = drawBoard();
    for (const s of ['K-21', '사람 지시', '결정 대기 2일째', '멈춤', '26.5시간 소식 없음', '3/5', '참여자가 집습니다']) assert.ok(h.includes(s), `없다: ${s}`);
    assert.ok(h.includes('aria-pressed="true"'), 'the open card is marked');
  });
  test('the WIP line and the progress line', () => {
    const h = drawBoard();
    assert.ok(h.includes('WIP — kb-p-a 실행 중 4장(기준 3)'));
    assert.ok(h.includes('진행률 0% · 승인 완료 0 ÷ 6'));
  });
  test('an empty board says how cards arrive, not five empty lanes', () => {
    const h = drawBoard({ ...board, counts: { todo: 0, doing: 0, review: 0, done: 0, dropped: 0 }, cards: [], wip: { doingOver: [], reviewOver: null }, stalledCount: 0 });
    assert.ok(h.includes('create_kanban_card'));
    assert.ok(!h.includes('aria-label="칸반 칸"'));
  });
});

describe('the review panel', () => {
  test('in review — approve is ready, reject and drop wait for a note', () => {
    const h = drawPanel(detail({}));
    assert.ok(!disabled(h, '승인'), 'approve needs no note');
    assert.ok(disabled(h, '반려') && disabled(h, '폐기'), 'reject and drop wait for a note');
    const withNote = drawPanel(detail({}), { decide: 'use 422' });
    assert.ok(!disabled(withNote, '반려') && !disabled(withNote, '폐기'));
    for (const s of ['needed before v2', 'six endpoints', 'tests 48/48', 'report #12', '체크리스트 1/1', '배포 · 삭제의 승인이 아닙니다']) assert.ok(h.includes(s), `없다: ${s}`);
  });
  test('done — only reopen (to review) and drop; dropped — reopen to todo, no drop', () => {
    const done = drawPanel(detail({ lane: 'done' }), { reopen: 'again' });
    assert.ok(done.includes('다시 열기 — 결정 대기') && !done.includes('>승인<'));
    const dropped = drawPanel(detail({ lane: 'dropped' }), { reopen: 'again' });
    assert.ok(dropped.includes('다시 열기 — 등록/대기') && !dropped.includes('>폐기<'));
  });
  test('done — the reopen reason and the drop reason are two boxes: one neither fills nor unlocks the other', () => {
    const boxes = typeInEach(detail({ lane: 'done' }));
    assert.deepEqual(boxes, { 'kanban-reopen': 'reopen', 'kanban-drop': 'drop' });
    const text = (h: string, id: string) => new RegExp(`<textarea id="${id}"[^>]*>([^<]*)</textarea>`).exec(h)?.[1];
    const re = drawPanel(detail({ lane: 'done' }), { reopen: 'again' });
    assert.equal(text(re, 'kanban-reopen'), 'again');
    assert.equal(text(re, 'kanban-drop'), '');
    assert.ok(!disabled(re, '다시 열기 — 결정 대기') && disabled(re, '폐기'), 'a reopen reason must not unlock drop');
    const drop = drawPanel(detail({ lane: 'done' }), { drop: 'not needed' });
    assert.equal(text(drop, 'kanban-reopen'), '');
    assert.ok(disabled(drop, '다시 열기 — 결정 대기') && !disabled(drop, '폐기'), 'a drop reason must not unlock reopen');
  });
  test('a stalled doing card — the unstall button with the silent hours', () => {
    const h = drawPanel(detail({ lane: 'doing', stalled: true, silentHours: 26.5 }));
    assert.ok(h.includes('26.5시간 소식 없음') && h.includes('풀기 — 등록/대기로'));
  });
  test('history lines — action names and the person', () => {
    const h = drawPanel(detail({}, [
      { at: AT, actor: 'kb-p-a', via: 'mcp', action: 'submit', fromLane: 'doing', toLane: 'review', note: null },
      { at: AT, actor: 'user', via: 'dashboard', action: 'reject', fromLane: 'review', toLane: 'doing', note: 'use 422' },
    ]));
    for (const s of ['제출 · kb-p-a', '반려 · 사람(대시보드)', 'use 422']) assert.ok(h.includes(s), `없다: ${s}`);
  });
});

describe('around the tab', () => {
  test('Flow "waiting for you" — kanban cards join the reports, oldest first, opening the Kanban tab', () => {
    const h = renderToStaticMarkup(
      createElement(UserWaitingPanel, {
        nowMs: Date.parse(AT),
        waiting: {
          reports: [{ workspace: 'kb', name: 'r', title: 'a report', reportId: 7, setAt: ago(5), setBy: 'x', reason: null }],
          cards: [{ workspace: 'other', cardId: 14, title: 'API design', holder: 'other-p-a', laneAt: ago(48) }],
        },
      }),
    );
    assert.ok(h.includes('href="#/kanban/14"') && h.includes('K-14 API design') && h.includes('>칸반<'));
    assert.ok(h.indexOf('#/kanban/14') < h.indexOf('#/reports/7'), 'the older one first');
    assert.ok(h.includes('워크스페이스 2곳'));
  });
  test('the Kanban menu badge — cards in review, none when zero (the rail reads the count from the store)', () => {
    assert.match(renderToStaticMarkup(createElement(ReviewBadge, { count: 3 })), /결정 대기 <\/span>3<\/span>/);
    assert.equal(renderToStaticMarkup(createElement(ReviewBadge, { count: 0 })), '');
  });
});
