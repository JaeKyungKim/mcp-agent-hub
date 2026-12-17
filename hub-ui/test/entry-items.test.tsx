// An entry with item numbers on the screen (components/entries/EntryItems.tsx · Flow panel) — the hub stores such items as objects, so
// the plain list would show "[object Object]". An entry written as plain text is drawn as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { EntryChanges, EntryItemList } from '../src/components/entries/EntryItems';
import DetailPanel, { type Loaded } from '../src/components/main/DetailPanel';

const noop = () => undefined;
const entry = {
  id: 1590, kind: 'handoff', fromAgentId: 'w-p-a', toRole: 'r', summary: 's', status: 'active', createdAt: null, ackedAt: null, ackedBy: null,
};
const panel = (e: Extract<Loaded, { kind: 'entry' }>['e']) =>
  renderToStaticMarkup(
    createElement(DetailPanel, { workspace: 'w', target: { kind: 'entry', id: e.id }, onOpen: noop, onClose: noop, initial: { loaded: { kind: 'entry', e }, failed: null } }),
  );

test('numbers, whose turn, the status line, the question and what was closed', () => {
  const html = renderToStaticMarkup(
    createElement(EntryItemList, {
      items: [
        { id: '1569.p3', text: 'the plan <b>', from: 1569, now: 'half done', turn: 'user', ask: 'go on?' },
        { id: '1590.d1', closes: ['1569.p1', '1569.n2'] },
      ],
    }),
  );
  for (const s of ['1569.p3', '#1569 에서 이어 옴', 'the plan &lt;b&gt;', '지금 — half done', '사용자 차례', '물음 — go on?', '끝냄 — 1569.p1 · 1569.n2']) {
    assert.ok(html.includes(s), `${s}\n${html}`);
  }
  assert.match(html, /승인이 아니다/, 'the turn is what the author wrote, not an approval');
});

test('the Flow panel draws the items the hub resolved, never the stored objects', () => {
  const html = panel({
    ...entry,
    decided: null,
    pending: '[{"same":"1569.p3"}]',
    nextActions: '["plain"]',
    items: { decided: null, pending: [{ id: '1569.p3', text: 'carried text', from: 1569 }], nextActions: [{ id: '1590.n1', text: 'plain' }] },
    changes: { previous: 1569, new: 1, updated: 0, same: 1, closed: 0, missing: ['1569.n4'] },
  });
  assert.ok(html.includes('carried text'));
  assert.ok(!html.includes('object Object'));
  assert.ok(html.includes('새 1 · 바뀜 0 · 그대로 1 · 닫힘 0'));
  assert.ok(html.includes('이어지지 않음 1 (1569.n4)'));
});

test('plain text — the same list as before, no numbers', () => {
  const html = panel({ ...entry, decided: '["a"]', pending: '["b","c"]', nextActions: null });
  assert.match(html, /<ul class="list-disc list-outside pl-5 space-y-0.5"><li>b<\/li><li>c<\/li><\/ul>/);
  assert.ok(!html.includes('1590.p1'));
});

test('the line about changes — a first handoff, and more missing items than listed', () => {
  const line = (c: Partial<Parameters<typeof EntryChanges>[0]['changes']>) =>
    renderToStaticMarkup(createElement(EntryChanges, { changes: { previous: null, new: 2, updated: 0, same: 0, closed: 0, missing: [], ...c } }));
  assert.ok(line({}).includes('첫 인계 — 새 2'));
  assert.ok(!line({}).includes('이어지지 않음'));
  assert.ok(line({ previous: 1, missing: ['1.p1'], missing_more: 4 }).includes('이어지지 않음 5'));
});
