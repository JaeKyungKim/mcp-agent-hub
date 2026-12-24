// Kanban tab — which buttons a card gets (approve · reject only in review, unstall only when stalled), which moves need a
// note and that each sends its own, which lane a board opens on, and which addresses open a card. The server decides the moves (src/kanban/rules.ts · bundle kanban); these keep the
// screen from offering a button the server would refuse, or none where it would allow one.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/kanban/kanbanView.ts';

export default {
  about: 'Kanban tab — buttons per card, notes required and kept apart, the first lane, tags, the card address',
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
      name: 'every move sends the text of the reject box',
      edits: [{ file: V, from: "? '' : notes[action].trim());", to: "? '' : notes.reject.trim());" }],
      expect: [/each move sends the text typed for it/],
    },
    {
      id: 'KV6',
      name: 'a board opens on To do although cards wait for a person',
      edits: [{ file: V, from: "return (['review', 'todo', 'doing', 'done'] as const)", to: "return (['todo', 'review', 'doing', 'done'] as const)" }],
      expect: [/a board opens on what waits for a person/],
    },
    {
      id: 'KV7',
      name: 'a tag filter matches the word anywhere in a title',
      edits: [{ file: V, from: '!splitTitle(c.title).tags.includes(f.who.slice(4))', to: '!c.title.includes(f.who.slice(4))' }],
      expect: [/who — an agent on the card, or a tag/],
    },
    {
      id: 'KV8',
      name: 'the next card is the one just decided',
      edits: [{ file: V, from: "cards.filter((c) => c.lane === 'review' && c.id !== current);", to: "cards.filter((c) => c.lane === 'review');" }],
      expect: [/the next card/],
    },
  ],
} satisfies MutationBundle;
