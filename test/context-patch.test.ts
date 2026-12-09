// patch_context — 전체 치환만 하는 부분 편집.
//
// 이전 설계(2026-07-20)는 old_text가 유일할 때만 치환하고 여러 곳이면 "문맥을 붙여 좁히라"고
// 안내했다. 시킨 대로 좁히면 나머지가 남는데 응답은 replaced: 1 — 완료로 보였다. 버그가 아니라
// 설계가 실제 사용 환경과 안 맞았던 것이다(라이브 편집 후보의 26.9%가 값 안에서 2회 이상
// 출현 — 측정 정의는 src/tools/patch-context.ts 상단 주석).
// 그래서 이 테스트들은 "부분 수정이 불가능한가"를 고정한다.
import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerDeleteContext } from '../src/tools/delete-context';
import { registerListContextSnapshots, registerGetContextSnapshot } from '../src/tools/context-snapshots';
import { makeToolHarness } from './helpers';
import { db, sqlite } from '../src/db';
import { sharedContext } from '../src/db/schema';
import { and, eq } from 'drizzle-orm';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerPatchContext,
  registerDeleteContext,
  registerListContextSnapshots,
  registerGetContextSnapshot,
]);

const WS = 'pws';

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});

/** 테스트마다 깨끗한 키를 만든다(스냅샷 이력이 서로 새지 않도록). */
let n = 0;
const freshKey = async (value: string) => {
  const key = `patch/k${++n}`;
  await call('set_context', { key, value, workspace: WS });
  return key;
};
const valueOf = async (key: string) =>
  (await call('get_context', { key, workspace: WS, max_chars: 100_000 })).value as string;

describe('patch_context — 전체 치환 (V1·V3·V5·V11)', () => {
  test('V1  3곳이면 3곳 전부 바뀐다', async () => {
    const key = await freshKey('draft 시작\n상태: draft\n비고: draft 유지');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 3,
    });
    assert.equal(res.action, 'patched');
    assert.equal(res.replaced, 3);
    const after = await valueOf(key);
    assert.equal(after, 'final 시작\n상태: final\n비고: final 유지');
    assert.equal(after.includes('draft'), false, '남는 곳이 없어야 한다 — 이게 이 툴의 전부다');
  });

  test('V3  new_text의 $ 패턴이 확장되지 않는다 (리터럴 저장)', async () => {
    // String.replace 였다면 $& 가 매칭 문자열로 치환되어 값이 조용히 망가진다.
    const key = await freshKey('price: AMOUNT');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'AMOUNT', new_text: '$& $` $\' $$ 100', expected_count: 1,
    });
    assert.equal(res.replaced, 1);
    assert.equal(await valueOf(key), "price: $& $` $' $$ 100");
  });

  test('V5  키를 안 건드리는 순수 내용 치환은 통과한다 (오탐 0)', async () => {
    const key = await freshKey('{"status": "draft", "note": "draft 상태입니다"}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 2,
    });
    assert.equal(res.replaced, 2);
    assert.deepEqual(JSON.parse(await valueOf(key)), { status: 'final', note: 'final 상태입니다' });
  });

  test('V11 평문(비JSON) 값도 동작한다 (구조 검사는 JSON에만)', async () => {
    const key = await freshKey('회의록\n- TODO 정리\n- TODO 배포');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'TODO', new_text: 'DONE', expected_count: 2,
    });
    assert.equal(res.replaced, 2);
    assert.equal(await valueOf(key), '회의록\n- DONE 정리\n- DONE 배포');
  });

  test('summary와 owner_id는 보존된다 (편집은 재저작이 아니다)', async () => {
    const key = `patch/preserve${++n}`;
    await call('set_context', { key, value: 'aaa', workspace: WS, summary: '원래 요약', owner_id: undefined });
    sqlite.prepare('UPDATE shared_context SET owner_id = ? WHERE key = ? AND workspace_id = ?')
      .run('owner-original', key, WS);

    // ⚠️ owner_id 를 **넘겨서** 부른다. 안 넘기면 undefined 라 drizzle 이 SET 절에서 컬럼을
    // 통째로 빼버려, `.set({ ownerId: owner_id })` 회귀가 들어와도 이 테스트가 초록이 된다
    // (적대 검증에서 그 고장을 주입해 30/30 통과함을 실증). 계약은 owner_id 를 넘길 때만 반증 가능하다.
    await call('patch_context', {
      key, workspace: WS, old_text: 'aaa', new_text: 'bbb', expected_count: 1,
      owner_id: 'some-other-agent',
    });

    const row = db.select().from(sharedContext)
      .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, WS))).get()!;
    assert.equal(row.summary, '원래 요약');
    assert.equal(row.ownerId, 'owner-original', '수행자가 소유자를 가로채면 안 된다');
    assert.equal(row.value, 'bbb', '값은 정상 치환');
  });
});

describe('patch_context — expected_count (V2)', () => {
  test('V2  개수가 다르면 거부하고 실제 개수를 알려준다', async () => {
    const key = await freshKey('draft / draft / draft');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 1,
    });
    assert.equal(res.error, 'patch_count_mismatch');
    assert.equal(res.actual_count, 3, '실제 개수를 구조화해서 준다');
    assert.equal(res.expected_count, 1);
    assert.match(res.message, /3곳/, '메시지에도 실제 개수가 있다');
    assert.equal(await valueOf(key), 'draft / draft / draft', '거부는 아무것도 바꾸지 않는다');
  });

  test('알려준 개수로 다시 부르면 통과한다 (막다른 길이 아님)', async () => {
    const key = await freshKey('draft / draft / draft');
    const bad = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 1,
    });
    const good = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: bad.actual_count,
    });
    assert.equal(good.replaced, 3);
  });
});

// ─── 내용은 판정하지 않는다 ────────────────────────────────
// 한때 "키 이름이 바뀌면 거부"를 넣었다가 뺐다. set_context 로는 키 이름을 자유롭게 바꿀 수
// 있어 우회로가 열려 있었고(= 시스템 보장이 아니라 이 툴에만 건 제약), 구조를 판정하려다
// 라이브 JSON 70%의 리스트 편집을 거짓 사유로 막았다. 아래 테스트들은 그 결정을 고정한다.
describe('patch_context — 무엇을 바꿀지는 호출자가 정한다', () => {
  test('키 이름과 겹치는 토큰도 선언한 개수대로 바꾼다 (허브가 의도를 추측하지 않는다)', async () => {
    const key = await freshKey('{"rounds_pending": 3, "state": "pending", "note": "pending 중"}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'pending', new_text: 'done', expected_count: 3,
    });
    assert.equal(res.action, 'patched', `거부하지 않는다 (실제: ${res.error})`);
    assert.equal(res.replaced, 3, '선언한 3곳 전부');
    const after = JSON.parse(await valueOf(key));
    assert.ok('rounds_done' in after, '키 이름도 바뀐다 — 호출자가 3곳이라고 선언했다');
    // 되돌릴 수단은 남는다.
    const snaps = await call('list_context_snapshots', { key, workspace: WS });
    const body = await call('get_context_snapshot', { key, workspace: WS, id: snaps.snapshots[0].id });
    assert.ok(body.value.includes('rounds_pending'), '스냅샷으로 복구 가능');
  });

  test('리스트 항목 삭제 — 개수만 맞으면 그대로 한다', async () => {
    const key = await freshKey('{"todo": ["a", "b", "c"], "done": []}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '"b", ', new_text: '', expected_count: 1,
    });
    assert.equal(res.action, 'patched', `거부되면 안 된다 (실제: ${res.error})`);
    assert.deepEqual(JSON.parse(await valueOf(key)), { todo: ['a', 'c'], done: [] });
  });

  test('리스트 항목 추가도 그대로', async () => {
    const key = await freshKey('{"todo": ["a"]}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '"a"]', new_text: '"a", "b"]', expected_count: 1,
    });
    assert.equal(res.action, 'patched', `거부되면 안 된다 (실제: ${res.error})`);
    assert.deepEqual(JSON.parse(await valueOf(key)), { todo: ['a', 'b'] });
  });
});

describe('patch_context — 사후 조건 (어기면 롤백 후 거부)', () => {
  test('원래 JSON이던 값이 깨지면 거부된다 — 최상위 배열도 (값 계약의 사각지대)', async () => {
    // 값 계약은 '{' 로 시작하는 값만 본다. 최상위 배열은 면제라 계약이 못 잡지만,
    // before 가 유효 JSON이었음을 아는 이 자리에서는 오탐 없이 막을 수 있다.
    const key = await freshKey('[1, 2, 3]');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: ', 3]', new_text: ', 3', expected_count: 1,
    });
    assert.equal(res.error, 'json_broken');
    assert.equal(await valueOf(key), '[1, 2, 3]', '거부는 아무것도 바꾸지 않는다');
  });

  test('원래 JSON이 아니던 값은 이 검사에 걸리지 않는다 (오탐 0)', async () => {
    const key = await freshKey('그냥 [메모] 입니다');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '메모', new_text: '노트', expected_count: 1,
    });
    assert.equal(res.action, 'patched');
  });

  test('⭐ 쓰기가 정확히 한 행에 반영되지 않으면(0행) 롤백 후 patch_postcondition_failed — 값 · 스냅샷 그대로', async () => {
    // 옛 verify-guards F6(11-13 리포트 #2211 하 8.2 — 돌연변이 묶음으로 옮기며 아무 시험도 이 가지를 안 밟는 것이 드러났다).
    // 올바른 코드에선 (key, workspace) 가 PK 라 늘 1행 — 0행은 이 연결의 임시 트리거로 만든다(그 UPDATE 만 조용히 건너뛴다).
    const key = await freshKey('a / a');
    const snaps = (await call('list_context_snapshots', { key, workspace: WS })).count;
    sqlite.exec(`CREATE TEMP TRIGGER g1_skip_update BEFORE UPDATE ON shared_context WHEN NEW.key = '${key}' BEGIN SELECT RAISE(IGNORE); END`);
    try {
      const res = await call('patch_context', { key, workspace: WS, old_text: 'a', new_text: 'b', expected_count: 2 });
      assert.equal(res.error, 'patch_postcondition_failed', JSON.stringify(res));
      assert.equal(res.detail, 'rows_affected_0');
    } finally {
      sqlite.exec('DROP TRIGGER IF EXISTS g1_skip_update');
    }
    assert.equal(await valueOf(key), 'a / a', '값 그대로');
    assert.equal((await call('list_context_snapshots', { key, workspace: WS })).count, snaps, '스냅샷도 함께 롤백');
  });

  test('치환이 JSON 구조를 깨뜨리면 거부된다', async () => {
    const key = await freshKey('{"a": "xx", "b": 2}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '"xx"', new_text: '"xx', expected_count: 1,
    });
    assert.ok(
      res.error === 'value_contract_violation' || res.error === 'key_shape_changed',
      `구조를 깨는 치환은 어느 쪽으로든 거부되어야 한다 (실제: ${res.error})`,
    );
    assert.equal(await valueOf(key), '{"a": "xx", "b": 2}');
  });
});

describe('patch_context — 값 계약 (V6)', () => {
  test('V6  치환 결과가 깨진 JSON이면 거부된다', async () => {
    const key = await freshKey('{"items": [1, 2, 3]}');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '[1, 2, 3]', new_text: '[1, 2,', expected_count: 1,
    });
    assert.equal(res.error, 'value_contract_violation');
    assert.match(res.message, /JSON/);
    assert.equal(await valueOf(key), '{"items": [1, 2, 3]}', '거부는 아무것도 바꾸지 않는다');
  });
});

describe('patch_context — 스냅샷 (V8·V9)', () => {
  test('V8  치환에 성공하면 직전 값이 스냅샷되고 reason은 patch_context 다', async () => {
    const key = await freshKey('버전 v1');
    await call('patch_context', { key, workspace: WS, old_text: 'v1', new_text: 'v2', expected_count: 1 });

    const list = await call('list_context_snapshots', { key, workspace: WS });
    assert.equal(list.count, 1);
    // reason 은 스냅샷 행의 유일한 출처 컬럼이다 — 다른 툴 이름을 넣으면
    // "전체 덮어쓰기가 있었다"는 거짓 이력이 남는다(적대 검증 확정 지적).
    assert.equal(list.snapshots[0].reason, 'patch_context', '자기 툴 이름으로 기록해야 한다');
    const snap = await call('get_context_snapshot', { key, workspace: WS, id: list.snapshots[0].id });
    assert.equal(snap.value, '버전 v1', '직전 값을 되찾을 수 있다');
    assert.equal(snap.reason, 'patch_context');
  });

  test('세 툴의 스냅샷 사유가 서로 구별된다 (이력이 사실이어야 한다)', async () => {
    const key = await freshKey('s1');
    await call('set_context', { key, value: 's2', workspace: WS });            // 덮어쓰기
    await call('patch_context', { key, workspace: WS, old_text: 's2', new_text: 's3', expected_count: 1 });
    await call('delete_context', { key, workspace: WS });

    const list = await call('list_context_snapshots', { key, workspace: WS });
    const reasons = list.snapshots.map((s: { reason: string }) => s.reason);
    assert.deepEqual(reasons, ['delete_context', 'patch_context', 'set_context'], '최신순으로 각 경로가 사실대로');
  });

  test('V9  거부되면 스냅샷도 남지 않는다 (고아 행 0)', async () => {
    const key = await freshKey('{"items": [1, 2], "s": "pending"}');
    const before = await call('list_context_snapshots', { key, workspace: WS });

    // **모든 거부 경로**를 한 번씩 — 어느 것도 스냅샷을 남기면 안 된다.
    const rejects = [
      { old_text: 'pending', new_text: 'done', expected_count: 99 },   // 개수 불일치
      { old_text: '없는문구', new_text: 'x', expected_count: 1 },        // 찾지 못함
      { old_text: 'pending', new_text: 'pending', expected_count: 1 },  // no-op
      { old_text: '"s"', new_text: 's', expected_count: 1 },            // 값 계약 위반
      { old_text: ', 2]', new_text: ', 2', expected_count: 1 },         // JSON 깨짐
      { old_text: '', new_text: 'x', expected_count: 1 },               // 빈 old_text
    ];
    for (const r of rejects) {
      const res = await call('patch_context', { key, workspace: WS, ...r });
      assert.ok(res.error, `거부되어야 한다: ${JSON.stringify(r)} → ${JSON.stringify(res).slice(0, 80)}`);
    }

    const after = await call('list_context_snapshots', { key, workspace: WS });
    assert.equal(after.count, before.count, '거부는 스냅샷을 만들지 않는다');
    assert.equal(await valueOf(key), '{"items": [1, 2], "s": "pending"}', '값도 그대로');
  });
});

describe('patch_context — 사실대로 실패한다 (V10)', () => {
  test('V10a 찾는 문구가 없으면 not_found', async () => {
    const key = await freshKey('hello');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '없는문구', new_text: 'x', expected_count: 1,
    });
    assert.equal(res.error, 'patch_text_not_found');
  });

  test('V10e old_text와 new_text가 같으면 거부 — 무변경 쓰기가 복구 이력을 밀어낸다', async () => {
    const key = await freshKey('rev1');
    await call('patch_context', { key, workspace: WS, old_text: 'rev1', new_text: 'rev2', expected_count: 1 });
    const beforeSnaps = await call('list_context_snapshots', { key, workspace: WS });

    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'rev2', new_text: 'rev2', expected_count: 1,
    });
    assert.equal(res.error, 'patch_noop');

    const afterSnaps = await call('list_context_snapshots', { key, workspace: WS });
    assert.equal(afterSnaps.count, beforeSnaps.count, '무변경 호출은 스냅샷 칸을 소모하지 않는다');
    assert.equal(await valueOf(key), 'rev2', '값도 그대로');
  });

  test('V10b old_text가 빈 문자열이면 거부', async () => {
    const key = await freshKey('hello');
    const res = await call('patch_context', {
      key, workspace: WS, old_text: '', new_text: 'x', expected_count: 1,
    });
    assert.equal(res.error, 'invalid_old_text');
  });

  test('V10c 없는 키 / 없는 워크스페이스', async () => {
    const noKey = await call('patch_context', {
      key: 'patch/nope', workspace: WS, old_text: 'a', new_text: 'b', expected_count: 1,
    });
    assert.equal(noKey.error, 'context_not_found');

    const noWs = await call('patch_context', {
      key: 'whatever', workspace: 'no-such-ws', old_text: 'a', new_text: 'b', expected_count: 1,
    });
    assert.equal(noWs.error, 'workspace_not_found');
  });

  // ⚠️ **다른 워크스페이스 이름이 대상보다 사전순으로 앞서야 한다.**
  // shared_context 의 PK 는 (key, workspace_id) 라, 읽기에서 워크스페이스 필터가 빠지면
  // 필터 없는 SELECT 가 **사전순 첫 행**을 집는다. 예전엔 대상이 'pws', 상대가 'pws2' 라
  // 대상이 먼저 와서 **우연히 올바른 행**을 읽었고, 그래서 필터를 빼도 이 테스트가 통과했다
  // (자체 테스트 고장 주입 F7 에서 실측: 검출 0). 상대를 'aaa-...' 로 두면 그 우연이 사라진다.
  const OTHER_WS = 'aaa-other-ws'; // 'pws' 보다 사전순 앞
  test('V10d 워크스페이스 격리 — 같은 key라도 남의 워크스페이스는 안 건드린다', async () => {
    await call('register_agent', { workspace: OTHER_WS, project: 'p', laptop: 'x' });
    await call('set_context', { key: 'shared/name', value: 'ws1 draft', workspace: WS });
    await call('set_context', { key: 'shared/name', value: 'other draft', workspace: OTHER_WS });

    await call('patch_context', {
      key: 'shared/name', workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 1,
    });

    const other = await call('get_context', { key: 'shared/name', workspace: OTHER_WS });
    assert.equal(other.value, 'other draft', '다른 워크스페이스는 불변');
    // 내 값이 **내 것에서** 파생됐는지 본다 — 읽기 필터가 빠지면 여기에 'other final' 이 온다.
    const mine = await call('get_context', { key: 'shared/name', workspace: WS });
    assert.equal(mine.value, 'ws1 final', '내 워크스페이스 값이 내 것에서 파생되어야 한다');
  });
});

// ─── 동시 수정 (구 V7) ────────────────────────────────────────
// 값-CAS는 넣었다가 **뺐다**. 실측(2026-08-12): 트랜잭션이 읽기와 쓰기를 묶으므로 다른 연결이
// 중간에 커밋하면 SQLite가 'database is locked'로 던져 트랜잭션째 롤백된다 — CAS 조건은
// 평가되기 전이다. 고장 주입으로도 확인했다(CAS를 빼도 18/18 그대로 통과 = 어떤 테스트도
// 그 가지를 지나지 않았다). 동시 수정을 막는 것은 CAS가 아니라 트랜잭션이므로,
// 테스트가 지나지 않는 가지를 "혹시 몰라서" 남기지 않았다.
//
// 여기서는 대신 **트랜잭션이 실제로 원자적인지**를 고정한다 — 그것이 지금의 보장이다.
describe('patch_context — 쓰기는 원자적이다', () => {
  test('성공한 치환은 값과 스냅샷이 함께 남는다 (부분 적용 없음)', async () => {
    const key = await freshKey('a / a');
    await call('patch_context', { key, workspace: WS, old_text: 'a', new_text: 'b', expected_count: 2 });

    assert.equal(await valueOf(key), 'b / b', '값이 적용됐다');
    const snaps = await call('list_context_snapshots', { key, workspace: WS });
    assert.equal(snaps.count, 1, '같은 트랜잭션에서 스냅샷도 남았다');
    const body = await call('get_context_snapshot', { key, workspace: WS, id: snaps.snapshots[0].id });
    assert.equal(body.value, 'a / a', '스냅샷은 정확히 직전 값이다');
  });
});

// ─── 성공 응답이 결과를 스스로 설명하는가 ──────────────────────────────
// 커버리지를 실측해 보니 **거부 사유 9종 중 8종**은 테스트가 걸려 있는데
// **성공 응답 5필드 중 3개**(updated_at·old_size·new_size)는 어떤 테스트도 보지 않았다.
// 지우거나 이름을 바꿔도 전부 초록이었다. 호출자가 "몇 자에서 몇 자가 됐나"로 결과를
// 확인하는 유일한 경로라 조용히 사라지면 안 된다.
describe('patch_context — 성공 응답 필드', () => {
  test('updated_at·old_size·new_size 가 실제 결과와 일치한다', async () => {
    const key = await freshKey('aaa / aaa');
    const before = await valueOf(key);
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'aaa', new_text: 'bbbb', expected_count: 2,
    });
    const after = await valueOf(key);

    assert.equal(res.old_size, before.length, 'old_size = 치환 전 값의 길이');
    assert.equal(res.new_size, after.length, 'new_size = 치환 후 값의 길이');
    assert.notEqual(res.old_size, res.new_size, '길이가 실제로 변했다(상수를 돌려주는 게 아님)');

    // updated_at 은 표기만 그럴듯하면 안 되고 **DB 행에 실제로 쓰인 값**이어야 한다.
    assert.match(res.updated_at, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, 'ISO+Z 표기');
    const row = db.select().from(sharedContext)
      .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, WS))).get()!;
    assert.equal(row.updatedAt, res.updated_at, '응답의 updated_at 이 DB 행과 같다');
  });
});

// ─── 기준은 "호출 시점의 값"이다 (값-CAS 없음) ─────────────────────────
// 툴 설명과 CLAUDE.md 는 "get_context 로 읽은 뒤 다른 에이전트가 바꿔도 개수만 맞으면
// 치환된다"고 경고한다. 값-CAS 를 뺀 것은 근거를 재서 내린 결정이지만(위 '동시 수정' 절),
// **그 결정의 결과로 생긴 동작**은 문서에만 있고 테스트에 없었다 — 나중에 누가 이걸
// "고쳐야 할 버그"로 오해하고 손댈 여지가 있다. 두 갈래를 다 고정한다.
describe('patch_context — 기준은 호출 시점의 값이다 (CAS 없음)', () => {
  test('남의 수정으로 개수가 달라지면 막힌다 (안전망은 expected_count 하나뿐)', async () => {
    const key = await freshKey('상태: draft');
    const seen = await valueOf(key);
    assert.equal(seen.split('draft').length - 1, 1, 'A가 읽은 시점엔 1곳');

    // B가 그 사이 전체를 다시 쓴다 — 'draft'가 2곳이 됐다.
    await call('set_context', { key, value: '상태: draft\n비고: draft 재검토', workspace: WS });

    // A는 자기가 본 1곳 기준으로 부른다.
    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 1,
    });
    assert.equal(res.error, 'patch_count_mismatch');
    assert.equal(res.actual_count, 2, '지금 값 기준으로 세어 알려준다');
    assert.equal(await valueOf(key), '상태: draft\n비고: draft 재검토', 'B의 값은 그대로');
  });

  test('개수가 우연히 같으면 A는 자기가 못 본 텍스트 위에서 치환한다 (문서가 경고하는 동작)', async () => {
    const key = await freshKey('결론: draft');
    assert.equal(await valueOf(key), '결론: draft', 'A가 읽은 값');

    // B가 문장을 덧붙인다 — 'draft' 출현 수는 여전히 1이라 개수 검사를 통과한다.
    await call('set_context', { key, value: '결론: draft (B: 근거 3건 확인함)', workspace: WS });

    const res = await call('patch_context', {
      key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 1,
    });
    assert.equal(res.replaced, 1, '개수가 맞으므로 통과한다');
    assert.equal(
      await valueOf(key), '결론: final (B: 근거 3건 확인함)',
      'A가 읽은 값이 아니라 **B의 값**에 적용된다',
    );

    // 대가를 감당하는 방식 = 되돌릴 수단이 남는다.
    const snaps = await call('list_context_snapshots', { key, workspace: WS });
    assert.equal(snaps.count, 2, 'B의 덮어쓰기 + A의 치환');
    assert.equal(snaps.snapshots[0].reason, 'patch_context', '[0]이 최신');
    const body = await call('get_context_snapshot', { key, workspace: WS, id: snaps.snapshots[0].id });
    assert.equal(body.value, '결론: draft (B: 근거 3건 확인함)', '직전 값(=B의 값)이 남는다');
  });
});
