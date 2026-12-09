// Isolation refusals do not name the owner workspace (audit #3780 C1-6) — a mistaken number must not hand over the value that opens it.
// Guards: get_entry / ack_entry (src/entries/read.ts) · get_message (src/messaging/read-one.ts).
// Run: npm run mutate -- isolation-no-owner
import type { MutationBundle } from './types';

export default {
  about: 'Isolation refusals (entries · messages) do not name the workspace the item belongs to',
  tests: ['test/entries-isolation.test.ts', 'test/get-message-also-numbered.test.ts'],
  mutations: [
    {
      id: 'I1',
      name: 'the entry refusal names the owner workspace',
      edits: [{ file: 'src/entries/read.ts', from: 'tr`entry ${id}는 워크스페이스 ${workspace} 의 것이 아닙니다', to: 'tr`entry ${id}는 워크스페이스 ${row.workspaceId} 의 것이 아닙니다' }],
      tests: ['test/entries-isolation.test.ts'],
      expect: [/^같은 판정 = get_entry/],
    },
    {
      id: 'I2',
      name: 'the message refusal names the owner workspace',
      edits: [{ file: 'src/messaging/read-one.ts', from: 'tr`메시지 #${msgId} 는 워크스페이스 ${workspace} 의 것이 아닙니다', to: 'tr`메시지 #${msgId} 는 워크스페이스 ${msg.workspaceId} 의 것이 아닙니다' }],
      tests: ['test/get-message-also-numbered.test.ts'],
      expect: [/^⭐ ③ /],
    },
  ],
} satisfies MutationBundle;
