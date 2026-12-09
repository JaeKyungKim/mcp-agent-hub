// 기본 글 창 sliceText(src/util/limit.ts)가 서로게이트 쌍을 가르지 않는다(리포트 #2211 하 7.5 · 묶음 G3 · 2026-11-13).
//
// 옛 판: 창 끝이 쌍(이모지 등 한 글자) 한가운데면 앞쪽 반만 실었다 — 한도 안이면 그대로 나갔고(get_context 기본 창 ·
// get_context_snapshot · get_message), 다음 창은 뒤쪽 반으로 시작했다. 그 전 시험은 이모지만 써서 경계가 늘 쌍 사이였다.
//   ① 경계가 쌍 가운데 오게 앞 글자 수를 맞춘 자리 — 한 칸 당기고 next_offset 이 그 쌍 앞
//   ② max_chars=1 이 쌍 앞에 서면 그 쌍을 통째로(창이 비어 제자리 맴돌지 않게 — 응답 예산 글 창 windowAt 과 같은 규칙)
//   ③ 차례로 이어 읽으면 원문 그대로 · 조각 끝 · 처음에 반쪽 서로게이트 없음(창 크기 1 ~ 7 · 섞인 글)
//   ④ 대조군 — 쌍이 아닌 자리 · 끝 · 짝 없는 반쪽은 예전과 같다
//   ⑤ 툴 길 — get_context 기본 창(한도 안이라 sliceText 결과가 그대로 나가는 자리)
import './setup-testdb';

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db';
import { workspaces } from '../src/db/schema';
import { sliceText } from '../src/util/limit';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { makeToolHarness } from './helpers';

const HALF = /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/;

describe('sliceText — 서로게이트 쌍을 가르지 않는다(하 7.5)', () => {
  test('① 경계가 쌍 가운데(앞 글자 수를 맞춤) — 한 칸 당기고 next_offset 이 쌍 앞', () => {
    const s = 'ab😀cd'; // a b [hi lo] c d — offset 0 · max 3 이면 끝이 쌍 한가운데
    assert.deepEqual(sliceText(s, 0, 3), {
      text: 'ab',
      totalSize: 6,
      offset: 0,
      returned: 2,
      truncated: true,
      nextOffset: 2,
    });
    assert.deepEqual(sliceText(s, 2, 3), {
      text: '😀c',
      totalSize: 6,
      offset: 2,
      returned: 3,
      truncated: true,
      nextOffset: 5,
    });
    // 한글 + 이모지 — 글자 수를 맞춰 경계를 쌍 가운데에
    const k = '가나😀다';
    assert.equal(sliceText(k, 0, 3).text, '가나');
    assert.equal(sliceText(k, 1, 2).text, '나');
  });

  test('② max_chars=1 이 쌍 앞 — 그 쌍을 통째로(비지 않는다 · 나아간다)', () => {
    const s = 'a😀b';
    assert.deepEqual(sliceText(s, 1, 1), {
      text: '😀',
      totalSize: 4,
      offset: 1,
      returned: 2,
      truncated: true,
      nextOffset: 3,
    });
    assert.deepEqual(sliceText('😀', 0, 1), {
      text: '😀',
      totalSize: 2,
      offset: 0,
      returned: 2,
      truncated: false,
      nextOffset: null,
    });
  });

  test('③ 차례로 이어 읽으면 원문 그대로 · 조각마다 반쪽 없음', () => {
    const full = 'x😀😀가😀나다😀😀😀z' + '😀'.repeat(7) + '끝';
    for (let max = 1; max <= 7; max++) {
      let off = 0;
      let got = '';
      for (let guard = 0; guard < 200; guard++) {
        const w = sliceText(full, off, max);
        assert.ok(
          !HALF.test(w.text),
          `max=${max} offset=${off} 조각 ${JSON.stringify(w.text)} 에 반쪽`,
        );
        assert.ok(w.returned > 0, `max=${max} offset=${off} 빈 창(제자리)`);
        got += w.text;
        if (w.nextOffset === null) break;
        off = w.nextOffset;
      }
      assert.equal(got, full, `max=${max} 이어 읽기`);
    }
  });

  test('④ 대조군 — 쌍 사이 · 끝 · 짝 없는 반쪽 · 기본값은 예전과 같다', () => {
    assert.deepEqual(sliceText('😀😀', 0, 2), {
      text: '😀',
      totalSize: 4,
      offset: 0,
      returned: 2,
      truncated: true,
      nextOffset: 2,
    });
    assert.deepEqual(sliceText('abc', 1, 5), {
      text: 'bc',
      totalSize: 3,
      offset: 1,
      returned: 2,
      truncated: false,
      nextOffset: null,
    });
    // 짝 없는 앞쪽 반(뒤가 낮은 서로게이트가 아님) — 가를 쌍이 없으니 그대로
    assert.equal(sliceText('a\uD83Dbc', 0, 2).text, 'a\uD83D');
    // 끝에 붙은 쌍을 끝까지 읽는 창은 그대로(가르지 않는다)
    assert.equal(sliceText('ab😀', 0, 4).text, 'ab😀');
    assert.equal(sliceText('x'.repeat(30_000)).returned, 20_000);
    assert.equal(sliceText('abc', -5, 'x').offset, 0);
  });
});

describe('sliceText — 툴 길(get_context 기본 창)', () => {
  const WS = 'slice-sur-ws';
  db.insert(workspaces).values({ id: WS, name: 'slice' }).onConflictDoNothing().run();
  const { call } = makeToolHarness([registerSetContext, registerGetContext]);

  test('⑤ 한도 안의 창 — 끝이 쌍 가운데면 그 앞까지 · next_offset 을 따라가면 원문', async () => {
    const value = 'ab😀cd😀😀e';
    const set = await call('set_context', { workspace: WS, key: 'sur', value });
    assert.ok(!set.error, JSON.stringify(set));
    const first = await call('get_context', { workspace: WS, key: 'sur', offset: 0, max_chars: 3 });
    assert.equal(first.value, 'ab');
    assert.equal(first.next_offset, 2);
    let got = '';
    let off: number | null = 0;
    for (let i = 0; i < 20 && off !== null; i++) {
      const w = await call('get_context', { workspace: WS, key: 'sur', offset: off, max_chars: 3 });
      assert.ok(!HALF.test(w.value), `offset=${off} ${JSON.stringify(w.value)}`);
      got += w.value;
      off = w.next_offset ?? null;
    }
    assert.equal(got, value);
  });
});
