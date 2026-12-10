// 컨텍스트 **요약(summary) 축** — 읽기·쓰기·낡음 신호.
//
// ■ 왜 이 축이 따로 있나
// `shared_context.summary` 는 값 안이 아니라 **별도 컬럼**이다(schema.ts). 그런데 오래도록
// 저장만 분리돼 있고 **쓰기 경로가 안 분리돼 있었다**: 요약 한 줄을 고치려면 `set_context` 로
// value 전체를 다시 보내야 했다 — 라이브 전량 기준 **37배**(value 722,239자 / summary 19,674자,
// 2026-09-07 실측). 읽기도 반쪽이었다: `get_context` 가 summary 를 아예 안 줘서 한 키의 요약을
// 보려면 `list_context` 로 워크스페이스를 통째로 훑어야 했다.
//
// ■ 그리고 진짜 원인
// `patch_context` 는 summary 를 보존하면서 `updated_at` 만 올린다. 그래서 요약이 낡아도
// 타임스탬프는 오늘이고 **낡음을 알릴 신호가 없다**(실측: 현재 행이 남은 14키 중 4건이
// "요약 고정 · 값 20%+ 이동"). 그 신호가 `summary_updated_at` 이다.
//
// 영향 지도 = 리포트 #483.
import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerListContext } from '../src/tools/list-context';
import { registerSetContextSummary } from '../src/tools/set-context-summary';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerListContextSnapshots } from '../src/tools/context-snapshots';
import { laterIso, nextAfter, nextRowTime } from '../src/context/summary-axis';
import { makeToolHarness } from './helpers';

// Makes the same-millisecond case of a fast machine happen here: new Date() without arguments and Date.now() return one
// fixed instant while fn runs, then the real Date is put back.
async function atOneInstant(fn: () => Promise<void>): Promise<void> {
  const RealDate = Date;
  const FIXED = RealDate.parse('2026-12-02T03:00:00.000Z');
  class FrozenDate extends RealDate {
    constructor(...a: unknown[]) {
      if (a.length === 0) super(FIXED);
      else super(...(a as [string | number]));
    }
    static now() {
      return FIXED;
    }
  }
  globalThis.Date = FrozenDate as unknown as DateConstructor;
  try {
    await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

// 12-02 CI 러너(빠른 기계): set_context 두 번이 같은 ms 에 끝나 "요약을 바꾸면 축이 오른다" 가 깨졌다 — 시각에 기대지 않고 규칙으로 본다
test('⭐ 요약 축은 같은 ms 에 바뀌어도 오른다 — 앞 값보다 늦지 않으면 앞 값 + 1ms · updated_at 은 축보다 앞서지 않는다', () => {
  const t = '2026-12-02T03:00:00.000Z';
  assert.equal(nextAfter(null, t), t, '처음');
  assert.equal(nextAfter('2026-12-02T02:59:59.999Z', t), t, '앞 값보다 늦으면 지금');
  assert.equal(nextAfter(t, t), '2026-12-02T03:00:00.001Z', '같은 ms');
  assert.equal(nextAfter('2026-12-02T03:00:00.005Z', t), '2026-12-02T03:00:00.006Z', '앞 값이 더 늦으면(시계 되돌림) 앞 값 + 1ms');
  assert.equal(nextAfter('not-a-date', t), t, '앞 값이 깨졌으면 지금');
  assert.equal(laterIso('2026-12-02T03:00:00.001Z', t), '2026-12-02T03:00:00.001Z');
  assert.equal(laterIso(t, '2026-12-02T03:00:00.001Z'), '2026-12-02T03:00:00.001Z');
  // a row's time goes above the later of its two axes (12-10 — patch_context's value axis uses the same rule)
  assert.equal(nextRowTime(null, null, t), t, '처음');
  assert.equal(nextRowTime(t, '2026-12-02T02:00:00.000Z', t), '2026-12-02T03:00:00.001Z', '값 축이 늦으면 그 위로');
  assert.equal(nextRowTime('2026-12-02T02:00:00.000Z', '2026-12-02T03:00:00.004Z', t), '2026-12-02T03:00:00.005Z', '요약 축이 더 늦어도 그 위로');
});

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerListContext,
  registerSetContextSummary,
  registerPatchContext,
  registerListContextSnapshots,
]);

const WS = 'sumws';

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('A · get_context 가 summary 를 준다 — 세 모드 전부', () => {
  const JSON_VALUE = JSON.stringify({ alpha: 'A'.repeat(40), beta: { n: 1 } });

  before(async () => {
    await call('set_context', { key: 'a/json', value: JSON_VALUE, workspace: WS, summary: '요약 한 줄' });
    await call('set_context', { key: 'a/prose', value: 'x'.repeat(120), workspace: WS, summary: '산문 요약' });
    await call('set_context', { key: 'a/nosum', value: '{"z":1}', workspace: WS });
  });

  test('⭐ 기본 모드 (문자 창)', async () => {
    const r = await call('get_context', { key: 'a/json', workspace: WS });
    assert.equal(r.found, true);
    assert.equal(r.summary, '요약 한 줄');
  });

  test('⭐ keys_only 모드 — 값을 안 받아도 요약은 온다', async () => {
    const r = await call('get_context', { key: 'a/json', workspace: WS, keys_only: true });
    assert.equal(r.summary, '요약 한 줄');
    assert.ok(Array.isArray(r.items) && r.items.length > 0, '색인 자체도 정상이어야 한다');
  });

  test('⭐ paths 모드', async () => {
    const r = await call('get_context', { key: 'a/json', workspace: WS, paths: ['beta'] });
    assert.equal(r.summary, '요약 한 줄');
  });

  test('JSON 이 아닌 값(keys_only)에서도 온다 — 요약은 값 형식과 무관하다', async () => {
    const r = await call('get_context', { key: 'a/prose', workspace: WS, keys_only: true });
    assert.equal(r.is_json, false);
    assert.equal(r.summary, '산문 요약');
  });

  test('요약이 없으면 null 이다 — 빈 문자열로 지어내지 않는다', async () => {
    const r = await call('get_context', { key: 'a/nosum', workspace: WS });
    assert.equal(r.found, true);
    assert.equal(r.summary, null);
  });

  test('없는 키는 그대로 found:false (요약 필드를 지어내지 않는다)', async () => {
    const r = await call('get_context', { key: 'a/none', workspace: WS });
    assert.equal(r.found, false);
    assert.equal(r.summary, undefined);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('B · set_context_summary — 한 축만 바꾼다', () => {
  const VALUE = JSON.stringify({ body: 'B'.repeat(300) });

  before(async () => {
    await call('set_context', { key: 'b/doc', value: VALUE, workspace: WS, summary: '옛 요약', owner_id: undefined });
  });

  test('⭐ 요약이 바뀌고 **값은 그대로다** (이 툴의 존재 이유)', async () => {
    const r = await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '새 요약' });
    assert.equal(r.action, 'updated');
    assert.equal(r.summary, '새 요약');
    assert.equal(r.previous_summary, '옛 요약', '무엇을 덮었는지 돌려준다');

    const got = await call('get_context', { key: 'b/doc', workspace: WS });
    assert.equal(got.summary, '새 요약');
    assert.equal(got.value, VALUE, '값은 한 바이트도 안 바뀌어야 한다');
  });

  test('⭐ 스냅샷을 남기지 않는다 — 값 사고 직전 스냅샷을 밀어내지 않는다', async () => {
    const before = await call('list_context_snapshots', { key: 'b/doc', workspace: WS });
    await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '또 다른 요약' });
    const after = await call('list_context_snapshots', { key: 'b/doc', workspace: WS });
    assert.equal(
      (after.snapshots ?? []).length,
      (before.snapshots ?? []).length,
      '요약 편집은 파괴적 쓰기가 아니다 — 상한 5를 잠식하면 안 된다',
    );
  });

  test('updated_at 은 올라간다 (안 올리면 목록·UI 가 변경을 못 본다)', async () => {
    const before = await call('get_context', { key: 'b/doc', workspace: WS });
    await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: `t-${Date.now()}` });
    const after = await call('get_context', { key: 'b/doc', workspace: WS });
    assert.ok(after.updated_at > before.updated_at, `${String(before.updated_at)} → ${String(after.updated_at)}`);
  });

  test('같은 요약이면 아무것도 쓰지 않는다 (무변경 쓰기가 신호를 오염시킨다)', async () => {
    await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '고정' });
    const before = await call('get_context', { key: 'b/doc', workspace: WS });
    const r = await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '고정' });
    assert.equal(r.action, 'unchanged');
    const after = await call('get_context', { key: 'b/doc', workspace: WS });
    assert.equal(after.updated_at, before.updated_at, 'updated_at 도 안 움직여야 한다');
  });

  test('빈 문자열은 요약을 제거한다', async () => {
    await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '지울 것' });
    const r = await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '   ' });
    assert.equal(r.action, 'updated');
    assert.equal(r.summary, null);
    assert.equal((await call('get_context', { key: 'b/doc', workspace: WS })).summary, null);
  });

  test('⭐ 소유자는 바뀌지 않는다 — 요약 정정은 재저작이 아니다', async () => {
    await call('set_context', { key: 'b/owned', value: '{"v":1}', workspace: WS, summary: 's', owner_id: `${WS}-p-x` });
    const before = await call('get_context', { key: 'b/owned', workspace: WS });
    await call('set_context_summary', { key: 'b/owned', workspace: WS, summary: 's2', owner_id: `${WS}-p-x` });
    const after = await call('get_context', { key: 'b/owned', workspace: WS });
    assert.equal(after.owner_id, before.owner_id);
    assert.ok(before.owner_id, '픽스처 전제: 소유자가 실제로 있다');
  });

  test('없는 키 → context_not_found (요약만 따로 만들 수 없다) · 없는 워크스페이스 → workspace_not_found', async () => {
    assert.equal((await call('set_context_summary', { key: 'b/none', workspace: WS, summary: 'x' })).error, 'context_not_found');
    assert.equal((await call('set_context_summary', { key: 'b/doc', workspace: 'nows', summary: 'x' })).error, 'workspace_not_found');
  });

  test('⭐ 워크스페이스 격리 — 같은 키가 다른 앱에 있어도 안 건드린다', async () => {
    await call('register_agent', { workspace: 'sumws2', project: 'p', laptop: 'x' });
    await call('set_context', { key: 'shared/key', value: '{"a":1}', workspace: WS, summary: '내 것' });
    await call('set_context', { key: 'shared/key', value: '{"a":2}', workspace: 'sumws2', summary: '남의 것' });

    await call('set_context_summary', { key: 'shared/key', workspace: WS, summary: '내 것 고침' });
    assert.equal((await call('get_context', { key: 'shared/key', workspace: 'sumws2' })).summary, '남의 것');
  });

  test('list_context 가 새 요약을 보여준다 (사람이 훑는 자리)', async () => {
    await call('set_context_summary', { key: 'b/doc', workspace: WS, summary: '목록에 보일 요약' });
    const list = await call('list_context', { workspace: WS });
    const row = (list.contexts as { key: string; summary: string | null }[]).find((c) => c.key === 'b/doc');
    assert.equal(row?.summary, '목록에 보일 요약');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('C · summary_updated_at — 요약이 낡았음을 감지 가능하게 (drizzle/0024)', () => {
  test('⭐ 값만 고치면 요약 축은 **안 움직인다** (그게 이 컬럼의 존재 이유)', async () => {
    await call('set_context', { key: 'c/doc', value: '{"n":1}', workspace: WS, summary: '요약 v1' });
    const t0 = await call('get_context', { key: 'c/doc', workspace: WS });
    assert.ok(t0.summary_updated_at, '최초 등록에 요약이 있으면 축이 찍힌다');

    // set_context 로 값만 교체(요약 인자 생략 → 보존)
    await call('set_context', { key: 'c/doc', value: '{"n":2}', workspace: WS });
    const t1 = await call('get_context', { key: 'c/doc', workspace: WS });
    assert.equal(t1.summary, '요약 v1', '요약은 보존');
    assert.equal(t1.summary_updated_at, t0.summary_updated_at, '요약 축은 안 움직여야 한다');
    assert.ok(t1.updated_at > t0.updated_at, '값 축은 움직인다');
  });

  test('⭐ patch_context 로 값을 고쳐도 요약 축은 안 움직인다 (실제로 낡던 경로)', async () => {
    await call('set_context', { key: 'c/patch', value: '{"a":"XX"}', workspace: WS, summary: '요약' });
    const t0 = await call('get_context', { key: 'c/patch', workspace: WS });
    const p = await call('patch_context', {
      key: 'c/patch', workspace: WS, old_text: 'XX', new_text: 'YY', expected_count: 1,
    });
    assert.ok(!p.error, `패치가 실패했다: ${JSON.stringify(p)}`);
    const t1 = await call('get_context', { key: 'c/patch', workspace: WS });
    assert.equal(t1.summary_updated_at, t0.summary_updated_at);
    assert.ok(t1.updated_at > t0.updated_at, '값 축만 움직인다 — 여기서 요약이 조용히 낡는다');
  });

  test('set_context_summary 는 요약 축을 올린다', async () => {
    await call('set_context', { key: 'c/fix', value: '{"n":1}', workspace: WS, summary: '낡은 요약' });
    const t0 = await call('get_context', { key: 'c/fix', workspace: WS });
    await call('set_context_summary', { key: 'c/fix', workspace: WS, summary: '고친 요약' });
    const t1 = await call('get_context', { key: 'c/fix', workspace: WS });
    assert.ok(t1.summary_updated_at > t0.summary_updated_at);
  });

  test('set_context 로 요약을 **실제로 바꾸면** 축이 오른다', async () => {
    await call('set_context', { key: 'c/both', value: '{"n":1}', workspace: WS, summary: 's1' });
    const t0 = await call('get_context', { key: 'c/both', workspace: WS });
    await call('set_context', { key: 'c/both', value: '{"n":2}', workspace: WS, summary: 's2' });
    const t1 = await call('get_context', { key: 'c/both', workspace: WS });
    assert.ok(t1.summary_updated_at > t0.summary_updated_at, '요약이 달라졌으므로 오른다');
  });

  test('⭐ 요약을 잇달아 바꿔도(같은 ms 가 겹쳐도) 축은 매번 오른다 — set_context · set_context_summary 둘 다(12-02 CI 러너)', async () => {
    const axes: string[] = [];
    await atOneInstant(async () => {
      for (let i = 0; i < 12; i++) {
        if (i % 2 === 0) await call('set_context', { key: 'c/burst', value: `{"n":${i}}`, workspace: WS, summary: `b${i}` });
        else await call('set_context_summary', { key: 'c/burst', workspace: WS, summary: `b${i}` });
        const r = await call('get_context', { key: 'c/burst', workspace: WS });
        axes.push(r.summary_updated_at);
        assert.ok(r.updated_at >= r.summary_updated_at, `updated_at 이 축보다 앞선다: ${r.updated_at} < ${r.summary_updated_at}`);
      }
    });
    for (let i = 1; i < axes.length; i++) assert.ok(axes[i] > axes[i - 1], `${i} 번째에 축이 안 올랐다: ${axes[i - 1]} → ${axes[i]}`);
  });

  test('⭐ 값만 잇달아 바꿔도(같은 ms 가 겹쳐도) 값 축은 매번 오르고 요약 축은 그대로 — set_context · patch_context(12-10 CI 러너)', async () => {
    await atOneInstant(async () => {
      await call('set_context', { key: 'c/vburst', value: '{"n":"v0"}', workspace: WS, summary: '요약' });
      let prev = await call('get_context', { key: 'c/vburst', workspace: WS });
      const axis = prev.summary_updated_at;
      for (let i = 1; i <= 8; i++) {
        if (i % 2 === 1) {
          const p = await call('patch_context', { key: 'c/vburst', workspace: WS, old_text: `v${i - 1}`, new_text: `v${i}`, expected_count: 1 });
          assert.ok(!p.error, `패치가 실패했다: ${JSON.stringify(p)}`);
          const now = await call('get_context', { key: 'c/vburst', workspace: WS });
          assert.equal(p.updated_at, now.updated_at, '응답의 updated_at = 쓴 값');
        } else await call('set_context', { key: 'c/vburst', value: `{"n":"v${i}"}`, workspace: WS });
        const r = await call('get_context', { key: 'c/vburst', workspace: WS });
        assert.ok(r.updated_at > prev.updated_at, `${i} 번째에 값 축이 안 올랐다: ${prev.updated_at} → ${r.updated_at}`);
        assert.equal(r.summary_updated_at, axis, `${i} 번째에 요약 축이 움직였다`);
        assert.ok(r.updated_at > r.summary_updated_at, `${i} 번째 — 값이 요약보다 새롭다(낡은 요약 신호)가 안 보인다`);
        prev = r;
      }
      const s = await call('set_context_summary', { key: 'c/vburst', workspace: WS, summary: '고친 요약' });
      const r = await call('get_context', { key: 'c/vburst', workspace: WS });
      assert.ok(r.summary_updated_at > prev.updated_at, '요약을 고치면 두 축 모두 앞 시각 위로');
      assert.equal(r.updated_at, r.summary_updated_at, '요약이 지금 값을 말한다 — 두 축이 같다');
      assert.equal(s.updated_at, r.updated_at, '응답의 updated_at = 쓴 값');
    });
  });

  test('⭐ 같은 요약을 다시 넘겨도 축은 안 오른다 (거짓 "최신" 방지)', async () => {
    await call('set_context', { key: 'c/same', value: '{"n":1}', workspace: WS, summary: '고정' });
    const t0 = await call('get_context', { key: 'c/same', workspace: WS });
    await call('set_context', { key: 'c/same', value: '{"n":2}', workspace: WS, summary: '고정' });
    const t1 = await call('get_context', { key: 'c/same', workspace: WS });
    assert.equal(t1.summary_updated_at, t0.summary_updated_at);
  });

  test('요약 없이 만든 키는 축이 null 이다 — 지어내지 않는다', async () => {
    await call('set_context', { key: 'c/nosum', value: '{"n":1}', workspace: WS });
    const r = await call('get_context', { key: 'c/nosum', workspace: WS });
    assert.equal(r.summary, null);
    assert.equal(r.summary_updated_at, null);
  });

  test('list_context 도 축을 준다 (사람이 훑는 자리에서 낡음을 판정한다)', async () => {
    const list = await call('list_context', { workspace: WS });
    // ⚠️ MCP 출력은 snake_case 관례다(owner_id · updated_at) — REST 만 camelCase.
    const row = (list.contexts as { key: string; summary_updated_at?: string | null }[]).find((c) => c.key === 'c/fix');
    assert.ok(row, 'c/fix 가 목록에 있어야 한다');
    assert.ok(row?.summary_updated_at, '축이 실려야 한다');
  });
});
