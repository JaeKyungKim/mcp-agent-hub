// messages.workspace_id 색인(drizzle/0034 · B9 · 2026-10-21) — `GET /workspaces/summary` 의 마지막 메시지 시각을 전량 스캔
// 대신 색인으로 찾게 하면서, 같은 색인이 Flow 탭의 `GET /messages?workspace=` 를 느리게 하지 않는가를 고정한다.
//   ① /messages?workspace= — idx_messages_workspace_id 를 거꾸로 걸어 채운다(정렬 임시 B-tree 없음).
//      (workspace_id, created_at) 색인이면 플래너가 그것을 골라 그 워크스페이스 행을 다 읽고 따로 정렬한다
//      — 라이브 사본 team_a 1.47 → 118ms(drizzle/0034 머리).
//   ② /workspaces/summary 의 lastMessageAt 이 옛 질의(MAX(created_at) GROUP BY — 이 파일에 옮겨 둠)와 같다 · 모서리
//      (메시지 없음 · 마지막 행의 created_at 이 '' · NULL · 전부 '' · 워크스페이스 없는 허브 알림)
//   ②-b 뜻 = 마지막으로 들어온 메시지(id 가 가장 큰 것)의 시각 — created_at 이 id 순서를 거스를 때만 옛 답과 갈린다
//   ③ 그 요청이 messages 를 읽는 문장은 모든 단계가 색인 · rowid 로 찾는다(전량 스캔이 돌아오면 빨개진다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';

let app: FastifyInstance;
// a · b = 보통 · c = 메시지 없음 · d = 마지막 행 created_at '' · e = 마지막 행 NULL · f = 전부 '' · g = id 순서를 거스르는 시각
const WS = ['ws-a', 'ws-b', 'ws-c', 'ws-d', 'ws-e', 'ws-f', 'ws-g'];

let clock = 0;
function msg(ws: string | null, createdAt?: string | null): number {
  clock += 1;
  const at =
    createdAt === undefined
      ? new Date(Date.UTC(2026, 9, 21, 0, 0, clock)).toISOString()
      : createdAt;
  return Number(
    sqlite
      .prepare(
        'INSERT INTO messages (from_agent_id, workspace_id, content, created_at) VALUES (NULL, ?, ?, ?)',
      )
      .run(ws, `본문 ${clock}`, at).lastInsertRowid,
  );
}

before(async () => {
  for (const id of WS)
    sqlite.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').run(id, id);
  for (let k = 0; k < 30; k++) msg(WS[k % 2]);
  msg('ws-d');
  msg('ws-d', '');
  msg('ws-e');
  msg('ws-e', null);
  msg('ws-f', '');
  msg('ws-g', '2026-10-21T09:00:00.000Z');
  msg('ws-g', '2026-10-21T08:00:00.000Z'); // 나중에 들어왔는데 시각이 앞선다(시계가 거꾸로 간 꼴)
  msg('ws-a'); // a 의 마지막 = 맨 끝 행
  msg(null); // 허브 알림 꼴(워크스페이스 없음) — 어느 워크스페이스에도 안 센다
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

/** 요청 하나가 준비한 SQL 을 모은다(drizzle 도 sqlite.prepare 를 지난다). */
async function preparedDuring(url: string): Promise<string[]> {
  const seen: string[] = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (
    this: unknown,
    source: string,
  ) {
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

function planOf(source: string): string[] {
  const n = (source.match(/\?/g) ?? []).length;
  return (
    sqlite.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array(n).fill('ws-a')) as Array<{
      detail: string;
    }>
  ).map((p) => p.detail);
}

test('① /messages?workspace= 는 idx_messages_workspace_id 를 거꾸로 걸어 채운다 — 정렬 임시 B-tree 없음', async () => {
  const idx = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'messages'")
    .all() as Array<{
    name: string;
  }>;
  assert.ok(
    idx.some((r) => r.name === 'idx_messages_workspace_id'),
    `색인이 없다: ${idx.map((r) => r.name).join(', ')}`,
  );
  const stmts = (await preparedDuring('/messages?workspace=ws-a&limit=5')).filter((s) =>
    /from "messages" where "messages"\."workspace_id" = \?/i.test(s),
  );
  assert.equal(stmts.length, 1, '워크스페이스로 거른 messages 문장이 기록되지 않음');
  const plan = planOf(stmts[0]);
  assert.ok(
    plan.some((d) =>
      /^SEARCH messages USING (COVERING )?INDEX idx_messages_workspace_id \(workspace_id=\?\)/.test(
        d,
      ),
    ),
    `색인으로 안 찾는다: ${plan.join(' | ')}`,
  );
  assert.ok(!plan.some((d) => /TEMP B-TREE/.test(d)), `따로 정렬한다: ${plan.join(' | ')}`);
});

interface SummaryRow {
  id: string;
  lastMessageAt: string | null;
}
async function summary(): Promise<Map<string, string | null>> {
  const res = await app.inject({ method: 'GET', url: '/workspaces/summary' });
  assert.equal(res.statusCode, 200);
  return new Map((res.json() as SummaryRow[]).map((r) => [r.id, r.lastMessageAt]));
}

/** 옛 질의 그대로(B9 전 src/api/routes/workspaces.ts) — 비어 있는 값은 칸을 안 채웠다. */
function oldAnswer(): Map<string, string> {
  const rows = sqlite
    .prepare(
      'SELECT workspace_id AS ws, MAX(created_at) AS last FROM messages GROUP BY workspace_id',
    )
    .all() as Array<{ ws: string | null; last: string | null }>;
  const out = new Map<string, string>();
  for (const r of rows) if (r.ws && r.last) out.set(r.ws, r.last);
  return out;
}

test("② lastMessageAt 이 옛 질의와 같다 — 메시지 없음 · 마지막 행 created_at 이 '' · NULL · 전부 '' · 워크스페이스 없는 알림", async () => {
  const got = await summary();
  const old = oldAnswer();
  for (const ws of WS.filter((w) => w !== 'ws-g')) {
    assert.equal(got.get(ws), old.get(ws) ?? null, ws);
  }
  // 옛 답을 옮기다 틀려도 같이 틀리지 않게 — 기대값으로도
  assert.equal(got.get('ws-c'), null, '메시지 없음');
  assert.equal(got.get('ws-f'), null, '전부 빈 시각');
  const at = (sql: string, ...p: unknown[]) => (sqlite.prepare(sql).get(...p) as { v: string }).v;
  assert.equal(
    got.get('ws-a'),
    at("SELECT created_at v FROM messages WHERE workspace_id = 'ws-a' ORDER BY id DESC LIMIT 1"),
  );
  assert.equal(
    got.get('ws-d'),
    at(
      "SELECT created_at v FROM messages WHERE workspace_id = 'ws-d' AND created_at <> '' ORDER BY id DESC LIMIT 1",
    ),
    '마지막 행이 비면 그 워크스페이스만 되묻는다',
  );
  assert.equal(
    got.get('ws-e'),
    at(
      "SELECT created_at v FROM messages WHERE workspace_id = 'ws-e' AND created_at IS NOT NULL ORDER BY id DESC LIMIT 1",
    ),
  );
  assert.equal(got.size, WS.length, '워크스페이스 표의 줄마다 하나');
});

test('②-b 뜻 = 마지막으로 들어온 메시지(id 가 가장 큰 것)의 시각 — 시각이 id 순서를 거스르면 옛 MAX(created_at) 와 갈린다', async () => {
  const got = await summary();
  assert.equal(got.get('ws-g'), '2026-10-21T08:00:00.000Z');
  assert.equal(
    oldAnswer().get('ws-g'),
    '2026-10-21T09:00:00.000Z',
    '옛 질의는 가장 늦은 시각 글자',
  );
});

test('③ /workspaces/summary 가 messages 를 읽는 문장은 모든 단계가 색인 · rowid 로 찾는다(실행 계획)', async () => {
  const stmts = (await preparedDuring('/workspaces/summary')).filter((s) =>
    /\bmessages\b/i.test(s),
  );
  // 기록기가 빈손이면 이 시험은 아무것도 안 본 것이다 — 세 문장(MAX(id) · 고른 행 · 되묻기)이 다 지나갔는지
  for (const [what, re] of [
    ['워크스페이스마다 MAX(id)', /max\("id"\)/i],
    ['고른 행 읽기', /"id" in \(/i],
    ['되묻기(그 워크스페이스로 좁힌 MAX(created_at))', /max\("created_at"\)/i],
  ] as const) {
    assert.ok(
      stmts.some((s) => re.test(s)),
      `${what} 문장이 기록되지 않음:\n${stmts.join('\n')}`,
    );
  }
  for (const s of stmts) {
    const plan = planOf(s);
    const lookups = plan.filter((d) => /^(SCAN|SEARCH)\b/.test(d));
    assert.ok(lookups.length > 0, `실행 계획이 비었다: ${s}`);
    assert.ok(
      lookups.every((d) =>
        /^SEARCH\b.*\bUSING (COVERING INDEX|INDEX|INTEGER PRIMARY KEY)\b/.test(d),
      ),
      `색인으로 안 찾는다: ${s}\n  → ${plan.join(' | ')}`,
    );
    assert.ok(
      !plan.some((d) => /TEMP B-TREE/.test(d)),
      `임시 B-tree: ${s}\n  → ${plan.join(' | ')}`,
    );
  }
});
