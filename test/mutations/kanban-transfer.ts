// Kanban transfers (0054) — who may take a card to another board, all or none, who joins it and is told, and a board's past days that
// stay as they were.
import type { MutationBundle } from './types';

const R = 'src/kanban/rules.ts';
const S = 'src/kanban/store.ts';

export default {
  about: 'Kanban transfers — who may take which card, all or none, joining, the notice, the 14-day flow',
  tests: ['test/kanban-transfer.test.ts'],
  mutations: [
    {
      id: 'KT1',
      name: 'an agent takes a card in review or a closed one',
      edits: [{ file: R, from: "  if (card.lane !== 'todo' && card.lane !== 'doing')\n    return no(403, 'person_only',", to: "  if (false)\n    return no(403, 'person_only'," }],
      expect: [/a person any lane/, /in review it waits for a person/],
    },
    {
      id: 'KT2',
      name: 'an agent takes a card another agent holds',
      edits: [{ file: R, from: "if (card.lane === 'doing' && card.holder !== actor.id)", to: 'if (false)' }],
      expect: [/a person any lane/, /all or none/],
    },
    {
      id: 'KT3',
      name: 'an agent takes a card to a board it does not take part in',
      edits: [{ file: R, from: '!from.participants.has(actor.id) ? from : !to.participants.has(actor.id) ? to : null;', to: '!from.participants.has(actor.id) ? from : null;' }],
      expect: [/an agent takes part in the new board/, /all or none/],
    },
    {
      id: 'KT4',
      name: 'an agent takes an unclaimed card off a board it does not take part in',
      edits: [{ file: R, from: "const missing = card.lane === 'todo' && !from.participants.has(actor.id) ? from : ", to: 'const missing = ' }],
      expect: [/an agent takes part in the new board/],
    },
    {
      id: 'KT5',
      name: 'cards go onto an archived board',
      edits: [{ file: R, from: '  if (from.archived || to.archived) return archivedRefusal();', to: '  if (from.archived) return archivedRefusal();' }],
      expect: [/an agent takes part in the new board/, /an archived board/],
    },
    {
      id: 'KT6',
      name: 'the cards that may go are moved, the others left',
      edits: [{ file: S, from: '      if (refused.length)\n        return no(\n          409,', to: '      if (refused.length && !moving.length)\n        return no(\n          409,' }],
      expect: [/all or none/],
    },
    {
      id: 'KT7',
      name: 'the holder does not join the board its card goes to',
      edits: [{ file: R, from: '  return working && card.holder && !to.participants.has(card.holder) ? card.holder : null;', to: '  return null;' }],
      expect: [/who joins the new board/, /its agent joins the new board/],
    },
    {
      id: 'KT8',
      name: 'the holder is not told that a person moved its card',
      edits: [{ file: S, from: "for (const r of moving) if (r.lane === 'doing' && r.holder) working.set", to: 'for (const r of moving) if (false && r.holder) working.set' }],
      expect: [/is told once/],
    },
    {
      id: 'KT9',
      name: 'asking what would happen moves the cards',
      edits: [{ file: S, from: '      if (input.dry) return result(', to: '      if (false) return result(' }],
      expect: [/its agent joins the new board/],
    },
    {
      id: 'KT10',
      name: 'a finished card that comes from another board counts as approved that day',
      edits: [{ file: R, from: " && !e.transfer && e.at >= start) approved += 1;", to: ' && e.at >= start) approved += 1;' }],
      expect: [/no approval/],
    },
    {
      id: 'KT11',
      name: 'a card brings its past to the new board',
      edits: [{ file: R, from: '    if (toBoard === null) {\n      if (was) out.push(e);', to: '    if (toBoard === null) {\n      out.push(e);' }],
      expect: [/the events of a board/, /past days keep their numbers/],
    },
    {
      id: 'KT12',
      name: 'a card takes its past away from the old board',
      edits: [{ file: S, from: '  const ids = [...new Set([...cardIds, ...left.map((r) => r.id)])];', to: '  const ids = [...new Set([...cardIds, ...left.slice(0, 0).map((r) => r.id)])];' }],
      expect: [/past days keep their numbers/],
    },
    {
      id: 'KT13',
      name: "a person's move starts the stall clock again",
      edits: [{ file: S, from: "updatedAt: at, ...(input.actor.kind === 'agent' ? { touchedAt: at } : {}) })\n          .where(eq(kanbanCards.id, r.id))", to: 'updatedAt: at, touchedAt: at })\n          .where(eq(kanbanCards.id, r.id))' }],
      expect: [/its silence still counts/],
    },
  ],
} satisfies MutationBundle;
