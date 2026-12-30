// The scenes of a scenario beside it, its map and its objects, drawn (../src/components/scenarios/SceneRow.tsx · SceneMap.tsx · ObjectList.tsx) —
// JSX, so outside the mutation runner; where things stand on the map is in scenario-map.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import type { LookObject } from '../src/components/scenarios/engine';
import { ObjectList, type ObjectsProps } from '../src/components/scenarios/ObjectList';
import { SceneMap } from '../src/components/scenarios/SceneMap';
import { SampleScreen } from '../src/components/scenarios/ScenarioScreen';
import { SceneRow } from '../src/components/scenarios/SceneRow';
import { screenWith, TWELVE } from './scenario-kit';

after(() => setLang('ko'));

const of = (name: string) => TWELVE.find((s) => s.name === name)!;
/** What a person sees or hears of it, without the marks */
const words = (h: string) => h.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

describe('the scenes beside a running scenario', () => {
  test('all of them in order, with number and name, and exactly one marked as the one it is in', () => {
    for (const { name, doc } of TWELVE) {
      const places = doc.kind === 'game' ? doc.scenes : doc.screens;
      const h = renderToStaticMarkup(createElement(SceneRow, { doc, looks: null, now: places[1].id }));
      const names = [...h.matchAll(/<p class="[^"]*">(\d+) ([^<]*)<\/p>/g)].map((m) => [Number(m[1]), m[2]]);
      assert.deepEqual(names, places.map((p, i) => [i + 1, p.name ?? p.id]), name);
      assert.deepEqual([...h.matchAll(/<li[^>]*aria-current="true"[^>]*>/g)].length, 1, name);
      assert.ok(h.indexOf(`2 ${places[1].name ?? places[1].id}`) > h.indexOf('aria-current'), name);
      assert.match(h, /^<ol aria-label="(장면|화면) 목록" tabindex="0"/);
      assert.doesNotMatch(h.replace(/data-app[\s\S]*?<\/div>/g, ''), /<button|<a /, 'to look at, not to press');
    }
  });
});

describe('the map', () => {
  test('a screen reader gets it as a list: every scene, what it is about, and where each way leads — back only where one can go back', () => {
    const h = renderToStaticMarkup(createElement(SceneMap, { doc: of('our-game').doc, looks: null }));
    const spoken = words(h.slice(h.indexOf('<ol class="sr-only">')));
    for (const s of ['1 첫 들판', '문 → 2 할아버지의 동굴', '동쪽 → 3 바닷가 길', '잠긴 문 · 열쇠 1 → 7 용의 방', '닫힌 문 → 8 빛의 방', '모래게 셋이']) assert.ok(spoken.includes(s), s);
    assert.match(spoken, /3 바닷가 길[^|]*\|되돌아가면 → 1 첫 들판\|동쪽 → 4 호수의 다리\|/, 'east leads there, not back');
    assert.match(h, /<div aria-hidden="true" class="relative"/, 'and not the drawing as well');
    const oneWay = words(renderToStaticMarkup(createElement(SceneMap, { doc: of('haiku-files').doc, looks: null })));
    assert.ok(oneWay.includes('지우기 → 3 정리 끝') && oneWay.includes('목록으로 → 1 목록') && !oneWay.includes('되돌아가면 → 3') && !oneWay.includes('되돌아가면 → 2 판 이력'), oneWay.slice(-400));
  });

  test('the drawing: one box for each scene, the first one green, and the words of a line whole when the mouse is over them', () => {
    const { doc } = of('haiku-station');
    const h = renderToStaticMarkup(createElement(SceneMap, { doc, looks: null }));
    assert.equal(h.split('border-success').length - 1, 1);
    assert.ok(h.indexOf('1 ') > h.indexOf('border-success'));
    assert.match(h, /title="잠긴 문 · 발전실 열쇠 1"/);
    assert.equal(h.split('marker-end="url(#').length - 1, 2);
    assert.equal(h.split('marker-start="url(#').length - 1, 1, 'an arrow at both ends only where one can go back');
  });

  test('that the menus lead everywhere is said for the hub’s frame and for nothing else', () => {
    const note = (name: string) => renderToStaticMarkup(createElement(SceneMap, { doc: of(name).doc, looks: null })).includes('허브 틀의 메뉴로는');
    assert.deepEqual(['our-app', 'sonnet-bakery', 'our-game'].map(note), [true, false, false]);
  });
});

describe('the objects', () => {
  const draw = (over: Partial<ObjectsProps> = {}) => renderToStaticMarkup(createElement(ObjectList, { objects: of('our-game').objects, missing: [], looks: null, from: () => null, ...over }));

  test('each with its name, how it is written and how many pictures it has', () => {
    const h = words(draw());
    assert.ok(h.includes('|주인공|hero|글자 · 그림 8장|'), h.slice(0, 200));
    assert.ok(h.includes('|풀밭|grass|PNG · 그림 1장|'));
    assert.equal(draw().split('<li class="contents">').length - 1, of('our-game').objects.length);
  });

  test('where it came from, when the hub tells; what nobody has drawn yet stands there and cannot be opened', () => {
    const h = draw({ missing: ['ghost'], from: (n) => (n === 'hero' ? 'api-a · 직접 그림' : null) });
    assert.ok(words(h).includes('글자 · 그림 8장|api-a · 직접 그림|'));
    assert.ok(words(h).includes('어디서 — api-a · 직접 그림'));
    assert.match(h, /<button type="button" disabled="" class="[^"]*"><span[^>]*><\/span><b[^>]*>ghost<\/b><span[^>]*>아직 그림 없음<\/span><\/button>/);
  });

  test('the drawings of a sample come with the dashboard: said once above them and for the open one, not on every picture', async () => {
    const sample = () => words(renderToStaticMarkup(createElement(SampleScreen, { route: { name: 'sample:our-game', workspace: null, version: null, way: 'objects' } })));
    const h = sample();
    assert.ok(h.includes('|모두 대시보드와 함께 온 그림입니다.|') && h.includes('|어디서 — 대시보드와 함께 온 그림|'));
    assert.equal(h.split('대시보드와 함께 온 그림').length - 1, 2);
    await setLang('en');
    const en = sample();
    await setLang('ko');
    assert.ok(en.includes('|All of these drawings come with the dashboard.|') && en.includes('|From — comes with the dashboard|'));
  });

  test('beside the list one is open: its letters and its colours, or the cells of its PNG', () => {
    const { objects } = of('our-game');
    const hero = objects.find((o): o is LookObject & { how: 'pixels' } => o.name === 'hero' && o.how === 'pixels')!;
    const h = draw();
    assert.ok(h.includes(Object.values(hero.poses)[0][0].join('\n')) || h.includes((hero.poses.idle ?? [[]])[0].join('\n')));
    for (const [letter, colour] of Object.entries(hero.palette)) assert.ok(words(h).includes(`${letter} ${colour}`), letter);
    const sheets = objects.filter((o) => o.how === 'sheet');
    assert.match(words(draw({ objects: sheets })), /PNG에서 가져온 풀밭\|이미지 tiles\.png · 한 칸 16×16/);
  });

  test('a web app has none, and says so', () => {
    assert.match(words(draw({ objects: [] })), /오브젝트를 쓰지 않습니다/);
  });

  test('names are text, and in English no Korean is left', async () => {
    const X = '<img src=x>';
    const objects: LookObject[] = [{ name: 'x', label: X, how: 'pixels', palette: { a: '#ffffff' }, poses: { idle: [['a']] } }];
    const doc = screenWith([{ id: 'b', button: X, tap: [{ go: 'two' }] }], { screens: [{ id: 'two', name: X, body: { text: 'x' } }] });
    await setLang('en');
    const all = [draw({ objects, missing: ['y'], from: () => X }), renderToStaticMarkup(createElement(SceneMap, { doc, looks: null })), renderToStaticMarkup(createElement(SceneRow, { doc, looks: null, now: 'home' }))].join('');
    await setLang('ko');
    assert.ok(!all.includes('<img') && all.split('&lt;img src=x&gt;').length > 8, String(all.split('&lt;img src=x&gt;').length));
    assert.doesNotMatch(all, /[가-힣]/);
  });
});
