// A captured moment of a scenario (../src/components/scenarios/capture.ts): a copy that nothing changes afterwards, every typed text named before
// it leaves the page, and the request the hub expects (wire.ts). Pure (mutations scenario-capture-page). The window: scenario-capture-view.test.tsx.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AppRun } from '../src/components/scenarios/appRun';
import { fileNameOf, fits, forXml, jsonOf, momentOf, requestOf, svgAddress, typedTexts } from '../src/components/scenarios/capture';
import { newApp, tap, type, type AppDoc } from '../src/components/scenarios/engine';
import { GameRun } from '../src/components/scenarios/gameRun';
import { CAPTURE_MAX_BYTES } from '../src/components/scenarios/wire';
import { APPS, BOATS, GAMES, screenWith } from './scenario-kit';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const form = (more: Partial<AppDoc> = {}): AppDoc =>
  screenWith(
    [
      { id: 'why', input: 'Why', value: '{why}' },
      { id: 'send', button: 'Send', tap: [{ set: { why: '' } }] },
      { each: 'rows', show: { id: 'memo', input: 'Memo', value: '{note}' } },
    ],
    { data: { why: '', rows: [{ note: '' }, { note: 'from the agent' }] }, ...more },
  );

/** Where a copy as JSON is not the same — a number that is none, a Map, a missing field of the state itself. A field inside that is `undefined` may
 *  go: for the engine it is not there either way. */
function lost(have: unknown, copy: unknown, at = 'state'): string[] {
  if (typeof have !== 'object' || have === null) return Object.is(have, copy) || (have === 0 && copy === 0) ? [] : [`${at}: ${String(have)} → ${String(copy)}`];
  if (![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(have))) return [`${at}: not plain`];
  return Object.entries(have).flatMap(([k, v]) => (v === undefined && at !== 'state' ? [] : lost(v, (copy as Record<string, unknown>)[k], `${at}.${k}`)));
}

describe('a moment', () => {
  test('is a copy: the scenario goes on, the moment stays', () => {
    const app = new AppRun(APPS.find((s) => s.name === 'our-app')!.doc, 'demo');
    app.next();
    const m = momentOf(app.st, PNG);
    const kept = JSON.stringify(m.state);
    while (!app.demoOver) app.next();
    assert.equal(JSON.stringify(m.state), kept);
    assert.notEqual(JSON.stringify(app.st), kept);
    assert.deepEqual([m.place, m.picture], ['report', PNG]);

    const game = new GameRun(GAMES[0].doc, 'demo', true);
    assert.equal(momentOf(game.st, null).place, GAMES[0].doc.start.scene);
  });

  test('loses nothing on its way to the hub, at any step of any demo', () => {
    let seen = 0;
    for (const { name, doc } of [...APPS, { name: 'lake-boats', doc: BOATS }]) {
      const run = new AppRun(doc, 'demo');
      for (; ; run.next()) {
        assert.deepEqual(lost(run.st, momentOf(run.st, null).state), [], name);
        seen += 1;
        if (run.demoOver) break;
      }
    }
    for (const { name, doc } of GAMES) {
      const run = new GameRun(doc, 'demo', true);
      for (let i = 0; !run.demoOver; i++) {
        run.advance(1 / 60);
        if (i % 40) continue;
        assert.deepEqual(lost(run.st, momentOf(run.st, null).state), [], name);
        seen += 1;
      }
    }
    assert.ok(seen > 200, String(seen));
  });

  test('goes to the hub with its picture, or without one as null', () => {
    const st = newApp(form());
    assert.deepEqual(requestOf(momentOf(st, PNG), 3), { version: 3, place: 'home', state: st, png: 'iVBORw0KGgo=' });
    assert.deepEqual(requestOf(momentOf(st, null), 3), { version: 3, place: 'home', state: st, png: null });
  });

  test('what is more than the hub takes is known before it is sent — in bytes, as it travels', () => {
    const state = newApp(form());
    const rest = JSON.stringify({ version: 3, place: 'home', state, png: '' }).length;
    const holds = (png: string) => fits({ version: 3, place: 'home', state, png });
    assert.equal(holds('A'.repeat(CAPTURE_MAX_BYTES - rest)), true);
    assert.equal(holds('A'.repeat(CAPTURE_MAX_BYTES - rest + 1)), false);
    assert.equal(holds('가'.repeat(CAPTURE_MAX_BYTES / 2)), false, 'a Korean letter is three bytes');
  });

  test('is downloaded under the name the hub gives its own copy; without a picture the file is the moment itself', () => {
    const st = newApp(form());
    assert.equal(fileNameOf('order-page', 3, momentOf(st, PNG)), 'order-page-v3-home.png');
    assert.equal(fileNameOf('order-page', 3, momentOf(st, null)), 'order-page-v3-home.json');
    assert.equal(fileNameOf('sample:our-app', null, momentOf(st, PNG)), 'our-app-home.png');
    assert.deepEqual(JSON.parse(jsonOf('order-page', 3, momentOf(st, null))), { scenario: 'order-page', version: 3, place: 'home', state: st });
  });
});

describe('the texts that go along', () => {
  test('what was typed, with the words of its input — also after the app has cleared it, also in a list', () => {
    const doc = form();
    const st = newApp(doc);
    assert.deepEqual(typedTexts(doc, st), [], 'what the agent wrote itself was not typed');
    type(doc, st, 'why', 'The limit is missing');
    tap(doc, st, 'send');
    type(doc, st, 'memo-1', 'two of them');
    assert.equal(st.data.why, '');
    assert.deepEqual(typedTexts(doc, st), [{ hint: 'Why', text: 'The limit is missing' }, { hint: 'Memo', text: 'two of them' }]);
    // … also where an input is pinned on a picture, by itself or in a box
    const map = screenWith([{ image: 'map', pins: [{ at: [1, 1], id: 'on', input: 'Note', value: '{on}' }, { at: [2, 2], row: [{ id: 'in', input: 'Name', value: '{in}' }] }] }], { data: { on: '', in: '' } });
    const at = newApp(map);
    type(map, at, 'on', 'here');
    type(map, at, 'in', 'Kim');
    assert.deepEqual(typedTexts(map, at), [{ hint: 'Note', text: 'here' }, { hint: 'Name', text: 'Kim' }]);
    // typed once more: named once
    type(doc, st, 'why', 'The limit is missing');
    assert.equal(typedTexts(doc, st).length, 2);
  });

  test('what stands in an input is named even when the list of what happened has forgotten it', () => {
    const doc = form();
    const st = newApp(doc);
    type(doc, st, 'why', 'first of all');
    type(doc, st, 'memo-2', 'in the list');
    for (let i = 0; i < 400; i++) {
      type(doc, st, i % 2 ? 'memo-1' : 'memo-2', i % 2 ? 'a' : 'in the list');
    }
    assert.ok(!st.log.some((l) => l.note[1] === 'first of all'), 'it is gone from the list');
    assert.deepEqual(typedTexts(doc, st).map((x) => x.text).sort(), ['a', 'first of all', 'in the list']);
  });
});

describe('page elements as a picture', () => {
  test('letters that XML does not know are left out — one of them, and there would be no picture', () => {
    assert.equal(forXml('a\u0000b\u000bc\u001fd\ufffee'), 'abcde');
    assert.equal(forXml('줄\n칸\t끝 😀'), '줄\n칸\t끝 😀');
    assert.equal(forXml('half \ud83d of one \ude00'), 'half  of one ');
  });

  test('the size on the page and the size of the picture, in an address that may be read back', () => {
    const a = svgAddress('<div>가 & 나</div>\u0001', 390, 540, 1.5);
    assert.ok(a.startsWith('data:image/svg+xml;charset=utf-8,'));
    const svg = decodeURIComponent(a.slice(a.indexOf(',') + 1));
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="585" height="810" viewBox="0 0 390 540"><foreignObject width="100%" height="100%"><div>가 & 나<\/div><\/foreignObject><\/svg>$/);
  });
});
