// Links between reports (reportRefs.ts · Md.tsx) and the foldable contents menu (navFold.ts · ReportView.tsx).
//
// What must hold: only the numbers the hub sent become links, the address is always #/reports/<id> whatever the text says, a report
// without links is drawn as before, and a downloaded file has neither working links nor a folded menu.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import Md from '../src/components/reports/Md';
import { ReportLinksContext, splitReportRefs } from '../src/components/reports/reportRefs';
import { loadNavFolded, NARROW_PX, saveNavFolded } from '../src/components/reports/navFold';
import { buildStandaloneHtml, ReportBody, type ReportData } from '../src/components/reports/ReportView';

const LINKS = new Map([
  [12, 'Plan "A" <b>'],
  [14, 'Second'],
]);
const md = (text: string, links: ReadonlyMap<number, string> = LINKS) =>
  renderToStaticMarkup(createElement(ReportLinksContext.Provider, { value: links }, createElement(Md, null, text)));
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe('splitReportRefs', () => {
  const ids = (text: string) => splitReportRefs(text, LINKS).flatMap((p) => p.id ?? []);

  test('every mention of a number the hub sent, nothing else', () => {
    assert.deepEqual(ids('리포트 #12 · #14 ~ #15 · (#12)'), [12, 14, 12]);
    assert.deepEqual(ids('#120 · #12-3 · a#12 · /#12 · ##12 · 12'), []);
  });

  test('a number that the word before names as something else stays text', () => {
    assert.deepEqual(ids('메시지 #12 · 인계 #12 · 엔트리 #12 · PR #12 · DM #12 · issue #12'), []);
  });

  test('the text is kept whole', () => {
    for (const s of ['리포트 #12 는 확정', '#12', 'x #12#14 y', '없음', '']) {
      assert.equal(splitReportRefs(s, LINKS).map((p) => p.text).join(''), s);
    }
  });
});

describe('Md — links to reports', () => {
  test('a number becomes a same-tab link with the title as its tooltip (escaped)', () => {
    assert.equal(
      md('리포트 **#12** 확정'),
      '리포트 <strong><a href="#/reports/12" title="#12 — Plan &quot;A&quot; &lt;b&gt;" data-hub-link="">#12</a></strong> 확정',
    );
  });

  test('not inside code, not inside another link, and unchanged without links', () => {
    assert.deepEqual(hrefs(md('`리포트 #12`')), []);
    assert.deepEqual(hrefs(md('[see #12](https://example.com)')), ['https://example.com']);
    assert.equal(md('리포트 #12 · **굵게**', new Map()), '리포트 #12 · <strong>굵게</strong>');
  });

  test('a link an agent writes itself — only #/reports/<id>, and the address is built again from the id', () => {
    assert.equal(md('[앞 판](#/reports/7)', new Map()), '<a href="#/reports/7" data-hub-link="">앞 판</a>');
    assert.deepEqual(hrefs(md('[x](#/reports/7/../../admin?a=1)', new Map())), ['#/reports/7']);
    for (const href of ['#/admin', '#s1', '/api/admin', 'javascript:alert(1)', '#/reports/abc']) {
      assert.deepEqual(hrefs(md(`[x](${href})`, new Map())), [], href);
    }
  });
});

describe('Md — what stands at the start of a line stays', () => {
  const text = (s: string): string => md(s, new Map()).replaceAll(' data-short=""', '').replace(/\n+/g, '\n').trim();

  test('a number, a dash or a ">" is text here, not the sign of a list or a quotation', () => {
    for (const s of ['1. 서버를 띄운다', '3) 셋째', '2026. 12월', '-', '+', '*', '- 하나', '1.', '-5 ~ 3', '가 - 나']) assert.equal(text(s), s);
    assert.equal(text('> 2코어'), '&gt; 2코어');
    assert.equal(text('>2코어'), '&gt;2코어');
    assert.equal(text('1. **굵게** `x`'), '1. <strong>굵게</strong> <code>x</code>');
  });

  test('each item of a list starts a line of its own, and the first one of a text needs none', () => {
    assert.equal(text('- 하나\n- 둘').replace(/\n/g, ''), '- 하나<br/>- 둘');
    assert.equal(text('할 일\n1. 하나\n2. 둘').replace(/\n/g, ''), '할 일<br/>1. 하나<br/>2. 둘');
  });

  test('code is left as it was written', () => {
    assert.equal(text('`- x`'), '<code>- x</code>');
    assert.match(text('```\n- a\n1. b\n```'), /<code>- a\n1\. b/);
  });
});

describe('contents menu', () => {
  const report: ReportData = {
    id: 1, workspaceId: 'w', agentId: null, template: 'design-report', name: null, title: 'T', meta: null, createdAt: null,
    blocks: [{ type: 'section', num: '01', title: 'One', blocks: [{ type: 'callout', kind: 'info', text: 'x' }] }],
  };
  const body = (navFolded: boolean) => renderToStaticMarkup(createElement(ReportBody, { report, navFolded }));

  test('folding only adds a class — the menu stays in the page, so a download still has it', () => {
    assert.equal(body(true).replace(' nav-folded', ''), body(false));
    assert.match(body(true), /<aside>/);
    assert.doesNotMatch(buildStandaloneHtml('T', body(true)), /nav-folded aside/, 'the rule that hides it is not in the file');
  });

  test('a downloaded file draws links to reports as plain text', () => {
    assert.match(buildStandaloneHtml('T', ''), /a\[data-hub-link\]\{[^}]*pointer-events:none/);
  });

  test('remembers the choice · folded at first only on a narrow screen · works without storage', () => {
    const kept = new Map<string, string>();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    assert.equal(loadNavFolded(1400, store), false);
    assert.equal(loadNavFolded(NARROW_PX - 1, store), true);
    saveNavFolded(true, store);
    assert.equal(loadNavFolded(1400, store), true);
    saveNavFolded(false, store);
    assert.equal(loadNavFolded(375, store), false);
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    assert.doesNotThrow(() => saveNavFolded(true, blocked));
    assert.equal(loadNavFolded(1400, blocked), false);
    assert.equal(loadNavFolded(1400, null), false);
  });
});
