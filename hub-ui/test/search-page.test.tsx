// 대시보드 검색 (Search 탭) — **화면에 실제 내용이 나오는가** + 순수 판단이 맞는가.
//
// ⚠️ 이 저장소의 FE 규칙: "예외가 안 났다"로는 아무것도 보장되지 않는다. 모양이 틀린 값이
// 와도 React 는 조용히 빈 껍데기를 그린다. 그래서 주소·스니펫·안 찾은 곳이 **문자열로 실제
// 나왔는지**를 단언한다.
//
// 이 기능의 가장 큰 실패 모드는 0건을 "없습니다"로만 그려서 사용자가 **없다고 단정**하는 것이다.
// 그래서 0건 렌더가 안 찾은 범위를 말하는지를 별도 축으로 둔다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import SearchResults from '../src/components/search/SearchResults';
import {
  snippetParts,
  hitAddress,
  hitHref,
  outcomeNote,
  queryUsedNote,
  type SearchHit,
  type SearchResponse,
} from '../src/components/search/searchFormat';
import type { SearchResponseBody } from '../../src/api/routes/search';
import { toneClass, type StatusCatalog } from '../src/components/reports/statusView';
import { reportIdFromHash, tabFromHash } from '../src/nav/menu';
// 리포트 상태 표의 정본(순수 모듈) — 화면은 같은 것을 GET /reports/status-states 로 받는다
import { stateCatalog } from '../../src/reports/status';

const NOT_INDEXED = ['entries', 'messages', 'feature_guides', 'tech'];

const hit = (over: Partial<SearchHit> = {}): SearchHit => ({
  kind: 'context',
  workspace: 'mcp_hub',
  ref: 'maintainer/state',
  item: '검증_자산',
  docId: null,
  snippet: '…게이트는 «저장소»에 둔다…',
  open: 'get_context(workspace="mcp_hub", key="maintainer/state", paths=["검증_자산"])',
  ...over,
});

const res = (over: Partial<SearchResponse> = {}): SearchResponse => ({
  query: '저장소',
  scope: 'workspace',
  total: 1,
  searched: ['context', 'reports'],
  notIndexed: [...NOT_INDEXED],
  hits: [hit()],
  ...over,
});

const html = (r: SearchResponse) => renderToStaticMarkup(createElement(SearchResults, { res: r }));

describe('searchFormat — 순수 판단', () => {
  test('⭐ 스니펫의 «강조» 마커는 조각으로 갈린다 (글자로 남으면 원문인지 표시인지 모른다)', () => {
    const parts = snippetParts('앞 «가운데» 뒤');
    assert.deepEqual(parts, [
      { text: '앞 ', hit: false },
      { text: '가운데', hit: true },
      { text: ' 뒤', hit: false },
    ]);
  });

  test('짝이 안 맞는 마커는 통째로 평문 취급 (깨진 입력에 빈 화면을 내지 않는다)', () => {
    assert.deepEqual(snippetParts('열기만 «있음'), [{ text: '열기만 «있음', hit: false }]);
    assert.deepEqual(snippetParts(''), []);
  });

  test('주소는 종류에 따라 다르게 읽힌다 — 검색은 위치만 답한다', () => {
    assert.equal(hitAddress(hit()), '컨텍스트 maintainer/state · 검증_자산');
    assert.equal(hitAddress(hit({ kind: 'report', docId: '484', ref: 'context-summary-write-plan' })), '리포트 #484 · context-summary-write-plan');
    // ④(10-19) 메시지 · 엔트리 — 번호와 워크스페이스(메시지는 이름이 없다)
    assert.equal(hitAddress(hit({ kind: 'message', docId: '7591', ref: '#7591', item: '', workspace: 'team_a' })), '메시지 #7591 · team_a');
    assert.equal(hitAddress(hit({ kind: 'entry', docId: '845', ref: '#845', item: 'decided', workspace: 'mcp_hub' })), '엔트리 #845 · mcp_hub · decided');
  });

  test('⛔ 없는 링크를 만들지 않는다 — 컨텍스트는 열 주소가 없다', () => {
    assert.equal(hitHref(hit()), null, '눌러서 엉뚱한 화면이 뜨는 링크가 더 나쁘다');
    assert.equal(hitHref(hit({ kind: 'report', docId: null })), null, 'id 가 없으면 링크도 없다');
    assert.equal(hitHref(hit({ kind: 'report', docId: 'abc' })), null, '번호가 아니면 링크도 없다');
    assert.equal(hitHref(hit({ kind: 'report', docId: '0' })), null);
    assert.equal(hitHref(hit({ kind: 'message', docId: '7591' })), null, '메시지 · 엔트리도 바로 열 화면 주소가 없다');
    assert.equal(hitHref(hit({ kind: 'entry', docId: '845' })), null);
  });

  // 11-14 리포트 #2211 대시보드-1 — 옛 '/reports/484' 는 대시보드 출처 상대라 프록시(/api 만)를 안 거쳐 preview 가 index.html(= Flow)을 줬다.
  // 이 시험이 그 틀린 주소를 못 박고 있었다(09-09 첫 판부터).
  test('⭐ 리포트 "열기" = 대시보드 주소 #/reports/<id> — 그 주소를 Reports 탭이 그 판으로 읽는다(Flow 가 아니라)', () => {
    const href = hitHref(hit({ kind: 'report', docId: '484' }));
    assert.equal(href, '#/reports/484');
    assert.ok(!href!.startsWith('/'), '출처 상대 길(/reports/…)은 대시보드 서버가 index.html 로 답한다');
    assert.equal(tabFromHash(href!), 'reports', '여는 탭 = Reports');
    assert.equal(reportIdFromHash(href!), 484, 'Reports 탭이 읽는 판 번호');
  });

  test('⭐ 0건 문구가 **안 찾은 곳**을 반드시 말한다 ("없다"와 "안 찾았다"를 가른다)', () => {
    const note = outcomeNote(res({ total: 0, hits: [] }));
    for (const scope of NOT_INDEXED) assert.ok(note.includes(scope), `${scope} 가 문구에 없다`);
  });

  test('0건인데 다른 워크스페이스에 있으면 그 사실을 말한다', () => {
    const note = outcomeNote(res({ total: 0, hits: [], otherWorkspaces: [{ workspace: 'team_a', hits: 3 }] }));
    assert.match(note, /다른 워크스페이스에 3건/);
  });

  test('실제로 돌린 질의가 다르면 밝히고, 같으면 침묵한다', () => {
    assert.equal(queryUsedNote(res()), null);
    assert.match(String(queryUsedNote(res({ queryUsed: '저장소 OR 저장소*' }))), /저장소 OR 저장소\*/);
  });
});

describe('SearchResults — 실제로 그려지는가', () => {
  test('⭐ 적중의 주소·스니펫·호출형태가 문자열로 나온다', () => {
    const out = html(res());
    assert.ok(out.includes('컨텍스트 maintainer/state · 검증_자산'), '주소가 안 나온다');
    assert.ok(out.includes('<mark'), '강조 조각이 mark 로 나와야 한다');
    assert.ok(out.includes('저장소'), '강조된 낱말 자체가 나와야 한다');
    assert.ok(out.includes('get_context(workspace='), '정본을 여는 호출 형태가 나와야 한다');
    assert.ok(!out.includes('«'), '마커가 글자로 남으면 안 된다');
  });

  test('⭐ 0건 렌더도 안 찾은 곳을 화면에 낸다 (사용자가 없다고 단정하는 것을 막는 유일한 줄)', () => {
    const out = html(res({ total: 0, hits: [] }));
    for (const scope of NOT_INDEXED) assert.ok(out.includes(scope), `${scope} 가 화면에 없다`);
  });

  // 11-13 리포트 #2211 §06 · 묶음 G2 · 하 4.6 뒤쪽 — 옛 화면은 retracted 만 빨강 · 나머지 회색(색 규칙을 화면이 따로 짰다)
  test('⭐ 리포트 상태 배지 색 = 서버 상태 표의 tone(Reports 탭과 같은 toneClass) · 표가 없으면 회색', () => {
    const cat = stateCatalog();
    const label = (state: string) => cat.states.find((s) => s.state === state)!.label;
    const badge = (state: string, c: Pick<StatusCatalog, 'states'> | null) => {
      const r = res({ hits: [hit({ kind: 'report', docId: '1', ref: 'plan', status: { state, label: label(state), notice: 'n' } })] });
      const out = renderToStaticMarkup(createElement(SearchResults, { res: r, catalog: c }));
      assert.ok(out.includes(`>${label(state)}<`), `${state} 이름(서버가 준 label)이 그대로 나와야 한다`);
      return /<span class="text-\[10px\] rounded px-1\.5 py-0\.5 ([^"]*)" title="n">/.exec(out)?.[1];
    };
    assert.ok(cat.states.length >= 9);
    for (const s of cat.states) assert.equal(badge(s.state, cat), toneClass(s.tone), `${s.state}(${s.tone})`);
    assert.match(badge('awaiting_decision', cat) ?? '', /amber/, '결정 대기 = 노랑(옛 화면 = 회색)');
    assert.match(badge('confirmed', cat) ?? '', /emerald/, '확정 = 초록(옛 화면 = 회색)');
    assert.match(badge('retracted', cat) ?? '', /red/, '철회 = 빨강(그대로)');
    assert.equal(badge('retracted', null), toneClass(undefined), '표가 없으면 회색 — 화면이 색을 따로 정하지 않는다');
  });

  test('리포트 적중에는 여는 링크가(대시보드 주소 #/reports/<id> · 새 탭), 컨텍스트에는 없다', () => {
    const out = html(res({ hits: [hit({ kind: 'report', docId: '484' })] }));
    assert.ok(out.includes('href="#/reports/484"'), out);
    assert.ok(!out.includes('href="/reports/'), '옛 출처 상대 주소 — 대시보드 서버가 Flow 를 연다');
    assert.match(out, /href="#\/reports\/484" target="_blank" rel="noreferrer"/, '검색 결과를 두고 새 탭에서 연다');
    assert.ok(!/href="#?\/reports/.test(html(res())), '컨텍스트에 가짜 링크를 만들면 안 된다');
  });
});

// ─── §4 백엔드↔FE 타입 대조 게이트 ───────────────────────────────────────────
// FE 는 REST 응답 모양을 **손으로 베꼈다**. 베낀 것은 반드시 갈라지므로, 갈라지는 순간
// tsc 가 죽게 만든다(리포트 판 목록에서 같은 게이트가 실제로 값을 했다).
type Exact<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
export type _SearchTypesMatch = Assert<Exact<SearchResponseBody, SearchResponse>>;
