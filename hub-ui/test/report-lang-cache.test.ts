// Report catalogs are loaded once per language (src/components/reports/langCache.ts · #3780 D-2) — the hub writes their labels in
// the request language, so switching the dashboard language must not reuse the other language's copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadForLang, newLangCache } from '../src/components/reports/langCache';

test('each language keeps its own copy · one load per language', async () => {
  const c = newLangCache<string>();
  let loads = 0;
  const load = (v: string) => () => {
    loads++;
    return Promise.resolve(v);
  };
  const [a, b] = await Promise.all([loadForLang(c, 'ko', load('상태')), loadForLang(c, 'ko', load('상태'))]);
  assert.deepEqual([a, b, loads], ['상태', '상태', 1], 'two callers share one load');
  assert.equal(await loadForLang(c, 'en', load('state')), 'state', 'English is its own copy');
  assert.equal(await loadForLang(c, 'ko', load('other')), '상태', 'Korean comes from the cache');
  assert.equal(loads, 2);
});

test('a failed load is forgotten — the next call tries again', async () => {
  const c = newLangCache<string>();
  await assert.rejects(loadForLang(c, 'ko', () => Promise.reject(new Error('down'))));
  assert.equal(await loadForLang(c, 'ko', () => Promise.resolve('ok')), 'ok');
});
