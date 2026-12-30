// What stands around a running scenario, drawn (../src/components/scenarios/Panel.tsx · Play.tsx · GamePlay.tsx): for the eye, for the keyboard and
// for a screen reader — JSX, so outside the mutation runner; the playing itself is in scenario-game.test.ts and scenario-app.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { lang } from '../src/i18n/state';
import { AppRun } from '../src/components/scenarios/appRun';
import { gameStatus, sceneOf, type GameDoc } from '../src/components/scenarios/engine';
import { Extras, NO_EXTRAS } from '../src/components/scenarios/extras';
import { GameRun } from '../src/components/scenarios/gameRun';
import { Panel, type PanelProps } from '../src/components/scenarios/Panel';
import type { Looks } from '../src/components/scenarios/looks';
import { PlayApp, PlayGame } from '../src/components/scenarios/Play';
import { logLines } from '../src/components/scenarios/scenarioView';
import { APPS, GAMES, line } from './scenario-kit';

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

  const NIGHT = JSON.parse(readFileSync(new URL('../../test/fixtures/scenarios/words/night-meadow.json', import.meta.url), 'utf8')).scenario as GameDoc;
  /** The buttons of the things to use as [name, off, what stands on it] — under the picture, and beside the pad */
  const uses = (run: GameRun) => {
    const h = renderToStaticMarkup(createElement(PlayGame, { run, looks, calm: true, onScreen: () => undefined }));
    const groups = [...h.matchAll(/<div role="group" aria-label="(?:쓸 수 있는 것|Things to use)"[^>]*>(.*?<\/button>)<\/div>/g)].map((m) => m[1]);
    const buttons = (g: string) => [...g.matchAll(/<button ([^>]*)>(.*?)<\/button>/g)].map((m) => [/aria-label="([^"]*)"/.exec(m[1])?.[1], /aria-disabled="([^"]*)"/.exec(m[1])?.[1], m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()]);
    return { h, groups, row: buttons(groups[0] ?? ''), pad: buttons(groups[1] ?? '') };
  };

  test('what the hero can use: under the picture with its key, on a phone beside the pad — named, with what is missing, and never `disabled`', () => {
    const run = new GameRun(NIGHT, 'play', true);
    run.st.has.tea = 2;
    const { h, groups, row, pad } = uses(run);
    assert.equal(groups.length, 2);
    assert.deepEqual(row, [
      ['별차 마시기, 2번 쓸 수 있음', 'false', '1 별차 마시기 ×2'],
      ['종 울리기, 종 필요', 'true', '2 종 울리기 종 필요'],
      ['별가루 뿌리기, 별가루 ×100만 필요', 'true', '3 별가루 뿌리기 별가루 ×100만 필요 ×0'],
    ]);
    assert.deepEqual(pad.map(([name, off, on]) => [name === row[0][0], off, on]), [[true, 'false', '별차 마시기 ×2'], [false, 'true', '종 울리기 종 필요'], [false, 'true', '별가루 뿌리기 별가루 ×100만 필요']]);
    assert.ok(groups.every((g) => !/ disabled(?:=|\s|>)/.test(g)), 'a button that is `disabled` loses the focus');
    assert.match(h, /그림 아래 단추는 1 · 2 · 3 키로도 누릅니다\..*가운데 단추는 적힌 일을 합니다\./);
    run.st.rest = { bell: 0.6 };
    assert.deepEqual(uses(run).row[1], ['종 울리기, 1초 뒤에 다시, 종 필요', 'true', '2 종 울리기 1초 뒤에 다시 · 종 필요']);
  });

  test('in English too, and a game with nothing to use says nothing of it', async () => {
    const quiet = game(false);
    assert.ok(!/쓸 수 있는 것|가운데 단추|1 · 2|data-use/.test(quiet));
    await setLang('en');
    try {
      const { h, row } = uses(new GameRun({ ...NIGHT, names: { bell: 'Bell', dust: 'Stardust', tea: 'Star tea' }, use: NIGHT.use!.slice(1).map((u) => ({ ...u, label: u.id })) }, 'play', true));
      assert.deepEqual(row.map((x) => x[2]), ['1 bell needs Bell', '2 dust needs Stardust ×1M ×0']);
      assert.match(h, /Use what is under the picture with 1 · 2\./);
      assert.doesNotMatch(/<p id="scenario-how".*?<\/p>/.exec(h)![0] + JSON.stringify(row), /[가-힣]/);
    } finally {
      await setLang('ko');
    }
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

  test('who takes over a demo that has stopped reads how it is done, and no longer that it stopped', () => {
    const run = new AppRun({ ...APPS.find((s) => s.name === 'our-app')!.doc, demo: ['tap nothing-there'] }, 'demo');
    const drawn = () => renderToStaticMarkup(createElement(PlayApp, { run }));
    run.next();
    assert.ok(run.stuck);
    assert.match(drawn(), /<p id="scenario-how" class="sr-only">/);
    run.setMode('play');
    assert.doesNotMatch(drawn(), /<p id="scenario-how" class="sr-only">/);
  });

  test('when the story has been told the next part of it is one press away — for an app and for a game, and not before', async () => {
    const next = { ...line(APPS[0]), name: 'part-two', title: 'The <second> part' };
    const at = (of: ReactElement, to: typeof next | null = next) => renderToStaticMarkup(createElement(Extras, { value: { ...NO_EXTRAS, next: to } }, of));
    const link = (h: string) => /<a href="#\/scenarios\/part-two\?ws=shop-app"[^>]*>.*?다음 편 — The &lt;second&gt; part/.test(h);
    const run = new AppRun(APPS.find((s) => s.name === 'our-app')!.doc, 'demo');
    const page = () => createElement(PlayApp, { run });
    assert.equal(link(at(page())), false, 'the demo has just begun');
    while (!run.demoOver) run.next();
    assert.equal(link(at(page())), true);
    assert.ok(!at(page(), null).includes('다음 편'), 'the last part');
    run.setMode('play');
    assert.equal(link(at(page())), false, 'a person has taken over');

    const game = new GameRun(GAMES.find((s) => s.name === 'our-game')!.doc, 'play', true);
    const stage = () => createElement(PlayGame, { run: game, looks, calm: true, onScreen: () => undefined });
    assert.equal(link(at(stage())), false);
    game.st.over = { win: false, text: '', t: 3 };
    assert.equal(link(at(stage())), false, 'who has fallen starts over');
    game.st.over = { win: true, text: '', t: 3 };
    assert.equal(link(at(stage())), true);
    await setLang('en');
    assert.ok(at(stage()).includes('Next part — The &lt;second&gt; part'));
    await setLang('ko');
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
