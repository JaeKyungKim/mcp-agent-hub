// What stands around a running scenario, drawn (../src/components/scenarios/Panel.tsx) — JSX, so outside the mutation runner; the playing itself is
// in scenario-game.test.ts and scenario-app.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { lang } from '../src/i18n/state';
import { gameStatus, sceneOf } from '../src/components/scenarios/engine';
import { GameRun } from '../src/components/scenarios/gameRun';
import { Panel, type PanelProps } from '../src/components/scenarios/Panel';
import { logLines } from '../src/components/scenarios/scenarioView';
import { GAMES } from './scenario-kit';

after(() => setLang('ko'));

const draw = (over: Partial<PanelProps> = {}) => renderToStaticMarkup(createElement(Panel, { kind: 'game', now: { name: 'Beach', about: 'Crabs' }, status: [], orders: [], at: null, log: [], ...over }));
const items = (h: string) => [...h.matchAll(/<li[^>]*class="([^"]*)"[^>]*>([^<]*)<\/li>/g)].map((m) => [m[2], m[1].includes('line-through') ? 'past' : m[1].includes('border-accent') ? 'now' : 'ahead']);

describe('the panel', () => {
  test('a game after its demo: the scene, the hearts and what is carried, every order behind it, and what happened — newest first', () => {
    const { doc } = GAMES.find((s) => s.name === 'our-game')!;
    const run = new GameRun(doc, 'demo', true);
    while (!run.demoOver) run.advance(1 / 60);
    const h = draw({ now: sceneOf(doc, run.st.scene) as PanelProps['now'], status: gameStatus(doc, run.st, lang()), orders: doc.demo, at: run.at, log: logLines(run.st.log) });
    for (const s of ['지금 장면', '빛의 방', '하트', '나무 검', '있음', '남은 적', '일어난 일', '빛의 조각을 찾았다']) assert.ok(h.includes(s), s);
    const log = [...h.matchAll(/tabular-nums">([\d.]+)초<\/span><span[^>]*>([^<]+)</g)].map((m) => Number(m[1]));
    assert.ok(log.length > 10 && log.every((t, i) => i === 0 || t <= log[i - 1]), log.join(' '));
  });

  test('the orders: behind, now, ahead — and none marked while a person plays', () => {
    const orders = ['door cave', 'fight', 'leave east'];
    const h = draw({ orders, at: 1 });
    assert.deepEqual(items(h), [['door cave', 'past'], ['fight', 'now'], ['leave east', 'ahead']]);
    assert.equal(h.split('aria-current="step"').length, 2);
    assert.deepEqual(items(draw({ orders, at: null })).map((x) => x[1]), ['ahead', 'ahead', 'ahead']);
    assert.ok(!draw().includes('시연 차례'), 'no demo, no list of orders');
  });

  test('a screen reader hears the scene and what happens', () => {
    const h = draw({ log: [{ when: '1', text: 'a' }] });
    assert.match(h, /<p aria-live="polite"[^>]*>Beach<\/p>/);
    assert.match(h, /<ol role="log"/);
    assert.ok(draw().includes('아직 없습니다'));
  });

  test('what an agent wrote is text, and in English no Korean is left', async () => {
    const h = draw({ now: { name: '<b>x</b>', about: '<script>' }, log: [{ when: '1', text: '<i>' }], orders: ['<u>'] });
    assert.ok(h.includes('&lt;b&gt;x&lt;/b&gt;') && h.includes('&lt;script&gt;') && h.includes('&lt;i&gt;') && h.includes('&lt;u&gt;'));
    await setLang('en');
    assert.doesNotMatch(draw({ status: [{ key: 'a', name: 'Hearts', value: '3' }], orders: ['fight'], at: 0 }), /[가-힣]/);
    assert.deepEqual(logLines([{ t: 1.25, scene: 'a', note: ['healed'] }, { note: ['told', 'Saved'] }]), [
      { when: '1.3 s', text: 'Hearts filled' },
      { when: '2', text: 'Saved' },
    ]);
    await setLang('ko');
  });
});
