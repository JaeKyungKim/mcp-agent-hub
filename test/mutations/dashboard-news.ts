// The news in the dashboard build (hub-ui/src/news) — a release without its news, a text or picture missing in one language, an
// order or date that is off, and what a browser remembers as seen. Run: npm run mutate -- dashboard-news
import type { MutationBundle } from './types';

const E = 'hub-ui/src/news/entries.ts';
const V = 'hub-ui/src/news/newsView.ts';

export default {
  about: 'The News tab — a release cannot ship without its news, in both languages, with its pictures; the dot after an upgrade',
  tests: ['hub-ui/test/news-entries.test.ts', 'hub-ui/test/news-view.test.ts'],
  mutations: [
    {
      id: 'NW1',
      name: 'a released version has no news (its entry is not a release any more)',
      edits: [{ file: E, from: "    id: '0.3.1',\n    kind: 'release',", to: "    id: '0.3.1',\n    kind: 'outside',"}],
      expect: [/each released version of CHANGELOG\.md/],
    },
    {
      id: 'NW2',
      name: 'the news has another day than the changelog',
      edits: [{ file: E, from: "    version: '0.2.0',\n    date: '2026-12-20',", to: "    version: '0.2.0',\n    date: '2026-12-21'," }],
      expect: [/on the same day/],
    },
    {
      id: 'NW3',
      name: 'an English text is still Korean',
      edits: [{ file: E, from: "en: 'Kanban boards'", to: "en: '칸반 보드'" }],
      expect: [/no Korean in the English texts/],
    },
    {
      id: 'NW4',
      name: 'one language has an item less',
      edits: [{ file: E, from: "        'Windows와 Linux 설치 꾸러미',\n", to: '' }],
      expect: [/the same texts in both/],
    },
    {
      id: 'NW5',
      name: 'an entry names a picture that is not there',
      edits: [{ file: E, from: "shot('0.4.0-boards', PNG,", to: "shot('0.4.0-list', PNG," }],
      expect: [/every picture is there/],
    },
    {
      id: 'NW6',
      name: 'the first visit calls everything new',
      edits: [{ file: V, from: '  return seen ? entries.filter((e) => !seen.has(e.id)) : [];', to: '  return entries.filter((e) => !seen?.has(e.id));' }],
      expect: [/nothing is called new/],
    },
    {
      id: 'NW7',
      name: 'the large item is listed a second time in its month',
      edits: [{ file: V, from: '    if (e === lead) continue;\n', to: '' }],
      expect: [/nothing twice/],
    },
    {
      id: 'NW8',
      name: 'a browser that blocks its storage breaks the page',
      edits: [{ file: V, from: "    return saved ? new Set(saved.split(' ')) : null;\n  } catch {\n    return null;\n  }", to: "    return saved ? new Set(saved.split(' ')) : null;\n  } catch (e) {\n    throw e;\n  }" }],
      expect: [/one that blocks it/],
    },
    {
      id: 'NW9',
      name: 'an address of another tab opens an item',
      edits: [{ file: V, from: "  if (tabFromHash(hash) !== 'news') return null;\n  const seg = /^#\\/news\\/([^/?#]+)/", to: "  const seg = /^#\\/\\w+\\/([^/?#]+)/" }],
      expect: [/other tabs are no item/],
    },
  ],
} satisfies MutationBundle;
