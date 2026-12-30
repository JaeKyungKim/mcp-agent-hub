// The list of the Scenarios tab, drawn (../src/components/scenarios/ScenarioList.tsx) — JSX, so outside the mutation runner; addresses, words and
// which scenarios are shown in which order are in scenario-view.test.ts. The pictures are drawn in the browser only.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import app from '../../src/scenarios/samples/our-app.json';
import game from '../../src/scenarios/samples/our-game.json';
import english from '../../src/scenarios/samples/lang/en.json';
import { rehearse, review, tellProblem, type ScenarioDoc } from '../src/components/scenarios/engine';
import { ScenarioListView, type ListProps } from '../src/components/scenarios/ScenarioList';
import { reworded, SAMPLES, sampleDemo } from '../src/components/scenarios/samples';
import { LIST_VIEW } from '../src/components/scenarios/scenarioView';
import type { HubScenarioCard } from '../src/components/scenarios/wire';
import { AT, line, TWELVE } from './scenario-kit';

after(() => setLang('ko'));

const NONE = { archived: false, samples: false };
const noop = () => {};
/** The list of one workspace unless a test says otherwise */
const draw = (scenarios: HubScenarioCard[], over: Partial<ListProps> = {}) =>
  renderToStaticMarkup(
    createElement(ScenarioListView, {
      hub: { scenarios, archived: scenarios.filter((s) => s.archivedAt !== null).length },
      workspace: 'shop-app',
      view: LIST_VIEW,
      onView: noop,
      folds: NONE,
      onFolds: noop,
      onWorkspace: noop,
      ...over,
    }),
  );
const links = (h: string) => [...h.matchAll(/<a href="([^"]+)" data-scenario="([^"]+)"/g)].map((m) => [m[2], m[1].replaceAll('&amp;', '&')]);

describe('every workspace', () => {
  const [a, b, c, d] = TWELVE;
  const hub = [line(a), line(b, { workspace: 'help-site', agent: 'help-site-web-b' }), line(c), line(d, { workspace: 'help-site', archivedAt: AT })];
  const all = (over: Partial<ListProps> = {}, more: Partial<ListProps['view']> = {}) => draw(hub, { workspace: null, view: { ...LIST_VIEW, ...more }, ...over });

  test('grouped, each group under the name of its workspace and how many it has — the head is a button that leads to it alone', () => {
    const h = all();
    assert.deepEqual([...h.matchAll(/data-group="([^"]+)"/g)].map((m) => m[1]), ['shop-app', 'help-site']);
    assert.match(h, /<h3[^>]*><button[^>]*>.*?shop-app.*?2편.*?이 워크스페이스만 보기.*?<\/button><\/h3>/);
    assert.deepEqual(links(h), [
      [a.name, `#/scenarios/${a.name}?ws=shop-app`],
      [c.name, `#/scenarios/${c.name}?ws=shop-app`],
      [b.name, `#/scenarios/${b.name}?ws=help-site`],
    ]);
    assert.ok(h.includes('워크스페이스 2곳, 시나리오 3편') && h.includes('>web-b<'));
    assert.ok(!h.includes('전체 워크스페이스 보기'), 'it is every workspace already');
  });

  test('an archived one is in no group, so it says which workspace it is of', () => {
    assert.match(all({ folds: { archived: true, samples: false } }), new RegExp(`data-scenario="${d.name}" data-workspace="help-site".*?${d.doc.title}<span[^>]*>help-site</span>`));
  });

  test('one workspace alone: no head over its lines, and the way back to all of them', () => {
    const h = draw(hub);
    assert.deepEqual(links(h).map(([name]) => name), [a.name, c.name]);
    assert.ok(!h.includes('data-group') && h.includes('전체 워크스페이스 보기') && h.includes('>2편<'));
  });

  test('the search, the order and the chips say what is set and what is left', () => {
    const h = all({}, { query: 'help-SITE', kind: b.doc.kind, sort: 'title' });
    assert.deepEqual(links(h).map(([name]) => name), [b.name]);
    assert.ok(h.includes('시나리오 3편 가운데 1편') && h.includes('value="help-SITE"') && h.includes('<option value="title" selected="">제목순</option>'));
    const chips = [...h.matchAll(/data-kind="(\w+)" aria-pressed="(\w+)"[^>]*>([^<]*)<span[^>]*>(\d+)</g)].map((m) => [m[3], Number(m[4]), m[2] === 'true']);
    const game = b.doc.kind === 'game';
    assert.deepEqual(chips, [['전체', 1, false], ['게임', game ? 1 : 0, game], ['웹앱', game ? 0 : 1, !game]]);
  });

  test('nothing matches: it says so and offers the way out — nothing to look through, no tools', () => {
    const none = all({}, { query: 'nowhere to be found' });
    assert.deepEqual(links(none), []);
    assert.ok(none.includes('맞는 시나리오가 없습니다.') && none.includes('조건 모두 지우기') && !none.includes('아직 시나리오가 없습니다'));
    const empty = draw([], { workspace: null });
    assert.ok(empty.includes('허브에 아직 시나리오가 없습니다') && !empty.includes('type="search"') && !empty.includes('data-kind'));
    assert.deepEqual(links(empty).map(([name]) => name), SAMPLES.map((s) => s.name), 'the samples are open');
  });
});

describe('the list', () => {
  const all = TWELVE.map((s) => line(s));

  test('every line: title, game or web app, how the demo went, who wrote it — and it leads to the scenario in its workspace', () => {
    const h = draw(all);
    assert.deepEqual(
      links(h),
      TWELVE.map((s) => [s.name, `#/scenarios/${s.name}?ws=shop-app`]),
    );
    for (const s of ['작은 검사의 첫 모험', '장면 8 · 오브젝트 28 · 1판', '시연 끝까지 감 · 38초', '아침에 결정 두 건을 처리한다', '웹앱 · 허브 틀', '웹앱 · 폰', '시연 끝까지 감 · 6번 누름', '12편']) assert.ok(h.includes(s), s);
    assert.ok(h.includes('>api-a<'), 'the agent without the name of the workspace');
  });

  test('a demo that stopped says where and why, in amber; a title is only ever text', () => {
    const h = draw([line(TWELVE[0], { title: '<img src=x onerror=alert(1)>', demo: { seen: [], secs: 1, ok: false, at: 2, cmd: 'fight', why: ['heroFell'] } })]);
    assert.match(h, /text-notice-text">시연이 2번째 줄 fight에서 멈춤/);
    assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;') && !h.includes('<img'));
  });

  test('archived ones are folded, counted, and shown apart from the others', () => {
    const some = [all[0], line(TWELVE[1], { archivedAt: AT })];
    const shut = draw(some);
    assert.match(shut, /aria-expanded="false"[^>]*>.*?보관한 것 1편/);
    assert.deepEqual(links(shut).length, 1);
    const open = draw(some, { folds: { archived: true, samples: false } });
    assert.ok(open.includes('1편') && open.indexOf('보관한 것 1편') < open.indexOf(`data-scenario="${TWELVE[1].name}"`));
    assert.ok(open.includes('보관함'));
    assert.ok(!draw([all[0]]).includes('보관한 것'), 'nothing archived, no fold');
  });

  test('the two samples: folded beside scenarios, open and ready to run when there are none — also in a hub without a workspace', () => {
    const samples = SAMPLES.map((s) => [s.name, `#/scenarios/${s.name}`]);
    assert.equal(samples.length, 2);
    assert.match(draw(all), /aria-expanded="false"[^>]*>.*?견본 2편/);
    assert.deepEqual(links(draw([all[0]], { folds: { archived: false, samples: true } })).slice(1), samples);
    const empty = draw([]);
    assert.deepEqual(links(empty), samples);
    assert.ok(empty.includes('아직 시나리오가 없습니다') && !empty.includes('aria-expanded'));
    const noWorkspace = draw([], { workspace: null, none: true });
    assert.deepEqual(links(noWorkspace), samples);
    assert.ok(noWorkspace.includes('아직 에이전트가 없습니다'));
    for (const s of SAMPLES) assert.equal(sampleDemo(s).ok, true, s.name);
  });

  test('in English no Korean is left but what is in the scenarios', async () => {
    await setLang('en');
    const some = [line(TWELVE[0], { title: 'A game' }), line(TWELVE[1], { title: 'An app', archivedAt: AT })];
    for (const [over, words] of [
      [{}, ['>1 scenario<', 'Show every workspace']],
      [{ workspace: null }, ['1 scenario in 1 workspace', 'Only this workspace', 'Newest first', 'Web apps']],
      [{ view: { ...LIST_VIEW, query: 'zzz' } }, ['0 of 1 scenario', 'No scenario matches.', 'Clear every filter']],
    ] as [Partial<ListProps>, string[]][]) {
      const h = draw(some, { folds: { archived: true, samples: true }, ...over });
      assert.doesNotMatch(h, /[가-힣]/);
      for (const s of [...words, '2 samples', 'Demo runs to the end']) assert.ok(h.includes(s), s);
    }
    assert.ok(draw(some, { folds: { archived: true, samples: false } }).includes('1 archived'));
    await setLang('ko');
  });
});

describe('the two samples in English', () => {
  const HANGUL = /[ㄱ-ㆎ가-힣]/;
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : typeof v === 'object' && v !== null ? Object.entries(v).flatMap(([k, x]) => [k, ...texts(x)]) : []);

  test('a text is replaced as a whole, also the words a demo types', () => {
    const words = { 문: 'Door', '고쳐 주세요': 'Please fix' };
    assert.deepEqual(reworded({ name: '문', at: [1, '문 앞'], demo: ['type why 고쳐 주세요', 'tap send'] }, words), {
      name: 'Door',
      at: [1, '문 앞'],
      demo: ['type why Please fix', 'tap send'],
    });
  });

  test('no Korean is left, and every line of the table is used', () => {
    assert.deepEqual(texts(reworded([game, app], english)).filter((s) => HANGUL.test(s)), []);
    const written = new Set(texts([game, app]));
    assert.deepEqual(Object.keys(english).filter((k) => !written.has(k)), []);
  });

  test('they pass the checks of the hub and their demos run to the end, as the Korean ones do', () => {
    for (const s of [game, app]) {
      const en = reworded(s, english);
      const r = review(en.scenario, en.objects);
      assert.deepEqual([r.ok, r.bad.map((p) => tellProblem(p, 'en')), r.warn.filter((p) => p.note[0] !== 'neverPressed').map((p) => tellProblem(p, 'en'))], [true, [], []]);
      assert.ok(r.demo?.ok);
      const ko = rehearse(s.scenario as unknown as ScenarioDoc);
      assert.deepEqual([r.demo.secs, r.demo.log.length, r.demo.seen], [ko.secs, ko.log.length, ko.seen]);
    }
  });

  test('the dashboard shows them in its own language', async () => {
    const titles = () => SAMPLES.map((s) => s.doc.title);
    await setLang('en');
    assert.deepEqual(titles(), [english[game.scenario.title as keyof typeof english], english[app.scenario.title as keyof typeof english]]);
    assert.equal(SAMPLES[0].doc, SAMPLES[0].doc);
    assert.ok(!HANGUL.test(JSON.stringify([SAMPLES.map((s) => [s.doc, s.objects]), SAMPLES.map((s) => sampleDemo(s))])));
    await setLang('ko');
    assert.deepEqual(titles(), [game.scenario.title, app.scenario.title]);
  });
});
