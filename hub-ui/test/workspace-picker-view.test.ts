// Workspace picker — pure (../src/nav/workspacePickerView.ts · kanban plan v4 M10): one row per workspace with its open
// boards and cards to decide, or on the Scenarios tab with its scenarios, a search shows every match, both tabs fold the
// workspaces without any, ↑ ↓ wrap.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { countAll, countIn, moveActive, pickerOptions, pickerRows, splitRows, totalsOf, type PickerBoard, type PickerScenario } from '../src/nav/workspacePickerView';

const board = (workspace: string, review = 0, stalledCount = 0, archived = false): PickerBoard => ({ workspace, archived, counts: { review }, stalledCount });
const WS = ['zeta', 'alpha', 'mcp_hub', 'orchard'];
const BOARDS = [board('mcp_hub', 1), board('mcp_hub', 2, 1), board('orchard'), board('alpha', 5, 0, true)];

describe('rows and counts', () => {
  test('one row per workspace by name · open boards only (an archived board does not count)', () => {
    const rows = pickerRows(WS, BOARDS);
    assert.deepEqual(rows.map((r) => r.id), ['alpha', 'mcp_hub', 'orchard', 'zeta']);
    assert.deepEqual(rows.find((r) => r.id === 'mcp_hub'), { id: 'mcp_hub', boards: 2, review: 3, stalled: 1 });
    assert.deepEqual(rows.find((r) => r.id === 'alpha'), { id: 'alpha', boards: 0, review: 0, stalled: 0 });
    assert.deepEqual(totalsOf(rows), { boards: 3, review: 3 });
  });
  test('a board of a workspace the list does not have yet still gets a row', () => {
    assert.ok(pickerRows(['a'], [board('b', 1)]).some((r) => r.id === 'b' && r.review === 1));
  });
  test('Flow mode has no board numbers', () => {
    assert.ok(pickerRows(WS, null).every((r) => r.boards === 0 && r.review === 0));
  });
});

describe('search and folding', () => {
  const rows = pickerRows(WS, BOARDS);
  test('Kanban: workspaces without a board fold; a search shows every match, folded or not', () => {
    const plain = splitRows(rows, '', 'kanban');
    assert.deepEqual(plain.shown.map((r) => r.id), ['mcp_hub', 'orchard']);
    assert.deepEqual(plain.folded.map((r) => r.id), ['alpha', 'zeta']);
    const found = splitRows(rows, 'ZE', 'kanban');
    assert.deepEqual(found.shown.map((r) => r.id), ['zeta']);
    assert.deepEqual(found.folded, []);
  });
  test('Flow: nothing folds', () => {
    assert.deepEqual(splitRows(rows, '', 'flow').shown.map((r) => r.id), ['alpha', 'mcp_hub', 'orchard', 'zeta']);
  });
  test('↑ ↓ wrap around; nothing to move in an empty list', () => {
    assert.equal(moveActive(-1, 1, 3), 0);
    assert.equal(moveActive(-1, -1, 3), 2);
    assert.equal(moveActive(2, 1, 3), 0);
    assert.equal(moveActive(0, -1, 3), 2);
    assert.equal(moveActive(0, 1, 0), -1);
  });
});


describe('the Scenarios tab', () => {
  const of = (workspace: string, archivedAt: string | null = null): PickerScenario => ({ workspace, archivedAt });
  const SCENARIOS = [of('orchard'), of('mcp_hub'), of('orchard'), of('alpha', '2026-12-30T04:00:00.000Z'), of('new-one')];
  const rows = pickerRows(WS, null, SCENARIOS);
  test('each workspace says how many scenarios it has — not the archived ones; one the list does not have yet gets a row', () => {
    assert.deepEqual(rows.map((r) => [r.id, countIn(r, 'scenarios')]), [['alpha', 0], ['mcp_hub', 1], ['new-one', 1], ['orchard', 2], ['zeta', 0]]);
    assert.equal(countAll(rows, 'scenarios'), 4);
  });
  test('those without any fold, "every workspace" comes first; a search shows every match', () => {
    assert.deepEqual(pickerOptions(rows, '', 'scenarios', false).map((r) => r?.id ?? '*'), ['*', 'mcp_hub', 'new-one', 'orchard']);
    assert.deepEqual(splitRows(rows, '', 'scenarios').folded.map((r) => r.id), ['alpha', 'zeta']);
    assert.deepEqual(pickerOptions(rows, 'z', 'scenarios', false).map((r) => r?.id), ['zeta']);
  });
  test('while they have not been counted nothing is said to be empty', () => {
    const early = pickerRows(WS, null, null);
    assert.deepEqual([splitRows(early, '', 'scenarios').shown.length, splitRows(early, '', 'scenarios').folded.length], [WS.length, 0]);
    assert.deepEqual([countIn(early[0], 'scenarios'), countAll(early, 'scenarios')], [undefined, undefined]);
  });
  test('Flow counts nothing, and Kanban its boards', () => {
    assert.deepEqual([countIn(rows[1], 'flow'), countAll(rows, 'flow')], [undefined, undefined]);
    const kanban = pickerRows(WS, BOARDS);
    assert.deepEqual([countIn(kanban[1], 'kanban'), countAll(kanban, 'kanban')], [2, 3]);
  });
});
