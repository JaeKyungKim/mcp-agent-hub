// What waits for the user in every workspace (GET /waiting · src/flow/waiting.ts) — a question that no longer stands must not stay on
// the list, and one that others decide must not get on it. Tests = test/user-waiting.test.ts.
import type { MutationBundle } from './types';

const W = 'src/flow/waiting.ts';

export default {
  about: 'GET /waiting — decider = user · status of the newest version only · kanban cards in review · change token',
  tests: ['test/user-waiting.test.ts'],
  mutations: [
    { id: 'UW1', name: 'reports others decide are listed too', edits: [{ file: W, from: " AND st.decider = 'user'", to: '' }], expect: [/not what others decide/] },
    { id: 'UW2', name: 'a status lapsed by a new version still counts', edits: [{ file: W, from: ' AND st.status_report_id >= r.id', to: '' }], expect: [/not a status a new version lapsed/] },
    { id: 'UW3', name: 'the change token does not watch the statuses', edits: [{ file: 'src/api/routes/flow.ts', from: "'waiting', ['reports', 'report_status', 'kanban_cards']", to: "'waiting', ['reports', 'kanban_cards']" }], expect: [/a status change shows at once/] },
    { id: 'UW4', name: 'the change token does not watch the kanban cards', edits: [{ file: 'src/api/routes/flow.ts', from: "'waiting', ['reports', 'report_status', 'kanban_cards']", to: "'waiting', ['reports', 'report_status']" }], expect: [/a card submitted for review shows at once/] },
    { id: 'UW5', name: 'kanban cards in every lane are listed', edits: [{ file: W, from: "  WHERE lane = 'review'\n", to: '' }], expect: [/only cards in review/] },
  ],
} satisfies MutationBundle;
