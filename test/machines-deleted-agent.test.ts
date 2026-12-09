// 지운 에이전트의 머신 잠금(리포트 #2211 머신-4 · 결정 ⑥ · 묶음 L · 11-16)
//   ① delete_agent 가 그 에이전트의 쥔 잠금(released) · 줄 선 잠금(yielded)을 끝낸다 — end_reason agent_deleted · 사건 · 다음 차례가 잡힌다
//      · 응답에 ended_claims(있을 때만 — 없으면 예전 응답 그대로) · 같은 트랜잭션(지움과 갈라지지 않음)
//   ② REST 연장 = 살아 있는 에이전트만(지운 에이전트 = agent_not_found — 옛 판은 감싸기 스크립트로 계속 늘었다) · 풀기는 그대로 받는다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { hostPolicy } from '../src/util/host-check';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { claimMachine, joinMachine } from '../src/machines/store';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerDeleteAgent]);
const FP = createHash('sha256').update(FINGERPRINT_PREFIX + 'MAC-UUID-DEL', 'utf8').digest('hex');
const FP2 = createHash('sha256').update(FINGERPRINT_PREFIX + 'MAC-UUID-DEL2', 'utf8').digest('hex');
const W = 'md';
const [A, B, C, D, E] = ['a', 'b', 'c', 'd', 'e'].map((l) => `${W}-p-${l}`);
let app: FastifyInstance;

const claim = (id: string) => sqlite.prepare('SELECT status, end_reason AS endReason FROM machine_claims WHERE id = ?').get(id) as { status: string; endReason: string | null };
const events = (id: string) => (sqlite.prepare('SELECT kind, reason FROM machine_events WHERE claim_id = ? ORDER BY id').all(id) as { kind: string; reason: string | null }[]).map((e) => `${e.kind}:${e.reason ?? ''}`);
const rest = (method: string, url: string, body?: unknown) =>
  app.inject({ method: method as 'POST', url, payload: body as object, remoteAddress: '192.168.0.7', headers: { host: 'hub.lan:4001' } });

before(async () => {
  for (const l of ['a', 'b', 'c', 'd', 'e']) await call('register_agent', { workspace: W, project: 'p', laptop: l });
  for (const x of [A, B, C, E]) assert.ok(joinMachine({ agentId: x, fingerprint: FP, name: 'mac-del' }).ok);
  assert.ok(joinMachine({ agentId: A, fingerprint: FP2, name: 'mac-del2' }).ok);
  app = await buildApiApp({ hostPolicy: hostPolicy({ tls: false, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'hub.lan' } }) });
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

describe('지운 에이전트의 잠금', () => {
  test('⭐ ① 쥔 것 · 줄 선 것을 끝내고 다음 차례가 잡힌다 · 응답 ended_claims · 사건', async () => {
    const held = claimMachine({ agentId: A, machines: ['mac-del'], mode: 'exclusive' });
    const held2 = claimMachine({ agentId: A, machines: ['mac-del2'], mode: 'exclusive' });
    const waiting = claimMachine({ agentId: B, machines: ['mac-del'], mode: 'exclusive' });
    assert.ok(held.ok && held2.ok && waiting.ok);
    assert.equal(held.status, 'held');
    assert.equal(waiting.status, 'queued');
    const r = await call('delete_agent', { agent_id: A });
    assert.equal(r.status, 'deleted');
    assert.deepEqual(
      [...r.ended_claims].sort((x: { machine: string }, y: { machine: string }) => x.machine.localeCompare(y.machine)),
      [
        { claim_id: held.claimId, machine: 'mac-del', status: 'released' },
        { claim_id: held2.claimId, machine: 'mac-del2', status: 'released' },
      ],
    );
    assert.deepEqual(claim(held.claimId), { status: 'released', endReason: 'agent_deleted' });
    assert.ok(events(held.claimId).includes('released:agent_deleted'));
    assert.equal(claim(waiting.claimId).status, 'held', '줄의 다음 차례가 잡힌다');
  });

  test('① 줄에 서 있던 지운 에이전트 = yielded', async () => {
    const q = claimMachine({ agentId: C, machines: ['mac-del'], mode: 'exclusive' });
    assert.ok(q.ok);
    assert.equal(q.status, 'queued');
    const r = await call('delete_agent', { agent_id: C });
    assert.deepEqual(r.ended_claims, [{ claim_id: q.claimId, machine: 'mac-del', status: 'yielded' }]);
    assert.deepEqual(claim(q.claimId), { status: 'yielded', endReason: 'agent_deleted' });
  });

  test('① 잠금이 없으면 칸도 없다(예전 응답 그대로)', async () => {
    const r = await call('delete_agent', { agent_id: D });
    assert.deepEqual(Object.keys(r), ['agent_id', 'status', 'deleted_at', 'reason', 'note']);
  });

  test('⭐ ② REST 연장 = 살아 있는 에이전트만 · 풀기는 받는다', async () => {
    // 옛 판에서 지운 에이전트(지울 때 잠금을 안 끝냈다)를 흉내 — 잠금을 쥔 채 지움 표시만
    const h = claimMachine({ agentId: E, machines: ['mac-del'], mode: 'shared' });
    assert.ok(h.ok);
    sqlite.prepare("UPDATE agents SET status = 'deleted' WHERE id = ?").run(E);
    const ext = await rest('POST', `/machines/mac-del/claims/${h.claimId}/extend`, { agentId: E, minutes: 10 });
    assert.equal(ext.statusCode, 404);
    assert.equal(ext.json().error, 'agent_not_found');
    const rel = await rest('DELETE', `/machines/mac-del/claims/${h.claimId}?agentId=${E}`);
    assert.equal(rel.statusCode, 200, rel.body);
    assert.ok(['released', 'yielded'].includes(claim(h.claimId).status), '풀렸다(줄이면 yielded)');
  });
});
