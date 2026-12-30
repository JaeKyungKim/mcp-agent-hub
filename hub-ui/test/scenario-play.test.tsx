// What stands around a running scenario, drawn (../src/components/scenarios/Panel.tsx · Play.tsx · GamePlay.tsx): for the eye, for the keyboard and
// for a screen reader — JSX, so outside the mutation runner; the playing itself is in scenario-game.test.ts and scenario-app.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { lang } from '../src/i18n/state';
import { AppRun } from '../src/components/scenarios/appRun';
import { gameStatus, sceneOf } from '../src/components/scenarios/engine';
import { GameRun } from '../src/components/scenarios/gameRun';
import { Panel, type PanelProps } from '../src/components/scenarios/Panel';
import type { Looks } from '../src/components/scenarios/looks';
import { PlayApp, PlayGame } from '../src/components/scenarios/Play';
import { logLines } from '../src/components/scenarios/scenarioView';
import { APPS, GAMES } from './scenario-kit';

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
    assert.match(h, /<ol role="log" aria-label="일어난 일"/);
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

describe('a running scenario without looking at it', () => {
  // the drawings are made for the canvas, which is not there when this is drawn
  const looks: Looks = { frame: () => ({}) as HTMLCanvasElement, get: () => undefined };
  const game = (say: boolean) => {
    const run = new GameRun(GAMES.find((s) => s.name === 'our-game')!.doc, 'play', true);
    if (!say) run.st.say = null;
    return renderToStaticMarkup(createElement(PlayGame, { run, looks, calm: true, onScreen: () => undefined }));
  };
  const app = () => renderToStaticMarkup(createElement(PlayApp, { run: new AppRun(APPS.find((s) => s.name === 'our-app')!.doc, 'play') }));

  test('a game: what it is, how it is played, what is being said — and one element that takes the keys', () => {
    const h = game(true);
    const stage = /<div data-stage="" ([^>]*)>/.exec(h)?.[1] ?? '';
    for (const s of ['role="application"', 'aria-label="게임 화면 — 작은 검사의 첫 모험"', 'aria-describedby="scenario-how"', 'tabindex="0"']) assert.ok(stage.includes(s), s);
    assert.match(h, /<p id="scenario-how"[^>]*>.*방향키로 걷고 스페이스로 휘두릅니다\(나무 검\)/);
    assert.match(h, /<p class="sr-only" aria-live="polite">낯선 들판에서 눈을 떴다/);
    assert.match(game(false), /<p class="sr-only" aria-live="polite"><\/p>/, 'the place for it is there before the words are');
  });

  test('the pad: four directions and one button, each with a name, in both languages', async () => {
    const names = (h: string) => [...h.matchAll(/<button type="button" aria-label="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(names(game(true)), ['위로', '왼쪽으로', '오른쪽으로', '아래로']);
    // the one button says what it does now
    assert.match(game(true), />다음<\/button>/);
    assert.match(game(false), />확인<\/button>/, 'without a sword there is nothing to swing');
    await setLang('en');
    assert.deepEqual(names(game(true)), ['Up', 'Left', 'Right', 'Down']);
    await setLang('ko');
  });

  test('how it is played, then what the demo came to, in the same place — an order that cannot be carried out says why', () => {
    const { doc } = APPS.find((s) => s.name === 'our-app')!;
    const at = (run: AppRun) => renderToStaticMarkup(createElement(PlayApp, { run }));
    const shown = (h: string) => [/<p id="scenario-how" class="([^"]*)"/, /<p role="status" class="([^"]*)"/].map((re) => re.exec(h)![1] !== 'sr-only');
    const run = new AppRun(doc, 'demo');
    assert.deepEqual(shown(at(run)), [true, false]);
    while (!run.demoOver) run.next();
    assert.deepEqual(shown(at(run)), [false, true]);
    assert.match(at(run), /<p role="status"[^>]*>시연이 끝났습니다/);
    run.setMode('play');
    assert.deepEqual(shown(at(run)), [true, false]);
    const wrong = new AppRun({ ...doc, demo: ['tap nowhere'] }, 'demo');
    wrong.next();
    assert.match(at(wrong), /<p role="status"[^>]*>시연이 여기서 멈췄습니다 — [^<]*nowhere/);
  });

  test('demo or oneself is said by the buttons themselves; the scenes and the panel come after the scenario, not before it', () => {
    for (const h of [game(true), app()]) {
      assert.match(h, /aria-pressed="false"[^>]*>시연 보기</);
      assert.match(h, /aria-pressed="true"[^>]*>직접 해보기</);
      const [play, row, panel] = [h.search(/data-stage=""|data-frame=""/), h.search(/<ol aria-label="(장면|화면) 목록"/), h.indexOf('aria-label="지금 상태"')];
      assert.ok(play >= 0 && play < row && row < panel, `${play} ${row} ${panel}`);
    }
  });
});
