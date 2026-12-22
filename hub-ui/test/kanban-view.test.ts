// Kanban tab — pure view (../src/components/kanban/kanbanView.ts): the shape of the server's answers, which buttons a card
// gets, filters, the card address and texts. Moves themselves are decided by the server (src/kanban/rules.ts · its own tests).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LANES,
  WIP_DOING_PER_AGENT,
  WIP_REVIEW_BOARD,
  actionsFor,
  agentsOf,
  cardIdFromHash,
  hashForCard,
  lanesOf,
  matches,
  needsNote,
  progressText,
  serverMessage,
  wipText,
  NO_FILTER,
  type CardSummary,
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
  ] as const) {
    test(`${start} — same keys`, () => assert.deepEqual(keysOf(ui, start), keysOf(store, start, min)));
  }
  test('WipWarnings — same keys', () => assert.deepEqual(keysOf(ui, 'export interface WipWarnings {'), keysOf(rules, 'export interface WipWarnings {')));
  test('lanes and WIP limits are the server numbers', () => {
    assert.match(rules, new RegExp(`export const LANES = \\[${LANES.map((l) => `'${l}'`).join(', ')}\\] as const;`));
    assert.match(rules, new RegExp(`export const WIP_DOING_PER_AGENT = ${WIP_DOING_PER_AGENT};`));
    assert.match(rules, new RegExp(`export const WIP_REVIEW_BOARD = ${WIP_REVIEW_BOARD};`));
  });
});

describe('② which buttons a card gets', () => {
  test('decide (approve · reject) only in review · drop anywhere but dropped', () => {
    assert.deepEqual(actionsFor({ lane: 'review', stalled: false }), { decide: true, drop: true, reopen: null, unstall: false });
    assert.deepEqual(actionsFor({ lane: 'todo', stalled: false }), { decide: false, drop: true, reopen: null, unstall: false });
    assert.deepEqual(actionsFor({ lane: 'doing', stalled: false }), { decide: false, drop: true, reopen: null, unstall: false });
  });
  test('reopen — done goes back to review, dropped back to todo', () => {
    assert.deepEqual(actionsFor({ lane: 'done', stalled: false }), { decide: false, drop: true, reopen: 'review', unstall: false });
    assert.deepEqual(actionsFor({ lane: 'dropped', stalled: false }), { decide: false, drop: false, reopen: 'todo', unstall: false });
  });
  test('unstall only for a stalled doing card', () => {
    assert.equal(actionsFor({ lane: 'doing', stalled: true }).unstall, true);
    assert.equal(actionsFor({ lane: 'doing', stalled: false }).unstall, false, 'a doing card that is not stalled');
    assert.equal(actionsFor({ lane: 'review', stalled: true }).unstall, false);
  });
  test('a note is needed for reject · drop · reopen, not for approve · unstall (the server rule NOTE_REQUIRED)', () => {
    assert.deepEqual(
      (['approve', 'reject', 'drop', 'reopen', 'unstall'] as const).filter(needsNote),
      ['reject', 'drop', 'reopen'],
    );
    assert.match(read('../../src/kanban/rules.ts'), /NOTE_REQUIRED[^=]*= new Set\(\['reject', 'drop', 'reopen'\]\)/);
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
    for (const q of ['12', '#12', 'k-12', 'K-12']) assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: q })).map((c) => c.id), [12], q);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: 'paging' })).map((c) => c.id), [12]);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, query: 'p-b' })).map((c) => c.id), [12]);
  });
  test('modes — waiting for me = review lane · stalled = stall marks', () => {
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, mode: 'review' })).map((c) => c.id), [12]);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, mode: 'stalled' })).map((c) => c.id), [7]);
    assert.deepEqual(cards.filter((c) => matches(c, { ...NO_FILTER, agent: 'kb-p-b' })).map((c) => c.id), [12]);
  });
  test('lanes keep the server order and every lane is there', () => {
    const lanes = lanesOf(cards, NO_FILTER);
    assert.deepEqual(Object.keys(lanes), [...LANES]);
    assert.deepEqual(lanes.doing.map((c) => c.id), [3, 7]);
    assert.deepEqual(lanes.done, []);
    assert.deepEqual(agentsOf(cards), ['kb-p-a', 'kb-p-b']);
  });
});

describe('④ the card address', () => {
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
    assert.equal(progressText({ done: 5, total: 17, percent: 29 }), '진행률 29% · 승인 완료 5 ÷ 17(폐기 뺀 전체)');
    assert.equal(progressText({ done: 0, total: 0, percent: null }), '진행률 — 셀 카드가 없습니다');
  });
  test("a refusal shows the server's own message", () => {
    assert.equal(serverMessage({ response: { data: { error: 'note_required', message: '반려에는 코멘트가 필요합니다' } } }, 'fallback'), '반려에는 코멘트가 필요합니다');
    assert.equal(serverMessage(new Error('network'), 'fallback'), 'fallback');
  });
});
