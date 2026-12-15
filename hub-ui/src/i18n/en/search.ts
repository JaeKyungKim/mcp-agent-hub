// English dictionary — Search tab (components/search/*)
// Index names (context · reports · feature_guides …) are the server's code names, inserted as-is.
import type { Dict } from '..';
import { pl } from './plural';

export const search: Dict['search'] = {
  page: {
    searchFail: 'Search failed',
    inputLabel: 'Search by content',
    placeholder: 'Search by content — find a document by what it says when you forget its title',
    anyWorkspace: '— Workspace —',
    all: 'All',
    searching: 'Searching…',
    search: 'Search',
    indexMissing: '⛔ Search is unavailable — this is not “0 results”',
    idle: 'The index covers {scope} (messages only when you pick a workspace). This search {not} feature_guides·tech.',
    idleScope: 'context + reports + messages + entries',
    idleNot: 'does not look at',
  },
  results: {
    kindLabel: { context: 'Context', report: 'Report' },
    scopeAll: 'Scope: all',
    scopeWorkspace: 'Scope: workspace',
    open: 'Open',
  },
  format: {
    report: (id, ref) => `Report #${id} · ${ref}`,
    message: (id, workspace) => `Message #${id} · ${workspace}`,
    entry: (id, workspace) => `Entry #${id} · ${workspace}`,
    context: (ref, item) => `Context ${ref} · ${item}`,
    noneBase: (searched, notIndexed) =>
      `Not in this index (${searched}). Not searched: ${notIndexed}`,
    noneElsewhere: (base, elsewhere) =>
      `${base} — but other workspaces have ${elsewhere} ${pl(elsewhere, 'hit', 'hits')}.`,
    noneHint: (base) =>
      `${base} — before concluding it isn't there, widen the scope to all or try a prefix search (word*).`,
    someElsewhere: (total, elsewhere) =>
      `${total} ${pl(total, 'hit', 'hits')}. ${elsewhere} more in other workspaces — try widening the scope to all.`,
    some: (total, notIndexed) =>
      `${total} ${pl(total, 'hit', 'hits')}. Not searched: ${notIndexed}`,
    queryUsed: (query) => `Query actually run: ${query}`,
  },
};
