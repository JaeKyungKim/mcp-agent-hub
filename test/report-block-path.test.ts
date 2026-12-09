// 블록 안 경로(src/reports/block-path.ts · ③-1 창 읽기 · ③-2 고치기 공용) — 계약을 고정한다:
//   ① 문법 = 칸 이름 + [번호] 를 . 로 · 틀린 꼴은 null(조용히 고치지 않는다) · formatPath 는 parsePath 의 역
//   ② 해석은 자기 칸만(프로토타입 칸 없음) · 실패는 막힌 자리(at)
//   ③ 창으로 받을 칸 — 무게 기준 · 큰 것부터 · 섹션 안까지 · 상한
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { formatPath, parsePath, resolvePath, windowableFields } from '../src/reports/block-path';

test('① parsePath · formatPath — 맞는 꼴은 왕복 · 틀린 꼴은 null', () => {
  for (const s of ['content', 'body[2]', 'items[3].detail', 'blocks[1].content', 'rows[0][2]', 'a_b.c1']) {
    const p = parsePath(s);
    assert.ok(p, s);
    assert.equal(formatPath(p!), s);
  }
  assert.deepEqual(parsePath('items[3].detail'), ['items', 3, 'detail']);
  for (const s of ['', '.a', 'a.', 'a..b', 'a[', 'a[x]', '[0]', 'a[-1]', '1a', 'a b', 'a.[0]', 'x'.repeat(201)]) assert.equal(parsePath(s), null, s);
});

test('② resolvePath — 자기 칸만 · 범위 · 막힌 자리', () => {
  const block = { type: 'section', blocks: [{ type: 'code', content: 'x' }], items: [{ detail: 'd' }] };
  assert.deepEqual(resolvePath(block, ['blocks', 0, 'content']), { ok: true, value: 'x' });
  assert.deepEqual(resolvePath(block, ['items', 0, 'detail']), { ok: true, value: 'd' });
  assert.deepEqual(resolvePath(block, ['blocks', 3, 'content']), { ok: false, at: 'blocks[3]' });
  assert.deepEqual(resolvePath(block, ['nope']), { ok: false, at: 'nope' });
  assert.deepEqual(resolvePath(block, ['type', 0]), { ok: false, at: 'type[0]' });
  for (const k of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal(resolvePath(block, [k]).ok, false, k);
});

test('③ windowableFields — 무게 기준 · 큰 것부터 · 섹션 안까지 · 작은 칸 · 한 항목 배열은 빼고 · 상한', () => {
  const block = {
    type: 'section',
    title: '짧음',
    blocks: [
      { type: 'code', content: 'a'.repeat(5_000) },
      { type: 'table', columns: ['c'], rows: Array.from({ length: 50 }, (_, k) => [`행 ${k} ` + 'b'.repeat(40)]) },
      { type: 'callout', kind: 'info', text: 'c'.repeat(1_200) },
    ],
  };
  const f = windowableFields(block);
  assert.deepEqual(f.map((x) => x.path), ['blocks', 'blocks[0].content', 'blocks[1].rows', 'blocks[2].text']);
  assert.deepEqual(f[1], { path: 'blocks[0].content', kind: 'text', size: 5_000, weight: 5_000 });
  assert.equal(f[2].kind, 'items');
  assert.equal(f[2].size, 50);
  assert.equal(windowableFields(block, 1_000, 2).length, 2);
  assert.deepEqual(windowableFields({ type: 'hero', title: '머리' }), []);
});
