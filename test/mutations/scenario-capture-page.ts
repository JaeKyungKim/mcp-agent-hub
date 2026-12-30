// A captured moment on the Scenarios tab — a copy, every typed text named before it leaves the page, the request the hub expects, and a picture
// address that a browser can read.
import type { MutationBundle } from './types';

const C = 'hub-ui/src/components/scenarios/capture.ts';
const V = 'hub-ui/src/components/scenarios/scenarioView.ts';

export default {
  about: 'Scenarios tab — a captured moment: the copy, the texts that go along, the request, the file name, page elements as a picture',
  tests: ['hub-ui/test/scenario-capture.test.ts'],
  mutations: [
    {
      id: 'CP1',
      name: 'the moment is not a copy and goes on with the scenario',
      edits: [{ file: C, from: 'state: JSON.parse(JSON.stringify(st)) as GameState | AppState,', to: 'state: st,' }],
      expect: [/is a copy/],
    },
    {
      id: 'CP2',
      name: 'a text the app has cleared goes along without being named',
      edits: [{ file: C, from: "const all = st.log.flatMap((l) => (l.id !== undefined && l.note[0] === 'typed' && l.note[1] ? [{ hint: hintOf(l.id), text: l.note[1] }] : []));", to: 'const all: { hint: string; text: string }[] = []; void hintOf;' }],
      expect: [/also after the app has cleared it/],
    },
    {
      id: 'CP3',
      name: 'a text in an input goes along without being named once the log has forgotten it',
      edits: [{ file: C, from: "for (const v of now) if (typeof v === 'string' && v && !written.has(v)) all.push({ hint: p.input ?? '', text: v });", to: 'void now; void written;' }],
      expect: [/even when the list of what happened has forgotten it/],
    },
    {
      id: 'CP4',
      name: 'what the agent wrote itself is called typed',
      edits: [{ file: C, from: 'v && !written.has(v)', to: 'v' }],
      expect: [/what was typed, with the words of its input/],
    },
    {
      id: 'CP5',
      name: 'an input in a list is called by its number instead of its words',
      edits: [{ file: C, from: "(inputs.find((p) => p.id === id) ?? inputs.find((p) => id.replace(/-\\d+$/, '') === p.id))", to: '(inputs.find((p) => p.id === id))' }],
      expect: [/what was typed, with the words of its input/],
    },
    {
      id: 'CP6',
      name: 'a text that was typed twice is named twice',
      edits: [{ file: C, from: 'return all.filter((x, i) => all.findIndex((y) => y.text === x.text) === i);', to: 'return all;' }],
      expect: [/what was typed, with the words of its input|has forgotten it/],
    },
    {
      id: 'CP7',
      name: 'the picture goes to the hub with its "data:" in front',
      edits: [{ file: C, from: "m.picture.slice(m.picture.indexOf(',') + 1)", to: 'm.picture' }],
      expect: [/goes to the hub with its picture/],
    },
    {
      id: 'CP8',
      name: 'without a picture an empty one is sent',
      edits: [{ file: C, from: 'png: m.picture === null ? null :', to: "png: m.picture === null ? '' :" }],
      expect: [/or without one as null/],
    },
    {
      id: 'CP9',
      name: 'a file without a picture is called .png',
      edits: [{ file: C, from: "m.picture === null ? 'json' : 'png'", to: "'png'" }],
      expect: [/downloaded under the name/],
    },
    {
      id: 'CP10',
      name: 'one letter that XML does not know and there is no picture',
      edits: [{ file: C, from: '${forXml(xhtml)}', to: '${xhtml}' }],
      expect: [/the size on the page/],
    },
    {
      id: 'CP11',
      name: 'letters outside of the first plane are cut to pieces',
      edits: [{ file: C, from: '|[\\ud800-\\udbff](?![\\udc00-\\udfff])|(?<![\\ud800-\\udbff])[\\udc00-\\udfff]/g', to: '|[\\ud800-\\udfff]/g' }],
      expect: [/letters that XML does not know/],
    },
    {
      id: 'CP12',
      name: 'the picture is drawn into the size of the page instead of being enlarged',
      edits: [{ file: C, from: 'viewBox="0 0 ${width} ${height}"', to: 'viewBox="0 0 ${n(width)} ${n(height)}"' }],
      expect: [/the size on the page and the size of the picture/],
    },
    {
      id: 'CP13',
      name: 'what the hub does not take is sent all the same',
      edits: [{ file: C, from: '.length <= CAPTURE_MAX_BYTES;', to: '.length <= Infinity;' }],
      expect: [/more than the hub takes/],
    },
    {
      id: 'CP14',
      name: 'the letters of a capture are counted instead of its bytes',
      edits: [{ file: C, from: 'new TextEncoder().encode(JSON.stringify(r)).length', to: 'JSON.stringify(r).length' }],
      expect: [/more than the hub takes/],
    },
    {
      id: 'CP15',
      name: 'what was typed into an input on a picture is called by its id',
      edits: [{ file: V, from: '(p.row ?? p.col ?? p.pins ?? [])', to: '(p.row ?? p.col ?? [])' }],
      expect: [/what was typed, with the words of its input/],
    },
  ],
} satisfies MutationBundle;
