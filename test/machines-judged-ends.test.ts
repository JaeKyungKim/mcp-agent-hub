// 머신 잠금 — 목록 · 상세가 싣는 **서버가 판정한 끝**(리포트 #2211 중-3 · 11-13).
//   holders[].effectiveExpiresAt = rules.ts heldEndsAt(expiresAt, 기동 · 깨어남) — 이 시각이 지나면 쓸기가 만료시킨다
//   queue[].timesOutAt          = rules.ts queueTimesOutAt(lastSeenAt, 기동 · 깨어남, MCP 줄의 생존 신호) — 지나면 줄에서 뺀다
// 지키는 것: 보여 준 시각 = 실제 판정이 뒤집히는 순간(그 ms 엔 그대로 · 1ms 뒤 바뀜) · 유예 · 신호를 안다 · REST camelCase = MCP snake ·
//   잡기 · 연장 · 풀기 응답(ClaimView)은 그대로(칸 없음).
// 옛 화면(hub-ui machinesView remaining · MachinesPage 줄 5분)은 expiresAt · lastSeenAt 만 보고 다시 판정했다 — 기동 유예 안의 잠금을
// 빨간 "기한 지남"으로, MCP 줄(신호로 산다)을 "10분 넘게 소식이 없으면"으로 그렸다(화면 쪽 시험 = hub-ui/test/machines-view.test.tsx).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { sqlite } from '../src/db';
import {
  BOOT_GRACE_MS,
  FINGERPRINT_PREFIX,
  QUEUE_LIVENESS_MS,
  heldEndsAt,
  heldExpired,
  queueTimedOut,
  queueTimesOutAt,
} from '../src/machines/rules';
import {
  claimMachine,
  extendClaim,
  joinMachine,
  listMachines,
  machineDetail,
  releaseClaim,
  setClockForTest,
  sweepMachines,
} from '../src/machines/store';
import { noteSignal, resetSignalsForTest } from '../src/machines/signals';
import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerGetMachines } from '../src/tools/machines';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerGetMachines]);
const MIN = 60_000;
const T0 = Date.parse('2026-11-13T00:00:00.000Z');
let now = T0;
let boot = T0 - 24 * 60 * MIN;
const clock = () => setClockForTest({ now: () => now, bootAt: boot });
const iso = (ms: number) => new Date(ms).toISOString();
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const A = 'mje-p-a';
const B = 'mje-p-b';
const M = 'jbox';
let app: FastifyInstance;

const statusOf = (id: string) =>
  (sqlite.prepare('SELECT status FROM machine_claims WHERE id = ?').get(id) as { status: string })
    .status;
const idOf = (r: unknown) => {
  const v = r as { ok: boolean; claimId?: string };
  assert.ok(v.ok && v.claimId, JSON.stringify(r));
  return v.claimId;
};
/** 그 머신의 모든 잠금을 끝내고 시계를 처음으로 */
function reset() {
  now = T0;
  boot = T0 - 24 * 60 * MIN;
  clock();
  resetSignalsForTest();
  sqlite
    .prepare(
      "UPDATE machine_claims SET status = 'released', ended_at = ?, end_reason = 'released' WHERE status IN ('held', 'queued')",
    )
    .run(iso(now));
}

before(async () => {
  clock();
  for (const l of ['a', 'b'])
    await call('register_agent', { workspace: 'mje', project: 'p', laptop: l });
  assert.ok(joinMachine({ agentId: A, fingerprint: sha(FINGERPRINT_PREFIX + 'JBOX'), name: M }).ok);
  assert.ok(joinMachine({ agentId: B, fingerprint: sha(FINGERPRINT_PREFIX + 'JBOX') }).ok);
  app = await buildApiApp();
  await app.ready();
});
beforeEach(() => reset());
after(async () => {
  setClockForTest(null);
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('rules.ts — 끝 시각 = 판정이 뒤집히는 순간', () => {
  test('heldEndsAt · queueTimesOutAt — 그 ms 엔 그대로 · 1ms 뒤 바뀜(유예 · 신호 · 바닥 조합 전수)', () => {
    const b = T0;
    for (const exp of [
      b - 3 * MIN,
      b,
      b + 5 * MIN,
      b + BOOT_GRACE_MS,
      b + BOOT_GRACE_MS + 1,
      b + 40 * MIN,
    ]) {
      const end = heldEndsAt(exp, b);
      assert.equal(end, Math.max(exp, b + BOOT_GRACE_MS));
      assert.equal(heldExpired(exp, end, b), false, `exp=${exp - b}`);
      assert.equal(heldExpired(exp, end + 1, b), true, `exp=${exp - b}`);
    }
    for (const seen of [b - 30 * MIN, b, b + 4 * MIN])
      for (const sig of [undefined, b - 1 * MIN, b + 2 * MIN, b + 9 * MIN]) {
        const end = queueTimesOutAt(seen, b, sig);
        assert.equal(end, Math.max(seen, b, sig ?? -Infinity) + QUEUE_LIVENESS_MS);
        assert.equal(queueTimedOut(seen, end, b, sig), false, `seen=${seen - b} sig=${sig}`);
        assert.equal(queueTimedOut(seen, end + 1, b, sig), true, `seen=${seen - b} sig=${sig}`);
      }
  });
});

describe('목록 · 상세 — 쥔 잠금의 effectiveExpiresAt', () => {
  test('⭐ 허브가 다시 뜬 직후 — 임대 끝이 지났어도 유예 끝까지 쥔 것 · 보여 준 시각에 쓸기가 만료시킨다', () => {
    const id = idOf(
      claimMachine(
        { agentId: A, machines: [M], mode: 'exclusive', minutes: 1 },
        { ip: '192.168.0.5' },
      ),
    );
    // 4분 뒤 허브가 다시 떴다(기동 = 지금 · 유예 10분) — 임대 끝(+1분)은 이미 지났다
    now = T0 + 5 * MIN;
    boot = T0 + 5 * MIN;
    clock();
    const want = iso(boot + BOOT_GRACE_MS);
    const h = listMachines().find((m) => m.name === M)!.holders[0];
    assert.equal(h.expiresAt, iso(T0 + 1 * MIN), '임대 끝은 그대로');
    assert.equal(h.effectiveExpiresAt, want, '판정한 끝 = 기동 + 유예');
    assert.match(h.effectiveExpiresAtLocal ?? '', /[+-]\d{2}:\d{2}$/, '허브 현지 시각도');
    assert.equal(machineDetail(M)!.holders[0].effectiveExpiresAt, want, '상세도 같은 값');
    now = boot + BOOT_GRACE_MS;
    sweepMachines();
    assert.equal(statusOf(id), 'held', '보여 준 시각 그 ms 엔 아직 쥔 것');
    now += 1;
    sweepMachines();
    assert.equal(statusOf(id), 'expired', '1ms 뒤 만료');
  });

  test('유예가 끝난 뒤엔 판정한 끝 = 임대 끝 · 연장하면 따라간다', () => {
    const id = idOf(
      claimMachine(
        { agentId: A, machines: [M], mode: 'exclusive', minutes: 10 },
        { ip: '192.168.0.5' },
      ),
    );
    const h0 = machineDetail(M)!.holders[0];
    assert.equal(h0.effectiveExpiresAt, h0.expiresAt);
    now += 3 * MIN;
    assert.ok(extendClaim({ agentId: A, claimId: id, minutes: 20 }).ok);
    const h1 = machineDetail(M)!.holders[0];
    assert.equal(h1.effectiveExpiresAt, iso(now + 20 * MIN));
    assert.equal(h1.effectiveExpiresAt, h1.expiresAt);
  });

  test('⭐ 잡기 · 연장 · 풀기 응답(ClaimView)은 그대로 — 새 칸은 머신 요약의 쥔 잠금에만', () => {
    const r = claimMachine({ agentId: A, machines: [M], mode: 'exclusive' }, { ip: '192.168.0.5' });
    assert.ok(r.ok);
    const id = idOf(r);
    for (const v of [
      r,
      extendClaim({ agentId: A, claimId: id }),
      releaseClaim({ agentId: A, claimId: id }),
    ]) {
      const s = JSON.stringify(v);
      assert.doesNotMatch(s, /effectiveExpiresAt|timesOutAt/, s);
    }
  });
});

describe('상세 — 줄의 timesOutAt', () => {
  test('⭐ 감싸기 스크립트 줄(REST) — lastSeenAt + 10분 · 그 시각엔 줄에 · 1ms 뒤 빠짐', () => {
    idOf(claimMachine({ agentId: A, machines: [M], mode: 'exclusive' }, { ip: '192.168.0.5' }));
    const q = idOf(
      claimMachine({ agentId: B, machines: [M], mode: 'shared' }, { ip: '192.168.0.6' }),
    );
    const seen = now;
    now += 3 * MIN;
    noteSignal(B); // 스크립트 줄은 신호로 살지 않는다(kill -9 정리 D10) — 신호가 lastSeenAt 보다 늦어도 lastSeenAt 만
    const row = machineDetail(M)!.queue[0];
    assert.equal(row.claimId, q);
    assert.equal(row.timesOutAt, iso(seen + QUEUE_LIVENESS_MS));
    now = seen + QUEUE_LIVENESS_MS;
    // 줄에서 빠지기 전에 쥔 잠금이 만료되면 줄이 잡히므로 쥔 쪽은 늘려 둔다
    sqlite
      .prepare("UPDATE machine_claims SET expires_at = ? WHERE status = 'held'")
      .run(iso(now + 60 * MIN));
    sweepMachines();
    assert.equal(statusOf(q), 'queued', '그 ms 엔 줄에');
    now += 1;
    sweepMachines();
    assert.equal(statusOf(q), 'yielded', '1ms 뒤 줄 시간 초과');
  });

  test('⭐ MCP 줄 — 생존 신호가 lastSeenAt 보다 늦으면 신호 + 10분(옛 화면은 lastSeenAt 5분으로 노랑 · "10분 넘게")', () => {
    idOf(claimMachine({ agentId: A, machines: [M], mode: 'exclusive', minutes: 120 }));
    const q = idOf(claimMachine({ agentId: B, machines: [M], mode: 'shared' })); // who 없음 = MCP
    now += 20 * MIN;
    noteSignal(B); // 이 에이전트의 허브 호출
    const sig = now;
    const row = machineDetail(M)!.queue[0];
    assert.equal(row.lastSeenAt, iso(T0), 'lastSeenAt 은 20분 전 그대로');
    assert.equal(row.timesOutAt, iso(sig + QUEUE_LIVENESS_MS));
    now = sig + QUEUE_LIVENESS_MS;
    sweepMachines();
    assert.equal(statusOf(q), 'queued');
    now += 1;
    sweepMachines();
    assert.equal(statusOf(q), 'yielded');
  });

  test('허브가 다시 뜬 직후 — 줄의 바닥 = 기동(유예)', () => {
    idOf(
      claimMachine(
        { agentId: A, machines: [M], mode: 'exclusive', minutes: 120 },
        { ip: '192.168.0.5' },
      ),
    );
    idOf(claimMachine({ agentId: B, machines: [M], mode: 'shared' }, { ip: '192.168.0.6' }));
    now = T0 + 30 * MIN;
    boot = T0 + 29 * MIN;
    clock();
    assert.equal(machineDetail(M)!.queue[0].timesOutAt, iso(boot + QUEUE_LIVENESS_MS));
  });
});

describe('REST camelCase = MCP get_machines snake_case(같은 결과 하나)', () => {
  test('⭐ 목록 · 상세의 새 칸이 두 입구에 같은 값', async () => {
    idOf(
      claimMachine(
        { agentId: A, machines: [M], mode: 'exclusive', minutes: 1 },
        { ip: '192.168.0.5' },
      ),
    );
    idOf(claimMachine({ agentId: B, machines: [M], mode: 'shared' }, { ip: '192.168.0.6' }));
    now = T0 + 2 * MIN;
    boot = T0 + 2 * MIN;
    clock();
    const rest = (await app.inject({ method: 'GET', url: `/machines/${M}` })).json();
    const mcp = await call('get_machines', { machine: M });
    assert.equal(rest.holders[0].effectiveExpiresAt, iso(boot + BOOT_GRACE_MS));
    assert.equal(mcp.holders[0].effective_expires_at, rest.holders[0].effectiveExpiresAt);
    assert.equal(
      mcp.holders[0].effective_expires_at_local,
      rest.holders[0].effectiveExpiresAtLocal,
    );
    assert.equal(rest.queue[0].timesOutAt, iso(boot + QUEUE_LIVENESS_MS));
    assert.equal(mcp.queue[0].times_out_at, rest.queue[0].timesOutAt);
    const list = (await app.inject({ method: 'GET', url: '/machines' })).json();
    const mine = list.machines.find((m: { name: string }) => m.name === M);
    assert.equal(mine.holders[0].effectiveExpiresAt, rest.holders[0].effectiveExpiresAt);
    const mcpList = await call('get_machines', {});
    assert.equal(
      mcpList.machines.find((m: { name: string }) => m.name === M).holders[0].effective_expires_at,
      mine.holders[0].effectiveExpiresAt,
    );
  });
});
