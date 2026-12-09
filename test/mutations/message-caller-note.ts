// Session identity on the message tools, recorded only (audit #3780 M8 · src/tools/caller-check.ts noteCallerMismatch).
// Guards: a mismatch is recorded for each of the four tools · own ID, derived roles and sessions with no identity are not recorded.
// Run: npm run mutate -- message-caller-note
import type { MutationBundle } from './types';

const NOTE = 'src/tools/caller-check.ts';

export default {
  about: 'Message tools record a session-identity mismatch (send_message · send_direct_message · reply_message · read_messages)',
  tests: ['test/message-caller-note.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: 'a mismatch is never recorded',
      edits: [{ file: NOTE, from: "  if (who.kind !== 'mismatch') return;\n  log(EV.mcp.callerWouldRefuse,", to: "  if (who.kind !== 'mismatch' || who.kind === 'mismatch') return;\n  log(EV.mcp.callerWouldRefuse," }],
      expect: [/^① /],
    },
    {
      id: 'N2',
      name: 'every declared ID is recorded, own ID too',
      edits: [{ file: NOTE, from: "  if (who.kind !== 'mismatch') return;\n  log(EV.mcp.callerWouldRefuse, { tool: c.tool, claimed: c.agentId, session: who.session,", to: "  if (who.kind === 'none') return;\n  log(EV.mcp.callerWouldRefuse, { tool: c.tool, claimed: c.agentId, session: who.session ?? '-'," }],
      expect: [/^② /],
    },
    {
      id: 'N3',
      name: 'send_message does not check',
      edits: [{ file: 'src/tools/send-message.ts', from: "      noteCallerMismatch({ tool: 'send_message', agentId: from_agent_id, extra, ws: workspace });\n", to: '' }],
      expect: [/^① /],
    },
    {
      id: 'N4',
      name: 'send_direct_message does not check',
      edits: [{ file: 'src/tools/send-direct-message.ts', from: "      noteCallerMismatch({ tool: 'send_direct_message', agentId: from_agent_id, extra });\n", to: '' }],
      expect: [/^① /],
    },
    {
      id: 'N5',
      name: 'reply_message does not check',
      edits: [{ file: 'src/tools/reply-message.ts', from: "      noteCallerMismatch({ tool: 'reply_message', agentId: from_agent_id, extra });\n", to: '' }],
      expect: [/^① /],
    },
    {
      id: 'N6',
      name: 'read_messages does not check',
      edits: [{ file: 'src/tools/read-messages.ts', from: "      noteCallerMismatch({ tool: 'read_messages', agentId: agent_id, extra });\n", to: '' }],
      expect: [/^① /],
    },
  ],
} satisfies MutationBundle;
