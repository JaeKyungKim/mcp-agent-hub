// 블록 안 칸 고치기(src/reports/block-ops.ts 의 edit_text · replace_rows · ③-2 · docs/DESIGN-anchor-requests-1019.md ③) — 계약을 고정한다:
//   ① 그 칸만 바뀐 사본 · 나머지 블록은 같은 참조 · 지나는 객체만 복사 · edited · origin · applied 의 text_edits · row_edits(있을 때만)
//   ② 위치 · 번호는 바탕 기준 — 같은 칸 여러 고치기는 순서를 바꿔도 같다 · 겹치면 op_conflict(범위 · 같은 점 넣기 둘 · 경로가 품음) ·
//      한 블록에 replace · remove 와 섞지 못함
//   ③ expect — 다르면 op_target_mismatch(실제 글) · 빈 expect 는 빈 칸만 · 글 범위(밖 · 정수 아님 · 서로게이트 쌍 가운데)
//   ④ 칸 오류(경로 꼴 · 없음 · 형) · replace_rows 의 [from, to) · toBlockOps 의 칸 · 자기 칸 "__proto__"
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { applyBlockOps, toBlockOps, type BlockOp } from '../src/reports/block-ops';
import { withPath } from '../src/reports/block-path';

const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(deepFreeze);
    Object.freeze(x);
  }
  return x;
};
const hero = { type: 'hero', title: '머리' };
const note = { type: 'callout', kind: 'info', text: 'alpha beta gamma' };
const sec = { type: 'section', num: '01', title: '배경', blocks: [{ type: 'bullets', items: [{ text: '하나' }] }] };
const rows3 = { type: 'table', headers: ['a'], rows: [['1'], ['2'], ['3']] };
const empty = { type: 'callout', kind: 'info', text: '' };
const EB = deepFreeze([hero, note, sec, rows3, empty]);
const nb = (text: string) => ({ type: 'callout', kind: 'good', text });
const et = (i: number, field: string, offset: number, expect: string, insert: string): BlockOp => ({ op: 'edit_text', i, field, offset, expect, insert });
const rr = (i: number, field: string, from: number, to: number, rows: unknown[]): BlockOp => ({ op: 'replace_rows', i, field, from, to, rows });

type Ok = Extract<ReturnType<typeof applyBlockOps>, { ok: true }>;
const ok = (r: ReturnType<typeof applyBlockOps>): Ok => {
  assert.ok(r.ok, JSON.stringify(r));
  return r as Ok;
};
const no = (r: ReturnType<typeof applyBlockOps>, code: string, op_index: number) => {
  assert.equal(r.ok, false, JSON.stringify(r));
  const f = r as Extract<ReturnType<typeof applyBlockOps>, { ok: false }>;
  assert.equal(f.code, code, JSON.stringify(r));
  assert.equal(f.op_index, op_index);
  assert.ok(f.message.length > 0);
  return f;
};
const text = (b: unknown) => (b as { text: string }).text;

test('① edit_text — 그 칸만 바뀐 사본 · 나머지 같은 참조 · edited · origin · applied.text_edits · 바탕 그대로', () => {
  const r = ok(applyBlockOps(EB, [et(1, 'text', 6, 'beta', 'BETA')]));
  assert.deepEqual(r.blocks[1], { type: 'callout', kind: 'info', text: 'alpha BETA gamma' });
  assert.notEqual(r.blocks[1], EB[1]);
  for (const k of [0, 2, 3, 4]) assert.equal(r.blocks[k], EB[k]);
  assert.deepEqual(r.edited, [false, true, false, false, false]);
  assert.deepEqual(r.origin, [null, 0, null, null, null]);
  assert.deepEqual(r.applied, { replaced: 0, inserted: 0, removed: 0, text_edits: 1 });
  assert.equal(note.text, 'alpha beta gamma');
});

test('① edit_text — 섹션 안 경로 · 지나는 객체만 복사(옆 칸은 같은 참조)', () => {
  const r = ok(applyBlockOps(EB, [et(2, 'blocks[0].items[0].text', 0, '하나', '둘')]));
  const s = r.blocks[2] as typeof sec;
  assert.equal(s.blocks[0].items[0].text, '둘');
  assert.equal(s.title, '배경');
  assert.notEqual(s.blocks, sec.blocks);
  assert.equal(sec.blocks[0].items[0].text, '하나');
});

test('① withPath — 경로의 객체 · 배열만 얕게 복사 · 없는 자리는 던진다', () => {
  const root = { a: { b: [1, { c: 'x' }] }, d: { e: 1 } };
  const out = withPath(root, ['a', 'b', 1, 'c'], 'y') as typeof root;
  assert.equal((out.a.b[1] as { c: string }).c, 'y');
  assert.equal(out.d, root.d);
  assert.equal((root.a.b[1] as { c: string }).c, 'x');
  assert.throws(() => withPath(root, ['a', 'z'], 1));
  assert.throws(() => withPath(root, ['a', 'b', 5], 1));
});

test('② 같은 칸 여러 고치기 — 위치는 바탕 기준 · 순서를 바꿔도 같다 · 맞닿은 범위는 된다', () => {
  const a = [et(1, 'text', 0, 'alpha', 'A'), et(1, 'text', 5, ' ', '_'), et(1, 'text', 11, 'gamma', 'G')];
  const r1 = ok(applyBlockOps(EB, a));
  const r2 = ok(applyBlockOps(EB, [...a].reverse()));
  assert.equal(text(r1.blocks[1]), 'A_beta G');
  assert.deepEqual(r2.blocks, r1.blocks);
  assert.equal(r1.applied.text_edits, 3);
  assert.equal(r2.origin[1], 0, 'origin = 그 블록을 고친 가장 앞 연산');
});

test('② 겹치면 op_conflict — 범위 · 같은 점 넣기 둘 · 한 경로가 다른 경로를 품음(두 순서) · 다른 칸은 된다', () => {
  no(applyBlockOps(EB, [et(1, 'text', 0, 'alpha', 'A'), et(1, 'text', 3, 'ha be', 'x')]), 'op_conflict', 1);
  no(applyBlockOps(EB, [rr(3, 'rows', 1, 1, [['x']]), rr(3, 'rows', 1, 1, [['y']])]), 'op_conflict', 1);
  no(applyBlockOps(EB, [rr(3, 'rows', 0, 1, [['x']]), et(3, 'rows[2][0]', 0, '3', '4')]), 'op_conflict', 1);
  no(applyBlockOps(EB, [et(3, 'rows[2][0]', 0, '3', '4'), rr(3, 'rows', 0, 1, [['x']])]), 'op_conflict', 1);
  ok(applyBlockOps(EB, [rr(3, 'rows', 0, 1, [['x']]), rr(3, 'rows', 1, 2, [['y']]), et(3, 'headers[0]', 0, 'a', 'b')]));
});

test('② 한 블록에 replace · remove 와 칸 고치기는 섞지 못한다(두 순서) · 그 앞에 넣기는 된다', () => {
  no(applyBlockOps(EB, [{ op: 'replace', i: 1, block: nb('x') }, et(1, 'text', 0, 'alpha', 'A')]), 'op_conflict', 1);
  no(applyBlockOps(EB, [et(1, 'text', 0, 'alpha', 'A'), { op: 'remove', i: 1 }]), 'op_conflict', 1);
  const r = ok(applyBlockOps(EB, [{ op: 'insert', before: 1, block: nb('앞') }, et(1, 'text', 0, 'alpha', 'A')]));
  assert.deepEqual(r.blocks.slice(1, 3), [nb('앞'), { type: 'callout', kind: 'info', text: 'A beta gamma' }]);
  assert.deepEqual(r.edited.slice(1, 3), [false, true]);
  assert.deepEqual(r.origin.slice(1, 3), [0, 1]);
});

test('③ expect — 다르면 op_target_mismatch(실제 글 · 크기) · 빈 expect 는 빈 칸만 · 끝을 넘으면 다름', () => {
  const m = no(applyBlockOps(EB, [et(1, 'text', 6, 'bata', 'x')]), 'op_target_mismatch', 0);
  assert.deepEqual([m.actual, m.size, m.offset], ['beta', 16, 6]);
  no(applyBlockOps(EB, [et(1, 'text', 6, '', 'x')]), 'expect_required', 0);
  assert.equal(text(ok(applyBlockOps(EB, [et(4, 'text', 0, '', '처음 글')])).blocks[4]), '처음 글');
  no(applyBlockOps(EB, [et(1, 'text', 14, 'gamma', 'x')]), 'op_target_mismatch', 0);
});

test('③ 글 범위 — offset 밖 · 음수 · 정수 아님 · 서로게이트 쌍 가운데는 text_range_invalid · 쌍 통째는 된다', () => {
  no(applyBlockOps(EB, [et(1, 'text', 17, 'x', 'y')]), 'text_range_invalid', 0);
  no(applyBlockOps(EB, [et(1, 'text', -1, 'a', 'y')]), 'text_range_invalid', 0);
  no(applyBlockOps(EB, [et(1, 'text', 1.5, 'l', 'y')]), 'text_range_invalid', 0);
  const emoji = 'a\u{1F600}b';
  const EM = [{ type: 'callout', kind: 'info', text: emoji }];
  no(applyBlockOps(EM, [et(0, 'text', 2, emoji.slice(2, 3), 'x')]), 'text_range_invalid', 0);
  no(applyBlockOps(EM, [et(0, 'text', 0, emoji.slice(0, 2), 'x')]), 'text_range_invalid', 0);
  assert.equal(text(ok(applyBlockOps(EM, [et(0, 'text', 1, emoji.slice(1, 3), '!')])).blocks[0]), 'a!b');
});

test('④ 칸 오류 — 경로 꼴 · 없는 칸(막힌 자리) · 글이 아님 · 배열이 아님 · 블록 번호 밖', () => {
  no(applyBlockOps(EB, [et(1, 'te xt', 0, 'a', 'b')]), 'field_invalid', 0);
  assert.equal(no(applyBlockOps(EB, [et(2, 'blocks[3].text', 0, 'a', 'b')]), 'field_not_found', 0).at, 'blocks[3]');
  no(applyBlockOps(EB, [et(3, 'rows', 0, 'a', 'b')]), 'field_not_text', 0);
  no(applyBlockOps(EB, [rr(1, 'text', 0, 1, [])]), 'field_not_array', 0);
  no(applyBlockOps(EB, [et(9, 'text', 0, 'a', 'b')]), 'op_index_out_of_range', 0);
});

test('④ replace_rows — [from, to) 바꾸기 · 넣기(from = to) · 맨 끝 · 빼기(rows = []) · 여럿 · 범위 밖 · rows 형', () => {
  const body = (r: Ok) => (r.blocks[3] as typeof rows3).rows;
  assert.deepEqual(body(ok(applyBlockOps(EB, [rr(3, 'rows', 1, 2, [['x'], ['y']])]))), [['1'], ['x'], ['y'], ['3']]);
  assert.deepEqual(body(ok(applyBlockOps(EB, [rr(3, 'rows', 0, 0, [['0']])]))), [['0'], ['1'], ['2'], ['3']]);
  assert.deepEqual(body(ok(applyBlockOps(EB, [rr(3, 'rows', 3, 3, [['4']])]))), [['1'], ['2'], ['3'], ['4']]);
  assert.deepEqual(body(ok(applyBlockOps(EB, [rr(3, 'rows', 0, 2, [])]))), [['3']]);
  const two = ok(applyBlockOps(EB, [rr(3, 'rows', 2, 3, [['c']]), rr(3, 'rows', 0, 1, [['a']])]));
  assert.deepEqual(body(two), [['a'], ['2'], ['c']]);
  assert.deepEqual(two.applied, { replaced: 0, inserted: 0, removed: 0, row_edits: 2 });
  no(applyBlockOps(EB, [rr(3, 'rows', 2, 4, [])]), 'op_index_out_of_range', 0);
  no(applyBlockOps(EB, [rr(3, 'rows', 2, 1, [])]), 'op_index_out_of_range', 0);
  no(applyBlockOps(EB, [{ op: 'replace_rows', i: 3, field: 'rows', from: 0, to: 1, rows: 'x' } as unknown as BlockOp]), 'op_invalid', 0);
});

test('④ 같은 글로 바꾸면 unchanged · 자기 칸 "__proto__" 를 고쳐도 프로토타입은 그대로', () => {
  assert.equal(ok(applyBlockOps(EB, [et(1, 'text', 6, 'beta', 'beta')])).unchanged, true);
  const odd = JSON.parse('{"type":"callout","kind":"info","text":"t","__proto__":"own"}');
  const b = ok(applyBlockOps([odd], [et(0, '__proto__', 0, 'own', 'mine')])).blocks[0] as Record<string, unknown>;
  assert.equal(Object.getPrototypeOf(b), Object.prototype);
  assert.equal(Object.getOwnPropertyDescriptor(b, '__proto__')?.value, 'mine');
  assert.equal(Object.getOwnPropertyDescriptor(odd, '__proto__')?.value, 'own');
  // 값이 객체인 자기 칸 "__proto__" 옆 칸을 고쳐도 — 복사본의 프로토타입이 그 객체가 되지 않고 자기 칸으로 남는다
  const obj = JSON.parse('{"type":"callout","kind":"info","text":"t","__proto__":{"polluted":true}}');
  const c = ok(applyBlockOps([obj], [et(0, 'text', 0, 't', 'u')])).blocks[0] as Record<string, unknown>;
  assert.equal(Object.getPrototypeOf(c), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyDescriptor(c, '__proto__')?.value, { polluted: true });
  assert.equal(c.text, 'u');
});

test('④ toBlockOps — 두 연산의 필수 칸 · 받지 않는 칸(delete · block)은 거절', () => {
  assert.ok(toBlockOps([{ op: 'edit_text', i: 0, field: 'text', offset: 0, expect: 'a', insert: 'b' }, { op: 'replace_rows', i: 1, field: 'rows', from: 0, to: 0, rows: [] }]).ok);
  const del = toBlockOps([{ op: 'edit_text', i: 0, field: 'text', offset: 0, expect: 'a', insert: 'b', delete: 1 }]);
  assert.ok(!del.ok && del.code === 'op_invalid');
  assert.deepEqual(!del.ok && del.fields, ['delete']);
  const miss = toBlockOps([{ op: 'edit_text', i: 0, field: 'text', offset: 0, insert: 'b' }]);
  assert.deepEqual(!miss.ok && miss.fields, ['expect']);
  const rows = toBlockOps([{ op: 'replace_rows', i: 0, field: 'rows', from: 0, to: 1, rows: [], block: hero }]);
  assert.deepEqual(!rows.ok && rows.fields, ['block']);
});
