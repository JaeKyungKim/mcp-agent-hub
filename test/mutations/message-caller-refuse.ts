// Session identity on the message tools, refused (audit #3780 M8 · Q1 · src/tools/caller-check.ts refuseOtherAgent).
// Guards: each of the four tools refuses another agent's ID · nothing is written · the check comes before require_no_unread · the refusal names
// the argument and the way back · own ID and derived roles pass.
// Run: npm run mutate -- message-caller-refuse
import type { MutationBundle } from './types';

const CC = 'src/tools/caller-check.ts';
const unwire = (file: string, callText: string) => ({
  file,
  from: `      const refused = refuseOtherAgent(${callText});\n      if (refused) return refused;\n`,
  to: `      const refused = refuseOtherAgent(${callText});\n      void refused;\n`,
});

export default {
  about: "Message tools refuse another agent's ID (send_message · send_direct_message · reply_message · read_messages)",
  tests: ['test/message-caller-refuse.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: 'a mismatch is recorded but not refused (the old record-only phase)',
      edits: [{ file: CC, from: '  const v = identityVerdict(c);\n  return v ? refusedWithLine(c, v) : null;', to: '  const v = identityVerdict(c);\n  if (v) refusedWithLine(c, v);\n  return null;' }],
      expect: [/^① /],
    },
    {
      id: 'R2',
      name: 'send_message does not refuse',
      edits: [unwire('src/tools/send-message.ts', "{ tool: 'send_message', agentId: from_agent_id, extra, ws: workspace }")],
      expect: [/^① /],
    },
    {
      id: 'R3',
      name: 'send_direct_message does not refuse',
      edits: [unwire('src/tools/send-direct-message.ts', "{ tool: 'send_direct_message', agentId: from_agent_id, extra }")],
      expect: [/^① /],
    },
    {
      id: 'R4',
      name: 'reply_message does not refuse',
      edits: [unwire('src/tools/reply-message.ts', "{ tool: 'reply_message', agentId: from_agent_id, extra }")],
      expect: [/^① /],
    },
    {
      id: 'R5',
      name: 'read_messages marks the other agent online before it refuses',
      edits: [
        {
          file: 'src/tools/read-messages.ts',
          from: "      const refused = refuseOtherAgent({ tool: 'read_messages', agentId: agent_id, extra, field: 'agent_id' });\n",
          to: "      touchAgent(agent_id);\n      const refused = refuseOtherAgent({ tool: 'read_messages', agentId: agent_id, extra, field: 'agent_id' });\n",
        },
      ],
      expect: [/^① /],
    },
    {
      id: 'R6',
      name: 'the unread check answers before the identity check',
      edits: [
        {
          file: 'src/tools/send-message.ts',
          from: "      const refused = refuseOtherAgent({ tool: 'send_message', agentId: from_agent_id, extra, ws: workspace });\n",
          to: "      const refused = unreadRefusal(from_agent_id, require_no_unread) ?? refuseOtherAgent({ tool: 'send_message', agentId: from_agent_id, extra, ws: workspace });\n",
        },
      ],
      expect: [/^③ /],
    },
    {
      id: 'R7',
      name: 'read_messages refuses with the wrong argument name',
      edits: [{ file: 'src/tools/read-messages.ts', from: "extra, field: 'agent_id' });", to: 'extra });' }],
      expect: [/^② /],
    },
  ],
} satisfies MutationBundle;
