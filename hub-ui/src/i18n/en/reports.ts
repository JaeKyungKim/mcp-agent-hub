// English dictionary — Reports tab (components/reports/*)
// Status names · meanings · banner notices come from the server status table (GET /reports/status-states) — not here.
import type { Dict } from '..';
import { pl } from './plural';

export const reports: Dict['reports'] = {
  cards: {
    loadFail: 'Failed to load reports',
    unknownSource: 'Unknown source',
    loading: 'Loading…',
    empty: 'No reports in this workspace yet. (Agents register them with {tool})',
    project: 'Project',
    all: 'All',
    favOnlyTitle: 'Show favorite reports only',
    favOnly: '★ Favorites only',
    stalled: 'Stalled?',
    stalledTitle: (days) =>
      `Draft, awaiting decision or on hold with no new version for over ${days} ${pl(days, 'day', 'days')}, or past the on-hold review date`,
    hidden: 'Hidden',
    hiddenTitle: (labels) => `${labels} — left out of the default list (their links always open)`,
    hiddenFallback: 'Closed·transferred·superseded·discarded·retracted',
    searchPlaceholder: 'Search title · name…',
    clearSearch: 'Clear search',
    shownCount: '{n} shown',
    projectFilter: (name) => ` · Project ${name}`,
    category: 'Category',
    categoryFilter: (label) => ` · Category ${label}`,
    categoryTitle: (template) => `Category — default of template ${template}`,
    categoryChosenTitle: (template) => `Category — picked by a person (instead of the default of template ${template})`,
    categoryEditTitle: 'Change the category — people only, on the dashboard (agents set it with the template)',
    categoryClear: 'Back to template default',
    categoryClearTitle: 'Clear the picked value — it follows the template default again',
    favFilter: ' · Favorites only',
    queryFilter: (q) => ` · Search “${q}”`,
    noMatch: 'No reports match {q}.',
    noneInView: (label) => `No “${label}” reports.`,
    noFavorites: 'No favorites yet — press ☆ on a card to pin it.',
    noneToShow: 'No reports to show.',
    unfav: 'Remove from favorites',
    pinFav: 'Pin to favorites (top of the list)',
    editStatusTitle:
      'Change status — draft·awaiting decision·on hold·confirmed·closed·transferred·superseded·discarded·retracted',
    statusButton: 'Status',
    stalledBadgeTitle: 'No new version for a long time',
    reviewOverdue: 'Review overdue',
    projectTitle: (project) => `Project: ${project}`,
    versionsTitle: (n) => `${n} ${pl(n, 'version', 'versions')} — showing the latest`,
    targetPart: (target) => `Target: ${target}`,
    deciderPart: (decider) => `Decider: ${decider}`,
    hiddenView: 'Hidden (closed·transferred·superseded·discarded·retracted)',
  },
  statusBits: {
    user: 'User',
    setAt: (who, reportId) => `${who} · version #${reportId}`,
    saveFail: 'Could not save',
    state: 'Status',
    clearTitle: 'Clear status — back to in progress',
    clear: 'Clear status',
    cancel: 'Cancel',
    save: 'Save',
  },
  statusView: {
    fieldLabel: {
      reason: 'Reason',
      target: 'Target',
      decider: 'Decider',
      review_at: 'Review on',
    },
    fieldPlaceholder: {
      reason: 'Why this status',
      target:
        'Transferred = anywhere (entry #·doc path) · Superseded = a report name in this workspace',
      decider: "'user' or a role·agent ID",
      review_at: 'YYYY-MM-DD',
    },
  },
  versions: {
    head: (count, milestones) =>
      `${count} ${pl(count, 'version', 'versions')} · {star} ${milestones} ${pl(milestones, 'milestone', 'milestones')} — {name}`,
    headNote:
      ' · each registration under the same name adds a version; old versions stay as they were',
    latest: 'Latest',
    noTag: 'No tag',
    stale:
      '⚠️ {current} — you are viewing an old version (latest is {latest}). Downloading saves this version.',
    toLatest: 'Go to latest',
  },
  view: {
    loadFail: 'Could not load the report.',
    versionsTitle: (n) =>
      `${n} ${pl(n, 'version', 'versions')} — each registration under the same name adds one`,
    versionsButton: (n) => `🕘 Versions ${n}`,
    download: '⬇ Download HTML',
    navFold: '◀ Contents',
    navOpen: '☰ Contents',
    navFoldTitle: 'Hide the contents on the left — this browser remembers it',
    navOpenTitle: 'Show the contents on the left',
    loading: 'Loading…',
  },
  kanban: {
    chip: (n: number) => `Kanban ${n}`,
    chipTitle: 'The live status report of each kanban board of this workspace — pick a board; it is drawn again each time it opens (never stored · cannot be edited)',
    boardsHint: 'Pick a board to open its live status report — never stored, drawn again each time it opens.',
    openReport: (name) => `Open the status report of ${name}`,
    crumb: 'Kanban status',
    at: (time: string) => `As of ${time}`,
    readOnly: 'Read only',
    readOnlyTitle: 'A report that is never stored has no status, version history or category — cards change only on the Kanban tab',
    openBoard: 'Open on the Kanban tab',
    loadFail: 'Could not load the kanban report.',
  },
  list: {
    truncated: (shown, total, older) =>
      `Showing only the newest ${shown} of ${total}. Older items (${older}) are not in this list, the chip counts or search — their links always open.`,
  },
  blocks: {
    imageMissing: 'Could not load the image',
    mermaidNewBuild: 'A new dashboard version is out, so this diagram could not load — reload to see it.',
    reload: 'Reload',
    mermaidSource: 'Show diagram source',
    mermaidParseError: 'Diagram source error',
  },
};
