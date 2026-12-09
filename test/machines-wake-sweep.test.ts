// 머신 잠금 — 깨움 리스너 · 1분 쓸기가 하나의 고장으로 다른 일을 망치지 않는다(리포트 #2211 머신-5 · 머신-6 · 묶음 J · 11-14).
//
//   ① 머신-5 깨움은 커밋 **뒤에** 울린다(store.ts write) — 리스너 하나가 던지면 그 예외가 쓰기 함수 밖으로 나가 이미 커밋한 잡기 · 풀기가
//      실패로 보였고(REST 500 · MCP 오류 — 다시 시도하면 already · not_your_claim) 뒤 리스너(다른 대기 주소)는 깨지 않았다.
//      → 리스너마다 따로 부르고 던지면 오류 줄 하나 · 쓰기 결과는 그대로.
//   ② 머신-6 1분 쓸기는 쥔 · 줄 선 잠금이 있는 머신마다 한 트랜잭션 — 한 머신이 던지면 뒤 머신 · 잃음 알림(M6) · 신호 정리를 매분 건너뛰었다.
//      → 머신마다 · 잃음 알림 후보마다 따로 · 신호 정리는 늘.
// 고장은 임시 트리거로 만든다(같은 연결 · 시험이 끝나면 지운다) — 디스크 · 잠금 오류와 같은 꼴(그 트랜잭션은 통째로 되돌아간다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import {
  setClockForTest,
  joinMachine,
  claimMachine,
  releaseClaim,
  sweepMachines,
  onMachineChange,
  type Refusal,
} from '../src/machines/store';
import { noteSignal, signalAt } from '../src/machines/signals';
import { setLogSinksForTest } from '../src/util/log';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);
const fp = (s: string) => createHash('sha256').update(FINGERPRINT_PREFIX + s, 'utf8').digest('hex');
const MIN = 60_000;
let T = Date.parse('2026-11-14T00:00:00.000Z');
const A = 'mws-p-a';
const B = 'mws-p-b';

function okOf<R extends { ok: boolean }>(r: R | Refusal): Exclude<R, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<R, Refusal>;
}
const machineId = (name: string) => sqlite.prepare('SELECT id FROM machines WHERE name = ?').pluck().get(name) as string;
const claimStatus = (id: string) => sqlite.prepare('SELECT status FROM machine_claims WHERE id = ?').pluck().get(id) as string;
function captureLog() {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  return { lines, restore };
}
function hold(agent: string, machine: string): string {
  const c = okOf(claimMachine({ agentId: agent, machines: [machine], mode: 'exclusive' }));
  assert.equal(c.status, 'held');
  return c.claimId;
}

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN }); // 기동 유예(10분) 밖
  for (const laptop of ['a', 'b']) await call('register_agent', { workspace: 'mws', project: 'p', laptop });
  for (const [name, agent] of [
    ['mws-wake', A],
    ['mws-s1', A],
    ['mws-s2', B],
  ] as const)
    okOf(joinMachine({ agentId: agent, fingerprint: fp(name), name }));
});
after(() => {
  setClockForTest(null);
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 머신-5 깨움 리스너가 던져도', () => {
  test('⭐ 커밋한 풀기는 성공으로 돌아오고 · 다음 리스너도 깨우고 · 오류 줄 하나(code=machines.wake_failed)', () => {
    const claim = hold(A, 'mws-wake');
    const id = machineId('mws-wake');
    let second = 0;
    const off1 = onMachineChange(id, () => {
      throw new Error('listener boom');
    });
    const off2 = onMachineChange(id, () => second++);
    const log = captureLog();
    try {
      const rel = okOf(releaseClaim({ agentId: A, claimId: claim }));
      assert.equal(rel.status, 'released');
      assert.equal(claimStatus(claim), 'released', '쓰기는 커밋됐다');
      assert.equal(second, 1, '던진 리스너 뒤의 리스너도 깨운다');
      assert.ok(
        log.lines.some((l) => /^\[Machines\] 깨움 리스너 실패.*listener boom.* · code=machines\.wake_failed$/.test(l)),
        log.lines.join('\n'),
      );
    } finally {
      log.restore();
      off1();
      off2();
    }
  });
});

describe('② 머신-6 1분 쓸기 — 한 머신이 던져도', () => {
  test('⭐ 뒤 머신은 정리되고 · 신호 정리도 돌고 · 쓸기는 던지지 않는다(그 머신만 오류 줄)', () => {
    const c1 = hold(A, 'mws-s1');
    const c2 = hold(B, 'mws-s2');
    const bad = machineId('mws-s1');
    T += 11 * MIN; // 둘 다 임대(10분) 끝 — 다음 쓸기가 만료로 정리한다
    noteSignal('mws-ghost', T - 25 * 60 * MIN); // 하루 넘은 신호 — 쓸기 끝의 신호 정리가 버린다
    // mws-s1 의 사건을 적는 쓰기만 막는다 — 그 머신의 정리 트랜잭션이 통째로 되돌아간다(던진다)
    sqlite.exec(
      `CREATE TEMP TRIGGER mws_sweep_boom BEFORE INSERT ON machine_events WHEN NEW.machine_id = '${bad}' BEGIN SELECT RAISE(ABORT, 'sweep boom'); END;`,
    );
    const log = captureLog();
    let n: ReturnType<typeof sweepMachines> | undefined;
    try {
      n = sweepMachines(); // 고치기 전: 여기서 던졌다(어느 머신이 먼저 걷히든 신호 정리는 건너뛰었다)
    } finally {
      log.restore();
      sqlite.exec('DROP TRIGGER IF EXISTS mws_sweep_boom');
    }
    assert.ok(n, '쓸기가 끝까지 돌았다');
    assert.equal(claimStatus(c2), 'expired', '다른 머신은 정리됐다');
    assert.equal(claimStatus(c1), 'held', '던진 머신은 되돌아갔다(다음 쓸기가 다시 본다)');
    assert.equal(signalAt('mws-ghost'), undefined, '신호 정리가 돌았다');
    assert.ok(n!.expired >= 1, JSON.stringify(n));
    assert.ok(
      log.lines.some((l) => l.includes('쓸기 실패') && l.includes(bad) && l.includes('sweep boom') && l.endsWith('code=machines.sweep_failed')),
      log.lines.join('\n'),
    );
    // 고장이 걷히면 다음 쓸기가 그 머신도 정리한다
    sweepMachines();
    assert.equal(claimStatus(c1), 'expired');
  });
});
