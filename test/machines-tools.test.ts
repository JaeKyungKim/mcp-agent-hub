// 머신 잠금 MCP 툴 7종(src/tools/machines.ts) — 응답 모양(snake_case · ok 칸 없음 · wait_url) · 신원(세션 첫 신원 대조) ·
// ⭐ 세션 교대: 같은 에이전트 ID 의 **새 MCP 세션**이 이전 세션의 잠금을 푼다(#6302 C7 · 설계 §6.3 "시험으로 확인한다").
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { makeToolHarness, type ToolResult } from './helpers';

const { handlers } = makeToolHarness([registerRegisterAgent, ...TOOL_REGISTRARS]);
const callIn = async (sid: string | undefined, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (
      await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {
        sessionId: sid,
        requestInfo: { url: new URL('http://192.168.0.20:4000/mcp') },
      })
    ).content[0].text,
  );
const call = (name: string, args: Record<string, unknown>) => callIn(undefined, name, args);
const pin = (sid: string, agent: string) =>
  pinSessionAgent(sid, {
    method: 'tools/call',
    params: { name: 'claim_machine', arguments: { from_agent_id: agent } },
  });

const FP = createHash('sha256')
  .update(FINGERPRINT_PREFIX + 'MAC-UUID-TOOLS', 'utf8')
  .digest('hex');
const A = 'mt-p-a';
const B = 'mt-p-b';

before(async () => {
  await call('register_agent', { workspace: 'mt', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'mt', project: 'p', laptop: 'b' });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('응답 모양', () => {
  test('join_machine — snake_case · ok 칸 없음 · 다음 할 일', async () => {
    const r = await call('join_machine', { fingerprint: FP, name: 'mac', from_agent_id: A });
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.ok, undefined);
    assert.equal(r.created, true);
    assert.equal(r.machine.fingerprint_short, FP.slice(0, 12));
    assert.equal(r.machine.rules_version, 1);
    assert.match(r.next, /claim_machine/);
    await call('join_machine', { fingerprint: FP, from_agent_id: B });
  });
  test('claim_machine — held 면 wait_url(클라이언트가 붙은 호스트 + REST 포트) · queued 면 순번과 함께', async () => {
    const a = await call('claim_machine', {
      machines: ['mac'],
      mode: 'exclusive',
      minutes: 10,
      note: '판정',
      from_agent_id: A,
    });
    assert.equal(a.status, 'held');
    assert.equal(a.already, false);
    assert.equal(
      a.wait_url,
      `http://192.168.0.20:4001/machines/mac/wait?claim=${a.claim_id}&known=held&position=0`,
    );
    assert.match(a.expires_at_local, /[+-]\d{2}:\d{2}$/);
    const b = await call('claim_machine', { machines: ['mac'], mode: 'shared', from_agent_id: B });
    assert.equal(b.status, 'queued');
    assert.equal(b.position, 1);
    assert.equal(b.holders[0].agent_id, A);
    assert.match(b.wait_url, /known=queued&position=1$/);
  });
  test('거절은 error 코드 + snake_case extra', async () => {
    const u = await call('claim_machine', { machines: ['mac'], mode: 'gpu', from_agent_id: A });
    assert.equal(u.error, 'unknown_mode');
    assert.deepEqual(u.modes, ['exclusive', 'shared']);
    const c = await call('set_machine_modes', {
      machine: 'mac',
      modes: ['exclusive', 'shared'],
      conflicts: [],
      base_version: 9,
      reason: 'x',
      from_agent_id: A,
    });
    assert.equal(c.error, 'rules_version_conflict');
    assert.equal(c.current_version, 1);
    const g = await call('get_machines', { machine: 'nope' });
    assert.equal(g.error, 'machine_not_found');
    assert.deepEqual(g.machines, ['mac']);
  });
  test('get_machines — 목록 · 상세(등록 에이전트 · 줄 · 기록)', async () => {
    const list = await call('get_machines', {});
    assert.equal(list.machines[0].name, 'mac');
    assert.equal(list.machines[0].queue_length, 1);
    const d = await call('get_machines', { machine: 'mac' });
    assert.deepEqual(d.member_list.map((m: { agent_id: string }) => m.agent_id).sort(), [A, B]);
    assert.equal(d.queue[0].agent_id, B);
    assert.ok(d.events.length >= 4);
  });
});

describe('신원', () => {
  test('from_agent_id 없음·없는 에이전트는 거절', async () => {
    assert.equal(
      (await call('claim_machine', { machines: ['mac'], mode: 'shared' })).error,
      'from_agent_id_required',
    );
    assert.equal(
      (
        await call('claim_machine', {
          machines: ['mac'],
          mode: 'shared',
          from_agent_id: 'mt-nobody',
        })
      ).error,
      'agent_not_found',
    );
    // 풀기·연장은 서비스가 "남의 잠금"으로만 답한다 — 오타 난 ID 라는 것을 알려 주는 곳은 툴 층뿐이다
    for (const tool of ['release_machine', 'extend_claim'])
      assert.equal(
        (await call(tool, { claim_id: 'mc_x', from_agent_id: 'mt-nobody' })).error,
        'agent_not_found',
        tool,
      );
  });
  test('다른 실재 에이전트로 일하는 세션이 남의 ID 를 적으면 identity_mismatch — 남의 잠금을 대신 못 푼다', async () => {
    const held = await call('get_machines', { machine: 'mac' });
    const claimId = held.holders[0].claim_id as string;
    pin('sid-b', B);
    const r = await callIn('sid-b', 'release_machine', { claim_id: claimId, from_agent_id: A });
    assert.equal(r.error, 'identity_mismatch');
    const own = await callIn('sid-b', 'release_machine', { claim_id: claimId, from_agent_id: B });
    assert.equal(own.error, 'not_your_claim');
  });
  test('⭐ 세션 교대 — 같은 에이전트 ID 의 새 세션이 이전 세션의 잠금을 푼다', async () => {
    pin('sid-a-old', A);
    const held = await callIn('sid-a-old', 'get_machines', { machine: 'mac' });
    const claimId = held.holders[0].claim_id as string;
    // 컴팩트·세션 교대 — 같은 ID 로 새로 붙은 세션
    pin('sid-a-new', A);
    const r = await callIn('sid-a-new', 'release_machine', { claim_id: claimId, from_agent_id: A });
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.status, 'released');
    assert.equal(r.wait_url, undefined, '끝난 잠금에는 대기 주소가 없다');
    const after = await call('get_machines', { machine: 'mac' });
    assert.equal(after.holders[0].agent_id, B, '다음 차례가 잡혔다');
  });
});

describe('연장 · 탈퇴', () => {
  test('extend_claim — 자기 잠금만 · 응답에 wait_url', async () => {
    const d = await call('get_machines', { machine: 'mac' });
    const claimId = d.holders[0].claim_id as string;
    assert.equal(
      (await call('extend_claim', { claim_id: claimId, from_agent_id: A })).error,
      'not_your_claim',
    );
    const e = await call('extend_claim', { claim_id: claimId, minutes: 30, from_agent_id: B });
    assert.equal(e.status, 'held');
    assert.ok(e.wait_url);
    assert.equal(
      (await call('leave_machine', { machine: 'mac', from_agent_id: B })).error,
      'has_active_claim',
    );
    await call('release_machine', { claim_id: claimId, from_agent_id: B });
    const l = await call('leave_machine', { machine: 'mac', from_agent_id: B });
    assert.equal(l.machine, 'mac');
  });
});
