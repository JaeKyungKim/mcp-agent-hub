// 판 이력 패널 렌더 (P2b) — **화면에 실제 내용이 나오는가.**
//
// ⚠️ 이 저장소의 FE 테스트 규칙: "예외가 안 났다"로는 아무것도 보장되지 않는다.
// 모양이 틀린 값이 와도 React 는 조용히 빈 껍데기를 그린다(형제 스위트가 그렇게 당했다).
// 그래서 각 판의 id·날짜·크기·변화율·tag 가 **문자열로 실제 나왔는지**를 단언한다.
//
// 픽스처는 라이브에서 관측된 형태를 그대로 옮겼다 — 특히 **줄어든 판**(#284)이 들어 있다.
// deltaPct 는 **부호 있는 값**이고(음수=줄어듦) UI 는 그것을 표시만 한다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import ReportVersionPanel, { StaleVersionBanner } from '../src/components/reports/ReportVersionPanel';
import {
  deltaLabel,
  humanSize,
  shortDate,
  type ReportVersion,
  type VersionsResponse,
} from '../src/components/reports/versionFormat';

const v = (
  id: number,
  size: number,
  deltaPct: number | null,
  tag: string | null,
  tagChanged: boolean,
): ReportVersion => ({
  id,
  version: id,
  title: '기획서 — 컨텍스트 항목 단위 갱신',
  createdAt: `2026-07-3${id % 2}T09:52:40.387Z`,
  agentId: 'mcp_hub-mcp-hub-a-pm',
  tag,
  tagChanged,
  blocks: 37,
  size,
  deltaPct,
});

// 최신 → 오래된 순. 라이브 형태: 대부분 문구 수정이고 tag 가 바뀌는 지점이 드물다.
const DATA: VersionsResponse = {
  workspace: 'mcp_hub',
  name: 'context-item-write-plan',
  latestId: 298,
  count: 5,
  versions: [
    v(298, 30000, 1.6, 'v2', false), // 앞 판(29528)보다 큼 → ▲
    v(284, 29528, -25.6, 'v2', false), // 앞 판(39695)보다 **작음** → 음수 → ▼
    v(283, 39695, 0, 'v2', true), // tag 전환 + 크기 동일 → 0%
    v(275, 39695, 311.2, 'v1', false),
    v(268, 9654, null, 'v1', true), // 최초판 → 항상 마일스톤 · 비교 대상 없음
  ],
};

const html = () => renderToStaticMarkup(createElement(ReportVersionPanel, { data: DATA, currentId: 284, onOpen: () => {} }));

describe('§1 순수 함수', () => {
  test('shortDate — ISO+Z 와 CURRENT_TIMESTAMP 를 둘 다 받는다', () => {
    assert.equal(shortDate('2026-07-30T09:52:40.387Z'), '07-30');
    assert.equal(shortDate('2026-07-30 09:52:40'), '07-30');
    assert.equal(shortDate(null), '');
  });

  test('humanSize', () => {
    assert.equal(humanSize(512), '512B');
    assert.equal(humanSize(69108), '67KB');
  });

  test('⭐ deltaLabel — 줄어든 판을 ▼ 로, 늘어난 판을 ▲ 로 (부호 그대로)', () => {
    const [newest, shrunk, zero, , oldest] = DATA.versions;
    assert.equal(deltaLabel(newest), '▲1.6%');
    assert.equal(deltaLabel(shrunk), '▼25.6%', '음수는 ▼ 이고 표시에는 절대값을 쓴다(▼-25.6% 가 아니다)');
    assert.equal(deltaLabel(zero), '0%', '0 은 유효값이다(내용은 바뀌었는데 크기가 같음)');
    assert.equal(deltaLabel(oldest), '—', '최초판은 비교 대상이 없다');
  });
});

describe('§2 패널 렌더 — 내용이 실제로 나오는가', () => {
  test('모든 판의 id 가 나온다', () => {
    const h = html();
    for (const x of DATA.versions) assert.ok(h.includes(`#${x.id}`), `#${x.id} 가 안 나왔다`);
  });

  test('날짜 · 크기 · 변화율이 나온다', () => {
    const h = html();
    assert.ok(h.includes('07-30'), '날짜');
    assert.ok(h.includes('29KB'), '크기(29528B)');
    assert.ok(h.includes('▼25.6%'), '줄어든 판의 방향 표시');
    assert.ok(h.includes('▲1.6%'), '늘어난 판의 방향 표시');
  });

  test('⭐ ★ 는 tagChanged 인 판에만 붙는다', () => {
    const h = html();
    const stars = (h.match(/★/g) ?? []).length;
    // 헤더에 범례로 1개 + 마일스톤 2판(#283 · #268) = 3
    assert.equal(stars, 3, `★ 개수가 다르다 — 헤더 1 + 마일스톤 2 여야 한다 (실제 ${stars})`);
    assert.ok(h.includes('마일스톤'), '헤더에 마일스톤 수가 표시된다');
  });

  test('최신본에만 "최신" 배지가 붙는다', () => {
    const h = html();
    assert.equal((h.match(/최신</g) ?? []).length, 1, '최신 배지는 latestId 한 줄에만');
  });

  test('현재 보고 있는 판이 표시된다 (aria-current)', () => {
    const h = html();
    assert.equal((h.match(/aria-current="true"/g) ?? []).length, 1);
  });

  test('tag 가 나오고, 없으면 "태그 없음"으로 대체된다', () => {
    const h = html();
    assert.ok(h.includes('v2') && h.includes('v1'), 'tag 원문');
    const noTag: VersionsResponse = { ...DATA, versions: [v(1, 10, null, null, true)] };
    const h2 = renderToStaticMarkup(
      createElement(ReportVersionPanel, { data: noTag, currentId: 1, onOpen: () => {} }),
    );
    assert.ok(h2.includes('태그 없음'), 'null tag 를 빈칸으로 삼키지 않는다');
  });

  test('name 을 보여준다 (묶음의 기준이 무엇인지 화면에 있다)', () => {
    assert.ok(html().includes('context-item-write-plan'));
  });
});

describe('§3 옛 판 경고 배너', () => {
  test('⭐ 현재 id 와 최신본 id 를 **둘 다** 보여준다', () => {
    const h = renderToStaticMarkup(
      createElement(StaleVersionBanner, { currentId: 284, latestId: 298, onOpenLatest: () => {} }),
    );
    assert.ok(h.includes('#284'), '지금 보고 있는 판');
    assert.ok(h.includes('#298'), '최신본');
    // ⚠️ 존재만 보면 **둘이 뒤바뀌어도 통과한다**(고장 주입 ③이 그걸 잡아냈다).
    // 뒤바뀐 배너는 "옛 판을 보고 있다"면서 옛 id 를 최신본으로 가리키므로 정확히 반대로 안내한다.
    assert.match(h, /#284[\s\S]*최신본[\s\S]*#298/, '현재 판이 앞, 최신본이 뒤 — 자리가 바뀌면 거짓 안내다');
    assert.ok(h.includes('최신본으로'), '돌아갈 수단');
    assert.ok(h.includes('다운로드'), '다운로드하면 이 판이 받아진다는 경고 — 파일이 화면 밖으로 나가는 유일한 경로다');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §4 백엔드 계약과의 대조 — **FE 타입은 BE 타입의 손복사본이다.**
//
// `ReportVersion` 이 두 곳에 각각 선언돼 있다(src/reports/store.ts · versionFormat.ts).
// hub-ui 앱은 백엔드를 import 하지 않으므로(번들 경계) 복사본이 필요한데, 아무것도 대조하지
// 않으면 서버가 필드를 더하거나 이름을 바꿔도 **UI 는 조용히 무시하고 테스트는 초록**이다.
// tech-scope.test.ts §4(상태 링이 다섯 곳에 선언돼 있다 — 전부 같은가)와 같은 자리다.
//
// 두 겹으로 막는다:
//   ① 타입 수준 — 아래 `_TypesMatch` 는 두 타입이 **정확히 같지 않으면 tsc 가 죽는다**.
//      npm test 가 `tsc -p tsconfig.test.json` 을 먼저 돌리므로 하드 게이트다.
//      (필드 추가·삭제뿐 아니라 `string` vs `string | null` 같은 변화도 잡는다)
//   ② 런타임 — 소스에서 필드 이름을 긁어 집합 비교한다. 테스트 출력에 보이고,
//      파서가 헛돌아 공허해지는 것을 막는 하한도 함께 단언한다.
import { readFileSync } from 'node:fs';
// 대시보드는 detail=full 을 받는다 — tag · tagChanged · blocks 가 늘 있는 꼴(서버 interface 에선 summary 때문에 선택 칸 · 10-28)
import type { ReportVersionFull as BeReportVersion } from '../../src/reports/store';

type Exact<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
// ⛔ 여기서 tsc 오류가 나면 두 선언이 갈라진 것이다. 한쪽을 다른 쪽에 맞춰라.
export type _TypesMatch = Assert<Exact<BeReportVersion, ReportVersion>>;

/** `interface <Name> { ... }` 블록에서 최상위 필드 이름만 긁는다(주석·중첩 제외). */
function fieldsOf(file: string, iface: string): string[] {
  const src = readFileSync(file, 'utf8');
  const start = src.indexOf(`export interface ${iface} {`);
  if (start < 0) throw new Error(`${file} 에서 ${iface} 선언을 못 찾았다 — 파서가 헛돌았다`);
  const body = src.slice(start, src.indexOf('\n}', start));
  return [...body.matchAll(/^ {2}(\w+)[?]?:/gm)].map((m) => m[1]);
}

describe('§4 ⭐ ReportVersion 이 두 곳에 선언돼 있다 — 같은가', () => {
  const be = fieldsOf('../src/reports/store.ts', 'ReportVersion');
  const fe = fieldsOf('src/components/reports/versionFormat.ts', 'ReportVersion');

  test('§0 두 선언을 실제로 읽었다 (빈손 초록 방지)', () => {
    assert.ok(be.length >= 8, `백엔드 필드가 ${be.length}개뿐 — 파서가 헛돌았다: ${be.join()}`);
    assert.ok(fe.length >= 8, `FE 필드가 ${fe.length}개뿐 — 파서가 헛돌았다: ${fe.join()}`);
  });

  test('필드 집합이 같다', () => {
    assert.deepEqual([...fe].sort(), [...be].sort());
  });

  test('필드 순서까지 같다 (읽는 사람이 두 파일을 나란히 놓고 비교할 수 있게)', () => {
    assert.deepEqual(fe, be);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §5 판 이력 캐시 판정 — **153ms 깜빡임을 냈던 자리**
//
// 처음엔 캐시를 `reportId` 로 키잉했다. 그래서 판을 바꿀 때마다 (a) 동일한 목록을 다시 받고
// (b) 패널·배너가 153ms 사라졌다 돌아왔다(MutationObserver 실측 · 전환 8회에 동일 요청 9건).
// 판정을 순수 함수로 빼서 여기서 잡는다 — 컴포넌트 안 파생식이면 SSR 테스트가 닿지 못한다.
import { needsVersionsFetch, versionsValidFor } from '../src/components/reports/versionFormat';

const OTHER: VersionsResponse = {
  workspace: 'mcp_hub',
  name: 'other-doc',
  latestId: 900,
  count: 1,
  versions: [v(900, 100, null, 'x', true)],
};

describe('§5 캐시 판정', () => {
  test('⭐ 같은 묶음의 다른 판으로 이동해도 캐시가 살아 있다 (깜빡임의 원인 제거)', () => {
    for (const x of DATA.versions) {
      assert.equal(versionsValidFor(DATA, x.id), DATA, `#${x.id} 는 이 목록의 판이다 — 버리면 안 된다`);
    }
  });

  test('⭐ 다른 문서로 이동하면 즉시 버린다 (옛 묶음을 잠깐 보여주지 않는다)', () => {
    assert.equal(versionsValidFor(DATA, OTHER.latestId), null);
    assert.equal(versionsValidFor(OTHER, DATA.latestId), null);
  });

  test('캐시가 없으면 null', () => {
    assert.equal(versionsValidFor(null, 298), null);
  });

  test('⭐ 같은 (workspace, name) 이면 다시 받지 않는다', () => {
    assert.equal(needsVersionsFetch(DATA, 'mcp_hub', 'context-item-write-plan'), false);
  });

  test('워크스페이스나 name 이 다르면 받는다', () => {
    assert.equal(needsVersionsFetch(DATA, 'team_a', 'context-item-write-plan'), true, '같은 name 이라도 워크스페이스가 다르면 다른 묶음이다');
    assert.equal(needsVersionsFetch(DATA, 'mcp_hub', 'other-doc'), true);
    assert.equal(needsVersionsFetch(null, 'mcp_hub', 'context-item-write-plan'), true);
  });

  test('name 없는 리포트는 묶음이 아니므로 아예 안 받는다', () => {
    assert.equal(needsVersionsFetch(null, 'mcp_hub', null), false);
    assert.equal(needsVersionsFetch(null, null, 'x'), false);
  });
});
