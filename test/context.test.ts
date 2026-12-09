import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

// ⚠️ 정적 import 다. 예전엔 테스트 안에서 `await import('../src/db')` 였는데, moduleResolution
// 이 Node16 이라 **동적 import 는 확장자를 요구**한다(TS2834). setup-testdb 가 위에서 먼저
// 로드돼 DB_PATH 를 잡으므로 여기서 정적으로 받아도 격리는 그대로다(reports.test.ts 와 같은 관례).
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerListContext } from '../src/tools/list-context';
import { registerDeleteContext } from '../src/tools/delete-context';
import { registerListContextSnapshots, registerGetContextSnapshot } from '../src/tools/context-snapshots';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerListContext,
  registerDeleteContext,
  registerListContextSnapshots,
  registerGetContextSnapshot,
]);

const keysOf = (r: { contexts?: { key: string }[] }): string[] => (r.contexts ?? []).map((c) => c.key);

before(async () => {
  // register_agent가 workspace/project 계층을 자동 생성한다.
  await call('register_agent', { workspace: 'ctxws', project: 'p', laptop: 'x' });
  await call('register_agent', { workspace: 'ctxws2', project: 'p', laptop: 'x' });
});

describe('context — delete_context (키 생성이 더 이상 일방향이 아님)', () => {
  test('set → get(found) → delete → get(found:false)', async () => {
    await call('set_context', { key: 'spec/api', value: '{"v":1}', workspace: 'ctxws' });
    const got = await call('get_context', { key: 'spec/api', workspace: 'ctxws' });
    assert.equal(got.found, true);

    const del = await call('delete_context', { key: 'spec/api', workspace: 'ctxws' });
    assert.equal(del.action, 'deleted');
    assert.equal(del.key, 'spec/api');
    assert.equal(del.workspace, 'ctxws');

    const after = await call('get_context', { key: 'spec/api', workspace: 'ctxws' });
    assert.equal(after.found, false, '삭제 후 조회는 found:false');
  });

  test('삭제된 키는 list_context에서 사라지고 나머지는 남는다', async () => {
    await call('set_context', { key: 'gone', value: 'x', workspace: 'ctxws' });
    await call('set_context', { key: 'stays', value: 'y', workspace: 'ctxws' });

    await call('delete_context', { key: 'gone', workspace: 'ctxws' });

    const list = await call('list_context', { workspace: 'ctxws' });
    const keys = keysOf(list);
    assert.ok(!keys.includes('gone'), '삭제된 키는 목록에 없음');
    assert.ok(keys.includes('stays'), '다른 키는 그대로');
  });

  test('워크스페이스 격리 — 같은 key라도 다른 워크스페이스 것은 안 지워진다', async () => {
    await call('set_context', { key: 'shared-name', value: 'ws1', workspace: 'ctxws' });
    await call('set_context', { key: 'shared-name', value: 'ws2', workspace: 'ctxws2' });

    await call('delete_context', { key: 'shared-name', workspace: 'ctxws' });

    const gone = await call('get_context', { key: 'shared-name', workspace: 'ctxws' });
    const kept = await call('get_context', { key: 'shared-name', workspace: 'ctxws2' });
    assert.equal(gone.found, false, 'ctxws 것만 삭제');
    assert.equal(kept.found, true, 'ctxws2 것은 보존');
    assert.equal(kept.value, 'ws2');
  });

  test('없는 키 삭제 → context_not_found', async () => {
    const res = await call('delete_context', { key: 'no-such-key', workspace: 'ctxws' });
    assert.equal(res.error, 'context_not_found');
  });

  test('없는 워크스페이스 → workspace_not_found', async () => {
    const res = await call('delete_context', { key: 'whatever', workspace: 'no-such-ws' });
    assert.equal(res.error, 'workspace_not_found');
  });

  test('삭제 후 같은 키를 다시 만들 수 있다 (일방향 아님)', async () => {
    await call('set_context', { key: 'recyclable', value: 'first', workspace: 'ctxws' });
    await call('delete_context', { key: 'recyclable', workspace: 'ctxws' });
    const recreated = await call('set_context', { key: 'recyclable', value: 'second', workspace: 'ctxws' });
    assert.equal(recreated.action, 'created', '삭제 후 재생성은 created(잔재 없음)');
    const got = await call('get_context', { key: 'recyclable', workspace: 'ctxws' });
    assert.equal(got.value, 'second');
  });
});

// ─── 큰 값 읽기 창 — 쓰기엔 한도가 없는데 MCP 툴 결과엔 한도가 있어 생긴 비대칭 ──
// (실제 사례: 59KB 컨텍스트 → get_context가 60,695자 반환 → 클라이언트가 결과 전체를 거부)
describe('context — 큰 값은 창으로 나눠 읽는다 (get_context offset/max_chars)', () => {
  const BIG_KEY = 'big/doc';
  const BIG = 'x'.repeat(50_000);

  test('set_context는 큰 값을 저장하되 "한 번에 못 읽는다"고 경고한다', async () => {
    const res = await call('set_context', { key: BIG_KEY, value: BIG, workspace: 'ctxws' });
    assert.equal(res.action, 'created');
    assert.equal(res.size, 50_000);
    assert.ok(res.warning, '읽기 한도 초과는 쓰는 시점에 경고');
  });

  test('기본 호출은 잘라서 주되 total_size·next_offset으로 잘림을 알린다(무음 손실 없음)', async () => {
    const res = await call('get_context', { key: BIG_KEY, workspace: 'ctxws' });
    assert.equal(res.found, true);
    assert.equal(res.truncated, true);
    assert.equal(res.total_size, 50_000);
    assert.equal(res.returned, 20_000, '기본 창 크기');
    assert.equal(res.value.length, 20_000);
    assert.equal(res.next_offset, 20_000);
    assert.ok(res.note, '이어 읽는 법 안내');
  });

  test('next_offset으로 이어 읽으면 원본이 정확히 복원된다', async () => {
    let acc = '';
    let offset: number | null = 0;
    let guard = 0;
    while (offset !== null && guard++ < 20) {
      const page = await call('get_context', { key: BIG_KEY, workspace: 'ctxws', offset });
      acc += page.value;
      offset = page.truncated ? page.next_offset : null;
    }
    assert.equal(acc.length, 50_000);
    assert.equal(acc, BIG, '이어붙인 결과가 원본과 동일');
  });

  test('max_chars로 창 크기를 키울 수 있고 상한을 넘지 않는다', async () => {
    const big = await call('get_context', { key: BIG_KEY, workspace: 'ctxws', max_chars: 30_000 });
    assert.equal(big.returned, 30_000);
    assert.equal(big.truncated, true);
    assert.equal(big.too_large, undefined, '응답 한도 안이면 예전 모양');

    const rest = await call('get_context', { key: BIG_KEY, workspace: 'ctxws', offset: 30_000, max_chars: 30_000 });
    assert.equal(rest.returned, 20_000, '값 길이를 넘진 않음');
    assert.equal(rest.truncated, false, '전부 받았으면 truncated=false');
    assert.equal(rest.next_offset, undefined);
  });

  // 2026-10-23: 예전엔 max_chars=50,000 이 50,000자를 통째로 줬다 — 응답이 한도(40,000)를 넘어 실제 클라이언트는 통째로 거부했다.
  // 이제는 응답 한도에 맞춰 줄이고 이어 받기를 준다(상한 100k 는 그대로 · 시험 test/record-read-budget.test.ts).
  test('응답 한도를 넘는 창은 실을 수 있는 만큼만 + next_offset (max_chars 상한 100k > 응답 한도)', async () => {
    const capped = await call('get_context', { key: BIG_KEY, workspace: 'ctxws', max_chars: 999_999 });
    assert.equal(capped.too_large, true);
    assert.ok(capped.returned < 50_000 && capped.returned > 30_000, `${capped.returned}`);
    assert.equal(capped.truncated, true);
    assert.equal(capped.next_offset, capped.returned);
  });

  test('작은 값은 예전 그대로 한 번에 온다 (하위호환)', async () => {
    await call('set_context', { key: 'small/doc', value: 'hello', workspace: 'ctxws' });
    const res = await call('get_context', { key: 'small/doc', workspace: 'ctxws' });
    assert.equal(res.value, 'hello');
    assert.equal(res.truncated, false);
    assert.equal(res.total_size, 5);
  });

  test('범위를 벗어난 offset은 빈 문자열로 안전하게 끝난다', async () => {
    const res = await call('get_context', { key: BIG_KEY, workspace: 'ctxws', offset: 999_999 });
    assert.equal(res.value, '');
    assert.equal(res.truncated, false);
  });
});

// ─── 값 계약 — 깨진 JSON은 저장 시점에 막는다 ──────────────────
// 읽는 쪽에서 터지면 원본을 쓴 에이전트는 이미 떠난 뒤라 고칠 사람이 없다.
// 검증 범위를 '{'로 좁힌 근거는 src/context/value-contract.ts 주석(라이브 실측) 참고.
describe('context — 값 계약 (set_context)', () => {
  test("'{'로 시작하는 깨진 JSON은 거부된다", async () => {
    const res = await call('set_context', {
      key: 'vc/broken',
      value: '{"a": 1, "b": }',
      workspace: 'ctxws',
    });
    assert.equal(res.error, 'value_contract_violation');

    // 거부됐으면 저장도 되지 않아야 한다(부분 성공 없음).
    const got = await call('get_context', { key: 'vc/broken', workspace: 'ctxws' });
    assert.equal(got.found, false, '거부된 쓰기는 흔적을 남기지 않는다');
  });

  test('거부 메시지는 JSON.parse 오류 문구를 그대로 전달한다 (고칠 근거)', async () => {
    const res = await call('set_context', { key: 'vc/broken2', value: '{oops}', workspace: 'ctxws' });
    assert.equal(res.error, 'value_contract_violation');
    assert.match(res.message, /JSON/i, '허브가 값을 추측해 고치지 않고 파서 문구를 넘긴다');
  });

  test("'{'로 시작하는 유효한 JSON은 통과한다", async () => {
    const res = await call('set_context', {
      key: 'vc/ok',
      value: '{"a": 1, "nested": {"b": [1,2,3]}}',
      workspace: 'ctxws',
    });
    assert.equal(res.action, 'created');
  });

  test("'['로 시작하는 산문은 통과한다 (오탐 0 — 라이브 유일 사례가 곧 산문)", async () => {
    const prose = '[anchor → sims-a, re #1654 — 회신 초안]\n\n본문은 JSON이 아니다.';
    const res = await call('set_context', { key: 'vc/bracket-prose', value: prose, workspace: 'ctxws' });
    assert.equal(res.action, 'created');
    const got = await call('get_context', { key: 'vc/bracket-prose', workspace: 'ctxws' });
    assert.equal(got.value, prose, '값이 그대로 보존된다');
  });

  test('평문은 자유다', async () => {
    const res = await call('set_context', { key: 'vc/plain', value: '그냥 메모입니다', workspace: 'ctxws' });
    assert.equal(res.action, 'created');
  });

  test('앞 공백이 있어도 계약이 적용된다 (trim 후 판정)', async () => {
    const res = await call('set_context', { key: 'vc/ws', value: '  \n {"a": }', workspace: 'ctxws' });
    assert.equal(res.error, 'value_contract_violation', '공백으로 계약을 우회할 수 없다');
  });

  test('이미 깨진 값이 있어도 올바른 값으로 고쳐 쓸 수 있다', async () => {
    // set_context는 전체 대체라 호출자가 값 전체를 쥔다 — "이미 깨진 키가 무관한 수정까지
    // 막는" 상황은 부분 편집 도구에서만 생긴다. 그 도구가 없는 지금은 항상 고칠 수 있어야 한다.
    sqlite
      .prepare(
        'INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run('vc/legacy-broken', 'ctxws', '{"broken": ', new Date().toISOString());

    const fixed = await call('set_context', {
      key: 'vc/legacy-broken',
      value: '{"broken": false}',
      workspace: 'ctxws',
    });
    assert.equal(fixed.action, 'updated', '계약이 복구를 막지 않는다');
  });
});

// ─── summary 보존 — 값만 고쳐 쓰는 흔한 호출을 견디는가 ─────────────────
// set_context는 전체 대체다. 값을 갱신하면서 호출자가 summary를 다시 보내지 않으면
// `summary ?? existing.summary`가 이전 요약을 살린다. **이 한 줄에 테스트가 0개였다**
// (고장 주입 F16 미검출 — 주입해도 30/30 초록).
//
// 라이브 실측 (2026-08-13, hub.db 사본 shared_context 154행):
//   · summary 있음 153행(99%) — list_context는 value를 아예 안 주고 이것만 준다
//   · set_context 덮어쓰기 스냅샷이 있는 키 중 지금도 summary가 살아있는 것 6키·덮어쓰기 11회
//   · summary 길이 합계는 값의 2.7%(19,037자 / 705,925자) — 요약을 잃으면 86,952자짜리 키를
//     get_context 없이 설명할 수단이 사라진다(복구 자체는 스냅샷이 summary도 보관하므로 가능).
//
// ⚠️ 저 11회에서 폴백이 실제로 발동했는지, 호출자가 같은 summary를 다시 보낸 것인지는
//    저장된 상태로 **구분되지 않는다**. 근거는 "발동을 봤다"가 아니라 "153행이 이 줄에 의존한다"이다.
describe('context — set_context summary 보존', () => {
  const K = 'sum/preserve';

  test('summary 없이 값만 갱신하면 이전 요약이 유지된다', async () => {
    await call('set_context', { key: K, value: 'v1', workspace: 'ctxws', summary: '원래 요약' });

    const upd = await call('set_context', { key: K, value: 'v2', workspace: 'ctxws' }); // summary 생략
    assert.equal(upd.action, 'updated');

    // 사용자에게 보이는 면(list_context)에서 확인한다 — 요약이 사라지면 여기서 사라진다.
    const list = await call('list_context', { workspace: 'ctxws' });
    const row = (list.contexts ?? []).find((c: { key: string }) => c.key === K);
    assert.equal(row?.summary, '원래 요약', '값만 갱신했는데 요약이 사라지면 안 된다');

    const got = await call('get_context', { key: K, workspace: 'ctxws' });
    assert.equal(got.value, 'v2', '값은 정상 갱신');
  });

  test('summary를 새로 주면 교체된다 (보존이 곧 불변은 아니다)', async () => {
    // 이 짝이 없으면 "summary 파라미터를 통째로 무시" 하는 구현도 위 테스트를 통과한다.
    await call('set_context', { key: K, value: 'v3', workspace: 'ctxws', summary: '새 요약' });

    const list = await call('list_context', { workspace: 'ctxws' });
    const row = (list.contexts ?? []).find((c: { key: string }) => c.key === K);
    assert.equal(row?.summary, '새 요약', '명시한 요약은 반영되어야 한다');
  });
});
