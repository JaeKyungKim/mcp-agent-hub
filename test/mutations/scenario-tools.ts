// The scenario tools, the dashboard's addresses and the guides (src/tools/scenarios.ts · src/api/routes/scenarios.ts · src/scenarios/guide-*.ts).
// Guards: only an agent of the workspace writes, under its own name · an answer always fits and its pieces make up the whole · where a demo
//   stopped is told · what an agent wrote reaches the page unchanged · a page is never told "nothing new" about something else · the list of every
//   workspace is for whoever is signed in, and each scenario in it says where it is · the two languages of the guides teach the same.
import type { MutationBundle } from './types';

const T = 'src/tools/scenarios.ts';
const R = 'src/api/routes/scenarios.ts';
const S = 'src/scenarios/store.ts';
const EN = 'src/scenarios/guide-en.ts';
const ACCESS = 'src/auth/access.ts';
const REST = ['test/scenario-rest.test.ts'];
const GUIDE = ['test/scenario-guide.test.ts'];

export default {
  about: 'Scenario tools and addresses — who writes, answers that fit, texts that arrive as they were written, two guides that teach the same',
  tests: ['test/scenario-tools.test.ts'],
  mutations: [
    {
      id: 'T1',
      name: 'nobody asks who is writing',
      edits: [{ file: T, from: '  if (bad) return bad;\n  touchAgent(agentId);', to: '  touchAgent(agentId);' }],
      expect: [/an agent that is not of the workspace/],
    },
    {
      id: 'T2',
      name: 'the text is not cut to what the answer has room for',
      edits: [{ file: T, from: 'windowAt(full, from, Math.max(1000, room))', to: 'windowAt(full, from, full.length)' }],
      expect: [/a long document comes in pieces/],
    },
    {
      id: 'T3',
      name: 'a text that was cut does not say where it goes on',
      edits: [{ file: T, from: 'content: [...head(w.nextOffset).content,', to: 'content: [...head(null).content,' }],
      expect: [/a long document comes in pieces/, /a drawing too large/],
    },
    {
      id: 'T4',
      name: 'a list is sent whole, however long it is',
      edits: [{ file: T, from: 'return ok(build(rows.slice(0, k)));', to: 'return ok(build(rows));' }],
      expect: [/a long list comes in pieces/],
    },
    {
      id: 'T5',
      name: 'every missing object is listed',
      edits: [{ file: T, from: '{ [key]: all.slice(0, MOST_NAMES),', to: '{ [key]: all,' }],
      expect: [/a thousand objects/],
    },
    {
      id: 'T6',
      name: 'a demo that stopped is only called not ok',
      edits: [{ file: T, from: '{ stopped: tellStop(d, currentLang()) }', to: '{}' }],
      expect: [/② a refusal says/],
    },
    {
      id: 'T7',
      name: 'JSON sent as a text is taken for the document itself',
      edits: [{ file: T, from: "    if (typeof v !== 'string') continue;\n", to: '    if (v !== null) continue;\n' }],
      expect: [/a large value may come as a text/],
    },
    {
      id: 'T8',
      name: 'something that looks like a key is saved without a word',
      edits: [{ file: T, from: 'warnings: [...secrets, ...remarks]', to: 'warnings: [...remarks]' }],
      expect: [/something that looks like a key/],
    },
    {
      id: 'T9',
      name: 'the guide is always the Korean one',
      edits: [{ file: T, from: "const en = currentLang() === 'en';", to: 'const en = false as boolean;' }],
      expect: [/en: the examples of each guide/],
    },
    {
      id: 'T10',
      name: 'one scene is asked for and the whole document comes',
      edits: [{ file: T, from: 'jsonText(one ?? v.doc)', to: 'jsonText(v.doc)' }],
      expect: [/the document comes as it was written/],
    },
    {
      id: 'T11',
      name: 'a refusal keeps quiet about the objects nobody has drawn',
      edits: [{ file: S, from: '[...told(bad), ...lost.slice(0, MOST.answers)], missingIn(used));', to: '[...told(bad), ...lost.slice(0, MOST.answers)]);' }],
      expect: [/② a refusal says/, /a thousand objects/],
    },
    {
      id: 'T12',
      name: 'a refusal lists every one of a thousand objects — and is too long to arrive',
      edits: [{ file: T, from: "...some('missing_objects', missingObjects) });", to: '...{ missing_objects: missingObjects } });' }],
      expect: [/a thousand objects/],
    },
    {
      id: 'T13',
      name: 'an app may show a picture that nobody has uploaded',
      edits: [{ file: S, from: 'if (bad.length || lost.length) return', to: 'if (bad.length) return' }],
      expect: [/one that nobody has uploaded is refused/],
    },
    {
      id: 'T14',
      name: 'what still waits where a demo stopped is not told',
      edits: [{ file: T, from: '    ...(waits.length ? {', to: '    ...(waits.length > 99 ? {' }],
      expect: [/where a demo stopped, what still waits/],
    },
    {
      id: 'T15',
      name: 'the picture of a web app counts as unused — and its owner cleans it up',
      tests: ['test/report-images-cap.test.ts'],
      edits: [{ file: 'src/reports/image-stats.ts', from: ' || r.apps.length > 0;', to: ';' }],
      expect: [/옛 판만 가리키는 그림은 고아가 아니다/],
    },
    {
      id: 'R10',
      name: 'the page is not told how large the pictures of an app are',
      tests: REST,
      edits: [{ file: S, from: 'pictures: sizesOf(doc),', to: 'pictures: {},' }],
      expect: [/⑦ the pictures an app shows/],
    },
    {
      id: 'R1',
      name: 'the hub puts a Z behind a time of day that an agent wrote',
      tests: REST,
      edits: [{ file: R, from: '  return JSON.stringify(body);', to: '  return body;' }],
      expect: [/① one version/],
    },
    {
      id: 'R2',
      name: 'the list with the archived ones has the same tag as the list without',
      tests: REST,
      edits: [{ file: R, from: "`scenarios:${ws}:${archived ? 'all' : 'used'}`", to: '`scenarios:${ws}:all`' }],
      expect: [/② a page that has it already/],
    },
    {
      id: 'R3',
      name: 'every version has the same tag',
      tests: REST,
      edits: [{ file: R, from: '`scenario:${ws}/${name}:${at.number}`', to: '`scenario:${ws}/${name}`' }],
      expect: [/② a page that has it already/],
    },
    {
      id: 'R4',
      name: 'the page never hears that there is nothing new',
      tests: REST,
      edits: [{ file: R, from: "if (notModified(req, reply, `scenario:${ws}/${name}:${at.number}`, ['scenarios'])) return '';\n", to: '' }],
      expect: [/② a page that has it already/],
    },
    {
      id: 'R5',
      name: 'every drawing is put down to the agent that wrote the version',
      tests: REST,
      edits: [{ file: S, from: '{ agent: r.agent, source: r.source }', to: '{ agent, source: r.source }' }],
      expect: [/⑤ who put each object there/],
    },
    {
      id: 'R6',
      name: 'where a drawing comes from is not told',
      tests: REST,
      edits: [{ file: S, from: '{ agent: r.agent, source: r.source }', to: '{ agent: r.agent, source: null }' }],
      expect: [/⑤ who put each object there/],
    },
    {
      id: 'R7',
      name: 'the list of every workspace has one tag, with the archived ones and without',
      tests: REST,
      edits: [{ file: R, from: "`hub-scenarios:${archived ? 'all' : 'used'}`", to: "'hub-scenarios'" }],
      expect: [/until something is saved or put away, in any workspace/],
    },
    {
      id: 'R8',
      name: 'a scenario in the list of every workspace does not say where it is',
      tests: REST,
      edits: [{ file: S, from: '({ workspace: rows[i].workspace, ...card })', to: '({ workspace: rows[i] && \'\', ...card })' }],
      expect: [/all of them, whatever their workspace/],
    },
    {
      id: 'R9',
      name: 'the list of every workspace is open without signing in',
      tests: REST,
      edits: [{ file: ACCESS, from: "'GET /scenarios': { ...ms,", to: "'GET /scenarios': { ...m," }],
      expect: [/without signing in it is closed/],
    },
    {
      id: 'G1',
      name: 'the English example is another scenario',
      tests: GUIDE,
      edits: [{ file: EN, from: '"hearts": 3, "speed": 4.5', to: '"hearts": 3, "speed": 4' }],
      expect: [/the examples are the same/],
    },
    {
      id: 'G2',
      name: 'the English guide leaves out that a rule happens once',
      tests: GUIDE,
      edits: [{ file: EN, from: /- A rule happens once\..*\n/, to: '' }],
      expect: [/neither has a paragraph/],
    },
    {
      id: 'G3',
      name: 'the English guide forgets a word',
      tests: GUIDE,
      edits: [{ file: EN, from: ' · flies true = passes over solid cells as well', to: '' }, { file: EN, from: ' · nowrap (stays on one line)', to: '' }],
      expect: [/every word a document can use/],
    },
    {
      id: 'G4',
      name: 'the English guide takes 16×16 for the largest drawing there can be',
      tests: GUIDE,
      edits: [{ file: EN, from: 'at most ${MOST.points}×${MOST.points} points', to: 'at most 16×16 points' }],
      expect: [/the limits are the numbers/],
    },
  ],
} satisfies MutationBundle;
