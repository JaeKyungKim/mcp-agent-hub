// 대시보드 메뉴 그려 보기(../src/nav — 레일 · 폰 막대 · 위 막대 · 11-06 내비 개편 1단계). 판정 · 주소는 nav-menu.test.ts.
// 지키는 것: 지금 화면에만 aria-current · 링크 = #/<탭> · 승인 대기 배지(있으면 수 · 0 이면 없음) · 묶음 순서 · 허브 전체 표시 · 찾기 · 계정 자리.
// JSX 라 돌연변이 실행기 밖 — 11-06 손으로(aria-current 빼기 · 배지 조건 뒤집기 · 허브 전체 빼기 = 모두 빨강).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { NavRail } from '../src/nav/NavRail';
import { MobileBar } from '../src/nav/MobileBar';
import { TopBar } from '../src/nav/TopBar';
import type { Tab } from '../src/nav/menu';

const rail = (tab: Tab, waiting = 0) => renderToStaticMarkup(createElement(NavRail, { tab, waiting }));
const bar = (tab: Tab, waiting = 0) => renderToStaticMarkup(createElement(MobileBar, { tab, waiting }));
const top = (tab: Tab, extra: Partial<Parameters<typeof TopBar>[0]> = {}) =>
  renderToStaticMarkup(createElement(TopBar, { tab, error: null, ...extra }));
const count = (html: string, s: string) => html.split(s).length - 1;

describe('레일', () => {
  test('⭐ 지금 화면에만 aria-current · 항목 = 링크 #/<탭>', () => {
    const html = rail('reports');
    assert.equal(count(html, 'aria-current="page"'), 1);
    assert.match(html, /href="#\/reports" aria-current="page"/);
    for (const t of ['flow', 'kanban', 'scenarios', 'explorer', 'files', 'guides', 'machines', 'tech', 'tools', 'news', 'devices']) {
      assert.ok(html.includes(`href="#/${t}"`), `${t} 링크가 없다`);
    }
  });
  test('Search 는 레일이 아니라 위 막대', () => {
    assert.ok(!rail('flow').includes('href="#/search"'));
  });
  test('⭐ 승인 대기 배지 — 있으면 수 · 0 이면 없음', () => {
    assert.match(rail('flow', 2), /승인 대기 <\/span>2<\/span>/);
    assert.ok(!rail('flow', 0).includes('승인 대기'));
  });
  test('묶음 순서 — 작업공간 → 허브 전체 → 아래 고정(소식 · 접속 기기)', () => {
    const html = rail('flow');
    const at = (s: string) => html.indexOf(s);
    assert.ok(at('작업공간') > -1 && at('작업공간') < at('href="#/flow"'));
    assert.ok(at('href="#/guides"') < at('허브 전체') && at('허브 전체') < at('href="#/machines"'));
    assert.ok(at('href="#/tools"') < at('href="#/news"') && at('href="#/news"') < at('href="#/devices"'));
    assert.match(html, /<nav aria-label="메뉴"/);
  });
});

describe('폰 아래 막대', () => {
  test('Flow · Kanban · Reports · 접속 기기 + 더보기(닫힘)', () => {
    const html = bar('flow');
    for (const t of ['flow', 'kanban', 'reports', 'devices']) assert.ok(html.includes(`href="#/${t}"`), t);
    assert.ok(!html.includes('href="#/machines"'), '나머지는 더보기 안');
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /더보기/);
    assert.ok(!html.includes('role="dialog"'), '처음엔 닫혀 있다');
  });
  test('배지 · 지금 화면', () => {
    assert.match(bar('devices', 3), /href="#\/devices" aria-current="page"/);
    assert.match(bar('devices', 3), /승인 대기 <\/span>3<\/span>/);
  });
});

describe('위 막대', () => {
  test('⭐ 허브 전체 화면엔 "허브 전체" · 화면 이름', () => {
    for (const t of ['machines', 'tech', 'tools', 'devices'] as Tab[]) assert.match(top(t), /허브 전체/, t);
    assert.match(top('devices'), /<h1[^>]*>접속 기기<\/h1>/);
  });
  test('워크스페이스 화면엔 "허브 전체" 가 없다 · 범위 칸(Flow 의 고르기)은 그대로', () => {
    assert.ok(!top('reports').includes('허브 전체'));
    assert.match(top('reports'), /<h1[^>]*>Reports<\/h1>/);
    const flow = top('flow', { scope: createElement('select', { 'data-x': 'ws' }) });
    assert.match(flow, /data-x="ws"/);
  });
  test('찾기 = #/search · Ctrl K 안내 · 그 화면이면 aria-current', () => {
    assert.match(top('flow'), /href="#\/search"[^>]*aria-label="찾기 \(Ctrl K\)"/);
    assert.match(top('search'), /href="#\/search" aria-current="page"/);
  });
  test('오류 문구 · 화면 단추 · 계정 자리', () => {
    const html = top('flow', {
      error: '허브에 닿지 못했습니다 — 다시 붙는 중…',
      actions: createElement('button', null, 'R'),
      account: createElement('span', null, 'ACCOUNT'),
    });
    assert.match(html, /허브에 닿지 못했습니다/);
    assert.match(html, /<button>R<\/button>/);
    assert.match(html, /ACCOUNT/);
  });
});
