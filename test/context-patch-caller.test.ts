// patch_context — **호출자 관점**. 이전 검증은 전부 "툴을 깨뜨릴 수 있나"였고,
// "호출자가 실제로 일을 끝낼 수 있나"는 아무도 보지 않았다. 이 파일이 그 각도다.
//
// 여기서 고정하는 것은 성능이나 편의가 아니라 **계약의 실행 가능성**이다:
// expected_count 를 필수로 요구하면서 셀 수단을 주지 않으면 계약이 성립하지 않는다.
// 라이브 실측(2026-08-12): 20,000자 기본 창 안에는 출현의 35~58%만 들어오는 값이 있다
// (team_b/bake-off/state 7/20 · fumble-campaign/state 38/93 · large-doc-spec-v26 52/90).
// 그래서 "틀리게 부르면 실제 수를 받아 다시 부른다"(2콜)가 **보장된 경로**여야 한다.
import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerListContextSnapshots, registerGetContextSnapshot } from '../src/tools/context-snapshots';
import { makeToolHarness } from './helpers';
import { SAFE_TEXT_CHARS } from '../src/util/limit';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerPatchContext,
  registerListContextSnapshots,
  registerGetContextSnapshot,
]);

const WS = 'cws';
/** 값 전체를 읽는다 — 응답 한도를 넘는 창은 줄어 오므로(2026-10-23 · src/context/read-budget.ts) next_offset 을 끝까지 따라간다 */
async function readWhole(key: string): Promise<string> {
  let acc = '';
  let offset: number | null = 0;
  for (let i = 0; offset !== null && i < 20; i++) {
    const page = await call('get_context', { key, workspace: WS, offset, max_chars: 100_000 });
    acc += page.value;
    offset = page.truncated ? page.next_offset : null;
  }
  return acc;
}

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});

describe('호출자 워크플로 — 큰 값에서도 일을 끝낼 수 있는가', () => {
  /** 기본 창을 넘는 값을 만든다: 토큰이 창 밖에도 흩어져 있어야 한다. */
  const buildBig = (token: string, total: number) => {
    const filler = '가'.repeat(Math.floor((SAFE_TEXT_CHARS * 2) / total));
    return Array.from({ length: total }, () => `${filler}${token}`).join('\n');
  };

  test('기본 조회로는 전부 못 본다 — 창 안의 수를 세면 틀린다 (문제의 존재)', async () => {
    const key = 'caller/big';
    const value = buildBig('TOKEN', 20);
    await call('set_context', { key, value, workspace: WS });

    const win = await call('get_context', { key, workspace: WS });
    assert.equal(win.truncated, true, '기본 조회는 잘린다');
    const seenInWindow = (win.value as string).split('TOKEN').length - 1;
    const actual = value.split('TOKEN').length - 1;
    assert.equal(actual, 20);
    assert.ok(seenInWindow < actual, `창에서 ${seenInWindow}곳만 보인다 (실제 ${actual}곳)`);
  });

  test('⭐ 창 안의 수로 부르면 거부되고 **실제 수를 알려준다** (2콜 경로 보장)', async () => {
    const key = 'caller/big2';
    const value = buildBig('TOKEN', 20);
    await call('set_context', { key, value, workspace: WS });

    const win = await call('get_context', { key, workspace: WS });
    const guess = (win.value as string).split('TOKEN').length - 1; // 창만 보고 센 수 = 틀림

    const first = await call('patch_context', {
      key, workspace: WS, old_text: 'TOKEN', new_text: 'DONE', expected_count: guess,
    });
    assert.equal(first.error, 'patch_count_mismatch', '틀린 수는 거부된다');
    assert.equal(typeof first.actual_count, 'number', '실제 수를 반드시 준다 — 이게 없으면 막다른 길이다');
    assert.equal(first.actual_count, 20);

    // 받은 수로 그대로 재시도 — 이것이 큰 값에서의 정상 경로다.
    const second = await call('patch_context', {
      key, workspace: WS, old_text: 'TOKEN', new_text: 'DONE', expected_count: first.actual_count,
    });
    assert.equal(second.replaced, 20, '두 번째 호출로 끝난다');

    const after = await readWhole(key);
    assert.equal(after.split('TOKEN').length - 1, 0, '남는 곳 없음');
    assert.equal(after.split('DONE').length - 1, 20);
  });

  test('첫 호출(거부)은 아무것도 바꾸지 않는다 — 2콜이 안전한 이유', async () => {
    const key = 'caller/big3';
    const value = buildBig('TOKEN', 12);
    await call('set_context', { key, value, workspace: WS });

    const snapsBefore = await call('list_context_snapshots', { key, workspace: WS });
    await call('patch_context', { key, workspace: WS, old_text: 'TOKEN', new_text: 'X', expected_count: 3 });
    const snapsAfter = await call('list_context_snapshots', { key, workspace: WS });

    assert.equal(snapsAfter.count, snapsBefore.count, '거부는 스냅샷을 소모하지 않는다');
    assert.equal(await readWhole(key), value, '값도 그대로');
  });

  // 응답이 한도(REPORT_SAFE_CHARS) 안인 값만 — buildBig(약 40,000자)는 응답이 한도를 넘어 실제 클라이언트가 통째로 거부했다
  // (2026-10-23 부터는 줄여 주고 next_offset — 그때는 readWhole 처럼 이어 읽는다 · src/context/CLAUDE.md "읽기 응답 예산").
  test('max_chars로 전부 읽으면 1콜로 끝난다 (다른 정상 경로)', async () => {
    const key = 'caller/big4';
    const value = Array.from({ length: 15 }, () => `${'가'.repeat(2000)}TOKEN`).join('\n');
    assert.ok(value.length > SAFE_TEXT_CHARS, '기본 창보다 크다');
    await call('set_context', { key, value, workspace: WS });

    const full = await call('get_context', { key, workspace: WS, max_chars: 100_000 });
    assert.equal(full.truncated, false, 'max_chars를 올리면 전부 온다');
    assert.equal(full.too_large, undefined);
    const counted = (full.value as string).split('TOKEN').length - 1;

    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'TOKEN', new_text: 'DONE', expected_count: counted,
    });
    assert.equal(res.replaced, 15, '읽은 그대로 세어 한 번에 끝난다');
  });

  test('되돌리기도 호출자가 할 수 있다 — 스냅샷 → set_context 왕복', async () => {
    const key = 'caller/undo';
    await call('set_context', { key, value: 'v1 / v1', workspace: WS });
    await call('patch_context', { key, workspace: WS, old_text: 'v1', new_text: 'v2', expected_count: 2 });

    // 되돌리려면: 스냅샷 목록 → 본문 조회 → set_context 로 되쓰기 (자동 롤백 툴은 없다)
    const list = await call('list_context_snapshots', { key, workspace: WS });
    const body = await call('get_context_snapshot', { key, workspace: WS, id: list.snapshots[0].id });
    await call('set_context', { key, value: body.value, workspace: WS });

    const back = await call('get_context', { key, workspace: WS });
    assert.equal(back.value, 'v1 / v1', '읽기→판단→명시적 쓰기로 복구된다');
  });
});

describe('호출자 워크플로 — 거부가 막다른 길이 아닌가', () => {
  // 모든 거부는 "다음에 무엇을 하면 되는지"가 응답에 있어야 한다.
  // 없으면 호출자는 전체 재조회로 되돌아가고, 그게 이 툴이 없애려던 비용이다.
  test('모든 거부 응답이 다음 행동을 담고 있다', async () => {
    const objKey = 'caller/deadend';
    await call('set_context', { key: objKey, value: '{"a": "x", "b": [1, 2]}', workspace: WS });
    // json_broken 은 **최상위 배열**에서만 도달한다 — '{' 로 시작하는 값은 값 계약이 먼저 잡는다.
    const arrKey = 'caller/deadend-arr';
    await call('set_context', { key: arrKey, value: '[1, 2, 3]', workspace: WS });

    const cases: { key: string; args: Record<string, unknown>; expect: string }[] = [
      { key: objKey, args: { old_text: 'x', new_text: 'y', expected_count: 9 }, expect: 'patch_count_mismatch' },
      { key: objKey, args: { old_text: '없는것', new_text: 'y', expected_count: 1 }, expect: 'patch_text_not_found' },
      { key: objKey, args: { old_text: 'x', new_text: 'x', expected_count: 1 }, expect: 'patch_noop' },
      { key: objKey, args: { old_text: '', new_text: 'y', expected_count: 1 }, expect: 'invalid_old_text' },
      { key: objKey, args: { old_text: '"x"', new_text: '"x', expected_count: 1 }, expect: 'value_contract_violation' },
      { key: arrKey, args: { old_text: ', 3]', new_text: ', 3', expected_count: 1 }, expect: 'json_broken' },
    ];

    for (const c of cases) {
      const res = await call('patch_context', { key: c.key, workspace: WS, ...c.args });
      assert.equal(res.error, c.expect, `기대 ${c.expect}`);
      assert.ok(
        typeof res.message === 'string' && res.message.length > 20,
        `${c.expect}: 메시지가 있어야 한다`,
      );
      // "다음 행동이 있는가"의 대리 지표로 **명령형 어미**를 본다(한국어 안내문은 …세요로 끝난다).
      // 처음엔 특정 단어 목록으로 검사했다가 거짓 빨강을 냈다 — 안내는 들어 있는데 내가 정한
      // 단어가 아니었을 뿐이었다. 검사 도구가 실패를 보고하면 먼저 도구를 의심한다.
      assert.ok(
        /세요|하십시오/.test(res.message),
        `${c.expect}: 다음 행동을 안내해야 한다 — "${res.message.slice(0, 70)}"`,
      );
    }
  });

  test('거부 메시지가 존재하지 않는 툴·파라미터를 지시하지 않는다', async () => {
    const key = 'caller/ghost';
    await call('set_context', { key, value: 'aaa', workspace: WS });
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'aaa', new_text: 'bbb', expected_count: 5,
    });
    // 이 저장소에서 네 번 난 부류: 없는 것을 안내하는 문구.
    for (const ghost of ['occurrence', 'replace_all', 'set_context_item', 'expected_updated_at', 'key_shape']) {
      assert.ok(!res.message.includes(ghost), `없는 것을 안내하면 안 된다: ${ghost}`);
    }
  });
});
