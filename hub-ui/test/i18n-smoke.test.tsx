// 영어 화면 그려 보기(다국어 기획 #2374 1단계) — 영어를 고르면 주요 화면에 한글이 남지 않는다.
// 남아도 되는 한글 = 언어 토글의 "한국어"(lang="ko" — 자기 언어를 찾게) 뿐. 사용자 내용 · 서버가 준 글은 여기 자료에 넣지 않았다
// (그 목록은 PLAN · 리포트 — 2단계). 한국어 화면의 바이트는 기존 그려 보기 시험이 지킨다.
// 이 파일은 JSX 를 그려서 돌연변이 실행기 밖 — 규칙 · 배선은 i18n-lang.test.ts(돌연변이 i18n-p1-lang).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { setLang, t } from '../src/i18n';
import { TopBar } from '../src/nav/TopBar';
import { NavRail } from '../src/nav/NavRail';
import { MobileBar } from '../src/nav/MobileBar';
import { AuthGate } from '../src/auth/AuthGate';
import MainPage from '../src/components/main/MainPage';
import {
  lineText,
  waitingItems,
  lockRows,
  type HistoryLine,
} from '../src/components/main/mainView';
import { EMPTY_MAIN, type MainData } from '../src/components/main/mainData';
import type { MachineSummary } from '../src/components/machines/machinesView';

const HANGUL = /[가-힣]/;
const T0 = Date.UTC(2026, 10, 7, 9, 0);
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const WS = 'team_a';
const noop = () => {};

/** 영어 화면 — 토글의 "한국어"(단추 글 lang="ko" · 읽기 이름 "Display language — 한국어")만 빼고 한글 0 */
function noKorean(html: string, what: string) {
  const rest = html
    .replace(/<span lang="ko"[^>]*>[^<]*<\/span>/g, '')
    .replace(/="Display language — 한국어"/g, '=""');
  const m = HANGUL.exec(rest);
  assert.equal(
    m,
    null,
    `${what}: 영어 화면에 한글 — …${m ? rest.slice(Math.max(0, m.index - 60), m.index + 40) : ''}…`,
  );
}

const MACHINE: MachineSummary = {
  name: 'mac-1',
  fingerprintShort: 'x',
  modes: [],
  conflicts: [],
  rulesVersion: 1,
  members: 1,
  online: 1,
  holders: [
    {
      claimId: 'mc',
      agentId: `${WS}-sims-a`,
      workspace: WS,
      mode: 'exclusive',
      note: null,
      grantedAt: iso(42),
      expiresAt: null,
      expiresAtLocal: null,
      expectedEndAt: null,
      expectedEndAtLocal: null,
      leaseMinutes: 30,
      expectedMinutes: null,
      effectiveExpiresAt: null,
      effectiveExpiresAtLocal: null,
    },
  ],
  queueLength: 1,
  createdBy: 'x',
  createdAt: iso(9999),
};

const LINES: HistoryLine[] = [
  {
    kind: 'message',
    at: iso(120),
    id: 9860,
    from: `${WS}-sims-a`,
    to: [`${WS}-core-mac`],
    type: 'question',
    ref: 9797,
    cross: false,
    fromWorkspace: null,
    threadId: 9792,
  },
  {
    kind: 'message',
    at: iso(119),
    id: 9861,
    from: 'other-ws-a',
    to: [`${WS}-core-mac`],
    type: 'notify',
    ref: null,
    cross: true,
    fromWorkspace: 'other-ws',
    threadId: null,
  },
  {
    kind: 'notice',
    at: iso(118),
    sender: 'hub:tools',
    to: [`${WS}-core-mac`, `${WS}-sims-a`],
    ids: [9870],
  },
  {
    kind: 'report',
    at: iso(117),
    id: 2374,
    agentId: `${WS}-core-mac`,
    name: 'plan',
    title: 'plan',
    version: 2,
  },
  {
    kind: 'report_status',
    at: iso(116),
    name: 'plan',
    actor: 'user',
    via: 'dashboard',
    before: null,
    after: 'confirmed',
    reportId: 2374,
  },
  {
    kind: 'entry',
    at: iso(115),
    id: 1131,
    entryKind: 'handoff',
    from: `${WS}-core-mac`,
    toRole: 'ros2',
  },
  {
    kind: 'entry_ack',
    at: iso(114),
    id: 1131,
    entryKind: 'report',
    by: `${WS}-sims-a`,
    toRole: 'ros2',
  },
  {
    kind: 'machine',
    at: iso(113),
    claimId: 'c1',
    machine: 'mac-1',
    agentId: `${WS}-sims-a`,
    mode: 'exclusive',
    status: 'released',
    endReason: 'yielded',
    requestedAt: iso(200),
    grantedAt: iso(190),
    endedAt: iso(113),
    extended: 2,
    carried: true,
  },
  {
    kind: 'file',
    at: iso(112),
    fileId: 'f1',
    name: 'build.zip',
    scope: 'agent',
    version: 3,
    by: `${WS}-core-mac`,
  },
  { kind: 'agent', at: iso(111), agentId: `${WS}-new` },
  { kind: 'context', at: iso(110), key: 'k1', what: 'overwritten' },
  {
    kind: 'hub_boot',
    at: iso(109),
    commit: null,
    dirty: true,
    boot: 'bundle',
    version: '1.0.0',
    prevAliveAt: iso(300),
  },
  { kind: 'migration', at: iso(108), name: '0043_indexes' },
];

const FULL: MainData = {
  agents: [
    {
      id: `${WS}-core-mac`,
      status: 'online',
      lastSeen: iso(1),
      role: 'default',
      unreadCount: 3,
    },
    {
      id: `${WS}-sims-a`,
      status: 'offline',
      lastSeen: iso(300),
      role: 'reviewer',
      unreadCount: 0,
    },
  ],
  now: {
    workspace: WS,
    since: iso(7 * 24 * 60),
    questionAfterMinutes: 30,
    questions: [
      {
        id: 9860,
        from: `${WS}-sims-a`,
        to: [`${WS}-core-mac`],
        at: iso(120),
        fromWorkspace: 'other-ws',
        cross: true,
      },
    ],
    handoffs: [{ id: 1131, toRole: 'ros2', from: `${WS}-core-mac`, at: iso(19 * 60) }],
    handoffsFolded: 2,
    offline: {
      agents: 1,
      messages: 4,
      top: [{ agentId: `${WS}-sims-a`, pending: 4, lastSeen: iso(300) }],
    },
    reports: [
      {
        name: 'plan',
        title: 'plan',
        reportId: 2374,
        setAt: iso(90),
        setBy: `${WS}-core-mac`,
        decider: 'user',
      },
    ],
  },
  waiting: { reports: [{ workspace: 'w2', name: 'plan', title: 'Plan', reportId: 3, setAt: iso(60), setBy: 'x', reason: null }] },
  machines: [MACHINE],
  threads: {
    workspace: WS,
    date: '2026-11-07',
    prevDate: '2026-11-06',
    nextDate: null,
    today: true,
    messages: 3,
    threads: [
      {
        id: 9857,
        messageIds: [9857],
        people: [`${WS}-core-mac`],
        count: 1,
        open: false,
        openQuestions: [],
        firstAt: iso(100),
        lastAt: iso(100),
        firstReplyAt: null,
        before: 9800,
        cross: false,
        types: { notify: 1 },
      },
      {
        id: 9792,
        messageIds: [9792, 9860],
        people: [`${WS}-sims-a`, `${WS}-core-mac`, 'a', 'b'],
        count: 2,
        open: true,
        openQuestions: [9860],
        firstAt: iso(200),
        lastAt: iso(120),
        firstReplyAt: iso(150),
        before: null,
        cross: true,
        types: { question: 2 },
      },
    ],
  },
  history: {
    workspace: WS,
    date: '2026-11-07',
    prevDate: '2026-11-06',
    nextDate: null,
    today: true,
    lines: LINES,
    counts: Object.fromEntries(LINES.map((l) => [l.kind, 1])),
    truncated: true,
    skipped: ['_migrations'],
  },
};

describe('⭐ 영어 화면 — 한글 0(토글의 "한국어" 만)', () => {
  before(async () => {
    await setLang('en');
  });
  after(async () => {
    await setLang('ko');
  });

  test('사전이 영어다', () => {
    assert.equal(t().nav.label.devices, 'Devices');
  });

  test('위 막대 · 레일 · 폰 막대 — 탭 이름 · 토글(한국어 로 돌아가는 단추)', () => {
    for (const tab of ['flow', 'devices', 'machines'] as const) {
      const bar = renderToStaticMarkup(createElement(TopBar, { tab, error: t().app.hubDown }));
      noKorean(bar, `TopBar ${tab}`);
      assert.match(
        bar,
        /<span lang="ko" class="hidden md:inline">한국어<\/span>/,
        '토글 = 한국어로 바꾸는 단추',
      );
      assert.match(bar, /aria-label="Display language — 한국어"/);
    }
    noKorean(
      renderToStaticMarkup(createElement(NavRail, { tab: 'devices', waiting: 2 })),
      'NavRail',
    );
    noKorean(
      renderToStaticMarkup(createElement(MobileBar, { tab: 'search', waiting: 1 })),
      'MobileBar',
    );
  });

  test('메인 화면(Flow) — 기다리는 것 · 줄기 · 히스토리 · 왼쪽 · 크게 보기 · 받기 전', () => {
    const page = (data: MainData, extra = {}) =>
      renderToStaticMarkup(
        createElement(MainPage, {
          workspace: WS,
          data,
          sseStatus: 'connected',
          onDate: noop,
          onOpenTab: noop,
          nowMs: T0,
          ...extra,
        }),
      );
    noKorean(page(FULL), 'MainPage');
    noKorean(page(FULL, { initialWide: true }), 'MainPage 크게 보기');
    noKorean(page(EMPTY_MAIN), 'MainPage 받기 전');
  });

  test('히스토리 줄 · 기다리는 것(순수 함수) — 모든 종류', () => {
    for (const l of LINES) noKorean(lineText(l, WS, T0), `lineText ${l.kind}`);
    for (const w of waitingItems(FULL.now, lockRows(FULL.machines, WS), WS, T0).items)
      noKorean(`${w.title} ${w.detail}`, `waitingItems ${w.kind}`);
  });

  test('로그인 확인 중 화면 — 토글이 로그인 전에도 있다', () => {
    const html = renderToStaticMarkup(
      createElement(AuthGate, null, createElement('p', null, 'app')),
    );
    noKorean(html, 'AuthGate');
    assert.match(html, />한국어<\/span>/);
  });
});

test('한국어(기본) 위 막대 — 토글은 English', () => {
  const bar = renderToStaticMarkup(createElement(TopBar, { tab: 'flow', error: null }));
  assert.match(bar, /<span lang="en" class="hidden md:inline">English<\/span>/);
  assert.match(bar, /aria-label="화면 언어 — English"/);
});
