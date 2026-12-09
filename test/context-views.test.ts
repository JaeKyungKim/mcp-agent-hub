// 컨텍스트 구조 인식 읽기(keys_only · paths)와 스냅샷.
//
// 배경: 59KB 컨텍스트(최상위 39항목)를 통째로 요청하면 MCP 툴 결과 한도에 걸려 거부됐다.
// "안에 뭐가 있는지 알려면 통째로 받아야 하는데 통째로는 못 받는" 순환을 keys_only가 끊고,
// paths가 필요한 항목만 받게 한다. 스냅샷은 그 도구들을 쓸 줄 몰라도 사고 비용을 0으로 만든다.
import './setup-testdb';

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerDeleteContext } from '../src/tools/delete-context';
import { registerListContextSnapshots, registerGetContextSnapshot } from '../src/tools/context-snapshots';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerDeleteContext,
  registerListContextSnapshots,
  registerGetContextSnapshot,
]);

const WS = 'cvws';

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});

describe('context — keys_only 항목 색인 / paths 부분 조회', () => {
  // 실제 사고 문서의 축소판: 스칼라·배열·객체가 섞여 있다(21%가 스칼라였다).
  const DOC = {
    campaign: 'fumble 검증',
    opened: '2026-07-24',
    labels: ['a', 'b', 'c'],
    'g2_결과_2026-07-25': { 판정: '불일치 확정', 담당: '작업자', body: 'x'.repeat(500) },
    'g3_결과_2026-07-26': { 판정: '일치', 담당: 'ML', body: 'y'.repeat(500) },
  };

  before(async () => {
    await call('set_context', { key: 'idx/doc', value: JSON.stringify(DOC), workspace: WS });
    await call('set_context', { key: 'idx/plain', value: '그냥 텍스트입니다', workspace: WS });
  });

  test('keys_only는 값 대신 항목 색인을 주고 원본보다 훨씬 작다', async () => {
    const full = await call('get_context', { key: 'idx/doc', workspace: WS });
    const idx = await call('get_context', { key: 'idx/doc', workspace: WS, keys_only: true });

    assert.equal(idx.is_json, true);
    assert.equal(idx.item_count, 5);
    assert.equal(idx.value, undefined, 'keys_only면 값 본문은 안 온다');
    assert.deepEqual(
      idx.items.map((i: { name: string }) => i.name),
      ['campaign', 'opened', 'labels', 'g2_결과_2026-07-25', 'g3_결과_2026-07-26'],
    );

    // 타입·크기가 함께 와야 "무엇을 받을지" 예산 계획이 가능하다(사후 통보가 아니라 사전 계획).
    const g2 = idx.items.find((i: { name: string }) => i.name === 'g2_결과_2026-07-25');
    assert.equal(g2.type, 'object');
    assert.ok(g2.size > 500);
    assert.equal(idx.items.find((i: { name: string }) => i.name === 'labels').type, 'array');
    assert.equal(idx.items.find((i: { name: string }) => i.name === 'campaign').type, 'string');
    assert.ok(JSON.stringify(idx.items).length < full.total_size / 2, '색인이 원본보다 훨씬 작다');
  });

  test('fields로 원하는 필드만 발췌한다 (첫 줄 추측이 아니라 호출자 지정)', async () => {
    const idx = await call('get_context', {
      key: 'idx/doc',
      workspace: WS,
      keys_only: true,
      fields: ['판정', 'status'],
    });
    const g2 = idx.items.find((i: { name: string }) => i.name === 'g2_결과_2026-07-25');
    assert.deepEqual(g2.fields, { 판정: '불일치 확정' }, '있는 필드만(status는 없으니 빠짐)');
    const scalar = idx.items.find((i: { name: string }) => i.name === 'campaign');
    assert.equal(scalar.fields, undefined, '스칼라 항목엔 필드를 주입하지 않는다');
  });

  // fields가 조용히 빠지면 출력이 fields를 안 준 호출과 바이트 단위로 같아진다 →
  // 호출자는 "그 필드가 아무 데도 없다"와 "필드명을 오타냈다"를 구분할 수 없다(paths 계약과 비대칭).
  test('어느 항목에서도 못 찾은 필드는 fields_unmatched로 알린다', async () => {
    const idx = await call('get_context', {
      key: 'idx/doc',
      workspace: WS,
      keys_only: true,
      fields: ['판정', 'status', 'owner'],
    });
    assert.deepEqual(idx.fields_unmatched, ['status', 'owner'], '없는 필드명을 그대로 돌려준다');
    assert.ok(idx.note.includes('status'), '무엇을 못 찾았는지 안내');

    const g2 = idx.items.find((i: { name: string }) => i.name === 'g2_결과_2026-07-25');
    assert.deepEqual(g2.fields, { 판정: '불일치 확정' }, '찾은 필드 발췌는 그대로');
  });

  test('전부 찾았을 때도 fields_unmatched는 항상 실린다 (확인을 건너뛰지 않도록)', async () => {
    const idx = await call('get_context', { key: 'idx/doc', workspace: WS, keys_only: true, fields: ['판정'] });
    assert.deepEqual(idx.fields_unmatched, []);
  });

  test('fields를 안 주면 fields_unmatched도 없다 (없는 개념을 만들지 않음)', async () => {
    const idx = await call('get_context', { key: 'idx/doc', workspace: WS, keys_only: true });
    assert.equal(idx.fields_unmatched, undefined);
  });

  test('paths로 고른 항목만 받는다', async () => {
    const res = await call('get_context', {
      key: 'idx/doc',
      workspace: WS,
      paths: ['campaign', 'g2_결과_2026-07-25.판정', 'labels.1'],
    });
    assert.equal(res.matched['campaign'], 'fumble 검증');
    assert.equal(res.matched['g2_결과_2026-07-25.판정'], '불일치 확정');
    assert.equal(res.matched['labels.1'], 'b', '배열 인덱스 경로');
    assert.deepEqual(res.unmatched, []);
    assert.ok(res.returned_size < res.total_size);
  });

  test('못 찾은 경로는 반드시 unmatched로 돌려준다 (부재를 결과로 바꾸지 않음)', async () => {
    const res = await call('get_context', {
      key: 'idx/doc',
      workspace: WS,
      paths: ['campaign', '오타.없는경로', 'labels.99'],
    });
    assert.equal(Object.keys(res.matched).length, 1);
    assert.deepEqual(res.unmatched, ['오타.없는경로', 'labels.99'], '없는 경로 + 범위 밖 인덱스 모두 명시');
    assert.ok(res.note, '무엇을 못 찾았는지 안내');
  });

  test('전부 찾았을 때도 unmatched 필드는 항상 실린다 (확인을 건너뛰지 않도록)', async () => {
    const res = await call('get_context', { key: 'idx/doc', workspace: WS, paths: ['opened'] });
    assert.ok(Array.isArray(res.unmatched));
  });

  test('JSON이 아닌 값은 조용히 빈 결과를 주지 않고 사실을 알린다', async () => {
    const idx = await call('get_context', { key: 'idx/plain', workspace: WS, keys_only: true });
    assert.equal(idx.is_json, false);
    assert.deepEqual(idx.items, []);
    assert.ok(idx.note.includes('JSON'), '왜 색인이 없는지 설명');

    const p = await call('get_context', { key: 'idx/plain', workspace: WS, paths: ['a.b'] });
    assert.equal(p.is_json, false);
    assert.deepEqual(p.unmatched, ['a.b'], '경로 조회 불가도 unmatched로');
  });
});

// 이름에 점이 든 항목 — 배포 뒤 다음 세션이 호출자 입장에서 써보고 발견한 결함.
// keys_only가 이름을 보여주고 "paths로 받으세요"라고 안내하는데, 그 이름을 그대로 넣으면
// 점이 경로 구분자로 쪼개져 unmatched가 되고, 안내문은 다시 keys_only로 돌려보냈다(막다른 고리).
// 라이브 실측: JSON 컨텍스트 118건 중 4건 — 그중 하나는 항목 10개가 전부 파일명이었다.
describe('context — 항목명에 점(.)이 들어 있어도 받을 수 있다', () => {
  // 실제 project_showcase/doc-versions의 축소판: 항목명이 전부 파일 경로다.
  const DOCS = {
    '아키텍처.md': 'v3',
    'docs/PLANNING.md': 'v7',
    'docs/DESIGN-DATA-MODEL.md': 'v2',
  };

  before(async () => {
    await call('set_context', { key: 'dot/docs', value: JSON.stringify(DOCS), workspace: WS });
    await call('set_context', {
      key: 'dot/mixed',
      value: JSON.stringify({
        trap_ledger_v6: '중첩 아님',
        outer: { 'run_fumble.sh': '검증 통과', plain: 'ok' },
        nested: { a: { b: '중첩값' } },
      }),
      workspace: WS,
    });
  });

  test('keys_only가 보여준 이름을 그대로 넣으면 받아진다', async () => {
    const idx = await call('get_context', { key: 'dot/docs', workspace: WS, keys_only: true });
    const names = idx.items.map((i: { name: string }) => i.name);

    // 색인이 알려준 이름을 **그대로** 요청한다 — 이게 안내받은 사용법이다.
    const res = await call('get_context', { key: 'dot/docs', workspace: WS, paths: names });
    assert.deepEqual(res.unmatched, [], '보여준 이름은 전부 받아져야 한다');
    assert.equal(res.matched['docs/PLANNING.md'], 'v7');
    assert.equal(res.matched['아키텍처.md'], 'v3');
    assert.equal(Object.keys(res.matched).length, 3, '항목 전부가 조회 가능');
  });

  test('중첩된 항목의 이름에 점이 있어도 해석한다', async () => {
    const res = await call('get_context', {
      key: 'dot/mixed',
      workspace: WS,
      paths: ['outer.run_fumble.sh', 'outer.plain'],
    });
    assert.equal(res.matched['outer.run_fumble.sh'], '검증 통과', '단계별 최장 리터럴 우선');
    assert.equal(res.matched['outer.plain'], 'ok', '평범한 중첩도 그대로');
    assert.deepEqual(res.unmatched, []);
  });

  test('기존 세그먼트 해석은 그대로다 (결과가 줄지 않는다)', async () => {
    const res = await call('get_context', {
      key: 'dot/mixed',
      workspace: WS,
      paths: ['nested.a.b', 'trap_ledger_v6', 'nested.a.없음'],
    });
    assert.equal(res.matched['nested.a.b'], '중첩값');
    assert.equal(res.matched['trap_ledger_v6'], '중첩 아님');
    assert.deepEqual(res.unmatched, ['nested.a.없음'], '없는 건 여전히 unmatched');
  });

  test('리터럴 이름과 중첩 해석이 충돌하면 색인이 보여준 이름이 이긴다', async () => {
    await call('set_context', {
      key: 'dot/clash',
      value: JSON.stringify({ 'a.b': '리터럴', a: { b: '중첩' } }),
      workspace: WS,
    });
    const res = await call('get_context', { key: 'dot/clash', workspace: WS, paths: ['a.b'] });
    assert.equal(res.matched['a.b'], '리터럴', 'keys_only가 보여주는 이름이 우선');

    // 중첩 쪽은 여전히 닿을 수 있어야 한다 — 한쪽을 고치며 다른 쪽을 막지 않았는지.
    const idx = await call('get_context', { key: 'dot/clash', workspace: WS, keys_only: true });
    assert.deepEqual(
      idx.items.map((i: { name: string }) => i.name).sort(),
      ['a', 'a.b'],
      '두 항목 다 색인에 보인다',
    );
  });

  test('경로 문법이 깊게 중첩돼도 비용이 터지지 않는다 (되짚기 없음)', async () => {
    // 모든 접두사가 키인 값 — 되짚기 방식이면 조합이 폭발하는 모양.
    // 값도 경로도 에이전트 입력이라, 단일 프로세스 허브에서는 응답 시간이 곧 가용성이다.
    // (자식은 매번 새로 만든다 — 같은 객체를 공유하면 JSON.stringify가 먼저 폭발해 픽스처가 안 만들어진다.)
    const build = (depth: number): Record<string, unknown> => {
      const node: Record<string, unknown> = { leaf: depth };
      if (depth === 0) return node;
      for (let len = 1; len <= 4; len++) node[Array(len).fill('s').join('.')] = build(depth - 1);
      return node;
    };
    await call('set_context', { key: 'dot/evil', value: JSON.stringify(build(6)), workspace: WS });

    const started = Date.now();
    const res = await call('get_context', {
      key: 'dot/evil',
      workspace: WS,
      paths: [Array(40).fill('s').join('.')],
    });
    assert.ok(Date.now() - started < 2000, '지수 폭발 없이 즉시 끝난다');
    assert.ok(Array.isArray(res.unmatched));
  });

  test('아주 긴 경로 문자열도 허브를 붙잡지 않는다 (후보 상한)', async () => {
    // 경로는 에이전트가 주는 문자열이고 허브는 단일 프로세스다 — 한 번의 느린 호출이 곧 가용성 사고.
    // 상한이 없으면 각 단계가 남은 세그먼트 전부를 이어붙여 보느라 길이의 제곱으로 커진다.
    const started = Date.now();
    const res = await call('get_context', {
      key: 'dot/evil',
      workspace: WS,
      paths: [Array(50_000).fill('s').join('.')],
    });
    assert.ok(Date.now() - started < 2000, `길이 5만 경로도 즉시 끝난다 (실제 ${Date.now() - started}ms)`);
    assert.equal(res.unmatched.length, 1, '못 찾은 건 정직하게 unmatched');
  });
});

// 색인·부분조회 자체가 다시 툴 결과 한도를 넘는 것을 막는 안전장치 (적대적 리뷰에서 발견)
describe('context — 색인/부분조회도 한도를 넘지 않는다', () => {
  test('항목이 아주 많으면 색인을 자르되 총 개수를 알린다', async () => {
    const many: Record<string, number> = {};
    for (let i = 0; i < 1200; i++) many[`k${i}`] = i;
    await call('set_context', { key: 'cap/many', value: JSON.stringify(many), workspace: WS });

    const idx = await call('get_context', { key: 'cap/many', workspace: WS, keys_only: true });
    assert.equal(idx.item_count, 1200, '총 항목 수는 사실대로');
    assert.equal(idx.returned_items, 500, '색인은 상한까지만');
    assert.equal(idx.items.length, 500);
    assert.equal(idx.items_truncated, true, '잘렸다는 사실을 명시');
    assert.ok(idx.note.includes('1,200'), '몇 개인지 안내');
  });

  test('긴 필드 발췌는 잘리고 잘림이 표시된다', async () => {
    await call('set_context', {
      key: 'cap/longfield',
      value: JSON.stringify({ item: { 담당: 'x'.repeat(1000), 판정: '짧음' } }),
      workspace: WS,
    });
    const idx = await call('get_context', {
      key: 'cap/longfield',
      workspace: WS,
      keys_only: true,
      fields: ['담당', '판정'],
    });
    const f = idx.items[0].fields;
    assert.ok(f['담당'].length < 1000, '긴 필드는 발췌');
    assert.ok(f['담당'].endsWith('…'), '잘림 표시');
    assert.equal(f['판정'], '짧음', '짧은 필드는 그대로');
  });

  test('요청한 경로 합이 예산을 넘으면 싣지 않고 too_large로 보고한다', async () => {
    await call('set_context', {
      key: 'cap/bigpaths',
      value: JSON.stringify({ small: 'ok', huge: 'z'.repeat(30_000) }),
      workspace: WS,
    });
    const res = await call('get_context', { key: 'cap/bigpaths', workspace: WS, paths: ['small', 'huge'] });
    assert.equal(res.matched['small'], 'ok', '들어가는 건 받는다');
    assert.equal(res.matched['huge'], undefined, '예산 초과분은 안 싣는다');
    assert.equal(res.too_large.length, 1);
    assert.equal(res.too_large[0].path, 'huge');
    assert.ok(res.too_large[0].size > 30_000, '얼마나 큰지 알려준다');
    assert.ok(res.note.includes('huge'), '무엇이 빠졌는지 안내');
  });

  test('max_chars로 예산을 키우면 큰 항목도 받는다', async () => {
    const res = await call('get_context', {
      key: 'cap/bigpaths',
      workspace: WS,
      paths: ['huge'],
      max_chars: 50_000,
    });
    assert.ok(res.matched['huge'], '예산을 키우면 받아진다');
    assert.deepEqual(res.too_large, []);
  });

  test('too_large는 넘치는 게 없을 때도 항상 실린다', async () => {
    const res = await call('get_context', { key: 'cap/bigpaths', workspace: WS, paths: ['small'] });
    assert.ok(Array.isArray(res.too_large));
  });
});

describe('context — 스냅샷 (파괴적 쓰기 직전 값 보관)', () => {
  test('최초 생성은 스냅샷이 없고, 덮어쓰면 직전 값이 보관된다', async () => {
    await call('set_context', { key: 'snap/a', value: 'v1', workspace: WS });
    let list = await call('list_context_snapshots', { key: 'snap/a', workspace: WS });
    assert.equal(list.count, 0, '최초 생성은 잃을 이전 값이 없다');

    await call('set_context', { key: 'snap/a', value: 'v2', workspace: WS });
    list = await call('list_context_snapshots', { key: 'snap/a', workspace: WS });
    assert.equal(list.count, 1);
    assert.equal(list.snapshots[0].reason, 'set_context');

    const snap = await call('get_context_snapshot', { key: 'snap/a', workspace: WS, id: list.snapshots[0].id });
    assert.equal(snap.value, 'v1', '덮이기 전 값을 그대로 되찾는다');
  });

  test('압축 사고 재현 — 33키를 19키로 줄여도 원본을 복구할 수 있다', async () => {
    const big: Record<string, string> = {};
    for (let i = 1; i <= 33; i++) big[`item_${i}`] = `내용 ${i}`;
    await call('set_context', { key: 'snap/compress', value: JSON.stringify(big), workspace: WS });

    const shrunk: Record<string, string> = {};
    for (let i = 1; i <= 19; i++) shrunk[`item_${i}`] = `내용 ${i}`;
    await call('set_context', { key: 'snap/compress', value: JSON.stringify(shrunk), workspace: WS });

    const now = await call('get_context', { key: 'snap/compress', workspace: WS, keys_only: true });
    assert.equal(now.item_count, 19, '현재 값은 압축된 상태');

    const list = await call('list_context_snapshots', { key: 'snap/compress', workspace: WS });
    const prev = await call('get_context_snapshot', { key: 'snap/compress', workspace: WS, id: list.snapshots[0].id });
    const restored = JSON.parse(prev.value);
    assert.equal(Object.keys(restored).length, 33, '유실된 14건을 스냅샷에서 되찾는다');
    assert.equal(restored['item_33'], '내용 33');
  });

  test('delete_context도 스냅샷을 남긴다 (삭제가 가장 파괴적)', async () => {
    await call('set_context', { key: 'snap/b', value: 'hello world', workspace: WS });
    await call('set_context', { key: 'snap/b', value: 'hello there', workspace: WS });
    await call('delete_context', { key: 'snap/b', workspace: WS });

    const list = await call('list_context_snapshots', { key: 'snap/b', workspace: WS });
    const reasons = list.snapshots.map((s: { reason: string }) => s.reason);
    assert.ok(reasons.includes('set_context'), '덮어쓰기 스냅샷');
    assert.ok(reasons.includes('delete_context'), '삭제 스냅샷');

    // 지운 뒤에도 마지막 값을 되찾을 수 있어야 한다.
    const del = list.snapshots.find((s: { reason: string }) => s.reason === 'delete_context');
    const snap = await call('get_context_snapshot', { key: 'snap/b', workspace: WS, id: del.id });
    assert.equal(snap.value, 'hello there');
  });

  test('키당 최근 5개만 유지된다 (저장 비용 유계)', async () => {
    for (let i = 1; i <= 9; i++) {
      await call('set_context', { key: 'snap/keep', value: `v${i}`, workspace: WS });
    }
    const list = await call('list_context_snapshots', { key: 'snap/keep', workspace: WS });
    assert.equal(list.count, 5, 'N=5 상한');
    assert.equal(list.keep, 5);
    const newest = await call('get_context_snapshot', { key: 'snap/keep', workspace: WS, id: list.snapshots[0].id });
    assert.equal(newest.value, 'v8', '최신 스냅샷 = 마지막 쓰기 직전 값');
  });

  test('스냅샷은 워크스페이스로 격리된다', async () => {
    await call('register_agent', { workspace: 'cvws2', project: 'p', laptop: 'x' });
    await call('set_context', { key: 'snap/iso', value: 'other-v1', workspace: 'cvws2' });
    await call('set_context', { key: 'snap/iso', value: 'other-v2', workspace: 'cvws2' });

    const mine = await call('list_context_snapshots', { key: 'snap/iso', workspace: WS });
    assert.equal(mine.count, 0, '다른 워크스페이스의 스냅샷은 안 보인다');
    const theirs = await call('list_context_snapshots', { key: 'snap/iso', workspace: 'cvws2' });
    assert.equal(theirs.count, 1);
  });

  test('없는 스냅샷/워크스페이스는 명확히 실패한다', async () => {
    const bad = await call('get_context_snapshot', { key: 'snap/a', workspace: WS, id: 999999 });
    assert.equal(bad.error, 'snapshot_not_found');
    const noWs = await call('list_context_snapshots', { key: 'x', workspace: 'no-such-ws' });
    assert.equal(noWs.error, 'workspace_not_found');
  });
});

// ─── 크기 표기 단위 — 스냅샷 목록과 조회 응답이 같은 단위여야 한다 ──────────
// 2026-08-13 라이브 테스트에서 발견: 86,952자 문서를 patch 한 뒤
//   list_context_snapshots.size → 86,947  (SQL length() = 코드포인트)
//   patch 응답 old_size          → 86,952  (JS .length  = UTF-16 단위)
// 차이 5 = 서로게이트 쌍 5개(🔧🔑🔬🔗). 값은 sha256 으로 온전함을 확인했지만,
// **복구가 제대로 됐는지 크기로 검증하려는 호출자에게는 "5자 잃었다"는 거짓 경보**다.
// 스냅샷은 사고 직후에 쓰는 도구라 그 순간의 거짓 경보가 특히 나쁘다.
//
// 이 테스트가 반증 가능한 이유: BMP 밖 문자가 있어야 두 단위가 갈린다. 평문만 쓰면
// 어느 구현이든 통과해 아무것도 재지 못한다 — 그래서 값에 이모지를 **일부러** 넣는다.
describe('context — 스냅샷 크기 표기는 조회 응답과 같은 단위다', () => {
  const K = 'snap/emoji-size';
  // 서로게이트 쌍 3개 → .length 는 코드포인트 수보다 정확히 3 크다.
  const V1 = '배포 상태: 🔧 준비 · 🔑 게이트 · 🔬 검증';
  const V2 = '배포 상태: 완료';

  test('이모지가 든 값의 스냅샷 size 가 get_context_snapshot.total_size 와 일치한다', async () => {
    await call('set_context', { key: K, value: V1, workspace: WS });
    await call('set_context', { key: K, value: V2, workspace: WS }); // 덮어쓰기 → 스냅샷 발생

    // 전제: 이 값은 두 단위가 실제로 갈리는 값이어야 한다(아니면 테스트가 무의미).
    assert.notEqual(V1.length, [...V1].length, '값에 BMP 밖 문자가 있어야 판별력이 있다');

    const list = await call('list_context_snapshots', { key: K, workspace: WS });
    assert.equal(list.count, 1);
    const listed = list.snapshots[0];

    const body = await call('get_context_snapshot', { key: K, workspace: WS, id: listed.id });
    assert.equal(body.value, V1, '스냅샷은 직전 값 그대로');
    assert.equal(
      listed.size, body.total_size,
      `목록의 size(${listed.size})와 조회의 total_size(${body.total_size})가 다르다 — ` +
        '단위가 섞이면 복구 검증이 거짓 경보를 낸다(SQL length()는 코드포인트, JS .length는 UTF-16).',
    );
    assert.equal(listed.size, V1.length, 'size 는 JS .length 기준(저장소 전체 표기와 동일)');
  });
});
