// What waits for the user in every workspace (GET /waiting · src/flow/waiting.ts) — a question that no longer stands must not stay on
// the list, and one that others decide must not get on it. Tests = test/user-waiting.test.ts.
import type { MutationBundle } from './types';

const W = 'src/flow/waiting.ts';

export default {
  about: 'GET /waiting — decider = user · status of the newest version only · change token',
  tests: ['test/user-waiting.test.ts'],
  mutations: [
    { id: 'UW1', name: 'reports others decide are listed too', edits: [{ file: W, from: " AND st.decider = 'user'", to: '' }], expect: [/not what others decide/] },
    { id: 'UW2', name: 'a status lapsed by a new version still counts', edits: [{ file: W, from: ' AND st.status_report_id >= r.id', to: '' }], expect: [/not a status a new version lapsed/] },
    { id: 'UW3', name: 'the change token does not watch the statuses', edits: [{ file: 'src/api/routes/flow.ts', from: "'waiting', ['reports', 'report_status']", to: "'waiting', ['reports']" }], expect: [/a status change shows at once/] },
  ],
} satisfies MutationBundle;
