// Workspace picker — pure (../src/nav/workspacePickerView.ts · kanban plan v4 M10): one row per workspace with its open
// boards and cards to decide, a search shows every match, the Kanban tab folds the workspaces without a board, ↑ ↓ wrap.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { moveActive, pickerRows, splitRows, totalsOf, type PickerBoard } from '../src/nav/workspacePickerView';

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

