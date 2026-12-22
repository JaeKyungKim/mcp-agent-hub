// Kanban board gates (plan v4) — only participants raise and claim, an archived board is read only and only a person takes
// it out, only the owner agent manages a board, archiving waits for doing and review, participants come from the same
// workspace, WIP doing counts across boards, and 0051 makes participants only of agents that created or claimed a card.
import type { MutationBundle } from './types';

const R = 'src/kanban/rules.ts';
const S = 'src/kanban/store.ts';
const M = 'drizzle/0051_kanban_boards.sql';

export default {
  about: 'Kanban boards — participants, archive, owner, same workspace, WIP across boards, the 0051 default board',
  tests: ['test/kanban-rules.test.ts', 'test/kanban-boards.test.ts'],
  mutations: [
    {
      id: 'KB1',
      name: 'any agent may raise and claim cards on any board',
      edits: [{ file: R, from: "if (actor.kind === 'agent' && (action === 'create' || action === 'claim') && !board.participants.has(actor.id))", to: 'if (false)' }],
      expect: [/board participants/, /removed participant/],
    },
    {
      id: 'KB2',
      name: 'cards move on an archived board',
      edits: [{ file: R, from: '  if (board.archived) return archivedRefusal();\n  if (actor.kind === \'agent\' && (action', to: "  if (actor.kind === 'agent' && (action" }],
      expect: [/archived board/, /archive —/],
    },
    {
      id: 'KB3',
      name: 'an agent takes a board out of the archive',
      edits: [{ file: R, from: "if (actor.kind !== 'user') return no(403, 'person_only', tr`보관한 보드를 꺼내는", to: "if (false) return no(403, 'person_only', tr`보관한 보드를 꺼내는" }],
      expect: [/archived board/],
    },
    {
      id: 'KB4',
      name: 'any agent manages or archives any board',
      edits: [{ file: R, from: "if (actor.kind === 'agent' && actor.id !== board.owner)", to: 'if (false)' }],
      expect: [/board owner/, /archive —/],
    },
    {
      id: 'KB5',
      name: 'a board is archived with cards left in doing or review',
      edits: [{ file: R, from: "if (action === 'archive' && open.doing + open.review > 0)", to: 'if (false)' }],
      expect: [/board owner/, /archive —/],
    },
    {
      id: 'KB6',
      name: 'agents of another workspace become participants',
      edits: [{ file: S, from: '  return ids.filter((i) => !found.has(i));', to: '  return ids.filter(() => false);' }],
      expect: [/no board yet/, /board owner/],
    },
    {
      id: 'KB7',
      name: 'WIP doing counts on one board only',
      edits: [{ file: R, from: 'return { doingOver: wipOf(workspaceCards).doingOver,', to: 'return { doingOver: wipOf(boardCards).doingOver,' }],
      expect: [/board WIP/],
    },
    {
      id: 'KB8',
      name: '0051 makes every agent that touched a card a participant',
      edits: [{ file: M, from: "AND `e`.`action` IN ('create', 'claim')", to: "AND `e`.`action` IN ('create', 'claim', 'update')" }],
      expect: [/0051/],
    },
  ],
} satisfies MutationBundle;
