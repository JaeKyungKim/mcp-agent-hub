// 머신 기간 이력(2026-10-14 · anchor #7199 관찰 1) — 상세는 끝난 잠금 20 · 사건 50 뿐이라 하루 치 대조가 안 됐다.
//   ① 서비스 machineHistory — [since, until) 경계 · 옛것부터 · 칸(잡은 길·쥔 시간·줄 대기·연장 직접/자동) · 사건 · 거절
//   ② REST GET /machines/:name/history — camelCase · 실패는 HTTP 상태
//   ③ MCP get_machines(since) — snake · 한도를 넘으면 사건부터 빼고 잠금을 잘라 next_since · 이어 받으면 빠짐·겹침 없음
//   ④ fitHistory 순수 함수 경계(한도와 딱 같은 크기 · 사건만 뺀 안내 · 잠금 0건 — 리포트 #2211 판별력 · 11-14 묶음 M 돌연변이 audit3-m-machines)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { fitHistory, parseTimeArg } from '../src/machines/history';
import { isDay } from '../src/util/local-time';
import {
  claimMachine,
  extendClaim,
  joinMachine,
  machineHistory,
  releaseClaim,
  setClockForTest,
  setMachineModes,
  type Refusal,
} from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerGetMachines } from '../src/tools/machines';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerGetMachines]);
const MIN = 60_000;
const T0 = Date.parse('2026-10-14T01:00:00.000Z');
let T = T0;
const A = 'mh-p-a';
const B = 'mh-p-b';
const iso = (ms: number) => new Date(ms).toISOString();
let app: FastifyInstance;
const ids: string[] = [];

function okOf<T extends { ok: boolean }>(r: T | Refusal): Exclude<T, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<T, Refusal>;
}
function refusal(r: { ok: boolean }, code: string) {
  assert.equal(r.ok, false);
  assert.equal((r as Refusal).error, code);
}

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  for (const l of ['a', 'b']) {
    const r = await call('register_agent', { workspace: 'mh', project: 'p', laptop: l });
    assert.ok(!r.error, JSON.stringify(r));
  }
  const fp = createHash('sha256').update(`${FINGERPRINT_PREFIX}mh-box`, 'utf8').digest('hex');
  okOf(joinMachine({ agentId: A, fingerprint: fp, name: 'mh-box' }));
  okOf(joinMachine({ agentId: B, fingerprint: fp }));
  okOf(
    setMachineModes({
      agentId: A,
      machine: 'mh-box',
      modes: ['exclusive', 'dds', 'shared'],
      conflicts: [['dds', 'dds']],
      baseVersion: 1,
      reason: '시험',
    }),
  );
  // T0: A 가 dds 를 잡고(MCP) · B 가 dds 로 줄(스크립트) · 3분 뒤 A 가 직접 연장 · 10분에 풀면 B 가 넘겨받는다
  const a = okOf(
    claimMachine({ agentId: A, machines: ['mh-box'], mode: 'dds', expectedMinutes: 20 }),
  );
  const b = okOf(
    claimMachine(
      { agentId: B, machines: ['mh-box'], mode: 'dds' },
      { ip: '192.168.0.9', ua: 'curl/8' },
    ),
  );
  T += 3 * MIN;
  okOf(extendClaim({ agentId: A, claimId: a.claimId, minutes: 10 }));
  T += 7 * MIN;
  okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  T += 5 * MIN;
  okOf(releaseClaim({ agentId: B, claimId: b.claimId }));
  ids.push(a.claimId, b.claimId);
  // 그 뒤 한 시간 간격 shared 셋(긴 설명 — MCP 한도 시험용은 아래 ③ 에서 따로 쌓는다)
  for (let i = 0; i < 3; i++) {
    T = T0 + (i + 1) * 60 * MIN;
    const c = okOf(
      claimMachine({ agentId: A, machines: ['mh-box'], mode: 'shared', note: `run ${i}` }),
    );
    T += MIN;
    okOf(releaseClaim({ agentId: A, claimId: c.claimId }));
    ids.push(c.claimId);
  }
  app = await buildApiApp();
  await app.ready();
});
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

describe('① machineHistory', () => {
  test('⭐ [since, until) — since 에 요청된 것은 들고 until 에 요청된 것은 뺀다 · 옛것부터', () => {
    const h = okOf(machineHistory('mh-box', { since: iso(T0), until: iso(T0 + 120 * MIN) }));
    assert.deepEqual(
      h.claims.map((c) => c.claimId),
      ids.slice(0, 3),
      'T0 의 둘 + 60분 째 하나(120분 째는 until 이라 빠진다)',
    );
    assert.equal(h.total, 3);
    assert.equal(h.truncated, false);
    const all = okOf(machineHistory('mh-box', { since: iso(T0), until: iso(T0 + 10 * 60 * MIN) }));
    assert.equal(all.total, 5);
    assert.ok(all.claims.every((c, i, xs) => i === 0 || xs[i - 1].requestedAt <= c.requestedAt));
  });
  test('칸 — 잡은 길 · 쥔 시간 · 줄 대기 · 연장 직접/자동 · 현지 시각', () => {
    const h = okOf(machineHistory('mh-box', { since: iso(T0), until: iso(T0 + 30 * MIN) }));
    const [a, b] = h.claims;
    assert.equal(a.via, 'mcp');
    assert.equal(b.via, 'rest');
    assert.equal(a.heldMinutes, 10);
    assert.equal(a.waitedMinutes, 0);
    assert.equal(a.extendedDirect, 1);
    assert.equal(a.extendedAuto, 0);
    assert.equal(b.waitedMinutes, 10, '줄에서 10분 기다렸다 넘겨받았다');
    assert.equal(b.heldMinutes, 5);
    assert.equal(a.expectedMinutes, 20);
    assert.match(a.requestedAtLocal!, /[+-]\d{2}:\d{2}$/);
  });
  test('사건은 includeEvents 일 때만 · 개수는 늘 · 기간 안의 것만', () => {
    const plain = okOf(machineHistory('mh-box', { since: iso(T0), until: iso(T0 + 30 * MIN) }));
    assert.equal(plain.events, undefined);
    assert.ok(
      plain.eventsTotal >= 6,
      `requested×2 · granted×2 · extended · released×2 … (${plain.eventsTotal})`,
    );
    const ev = okOf(
      machineHistory('mh-box', { since: iso(T0), until: iso(T0 + 30 * MIN), includeEvents: true }),
    );
    assert.equal(ev.events!.length, ev.eventsTotal);
    assert.ok(ev.events!.every((e) => e.at >= iso(T0) && e.at < iso(T0 + 30 * MIN)));
  });
  test('until 생략 = 지금 · YYYY-MM-DD = 허브 현지 자정', () => {
    const h = okOf(machineHistory('mh-box', { since: iso(T0) }));
    assert.equal(h.until, iso(T));
    const d = new Date(T0);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    assert.equal(parseTimeArg(day), midnight);
    assert.equal(okOf(machineHistory('mh-box', { since: day })).since, iso(midnight));
  });
  test('⭐ 달력에 없는 날은 거절 — 2026-13-01 · 2026-02-30 · ISO 의 날 칸 넘침도(조용히 다음 날로 굴리지 않는다 · 리포트 #2211 머신-7)', () => {
    for (const bad of ['2026-13-01', '2026-02-30', '2026-02-29', '2026-00-10', '2026-04-31', '2026-02-30T00:00:00Z', '2026-04-31T10:00:00+09:00']) {
      assert.equal(parseTimeArg(bad), null, bad);
    }
    assert.equal(parseTimeArg('2028-02-29'), new Date(2028, 1, 29).getTime(), '윤년 2월 29일은 있다');
    assert.equal(parseTimeArg('2026-12-31T23:59:59Z'), Date.parse('2026-12-31T23:59:59Z'));
    assert.equal(isDay('2026-02-28'), true);
    assert.equal(isDay('2026-02-30'), false);
    assert.equal(isDay('2026/10/30'), false, '꼴이 다르면 아니다');
    refusal(machineHistory('mh-box', { since: '2026-13-01' }), 'invalid_since');
    refusal(machineHistory('mh-box', { since: iso(T0), until: '2026-02-30' }), 'invalid_until');
  });
  test('거절 — 없는 머신 · 못 읽는 since/until · 거꾸로 된 기간(조용히 넓히지 않는다)', () => {
    refusal(machineHistory('nope', { since: iso(T0) }), 'machine_not_found');
    assert.equal(parseTimeArg('yesterday'), null, '못 읽으면 NaN 이 아니라 null');
    refusal(machineHistory('mh-box', { since: 'yesterday' }), 'invalid_since');
    refusal(machineHistory('mh-box', { since: undefined }), 'invalid_since');
    refusal(machineHistory('mh-box', { since: iso(T0), until: 'later' }), 'invalid_until');
    refusal(machineHistory('mh-box', { since: iso(T0), until: iso(T0) }), 'invalid_range');
  });
});

describe('② REST GET /machines/:name/history', () => {
  test('camelCase · events=1 · 실패는 400/404', async () => {
    const r = await app.inject({
      method: 'GET',
      url: `/machines/mh-box/history?since=${encodeURIComponent(iso(T0))}&until=${encodeURIComponent(iso(T0 + 30 * MIN))}&events=1`,
    });
    assert.equal(r.statusCode, 200);
    const j = r.json();
    assert.equal(j.claims[0].claimId, ids[0]);
    assert.equal(j.claims[1].via, 'rest');
    assert.ok(Array.isArray(j.events) && j.events.length === j.eventsTotal);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/machines/mh-box/history?since=x' })).statusCode,
      400,
    );
    assert.equal(
      (await app.inject({ method: 'GET', url: '/machines/nope/history?since=2026-10-14' }))
        .statusCode,
      404,
    );
  });
});

describe('③ MCP get_machines(since)', () => {
  test('snake · machine 없이 since 면 거절 · since 없이 until 이면 거절 · 상세는 그대로', async () => {
    const h = await call('get_machines', {
      machine: 'mh-box',
      since: iso(T0),
      until: iso(T0 + 30 * MIN),
    });
    assert.equal(h.claims[0].claim_id, ids[0]);
    assert.equal(h.truncated, false);
    assert.equal((await call('get_machines', { since: iso(T0) })).error, 'machine_required');
    assert.equal(
      (await call('get_machines', { machine: 'mh-box', until: iso(T) })).error,
      'since_required',
    );
    const d = await call('get_machines', { machine: 'mh-box' });
    assert.ok(Array.isArray(d.recent_ended), '상세 응답은 예전 모양');
  });
  test('⭐ 한도를 넘으면 잘라서 next_since — 이어 받으면 빠짐·겹침 없이 전부', async () => {
    const start = T0 + 10 * 60 * MIN;
    const note = '긴 설명 '.repeat(60); // 약 300자
    const made: string[] = [];
    for (let i = 0; i < 120; i++) {
      T = start + i * MIN;
      const c = okOf(claimMachine({ agentId: A, machines: ['mh-box'], mode: 'shared', note }));
      T += 30_000;
      okOf(releaseClaim({ agentId: A, claimId: c.claimId }));
      made.push(c.claimId);
    }
    const got: string[] = [];
    let since = iso(start);
    for (let page = 0; page < 20; page++) {
      const r = await call('get_machines', {
        machine: 'mh-box',
        since,
        until: iso(start + 200 * MIN),
      });
      assert.equal(r.total, 120 - got.length, '자르기 전 개수는 그 since 부터의 전부');
      assert.ok(JSON.stringify(r, null, 2).length <= 40_000, '클라이언트 한도 안');
      got.push(...r.claims.map((c: { claim_id: string }) => c.claim_id));
      if (!r.truncated) break;
      assert.ok(r.next_since && r.returned >= 1);
      assert.match(r.note, /이어 받기/);
      since = r.next_since;
    }
    assert.deepEqual(got, made, '이어 받은 결과가 순서대로 전부');
  });
});

describe('④ fitHistory', () => {
  const claims = Array.from({ length: 10 }, (_, i) => ({
    requested_at: `2026-10-14T00:0${i}:00.000Z`,
    x: 'y'.repeat(100),
  }));
  const events = Array.from({ length: 10 }, () => ({ e: 'z'.repeat(200) }));
  const size = (p: unknown) => JSON.stringify(p, null, 2).length;
  test('한도 안이면 그대로(사건 포함 · truncated false · note 없음)', () => {
    const f = fitHistory({ head: { machine: 'm' }, claims, events }, 1_000_000);
    assert.equal(f.payload.truncated, false);
    assert.equal((f.payload.events as unknown[]).length, 10);
    assert.equal(f.payload.note, undefined);
    // 한도와 딱 같은 크기도 "안" 이다(넘을 때만 줄인다)
    const exact = fitHistory({ head: { machine: 'm' }, claims, events }, f.size);
    assert.deepEqual(exact, f);
  });
  test('넘치면 사건부터 뺀다 → 그래도 넘치면 잠금을 뒤에서 자른다 · 최소 1건', () => {
    const noEvSize = size(fitHistory({ head: {}, claims }, 1_000_000).payload);
    const a = fitHistory({ head: {}, claims, events }, noEvSize + 200);
    assert.equal(a.payload.events_omitted, true);
    assert.equal(a.payload.truncated, false);
    // 사건만 뺐어도 왜 · 어디서 다 보나를 말한다(잠금은 다 실었으니 이어 받기는 없다)
    assert.match(String(a.payload.note), /사건\(events\)을 뺐고/);
    assert.doesNotMatch(String(a.payload.note), /이어 받기/);
    const b = fitHistory({ head: {}, claims, events }, 900);
    assert.equal(b.payload.truncated, true);
    assert.ok(b.size <= 900 || b.payload.returned === 1);
    assert.equal(b.payload.next_since, claims[b.payload.returned as number].requested_at);
    const c = fitHistory({ head: {}, claims, events }, 10);
    assert.equal(c.payload.returned, 1, '0건이면 이어 받기가 제자리에서 돈다');
  });
  test('잠금이 0건이면 한도가 아무리 작아도 0건(없는 잠금을 1건으로 세지 않는다 · 이어 받기 없음)', () => {
    const f = fitHistory({ head: {}, claims: [], events }, 10);
    assert.equal(f.payload.returned, 0);
    assert.deepEqual(f.payload.claims, []);
    assert.equal(f.payload.truncated, false);
    assert.equal(f.payload.next_since, undefined);
  });
});
