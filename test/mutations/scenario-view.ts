// The Scenarios tab's addresses and list — a link opens the scenario in its own workspace after a reload, a broken one opens the list, a line says
// truthfully how the demo went, and the picture of a game shows its liveliest scene.
import type { MutationBundle } from './types';

const V = 'hub-ui/src/components/scenarios/scenarioView.ts';
const C = 'hub-ui/src/live/changes.ts';

export default {
  about: 'Scenarios tab — addresses, the words of a list line, the scene that stands for a game, the table the list follows',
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
  ],
} satisfies MutationBundle;
