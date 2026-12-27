// Kanban rules (src/kanban/rules.ts) — pure: who may move a card where, stall marks, WIP and progress.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardWip,
  checkChecklist,
  NO_IMAGES,
  checkImageChoice,
  checkImages,
  checkList,
  checkText,
  countLanes,
  decideBoard,
  decideCardOnBoard,
  decideMove,
  dropFromAfter,
  holderAfter,
  isDropProposal,
  needsNote,
  planImages,
  IMAGE_LIMITS,
  progressOf,
  stallOf,
  planMembers,
  upMsBetween,
  wipOf,
  NOTE_REQUIRED,
  STALL_AFTER_MS,
  USER_ACTIONS,
  type Actor,
  type BoardState,
  type CardImage,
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

test('agent only — a person does not claim, update, release, submit or propose a drop', () => {
  for (const action of ['claim', 'update', 'release', 'submit', 'propose_drop'] as const) {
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

const proposal = (dropFrom: 'todo' | 'doing'): CardState => ({ lane: 'review', holder: AGENT.id, dropFrom });

test('propose a drop — the holder of a doing card, or anyone for a card nobody claimed; not a card in review or closed', () => {
  assert.equal(lane(decideMove('propose_drop', AGENT, card('doing', AGENT.id))), 'review');
  assert.equal(refusal(decideMove('propose_drop', OTHER, card('doing', AGENT.id))), 'not_card_holder');
  assert.equal(lane(decideMove('propose_drop', OTHER, card('todo'))), 'review');
  for (const l of ['review', 'done', 'dropped'] as const) assert.equal(refusal(decideMove('propose_drop', AGENT, card(l, AGENT.id))), 'card_not_in_progress', l);
  assert.equal(holderAfter('propose_drop', OTHER, card('todo')), OTHER.id);
});

test('a drop proposal is dropped or kept, never approved — kept, it goes back to the lane it came from', () => {
  for (const from of ['todo', 'doing'] as const) {
    assert.equal(refusal(decideMove('approve', PERSON, proposal(from))), 'card_is_drop_proposal', from);
    assert.equal(lane(decideMove('drop', PERSON, proposal(from))), 'dropped');
    assert.equal(lane(decideMove('reject', PERSON, proposal(from))), from);
    for (const a of ['approve', 'reject', 'drop'] as const) assert.equal(refusal(decideMove(a, AGENT, proposal(from))), 'person_only', a);
  }
  // nobody worked on a card that was never claimed: the proposer does not stay on it
  for (const a of ['reject', 'drop'] as const) {
    assert.equal(holderAfter(a, PERSON, proposal('todo')), null, a);
    assert.equal(holderAfter(a, PERSON, proposal('doing')), AGENT.id, a);
  }
});

test('the proposal mark — set by proposing, taken off by every other move; the lane review only', () => {
  assert.equal(dropFromAfter('propose_drop', card('todo')), 'todo');
  assert.equal(dropFromAfter('propose_drop', card('doing', AGENT.id)), 'doing');
  for (const a of ['claim', 'submit', ...USER_ACTIONS] as const) assert.equal(dropFromAfter(a, proposal('doing')), null, a);
  assert.equal(isDropProposal(proposal('todo')), true);
  assert.equal(isDropProposal(card('review', AGENT.id)), false);
  assert.equal(isDropProposal({ lane: 'dropped', holder: null, dropFrom: 'todo' }), false);
});

test('note for a proposal — dropping it needs none (the agent gave the reason), keeping it does', () => {
  assert.equal(needsNote('drop', proposal('doing')), false);
  assert.equal(needsNote('reject', proposal('doing')), true);
  assert.equal(needsNote('drop', card('review', AGENT.id)), true, 'work that was submitted as finished');
  assert.equal(needsNote('drop', card('todo')), true);
  assert.equal(needsNote('approve', card('review', AGENT.id)), false);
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

// ─── Images (0053) ─────────────────────────────

const img = (id: string, by: string = AGENT.id): CardImage => ({ id, caption: null, by, at: '2026-12-25T00:00:00.000Z', width: 1, height: 1, mime: 'image/png' });

test('images — added once each, in order; a card takes only so many', () => {
  const v = planImages([img('a')], [{ id: 'b' }, { id: 'a' }, { id: 'b' }], [], AGENT);
  assert.ok(v.ok);
  assert.deepEqual([v.keep.map((i) => i.id), v.add.map((i) => i.id)], [['a'], ['b']]);
  const many = Array.from({ length: IMAGE_LIMITS.perCard }, (_, i) => img(`i${i}`));
  const over = planImages(many, [{ id: 'one-more' }], [], PERSON);
  assert.equal(over.ok ? null : over.error, 'too_many_images');
  assert.equal(planImages(many, [{ id: 'one-more' }], ['i0'], PERSON).ok, true, 'taking one off makes room');
});

test('images — an agent takes off only what it added itself; a person takes off any', () => {
  const card = [img('mine'), img('theirs', OTHER.id), img('shot', 'user')];
  const err = (remove: string[], who: Actor) => {
    const v = planImages(card, [], remove, who);
    return v.ok ? null : v.error;
  };
  assert.equal(err(['mine'], AGENT), null);
  assert.equal(err(['theirs'], AGENT), 'not_image_owner');
  assert.equal(err(['shot'], AGENT), 'not_image_owner');
  assert.equal(err(['mine', 'theirs', 'shot'], PERSON), null);
  assert.equal(err(['gone'], PERSON), 'image_not_on_card');
});

test('images — the shape of what a caller sends', () => {
  assert.deepEqual(checkImages([{ image_id: ' img_a ', caption: ' before ' }, { image_id: 'img_b' }]), { ok: true, value: [{ id: 'img_a', caption: 'before' }, { id: 'img_b', caption: null }] });
  for (const bad of ['img_a', ['img_a'], [{ caption: 'x' }], [{ image_id: '' }]]) assert.equal((checkImages(bad) as { error: string }).error, 'invalid_field', JSON.stringify(bad));
  assert.equal((checkImages([{ image_id: 'a', caption: 'x'.repeat(IMAGE_LIMITS.caption + 1) }]) as { error: string }).error, 'field_too_long');
});

test('images — an agent chooses when it raises or hands in a card; a person is not asked', () => {
  const ask = (action: Parameters<typeof checkImageChoice>[0], who: Actor, images?: unknown) => {
    const v = checkImageChoice(action, who, images);
    return v.ok ? null : v.error;
  };
  for (const action of ['create', 'submit', 'propose_drop'] as const) {
    assert.deepEqual([ask(action, AGENT), ask(action, AGENT, null), ask(action, AGENT, [])], ['images_required', 'images_required', 'images_required'], action);
    assert.deepEqual([ask(action, AGENT, NO_IMAGES), ask(action, AGENT, [{ image_id: 'a' }])], [null, null], action);
  }
  assert.equal(ask('update', AGENT), null);
  assert.equal(ask('create', PERSON), null);
  assert.deepEqual(checkImages(NO_IMAGES), { ok: true, value: [] });
});

// ─── Boards (plan v4) ─────────────────────────────

const board = (owner: string, participants: string[], archived = false): BoardState => ({ owner, archived, participants: new Set(participants) });
const err = (v: { ok: true } | { ok: false; error: string }) => (v.ok ? null : v.error);

test('board participants — only participants raise and claim; the holder keeps working after removal', () => {
  const b = board('kb-p-a', ['kb-p-a']);
  assert.equal(err(decideCardOnBoard('create', OTHER, b)), 'not_board_participant');
  assert.equal(err(decideCardOnBoard('claim', OTHER, b)), 'not_board_participant');
  assert.equal(err(decideCardOnBoard('create', AGENT, b)), null);
  assert.equal(err(decideCardOnBoard('claim', AGENT, b)), null);
  // update · release · submit stay with the holder (decideMove), whatever the board's participants
  for (const a of ['update', 'release', 'submit'] as const) assert.equal(err(decideCardOnBoard(a, OTHER, b)), null, a);
  // proposing a drop: of a card nobody holds, participants only · of a card in doing, its holder (decideMove)
  assert.equal(err(decideCardOnBoard('propose_drop', OTHER, b, 'todo')), 'not_board_participant');
  assert.equal(err(decideCardOnBoard('propose_drop', AGENT, b, 'todo')), null);
  assert.equal(err(decideCardOnBoard('propose_drop', OTHER, b, 'doing')), null);
  // a person is not a participant and does not need to be
  for (const a of ['create', ...USER_ACTIONS] as const) assert.equal(err(decideCardOnBoard(a, PERSON, b)), null, a);
});

test('archived board — read only: no card is raised or moved, and only a person takes it out', () => {
  const b = board('kb-p-a', ['kb-p-a'], true);
  for (const a of ['create', 'claim', 'update', 'release', 'submit', 'propose_drop'] as const) assert.equal(err(decideCardOnBoard(a, AGENT, b, 'todo')), 'board_archived', a);
  for (const a of USER_ACTIONS) assert.equal(err(decideCardOnBoard(a, PERSON, b)), 'board_archived', a);
  assert.equal(err(decideBoard('manage', AGENT, b)), 'board_archived');
  assert.equal(err(decideBoard('archive', PERSON, b)), 'board_archived');
  assert.equal(err(decideBoard('unarchive', AGENT, b)), 'person_only');
  assert.equal(err(decideBoard('unarchive', PERSON, b)), null);
  assert.equal(err(decideBoard('unarchive', PERSON, board('kb-p-a', ['kb-p-a']))), 'board_not_archived');
});

test('board owner — only the owner agent (or a person) manages or archives; archive waits for doing and review', () => {
  const b = board('kb-p-a', ['kb-p-a', 'kb-p-b']);
  assert.equal(err(decideBoard('manage', OTHER, b)), 'not_board_owner');
  assert.equal(err(decideBoard('archive', OTHER, b)), 'not_board_owner');
  assert.equal(err(decideBoard('manage', AGENT, b)), null);
  assert.equal(err(decideBoard('manage', PERSON, b)), null);
  assert.equal(err(decideBoard('manage', AGENT, board('user', ['kb-p-a']))), 'not_board_owner');
  assert.equal(err(decideBoard('archive', AGENT, b, { doing: 1, review: 0 })), 'board_busy');
  assert.equal(err(decideBoard('archive', PERSON, b, { doing: 0, review: 2 })), 'board_busy');
  assert.equal(err(decideBoard('archive', AGENT, b, { doing: 0, review: 0 })), null);
});

test('planMembers — skips what is already so, never removes the owner, refuses one agent on both sides', () => {
  const b = board('kb-p-a', ['kb-p-a', 'kb-p-b']);
  assert.deepEqual(planMembers(b, ['kb-p-b', 'kb-p-c', 'kb-p-c'], ['kb-p-z']), { ok: true, add: ['kb-p-c'], remove: [] });
  assert.deepEqual(planMembers(b, [], ['kb-p-b']), { ok: true, add: [], remove: ['kb-p-b'] });
  assert.equal(err(planMembers(b, [], ['kb-p-a'])), 'cannot_remove_owner');
  assert.equal(err(planMembers(b, ['kb-p-c'], ['kb-p-c'])), 'invalid_field');
});

test('board WIP — doing counts per agent across every board, review counts on the board', () => {
  const here = [card('doing', 'kb-p-a'), card('doing', 'kb-p-a'), ...Array.from({ length: 11 }, () => card('review', 'kb-p-b'))];
  const there = [card('doing', 'kb-p-a'), card('doing', 'kb-p-a'), card('review', 'kb-p-b')];
  assert.deepEqual(boardWip([...here, ...there], here), { doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: 11 });
  assert.deepEqual(boardWip([...here, ...there], there), { doingOver: [{ agent: 'kb-p-a', count: 4 }], reviewOver: null });
});
