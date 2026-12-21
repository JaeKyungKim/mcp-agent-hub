// 메인 화면(Flow 탭 · 11-07 · 기획 hub-main-page-plan #2196) — 서버 응답 꼴 · 표시 규칙 · 자료 배선.
// 실패가 조용한 화면이다: 서버가 칸 이름을 바꾸면 '—' 로 채워지고, 30분 거르기가 빠지면 곧 답이 올 질문까지 "기다림"에 뜬다.
//   ① 서버 소스(src/flow/*.ts)의 인터페이스 · 히스토리 줄 꼴을 **글로 읽어** 이 화면의 꼴과 대조한다(BE 를 import 하면 DB 가 열린다)
//   ② 표시 규칙 — N분째 · 30분 경계 · 오래 기다린 순서 · 접은 인계 · 표시 셋 · 히스토리 한 줄(본문 없음) · 누르면 · 거르기 · 줄기 줄
//   ③ 자료 배선 — 다섯 주소 · 날짜 · 안전망 60초 · 머신 15초 · stop
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { stateLabel, stateTone } from '../src/components/reports/statusView';
import {
  ageText,
  agentMarks,
  clock,
  detailUrl,
  filterLines,
  KIND_LABEL,
  lineTarget,
  lineText,
  lockRows,
  nothingWaiting,
  shortAgent,
  sortAgents,
  sortThreads,
  spanText,
  threadSummary,
  TYPE_LABEL,
  waitingItems,
  waitingQuestions,
  rescope,
  scopeKey,
  type HistoryLine,
  type NowView,
  type Target,
  type ThreadView,
} from '../src/components/main/mainView';
import { mainUrls, startDayData, startMainData } from '../src/components/main/mainData';
import { MACHINES_POLL_MS, SAFETY_NET_MS } from '../src/pollPolicy';
import { claimBadge, eventDot, eventLabel, type MachineSummary } from '../src/components/machines/machinesView';
// 리포트 상태 표의 정본(순수 모듈 · DB 없음) — 화면은 같은 것을 GET /reports/status-states 로 받는다(statusView.ts)
import { stateCatalog } from '../../src/reports/status';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const CATALOG = stateCatalog();

/** `start` 뒤 첫 줄머리 `}` 까지의 블록에서 `키:` 이름들(machines-view.test 와 같은 꼴). 못 찾으면 던진다. */
function keysOf(src: string, start: string, min = 2): string[] {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `블록을 못 찾음: ${start}`);
  const rest = src.slice(at + start.length);
  const stop = rest.search(/^}/m);
  assert.ok(stop > 0, `블록 끝을 못 찾음: ${start}`);
  const keys = [...rest.slice(0, stop).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
  assert.ok(keys.length >= min, `키가 너무 적다(${keys.length}) — 파싱이 헛돈다: ${start}`);
  return keys.sort();
}
/** `export type HistoryLine =` 부터 줄머리 `  | { kind: 'migration' … };` 까지 — 주석 · 공백을 걷은 글 */
function unionText(src: string): string {
  const at = src.indexOf('export type HistoryLine =');
  assert.ok(at >= 0, 'HistoryLine 을 못 찾음');
  const end = src.indexOf("kind: 'migration'", at);
  const stop = src.indexOf(';', src.indexOf('}', end));
  return src
    .slice(at, stop)
    .replace(/\/\*\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\s+/g, '');
}

describe('① 서버 응답 꼴 = 화면의 꼴', () => {
  const now = read('../../src/flow/now.ts');
  const threads = read('../../src/flow/threads.ts');
  const history = read('../../src/flow/history.ts');
  const ui = read('../src/components/main/mainView.ts');
  for (const [name, src, min] of [
    ['NowView', now, 8],
    ['NowQuestion', now, 6],
    ['NowHandoff', now, 4],
    ['NowOffline', now, 3],
    ['NowReport', now, 6],
    ['WaitingReport', read('../../src/flow/waiting.ts'), 7],
    ['WaitingCard', read('../../src/flow/waiting.ts'), 5],
  ] as const) {
    test(`${name} 키가 같다`, () => {
      assert.deepEqual(keysOf(ui, `export interface ${name} {`), keysOf(src, `export interface ${name} {`, min));
    });
  }
  test('ThreadView 키가 같다', () => {
    assert.deepEqual(keysOf(ui, 'export interface ThreadView {'), keysOf(threads, 'export interface ThreadView {', 10));
  });
  test('HistoryView = DayInfo + HistoryResponse', () => {
    const uiKeys = [...keysOf(ui, 'export interface DayInfo {'), ...keysOf(ui, 'export interface HistoryResponse extends DayInfo {')].sort();
    assert.deepEqual(uiKeys, keysOf(history, 'export interface HistoryView {', 8));
  });
  test('히스토리 줄 꼴(HistoryLine)이 글자까지 같다 — 종류 · 칸', () => {
    assert.equal(unionText(ui), unionText(history));
    assert.ok(unionText(ui).length > 500, '파싱이 헛돈다');
  });
  test('줄기 응답 칸 — 라우트가 싣는 것과 같다', () => {
    const route = read('../../src/api/routes/flow.ts');
    const at = route.indexOf('const dt = dayThreads(ws, day);', route.indexOf("'/workspaces/:ws/threads'"));
    assert.ok(at > 0, '줄기 라우트의 몸통을 못 찾음');
    const ret = route.slice(route.indexOf('return {', at), route.indexOf('};', route.indexOf('return {', at)));
    const routeKeys = [...ret.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).sort();
    const uiKeys = [...keysOf(ui, 'export interface DayInfo {'), ...keysOf(ui, 'export interface ThreadsResponse extends DayInfo {')].sort();
    assert.deepEqual(uiKeys, routeKeys);
  });
});

// ── 자료 꼴 ──────────────────────────────────────────────────────────
const T0 = Date.UTC(2026, 10, 7, 9, 0); // 기준 시각
const iso = (minAgo: number) => new Date(T0 - minAgo * 60_000).toISOString();
const WS = 'team_a';
const A = 'team_a-core-mac';
const B = 'team_a-sims-a';
const C = 'team_a-ubuntu';

function nowView(over: Partial<NowView> = {}): NowView {
  return {
    workspace: WS,
    since: iso(7 * 24 * 60),
    questionAfterMinutes: 30,
    questions: [
      { id: 101, from: A, to: [B], at: iso(29), fromWorkspace: null, cross: false },
      { id: 102, from: B, to: [A], at: iso(30), fromWorkspace: null, cross: false },
      { id: 103, from: 'mcp_hub-x-a', to: [C], at: iso(120), fromWorkspace: 'mcp_hub', cross: true },
    ],
    handoffs: [{ id: 1131, toRole: 'ros2', from: A, at: iso(19 * 60) }],
    handoffsFolded: 2,
    offline: {
      agents: 3,
      messages: 9,
      top: [
        { agentId: `${WS}-old-mac`, pending: 5, lastSeen: iso(3 * 24 * 60) },
        { agentId: `${WS}-win`, pending: 3, lastSeen: iso(24 * 60) },
        { agentId: `${WS}-tiny`, pending: 1, lastSeen: iso(60) },
      ],
    },
    reports: [{ name: 'adr-x', title: 'ADR X', reportId: 7, setAt: iso(2 * 24 * 60), setBy: A, decider: 'user' }],
    ...over,
  };
}
const machines: MachineSummary[] = [
  { name: 'ubuntu-rig', fingerprintShort: 'a', modes: [], conflicts: [], rulesVersion: 1, members: 2, online: 1, holders: [], queueLength: 0, createdBy: A, createdAt: iso(9999) },
  {
    name: 'mac-1',
    fingerprintShort: 'b',
    modes: [],
    conflicts: [],
    rulesVersion: 1,
    members: 2,
    online: 2,
    holders: [{ claimId: 'mc', agentId: B, workspace: WS, mode: 'exclusive', note: null, grantedAt: iso(42), expiresAt: null, expiresAtLocal: null, expectedEndAt: null, expectedEndAtLocal: null, leaseMinutes: 30, expectedMinutes: null, effectiveExpiresAt: null, effectiveExpiresAtLocal: null }],
    queueLength: 2,
    createdBy: A,
    createdAt: iso(9999),
  },
];

describe('② 표시 규칙', () => {
  test('N분째 · 사이 · 시각 · 이름 줄이기', () => {
    assert.equal(ageText(iso(0.5), T0), '방금');
    assert.equal(ageText(iso(12), T0), '12분째');
    assert.equal(ageText(iso(19 * 60), T0), '19시간째');
    assert.equal(ageText(iso(3 * 24 * 60), T0), '3일째');
    assert.equal(ageText(null, T0), '—');
    assert.equal(spanText(iso(65), iso(0)), '1시간 5분');
    assert.equal(spanText(iso(120), iso(0)), '2시간');
    assert.equal(spanText(iso(0), iso(5)), '—', '거꾸로면 —');
    assert.match(clock(iso(0)), /^\d{2}:\d{2}$/);
    assert.equal(shortAgent(A, WS), 'core-mac');
    assert.equal(shortAgent('mcp_hub-x-a', WS), 'mcp_hub-x-a', '다른 워크스페이스 ID 는 그대로');
  });

  test('⭐ 왼쪽 목록 순서 — online 먼저 · 그 안에서 마지막 활동이 최근인 것부터 · online 이 아닌 것은 모두 아래 · 같은 시각이면 id', () => {
    const a = (id: string, status: string | null, minAgo: number | null) => ({ id, status, lastSeen: minAgo === null ? null : iso(minAgo), role: null });
    const input = [
      a('z-off-old', 'offline', 600),
      a('b-on-tie', 'online', 5),
      a('y-off-new', 'offline', 30),
      a('c-on-old', 'online', 50),
      a('a-on-tie', 'online', 5),
      a('d-on-new', 'online', 1),
      a('x-idle', 'idle', 2), // online 이 아닌 그 밖의 상태도 아래 무리
      a('w-null-status', null, 3),
      a('e-on-noseen', 'online', null), // 못 읽는 시각 = 그 무리의 맨 아래
      a('v-off-noseen', 'offline', null),
    ];
    assert.deepEqual(sortAgents(input).map((x) => x.id), [
      'd-on-new',
      'a-on-tie',
      'b-on-tie',
      'c-on-old',
      'e-on-noseen',
      'x-idle',
      'w-null-status',
      'y-off-new',
      'z-off-old',
      'v-off-noseen',
    ]);
    assert.deepEqual(sortAgents([...input].reverse()).map((x) => x.id), sortAgents(input).map((x) => x.id), '들어온 순서와 무관(같은 시각 = id)');
    assert.equal(input[0].id, 'z-off-old', '받은 배열은 그대로(새 배열)');
  });

  test('⭐ 질문은 30분 뒤부터(29분 = 안 보임 · 30분 = 보임) · 오래 기다린 순서', () => {
    assert.deepEqual(waitingQuestions(nowView(), T0).map((q) => q.id), [103, 102]);
    assert.deepEqual(waitingQuestions(nowView({ questionAfterMinutes: 10 }), T0).map((q) => q.id), [103, 102, 101], '기준은 서버가 준 값');
  });

  test('⭐ 기다리는 것 — 한 목록 · 오래 기다린 순서 · 접은 인계는 수만 · 머신 · 결정 대기', () => {
    const { items, folded } = waitingItems(nowView(), lockRows(machines, WS), WS, T0);
    assert.deepEqual(
      items.map((i) => i.kind),
      ['offline', 'report', 'handoff', 'question', 'lock', 'question'],
      '꺼짐(3일 전) → 결정 대기(2일) → 인계(19시간) → 질문 103(2시간) → 머신(42분) → 질문 102(30분)',
    );
    assert.equal(folded, 2);
    const by = (k: string) => items.find((i) => i.kind === k)!;
    assert.equal(by('offline').title, '꺼진 에이전트 3곳에 쌓인 메시지 9통');
    assert.equal(by('offline').detail, 'old-mac 5 · win 3', '많은 곳 둘');
    assert.equal(by('lock').detail, 'sims-a(exclusive) 쥔 42분 · 줄 2');
    assert.match(items.find((i) => i.key === 'q103')!.detail, /mcp_hub 에서 온 DM · 2시간째$/);
    assert.equal(by('report').detail, '2일째 · 정할 쪽 사용자');
    assert.deepEqual(by('handoff').target, { kind: 'entry', id: 1131 });
    assert.deepEqual(items.find((i) => i.key === 'q102')!.target, { kind: 'message', id: 102 });
  });

  test('기다리는 것 없음 — 30분 안 된 질문만 있으면 없음 · 머신을 쥐면 있음', () => {
    const quiet = nowView({ questions: [{ id: 1, from: A, to: [B], at: iso(5), fromWorkspace: null, cross: false }], handoffs: [], handoffsFolded: 0, offline: { agents: 0, messages: 0, top: [] }, reports: [] });
    assert.equal(nothingWaiting(quiet, T0, []), true);
    assert.equal(nothingWaiting(quiet, T0, lockRows(machines, WS)), false);
    assert.equal(nothingWaiting({ ...quiet, handoffsFolded: 1 }, T0, []), false, '접은 인계도 기다리는 것');
  });

  test('머신 — 쥔 쪽이나 줄이 있는 것만 · 이 워크스페이스가 쥔 것을 앞에', () => {
    const rows = lockRows([...machines, { ...machines[1], name: 'a-other', holders: [{ ...machines[1].holders[0], workspace: 'other' }] }], WS);
    assert.deepEqual(rows.map((r) => [r.machine, r.mine]), [['mac-1', true], ['a-other', false]]);
  });

  test('⭐ 왼쪽 표시 셋 — 질문 대기(답할 쪽 · 30분 뒤) · 잠금 · 안 읽음', () => {
    const m = agentMarks(
      [
        { id: A, status: 'online', lastSeen: null, role: null, unreadCount: 3 },
        { id: B, status: 'online', lastSeen: null, role: null, unreadCount: 0 },
        { id: C, status: 'offline', lastSeen: null, role: null },
      ],
      nowView(),
      machines,
      T0,
    );
    assert.deepEqual(m.get(A), { question: 1, lock: false, unread: 3 }, '102 는 A 가 답할 질문');
    assert.deepEqual(m.get(B), { question: 0, lock: true, unread: 0 }, '101 은 29분이라 아직 아니다');
    assert.deepEqual(m.get(C), { question: 1, lock: false, unread: 0 });
  });

  const L: HistoryLine[] = [
    { kind: 'message', at: iso(1), id: 9873, from: A, to: [B], type: 'question', ref: 9797, cross: false, fromWorkspace: null, threadId: 9792 },
    { kind: 'message', at: iso(2), id: 9831, from: 'mcp_hub-x-a', to: [A, B], type: 'notify', ref: null, cross: true, fromWorkspace: 'mcp_hub', threadId: 9831 },
    { kind: 'notice', at: iso(3), sender: 'hub:tools', to: [A, B, C], ids: [1, 2, 3] },
    { kind: 'report', at: iso(4), id: 2196, agentId: A, name: 'plan', title: '메인 화면 개편', version: 2 },
    { kind: 'report_status', at: iso(5), name: 'plan', actor: 'user', via: 'dashboard', before: 'awaiting_decision', after: 'confirmed', reportId: 2196 },
    { kind: 'entry', at: iso(6), id: 1145, entryKind: 'handoff', from: A, toRole: 'ros2' },
    { kind: 'entry_ack', at: iso(7), id: 1142, entryKind: 'handoff', by: B, toRole: 'ros2' },
    { kind: 'machine', at: iso(150), claimId: 'mc_1', machine: 'mac-1', agentId: B, mode: 'exclusive', status: 'released', endReason: 'released', requestedAt: iso(150), grantedAt: iso(150), endedAt: iso(30), extended: 24, carried: false },
    { kind: 'machine', at: iso(20), claimId: 'mc_2', machine: 'mac-1', agentId: A, mode: 'shared', status: 'held', endReason: null, requestedAt: iso(20), grantedAt: iso(20), endedAt: null, extended: 0, carried: true },
    { kind: 'file', at: iso(8), fileId: 'f_1', name: 'a.log', scope: 'agent', version: 3, by: C },
    { kind: 'agent', at: iso(9), agentId: C },
    { kind: 'context', at: iso(10), key: 'plan', what: 'overwritten' },
    { kind: 'context', at: iso(11), key: 'old', what: 'deleted' },
    { kind: 'hub_boot', at: iso(60), commit: '2f70a00', dirty: false, boot: 'bundle', version: '1.0.0', prevAliveAt: iso(62) },
    { kind: 'migration', at: iso(61), name: '0041_main_page' },
  ];

  test('⭐ 히스토리 한 줄 — 누가 · 무엇(본문 없음) · 잠금 한 건 = 연장 · 끝 · 쥔 시간', () => {
    const t = L.map((l) => lineText(l, WS, T0, CATALOG));
    assert.deepEqual(t, [
      'core-mac → sims-a · 질문 #9873',
      'mcp_hub-x-a → core-mac, sims-a · 알림 #9831 · mcp_hub 에서 온 DM',
      '허브 알림(도구 바뀜) → 3 에이전트',
      'core-mac 리포트 「메인 화면 개편」 2판',
      '리포트 plan 상태 결정 대기 → 확정 · 사용자(대시보드)',
      'core-mac 인계 #1145 → ros2',
      'sims-a 인계 #1142 받음(ros2)',
      'sims-a 머신 mac-1(exclusive) · 연장 24 · 풀림 · 쥔 2시간',
      'core-mac 머신 mac-1(shared) · 앞 날부터 · 쥐는 중 · 쥔 20분',
      'ubuntu 파일 「a.log」 3판(자신만)',
      'ubuntu 등록',
      '컨텍스트 「plan」 덮어씀(누가 = 기록 없음)',
      '컨텍스트 「old」 지움(누가 = 기록 없음)',
      '허브 시작 · 2f70a00 · 묶은 판 · 약 2분 꺼져 있었음(5분 단위)',
      'DB 이동 적용 · 0041_main_page',
    ]);
  });

  // 11-13 리포트 #2211 §06 · 묶음 G2 — 옛 메인 화면 표(CLAIM_END)는 yielded 를 "넘김"(Machines 탭은 "양보") · released 를 "풂"이라 불렀고
  // queue_timeout 이 없어 원문 "yielded" 가 보였다 → Machines 탭과 한 표(machinesView.ts claimBadge)
  test('⭐ 잠금 한 줄의 상태 · 끝 이름 = Machines 탭과 한 표 — 양보 · 줄 시간 초과 · 만료 · 강제 해제 · 쥐는 중 · 줄에서 기다림', () => {
    const base = L.find(
      (l): l is Extract<HistoryLine, { kind: 'machine' }> =>
        l.kind === 'machine' && l.status === 'released',
    )!;
    const end = (status: string, endReason: string | null) =>
      lineText(
        { ...base, status, endReason, endedAt: endReason ? base.endedAt : null } as HistoryLine,
        WS,
        T0,
      ).split(' · ')[2];
    assert.deepEqual(
      [
        end('released', 'released'),
        end('yielded', 'yielded'),
        end('yielded', 'queue_timeout'),
        end('expired', 'expired'),
        end('forced', 'forced'),
        end('held', null),
        end('queued', null),
        end('weird', null),
      ],
      ['풀림', '양보', '줄 시간 초과', '만료', '강제 해제', '쥐는 중', '줄에서 기다림', 'weird'],
    );
    for (const [s, r] of [
      ['yielded', 'queue_timeout'],
      ['yielded', 'yielded'],
      ['released', 'released'],
      ['held', null],
    ] as const)
      assert.equal(end(s, r), claimBadge(s, r).text, `(${s}, ${r}) — Machines 탭 이름표와 같은 글`);
    assert.doesNotMatch(
      read('../src/components/main/mainView.ts'),
      /CLAIM_END|'넘김'|'풂'/,
      '메인 화면이 잠금 이름 표를 따로 두지 않는다',
    );
  });

  // 같은 표(machinesView.ts claimBadge)를 Machines 탭(끝난 잠금 배지 · 사건 이름 · 사건 점)도 쓴다 — 그 탭의 그려 보기는 JSX 라 여기서 규칙만
  test('⭐ 잠금 상태 · 끝 사유 이름표는 한 표 — 서버가 쓰는 값 전부 · 사건 이름 · 점 색이 같은 표에서 · 모르는 값은 글자 그대로', () => {
    // 서버가 쓰는 값(BE 를 import 하면 DB 가 열린다 — 글로 읽는다): 상태 = schema 의 machine_claims.status 칸 · 끝 = endClaim(상태, 사유)
    const st = /status: text\('status'\)\.notNull\(\),\s*\/\/ (queued \| [a-z_ |]+)\n/.exec(
      read('../../src/db/schema.ts'),
    );
    assert.ok(st, 'schema.ts 에서 machine_claims.status 칸을 못 찾았다 — 시험을 고칠 것');
    const statuses = st[1].split('|').map((s) => s.trim());
    const store = read('../../src/machines/store.ts');
    const ends = [...store.matchAll(/endClaim\(tx, c, '([a-z_]+)', '([a-z_]+)', at\)/g)].map(
      (m) => [m[1], m[2]],
    );
    const rel =
      /const kind = c\.status === 'held' \? '([a-z_]+)' : '([a-z_]+)';\s*endClaim\(tx, c, kind, kind, at\);/.exec(
        store,
      );
    assert.ok(rel, 'store.ts 의 풀기 · 양보 endClaim 을 못 찾았다 — 시험을 고칠 것');
    ends.push([rel[1], rel[1]], [rel[2], rel[2]]);
    assert.ok(
      statuses.length >= 6 && ends.length >= 5,
      `서버 값을 덜 읽었다: ${statuses} / ${JSON.stringify(ends)}`,
    );
    for (const s of statuses)
      assert.notEqual(claimBadge(s, null).text, s, `상태 ${s} 에 이름이 없다`);
    for (const [s, r] of ends) {
      const b = claimBadge(s, r);
      assert.ok(b.text !== s && b.text !== r, `끝(${s}, ${r}) 에 이름이 없다`);
      assert.equal(eventLabel(r), b.text, `끝 사건 ${r} 의 이름 = 끝난 잠금 이름표`);
      assert.equal(
        eventDot(r) === 'bg-red-400',
        b.tone !== 'plain',
        `끝 사건 ${r} 의 점 색 = 이름표 무게`,
      );
    }
    assert.deepEqual(
      ends.map(([s, r]) => claimBadge(s, r).tone),
      ends.map(([, r]) =>
        r === 'expired' || r === 'forced' ? 'danger' : r === 'queue_timeout' ? 'warn' : 'plain',
      ),
      '무게 — 만료 · 강제 해제 빨강 · 줄 시간 초과 노랑(쥔 쪽이 실행을 멈추지 않았을 수 있다)',
    );
    // 모르는 값 — 숨기지 않는다(옛 Machines 탭은 "풀림"으로 덮었다) · Object 의 이름을 표 값으로 읽지 않는다
    assert.deepEqual(claimBadge('weird', null), { text: 'weird', tone: 'plain' });
    assert.deepEqual(
      claimBadge('released', 'weird'),
      { text: '풀림', tone: 'plain' },
      '모르는 사유면 상태로',
    );
    assert.deepEqual(claimBadge('toString', 'constructor'), { text: 'toString', tone: 'plain' });
    assert.equal(eventLabel('toString'), 'toString');
    assert.equal(eventLabel('new_kind'), 'new_kind');
  });

  // 11-13 리포트 #2211 §06 · 묶음 G2 · 하 4.2 — 화면 이름표가 서버 값과 갈라지면 조용히 원문(영어 · hub:…)이 보인다 → 서버 글을 읽어 대조한다
  // (BE 모듈은 DB 를 끌어와 import 못 한다 — live-policy.test.ts 선례 · 상태 표만 순수 모듈이라 import)
  test('⭐ 서버와 대조 — 리포트 상태(서버 표에서 · 손 베낌 없음) · 허브 알림 발신 · 히스토리 종류 · 메시지 종류 · 컨텍스트 바뀜', () => {
    const at = iso(5);
    // 리포트 상태 — 서버 표의 이름 그대로 · 표가 아직 없으면 상태 이름 글자 그대로(옛 손 표 STATE_LABEL 은 없다)
    assert.ok(CATALOG.states.length >= 9);
    for (const s of CATALOG.states) {
      const l: HistoryLine = {
        kind: 'report_status',
        at,
        name: 'plan',
        actor: 'user',
        via: 'dashboard',
        before: null,
        after: s.state,
        reportId: 1,
      };
      assert.equal(
        lineText(l, WS, T0, CATALOG),
        `리포트 plan 상태 진행 → ${s.label} · 사용자(대시보드)`,
      );
      assert.equal(
        lineText(l, WS, T0),
        `리포트 plan 상태 진행 → ${s.state} · 사용자(대시보드)`,
        '표가 없으면 글자 그대로',
      );
    }
    const view = read('../src/components/main/mainView.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(
      view,
      /STATE_LABEL|awaiting_decision|on_hold|superseded|retracted/,
      '메인 화면이 리포트 상태 표를 다시 적었다 — statusView.ts(서버 표)로',
    );
    // "지금 기다리는 것"의 리포트 항목 제목(서버 now.ts = 결정 대기 리포트만)은 표를 받기 전에도 떠야 해 글로 둔다 — 서버 이름과 같아야 한다
    const awaiting = CATALOG.states.find((s) => s.state === 'awaiting_decision')!.label;
    const nowView: NowView = {
      workspace: WS,
      since: iso(60),
      questionAfterMinutes: 30,
      questions: [],
      handoffs: [],
      handoffsFolded: 0,
      offline: { agents: 0, messages: 0, top: [] },
      reports: [
        { name: 'plan', title: '개편', reportId: 1, setAt: iso(3), setBy: 'x', decider: 'user' },
      ],
    };
    assert.equal(
      waitingItems(nowView, [], WS, T0).items[0].title,
      `${awaiting} 「개편」`,
      '결정 대기 항목 제목 = 서버 상태 표의 이름',
    );
    // 허브 알림 발신 — src/messaging/system.ts 의 발신 ID · 이름(본문 머리 [허브 알림 · …] 와 같은 글)
    const sys = read('../../src/messaging/system.ts');
    const ids = Object.fromEntries(
      [...sys.matchAll(/export const ([A-Z_]+_SENDER) = '(hub:[a-z_]+)';/g)].map((m) => [
        m[1],
        m[2],
      ]),
    );
    // 이름 = 한국어 원문(다국어 2단계 — 서버 표는 부를 때마다 고르는 `() => tr\`…\`` · 예전 꼴 '…' 도 읽는다)
    const senders = [
      ...sys.matchAll(/\[([A-Z_]+_SENDER)\]: (?:'([^']+)'|\(\) => tr`([^`$]+)`),/g),
    ].map((m) => [ids[m[1]], m[2] ?? m[3]] as const);
    assert.ok(
      senders.length >= 2 && senders.every(([id]) => id),
      `서버 발신 표를 못 읽었다: ${JSON.stringify(senders)}`,
    );
    for (const [id, label] of senders)
      assert.equal(
        lineText({ kind: 'notice', at, sender: id, to: [A], ids: [1] }, WS, T0),
        `허브 알림(${label}) → core-mac`,
      );
    // 히스토리 종류 — 서버 HistoryLine 의 kind 전부 = 화면 KIND_LABEL 키(양쪽)
    const hist = read('../../src/flow/history.ts');
    const block = hist.slice(
      hist.indexOf('export type HistoryLine ='),
      hist.indexOf('export interface HistoryView'),
    );
    const kinds = [...block.matchAll(/kind: '([a-z_]+)'/g)].map((m) => m[1]);
    assert.ok(kinds.length >= 12, `서버 종류를 덜 읽었다: ${kinds}`);
    assert.deepEqual(
      Object.keys(KIND_LABEL).sort(),
      [...kinds].sort(),
      '화면 종류 이름표 = 서버 히스토리 종류',
    );
    // 컨텍스트 바뀜 — 서버 what 의 값 전부에 이름
    const what = /what: ('[a-z_]+'(?: \| '[a-z_]+')+)/.exec(block);
    assert.ok(what, '서버 context 줄의 what 을 못 찾았다 — 시험을 고칠 것');
    for (const w of [...what[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]))
      assert.doesNotMatch(
        lineText({ kind: 'context', at, key: 'k', what: w as 'changed' }, WS, T0),
        new RegExp(`」 ${w}\\(`),
        `컨텍스트 ${w} 에 이름이 없다`,
      );
    // 메시지 종류 — send_message 의 type 값 전부에 이름(DetailPanel 도 같은 TYPE_LABEL)
    const types = /type: z\.enum\(\[([^\]]+)\]\)/.exec(read('../../src/tools/send-message.ts'));
    assert.ok(types, 'send_message 의 type 값을 못 찾았다 — 시험을 고칠 것');
    for (const t of [...types[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]))
      assert.ok(TYPE_LABEL[t], `메시지 종류 ${t} 에 이름이 없다`);
  });

  // 11-13 #2211 §06 G2 — 그려 보기(MainPage)는 JSX 라 규칙은 여기서 · 배선은 글로(poll-policy 게이트와 같은 결)
  test('⭐ 리포트 상태 이름 배선 — 메인 화면 히스토리가 서버 상태 표(useStatusCatalog)를 받아 이름을 거기서', () => {
    for (const s of CATALOG.states) assert.equal(stateLabel(CATALOG, s.state), s.label);
    assert.equal(stateLabel(null, 'retracted'), 'retracted', '표가 없으면 글자 그대로');
    assert.equal(stateLabel(CATALOG, 'weird'), 'weird');
    const main = read('../src/components/main/MainPage.tsx');
    assert.match(main, /const catalog = useStatusCatalog\(\);/);
    assert.match(
      main,
      /lineText\(l, workspace, nowMs, catalog\)/,
      '히스토리 한 줄에 상태 표를 넘긴다',
    );
  });

  // 11-13 #2211 §06 G2 · 하 4.6 뒤쪽 — 옛 Search 는 retracted 만 빨강 · 나머지 회색(화면이 색 규칙을 따로) · 그려 보기는 search-page.test.tsx(JSX)
  test('⭐ Search 배지 색 배선 — 서버 상태 표의 tone(Reports 탭과 같은 toneClass) · 화면이 색 규칙을 따로 짜지 않는다', () => {
    for (const s of CATALOG.states) assert.equal(stateTone(CATALOG, s.state), s.tone);
    assert.equal(stateTone(null, 'retracted'), undefined, '표가 없으면 회색(toneClass 기본)');
    const page = read('../src/components/search/SearchPage.tsx');
    assert.match(page, /const catalog = useStatusCatalog\(\);/);
    assert.match(
      page,
      /<SearchResults res=\{res\} catalog=\{catalog\} \/>/,
      'Search 결과에 상태 표를 넘긴다',
    );
    const results = read('../src/components/search/SearchResults.tsx');
    assert.match(results, /toneClass\(stateTone\(catalog, h\.status\.state\)\)/);
    assert.doesNotMatch(
      results.replace(/^\s*\/\/.*$/gm, ''),
      /'retracted'|bg-red-|bg-slate-/,
      'Search 가 상태 색을 따로 정했다 — statusView.ts 의 toneClass(서버 tone)로',
    );
  });

  test('누르면 — 메시지 · 허브 알림 = 본문 · 인계 = 본문 · 리포트 · 머신 · 파일 = 그 탭 · 지운 컨텍스트 · 기동 = 없음', () => {
    assert.deepEqual(
      L.map(lineTarget),
      [
        { kind: 'message', id: 9873 },
        { kind: 'message', id: 9831 },
        { kind: 'message', id: 1 },
        { kind: 'tab', tab: 'reports' },
        { kind: 'tab', tab: 'reports' },
        { kind: 'entry', id: 1145 },
        { kind: 'entry', id: 1142 },
        { kind: 'tab', tab: 'machines' },
        { kind: 'tab', tab: 'machines' },
        { kind: 'tab', tab: 'files' },
        { kind: 'tab', tab: 'explorer' },
        { kind: 'context', key: 'plan' },
        null,
        null,
        null,
      ],
    );
    assert.equal(detailUrl('ros 2', { kind: 'context', key: 'a/b' }), '/api/context/a%2Fb?workspace=ros%202');
    assert.equal(detailUrl(WS, { kind: 'thread', id: 9 }), `/api/threads/9?workspace=${WS}`);
  });

  test('크게 보기 거르기 — 종류 · 누가(받는 쪽 메시지도)', () => {
    assert.equal(filterLines(L, { kind: 'machine' }).length, 2);
    assert.deepEqual(filterLines(L, { agent: B }).map((l) => l.kind), ['message', 'message', 'entry_ack', 'machine']);
    assert.equal(filterLines(L, {}).length, L.length);
  });

  test('줄기 줄 — 열린 것 먼저(나머지는 서버 순서) · 사람들 셋까지 · 첫 답까지 · 앞 날에 이어짐', () => {
    const th = (id: number, open: boolean, over: Partial<ThreadView> = {}): ThreadView => ({
      id,
      messageIds: [id],
      people: [A, B],
      count: 1,
      open,
      openQuestions: open ? [id] : [],
      firstAt: iso(90),
      lastAt: iso(10),
      firstReplyAt: null,
      before: null,
      cross: false,
      types: {},
      ...over,
    });
    assert.deepEqual(sortThreads([th(1, false), th(2, true), th(3, false), th(4, true)]).map((t) => t.id), [2, 4, 1, 3]);
    assert.deepEqual(threadSummary(th(5, false, { count: 15, firstReplyAt: iso(60), people: [A, B, C, 'mcp_hub-x-a'] }), WS), {
      people: 'core-mac, sims-a, ubuntu 외 1',
      meta: '15통 · 첫 답까지 30분',
    });
    assert.equal(threadSummary(th(6, false, { before: 9825, count: 5 }), WS).meta, '5통 · #9825 에 이어짐');
    assert.equal(threadSummary(th(7, true), WS).meta, '1통 · 아직 답 없음');
    assert.equal(threadSummary(th(8, false), WS).meta, '1통');
  });
});

// ── ③ 자료 배선 ──────────────────────────────────────────────────────
class FakeEventSource {
  static made: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  closed = false;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.made.push(this);
  }
  addEventListener() {}
  close() {
    this.closed = true;
  }
}

describe('③ 자료 배선 — 주소 · 날짜 · 주기', () => {
  test('주소 — 워크스페이스 · 날짜를 싣는다(null = 오늘)', () => {
    assert.deepEqual(mainUrls('ros 2', '2026-11-06'), {
      agents: '/api/agents?workspace=ros%202',
      now: '/api/workspaces/ros%202/now',
      waiting: '/api/waiting',
      machines: '/api/machines',
      threads: '/api/workspaces/ros%202/threads?date=2026-11-06',
      history: '/api/workspaces/ros%202/history?date=2026-11-06',
    });
    assert.equal(mainUrls(WS, null).history, `/api/workspaces/${WS}/history`);
  });

  test('⭐ 곧바로 여섯 · 머신은 15초마다 · 나머지는 60초 안전망 · stop 뒤엔 없음', async () => {
    const g = globalThis as unknown as { EventSource?: unknown };
    const prev = g.EventSource;
    g.EventSource = FakeEventSource;
    mock.timers.enable({ apis: ['setInterval'] });
    const calls: string[] = [];
    const fetch = async (u: string) => {
      calls.push(u);
      return u.endsWith('/machines') ? { machines: [] } : u.endsWith('/agents?workspace=ws') ? [] : {};
    };
    const patches: string[] = [];
    try {
      const a = startMainData('ws', { data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch });
      const d = startDayData('ws', '2026-11-06', { data: (p) => patches.push(...Object.keys(p)), error: () => {}, fetch });
      await new Promise((r) => setImmediate(r));
      assert.deepEqual([...calls].sort(), [
        '/api/agents?workspace=ws',
        '/api/machines',
        '/api/waiting',
        '/api/workspaces/ws/history?date=2026-11-06',
        '/api/workspaces/ws/now',
        '/api/workspaces/ws/threads?date=2026-11-06',
      ]);
      assert.deepEqual([...patches].sort(), ['agents', 'history', 'machines', 'now', 'threads', 'waiting']);
      calls.length = 0;
      mock.timers.tick(MACHINES_POLL_MS);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, ['/api/machines'], '15초엔 머신만');
      calls.length = 0;
      mock.timers.tick(SAFETY_NET_MS - MACHINES_POLL_MS);
      await new Promise((r) => setImmediate(r));
      assert.equal(calls.filter((c) => c === '/api/machines').length, 3, '30 · 45 · 60초');
      assert.deepEqual(
        calls.filter((c) => c !== '/api/machines').sort(),
        ['/api/agents?workspace=ws', '/api/waiting', '/api/workspaces/ws/history?date=2026-11-06', '/api/workspaces/ws/now', '/api/workspaces/ws/threads?date=2026-11-06'],
        '60초엔 나머지 다섯이 한 번씩(안전망)',
      );
      a.stop();
      d.stop();
      calls.length = 0;
      mock.timers.tick(SAFETY_NET_MS);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(calls, [], 'stop 뒤엔 안 부른다');
      assert.ok(FakeEventSource.made.length >= 1 && FakeEventSource.made.every((e) => e.closed), '구독도 닫혔다');
    } finally {
      mock.timers.reset();
      g.EventSource = prev;
    }
  });
});

// 11-14 리포트 #2211 대시보드-2 — 누른 항목이 워크스페이스를 바꿔도 남아 옛 본문 + 새 워크스페이스의 오류(403 · 404)를 함께 그렸고,
// 히스토리 거르개가 날짜 · 워크스페이스를 넘어 남았다(새 날에 없는 종류 · 사람으로 걸러 "일어난 일 없음" · 칸에는 "전부"가 보였다).
describe('④ 화면 상태의 범위 — 누른 항목 · 받은 본문 · 히스토리 거르개', () => {
  test('범위 이름 — 칸마다 · 없음과 글 "null" 을 가른다 · 칸 경계가 글로 섞이지 않는다', () => {
    assert.equal(scopeKey('w1'), scopeKey('w1'));
    assert.notEqual(scopeKey('w1'), scopeKey('w2'));
    assert.notEqual(scopeKey(null), scopeKey('null'));
    assert.notEqual(scopeKey('w1', '2026-11-13'), scopeKey('w1', '2026-11-14'), '날이 다르면 다른 범위');
    assert.notEqual(scopeKey('w1', '2026-11-13'), scopeKey('w2', '2026-11-13'), '워크스페이스가 다르면 다른 범위');
    assert.equal(scopeKey('w1', undefined), scopeKey('w1', null), '히스토리를 받기 전(undefined) = 날 없음');
    assert.notEqual(scopeKey('a,b', 'c'), scopeKey('a', 'b,c'));
  });
  test('⭐ 같은 범위면 같은 객체(다시 쓰지 않는다 — 그려 보는 동안 맞춰 써도 한 번뿐) · 다르면 처음 값', () => {
    const picked: Target = { kind: 'message', id: 9860 };
    const s = { scope: scopeKey('w1'), value: picked };
    assert.equal(rescope(s, scopeKey('w1'), null), s, '같은 범위 = 그 객체 그대로');
    const moved = rescope(s, scopeKey('w2'), null);
    assert.deepEqual(moved, { scope: scopeKey('w2'), value: null }, '워크스페이스가 바뀌면 누른 항목 없음');
    assert.equal(rescope(moved, scopeKey('w2'), null), moved, '한 번 맞춘 뒤엔 그대로(그리기가 돌지 않는다)');
    assert.deepEqual(rescope(moved, scopeKey('w1'), null), { scope: scopeKey('w1'), value: null }, '맞춘 상태를 쓴 뒤라 되돌아가도 옛 항목이 안 살아난다');
    const f = { scope: scopeKey('w1', '2026-11-13'), value: { kind: 'message', agent: 'w1-a' } };
    assert.deepEqual(rescope(f, scopeKey('w1', '2026-11-12'), { kind: '', agent: '' }).value, { kind: '', agent: '' }, '앞 날로 가면 거르개 = 전부');
  });
  test('⭐ 배선 — 누른 항목은 워크스페이스에 · 받은 본문은 그 주소에 · 거르개는 워크스페이스 + 그날에(그려 보는 동안 맞춰 쓴다)', () => {
    const page = read('../src/components/main/MainPage.tsx');
    assert.match(page, /const pickScope = scopeKey\(workspace\);/);
    assert.match(page, /const pickNow = rescope\(pick, pickScope, null\);\n\s+if \(pickNow !== pick\) setPick\(pickNow\);\n\s+const selected = pickNow\.value;/);
    assert.ok(!/useState<Target>\(/.test(page), '누른 항목을 범위 없이 두면 워크스페이스를 넘어 남는다');
    assert.match(page, /const filterScope = scopeKey\(workspace, history\?\.date\);/);
    assert.match(page, /const filterNow = rescope\(filter, filterScope, NO_FILTER\);\n\s+if \(filterNow !== filter\) setFilter\(filterNow\);\n\s+const \{ kind, agent \} = filterNow\.value;/);
    assert.ok(!/useState<HistoryKind \| ''>\(/.test(page), '거르개를 범위 없이 두면 날짜 · 워크스페이스를 넘어 남는다');
    const panel = read('../src/components/main/DetailPanel.tsx');
    assert.match(panel, /const \{ loaded, failed \} = rescope\(got, url, NOTHING\)\.value;/);
    assert.equal((panel.match(/setGot\(\{ scope: at, value: /g) ?? []).length, 2, '받은 본문 · 오류 모두 그 주소에 묶는다');
    assert.ok(!/useState<Loaded \| null>/.test(panel), '본문을 주소 없이 두면 옛 본문이 남는다');
  });
});
