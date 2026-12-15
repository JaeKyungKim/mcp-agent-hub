// Tech 탭의 facet 필터 + 상태 링 — **FE 순수 로직**과 그것이 백엔드와 맞는지.
//
// 이 로직에서 나는 실패는 조용하다: 필터가 틀리면 **목록이 그럴듯하게 짧아질 뿐** 예외가 없다.
// 보는 사람은 "그 기술은 아직 안 쓰나 보다"라고 읽는다.
//
// ⚠️ 왜 FE 는 import 하고 BE 는 **텍스트로 읽는가** — 두 번 옮겨 다닌 끝에 정해진 자리다:
//   · 처음엔 루트 스위트에 두고 양쪽을 다 import 했다. 런타임은 통과했지만(tsx 가 전부 CJS 로
//     바꾼다) 타입체크가 **정당하게 거부**했다: hub-ui 는 `"type": "module"`, 루트는 CJS 라
//     require 로 ESM 을 못 읽는다(TS1479). 테스트를 타입체크에 넣자마자 드러난 문제다.
//   · 그렇다고 BE `src/tech/nodes.ts` 를 여기서 import 할 수도 없다 — 그 파일이 db 를 끌어와서
//     FE 스위트가 **SQLite 를 열게 된다**(테스트가 조용히 실 DB 를 건드리는 형태).
//   그래서 ①(test/report-block-parity.test.ts)과 같은 형태로 간다: **한쪽은 import, 한쪽은 파싱.**
//   파싱이 헛돌면 조용히 0이 되므로 §0 이 그것만 따로 막는다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  ringOf, meaningOf, inCategory, usesScope, techTruncationNote,
  STATUS_RING, STATUS_ORDER, STATUS_STEPPER, STATUS_MEANING,
  type TechSummary,
} from '../src/components/tech/techScope';

/** 백엔드의 상태 링 권위 — set_tech_status 가 강제하는 목록. 소스에서 읽는다(db 를 열지 않으려고). */
function backendStatuses(): string[] {
  const src = readFileSync(new URL('../../src/tech/nodes.ts', import.meta.url), 'utf8');
  const m = /export const TECH_STATUSES = \[([^\]]*)\]/.exec(src);
  assert.ok(m, 'src/tech/nodes.ts 에서 TECH_STATUSES 선언을 못 찾았다 — 이름이나 형태가 바뀌었다');
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!).sort();
}

/** 필터만 보는 테스트라 나머지 필드는 최소로 채운다. */
function tech(over: Partial<TechSummary>): TechSummary {
  return {
    id: 'tn_x', techKey: 'k', title: 't', summary: null, status: 'Adopt',
    reviewDate: null, reviewOverdue: false, categories: [], usage: [], usageCount: 0, updatedAt: null,
    ...over,
  };
}

describe('§1 inCategory — 카테고리 서브트리 필터', () => {
  test('카테고리를 안 고르면 전부 통과한다 (필터 없음)', () => {
    assert.equal(inCategory(tech({ categories: ['a/b'] }), null), true);
  });

  test('정확히 일치하면 통과', () => {
    assert.equal(inCategory(tech({ categories: ['storage/sqlite'] }), 'storage/sqlite'), true);
  });

  test('하위 경로도 통과한다 (부모를 고르면 서브트리가 보인다)', () => {
    assert.equal(inCategory(tech({ categories: ['storage/sqlite/wal'] }), 'storage'), true);
  });

  test('⭐ 경계를 지킨다 — "lang" 이 "language/..." 를 끌어오지 않는다', () => {
    // 접두 매칭에서 '/' 를 빠뜨리면 이름이 비슷한 **남의 서브트리**가 통째로 섞여 들어온다.
    // 예외도 안 나고 목록이 조금 길어질 뿐이라 아무도 신고하지 않는다.
    assert.equal(inCategory(tech({ categories: ['language/typescript'] }), 'lang'), false);
    assert.equal(inCategory(tech({ categories: ['lang'] }), 'lang'), true);
  });

  test('다중분류 — 하나만 맞아도 통과한다', () => {
    assert.equal(inCategory(tech({ categories: ['ui/react', 'storage/sqlite'] }), 'storage'), true);
  });

  test('분류가 없으면 어떤 카테고리에도 안 걸린다', () => {
    assert.equal(inCategory(tech({ categories: [] }), 'storage'), false);
  });
});

describe('§2 usesScope — 사용처(workspace/project) facet', () => {
  const used = tech({ usage: [{ workspace: 'ws1', project: 'api' }, { workspace: 'ws2', project: 'web' }] });

  test('워크스페이스를 안 고르면 전부 통과한다', () => {
    assert.equal(usesScope(used, null, null), true);
  });

  test('워크스페이스가 맞으면 통과', () => {
    assert.equal(usesScope(used, 'ws1', null), true);
    assert.equal(usesScope(used, 'ws3', null), false);
  });

  test('워크스페이스+프로젝트가 둘 다 맞아야 통과', () => {
    assert.equal(usesScope(used, 'ws1', 'api'), true);
    assert.equal(usesScope(used, 'ws1', 'web'), false, 'ws2 의 project 가 ws1 에 섞였다 — 쌍으로 봐야 한다');
  });

  test('⚠️ 현재 동작: 워크스페이스 없이 프로젝트만 고르면 필터가 통째로 무시된다', () => {
    // workspace 가 null 이면 첫 줄에서 true 로 빠져나가므로 project 는 읽히지도 않는다.
    // UI 가 project 를 workspace 선택 뒤에만 노출하므로 지금은 도달하지 않는 조합이지만,
    // 그 UI 전제가 바뀌면 "필터를 걸었는데 아무것도 안 걸러지는" 상태가 된다.
    // 고치지 않고 고정만 한다 — 바꾸려면 이 테스트가 먼저 빨개져야 한다.
    assert.equal(usesScope(used, null, '없는프로젝트'), true);
  });

  test('사용처가 없으면 워크스페이스 필터에 안 걸린다', () => {
    assert.equal(usesScope(tech({ usage: [] }), 'ws1', null), false);
  });
});

describe('§3 ringOf · meaningOf — 모르는 상태를 삼키지 않는다', () => {
  test('알려진 상태는 링 정의를 준다', () => {
    assert.equal(ringOf('Adopt').label, 'Adopt');
    assert.equal(meaningOf('Hold'), STATUS_MEANING['Hold']);
  });

  test('⭐ 모르는 상태도 원문을 라벨로 보여준다 (빈칸으로 사라지지 않는다)', () => {
    // 백엔드가 새 상태를 허용했는데 FE 가 아직 모를 때, 칩이 빈칸이면 그 기술은 상태가
    // **없는 것처럼** 보인다. 회색이라도 이름이 나와야 사람이 이상함을 눈치챈다.
    assert.equal(ringOf('Sunset').label, 'Sunset');
    assert.equal(meaningOf('Sunset'), 'Sunset');
    assert.ok(ringOf('Sunset').cls.length > 0, '클래스가 비면 칩이 아예 안 그려진다');
  });
});

describe('§4 ⭐ 상태 링이 다섯 곳에 선언돼 있다 — 전부 같은가', () => {
  // BE  src/tech/nodes.ts          TECH_STATUSES   (set_tech_status 가 강제하는 권위)
  // FE  techScope.ts               STATUS_RING     (칩 색)
  //                                STATUS_ORDER    (목록 정렬)
  //                                STATUS_STEPPER  (사이드바 스테퍼)
  //                                STATUS_MEANING  (한 줄 의미)
  // 하나만 빠뜨리면 그 상태는 회색 칩 · 목록 끝 · 의미 없음으로 **조용히 격하**된다.
  const sorted = (a: readonly string[]): string[] => [...a].sort();
  const backend = backendStatuses();

  test('§0 백엔드 목록을 실제로 읽었다 (파서가 헛돌아 공허해지는 것을 막는다)', () => {
    assert.ok(backend.length >= 3, `TECH_STATUSES 를 ${backend.length}종만 읽었다 — 파싱 실패`);
    assert.ok(backend.includes('Adopt'), `읽은 값이 상태 이름 같지 않다: ${backend.join(', ')}`);
  });

  for (const [label, list] of [
    ['STATUS_RING 키', Object.keys(STATUS_RING)],
    ['STATUS_ORDER', STATUS_ORDER],
    ['STATUS_STEPPER', STATUS_STEPPER],
    ['STATUS_MEANING 키', Object.keys(STATUS_MEANING)],
  ] as const) {
    test(`${label} 가 백엔드 TECH_STATUSES 와 같은 집합이다`, () => {
      assert.deepEqual(sorted(list), backend,
        `백엔드에만 있는 상태: [${backend.filter((s) => !list.includes(s)).join(', ')}] / ` +
        `FE 에만 있는 상태: [${list.filter((s) => !backend.includes(s)).join(', ')}]`);
    });
  }

  test('ORDER 와 STEPPER 는 **순서가 다른 것이 의도**다 (집합만 같으면 된다)', () => {
    assert.notDeepEqual(STATUS_ORDER, STATUS_STEPPER,
      '둘이 같아졌다 — 하나는 채택 우선 정렬, 하나는 성숙도 진행이라 원래 달라야 한다');
  });
});

describe('a tech list cut at the hub limit says so (audit #3780 D-5)', () => {
  const rows = (n: number) => Array.from({ length: n }, () => ({}) as TechSummary);

  test('the line gives shown · total · missing — and nothing when the list is whole or the hub does not say', () => {
    const note = techTruncationNote({ data: rows(500), total: 1234, truncated: true });
    assert.match(note ?? '', /500.*1,234.*734/);
    assert.equal(techTruncationNote({ data: rows(3), total: 3, truncated: false }), null);
    assert.equal(techTruncationNote({ data: rows(3) }), null, 'an older hub');
    assert.equal(techTruncationNote(null), null);
  });

  test('TechPage draws the line', () => {
    const src = readFileSync(new URL('../src/components/tech/TechPage.tsx', import.meta.url), 'utf8');
    assert.match(src, /const cut = techTruncationNote\(raw\);/);
    assert.match(src, /\{cut && \(/);
  });
});
