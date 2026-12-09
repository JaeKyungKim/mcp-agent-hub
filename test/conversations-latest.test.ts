// GET /agents/:id/conversations — 본문은 실을 n 건만(리포트 #2211 메시지-6 · 묶음 K · 2026-11-14 · src/messaging/CLAUDE.md).
//   옛 판: 보낸 것 · 받은 것 **전부**를 본문째 읽어 합친 뒤 자르고 셌다(1,500건 에이전트 = 수 MB 를 읽고 200 건만 실었다 · 304 가 아니면 매번).
//   이제 번호만 모아(덮는 색인 · 본문 0) 세고(total) 남길 번호(최신 n)의 본문만 읽는다.
//   ① 같은 응답 — 옛 처리기 그대로(이 파일의 oldConversations)와 limit 여럿 · 에이전트 여럿에서 바이트까지(본문 JSON)
//      (보낸 것 · 받은 것 · 자기에게 · 여러 대상 · 같은 메시지에 두 줄 · 받는 쪽 message_id 없음 · 다른 워크스페이스 DM · 허브 알림)
//   ② 비용 — 본문 칸을 읽는 문장이 돌려준 줄 = 실는 수 이하(옛 판 = 그 에이전트 메시지 전부)
//   ③ 번호 모으기 = 덮는 색인 · rowid(본문을 표에서 읽지 않는다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { eq, inArray } from 'drizzle-orm';

import { db, sqlite } from '../src/db';
import { messages, messageTargets, agents } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { normalizeTimestamps } from '../src/api/helpers';
import { nonNull } from '../src/util/nonNull';

let app: FastifyInstance;
const A = 'kv-p-a';
const B = 'kv-p-b';
const C = 'kx-p-c';
const LONE = 'kv-p-lone'; // 메시지 0
let seq = 0;

function msg(o: { from?: string; sys?: string; ws: string | null; to: Array<string | null>; long?: boolean; direct?: boolean }): number {
  seq++;
  const id = Number(
    sqlite
      .prepare('INSERT INTO messages (from_agent_id, workspace_id, content, type, ref_msg_id, is_direct, created_at, from_system) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
      .run(o.from ?? null, o.ws, `본문 ${seq} ${'가'.repeat(o.long ? 6000 : 20)}`, seq % 5 === 0 ? 'question' : 'notify', o.direct || o.sys ? 1 : 0, new Date(Date.UTC(2026, 9, 1, 0, 0, seq)).toISOString().replace('T', ' ').slice(0, 19), o.sys ?? null).lastInsertRowid,
  );
  for (const t of o.to) sqlite.prepare("INSERT INTO message_targets (message_id, to_agent_id, status, read_at) VALUES (?, ?, ?, ?)").run(id, t, seq % 3 ? 'read' : 'pending', seq % 3 ? '2026-10-02 00:00:00' : null);
  return id;
}

before(async () => {
  const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
  for (const w of ['kv', 'kx']) run('INSERT INTO workspaces (id, name) VALUES (?, ?)', w, w);
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('p', 'kv', 'p'), ('px', 'kx', 'px')");
  for (const [id, ws, p] of [[A, 'kv', 'p'], [B, 'kv', 'p'], [C, 'kx', 'px'], [LONE, 'kv', 'p']])
    run("INSERT INTO agents (id, project_id, workspace_id, status, last_seen, registered_at) VALUES (?, ?, ?, 'online', '2026-10-01 00:00:00', '2026-10-01 00:00:00')", id, p, ws);
  for (let i = 0; i < 120; i++) {
    msg({ from: A, ws: 'kv', to: [B], long: i % 4 === 0 });
    if (i % 2 === 0) msg({ from: B, ws: 'kv', to: [A], long: i % 6 === 0 });
    if (i % 10 === 0) msg({ from: A, ws: 'kv', to: [A] }); // 자기에게
    if (i % 15 === 0) msg({ from: A, ws: 'kv', to: [B, C], direct: true }); // 여러 대상(DM)
    if (i % 12 === 0) msg({ from: C, ws: 'kx', to: [A], direct: true }); // 다른 워크스페이스에서 온 DM
    if (i % 20 === 0) msg({ sys: 'hub:tools', ws: null, to: [A] }); // 허브 알림
    if (i % 30 === 0) msg({ from: B, ws: 'kv', to: [A, A] }); // 같은 메시지에 두 줄
    if (i % 40 === 0) msg({ from: B, ws: 'kv', to: [null] }); // 받는 쪽 message_id 는 있고 to 가 없음
  }
  // 받는 쪽 행의 message_id 가 없는 줄(옛 판은 nonNull 로 뺐다)
  run("INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (NULL, ?, 'pending')", A);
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

/** 옛 처리기 그대로(바꾸기 전 routes/agents.ts 의 conversations 몸통 — 404 · 변경 토큰 뒤) — 응답 = preSerialization 의 normalizeTimestamps 를 지난 꼴 */
function oldConversations(id: string, limit: string | undefined) {
  const agent = db.select().from(agents).where(eq(agents.id, id)).get()!;
  const n = Math.min(Number(limit) || 200, 500);
  const sentRows = db.select().from(messages).where(eq(messages.fromAgentId, id)).all();
  const targetMatches = db.select({ messageId: messageTargets.messageId }).from(messageTargets).where(eq(messageTargets.toAgentId, id)).all();
  const recvIds = nonNull(targetMatches.map((t) => t.messageId));
  const recvRows = recvIds.length > 0 ? db.select().from(messages).where(inArray(messages.id, recvIds)).all() : [];
  const byId = new Map<number, (typeof sentRows)[number]>();
  for (const m of [...sentRows, ...recvRows]) byId.set(m.id, m);
  const total = byId.size;
  const merged = Array.from(byId.values()).sort((a, b) => a.id - b.id).slice(-n);
  const allMsgIds = merged.map((m) => m.id);
  const allTargets = allMsgIds.length > 0 ? db.select().from(messageTargets).where(inArray(messageTargets.messageId, allMsgIds)).all() : [];
  const targetsByMsg = new Map<number, typeof allTargets>();
  for (const t of allTargets) {
    if (t.messageId === null) continue;
    const arr = targetsByMsg.get(t.messageId) ?? [];
    arr.push(t);
    targetsByMsg.set(t.messageId, arr);
  }
  const body = {
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    count: merged.length,
    total,
    limit: n,
    truncated: total > merged.length,
    messages: merged.map((m) => ({
      id: m.id,
      fromAgentId: m.fromAgentId ?? m.fromSystem,
      fromSystem: m.fromSystem,
      workspaceId: m.workspaceId,
      content: m.content,
      type: m.type,
      refMsgId: m.refMsgId,
      isDirect: m.isDirect,
      createdAt: m.createdAt,
      targets: (targetsByMsg.get(m.id) ?? []).map((t) => ({ toAgentId: t.toAgentId, status: t.status, readAt: t.readAt })),
      direction: m.fromAgentId === id ? 'out' : 'in',
    })),
  };
  return JSON.stringify(normalizeTimestamps(body));
}

const LIMITS = [undefined, '1', '5', '150', '200', '500', '9999', '0', '-3', '2.5', 'abc'];
const url = (id: string, limit: string | undefined) => `/agents/${id}/conversations${limit === undefined ? '' : `?limit=${encodeURIComponent(limit)}`}`;

/** 이 동안 준비한 문장마다 돌려준 줄 수 */
async function readsDuring(fn: () => Promise<unknown>): Promise<Array<{ source: string; rows: number }>> {
  const seen: Array<{ source: string; rows: number }> = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
    const st = original.call(sqlite, source);
    const rec = { source, rows: 0 };
    seen.push(rec);
    const all = st.all.bind(st) as (...a: unknown[]) => unknown[];
    const get = st.get.bind(st) as (...a: unknown[]) => unknown;
    (st as unknown as { all: typeof all }).all = (...a: unknown[]) => {
      const r = all(...a);
      rec.rows += r.length;
      return r;
    };
    (st as unknown as { get: typeof get }).get = (...a: unknown[]) => {
      const r = get(...a);
      if (r !== undefined) rec.rows += 1;
      return r;
    };
    return st;
  } as unknown as typeof sqlite.prepare;
  try {
    await fn();
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
  return seen;
}

describe('① 같은 응답 — 옛 처리기와 바이트까지', () => {
  test('에이전트 넷 × limit 열하나(기본 · 경계 · 상한 넘음 · 0 · 음수 · 소수 · 글자) — 본문 JSON 이 같다', async () => {
    let cases = 0;
    for (const id of [A, B, C, LONE]) {
      for (const limit of LIMITS) {
        const res = await app.inject({ method: 'GET', url: url(id, limit) });
        assert.equal(res.statusCode, 200, `${id} ${limit}`);
        assert.equal(res.body, oldConversations(id, limit), `${id} · limit=${limit}`);
        cases++;
      }
    }
    const a = (await app.inject({ method: 'GET', url: url(A, '9999') })).json() as { total: number; count: number };
    assert.ok(cases === 44 && a.total > 200 && a.count === Math.min(a.total, 500), `대조가 헛돌았다(${cases} · total ${a.total} · count ${a.count})`);
  });
});

describe('② 비용 — 본문은 실을 줄만 읽는다', () => {
  test('limit=5 — 본문 칸을 읽는 문장이 돌려준 줄 ≤ 5(옛 판 = 그 에이전트의 보낸 것 · 받은 것 전부)', async () => {
    const reads = await readsDuring(() => app.inject({ method: 'GET', url: url(A, '5') }));
    const body = reads.filter((r) => /\bcontent\b/.test(r.source) && /\bmessages\b/.test(r.source));
    assert.ok(body.length >= 1, '본문을 읽는 문장을 못 봤다(기록이 헛돌았다)');
    const rows = body.reduce((s, r) => s + r.rows, 0);
    assert.ok(rows <= 5, `본문 칸을 ${rows}줄 읽었다 — 실을 5 건만 읽어야 한다`);
    const res = (await app.inject({ method: 'GET', url: url(A, '5') })).json() as { total: number; count: number };
    assert.equal(res.count, 5);
    assert.ok(res.total > 200, `total = 전체 수(${res.total})`);
  });
});

describe('③ 번호 모으기 — 덮는 색인 · rowid', () => {
  test('번호를 모으는 문장은 본문을 표에서 읽지 않는다(COVERING INDEX · INTEGER PRIMARY KEY)', async () => {
    const reads = await readsDuring(() => app.inject({ method: 'GET', url: url(A, '5') }));
    const idOnly = reads.filter((r) => /\bmessages\b/.test(r.source) && !/\bcontent\b/.test(r.source) && !/write_gen/.test(r.source) && !/"agents"/.test(r.source));
    assert.ok(idOnly.length >= 2, `번호 문장을 ${idOnly.length}개 봤다 — 보낸 것 · 받은 것 둘`);
    for (const r of idOnly) {
      const plan = (sqlite.prepare(`EXPLAIN QUERY PLAN ${r.source}`).all(...Array((r.source.match(/\?/g) ?? []).length).fill(A)) as Array<{ detail: string }>).map((p) => p.detail);
      assert.ok(!plan.some((d) => /^SCAN /.test(d)), `훑는다: ${r.source} → ${plan.join(' | ')}`);
      for (const d of plan.filter((x) => / messages\b/.test(x) || / m\b/.test(x)))
        assert.match(d, /COVERING INDEX|INTEGER PRIMARY KEY/, `${r.source} → ${d}`);
    }
  });
});
