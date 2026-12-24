// News tab — addresses, the order of the list, and what a browser remembers as seen (../src/news/newsView.ts).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import type { NewsEntry } from '../src/news/entries';
import { NEWS } from '../src/news/entries';
import {
  NEWS_PICKS,
  SEEN_KEY,
  cropStyle,
  freshNews,
  hasUnseen,
  hashForNews,
  loadSeen,
  neighbours,
  newsFromHash,
  newsListing,
  pickCount,
  saveSeen,
} from '../src/news/newsView';
import { tabFromHash } from '../src/nav/menu';

const both = (s: string) => ({ ko: s, en: s });
const shots = [{ file: both('x.png'), caption: both('x') }];
const E: NewsEntry[] = [
  { id: '0.3.0', kind: 'release', version: '0.3.0', date: '2026-12-22', title: both('c'), lead: both('c') },
  { id: '0.2.0', kind: 'release', version: '0.2.0', date: '2026-12-20', title: both('b'), lead: both('b'), shots },
  { id: 'letter', kind: 'outside', date: '2026-12-11', title: both('l'), lead: both('l') },
  { id: '0.1.0', kind: 'release', version: '0.1.0', date: '2026-11-10', title: both('a'), lead: both('a'), shots },
];
const ids = (entries: readonly NewsEntry[]) => entries.map((e) => e.id);
const store = (value: string | null = null) => {
  const s = { value, getItem: () => s.value, setItem: (_: string, v: string) => void (s.value = v) };
  return s;
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };

describe('addresses', () => {
  test('every item: #/news/<id> and back, on the News tab', () => {
    for (const e of NEWS) {
      assert.equal(tabFromHash(hashForNews(e.id)), 'news');
      assert.equal(newsFromHash(hashForNews(e.id)), e);
    }
    assert.equal(hashForNews('0.4.0'), '#/news/0.4.0');
    assert.equal(newsFromHash('#/news/0.4.0?x=1')?.id, '0.4.0');
  });
  test('the list, an unknown item, a broken escape and other tabs are no item', () => {
    for (const h of ['#/news', '#/news/', '#/news/9.9.9', '#/news/%E0%A4%A', '#/reports/0.4.0', '#sec-1', '']) assert.equal(newsFromHash(h), null, h);
  });
});

describe('the list', () => {
  test('first the newest item with a picture, then the months — nothing twice, nothing missing', () => {
    const l = newsListing('all', null, E);
    assert.equal(l.lead?.id, '0.2.0');
    assert.deepEqual(l.groups.map((g) => [g.key, ids(g.entries)]), [['2026-12', ['0.3.0', 'letter']], ['2026-11', ['0.1.0']]]);
  });
  test('narrowed by kind', () => {
    const l = newsListing('outside', null, E);
    assert.equal(l.lead, null);
    assert.deepEqual(l.groups.map((g) => ids(g.entries)), [['letter']]);
    assert.deepEqual(NEWS_PICKS.map((p) => pickCount(p, E)), [4, 3, 0, 1]);
  });
  test('after an upgrade the unseen items come first, however many versions it skipped', () => {
    const l = newsListing('all', new Set(['0.1.0', 'letter']), E);
    assert.equal(l.lead, null);
    assert.deepEqual(l.groups.map((g) => [g.key, ids(g.entries)]), [['fresh', ['0.3.0', '0.2.0']], ['before', ['letter', '0.1.0']]]);
  });
  test('an item with an older day that was added later is still new', () => {
    assert.deepEqual(ids(freshNews(new Set(['0.3.0', '0.2.0', '0.1.0']), E)), ['letter']);
  });
  test('newer and older', () => {
    assert.deepEqual([neighbours(E[0], E).newer, neighbours(E[0], E).older?.id], [null, '0.2.0']);
    assert.deepEqual([neighbours(E[3], E).newer?.id, neighbours(E[3], E).older], ['letter', null]);
  });
  test('the crop of a picture in the list', () => {
    assert.deepEqual(cropStyle({ ...shots[0], crop: { zoom: 2.3, left: 0.12, top: 0.78 } }), { width: '230%', left: '-12%', top: '-78%' });
    assert.equal(cropStyle(shots[0]).width, '100%');
  });
});

describe('what this browser has seen', () => {
  test('before the first visit: a dot, but nothing is called new', () => {
    assert.equal(loadSeen(store()), null);
    assert.equal(hasUnseen(null, E), true);
    assert.deepEqual(freshNews(null, E), []);
  });
  test('a visit clears the dot; the next version brings it back', () => {
    const s = store();
    saveSeen(s, E.slice(1));
    const seen = loadSeen(s);
    assert.equal(hasUnseen(seen, E.slice(1)), false);
    assert.equal(hasUnseen(seen, E), true);
    assert.deepEqual(ids(freshNews(seen, E)), ['0.3.0']);
  });
  test('going back to an older version shows no dot', () => {
    const s = store();
    saveSeen(s, E);
    assert.equal(hasUnseen(loadSeen(s), E.slice(1)), false);
  });
  test('a browser without storage, or one that blocks it, still shows the page', () => {
    assert.equal(loadSeen(null), null);
    assert.equal(loadSeen(blocked), null);
    assert.doesNotThrow(() => saveSeen(blocked, E));
    assert.match(SEEN_KEY, /^mcphub\.dashboard\./);
  });
});
