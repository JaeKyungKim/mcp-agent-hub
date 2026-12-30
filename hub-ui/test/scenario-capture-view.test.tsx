// The window of a capture, drawn (../src/components/scenarios/CaptureDialog.tsx) — JSX, so outside the mutation runner; what goes into a capture is
// in scenario-capture.test.ts.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang } from '../src/i18n';
import { momentOf } from '../src/components/scenarios/capture';
import { CaptureView, type CaptureViewProps } from '../src/components/scenarios/CaptureDialog';
import { newApp, tap, type } from '../src/components/scenarios/engine';
import { GameRun } from '../src/components/scenarios/gameRun';
import { APPS, AT, GAMES } from './scenario-kit';

after(() => setLang('ko'));

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const { doc } = APPS.find((s) => s.name === 'our-app')!;
const rejecting = (text: string) => {
  const st = newApp(doc);
  for (const id of ['nav-kanban', 'card-k2', 'reject']) assert.ok(tap(doc, st, id).ok, id);
  if (text) type(doc, st, 'why', text);
  return st;
};
const none = () => undefined;
const draw = (over: Partial<CaptureViewProps> = {}) =>
  renderToStaticMarkup(createElement(CaptureView, { doc, moment: momentOf(rejecting('한도 문구도 넣어 주세요'), PNG), version: 3, stage: { at: 'ask' }, copied: null, onSave: none, onCopy: none, onClose: none, ...over }));
const words = (h: string) => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const buttons = (h: string) => [...h.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
const reply = { fileId: 'f_0123456789abcdef', fileName: 'our-app-v3-board.png', version: 3, place: 'board', createdAt: AT };

describe('before anything has left the page', () => {
  test('it shows the picture, the scene, the values — and every text that was typed, in full', () => {
    const h = draw();
    assert.match(h, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="Kanban — 결제 v2 출시 — 캡처한 그림"/);
    for (const s of ['|화면|Kanban — 결제 v2 출시 · 3판|', '|k2|review|', '|일어난 일|', '|입력 칸에 적힌 글도 담깁니다|', '고칠 것을 적어 주세요 — 한도 문구도 넣어 주세요', '이 워크스페이스의 에이전트가 파일 번호로 열 수 있습니다']) assert.ok(words(h).includes(s), s);
    assert.deepEqual(buttons(h), ['취소', '내려받고 허브에 저장']);
    // and all of it, to the letter
    assert.ok(h.includes('&quot;why&quot;: &quot;한도 문구도 넣어 주세요&quot;'));
  });

  test('that nothing was typed is said as well, where something could have been', () => {
    assert.ok(words(draw({ moment: momentOf(rejecting(''), PNG) })).includes('입력 칸에 적힌 글은 없습니다'));
    const game = new GameRun(GAMES.find((s) => s.name === 'our-game')!.doc, 'demo', true);
    const h = words(draw({ doc: game.doc, moment: momentOf(game.st, PNG) }));
    assert.ok(!h.includes('입력 칸') && h.includes('|장면|첫 들판 · 3판|') && h.includes('|하트|3 / 3|'), h);
  });

  test('without a picture it says so, and what is kept instead', () => {
    const h = draw({ moment: momentOf(rejecting(''), null) });
    assert.ok(!h.includes('<img') && words(h).includes('그림을 만들지 못했습니다. 장면과 상태만 담습니다'));
    assert.deepEqual(buttons(h), ['취소', '내려받고 허브에 저장']);
  });

  test('a sample is only downloaded', () => {
    const h = draw({ version: null });
    assert.deepEqual(buttons(h), ['취소', '내려받기']);
    assert.ok(words(h).includes('내려받기만 합니다') && !words(h).includes('파일 번호로 열 수 있습니다') && words(h).includes('|Kanban — 결제 v2 출시|'));
  });

  test('typed text is text', () => {
    const h = draw({ moment: momentOf(rejecting('<img src=x onerror=hit()>'), PNG) });
    assert.ok(h.includes('&lt;img src=x onerror=hit()&gt;') && h.split('<img').length === 2);
  });
});

describe('afterwards', () => {
  test('saved: the number, a button that copies it, and the name of the file', () => {
    const h = draw({ stage: { at: 'saved', reply } });
    assert.match(h, /<p class="[^"]*select-all[^"]*">f_0123456789abcdef<\/p>/);
    assert.deepEqual(buttons(h), ['번호 복사', '닫기']);
    assert.ok(words(h).includes('our-app-v3-board.png') && !words(h).includes('함께 담기는 것'));
    assert.match(draw({ stage: { at: 'saved', reply }, copied: true }), /role="status"[^>]*>번호를 복사했습니다\.</);
    assert.match(draw({ stage: { at: 'saved', reply }, copied: false }), /role="status"[^>]*>복사하지 못했습니다/);
  });

  test('while it is being saved it cannot be pressed twice', () => {
    assert.match(draw({ stage: { at: 'saving' } }), /<button type="button" data-first="" disabled=""/);
  });

  test('refused: why, and once more — or without the picture, when that is what was too large', () => {
    const failed = draw({ stage: { at: 'failed', why: '허브가 바쁩니다', tooLarge: false } });
    assert.ok(words(failed).includes('|허브가 바쁩니다|'));
    assert.deepEqual(buttons(failed), ['닫기', '다시 저장']);
    assert.deepEqual(buttons(draw({ stage: { at: 'failed', why: 'x', tooLarge: true } })), ['닫기', '그림 없이 저장']);
    assert.deepEqual(buttons(draw({ stage: { at: 'failed', why: 'x', tooLarge: true }, moment: momentOf(rejecting(''), null) })), ['닫기'], 'nothing is left to leave out');
  });

  test('in English no Korean of the window is left', async () => {
    const st = { screen: 'home', seen: ['home'], data: { n: 1 }, toast: null, taps: 0, log: [] };
    const plain = { kind: 'app' as const, title: 't', start: 'home', data: { n: 0, a: '' }, screens: [{ id: 'home', name: 'Home', body: { id: 'i', input: 'Name', value: '{a}' } }] };
    await setLang('en');
    const stages: CaptureViewProps['stage'][] = [{ at: 'ask' }, { at: 'saving' }, { at: 'saved', reply }, { at: 'downloaded', fileName: 'a.png' }];
    const all = stages.flatMap((stage) => [PNG, null].flatMap((p) => [3, null].map((version) => draw({ doc: plain, moment: momentOf(st, p), version, stage, copied: true })))).join('');
    await setLang('ko');
    assert.doesNotMatch(all, /[가-힣]/);
    assert.ok(all.includes('Download and keep at the hub'));
  });
});
