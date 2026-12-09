// 기능 가이드 freshness 상태 — 대시보드가 서버의 상태를 **모두** 안다(2026-11-12 · 리포트 #2211 M4 "판정 불가").
//
// 서버 정본 = src/git/freshness-states.ts 의 FRESHNESS_STATES(freshness.ts 의 유니온과 컴파일 때 대조 · 그 파일은 아무것도 안 가져온다).
// 손으로 베끼지 않는다 — 서버가 상태를 늘리거나 이름을 바꾸면 여기서 빨개져 배지 · 점 색 표를 가리킨다.
//   ① 배지(FreshnessBadge) — 모든 상태가 이름표를 가진다(모르는 값을 글자 그대로 그리지 않는다) · 판정 불가 = "⚪ 판정 불가"
//   ② 점 — 프로젝트 카드(GuideProjectList) · 트리(GuideTree) 모두 fresh 만 초록 · 판정 불가는 초록이 아니다
//      (프로젝트 카드는 표에 없는 상태를 `?? 0` = 초록으로 친다 — 서버의 판정 불가가 화면에서 다시 초록이 될 뻔했다)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { FRESHNESS_STATES, FRESHNESS_UNKNOWN } from '../../src/git/freshness-states';
import FreshnessBadge from '../src/components/guides/FreshnessBadge';
import GuideProjectList from '../src/components/guides/GuideProjectList';
import GuideTree, { type GuideMeta } from '../src/components/guides/GuideTree';

const GREEN = 'bg-green-400';
const meta = (featureKey: string, freshness: string): GuideMeta => ({
  featureKey,
  project: 'p',
  summary: 's',
  verified: false,
  keyFilesCount: 1,
  anchorCommit: 'abc1234',
  authorAgentId: null,
  updatedAt: null,
  freshness,
  commitsSinceAnchor: 0,
});
const badge = (state: string) => renderToStaticMarkup(createElement(FreshnessBadge, { state }));
/** 그려진 점(둥근 칸)의 색 class 들 */
const dots = (html: string) => [...html.matchAll(/rounded-full flex-shrink-0 ([\w-]+)/g)].map((m) => m[1]);

describe('① 배지', () => {
  test('⭐ 서버의 모든 상태가 이름표를 가진다 — 상태 이름이 글자 그대로 나오지 않는다', () => {
    assert.ok(FRESHNESS_STATES.length >= 7, `서버 상태를 ${FRESHNESS_STATES.length}개만 읽었다`);
    for (const s of FRESHNESS_STATES) {
      assert.ok(!badge(s).includes(`>${s}<`), `${s}: 이름표가 없다 — FreshnessBadge 의 MAP 에 한 줄`);
    }
  });

  test('⭐ 판정 불가 = "⚪ 판정 불가" — 초록 표시가 없다', () => {
    const html = badge(FRESHNESS_UNKNOWN);
    assert.match(html, /⚪ 판정 불가/);
    assert.doesNotMatch(html, /🟢|green/);
  });
});

describe('② 점 — fresh 만 초록', () => {
  test('⭐ 프로젝트 카드(GuideProjectList)', () => {
    for (const s of FRESHNESS_STATES) {
      const html = renderToStaticMarkup(
        createElement(GuideProjectList, {
          projects: [{ id: 'p', name: 'p', role: null, laptop: null }],
          guides: [meta('g', s)],
          onSelect: () => {},
        }),
      );
      const d = dots(html);
      assert.equal(d.length, 1, `${s}: 카드 하나 · 점 하나 — ${d.join(',')}`);
      assert.equal(d[0] === GREEN, s === 'fresh', `${s}: 점 ${d[0]} — 초록은 fresh 만`);
    }
  });

  test('⭐ 트리(GuideTree)', () => {
    for (const s of FRESHNESS_STATES) {
      const html = renderToStaticMarkup(createElement(GuideTree, { guides: [meta('g', s)], selected: null, onSelect: () => {} }));
      const d = dots(html);
      assert.equal(d.length, 1, `${s}: 줄 하나 · 점 하나 — ${d.join(',')}`);
      assert.equal(d[0] === GREEN, s === 'fresh', `${s}: 점 ${d[0]} — 초록은 fresh 만`);
    }
  });
});
