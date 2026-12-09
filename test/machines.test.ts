// 머신 잠금 서비스(src/machines/store.ts) — 진짜 DB(임시)에 대고 등록·규칙·잡기·줄·연장·풀기·강제 해제·만료·유예·
// 줄 생존·깨움을 끝까지 밟는다. 시계는 setClockForTest 로 밀어 경계를 넘긴다(실제로 60분을 기다리지 않는다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { FINGERPRINT_PREFIX, EMPTY_SOURCE_FINGERPRINT } from '../src/machines/rules';
import {
  setClockForTest,
  joinMachine,
  leaveMachine,
  listMachines,
  machineDetail,
  setMachineModes,
  claimMachine,
  extendClaim,
  releaseClaim,
  forceRelease,
  waitSnapshot,
  sweepMachines,
  onMachineChange,
  bootAtMs,
  type Refusal,
} from '../src/machines/store';
import { noteClock, RESUME_GAP_MS } from '../src/machines/clock';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);
const fpOf = (s: string) =>
  createHash('sha256')
    .update(FINGERPRINT_PREFIX + s, 'utf8')
    .digest('hex');
const MAC = fpOf('MAC-UUID-0001');
const RIG = fpOf('0123456789abcdef0123456789abcdef');
const MIN = 60_000;

let T = Date.parse('2026-10-11T00:00:00.000Z');
const tick = (ms: number) => (T += ms);
const A = 'ml-p-a';
const B = 'ml-p-b';
const C = 'ml-p-c';
const D = 'ml2-q-d'; // 다른 워크스페이스 — 머신은 허브 전역(D2)

/** 성공 결과를 단언하고 좁힌다. */
function okOf<T extends { ok: boolean }>(r: T | Refusal): Exclude<T, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<T, Refusal>;
}
function refusal(r: { ok: boolean }, code: string): Refusal {
  assert.equal(r.ok, false, `거절이어야: ${JSON.stringify(r).slice(0, 200)}`);
  assert.equal((r as Refusal).error, code);
  return r as Refusal;
}
/** 1단계 판정의 세 칸만 — 2단계 칸(자동 연장·알림·잃음)은 test/machines-stage2.test.ts 가 본다. */
const swept = () => {
  const n = sweepMachines();
  return { expired: n.expired, timedOut: n.timedOut, granted: n.granted };
};
const events = (machine: string) =>
  sqlite
    .prepare(
      'SELECT kind FROM machine_events e JOIN machines m ON m.id = e.machine_id WHERE m.name = ? ORDER BY e.id',
    )
    .all(machine)
    .map((r) => (r as { kind: string }).kind);

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  for (const [ws, p, l] of [
    ['ml', 'p', 'a'],
    ['ml', 'p', 'b'],
    ['ml', 'p', 'c'],
    ['ml2', 'q', 'd'],
  ])
    await call('register_agent', { workspace: ws, project: p, laptop: l });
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

describe('등록 — join_machine 네 갈래 · 지문 가드 (설계 §4.3)', () => {
  test('새 지문 + 이름 = 만들고 등록 · 기본 두 모드', () => {
    const r = okOf(joinMachine({ agentId: A, fingerprint: MAC, name: 'mac' }));
    assert.equal(r.created, true);
    assert.equal(r.already, false);
    assert.deepEqual(r.machine.modes, ['exclusive', 'shared']);
    assert.equal(r.machine.fingerprintShort, MAC.slice(0, 12));
  });
  test('같은 지문 + 이름 생략 = 그 머신에 등록 · 다른 워크스페이스 에이전트도(허브 전역)', () => {
    for (const id of [B, C, D]) {
      const r = okOf(joinMachine({ agentId: id, fingerprint: MAC }));
      assert.equal(r.created, false);
      assert.equal(r.machine.name, 'mac');
    }
    assert.equal(
      okOf(joinMachine({ agentId: B, fingerprint: MAC, name: 'mac' })).already,
      true,
      '두 번 등록해도 멱등',
    );
    assert.equal(machineDetail('mac')!.memberList.length, 4);
  });
  test('같은 지문 + 다른 이름 = name_mismatch(복제 이미지 안내) · 다른 지문 + 쓰이는 이름 = name_taken', () => {
    const mm = refusal(
      joinMachine({ agentId: A, fingerprint: MAC, name: 'mac2' }),
      'machine_name_mismatch',
    );
    assert.match(mm.message, /복제한 VM/);
    assert.equal(mm.extra?.existingName, 'mac');
    refusal(joinMachine({ agentId: A, fingerprint: RIG, name: 'mac' }), 'machine_name_taken');
    refusal(joinMachine({ agentId: A, fingerprint: RIG }), 'machine_name_required');
  });
  test('⭐ 빈 원본의 해시는 거절 — 다른 기계들이 한 머신으로 묶이지 않는다', () => {
    const r = refusal(
      joinMachine({ agentId: A, fingerprint: EMPTY_SOURCE_FINGERPRINT, name: 'x' }),
      'machine_fingerprint_invalid',
    );
    assert.equal(r.extra?.reason, 'empty_source');
    refusal(
      joinMachine({ agentId: A, fingerprint: 'abc', name: 'x' }),
      'machine_fingerprint_invalid',
    );
    refusal(
      joinMachine({ agentId: A, fingerprint: RIG, name: 'Ubuntu Rig' }),
      'invalid_machine_name',
    );
    refusal(joinMachine({ agentId: 'nobody', fingerprint: RIG, name: 'rig' }), 'agent_not_found');
  });
  test('우분투 리그는 따로 — 지문이 다르면 다른 머신', () => {
    okOf(joinMachine({ agentId: D, fingerprint: RIG, name: 'rig' }));
    assert.deepEqual(
      listMachines().map((m) => m.name),
      ['mac', 'rig'],
    );
  });
});

describe('규칙표 — 전체 대체 + CAS + reason (설계 §5 · D6)', () => {
  test('등록 안 한 에이전트는 못 바꾼다 · reason 필수 · base_version 이 다르면 거절', () => {
    refusal(
      setMachineModes({
        agentId: A,
        machine: 'rig',
        modes: ['exclusive', 'shared'],
        conflicts: [],
        baseVersion: 1,
        reason: 'x',
      }),
      'not_member',
    );
    refusal(
      setMachineModes({
        agentId: A,
        machine: 'mac',
        modes: ['exclusive', 'shared'],
        conflicts: [],
        baseVersion: 1,
        reason: ' ',
      }),
      'reason_required',
    );
    const c = refusal(
      setMachineModes({
        agentId: A,
        machine: 'mac',
        modes: ['exclusive', 'shared'],
        conflicts: [],
        baseVersion: 7,
        reason: 'x',
      }),
      'rules_version_conflict',
    );
    assert.equal(c.extra?.currentVersion, 1);
    refusal(
      setMachineModes({
        agentId: A,
        machine: 'mac',
        modes: ['exclusive', 'shared'],
        conflicts: [['exclusive', 'shared']],
        baseVersion: 1,
        reason: 'x',
      }),
      'invalid_rules',
    );
  });
  test('맥의 첫 표 — exclusive · dds · shared · dds×dds 금지 · 기록에 전후·이유', () => {
    const r = okOf(
      setMachineModes({
        agentId: A,
        machine: 'mac',
        modes: ['exclusive', 'dds', 'shared'],
        conflicts: [['dds', 'dds']],
        baseVersion: 1,
        reason: '맥 규약 ① — DDS 끼리 같이 못 돈다',
      }),
    );
    assert.equal(r.machine.rulesVersion, 2);
    assert.equal(r.previousVersion, 1);
    const h = machineDetail('mac')!.rulesHistory[0];
    assert.equal(h.kind, 'rules_changed');
    assert.equal(h.agentId, A);
    assert.match(h.reason!, /규약/);
    assert.deepEqual((h.before as { modes: string[] }).modes, ['exclusive', 'shared']);
    assert.deepEqual((h.after as { conflicts: string[][] }).conflicts, [['dds', 'dds']]);
  });
});

describe('잡기 · 엄격한 선착순 (설계 §6.1 · D5·D7)', () => {
  let a = '';
  let b = '';
  let c = '';
  test('입구 검사 — 등록 안 함 · 없는 모드 · 여러 머신 · 임대 범위', () => {
    refusal(claimMachine({ agentId: A, machines: ['rig'], mode: 'exclusive' }), 'not_member');
    const u = refusal(claimMachine({ agentId: A, machines: ['mac'], mode: 'gpu' }), 'unknown_mode');
    assert.deepEqual(u.extra?.modes, ['exclusive', 'dds', 'shared']);
    refusal(
      claimMachine({ agentId: A, machines: ['mac', 'rig'], mode: 'shared' }),
      'multi_machine_not_yet',
    );
    refusal(
      claimMachine({ agentId: A, machines: ['mac'], mode: 'shared', minutes: 181 }),
      'invalid_minutes',
    );
    refusal(claimMachine({ agentId: A, machines: ['nope'], mode: 'shared' }), 'machine_not_found');
  });
  test('빈 머신이면 바로 잡힌다 · 임대 끝·예상 끝 · 같은 요청은 멱등', () => {
    const r = okOf(
      claimMachine({
        agentId: A,
        machines: ['mac'],
        mode: 'dds',
        minutes: 10,
        expectedMinutes: 90,
        note: 'H-120 판정',
      }),
    );
    a = r.claimId;
    assert.equal(r.status, 'held');
    assert.equal(r.position, 0);
    assert.equal(r.expiresAt, new Date(T + 10 * MIN).toISOString());
    assert.equal(r.expectedEndAt, new Date(T + 90 * MIN).toISOString());
    assert.match(r.expiresAtLocal!, /[+-]\d{2}:\d{2}$/);
    const again = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive' }));
    assert.equal(again.already, true);
    assert.equal(again.claimId, a);
  });
  test('⭐ dds 를 쥔 동안 — dds 는 줄 1번 · 그 뒤의 shared 는 겹치지 않아도 앞지르지 못한다(2번)', () => {
    tick(1000);
    const rb = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
    b = rb.claimId;
    assert.equal(rb.status, 'queued');
    assert.equal(rb.position, 1);
    assert.equal(rb.holders[0].agentId, A);
    tick(1000);
    const rc = okOf(claimMachine({ agentId: C, machines: ['mac'], mode: 'shared' }));
    c = rc.claimId;
    assert.equal(rc.status, 'queued');
    assert.equal(rc.position, 2);
  });
  test('⭐ 상세가 화면에 줄 판정 — 임대·예상 분 · 기다리는 이유 · 바로 잡히는 모드 · 같이 돌 수 있나', () => {
    const d = machineDetail('mac')!;
    assert.equal(d.holders[0].leaseMinutes, 10);
    assert.equal(
      d.holders[0].expectedMinutes,
      90,
      '예상 끝에서 거꾸로 세지 않는다(그건 임대 끝과 예상 끝 중 늦은 쪽)',
    );
    assert.deepEqual(d.queue[0].waitReason, { kind: 'conflict', claimId: a, mode: 'dds' });
    assert.deepEqual(
      d.queue[1].waitReason,
      { kind: 'behind', claimId: b, position: 1 },
      'shared 는 쥔 dds 와 겹치지 않지만 앞 차례 뒤에 선다',
    );
    assert.deepEqual(d.grantableNow, [], '줄이 막혀 있으면 어느 모드도 바로 잡히지 않는다');
    assert.deepEqual(d.modes, ['exclusive', 'dds', 'shared']);
    assert.deepEqual(d.compatMatrix, [
      [false, false, false],
      [false, false, true],
      [false, true, true],
    ]);
    const me = d.memberList.find((x) => x.agentId === A)!;
    assert.equal(me.lastClaimAt, new Date(T - 2000).toISOString(), 'A 가 잡힌 시각');
    assert.match(me.lastClaimAtLocal!, /[+-]\d{2}:\d{2}$/);
    assert.equal(
      d.memberList.find((x) => x.agentId === B)!.lastClaimAt,
      null,
      '줄에 서기만 한 것은 안 센다',
    );
  });
  test('쥔 쪽이 풀면 줄 앞부터 잡힌다 — dds(B) + shared(C) 는 같이 돈다 · 깨움이 울린다', () => {
    const m = machineDetail('mac')!;
    let woke = 0;
    const off = onMachineChange(
      sqlite.prepare("SELECT id FROM machines WHERE name='mac'").pluck().get() as string,
      () => woke++,
    );
    const rel = okOf(releaseClaim({ agentId: A, claimId: a }));
    off();
    assert.equal(rel.status, 'released');
    assert.equal(woke, 1, '커밋 뒤 한 번');
    assert.equal(m.queue.length, 2);
    const vb = okOf(waitSnapshot('mac', b, true));
    const vc = okOf(waitSnapshot('mac', c, true));
    assert.equal(vb.status, 'held');
    assert.equal(vc.status, 'held');
    assert.equal(okOf(releaseClaim({ agentId: A, claimId: a })).already, true, '두 번 풀어도 멱등');
  });
  test('남의 잠금은 못 풀고 못 연장한다', () => {
    refusal(releaseClaim({ agentId: A, claimId: b }), 'not_your_claim');
    refusal(extendClaim({ agentId: A, claimId: b, minutes: 5 }), 'not_your_claim');
    refusal(releaseClaim({ agentId: A, claimId: 'mc_nope' }), 'claim_not_found');
  });
  test('탈퇴 — 쥔 잠금이 있으면 거절 · 풀고 나면 된다', () => {
    refusal(leaveMachine({ agentId: B, machine: 'mac' }), 'has_active_claim');
    okOf(releaseClaim({ agentId: B, claimId: b }));
    okOf(releaseClaim({ agentId: C, claimId: c }));
    okOf(leaveMachine({ agentId: B, machine: 'mac' }));
    refusal(leaveMachine({ agentId: B, machine: 'mac' }), 'not_member');
    refusal(claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' }), 'not_member');
    okOf(joinMachine({ agentId: B, fingerprint: MAC }));
  });
});

describe('기한 · 만료 · 연장 (설계 §6.2)', () => {
  test('연장 = 지금 + 분 · 줄에 선 것은 연장 못 한다', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 10 }));
    const q = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' }));
    refusal(extendClaim({ agentId: B, claimId: q.claimId }), 'claim_not_held');
    tick(6 * MIN);
    const e = okOf(extendClaim({ agentId: A, claimId: h.claimId }));
    assert.equal(e.expiresAt, new Date(T + 10 * MIN).toISOString(), '기본은 잡을 때의 임대 길이');
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
    okOf(releaseClaim({ agentId: B, claimId: q.claimId }));
  });
  test('⭐ 기한이 지나면 쓸기가 만료시키고 다음 차례를 잡아 준다 · 만료된 잠금에 연장·풀기 = claim_expired', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 10 }));
    const q = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
    tick(10 * MIN);
    assert.deepEqual(swept(), { expired: 0, timedOut: 0, granted: 0 }, '기한 == 지금은 아직 쥔 것');
    tick(1);
    okOf(waitSnapshot('mac', q.claimId, true)); // 줄 생존 신호
    assert.deepEqual(swept(), { expired: 1, timedOut: 0, granted: 1 });
    const ex = refusal(extendClaim({ agentId: A, claimId: h.claimId }), 'claim_expired');
    assert.match(ex.message, /다른 에이전트가/);
    refusal(releaseClaim({ agentId: A, claimId: h.claimId }), 'claim_expired');
    assert.equal(okOf(waitSnapshot('mac', q.claimId, false)).status, 'held');
    okOf(releaseClaim({ agentId: B, claimId: q.claimId }));
  });
  test('⭐ 허브 기동 뒤 유예(D8) — 허브가 없던 동안 기한이 지나도 기동 + 10분 안이면 연장으로 잇는다', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 10 }));
    tick(8 * 60 * MIN); // 8시간 절전
    setClockForTest({ now: () => T, bootAt: T }); // 허브가 방금 다시 떴다
    tick(3 * MIN);
    assert.equal(sweepMachines().expired, 0, '유예 안에서는 만료시키지 않는다');
    const e = okOf(extendClaim({ agentId: A, claimId: h.claimId, minutes: 10 }));
    assert.equal(e.status, 'held');
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));

    const dead = okOf(
      claimMachine({ agentId: C, machines: ['mac'], mode: 'exclusive', minutes: 1 }),
    );
    tick(5 * MIN); // 유예 안(기동 + 8분) — 기한은 지났지만 아직 쥔 것
    assert.equal(sweepMachines().expired, 0);
    tick(3 * MIN); // 기동 + 11분 — 유예가 끝났다
    assert.equal(sweepMachines().expired, 1, '돌아오지 않은 쪽만 유예 뒤에 정리');
    refusal(releaseClaim({ agentId: C, claimId: dead.claimId }), 'claim_expired');
    setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  });
  test('⭐ 깨어남(B4) — 허브 프로세스가 그대로인 채 잠들었다 깨도 쥔 잠금 · 줄에 유예 10분 · 평소엔 유예 없음', () => {
    // 기동은 하루 전(바닥이 오래전) · 깨어남 감지는 시험 시계로 잰다. 평소 시계는 1분씩 — 타이머가 도는 운영과 같다.
    setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN, resume: true });
    const walk = (minutes: number) => {
      for (let i = 0; i < minutes; i++) {
        tick(MIN);
        noteClock();
      }
    };
    const logs: string[] = [];
    const orig = console.log;
    console.log = (m: string) => void logs.push(String(m));
    try {
      // 평소 — 유예 없이 기한대로 만료되고 다음 차례를 잡아 준다
      const n0 = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 1 }));
      const nq = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
      walk(2);
      okOf(waitSnapshot('mac', nq.claimId, true));
      assert.deepEqual(swept(), { expired: 1, timedOut: 0, granted: 1 }, '평소엔 유예가 없다');
      refusal(releaseClaim({ agentId: A, claimId: n0.claimId }), 'claim_expired');
      okOf(releaseClaim({ agentId: B, claimId: nq.claimId }));
      assert.equal(logs.filter((l) => l.includes('깨어남')).length, 0, '1분씩 가는 시계는 잠이 아니다');

      // 잠 — 쥔 쪽(A)은 깨서 이어 가고, 줄(B)은 깬 뒤 대기 주소를 다시 부른다. 안 돌아온 쪽(C)은 유예 뒤 정리.
      const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 10 }));
      const q = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
      tick(8 * 60 * MIN); // 로그오프 없이 8시간 절전 — 그동안 프로세스는 한 번도 돌지 못했다
      assert.deepEqual(swept(), { expired: 0, timedOut: 0, granted: 0 }, '깬 뒤 첫 판정이 바로 만료시키지 않는다');
      assert.equal(logs.filter((l) => /\[Machines\] 깨어남: 멈춤 480분/.test(l)).length, 1);
      walk(3);
      okOf(waitSnapshot('mac', q.claimId, true));
      assert.equal(okOf(extendClaim({ agentId: A, claimId: h.claimId, minutes: 10 })).status, 'held');
      okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
      assert.equal(okOf(waitSnapshot('mac', q.claimId, false)).status, 'held', '줄은 살아서 넘겨받았다');
      okOf(releaseClaim({ agentId: B, claimId: q.claimId }));

      const dead = okOf(claimMachine({ agentId: C, machines: ['mac'], mode: 'exclusive', minutes: 1 }));
      const ghost = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
      tick(RESUME_GAP_MS + 1); // 2분 넘게 멈춤 = 깨어남
      noteClock(); // 깬 직후 타이머가 본다(운영에선 15초 안)
      walk(9); // 깬 뒤 9분 — 유예 안
      assert.deepEqual(swept(), { expired: 0, timedOut: 0, granted: 0 }, '유예 안');
      walk(2); // 깬 뒤 11분 — 유예가 끝났다
      assert.deepEqual(swept(), { expired: 1, timedOut: 1, granted: 0 }, '돌아오지 않은 쪽만 유예 뒤에 정리');
      refusal(releaseClaim({ agentId: C, claimId: dead.claimId }), 'claim_expired');
      refusal(releaseClaim({ agentId: B, claimId: ghost.claimId }), 'claim_expired');
    } finally {
      console.log = orig;
      setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
    }
    assert.equal(bootAtMs(), T - 24 * 60 * MIN, '시험 시계를 바꾸면 깨어남 기록도 지운다(다음 시험에 새지 않게)');
  });
  test('⭐ 줄 생존 — 대기 주소를 10분 넘게 안 부르면 자동 양보 · 부르는 동안은 줄에 남는다', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive', minutes: 60 }));
    const alive = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' }));
    const ghost = okOf(claimMachine({ agentId: C, machines: ['mac'], mode: 'shared' }));
    for (let i = 0; i < 4; i++) {
      tick(4 * MIN);
      okOf(waitSnapshot('mac', alive.claimId, true));
    }
    assert.deepEqual(swept(), { expired: 0, timedOut: 1, granted: 0 });
    refusal(releaseClaim({ agentId: C, claimId: ghost.claimId }), 'claim_expired');
    assert.equal(okOf(waitSnapshot('mac', alive.claimId, false)).position, 1);
    okOf(releaseClaim({ agentId: B, claimId: alive.claimId }));
    assert.equal(
      okOf(waitSnapshot('mac', alive.claimId, false)).status,
      'yielded',
      '줄에서 스스로 빠지면 양보',
    );
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
  });
});

describe('강제 해제 — 사용자만 (설계 §6.3)', () => {
  test('쥔 잠금을 풀고 다음 차례를 잡아 준다 · 기록에 ip·ua · 그 뒤 연장 = claim_forced', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'exclusive' }));
    const q = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'shared' }));
    const f = okOf(
      forceRelease(
        { machine: 'mac', claimId: h.claimId, reason: '세션이 죽은 채 쥐고 있음' },
        { ip: '192.168.0.5', ua: 'Mozilla/5.0' },
      ),
    );
    assert.equal(f.status, 'forced');
    assert.equal(okOf(waitSnapshot('mac', q.claimId, false)).status, 'held');
    refusal(extendClaim({ agentId: A, claimId: h.claimId }), 'claim_forced');
    refusal(forceRelease({ machine: 'mac', claimId: h.claimId }, {}), 'claim_not_active');
    refusal(forceRelease({ machine: 'rig', claimId: q.claimId }, {}), 'claim_not_found');
    const ev = sqlite
      .prepare(
        "SELECT ip, ua, reason FROM machine_events WHERE kind = 'forced' ORDER BY id DESC LIMIT 1",
      )
      .get() as { ip: string; ua: string; reason: string };
    assert.deepEqual(ev, {
      ip: '192.168.0.5',
      ua: 'Mozilla/5.0',
      reason: '세션이 죽은 채 쥐고 있음',
    });
    okOf(releaseClaim({ agentId: B, claimId: q.claimId }));
  });
});

describe('규칙이 바뀌면 줄을 다시 판정한다 · 쓰는 모드는 못 지운다', () => {
  test('dds×dds 를 풀면 줄의 dds 가 바로 잡힌다', () => {
    const h = okOf(claimMachine({ agentId: A, machines: ['mac'], mode: 'dds' }));
    const q = okOf(claimMachine({ agentId: B, machines: ['mac'], mode: 'dds' }));
    assert.equal(q.status, 'queued');
    const v = machineDetail('mac')!.rulesVersion;
    refusal(
      setMachineModes({
        agentId: A,
        machine: 'mac',
        modes: ['exclusive', 'shared'],
        conflicts: [],
        baseVersion: v,
        reason: 'dds 제거',
      }),
      'mode_in_use',
    );
    okOf(
      setMachineModes({
        agentId: B,
        machine: 'mac',
        modes: ['exclusive', 'dds', 'shared'],
        conflicts: [],
        baseVersion: v,
        reason: 'H-118 뒤 dds 끼리 같이 돈다',
      }),
    );
    assert.equal(okOf(waitSnapshot('mac', q.claimId, false)).status, 'held');
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
    okOf(releaseClaim({ agentId: B, claimId: q.claimId }));
  });
});

describe('기록 — 모든 전이가 events 에 한 줄', () => {
  test('사건 종류가 순서대로 남는다(만들기·등록·규칙·잡기·줄·풀기·만료·양보·강제)', () => {
    const k = new Set(events('mac'));
    for (const kind of [
      'created',
      'joined',
      'left',
      'rules_changed',
      'requested',
      'granted',
      'extended',
      'released',
      'yielded',
      'queue_timeout',
      'expired',
      'forced',
    ])
      assert.ok(k.has(kind), `${kind} 가 기록에 없다`);
    assert.equal(
      machineDetail('mac')!.recentEnded.some((e) => e.status === 'expired'),
      true,
      '최근 만료가 보인다',
    );
  });
});

describe('조회 — 등록 에이전트(D1)', () => {
  test('삭제된 에이전트는 머신 조회에서 빠진다 · 온라인 여부를 함께 준다', () => {
    const before = machineDetail('mac')!.memberList.map((x) => x.agentId);
    assert.ok(before.includes(D));
    sqlite.prepare("UPDATE agents SET status = 'deleted' WHERE id = ?").run(D);
    sqlite.prepare("UPDATE agents SET status = 'offline' WHERE id = ?").run(C);
    const d = machineDetail('mac')!;
    assert.ok(!d.memberList.some((x) => x.agentId === D));
    assert.equal(d.memberList.find((x) => x.agentId === C)?.online, false);
    assert.equal(d.members, d.memberList.length);
    assert.equal(d.online, d.memberList.filter((x) => x.online).length);
  });
});

describe('상세 — 오늘 잡힌 수(허브 현지 자정부터) (2026-10-12)', () => {
  test('⭐ 자정을 넘으면 0 부터 다시 센다 · 지금 쥔 것도 센다 · 줄에서 못 잡은 것은 안 센다', () => {
    const FP = fpOf('DASH-UUID-0001');
    okOf(joinMachine({ agentId: A, fingerprint: FP, name: 'dash' }));
    okOf(joinMachine({ agentId: C, fingerprint: FP }));
    // 현지 시각 생성자 — 허브 프로세스 시간대가 무엇이든 "그날 23:50"
    T = new Date(2026, 9, 20, 23, 50).getTime();
    const first = okOf(claimMachine({ agentId: A, machines: ['dash'], mode: 'exclusive' }));
    tick(1000);
    const waiting = okOf(claimMachine({ agentId: C, machines: ['dash'], mode: 'shared' }));
    assert.equal(waiting.status, 'queued');
    let d = machineDetail('dash')!;
    assert.equal(d.todayClaims, 1, '쥔 것 1 · 줄에 선 것은 안 센다');
    assert.equal(d.todaySince.slice(0, 16), '2026-10-20T00:00');
    assert.deepEqual(d.grantableNow, []);
    okOf(releaseClaim({ agentId: A, claimId: first.claimId })); // 줄의 C 가 잡힌다(23:50)
    d = machineDetail('dash')!;
    assert.equal(d.todayClaims, 2);
    okOf(releaseClaim({ agentId: C, claimId: waiting.claimId }));
    assert.deepEqual(
      machineDetail('dash')!.grantableNow,
      ['exclusive', 'shared'],
      '빈 머신은 무엇이든',
    );
    tick(20 * MIN); // 다음 날 00:10
    d = machineDetail('dash')!;
    assert.equal(d.todayClaims, 0, '자정을 넘었다');
    assert.equal(d.todaySince.slice(0, 16), '2026-10-21T00:00');
    okOf(claimMachine({ agentId: A, machines: ['dash'], mode: 'shared' }));
    assert.equal(machineDetail('dash')!.todayClaims, 1);
    okOf(joinMachine({ agentId: C, fingerprint: fpOf('DASH-UUID-0002'), name: 'dash2' }));
    okOf(claimMachine({ agentId: C, machines: ['dash2'], mode: 'shared' }));
    assert.equal(machineDetail('dash')!.todayClaims, 1, '다른 머신의 잠금은 안 센다');
    assert.equal(machineDetail('dash2')!.todayClaims, 1);
  });
});
