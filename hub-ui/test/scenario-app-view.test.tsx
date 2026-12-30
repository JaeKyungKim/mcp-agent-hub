// An app on the Scenarios tab, drawn (../src/components/scenarios/AppView.tsx · AppPlay.tsx) — JSX, so outside the mutation runner; the playing and
// the layout are in scenario-app.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { AppPlay } from '../src/components/scenarios/AppPlay';
import { AppRun } from '../src/components/scenarios/appRun';
import { AppView } from '../src/components/scenarios/AppView';
import { newApp, reach, see, tap, type AppDoc, type AppState } from '../src/components/scenarios/engine';
import { APPS, screenWith } from './scenario-kit';

after(() => setLang('ko'));

const hands = { onTap: () => undefined, onType: () => undefined };
const draw = (doc: AppDoc, st: AppState = newApp(doc), over: { narrow?: boolean; aim?: string } = {}) => renderToStaticMarkup(createElement(AppView, { doc, st, view: see(doc, st), narrow: false, hands, ...over }));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const tagsOf = (h: string) => new Set([...h.replace(/<style>[\s\S]*?<\/style>/g, '').matchAll(/<([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const el = (h: string, id: string) => new RegExp(`<\\w+[^>]* data-id="${id}"[^>]*>`).exec(h)?.[0] ?? '';
/** Everything an app is made of. None of them can lead anywhere or load anything. */
const OURS = new Set(['div', 'span', 'button', 'input', 'h3', 'b', 'i', 'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g']);

describe('an app on the page', () => {
  test('every moment of every demo is drawn: each part the engine shows, in its words, from page elements that lead nowhere', () => {
    let moments = 0;
    for (const { name, doc } of APPS) {
      const run = new AppRun(doc, 'demo');
      for (;;) {
        for (const narrow of [false, true]) {
          const h = draw(doc, run.st, { narrow, aim: run.aim ?? undefined });
          for (const s of reach(see(doc, run.st))) {
            if (s.text !== undefined) assert.ok(h.includes(esc(s.text)), `${name}: ${s.text}`);
            if (s.id !== undefined) assert.ok(el(h, s.id), `${name}: ${s.id}`);
          }
          assert.deepEqual([...tagsOf(h)].filter((t) => !OURS.has(t)), [], name);
          // what the demo is about to press can be seen
          if (run.aim) assert.equal(h.split('data-aim=""').length, 2, `${name}: ${run.aim}`);
          moments += 1;
        }
        if (run.demoOver) break;
        run.next();
      }
    }
    assert.ok(moments > 60, String(moments));
  });

  test('words that look like HTML stay words, wherever an agent can put some', () => {
    const X = '<img src=x onerror="hit()"><script>hit()</script>';
    const doc: AppDoc = {
      ...screenWith(
        [
          { text: X },
          { text: '{a}' },
          { id: 'b', button: X, tap: [{ toast: X }] },
          { tag: X },
          { image: X, alt: X },
          { id: 'i', input: X, value: '{a}' },
          { icon: 'check', alt: X },
          { meter: [['n', 'good']], alt: X },
          { each: 'l', show: { text: '{w}' } },
        ],
        { title: X, device: 'hub', workspace: X, data: { a: X, n: 1, l: [{ w: X }] } },
      ),
    };
    doc.screens[0].name = X;
    const st = newApp(doc);
    tap(doc, st, 'b');
    const h = draw(doc, st);
    assert.deepEqual([...tagsOf(h)].filter((t) => !OURS.has(t)), []);
    assert.ok(h.split(esc(X)).length > 14, String(h.split(esc(X)).length));
  });

  test('what can be pressed is a button, or a group when there is something to press in it; what is faint says so', () => {
    const doc = screenWith(
      [
        { id: 'row', row: [{ text: 'x' }], tap: [{ toast: 'a' }] },
        { id: 'holds', row: [{ id: 'in', button: 'in', tap: [{ toast: 'b' }] }], tap: [{ toast: 'c' }] },
        { id: 'faint', button: 'faint', dim: { n: 0 }, tap: [{ toast: 'd' }] },
        { id: 'plain', col: [{ text: 'y' }] },
        { id: 'close', icon: 'close', tap: [{ toast: 'e' }] },
      ],
      { data: { n: 0 } },
    );
    const h = draw(doc);
    assert.match(el(h, 'row'), /role="button" tabindex="0"/);
    assert.match(el(h, 'holds'), /role="group" tabindex="0"/);
    assert.match(el(h, 'in'), /^<button type="button"/);
    assert.match(el(h, 'faint'), /aria-disabled="true"/);
    assert.doesNotMatch(el(h, 'row') + el(h, 'in'), /aria-disabled/);
    assert.doesNotMatch(el(h, 'plain'), /role|tabindex/);
    assert.match(el(h, 'close'), /^<button type="button"[^>]*aria-label="닫기"/);
  });

  test('the number of a picture in the hub is that picture, any other name is a box that says it', () => {
    const ID = 'img_0123456789abcdef01234567';
    const h = draw(
      screenWith(
        [
          { id: 'map', image: ID, alt: 'Ground floor', w: 640, tap: [{ toast: 'a' }] },
          { id: 'now', image: '{which}', h: 200 },
          { id: 'later', image: 'The new logo', w: 300 },
        ],
        { data: { which: ID } },
      ),
    );
    assert.match(el(h, 'map'), new RegExp(`^<img [^>]*src="/api/images/${ID}" alt="Ground floor"`));
    assert.match(el(h, 'map'), /role="button" tabindex="0"/);
    assert.match(el(h, 'now'), new RegExp(`^<img [^>]*src="/api/images/${ID}" alt=""`));
    assert.match(h, /<span data-id="later" role="img" aria-label="The new logo"[^>]*>The new logo<\/span>/);
  });

  test('the largest letters are a headline for a screen reader, a large number is not', () => {
    const h = draw(screenWith([{ text: 'Orders', size: 'xl' }, { text: '31 / 31', size: 'xl' }, { id: 'a', text: 'Open', size: 'xl', tap: [{ toast: 'x' }] }, { text: 'small' }]));
    assert.deepEqual([...h.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]), ['Orders']);
    assert.match(h, /<span[^>]*>31 \/ 31<\/span>/);
  });

  test('an input says what goes in it, and asks the browser and password managers to keep out', () => {
    const doc = screenWith([{ id: 'who', input: '이름', value: '{who}' }, { id: 'no', input: '못 적음', value: '{who}', dim: { who: 'Kim' } }], { data: { who: 'Kim' } });
    const h = draw(doc);
    const i = el(h, 'who');
    for (const s of ['value="Kim"', 'placeholder="이름"', 'aria-label="이름"', 'autoComplete="off"', 'data-1p-ignore=""', 'data-bwignore=""', 'data-lpignore="true"', 'data-form-type="other"', 'spellCheck="false"', 'maxLength="1000"']) assert.ok(i.toLowerCase().includes(s.toLowerCase()), `${s} in ${i}`);
    assert.doesNotMatch(i, / (name|id|list|form)="|readonly/i);
    assert.match(el(h, 'no'), /readonly[\s\S]*aria-disabled|aria-disabled[\s\S]*readonly/i);
  });

  test('the hub’s frame is drawn by the hub: its menus, where one is, the badges — a menu without a screen cannot be pressed', () => {
    const { doc } = APPS.find((s) => s.name === 'our-app')!;
    const h = draw(doc);
    const nav = [...h.matchAll(/data-id="nav-(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(nav, ['flow', 'kanban', 'reports']);
    assert.match(el(h, 'nav-flow'), /aria-current="page"/);
    assert.match(h, /<b class="badge">2<\/b>/);
    for (const s of ['MCP Agent Hub', 'Workspace shop-app', 'Machines', 'Tech', '허브 연결됨']) assert.ok(h.includes(s), s);
    // on a phone only the menus that lead somewhere
    const p = draw(doc, newApp(doc), { narrow: true });
    assert.ok(!p.includes('Machines') && !p.includes('MCP Agent Hub') && p.includes('data-id="nav-kanban"'));
    // an app of its own has no frame
    assert.ok(!draw(APPS.find((s) => s.name === 'sonnet-bakery')!.doc).includes('MCP Agent Hub'));
  });

  test('behind a window nothing can be reached', () => {
    const { doc } = APPS.find((s) => s.name === 'our-app')!;
    const st = newApp(doc);
    for (const id of ['nav-kanban', 'card-k2', 'reject']) assert.ok(tap(doc, st, id).ok, id);
    const h = draw(doc, st);
    assert.equal(h.split(' inert=""').length - 1, 4, 'the bar on top, the menu, the screen, the line at the bottom');
    assert.match(h, /<div class="window" role="dialog" aria-modal="true" aria-label="무엇을 고쳐야 하나요\?" tabindex="-1">/);
    assert.equal(draw(doc).split(' inert=""').length - 1, 0);
  });

  test('a notice at the bottom is read out: the place for it is there before the words are', () => {
    const doc = screenWith([{ id: 'b', button: 'Save', tap: [{ toast: 'Saved' }] }]);
    const st = newApp(doc);
    assert.match(draw(doc, st), /<div role="status"><\/div>/);
    tap(doc, st, 'b');
    assert.match(draw(doc, st), /<div role="status"><div class="toast">.*Saved<\/div><\/div>/);
  });
});

describe('around an app', () => {
  test('that this is a scenario stands outside the box the app is drawn in, before it — in both languages', async () => {
    const said = { ko: ['시나리오로 그린 화면입니다. 실제 허브가 아닙니다.', '시나리오로 그린 화면입니다. 실제 앱이 아닙니다.'], en: ['Drawn by a scenario. This is not the real hub.', 'Drawn by a scenario. This is not a real app.'] };
    for (const lang of ['ko', 'en'] as const) {
      await setLang(lang);
      for (const [name, words] of [['our-app', said[lang][0]], ['sonnet-bakery', said[lang][1]]]) {
        const h = renderToStaticMarkup(createElement(AppPlay, { run: new AppRun(APPS.find((s) => s.name === name)!.doc, 'demo') }));
        const [band, box] = [h.indexOf(words), h.indexOf('data-app=""')];
        assert.ok(band > 0 && box > band, `${name} ${lang}: ${band} ${box}`);
        assert.match(h.slice(0, band), /<p class="sticky top-0 z-10/);
        // nothing of the scenario is on the page itself: it goes into the shadow tree
        assert.match(h.slice(box), /^data-app=""[^>]*contain:layout paint[^>]*><\/div>(<\/div>)*$/);
      }
    }
    const h = draw(APPS.find((s) => s.name === 'our-app')!.doc);
    assert.ok(h.includes('Hub online') && !h.includes('허브 연결됨'));
    await setLang('ko');
  });
});
