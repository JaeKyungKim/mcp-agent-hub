// 리포트 상태(2026-10-15) — 초안·결정 대기·보류·확정·종료·이관·대체·폐기·철회.
//
// 지키는 계약:
//  ① 규칙(status.ts 순수 함수): 누가 무엇을 정하나 · 필수 칸 · 받지 않는 칸은 조용히 버리지 않고 거절 · 읽을 때 세는 표시
//  ② 판 고정: 상태는 정할 때의 최신 판에 묶이고 새 판이 오면 풀린다 — 풀림은 응답(status_lapsed)·기록(via=register)에 남는다
//  ③ 숨김: 종료·이관·대체·폐기·철회는 기본 목록에서 빠지지만 주소로는 열리고, 열면 머리에 status(notice)가 실린다
//  ④ 사용자 몫: 확정·종료는 대시보드(REST)만 · 에이전트는 사용자 상태를 못 바꾼다 — 철회만 예외
//  ⑤ 기록 append-only(DB 트리거) · 신원(세션 신원과 같아야) · 검색 결과에도 상태 · 0030 이 옛 종료를 옮긴다
import './setup-testdb';
import { MIGRATIONS, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  registerRegisterReport,
  registerListReports,
  registerGetReport,
  registerListReportVersions,
  registerSetReportStatus,
} from '../src/tools/report';
import { sqlite } from '../src/db';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { searchHub } from '../src/search/store';
import {
  REPORT_STATES,
  STALL_DAYS,
  STATE_SPECS,
  judgeStatusChange,
  statusFlags,
  type ReportState,
} from '../src/reports/status';
import { decorateRows } from '../src/reports/status-sql';
import { makeToolHarness, type ToolResult } from './helpers';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerListReports,
  registerGetReport,
  registerListReportVersions,
  registerSetReportStatus,
]);
/** 세션 id 를 실어 부른다 — SDK 가 실제로 주는 `extra.sessionId` 자리(files.test.ts 와 같은 모양). */
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (
      await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {
        sessionId: sid,
      })
    ).content[0].text,
  );

const WS = 'rst';
const A = 'rst-p-a';
const B = 'rst-p-b';
let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: 'rst-other', project: 'p', laptop: 'a' });
  app = await buildApiApp();
  await app.ready();
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const reg = (name: string, title = name, extra: Record<string, unknown> = {}) =>
  call('register_report', {
    workspace: WS,
    from_agent_id: A,
    name,
    title,
    blocks: [{ type: 'hero', title }],
    ...extra,
  });
const setSt = (name: string, state: string, extra: Record<string, unknown> = {}) =>
  call('set_report_status', { workspace: WS, name, state, from_agent_id: A, ...extra });
const listAll = async (args: Record<string, unknown> = {}) =>
  (await call('list_reports', { workspace: WS, ...args })).reports as {
    id: number;
    name: string;
    status: string | null;
    statusLabel: string | null;
    hidden: boolean;
    stalled: boolean;
    reviewOverdue: boolean;
    lapsedStatus: string | null;
    lapsedAtReportId: number | null;
    lapsedNotice: string | null;
    closed: number;
  }[];
const row = async (name: string, args: Record<string, unknown> = {}) =>
  (await listAll(args)).find((r) => r.name === name);
const events = (name: string) =>
  sqlite
    .prepare(
      'SELECT actor, via, before_state AS b, after_state AS a, report_id AS rid FROM report_status_events WHERE workspace_id = ? AND name = ? ORDER BY id',
    )
    .all(WS, name) as {
    actor: string;
    via: string;
    b: string | null;
    a: string | null;
    rid: number;
  }[];

describe('① 규칙 — status.ts', () => {
  test('모르는 상태는 거절 · active 는 지우기', () => {
    assert.equal(judgeStatusChange({ state: 'deprecated' }, 'user', null).ok, false);
    const j = judgeStatusChange({ state: 'active' }, 'agent', 'draft');
    assert.ok(j.ok && j.value.state === null);
  });

  test('에이전트는 확정·종료를 못 정한다 · 사용자는 모든 상태를 정한다', () => {
    for (const s of ['confirmed', 'closed']) {
      const j = judgeStatusChange({ state: s }, 'agent', null);
      assert.ok(!j.ok && j.code === 'status_user_only', s);
    }
    for (const s of REPORT_STATES) {
      const sp = STATE_SPECS[s];
      const input: Record<string, string> = { state: s };
      for (const f of sp.requires) input[f] = f === 'review_at' ? '2026-12-01' : 'x';
      assert.ok(judgeStatusChange(input as never, 'user', null).ok, `사용자 ${s}`);
    }
  });

  test('사용자가 정한 확정·종료는 에이전트가 못 바꾸고 못 지운다 — 철회만 예외', () => {
    for (const cur of ['confirmed', 'closed'] as ReportState[]) {
      const toDraft = judgeStatusChange({ state: 'draft' }, 'agent', cur);
      assert.ok(!toDraft.ok && toDraft.code === 'status_set_by_user');
      const clear = judgeStatusChange({ state: 'active' }, 'agent', cur);
      assert.ok(!clear.ok && clear.code === 'status_set_by_user');
      assert.ok(judgeStatusChange({ state: 'retracted', reason: '틀렸다' }, 'agent', cur).ok);
    }
  });

  test('필수 칸이 없으면 missing_<칸> · 상태마다', () => {
    for (const s of REPORT_STATES) {
      for (const f of STATE_SPECS[s].requires) {
        const j = judgeStatusChange({ state: s, [f]: '   ' }, 'user', null);
        assert.ok(!j.ok && j.code === `missing_${f}`, `${s}.${f}`);
      }
    }
  });

  test('받지 않는 칸은 조용히 버리지 않고 거절 · 지울 때 칸을 주면 거절', () => {
    const j = judgeStatusChange({ state: 'draft', decider: 'user' }, 'agent', null);
    assert.ok(!j.ok && j.code === 'field_not_for_state');
    const c = judgeStatusChange({ state: 'active', reason: '왜' }, 'agent', 'draft');
    assert.ok(!c.ok && c.code === 'field_not_for_state');
  });

  test('review_at 은 실제 날짜만 · 길이 상한', () => {
    const bad = judgeStatusChange(
      { state: 'on_hold', reason: 'r', review_at: '2026-02-30' },
      'agent',
      null,
    );
    assert.ok(!bad.ok && bad.code === 'invalid_review_at');
    const ok = judgeStatusChange(
      { state: 'on_hold', reason: 'r', review_at: '2026-02-28' },
      'agent',
      null,
    );
    assert.ok(ok.ok);
    const long = judgeStatusChange({ state: 'discarded', reason: 'x'.repeat(1001) }, 'agent', null);
    assert.ok(!long.ok && long.code === 'field_too_long');
  });

  test('멈춤? = 초안·결정 대기·보류이고 마지막 판·정한 때 중 늦은 쪽에서 STALL_DAYS 를 넘김 · 다시 볼 날 지남', () => {
    const t0 = Date.parse('2026-10-01T00:00:00.000Z');
    const day = 86_400_000;
    const at = new Date(t0).toISOString();
    const f = (state: ReportState, now: number, setAt = at, review: string | null = null) =>
      statusFlags({ state, review_at: review, set_at: setAt }, at, now, '2026-10-20');
    assert.equal(f('draft', t0 + STALL_DAYS * day).stalled, false, '정확히 STALL_DAYS 는 아직');
    assert.equal(f('draft', t0 + STALL_DAYS * day + 1).stalled, true);
    assert.equal(f('confirmed', t0 + 100 * day).stalled, false, '확정은 멈춤이 아니다');
    // 상태를 늦게 정했으면 그때부터 센다
    const late = new Date(t0 + 10 * day).toISOString();
    assert.equal(f('on_hold', t0 + STALL_DAYS * day + 1, late).stalled, false);
    assert.equal(f('on_hold', t0, at, '2026-10-19').reviewOverdue, true);
    assert.equal(
      f('on_hold', t0, at, '2026-10-20').reviewOverdue,
      false,
      '오늘은 아직 지나지 않았다',
    );
    assert.equal(f('draft', t0, at, '2026-10-19').reviewOverdue, false);
  });
});

describe('② 판 고정과 풀림', () => {
  test('에이전트가 정하면 목록에 실리고 기록이 남는다 · 같은 것을 다시 정하면 아무것도 안 쓴다', async () => {
    const v1 = await reg('pin-a');
    const r = await setSt('pin-a', 'on_hold', {
      reason: '사용자 결정 뒤',
      review_at: '2026-11-01',
    });
    assert.equal(r.ok, true);
    assert.equal(r.changed, true);
    assert.equal(r.status.state, 'on_hold');
    assert.equal(r.status.atReportId, v1.id);
    const lr = await row('pin-a');
    assert.equal(lr?.status, 'on_hold');
    assert.equal(lr?.statusLabel, '보류');
    const again = await setSt('pin-a', 'on_hold', {
      reason: '사용자 결정 뒤',
      review_at: '2026-11-01',
    });
    assert.equal(again.changed, false);
    assert.deepEqual(events('pin-a'), [
      { actor: A, via: 'mcp', b: null, a: 'on_hold', rid: v1.id },
    ]);
  });

  test('새 판이 오면 풀린다 — 응답 status_lapsed · 목록 lapsedStatus · 기록 via=register', async () => {
    const v1 = await reg('pin-b');
    await setSt('pin-b', 'discarded', { reason: '다른 길로' });
    assert.equal(await row('pin-b'), undefined, '폐기는 기본 목록에서 빠진다');
    const v2 = await reg('pin-b', 'pin-b v2');
    assert.equal(v2.status_lapsed?.state, 'discarded');
    assert.equal(v2.status_lapsed?.atReportId, v1.id);
    const lr = await row('pin-b');
    assert.ok(lr, '새 판은 다시 목록에 나온다');
    assert.equal(lr?.status, null);
    assert.equal(lr?.lapsedStatus, 'discarded');
    assert.equal(lr?.lapsedAtReportId, v1.id);
    assert.match(lr?.lapsedNotice ?? '', /풀렸습니다/);
    const ev = events('pin-b');
    assert.deepEqual(ev.at(-1), { actor: A, via: 'register', b: 'discarded', a: null, rid: v2.id });
  });

  test('register_report 의 status — 이 판에 묶고, 다음 판에 안 밝히면 풀린다', async () => {
    const v1 = await reg('pin-c', 'c', { status: 'draft' });
    assert.equal(v1.status?.state, 'draft');
    assert.equal((await row('pin-c'))?.status, 'draft');
    const v2 = await reg('pin-c', 'c2', {
      status: 'awaiting_decision',
      decider: 'user',
      status_reason: 'A안/B안',
    });
    assert.equal(v2.status?.state, 'awaiting_decision');
    assert.equal(v2.status_lapsed?.state, 'draft');
    const v3 = await reg('pin-c', 'c3');
    assert.equal(v3.status, undefined);
    assert.equal(v3.status_lapsed?.state, 'awaiting_decision');
    assert.equal((await row('pin-c'))?.status, null);
  });

  test('register_report 의 잘못된 status 는 넣기 전에 거절 — 판이 안 쌓인다', async () => {
    const before = (
      sqlite.prepare("SELECT COUNT(*) n FROM reports WHERE name = 'pin-d'").get() as { n: number }
    ).n;
    const noDecider = await reg('pin-d', 'd', { status: 'awaiting_decision' });
    assert.equal(noDecider.error, 'missing_decider');
    const noName = await call('register_report', {
      workspace: WS,
      title: 't',
      blocks: [{ type: 'hero', title: 't' }],
      status: 'draft',
    });
    assert.equal(noName.error, 'status_needs_name');
    const after = (
      sqlite.prepare("SELECT COUNT(*) n FROM reports WHERE name = 'pin-d'").get() as { n: number }
    ).n;
    assert.equal(after, before);
  });
});

describe('③ 숨김 · 열면 알림', () => {
  test('숨김 상태는 기본 목록에서 빠지고 include_hidden · status 로 본다', async () => {
    await reg('hid-a');
    await setSt('hid-a', 'transferred', { target: 'entry #785' });
    await reg('hid-b');
    assert.equal(await row('hid-a'), undefined);
    assert.ok(await row('hid-a', { include_hidden: true }));
    // 12-18 옛 이름 include_closed 는 스키마에서 뺐다 — 거절과 힌트는 test/unknown-args.test.ts(registerAllTools 길)
    const only = await listAll({ status: ['transferred'] });
    assert.ok(
      only.every((r) => r.status === 'transferred') && only.some((r) => r.name === 'hid-a'),
    );
    const active = await listAll({ status: ['active'] });
    assert.ok(active.some((r) => r.name === 'hid-b') && active.every((r) => r.status === null));
    const bad = await call('list_reports', { workspace: WS, status: ['deprecated'] });
    assert.equal(bad.error, 'invalid_state');
  });

  test('get_report 는 어느 모드든 머리에 status — 철회면 notice 에 이유와 바른 곳 · 옛 판 id 로 열어도', async () => {
    const v1 = await reg('ret-a');
    await reg('ret-a', 'ret-a v2');
    await setSt('ret-a', 'retracted', { reason: '측정 조건이 틀렸다', target: 'ret-fixed' });
    const full = await call('get_report', { workspace: WS, name: 'ret-a' });
    assert.equal(full.status?.state, 'retracted');
    assert.match(
      full.status?.notice,
      /철회됨 — 이 내용을 믿지 마세요\. 이유: 측정 조건이 틀렸다\. 바른 곳: ret-fixed/,
    );
    const idx = await call('get_report', { workspace: WS, name: 'ret-a', blocks_only: true });
    assert.equal(idx.status?.state, 'retracted', '색인 모드에도');
    const old = await call('get_report', { id: v1.id });
    assert.equal(old.status?.state, 'retracted', '옛 판도 그 name 의 상태 아래에 있다');
  });

  test('대체는 같은 워크스페이스의 실재 리포트만 — 자기 자신·없는 name 거절', async () => {
    await reg('sup-old');
    await reg('sup-new');
    assert.equal(
      (await setSt('sup-old', 'superseded', { target: 'sup-old' })).error,
      'target_is_self',
    );
    assert.equal(
      (await setSt('sup-old', 'superseded', { target: 'no-such' })).error,
      'target_not_found',
    );
    const okr = await setSt('sup-old', 'superseded', { target: 'sup-new' });
    assert.equal(okr.status?.state, 'superseded');
    assert.match(okr.status?.notice, /sup-new/);
  });

  test('없는 리포트 · name 없는 리포트는 상태를 못 가진다', async () => {
    assert.equal((await setSt('nope-name', 'draft')).error, 'report_not_found');
  });

  test('검색 결과의 리포트 적중에 상태가 실린다', async () => {
    await call('register_report', {
      workspace: WS,
      from_agent_id: A,
      name: 'srch-a',
      title: 'zebrafishsearchword 측정',
      blocks: [{ type: 'callout', kind: 'info', text: 'zebrafishsearchword 본문' }],
    });
    await setSt('srch-a', 'retracted', { reason: '틀림' });
    const res = searchHub('zebrafishsearchword', { workspace: WS });
    const hit = res.hits.find((h) => h.ref === 'srch-a');
    assert.equal(hit?.status?.state, 'retracted');
    const rest = await app.inject({
      method: 'GET',
      url: `/search?q=zebrafishsearchword&workspace=${WS}`,
    });
    assert.equal(
      rest.json().hits.find((h: { ref: string }) => h.ref === 'srch-a')?.status?.state,
      'retracted',
    );
  });
});

describe('④ 사용자 몫 · 신원', () => {
  test('대시보드(REST)는 확정을 정하고, 에이전트는 그것을 못 바꾸지만 철회는 한다', async () => {
    await reg('usr-a');
    const put = await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/status`,
      payload: { name: 'usr-a', state: 'confirmed' },
    });
    assert.equal(put.statusCode, 200);
    assert.equal(put.json().status.state, 'confirmed');
    assert.equal((await setSt('usr-a', 'draft')).error, 'status_set_by_user');
    assert.equal((await setSt('usr-a', 'active')).error, 'status_set_by_user');
    assert.equal((await setSt('usr-a', 'confirmed')).error, 'status_user_only');
    const ret = await setSt('usr-a', 'retracted', { reason: '확정 뒤 오류 발견' });
    assert.equal(ret.status?.state, 'retracted');
    const ev = events('usr-a');
    assert.deepEqual(
      ev.map((e) => [e.actor, e.via, e.a]),
      [
        ['user', 'dashboard', 'confirmed'],
        [A, 'mcp', 'retracted'],
      ],
    );
  });

  test('확정 뒤 새 판 = 다시 확인할 것(lapsed notice) · 다시 확정하면 새 판에 묶인다', async () => {
    await reg('usr-b');
    await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/status`,
      payload: { name: 'usr-b', state: 'confirmed' },
    });
    const v2 = await reg('usr-b', 'usr-b v2');
    assert.match(v2.status_lapsed?.notice ?? '', /다시 확인이 필요합니다/);
    // 열 때도 풀림으로 보인다(유효 상태가 아니다)
    const open = await call('get_report', { workspace: WS, name: 'usr-b' });
    assert.equal(open.status, null);
    assert.equal(open.lapsedStatus?.state, 'confirmed');
    // 풀린 사용자 상태는 더는 막지 않는다 — 새 판에 에이전트가 초안을 붙일 수 있다
    const draft = await setSt('usr-b', 'draft');
    assert.equal(draft.status?.state, 'draft');
    assert.equal(draft.before, null, '풀린 확정은 지금 상태가 아니다');
    const again = await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/status`,
      payload: { name: 'usr-b', state: 'confirmed' },
    });
    assert.equal(again.json().status.atReportId, v2.id);
  });

  test('REST 상태 조회 · 상태 표 · 리포트 열기에 상태 · 옛 종료 해제는 다른 상태를 안 지운다', async () => {
    await reg('usr-c');
    await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/status`,
      payload: { name: 'usr-c', state: 'confirmed' },
    });
    const get = await app.inject({
      method: 'GET',
      url: `/workspaces/${WS}/reports/status?name=usr-c`,
    });
    assert.equal(get.json().status.state, 'confirmed');
    assert.equal(get.json().events[0].after, 'confirmed', '기록은 최신순');
    const cat = await app.inject({ method: 'GET', url: '/reports/status-states' });
    assert.deepEqual(
      cat.json().states.map((s: { state: string }) => s.state),
      [...REPORT_STATES],
    );
    assert.deepEqual(cat.json().hidden, [
      'closed',
      'transferred',
      'superseded',
      'discarded',
      'retracted',
    ]);
    const latest = await app.inject({
      method: 'GET',
      url: `/workspaces/${WS}/reports/latest?name=usr-c`,
    });
    assert.equal(latest.json().status.state, 'confirmed');
    const byId = await app.inject({ method: 'GET', url: `/reports/${latest.json().id}` });
    assert.equal(byId.json().status.state, 'confirmed');
    const del = await app.inject({
      method: 'DELETE',
      url: `/workspaces/${WS}/reports/closed`,
      payload: { name: 'usr-c' },
    });
    assert.equal(del.json().removed, 0);
    const still = await app.inject({
      method: 'GET',
      url: `/workspaces/${WS}/reports/status?name=usr-c`,
    });
    assert.equal(still.json().status.state, 'confirmed');
  });

  test('REST 목록 거르개 — ?status= · ?hidden=only · 모르는 상태 400 · 필수 칸 400', async () => {
    await reg('usr-d');
    await setSt('usr-d', 'on_hold', { reason: '대기' });
    const st = await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?status=on_hold` });
    assert.ok(st.json().data.every((r: { status: string }) => r.status === 'on_hold'));
    assert.ok(st.json().data.some((r: { name: string }) => r.name === 'usr-d'));
    const hidOnly = await app.inject({
      method: 'GET',
      url: `/workspaces/${WS}/reports?hidden=only`,
    });
    assert.ok(
      hidOnly.json().data.length > 0 &&
        hidOnly.json().data.every((r: { hidden: boolean }) => r.hidden),
    );
    const bad = await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?status=nope` });
    assert.equal(bad.statusCode, 400);
    const miss = await app.inject({
      method: 'PUT',
      url: `/workspaces/${WS}/reports/status`,
      payload: { name: 'usr-d', state: 'discarded' },
    });
    assert.equal(miss.statusCode, 400);
    assert.equal(miss.json().code, 'missing_reason');
  });

  test('신원 — 그 워크스페이스 에이전트가 아니면 거절 · 세션 신원과 다르면 identity_mismatch', async () => {
    await reg('who-a');
    const other = await call('set_report_status', {
      workspace: WS,
      name: 'who-a',
      state: 'draft',
      from_agent_id: 'rst-other-p-a',
    });
    assert.equal(other.error, 'agent_not_in_workspace');
    pinSessionAgent('sid-b', {
      method: 'tools/call',
      params: { name: 'read_messages', arguments: { agent_id: B } },
    });
    const spoof = await callIn('sid-b', 'set_report_status', {
      workspace: WS,
      name: 'who-a',
      state: 'draft',
      from_agent_id: A,
    });
    assert.equal(spoof.error, 'identity_mismatch');
    const own = await callIn('sid-b', 'set_report_status', {
      workspace: WS,
      name: 'who-a',
      state: 'draft',
      from_agent_id: B,
    });
    assert.equal(own.status?.state, 'draft');
  });
});

describe('⑤ 기록 · 읽을 때 세는 표시 · 마이그레이션', () => {
  test('상태 기록은 바꿀 수도 지울 수도 없다(DB 트리거)', async () => {
    await reg('evt-a');
    await setSt('evt-a', 'draft');
    assert.throws(
      () =>
        sqlite.prepare("UPDATE report_status_events SET actor = 'x' WHERE name = 'evt-a'").run(),
      /report_status_event_immutable/,
    );
    assert.throws(
      () => sqlite.prepare("DELETE FROM report_status_events WHERE name = 'evt-a'").run(),
      /report_status_event_delete_forbidden/,
    );
  });

  test('목록의 stalled — 오래된 판에 초안이면 멈춤?', async () => {
    // reports 는 UPDATE 가 막혀 있어 옛 판을 직접 INSERT 한다(INSERT 는 열려 있다).
    const old = new Date(Date.now() - (STALL_DAYS + 2) * 86_400_000).toISOString();
    sqlite
      .prepare(
        "INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES (?, ?, 'design-report', 'old-draft', 'old', ?, ?)",
      )
      .run(WS, A, JSON.stringify({ meta: null, blocks: [] }), old);
    await setSt('old-draft', 'draft');
    sqlite.prepare("UPDATE report_status SET set_at = ? WHERE name = 'old-draft'").run(old);
    assert.equal((await row('old-draft'))?.stalled, true);
    const fresh = decorateRows([
      {
        status: 'draft',
        statusSetAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.equal(fresh[0].stalled, false);
  });

  test('0030 은 옛 report_closed 의 행을 종료 상태로 옮긴다(기록 한 줄과 함께)', () => {
    const mem = new Database(':memory:');
    const upTo = MIGRATIONS.indexOf('0030_report_status');
    assert.ok(upTo > 0, '마이그레이션 목록에 0030 이 있다');
    for (const name of MIGRATIONS.slice(0, upTo))
      mem.exec(readFileSync(join(process.cwd(), 'drizzle', `${name}.sql`), 'utf8'));
    mem.prepare("INSERT INTO workspaces (id, name) VALUES ('mw', 'mw')").run();
    mem
      .prepare(
        "INSERT INTO reports (workspace_id, template, name, title, data) VALUES ('mw', 't', 'n1', 't', '{}')",
      )
      .run();
    mem
      .prepare(
        "INSERT INTO report_closed (workspace_id, name, closed_report_id, closed_at) VALUES ('mw', 'n1', 1, '2026-10-01T00:00:00.000Z')",
      )
      .run();
    const sql = readFileSync(join(process.cwd(), 'drizzle', '0030_report_status.sql'), 'utf8');
    mem.exec(sql);
    const st = mem
      .prepare('SELECT state, status_report_id AS id, set_via AS via FROM report_status')
      .all();
    assert.deepEqual(st, [{ state: 'closed', id: 1, via: 'migrate' }]);
    const ev = mem.prepare('SELECT via, after_state AS a FROM report_status_events').all();
    assert.deepEqual(ev, [{ via: 'migrate', a: 'closed' }]);
    // 다시 돌려도 늘지 않는다(IF NOT EXISTS · OR IGNORE · 기록은 한 번)
    mem.exec(sql);
    assert.equal(
      (mem.prepare('SELECT COUNT(*) n FROM report_status_events').get() as { n: number }).n,
      1,
    );
    assert.ok(
      mem.prepare("SELECT 1 FROM sqlite_master WHERE name = 'report_closed'").get(),
      '옛 표는 남긴다(배포 창의 옛 코드)',
    );
    mem.close();
  });
});
