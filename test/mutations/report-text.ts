// The text of a report on the dashboard (Md.tsx) — what the agent wrote at the start of a line is what the reader sees.
import type { MutationBundle } from './types';

const MD = 'hub-ui/src/components/reports/Md.tsx';
const KEEP = 'hub-ui/src/components/reports/keepMarkers.ts';

export default {
  about: 'Report text on the dashboard — "1.", "-" and ">" at the start of a line stay, list items get lines of their own, code is untouched',
  tests: ['hub-ui/test/report-links.test.tsx'],
  mutations: [
    {
      id: 'TX1',
      name: 'the "1." and "-" at the start of a line are lost',
      edits: [{ file: MD, from: '      remarkPlugins={REMARK_PLUGINS}\n', to: '' }],
      expect: [/is text here, not the sign of a list/],
    },
    {
      id: 'TX2',
      name: 'an item with nothing but its marker is empty',
      edits: [{ file: KEEP, from: '?? node.position?.end.offset;', to: ';' }],
      expect: [/is text here, not the sign of a list/],
    },
    {
      id: 'TX3',
      name: 'the ">" of "> 2 cores" is lost',
      edits: [{ file: KEEP, from: "n.type === 'listItem' || n.type === 'blockquote'", to: "n.type === 'listItem'" }],
      expect: [/is text here, not the sign of a list/],
    },
    {
      id: 'TX4',
      name: 'the items of a list run on in one line',
      edits: [{ file: KEEP, from: "if (node.type === 'listItem' && !opensText) marker.unshift({ type: 'break' });", to: '' }],
      expect: [/starts a line of its own/],
    },
    {
      id: 'TX5',
      name: 'a text that opens with a list starts with an empty line',
      edits: [{ file: KEEP, from: 'visit(tree, true);', to: 'visit(tree, false);' }],
      expect: [/the first one of a text needs none/],
    },
  ],
} satisfies MutationBundle;
