// Kanban boards on the dashboard (plan v4 · step 2d) — the board list keeps archived boards apart, a participant change never
// drops the owner agent, a board address carries the open card, a report address carries its board, the workspace picker
// counts open boards only and a search shows the workspaces the Kanban tab folds.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/kanban/kanbanView.ts';
const P = 'hub-ui/src/nav/workspacePickerView.ts';
const M = 'hub-ui/src/nav/menu.ts';

export default {
  about: 'Kanban boards on the dashboard — archived apart, owner stays, card in the address, picker counts and search',
  tests: ['hub-ui/test/kanban-view.test.ts', 'hub-ui/test/workspace-picker-view.test.ts', 'hub-ui/test/nav-menu.test.ts'],
  mutations: [
    {
      id: 'KBV1',
      name: 'archived boards mixed into the open ones',
      edits: [{ file: V, from: '    if (b.archived) {\n      archived.push(b);', to: '    if (false) {\n      archived.push(b);' }],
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
  ],
} satisfies MutationBundle;
