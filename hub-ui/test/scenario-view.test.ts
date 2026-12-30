// Scenarios tab — what is worked out without a page (../src/components/scenarios/scenarioView.ts) · mutations scenario-view.
//   ① addresses: the list, one scenario, its workspace, version and way — there and back; an address that names nothing is the list
//   ② the words of a list line: the kind, how the demo went, in both languages · the lines of the objects
//   ③ the scene that stands for a whole game
//   ④ the list: the workspaces and their scenarios in order, what a search and a kind leave, the numbers in titles, the archived ones apart
//   ⑤ the page keeps the list while a scenario is open (from its source: effects do not run here)
//   ⑥ a story in several parts: together in the list, in their order; the parts around one of them; when the next one can follow
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { setLang } from '../src/i18n';
import { tabFromHash } from '../src/nav/menu';
import { demoText, hashForScenario, isTold, kindText, LIST_VIEW, liveliest, objectLines, partsAround, placeName, ratioOf, scenarioFromHash, scenarioListing, type ListView, type Route } from '../src/components/scenarios/scenarioView';
import { newApp, newGame, type AppState, type GameDoc, type GameState, type LookObject } from '../src/components/scenarios/engine';
import type { HubScenarioCard } from '../src/components/scenarios/wire';
import { APPS, AT, GAMES, line, TWELVE } from './scenario-kit';

after(() => setLang('ko'));

describe('① addresses', () => {
  const route = (over: Partial<Route>): Route => ({ name: 'first-game', workspace: null, version: null, way: 'run', ...over });

  test('the list, and the plain address of a scenario', () => {
    for (const h of ['', '#/scenarios', '#/scenarios/', '#/kanban/12']) assert.equal(scenarioFromHash(h), null, h);
    assert.deepEqual(scenarioFromHash('#/scenarios/first-game'), route({}));
    assert.equal(hashForScenario('first-game'), '#/scenarios/first-game');
  });

  test('there and back, with the workspace, the version and the way — always on the Scenarios tab', () => {
    for (const workspace of [null, 'shop-app', '한글 팀', 'a&b=c#d'])
      for (const version of [null, 3])
        for (const way of ['run', 'map', 'objects'] as const) {
          const r = route({ workspace, version, way });
          const h = hashForScenario(r.name, r);
          assert.deepEqual(scenarioFromHash(h), r, h);
          assert.equal(tabFromHash(h), 'scenarios');
        }
  });

  test('a sample of the dashboard has an address of its own that no stored scenario can have', () => {
    assert.equal(scenarioFromHash('#/scenarios/sample:our-game')?.name, 'sample:our-game');
    assert.equal(scenarioFromHash('#/scenarios/our:game'), null);
  });

  test('a name the hub would not give, a broken version and an unknown way', () => {
    for (const h of ['#/scenarios/First', '#/scenarios/-x', '#/scenarios/x', '#/scenarios/%3Cimg%3E', `#/scenarios/${'a'.repeat(61)}`, '#/scenarios/sample:']) assert.equal(scenarioFromHash(h), null, h);
    for (const v of ['0', '-1', '2x', '1e3', '']) assert.equal(scenarioFromHash(`#/scenarios/first-game?version=${v}`)?.version, null, v);
    assert.equal(scenarioFromHash('#/scenarios/first-game?way=edit')?.way, 'run');
  });
});

describe('② the words of a line', () => {
  test('the kind — an app with its frame, without one it is an empty window', () => {
    assert.equal(kindText({ kind: 'game' }), '게임');
    assert.equal(kindText({ kind: 'app', device: 'hub' }), '웹앱 · 허브 틀');
    assert.equal(kindText({ kind: 'app' }), '웹앱 · 빈 창');
  });

  test('how the demo went: seconds for a game, taps for an app, where and why it stopped, or that there is none', async () => {
    const seen: string[] = [];
    assert.deepEqual(demoText({ seen, secs: 37.6, ok: true, hearts: 2 }), { ok: true, text: '시연 끝까지 감 · 38초' });
    assert.deepEqual(demoText({ seen, secs: 9.6, ok: true, taps: 6 }), { ok: true, text: '시연 끝까지 감 · 6번 누름' });
    assert.deepEqual(demoText({ seen, secs: 3, ok: false, at: 2, cmd: 'fight', why: ['heroFell'] }), { ok: false, text: '시연이 2번째 줄 fight에서 멈춤 — 주인공이 쓰러졌다' });
    assert.deepEqual(demoText({ seen, secs: 3, ok: false, at: 3, cmd: null, why: ['notWon'] }), { ok: false, text: '시연이 끝에 닿지 못함 — win 에 닿지 않고 시연이 끝났다' });
    assert.deepEqual(demoText(null), { ok: null, text: '시연이 없음' });
    await setLang('en');
    assert.equal(demoText({ seen, secs: 3, ok: false, at: 2, cmd: 'fight', why: ['heroFell'] }).text, 'Demo stops at line 2 fight — the hero fell');
    assert.equal(demoText({ seen, secs: 1, ok: true, taps: 1 }).text, 'Demo runs to the end · 1 tap');
    await setLang('ko');
  });

  test('an object: letters or a PNG, all its pictures counted, then those nobody has drawn — with where each came from', () => {
    const objects: LookObject[] = [
      { name: 'hero', label: 'Hero', how: 'pixels', palette: {}, poses: { down: [['a'], ['a']], up: [['a']] } },
      { name: 'wall', how: 'sheet', image: 'i', cell: [16, 16], poses: { idle: [[0, 0]] } },
    ];
    assert.deepEqual(objectLines(objects, ['ghost'], (n) => (n === 'wall' ? 'api-a' : null)), [
      { name: 'hero', label: 'Hero', how: 'pixels', frames: 3, from: null },
      { name: 'wall', label: undefined, how: 'sheet', frames: 1, from: 'api-a' },
      { name: 'ghost', how: null, frames: 0, from: null },
    ]);
  });

  test('a small picture has the shape of the map of a game; every app has the same', () => {
    assert.deepEqual(APPS.map((s) => ratioOf(s.doc)), APPS.map(() => 16 / 11));
    assert.equal(ratioOf({ ...GAMES[0].doc, size: [20, 10] }), 2);
  });

  test('a scene or screen is called by its name, else by its id', () => {
    for (const { doc } of TWELVE) for (const p of doc.kind === 'game' ? doc.scenes : doc.screens) assert.equal(placeName(doc, p.id), p.name ?? p.id);
    assert.equal(placeName(TWELVE[0].doc, 'nowhere'), 'nowhere');
  });
});

test('③ the scene that stands for a game — where the most is going on: an enemy counts twice, a large one for all its cells; the first of equals', () => {
  const our = GAMES.find((s) => s.name === 'our-game');
  assert.equal(liveliest(our!.doc), 'lair', 'the dragon');
  const scene = (id: string, casts: string[]) => ({ id, map: [], things: casts.map((cast) => ({ cast, at: [1, 1] as [number, number] })) });
  const doc = (scenes: GameDoc['scenes']): GameDoc => ({
    kind: 'game',
    title: 't',
    size: [8, 6],
    tiles: {},
    solid: '',
    cast: { hero: { look: 'h' }, crab: { look: 'c', role: 'enemy' }, box: { look: 'b' }, dragon: { look: 'd', role: 'enemy', size: 2 } },
    start: { scene: scenes[0].id, at: [1, 1] },
    scenes,
  });
  assert.equal(liveliest(doc([scene('boxes', ['box', 'box', 'box']), scene('crabs', ['crab', 'crab'])])), 'crabs');
  assert.equal(liveliest(doc([scene('crabs', ['crab', 'crab', 'crab']), scene('lair', ['dragon'])])), 'lair');
  assert.equal(liveliest(doc([scene('a', []), scene('b', [])])), 'a');
});

describe('④ the list', () => {
  const [game, app] = [GAMES[0], APPS[0]];
  const card = (workspace: string, name: string, over: Partial<HubScenarioCard> = {}) => line(over.kind === 'app' ? app : game, { workspace, name, title: name, agent: 'nobody', ...over });
  /** As the hub sends them: the last one saved first, the archived ones at the end */
  const HUB = [
    card('beta', 'dream', { title: '10편 · 꿈', about: 'Under the sea' }),
    card('alpha', 'orders', { kind: 'app', agent: 'alpha-web-b' }),
    card('beta', 'dawn', { title: '2편 · 새벽' }),
    card('beta', 'desk', { title: '1편 · 책상', kind: 'app' }),
    card('gamma', 'lamp'),
    card('alpha', 'gone', { archivedAt: AT }),
    card('delta', 'draft', { archivedAt: AT, kind: 'app' }),
  ];
  const list = (view: Partial<ListView> = {}, workspace: string | null = null) => scenarioListing(HUB, workspace, { ...LIST_VIEW, ...view });
  const groups = (l: ReturnType<typeof list>) => l.groups.map((g) => `${g.workspace}: ${g.scenarios.map((s) => s.name).join(' ')}`);
  const away = (l: ReturnType<typeof list>) => l.archived.map((s) => s.name);

  test('every workspace: the one with the newest scenario first, its scenarios together, those that are archived apart', () => {
    const l = list();
    assert.deepEqual(groups(l), ['beta: dream dawn desk', 'alpha: orders', 'gamma: lamp']);
    assert.deepEqual([l.total, l.workspaces, l.shown, l.kinds], [5, 3, 5, { all: 5, game: 3, app: 2 }]);
    assert.deepEqual(away(l), ['gone', 'draft']);
  });

  test('one workspace: its own only, also of the archived ones', () => {
    const l = list({}, 'alpha');
    assert.deepEqual([groups(l), away(l), l.total, l.workspaces], [['alpha: orders'], ['gone'], 1, 1]);
    assert.deepEqual([groups(list({}, 'delta')), away(list({}, 'delta')), list({}, 'delta').total], [[], ['draft'], 0]);
  });

  test('a search looks at the title, the name, what it is about, the workspace and the agent — in any case', () => {
    for (const [query, found] of [['책상', 'desk'], ['DAWN', 'dawn'], [' the sea ', 'dream'], ['gamm', 'lamp'], ['Web-B', 'orders']]) assert.deepEqual(list({ query }).groups.flatMap((g) => g.scenarios.map((s) => s.name)), [found], query);
    assert.deepEqual([groups(list({ query: 'nowhere' })), list({ query: 'nowhere' }).total], [[], 5]);
  });

  test('the chips count what the search leaves; a kind takes the others away, archived or not', () => {
    const l = list({ query: 'beta', kind: 'app' });
    assert.deepEqual([groups(l), l.kinds, l.shown, l.total], [['beta: desk'], { all: 3, game: 2, app: 1 }, 1, 5]);
    assert.deepEqual(away(list({ kind: 'game' })), ['gone']);
    assert.deepEqual(away(list({ query: 'draft' })), ['draft']);
  });

  test('by title a number counts as a number: part 2 before part 10 — and the workspaces stay where they are', () => {
    const l = list({ sort: 'title' });
    assert.deepEqual(groups(l), ['beta: desk dawn dream', 'alpha: orders', 'gamma: lamp']);
    assert.deepEqual(away(l), ['draft', 'gone']);
    assert.deepEqual(groups(list({ kind: 'app' })), ['beta: desk', 'alpha: orders'], 'nor does a kind move them: beta still has the newest one');
  });
});

test('⑤ the page keeps the list while a scenario is open: what was set over it, what was unfolded, and how far down it was', () => {
  const page = readFileSync(new URL('../src/components/scenarios/ScenariosPage.tsx', import.meta.url), 'utf8');
  // the state is the page's own, and the list is hidden, not taken away
  for (const kept of ['const [view, setView] = useState<ListView>(LIST_VIEW);', 'const [folds, setFolds] = useState<Folds>(']) assert.ok(page.includes(kept), kept);
  assert.match(page, /\{listed && \(\s*<div\s+ref=\{listBox\}\s+hidden=\{!inList\}/);
  assert.match(page, /if \(!inList \|\| !listBox\.current\) return;\s+listBox\.current\.scrollTop = listTop\.current;/);
  assert.match(page, /if \(inList\) listTop\.current = e\.currentTarget\.scrollTop;/);
});

describe('⑥ a story in several parts', () => {
  const part = (workspace: string, name: string, series: [string, number] | null, over: Partial<HubScenarioCard> = {}) =>
    line(GAMES[0], { workspace, name, title: name, agent: 'nobody', ...(series ? { series: { name: series[0], part: series[1] } } : {}), ...over });
  /** The last one saved first */
  const HUB = [
    part('beta', 'tide', null),
    part('beta', 'night-3', ['Summer night', 3]),
    part('beta', 'lamp', null),
    part('beta', 'log-2', ['Log', 2]),
    part('beta', 'night-1', ['Summer night', 1], { title: 'a first one' }),
    part('beta', 'night-2', ['Summer night', 2]),
    part('beta', 'night-5', ['Summer night', 5]),
    part('gamma', 'night-4', ['Summer night', 4]),
    part('beta', 'night-4', ['Summer night', 4], { archivedAt: AT }),
    part('beta', 'log-1', ['Log', 1], { archivedAt: AT }),
  ];
  const list = (view: Partial<ListView> = {}, workspace: string | null = null) => scenarioListing(HUB, workspace, { ...LIST_VIEW, ...view });
  const bunches = (l: ReturnType<typeof list>, workspace = 'beta') => l.groups.find((g) => g.workspace === workspace)?.bunches.map((b) => `${b.series ?? '-'}: ${b.scenarios.map((s) => s.name).join(' ')}`);

  test('stands together where the first of its parts would stand, in the order of the parts', () => {
    assert.deepEqual(bunches(list()), ['-: tide', 'Summer night: night-1 night-2 night-3 night-5', '-: lamp', '-: log-2']);
    assert.deepEqual(bunches(list({ sort: 'title' })), ['Summer night: night-1 night-2 night-3 night-5', '-: lamp', '-: log-2', '-: tide']);
    assert.deepEqual(list().groups[0].scenarios.map((s) => s.name), ['tide', 'night-1', 'night-2', 'night-3', 'night-5', 'lamp', 'log-2'], 'the same in one line');
  });

  test('only in its own workspace, only of what is shown, and only when there are two', () => {
    assert.deepEqual(bunches(list(), 'gamma'), ['-: night-4']);
    assert.deepEqual(bunches(list({ query: 'night-3' })), ['-: night-3'], 'one part alone stands by itself');
    assert.deepEqual(list().archived.map((s) => s.name), ['night-4', 'log-1'], 'what is archived is not put together');
    assert.deepEqual(bunches(scenarioListing([part('beta', 'b', ['X', 2]), part('beta', 'a', ['X', 2])], null, LIST_VIEW)), ['X: b a'], 'two that say they are the same part stay as they were');
  });

  test('is found by its name', () => {
    assert.deepEqual(list({ query: 'summer NIGHT' }).groups.map((g) => g.scenarios.length), [4, 1]);
  });

  test('is as wide as its parts; the others beside each other are as wide as there are between two of them', () => {
    const across = (all: HubScenarioCard[]) => scenarioListing(all, null, LIST_VIEW).groups[0].across;
    const [a, b, c] = ['a', 'b', 'c'].map((n) => part('beta', n, null));
    const [x, y] = [part('beta', 'x', ['X', 1]), part('beta', 'y', ['X', 2])];
    assert.deepEqual([[a], [a, b, c], [x, y], [a, x, y, b], [a, b, x, y, c], [x, a, b, c, y]].map(across), [1, 3, 2, 2, 2, 3]);
  });

  test('the parts around one of them: the nearest that can be opened, in the same workspace', () => {
    const around = (name: string, n: number, workspace = 'beta', series = 'Summer night') => {
      const { before, next } = partsAround(HUB, workspace, name, { name: series, part: n });
      return [before?.name ?? null, next?.name ?? null];
    };
    assert.deepEqual([around('night-1', 1), around('night-2', 2), around('night-3', 3), around('night-5', 5)], [[null, 'night-2'], ['night-1', 'night-3'], ['night-2', 'night-5'], ['night-3', null]], 'the archived fourth is passed over');
    assert.deepEqual([around('night-4', 4, 'gamma'), around('log-2', 2, 'beta', 'Log')], [[null, null], [null, null]]);
    // an older version of the third part was the first one: it is not its own neighbour
    assert.deepEqual(around('night-3', 1), [null, 'night-2']);
    assert.deepEqual(partsAround(HUB, 'beta', 'tide', undefined), { before: null, next: null });
    const twice = [part('beta', 'new-2', ['X', 2]), part('beta', 'old-2', ['X', 2]), part('beta', 'x-1', ['X', 1])];
    assert.equal(partsAround(twice, 'beta', 'x-1', { name: 'X', part: 1 }).next?.name, 'new-2', 'of two that say they are the second the last one saved');
  });

  test('the next one can follow when the story is told: a game that was won, by whoever plays, or a demo that came to its end', () => {
    const st = (win?: boolean): GameState => ({ ...newGame(GAMES[0].doc), over: win === undefined ? null : { win, text: '', t: 0 } });
    const app: AppState = newApp(APPS[0].doc);
    const told = (mode: 'demo' | 'play', demoOver: boolean, stuck: unknown, moment: GameState | AppState) => isTold({ mode, demoOver, stuck, st: moment });
    assert.deepEqual([told('play', true, null, st(true)), told('demo', true, null, st(true)), told('demo', true, null, st()), told('demo', true, null, app)], [true, true, true, true]);
    assert.deepEqual([told('play', true, null, st(false)), told('play', true, null, app), told('demo', false, null, app), told('demo', true, ['heroFell'], app)], [false, false, false, false], 'lost · a person at an app, which has no end · in the middle · stopped half way');
  });
});
