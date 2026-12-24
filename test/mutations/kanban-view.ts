// Kanban tab — which buttons a card gets (approve · reject only in review, unstall only when stalled), which moves need a
// note, and which addresses open a card. The server decides the moves (src/kanban/rules.ts · bundle kanban); these keep the
// screen from offering a button the server would refuse, or none where it would allow one.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/kanban/kanbanView.ts';

export default {
  about: 'Kanban tab — buttons per card, notes required, the card address',
  tests: ['hub-ui/test/kanban-view.test.ts'],
  mutations: [
    {
      id: 'KV1',
      name: 'approve · reject offered in every lane',
      edits: [{ file: V, from: "    decide: c.lane === 'review',", to: '    decide: true,' }],
      expect: [/decide \(approve · reject\) only in review/],
    },
    {
      id: 'KV2',
      name: 'reject without a note',
      edits: [{ file: V, from: "  action === 'reject' || action === 'drop' || action === 'reopen';", to: "  action === 'drop' || action === 'reopen';" }],
      expect: [/a note is needed for reject/],
    },
    {
      id: 'KV3',
      name: 'unstall offered for any doing card',
      edits: [{ file: V, from: "    unstall: c.lane === 'doing' && c.stalled,", to: "    unstall: c.lane === 'doing'," }],
      expect: [/unstall only for a stalled doing card/],
    },
    {
      id: 'KV4',
      name: 'another tab’s address opens a card',
      edits: [{ file: V, from: 'const m = /^#\\/kanban\\/([1-9]\\d{0,15})(?:[/?#]|$)/.exec(hash);', to: 'const m = /^#\\/\\w+\\/([1-9]\\d{0,15})(?:[/?#]|$)/.exec(hash);' }],
      expect: [/anything else does not/],
    },
    {
      id: 'KV5',
      name: 'the drop reason of a closed card sent from the reopen box',
      edits: [{ file: V, from: "  return lane === 'review' ? 'decide' : 'drop';", to: "  return lane === 'review' ? 'decide' : 'reopen';" }],
      expect: [/each move sends its own box/],
    },
    {
      id: 'KV6',
      name: 'unstall sends the text typed for a drop',
      edits: [{ file: V, from: "  if (action === 'unstall') return null;", to: "  if (action === 'unstall') return 'drop';" }],
      expect: [/each move sends its own box/],
    },
  ],
} satisfies MutationBundle;
