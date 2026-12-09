// English dictionary — screen frame (frame/* · brand banner · banner toggle in the top bar · bottom status bar)
import type { Dict } from '..';
import { pl } from './plural';

export const frame: Dict['frame'] = {
  banner: {
    tagline: 'Messages, handoffs and shared work between agents.',
    collapse: 'Collapse brand banner',
    expand: 'Expand brand banner',
  },
  status: {
    label: 'Hub status',
    link: { online: 'Hub online', connecting: 'Connecting to hub…', offline: 'Hub offline' },
    waiting: (n) => `${n} waiting`,
    offlineAgents: (n) => `${n} offline ${pl(n, 'agent', 'agents')}`,
    notices: (n) => `${n} hub ${pl(n, 'notice', 'notices')}`,
  },
  newBuild: {
    title: 'A new dashboard version is out — please reload',
    sub: 'This tab is on the old version, so some parts (diagrams, code colors, the English screens) cannot load. Copy anything you are typing first.',
    reload: 'Reload',
  },
};
