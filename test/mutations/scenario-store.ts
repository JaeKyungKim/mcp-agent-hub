// Where scenarios are kept (src/scenarios/store.ts · change.ts · drizzle/0055).
// Guards: nobody overwrites a version they have not seen, also when both save at the same time · an old version keeps the objects it was saved
//   with · versions and objects are append-only in the database · workspaces do not see each other · a drawing of another agent is replaced only
//   on purpose · the PNG behind a sheet exists and holds its cells · the dashboard hears of every save · which part of a series a scenario is.
import type { MutationBundle } from './types';

const S = 'src/scenarios/store.ts';
const C = 'src/scenarios/change.ts';
const SQL = 'drizzle/0055_scenarios.sql';
const TRIGGERS = ['test/append-only-triggers.test.ts'];

export default {
  about: 'Scenarios — versions that are never overwritten, objects as they were, workspaces apart',
  tests: ['test/scenario-store.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: 'a save looks at the base version only before the demo is played',
      edits: [{ file: S, from: '        if (had.version !== base.version) return conflict(tx, had, base.version);\n', to: '' }],
      expect: [/both read version 1/],
    },
    {
      id: 'S2',
      name: 'a save on an old version is not refused at all',
      edits: [
        { file: S, from: '        if (had.version !== base.version) return conflict(tx, had, base.version);\n', to: '' },
        { file: S, from: '  if (had.version !== input.base) return conflict(db, had, input.base);\n', to: '' },
      ],
      expect: [/written on the newest one/],
    },
    {
      id: 'S3',
      name: 'the name of a new scenario is looked up only before the demo is played',
      edits: [{ file: S, from: '        if (had) return nameTaken(had);\n        id =', to: '        id =' }],
      expect: [/the same name at the same time/],
    },
    {
      id: 'S4',
      name: 'an old version is shown with the newest objects',
      edits: [{ file: S, from: 'objects: rows.map(lookIn),', to: 'objects: newestObjects(ws, Object.keys(used)).objects,' }],
      expect: [/② an old version/],
    },
    {
      id: 'S5',
      name: 'a new version goes on with the objects of the one before',
      edits: [{ file: S, from: 'AND o.version = (SELECT MAX(version) FROM', to: 'AND o.version = (SELECT MIN(version) FROM' }],
      expect: [/② an old version/],
    },
    {
      id: 'S6',
      name: 'a scenario put away while its demo was playing is saved all the same',
      edits: [{ file: S, from: '        if (had.archivedAt !== null) return isArchived(input.name);\n', to: '' }],
      expect: [/taken away while/],
    },
    {
      id: 'S7',
      name: 'an archived scenario can be changed',
      edits: [
        { file: S, from: '        if (had.archivedAt !== null) return isArchived(input.name);\n', to: '' },
        { file: S, from: '  if (had.archivedAt !== null) return isArchived(input.name);\n  if (had.version', to: '  if (had.version' },
      ],
      expect: [/an archived scenario can be run/],
    },
    {
      id: 'S8',
      name: 'objects are looked up by name alone',
      edits: [{ file: S, from: 'JOIN scenario_objects o ON o.workspace_id = ${ws} AND o.name = j.key', to: 'JOIN scenario_objects o ON o.name = j.key' }],
      expect: [/⑤ nobody sees/],
    },
    {
      id: 'S9',
      name: 'a scenario is found by name in any workspace',
      edits: [{ file: S, from: '    .where(and(eq(scenarios.workspaceId, ws), eq(scenarios.name, name)))\n    .get();\n\n/** A scenario with', to: '    .where(eq(scenarios.name, name))\n    .get();\n\n/** A scenario with' }],
      expect: [/⑤ nobody sees/],
    },
    {
      id: 'S10',
      name: 'a drawing of another agent is replaced without a word',
      edits: [{ file: S, from: ' && h.agentId !== agent &&', to: ' && false &&' }],
      expect: [/a drawing of another agent/],
    },
    {
      id: 'S11',
      name: 'the picture of a sheet is not looked at',
      edits: [{ file: S, from: '  if (wrong.length) return refused', to: '  if (false) return refused' }],
      expect: [/cells of a PNG/],
    },
    {
      id: 'S12',
      name: 'cells may lie outside the picture',
      edits: [{ file: S, from: '(x + 1) * w <= img.width && (y + 1) * h <= img.height', to: 'x * w <= img.width && y * h <= img.height' }],
      expect: [/cells of a PNG/],
    },
    {
      id: 'S13',
      name: 'the same drawing again is a new version',
      edits: [{ file: S, from: 'had[i] !== undefined && isDeepStrictEqual(', to: 'had[i] === undefined && isDeepStrictEqual(' }],
      expect: [/a change is a new version/],
    },
    {
      id: 'S14',
      name: 'where a drawing came from is forgotten when it is changed',
      edits: [{ file: S, from: 'source: source ?? had[i]?.source ?? null', to: 'source' }],
      expect: [/where a drawing comes from/],
    },
    {
      id: 'S15',
      name: 'a version that changes nothing is saved',
      edits: [{ file: S, from: 'if (isDeepStrictEqual(r.doc, before.doc) && isDeepStrictEqual(r.used, before.used))', to: 'if (false)' }],
      expect: [/nothing different is not/],
    },
    {
      id: 'S16',
      name: 'null stays in the document instead of taking the word out',
      edits: [{ file: C, from: '.filter(([, v]) => v !== null)', to: '' }],
      expect: [/one scene takes the place/],
    },
    {
      id: 'S17',
      name: 'a scene that is there already is added a second time',
      edits: [{ file: C, from: 'if (at(s.id) < 0) places.push(s);\n    else places[at(s.id)] = s;', to: 'places.push(s);' }],
      expect: [/one scene takes the place/],
    },
    {
      id: 'S18',
      name: 'a version can be changed in the database',
      tests: TRIGGERS,
      edits: [{ file: SQL, from: "SELECT RAISE(ABORT, 'scenario_version_immutable: a change is a new version');", to: 'SELECT 1;' }],
      expect: [/① scenario_versions/],
    },
    {
      id: 'S19',
      name: 'an object can be deleted from the database',
      tests: TRIGGERS,
      edits: [{ file: SQL, from: "SELECT RAISE(ABORT, 'scenario_object_delete_forbidden: objects are append-only');", to: 'SELECT 1;' }],
      expect: [/② scenario_objects/],
    },
    {
      id: 'S20',
      name: 'the dashboard hears of new scenarios only, not of new versions',
      edits: [{ file: SQL, from: '`write_gen_scenarios_au` AFTER UPDATE ON `scenarios` BEGIN', to: '`write_gen_scenarios_au` AFTER UPDATE OF `name` ON `scenarios` BEGIN' }],
      expect: [/⑦ the page hears/],
    },
    {
      id: 'S21',
      name: 'the list reads every document every time it is asked for',
      edits: [{ file: S, from: '    if (tx === db) seriesRead.set(r.id, series);\n', to: '' }],
      expect: [/⑧ the parts of one story/],
    },
    {
      id: 'S22',
      name: 'what a transaction wrote is kept in memory, though it may be taken back',
      edits: [{ file: S, from: '    if (tx === db) seriesRead.set(r.id, series);\n', to: '    seriesRead.set(r.id, series);\n' }],
      expect: [/⑧ the parts of one story/],
    },
  ],
} satisfies MutationBundle;
