// Kanban boards on the dashboard (plan v4 · step 2d) — the board list keeps archived boards apart, a participant change never
// drops the owner agent, a board address carries the open card, a report address carries its board, the workspace picker
// counts open boards only and a search shows the workspaces the Kanban tab folds; the list's states, chips and order. The same
// picker on the Scenarios tab counts the scenarios in use and folds only the workspaces it knows to have none.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/kanban/kanbanView.ts';
const P = 'hub-ui/src/nav/workspacePickerView.ts';
const M = 'hub-ui/src/nav/menu.ts';

export default {
  about: 'Kanban boards on the dashboard — archived apart, owner stays, card in the address · the workspace picker: counts, folding and search, also for scenarios',
  tests: ['hub-ui/test/kanban-view.test.ts', 'hub-ui/test/workspace-picker-view.test.ts', 'hub-ui/test/nav-menu.test.ts'],
  mutations: [
    {
      id: 'KBV1',
      name: 'archived boards mixed into the open ones',
      edits: [{ file: V, from: 'byWorkspace(boards, workspace, (b) => b.archived)', to: 'byWorkspace(boards, workspace, () => false)' }],
      expect: [/archived apart/],
    },
    {
      id: 'KBV2',
      name: 'a participant change drops the owner agent',
      edits: [{ file: V, from: "  if (owner !== 'user') want.add(owner);\n", to: '' }],
      expect: [/owner agent always stays/],
    },
    {
      id: 'KBV3',
      name: 'a board address loses its open card',
      edits: [{ file: V, from: 'return { kind: \'board\', workspace, board, card: positive(m[3]) };', to: "return { kind: 'board', workspace, board, card: null };" }],
      expect: [/a card on it/, /hashForBoard and kanbanRoute agree/],
    },
    {
      id: 'KBV4',
      name: 'the picker counts archived boards',
      edits: [{ file: P, from: '    if (b.archived) continue;\n', to: '' }],
      expect: [/open boards only/],
    },
    {
      id: 'KBV5',
      name: 'a search does not show folded workspaces',
      edits: [{ file: P, from: "  if (mode === 'flow' || q) return { shown: hits, folded: [] };", to: "  if (mode === 'flow') return { shown: hits, folded: [] };" }],
      expect: [/a search shows every match/],
    },
    {
      id: 'KBV6',
      name: 'a report address loses its board',
      edits: [{ file: M, from: "  return workspace ? { workspace, board: board !== null && Number.isSafeInteger(board) ? board : null } : null;", to: '  return workspace ? { workspace, board: null } : null;' }],
      expect: [/round trip, on the Reports tab/],
    },
    {
      id: 'KBV7',
      name: 'an empty board counts as finished',
      edits: [{ file: V, from: 'if (b.progress.total > 0 && b.progress.done === b.progress.total)', to: 'if (b.progress.done === b.progress.total)' }],
      expect: [/the state of a board/],
    },
    {
      id: 'KBV8',
      name: 'the chips ignore the search',
      edits: [{ file: V, from: 'pool.filter((b) => inPick(b, k)).length', to: 'open.filter((b) => inPick(b, k)).length' }],
      expect: [/chips count what the search leaves/],
    },
    {
      id: 'KBV9',
      name: 'archived boards show under every chip',
      edits: [{ file: V, from: "archived: view.pick === 'all' ? archived.filter(found) : [],", to: 'archived: archived.filter(found),' }],
      expect: [/archived boards follow the search/],
    },
    {
      id: 'KBV10',
      name: 'a board with a stalled card does not come first',
      edits: [{ file: V, from: 'const waitingOf = (b: BoardSummary) => b.counts.review + b.stalledCount;', to: 'const waitingOf = (b: BoardSummary) => b.counts.review;' }],
      expect: [/order — what waits for a person first/],
    },
    {
      id: 'KBV11',
      name: 'the picker counts archived scenarios',
      edits: [{ file: P, from: '      if (s.archivedAt !== null) continue;\n', to: '' }],
      expect: [/how many scenarios it has/],
    },
    {
      id: 'KBV12',
      name: 'before the scenarios are here every workspace is said to have none',
      edits: [{ file: P, from: "mode === 'scenarios' ? row.scenarios : undefined", to: "mode === 'scenarios' ? (row.scenarios ?? 0) : undefined" }],
      expect: [/while they have not been counted/],
    },
    {
      id: 'KBV13',
      name: 'the Scenarios tab does not offer every workspace',
      edits: [{ file: P, from: "const withAll = mode !== 'flow' && !query.trim();", to: "const withAll = mode === 'kanban' && !query.trim();" }],
      expect: [/"every workspace" comes first/],
    },
  ],
} satisfies MutationBundle;
