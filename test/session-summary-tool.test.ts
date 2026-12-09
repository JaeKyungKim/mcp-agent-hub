// get_session_summary(⑧) — 계약을 고정한다:
//   ① 옛 칸은 값 · 순서 그대로(옛 계산 = created_at 순 · 최근 last_n 안의 수와 대조) · totals 는 맨 끝에 덧붙음
//   ② totals = 전체 수 — 미읽이 last_n 보다 많아도(옛 pending_count 는 n 에서 막힌다)
//   ③ since — 그 시각 뒤 수 · 오프셋 꼴 · 못 읽으면 since_invalid(아무것도 안 함)
//   ④ 읽기 전용 — 조회 대상(남일 수 있다)을 online 으로 만들지 않는다(touchAgent 없음 · 소유자 E2)
//   ⑤ 호출 동안 messages · 에이전트별로 도는 문장은 전부 색인 · rowid 로 찾는다(보낸 목록이 created_at 정렬로 다 읽지 않는다)
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { db, sqlite } from '../src/db';
import { agents, messageTargets, messages, projects, workspaces } from '../src/db/schema';
import { registerGetSessionSummary } from '../src/tools/get-session-summary';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerGetSessionSummary]);
const WS = 'sst-ws';
const A = 'sst-a';
const B = 'sst-b';
const SEEN = '2026-10-01T00:00:00.000Z';
const T0 = Date.UTC(2026, 9, 18, 0, 0, 0);
const at = (k: number) => new Date(T0 + k * 60_000).toISOString();

test('데이터 — A 가 25 건 보냄 · A 가 35 건 받음(앞 5 건 읽음 · 뒤 30 건 미읽) · B 도 섞임', () => {
  db.insert(workspaces).values({ id: WS, name: 'sst' }).run();
  db.insert(projects).values({ id: 'sst-p', workspaceId: WS, name: 'p' }).run();
  for (const a of [A, B]) db.insert(agents).values({ id: a, projectId: 'sst-p', workspaceId: WS, status: 'offline', lastSeen: SEEN }).run();
  let k = 0;
  for (let i = 0; i < 25; i++) {
    const id = 1000 + k;
    db.insert(messages).values({ id, fromAgentId: A, workspaceId: WS, content: `보낸 ${i} ` + '가'.repeat(100), type: 'notify', createdAt: at(k++) }).run();
    db.insert(messageTargets).values({ messageId: id, toAgentId: B, status: 'read' }).run();
  }
  for (let i = 0; i < 35; i++) {
    const id = 1000 + k;
    db.insert(messages).values({ id, fromAgentId: B, workspaceId: WS, content: `받은 ${i}`, type: 'notify', createdAt: at(k++) }).run();
    db.insert(messageTargets).values({ messageId: id, toAgentId: A, status: i < 5 ? 'read' : 'pending' }).run();
  }
});

/** 옛 계산(⑧ 전 코드 그대로 — created_at 순) */
function oldView(agent: string, n: number) {
  const sent = sqlite.prepare('SELECT id, type, content, created_at AS createdAt FROM messages WHERE from_agent_id = ? ORDER BY created_at DESC LIMIT ?').all(agent, n) as Array<{ id: number; type: string; content: string; createdAt: string }>;
  const recv = sqlite.prepare('SELECT message_id AS messageId, status FROM message_targets WHERE to_agent_id = ? ORDER BY id DESC LIMIT ?').all(agent, n) as Array<{ messageId: number; status: string }>;
  const a = sqlite.prepare('SELECT workspace_id AS ws, role, session_id AS sid FROM agents WHERE id = ?').get(agent) as { ws: string; role: string; sid: string | null };
  const pending = recv.filter((t) => t.status === 'pending').length;
  const ids = [...sent.map((m) => m.id), ...recv.map((t) => t.messageId)];
  return {
    agent_id: agent, workspace: a.ws, role: a.role, session_id: a.sid,
    last_msg_id: ids.length ? Math.max(...ids) : null,
    pending_count: pending, sent_count: sent.length, received_count: recv.length,
    summary: [`에이전트: ${agent}`, `워크스페이스: ${a.ws}`, `역할: ${a.role}`, `세션 ID: ${a.sid}`, '', `=== 발신 메시지 (최근 ${sent.length}건) ===`,
      ...sent.slice(0, 10).map((m) => `[${m.createdAt}] (${m.type}) ${m.content?.substring(0, 80)}${(m.content?.length ?? 0) > 80 ? '...' : ''}`), '', `=== 수신 대기 (pending): ${pending}건 ===`].join('\n'),
  };
}

test('① 옛 칸은 값 · 순서 그대로 · totals 는 맨 끝', async () => {
  for (const [agent, n] of [[A, 20], [A, 5], [B, 20], [B, 200]] as const) {
    const r = await call('get_session_summary', { agent_id: agent, last_n: n });
    const { totals, ...rest } = r;
    assert.ok(totals, JSON.stringify(r).slice(0, 200));
    assert.deepEqual(rest, oldView(agent, n), `${agent} n=${n}`);
    assert.deepEqual(Object.keys(r), [...Object.keys(oldView(agent, n)), 'totals']);
  }
});

test('② totals = 전체 수 — 미읽 30 건이 옛 pending_count(n=20 에서 막힘)와 다르다', async () => {
  const r = await call('get_session_summary', { agent_id: A, last_n: 20 });
  assert.equal(r.pending_count, 20);
  assert.deepEqual(r.totals, { sent: 25, received: 35, pending: 30 });
  assert.deepEqual((await call('get_session_summary', { agent_id: B, last_n: 20 })).totals, { sent: 35, received: 25, pending: 0 });
});

test('③ since — 그 시각 뒤 수 · 오프셋 꼴 · 못 읽으면 since_invalid', async () => {
  // k = 30 부터(A 가 보낸 것은 다 앞 · 받은 것은 k 25~59 중 30~59 = 30 건)
  const r = await call('get_session_summary', { agent_id: A, since: at(30) });
  assert.deepEqual(r.totals, { sent: 25, received: 35, pending: 30, since: at(30), from_msg_id: 1030, sent_since: 0, received_since: 30 });
  const kst = new Date(T0 + 30 * 60_000 + 9 * 3600_000).toISOString().replace('Z', '+09:00').replace('.000', '');
  assert.equal((await call('get_session_summary', { agent_id: A, since: kst })).totals.received_since, 30, kst);
  const late = await call('get_session_summary', { agent_id: A, since: '2099-01-01T00:00:00Z' });
  assert.deepEqual([late.totals.from_msg_id, late.totals.sent_since, late.totals.received_since], [null, 0, 0]);
  assert.equal((await call('get_session_summary', { agent_id: A, since: '어제' })).error, 'since_invalid');
});

test('④ 읽기 전용 — 조회 대상의 status · last_seen 이 그대로', async () => {
  for (const agent of [A, B]) {
    await call('get_session_summary', { agent_id: agent, since: at(0) });
    const row = sqlite.prepare('SELECT status, last_seen AS lastSeen FROM agents WHERE id = ?').get(agent) as { status: string; lastSeen: string };
    assert.deepEqual(row, { status: 'offline', lastSeen: SEEN }, agent);
  }
});

test('⑤ 호출 동안 messages · 에이전트별 문장은 전부 색인 · rowid 로 찾는다', async () => {
  const seen: string[] = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
    seen.push(source);
    return original.call(sqlite, source);
  } as unknown as typeof sqlite.prepare;
  try {
    await call('get_session_summary', { agent_id: A, last_n: 20, since: at(30) });
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
  const checked = [...new Set(seen)].filter((s) => /\bmessages\b/i.test(s) || /_agent_id"?\s*=\s*\?/i.test(s));
  assert.ok(checked.some((s) => /order by "messages"\."id" desc/i.test(s)), `보낸 목록 문장이 기록되지 않음:\n${checked.join('\n')}`);
  assert.ok(checked.some((s) => /COUNT\(\*\) AS n FROM messages WHERE from_agent_id = \? AND id >= \?/.test(s)), 'since 수 문장이 기록되지 않음');
  // 임시 정렬(USE TEMP B-TREE) 금지는 본문이 실린 messages 를 읽는 문장에만 — 받은 목록(message_targets · ORDER BY id)의
  // 임시 정렬은 옛 동작이고 작은 행만 읽는다(없애려면 (to_agent_id, id) 색인 = 마이그레이션 · 이번 범위 밖).
  for (const source of checked) {
    const n = (source.match(/\?/g) ?? []).length;
    const plan = (sqlite.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array(n).fill(1)) as Array<{ detail: string }>).map((p) => p.detail);
    const lookups = plan.filter((d) => (/\bmessages\b/i.test(source) ? /^(SCAN|SEARCH|USE TEMP)\b/ : /^(SCAN|SEARCH)\b/).test(d));
    assert.ok(lookups.length > 0, `실행 계획이 비었다: ${source}`);
    for (const d of lookups) assert.match(d, /^SEARCH\b.*\bUSING (COVERING INDEX|INDEX|INTEGER PRIMARY KEY)\b/, `${source}\n  → ${plan.join(' | ')}`);
  }
});
