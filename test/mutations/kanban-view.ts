// Kanban tab — which buttons a card gets (approve · reject only in review, unstall only when stalled), which moves need a
// note and that each sends its own, which lane a board opens on, and which addresses open a card. The server decides the moves (src/kanban/rules.ts · bundle kanban); these keep the
// screen from offering a button the server would refuse, or none where it would allow one.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/kanban/kanbanView.ts';

export default {
  about: 'Kanban tab — buttons per card, drop proposals, notes required and kept apart, the first lane, tags, card numbers and addresses',
  tests: ['hub-ui/test/kanban-view.test.ts'],
  mutations: [
    {
      id: 'KV1',
      name: 'approve · reject offered in every lane',
      edits: [{ file: V, from: "    decide: c.lane === 'review' && !c.dropFrom,", to: '    decide: true,' }],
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
    {
      id: 'KV9',
      name: 'a drop proposal offers approve',
      edits: [{ file: V, from: "    decide: c.lane === 'review' && !c.dropFrom,", to: "    decide: c.lane === 'review'," }],
      expect: [/never approve/],
    },
    {
      id: 'KV10',
      name: 'any text with a number in it is a card number',
      edits: [{ file: V, from: '/^(?:#|k-?)?(\\d+)$/i.exec', to: '/(\\d+)/i.exec' }],
      expect: [/the number alone/],
    },
    {
      id: 'KV11',
      name: 'a card of this board is looked for elsewhere too',
      edits: [{ file: V, from: 'return no !== null && !cards.some((c) => c.id === no) ? no : null;', to: 'return no;' }],
      expect: [/looked for elsewhere/],
    },
    {
      id: 'KV12',
      name: 'a kept card reads as work sent back',
      edits: [{ file: V, from: "events[i].action === 'reject' && before?.action === 'propose_drop' ? 'keep' : events[i].action;", to: 'events[i].action;' }],
      expect: [/kept the card/],
    },
    {
      id: 'KV15',
      name: 'a card that asks to be dropped is marked as an approval request',
      edits: [{ file: V, from: "c.dropFrom ? 'drop' : 'approve');", to: "'approve');" }],
      expect: [/a drop proposal/],
    },
    {
      id: 'KV13',
      name: 'the next image stops at the end instead of going around',
      edits: [{ file: V, from: '(count > 0 ? (i + d + count) % count : 0)', to: '(i + d)' }],
      expect: [/go around the ends/],
    },
    {
      id: 'KV14',
      name: 'text pasted from an office program uploads its picture instead',
      edits: [{ file: 'hub-ui/src/components/kanban/cardUpload.ts', from: "if ((box === 'TEXTAREA' || box === 'INPUT') && data.getData('text/plain')) return [];", to: '' }],
      expect: [/stays text in a text box/],
    },
    {
      id: 'KV17',
      name: 'the board a card is on, and an archived one, are offered to move to',
      edits: [{ file: V, from: '  boards.filter((b) => !b.archived && b.id !== current)', to: '  [...boards]' }],
      expect: [/the boards to pick from/],
    },
    {
      id: 'KV16',
      name: 'a card that left the board on the screen does not say so',
      edits: [{ file: V, from: '  detail.board && detail.board.id !== onScreen ? detail.board : null;', to: '  null;' }],
      expect: [/on another board than the one on the screen/],
    },
  ],
} satisfies MutationBundle;
