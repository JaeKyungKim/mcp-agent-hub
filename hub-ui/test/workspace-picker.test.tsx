// Workspace picker drawn (../src/nav/WorkspacePicker.tsx — kanban plan v4 M10): the options in order and the open list.
// JSX, so outside the mutation runner — rows, search, folding and keys are in workspace-picker-view.test.ts (with a bundle).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { pickerOptions, pickerRows, type PickerBoard } from '../src/nav/workspacePickerView';
import { PickerList, WorkspacePicker } from '../src/nav/WorkspacePicker';

const board = (workspace: string, review = 0, stalledCount = 0, archived = false): PickerBoard => ({ workspace, archived, counts: { review }, stalledCount });
const WS = ['zeta', 'alpha', 'mcp_hub', 'orchard'];
const BOARDS = [board('mcp_hub', 1), board('mcp_hub', 2, 1), board('orchard'), board('alpha', 5, 0, true)];
const noop = () => {};

describe('drawn', () => {
  const rows = pickerRows(WS, BOARDS);
  test('options: "every workspace" first on the Kanban tab, never with a search; folded rows join once unfolded', () => {
    assert.deepEqual(pickerOptions(rows, '', 'kanban', false).map((r) => r?.id ?? '*'), ['*', 'mcp_hub', 'orchard']);
    assert.deepEqual(pickerOptions(rows, '', 'kanban', true).map((r) => r?.id ?? '*'), ['*', 'mcp_hub', 'orchard', 'alpha', 'zeta']);
    assert.deepEqual(pickerOptions(rows, 'or', 'kanban', false).map((r) => r?.id ?? '*'), ['orchard']);
    assert.deepEqual(pickerOptions(rows, '', 'flow', false).map((r) => r?.id ?? '*'), ['alpha', 'mcp_hub', 'orchard', 'zeta']);
  });
  const list = (over: Partial<Parameters<typeof PickerList>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(PickerList, {
        listId: 'p',
        rows,
        query: '',
        mode: 'kanban',
        unfold: false,
        active: -1,
        value: 'mcp_hub',
        all: false,
        onPick: noop,
        onActive: noop,
        onUnfold: noop,
        ...over,
      }),
    );
  test('Kanban list — every workspace with totals, boards and cards to decide, the folded line', () => {
    const h = list();
    assert.ok(h.indexOf('전체 워크스페이스') < h.indexOf('mcp_hub'), '"every workspace" comes first');
    for (const s of ['보드 3', '결정 대기 3', '보드 2', '보드 1', '보드 없는 워크스페이스 2']) assert.ok(h.includes(s), s);
    assert.ok(!h.includes('data-picker-row="zeta"'), 'folded until unfolded');
    assert.match(h, /aria-selected="true"[^>]*data-picker-row="mcp_hub"/);
  });
  test('"every workspace" chosen marks that row, not the workspace', () => {
    const h = list({ all: true });
    assert.match(h, /aria-selected="true"[^>]*data-picker-row=""/);
    assert.doesNotMatch(h, /aria-selected="true"[^>]*data-picker-row="mcp_hub"/);
  });
  test('Flow list — names only, no counts, no folding', () => {
    const h = list({ mode: 'flow' });
    assert.ok(!h.includes('보드 ') && !h.includes('전체 워크스페이스'));
    assert.ok(h.includes('data-picker-row="zeta"'));
  });
  test('Scenarios list — every workspace first with the sum, how many each has, the others folded', () => {
    const scenarios = ['orchard', 'mcp_hub', 'orchard'].map((workspace) => ({ workspace, archivedAt: null }));
    const h = list({ mode: 'scenarios', rows: pickerRows(WS, null, scenarios), all: true });
    assert.deepEqual([...h.matchAll(/data-picker-row="([^"]*)"[^>]*><span[^>]*>([^<]*)<\/span><span[^>]*>([^<]*)</g)].map((m) => [m[1], m[2], m[3]]), [
      ['', '전체 워크스페이스', '3편'],
      ['mcp_hub', 'mcp_hub', '1편'],
      ['orchard', 'orchard', '2편'],
    ]);
    assert.ok(h.includes('시나리오 없는 워크스페이스 2') && !h.includes('보드'));
    const early = list({ mode: 'scenarios', rows: pickerRows(WS, null, null) });
    assert.ok(early.includes('data-picker-row="zeta"') && !early.includes('편<') && !early.includes('없는 워크스페이스'), 'not counted yet');
  });
  test('a search with no match says so', () => {
    assert.ok(list({ query: 'nothing-like-it' }).includes('맞는 워크스페이스가 없습니다'));
  });
  test('closed — the button names the current choice', () => {
    const h = renderToStaticMarkup(createElement(WorkspacePicker, { mode: 'kanban', value: 'mcp_hub', all: true, workspaces: WS, boards: BOARDS, onPick: noop }));
    assert.ok(h.includes('aria-haspopup="listbox"') && h.includes('aria-expanded="false"'));
    assert.ok(h.includes('전체 워크스페이스'));
    const scenarios = renderToStaticMarkup(createElement(WorkspacePicker, { mode: 'scenarios', value: 'mcp_hub', all: true, workspaces: WS, boards: null, scenarios: [], onPick: noop }));
    assert.ok(scenarios.includes('전체 워크스페이스') && !scenarios.includes('mcp_hub'));
    const flow = renderToStaticMarkup(createElement(WorkspacePicker, { mode: 'flow', value: 'mcp_hub', all: true, workspaces: WS, boards: null, onPick: noop }));
    assert.ok(flow.includes('mcp_hub') && !flow.includes('전체 워크스페이스'), 'Flow ignores "every workspace"');
  });
});
