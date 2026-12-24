// News tab, drawn (../src/news/NewsPage.tsx) — the list, one item, both languages, and the dot in the menu.
// JSX, so outside the mutation runner; the rules behind it are in news-view.test.ts and news-entries.test.ts.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { NEWS, PUBLIC_SINCE } from '../src/news/entries';
import { hashForNews } from '../src/news/newsView';
import { NewsArticle, NewsList } from '../src/news/NewsPage';
import { NavRail } from '../src/nav/NavRail';
import { MobileBar } from '../src/nav/MobileBar';
import { useHubStore } from '../src/store/useHubStore';

const count = (html: string, s: string) => html.split(s).length - 1;
const list = (seen: ReadonlySet<string> | null = null, pick: 'all' | 'outside' = 'all') =>
  renderToStaticMarkup(createElement(NewsList, { pick, onPick: () => {}, seen }));
const article = (id: string) => renderToStaticMarkup(createElement(NewsArticle, { entry: NEWS.find((e) => e.id === id)! }));

after(() => setLang('ko'));

describe('the list', () => {
  test('every item is linked once · the version in use, the public day and the number of releases are on top', () => {
    const html = list();
    for (const e of NEWS) assert.equal(count(html, `href="${hashForNews(e.id)}"`), 1, e.id);
    assert.ok(html.includes(PUBLIC_SINCE));
    assert.match(html, /지금 쓰는 판<\/dt><dd>\d+\.\d+\.\d+<\/dd>/);
    assert.match(html, /공개한 판<\/dt><dd>\d+개<\/dd>/);
  });
  test('links to the outside open a new tab and send no referrer', () => {
    const html = list();
    for (const a of html.match(/<a [^>]*href="https:[^>]*>/g) ?? []) assert.match(a, /target="_blank" rel="noopener noreferrer"/);
    assert.match(html, /href="https:\/\/github\.com\/[^"]+\/releases"/);
  });
  test('new items first, under their own title', () => {
    const html = list(new Set(NEWS.slice(3).map((e) => e.id)));
    assert.match(html, /지난번 본 뒤 새 소식<span[^>]*>3<\/span>/);
    assert.ok(html.indexOf('그 전 소식') > html.indexOf(NEWS[2].title.ko));
  });
  test('one kind only', () => {
    const html = list(null, 'outside');
    assert.match(html, /aria-pressed="true"[^>]*>바깥 소식/);
    assert.ok(!html.includes(hashForNews('0.4.0')));
  });
});

describe('one item', () => {
  test('a release: pictures to choose from, what changed, what to do, the changelog', () => {
    const html = article('0.3.0');
    assert.equal(count(html, 'aria-pressed='), 3);
    for (const s of ['새로 생긴 것', '바뀐 것', '올릴 때 할 일', 'init.sh', 'CHANGELOG.md']) assert.ok(html.includes(s), s);
    assert.ok(!html.includes('고친 것'), 'no empty section');
  });
  test('a release without pictures or work to do', () => {
    const html = article('0.3.1');
    assert.ok(!html.includes('<figure'));
    assert.match(html, /올릴 때 할 일<\/dt><dd>없음/);
  });
  test('elsewhere: what was asked, the state, and that the hub is not an Anthropic product', () => {
    const html = article('anthropic-directory');
    for (const s of ['물은 것', '답을 기다리고 있습니다.', 'Anthropic의 제품이 아닙니다']) assert.ok(html.includes(s), s);
    assert.ok(!article('public').includes('Anthropic의 제품이 아닙니다'));
  });
  test('every item can be drawn, in both languages — no Korean on the English page', async () => {
    for (const l of ['ko', 'en'] as const) {
      await setLang(l);
      for (const html of [list(), ...NEWS.map((e) => article(e.id))]) {
        assert.ok(html.length > 500);
        assert.doesNotMatch(html, /undefined|\[object/);
        if (l === 'en') assert.doesNotMatch(html, /[가-힣]/);
      }
    }
    assert.match(list(), /December 2026/);
    await setLang('ko');
    assert.match(list(), /2026년 12월/);
  });
});

describe('the dot in the menu', () => {
  const rail = () => renderToStaticMarkup(createElement(NavRail, { tab: 'flow', waiting: 0 }));
  const bar = () => renderToStaticMarkup(createElement(MobileBar, { tab: 'flow', waiting: 0 }));
  test('there until the News tab was opened — on a phone at "more", which hides the tab', () => {
    assert.equal(useHubStore.getState().newsUnseen, true);
    for (const html of [rail(), bar()]) assert.equal(count(html, 'data-news-dot'), 1);
    assert.match(rail(), /href="#\/news"[^>]*>.*?소식<\/span>.*?새 소식 있음/);
    useHubStore.getState().markNewsSeen();
    // the static renderer reads the store's first state, so the flag itself is checked here
    assert.equal(useHubStore.getState().newsUnseen, false);
  });
});
