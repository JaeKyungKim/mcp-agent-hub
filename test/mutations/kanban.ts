// Kanban gates — a person decides (no agent approve · reject · drop), only the holder works a card, notes are required
// where the plan says so, outages do not count toward a stall, and a reject reaches the holder.
import type { MutationBundle } from './types';

const R = 'src/kanban/rules.ts';
const S = 'src/kanban/store.ts';

export default {
  about: 'Kanban — person-only decisions, holder-only work, required notes, stall uptime, reject notice',
  tests: ['test/kanban-rules.test.ts', 'test/kanban.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: 'an agent may approve · reject · drop',
      edits: [{ file: R, from: "if (forUser && actor.kind !== 'user')", to: 'if (false)' }],
      expect: [/person only/],
    },
    {
      id: 'K2',
      name: 'anyone may update · release · submit a card someone else holds',
      edits: [{ file: R, from: 'if (card.holder !== actor.id)', to: 'if (false)' }],
      expect: [/not_card_holder/],
    },
    {
      id: 'K3',
      name: 'reject · drop · reopen without a note',
      edits: [{ file: R, from: "new Set(['reject', 'drop', 'reopen'])", to: 'new Set([])' }],
      expect: [/note required/, /reject notice/],
    },
    {
      id: 'K4',
      name: 'hub outages count toward a stall',
      edits: [{ file: R, from: 'if (b > a) down += b - a;', to: '' }],
      expect: [/outage time does not count/],
    },
    {
      id: 'K5',
      name: 'a rejected card sends no notice to its holder',
      edits: [{ file: S, from: "if (action === 'reject' && r.holder) {", to: 'if (false) {' }],
      expect: [/reject notice/],
    },
  ],
} satisfies MutationBundle;
