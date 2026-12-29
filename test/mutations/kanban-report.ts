// Kanban report — the 14-day flow counts each day right (cards from before the window stay in the lanes · an approval
// counts only on its own day), the report reads one board only, and its numbers are the board's numbers.
import type { MutationBundle } from './types';

const RULES = 'src/kanban/rules.ts';
const STORE = 'src/kanban/store.ts';
const REPORT = 'src/kanban/report.ts';

export default {
  about: 'Kanban report — 14-day flow, one board, the board numbers',
  tests: ['test/kanban-report.test.ts'],
  mutations: [
    {
      id: 'KR1',
      name: 'cards from before the 14 days drop out of the lanes',
      edits: [{ file: RULES, from: '      if (e.to) lane.set(e.cardId, e.to);', to: '      if (e.to && e.at >= start) lane.set(e.cardId, e.to);' }],
      expect: [/daily flow/],
    },
    {
      id: 'KR2',
      name: 'an approval before the 14 days counts on the first day',
      edits: [
        {
          file: RULES,
          from: "      if (e.to === 'done' && e.from !== 'done' && !e.transfer && e.at >= start) approved += 1;",
          to: "      if (e.to === 'done' && e.from !== 'done' && !e.transfer) approved += 1;",
        },
      ],
      expect: [/daily flow/],
    },
    {
      id: 'KR3',
      name: 'the card list reads every workspace',
      edits: [{ file: STORE, from: '    .where(eq(kanbanCards.workspaceId, ws))\n', to: '' }],
      expect: [/one board only/],
    },
    {
      id: 'KR5',
      name: 'a report covers every board of the workspace',
      edits: [{ file: STORE, from: '  const b = loadBoard(ws, now, row.id);\n', to: '  const b = loadBoard(ws, now);\n' }],
      expect: [/one board only/],
    },
    {
      id: 'KR4',
      name: 'the report counts all cards without the dropped ones',
      edits: [
        {
          file: REPORT,
          from: '  const total = LANES.reduce((n, l) => n + f.counts[l], 0);',
          to: '  const total = LANES.reduce((n, l) => n + f.counts[l], 0) - f.counts.dropped;',
        },
      ],
      expect: [/same numbers as the board/],
    },
  ],
} satisfies MutationBundle;
