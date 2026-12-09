// 머신 잠금 REST(src/api/routes/machines.ts) — 목록·상세 · 잡기/연장/풀기(사설망) · 강제 해제(사용자) · ⭐ 대기 주소(긴 폴링)를
// **진짜 HTTP 소켓**으로 밟는다(inject 로는 연결 끊김·응답 close 의 의미가 안 보인다) · MCP 와 같은 답(같은 서비스).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { hostPolicy } from '../src/util/host-check';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerGetMachines } from '../src/tools/machines';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import { joinMachine, setClockForTest, sweepMachines, waiterCount } from '../src/machines/store';
import { snakeKeys } from '../src/util/snake-keys';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerGetMachines]);
const FP = createHash('sha256')
  .update(FINGERPRINT_PREFIX + 'MAC-UUID-REST', 'utf8')
  .digest('hex');
const A = 'mr-p-a';
const B = 'mr-p-b';
const LAN = '192.168.0.7';
type WaitJson = { changed: boolean; status: string; waitUrl?: string };

let app: FastifyInstance;
let base = '';

before(async () => {
  await call('register_agent', { workspace: 'mr', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'mr', project: 'p', laptop: 'b' });
  assert.ok(joinMachine({ agentId: A, fingerprint: FP, name: 'mac' }).ok);
  assert.ok(joinMachine({ agentId: B, fingerprint: FP }).ok);
  // 요청은 LAN 이름(hub.lan)으로 온다 — 평문 허브는 Host 를 보므로(src/util/host-check.ts) 그 이름을 받게 한다
  app = await buildApiApp({ hostPolicy: hostPolicy({ tls: false, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'hub.lan' } }) });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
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

const j = (method: string, url: string, body?: unknown, remoteAddress = LAN) =>
  app.inject({
    method: method as 'GET',
    url,
    payload: body as object,
    remoteAddress,
    headers: { host: 'hub.lan:4001', 'user-agent': 'curl/8.21.0' },
  });

describe('읽기 — 목록·상세(camelCase) · MCP 와 같은 답', () => {
  test('GET /machines · /machines/:name · 404', async () => {
    const list = (await j('GET', '/machines')).json();
    assert.equal(list.machines[0].name, 'mac');
    assert.equal(list.machines[0].fingerprintShort, FP.slice(0, 12));
    const d = await j('GET', '/machines/mac');
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().memberList.length, 2);
    const n = await j('GET', '/machines/nope');
    assert.equal(n.statusCode, 404);
    assert.equal(n.json().error, 'machine_not_found');
  });
  test('⭐ 같은 서비스 — REST 상세를 snake_case 로 바꾸면 MCP get_machines 와 바이트까지 같다', async () => {
    const rest = (await j('GET', '/machines/mac')).json();
    const mcp = await call('get_machines', { machine: 'mac' });
    assert.deepEqual(snakeKeys(rest), mcp);
  });
});

describe('잡기 · 연장 · 풀기 (사설망 · 본문 agentId)', () => {
  let a = '';
  test('사설망 밖은 403 lan_only', async () => {
    const r = await j(
      'POST',
      '/machines/mac/claims',
      { agentId: A, mode: 'exclusive' },
      '203.0.113.9',
    );
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'lan_only');
  });
  test('잡기 → held + waitUrl(요청 Host 로) · 거절은 HTTP 상태', async () => {
    const r = await j('POST', '/machines/mac/claims', {
      agentId: A,
      mode: 'exclusive',
      minutes: 10,
      expectedMinutes: 30,
      note: 'run',
    });
    assert.equal(r.statusCode, 200);
    const v = r.json();
    a = v.claimId;
    assert.equal(v.status, 'held');
    assert.equal(
      v.waitUrl,
      `http://hub.lan:4001/machines/mac/wait?claim=${a}&known=held&position=0`,
    );
    assert.equal(
      (await j('POST', '/machines/mac/claims', { agentId: 'mr-nobody', mode: 'shared' }))
        .statusCode,
      404,
    );
    assert.equal(
      (await j('POST', '/machines/mac/claims', { agentId: A, mode: 'gpu' })).statusCode,
      400,
    );
  });
  test('연장 · 남의 잠금은 403 · 다른 머신 경로로는 404', async () => {
    const e = await j('POST', `/machines/mac/claims/${a}/extend`, { agentId: A, minutes: 20 });
    assert.equal(e.statusCode, 200);
    assert.equal(e.json().status, 'held');
    assert.equal(
      (await j('POST', `/machines/mac/claims/${a}/extend`, { agentId: B })).statusCode,
      403,
    );
    assert.equal(
      (await j('POST', `/machines/rig/claims/${a}/extend`, { agentId: A })).statusCode,
      404,
    );
  });
  test('풀기(DELETE · agentId 는 쿼리로) — 두 번 불러도 200(already)', async () => {
    const d = await j('DELETE', `/machines/mac/claims/${a}?agentId=${A}`);
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().status, 'released');
    assert.equal(d.json().waitUrl, undefined);
    assert.equal(
      (await j('DELETE', `/machines/mac/claims/${a}?agentId=${A}`)).json().already,
      true,
    );
  });
});

describe('⭐ 대기 주소 — 긴 폴링 (진짜 HTTP)', () => {
  test('known 이 지금과 다르면 바로 답한다(changed: true)', async () => {
    const h = (await j('POST', '/machines/mac/claims', { agentId: A, mode: 'exclusive' })).json();
    const q = (await j('POST', '/machines/mac/claims', { agentId: B, mode: 'shared' })).json();
    const t0 = Date.now();
    const r = await fetch(`${base}/machines/mac/wait?claim=${q.claimId}&known=held&position=0`);
    assert.equal(r.status, 200);
    const v = (await r.json()) as WaitJson;
    assert.equal(v.changed, true);
    assert.equal(v.status, 'queued');
    assert.ok(Date.now() - t0 < 1000);
    await j('DELETE', `/machines/mac/claims/${q.claimId}?agentId=${B}`);
    await j('DELETE', `/machines/mac/claims/${h.claimId}?agentId=${A}`);
  });
  test('⭐ 같으면 기다리다가 — 쥔 쪽이 풀리는 순간 깨어나 held 로 답한다(응답이 일찍 끊기지 않는다)', async () => {
    const h = (await j('POST', '/machines/mac/claims', { agentId: A, mode: 'exclusive' })).json();
    const q = (await j('POST', '/machines/mac/claims', { agentId: B, mode: 'shared' })).json();
    assert.equal(q.status, 'queued');
    const t0 = Date.now();
    const pending = fetch(
      `${base}/machines/mac/wait?claim=${q.claimId}&known=queued&position=1&timeout=20`,
    ).then((r) => r.json() as Promise<WaitJson>);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(waiterCount(), 1, '대기 하나가 듣고 있다');
    await j('DELETE', `/machines/mac/claims/${h.claimId}?agentId=${A}`);
    const v = await pending;
    const ms = Date.now() - t0;
    assert.equal(v.changed, true);
    assert.equal(v.status, 'held');
    assert.match(v.waitUrl ?? '', /known=held&position=0$/);
    assert.ok(ms >= 350 && ms < 5000, `기다렸다가 바로 답해야 — ${ms}ms`);
    assert.equal(waiterCount(), 0, '답한 뒤 듣기를 거둔다');
    await j('DELETE', `/machines/mac/claims/${q.claimId}?agentId=${B}`);
  });
  test('바뀌지 않으면 timeout 뒤 지금 상태(changed: false) · 클라이언트가 끊으면 듣기를 거둔다', async () => {
    const h = (await j('POST', '/machines/mac/claims', { agentId: A, mode: 'exclusive' })).json();
    const t0 = Date.now();
    const v = (await (
      await fetch(`${base}/machines/mac/wait?claim=${h.claimId}&known=held&position=0&timeout=1`)
    ).json()) as WaitJson;
    assert.equal(v.changed, false);
    assert.equal(v.status, 'held');
    assert.ok(Date.now() - t0 >= 900);

    const ac = new AbortController();
    const p = fetch(
      `${base}/machines/mac/wait?claim=${h.claimId}&known=held&position=0&timeout=30`,
      { signal: ac.signal },
    ).catch(() => 'aborted');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(waiterCount(), 1);
    ac.abort();
    assert.equal(await p, 'aborted');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(waiterCount(), 0, '끊긴 대기의 리스너가 남지 않는다');
    await j('DELETE', `/machines/mac/claims/${h.claimId}?agentId=${A}`);
  });
  test('대기 주소 호출이 줄의 생존 신호다 — 부르는 동안은 10분이 지나도 줄에 남는다', async () => {
    let T = Date.now();
    setClockForTest({ now: () => T, bootAt: T - 24 * 3600_000 });
    const h = (
      await j('POST', '/machines/mac/claims', { agentId: A, mode: 'exclusive', minutes: 60 })
    ).json();
    const q = (await j('POST', '/machines/mac/claims', { agentId: B, mode: 'shared' })).json();
    for (let i = 0; i < 3; i++) {
      T += 6 * 60_000;
      await j('GET', `/machines/mac/wait?claim=${q.claimId}&known=held`); // 다르므로 바로 답한다 — 그래도 생존 신호는 남는다
      sweepMachines();
    }
    assert.equal((await j('GET', `/machines/mac/wait?claim=${q.claimId}`)).json().status, 'queued');
    T += 11 * 60_000;
    sweepMachines();
    assert.equal(
      (await j('GET', `/machines/mac/wait?claim=${q.claimId}`)).json().status,
      'yielded',
    );
    await j('DELETE', `/machines/mac/claims/${h.claimId}?agentId=${A}`);
    setClockForTest(null);
  });
  test('사설망 밖 403 · claim 없음 400 · 없는 잠금 404', async () => {
    assert.equal(
      (await j('GET', '/machines/mac/wait?claim=x', undefined, '203.0.113.9')).statusCode,
      403,
    );
    assert.equal((await j('GET', '/machines/mac/wait')).statusCode, 400);
    assert.equal((await j('GET', '/machines/mac/wait?claim=mc_nope')).statusCode, 404);
  });
});

describe('강제 해제 — 사용자(대시보드)', () => {
  test('사설망 · 기록에 ip·ua · 다음 차례가 잡힌다', async () => {
    const h = (await j('POST', '/machines/mac/claims', { agentId: A, mode: 'exclusive' })).json();
    const q = (await j('POST', '/machines/mac/claims', { agentId: B, mode: 'shared' })).json();
    assert.equal(
      (await j('POST', `/machines/mac/claims/${h.claimId}/force-release`, {}, '203.0.113.9'))
        .statusCode,
      403,
    );
    const f = await j('POST', `/machines/mac/claims/${h.claimId}/force-release`, {
      reason: '세션 죽음',
    });
    assert.equal(f.statusCode, 200);
    assert.equal(f.json().status, 'forced');
    const ev = sqlite
      .prepare(
        "SELECT ip, ua, reason FROM machine_events WHERE kind = 'forced' ORDER BY id DESC LIMIT 1",
      )
      .get() as { ip: string; ua: string; reason: string };
    assert.deepEqual(ev, { ip: LAN, ua: 'curl/8.21.0', reason: '세션 죽음' });
    assert.equal((await j('GET', `/machines/mac/wait?claim=${q.claimId}`)).json().status, 'held');
    assert.equal(
      (await j('POST', `/machines/mac/claims/${h.claimId}/force-release`, {})).statusCode,
      409,
    );
    await j('DELETE', `/machines/mac/claims/${q.claimId}?agentId=${B}`);
  });
});
