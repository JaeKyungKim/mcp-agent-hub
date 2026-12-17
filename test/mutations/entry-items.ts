// Item numbers of entries — a handoff that points to the wrong text, or hides that items were dropped, is worse than a long one.
// Tests = test/entry-items.test.ts.
import type { MutationBundle } from './types';

const I = 'src/entries/items.ts';
const T = 'src/tools/entries.ts';

export default {
  about: 'Item numbers of entries — plain text unchanged · newest state · refusals write nothing · size with the carried text',
  tests: ['test/entry-items.test.ts'],
  mutations: [
    { id: 'EI1', name: 'every entry is returned with numbers', edits: [{ file: T, from: '(uses || opt.numbered ?', to: '(true ?' }], expect: [/byte for byte/] },
    { id: 'EI2', name: 'the state at the written number is used, not the newest', edits: [{ file: I, from: 'const s = newest.get(c.found.id) ?? c.found;', to: 'const s = c.found;' }], expect: [/newest state counts/] },
    { id: 'EI3', name: 'items of another workspace can be carried', edits: [{ file: I, from: 'if (e && e.workspaceId !== workspace) {', to: 'if (false) {' }], expect: [/every wrong number/] },
    { id: 'EI4', name: 'carried and closed at once is accepted', edits: [{ file: I, from: 'if (seen.has(id)) return fail(', to: 'if (false) return fail(' }], expect: [/every wrong number/] },
    { id: 'EI5', name: 'dropped items are not named', edits: [{ file: I, from: 'out.missing = missing.slice(0, MISSING_MAX);', to: 'out.missing = [];' }], expect: [/neither carried on nor closed/] },
    { id: 'EI6', name: 'the size is checked without the carried text', edits: [{ file: T, from: "}, { store }));\n      const ceiling", to: "}, { store: { ...store, load: () => undefined } }));\n      const ceiling" }], expect: [/the beginnings count/] },
    { id: 'EI7', name: 'the whole text is sent instead of its beginning', edits: [{ file: I, from: '...(full ? { text, from: parseRef(at)?.entry } : cut(text))', to: '...(full ? { text, from: parseRef(at)?.entry } : { text })' }], expect: [/receiver gets its beginning/] },
    { id: 'EI8', name: 'a rewritten text is read at the first place', edits: [{ file: I, from: 'const at = o.at ?? o.same;\n    const text', to: 'const at = o.same;\n    const text' }], expect: [/new text under the same number/] },
  ],
} satisfies MutationBundle;
