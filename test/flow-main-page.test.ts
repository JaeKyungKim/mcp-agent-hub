// 메인 화면(Flow 탭) 개편 — 서버 ①(2026-11-07 · 기획 hub-main-page-plan #2196 · src/flow/CLAUDE.md).
//   ① 줄기 묶기(D4) — 답 대상 · 그날 밖 답 대상 · 같은 사람들 30분 · 열림(그날 뒤 답까지) · 기획 실측 38통 → 10줄기 · 열림 1
//   ② GET /workspaces/:ws/now — 답 없는 질문(7일 · DM 포함) · 역할마다 가장 새 인계(7일 넘은 것은 수만) · 꺼진 에이전트 7일 · 결정 대기(풀린 것 빼고)
//   ③ GET /workspaces/:ws/threads · /history — 그날 · 앞 날/다음 날 · 머신 잠금 한 건 한 줄 · 허브 알림 묶음 · 기동 · 컨텍스트 · 없는 재료는 skipped
//   ④ ⛔ 목록 셋의 응답 바이트에 본문 조각 0 · 워크스페이스 격리
//   ⑤ 실행 계획 — messages 의 본문 뒤 칸은 덮는 색인(idx_messages_ws_meta)에서만 · 받는 쪽은 idx_message_targets_message_id · messages 를 훑지 않는다
//   ⑥ 변경 토큰 — now · threads 는 304(본문 0) · 쓰기면 200 · 시가 바뀌면 새 토큰 · history 는 감시 밖 재료가 바뀌어도 낡은 304 를 안 준다
//   ⑦ 본문 둘(GET /messages/:id · /threads/:id) — get_message 와 같은 격리 · 읽음 처리 없음 · 앞 날 답 대상 · 세션 열람 기록(목록은 안 적는다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-flowmain-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { SCOPE_SQL, type MsgHead } from '../src/flow/scope';
import { groupThreads } from '../src/flow/threads';
import { SESSION_COUNT_SQL } from '../src/messaging/session-counts';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';

let app: FastifyInstance;
let gated: FastifyInstance;
let cookie = '';

// ── 자료 ───────────────────────────────────────────────────────────────
const MARK = 'BODYMARK'; // 본문 · 리포트 데이터 · 인계 요약 · 컨텍스트 값에만 넣는다 — 목록 응답에 나오면 빨강
const D = (h: number, m = 0) => new Date(2026, 9, 1, h, m).toISOString(); // 2026-10-01 허브 현지
const D0 = (h: number, m = 0) => new Date(2026, 8, 30, h, m).toISOString();
const D2 = (h: number, m = 0) => new Date(2026, 9, 2, h, m).toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const A1 = 'wa-pa-a1';
const A2 = 'wa-pa-a2';
const A3 = 'wa-pa-a3';
const A4 = 'wa-pa-a4';
const B1 = 'wb-pb-b1';
const B2 = 'wb-pb-b2';

let seq = 0;
function msg(o: { from?: string; sys?: string; ws: string | null; to: Array<string | [string, string]>; type?: string; ref?: number; at: string; direct?: boolean }): number {
  const id = Number(
    sqlite
      .prepare('INSERT INTO messages (from_agent_id, workspace_id, content, type, ref_msg_id, is_direct, created_at, from_system) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(o.from ?? null, o.ws, `${MARK} ${++seq} 본문 ${'x'.repeat(seq % 3 === 0 ? 9000 : 10)}`, o.type ?? 'notify', o.ref ?? null, o.direct || o.sys ? 1 : 0, o.at, o.sys ?? null)
      .lastInsertRowid,
  );
  for (const t of o.to) {
    const [agent, status] = typeof t === 'string' ? [t, 'pending'] : t;
    sqlite.prepare('INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, ?)').run(id, agent, status);
  }
  return id;
}
const M: Record<string, number> = {};
const R: Record<string, number> = {};

function seed() {
  const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
  for (const w of ['wa', 'wb']) run('INSERT INTO workspaces (id, name) VALUES (?, ?)', w, w);
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('pa', 'wa', 'pa'), ('pb', 'wb', 'pb')");
  const agent = (id: string, ws: string, p: string, status: string, lastSeen: string, reg: string, role = 'default') =>
    run('INSERT INTO agents (id, project_id, workspace_id, status, last_seen, registered_at, role) VALUES (?, ?, ?, ?, ?, ?, ?)', id, p, ws, status, lastSeen, reg, role);
  agent(A1, 'wa', 'pa', 'online', ago(MIN), D0(8));
  agent(A2, 'wa', 'pa', 'online', ago(MIN), D(8, 30), 'reviewer');
  agent(A3, 'wa', 'pa', 'offline', ago(2 * DAY), D0(8));
  agent(A4, 'wa', 'pa', 'offline', ago(20 * DAY), D0(8));
  agent(B1, 'wb', 'pb', 'online', ago(MIN), D0(8));
  agent(B2, 'wb', 'pb', 'online', ago(MIN), D0(8));

  // 메시지 — 시각 순으로 넣는다(id 는 시각 순 · 기간 = id 이분 탐색)
  M.m0 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], type: 'question', at: D0(23, 50) });
  M.m1 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], type: 'question', at: D(9) });
  M.m2 = msg({ from: A2, ws: 'wa', to: [[A1, 'read']], type: 'answer', ref: M.m1, at: D(9, 10) });
  M.m3 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], at: D(9, 20) }); // 같은 사람들 10분 → T1
  M.m4 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], at: D(10, 30) }); // 70분 → 새 줄기 T2
  M.m5 = msg({ from: A2, ws: 'wa', to: [[A1, 'read']], type: 'question', ref: M.m4, at: D(10, 40) }); // 끝내 답 없음 → T2 열림
  M.m6 = msg({ from: B1, ws: 'wb', to: [[A1, 'read']], direct: true, at: D(11) }); // 다른 워크스페이스에서 온 DM → T3
  M.m7 = msg({ from: A1, ws: 'wa', to: [[B1, 'read']], type: 'answer', ref: M.m6, direct: true, at: D(11, 5) });
  M.m8 = msg({ sys: 'hub:tools', ws: null, to: [[A1, 'read']], at: D(12) }); // 허브 알림 — 줄기 밖 · 히스토리 한 줄로 묶임
  M.m9 = msg({ sys: 'hub:tools', ws: null, to: [[A2, 'read']], at: D(12) });
  M.m10 = msg({ from: B1, ws: 'wb', to: [[B2, 'read']], at: D(13) }); // 남의 워크스페이스 — wa 에 안 보인다
  M.m11 = msg({ from: A2, ws: 'wa', to: [[A1, 'read']], type: 'answer', ref: M.m0, at: D(14) }); // 앞 날 질문에 답 → T4(before m0)
  M.m12 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], ref: M.m0, at: D(14, 5) });
  M.m14 = msg({ from: A1, ws: 'wa', to: [[A2, 'read']], type: 'question', at: D(15) }); // 다음 날 답 → 닫힘
  M.m15 = msg({ from: A2, ws: 'wa', to: [[A1, 'read']], type: 'answer', ref: M.m14, at: D2(8) });
  R.r8 = msg({ from: A1, ws: 'wa', to: [A3], at: ago(9 * DAY) }); // 꺼진 에이전트 — 7일 밖
  R.r5 = msg({ from: A1, ws: 'wa', to: [A2], type: 'question', at: ago(8 * DAY) }); // 7일 밖 질문
  R.r9 = msg({ sys: 'hub:machines', ws: null, to: [A4], at: ago(6 * DAY) }); // 꺼진 에이전트 — 허브 알림도 센다
  R.r7 = msg({ from: A1, ws: 'wa', to: [A3], at: ago(5 * HOUR) });
  R.r1 = msg({ from: A1, ws: 'wa', to: [A2], type: 'question', at: ago(3 * HOUR) });
  R.r3 = msg({ from: A1, ws: 'wa', to: [[A3, 'read']], type: 'question', at: ago(2 * HOUR) });
  R.r6 = msg({ from: B1, ws: 'wb', to: [A1], type: 'question', direct: true, at: ago(90 * MIN) });
  R.r4 = msg({ from: A3, ws: 'wa', to: [A1], type: 'answer', ref: R.r3, at: ago(HOUR) });
  R.r2 = msg({ from: A2, ws: 'wa', to: [A1], type: 'question', at: ago(10 * MIN) }); // 30분 전 — 서버는 싣고 화면이 거른다

  // 인계(handoff) — 역할마다 가장 새 것
  const entry = (kind: string, from: string, role: string, at: string, status: string, ackedAt: string | null = null, ackedBy: string | null = null) =>
    Number(
      run(
        'INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, status, created_at, acked_at, acked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        'wa',
        kind,
        from,
        role,
        `${MARK} 인계 요약`,
        status,
        at,
        ackedAt,
        ackedBy,
      ).lastInsertRowid,
    );
  R.eD0 = entry('handoff', A2, 'ops', new Date(2026, 8, 26, 10).toISOString(), 'acked', D(16), A1); // 그날 받음
  R.eD1 = entry('handoff', A1, 'reviewer', D(9, 30), 'active'); // 그날 남김
  R.e1 = entry('handoff', A1, 'reviewer', ago(30 * DAY), 'acked', ago(29 * DAY), A2);
  R.e3 = entry('handoff', A2, 'builder', ago(10 * DAY), 'active'); // 7일 넘음 → 수만
  R.e2 = entry('handoff', A1, 'reviewer', ago(2 * DAY), 'active'); // reviewer 의 가장 새 것 → 보인다
  R.e4 = entry('handoff', A2, 'ops', ago(DAY), 'acked', ago(12 * HOUR), A1);
  R.e5 = entry('report', A2, 'reviewer', ago(DAY), 'active'); // 보고 — 인계가 아니다

  // 리포트 · 상태
  const report = (name: string, title: string, at: string) =>
    Number(run("INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('wa', ?, 'design-report', ?, ?, ?, ?)", A1, name, title, JSON.stringify({ blocks: [{ type: 'p', text: MARK }] }), at).lastInsertRowid);
  R.repD = report('doc-d', '그날 문서', D(10));
  R.rep1 = report('plan-x', '계획 X', ago(3 * DAY));
  R.rep3 = report('plan-y', '계획 Y', ago(2 * DAY));
  R.rep2 = report('plan-x', '계획 X 2판', ago(DAY));
  const status = (name: string, at: number) =>
    run("INSERT INTO report_status (workspace_id, name, state, status_report_id, decider, set_by, set_via, set_at) VALUES ('wa', ?, 'awaiting_decision', ?, 'user', ?, 'mcp', ?)", name, at, A1, ago(DAY));
  status('plan-x', R.rep2); // 살아 있다
  status('plan-y', R.rep3);
  R.rep4 = report('plan-y', '계획 Y 2판', ago(DAY - MIN)); // 새 판 → plan-y 의 결정 대기는 풀린다
  run("INSERT INTO report_status_events (workspace_id, name, at, actor, via, before_state, after_state, report_id) VALUES ('wa', 'doc-d', ?, 'user', 'dashboard', NULL, 'confirmed', ?)", D(11), R.repD);

  // 머신 잠금 — 잠금 한 건에 한 줄(연장 셋을 접는다)
  run("INSERT INTO machines (id, name, fingerprint, modes, conflicts, created_by, created_at) VALUES ('m_1', 'mac-1', 'fp1', '[\"exclusive\",\"shared\"]', '[]', ?, ?)", A1, D0(8));
  const claim = (id: string, agentId: string, ws: string, status: string, req: string, ended: string | null) =>
    run(
      "INSERT INTO machine_claims (id, machine_id, agent_id, workspace_id, mode, status, lease_minutes, requested_at, granted_at, expires_at, last_seen_at, ended_at, end_reason) VALUES (?, 'm_1', ?, ?, 'exclusive', ?, 30, ?, ?, ?, ?, ?, ?)",
      id,
      agentId,
      ws,
      status,
      req,
      req,
      req,
      req,
      ended,
      ended ? 'released' : null,
    );
  claim('mc_1', A1, 'wa', 'released', D(8), D(10));
  claim('mc_2', B1, 'wb', 'released', D(9), D(9, 30)); // 남의 워크스페이스
  claim('mc_3', A2, 'wa', 'held', D0(22), null); // 앞 날부터 쥐고 있다
  const ev = (claimId: string, kind: string, at: string, reason: string | null = null) =>
    run("INSERT INTO machine_events (machine_id, kind, agent_id, claim_id, reason, at) VALUES ('m_1', ?, ?, ?, ?, ?)", kind, A1, claimId, reason, at);
  ev('mc_1', 'requested', D(8));
  ev('mc_1', 'granted', D(8));
  ev('mc_1', 'extended', D(8, 25), 'auto');
  ev('mc_1', 'extended', D(8, 50), 'auto');
  ev('mc_1', 'extended', D(9, 15));
  ev('mc_1', 'released', D(10));

  // 파일 · 컨텍스트 · 기동
  run("INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, status, created_at) VALUES ('f_1', 'wa', 'notes.txt', 'workspace', ?, ?, 'active', ?)", A2, A2, D(12));
  run("INSERT INTO hub_file_versions (id, file_id, version, status, uploaded_by, created_at, completed_at) VALUES ('fv_1', 'f_1', 1, 'ready', ?, ?, ?)", A2, D(12), D(12, 30));
  run("INSERT INTO hub_file_versions (id, file_id, version, status, uploaded_by, created_at) VALUES ('fv_2', 'f_1', NULL, 'pending', ?, ?)", A2, D(12, 40));
  run("INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES ('k1', 'wa', ?, ?)", `${MARK} 값`, D(13));
  run("INSERT INTO context_snapshots (workspace_id, key, value, snapshot_at, reason) VALUES ('wa', 'k2', ?, ?, 'delete_context')", `${MARK} 지운 값`, D(13, 30));
  run("INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES ('k3', 'wa', ?, ?)", `${MARK} 새 값`, D(14));
  run("INSERT INTO context_snapshots (workspace_id, key, value, snapshot_at, reason) VALUES ('wa', 'k3', ?, ?, 'set_context')", `${MARK} 옛 값`, new Date(Date.parse(D(14)) + 500).toISOString());
  run("INSERT INTO hub_boots (started_at, build_commit, build_dirty, boot_kind, build_version, prev_alive_at) VALUES (?, 'abc1234', 0, 'bundle', '1.0.0', ?)", D(7), D(6, 58));
}

before(async () => {
  seed();
  app = await buildApiApp();
  await app.ready();
  gated = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await gated.ready();
  const id = newUserId();
  createOrResetOwner({ id, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  cookie = `${SESSION_COOKIE}=${createSession(id, '192.0.2.110', 'ua').token}`;
});
after(async () => {
  try {
    await app?.close();
    await gated?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });
async function json<T = Record<string, unknown>>(url: string): Promise<T> {
  const r = await get(url);
  assert.equal(r.statusCode, 200, `${url} → ${r.statusCode} ${r.body.slice(0, 300)}`);
  return r.json() as T;
}

// ── ① 줄기 묶기 ─────────────────────────────────────────────────────────
describe('① 줄기 묶기(D4)', () => {
  test('그날 — 답 대상 · 같은 사람들 30분 · 앞 날 답 대상 · 다른 워크스페이스 DM · 열림은 그날 뒤 답까지 · 허브 알림 빼기', async () => {
    const r = await json<{ threads: Array<{ id: number; messageIds: number[]; open: boolean; openQuestions: number[]; before: number | null; cross: boolean; firstReplyAt: string | null; people: string[] }>; messages: number; date: string; prevDate: string; nextDate: string | null; today: boolean }>(
      '/workspaces/wa/threads?date=2026-10-01',
    );
    assert.equal(r.date, '2026-10-01');
    assert.equal(r.prevDate, '2026-09-30');
    assert.equal(r.nextDate, '2026-10-02');
    assert.equal(r.today, false);
    assert.equal(r.messages, 10, '허브 알림 둘 · 남의 워크스페이스 하나를 뺀 수');
    assert.deepEqual(
      r.threads.map((t) => t.messageIds),
      [[M.m14], [M.m11, M.m12], [M.m6, M.m7], [M.m4, M.m5], [M.m1, M.m2, M.m3]],
      '마지막 메시지가 새로운 줄기부터',
    );
    const [t5, t4, t3, t2, t1] = r.threads;
    assert.equal(t1.firstReplyAt, D(9, 10));
    assert.equal(t1.open, false);
    assert.deepEqual(t2.openQuestions, [M.m5]);
    assert.equal(t2.open, true);
    assert.equal(t3.cross, true);
    assert.deepEqual(t3.people, [B1, A1]);
    assert.equal(t4.before, M.m0);
    assert.equal(t4.firstReplyAt, null);
    assert.equal(t5.open, false, '다음 날 답(m15)도 본다');
  });

  test('30분 경계 — 30분이면 합치고 31분이면 새 줄기 · 사람이 다르면 따로', () => {
    const h = (id: number, at: string, from: string, to: string[]): MsgHead => ({
      id,
      ws: 'w',
      from,
      system: false,
      type: 'notify',
      ref: null,
      at,
      to: to.map((agent) => ({ agent, status: 'read' })),
      foreign: false,
      cross: false,
    });
    const t = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
    const g = groupThreads([h(1, t(0), 'a', ['b']), h(2, t(30), 'b', ['a']), h(3, t(61), 'a', ['b']), h(4, t(62), 'a', ['c'])], new Set());
    assert.deepEqual(g.map((x) => x.messageIds).reverse(), [[1, 2], [3], [4]]);
  });

  // 기획 #2196 §02 · D4 의 실측(11-07 team_a · 17:50 까지) — 메타데이터만(이름은 글자로 가렸다 · 본문 없음).
  // [번호, UTC 시각, 종류, 답 대상, 보낸 쪽, 받는 쪽] — 이 규칙이 그 숫자(38통 → 10줄기 · 열림 1)를 그대로 낸다.
  const PLAN: Array<[number, string, string, number | null, string, string[]]> = [
    [9789, '06T20:50', 'notify', null, 'S', ['T']],
    [9792, '06T21:29', 'question', null, 'P', ['M']],
    [9795, '06T22:05', 'notify', null, 'P', ['M']],
    [9796, '06T22:54', 'notify', null, 'P', ['M']],
    [9797, '06T22:59', 'answer', 9792, 'M', ['P']],
    [9798, '06T23:11', 'notify', null, 'M', ['U', 'P', 'Z']],
    [9799, '06T23:14', 'answer', 9797, 'P', ['M']],
    [9800, '06T23:15', 'notify', null, 'S', ['T']],
    [9815, '06T23:50', 'question', 9797, 'P', ['M']],
    [9818, '07T00:14', 'notify', null, 'S', ['T']],
    [9819, '07T00:14', 'answer', 9815, 'M', ['P']],
    [9820, '07T00:14', 'notify', null, 'M', ['P']],
    [9823, '07T00:24', 'answer', 9818, 'T', ['S']],
    [9824, '07T00:30', 'notify', null, 'S', ['T']],
    [9826, '07T00:40', 'answer', 9825, 'P', ['H']],
    [9827, '07T00:43', 'answer', 9825, 'M', ['H']],
    [9828, '07T00:44', 'answer', 9825, 'T', ['H']],
    [9829, '07T01:17', 'answer', 9825, 'U', ['H']],
    [9833, '07T02:19', 'notify', 9819, 'P', ['M']],
    [9834, '07T02:24', 'notify', 9824, 'T', ['S']],
    [9838, '07T02:35', 'answer', 9833, 'M', ['P']],
    [9840, '07T03:05', 'notify', 9838, 'P', ['M', 'U', 'Z']],
    [9841, '07T03:09', 'notify', 9825, 'P', ['H']],
    [9845, '07T03:57', 'question', 9840, 'M', ['P']],
    [9846, '07T04:04', 'answer', 9845, 'P', ['M']],
    [9847, '07T04:11', 'answer', 9846, 'M', ['P']],
    [9848, '07T04:14', 'notify', null, 'S', ['T']],
    [9849, '07T04:15', 'notify', 9847, 'P', ['M']],
    [9851, '07T04:45', 'answer', 9848, 'T', ['S']],
    [9856, '07T05:18', 'notify', 9797, 'P', ['M']],
    [9857, '07T07:07', 'notify', null, 'S', ['T']],
    [9858, '07T07:09', 'answer', 9840, 'Z', ['P', 'M', 'U']],
    [9860, '07T07:18', 'question', 9797, 'P', ['M']],
    [9861, '07T07:21', 'answer', 9857, 'T', ['S']],
    [9863, '07T07:23', 'notify', null, 'S', ['T']],
    [9864, '07T07:23', 'notify', null, 'M', ['U', 'P', 'Z']],
    [9865, '07T07:27', 'notify', 9864, 'P', ['M']],
    [9869, '07T08:47', 'notify', 9865, 'P', ['M']],
  ];
  test('기획 실측 그대로 — 38통 → 10줄기 · 열림 1(#9860)', () => {
    const heads: MsgHead[] = PLAN.map(([id, at, type, ref, from, to]) => ({
      id,
      ws: 'w',
      from,
      system: false,
      type,
      ref,
      at: `2026-11-${at}:00.000Z`,
      to: to.map((agent) => ({ agent, status: 'read' })),
      foreign: false,
      cross: false,
    }));
    const answered = new Set(heads.map((m) => m.ref).filter((x): x is number => x !== null));
    const g = groupThreads(heads, answered);
    assert.equal(heads.length, 38);
    assert.equal(g.length, 10);
    assert.deepEqual(g.filter((t) => t.open).map((t) => t.openQuestions), [[9860]]);
    assert.equal(g.find((t) => t.messageIds.includes(9826))?.count, 5, '그날 밖(#9825)에 단 답 다섯 = 한 줄기');
  });
});

// ── ② 지금 기다리는 것 ──────────────────────────────────────────────────
describe('② GET /workspaces/:ws/now', () => {
  test('답 없는 질문(7일 · DM 포함 · 30분 거르기는 화면) · 인계 · 꺼진 에이전트 · 결정 대기', async () => {
    const r = await json<{
      since: string;
      questionAfterMinutes: number;
      questions: Array<{ id: number; from: string; to: string[]; fromWorkspace: string | null; cross: boolean }>;
      handoffs: Array<{ id: number; toRole: string; from: string }>;
      handoffsFolded: number;
      offline: { agents: number; messages: number; top: Array<{ agentId: string; pending: number; lastSeen: string | null }> };
      reports: Array<{ name: string; reportId: number; title: string }>;
    }>('/workspaces/wa/now');
    assert.equal(r.questionAfterMinutes, 30);
    assert.ok(Date.parse(r.since) <= Date.now() - 7 * DAY && Date.parse(r.since) > Date.now() - 7 * DAY - HOUR, `7일 경계(시 단위): ${r.since}`);
    assert.deepEqual(r.questions.map((q) => q.id), [R.r1, R.r6, R.r2], '답이 달린 r3 · 7일 밖 r5 는 없다');
    const dm = r.questions.find((q) => q.id === R.r6)!;
    assert.equal(dm.fromWorkspace, 'wb');
    assert.equal(dm.cross, true);
    assert.deepEqual(dm.to, [A1]);
    assert.deepEqual(r.handoffs.map((h) => [h.id, h.toRole]), [[R.e2, 'reviewer']]);
    assert.equal(r.handoffsFolded, 1, 'builder(10일)');
    assert.deepEqual(r.offline, { agents: 2, messages: 2, top: [{ agentId: A3, pending: 1, lastSeen: r.offline.top[0].lastSeen }, { agentId: A4, pending: 1, lastSeen: r.offline.top[1].lastSeen }] });
    assert.deepEqual(r.reports.map((x) => [x.name, x.reportId, x.title]), [['plan-x', R.rep2, '계획 X 2판']], 'plan-y 는 새 판으로 풀렸다');
  });

  test('없는 워크스페이스 = 404 · 남의 워크스페이스에는 wa 의 것이 없다', async () => {
    assert.equal((await get('/workspaces/nope/now')).statusCode, 404);
    const b = await json<{ questions: Array<{ id: number }>; handoffs: unknown[] }>('/workspaces/wb/now');
    assert.deepEqual(b.questions.map((q) => q.id), [R.r6], 'wb 가 보낸 DM 질문만(받는 쪽은 wa)');
    assert.deepEqual(b.handoffs, []);
  });
});

// ── ③ 히스토리 ────────────────────────────────────────────────────────
type Line = { kind: string; at: string; [k: string]: unknown };
describe('③ GET /workspaces/:ws/history', () => {
  test('그날의 일 — 메시지 · 허브 알림 묶음 · 리포트(판) · 상태 · 인계 남김/받음 · 잠금 한 건 한 줄 · 파일 · 등록 · 컨텍스트 · 기동', async () => {
    const r = await json<{ lines: Line[]; counts: Record<string, number>; skipped: string[]; truncated: boolean; date: string }>('/workspaces/wa/history?date=2026-10-01');
    assert.equal(r.date, '2026-10-01');
    assert.deepEqual(r.counts, {
      message: 10,
      notice: 1,
      report: 1,
      report_status: 1,
      entry: 1,
      entry_ack: 1,
      machine: 2,
      file: 1,
      agent: 1,
      context: 3,
      hub_boot: 1,
    });
    assert.deepEqual(r.skipped, ['_migrations'], '시험 DB 엔 원장이 없다 — 조용히 빼지 않고 이름을 밝힌다');
    assert.equal(r.truncated, false);
    const ats = r.lines.map((l) => l.at);
    assert.deepEqual(ats, [...ats].sort().reverse(), '새것부터');
    const by = (k: string) => r.lines.filter((l) => l.kind === k);
    assert.deepEqual(by('notice')[0], { kind: 'notice', at: D(12), sender: 'hub:tools', to: [A1, A2], ids: [M.m8, M.m9] });
    const mach = by('machine');
    assert.deepEqual(mach.map((l) => [l.claimId, l.extended, l.carried]), [['mc_1', 3, false], ['mc_3', 0, true]], '연장 셋 = 한 줄 · 남의 잠금(mc_2) 없음 · 앞 날부터 쥔 것');
    assert.deepEqual(by('report')[0], { kind: 'report', at: D(10), id: R.repD, agentId: A1, name: 'doc-d', title: '그날 문서', version: 1 });
    assert.deepEqual(by('report_status')[0], { kind: 'report_status', at: D(11), name: 'doc-d', actor: 'user', via: 'dashboard', before: null, after: 'confirmed', reportId: R.repD });
    assert.deepEqual(by('entry')[0], { kind: 'entry', at: D(9, 30), id: R.eD1, entryKind: 'handoff', from: A1, toRole: 'reviewer' });
    assert.deepEqual(by('entry_ack')[0], { kind: 'entry_ack', at: D(16), id: R.eD0, entryKind: 'handoff', by: A1, toRole: 'ops' });
    assert.deepEqual(by('file')[0], { kind: 'file', at: D(12, 30), fileId: 'f_1', name: 'notes.txt', scope: 'workspace', version: 1, by: A2 });
    assert.deepEqual(by('agent')[0], { kind: 'agent', at: D(8, 30), agentId: A2 });
    assert.deepEqual(by('context').map((l) => [l.key, l.what]).sort(), [['k1', 'changed'], ['k2', 'deleted'], ['k3', 'overwritten']], '덮어쓰기는 한 번만');
    assert.deepEqual(by('hub_boot')[0], { kind: 'hub_boot', at: D(7), commit: 'abc1234', dirty: false, boot: 'bundle', version: '1.0.0', prevAliveAt: D(6, 58) });
    const dm = by('message').find((l) => l.id === M.m6)!;
    assert.equal(dm.fromWorkspace, 'wb');
    assert.equal(dm.cross, true);
    assert.equal(by('message').find((l) => l.id === M.m3)!.threadId, M.m1, '줄기 번호 = 대화 줄기와 같은 묶기');
    assert.ok(!by('message').some((l) => l.id === M.m10), '남의 워크스페이스 메시지 없음');
  });

  test('긴 리포트 제목은 앞 160자 + … (전체는 Reports 탭 — 에이전트가 단 제목이 수천 자인 판이 있다)', async () => {
    const long = '가'.repeat(150) + '😀'.repeat(20) + '끝';
    const id = Number(
      sqlite
        .prepare("INSERT INTO reports (workspace_id, agent_id, template, name, title, data, created_at) VALUES ('wa', ?, 'design-report', 'long-title', ?, '{}', ?)")
        .run(A1, long, D(10, 45)).lastInsertRowid,
    );
    const r = await json<{ lines: Line[] }>('/workspaces/wa/history?date=2026-10-01');
    const t = String(r.lines.find((l) => l.kind === 'report' && l.id === id)!.title);
    assert.equal(Array.from(t).length, 161, '160 코드포인트 + …(서로게이트 쌍을 가르지 않는다)');
    assert.ok(t.endsWith('😀…'));
  });

  test('날짜 — 못 읽으면 400 · 없는 워크스페이스 404 · 오늘이면 다음 날 없음', async () => {
    assert.equal((await get('/workspaces/wa/history?date=2026-02-30')).statusCode, 400);
    assert.equal((await get('/workspaces/wa/threads?date=26-10-01')).statusCode, 400);
    assert.equal((await get('/workspaces/nope/history')).statusCode, 404);
    const t = await json<{ today: boolean; nextDate: string | null }>('/workspaces/wa/history');
    assert.equal(t.today, true);
    assert.equal(t.nextDate, null);
  });
});

// ── ④ 본문 0 ───────────────────────────────────────────────────────────
describe('④ 목록 셋은 본문을 싣지 않는다', () => {
  for (const url of ['/workspaces/wa/now', '/workspaces/wa/threads?date=2026-10-01', '/workspaces/wa/history?date=2026-10-01', '/workspaces/wa/history', '/workspaces/wa/threads']) {
    test(`${url} — 응답 바이트에 본문 · 리포트 데이터 · 인계 요약 · 컨텍스트 값 조각 0`, async () => {
      const r = await get(url);
      assert.equal(r.statusCode, 200);
      assert.ok(r.body.length > 50, '빈 응답으로 초록이 되지 않게');
      assert.ok(!r.body.includes(MARK), `${url} 에 본문 조각: ${r.body.slice(r.body.indexOf(MARK) - 80, r.body.indexOf(MARK) + 20)}`);
    });
  }
});

// ── ⑤ 실행 계획 ─────────────────────────────────────────────────────────
/** 요청 하나가 준비한 SQL — drizzle 도 sqlite.prepare 를 지난다(test/workspaces-summary.test.ts 와 같은 꼴) */
async function preparedDuring(url: string): Promise<string[]> {
  const seen: string[] = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
    seen.push(source);
    return original.call(sqlite, source);
  } as unknown as typeof sqlite.prepare;
  try {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 200, `${url} → ${res.statusCode}`);
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
  return [...new Set(seen)];
}
const planOf = (source: string) =>
  (sqlite.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array((source.match(/\?/g) ?? []).length).fill(1)) as Array<{ detail: string }>).map((p) => p.detail);

describe('⑤ messages 를 훑지 않는다 — 본문 뒤 칸은 덮는 색인에서만', () => {
  test('색인 둘이 있다', () => {
    const names = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((r) => r.name);
    assert.ok(names.includes('idx_messages_ws_meta'));
    assert.ok(names.includes('idx_message_targets_message_id'));
  });

  test('쓰는 SQL 의 계획 — 범위 · 한 건 = 덮는 색인 · 워크스페이스 = rowid · 받는 쪽 = message_id 색인', () => {
    for (const k of ['wsRange', 'noWsRange'] as const) {
      const p = planOf(SCOPE_SQL[k]).join(' | ');
      assert.match(p, /SEARCH messages USING COVERING INDEX idx_messages_ws_meta/, `${k}: ${p}`);
    }
    assert.match(planOf(SCOPE_SQL.wsOf).join(' | '), /SEARCH messages USING INTEGER PRIMARY KEY \(rowid=\?\)/);
    assert.match(planOf(SCOPE_SQL.targetsRange).join(' | '), /SEARCH message_targets USING INDEX idx_message_targets_message_id \(message_id>\? AND message_id<\?\)/);
  });

  for (const url of ['/workspaces/wa/now', '/workspaces/wa/threads?date=2026-10-01', '/workspaces/wa/history?date=2026-10-01']) {
    test(`${url} — messages 를 읽는 모든 문장이 색인 · rowid 로 찾는다(본문 뒤 칸은 덮는 색인 · 경계 탐색만 예외)`, async () => {
      const stmts = (await preparedDuring(url)).filter((s) => /\bfrom\s+"?messages"?\b/i.test(s));
      assert.ok(stmts.length >= 2, `messages 문장을 ${stmts.length}개만 봤다 — 기록이 헛돌면 아래가 공허해진다`);
      const probes = new Set<string>([SESSION_COUNT_SQL.probe, SESSION_COUNT_SQL.probeDown]);
      for (const s of stmts) {
        const plan = planOf(s);
        const p = plan.join(' | ');
        assert.ok(!plan.some((d) => /^SCAN messages\b/.test(d)), `훑는다: ${s} → ${p}`);
        if (probes.has(s)) continue; // id 이분 탐색(session-counts.ts) — 행 몇 개만
        const afterBody = /\b(type|ref_msg_id|created_at|from_system|is_direct|content)\b/.test(s);
        if (afterBody) assert.match(p, /USING COVERING INDEX idx_messages_ws_meta/, `본문 뒤 칸을 표에서 읽는다: ${s} → ${p}`);
        else assert.match(p, /USING (INTEGER PRIMARY KEY|COVERING INDEX)/, `${s} → ${p}`);
      }
    });
  }
});

// ── ⑥ 변경 토큰 ─────────────────────────────────────────────────────────
describe('⑥ 변경 토큰', () => {
  test('now · threads — 같은 태그면 304(본문 0) · 메시지를 쓰면 200', async () => {
    for (const url of ['/workspaces/wa/now', '/workspaces/wa/threads?date=2026-10-01']) {
      const a = await get(url);
      const tag = String(a.headers.etag);
      assert.ok(tag, `${url}: 태그`);
      const b = await get(url, { 'if-none-match': tag });
      assert.equal(b.statusCode, 304, url);
      assert.equal(b.body, '');
    }
    const before = String((await get('/workspaces/wa/now')).headers.etag);
    msg({ from: A1, ws: 'wa', to: [[A2, 'read']], at: new Date().toISOString() });
    const after = await get('/workspaces/wa/now', { 'if-none-match': before });
    assert.equal(after.statusCode, 200);
  });

  test('now — 시가 바뀌면(7일 경계가 움직이면) 새 태그', async () => {
    const tag = String((await get('/workspaces/wa/now')).headers.etag);
    const real = Date.now;
    Date.now = () => real() + HOUR;
    try {
      const r = await get('/workspaces/wa/now', { 'if-none-match': tag });
      assert.equal(r.statusCode, 200, '같은 태그로 304 를 주면 한 시간 뒤에도 옛 7일 창을 본다');
      assert.notEqual(String(r.headers.etag), tag);
    } finally {
      Date.now = real;
    }
  });

  test('history — 감시 밖 재료(머신 사건)가 바뀌면 같은 태그로도 200(낡은 304 없음)', async () => {
    const a = await get('/workspaces/wa/history?date=2026-10-01');
    const tag = String(a.headers.etag);
    sqlite.prepare("INSERT INTO machine_events (machine_id, kind, agent_id, claim_id, reason, at) VALUES ('m_1', 'extended', ?, 'mc_1', 'auto', ?)").run(A1, D(9, 40));
    const b = await get('/workspaces/wa/history?date=2026-10-01', { 'if-none-match': tag });
    assert.equal(b.statusCode, 200);
    assert.equal((b.json() as { lines: Line[] }).lines.find((l) => l.claimId === 'mc_1')!.extended, 4);
    assert.equal((await get('/workspaces/wa/history?date=2026-10-01', { 'if-none-match': String(b.headers.etag) })).statusCode, 304, '안 바뀌면 본문 해시 304');
  });
});

// ── ⑦ 본문 둘 ───────────────────────────────────────────────────────────
describe('⑦ GET /messages/:id · GET /threads/:id', () => {
  test('메시지 한 건 — 본문 · 받는 쪽 · 줄기 번호 · 읽음 처리 없음', async () => {
    const st = () => (sqlite.prepare('SELECT status FROM message_targets WHERE message_id = ?').get(R.r1) as { status: string }).status;
    assert.equal(st(), 'pending');
    const r = await json<{ id: number; content: string; targets: Array<{ agentId: string; status: string; workspace: string }>; threadId: number | null; type: string }>(`/messages/${R.r1}?workspace=wa`);
    assert.ok(r.content.startsWith(MARK));
    assert.deepEqual(r.targets, [{ agentId: A2, status: 'pending', workspace: 'wa' }]);
    assert.equal(r.type, 'question');
    assert.equal(st(), 'pending', '읽음 처리를 하지 않는다');
    assert.equal((await json<{ threadId: number }>(`/messages/${M.m3}?workspace=wa`)).threadId, M.m1);
    assert.equal((await json<{ threadId: number | null; system: boolean }>(`/messages/${M.m8}?workspace=wa`)).threadId, null, '허브 알림');
  });

  test('격리 · 거절 — 남의 워크스페이스 403 · DM 은 받는 쪽에서도 · 없는 번호 404 · 번호 · workspace 없으면 400', async () => {
    assert.equal((await get(`/messages/${M.m10}?workspace=wa`)).statusCode, 403);
    assert.equal((await get(`/messages/${M.m6}?workspace=wa`)).statusCode, 200);
    assert.equal((await get('/messages/999999?workspace=wa')).statusCode, 404);
    assert.equal((await get('/messages/abc?workspace=wa')).statusCode, 400);
    assert.equal((await get(`/messages/${M.m1}`)).statusCode, 400);
    assert.equal((await get(`/threads/${M.m10}?workspace=wa`)).statusCode, 403);
    assert.equal((await get(`/threads/${M.m8}?workspace=wa`)).statusCode, 404, '허브 알림은 줄기가 아니다');
  });

  test('줄기 — 목록과 같은 묶기 · 본문 · 앞 날 답 대상', async () => {
    const t = await json<{ thread: { id: number; messageIds: number[] }; messages: Array<{ id: number; content: string }>; before: Array<{ id: number }>; date: string }>(`/threads/${M.m2}?workspace=wa`);
    assert.equal(t.date, '2026-10-01');
    assert.equal(t.thread.id, M.m1);
    assert.deepEqual(t.messages.map((m) => m.id), [M.m1, M.m2, M.m3]);
    assert.ok(t.messages.every((m) => m.content.startsWith(MARK)));
    const t4 = await json<{ before: Array<{ id: number }>; messages: Array<{ id: number }> }>(`/threads/${M.m12}?workspace=wa`);
    assert.deepEqual(t4.before.map((m) => m.id), [M.m0]);
    assert.deepEqual(t4.messages.map((m) => m.id), [M.m11, M.m12]);
  });

  test('세션 열람 기록 — 본문 둘은 적고 목록 셋은 안 적는다', async () => {
    const reads = () => (sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'read' ORDER BY id").all() as { detail: string }[]).map((r) => r.detail);
    const g = (url: string) => gated.inject({ method: 'GET', url, remoteAddress: '192.0.2.110', headers: { cookie } });
    for (const url of ['/workspaces/wa/now', '/workspaces/wa/threads', '/workspaces/wa/history']) assert.equal((await g(url)).statusCode, 200, url);
    assert.deepEqual(reads(), []);
    assert.equal((await g(`/messages/${M.m1}?workspace=wa`)).statusCode, 200);
    assert.equal((await g(`/threads/${M.m1}?workspace=wa`)).statusCode, 200);
    assert.deepEqual(reads(), [`GET /messages/:id id=${M.m1} workspace=wa`, `GET /threads/:id id=${M.m1} workspace=wa`]);
    assert.equal((await gated.inject({ method: 'GET', url: '/workspaces/wa/now', remoteAddress: '192.0.2.110' })).statusCode, 401, '세션 없으면 닫힌다');
  });
});
