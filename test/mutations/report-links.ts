// Links between reports — which numbers may become links. A wrong link opens an unrelated report (report ids are shared by all
// workspaces; most "#number" in a report are messages or handoffs). Tests = test/report-links.test.ts.
import type { MutationBundle } from './types';

const L = 'src/reports/report-links.ts';

export default {
  about: 'Links between reports — named as a report · same workspace · not itself',
  tests: ['test/report-links.test.ts'],
  mutations: [
    { id: 'RL1', name: 'every #number counts', edits: [{ file: L, from: '(?:${REPORT_WORDS})', to: '(?:${REPORT_WORDS})?' }], expect: [/bare numbers are not reports/] },
    { id: 'RL2', name: 'reports of other workspaces are linked', edits: [{ file: L, from: 'WHERE workspace_id = ? AND id IN', to: "WHERE ? <> '' AND id IN" }], expect: [/existing reports of the same workspace/] },
    { id: 'RL3', name: 'a report links to itself', edits: [{ file: L, from: '.filter((id) => id !== row.id)', to: '' }], expect: [/does not point to itself/] },
  ],
} satisfies MutationBundle;
