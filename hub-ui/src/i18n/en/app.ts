// English dictionary — app header (App.tsx) · shared hooks (hooks/*)
import type { Dict } from '..';

export const app: Dict['app'] = {
  hubDown: 'Cannot reach the hub — reconnecting…',
  flowFail: 'Failed to load data',
  noWorkspace: '— none —',
  refresh: 'Refresh',
  fetchFail: 'Failed to load',
  picker: {
    label: 'Workspace',
    open: (name) => `Pick a workspace — now ${name}`,
    search: 'Find a workspace',
    all: 'Every workspace',
    none: '— none —',
    boards: (n) => `${n} board${n === 1 ? '' : 's'}`,
    review: (n) => `${n} to decide`,
    folded: (n) => `${n} workspace${n === 1 ? '' : 's'} without a board`,
    noMatch: 'No workspace matches',
    list: 'Workspaces',
  },
};
