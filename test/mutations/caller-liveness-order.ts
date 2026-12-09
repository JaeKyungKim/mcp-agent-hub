// Liveness after the identity checks (audit #3780 C1-4 · src/tools/caller-check.ts head "생존 기록은 검사 뒤").
// Guards: a refused call does not mark another agent online — create_entry · ack_entry · set_tech_usage · register_report.
// Run: npm run mutate -- caller-liveness-order
import type { MutationBundle } from './types';

export default {
  about: 'A call refused for identity does not touch the other agent (liveness after the checks)',
  tests: ['test/caller-refuse.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: 'create_entry touches before the checks',
      edits: [{ file: 'src/tools/entries.ts', from: 'extra: { sessionId?: string } | undefined) => {\n      const sender =', to: 'extra: { sessionId?: string } | undefined) => {\n      touchAgent(from_agent_id);\n      const sender =' }],
      expect: [/^⭐ ① /],
    },
    {
      id: 'L2',
      name: 'ack_entry touches before the checks',
      edits: [{ file: 'src/tools/entries.ts', from: '    async ({ entry_id, by_agent_id }, extra: { sessionId?: string } | undefined) => {\n', to: '    async ({ entry_id, by_agent_id }, extra: { sessionId?: string } | undefined) => {\n      touchAgent(by_agent_id);\n' }],
      expect: [/^⭐ ① /],
    },
    {
      id: 'L3',
      name: 'set_tech_usage touches before the checks',
      edits: [{ file: 'src/tools/tech/usage.ts', from: '    async ({ tech_key, from_agent_id, note }, extra: { sessionId?: string } | undefined) => {\n', to: '    async ({ tech_key, from_agent_id, note }, extra: { sessionId?: string } | undefined) => {\n      touchAgent(from_agent_id);\n' }],
      expect: [/^⭐ ① /],
    },
    {
      id: 'L4',
      name: 'register_report touches before the checks',
      edits: [{ file: 'src/tools/report.ts', from: '      const reportName = trimmedName ? trimmedName : undefined;\n', to: '      const reportName = trimmedName ? trimmedName : undefined;\n      if (from_agent_id) touchAgent(from_agent_id);\n' }],
      expect: [/^⭐ ① /],
    },
  ],
} satisfies MutationBundle;
