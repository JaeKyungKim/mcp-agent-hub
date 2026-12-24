// English dictionary — menu · top bar · phone bar (nav/*)
import type { Dict } from '..';

export const nav: Dict['nav'] = {
  label: {
    flow: 'Flow',
    kanban: 'Kanban',
    explorer: 'Explorer',
    reports: 'Reports',
    files: 'Files',
    guides: 'Guides',
    machines: 'Machines',
    tech: 'Tech',
    tools: 'Tools',
    admin: 'Admin',
    news: 'News',
    devices: 'Devices',
    search: 'Search',
  },
  group: { workspace: 'Workspace', hub: 'Hub-wide' },
  pinned: 'Pinned',
  other: 'Other',
  menu: 'Menu',
  allMenus: 'All menus',
  more: 'More',
  waitingTitle: 'New browsers waiting for approval',
  waitingSr: 'Waiting for approval ',
  reviewTitle: 'Cards in review — your turn to decide',
  reviewSr: 'In review ',
  newsDot: 'Unread news',
  search: 'Search',
  searchTitle: 'Search (Ctrl K)',
  langSwitch: (name) => `Display language — ${name}`,
};
