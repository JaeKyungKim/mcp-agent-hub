// 머신 잠금 2단계(2026-10-13 · docs/DESIGN-machine-lock-2.md) — 서버가 지키는 잠금을 진짜 DB(임시)에 대고 끝까지 밟는다.
//   §1 생존 신호(메모리) · §2 자동 연장(MCP 잠금만 · 상한 · M5) · §3 줄 생존 · §4 허브 알림 M1~M5 · 답장 거절 · 읽기 경로 ·
//   §5 잠금 잃음 M6 · 알림이 상태 전이와 같은 트랜잭션.
// 시계는 setClockForTest 로 밀고, 신호는 signals.ts 를 직접 부른다(세션 길 index.ts 의 배선은 끝의 정적 게이트가 본다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { db, sqlite } from '../src/db';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import {
  setClockForTest,
  joinMachine,
  setMachineModes,
  claimMachine,
  extendClaim,
  releaseClaim,
  forceRelease,
  sweepMachines,
  machineDetail,
  type Refusal,
  type Who,
} from '../src/machines/store';
import {
  noteSignal,
  noteSessionRequest,
  forgetSessionSignals,
  signalAt,
  pruneSignals,
  resetSignalsForTest,
  setOpenStreamSessions,
} from '../src/machines/signals';
import { setLogSinksForTest } from '../src/util/log';
import { deliverSystem, MACHINES_SENDER } from '../src/messaging/system';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerReadMessages } from '../src/tools/read-messages';
import { registerGetMessage } from '../src/tools/get-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerSendMessage } from '../src/tools/send-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerReadMessages,
  registerGetMessage,
  registerReplyMessage,
  registerSendMessage,
  registerSendDirectMessage,
]);
const MIN = 60_000;
let T = Date.parse('2026-10-13T00:00:00.000Z');
const tick = (ms: number) => (T += ms);
const A = 'st-p-a';
const B = 'st-p-b';
const C = 'st-p-c';
const D = 'st2-q-d'; // 다른 워크스페이스
const SCRIPT: Who = { ip: '192.168.0.9', ua: 'curl/8.21.0' }; // 감싸기 스크립트(REST) 흉내
let app: Awaited<ReturnType<typeof buildApiApp>>;

const fpOf = (s: string) =>
  createHash('sha256')
    .update(FINGERPRINT_PREFIX + s, 'utf8')
    .digest('hex');
function okOf<T extends { ok: boolean }>(r: T | Refusal): Exclude<T, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<T, Refusal>;
}
/** 새 머신 — A·B·C·D 등록 · 규칙 exclusive·dds·shared + dds×dds. */
function machine(name: string): string {
  for (const id of [A, B, C, D]) okOf(joinMachine({ agentId: id, fingerprint: fpOf(name), name }));
  okOf(
    setMachineModes({
      agentId: A,
      machine: name,
      modes: ['exclusive', 'dds', 'shared'],
      conflicts: [['dds', 'dds']],
      baseVersion: 1,
      reason: '시험',
    }),
  );
  return name;
}
interface Notice {
  id: number;
  content: string;
  from_system: string | null;
  from_agent_id: string | null;
  workspace_id: string | null;
  is_direct: number;
  type: string;
  status: string;
}
const notices = (to: string, sinceId = 0): Notice[] =>
  sqlite
    .prepare(
      `SELECT m.id, m.content, m.from_system, m.from_agent_id, m.workspace_id, m.is_direct, m.type, t.status
         FROM message_targets t JOIN messages m ON m.id = t.message_id
        WHERE t.to_agent_id = ? AND m.from_system IS NOT NULL AND m.id > ? ORDER BY m.id`,
    )
    .all(to, sinceId) as Notice[];
const lastMsgId = () =>
  (sqlite.prepare('SELECT coalesce(max(id), 0) FROM messages').pluck().get() as number) ?? 0;
const claimRow = (id: string) =>
  sqlite.prepare('SELECT * FROM machine_claims WHERE id = ?').get(id) as {
    status: string;
    expires_at: string;
    end_reason: string | null;
  };
const kinds = (claimId: string) =>
  (
    sqlite
      .prepare('SELECT kind, reason, after FROM machine_events WHERE claim_id = ? ORDER BY id')
      .all(claimId) as { kind: string; reason: string | null; after: string | null }[]
  ).map((e) => ({ ...e, after: e.after ? JSON.parse(e.after) : null }));
const iso = (ms: number) => new Date(ms).toISOString();

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  for (const [ws, p, l] of [
    ['st', 'p', 'a'],
    ['st', 'p', 'b'],
    ['st', 'p', 'c'],
    ['st2', 'q', 'd'],
  ]) {
    const r = await call('register_agent', { workspace: ws, project: p, laptop: l });
    assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
  }
  app = await buildApiApp();
  await app.ready();
});
beforeEach(() => resetSignalsForTest());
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

describe('기본 임대 10분 · 어느 길로 잡았나 (§2)', () => {
  test('임대를 생략하면 10분 · MCP 잠금은 허브가 늘리는 끝(상한)을 응답에 싣는다 · 스크립트 잠금은 null', () => {
    const m = machine('s2-basic');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    assert.equal(a.leaseMinutes, 10);
    assert.equal(a.expiresAt, iso(T + 10 * MIN));
    assert.equal(a.via, 'mcp');
    assert.equal(a.autoExtendUntil, iso(T + 60 * MIN), '예상이 없으면 잡힌 시각 + 60분');
    assert.match(a.autoExtendUntilLocal!, /[+-]\d{2}:\d{2}$/);
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'shared' }, SCRIPT));
    assert.equal(b.via, 'rest');
    assert.equal(b.autoExtendUntil, null);
    assert.deepEqual(kinds(b.claimId)[0].after, { via: 'rest' }, '잡기 사건에 길을 밝혀 둔다');
    const c = okOf(
      claimMachine({ agentId: C, machines: [m], mode: 'shared', expectedMinutes: 45 }),
    );
    assert.equal(c.autoExtendUntil, iso(T + 67.5 * MIN));
    for (const [id, x] of [
      [A, a],
      [B, b],
      [C, c],
    ] as const)
      okOf(releaseClaim({ agentId: id, claimId: x.claimId }));
  });
});

describe('상한 알림 시점 — 끝나기 10분 전 (§2 · 10-13 고침)', () => {
  const m5Of = (to: string, since: number, m: string) =>
    notices(to, since).filter((n) => n.content.includes(`] ${m} 잠금이 곧 끝납니다`));

  test('⭐ 임대를 길게 밝힌 잠금 — 한 번의 연장이 상한에 닿아도 그때가 아니라 끝나기 10분 전에 한 번(라이브 #6876 · #6891)', () => {
    const m = machine('s2-m5-long');
    const since = lastMsgId();
    const t0 = T;
    // 10-13 핀과 같은 꼴: 임대 150 · 예상 135 → 상한 = 135 + max(15, 67.5) = 202.5분
    const a = okOf(
      claimMachine({
        agentId: A,
        machines: [m],
        mode: 'exclusive',
        minutes: 150,
        expectedMinutes: 135,
      }),
    );
    let firstM5At = 0;
    let sawCapExtendAt = 0;
    for (let i = 1; i <= 202; i++) {
      tick(MIN);
      noteSignal(A);
      sweepMachines();
      if (!sawCapExtendAt && Date.parse(claimRow(a.claimId).expires_at) === t0 + 202.5 * MIN)
        sawCapExtendAt = T;
      if (!firstM5At && m5Of(A, since, m).length) firstM5At = T;
    }
    assert.equal(sawCapExtendAt, t0 + 75 * MIN, '반 임대(75분)에 한 번 늘어 곧장 상한에 닿았다');
    assert.equal(firstM5At, t0 + 193 * MIN, '알림은 끝(202.5분)의 10분 안에 든 첫 쓸기');
    const one = m5Of(A, since, m);
    assert.equal(one.length, 1);
    assert.match(one[0].content, /약 10분 뒤/);
    tick(MIN);
    sweepMachines();
    assert.equal(claimRow(a.claimId).status, 'expired');
    assert.equal(m5Of(A, since, m).length, 1, '두 번 보내지 않는다');
  });

  test('밝힌 임대가 상한 밖이면(늘릴 일 없음) 끝나기 10분 전에 한 번 · 신호가 없어도', () => {
    const m = machine('s2-m5-beyond');
    const since = lastMsgId();
    const t0 = T;
    const a = okOf(
      claimMachine({ agentId: A, machines: [m], mode: 'dds', minutes: 60, expectedMinutes: 10 }),
    ); // 상한 = 10 + 15 = 25분 < 임대 끝 60분
    let firstM5At = 0;
    for (let i = 1; i <= 60; i++) {
      tick(MIN);
      sweepMachines();
      if (!firstM5At && m5Of(A, since, m).length) firstM5At = T;
    }
    assert.equal(firstM5At, t0 + 50 * MIN);
    assert.equal(kinds(a.claimId).filter((e) => e.kind === 'extended').length, 0, '늘리지 않았다');
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  });

  test('이번 판정에서 만료되는 잠금에는 M5 를 보내지 않는다(M2 만)', () => {
    const m = machine('s2-m5-expire');
    const since = lastMsgId();
    const a = okOf(
      claimMachine({ agentId: A, machines: [m], mode: 'dds', minutes: 20, expectedMinutes: 1 }),
    ); // 상한 16분 < 임대 끝 20분 — 쓸기 없이 지나가 버렸다
    tick(21 * MIN);
    sweepMachines();
    assert.equal(claimRow(a.claimId).status, 'expired');
    assert.equal(m5Of(A, since, m).length, 0);
    assert.equal(
      notices(A, since).filter((n) => n.content.includes(`] ${m} 잠금이 만료됐습니다`)).length,
      1,
    );
  });
});

describe('자동 연장 — MCP 잠금만 (§2)', () => {
  test('M5 는 한 번 — 상한에 닿은 뒤 짧게 직접 연장해 자동 연장이 다시 돌다 또 닿아도(재기동 뒤에도 사건으로 안다)', () => {
    const m = machine('s2-cap2');
    const since = lastMsgId();
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds', expectedMinutes: 20 }));
    for (let i = 1; i <= 35; i++) {
      tick(MIN);
      noteSignal(A);
      if (i === 26) {
        // 상한(35분) 알림을 받고 5분만 직접 늘렸다 — 상한은 그대로(직접 끝 31분 < 35분)
        okOf(extendClaim({ agentId: A, claimId: a.claimId, minutes: 5 }));
        resetSignalsForTest(); // 허브가 다시 떴다 — M5 를 보냈다는 것은 메모리가 아니라 사건에 있다
        noteSignal(A);
      }
      sweepMachines();
    }
    const ev = kinds(a.claimId);
    assert.ok(
      ev.filter((e) => e.kind === 'extended' && e.reason === 'auto').length >= 6,
      '직접 연장 뒤 자동 연장이 다시 돌았다',
    );
    assert.equal(Date.parse(claimRow(a.claimId).expires_at), T, '다시 상한에 닿았다');
    assert.equal(ev.filter((e) => e.kind === 'auto_extend_stopped').length, 1);
    assert.equal(
      notices(A, since).filter((n) => /곧 끝납니다 — 자동 연장 상한/.test(n.content)).length,
      1,
    );
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  });

  test('⭐ 신호가 이어지면 상한까지 늘고 · 닿는 연장 때 M5 한 번 · 상한 뒤 만료 + M2(상한)', () => {
    const m = machine('s2-cap');
    const t0 = T;
    const since = lastMsgId();
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds', expectedMinutes: 20 }));
    const cap = t0 + 35 * MIN; // 20 + max(15, 10)
    let maxExp = 0;
    for (let i = 1; i <= 35; i++) {
      tick(MIN);
      noteSignal(A);
      sweepMachines();
      const r = claimRow(a.claimId);
      assert.equal(r.status, 'held', `${i}분: 신호가 이어지는 동안 쥔다`);
      maxExp = Math.max(maxExp, Date.parse(r.expires_at));
      assert.ok(Date.parse(r.expires_at) <= cap, '상한을 넘지 않는다');
    }
    assert.equal(maxExp, cap);
    const ev = kinds(a.claimId);
    const auto = ev.filter((e) => e.kind === 'extended' && e.reason === 'auto');
    assert.ok(auto.length >= 5 && auto.length <= 6, `5분 박자로 늘었다(${auto.length})`);
    assert.equal(ev.filter((e) => e.kind === 'auto_extend_stopped').length, 1);
    const m5 = notices(A, since);
    assert.equal(m5.length, 1, '상한 알림은 한 번');
    assert.match(m5[0].content, /곧 끝납니다 — 자동 연장 상한/);
    assert.match(m5[0].content, new RegExp(`extend_claim\\(claim_id="${a.claimId}"`));
    assert.match(m5[0].content, /예상 20분 \+ 여유 15분/);
    tick(MIN);
    noteSignal(A);
    sweepMachines();
    assert.equal(claimRow(a.claimId).status, 'expired', '상한 뒤에는 신호가 있어도 만료');
    const m2 = notices(A, since);
    assert.equal(m2.length, 2);
    assert.match(m2[1].content, /만료됐습니다/);
    assert.match(m2[1].content, /자동 연장 상한/);
  });

  test('⭐ 신호가 끊기면 마지막 신호 + 10분 뒤(쓸기 1분 안)에 만료 — 2배로 남지 않는다', () => {
    const m = machine('s2-dead');
    const t0 = T;
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    noteSignal(A);
    let lastSignal = T;
    let endedAt = 0;
    for (let i = 1; i <= 30 && !endedAt; i++) {
      tick(MIN);
      if (i <= 7) {
        noteSignal(A);
        lastSignal = T;
      }
      sweepMachines();
      if (claimRow(a.claimId).status === 'expired') endedAt = T;
    }
    assert.equal(lastSignal, t0 + 7 * MIN);
    assert.ok(endedAt > lastSignal + 10 * MIN, '마지막 신호 + 임대까지는 쥔다');
    assert.ok(
      endedAt <= lastSignal + 11 * MIN,
      `약 10분(쓸기 1분 포함) — 실제 ${(endedAt - lastSignal) / MIN}분`,
    );
    const n = notices(A).at(-1)!;
    assert.match(n.content, /허브 호출이 임대\(10분\) 동안 없었습니다/);
  });

  test('⭐ 감싸기 스크립트(REST)로 잡은 잠금은 신호가 있어도 늘리지 않는다(kill -9 뒤 정리 D10 을 지킨다)', () => {
    const m = machine('s2-script');
    const a = okOf(
      claimMachine({ agentId: A, machines: [m], mode: 'shared', minutes: 10 }, SCRIPT),
    );
    for (let i = 1; i <= 11; i++) {
      tick(MIN);
      noteSignal(A);
      sweepMachines();
    }
    assert.equal(claimRow(a.claimId).status, 'expired');
    assert.equal(
      kinds(a.claimId).filter((e) => e.kind === 'extended').length,
      0,
      '허브는 손대지 않는다',
    );
    assert.match(notices(A).at(-1)!.content, /감싸기 스크립트의 연장이 끊겼습니다/);
  });

  test('직접 연장(extend_claim)이 상한을 그 끝까지 올린다 · 그 직전에 자동 연장 기록을 남기지 않는다', () => {
    const m = machine('s2-direct');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds', expectedMinutes: 10 }));
    assert.equal(a.autoExtendUntil, iso(T + 25 * MIN));
    const t0 = T;
    tick(6 * MIN);
    noteSignal(A);
    const e = okOf(extendClaim({ agentId: A, claimId: a.claimId, minutes: 60 }));
    assert.equal(e.expiresAt, iso(t0 + 66 * MIN));
    assert.equal(e.autoExtendUntil, iso(t0 + 66 * MIN), '상한 = max(기본 상한, 직접 연장 끝)');
    const ev = kinds(a.claimId).filter((x) => x.kind === 'extended');
    assert.equal(ev.length, 1, '남은 임대가 절반 이하였지만 곧 바꿀 잠금이라 자동 연장을 건너뛴다');
    assert.equal(ev[0].reason, null);
    assert.deepEqual(ev[0].after, { expiresAt: iso(t0 + 66 * MIN) });
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  });

  test('⭐ 파생 역할 잠금도 세션 신호로 산다 — 세션이 쓴 ID 전부 · 세션이 끝나면 멈춘다', () => {
    const m = machine('s2-session');
    const c = okOf(claimMachine({ agentId: C, machines: [m], mode: 'dds' }));
    noteSessionRequest('sid-1', A); // 세션의 첫 신원 = A
    noteSessionRequest('sid-1', C); // 같은 세션이 C(파생 역할)로 잠금을 잡았다
    // 툴 호출 없이 GET 스트림만 열려 있다 — 11-02 부터 1분 쓸기가 열린 스트림을 신호로 적는다(옛 6분 다시 열기는 10-29 SDK keep-alive 뒤로 없다)
    setOpenStreamSessions(() => ['sid-1']);
    for (let i = 1; i <= 20; i++) {
      tick(MIN);
      sweepMachines();
    }
    assert.equal(claimRow(c.claimId).status, 'held', '열린 GET 스트림만으로 C 의 잠금이 산다');
    assert.equal(signalAt(A), T, 'A 도 같이 신호 — 마지막 쓸기 때');
    forgetSessionSignals('sid-1');
    for (let i = 1; i <= 12; i++) {
      tick(MIN);
      sweepMachines(); // 스트림은 열려 있다고 나와도 끝난 세션 — 아무에게도 신호가 안 간다
    }
    assert.equal(claimRow(c.claimId).status, 'expired');
  });

  // 11-02 소유자 "(a) 로 고치기" — 10-29 07:25 SDK 1.32.2 의 15초 keep-alive 로 Claude Code 가 GET 을 6분마다 다시 열지 않게 됐다.
  // 다시 열기만 신호였으면 툴 호출 없이 쉬는 MCP 잠금은 마지막 호출에서 약 11분 뒤 만료됐다(11-02 점검).
  test('⭐ 쉬는 MCP 잠금(11-02) — 열린 GET 스트림이 1분 쓸기마다 신호 · 스트림이 닫히면 임대 끝에 만료', () => {
    const m = machine('s2-stream');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    noteSessionRequest('sid-s', A); // claim_machine 호출 = 그 세션의 호출자 칸(from_agent_id)
    const open = new Set(['sid-s']);
    setOpenStreamSessions(() => open);
    for (let i = 1; i <= 30; i++) {
      tick(MIN);
      sweepMachines();
    }
    assert.equal(claimRow(a.claimId).status, 'held', '툴 호출 없이 30분 — 스트림이 열려 있는 동안 산다');
    assert.ok(kinds(a.claimId).some((e) => e.kind === 'extended'), '허브가 스스로 늘렸다');
    open.clear(); // 스트림이 닫혔다(창을 닫음 · 세션은 아직 수거 전)
    for (let i = 1; i <= 12; i++) {
      tick(MIN);
      sweepMachines();
    }
    assert.equal(claimRow(a.claimId).status, 'expired', '마지막 신호에서 임대(10분) + 쓸기 지연 안에 풀린다');
  });

  test('열린 스트림 공급자가 던져도 쓸기는 돈다 — 만료는 그대로 · error 한 줄', () => {
    const m = machine('s2-stream-throw');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds', minutes: 2 }));
    setOpenStreamSessions(() => {
      throw new Error('boom');
    });
    const errs: string[] = [];
    const restore = setLogSinksForTest({ err: (l) => errs.push(l) });
    try {
      tick(3 * MIN);
      sweepMachines();
    } finally {
      restore();
    }
    assert.equal(claimRow(a.claimId).status, 'expired');
    assert.ok(errs.some((l) => l.includes('쓸기 실패: 열린 스트림 신호 — boom')), errs.join('\n'));
  });
});

describe('줄 생존 · M4 (§3)', () => {
  test('⭐ MCP 줄은 신호로 남고 스크립트 줄은 신호와 무관하게 빠진다 · M4 는 MCP 만', () => {
    const m = machine('s2-queue');
    const h = okOf(claimMachine({ agentId: A, machines: [m], mode: 'exclusive', minutes: 120 }));
    const bq = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    const cq = okOf(claimMachine({ agentId: C, machines: [m], mode: 'shared' }, SCRIPT));
    const since = lastMsgId();
    for (let i = 0; i < 4; i++) {
      tick(4 * MIN);
      noteSignal(B);
      noteSignal(C); // C 의 Claude Code 세션은 살아 있어도 스크립트 줄은 대기 주소로만 산다
      sweepMachines();
    }
    assert.equal(claimRow(bq.claimId).status, 'queued', '대기 주소를 안 불러도 신호로 남는다');
    assert.equal(claimRow(cq.claimId).end_reason, 'queue_timeout');
    assert.equal(notices(C, since).length, 0, '스크립트 줄엔 M4 를 안 보낸다');
    tick(11 * MIN);
    sweepMachines();
    assert.equal(claimRow(bq.claimId).end_reason, 'queue_timeout', '신호도 끊기면 빠진다');
    const m4 = notices(B, since);
    assert.equal(m4.length, 1);
    assert.match(m4[0].content, /줄에서 빠졌습니다/);
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
  });

  test('⭐ 줄 선 MCP 요청도 열린 GET 스트림으로 남는다(11-02) — 대기 주소 · 툴 호출 없이', () => {
    const m = machine('s2-stream-q');
    const h = okOf(claimMachine({ agentId: A, machines: [m], mode: 'exclusive', minutes: 120 }));
    const bq = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    noteSessionRequest('sid-b', B);
    setOpenStreamSessions(() => ['sid-b']);
    for (let i = 0; i < 15; i++) {
      tick(MIN);
      sweepMachines();
    }
    assert.equal(claimRow(bq.claimId).status, 'queued', '10분 줄 생존을 넘겨도 스트림이 열려 있으면 남는다');
    okOf(releaseClaim({ agentId: A, claimId: h.claimId }));
    assert.equal(claimRow(bq.claimId).status, 'held', '앞이 풀리면 잡힌다');
    okOf(releaseClaim({ agentId: B, claimId: bq.claimId }));
  });
});

describe('넘겨줌 M1 · 강제 해제 M3 (§4)', () => {
  test('⭐ 줄에서 기다린 MCP 요청이 잡히면 M1 · 바로 잡힌 것 · 스크립트 줄은 알림 없음', () => {
    const m = machine('s2-handoff');
    const since = lastMsgId();
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    noteSignal(B);
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    assert.equal(b.status, 'queued');
    tick(MIN);
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
    assert.equal(notices(A, since).length, 0, '바로 잡힌 쪽에는 알림이 없다(잡기 응답이 곧 알림)');
    const m1 = notices(B, since);
    assert.equal(m1.length, 1);
    assert.match(m1[0].content, /잡혔습니다\(dds\)/);
    assert.match(
      m1[0].content,
      new RegExp(`할 일: .*release_machine\\(claim_id="${b.claimId}"\\)`),
    );
    const c = okOf(claimMachine({ agentId: C, machines: [m], mode: 'dds' }, SCRIPT));
    assert.equal(c.status, 'queued');
    tick(MIN);
    okOf(releaseClaim({ agentId: B, claimId: b.claimId }));
    assert.equal(claimRow(c.claimId).status, 'held');
    assert.equal(notices(C, since).length, 0, '스크립트는 대기 주소로 바로 안다');
    okOf(releaseClaim({ agentId: C, claimId: c.claimId }));
  });

  test('강제 해제 — 쥔 잠금은 길과 무관하게 M3 · 줄에서 뺀 요청은 MCP 만', () => {
    const m = machine('s2-force');
    const since = lastMsgId();
    const admin: Who = { ip: '192.168.0.5', ua: 'Mozilla/5.0' };
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'exclusive' }));
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    const c = okOf(claimMachine({ agentId: C, machines: [m], mode: 'dds' }, SCRIPT));
    okOf(forceRelease({ machine: m, claimId: c.claimId, reason: '스크립트 줄 정리' }, admin));
    okOf(forceRelease({ machine: m, claimId: b.claimId }, admin));
    okOf(forceRelease({ machine: m, claimId: a.claimId, reason: '세션이 죽은 채' }, admin));
    assert.match(notices(A, since)[0].content, /강제로 풀었습니다.*\n.*이유: 세션이 죽은 채/);
    assert.match(notices(B, since)[0].content, /줄에서 사용자가 요청을 뺐습니다/);
    assert.equal(notices(C, since).length, 0);
    const d = okOf(claimMachine({ agentId: D, machines: [m], mode: 'shared' }, SCRIPT));
    okOf(forceRelease({ machine: m, claimId: d.claimId }, admin));
    assert.match(notices(D, since)[0].content, /강제로 풀었습니다/, '스크립트가 쥔 잠금에도 M3');
  });
});

describe('잠금 잃음 M6 (§5)', () => {
  /** A 가 dds 를 쥐었다가 신호 없이 만료되게 한다 — 끝난 시각을 돌려준다. */
  function loseLock(m: string, mode = 'dds'): { claimId: string; endedAt: number } {
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode }));
    for (let i = 0; i < 12 && claimRow(a.claimId).status === 'held'; i++) {
      tick(MIN);
      sweepMachines();
    }
    assert.equal(claimRow(a.claimId).status, 'expired');
    return { claimId: a.claimId, endedAt: T };
  }
  // 머신 이름으로 거른다 — 앞 시험들이 남긴 끝난 잠금(예: s2-force 의 강제 해제)도 같은 쓸기가 판정한다.
  const lostNotices = (since: number, m: string) =>
    notices(A, since).filter((n) => n.content.includes(`] ${m} 잠금을 잃은 동안`));

  test('⭐ 남이 같이 못 도는 모드로 잡은 **뒤에** 돌아와야 한 번 — 끝나자마자 온 신호는 보류했다가 보낸다', () => {
    const m = machine('s2-lost');
    const since = lastMsgId();
    const lost = loseLock(m);
    tick(MIN);
    noteSignal(A); // 끝나자마자 돌아왔다 — 아직 아무도 안 잡았다
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost').length, 0);
    tick(2 * MIN);
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    assert.equal(b.status, 'held');
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost').length, 0, '신호가 잡힘보다 앞이다');
    tick(2 * MIN);
    noteSignal(A);
    sweepMachines();
    const m6 = lostNotices(since, 's2-lost');
    assert.equal(m6.length, 1);
    assert.match(m6[0].content, new RegExp(`${lost.claimId}\\(dds\\)는 .* 만료로 끝났고`));
    assert.match(m6[0].content, new RegExp(`• dds · ${B} · \\d{2}:\\d{2}~지금 쥔 중`));
    assert.match(m6[0].content, /할 일: .*무효로 보고/);
    tick(MIN);
    noteSignal(A);
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost').length, 1, '두 번 보내지 않는다');
    const ev = kinds(lost.claimId).find((e) => e.kind === 'lost_notice')!;
    assert.deepEqual(ev.after.overlaps, [b.claimId]);
    okOf(releaseClaim({ agentId: B, claimId: b.claimId }));
  });

  test('같이 돌아도 되는 모드만 잡았으면 보내지 않는다 · 다시 잡으면 지운다', () => {
    const m = machine('s2-lost2');
    const since = lastMsgId();
    loseLock(m);
    const s = okOf(claimMachine({ agentId: B, machines: [m], mode: 'shared' }));
    tick(MIN);
    noteSignal(A);
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost2').length, 0, 'dds 뒤의 shared 는 겹쳐도 된다');
    okOf(releaseClaim({ agentId: B, claimId: s.claimId }));
    // 다시 잡으면 옛 실행은 끝났다고 본다 — 그 뒤 남이 dds 를 잡아도 알리지 않는다
    const again = okOf(claimMachine({ agentId: A, machines: [m], mode: 'shared' }));
    okOf(releaseClaim({ agentId: A, claimId: again.claimId }));
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'dds' }));
    tick(MIN);
    noteSignal(A);
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost2').length, 0);
    okOf(releaseClaim({ agentId: B, claimId: b.claimId }));
  });

  test('⭐ 강제 해제도 대상 · 허브 재기동 뒤에도 DB 에서 다시 센다 · 24시간이 지나면 버린다', () => {
    const m = machine('s2-lost3');
    const since = lastMsgId();
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'exclusive' }));
    okOf(
      forceRelease({ machine: m, claimId: a.claimId }, { ip: '192.168.0.5', ua: 'Mozilla/5.0' }),
    );
    const b = okOf(claimMachine({ agentId: B, machines: [m], mode: 'shared' }));
    resetSignalsForTest(); // 허브가 다시 떴다 — 메모리 신호는 비었다
    tick(MIN);
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost3').length, 0);
    noteSignal(A);
    sweepMachines();
    assert.equal(
      lostNotices(since, 's2-lost3').length,
      1,
      'exclusive 는 무엇과도 겹친다 · 재기동 뒤에도 보낸다',
    );
    assert.match(lostNotices(since, 's2-lost3')[0].content, /사용자 강제 해제로 끝났고/);
    okOf(releaseClaim({ agentId: B, claimId: b.claimId }));

    const m2 = machine('s2-lost4');
    loseLock(m2);
    const c = okOf(claimMachine({ agentId: C, machines: [m2], mode: 'dds' }));
    tick(24 * 60 * MIN + MIN);
    noteSignal(A);
    sweepMachines();
    assert.equal(lostNotices(since, 's2-lost4').length, 0, '24시간 지난 잠금은 알리지 않는다');
    assert.equal(claimRow(c.claimId).status, 'expired', 'C 도 신호 없이 그 사이 끝났다');
  });
});

describe('알림은 상태 전이와 같은 트랜잭션 (§4)', () => {
  test('⭐ 알림을 못 쓰면 만료도 안 남는다(롤백) · 쓸 수 있게 되면 둘 다 남는다', () => {
    const m = machine('s2-tx');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    tick(11 * MIN);
    sqlite.exec(
      "CREATE TEMP TRIGGER s2_block_notice BEFORE INSERT ON messages WHEN NEW.from_system IS NOT NULL BEGIN SELECT RAISE(ABORT, 'notice blocked'); END",
    );
    const errs: string[] = [];
    const restore = setLogSinksForTest({ err: (l) => errs.push(l) });
    try {
      // 쓸기는 머신마다 따로 잡는다(리포트 #2211 머신-6) — 던지지 않고 그 머신만 오류 줄 · 그 트랜잭션은 통째로 되돌아간다
      sweepMachines();
      assert.equal(
        claimRow(a.claimId).status,
        'held',
        '만료가 롤백됐다 — "만료됐는데 알림 없음"이 없다',
      );
      assert.ok(
        errs.some((l) => l.includes('notice blocked') && l.endsWith('code=machines.sweep_failed')),
        errs.join('\n'),
      );
    } finally {
      restore();
      sqlite.exec('DROP TRIGGER s2_block_notice');
    }
    const since = lastMsgId();
    sweepMachines();
    assert.equal(claimRow(a.claimId).status, 'expired');
    assert.equal(notices(A, since).length, 1);
  });
});

describe('허브 알림 — 저장 · 읽기 · 답장 거절 (§4 · E1·E2)', () => {
  let msgId = 0;
  before(() => {
    const m = machine('s2-msg');
    const since = lastMsgId();
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    tick(11 * MIN);
    sweepMachines();
    assert.equal(claimRow(a.claimId).status, 'expired');
    msgId = notices(A, since)[0].id;
  });

  test('발신 ID 칸에 hub:machines · 에이전트·워크스페이스 칸은 비움 · DM(그래프 밖) · 할 일 줄', () => {
    const n = notices(A).find((x) => x.id === msgId)!;
    assert.equal(n.from_system, MACHINES_SENDER);
    assert.equal(n.from_agent_id, null);
    assert.equal(n.workspace_id, null);
    assert.equal(n.is_direct, 1);
    assert.equal(n.type, 'notify');
    assert.match(n.content, /^\[허브 알림 · 머신 잠금\] .+\n.+\n할 일: .+/);
    assert.equal(
      sqlite.prepare("SELECT count(*) FROM agents WHERE id LIKE 'hub:%'").pluck().get(),
      0,
      '에이전트 표에 행이 없다(E1)',
    );
    assert.equal(
      sqlite.prepare('SELECT count(*) FROM flow_edges WHERE message_id = ?').pluck().get(msgId),
      0,
    );
  });

  test('inbox 개수에 잡히고 · read_messages · get_message · REST 대화가 발신 ID 를 보여 준다', async () => {
    const box = await app.inject({ method: 'GET', url: `/agents/${A}/inbox` });
    assert.ok(box.json().pending >= 1);
    const conv = await app.inject({ method: 'GET', url: `/agents/${A}/conversations` });
    const row = conv.json().messages.find((x: { id: number }) => x.id === msgId);
    assert.equal(row.fromAgentId, MACHINES_SENDER);
    assert.equal(row.fromSystem, MACHINES_SENDER);
    assert.equal(row.direction, 'in');
    const msgs = await app.inject({ method: 'GET', url: `/messages?agent_id=${A}` });
    assert.equal(
      msgs.json().find((x: { id: number }) => x.id === msgId).fromAgentId,
      MACHINES_SENDER,
    );
    const g = await call('get_message', { msg_id: msgId, workspace: 'st' });
    assert.equal(g.from, MACHINES_SENDER);
    assert.equal(g.from_workspace, null);
    const other = await call('get_message', { msg_id: msgId, workspace: 'st2' });
    assert.equal(other.error, 'message_workspace_mismatch');
    assert.match(other.message, /허브 알림/);
    const hist = await call('read_messages', { agent_id: A, last_n: 0 });
    assert.equal(
      hist.messages.find((x: { msg_id: number }) => x.msg_id === msgId).from,
      MACHINES_SENDER,
    );
    const pend = await call('read_messages', { agent_id: A });
    const mine = pend.messages.find((x: { msg_id: number }) => x.msg_id === msgId);
    assert.equal(mine.from, MACHINES_SENDER);
    assert.equal(mine.is_direct, true);
    assert.equal(mine.from_workspace, null);
  });

  test('⭐ 답장하면 수신 전용으로 거절 — 할 일 줄을 가리키고 툴 목록은 싣지 않는다 · 아무것도 안 쓴다', async () => {
    const before = lastMsgId();
    for (const targets of [[MACHINES_SENDER], [B]]) {
      const r = await call('reply_message', {
        ref_msg_id: msgId,
        from_agent_id: A,
        targets,
        content: '확인했습니다',
      });
      assert.equal(r.error, 'system_message_no_reply');
      assert.match(
        r.message,
        /hub:machines 는 허브가 보내는 수신 전용 창구라 답장을 받지 않습니다/,
      );
      // 그대로 부를 수 있는 안내 — get_message 는 workspace 가 필수 · 허브 알림은 받는 쪽 자기 워크스페이스로 연다(리포트 #2211 중-10)
      assert.ok(r.message.includes(`get_message(msg_id=${msgId}, workspace="st")`), r.message);
      assert.ok(!/claim_machine|extend_claim|release_machine/.test(r.message), '툴 목록이 없다');
    }
    const s = await call('send_message', {
      from_agent_id: A,
      workspace: 'st',
      targets: [MACHINES_SENDER],
      content: 'x',
    });
    assert.equal(s.error, 'system_message_no_reply');
    const dm = await call('send_direct_message', {
      from_agent_id: A,
      targets: [MACHINES_SENDER],
      content: 'x',
    });
    assert.equal(dm.error, 'system_message_no_reply');
    assert.equal(lastMsgId(), before);
  });

  test('deliverSystem — 할 일이 비면 · 모르는 발신 ID 면 던진다', () => {
    const at = iso(T);
    assert.throws(
      () =>
        db.transaction(
          (tx) =>
            deliverSystem(
              tx,
              { sender: MACHINES_SENDER, to: A, title: 't', body: 'b', todo: '  ' },
              at,
            ),
          { behavior: 'immediate' },
        ),
      /할 일/,
    );
    assert.throws(
      () =>
        db.transaction(
          (tx) =>
            deliverSystem(tx, { sender: 'hub:nope', to: A, title: 't', body: 'b', todo: 'x' }, at),
          { behavior: 'immediate' },
        ),
      /모르는 허브 발신 ID/,
    );
    const id = db.transaction(
      (tx) =>
        deliverSystem(
          tx,
          { sender: MACHINES_SENDER, to: 'st-p-zz', title: 't', body: 'b', todo: 'x' },
          at,
        ),
      { behavior: 'immediate' },
    );
    assert.equal(id, null, '없는 에이전트에게는 안 보낸다');
  });
});

describe('신호가 들어오는 자리 (§1)', () => {
  test('inbox — 있는 에이전트만 · DB 에 쓰지 않는다', async () => {
    const gens = () => sqlite.prepare('SELECT name, gen FROM write_gen ORDER BY name').all();
    const g0 = gens();
    assert.equal(signalAt(B), undefined);
    assert.equal((await app.inject({ method: 'GET', url: `/agents/${B}/inbox` })).statusCode, 200);
    assert.equal(signalAt(B), T);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/agents/st-p-nope/inbox' })).statusCode,
      404,
    );
    assert.equal(signalAt('st-p-nope'), undefined, '404 인 ID 는 적지 않는다');
    assert.deepEqual(gens(), g0, 'inbox 는 무쓰기 그대로');
  });

  test('맵이 자라지 않는다 — 24시간 지난 신호는 버린다 · 세션 하나가 신호를 보내는 ID 는 16개까지', () => {
    noteSignal('st-old', T - 25 * 60 * MIN);
    noteSignal('st-young', T - 23 * 60 * MIN);
    pruneSignals(T);
    assert.equal(signalAt('st-old'), undefined);
    assert.equal(signalAt('st-young'), T - 23 * 60 * MIN);
    for (let i = 0; i < 20; i++) noteSessionRequest('sid-many', `st-id-${i}`);
    tick(1000);
    noteSessionRequest('sid-many', undefined);
    const fresh = Array.from({ length: 20 }, (_, i) => signalAt(`st-id-${i}`)).filter(
      (x) => x === T,
    );
    assert.equal(fresh.length, 16);
    forgetSessionSignals('sid-many');
  });

  test('대기 주소 — 그 잠금 주인의 신호', async () => {
    const m = machine('s2-wait');
    const c = okOf(claimMachine({ agentId: C, machines: [m], mode: 'dds' }, SCRIPT));
    resetSignalsForTest();
    const r = await app.inject({
      method: 'GET',
      url: `/machines/${m}/wait?claim=${c.claimId}&known=queued&position=9`,
    });
    assert.equal(r.statusCode, 200);
    assert.equal(signalAt(C), T);
    okOf(releaseClaim({ agentId: C, claimId: c.claimId }));
  });

  test('⭐ 정적 게이트 — MCP 세션 길(index.ts)과 머신 툴이 신호를 적는다 · 세션이 끝나면 지운다', () => {
    const idx = readFileSync(join(process.cwd(), 'src/index.ts'), 'utf8');
    const post = idx.slice(idx.indexOf("app.post('/mcp'"), idx.indexOf("app.get('/mcp'"));
    const get = idx.slice(idx.indexOf("app.get('/mcp'"), idx.indexOf("app.delete('/mcp'"));
    const cleanup = idx.slice(
      idx.indexOf('function cleanupSession'),
      idx.indexOf('const MCP_BODY_LIMIT'),
    );
    // 호출자 칸 중 세션 신원(또는 파생 역할)만 — 거절될 남의 ID 는 신호가 아니다(리포트 #2211 머신-3 · src/auth/principal.ts acceptedCallerOf)
    assert.match(post, /noteSessionRequest\(sessionId, acceptedCallerOf\(sessionId, msg\)\)/); // 묶음 원소마다(#2211 뼈대-9 · rpcMessages)
    assert.match(get, /noteSessionRequest\(sessionId, undefined\)/);
    assert.match(cleanup, /forgetSessionSignals\(sid\)/);
    // 11-02 — 열린 GET 스트림의 세션 표를 신호 모듈에 건다 · 1분 쓸기가 판정(settle) 전에 그 신호를 적는다
    assert.match(idx, /setOpenStreamSessions\(\(\) => Object\.keys\(sessionMeta\)\.filter\(\(sid\) => sessionMeta\[sid\]\.openStreams > 0\)\);/);
    const store = readFileSync(join(process.cwd(), 'src/machines/store.ts'), 'utf8');
    const sweep = store.slice(store.indexOf('export function sweepMachines'), store.indexOf('export function startMachineSweeper'));
    assert.ok(sweep.includes('noteOpenStreams();'), '쓸기가 열린 스트림 신호를 적는다');
    assert.ok(sweep.indexOf('noteOpenStreams();') < sweep.indexOf('settle('), '판정 전에');
    const tools = readFileSync(join(process.cwd(), 'src/tools/machines.ts'), 'utf8');
    const caller = tools.slice(
      tools.indexOf('function checkCaller'),
      tools.indexOf('const refused'),
    );
    assert.match(caller, /noteSignal\(agentId\)/);
  });

  test('⭐ 정적 게이트 — deliverSystem 은 머신 알림 문안(M1~M6)으로만 부르고 · 문안마다 할 일이 있다', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(join(process.cwd(), 'src'));
    let calls = 0;
    for (const f of files) {
      if (f.endsWith(join('messaging', 'system.ts'))) continue; // 정의
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/deliverSystem\(\s*tx,\s*\{([^}]*)\}/g)) {
        calls++;
        // 문안(M1~M6)을 펼치거나 · 문안을 받은 notify 의 x 를 펼치거나 · todo 를 직접 적는다
        // (다국어 2단계 — 문안은 허브 언어로 만든다: ...inHubLang(() => M3(…)) · notify 의 ...inHubLang(build))
        assert.match(m[1], /\.\.\.M[1-6]\(|\.\.\.x\b|\.\.\.inHubLang\(\(\) => M[1-6]\(|\.\.\.inHubLang\(build\)|todo:/, `${f}: 할 일 없는 호출 — ${m[1]}`);
      }
    }
    assert.ok(calls >= 3, `호출부를 못 찾았다(${calls}) — 게이트가 헛돈다`);
    const store = readFileSync(join(process.cwd(), 'src/machines/store.ts'), 'utf8');
    const notifyCalls = [...store.matchAll(/\bnotify\(([^,\n]+),\s*([^\n]+)/g)];
    assert.ok(
      notifyCalls.length >= 4,
      `notify 호출부를 못 찾았다(${notifyCalls.length}) — M1·M2·M4·M5`,
    );
    for (const m of notifyCalls) assert.match(m[2], /^(\(\) => )?M[1-6]\(/, `notify 는 문안으로만: ${m[0]}`);
    for (const [k, need] of [
      ['M1', 1],
      ['M2', 1],
      ['M3', 2],
      ['M4', 1],
      ['M5', 1],
      ['M6', 1],
    ] as const) {
      const at = store.indexOf(`const ${k} = (`);
      assert.ok(at >= 0, `${k} 문안이 없다`);
      const ends = ['\nconst ', '\nfunction ', '\n/**', '\n// ─']
        .map((e) => store.indexOf(e, at + 1))
        .filter((i) => i > 0);
      const body = store.slice(at, Math.min(...ends));
      const n = [...body.matchAll(/todo:\s*\n?\s*(tr)?['`]/g)].length; // tr`…` = 다국어 2단계(글의 언어)
      assert.ok(n >= need, `${k} 에 할 일이 ${n}개(필요 ${need})`);
    }
  });
});

describe('상세 — 쓸기 결과가 화면 판정과 갈라지지 않는다', () => {
  test('자동 연장된 잠금도 상세의 쥔 쪽 임대 끝이 DB 와 같다', () => {
    const m = machine('s2-detail');
    const a = okOf(claimMachine({ agentId: A, machines: [m], mode: 'dds' }));
    for (let i = 0; i < 6; i++) {
      tick(MIN);
      noteSignal(A);
      sweepMachines();
    }
    const d = machineDetail(m)!;
    assert.equal(d.holders[0].expiresAt, claimRow(a.claimId).expires_at);
    assert.ok(Date.parse(d.holders[0].expiresAt!) > T + 5 * MIN, '늘었다');
    assert.ok(d.events.some((e) => e.kind === 'extended' && e.reason === 'auto'));
    okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  });
});
