// 하단 상태 바(../src/frame/statusView.ts · 11-14 기획 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md) — 돌연변이 = npm run mutate -- dashboard-frame
// 지키는 것: ① 연결 판정(결정 ③) — 처음엔 "끊김"으로 번쩍이지 않는다 · REST 못 닿음 = 끊김 · 스트림 오류(REST 닿은 뒤) = 끊김 · 다시 여는 중 + REST 닿음 = 연결됨
//   ② 항목 · 순서 · 왼쪽 4개 이내 · 글은 늘 있다(색만으로 전하지 않는다) ③ 숫자 출처 — 대기 = Flow "지금 기다리는 것" 줄 수(같은 함수 · 30분 · 접은 인계 빼기) ·
//      꺼진 에이전트 = 목록의 online 아닌 것 · 허브 공지 = 승인 요청 + 열린 알림(로그인 안 했으면 항목째 없음)
//   ④ Flow 자료가 없으면(다른 탭 · 아직 못 받음) 그 항목을 뺀다 · 오른쪽 = 워크스페이스 · 기준 날짜(오늘 표시) ⑤ 영어 ⑥ App 배선
// 그려 보기(점 aria-hidden · 오른쪽 그룹 720px 숨김 · 누르는 것 0)는 frame-view.test.tsx — JSX 라 돌연변이 실행기 밖(손으로).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  hubLink,
  LEFT_MAX,
  offlineAgentCount,
  statusItems,
  waitingCount,
  type StatusInput,
} from '../src/frame/statusView';
import {
  lockRows,
  waitingItems,
  type AgentRow,
  type HistoryResponse,
  type NowView,
} from '../src/components/main/mainView';
import type { MachineSummary } from '../src/components/machines/machinesView';
import { setLang } from '../src/i18n';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const T0 = Date.UTC(2026, 10, 14, 3, 0);
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const WS = 'team_f';

/** 기다림 다섯(30분 넘은 질문 · 인계 · 꺼진 에이전트 메시지 · 머신 잠금 · 결정 대기) + 세지 않는 것 둘(10분 된 질문 · 7일 넘어 접은 인계 3) */
const NOW: NowView = {
  workspace: WS,
  since: iso(7 * 24 * 60),
  questionAfterMinutes: 30,
  questions: [
    {
      id: 41,
      from: `${WS}-pm-win`,
      to: [`${WS}-dev-win`],
      at: iso(45),
      fromWorkspace: null,
      cross: false,
    },
    {
      id: 42,
      from: `${WS}-pm-win`,
      to: [`${WS}-dev-win`],
      at: iso(10),
      fromWorkspace: null,
      cross: false,
    },
  ],
  handoffs: [{ id: 1204, toRole: 'node-daemon', from: `${WS}-pm-win`, at: iso(540) }],
  handoffsFolded: 3,
  offline: {
    agents: 2,
    messages: 3,
    top: [{ agentId: `${WS}-dev-win`, pending: 2, lastSeen: iso(300) }],
  },
  reports: [
    { name: 'plan', title: '기획', reportId: 7, setAt: iso(90), setBy: 'pm', decider: 'user' },
  ],
};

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
      agentId: `${WS}-dev-win`,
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
  queueLength: 0,
  createdBy: 'x',
  createdAt: iso(9999),
};
/** 쥔 쪽도 줄도 없는 머신 — 기다림이 아니다 */
const IDLE: MachineSummary = { ...MACHINE, name: 'mac-idle', holders: [], queueLength: 0 };

const agent = (id: string, status: string): AgentRow => ({
  id: `${WS}-${id}`,
  status,
  lastSeen: iso(5),
  role: null,
});
const AGENTS: AgentRow[] = [
  agent('pm-win', 'online'),
  agent('dev-win', 'offline'),
  agent('qa-wsl', 'offline'),
  agent('ops-mac', 'online'),
  agent('old', 'offline'),
];

const HISTORY = (today: boolean): HistoryResponse => ({
  workspace: WS,
  date: '2026-11-14',
  prevDate: '2026-11-13',
  nextDate: today ? null : '2026-11-15',
  today,
  lines: [],
  counts: {},
  truncated: false,
  skipped: [],
});

const FLOW = { agents: AGENTS, now: NOW, machines: [MACHINE, IDLE], history: HISTORY(true) };
const input = (o: Partial<StatusInput> = {}): StatusInput => ({
  link: 'online',
  flow: FLOW,
  workspace: WS,
  notices: 2,
  nowMs: T0,
  ...o,
});
const texts = (items: { text: string }[]) => items.map((i) => i.text);
const keys = (items: { key: string }[]) => items.map((i) => i.key);

describe('① 연결 판정(결정 ③)', () => {
  test('⭐ 처음 열 때(REST 를 아직 모름)는 "연결 중" — 끊김으로 번쩍이지 않는다', () => {
    assert.equal(hubLink('disconnected', 'unknown'), 'connecting');
    assert.equal(hubLink('connecting', 'unknown'), 'connecting');
  });
  test('⭐ REST 가 못 닿으면 끊김 — 스트림이 "connected" 로 남아 있어도(프록시가 쥔 죽은 스트림)', () => {
    for (const sse of ['connected', 'connecting', 'disconnected'] as const)
      assert.equal(hubLink(sse, 'down'), 'offline', sse);
  });
  test('⭐ 스트림 오류(REST 가 닿은 뒤) = 끊김', () => {
    assert.equal(hubLink('disconnected', 'ok'), 'offline');
  });
  test('⭐ 다시 여는 중 + REST 닿음 = 연결됨(워크스페이스를 바꿀 때마다 깜빡이지 않는다)', () => {
    assert.equal(hubLink('connecting', 'ok'), 'online');
    assert.equal(hubLink('connected', 'ok'), 'online');
    assert.equal(hubLink('connected', 'unknown'), 'online');
  });
});

describe('② 항목 · 순서', () => {
  test('⭐ 왼쪽 = 연결 · 대기 · 꺼진 에이전트 · 허브 공지(4개 이내) · 오른쪽 = 워크스페이스 · 날짜', () => {
    const { left, right } = statusItems(input());
    assert.deepEqual(keys(left), ['link', 'waiting', 'offline', 'notices']);
    assert.ok(left.length <= LEFT_MAX, `왼쪽 ${left.length}개`);
    assert.equal(LEFT_MAX, 4);
    assert.deepEqual(keys(right), ['workspace', 'date']);
  });
  test('⭐ 연결은 늘 글로(색만으로 전하지 않는다) — 셋이 서로 다른 글', () => {
    const word = (link: StatusInput['link']) => statusItems(input({ link })).left[0].text;
    assert.equal(word('online'), '허브 연결됨');
    assert.equal(word('offline'), '허브 끊김');
    assert.equal(word('connecting'), '허브에 연결 중…');
  });
  test('글 = 한국어 사전', () => {
    assert.deepEqual(texts(statusItems(input()).left), [
      '허브 연결됨',
      '대기 5건',
      '꺼진 에이전트 3곳',
      '허브 공지 2건',
    ]);
    assert.deepEqual(texts(statusItems(input()).right), [WS, '2026-11-14 오늘']);
  });
});

describe('③ 숫자 출처 — 이미 받는 자료에서만', () => {
  test('⭐ 대기 = Flow "지금 기다리는 것" 줄 수(같은 함수) — 30분 안 된 질문 · 7일 넘어 접은 인계 · 빈 머신은 세지 않는다', () => {
    const same = waitingItems(NOW, lockRows([MACHINE, IDLE], WS), WS, T0).items.length;
    assert.equal(same, 5);
    assert.equal(waitingCount({ now: NOW, machines: [MACHINE, IDLE] }, WS, T0), same);
    // 30분이 지나면 둘째 질문도 센다(시계를 읽는 쪽 = 화면 · 응답은 시계를 안 읽는다)
    assert.equal(waitingCount({ now: NOW, machines: [MACHINE, IDLE] }, WS, T0 + 21 * 60_000), 6);
    // 머신 잠금은 "지금 기다리는 것"에 든다
    assert.equal(waitingCount({ now: NOW, machines: [] }, WS, T0), 4);
  });
  test('⭐ 꺼진 에이전트 = 목록의 online 이 아닌 것(목록이 흐리게 그리는 것과 같은 기준)', () => {
    assert.equal(offlineAgentCount(AGENTS), 3);
    assert.equal(
      offlineAgentCount([{ status: 'online' }, { status: null }]),
      1,
      '상태 없음도 online 이 아니다',
    );
    assert.equal(offlineAgentCount([]), 0);
  });
  test('⭐ 허브 공지 = 넘긴 수 그대로(App 이 승인 요청 + 열린 알림 · 0 도 보인다) · 로그인 안 했으면(null) 항목째 없다', () => {
    assert.ok(texts(statusItems(input({ notices: 0 })).left).includes('허브 공지 0건'));
    assert.ok(!keys(statusItems(input({ notices: null })).left).includes('notices'));
  });
});

describe('④ Flow 자료가 없으면 그 항목을 뺀다', () => {
  test('⭐ 다른 탭(flow = null) — 연결 · 허브 공지만 · 오른쪽 없음', () => {
    const { left, right } = statusItems(input({ flow: null }));
    assert.deepEqual(keys(left), ['link', 'notices']);
    assert.deepEqual(right, []);
  });
  test('아직 못 받은 자료는 그 항목만 뺀다(0 으로 번쩍이지 않는다)', () => {
    const loading = statusItems(
      input({ flow: { agents: null, now: null, machines: null, history: null } }),
    );
    assert.deepEqual(keys(loading.left), ['link', 'notices']);
    assert.deepEqual(keys(loading.right), ['workspace']);
    const noNow = statusItems(input({ flow: { ...FLOW, now: null } }));
    assert.deepEqual(keys(noNow.left), ['link', 'offline', 'notices']);
  });
  test('⭐ 기준 날짜 = 실행 히스토리의 날 · 오늘이면 표시 · 앞 날이면 날짜만', () => {
    assert.deepEqual(
      texts(statusItems(input({ flow: { ...FLOW, history: HISTORY(false) } })).right),
      [WS, '2026-11-14'],
    );
  });
  test('워크스페이스를 아직 안 골랐으면 그 칸 없음', () => {
    assert.deepEqual(keys(statusItems(input({ workspace: null })).right), ['date']);
  });
});

describe('⑤ 영어', () => {
  test('⭐ 기획 예시 글 · 단수 · 복수', async () => {
    await setLang('en');
    try {
      assert.deepEqual(texts(statusItems(input()).left), [
        'Hub online',
        '5 waiting',
        '3 offline agents',
        '2 hub notices',
      ]);
      assert.deepEqual(texts(statusItems(input()).right), [WS, '2026-11-14 (today)']);
      const one = statusItems(
        input({ link: 'offline', notices: 1, flow: { ...FLOW, agents: [agent('x', 'offline')] } }),
      );
      assert.deepEqual(texts(one.left), [
        'Hub offline',
        '5 waiting',
        '1 offline agent',
        '1 hub notice',
      ]);
      assert.equal(statusItems(input({ link: 'connecting' })).left[0].text, 'Connecting to hub…');
    } finally {
      await setLang('ko');
    }
  });
});

describe('⑥ App 배선 — 효과 · 이벤트는 SSR 이 안 돌린다(소스로 본다)', () => {
  const app = read('../src/App.tsx');
  test('⭐ 상태 바는 모든 탭에 — 화면 갈래 뒤 · 폰 메뉴 막대 앞', () => {
    assert.equal(app.split('<StatusBar').length - 1, 1, '상태 바는 한 곳');
    const at = app.indexOf('<StatusBar');
    assert.ok(at > app.indexOf('<TechPage />'), '탭 갈래 안에 넣지 않는다');
    assert.ok(at < app.indexOf('<MobileBar '), '폰에선 메뉴 막대 바로 위');
  });
  test('⭐ Flow 자료는 Flow 에서만 · 허브 공지 수는 로그인했을 때만(배지와 같은 수)', () => {
    assert.match(app, /flow=\{tab === 'flow' \? main : null\}/);
    assert.match(
      app,
      /notices=\{auth\.authenticated \? authWaiting\.waiting \+ authWaiting\.notices : null\}/,
    );
    assert.match(app, /sse=\{sseStatus\}\n\s+rest=\{rest\}/);
  });
  test('⭐ REST 닿음 = 워크스페이스 목록의 알림 셋(받음 · 못 닿음 · 다시 닿음)', () => {
    assert.match(app, /onList: \(ids\) => \{\n\s+setWorkspaces\(ids\);\n\s+setRest\('ok'\);/);
    assert.match(app, /onDown: \(\) => \{\n\s+setError\(HUB_DOWN\(\)\);\n\s+setRest\('down'\);/);
    assert.match(app, /onBack: \(\) => \{\n[^}]*setRest\('ok'\);/);
  });
  test('상태 바 = 판정(hubLink) + 항목(statusItems) · Flow 에 있을 때만 30초마다(대기의 30분 판정)', () => {
    const bar = read('../src/frame/StatusBar.tsx');
    assert.match(bar, /const nowMs = useNow\(30_000, !!flow\);/);
    assert.match(bar, /const link = hubLink\(sse, rest\);/);
    assert.match(bar, /statusItems\(\{ link, flow, workspace, notices, nowMs \}\)/);
  });
});
