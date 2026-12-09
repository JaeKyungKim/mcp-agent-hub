// 리포트 대분류 칩(기획 리포트 #2785 · 대시보드 대분류 거르기 · src/components/reports/categoryView.ts)
//   ① categoryChips — 표 순서 · 숨김 상태 줄은 세지 않는다 · 표 밖 대분류는 뒤에 · 하나뿐이면 칩 없음 · 옛 서버(칸 없음) = 일반
//   ② matchesCategory · categoryLabelOf
//   ③ 이름이 서버와 같다 — 행 칸 category(서버 SQL 의 AS category) · 표 주소(/reports/templates) · 감시 표(report_categories)
//   ④ 배선 — ReportCardList 가 거르개 · 칩 · 카드 배지에 쓴다(JSX 라 글로 본다)
//   ⑤ 사람이 카드에서 고르기(11-23 소유자 A안) — 본문 · 지우기 값 = 서버 표의 clear · 주소 · 편집기 배선(바꾼 뒤 reload)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  categoryBody,
  categoryChips,
  categoryLabelOf,
  categoryUrl,
  clearBody,
  isChosen,
  matchesCategory,
  type TemplateCatalog,
} from '../src/components/reports/categoryView';
import { LIVE_DEPS } from '../src/live/changes';
import { EMPTY_LIST_STATE } from '../src/components/reports/reportList';

const CAT: TemplateCatalog = {
  categories: [
    { id: 'report', label: '리포트' },
    { id: 'plan', label: '기획서' },
    { id: 'design', label: '설계' },
    { id: 'ops', label: '운영/안내' },
    { id: 'general', label: '일반' },
  ],
  templates: [],
  clear: 'default',
};

describe('① categoryChips', () => {
  test('⭐ 표 순서 · 수 = 숨김 상태 뺀 줄 · 수 없는 대분류는 칩 없음', () => {
    const rows = [{ category: 'general' }, { category: 'plan' }, { category: 'report' }, { category: 'plan' }, { category: 'design', hidden: true }];
    assert.deepEqual(categoryChips(rows, CAT), [
      { id: 'report', label: '리포트', count: 1 },
      { id: 'plan', label: '기획서', count: 2 },
      { id: 'general', label: '일반', count: 1 },
    ]);
  });

  test('대분류가 하나뿐이면 칩 없음 — 옛 서버(칸 없음)도 일반 하나라 칩 없음', () => {
    assert.deepEqual(categoryChips([{ category: 'general' }, { category: 'general' }], CAT), []);
    assert.deepEqual(categoryChips([{}, { category: null }], CAT), []);
    assert.deepEqual(categoryChips([], CAT), []);
  });

  test('표를 아직 못 받았거나 표 밖 대분류 — 뒤에 id 그대로(조용히 빠지지 않는다)', () => {
    assert.deepEqual(categoryChips([{ category: 'plan' }, { category: 'memo' }], CAT), [
      { id: 'plan', label: '기획서', count: 1 },
      { id: 'memo', label: 'memo', count: 1 },
    ]);
    assert.deepEqual(categoryChips([{ category: 'plan' }, {}], null).map((c) => c.id).sort(), ['general', 'plan']);
  });
});

describe('② 거르개 · 이름', () => {
  test('matchesCategory — null = 전체 · 칸 없음 = 일반', () => {
    assert.ok(matchesCategory({ category: 'plan' }, null));
    assert.ok(matchesCategory({ category: 'plan' }, 'plan'));
    assert.ok(!matchesCategory({ category: 'plan' }, 'report'));
    assert.ok(matchesCategory({}, 'general'));
  });
  test('categoryLabelOf — 표의 글 · 없으면 id', () => {
    assert.equal(categoryLabelOf('ops', CAT), '운영/안내');
    assert.equal(categoryLabelOf('ops', null), 'ops');
  });
  test('목록 상태의 기본 = 전체(null)', () => {
    assert.equal(EMPTY_LIST_STATE.category, null);
  });
});

describe('③ 이름이 서버와 같다', () => {
  const server = (p: string) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');
  test('⭐ 행 칸 category · 표 주소 · 감시 표', () => {
    assert.match(server('reports/category-sql.ts'), /AS category`/, '서버 목록 칸 이름이 category 가 아니다 — 화면이 조용히 다 일반으로 본다');
    assert.match(server('api/routes/reports.ts'), /app\.get\('\/reports\/templates'/);
    const hook = readFileSync(new URL('../src/components/reports/useTemplateCatalog.ts', import.meta.url), 'utf8');
    assert.match(hook, /'\/api\/reports\/templates'/);
    assert.ok((LIVE_DEPS.reports as readonly string[]).includes('report_categories'), '대분류를 넣어도 목록이 깨어나지 않는다');
    assert.match(server('api/change-token.ts'), /'report_categories'/);
  });
});

describe('④ 배선 — ReportCardList', () => {
  const src = readFileSync(new URL('../src/components/reports/ReportCardList.tsx', import.meta.url), 'utf8');
  test('⭐ 거르개 · 칩 · 카드 배지', () => {
    assert.match(src, /if \(!matchesCategory\(r, state\.category\)\) return false;/, '목록 거르개에 대분류가 없다');
    assert.match(src, /categoryChips\(items \?\? \[\], templateCatalog\)/);
    assert.match(src, /onStateChange\(\{ \.\.\.state, category: c\.id \}\)/);
    assert.match(src, /categoryLabel=\{categoryLabelOf\(categoryOfRow\(r\), templateCatalog\)\}/);
    assert.match(src, /\[items, state\.project, state\.category,/, 'useMemo 의존성에 state.category 가 없다 — 칩을 눌러도 목록이 안 바뀐다');
  });
});

describe('⑤ 사람이 카드에서 고르기', () => {
  test('⭐ 본문 · 지우기 값 = 서버 표의 clear(화면이 글자를 다시 짜지 않는다) · 표에 clear 가 없으면(옛 서버) 지우기 없음', () => {
    assert.deepEqual(categoryBody('a', 'plan'), { name: 'a', category: 'plan' });
    assert.deepEqual(clearBody('a', CAT), { name: 'a', category: 'default' });
    assert.deepEqual(clearBody('a', { ...CAT, clear: 'reset' }), { name: 'a', category: 'reset' });
    assert.equal(clearBody('a', { ...CAT, clear: undefined }), null);
    assert.equal(clearBody('a', null), null);
  });
  test('주소 — 워크스페이스는 감싼다 · 고른 줄 칸(0 · 1 · 없음)', () => {
    assert.equal(categoryUrl('a b/c'), '/api/workspaces/a%20b%2Fc/reports/category');
    assert.equal(isChosen({ categoryChosen: 1 }), true);
    assert.equal(isChosen({ categoryChosen: 0 }), false);
    assert.equal(isChosen({}), false);
  });
  test('⭐ 이름이 서버와 같다 — PUT 경로 · 표의 clear · REST 목록 칸 categoryChosen', () => {
    const server = (p: string) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');
    assert.match(server('api/routes/reports.ts'), /app\.put<[^>]*>[\s\S]{0,80}'\/workspaces\/:ws\/reports\/category'/);
    assert.match(server('api/routes/reports.ts'), /clear: CATEGORY_DEFAULT/);
    assert.match(server('reports/category-sql.ts'), /AS categoryChosen`/);
  });
  test('⭐ 편집기 배선 — 그 주소로 PUT · 지우기 단추는 고른 줄이 있을 때만 · 바꾼 뒤 목록을 다시 읽는다 · 배지 = 단추', () => {
    const bits = readFileSync(new URL('../src/components/reports/CategoryBits.tsx', import.meta.url), 'utf8');
    assert.match(bits, /await axios\.put\(categoryUrl\(workspaceId\), body\);/);
    assert.match(bits, /const clear = clearBody\(name, catalog\);/);
    assert.match(bits, /\{chosen && clear && \(/, '지우기 단추가 고른 줄이 없어도 보인다');
    const list = readFileSync(new URL('../src/components/reports/ReportCardList.tsx', import.meta.url), 'utf8');
    assert.match(list, /onDone=\{\(\) => \{\s*setEditingCat\(null\);\s*reload\(\);/, '바꾼 뒤 목록을 다시 읽지 않는다 — 칩 · 배지가 늦게 맞는다');
    assert.match(list, /chosen=\{isChosen\(r\)\}/);
    assert.match(list, /e\.stopPropagation\(\);\s*onEditCategory\(\);/, '배지를 누르면 카드가 열린다');
  });
});
