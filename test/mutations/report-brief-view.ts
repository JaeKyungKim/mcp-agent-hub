// The "brief" look on the dashboard — labels of a day line never touch, what the picture leaves out stays as text, the verdicts
// differ without color, the older looks are not restyled, and the text is readable on both grounds.
import type { MutationBundle } from './types';

const DAY = 'hub-ui/src/components/reports/dayline.ts';
const VIEW = 'hub-ui/src/components/reports/BriefBlocks.tsx';
const CSS = 'hub-ui/src/components/reports/briefCss.ts';
const BLOCKS = 'hub-ui/src/components/reports/blocks.tsx';
const REPORT = 'hub-ui/src/components/reports/ReportView.tsx';

export default {
  about: 'Report look "brief" and its blocks on the dashboard — label places, text for what is not drawn, contrast, older looks untouched',
  tests: ['hub-ui/test/report-brief.test.tsx'],
  mutations: [
    {
      id: 'BV1',
      name: 'labels above and below the dots may touch',
      edits: [{ file: DAY, from: '.find((s) => !taken[s].some((t) => touches(t, box)));', to: '.find(() => true);' }],
      expect: [/labels never touch/],
    },
    {
      id: 'BV2',
      name: 'a label beside a tick may cover the next tick',
      edits: [{ file: DAY, from: '!points.some((q, j) => j !== i &&', to: '!points.some((q, j) => j < 0 &&' }],
      expect: [/labels never touch/],
    },
    {
      id: 'BV3',
      name: 'labels take their place by time, the key event last',
      edits: [{ file: DAY, from: 'Number(points[b].key) - Number(points[a].key) || points[a].x', to: 'points[a].x' }],
      expect: [/gets its words first/],
    },
    {
      id: 'BV4',
      name: 'a narrow column names every event',
      edits: [{ file: DAY, from: '(p.key ? p : { x: p.x, key: false })', to: 'p' }],
      expect: [/gets its words first/],
    },
    {
      id: 'BV5',
      name: 'on a narrow column a tick without room beside it loses its words',
      edits: [
        {
          file: DAY,
          from: 'const compactTall = !compactBeside || keys.some((p, i) => p.label !== undefined && !compactBeside[i]);',
          to: 'const compactTall = !compactBeside;',
        },
      ],
      expect: [/each picture on its own/],
    },
    {
      id: 'BV6',
      name: 'spans that overlap are drawn on one row',
      edits: [{ file: DAY, from: '!r.busy.some((b) => touches(b, bar)) && ', to: '' }],
      expect: [/rows of their own/],
    },
    {
      id: 'BV7',
      name: 'the hours run past midnight',
      edits: [{ file: DAY, from: '  if (end - start < MIN_HOURS) start = end - MIN_HOURS;\n', to: '' }],
      expect: [/never past midnight/],
    },
    {
      id: 'BV8',
      name: 'an event is named to a screen reader only when its label is drawn',
      edits: [{ file: VIEW, from: '      <span className="sr">{about}</span>\n      {p.label', to: '      {p.wide && <span className="sr">{about}</span>}\n      {p.label' }],
      expect: [/still there as text/],
    },
    {
      id: 'BV9',
      name: 'who does it is shown as who decides',
      edits: [{ file: VIEW, from: "it.kind === 'do' ? L.askDo : L.askDecide", to: 'L.askDecide' }],
      expect: [/who does it/],
    },
    {
      id: 'BV10',
      name: 'the state of a step is color only',
      edits: [{ file: VIEW, from: '                <span className="sr">{word[kind]}: </span>\n', to: '' }],
      expect: [/by its mark and in words/],
    },
    {
      id: 'BV11',
      name: 'failed checks look like passed ones without color',
      edits: [{ file: CSS, from: 'repeating-linear-gradient(90deg, var(--danger) 0 6px, transparent 6px 8px)', to: 'var(--danger)' }],
      expect: [/a pattern of its own/],
    },
    {
      id: 'BV12',
      name: 'the words of a tally stand under a part too small for them',
      edits: [{ file: VIEW, from: '<= (it.count / total) * TALLY_PX);', to: '<= TALLY_PX);' }],
      expect: [/only when each fits/],
    },
    {
      id: 'BV13',
      name: 'the light choice reaches the paper look',
      edits: [{ file: REPORT, from: "theme === 'paper' ? ' paper' :", to: "theme === 'paper' ? ` paper brief-${scheme}` :" }],
      expect: [/take no notice/],
    },
    {
      id: 'BV14',
      name: 'any bold word in the subtitle makes the title small',
      edits: [{ file: BLOCKS, from: '/^\\s*\\*\\*[^*\\s]/', to: '/\\*\\*[^*\\s]/' }],
      expect: [/only when the subtitle opens with it/],
    },
    {
      id: 'BV15',
      name: 'a rule of the new blocks restyles an older block',
      edits: [{ file: CSS, from: '.report-root .step-desc { display: block; }', to: '.report-root .pipe-step { display: block; }' }],
      expect: [/nothing of it reaches a report in an older look/],
    },
    {
      id: 'BV16',
      name: 'a pale orange on the light ground',
      edits: [{ file: CSS, from: 'light-dark(#955000, #f5b13d)', to: 'light-dark(#d98a1f, #f5b13d)' }],
      expect: [/readable on both grounds/],
    },
    {
      id: 'BV17',
      name: 'the pictures switch at another width than the labels were placed for',
      edits: [{ file: CSS, from: '@container rb (width >= 660px) {', to: '@container rb (width >= 560px) {' }],
      expect: [/switch at the width/],
    },
  ],
} satisfies MutationBundle;
