// Kanban tab — pure view (../src/components/kanban/kanbanView.ts): the shape of the server's answers, which buttons a card
// gets, filters, the card address and texts. Moves themselves are decided by the server (src/kanban/rules.ts · its own tests).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filesIn } from '../src/components/kanban/cardUpload';
import {
  LANES,
  WIP_DOING_PER_AGENT,
  WIP_REVIEW_BOARD,
  actionsFor,
  agentsOf,
  askOf,
  cardIdFromHash,
  hashForCard,
  boardElsewhere,
  boardListing,
  boardState,
  boardsToMoveTo,
  cardNoIn,
  columnsFor,
  elsewhere,
  eventKey,
  firstTab,
  hashForPlace,
  isPersonTag,
  isProposal,
  matches,
  needsNote,
  noteOf,
  pickImages,
  stepImage,
  thumbsOf,
  IMAGE_MAX_BYTES,
  IMAGE_TYPES,
  IMAGES_PER_CARD,
  progressText,
  serverMessage,
  shortAgent,
  sortBoards,
  splitTitle,
  summaryIsDropReason,
  tabsOf,
  tagsOf,
  transferText,
  waitingAfter,
  wipText,
  LIST_VIEW,
  NO_FILTER,
  boardGroups,
  hashForBoard,
  kanbanRoute,
  memberDiff,
  type BoardSummary,
  type CardSummary,
  type HubBoardList,
} from '../src/components/kanban/kanbanView';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** `start` 뒤 첫 줄머리 `}` 까지의 블록에서 `키:` 이름들(main-view.test 와 같은 꼴). */
function keysOf(src: string, start: string, min = 2): string[] {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `블록을 못 찾음: ${start}`);
  const rest = src.slice(at + start.length);
  const stop = rest.search(/^}/m);
  assert.ok(stop > 0, `블록 끝을 못 찾음: ${start}`);
  const keys = [...rest.slice(0, stop).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
  assert.ok(keys.length >= min, `키가 너무 적다(${keys.length}): ${start}`);
  return keys.sort();
}

const card = (over: Partial<CardSummary> = {}): CardSummary => ({
  id: 1,
  boardId: 1,
  title: 'card',
  lane: 'todo',
  origin: 'agent',
  createdBy: 'kb-p-a',
  holder: null,
  checklistDone: 0,
  checklistTotal: 0,
  laneAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
  stalled: false,
  silentHours: null,
  dropFrom: null,
  images: [],
  ...over,
});

describe('① the server answer has the shape the tab reads', () => {
  const store = read('../../src/kanban/store.ts');
  const rules = read('../../src/kanban/rules.ts');
  const ui = read('../src/components/kanban/kanbanView.ts');
  for (const [start, min] of [
    ['export interface CardSummary {', 10],
    ['export interface CardView extends CardSummary {', 8],
    ['export interface CardEventView {', 6],
    ['export interface BoardInfo {', 10],
    ['export interface BoardView {', 7],
    ['export interface CardPlace {', 3],
    ['export interface BoardRef {', 3],
    ['export interface TransferResult {', 5],
  ] as const) {
    test(`${start} — same keys`, () => assert.deepEqual(keysOf(ui, start), keysOf(store, start, min)));
  }
  test('WipWarnings — same keys', () => assert.deepEqual(keysOf(ui, 'export interface WipWarnings {'), keysOf(rules, 'export interface WipWarnings {')));
  test('images — same keys, and the server numbers', () => {
    assert.deepEqual(keysOf(ui, 'export interface CardImageRef {'), keysOf(rules, 'export interface CardImageRef {'));
    assert.deepEqual(keysOf(ui, 'export interface CardImage extends CardImageRef {'), keysOf(rules, 'export interface CardImage extends CardImageRef {'));
    assert.match(rules, new RegExp(`export const IMAGE_LIMITS = \\{ perCard: ${IMAGES_PER_CARD}, `));
    const route = read('../../src/api/routes/images.ts');
    assert.match(route, new RegExp(`export const MAX_RAW_BYTES = ${IMAGE_MAX_BYTES / 1024 / 1024} \\* 1024 \\* 1024;`));
    for (const type of IMAGE_TYPES) assert.ok(route.includes(`'${type}'`), type);
  });
  test('lanes and WIP limits are the server numbers', () => {
    assert.match(rules, new RegExp(`export const LANES = \\[${LANES.map((l) => `'${l}'`).join(', ')}\\] as const;`));
    assert.match(rules, new RegExp(`export const WIP_DOING_PER_AGENT = ${WIP_DOING_PER_AGENT};`));
    assert.match(rules, new RegExp(`export const WIP_REVIEW_BOARD = ${WIP_REVIEW_BOARD};`));
  });
});

describe('② which buttons a card gets', () => {
  test('decide (approve · reject) only in review · drop anywhere but dropped', () => {
    assert.deepEqual(actionsFor(card({ lane: 'review', stalled: false })), { decide: true, proposal: false, drop: true, reopen: null, unstall: false });
    assert.deepEqual(actionsFor(card({ lane: 'todo', stalled: false })), { decide: false, proposal: false, drop: true, reopen: null, unstall: false });
    assert.deepEqual(actionsFor(card({ lane: 'doing', stalled: false })), { decide: false, proposal: false, drop: true, reopen: null, unstall: false });
  });
  test('reopen — done goes back to review, dropped back to todo', () => {
    assert.deepEqual(actionsFor(card({ lane: 'done', stalled: false })), { decide: false, proposal: false, drop: true, reopen: 'review', unstall: false });
    assert.deepEqual(actionsFor(card({ lane: 'dropped', stalled: false })), { decide: false, proposal: false, drop: false, reopen: 'todo', unstall: false });
  });
  test('a drop proposal — drop it or keep it, never approve; only while it is in review', () => {
    for (const dropFrom of ['todo', 'doing'] as const)
      assert.deepEqual(actionsFor(card({ lane: 'review', dropFrom })), { decide: false, proposal: true, drop: true, reopen: null, unstall: false });
    assert.equal(isProposal(card({ lane: 'dropped', dropFrom: 'todo' })), false);
    const asks = (over: Partial<CardSummary>) => askOf(card(over));
    assert.deepEqual([asks({ lane: 'review' }), asks({ lane: 'review', dropFrom: 'doing' }), asks({ lane: 'dropped', dropFrom: 'todo' }), asks({ lane: 'doing' })], ['approve', 'drop', null, null], 'what it asks for, before it is opened');
  });
  test('history — a reject after a drop proposal kept the card; the summary is the drop reason until work is submitted', () => {
    const at = (...actions: string[]) => actions.map((action) => ({ action }));
    const kept = at('create', 'propose_drop', 'reject', 'claim', 'submit', 'reject');
    assert.deepEqual(kept.map((_, i) => eventKey(kept, i)), ['create', 'propose_drop', 'keep', 'claim', 'submit', 'reject']);
    assert.equal(summaryIsDropReason(kept), false);
    assert.equal(summaryIsDropReason(kept.slice(0, 3)), true);
    assert.equal(summaryIsDropReason(at('create', 'claim', 'submit', 'propose_drop', 'drop')), true);
    assert.equal(summaryIsDropReason(at('create')), false);
    const looked = at('create', 'propose_drop', 'image_add', 'reject');
    assert.equal(eventKey(looked, 3), 'keep', 'an image added in between changes nothing');
    assert.equal(summaryIsDropReason(looked), true);
  });
  test('unstall only for a stalled doing card', () => {
    assert.equal(actionsFor(card({ lane: 'doing', stalled: true })).unstall, true);
    assert.equal(actionsFor(card({ lane: 'doing', stalled: false })).unstall, false, 'a doing card that is not stalled');
    assert.equal(actionsFor(card({ lane: 'review', stalled: true })).unstall, false);
  });
  test('a note is needed for reject · drop · reopen, not for approve · unstall (the server rule NOTE_REQUIRED)', () => {
    assert.deepEqual(
      (['approve', 'reject', 'drop', 'reopen', 'unstall'] as const).filter(needsNote),
      ['reject', 'drop', 'reopen'],
    );
    assert.match(read('../../src/kanban/rules.ts'), /NOTE_REQUIRED[^=]*= new Set\(\['reject', 'drop', 'reopen'\]\)/);
  });
  test('each move sends the text typed for it, trimmed — approve and unstall send none', () => {
    const notes = { reject: ' use 422 ', drop: 'not needed', reopen: '' };
    assert.deepEqual(
      (['approve', 'reject', 'drop', 'reopen', 'unstall'] as const).map((a) => noteOf(a, notes)),
      ['', 'use 422', 'not needed', '', ''],
    );
  });
});

describe('③ filters and lanes', () => {
  const cards = [
    card({ id: 3, title: 'Refund API', lane: 'doing', holder: 'kb-p-a' }),
    card({ id: 12, title: 'Cursor paging', lane: 'review', holder: 'kb-p-b' }),
    card({ id: 7, title: 'Log masking', lane: 'doing', holder: 'kb-p-a', stalled: true }),
    card({ id: 9, title: 'Owner wish', origin: 'user', createdBy: 'user' }),
  ];
  test('the query matches a number (12 · #12 · K-12), a title or an agent', () => {
    for (const q of ['12', '#12', 'k-12', 'K-12', 'k12', ' 12 ']) assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: q })).map((c) => c.id), [12], q);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: 'paging' })).map((c) => c.id), [12]);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: 'p-b' })).map((c) => c.id), [12]);
  });
  test('a card number in the search — the number alone, not a text with a number in it', () => {
    for (const [q, no] of [['142', 142], ['#142', 142], ['K-142', 142], [' k142 ', 142], ['', null], ['0', null], ['k-', null], ['2b', null], ['step 142', null], ['1.4', null]] as const) assert.equal(cardNoIn(q), no, q);
  });
  test('a number that is no card of this board is looked for elsewhere — a card of this board is not', () => {
    assert.equal(elsewhere(cards, 'K-142'), 142);
    assert.equal(elsewhere(cards, 'K-12'), null, 'on this board');
    assert.equal(elsewhere(cards, 'paging'), null, 'not a number');
  });
  test('who — an agent on the card, or a tag in front of the title (never the same word later in it)', () => {
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, who: 'agent:kb-p-b' })).map((c) => c.id), [12]);
    const tagged = [card({ id: 1, title: '[web · user] Refund screen' }), card({ id: 2, title: '[api] web hooks' }), card({ id: 3, title: 'web' })];
    assert.deepEqual(tagged.filter((c) => matches(c, { ...NO_FILTER, who: 'tag:web' })).map((c) => c.id), [1]);
    assert.deepEqual(tagsOf([...tagged, card({ id: 4, title: '[api] Paging' })]), ['api', 'user', 'web'], 'the most used first');
  });
  test('tabs keep the server order, every lane is there, and stalled cards have a tab of their own', () => {
    const tabs = tabsOf(cards, NO_FILTER);
    assert.deepEqual(Object.keys(tabs), [...LANES, 'stalled']);
    assert.deepEqual(tabs.doing.map((c) => c.id), [3, 7]);
    assert.deepEqual(tabs.stalled.map((c) => c.id), [7]);
    assert.deepEqual(tabs.done, []);
    assert.deepEqual(agentsOf(cards), ['kb-p-a', 'kb-p-b']);
  });
  test('a board opens on what waits for a person — else the first lane with cards; a card in the address brings its lane', () => {
    const at = (over: Partial<Record<(typeof LANES)[number], number>>) => ({ cards, counts: { todo: 0, doing: 0, review: 0, done: 0, dropped: 0, ...over } });
    assert.equal(firstTab(at({ todo: 9, review: 1 }), null), 'review');
    assert.equal(firstTab(at({ todo: 2, doing: 3 }), null), 'todo');
    assert.equal(firstTab(at({ doing: 3, done: 1 }), null), 'doing');
    assert.equal(firstTab(at({}), null), 'todo');
    assert.equal(firstTab(at({ review: 1 }), 3), 'doing');
    assert.equal(firstTab(at({ review: 1 }), 999), 'review', 'a card that is not on the board');
  });
  test('the next card — others in review, the longest wait first', () => {
    const q = [card({ id: 5, lane: 'review' }), card({ id: 6, lane: 'doing' }), card({ id: 8, lane: 'review' })];
    assert.deepEqual(waitingAfter(q, 5).map((c) => c.id), [8]);
    assert.deepEqual(waitingAfter(q, 1).map((c) => c.id), [5, 8]);
  });
});

describe('titles and agent names', () => {
  test('tags in front of a title — split at · and , · a title that is only brackets, or has them later, stays whole', () => {
    assert.deepEqual(splitTitle('[web · user] T1 — Refund'), { tags: ['web', 'user'], text: 'T1 — Refund' });
    assert.deepEqual(splitTitle('[a, a]  b'), { tags: ['a'], text: 'b' });
    for (const s of ['Refund [web]', '[web]', '[] x', '[ · ] x', 'x']) assert.deepEqual(splitTitle(s), { tags: [], text: s }, s);
    assert.ok(isPersonTag('사용자') && isPersonTag('User') && !isPersonTag('web'));
  });
  test('an agent id without its own workspace in front', () => {
    assert.equal(shortAgent('kb-p-a', 'kb'), 'p-a');
    assert.equal(shortAgent('other-p-a', 'kb'), 'other-p-a');
    assert.equal(shortAgent('kb-', 'kb'), 'kb-');
    assert.equal(shortAgent('user', 'kb'), 'user');
  });
});

describe('④ the card address', () => {
  test('a card found by its number opens on its board, whatever the workspace', () => {
    const found = card({ id: 142 });
    assert.equal(hashForPlace({ workspace: 'other', card: found, board: b({ id: 7, workspace: 'other' }) }), '#/kanban/board/other/7/142');
    assert.equal(hashForPlace({ workspace: 'other', card: found, board: null }), null);
  });
  test('#/kanban/<id> opens a card; anything else does not', () => {
    assert.equal(hashForCard(12), '#/kanban/12');
    assert.equal(cardIdFromHash('#/kanban/12'), 12);
    assert.equal(cardIdFromHash('#/kanban/12?x=1'), 12);
    for (const h of ['#/kanban', '#/kanban/', '#/kanban/0', '#/kanban/abc', '#/reports/12', '#/kanban/12abc']) assert.equal(cardIdFromHash(h), null, h);
  });
});

describe('⑤ texts', () => {
  test('WIP line — only what is over, with the limit', () => {
    assert.equal(wipText({ doingOver: [], reviewOver: null }), '');
    assert.equal(wipText({ doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: 11 }), 'WIP — kb-p-a 실행 중 4장(기준 3) · WIP — 결정 대기 11장(기준 10)');
  });
  test('progress — an empty board says so instead of 0% or 100%', () => {
    assert.equal(progressText({ done: 5, total: 17, percent: 29 }), '17장 중 5장 승인 완료');
    assert.equal(progressText({ done: 0, total: 0, percent: null }), '셀 카드가 없습니다');
  });
  test("a refusal shows the server's own message", () => {
    assert.equal(serverMessage({ response: { data: { error: 'note_required', message: '반려에는 코멘트가 필요합니다' } } }, 'fallback'), '반려에는 코멘트가 필요합니다');
    assert.equal(serverMessage(new Error('network'), 'fallback'), 'fallback');
  });
});

// ─── Boards (plan v4 · step 2d) ─────────────────────────────

const AT2 = '2026-12-22T09:30:00.000Z';
const b = (over: Partial<BoardSummary>): BoardSummary => ({
  id: 1,
  workspace: 'kb',
  name: 'release',
  purpose: null,
  owner: 'kb-p-a',
  isDefault: false,
  archived: false,
  archivedAt: null,
  createdAt: AT2,
  updatedAt: AT2,
  participants: ['kb-p-a', 'kb-p-b'],
  counts: { todo: 1, doing: 2, review: 1, done: 4, dropped: 0 },
  progress: { done: 4, total: 8, percent: 50 },
  stalledCount: 0,
  ...over,
});
const HUB: HubBoardList = {
  at: AT2,
  truncated: false,
  archivedCount: 1,
  boards: [
    b({ id: 3, workspace: 'kb', name: 'tests', owner: 'kb-p-c', participants: ['kb-p-c'], counts: { todo: 0, doing: 0, review: 2, done: 0, dropped: 0 } }),
    b({ id: 1, workspace: 'kb', name: 'default', isDefault: true, owner: 'user', participants: ['kb-p-a'] }),
    b({ id: 7, workspace: 'other', name: 'ops', owner: 'user', participants: [] }),
    b({ id: 5, workspace: 'kb', name: 'old', archived: true, archivedAt: AT2 }),
  ],
};

describe('board addresses', () => {
  test('the board list, a board, a card on it, and a card whose board is not known yet', () => {
    assert.deepEqual(kanbanRoute('#/kanban'), { kind: 'list' });
    assert.deepEqual(kanbanRoute('#/kanban/board/kb/3'), { kind: 'board', workspace: 'kb', board: 3, card: null });
    assert.deepEqual(kanbanRoute('#/kanban/board/kb/3/12'), { kind: 'board', workspace: 'kb', board: 3, card: 12 });
    assert.deepEqual(kanbanRoute('#/kanban/12'), { kind: 'card', card: 12 });
    assert.deepEqual(kanbanRoute('#/kanban/board/kb/abc'), { kind: 'list' });
    assert.deepEqual(kanbanRoute('#/kanban/board/%E0%A4%A/3'), { kind: 'list' }, 'a broken escape is the list, not a crash');
  });
  test('hashForBoard and kanbanRoute agree — workspace names are escaped', () => {
    for (const ws of ['kb', 'my ws', 'a/b']) {
      assert.deepEqual(kanbanRoute(hashForBoard(ws, 9)), { kind: 'board', workspace: ws, board: 9, card: null });
      assert.deepEqual(kanbanRoute(hashForBoard(ws, 9, 4)), { kind: 'board', workspace: ws, board: 9, card: 4 });
    }
  });
});

describe('board list and participants', () => {
  test('one workspace — its open boards in the server order, archived apart', () => {
    const g = boardGroups(HUB.boards, 'kb');
    assert.deepEqual(g.groups.map((x) => [x.workspace, x.boards.map((y) => y.id)]), [['kb', [3, 1]]]);
    assert.deepEqual(g.archived.map((y) => y.id), [5]);
  });
  test('every workspace — grouped by workspace', () => {
    assert.deepEqual(boardGroups(HUB.boards, null).groups.map((x) => x.workspace), ['kb', 'other']);
  });
  const st = (over: Partial<Record<(typeof LANES)[number], number>>, more: Partial<BoardSummary> = {}) => {
    const counts = { todo: 0, doing: 0, review: 0, done: 0, dropped: 0, ...over };
    const total = counts.todo + counts.doing + counts.review + counts.done;
    return b({ counts, progress: { done: counts.done, total, percent: total ? Math.round((counts.done / total) * 100) : null }, ...more });
  };
  test('the state of a board — finished only when every counted card is done, and an empty board is not', () => {
    assert.equal(boardState(st({ done: 3, dropped: 2 })), 'end');
    assert.equal(boardState(st({ done: 3, review: 1 })), 'run');
    assert.equal(boardState(st({ done: 3, todo: 1 })), 'rest');
    assert.equal(boardState(st({ todo: 4 })), 'new');
    assert.equal(boardState(st({})), 'new');
    assert.equal(boardState(st({ dropped: 2 })), 'new');
  });
  const many = [
    st({ done: 5 }, { id: 1, name: 'a finished' }),
    st({ todo: 5 }, { id: 2, name: 'b new' }),
    st({ doing: 2 }, { id: 5, name: 'e run' }),
    st({ doing: 1, done: 1 }, { id: 3, name: 'c run', stalledCount: 1 }),
    st({ review: 3 }, { id: 4, name: 'd waits', workspace: 'other' }),
  ];
  const ids = (l: ReturnType<typeof boardListing>) => l.groups.flatMap((g) => g.boards.map((x) => x.id));
  test('order — what waits for a person first, then at work, not started, finished · by progress · by name', () => {
    assert.deepEqual(sortBoards(many, 'waiting').map((x) => x.id), [4, 3, 5, 2, 1]);
    assert.deepEqual(sortBoards(many, 'progress').map((x) => x.id), [1, 3, 2, 5, 4]);
    assert.deepEqual(sortBoards(many, 'name').map((x) => x.id), [1, 2, 3, 4, 5]);
  });
  test('the list — chips count what the search leaves, groups without a match go, the total stays', () => {
    const all = boardListing(many, null, LIST_VIEW);
    assert.deepEqual([all.total, all.workspaces, all.shown], [5, 2, 5]);
    assert.deepEqual(all.picks, { all: 5, review: 1, stalled: 1, run: 3, rest: 0, new: 1, end: 1 });
    assert.deepEqual(all.groups.map((g) => [g.workspace, g.review]), [['kb', 0], ['other', 3]]);
    const run = boardListing(many, null, { ...LIST_VIEW, query: 'RUN', pick: 'run' });
    assert.deepEqual([ids(run), run.picks.all, run.picks.end, run.shown, run.total], [[3, 5], 2, 0, 2, 5]);
    assert.deepEqual(ids(boardListing(many, null, { ...LIST_VIEW, pick: 'stalled' })), [3]);
    assert.deepEqual(ids(boardListing(many, 'kb', { ...LIST_VIEW, pick: 'review' })), []);
  });
  test('archived boards follow the search and show under "all" only — they are in no count', () => {
    const l = boardListing(HUB.boards, 'kb', LIST_VIEW);
    assert.deepEqual([l.total, l.picks.all, l.archived.map((x) => x.id)], [2, 2, [5]]);
    assert.deepEqual(boardListing(HUB.boards, 'kb', { ...LIST_VIEW, query: 'tests' }).archived, []);
    assert.deepEqual(boardListing(HUB.boards, 'kb', { ...LIST_VIEW, pick: 'review' }).archived, []);
  });
  test('card columns — one on a phone, as many as fit elsewhere', () => {
    assert.deepEqual([300, 358, 651, 652, 1316].map(columnsFor), [1, 1, 1, 2, 4]);
  });
  test('participant changes — add and remove the difference; the owner agent always stays', () => {
    assert.deepEqual(memberDiff(['a', 'b'], ['b', 'c'], 'user'), { add: ['c'], remove: ['a'] });
    assert.deepEqual(memberDiff(['o', 'b'], [], 'o'), { add: [], remove: ['b'] });
    assert.deepEqual(memberDiff(['b'], ['b'], 'o'), { add: ['o'], remove: [] }, 'an owner missing from the list is put back');
  });
});

describe('taking cards to another board', () => {
  test('the boards to pick from — open ones of the list but its own, by name, 2 before 10', () => {
    const boards = [b({ id: 1, name: 'goal 10' }), b({ id: 2, name: 'goal 2' }), b({ id: 3, name: 'goal 1' }), b({ id: 4, name: 'goal 0', archived: true, archivedAt: AT2 })];
    assert.deepEqual(boardsToMoveTo(boards, 3).map((x) => x.id), [2, 1]);
    assert.deepEqual(boardsToMoveTo([boards[0], boards[3]], 1), [], 'nowhere to go');
  });
  test('a card that is on another board than the one on the screen says which', () => {
    assert.equal(boardElsewhere({ board: b({ id: 3 }) }, 3), null);
    assert.equal(boardElsewhere({ board: b({ id: 3 }) }, 1)?.id, 3);
    assert.equal(boardElsewhere({ board: null }, 1), null);
  });
  test('history — the two boards of a transfer, and no board on any other line', () => {
    const e = { at: AT2, actor: 'user', via: 'dashboard', action: 'transfer', fromLane: 'todo', toLane: 'todo', note: null };
    assert.equal(transferText({ ...e, fromBoard: { id: 1, name: 'default', isDefault: true }, toBoard: { id: 2, name: 'goal 2', isDefault: false } }), '기본 보드 → goal 2');
    assert.equal(transferText({ ...e, fromBoard: null, toBoard: { id: 2, name: 'goal 2', isDefault: false } }), 'goal 2');
    assert.equal(transferText({ ...e, action: 'claim' }), null);
  });
});

describe('images on a card', () => {
  const file = (name: string, type = 'image/png', size = 1000) => ({ name, type, size });
  test('the next and the previous one go around the ends', () => {
    assert.deepEqual([stepImage(0, 3, 1), stepImage(2, 3, 1), stepImage(0, 3, -1), stepImage(0, 1, 1), stepImage(0, 0, 1)], [1, 0, 2, 0, 0]);
  });
  test('a tile draws the first three and says how many more', () => {
    assert.deepEqual(thumbsOf([1, 2]), { shown: [1, 2], more: 0 });
    assert.deepEqual(thumbsOf([1, 2, 3, 4, 5]), { shown: [1, 2, 3], more: 2 });
  });
  test('chosen files — other types and too large ones are named, the rest go in until the card is full', () => {
    const r = pickImages([file('a.png'), file('b.gif', 'image/gif'), file('c.jpg', 'image/jpeg', IMAGE_MAX_BYTES + 1), file('d.webp', 'image/webp', IMAGE_MAX_BYTES)], 0);
    assert.deepEqual(r.take.map((f) => f.name), ['a.png', 'd.webp']);
    assert.deepEqual(r.refused.map((x) => x.split(' ')[0]), ['b.gif', 'c.jpg']);
    const full = pickImages([file('a.png'), file('b.png'), file('c.png')], IMAGES_PER_CARD - 1);
    assert.deepEqual(full.take.map((f) => f.name), ['a.png']);
    assert.equal(full.refused.length, 1, 'said once, not once per file');
  });
  test('a paste — a copied screen anywhere; text that brings a picture along stays text in a text box', () => {
    const data = (text: string, ...files: { type: string }[]) => ({ files, getData: () => text }) as unknown as DataTransfer;
    const into = (tagName: string) => ({ tagName }) as unknown as EventTarget;
    const shot = { type: 'image/png' };
    assert.equal(filesIn(data('', shot, { type: 'text/html' }), into('TEXTAREA')).length, 1);
    assert.equal(filesIn(data('a table', shot), into('TEXTAREA')).length, 0);
    assert.equal(filesIn(data('a table', shot), into('ASIDE')).length, 1);
    assert.equal(filesIn(null, into('ASIDE')).length, 0);
  });
});
