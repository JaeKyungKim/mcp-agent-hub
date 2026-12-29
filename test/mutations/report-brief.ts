// The blocks of the "brief" look (src/reports/schema.ts) — values a picture cannot be drawn from are refused.
import type { MutationBundle } from './types';

const S = 'src/reports/schema.ts';

export default {
  about: 'Report blocks asks · track · dayline · tally — wrong values are refused, the kinds stay out of the search',
  tests: ['test/report-brief.test.ts'],
  mutations: [
    {
      id: 'B1',
      name: 'two steps may both be the current one',
      edits: [{ file: S, from: "if (b.steps.filter((s) => s.kind === 'now').length > 1)", to: 'if (false)' }],
      expect: [/at most one of them is now/],
    },
    {
      id: 'B2',
      name: 'a span may end before it starts',
      edits: [{ file: S, from: 'if (clockMinutes(s.from) >= clockMinutes(s.to))', to: 'if (false)' }],
      expect: [/a span goes forward/],
    },
    {
      id: 'B3',
      name: 'spans are compared as text (9:30 after 10:00)',
      edits: [{ file: S, from: 'if (clockMinutes(s.from) >= clockMinutes(s.to))', to: 'if (s.from >= s.to)' }],
      expect: [/a span goes forward/],
    },
    {
      id: 'B4',
      name: 'a lane with nothing on the clock goes through',
      edits: [{ file: S, from: 'if (!l.points?.length && !l.spans?.length)', to: 'if (false)' }],
      expect: [/a lane without a time is refused/],
    },
    {
      id: 'B5',
      name: 'a tally of zeros goes through',
      edits: [{ file: S, from: 'if (!b.items.some((i) => i.count > 0))', to: 'if (false)' }],
      expect: [/not all of them zero/],
    },
    {
      id: 'B6',
      name: 'the kinds are indexed as words of the report',
      edits: [{ file: 'src/search/chunk.ts', from: "'type', 'tone', 'kind',", to: "'type', 'tone'," }],
      expect: [/the kinds are not/],
    },
  ],
} satisfies MutationBundle;
