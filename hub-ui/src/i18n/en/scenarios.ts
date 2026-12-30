// English dictionary — the Scenarios tab (components/scenarios/*)
import type { Dict } from '..';
import { pl } from './plural';

export const scenarios: Dict['scenarios'] = {
  title: 'Scenarios',
  loading: 'Loading…',
  pageFail: 'This page could not be loaded.',
  retry: 'Try again',
  game: 'Game',
  app: 'Web app',
  device: { hub: 'hub frame', phone: 'phone', window: 'empty window' },
  version: (n) => `Version ${n}`,
  list: {
    lead: 'Games and web apps that agents have written, run right here.',
    count: (n) => `${n} ${pl(n, 'scenario', 'scenarios')}`,
    open: (title) => `Open ${title}`,
    scenes: (n) => `${n} ${pl(n, 'scene', 'scenes')}`,
    screens: (n) => `${n} ${pl(n, 'screen', 'screens')}`,
    objects: (n) => `${n} ${pl(n, 'object', 'objects')}`,
    empty: 'This workspace has no scenarios yet. Ask an agent to make a game or a web app as a scenario, and it appears here as soon as it is saved. Until then you can run the samples below.',
    noWorkspace: 'The hub has no agents yet. Once an agent joins and saves a scenario, it appears here. Until then you can run the samples below.',
    loadFail: 'The list of scenarios could not be loaded. It is loaded again as soon as the hub can be reached.',
    archived: (n) => `${n} archived`,
    archivedTag: 'Archived',
    samples: (n) => `${n} ${pl(n, 'sample', 'samples')}`,
    samplesNote: 'They come with the dashboard and are not stored in the hub.',
    sampleTag: 'Sample',
    sampleBy: 'Comes with the dashboard',
  },
  demo: {
    none: 'No demo',
    through: (secs) => `Demo runs to the end · ${secs} s`,
    throughTaps: (n) => `Demo runs to the end · ${n} ${pl(n, 'tap', 'taps')}`,
    stopped: (at, cmd, why) => `Demo stops at line ${at} ${cmd} — ${why}`,
    stoppedAtEnd: (why) => `Demo does not reach its goal — ${why}`,
  },
  head: {
    back: 'All scenarios',
    notThere: 'This scenario could not be opened. It may have another name or be in another workspace — check the workspace in the top bar.',
    versions: 'Pick a version',
    archive: 'Archive',
    unarchive: 'Take out of the archive',
    archiveFail: 'That did not work. Try again in a moment.',
    newer: (n) => `Version ${n} is out. What you have open was left as it is.`,
    older: (n, now) => `This is version ${n}. The current one is version ${now}.`,
    openNewest: 'Open the current version',
  },
  frame: {
    menu: 'Menu inside the scenario',
    close: 'Close',
    check: 'Done',
  },
};
