// 리포트 블록 단위 새 판 — 연산 적용(src/reports/block-ops.ts · 설계 docs/DESIGN-report-block-update.md 2 절 · 4 절) — 계약을 고정한다:
//   ① 번호는 모두 바탕 판 기준(연산 순서를 바꿔도 결과가 같다 · 같은 자리 넣기만 준 순서)
//   ② 안 바꾼 블록은 바탕 판의 것 그대로(같은 참조 → 같은 바이트) · 바탕 판을 건드리지 않는다
//   ③ 거절 = 범위 · 한 자리 두 연산 · expect_type · {i, block} 감싼 꼴 — 첫 거절 하나와 그 연산 번호
//   ④ meta 얕은 합치기 — 준 키만 · null 은 지움 · 바뀐 것이 없으면 바탕 판 meta 그대로
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { applyBlockOps, isWrappedBlock, mergeMeta, toBlockOps, type BlockOp } from '../src/reports/block-ops';

const hero = { type: 'hero', title: '머리' };
const sec = { type: 'section', num: '01', title: '배경', blocks: [{ type: 'bullets', items: [{ text: '하나' }] }] };
const callout = { type: 'callout', kind: 'info', text: '알림' };
const table = { type: 'table', headers: ['a'], rows: [['1']] };
const concl = { type: 'conclusion', title: '맺음' };
const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(deepFreeze);
    Object.freeze(x);
  }
  return x;
};
const BASE = deepFreeze([hero, sec, callout, table, concl]);
const nb = (title: string) => ({ type: 'callout', kind: 'good', text: title });

const ok = (r: ReturnType<typeof applyBlockOps>) => {
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};
const no = (r: ReturnType<typeof applyBlockOps>, code: string, op_index: number) => {
  assert.equal(r.ok, false, JSON.stringify(r));
  if (r.ok) return r;
  assert.equal(r.code, code);
  assert.equal(r.op_index, op_index);
  assert.ok(r.message.length > 0);
  return r;
};

test('① replace — 그 자리만 바뀌고 나머지는 바탕 판의 같은 참조', () => {
  const x = nb('바꿈');
  const r = ok(applyBlockOps(BASE, [{ op: 'replace', i: 2, block: x }]));
  assert.deepEqual(r.blocks, [hero, sec, x, table, concl]);
  for (const k of [0, 1, 3, 4]) assert.equal(r.blocks[k], BASE[k]);
  assert.deepEqual(r.applied, { replaced: 1, inserted: 0, removed: 0 });
  assert.deepEqual(r.origin, [null, null, 0, null, null]);
  assert.equal(r.unchanged, false);
});

test('① insert — 맨 앞 · 가운데 · 맨 끝(before = 블록 수) · 같은 자리 여럿은 준 순서', () => {
  const [a, b, c, d] = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ'].map(nb);
  const r = ok(applyBlockOps(BASE, [
    { op: 'insert', before: 5, block: d },
    { op: 'insert', before: 2, block: b },
    { op: 'insert', before: 0, block: a },
    { op: 'insert', before: 2, block: c },
  ]));
  assert.deepEqual(r.blocks, [a, hero, sec, b, c, callout, table, concl, d]);
  assert.deepEqual(r.origin, [2, null, null, 1, 3, null, null, null, 0]);
  assert.deepEqual(r.applied, { replaced: 0, inserted: 4, removed: 0 });
});

test('① remove — 그 자리를 빼고 나머지 순서 그대로', () => {
  const r = ok(applyBlockOps(BASE, [{ op: 'remove', i: 0 }, { op: 'remove', i: 3 }]));
  assert.deepEqual(r.blocks, [sec, callout, concl]);
  assert.deepEqual(r.applied, { replaced: 0, inserted: 0, removed: 2 });
  assert.deepEqual(r.origin, [null, null, null]);
});

test('① 섞기 — 번호는 바탕 판 기준이라 앞의 넣기 · 빼기에 밀리지 않는다 · 연산 순서를 바꿔도 같다', () => {
  const [x, y, z] = ['넣음', '바꿈1', '바꿈4'].map(nb);
  const ops: BlockOp[] = [
    { op: 'insert', before: 1, block: x },
    { op: 'remove', i: 0 },
    { op: 'replace', i: 1, block: y },
    { op: 'remove', i: 2 },
    { op: 'replace', i: 4, block: z },
  ];
  const want = [x, y, table, z];
  const r = ok(applyBlockOps(BASE, ops));
  assert.deepEqual(r.blocks, want);
  assert.deepEqual(r.applied, { replaced: 2, inserted: 1, removed: 2 });
  assert.deepEqual(r.origin, [0, 2, null, 4]);
  // 거꾸로 준 순서 — 같은 자리 넣기가 하나뿐이라 결과가 같아야 한다
  const rev = ok(applyBlockOps(BASE, [...ops].reverse()));
  assert.deepEqual(rev.blocks, want);
});

test('① 넣기와 빼기는 같은 번호에 함께 올 수 있다(그 블록 앞에 넣고 그 블록을 뺀다 = 바꾸기와 같은 결과)', () => {
  const x = nb('대신');
  const r = ok(applyBlockOps(BASE, [{ op: 'remove', i: 2 }, { op: 'insert', before: 2, block: x }]));
  assert.deepEqual(r.blocks, [hero, sec, x, table, concl]);
  assert.deepEqual(r.applied, { replaced: 0, inserted: 1, removed: 1 });
});

test('② 바탕 판을 건드리지 않는다(얼린 배열에 적용해도 던지지 않고 바탕은 그대로) · 결과 바이트는 안 바꾼 블록이 그대로', () => {
  const before = JSON.stringify(BASE);
  const r = ok(applyBlockOps(BASE, [{ op: 'replace', i: 1, block: nb('섹션 대신') }, { op: 'insert', before: 0, block: nb('앞') }]));
  assert.equal(JSON.stringify(BASE), before);
  // 결과 = [앞, hero, 섹션 대신, callout, table, concl] — 뒤 셋은 바탕 판 2~4 번과 바이트까지 같다
  assert.equal(JSON.stringify(r.blocks.slice(3)), JSON.stringify(BASE.slice(2)));
});

test('② unchanged — 같은 블록으로 바꾸면 true · 빈 연산도 true · 무엇이든 바뀌면 false', () => {
  assert.equal(ok(applyBlockOps(BASE, [{ op: 'replace', i: 3, block: structuredClone(table) }])).unchanged, true);
  assert.equal(ok(applyBlockOps(BASE, [])).unchanged, true);
  assert.equal(ok(applyBlockOps(BASE, [{ op: 'remove', i: 4 }])).unchanged, false);
  assert.equal(ok(applyBlockOps(BASE, [{ op: 'insert', before: 5, block: concl }])).unchanged, false);
});

test('② 빈 바탕 판 — 맨 끝(before = 0) 넣기만 된다', () => {
  const r = ok(applyBlockOps([], [{ op: 'insert', before: 0, block: hero }]));
  assert.deepEqual(r.blocks, [hero]);
  no(applyBlockOps([], [{ op: 'replace', i: 0, block: hero }]), 'op_index_out_of_range', 0);
});

test('③ 범위 — replace · remove 는 0~n-1 · insert 는 0~n · 음수 · 소수도 거절 · 블록 수를 알려 준다', () => {
  const r = no(applyBlockOps(BASE, [{ op: 'replace', i: 5, block: hero }]), 'op_index_out_of_range', 0);
  assert.equal(r.blocks, 5);
  assert.equal(r.index, 5);
  no(applyBlockOps(BASE, [{ op: 'remove', i: -1 }]), 'op_index_out_of_range', 0);
  no(applyBlockOps(BASE, [{ op: 'remove', i: 1.5 }]), 'op_index_out_of_range', 0);
  no(applyBlockOps(BASE, [{ op: 'insert', before: 6, block: hero }]), 'op_index_out_of_range', 0);
  no(applyBlockOps(BASE, [{ op: 'insert', before: -1, block: hero }]), 'op_index_out_of_range', 0);
  ok(applyBlockOps(BASE, [{ op: 'insert', before: 5, block: hero }]));
  ok(applyBlockOps(BASE, [{ op: 'remove', i: 4 }]));
});

test('③ 한 자리에 replace · remove 는 하나만 — 둘째 연산을 가리키고 첫째를 알려 준다', () => {
  const a = no(applyBlockOps(BASE, [{ op: 'insert', before: 0, block: hero }, { op: 'replace', i: 2, block: hero }, { op: 'remove', i: 2 }]), 'op_conflict', 2);
  assert.equal(a.other_op_index, 1);
  assert.equal(a.index, 2);
  no(applyBlockOps(BASE, [{ op: 'replace', i: 0, block: hero }, { op: 'replace', i: 0, block: hero }]), 'op_conflict', 1);
  no(applyBlockOps(BASE, [{ op: 'remove', i: 3 }, { op: 'remove', i: 3 }]), 'op_conflict', 1);
});

test('③ expect_type — 맞으면 지나가고 다르면 거절(그 자리의 실제 type 을 알려 준다)', () => {
  ok(applyBlockOps(BASE, [{ op: 'replace', i: 1, block: nb('x'), expect_type: 'section' }, { op: 'remove', i: 3, expect_type: 'table' }]));
  const r = no(applyBlockOps(BASE, [{ op: 'remove', i: 0 }, { op: 'replace', i: 2, block: nb('x'), expect_type: 'table' }]), 'op_target_mismatch', 1);
  assert.equal(r.expected, 'table');
  assert.equal(r.actual, 'callout');
  no(applyBlockOps(BASE, [{ op: 'remove', i: 4, expect_type: 'hero' }]), 'op_target_mismatch', 0);
});

test('③ {i, block} 감싼 꼴 — replace · insert 모두 wrapped_block · type 이 있는 블록은 감싼 꼴이 아니다', () => {
  const wrappedBlk = { i: 2, block: callout };
  no(applyBlockOps(BASE, [{ op: 'replace', i: 2, block: wrappedBlk }]), 'wrapped_block', 0);
  no(applyBlockOps(BASE, [{ op: 'remove', i: 0 }, { op: 'insert', before: 1, block: wrappedBlk }]), 'wrapped_block', 1);
  assert.equal(isWrappedBlock(wrappedBlk), true);
  assert.equal(isWrappedBlock({ type: 'code', i: 1, block: 'x' }), false);
  assert.equal(isWrappedBlock([1, 2]), false);
  assert.equal(isWrappedBlock(null), false);
  assert.equal(isWrappedBlock('x'), false);
});

test('③ 거절은 첫 번째 잘못된 연산 하나(그 앞 연산이 맞아도 아무것도 만들지 않는다)', () => {
  const r = applyBlockOps(BASE, [{ op: 'replace', i: 0, block: nb('a') }, { op: 'remove', i: 9 }, { op: 'replace', i: 0, block: nb('b') }]);
  no(r, 'op_index_out_of_range', 1);
  assert.equal('blocks' in r && Array.isArray(r.blocks), false);
});

test('④ mergeMeta — patch 가 없으면 바탕 그대로(같은 참조 · null 은 null)', () => {
  const m = { tag: 't', date: 'd' };
  assert.equal(mergeMeta(m, undefined), m);
  assert.equal(mergeMeta(null, undefined), null);
  assert.equal(mergeMeta(undefined, undefined), null);
});

test('④ mergeMeta — 준 키만 바꾸고 안 준 키 · 그 자리 순서는 그대로 · 새 키는 뒤에', () => {
  const m = deepFreeze({ tag: 't', date: 'd', footer: 'f' });
  const r = mergeMeta(m, { date: 'D', layout: 'plain' });
  assert.deepEqual(r, { tag: 't', date: 'D', footer: 'f', layout: 'plain' });
  assert.deepEqual(Object.keys(r!), ['tag', 'date', 'footer', 'layout']);
  assert.deepEqual(m, { tag: 't', date: 'd', footer: 'f' });
});

test('④ mergeMeta — null 은 그 키를 지운다 · 다 지우면 null · 바탕이 null 이어도 합친다', () => {
  assert.deepEqual(mergeMeta({ tag: 't', date: 'd' }, { tag: null }), { date: 'd' });
  assert.equal(mergeMeta({ tag: 't' }, { tag: null }), null);
  assert.deepEqual(mergeMeta(null, { tag: 'x' }), { tag: 'x' });
});

test('④ mergeMeta — 얕다: 객체 값은 통째로 바뀐다(안쪽을 합치지 않는다)', () => {
  assert.deepEqual(mergeMeta({ extra: { a: 1, b: 2 } }, { extra: { a: 9 } }), { extra: { a: 9 } });
});

test('④ mergeMeta — 실제로 바뀐 것이 없으면 바탕 meta 를 그대로(같은 값 · 없는 키를 지움 · 빈 patch)', () => {
  const m = { tag: 't', extra: { a: 1 } };
  assert.equal(mergeMeta(m, { tag: 't', extra: { a: 1 } }), m);
  assert.equal(mergeMeta(m, { nope: null }), m);
  assert.equal(mergeMeta(m, {}), m);
  const empty = {};
  assert.equal(mergeMeta(empty, { nope: null }), empty);
  assert.equal(mergeMeta(null, { nope: null }), null);
});

test('④ mergeMeta — "__proto__" 키는 칸이 될 뿐 프로토타입을 바꾸지 않는다', () => {
  const patch = JSON.parse('{"__proto__": {"polluted": true}, "tag": "t"}') as Record<string, unknown>;
  const r = mergeMeta(null, patch)!;
  assert.equal(Object.getPrototypeOf(r), Object.prototype);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(Object.keys(r).sort(), ['__proto__', 'tag']);
  assert.equal(JSON.stringify(r), '{"__proto__":{"polluted":true},"tag":"t"}');
});

test('⑤ toBlockOps — 연산별 필수 칸 · 받지 않는 칸은 거절(조용히 버리지 않는다) · undefined 칸은 준 것이 아니다', () => {
  const good = toBlockOps([{ op: 'replace', i: 0, block: hero, expect_type: 'hero' }, { op: 'insert', before: 1, block: hero, expect_type: undefined }, { op: 'remove', i: 2, block: undefined }]);
  assert.ok(good.ok, JSON.stringify(good));
  assert.equal(good.ops.length, 3);
  const extra = toBlockOps([{ op: 'insert', before: 0, block: hero, expect_type: 'hero' }]);
  assert.ok(!extra.ok && extra.code === 'op_invalid' && extra.op_index === 0);
  assert.deepEqual(!extra.ok && extra.fields, ['expect_type']);
  const missing = toBlockOps([{ op: 'remove', i: 0 }, { op: 'insert', block: hero }]);
  assert.ok(!missing.ok && missing.code === 'op_invalid' && missing.op_index === 1);
  assert.deepEqual(!missing.ok && missing.fields, ['before']);
  for (const op of ['move', undefined, 'toString', '__proto__']) {
    const r = toBlockOps([{ op, i: 0 }]);
    assert.ok(!r.ok && r.code === 'op_invalid', String(op));
  }
});
