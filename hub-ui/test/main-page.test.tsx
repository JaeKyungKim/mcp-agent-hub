// 메인 화면(Flow 탭) 그려 보기 — SSR(효과는 안 돈다 · 자료는 손으로 넣는다).
//   · 칸 순서 = 폰에서 쌓이는 순서(기다리는 것 → 대화 줄기 → 히스토리) · 왼쪽 에이전트는 넓은 화면에만 + 폰은 맨 아래 접기
//   · 빈 자료 = "기다리는 것 없음" · "그날 메시지 없음" · "그날 일어난 일 없음" · 받기 전 = "불러오는 중…"
//   · 왼쪽 표시 셋(질문 대기 · 잠금 · 안 읽음 n) · 열림 줄기 · 크게 보기(거르기) · 누른 항목 칸 · 옛 그래프 흔적 없음
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import MainPage from '../src/components/main/MainPage';
import DetailPanel, { type Got, type Loaded } from '../src/components/main/DetailPanel';
import { EMPTY_MAIN, type MainData } from '../src/components/main/mainData';
import type { MessageFull, ThreadFull } from '../src/components/main/mainView';
import type { MachineSummary } from '../src/components/machines/machinesView';

const T0 = Date.UTC(2026, 10, 7, 9, 0);
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const WS = 'team_a';
const noop = () => {};

const FULL: MainData = {
  agents: [
    { id: `${WS}-core-mac`, status: 'online', lastSeen: iso(1), role: 'default', unreadCount: 3 },
    { id: `${WS}-sims-a`, status: 'offline', lastSeen: iso(300), role: 'reviewer', unreadCount: 0 },
  ],
  now: {
    workspace: WS,
    since: iso(7 * 24 * 60),
    questionAfterMinutes: 30,
    questions: [{ id: 9860, from: `${WS}-sims-a`, to: [`${WS}-core-mac`], at: iso(120), fromWorkspace: null, cross: false }],
    handoffs: [{ id: 1131, toRole: 'ros2', from: `${WS}-core-mac`, at: iso(19 * 60) }],
    handoffsFolded: 2,
    offline: { agents: 1, messages: 4, top: [{ agentId: `${WS}-sims-a`, pending: 4, lastSeen: iso(300) }] },
    reports: [],
  },
  waiting: null,
  machines: [
    {
      name: 'mac-1',
      fingerprintShort: 'x',
      modes: [],
      conflicts: [],
      rulesVersion: 1,
      members: 1,
      online: 1,
      holders: [{ claimId: 'mc', agentId: `${WS}-sims-a`, workspace: WS, mode: 'exclusive', note: null, grantedAt: iso(42), expiresAt: null, expiresAtLocal: null, expectedEndAt: null, expectedEndAtLocal: null, leaseMinutes: 30, expectedMinutes: null, effectiveExpiresAt: null, effectiveExpiresAtLocal: null }],
      queueLength: 1,
      createdBy: 'x',
      createdAt: iso(9999),
    } satisfies MachineSummary,
  ],
  threads: {
    workspace: WS,
    date: '2026-11-07',
    prevDate: '2026-11-06',
    nextDate: null,
    today: true,
    messages: 3,
    threads: [
      { id: 9857, messageIds: [9857], people: [`${WS}-core-mac`], count: 1, open: false, openQuestions: [], firstAt: iso(100), lastAt: iso(100), firstReplyAt: null, before: null, cross: false, types: { notify: 1 } },
      { id: 9792, messageIds: [9792, 9860], people: [`${WS}-sims-a`, `${WS}-core-mac`], count: 2, open: true, openQuestions: [9860], firstAt: iso(200), lastAt: iso(120), firstReplyAt: null, before: null, cross: false, types: { question: 2 } },
    ],
  },
  history: {
    workspace: WS,
    date: '2026-11-07',
    prevDate: '2026-11-06',
    nextDate: null,
    today: true,
    lines: [
      { kind: 'message', at: iso(120), id: 9860, from: `${WS}-sims-a`, to: [`${WS}-core-mac`], type: 'question', ref: 9797, cross: false, fromWorkspace: null, threadId: 9792 },
      { kind: 'hub_boot', at: iso(500), commit: '2f70a00', dirty: false, boot: 'bundle', version: '1.0.0', prevAliveAt: iso(502) },
    ],
    counts: { message: 1, hub_boot: 1 },
    truncated: false,
    skipped: ['_migrations'],
  },
};

// 시험 파일은 tsconfig.app.json 의 include(src) 밖이라 JSX 가 옛 변환으로 간다 — 다른 시험처럼 createElement 로
const html = (data: MainData, extra: Partial<Parameters<typeof MainPage>[0]> = {}) =>
  renderToStaticMarkup(createElement(MainPage, { workspace: WS, data, sseStatus: 'connected', onDate: noop, onOpenTab: noop, nowMs: T0, ...extra }));

describe('메인 화면 그려 보기', () => {
  test('⭐ 칸 순서 = 폰에서 쌓이는 순서(기다리는 것 → 대화 줄기 → 히스토리) · 넓은 화면의 왼쪽 에이전트', () => {
    const h = html(FULL);
    const [w, t, r] = ['aria-label="지금 기다리는 것"', 'aria-label="대화 줄기"', 'aria-label="실행 히스토리"'].map((x) => h.indexOf(x));
    assert.ok(w > 0 && w < t && t < r, `순서: ${w} ${t} ${r}`);
    assert.match(h, /<aside class="hidden md:flex w-52/, '왼쪽 에이전트는 넓은 화면에만');
    assert.match(h, /<details class="md:hidden/, '폰은 맨 아래 접기');
    assert.ok(!/react-flow|xyflow/.test(h), '옛 그래프 흔적');
  });

  test('기다리는 것 · 줄기 · 히스토리가 실린다(본문 없이) · 접은 인계 · 못 읽은 재료', () => {
    const h = html(FULL);
    for (const s of ['질문 #9860', '인계 #1131 → ros2', '꺼진 에이전트 1곳에 쌓인 메시지 4통', '머신 mac-1', '7일 넘은 안 받은 인계 2', '열림 1', '아직 답 없음', 'sims-a → core-mac · 질문 #9860', '허브 시작 · 2f70a00', '읽지 못한 재료: _migrations'])
      assert.ok(h.includes(s), `없다: ${s}`);
    assert.ok(h.indexOf('data-thread="9792"') < h.indexOf('data-thread="9857"'), '열린 줄기가 먼저');
  });

  test('⭐ 왼쪽 표시 셋 — 질문 대기 · 잠금 · 안 읽음 n', () => {
    const h = html(FULL);
    const core = h.slice(h.indexOf(`data-marks="${WS}-core-mac"`), h.indexOf('</div>', h.indexOf(`data-marks="${WS}-core-mac"`)) + 6);
    assert.match(core, /질문 대기/);
    assert.match(core, /안 읽음 3/);
    const sims = h.slice(h.indexOf(`data-marks="${WS}-sims-a"`), h.indexOf('</div>', h.indexOf(`data-marks="${WS}-sims-a"`)) + 6);
    assert.match(sims, /잠금/);
    assert.doesNotMatch(sims, /질문 대기/);
  });

  test('왼쪽 목록 — 에이전트 "SSE" 표가 없다(옛 에이전트 /sse 는 10-26 닫힘 · 리포트 #2211 하 4.9 · 그 칸은 11-16 L ⑨ 에서 걷었다)', () => {
    const h = html(FULL);
    const aside = h.slice(h.indexOf('<aside'), h.indexOf('</aside>'));
    assert.ok(aside.includes(`title="${WS}-core-mac"`), '왼쪽 목록을 그렸다');
    assert.doesNotMatch(aside, />SSE</, '에이전트 줄의 SSE 표');
    assert.match(aside, /title="SSE: connected"/, '머리의 대시보드 스트림 점은 그대로(진짜 /sse/monitor)');
  });

  test('왼쪽 목록 — online 이 위로(받은 순서와 무관 · 11-07 소유자)', () => {
    const h = html({ ...FULL, agents: [...FULL.agents!].reverse() });
    const aside = h.slice(h.indexOf('<aside'), h.indexOf('</aside>'));
    const [on, off] = [aside.indexOf(`title="${WS}-core-mac"`), aside.indexOf(`title="${WS}-sims-a"`)];
    assert.ok(on > 0 && off > 0 && on < off, `online(core-mac) ${on} · offline(sims-a) ${off}`);
  });

  test('what waits for the user in every workspace — on top, opening the report, and not repeated in the list of this workspace', () => {
    const report = (name: string, decider: string | null, reportId: number) => ({ name, title: `title ${name}`, reportId, setAt: iso(60), setBy: 'x', decider });
    const now = { ...FULL.now!, reports: [report('mine', 'user', 11), report('theirs', 'pm', 12)] };
    const waiting = {
      reports: [
        { workspace: 'team_b', name: 'far', title: 'far `plan`', reportId: 7, setAt: iso(3 * 24 * 60), setBy: 'y', reason: '**D1** or D2' },
        { workspace: WS, name: 'mine', title: 'title mine', reportId: 11, setAt: iso(60), setBy: 'x', reason: null },
      ],
    };
    const h = html({ ...FULL, now, waiting });
    const [top, below] = [h.indexOf('aria-label="내가 정할 것"'), h.indexOf('aria-label="지금 기다리는 것"')];
    assert.ok(top > 0 && top < below, 'on top');
    const list = h.slice(top, below);
    for (const s of ['href="#/reports/7"', 'team_b', 'far plan', 'D1 or D2', '3일째', 'href="#/reports/11"', '워크스페이스 2곳']) assert.ok(list.includes(s), `없다: ${s}`);
    const rest = h.slice(below, h.indexOf('aria-label="대화 줄기"'));
    assert.ok(rest.includes('title theirs') && !rest.includes('title mine'), 'the one the user decides stands above only');

    assert.ok(!html({ ...FULL, waiting: { reports: [] } }).includes('내가 정할 것'), 'nothing to decide — nothing drawn');
    const older = html({ ...FULL, now, waiting: null });
    assert.ok(older.includes('title mine') && !older.includes('내가 정할 것'), 'not received (or an older hub) — the list of this workspace keeps it');
  });

  test('빈 자료 · 받기 전', () => {
    const quiet: MainData = {
      ...FULL,
      now: { ...FULL.now!, questions: [], handoffs: [], handoffsFolded: 0, offline: { agents: 0, messages: 0, top: [] }, reports: [] },
      machines: [],
      threads: { ...FULL.threads!, messages: 0, threads: [] },
      history: { ...FULL.history!, lines: [], counts: {}, skipped: [] },
    };
    const h = html(quiet);
    for (const s of ['기다리는 것 없음', '그날 메시지 없음', '그날 일어난 일 없음']) assert.ok(h.includes(s), `없다: ${s}`);
    const loading = html(EMPTY_MAIN);
    assert.equal(loading.split('불러오는 중…').length - 1, 3, '세 칸 다 받기 전');
  });

  test('크게 보기 — 거르기(종류 · 누가) · 앞 날 단추', () => {
    const h = html(FULL, { initialWide: true });
    assert.ok(h.includes('종류 전부') && h.includes('누가 전부'));
    assert.ok(h.includes('aria-label="앞 날"'));
    assert.ok(!h.includes('aria-label="지금 기다리는 것"'), '크게 보면 히스토리만');
  });

  test('누른 항목 — 옆 칸(본문은 그 칸이 받는다 · SSR 에선 받기 전)', () => {
    const h = html(FULL, { initialSelected: { kind: 'message', id: 9860 } });
    assert.ok(h.includes('aria-label="누른 항목"'));
    assert.ok(h.includes('메시지 #9860'));
    assert.ok(h.includes('읽음 처리 없음'));
    assert.match(h, /fixed inset-0 z-40 md:static/, '폰에선 화면을 덮고 넓은 화면에선 옆 칸');
  });

  // At about 870px the middle column was narrower than the 26rem panel, which then ran over the history column
  test('opened item below xl takes the place of the threads list, so it never covers the history', () => {
    const section = (h: string, label: string): string => h.match(new RegExp(`<section class="([^"]*)" aria-label="${label}"`))?.[1] ?? '';
    const open = html(FULL, { initialSelected: { kind: 'message', id: 9860 } });
    const detail = section(open, '누른 항목');
    assert.match(detail, /(^| )md:flex-1( |$)/, 'below xl the panel fills the row');
    assert.match(detail, /(^| )xl:w-\[26rem\]( |$)/, 'from xl it keeps its width beside the threads');
    assert.doesNotMatch(detail, /(^| )md:w-\[26rem\]( |$)/, 'no fixed width below xl');
    assert.match(section(open, '대화 줄기'), /(^| )md:hidden xl:flex( |$)/, 'threads step aside below xl while an item is open');
    assert.doesNotMatch(section(html(FULL), '대화 줄기'), /md:hidden/, 'nothing open — threads stay');
    const wide = section(html(FULL, { initialWide: true, initialSelected: { kind: 'message', id: 9860 } }), '누른 항목');
    assert.match(wide, /(^| )md:w-\[26rem\]( |$)/, 'wide history keeps the side panel as it was');
  });
});

// 11-14 리포트 #2211 대시보드-2 — 받은 본문을 넣은 그려 보기(SSR 은 effect 를 안 돌려 옛 시험은 "받기 전"만 봤다)
describe('누른 항목 — 받은 본문이 실제로 그려진다', () => {
  const msg = (over: Partial<MessageFull> = {}): MessageFull => ({
    id: 9860,
    from: `${WS}-sims-a`,
    fromWorkspace: null,
    isDirect: false,
    system: false,
    type: 'question',
    refMsgId: 9797,
    createdAt: iso(120),
    targets: [{ agentId: `${WS}-core-mac`, workspace: WS, status: 'unread' }],
    content: '빌드가 **깨졌다** — 로그를 봐 줄래?',
    contentSize: 48,
    threadId: 9792,
    ...over,
  });
  const panel = (target: Parameters<typeof DetailPanel>[0]['target'], initial: Got) =>
    renderToStaticMarkup(createElement(DetailPanel, { workspace: WS, target, onOpen: noop, onClose: noop, initial }));

  test('⭐ 메시지 — 번호 · 보낸 쪽 → 받는 쪽 · 종류 · 본문(마크다운) · 답 대상 · 줄기 잇기 · "받는 중" 없음', () => {
    const h = panel({ kind: 'message', id: 9860 }, { loaded: { kind: 'message', m: msg() }, failed: null });
    for (const s of ['메시지 #9860', '#9860', 'sims-a', '→ core-mac', '>질문<', '<strong', '깨졌다', '↳ 답 대상 #9797', '대화 줄기 보기 →'])
      assert.ok(h.includes(s), `없다: ${s}`);
    assert.ok(!h.includes('불러오는 중…'), '받은 뒤엔 받는 중이 아니다');
  });
  test('줄기 — 그날 · 통 수 · 답 없는 질문 · 앞 날에서 이어진 것 · 메시지마다', () => {
    const thread: ThreadFull = {
      workspace: WS,
      date: '2026-11-07',
      thread: FULL.threads!.threads[1],
      truncated: false,
      before: [msg({ id: 9701, from: `${WS}-core-mac`, type: 'notify', refMsgId: null, content: '어제 보낸 알림', threadId: null })],
      messages: [msg({ id: 9792, refMsgId: null, content: '처음 질문' }), msg()],
    };
    const h = panel({ kind: 'thread', id: 9792 }, { loaded: { kind: 'thread', t: thread }, failed: null });
    for (const s of ['대화 줄기 #9792', '2026-11-07 · 2통', ' · 답 없는 질문 있음', '앞 날에서 이어짐', '#9701', '어제 보낸 알림', '#9792', '처음 질문', '#9860'])
      assert.ok(h.includes(s), `없다: ${s}`);
    const [a, b, c] = ['>#9701<', '>#9792<', '>#9860<'].map((x) => h.indexOf(x));
    assert.ok(a > 0 && a < b && b < c, `앞 날 → 그날 순서(메시지 번호 칸): ${a} ${b} ${c}`);
    assert.ok(!h.includes('대화 줄기 보기 →'), '줄기 안의 메시지엔 줄기 잇기가 없다');
  });
  test('인계 — 종류 · 누가 → 누구 · 요약 · 정한 것 · 남은 것 · 다음(JSON 목록) · 받은 쪽', () => {
    const entry: Loaded = {
      kind: 'entry',
      e: {
        id: 1131,
        kind: 'handoff',
        fromAgentId: `${WS}-core-mac`,
        toRole: 'ros2',
        summary: '빌드 고침 인계',
        decided: JSON.stringify(['CI 를 먼저 고친다']),
        pending: JSON.stringify(['맥 빌드 확인']),
        nextActions: JSON.stringify(['내일 아침 다시 돌리기']),
        status: 'acked',
        createdAt: iso(19 * 60),
        ackedAt: iso(60),
        ackedBy: `${WS}-sims-a`,
      },
    };
    const h = panel({ kind: 'entry', id: 1131 }, { loaded: entry, failed: null });
    for (const s of ['인계 #1131', '>인계<', 'core-mac → ros2', '빌드 고침 인계', '정한 것', 'CI 를 먼저 고친다', '남은 것', '맥 빌드 확인', '다음', '내일 아침 다시 돌리기', '받음 sims-a'])
      assert.ok(h.includes(s), `없다: ${s}`);
  });
  test('컨텍스트 — 지금 값 · 요약 · 값(글자 그대로)', () => {
    const ctx: Loaded = { kind: 'context', c: { key: 'maintainer/state', value: '{"step":3,"note":"<b>x</b>"}', updatedAt: iso(5), summary: '진행 상태' } };
    const h = panel({ kind: 'context', key: 'maintainer/state' }, { loaded: ctx, failed: null });
    for (const s of ['컨텍스트 「maintainer/state」', '지금 값 · ', '진행 상태', '{&quot;step&quot;:3,&quot;note&quot;:&quot;&lt;b&gt;x&lt;/b&gt;&quot;}'])
      assert.ok(h.includes(s), `없다: ${s}`);
    assert.ok(!h.includes('<b>x</b>'), '값은 마크업으로 살아나지 않는다');
  });
  test('⭐ 오류만 — 오류 글 하나(본문 · "받는 중"을 함께 그리지 않는다)', () => {
    const h = panel({ kind: 'message', id: 9860 }, { loaded: null, failed: '다른 워크스페이스의 것입니다.' });
    assert.ok(h.includes('다른 워크스페이스의 것입니다.'));
    assert.ok(!h.includes('불러오는 중…'));
    assert.ok(!h.includes('<article'), '본문이 없다');
  });
});
