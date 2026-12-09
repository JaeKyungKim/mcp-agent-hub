// delete_agent does not end another agent's machine locks (audit #3780 M9 — force release is for a person in the dashboard).
// Guards: refused for another agent's session and for a session with no identity · held and queued locks both count ·
//   the agent's own session still deletes it with its locks.
// Run: npm run mutate -- machines-delete-guard
import type { MutationBundle } from './types';

const DEL = 'src/tools/delete-agent.ts';

export default {
  about: 'delete_agent refuses to end the machine locks of another agent',
  tests: ['test/machines-deleted-agent.test.ts'],
  mutations: [
    {
      id: 'D1',
      name: 'never refused (the old MCP path around force release)',
      edits: [{ file: DEL, from: '        if (!own) {', to: '        if (own && !own) {' }],
      expect: [/^⭐ ③ /],
    },
    {
      id: 'D2',
      name: 'a session with no identity counts as the owner',
      edits: [{ file: DEL, from: "        const own = who.kind === 'declared' && who.session !== undefined;", to: "        const own = who.kind !== 'mismatch';" }],
      expect: [/^⭐ ③ /],
    },
    {
      id: 'D3',
      name: 'the agent itself is refused too',
      edits: [{ file: DEL, from: "        const own = who.kind === 'declared' && who.session !== undefined;", to: '        const own = false;' }],
      expect: [/^⭐ ① /],
    },
    {
      id: 'D4',
      name: 'queued locks are not counted',
      edits: [{ file: 'src/machines/store.ts', from: "    .where(and(eq(machineClaims.agentId, agentId), inArray(machineClaims.status, ['held', 'queued'])))\n    .all();\n}", to: "    .where(and(eq(machineClaims.agentId, agentId), inArray(machineClaims.status, ['held'])))\n    .all();\n}" }],
      expect: [/^⭐ ③ /],
    },
  ],
} satisfies MutationBundle;
