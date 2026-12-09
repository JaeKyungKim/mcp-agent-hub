// 화면 틀 그려 보기(../src/frame · 위 막대 · 허브 공지 · 11-14 기획 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md).
// 지키는 것: 상태 바 = 읽기 전용(누르는 것 0) · 연결은 점 + 글(점 aria-hidden · 끊기면 회색 점 + 글) · 오른쪽 그룹 720px 이하 숨김 ·
//   배너 = 이름 + 설명 · 그림 aria-hidden · 배너 안 단추 0 · 접기 단추(aria-expanded · 펼쳤을 때만 aria-controls) · 위 막대 44px · h1 하나 ·
//   허브 공지 = 단추 하나(채운 색) · 영어 화면에 한글 0.
// 규칙 · 숫자 · 배선은 frame-status.test.ts · frame-options.test.ts(돌연변이 dashboard-frame) — 이 파일은 JSX 라 실행기 밖(11-14 손으로 · docs/claude/frame.md).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { StatusBarView } from '../src/frame/StatusBar';
import { BannerToggle, BrandBanner } from '../src/frame/BrandBanner';
import { TopBar } from '../src/nav/TopBar';
import { AuthWaitingBandView } from '../src/auth/AuthWaitingBand';
import { SetupBannerView } from '../src/auth/SetupBanner';
import { NewBuildBandView } from '../src/frame/NewBuildBand';
import type { HubLink, StatusItem } from '../src/frame/statusView';
import { setLang } from '../src/i18n';

const HANGUL = /[가-힣]/;
const noop = () => {};
const LEFT: StatusItem[] = [
  { key: 'link', text: '허브 연결됨' },
  { key: 'waiting', text: '대기 5건' },
  { key: 'offline', text: '꺼진 에이전트 3곳' },
  { key: 'notices', text: '허브 공지 2건' },
];
const RIGHT: StatusItem[] = [
  { key: 'workspace', text: 'team_f' },
  { key: 'date', text: '2026-11-14 오늘' },
];
const bar = (link: HubLink, left = LEFT, right = RIGHT) =>
  renderToStaticMarkup(createElement(StatusBarView, { link, left, right }));

describe('하단 상태 바', () => {
  test('⭐ 읽기 전용 — 단추 · 링크 · 입력 0 · footer(이름 = 허브 상태) · 28px', () => {
    const html = bar('online');
    assert.doesNotMatch(html, /<button|<a |<input|<select|tabindex|onclick/i);
    assert.match(
      html,
      /^<footer aria-label="허브 상태" data-status-bar="" class="[^"]*\bh-7\b[^"]*\bborder-t\b/,
    );
  });
  test('⭐ 연결 = 점 + 글 · 점은 aria-hidden · 연결됨 = 초록 점 · 끊김 = 회색 점 + 끊김 글', () => {
    const on = bar('online');
    assert.match(
      on,
      /data-link="online"[^>]*><span aria-hidden="true" class="[^"]*bg-success[^"]*"><\/span>허브 연결됨<\/span>/,
    );
    const off = bar('offline', [{ key: 'link', text: '허브 끊김' }]);
    assert.match(
      off,
      /data-link="offline"[^>]*><span aria-hidden="true" class="[^"]*bg-frame-subtle[^"]*"><\/span>허브 끊김<\/span>/,
    );
    assert.doesNotMatch(off, /bg-success/);
  });
  test('⭐ 항목 순서 · 오른쪽 그룹 = 720px 이하 숨김 · 넘치면 오른쪽이 먼저 줄어든다(왼쪽은 안 줄어든다)', () => {
    const html = bar('online');
    const at = (s: string) => html.indexOf(s);
    assert.ok(
      at('허브 연결됨') < at('대기 5건') &&
        at('대기 5건') < at('꺼진 에이전트 3곳') &&
        at('꺼진 에이전트 3곳') < at('허브 공지 2건'),
    );
    assert.match(
      html,
      /<div class="hidden over720:flex [^"]*\bmin-w-0\b[^"]*overflow-hidden[^"]*" data-status-right="">/,
    );
    assert.match(html, /<div class="flex items-center gap-3 sm:gap-4 flex-shrink-0">/);
    // 폰에서 넘쳐도 화면이 옆으로 밀리지 않는다(줄 안에서 자른다)
    assert.match(html, /^<footer [^>]*class="[^"]*\boverflow-hidden\b/);
    assert.ok(at('허브 공지 2건') < at('team_f') && at('team_f') < at('2026-11-14 오늘'));
  });
  test('오른쪽 항목이 없으면 그룹째 없다(다른 탭)', () => {
    assert.doesNotMatch(bar('online', LEFT.slice(0, 1), []), /data-status-right/);
  });
});

describe('브랜드 배너', () => {
  test('⭐ 이름 + 한 줄 설명 · 96px · 그림은 장식(aria-hidden · focusable=false · 720px 이하 숨김) · 배너 안 단추 · 링크 0', () => {
    const html = renderToStaticMarkup(createElement(BrandBanner));
    assert.match(html, /^<div id="hub-brand-banner" data-brand-banner="" class="[^"]*\bh-24\b/);
    assert.match(html, /<p class="text-\[28px\][^"]*">MCP Agent Hub<\/p>/);
    assert.match(html, /에이전트끼리 메시지 · 인계 · 자료를 주고받는 허브/);
    assert.match(
      html,
      /<svg viewBox="0 0 352 96" width="352" height="96" aria-hidden="true" focusable="false" data-banner-art="" class="hidden over720:block /,
    );
    assert.doesNotMatch(html, /<button|<a |tabindex/i);
    assert.equal(html.split('<rect').length - 1, 4, '색 블록 넷');
    assert.equal(html.split('<circle').length - 1, 13, '초록 점 하나 + 점 격자 열둘');
  });
  test('⭐ 접기 단추 — 펼쳤을 때 aria-controls = 배너 · 접었을 때는 없음 · 이름 = 할 일', () => {
    const open = renderToStaticMarkup(
      createElement(BannerToggle, { collapsed: false, onToggle: noop }),
    );
    assert.match(
      open,
      /aria-expanded="true" aria-controls="hub-brand-banner" aria-label="브랜드 배너 접기"/,
    );
    const shut = renderToStaticMarkup(
      createElement(BannerToggle, { collapsed: true, onToggle: noop }),
    );
    assert.match(shut, /aria-expanded="false" aria-label="브랜드 배너 펼치기"/);
    assert.doesNotMatch(shut, /aria-controls/);
  });
});

describe('위 막대 · 허브 공지', () => {
  const top = (extra: Partial<Parameters<typeof TopBar>[0]> = {}) =>
    renderToStaticMarkup(createElement(TopBar, { tab: 'flow', error: null, ...extra }));
  test('⭐ 44px · h1 하나 · 세션 시간 · 단축키 힌트 = 960px 넘을 때만 · 계정 = 720px 넘을 때만 · 접기 단추는 브랜드 바로 뒤', () => {
    const html = top({
      session: createElement('span', null, 'S'),
      account: createElement('span', null, 'ACCOUNT'),
      bannerToggle: createElement('button', { id: 'BT' }),
    });
    assert.match(html, /^<header class="[^"]*\bh-11\b/);
    assert.equal(html.split('<h1').length - 1, 1);
    assert.match(html, /<span class="hidden over960:inline-flex"><span>S<\/span><\/span>/);
    assert.match(html, /<kbd class="hidden over960:inline [^"]*">Ctrl K<\/kbd>/);
    assert.match(html, /<div class="hidden over720:flex[^"]*"><span>ACCOUNT<\/span><\/div>/);
    assert.match(html, />MCP Agent Hub<\/a><button id="BT"><\/button>/);
  });
  test('세션 · 계정이 없으면 자리째 없다', () => {
    const html = top();
    assert.doesNotMatch(html, /over960:inline-flex/);
    assert.doesNotMatch(html, /over720:flex/);
  });
  test('⭐ 허브 공지 — 36px 이상 · 단추 하나(채운 색 · 글자 = on-action) · 다 확인하면 줄째 없음', () => {
    const html = renderToStaticMarkup(
      createElement(AuthWaitingBandView, { count: { waiting: 1, notices: 2 }, onOpen: noop }),
    );
    assert.match(
      html,
      /^<div class="[^"]*\bmin-h-9\b[^"]*\bbg-notice-bg\b[^"]*" role="status" data-hub-notice="">/,
    );
    assert.equal(html.split('<button').length - 1, 1);
    assert.match(html, /<button type="button" class="ml-auto [^"]*\bbg-action text-on-action\b/);
    assert.equal(
      renderToStaticMarkup(
        createElement(AuthWaitingBandView, { count: { waiting: 0, notices: 0 }, onOpen: noop }),
      ),
      '',
    );
  });
  test('계정 0개 안내 — 같은 공지 꼴 · 보충 글 다음 단추가 오른쪽 끝', () => {
    const html = renderToStaticMarkup(
      createElement(SetupBannerView, {
        notice: { kind: 'setup', url: 'https://localhost:4001/setup' },
      }),
    );
    assert.match(html, /\bbg-notice-bg\b/);
    assert.ok(html.indexOf('허브 PC 의 브라우저에서만 열립니다') < html.indexOf('<a '));
    assert.match(html, /<a [^>]*class="ml-auto [^"]*\bbg-action text-on-action\b/);
  });
  // 11-14 리포트 #2211 묶음 I 아홉째 — 대시보드 새 판(frame/newBuild.ts · frame/NewBuildBand.tsx)
  test('⭐ 대시보드 새 판 띠 — 같은 공지 꼴 · 할 일 → 보충(쓰던 글 먼저 옮기기) · [새로 고침] 은 윤곽(채운 색 아님) · 안 봤으면 줄째 없음', () => {
    const html = renderToStaticMarkup(createElement(NewBuildBandView, { shown: true, onReload: noop }));
    assert.match(html, /^<div class="[^"]*\bmin-h-9\b[^"]*\bbg-notice-bg\b[^"]*" role="status" data-new-build="">/);
    assert.ok(html.includes('대시보드 새 판이 나왔습니다 — 새로 고침하세요'), html);
    assert.ok(html.indexOf('새로 고침하세요') < html.indexOf('쓰던 글이 있으면 먼저 옮겨 두세요'), '할 일 → 보충');
    assert.equal(html.split('<button').length - 1, 1);
    assert.match(html, /<button type="button" class="ml-auto [^"]*\bborder-notice-line\b[^"]*">새로 고침<\/button>/);
    assert.doesNotMatch(html, /\bbg-action\b/, '채운 단추는 공지 단추 하나(승인 대기 띠와 같이 뜰 수 있다)');
    assert.equal(renderToStaticMarkup(createElement(NewBuildBandView, { shown: false, onReload: noop })), '');
  });
});

describe('영어', () => {
  test('⭐ 배너 · 접기 단추 · 상태 바 이름 — 한글 0', async () => {
    await setLang('en');
    try {
      const html = [
        renderToStaticMarkup(createElement(BrandBanner)),
        renderToStaticMarkup(createElement(BannerToggle, { collapsed: false, onToggle: noop })),
        renderToStaticMarkup(createElement(BannerToggle, { collapsed: true, onToggle: noop })),
        renderToStaticMarkup(
          createElement(StatusBarView, {
            link: 'online',
            left: [{ key: 'link', text: 'Hub online' }],
            right: [],
          }),
        ),
      ].join('\n');
      assert.equal(HANGUL.exec(html), null, html);
      assert.match(html, /Messages, handoffs and shared work between agents\./);
      assert.match(html, /aria-label="Collapse brand banner"/);
      assert.match(html, /aria-label="Expand brand banner"/);
      assert.match(html, /aria-label="Hub status"/);
    } finally {
      await setLang('ko');
    }
  });
  test('대시보드 새 판 띠 — 영어 · 한글 0', async () => {
    await setLang('en');
    try {
      const html = renderToStaticMarkup(createElement(NewBuildBandView, { shown: true, onReload: noop }));
      assert.equal(HANGUL.exec(html), null, html);
      assert.match(html, /A new dashboard version is out — please reload/);
      assert.match(html, />Reload<\/button>/);
    } finally {
      await setLang('ko');
    }
  });
});
