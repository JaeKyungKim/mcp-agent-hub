// `GET /agents` 의 마지막 메시지 칸(lastMessageAt·Direction·Type·Status) — 전량 스캔을 색인 탐색으로 바꾼 뒤에도
// **옛 답과 같은가**, 그리고 **messages 를 다시 전량 훑지 않는가**를 고정한다(2026-10-07 · 근거·규칙은
// src/messaging/last-message.ts 머리).
//   ① 옛 알고리즘(전량 스캔 — 이 파일에 그대로 옮겨 둔 것)과 에이전트마다 같은 답 · 일부러 만든 모서리 전부
//   ② 모서리를 하나씩 기대값으로도 못박는다 — 옛 알고리즘을 옮기다 틀려도 같이 틀리지 않게
//   ③ 요청 동안 준비된 SQL 중 messages 를 읽는 문장은 실행 계획에 SCAN 이 없다(전량 스캔이 돌아오면 빨개진다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { lastMessageByAgent } from '../src/messaging/last-message';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);

const WS = 'lm';
const WS2 = 'lm2';
const A = (laptop: string, ws = WS, project = 'p') => `${ws}-${project}-${laptop}`;

let app: FastifyInstance;
let clock = 0;
/** 메시지 한 건 + 수신 행들. created_at 을 직접 준다 — NULL·'' 모서리를 만들려고. */
function msg(
  from: string,
  to: Array<{ id: string; status?: string }>,
  opts: { type?: string; createdAt?: string | null; ws?: string } = {},
): number {
  clock += 1;
  const createdAt =
    opts.createdAt === undefined
      ? new Date(Date.UTC(2026, 9, 7, 0, 0, clock)).toISOString()
      : opts.createdAt;
  const id = Number(
    sqlite
      .prepare(
        'INSERT INTO messages (from_agent_id, workspace_id, content, type, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(from, opts.ws ?? WS, `본문 ${clock}`, opts.type ?? 'notify', createdAt).lastInsertRowid,
  );
  for (const t of to) {
    sqlite
      .prepare('INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, ?)')
      .run(id, t.id, t.status ?? 'pending');
  }
  return id;
}

const m: Record<string, number> = {};
before(async () => {
  const regs: Array<[string, string, string]> = [
    ...'abcdefghijklmq'.split('').map((l) => [WS, 'p', l] as [string, string, string]),
    [WS, 'r', 'z'],
    [WS2, 'p', 'n'],
    [WS2, 'p', 'o'],
  ];
  for (const [workspace, project, laptop] of regs) {
    const r = await call('register_agent', { workspace, project, laptop });
    assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
  }

  m.m1 = msg(A('a'), [{ id: A('b') }]);
  m.m2 = msg(A('b'), [{ id: A('a') }], { type: 'question' }); // a: 받은 게 더 최근
  m.m3 = msg(A('c'), [{ id: A('d'), status: 'read' }]);
  m.m4 = msg(A('c'), [{ id: A('c'), status: 'replied' }], { type: 'answer' }); // 자기에게 — 동률은 out
  m.m5 = msg(A('e'), [{ id: A('f'), status: 'read' }]);
  m.m6 = msg(A('e'), [{ id: A('f') }], { type: 'context', createdAt: null }); // 가장 큰 id 인데 후보가 아니다
  m.m7 = msg(A('g'), [{ id: A('h') }]);
  m.m8 = msg(A('g'), [{ id: A('h') }], { type: 'question', createdAt: '' }); // '' 도 후보가 아니다
  m.m9 = msg(A('j'), [{ id: A('i') }]);
  // 끊긴 참조 — 없는 메시지를 가리키는 수신 행(FK 를 끄고만 만들 수 있다 · apply-sql 이 FK OFF 로 돈다)
  sqlite.pragma('foreign_keys = OFF');
  sqlite
    .prepare('INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, ?)')
    .run(999_999, A('i'), 'pending');
  sqlite.pragma('foreign_keys = ON');
  m.m10 = msg(A('j'), [{ id: A('k') }], { type: 'answer' });
  sqlite
    .prepare('INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (NULL, ?, ?)')
    .run(A('k'), 'pending'); // message_id 없는 행 — MAX 도 join 도 안 센다
  m.m11 = msg(A('q'), []); // 받는 이가 없다 — 상태는 pending 으로 본다(옛 코드의 `?? 'pending'`)
  m.m12 = msg(A('m'), [{ id: A('m') }]);
  sqlite.prepare("UPDATE agents SET status = 'deleted' WHERE id = ?").run(A('m'));
  m.m13 = msg(A('n', WS2), [{ id: A('o', WS2) }], { ws: WS2 });
  m.m14 = msg(A('n', WS2), [{ id: A('z', WS, 'r') }], { ws: WS2 }); // 다른 워크스페이스에서 온 것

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

interface AgentRow {
  id: string;
  lastMessageAt: string | null;
  lastMessageDirection: 'in' | 'out' | null;
  lastMessageType: string | null;
  lastMessageStatus: string | null;
}
const get = async (url: string): Promise<AgentRow[]> => {
  const res = await app.inject({ method: 'GET', url });
  assert.equal(res.statusCode, 200, `${url} → ${res.statusCode}`);
  return res.json();
};
const pick = (r: AgentRow | undefined) =>
  r && {
    at: r.lastMessageAt,
    dir: r.lastMessageDirection,
    type: r.lastMessageType,
    status: r.lastMessageStatus,
  };

/** 옛 알고리즘 그대로(src/api/routes/agents.ts · 2026-10-07 전) — 전량을 훑고, 응답 칸까지 만든다. */
function oldAnswer(agentId: string) {
  type Last = { id: number; createdAt: string; type: string | null; direction: 'in' | 'out' };
  const last = new Map<string, Last>();
  const sent = sqlite
    .prepare('SELECT id, from_agent_id fromAgentId, created_at createdAt, type FROM messages')
    .all() as Array<{
    id: number;
    fromAgentId: string | null;
    createdAt: string | null;
    type: string | null;
  }>;
  for (const x of sent) {
    if (!x.fromAgentId || !x.createdAt) continue;
    const cur = last.get(x.fromAgentId);
    if (!cur || x.id > cur.id)
      last.set(x.fromAgentId, { id: x.id, createdAt: x.createdAt, type: x.type, direction: 'out' });
  }
  const recv = sqlite
    .prepare(
      'SELECT m.id id, t.to_agent_id toAgentId, m.created_at createdAt, m.type type FROM message_targets t INNER JOIN messages m ON t.message_id = m.id',
    )
    .all() as Array<{
    id: number;
    toAgentId: string | null;
    createdAt: string | null;
    type: string | null;
  }>;
  for (const x of recv) {
    if (!x.toAgentId || !x.createdAt) continue;
    const cur = last.get(x.toAgentId);
    if (!cur || x.id > cur.id)
      last.set(x.toAgentId, { id: x.id, createdAt: x.createdAt, type: x.type, direction: 'in' });
  }
  const l = last.get(agentId);
  let status: string | null = null;
  if (l && l.direction === 'out') {
    const ss = (
      sqlite.prepare('SELECT status FROM message_targets WHERE message_id = ?').all(l.id) as Array<{
        status: string | null;
      }>
    ).map((s) => s.status ?? 'pending');
    status =
      ss.length === 0
        ? 'pending'
        : ss.some((s) => s === 'pending')
          ? 'pending'
          : ss.every((s) => s === 'replied')
            ? 'replied'
            : 'read';
  }
  return {
    at: l?.createdAt ?? null,
    dir: l?.direction ?? null,
    type: l?.type ?? null,
    status,
  };
}
const at = (id: number) =>
  (sqlite.prepare('SELECT created_at c FROM messages WHERE id = ?').get(id) as { c: string }).c;

describe('GET /agents — 마지막 메시지(색인 탐색) = 옛 답', () => {
  test('① 옛 알고리즘과 에이전트마다 같은 답 — 전체·워크스페이스·project 필터', async () => {
    for (const url of [
      '/agents',
      `/agents?workspace=${WS}`,
      `/agents?workspace=${WS}&project=r`,
      `/agents?workspace=${WS2}`,
    ]) {
      const rows = await get(url);
      assert.ok(rows.length > 0, `${url} 가 빈손 — 비교가 무의미`);
      for (const r of rows) assert.deepEqual(pick(r), oldAnswer(r.id), `${url} · ${r.id}`);
    }
  });

  test('② 모서리 하나씩 — 방향·동률·빈 시각·끊긴 참조·message_id 없는 행·받는 이 없음', async () => {
    const rows = new Map((await get('/agents')).map((r) => [r.id, r]));
    const want: Record<string, ReturnType<typeof pick>> = {
      [A('a')]: { at: at(m.m2), dir: 'in', type: 'question', status: null },
      [A('b')]: { at: at(m.m2), dir: 'out', type: 'question', status: 'pending' },
      [A('c')]: { at: at(m.m4), dir: 'out', type: 'answer', status: 'replied' }, // 자기에게 — out
      [A('d')]: { at: at(m.m3), dir: 'in', type: 'notify', status: null },
      [A('e')]: { at: at(m.m5), dir: 'out', type: 'notify', status: 'read' }, // m6(NULL) 건너뜀
      [A('f')]: { at: at(m.m5), dir: 'in', type: 'notify', status: null },
      [A('g')]: { at: at(m.m7), dir: 'out', type: 'notify', status: 'pending' }, // m8('') 건너뜀
      [A('h')]: { at: at(m.m7), dir: 'in', type: 'notify', status: null },
      [A('i')]: { at: at(m.m9), dir: 'in', type: 'notify', status: null }, // 999999 건너뜀
      [A('j')]: { at: at(m.m10), dir: 'out', type: 'answer', status: 'pending' },
      [A('k')]: { at: at(m.m10), dir: 'in', type: 'answer', status: null },
      [A('l')]: { at: null, dir: null, type: null, status: null },
      [A('q')]: { at: at(m.m11), dir: 'out', type: 'notify', status: 'pending' },
      [A('z', WS, 'r')]: { at: at(m.m14), dir: 'in', type: 'notify', status: null },
      [A('n', WS2)]: { at: at(m.m14), dir: 'out', type: 'notify', status: 'pending' },
      [A('o', WS2)]: { at: at(m.m13), dir: 'in', type: 'notify', status: null },
    };
    for (const [id, w] of Object.entries(want)) assert.deepEqual(pick(rows.get(id)), w, id);
    assert.equal(rows.has(A('m')), false, '삭제된 에이전트는 안 나온다');
    assert.equal(rows.size, Object.keys(want).length, '응답 에이전트 수');
  });

  test('② 함수 경계 — 빈 목록·없는 id 는 키가 없다', () => {
    assert.equal(lastMessageByAgent([]).size, 0);
    const r = lastMessageByAgent(['no-such-agent', A('l'), A('a')]);
    assert.deepEqual([...r.keys()], [A('a')]);
  });

  // ⚠️ "SCAN 이 없다" 만으로는 모자란다(돌연변이로 확인) — 색인을 못 쓰는 `MAX(id) … WHERE <식>` 을 SQLite 는
  // `SEARCH messages`(USING 없음)로 찍는다. rowid 를 위에서부터 걸어 내려가며 첫 일치에서 멈추는 최적화라, 메시지가
  // 없는 에이전트마다 표를 끝까지 훑는다. 그래서 **모든 단계가 색인이나 rowid 로 찾는지**를 본다.
  test('③ messages 를 읽는 문장·에이전트마다 도는 문장은 전부 색인으로 찾는다(실행 계획)', async () => {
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
      await get('/agents');
      await get(`/agents?workspace=${WS}`);
    } finally {
      delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
    }
    // 본문이 실린 messages 를 읽는 문장 + 에이전트마다 도는 문장(agent id 를 `=` 로 받는다 — 에이전트 수만큼 돈다).
    // 요청당 한 번인 집계(미읽 수의 group by · 보낸 메시지 상태의 IN)는 message_targets 만 읽어 싸다 — 대상 밖.
    const checked = [...new Set(seen)].filter(
      (s) => /\bmessages\b/i.test(s) || /_agent_id"\s*=\s*\?/i.test(s),
    );
    // 기록기가 빈손이면 이 테스트는 아무것도 안 본 것이다 — 두 MAX·고른 행 읽기·되묻기(join)까지 지나갔는지 본다
    for (const [what, re] of [
      ['보낸 쪽 MAX', /max\([^)]*"id"\)/i],
      ['받은 쪽 MAX', /max\([^)]*"message_id"\)/i],
      ['고른 행 읽기', /"id" in \(/i],
      ['되묻기(그 에이전트로 좁힌 join)', /inner join/i],
    ] as const) {
      assert.ok(
        checked.some((s) => re.test(s)),
        `${what} 문장이 기록되지 않음`,
      );
    }
    for (const source of checked) {
      const n = (source.match(/\?/g) ?? []).length;
      const plan = (
        sqlite.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array(n).fill(null)) as Array<{
          detail: string;
        }>
      ).map((p) => p.detail);
      const lookups = plan.filter((d) => /^(SCAN|SEARCH)\b/.test(d));
      assert.ok(lookups.length > 0, `실행 계획이 비었다: ${source}`);
      assert.ok(
        lookups.every((d) =>
          /^SEARCH\b.*\bUSING (COVERING INDEX|INDEX|INTEGER PRIMARY KEY)\b/.test(d),
        ),
        `색인으로 안 찾는다: ${source}\n  → ${plan.join(' | ')}`,
      );
    }
  });
});
