// Machines 탭 — **서버 응답 모양과 UI 키가 같은가** + 표시 규칙 + 상세를 실제로 그려 본다.
// 이 탭의 실패는 조용하다: 서버가 키 이름을 바꾸면 화면이 예외 없이 '—' 로 채워지고, 만료된 잠금이 강조 없이 그려지면
// 사용자가 "기한이 지났는데 아직 도는" 실행을 못 알아본다. 그래서 ① 서버 소스(src/machines/store.ts)의 뷰 인터페이스를
// **텍스트로 읽어** UI 인터페이스와 대조하고(BE 를 import 하면 DB 가 열린다 — files-view.test 와 같은 이유) ② 그려서 문자열로 단언한다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { MachineCard, MachineDetailView } from '../src/components/machines/MachinesPage';
import {
  durationText,
  claimBadge,
  elapsedSince,
  eventDot,
  eventLabel,
  forceWarning,
  groupByDay,
  hhmm,
  holderProgress,
  localShort,
  modeRuleText,
  modeTone,
  refreshedText,
  remaining,
  ruleVersions,
  rulesDiff,
  splitAgent,
  statusHeadline,
  waitText,
  type MachineDetail,
} from '../src/components/machines/machinesView';

/** `start` 뒤 첫 줄머리 `}` 까지의 블록에서 `키:` 이름들. 못 찾으면 던진다(빈손 초록 금지). */
function keysOf(src: string, start: string, min = 4): string[] {
  const at = src.indexOf(start);
  assert.ok(at >= 0, `블록을 못 찾음: ${start}`);
  const rest = src.slice(at + start.length);
  const stop = rest.search(/^}/m);
  assert.ok(stop > 0, `블록 끝을 못 찾음: ${start}`);
  const keys = [...rest.slice(0, stop).matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
  assert.ok(keys.length >= min, `키가 너무 적다(${keys.length}) — 파싱이 헛돈다: ${start}`);
  return keys.sort();
}

describe('Machines 탭 — 서버 뷰와 UI 의 키가 같다', () => {
  const server = readFileSync(new URL('../../src/machines/store.ts', import.meta.url), 'utf8');
  const ui = readFileSync(
    new URL('../src/components/machines/machinesView.ts', import.meta.url),
    'utf8',
  );
  for (const [name, serverStart, min] of [
    ['HolderView', 'export interface HolderView {', 8],
    // 목록 · 상세의 쥔 잠금 = HolderView + 서버가 판정한 끝(리포트 #2211 중-3)
    ['HeldView', 'export interface HeldView extends HolderView {', 2],
    ['MachineSummary', 'export interface MachineSummary {', 8],
    ['MemberView', 'interface MemberView {', 4],
    ['QueueView', 'export interface QueueView {', 8],
    ['EndedView', 'export interface EndedView {', 8],
    ['EventView', 'export interface EventView {', 8],
    ['MachineDetail', 'export interface MachineDetail extends MachineSummary {', 5],
  ] as const) {
    test(`⭐ ${name}`, () => {
      const uiStart = serverStart.startsWith('export ') ? serverStart : `export ${serverStart}`;
      assert.deepEqual(keysOf(ui, uiStart, min), keysOf(server, serverStart, min));
    });
  }
});

test('⭐ 기다리는 이유의 종류 — 서버(rules.ts WaitReason)와 UI 가 같다', () => {
  const kinds = (src: string, start: string) => {
    const at = src.indexOf(start);
    assert.ok(at >= 0, `못 찾음: ${start}`);
    const block = src.slice(at, src.indexOf(';\n', at));
    const ks = [...block.matchAll(/kind: '(\w+)'/g)].map((m) => m[1]).sort();
    assert.ok(ks.length >= 3, `종류가 너무 적다: ${ks}`);
    return ks;
  };
  const server = readFileSync(new URL('../../src/machines/rules.ts', import.meta.url), 'utf8');
  const ui = readFileSync(
    new URL('../src/components/machines/machinesView.ts', import.meta.url),
    'utf8',
  );
  assert.deepEqual(
    kinds(ui, 'export type WaitReason ='),
    kinds(server, 'export type WaitReason ='),
  );
});

describe('표시 규칙', () => {
  const now = Date.parse('2026-10-11T05:00:00.000Z');
  test('남은 시간 — 앞이면 남음 · 지났으면 기한 지남(강조) · 없으면 —', () => {
    assert.deepEqual(remaining('2026-10-11T05:25:00.000Z', now), {
      text: '25분 남음',
      overdue: false,
    });
    assert.deepEqual(remaining('2026-10-11T07:05:00.000Z', now), {
      text: '2시간 5분 남음',
      overdue: false,
    });
    assert.deepEqual(remaining('2026-10-11T04:57:00.000Z', now), {
      text: '기한 지남 3분',
      overdue: true,
    });
    assert.deepEqual(remaining(null, now), { text: '—', overdue: false });
  });
  test('시각 — 오프셋이 붙은 값은 그 오프셋 그대로(허브 현지 시각) · 못 읽으면 원문 · 시각만', () => {
    assert.equal(localShort('2026-10-11T14:05:00.000+09:00'), '10-11 14:05');
    assert.equal(localShort(null), '—');
    assert.equal(localShort('nope'), 'nope');
    assert.equal(hhmm('2026-10-11T14:05:00.000+09:00'), '14:05');
    assert.equal(hhmm(null), '—');
  });
  test('끝난 잠금 이름표 · 사건 이름 · 사건 점', () => {
    assert.deepEqual(claimBadge('expired', 'expired'), { text: '만료', tone: 'danger' });
    assert.deepEqual(claimBadge('forced', 'forced'), { text: '강제 해제', tone: 'danger' });
    assert.deepEqual(claimBadge('yielded', 'queue_timeout'), {
      text: '줄 시간 초과',
      tone: 'warn',
    });
    assert.deepEqual(claimBadge('yielded', 'yielded'), { text: '양보', tone: 'plain' });
    assert.deepEqual(claimBadge('released', 'released'), { text: '풀림', tone: 'plain' });
    assert.equal(eventLabel('rules_changed'), '규칙 변경');
    assert.equal(eventLabel('new_kind'), 'new_kind', '모르는 사건은 이름 그대로(숨기지 않는다)');
    assert.equal(eventDot('granted'), 'bg-green-400');
    assert.equal(eventDot('forced'), 'bg-red-400');
    assert.equal(eventDot('joined'), 'bg-gray-500');
  });

  // 상태 · 끝 사유 이름표의 서버 대조 · 한 표(사건 이름 · 점 · 메인 화면)는 main-view.test.ts(JSX 없는 시험 — 돌연변이 실행기가 돌린다 · 11-13 #2211 G2)
  test('강제 해제 확인 문구 — 누구의 무엇 · 사용자 전용 · 기록에 남음', () => {
    const w = forceWarning('mac', { agentId: 'team_a-x', mode: 'dds', note: 'H-120' });
    assert.match(w, /team_a-x/);
    assert.match(w, /dds · H-120/);
    assert.match(w, /사용자 전용/);
  });
});

describe('상세 표시 규칙 (2026-10-12 · 시안 B안)', () => {
  const now = Date.parse('2026-10-11T05:00:00.000Z');
  const MODES = ['exclusive', 'dds', 'shared'];
  const M = [
    [false, false, false],
    [false, false, true],
    [false, true, true],
  ];
  test('모드 색 — exclusive 는 늘 빨강 · 나머지는 규칙표 순서 · 표에 없는 모드는 회색', () => {
    assert.equal(modeTone('exclusive', MODES).text, 'text-red-300');
    assert.equal(modeTone('dds', MODES).text, 'text-violet-300');
    assert.equal(modeTone('shared', MODES).text, 'text-cyan-300');
    assert.equal(modeTone('gpu', MODES).text, 'text-gray-300');
    assert.equal(
      modeTone('shared', ['exclusive', 'shared']).text,
      'text-violet-300',
      '색은 이름이 아니라 순서로',
    );
  });
  test('에이전트 이름 — 그 에이전트 **자기** 워크스페이스로만 자른다', () => {
    assert.deepEqual(splitAgent('team_a-proj_x-mac', 'team_a'), {
      pre: 'team_a-',
      rest: 'proj_x-mac',
    });
    assert.deepEqual(splitAgent('proj_x-x', 'team_a'), { pre: '', rest: 'proj_x-x' });
    assert.deepEqual(
      splitAgent('team_a-', 'team_a'),
      { pre: '', rest: 'team_a-' },
      '자르면 빈 이름이면 안 자른다',
    );
    assert.deepEqual(splitAgent('a-b', undefined), { pre: '', rest: 'a-b' });
  });
  test('기간 — 1분 미만 · 분 · 시간 · 모르면 —', () => {
    assert.equal(durationText('2026-10-11T04:00:00.000Z', '2026-10-11T04:00:40.000Z'), '1분 미만');
    assert.equal(durationText('2026-10-11T04:00:00.000Z', '2026-10-11T05:05:00.000Z'), '1시간 5분');
    assert.equal(durationText(null, '2026-10-11T05:05:00.000Z'), '—');
    assert.equal(
      durationText('2026-10-11T05:05:00.000Z', '2026-10-11T04:00:00.000Z'),
      '—',
      '거꾸로면 —',
    );
    assert.equal(elapsedSince('2026-10-11T04:56:00.000Z', now), '4분');
    assert.equal(refreshedText(null, now), '불러오는 중');
    assert.equal(refreshedText(now - 12_000, now), '자동 갱신 · 12초 전');
    assert.equal(refreshedText(now - 3 * 60_000, now), '자동 갱신 · 3분 전');
  });
  test('⭐ 맨 위 상태 — 다음 요청은 서버의 grantableNow 로만 말한다(시안의 "shared 는 같이 잡힌다" 는 줄이 있으면 틀린 말)', () => {
    const h = {
      mode: 'dds',
      expiresAt: '2026-10-11T05:30:00.000Z',
      effectiveExpiresAt: '2026-10-11T05:30:00.000Z',
    };
    assert.equal(
      statusHeadline({ holders: [], queue: [], grantableNow: MODES }, now).title,
      '비어 있음',
    );
    assert.match(
      statusHeadline({ holders: [], queue: [], grantableNow: MODES }, now).detail,
      /바로 잡힙니다/,
    );
    const free = statusHeadline(
      { holders: [h as never], queue: [], grantableNow: ['shared'] },
      now,
    );
    assert.equal(free.tone, 'held');
    assert.equal(free.title, '사용 중 · 잠금 1개');
    assert.match(free.detail, /dds 실행 중\. 지금 잡으면 바로 잡히는 모드: shared\./);
    const queued = statusHeadline(
      { holders: [h as never], queue: [{} as never, {} as never], grantableNow: [] },
      now,
    );
    assert.match(queued.detail, /줄이 2개라 새 요청은 어느 모드든 줄 뒤에 섭니다/);
    assert.doesNotMatch(queued.detail, /shared/);
    const late = statusHeadline(
      {
        holders: [
          {
            mode: 'exclusive',
            expiresAt: '2026-10-11T04:50:00.000Z',
            effectiveExpiresAt: '2026-10-11T04:50:00.000Z',
          } as never,
        ],
        queue: [],
        grantableNow: [],
      },
      now,
    );
    assert.equal(late.tone, 'overdue');
    assert.match(late.detail, /기한이 지났습니다/);
    // 유예 안이면 사용 중 · 순수 규칙은 machines-ends.test.ts(리포트 #2211 중-3)
  });
  test('진행 막대 — 밝힌 예상 대비(없으면 임대) · 넘으면 over · 막대는 100% 에서 멈춘다', () => {
    const at = '2026-10-11T04:48:00.000Z'; // 12분 전
    assert.deepEqual(
      holderProgress({ grantedAt: at, leaseMinutes: 30, expectedMinutes: 20 }, now),
      {
        pct: 60,
        over: false,
        elapsed: '12분',
      },
    );
    assert.equal(
      holderProgress({ grantedAt: at, leaseMinutes: 10, expectedMinutes: null }, now).pct,
      100,
    );
    assert.equal(
      holderProgress({ grantedAt: at, leaseMinutes: 10, expectedMinutes: null }, now).over,
      true,
    );
    assert.equal(
      holderProgress({ grantedAt: null, leaseMinutes: 10, expectedMinutes: 5 }, now).elapsed,
      '—',
    );
  });
  test('⭐ 기다리는 이유 — 겹침(누구와 · 어느 쌍) · exclusive · 앞 차례 뒤 · 판정하면 잡힘', () => {
    const holder = { claimId: 'mc_h', agentId: 'team_a-core', workspace: 'team_a' };
    const q = (mode: string, waitReason: unknown) => ({ mode, waitReason }) as never;
    const d = { holders: [holder as never], queue: [] };
    assert.equal(
      waitText(q('dds', { kind: 'conflict', claimId: 'mc_h', mode: 'dds' }), d),
      'dds × dds 충돌 — core',
    );
    assert.equal(
      waitText(q('exclusive', { kind: 'conflict', claimId: 'mc_h', mode: 'dds' }), d),
      'exclusive 는 무엇과도 안 겹침 — core',
    );
    assert.equal(
      waitText(q('shared', { kind: 'behind', claimId: 'mc_q', position: 1 }), d),
      '앞 차례 #1 뒤 — 선착순이라 앞지르지 못함',
    );
    assert.equal(waitText(q('shared', { kind: 'ready' }), d), '다음 판정 때 잡힘');
    assert.equal(
      waitText(q('dds', { kind: 'conflict', claimId: 'mc_gone', mode: 'dds' }), d),
      'dds × dds 충돌 — mc_gone',
      '상대를 못 찾으면 번호라도',
    );
  });
  test('규칙표 모드 설명 — 서버의 같이 돌 수 있나 표에서(설명은 저장된 데이터가 아니다)', () => {
    assert.equal(modeRuleText('exclusive', MODES, M), '무엇과도 안 겹침(자기끼리도)');
    assert.equal(modeRuleText('dds', MODES, M), '같이 못 돎: dds(자기끼리) · exclusive');
    assert.equal(modeRuleText('shared', MODES, M), 'exclusive 말고는 무엇과도 같이 돎');
    assert.equal(modeRuleText('gpu', MODES, M), '—');
  });
  test('규칙 변경의 바뀐 점 · 판 번호(최신부터 거꾸로 — 기록이 잘려도 맞다)', () => {
    assert.deepEqual(
      rulesDiff(
        { modes: ['exclusive', 'shared', 'gpu'], conflicts: [['gpu', 'gpu']] },
        { modes: ['exclusive', 'dds', 'shared'], conflicts: [['dds', 'dds']] },
      ),
      ['+ dds', '− gpu', '+ dds × dds 충돌', '− gpu × gpu 충돌'],
    );
    assert.deepEqual(rulesDiff(null, { modes: ['exclusive', 'shared'], conflicts: [] }), [
      'exclusive',
      'shared',
    ]);
    assert.deepEqual(
      rulesDiff({ modes: ['a'] }, { modes: ['a'], conflicts: [['b', 'a']] }),
      ['+ a × b 충돌'],
      '쌍은 순서 무관',
    );
    assert.deepEqual(rulesDiff(null, 'nope'), []);
    const ev = (id: number, kind: string) => ({ id, kind }) as never;
    const v = ruleVersions([ev(9, 'rules_changed'), ev(5, 'rules_changed'), ev(1, 'created')], 3);
    assert.deepEqual([v.get(9), v.get(5), v.get(1)], [3, 2, 1]);
    const cut = ruleVersions([ev(40, 'rules_changed'), ev(30, 'rules_changed')], 25);
    assert.deepEqual([cut.get(40), cut.get(30)], [25, 24], '잘린 기록');
  });
  test('끝난 잠금을 날짜로 묶는다 — 들어온 순서 그대로', () => {
    const e = (id: string, at: string) =>
      ({ claimId: id, endedAtLocal: at, endedAt: null }) as never;
    const g = groupByDay([
      e('c', '2026-10-12T07:25:00.000+09:00'),
      e('b', '2026-10-12T07:09:00.000+09:00'),
      e('a', '2026-10-11T23:50:00.000+09:00'),
    ]);
    assert.deepEqual(
      g.map((x) => [x.day, x.items.map((i: { claimId: string }) => i.claimId)]),
      [
        ['10-12', ['c', 'b']],
        ['10-11', ['a']],
      ],
    );
  });
});

describe('그려 보기', () => {
  const now = Date.parse('2026-10-11T05:00:00.000Z');
  const holder = {
    claimId: 'mc_1',
    agentId: 'team_a-proj_x-mac',
    workspace: 'team_a',
    mode: 'dds',
    note: 'H-120 판정',
    grantedAt: '2026-10-11T04:00:00.000Z',
    expiresAt: '2026-10-11T04:55:00.000Z', // 지났다
    expiresAtLocal: '2026-10-11T13:55:00.000+09:00',
    expectedEndAt: '2026-10-11T05:30:00.000Z',
    expectedEndAtLocal: '2026-10-11T14:30:00.000+09:00',
    leaseMinutes: 55,
    expectedMinutes: 90,
    // 서버가 판정한 끝 = 임대 끝(유예 없음) — 기한 지남
    effectiveExpiresAt: '2026-10-11T04:55:00.000Z',
    effectiveExpiresAtLocal: '2026-10-11T13:55:00.000+09:00',
  };
  const d: MachineDetail = {
    name: 'mac',
    fingerprintShort: '8e37eadc74f8',
    modes: ['exclusive', 'dds', 'shared'],
    conflicts: [['dds', 'dds']],
    rulesVersion: 2,
    members: 2,
    online: 1,
    holders: [holder],
    queueLength: 1,
    createdBy: 'team_a-proj_x-mac',
    createdAt: '2026-10-11T03:00:00.000Z',
    memberList: [
      {
        agentId: 'team_a-proj_x-mac',
        workspace: 'team_a',
        online: true,
        joinedAt: '2026-10-11T03:00:00.000Z',
        lastClaimAt: '2026-10-11T04:00:00.000Z',
        lastClaimAtLocal: '2026-10-11T13:00:00.000+09:00',
      },
      {
        agentId: 'proj_x-x',
        workspace: 'proj_x',
        online: false,
        joinedAt: '2026-10-11T03:01:00.000Z',
        lastClaimAt: null,
        lastClaimAtLocal: null,
      },
    ],
    queue: [
      {
        claimId: 'mc_2',
        agentId: 'proj_x-x',
        workspace: 'proj_x',
        mode: 'dds',
        note: null,
        position: 1,
        requestedAt: '2026-10-11T04:10:00.000Z',
        lastSeenAt: '2026-10-11T04:59:00.000Z',
        timesOutAt: '2026-10-11T05:09:00.000Z',
        expectedMinutes: 30,
        waitReason: { kind: 'conflict', claimId: 'mc_1', mode: 'dds' },
      },
    ],
    recentEnded: [
      {
        claimId: 'mc_0',
        agentId: 'proj_x-x',
        workspace: 'proj_x',
        mode: 'exclusive',
        note: '소크 R5',
        status: 'expired',
        endReason: 'expired',
        grantedAt: '2026-10-11T02:00:00.000Z',
        expiresAt: '2026-10-11T02:10:00.000Z',
        endedAt: '2026-10-11T02:11:00.000Z',
        endedAtLocal: '2026-10-11T11:11:00.000+09:00',
      },
    ],
    rulesHistory: [
      {
        id: 3,
        kind: 'rules_changed',
        agentId: 'team_a-proj_x-mac',
        claimId: null,
        reason: '맥 규약 ①',
        before: { modes: ['exclusive', 'shared'], conflicts: [] },
        after: { modes: ['exclusive', 'dds', 'shared'], conflicts: [['dds', 'dds']] },
        ip: null,
        ua: null,
        at: '2026-10-11T03:02:00.000Z',
        atLocal: '2026-10-11T12:02:00.000+09:00',
      },
      {
        id: 1,
        kind: 'created',
        agentId: 'team_a-proj_x-mac',
        claimId: null,
        reason: null,
        before: null,
        after: { modes: ['exclusive', 'shared'], conflicts: [] },
        ip: null,
        ua: null,
        at: '2026-10-11T03:00:00.000Z',
        atLocal: '2026-10-11T12:00:00.000+09:00',
      },
    ],
    events: [
      {
        id: 12,
        kind: 'requested',
        agentId: 'proj_x-x',
        claimId: 'mc_2',
        reason: null,
        before: null,
        after: null,
        ip: '192.0.2.110',
        ua: 'curl/8.7.1',
        at: '2026-10-11T04:10:00.000Z',
        atLocal: '2026-10-11T13:10:00.000+09:00',
      },
      {
        id: 11,
        kind: 'joined',
        agentId: 'proj_x-x',
        claimId: null,
        reason: null,
        before: null,
        after: null,
        ip: null,
        ua: null,
        at: '2026-10-11T03:01:00.000Z',
        atLocal: '2026-10-11T12:01:00.000+09:00',
      },
    ],
    compatMatrix: [
      [false, false, false],
      [false, false, true],
      [false, true, true],
    ],
    grantableNow: [],
    todayClaims: 3,
    todaySince: '2026-10-11T00:00:00.000+09:00',
  };
  const render = (initial?: { tab?: 'claims' | 'raw'; filter?: string; openReasons?: boolean }) =>
    renderToStaticMarkup(
      createElement(MachineDetailView, {
        d,
        busy: false,
        msg: null,
        onForce: () => {},
        now,
        initial,
      }),
    );
  const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;

  test('⭐ 상태 — 기한 지난 잠금 강조 · 다음 요청은 줄 뒤(선착순) · 오늘 수', () => {
    const html = render();
    assert.match(html, /기한 지난 잠금 · 1개/);
    assert.match(html, /줄이 1개라 새 요청은 어느 모드든 줄 뒤에 섭니다/);
    assert.match(html, /오늘 잠금<\/span><span[^>]*>3</, '오늘 잠금 = 서버의 todayClaims');
    assert.match(html, /허브 현지 10-11 00:00부터 잡힌 수/);
  });
  test('⭐ 쥔 쪽 — 강제 해제 · 기한 지난 줄 강조 · 예상·임대 분(서버 값) · 남은 시간', () => {
    const html = render();
    assert.match(html, /강제 해제<\/button>/);
    assert.match(html, /bg-red-900\/30/, '기한이 지난 쥔 잠금은 카드 전체를 강조');
    assert.match(html, /기한 지남 5분/);
    assert.match(html, /예상 90분 · 임대 55분/);
    assert.match(html, /H-120 판정/);
    assert.match(html, /사용자 전용 · ip·ua 와 함께 기록됩니다/);
  });
  test('⭐ 줄 — 순번 · 기다리는 이유(서버 판정) · 기다린 시간 · 줄에서 빼기', () => {
    const html = render();
    assert.match(html, /dds × dds 충돌 — proj_x-mac/);
    assert.match(html, /50분 대기/);
    assert.match(html, /줄에서 빼기/);
    assert.match(html, /대기 확인 /);
    assert.doesNotMatch(html, /줄에서 빠집니다/, '서버의 끝이 멀면 경고 없음');
  });
  // ⭐ 리포트 #2211 중-3 — 화면은 서버가 판정한 끝(effectiveExpiresAt · timesOutAt)만 본다. 옛 화면은 expiresAt · lastSeenAt 으로 다시 판정해
  //    기동 유예 안의 잠금을 빨간 "기한 지남" + [강제 해제] 옆에, 생존 신호(MCP 허브 호출)로 사는 줄을 노랑 "10분 넘게 소식이 없으면"으로 그렸다.
  const graced = (): MachineDetail => ({
    ...d,
    holders: [
      {
        ...holder,
        effectiveExpiresAt: '2026-10-11T05:07:00.000Z',
        effectiveExpiresAtLocal: '2026-10-11T14:07:00.000+09:00',
      },
    ],
    queue: [
      {
        ...d.queue[0],
        lastSeenAt: '2026-10-11T04:40:00.000Z',
        timesOutAt: '2026-10-11T05:08:00.000Z',
      },
    ],
  });
  const renderOf = (x: MachineDetail) =>
    renderToStaticMarkup(
      createElement(MachineDetailView, { d: x, busy: false, msg: null, onForce: () => {}, now }),
    );
  test('⭐ 쥔 쪽 — 임대 끝이 지났어도 서버가 유예로 쥔 것으로 보면 기한 지남이 아니다 · 까닭은 title(리포트 #2211 중-3)', () => {
    const html = renderOf(graced());
    assert.doesNotMatch(html, /기한 지남/);
    assert.doesNotMatch(html, /기한 지난 잠금/);
    assert.doesNotMatch(html, /bg-red-900\/30/, '카드 강조 없음');
    assert.match(html, /7분 남음/);
    assert.match(
      html,
      /title="임대 끝 10-11 13:55 — 허브가 다시 뜬\(깨어난\) 뒤 유예라 10-11 14:07 까지 쥔 것으로 봅니다"/,
    );
    const card = renderToStaticMarkup(
      createElement(MachineCard, { m: graced(), onOpen: () => {}, now }),
    );
    assert.doesNotMatch(card, /text-red-400/, '목록 카드도 빨강 아님');
    assert.match(card, /7분 남음/);
  });
  test('⭐ 줄 — lastSeenAt 이 오래돼도 서버의 timesOutAt 이 멀면 경고 없음 · 5분 안이면 노랑 + 그 시각(리포트 #2211 중-3)', () => {
    const quiet = renderOf(graced());
    assert.doesNotMatch(
      quiet,
      /줄에서 빠집니다/,
      '생존 신호로 사는 줄(lastSeenAt 20분 전 · 서버 끝 8분 뒤)',
    );
    assert.doesNotMatch(quiet, /10분 넘게/);
    const near = renderOf({
      ...d,
      queue: [{ ...d.queue[0], timesOutAt: '2026-10-11T05:03:00.000Z' }],
    });
    assert.match(
      near,
      new RegExp(
        `text-amber-400[^>]*>대기 확인 [^<]*(<!-- -->)? · ${hhmm('2026-10-11T05:03:00.000Z')} 까지 소식이 없으면 줄에서 빠집니다`,
      ),
    );
  });
  test('⭐ 규칙표 — 같이 돌 수 있나(서버 표 그대로) · 판 번호 · 바뀐 점 · 이유는 접혀 있다', () => {
    const html = render();
    assert.equal(count(html, />충돌</g), 6, '3×3 표의 충돌 칸');
    assert.equal(count(html, />가능</g), 3, '3×3 표의 가능 칸');
    assert.match(html, /같이 못 돎: dds\(자기끼리\) · exclusive/);
    assert.match(html, />v2</);
    assert.match(html, />v1</);
    assert.match(html, /\+ dds × dds 충돌/);
    assert.match(html, /이유 보기/);
    assert.doesNotMatch(html, /맥 규약 ①/, '이유는 펼쳐야 보인다');
    assert.match(render({ openReasons: true }), /맥 규약 ①/);
  });
  test('⭐ 잠금 단위 기록 — 끝난 잠금 · 만료 강조 · 모드 거르개', () => {
    const html = render();
    assert.match(html, /소크 R5/);
    assert.match(html, /text-red-400">만료</);
    // 잡힌 뒤 끝날 때까지(02:00 → 02:11) — 옛 단언 /10분/ 은 줄 항목 title 의 "10분 넘게" 에 맞아 초록이었다(11-13 리포트 #2211 중-3 에서 그 글이 바뀌며 드러남)
    assert.match(html, /만료<\/span><span class="text-gray-500"> · 11분</, '잡힌 뒤 끝날 때까지');
    assert.match(render({ filter: 'shared' }), /끝난 잠금 없음/);
  });
  test('⭐ 원시 기록 — 주소(ip·ua)를 지우지 않는다 · 모드 거르개는 그 모드 잠금의 사건만', () => {
    const raw = render({ tab: 'raw' });
    assert.match(raw, /192\.0\.2\.110 · curl\/8\.7\.1/);
    assert.match(raw, /잡기 요청/);
    assert.match(raw, /등록/);
    assert.match(raw, /주소\(ip·ua\)는 REST 로 한 동작/);
    const dds = render({ tab: 'raw', filter: 'dds' });
    assert.match(dds, /잡기 요청/);
    assert.doesNotMatch(dds, />등록</, '잠금이 없는 사건은 전체에서만');
  });
  test('등록 에이전트 — 온라인 수 · 마지막 사용(허브 현지) · 지문', () => {
    const html = render();
    assert.match(html, /1\/2 온라인/);
    assert.match(html, /10-11 13:00 사용/);
    assert.match(html, /사용 없음/);
    assert.match(html, /8e37eadc74f8/);
  });
  test('목록 카드 — 비어 있음 / 쥔 쪽 요약', () => {
    const empty = renderToStaticMarkup(
      createElement(MachineCard, {
        m: { ...d, holders: [], queueLength: 0 },
        onOpen: () => {},
        now,
      }),
    );
    assert.match(empty, /비어 있음/);
    const busy = renderToStaticMarkup(createElement(MachineCard, { m: d, onOpen: () => {}, now }));
    assert.match(busy, /dds · team_a-proj_x-mac/);
    assert.match(busy, /text-red-400/, '기한 지난 잠금은 빨강');
    assert.match(busy, /기한 지남 5분/);
  });
  test('App 에 Machines 탭이 있다', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    // 탭 → 화면 표의 한 줄(11-14 #2211 대시보드-5 — 옛 삼항 `tab === 'machines'`)
    assert.match(app, /\n\s+machines: \(\) => <Screen><MachinesPage \/><\/Screen>,\n/);
    assert.match(app, /<MachinesPage \/>/);
  });
});
