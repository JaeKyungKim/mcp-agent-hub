// Kanban rules (src/kanban/rules.ts) — pure: who may move a card where, stall marks, WIP and progress.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkChecklist,
  checkList,
  checkText,
  countLanes,
  decideMove,
  holderAfter,
  progressOf,
  stallOf,
  upMsBetween,
  wipOf,
  NOTE_REQUIRED,
  STALL_AFTER_MS,
  USER_ACTIONS,
  type Actor,
  type CardState,
} from '../src/kanban/rules';
import { HOUR_MS } from '../src/util/time-units';

const AGENT: Actor = { kind: 'agent', id: 'kb-p-a' };
const OTHER: Actor = { kind: 'agent', id: 'kb-p-b' };
const PERSON: Actor = { kind: 'user', id: 'user' };
const card = (lane: CardState['lane'], holder: string | null = null): CardState => ({ lane, holder });
const refusal = (v: ReturnType<typeof decideMove>) => (v.ok ? null : v.error);
const lane = (v: ReturnType<typeof decideMove>) => (v.ok ? v.to : null);

test('person only — an agent can never approve, reject, drop, reopen or unstall', () => {
  for (const action of USER_ACTIONS) {
    for (const c of [card('review', AGENT.id), card('done', AGENT.id), card('dropped'), card('doing', AGENT.id)]) {
      assert.equal(refusal(decideMove(action, AGENT, c, true)), 'person_only', `${action} from ${c.lane}`);
    }
  }
});

test('agent only — a person does not claim, update, release or submit', () => {
  for (const action of ['claim', 'update', 'release', 'submit'] as const) {
    assert.equal(refusal(decideMove(action, PERSON, card('doing', 'user'))), 'agent_only', action);
  }
});

test('claim takes a todo card into doing; a doing card is already claimed', () => {
  assert.equal(lane(decideMove('claim', AGENT, card('todo'))), 'doing');
  assert.equal(refusal(decideMove('claim', OTHER, card('doing', AGENT.id))), 'card_already_claimed');
  for (const l of ['review', 'done', 'dropped'] as const) assert.equal(refusal(decideMove('claim', AGENT, card(l))), 'card_not_open');
});

test('not_card_holder — only the holder updates, releases or submits a doing card', () => {
  for (const action of ['update', 'release', 'submit'] as const) {
    assert.equal(refusal(decideMove(action, OTHER, card('doing', AGENT.id))), 'not_card_holder', action);
    assert.equal(refusal(decideMove(action, AGENT, card('review', AGENT.id))), 'card_not_in_progress', action);
  }
  assert.equal(lane(decideMove('update', AGENT, card('doing', AGENT.id))), 'doing');
  assert.equal(lane(decideMove('release', AGENT, card('doing', AGENT.id))), 'todo');
  assert.equal(lane(decideMove('submit', AGENT, card('doing', AGENT.id))), 'review');
});

test("a person's moves: approve · reject from review, drop from any open lane, reopen a closed card, unstall a stalled one", () => {
  assert.equal(lane(decideMove('approve', PERSON, card('review', AGENT.id))), 'done');
  assert.equal(lane(decideMove('reject', PERSON, card('review', AGENT.id))), 'doing');
  assert.equal(refusal(decideMove('approve', PERSON, card('doing', AGENT.id))), 'card_not_in_review');
  for (const l of ['todo', 'doing', 'review', 'done'] as const) assert.equal(lane(decideMove('drop', PERSON, card(l))), 'dropped');
  assert.equal(refusal(decideMove('drop', PERSON, card('dropped'))), 'card_already_dropped');
  assert.equal(lane(decideMove('reopen', PERSON, card('done', AGENT.id))), 'review');
  assert.equal(lane(decideMove('reopen', PERSON, card('dropped', AGENT.id))), 'todo');
  assert.equal(refusal(decideMove('reopen', PERSON, card('review', AGENT.id))), 'card_not_closed');
  assert.equal(lane(decideMove('unstall', PERSON, card('doing', AGENT.id), true)), 'todo');
  assert.equal(refusal(decideMove('unstall', PERSON, card('doing', AGENT.id), false)), 'card_not_stalled');
});

test('note required — reject, drop and reopen need a written note; approve does not', () => {
  assert.deepEqual([...NOTE_REQUIRED].sort(), ['drop', 'reject', 'reopen']);
  assert.equal(NOTE_REQUIRED.has('approve'), false);
});

test('holder after a move — kept through review and done, freed by release · unstall · reopening a dropped card', () => {
  assert.equal(holderAfter('claim', AGENT, card('todo')), AGENT.id);
  assert.equal(holderAfter('submit', AGENT, card('doing', AGENT.id)), AGENT.id);
  assert.equal(holderAfter('reject', PERSON, card('review', AGENT.id)), AGENT.id);
  assert.equal(holderAfter('approve', PERSON, card('review', AGENT.id)), AGENT.id);
  assert.equal(holderAfter('release', AGENT, card('doing', AGENT.id)), null);
  assert.equal(holderAfter('unstall', PERSON, card('doing', AGENT.id)), null);
  assert.equal(holderAfter('reopen', PERSON, card('dropped', AGENT.id)), null);
  assert.equal(holderAfter('reopen', PERSON, card('done', AGENT.id)), AGENT.id);
});

test('outage time does not count toward a stall (hub uptime only)', () => {
  const t0 = Date.parse('2026-12-20T00:00:00.000Z');
  const now = t0 + 30 * HOUR_MS;
  assert.equal(upMsBetween(t0, now, []), 30 * HOUR_MS);
  const night = [{ downAt: t0 + 10 * HOUR_MS, upAt: t0 + 20 * HOUR_MS }];
  assert.equal(upMsBetween(t0, now, night), 20 * HOUR_MS);
  // an outage that began before the signal only counts from the signal on
  assert.equal(upMsBetween(t0, now, [{ downAt: t0 - 5 * HOUR_MS, upAt: t0 + 2 * HOUR_MS }]), 28 * HOUR_MS);
  assert.equal(stallOf(card('doing', AGENT.id), t0, now, []).stalled, true);
  assert.equal(stallOf(card('doing', AGENT.id), t0, now, night).stalled, false);
  assert.equal(stallOf(card('review', AGENT.id), t0, now, []).stalled, false);
  assert.equal(stallOf(card('doing', null), t0, now, []).stalled, false);
  assert.equal(stallOf(card('doing', AGENT.id), t0, t0 + STALL_AFTER_MS, []).stalled, false); // exactly the limit is not over it
});

test('WIP warnings are marks only — doing over 3 per agent, review over 10 on the board', () => {
  const cards = [
    ...Array.from({ length: 4 }, () => card('doing', 'kb-p-a')),
    ...Array.from({ length: 3 }, () => card('doing', 'kb-p-b')),
    ...Array.from({ length: 11 }, () => card('review', 'kb-p-b')),
  ];
  assert.deepEqual(wipOf(cards), { doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: 11 });
  assert.deepEqual(wipOf(cards.slice(0, 7)), { doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: null });
});

test('progress = done ÷ (all − dropped); an empty board has no percent', () => {
  const counts = countLanes([card('todo'), card('doing', 'a'), card('done', 'a'), card('done', 'a'), card('dropped')]);
  assert.deepEqual(progressOf(counts), { done: 2, total: 4, percent: 50 });
  assert.deepEqual(progressOf(countLanes([])), { done: 0, total: 0, percent: null });
  assert.deepEqual(progressOf(countLanes([card('dropped')])), { done: 0, total: 0, percent: null });
});

test('field checks — required text, limits, checklist shapes', () => {
  assert.equal((checkText('why', '  ', 10, true) as { error: string }).error, 'field_required');
  assert.deepEqual(checkText('body', undefined, 10, false), { ok: true, value: null });
  assert.equal((checkText('title', 'x'.repeat(11), 10, true) as { error: string }).error, 'field_too_long');
  assert.deepEqual(checkChecklist(['a', ' ', { text: 'b', done: true }]), {
    ok: true,
    value: [
      { text: 'a', done: false },
      { text: 'b', done: true },
    ],
  });
  assert.equal((checkChecklist([1]) as { error: string }).error, 'invalid_field');
  assert.equal((checkList('links', Array.from({ length: 21 }, (_, i) => `#${i}`)) as { error: string }).error, 'field_too_long');
});
