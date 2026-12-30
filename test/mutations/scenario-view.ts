// The Scenarios tab's addresses and list — a link opens the scenario in its own workspace after a reload, a broken one opens the list, a line says
// truthfully how the demo went, and the picture of a game shows its liveliest scene. The list of every workspace: the newest first, found by whatever
// a person knows of a scenario, numbers in titles read as numbers, and still there when they come back from one. A story in several parts stands
// together, and one part leads to the next.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/scenarios/scenarioView.ts';
const C = 'hub-ui/src/live/changes.ts';
const PAGE = 'hub-ui/src/components/scenarios/ScenariosPage.tsx';
const FORMAT = 'hub-ui/src/i18n/format.ts';

export default {
  about: 'Scenarios tab — addresses, the list of every workspace, the words of its lines, the parts of a story, the scene that stands for a game, the table the list follows',
  tests: ['hub-ui/test/scenario-view.test.ts'],
  mutations: [
    {
      id: 'SV1',
      name: 'a link does not say which workspace',
      edits: [{ file: V, from: "  if (o.workspace) q.set('ws', o.workspace);\n", to: '' }],
      expect: [/there and back/],
    },
    {
      id: 'SV2',
      name: 'the version of the address is dropped',
      edits: [{ file: V, from: "Number(q.get('version')) : null;", to: 'null : null;' }],
      expect: [/there and back/],
    },
    {
      id: 'SV3',
      name: 'any word is taken for a name',
      edits: [{ file: V, from: 'if (!m || !SCENARIO_NAME.test(m[1].startsWith(SAMPLE) ? m[1].slice(SAMPLE.length) : m[1])) return null;', to: 'if (!m) return null;' }],
      expect: [/a name the hub would not give/],
    },
    {
      id: 'SV4',
      name: 'the samples have no address',
      edits: [{ file: V, from: 'm[1].startsWith(SAMPLE) ? m[1].slice(SAMPLE.length) : m[1]', to: 'm[1]' }],
      expect: [/a sample of the dashboard/],
    },
    {
      id: 'SV5',
      name: 'a demo that stopped is shown as one that came through',
      edits: [{ file: V, from: '  return { ok: false, text: demo.cmd === null', to: '  return { ok: true, text: demo.cmd === null' }],
      expect: [/how the demo went/],
    },
    {
      id: 'SV6',
      name: 'the reason is told in Korean on an English page',
      edits: [{ file: V, from: 'tell(demo.why, lang())', to: "tell(demo.why, 'ko')" }],
      expect: [/how the demo went/],
    },
    {
      id: 'SV7',
      name: 'an enemy counts no more than a box',
      edits: [{ file: V, from: "(c.role === 'enemy' ? 2 : 1)", to: '1' }],
      expect: [/the scene that stands for a game/],
    },
    {
      id: 'SV8',
      name: 'an app without a frame is called a hub frame',
      edits: [{ file: V, from: "s.device ?? 'window'", to: "s.device ?? 'hub'" }],
      expect: [/the kind/],
    },
    {
      id: 'SV9',
      name: 'the list follows no table, so a new scenario waits for the next minute',
      tests: ['hub-ui/test/live-policy.test.ts'],
      edits: [{ file: C, from: "  'scenarios',\n] as const;", to: '] as const;' }],
      expect: [/WATCHED_TABLES|LIVE_DEPS/],
    },
    {
      id: 'SV10',
      name: 'the workspaces stand in the order of their names',
      edits: [{ file: V, from: 'across: acrossOf(bunches) }] : [];\n  });', to: 'across: acrossOf(bunches) }] : [];\n  }).sort((a, b) => a.workspace.localeCompare(b.workspace));' }],
      expect: [/every workspace: the one with the newest scenario first/],
    },
    {
      id: 'SV11',
      name: 'archived scenarios stand among the others',
      edits: [{ file: V, from: '(s) => s.archivedAt !== null)', to: '() => false)' }],
      expect: [/those that are archived apart/],
    },
    {
      id: 'SV12',
      name: 'the search does not know the workspaces',
      edits: [{ file: V, from: "s.series?.name ?? '', s.workspace, s.agent]", to: "s.series?.name ?? '', s.agent]" }],
      expect: [/a search looks at/],
    },
    {
      id: 'SV13',
      name: 'the chips count only the kind that is picked',
      edits: [{ file: V, from: '  const left = used.filter(found);', to: '  const left = used.filter((s) => found(s) && ofKind(s));' }],
      expect: [/the chips count what the search leaves/],
    },
    {
      id: 'SV14',
      name: 'part 10 of a story comes before part 2',
      edits: [{ file: FORMAT, from: '{ numeric: true }', to: '{}' }],
      expect: [/a number counts as a number/],
    },
    {
      id: 'SV15',
      name: 'the list is thrown away while a scenario is open',
      edits: [{ file: PAGE, from: '      {listed && (', to: '      {inList && (' }],
      expect: [/⑤ the page keeps the list/],
    },
    {
      id: 'SV16',
      name: 'back from a scenario the list starts at its top',
      edits: [{ file: PAGE, from: '    listBox.current.scrollTop = listTop.current;\n', to: '' }],
      expect: [/⑤ the page keeps the list/],
    },
    {
      id: 'SV17',
      name: 'the parts of a story stand scattered over the list',
      edits: [{ file: V, from: '    if (name !== undefined) of.set(name, own);\n', to: '' }],
      expect: [/stands together where the first of its parts would stand/],
    },
    {
      id: 'SV18',
      name: 'the parts of a story stand in the order they were saved',
      edits: [{ file: V, from: '  for (const b of bunches) b.scenarios.sort((x, y) => (x.series?.part ?? 0) - (y.series?.part ?? 0));\n', to: '' }],
      expect: [/in the order of the parts/],
    },
    {
      id: 'SV19',
      name: 'one part alone gets a head over it',
      edits: [{ file: V, from: 'const own: Bunch = { series: null, scenarios: [s] };', to: 'const own: Bunch = { series: name ?? null, scenarios: [s] };' }],
      expect: [/only when there are two/],
    },
    {
      id: 'SV20',
      name: 'the search does not know what a story is called',
      edits: [{ file: V, from: "s.series?.name ?? '', ", to: '' }],
      expect: [/is found by its name/],
    },
    {
      id: 'SV21',
      name: 'an archived part is the next one',
      edits: [{ file: V, from: ' || s.archivedAt !== null || s.name === name', to: ' || s.name === name' }],
      expect: [/the nearest that can be opened/],
    },
    {
      id: 'SV22',
      name: 'the story goes on in another workspace that has one of the same name',
      edits: [{ file: V, from: ' || s.workspace !== workspace || s.archivedAt', to: ' || s.archivedAt' }],
      expect: [/in the same workspace/],
    },
    {
      id: 'SV23',
      name: 'the last part is the next one',
      edits: [{ file: V, from: 'far(s) < far(had)', to: 'far(s) > far(had)' }],
      expect: [/the nearest that can be opened/],
    },
    {
      id: 'SV24',
      name: 'who has fallen is sent on to the next part',
      edits: [{ file: V, from: 'run.st.over?.win === true', to: 'run.st.over != null' }],
      expect: [/the next one can follow when the story is told/],
    },
    {
      id: 'SV25',
      name: 'a demo that stopped half way has told the story',
      edits: [{ file: V, from: "run.mode === 'demo' && run.demoOver && !run.stuck", to: "run.mode === 'demo' && run.demoOver" }],
      expect: [/the next one can follow when the story is told/],
    },
    {
      id: 'SV26',
      name: 'a workspace takes the whole width, however few stand beside each other',
      edits: [{ file: V, from: 'row = b.series === null ? row + 1 : 0;', to: 'row += b.scenarios.length;' }],
      expect: [/is as wide as its parts/],
    },
  ],
} satisfies MutationBundle;
