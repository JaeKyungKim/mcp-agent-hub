// Kanban tab drawn (../src/components/kanban/KanbanPage.tsx · the Flow waiting list · the menu badge).
// JSX, so outside the mutation runner — the button rules themselves are in kanban-view.test.ts (with a bundle).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Children, createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { KanbanBoard, PickBar, type Picking } from '../src/components/kanban/KanbanPage';
import { MoveDialogView } from '../src/components/kanban/MoveDialog';
import { CardPanelView } from '../src/components/kanban/CardPanel';
import { Lightbox } from '../src/components/kanban/CardImages';
import UserWaitingPanel from '../src/components/main/UserWaitingPanel';
import { ReviewBadge } from '../src/nav/NavRail';
import {
  NO_FILTER,
  NO_NOTES,
  type BoardInfo,
  type BoardView,
  type CardDetail,
  type CardImage,
  type CardSummary,
  type Filter,
  type LaneTab,
  type NoteAction,
  type Notes,
} from '../src/components/kanban/kanbanView';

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
  dropFrom: null,
  images: [],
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
const drawBoard = (b = board, tab: LaneTab = 'review', filter: Filter = NO_FILTER) =>
  renderToStaticMarkup(
    createElement(KanbanBoard, { board: b, filter, onFilter: noop, tab, onTab: noop, selected: 14, onOpen: noop, onNewCard: noop, onEdit: noop, onArchive: noop, onImages: noop }),
  );
/** The numbers of the cards drawn */
const drawn = (html: string) => [...html.matchAll(/data-card="(\d+)"/g)].map((m) => Number(m[1]));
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
    images: [],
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
const PANEL = { error: null, notes: NO_NOTES, onNote: noop, form: null, onForm: noop, busy: false, msg: null, onAct: noop, onClose: noop, waiting: 0, onNext: noop, onImages: noop };
type PanelProps = Parameters<typeof CardPanelView>[0];
const drawPanel = (d: CardDetail, over: Partial<PanelProps> = {}) => renderToStaticMarkup(createElement(CardPanelView, { ...PANEL, detail: d, ...over }));
/** The labels of the panel's buttons, in order */
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]).filter(Boolean);
/** Which move's text the open box writes — the element tree itself, down to the box (the components above it have no hooks) */
const typedInto = (d: CardDetail, form: NoteAction): NoteAction | null => {
  let wrote: NoteAction | null = null;
  const walk = (n: ReactNode): void =>
    Children.forEach(n, (x) => {
      if (!isValidElement<{ children?: ReactNode; onText?: (s: string) => void }>(x)) return;
      if (x.props.onText) x.props.onText('typed');
      else if (typeof x.type === 'function') walk((x.type as (p: unknown) => ReactNode)(x.props));
      else walk(x.props.children);
    });
  walk(CardPanelView({ ...PANEL, detail: d, form, onNote: (action) => { wrote = action; } }));
  return wrote;
};

describe('the board', () => {
  test('one tab per lane and one for stalled cards, with counts — amber only where something waits for a person', () => {
    const h = drawBoard();
    const tabs = [...h.matchAll(/<button type="button" data-tab="(\w+)" aria-pressed="(\w+)" class="([^"]*)">([^<]*)<span[^>]*>(\d+)<\/span>/g)].map((m) => [m[4], Number(m[5]), m[2] === 'true', m[3].includes('bg-notice-bg')]);
    assert.deepEqual(tabs, [
      ['등록/대기', 1, false, false],
      ['실행 중', 4, false, false],
      ['결정 대기', 1, true, true],
      ['승인 완료', 0, false, false],
      ['드랍/폐기', 0, false, false],
      ['멈춤', 1, false, true],
    ]);
  });
  test('only the cards of the picked tab are drawn', () => {
    assert.deepEqual(drawn(drawBoard()), [14]);
    assert.deepEqual(drawn(drawBoard(board, 'doing')), [17, 22, 23, 26]);
    assert.deepEqual(drawn(drawBoard(board, 'stalled')), [22]);
    assert.ok(drawBoard(board, 'done').includes('카드 없음'));
  });
  test('a search shows the matches of every lane at once, with a way out of it', () => {
    const h = drawBoard(board, 'done', { ...NO_FILTER, query: 'kb-p-a' });
    assert.deepEqual(drawn(h), [17, 22, 23, 26, 14]);
    assert.ok(h.includes('찾은 카드 5장') && h.includes('찾기 지우기') && !h.includes('data-tab='));
    assert.ok(drawBoard(board, 'done', { ...NO_FILTER, query: 'nothing' }).includes('맞는 카드가 없습니다'));
  });
  test('a number that is on another board — the card there, instead of "no card matches"', () => {
    const at = { ...board, board: { id: 1, workspace: 'kb', name: 'release', purpose: null, owner: 'kb-p-a', isDefault: false, archived: false, archivedAt: null, createdAt: AT, updatedAt: AT, participants: [] } };
    const place = { workspace: 'other', card: card({ id: 142, title: 'macOS build' }), board: { ...at.board, id: 7, workspace: 'other', name: 'ops' } };
    const h = renderToStaticMarkup(
      createElement(KanbanBoard, { board: at, filter: { ...NO_FILTER, query: 'K-142' }, onFilter: noop, tab: 'todo', onTab: noop, selected: null, onOpen: noop, onEdit: noop, onArchive: noop, onImages: noop, look: { no: 142, state: 'found', place } }),
    );
    for (const s of ['이 보드에는 없는 번호입니다', 'href="#/kanban/board/other/7/142"', 'other › ops']) assert.ok(h.includes(s), s);
    assert.ok(!h.includes('맞는 카드가 없습니다'));
  });
  test('who — tags of titles and agents to pick from; the tabs count what is left', () => {
    const b = { ...board, cards: [...board.cards, card({ id: 30, title: '[web · 사용자] Refund screen' })], counts: { ...board.counts, todo: 2 } };
    const h = drawBoard(b, 'todo', { ...NO_FILTER, who: 'tag:web' });
    for (const s of ['<option value="tag:web" selected="">web</option>', '<option value="agent:kb-p-a">p-a</option>']) assert.ok(h.includes(s), s);
    assert.deepEqual(drawn(h), [30]);
    assert.match(h, /data-tab="doing"[^>]*>실행 중<span[^>]*>0</);
  });
  test('who — a pick that left the board stays in the menu, so the filter is seen and can be taken off', () => {
    const h = drawBoard(board, 'doing', { ...NO_FILTER, who: 'agent:kb-gone' });
    assert.ok(h.includes('<option value="agent:kb-gone" selected="">gone</option>') && h.includes('맞는 카드가 없습니다'));
    assert.equal(drawBoard(board, 'doing', { ...NO_FILTER, who: 'agent:kb-p-a' }).match(/value="agent:kb-p-a"/g)?.length, 1);
  });
  test('card tiles — number, tags out of the title, instruction tag, waiting age, stall mark, holder, checklist', () => {
    const todo = drawBoard({ ...board, cards: [card({ id: 21, title: '[web · 사용자] Owner wish', origin: 'user', createdBy: 'user', checklistDone: 1, checklistTotal: 3 })] }, 'todo');
    for (const s of ['K-21', '>Owner wish<', '사람 지시', '>web<', '1/3', '참여자가 집습니다']) assert.ok(todo.includes(s), `없다: ${s}`);
    assert.match(todo, /bg-notice-bg[^>]*>사용자</, 'a tag that names a person is in the colour of a person’s work');
    const doing = drawBoard(board, 'doing');
    for (const s of ['멈춤 · 26.5시간 소식 없음', '3/5', '맡은 쪽 p-a']) assert.ok(doing.includes(s), `없다: ${s}`);
    const review = drawBoard();
    assert.ok(review.includes('결정 대기 2일째') && review.includes('>승인 요청<'));
    assert.match(review, /data-card="14" aria-pressed="true"/, 'the open card is marked');
  });
  test('a tile in review says what it asks for before it is opened — approve or drop; no other lane asks', () => {
    const h = drawBoard({ ...board, cards: [card({ id: 5, title: 'Old idea', lane: 'review', holder: 'kb-p-b', dropFrom: 'todo' })] });
    assert.ok(h.includes('>폐기 요청<') && h.includes('요청한 쪽 p-b') && !h.includes('맡은 쪽'));
    assert.ok(!h.includes('승인 요청'), 'never both');
    assert.ok(h.includes('aria-label="폐기 요청 · K-5 열기'), 'a screen reader hears it too');
    const review = drawBoard();
    assert.ok(review.includes('>승인 요청<') && !review.includes('폐기 요청'), 'an ordinary card in review');
    for (const lane of ['todo', 'doing'] as const) assert.ok(!drawBoard(board, lane).includes('요청<'), lane);
  });
  test('the WIP line', () => {
    assert.ok(drawBoard().includes('WIP — kb-p-a 실행 중 4장(기준 3)'));
  });
  test('an empty board says how cards arrive, not empty tabs', () => {
    const h = drawBoard({ ...board, counts: { todo: 0, doing: 0, review: 0, done: 0, dropped: 0 }, cards: [], wip: { doingOver: [], reviewOver: null }, stalledCount: 0 });
    assert.ok(h.includes('create_kanban_card'));
    assert.ok(!h.includes('data-tab='));
  });
});

describe('the card panel', () => {
  test('in review — approve · reject · drop, what approving means, and the whole card', () => {
    const h = drawPanel(detail({}));
    assert.deepEqual(buttons(h), ['승인', '반려', '폐기']);
    for (const s of ['needed before v2', 'six endpoints', 'tests 48/48', 'report #12', '체크리스트 1/1', '배포 · 삭제의 승인이 아닙니다']) assert.ok(h.includes(s), `없다: ${s}`);
    assert.ok(!h.includes('<textarea'), 'no box until a move that needs one is chosen');
  });
  test('a drop proposal — its reason first, drop with one click or keep; no approve', () => {
    const asked = [{ at: AT, actor: 'kb-p-a', via: 'mcp', action: 'propose_drop', fromLane: 'doing', toLane: 'review', note: 'out of scope' }];
    const d = detail({ dropFrom: 'doing', summary: 'out of scope' }, asked);
    const h = drawPanel(d);
    assert.deepEqual(buttons(h), ['폐기', '계속하기']);
    assert.ok(h.includes('폐기할까요?') && h.includes('>폐기 요청<') && !h.includes('산출물'));
    assert.ok(h.indexOf('>폐기 까닭<') < h.indexOf('>요청한 쪽<') && h.indexOf('>폐기 까닭<') > 0, 'the reason comes first');
    const keep = drawPanel(d, { form: 'reject' });
    assert.deepEqual(buttons(keep), ['계속하게 하기', '취소']);
    assert.ok(keep.includes('계속하는 까닭') && keep.includes('원래 있던 칸(실행 중)'));
    assert.equal(typedInto(d, 'reject'), 'reject');
    const after = drawPanel(detail({ lane: 'dropped', summary: 'out of scope' }, [...asked, { at: AT, actor: 'user', via: 'dashboard', action: 'drop', fromLane: 'review', toLane: 'dropped', note: null }]));
    assert.ok(after.includes('>폐기 까닭<') && !after.includes('산출물'), 'once dropped, the reason still reads as a reason');
    const kept = drawPanel(detail({ lane: 'doing', summary: 'out of scope' }, [...asked, { at: AT, actor: 'user', via: 'dashboard', action: 'reject', fromLane: 'review', toLane: 'doing', note: 'v2 needs it' }]));
    assert.ok(!kept.includes('>폐기 까닭<') && !kept.includes('산출물') && kept.includes('계속하기 · 사람(대시보드)'), 'a kept card has the old reason in its history only');
  });
  test('done — reopen (to review) and drop; dropped — reopen to todo only', () => {
    assert.deepEqual(buttons(drawPanel(detail({ lane: 'done' }))), ['다시 열기 — 결정 대기', '폐기']);
    assert.deepEqual(buttons(drawPanel(detail({ lane: 'dropped' }))), ['다시 열기 — 등록/대기']);
  });
  test('todo and doing — a person can only drop it; stalled — unstall too, with the silent hours', () => {
    assert.deepEqual(buttons(drawPanel(detail({ lane: 'todo' }))), ['폐기']);
    assert.deepEqual(buttons(drawPanel(detail({ lane: 'doing' }))), ['폐기']);
    const h = drawPanel(detail({ lane: 'doing', stalled: true, silentHours: 26.5 }));
    assert.deepEqual(buttons(h), ['풀기 — 등록/대기로', '폐기']);
    assert.ok(h.includes('26.5시간 소식 없음'));
  });
  test('one box at a time — it shows and writes the text of its own move only', () => {
    const notes: Notes = { reject: 'use 422', drop: 'not needed', reopen: 'look again' };
    for (const [form, lane, send] of [['reject', 'review', '반려하기'], ['drop', 'review', '폐기하기'], ['reopen', 'done', '다시 열기'], ['drop', 'done', '폐기하기']] as const) {
      const h = drawPanel(detail({ lane }), { form, notes });
      assert.deepEqual([...h.matchAll(/<textarea[^>]*>([^<]*)<\/textarea>/g)].map((m) => m[1]), [notes[form]], `${form} · ${lane}`);
      assert.deepEqual(buttons(h), [send, '취소']);
      assert.equal(typedInto(detail({ lane }), form), form);
    }
  });
  test('after a move — what happened and the next waiting card; no next while this one waits, or after a refusal', () => {
    const msg = { ok: true, text: 'K-14 승인 — 지금 승인 완료' };
    assert.ok(buttons(drawPanel(detail({ lane: 'done' }), { msg, waiting: 2 })).includes('다음 카드(2)'));
    assert.ok(!drawPanel(detail({ lane: 'done' }), { msg, waiting: 0 }).includes('다음 카드'));
    assert.ok(!drawPanel(detail({}), { msg, waiting: 2 }).includes('다음 카드'));
    const refused = drawPanel(detail({ lane: 'done' }), { msg: { ok: false, text: 'the server said no' }, waiting: 2 });
    assert.ok(refused.includes('the server said no') && !refused.includes('다음 카드'));
  });
  test('while a move is being sent no button starts another', () => {
    for (const d of [detail({}), detail({ dropFrom: 'todo' }), detail({ lane: 'done' }), detail({ lane: 'doing', stalled: true, silentHours: 26.5 })]) {
      const decision = drawPanel(d, { busy: true }).split('</ol>')[1];
      assert.equal(decision.match(/<button/g)?.length, decision.match(/<button[^>]* disabled=""/g)?.length);
    }
  });
  test('history lines — action names and the person', () => {
    const h = drawPanel(detail({}, [
      { at: AT, actor: 'kb-p-a', via: 'mcp', action: 'submit', fromLane: 'doing', toLane: 'review', note: null },
      { at: AT, actor: 'user', via: 'dashboard', action: 'reject', fromLane: 'review', toLane: 'doing', note: 'use 422' },
    ]));
    for (const s of ['제출 · kb-p-a', '반려 · 사람(대시보드)', 'use 422']) assert.ok(h.includes(s), `없다: ${s}`);
  });
});

describe('taking cards to another board', () => {
  const info = (over: Partial<BoardInfo> = {}): BoardInfo => ({ id: 1, workspace: 'kb', name: 'goal 1', purpose: null, owner: 'kb-p-a', isDefault: false, archived: false, archivedAt: null, createdAt: AT, updatedAt: AT, participants: ['kb-p-a'], ...over });
  const summary = (over: Partial<BoardInfo>) => ({ ...info(over), counts: { todo: 4, doing: 2, review: 0, done: 0, dropped: 0 }, progress: { done: 0, total: 6, percent: 0 }, stalledCount: 0 });

  test('the panel names the board and has the button beside it, apart from the decision; without it the card stays', () => {
    const d = { ...detail({}), board: info() };
    const h = drawPanel(d, { onScreen: 1, onMove: noop });
    assert.deepEqual(buttons(h), ['다른 보드로', '승인', '반려', '폐기']);
    assert.ok(h.includes('goal 1') && !h.includes('지금 다른 보드에'));
    assert.deepEqual(buttons(drawPanel(d, { onScreen: 1 })), ['승인', '반려', '폐기']);
  });
  test('a card that left the board on the screen — where it is now, and the way there', () => {
    const h = drawPanel({ ...detail({}), board: info({ id: 2, name: 'goal 2' }) }, { onScreen: 1, onMove: noop });
    assert.ok(h.includes('이 카드는 지금 다른 보드에 있습니다 — goal 2'));
    assert.match(h, /href="#\/kanban\/board\/kb\/2\/14"[^>]*>그 보드에서 열기</);
  });
  test('history — the boards the card went between', () => {
    const ref = (id: number) => ({ id, name: `goal ${id}`, isDefault: false });
    const h = drawPanel(detail({}, [{ at: AT, actor: 'user', via: 'dashboard', action: 'transfer', fromLane: 'todo', toLane: 'todo', note: 'next goal', fromBoard: ref(1), toBoard: ref(2) }]));
    assert.ok(h.includes('보드 옮김 · 사람(대시보드)') && h.includes('goal 1 → goal 2') && h.includes('next goal'));
  });

  const picking = (over: Partial<Picking> = {}): Picking => ({ picked: null, moved: null, onStart: noop, onToggle: noop, onStop: noop, onMove: noop, ...over });
  const drawLane = (p: Picking | undefined, tab: LaneTab = 'doing', filter = NO_FILTER) =>
    renderToStaticMarkup(createElement(KanbanBoard, { board, filter, onFilter: noop, tab, onTab: noop, selected: null, onOpen: noop, onNewCard: noop, onEdit: noop, onArchive: noop, onImages: noop, picking: p }));
  test('several — a lane with more than one card starts it; not a lane with one, a search, or an archived board', () => {
    assert.ok(buttons(drawLane(picking())).includes('여러 장 옮기기'));
    for (const h of [drawLane(picking(), 'todo'), drawLane(picking(), 'doing', { ...NO_FILTER, query: 'e' }), drawLane(undefined)]) assert.ok(!h.includes('여러 장 옮기기'));
  });
  test('while picking, the tiles are check boxes that say what they pick', () => {
    const h = drawLane(picking({ picked: [17] }));
    const tiles = [...h.matchAll(/data-card="(\d+)"([^>]*)/g)].map((m) => [Number(m[1]), /role="checkbox"/.test(m[2]), /aria-checked="true"/.test(m[2])]);
    assert.deepEqual(tiles, [[17, true, true], [22, true, false], [23, true, false], [26, true, false]]);
    assert.ok(h.includes('K-17 고르기 — Refund API') && !h.includes('여러 장 옮기기'));
  });
  test('the bar — how many, no way on with none; after the move, where they went', () => {
    const bar = (p: Partial<Picking>) => renderToStaticMarkup(createElement(PickBar, picking(p)));
    assert.equal(bar({}), '');
    assert.match(bar({ picked: [] }), /옮길 카드를 고르세요.*<button[^>]* disabled=""[^>]*>다른 보드로</);
    const two = bar({ picked: [17, 22] });
    assert.ok(two.includes('2장 고름') && !two.includes(' disabled=""'));
    assert.match(bar({ moved: { count: 2, board: info({ id: 2, name: 'goal 2' }) } }), /카드 2장을 옮겼습니다 — goal 2.*href="#\/kanban\/board\/kb\/2"[^>]*>그 보드 열기/);
  });

  type DialogProps = Parameters<typeof MoveDialogView>[0];
  const dialog = (over: Partial<DialogProps> = {}) =>
    renderToStaticMarkup(createElement(MoveDialogView, { workspace: 'kb', cards: [{ id: 14, title: 'API design' }], boards: [summary({ id: 2, name: 'goal 2' }), summary({ id: 3, name: 'goal 3' })], target: null, onPick: noop, joined: [], note: '', onNote: noop, busy: false, err: null, onSend: noop, onClose: noop, ...over }));
  test('the window — what goes, the boards with their cards, and no move before one is picked', () => {
    const h = dialog();
    for (const s of ['K-14 API design', 'goal 2', 'goal 3', '등록/대기 4 · 실행 중 2', '기록은 그대로 따라갑니다']) assert.ok(h.includes(s), `없다: ${s}`);
    assert.match(h, /<button[^>]* disabled=""[^>]*>옮기기</);
    const ready = dialog({ target: 3 });
    assert.ok(!/disabled=""[^>]*>옮기기</.test(ready) && (ready.match(/checked=""/g) ?? []).length === 1);
    assert.ok(dialog({ cards: [{ id: 14, title: 'a' }, { id: 17, title: 'b' }] }).includes('카드 2장 — K-14, K-17'));
  });
  test('the window — who joins the board, a refusal, and a workspace with one board', () => {
    assert.ok(!dialog({ target: 3 }).includes('참여자가 아닌 에이전트'));
    assert.ok(dialog({ target: 3, joined: ['kb-web-b'] }).includes('함께 넣습니다 — web-b'));
    assert.ok(dialog({ target: 3, err: 'the server said no' }).includes('the server said no'));
    const none = dialog({ boards: [] });
    assert.ok(none.includes('옮길 다른 보드가 없습니다') && !none.includes('type="radio"'));
  });
});

describe('images', () => {
  const image = (id: string, caption: string | null = null, by = 'kb-p-a'): CardImage & { path: string } => ({ id, caption, by, at: AT, width: 800, height: 600, mime: 'image/png', path: `/x/${id}` });
  const three = [image('img_a', 'before'), image('img_b'), image('img_c', null, 'user')];
  const thumbs = (html: string) => [...html.matchAll(/data-thumb="(\w+)"/g)].map((m) => m[1]);
  const large = (images: CardImage[], start = 0) => renderToStaticMarkup(createElement(Lightbox, { no: 'K-14', images, start, onClose: noop }));

  test('a tile shows small versions beside the button that opens the card — not inside it', () => {
    const h = drawBoard({ ...board, cards: [card({ id: 14, title: 'API design', lane: 'review', images: [...three, image('img_d')] }), card({ id: 15, title: 'none', lane: 'review' })] });
    assert.deepEqual(thumbs(h), ['img_a', 'img_b', 'img_c'], 'a card without images draws none');
    assert.ok(h.includes('src="/api/images/img_a/thumb"') && !h.includes('src="/api/images/img_a"'), 'the small version, not the original');
    assert.ok(h.includes('>+1<'), 'one more behind the last');
    assert.ok(h.includes('K-14 이미지 1 크게 보기 — before'));
    assert.doesNotMatch(h, /<button[^>]*data-card="14"(?:(?!<\/button>).)*data-thumb/s, 'a button holds no buttons');
  });
  test('the panel — every image with its caption; adding and taking off only where the card can change', () => {
    const d = detail({ images: three });
    const edit = { busy: null, removing: null, onPick: noop, onRemoving: noop, onRemove: noop };
    const h = drawPanel(d, { imageEdit: edit });
    assert.deepEqual(thumbs(h), ['img_a', 'img_b', 'img_c']);
    for (const s of ['이미지 3', '>before<', '이미지 추가', 'aria-label="이미지 2 떼기"', 'Ctrl+V']) assert.ok(h.includes(s), s);
    const asking = drawPanel(d, { imageEdit: { ...edit, removing: 'img_b' } });
    assert.ok(asking.includes('이 이미지를 뗄까요?') && !h.includes('이 이미지를 뗄까요?'), 'asks before it takes one off');
    const ro = drawPanel(d);
    assert.deepEqual(thumbs(ro), ['img_a', 'img_b', 'img_c']);
    assert.ok(!ro.includes('이미지 추가') && !ro.includes('떼기'));
    assert.ok(!drawPanel(detail({})).includes('이미지'), 'nothing to say when there are none and none can be added');
  });
  test('the large view — see-through cover, the picked image, who added it; previous and next only when there are several', () => {
    const h = large(three, 2);
    for (const s of ['role="dialog"', 'aria-modal="true"', 'bg-black/75', 'src="/api/images/img_c"', '>3 / 3<', '앞 이미지', '다음 이미지', '원본 열기', '사람(대시보드)']) assert.ok(h.includes(s), s);
    const one = large([three[0]]);
    assert.ok(one.includes('>before') && one.includes('alt="before"'));
    for (const s of ['앞 이미지', '다음 이미지', ' / ']) assert.ok(!one.includes(s), s);
  });
});

describe('around the tab', () => {
  test('Flow "waiting for you" — kanban cards join the reports, oldest first, opening the Kanban tab', () => {
    const h = renderToStaticMarkup(
      createElement(UserWaitingPanel, {
        nowMs: Date.parse(AT),
        waiting: {
          reports: [{ workspace: 'kb', name: 'r', title: 'a report', reportId: 7, setAt: ago(5), setBy: 'x', reason: null }],
          cards: [{ workspace: 'other', cardId: 14, title: 'API design', holder: 'other-p-a', laneAt: ago(48), dropFrom: null }, { workspace: 'other', cardId: 15, title: 'Old idea', holder: 'other-p-a', laneAt: ago(1), dropFrom: 'todo' }],
        },
      }),
    );
    assert.ok(h.includes('href="#/kanban/14"') && h.includes('K-14 API design') && h.includes('>칸반<'));
    assert.ok(h.indexOf('#/kanban/14') < h.indexOf('#/reports/7'), 'the older one first');
    assert.ok(h.includes('워크스페이스 2곳'));
    assert.deepEqual([h.split('>폐기 요청<').length - 1, h.split('>승인 요청<').length - 1], [1, 1], 'each card says what it asks for');
  });
  test('the Kanban menu badge — cards in review, none when zero (the rail reads the count from the store)', () => {
    assert.match(renderToStaticMarkup(createElement(ReviewBadge, { count: 3 })), /결정 대기 <\/span>3<\/span>/);
    assert.equal(renderToStaticMarkup(createElement(ReviewBadge, { count: 0 })), '');
  });
});
