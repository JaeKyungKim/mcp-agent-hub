// "안 받은 인계" 정의 하나(리포트 #2211 파일-3 · 결정 ③ · 묶음 L · 11-16) — 역할마다 **가장 새 handoff** 가 active 인가.
//   ① REST GET /agents 의 handoffActive = 0 · 1(옛 판 = 그 역할 앞 active 전부의 수 — 새 인계가 받혀도 옛 active 가 배지를 남겼다)
//   ② Flow 지금 기다리는 것(GET /workspaces/:ws/now)의 인계 역할 = 배지가 1 인 역할(한 판정 — src/entries/unreceived.ts)
//   ③ handoffAcked = 그 역할 앞 acked 수 그대로 · get_latest 는 그대로(가장 새 active)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { db, sqlite } from '../src/db';
import { entries } from '../src/db/schema';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerGetLatest } from '../src/tools/entries';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerGetLatest]);
const WS = 'hu';
let app: FastifyInstance;
const ids: Record<string, number> = {};

function handoff(tag: string, role: string, status: string) {
  const r = db
    .insert(entries)
    .values({ workspaceId: WS, kind: 'handoff', fromAgentId: `${WS}-p-a`, toRole: role, summary: tag, status, createdAt: new Date().toISOString() })
    .returning({ id: entries.id })
    .get();
  ids[tag] = r.id;
}

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  for (const role of ['rev', 'build', 'ops', 'idle'])
    await call('register_agent', { workspace: WS, project: 'p', laptop: role, role, parent_agent_id: `${WS}-p-a` });
  handoff('rev-old', 'rev', 'active'); // 옛 것이 active 로 남았는데
  handoff('rev-new', 'rev', 'acked'); //   가장 새 것은 받힘 → 안 받은 인계 없음
  handoff('build-1', 'build', 'active');
  handoff('build-2', 'build', 'active'); // 둘 다 active → 1(옛 배지 2)
  handoff('ops-old', 'ops', 'acked');
  handoff('ops-new', 'ops', 'active'); // 가장 새 것이 active → 1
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

describe('안 받은 인계 = 역할마다 가장 새 handoff 가 active', () => {
  test('⭐ ① /agents 배지 — rev 0(가장 새 것이 받힘) · build 1(둘이어도) · ops 1 · idle 0', async () => {
    const res = await app.inject({ method: 'GET', url: `/agents?workspace=${WS}` });
    const by = Object.fromEntries(
      (res.json() as Array<{ role: string | null; handoffActive: number; handoffAcked: number }>)
        .filter((a) => a.role && a.role !== 'default')
        .map((a) => [a.role, [a.handoffActive, a.handoffAcked]]),
    );
    assert.deepEqual(by, { rev: [0, 1], build: [1, 0], ops: [1, 1], idle: [0, 0] });
  });

  test('⭐ ② Flow 지금 기다리는 것의 인계 역할 = 배지가 1 인 역할', async () => {
    const now = (await app.inject({ method: 'GET', url: `/workspaces/${WS}/now` })).json() as { handoffs: Array<{ id: number; toRole: string }> };
    const agents = (await app.inject({ method: 'GET', url: `/agents?workspace=${WS}` })).json() as Array<{ role: string | null; handoffActive: number }>;
    const badge = agents.filter((a) => a.handoffActive === 1).map((a) => a.role).sort();
    assert.deepEqual(now.handoffs.map((h) => h.toRole).sort(), badge);
    assert.deepEqual(now.handoffs.map((h) => h.id).sort((a, b) => a - b), [ids['build-2'], ids['ops-new']]);
  });

  test('③ get_latest 는 그대로 — 가장 새 active(rev 는 옛 active 를 준다)', async () => {
    const r = await call('get_latest', { workspace: WS, role: 'rev', kind: 'handoff' });
    assert.equal(r.found, true);
    assert.equal(r.entry.entry_id ?? r.entry.id, ids['rev-old']);
  });
});
