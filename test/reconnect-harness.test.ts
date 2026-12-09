// 재접속 시험대의 **계기** 시험 — 장애 주입 중계기가 정말 그 모양으로 끊는지, 판정이 정말 그렇게 부르는지.
// 계기가 틀리면 표 전체가 틀린다(시험대 본체는 test/reconnect/run.ts — 수십 분이라 npm test 밖에 둔다).
// 여기는 진짜 HTTP 서버를 상대로 1초 안팎에 끝난다.
// ⛔ 뒷정리는 `t.after` 에 건다 — 단언이 중간에 실패하면 그 아래 close() 가 안 돌고, 열린 서버·소켓 때문에
//    시험 프로세스가 **끝나지 않는다**(실패가 빨강이 아니라 멈춤이 된다 — 돌연변이 검사에서 당함).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import {
  ClaudeCodeDriver,
  mcpRemoteArgs,
  observeLate,
  parseReconnectLine,
  reconnectStateSince,
  summarizeReconnect,
  waitReconnectSettled,
} from './reconnect/drivers';
import { FaultProxy } from './reconnect/fault-proxy';
import { HubInstance, isolatedHubEnv, isolationProblem } from './reconnect/hub';
import { QUICK, SCENARIOS, selectScenarios } from './reconnect/scenarios';
import { judge, shortReason } from './reconnect/verdict';
import { fixtureTlsDir } from './tls-fixture';

const t0 = performance.now();
const now = () => performance.now() - t0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 허브 대역 — POST 는 바로(또는 시킬 때) 답하고, GET 은 SSE 스트림을 열어 둔다. */
async function upstream() {
  const held: http.ServerResponse[] = [];
  const streamClosed: number[] = [];
  /** 받은 요청(`메서드 세션id`) — 요청이 **어느** 허브에 닿았는지 가린다 */
  const seen: string[] = [];
  let holdPosts = false;
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.headers['mcp-session-id'] ?? '-'}`);
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'sid-stream' });
      res.write(': open\n\n');
      req.on('close', () => streamClosed.push(now()));
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (holdPosts) {
        held.push(res);
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sid-new' });
      res.end(JSON.stringify({ echo: body.length }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: (server.address() as AddressInfo).port,
    held,
    streamClosed,
    seen,
    setHold: (on: boolean) => (holdPosts = on),
    close: () => {
      server.closeAllConnections();
      return new Promise<void>((r) => server.close(() => r()));
    },
  };
}

/** 허브 대역 + 그 앞의 중계기. 뒷정리는 시험이 어떻게 끝나든 돈다(두 번 닫아도 무해). */
async function rig(t: TestContext) {
  const up = await upstream();
  const p = new FaultProxy({ label: 't', upstreamPort: up.port, now });
  await p.listen();
  t.after(async () => {
    await p.close();
    await up.close();
  });
  return { up, p };
}

const post = (url: string, rpc: string, sid?: string) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(sid ? { 'mcp-session-id': sid } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: rpc }),
  });

/** 끝나지 않으면 'pending' — 침묵·붙잡기는 "아무 일도 안 일어난다"가 계약이라 그걸 잰다. */
const settle = <T>(p: Promise<T>, ms: number) =>
  Promise.race([
    p.then(
      (v) => ({ state: 'resolved' as const, v }),
      (e: unknown) => ({ state: 'rejected' as const, e }),
    ),
    sleep(ms).then(() => ({ state: 'pending' as const })),
  ]);

test('통과 — 요청·응답을 연결 단위로 기록한다(메서드·JSON-RPC·세션 id·상태)', async (t) => {
  const { p } = await rig(t);
  const r = await post(p.url, 'tools/call', 'sid-old');
  assert.equal(r.status, 200);
  await r.text();
  const x = p.exchanges.at(-1)!;
  assert.equal(x.method, 'POST');
  assert.equal(x.rpc, 'tools/call');
  assert.equal(x.sid, 'sid-old');
  assert.equal(x.status, 200);
  assert.equal(x.newSid, 'sid-new');
  assert.equal(p.currentSid(), 'sid-old');
});

test('새 연결 거절 — 같은 포트가 ECONNREFUSED 를 내고, 다시 받으면 같은 주소로 붙는다', async (t) => {
  const { p } = await rig(t);
  const port = p.port;
  await p.refuseNew();
  const refused = await settle(post(p.url, 'ping'), 2000);
  assert.equal(refused.state, 'rejected');
  assert.match(
    String((refused as { e: { cause?: { code?: string } } }).e.cause?.code),
    /ECONNREFUSED/,
  );
  await p.acceptNew();
  assert.equal(p.port, port);
  const ok = await post(p.url, 'ping');
  assert.equal(ok.status, 200);
  await ok.text();
});

test('침묵 — 응답도 끊김 신호도 안 가고, RST 를 걸어야 클라이언트가 안다', async (t) => {
  const { up, p } = await rig(t);
  up.setHold(true);
  const inflight = post(p.url, 'tools/call', 'sid-a');
  inflight.catch(() => {}); // 단언이 먼저 실패해도 처리 안 된 거부로 번지지 않게
  const until = now() + 2000;
  while (up.held.length === 0 && now() < until) await sleep(10);
  assert.equal(up.held.length, 1, '요청이 허브 대역에 닿아야 한다');
  assert.equal(p.silenceAll(), 1);
  up.held[0].writeHead(200, { 'content-type': 'application/json' });
  up.held[0].end('{"late":true}'); // 허브는 답했지만 침묵 중이라 안 간다
  assert.equal((await settle(inflight, 300)).state, 'pending', '침묵 중엔 아무 일도 없어야 한다');
  assert.ok(p.counters.droppedBytes > 0, '버린 바이트를 세야 한다');
  assert.equal(p.resetAll(), 1);
  assert.equal((await settle(inflight, 1000)).state, 'rejected', 'RST 뒤엔 실패해야 한다');
});

test('새 연결 쥐기 — 거절도 응답도 없이 매달리고, 풀면 그때의 업스트림(새 허브)으로 옛 세션 id 째 넘어간다', async (t) => {
  const { up, p } = await rig(t);
  const next = await upstream(); // 미리 띄워 둔 새 허브
  t.after(() => next.close());
  p.holdNew();
  const held = post(p.url, 'tools/call', 'sid-old');
  held.catch(() => {});
  assert.equal((await settle(held, 300)).state, 'pending', '쥐는 동안엔 거절도 응답도 없어야 한다');
  assert.equal(p.counters.heldConns, 1);
  const x = p.exchanges.at(-1)!;
  assert.equal(x.sid, 'sid-old', '요청은 중계기에 닿아 기록돼야 한다');
  assert.equal(x.status, undefined);
  assert.deepEqual(up.seen, [], '쥐는 동안엔 어느 허브에도 안 닿아야 한다');
  assert.equal(
    p.resetAll(),
    0,
    '쥐고 있는 새 연결은 옛 연결이 아니다(재부팅 LAN 판은 복구 때 옛 것만 끊는다)',
  );
  assert.equal(
    (await settle(held, 100)).state,
    'pending',
    'resetAll 뒤에도 쥔 연결은 살아 있어야 한다',
  );
  p.setUpstream(next.port);
  assert.equal(p.releaseHeldConns(), 1);
  const done = await settle(held, 2000);
  assert.equal(done.state, 'resolved', '풀면 답이 와야 한다');
  const res = (done as { v: Response }).v;
  assert.equal(res.status, 200);
  await res.text();
  assert.deepEqual(next.seen, ['POST sid-old'], '새 허브에 옛 세션 id 째 닿아야 한다');
  assert.deepEqual(up.seen, [], '옛 허브로 가면 안 된다');
  assert.ok((x.heldUntil ?? 0) >= x.at + 250, '쥐었던 시간이 기록돼야 한다');
  const after = await post(p.url, 'ping');
  assert.equal(after.status, 200, '풀고 난 다음 연결은 평소대로');
  await after.text();
  assert.equal(p.counters.heldConns, 1);
});

test('응답 붙잡기 — 툴 호출이 진행 중인 상태를 만들고, 풀면 그 응답이 그대로 간다', async (t) => {
  const { p } = await rig(t);
  p.setStall(true);
  const inflight = post(p.url, 'tools/call', 'sid-a');
  inflight.catch(() => {});
  const until = now() + 2000;
  while (p.heldBytes() === 0 && now() < until) await sleep(10);
  assert.ok(p.heldBytes() > 0, '응답을 붙잡아야 한다');
  assert.equal((await settle(inflight, 200)).state, 'pending');
  p.setStall(false, true);
  const r = await inflight;
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    echo: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call' }).length,
  });
});

test('반쯤 열린 스트림 — 클라이언트 쪽만 끊기고 허브 대역은 스트림이 살아 있다고 믿는다(409 의 전제)', async (t) => {
  const { up, p } = await rig(t);
  const g = await fetch(p.url, { headers: { accept: 'text/event-stream' } });
  assert.equal(g.status, 200);
  const reader = g.body!.getReader();
  await reader.read(); // ': open'
  assert.equal(p.liveStreams(), 1);
  assert.equal(p.halfOpenStreams(), 1);
  assert.equal(
    (await settle(reader.read(), 1000)).state,
    'rejected',
    '클라이언트 쪽은 끊겨야 한다',
  );
  await sleep(300);
  assert.equal(up.streamClosed.length, 0, '허브 대역은 끊김을 몰라야 한다');
  await p.close(); // 시험이 끝나면 허브 쪽도 닫는다
  const until = now() + 2000;
  while (up.streamClosed.length === 0 && now() < until) await sleep(10);
  assert.equal(up.streamClosed.length, 1);
});

test('허브가 죽으면 그대로 전한다 — 업스트림 소켓이 끊기면 클라이언트 스트림도 바로 끝난다', async (t) => {
  const { up, p } = await rig(t);
  const g = await fetch(p.url, { headers: { accept: 'text/event-stream' } });
  const reader = g.body!.getReader();
  await reader.read();
  await up.close(); // 모든 연결을 끊고 닫는다 = 프로세스가 죽은 모양
  const r = await settle(reader.read(), 1000);
  assert.notEqual(r.state, 'pending', '끊김이 클라이언트에 전해져야 한다');
  void p;
});

test('판정 — 첫 호출 성공 ✅ · 다시 불러 성공 🟡 · 성공 없음 ❌ · 시험 불성립 —', () => {
  const base = { prepared: true, faultApplied: true, restoreAt: 10_000, deadlineMs: 60_000 };
  const ok = (endAt: number) => ({ ok: true, startAt: endAt - 5, endAt });
  const bad = (endAt: number, error: string) => ({ ok: false, startAt: endAt - 5, endAt, error });
  assert.equal(judge({ ...base, attempts: [ok(12_000)] }).mark, '✅');
  const retry = judge({
    ...base,
    attempts: [bad(12_000, 'Streamable HTTP error: ... 404'), ok(17_000)],
  });
  assert.equal(retry.mark, '🟡');
  assert.equal(retry.recoveredInMs, 7000);
  assert.equal(judge({ ...base, attempts: [bad(12_000, 'x'), bad(17_000, 'x')] }).mark, '❌');
  const exited = judge({ ...base, attempts: [], exitedAt: 9_000 });
  assert.equal(exited.mark, '❌');
  assert.match(exited.text, /죽었다/);
  assert.equal(judge({ ...base, prepared: false, prepNote: 'x', attempts: [] }).mark, '—');
  assert.equal(
    judge({ ...base, faultApplied: false, faultNote: 'x', attempts: [ok(1)] }).mark,
    '—',
  );
  assert.equal(
    shortReason(
      'Streamable HTTP error: Error POSTing to endpoint: {"error":{"message":"Session not found"}}',
    ),
    '404 세션 없음',
  );
  assert.equal(shortReason('fetch failed (ECONNREFUSED)'), '거절');
  assert.equal(shortReason('MCP error -32001: Request timed out'), '시간 초과');
  // 2층 문구 — 'Claude Code 가 없다(종료됨)' 이 mcp-remote 로 묶이면 안 된다
  assert.equal(
    shortReason('허브 툴 없음(허브 failed) — 모델이 부를 툴이 없었다'),
    '툴 없음(허브 failed)',
  );
  assert.equal(shortReason('Claude Code 가 없다(종료됨)'), 'Claude Code 종료');
  assert.equal(shortReason('mcp-remote 가 없다(종료됨)'), 'mcp-remote 종료');
});

// ── HTTPS(10-27 · --tls proxy · hub) ──────────────────────────────────────────────────────────────────
// 시험 인증서(test/tls-fixture.ts 가 그때 만든다 · 루프백 전용 · node 만 쓰는 시험용). 요청은 https 모듈로 — 소켓 오류 코드를 그대로 본다.
const FX = fixtureTlsDir();
const fxTls = { key: readFileSync(join(FX, 'hub.key')), cert: readFileSync(join(FX, 'hub.pem')) };
const fxCa = readFileSync(join(FX, 'ca.pem'), 'utf8');

function tlsPost(
  url: string,
  rpc: string,
  sid?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'POST',
        ca: fxCa,
        agent: false,
        headers: { 'content-type': 'application/json', ...(sid ? { 'mcp-session-id': sid } : {}) },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: rpc }));
  });
}

/** HTTPS GET 스트림을 열고 첫 바이트까지 기다린다 — 끝은 소켓이 본 그대로('error <코드>' · 'end') */
async function tlsStream(url: string) {
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = https.get(
      url,
      { ca: fxCa, agent: false, headers: { accept: 'text/event-stream' } },
      resolve,
    );
    req.on('error', reject); // 응답 뒤의 오류는 여기선 무시된다 — 끝은 아래 소켓 처리기로 본다
  });
  const sock = res.socket as tls.TLSSocket;
  const ended = new Promise<string>((r) => {
    sock.once('error', (e: NodeJS.ErrnoException) => r(`error ${e.code}`));
    sock.once('end', () => r('end'));
  });
  res.on('error', () => {});
  await new Promise((r) => res.once('data', r)); // ': open'
  return { res, ended };
}

async function tlsRig(t: TestContext) {
  const up = await upstream();
  const p = new FaultProxy({ label: 'tls', upstreamPort: up.port, now, tls: fxTls });
  await p.listen();
  t.after(async () => {
    await p.close();
    await up.close();
  });
  return { up, p };
}

test('TLS 중계기 — HTTPS 로 받아 평문으로 넘기고, 요청을 그대로 읽는다(메서드 · JSON-RPC · 세션 id · 상태)', async (t) => {
  const { up, p } = await tlsRig(t);
  assert.match(p.url, /^https:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.equal(p.inspects, true);
  const r = await tlsPost(p.url, 'tools/call', 'sid-old');
  assert.equal(r.status, 200);
  const x = p.exchanges.at(-1)!;
  assert.equal(x.method, 'POST');
  assert.equal(x.rpc, 'tools/call');
  assert.equal(x.sid, 'sid-old');
  assert.equal(x.status, 200);
  assert.equal(x.newSid, 'sid-new');
  assert.deepEqual(up.seen, ['POST sid-old'], '허브 대역은 평문으로 받는다');
  assert.equal(p.counters.tlsFailed, 0);
});

test('TLS 판 RST — 원래 TCP 소켓에 건다: 반쯤 열기 · 복구 RST 모두 클라이언트가 ECONNRESET 을 본다(TLS 소켓의 resetAndDestroy 는 던져 FIN 이 된다)', async (t) => {
  const { up, p } = await tlsRig(t);
  const a = await tlsStream(p.url);
  assert.equal(p.liveStreams(), 1);
  assert.equal(p.halfOpenStreams(), 1);
  assert.equal(
    await Promise.race([a.ended, sleep(1500).then(() => '아무것도')]),
    'error ECONNRESET',
  );
  await sleep(200);
  assert.equal(up.streamClosed.length, 0, '허브 대역은 끊김을 몰라야 한다(반쯤 열림)');
  const b = await tlsStream(p.url);
  assert.equal(p.resetAll(), 2, '반쯤 연 연결의 허브 쪽 + 새 스트림(http 판과 같다)');
  assert.equal(
    await Promise.race([b.ended, sleep(1500).then(() => '아무것도')]),
    'error ECONNRESET',
  );
});

test('TLS 판 거절 · 쥐기 — 닫힌 포트는 ECONNREFUSED · 쥐는 동안 TLS 손잡이는 맺고 요청이 매달렸다가 새 허브로 옛 세션 id 째', async (t) => {
  const { up, p } = await tlsRig(t);
  await p.refuseNew();
  await assert.rejects(
    tlsPost(p.url, 'ping'),
    (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED',
  );
  await p.acceptNew();
  const next = await upstream();
  t.after(() => next.close());
  p.holdNew();
  const held = tlsPost(p.url, 'tools/call', 'sid-old');
  held.catch(() => {});
  assert.equal((await settle(held, 300)).state, 'pending', '쥐는 동안엔 거절도 응답도 없어야 한다');
  assert.equal(p.exchanges.at(-1)?.sid, 'sid-old', 'TLS 를 끝냈으니 쥔 요청도 읽힌다');
  p.setUpstream(next.port);
  assert.equal(p.releaseHeldConns(), 1);
  const done = await settle(held, 2000);
  assert.equal(done.state, 'resolved');
  assert.deepEqual(next.seen, ['POST sid-old']);
  assert.deepEqual(up.seen, []);
});

test('TLS 손잡이 실패를 센다 — 평문으로 TLS 중계기에 오면 tlsFailed · 이벤트 한 줄', async (t) => {
  const { p } = await tlsRig(t);
  const r = await settle(post(p.url.replace('https:', 'http:'), 'ping'), 2000);
  assert.notEqual(r.state, 'resolved', '평문 요청은 성공하면 안 된다');
  const until = now() + 2000;
  while (p.counters.tlsFailed === 0 && now() < until) await sleep(10);
  assert.equal(p.counters.tlsFailed, 1);
  assert.ok(p.events.some((e) => e.what.startsWith('TLS 손잡이 실패')));
});

test('허브 TLS(upstreamTls) — 바이트만 넘기고 요청을 못 읽는다(inspects=false) · 둘 다 켜면 던진다', async (t) => {
  const seen: string[] = [];
  const server = https.createServer(fxTls, (req, res) => {
    seen.push(String(req.method));
    res.end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const p = new FaultProxy({
    label: 'hubtls',
    upstreamPort: (server.address() as AddressInfo).port,
    now,
    upstreamTls: true,
  });
  await p.listen();
  t.after(async () => {
    await p.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });
  assert.match(p.url, /^https:/);
  assert.equal(p.inspects, false);
  assert.equal((await tlsPost(p.url, 'ping')).status, 200);
  assert.deepEqual(seen, ['POST']);
  assert.equal(p.exchanges.length, 0, '암호문이라 요청을 못 읽는다');
  assert.throws(
    () => new FaultProxy({ label: 'x', upstreamPort: 1, now, tls: fxTls, upstreamTls: true }),
    /같이 못 쓴다/,
  );
});

test('시험대 안의 fetch — tls.setDefaultCACertificates 로 시험 CA 를 더하면 TLS 중계기를 믿는다(sdk 드라이버의 길)', async (t) => {
  const { p } = await tlsRig(t);
  const before = await settle(post(p.url, 'ping'), 2000);
  assert.equal(before.state, 'rejected', '더하기 전엔 시험 CA 를 안 믿어야 한다');
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), fxCa]);
  const r = await post(p.url, 'ping');
  assert.equal(r.status, 200);
  await r.text();
});

// ── 격리 가드 · 장면 고르기 · 2층 재접속 줄 ──────────────────────────────────────────────────────────────
test('격리 가드 — 라이브 DB · 보관소 · 인증서 자리를 가리키면 거절한다(실험 스크립트의 results/hub.db 는 된다)', () => {
  const repo = join(__dirname, '..');
  const tmp = mkdtempSync(join(tmpdir(), 'iso-'));
  const ok = {
    repoDir: repo,
    dbPath: join(tmp, 'A6.db'),
    filesDir: join(tmp, 'files'),
    env: { HUB_TLS: 'off' } as Record<string, string>,
  };
  assert.equal(isolationProblem(ok), null);
  assert.equal(
    isolationProblem({
      ...ok,
      dbPath: join(repo, 'test', 'auth-client', 'results', 'b3', 'hub.db'),
    }),
    null,
    '저장소 안 results/ 의 hub.db 는 된다(실험 스크립트들)',
  );
  assert.match(isolationProblem({ ...ok, dbPath: '' })!, /DB_PATH 가 비었/);
  assert.match(isolationProblem({ ...ok, dbPath: 'rel.db' })!, /절대 경로/);
  assert.match(isolationProblem({ ...ok, dbPath: join(repo, 'hub.db') })!, /라이브 DB/);
  assert.match(isolationProblem({ ...ok, dbPath: join(repo, 'HUB.DB') })!, /라이브 DB/, '대소문자');
  assert.match(
    isolationProblem({ ...ok, repoDir: tmp, dbPath: join(repo, 'hub.db') })!,
    /라이브 DB/,
    '--repo 가 다른 폴더여도 이 저장소의 hub.db 는 라이브다',
  );
  assert.match(isolationProblem({ ...ok, filesDir: '' })!, /HUB_FILES_DIR/);
  assert.match(
    isolationProblem({ ...ok, filesDir: join(repo, '..', 'mcphub-files') })!,
    /라이브 보관소/,
  );
  assert.match(isolationProblem({ ...ok, env: { HUB_TLS: '' } })!, /HUB_TLS_DIR 이 없다/);
  assert.match(
    isolationProblem({ ...ok, env: {} })!,
    /HUB_TLS_DIR 이 없다/,
    'HUB_TLS 가 없으면 켜진 것이다',
  );
  assert.match(
    isolationProblem({ ...ok, env: { HUB_TLS: '', HUB_TLS_DIR: join(repo, '..', 'mcphub-tls') } })!,
    /라이브 인증서/,
  );
  assert.equal(
    isolationProblem({ ...ok, env: { HUB_TLS: '', HUB_TLS_DIR: join(tmp, 'tls') } }),
    null,
  );
});

test('격리 허브 환경 — 부모의 HUB_* · DB_PATH · LOG_DIR … 을 지우고(이름만 돌려준다) 시험대 값 → 호출자 값 순으로 덮는다', () => {
  const { env, stripped } = isolatedHubEnv(
    {
      PATH: 'p',
      NODE_EXTRA_CA_CERTS: 'ca',
      HUB_TOKEN: 'secret',
      HUB_TLS_DIR: 'live-tls',
      DB_PATH: 'live.db',
      LOG_DIR: 'logs',
      FEATURE_GUIDE_REPOS: '{}',
      PORT_MCP: '4000',
      PORT_API: '4001',
    },
    { DB_PATH: 'scene.db', HUB_TLS: 'off', PORT_MCP: '4100' },
    { HUB_TLS: '', HUB_TLS_DIR: 'test-tls' },
  );
  assert.deepEqual(stripped, [
    'DB_PATH',
    'FEATURE_GUIDE_REPOS',
    'HUB_TLS_DIR',
    'HUB_TOKEN',
    'LOG_DIR',
    'PORT_API',
    'PORT_MCP',
  ]);
  assert.equal(env.HUB_TOKEN, undefined, '셸의 토큰이 격리 허브로 가면 안 된다');
  assert.equal(env.LOG_DIR, undefined);
  assert.equal(env.PORT_API, undefined);
  assert.equal(env.PATH, 'p');
  assert.equal(env.NODE_EXTRA_CA_CERTS, 'ca');
  assert.equal(env.DB_PATH, 'scene.db');
  assert.equal(env.PORT_MCP, '4100');
  assert.equal(env.HUB_TLS, '', '호출자 값이 이긴다');
  assert.equal(env.HUB_TLS_DIR, 'test-tls');
});

test('HubInstance.start — 가드에 걸리면 프로세스를 안 띄우고 그 까닭으로 던진다', async () => {
  // 허브 코드가 없는 폴더 — 가드가 빠진 돌연변이가 띄우려 해도 아무것도 못 띄운다(라이브 DB 를 열 길이 없다)
  const fake = mkdtempSync(join(tmpdir(), 'iso-repo-'));
  const hub = new HubInstance({
    tag: 'g',
    repoDir: fake,
    dbPath: join(fake, 'hub.db'),
    filesDir: join(fake, 'files'),
    mcpPort: 1,
    apiPort: 2,
    now,
    sink: [],
  });
  await assert.rejects(hub.start(10_000), /g 를 띄우지 않는다 — DB_PATH 가 라이브 DB 다/);
  assert.equal(hub.pid, undefined);
});

test('장면 고르기 — 긴 장면은 --long · --only 때만 · 허브 TLS 는 D · E 를 이름 대고 뺀다 · 끝까지 지켜보기는 2층만', () => {
  const base = { quick: false, long: false, tls: 'off' as const, drivers: ['sdk-raw'] };
  const ids = (o: Parameters<typeof selectScenarios>[0]) =>
    selectScenarios(o).chosen.map((s) => s.id);
  const def = ids(base);
  assert.ok(def.includes('A20') && def.includes('C60'), '짧은 새 장면은 기본에 든다');
  for (const id of ['A120', 'A300', 'A900', 'AH120', 'AH300', 'AW', 'AHW'])
    assert.ok(!def.includes(id), `${id} 는 기본 실행에 없다`);
  const cc = ids({ ...base, long: true, drivers: ['cc-2.1.310'] });
  for (const id of ['A900', 'AH300', 'AW', 'AHW'])
    assert.ok(cc.includes(id), `--long 은 ${id} 를 넣는다`);
  const mixed = selectScenarios({ ...base, long: true, drivers: ['sdk-ref', 'cc-2.1.310'] });
  assert.deepEqual(
    mixed.droppedForLayer1,
    ['AW', 'AHW'],
    '1층 열이 섞이면 지켜보기만 이름 대고 뺀다',
  );
  assert.ok(mixed.chosen.some((s) => s.id === 'A900'));
  assert.throws(() => selectScenarios({ ...base, only: ['AW'] }), /2층\(cc-<판>\)만/);
  assert.deepEqual(ids({ ...base, only: ['A900'] }), ['A900']);
  assert.deepEqual(ids({ ...base, quick: true }), QUICK);
  const hub = selectScenarios({ ...base, tls: 'hub' });
  assert.deepEqual(hub.droppedForTls, ['D', 'E']);
  assert.ok(!hub.chosen.some((s) => s.needsPlaintext));
  assert.throws(
    () => selectScenarios({ ...base, tls: 'hub', only: ['N0', 'D'] }),
    /--tls hub 은 D/,
  );
  assert.throws(() => selectScenarios({ ...base, only: ['ZZ'] }), /모르는 장면/);
  const aw = SCENARIOS.find((s) => s.id === 'AW')!;
  assert.equal(aw.watchCapMs, 3_600_000);
  assert.deepEqual(aw.timings, ['idle']);
  assert.equal(SCENARIOS.find((s) => s.id === 'AHW')!.watchCapMs, 3_600_000);
});

test('mcp-remote 인자 — 데스크톱 앱 설정 그대로 · http 주소만 --allow-http', () => {
  assert.deepEqual(mcpRemoteArgs('p.js', 'http://127.0.0.1:1/mcp'), [
    'p.js',
    'http://127.0.0.1:1/mcp',
    '--allow-http',
  ]);
  assert.deepEqual(mcpRemoteArgs('p.js', 'https://127.0.0.1:1/mcp'), [
    'p.js',
    'https://127.0.0.1:1/mcp',
  ]);
});

test('2층 재접속 줄 — 2.1.310 문구를 읽고, 끝 포기 줄만 끝으로 센다(다른 재접속이 도는 중인 포기는 끝이 아니다)', () => {
  const p = parseReconnectLine;
  const h = (s: string) => `MCP server "hub": ${s}`;
  assert.deepEqual(p(h('Reconnect attempt 3 did not connect (failed); next in 4000ms')), {
    kind: 'ladder-fail',
    n: 3,
    type: 'failed',
    nextMs: 4000,
  });
  assert.deepEqual(p(h('Still failing after 5 attempts')), { kind: 'still-failing', n: 5 });
  assert.deepEqual(
    p(h('Reconnect attempts spent; retrying in the background, up to 8 more times')),
    {
      kind: 'bg-announce',
      max: 8,
    },
  );
  assert.deepEqual(p(h('Background reconnect attempt 2/8')), {
    kind: 'bg-attempt',
    n: 2,
    of: 8,
    skipped: false,
  });
  assert.deepEqual(
    p(
      h(
        'Background reconnect attempt 3/8 skipped: another reconnect to this server is in progress; will try again at the next attempt',
      ),
    ),
    { kind: 'bg-attempt', n: 3, of: 8, skipped: true },
  );
  assert.deepEqual(p(h('Background reconnect attempt 2 did not connect (failed)')), {
    kind: 'bg-fail',
    n: 2,
    type: 'failed',
  });
  assert.deepEqual(p(h('Reconnect gave up after 5 attempts: failed')), {
    kind: 'gave-up',
    n: 5,
    why: 'failed',
    final: true,
  });
  const inProgress = p(
    h(
      'Reconnect gave up after 2 attempts: another reconnect to this server is still in progress; leaving it to finish',
    ),
  );
  assert.equal(inProgress?.kind === 'gave-up' && inProgress.final, false);
  assert.deepEqual(p(h('Reconnected (attempt 6)')), { kind: 'reconnected', n: 6 });
  assert.deepEqual(p(h('Closing transport (max consecutive terminal errors)')), {
    kind: 'transport-closed',
  });
  assert.equal(p(h('Successfully connected (transport: http) in 152ms')), null);

  const e = (at: number, s: string) => ({ at, step: p(h(s))! });
  const summary = summarizeReconnect(
    [
      e(1_000, 'Reconnect attempt 1 did not connect (failed); next in 1000ms'),
      e(16_000, 'Reconnect attempts spent; retrying in the background, up to 8 more times'),
      e(44_000, 'Background reconnect attempt 1/8'),
      e(104_000, 'Background reconnect attempt 2/8'),
      e(200_000, 'Reconnect gave up after 13 attempts: failed'),
    ],
    0,
  )!;
  assert.match(summary, /사다리 실패 1번\(마지막 \+1\.0s · failed\)/);
  assert.match(summary, /배경 재시도 알림 \+16\.0s\(최대 8\)/);
  assert.match(summary, /배경 시도 2번\(1\/8 \+44\.0s · 2\/8 \+104\.0s · 간격 60초\)/);
  assert.match(summary, /포기 줄 \+200\.0s\(시도 13 · failed\)/);
  assert.equal(summarizeReconnect([], 0), null);
});

test('2층 드라이버 — debug 파일의 재접속 줄을 모으고, 끝 포기 줄이 와야 재접속이 끝난 것이다(장면 AW · AHW 의 끝 조건)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-debug-'));
  const d = new ClaudeCodeDriver(
    'cc-2.1.310',
    'x',
    'https://127.0.0.1:1/mcp',
    { version: '2.1.310', exe: 'claude-없음' },
    dir,
    dir,
    now,
    { model: 'm', budgetUsd: 0.1 },
  );
  const at = new Date().toISOString();
  const line = (s: string) => `${at} [DEBUG] MCP server "hub": ${s}\n`;
  writeFileSync(
    d.debugFile,
    line('Reconnect attempts spent; retrying in the background, up to 8 more times') +
      `${at} [DEBUG] Background reconnect attempt 1/8\n` + // 머리 없이 와도 모은다
      line(
        'Reconnect gave up after 6 attempts: another reconnect to this server is still in progress; leaving it to finish',
      ),
  );
  (d as unknown as { readDebug(): void }).readDebug();
  assert.deepEqual(
    d.reconnect.map((x) => x.step.kind),
    ['bg-announce', 'bg-attempt', 'gave-up'],
  );
  assert.equal(d.reconnectFinal(), false, '다른 재접속이 도는 중인 포기는 끝이 아니다');
  writeFileSync(d.debugFile, line('Reconnect gave up after 13 attempts: failed'), { flag: 'a' });
  (d as unknown as { readDebug(): void }).readDebug();
  assert.equal(d.reconnectFinal(), true);
});

test('실행기 — 고른 mcp-remote 판이 없으면 열을 빼지 않고 멈춘다(10-20 quick 이 그 열 없이 44칸으로 끝났다)', () => {
  const env = { ...process.env };
  delete env.MCP_REMOTE_PROXY_JS;
  const r = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      join(__dirname, 'reconnect', 'run.ts'),
      '--only',
      'N0',
      '--drivers',
      'sdk-ref,mcp-remote',
      '--mcp-remote',
      '0.0.0-none',
    ],
    { cwd: join(__dirname, '..'), env, encoding: 'utf8' },
  );
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /mcp-remote 0\.0\.0-none 을 npx 캐시에서 못 찾았다/);
});

test('실행기 — --late-deadline 은 0 보다 큰 초만 받는다', () => {
  const r = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      join(__dirname, 'reconnect', 'run.ts'),
      '--only',
      'N0',
      '--late-deadline',
      '0',
    ],
    { cwd: join(__dirname, '..'), encoding: 'utf8' },
  );
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /--late-deadline 은 0 보다 큰 초여야 한다/);
});

// ── 늦은 복구 관찰(2층 긴 장면 · 10-27 AW 탐침 뒤) ───────────────────────────────────────────────────────
/** debug 파일에 줄을 써 넣는 2층 드라이버 — 프로세스는 안 띄운다(살아 있는 척은 alive 로) */
function ccWithDebug() {
  const dir = mkdtempSync(join(tmpdir(), 'cc-late-'));
  const d = new ClaudeCodeDriver(
    'cc-2.1.310',
    'x',
    'https://127.0.0.1:1/mcp',
    { version: '2.1.310', exe: 'claude-없음' },
    dir,
    dir,
    now,
    { model: 'm', budgetUsd: 0.1 },
  );
  writeFileSync(d.debugFile, '');
  /** agoMs 전 시각의 debug 줄 하나를 덧붙인다 */
  const add = (text: string, agoMs = 0) =>
    writeFileSync(
      d.debugFile,
      `${new Date(Date.now() - agoMs).toISOString()} [DEBUG] MCP server "hub": ${text}\n`,
      { flag: 'a' },
    );
  const live = {
    pollDebug: () => d.pollDebug(),
    connectedSince: (t: number) => d.connectedSince(t),
    alive: () => true,
    reconnectFinal: () => d.reconnectFinal(),
    reconnectState: (t: number) => d.reconnectState(t),
  };
  return { d, add, live };
}

test('늦은 복구 관찰 — 복구 뒤의 연결 줄 · Reconnected 줄만 "다시 붙음"으로 센다(복구 전의 줄은 안 센다)', async () => {
  const fast = async (ms: number): Promise<void> => void (await sleep(Math.min(ms, 20)));
  const a = ccWithDebug();
  const since = now();
  a.add('Successfully connected (transport: http) in 152ms', 5_000); // 복구 전 — 세면 안 된다
  a.add('Reconnected (attempt 4)', 4_000); // 복구 전의 재접속도
  assert.equal(await waitReconnectSettled(a.live, since, now() + 300, now, fast), 'timeout');
  assert.equal(a.d.connectedSince(since), false);
  a.add('Reconnected (attempt 6)');
  assert.equal(await waitReconnectSettled(a.live, since, now() + 3_000, now, fast), 'reconnected');

  const b = ccWithDebug();
  const since2 = now();
  setTimeout(() => b.add('Successfully connected (transport: http) in 9ms'), 100);
  assert.equal(
    await waitReconnectSettled(b.live, since2, now() + 3_000, now, fast),
    'reconnected',
    '기다리는 동안 온 연결 줄',
  );
  assert.equal(b.d.connectedAt.length, 1);
});

test('늦은 복구 관찰 — 끝 포기 줄이면(복구 전에 났어도) 기다리지 않고 · 프로세스가 없으면 종료 · 아무 줄도 없으면 기한', async () => {
  const fast = async (ms: number): Promise<void> => void (await sleep(Math.min(ms, 20)));
  const a = ccWithDebug();
  a.add('Reconnect gave up after 13 attempts: failed', 60_000); // A900 처럼 부재가 더 길어 복구 전에 포기
  const t0 = now();
  assert.equal(await waitReconnectSettled(a.live, now(), now() + 5_000, now, fast), 'gave-up');
  assert.ok(now() - t0 < 1_000, '끝 포기면 바로 돌아와야 한다');

  const b = ccWithDebug();
  b.add(
    'Reconnect gave up after 2 attempts: another reconnect to this server is still in progress; leaving it to finish',
  );
  assert.equal(
    await waitReconnectSettled(b.live, now(), now() + 200, now, fast),
    'timeout',
    '다른 재접속이 도는 중인 포기는 끝이 아니다',
  );

  const c = ccWithDebug();
  assert.equal(
    await waitReconnectSettled({ ...c.live, alive: () => false }, now(), now() + 5_000, now, fast),
    'exited',
  );
});

// ── 재접속 중일 때만 기다리기(10-27 본 실행: 침묵 긴 장면의 "✅ +259초" = 시험대가 기한까지 기다린 시간) ──────────────
test('2층 재접속 상태 — GET 스트림 포기는 따로 읽되 재접속이 아니고, 장애 뒤 줄로만 조용 · 재접속 중 · 끝을 가린다', () => {
  const p = parseReconnectLine;
  const h = (s: string) => `MCP server "hub": ${s}`;
  assert.deepEqual(
    p(h('SSE GET-stream reconnection exhausted; leaving transport up (POST still works)')),
    { kind: 'stream-gave-up' },
  );
  const e = (at: number, s: string) => ({ at, step: p(h(s))! });
  const stream = e(
    720_000,
    'SSE GET-stream reconnection exhausted; leaving transport up (POST still works)',
  );
  assert.match(
    summarizeReconnect([stream], 0)!,
    /GET 스트림 재연결 포기 \+720\.0s\(전송은 살려 둠\)/,
  );

  const st = reconnectStateSince;
  const ladder = e(1_000, 'Reconnect attempt 1 did not connect (failed); next in 1000ms');
  const bg = e(45_000, 'Background reconnect attempt 1/8');
  const back = e(185_000, 'Reconnected (attempt 9)');
  const final = e(744_000, 'Reconnect gave up after 13 attempts: failed');
  const notFinal = e(
    50_000,
    'Reconnect gave up after 2 attempts: another reconnect to this server is still in progress; leaving it to finish',
  );
  const laterLadder = e(800_000, 'Reconnect attempt 1 did not connect (failed); next in 1000ms');
  assert.equal(st([], 0), 'quiet', '줄이 없으면 조용(침묵 부재 — 부재를 모른다)');
  assert.equal(st([stream], 0), 'quiet', 'GET 스트림 포기는 재접속이 아니다(AHW)');
  assert.equal(st([ladder, bg], 0), 'cycling');
  assert.equal(st([ladder, bg], 100_000), 'quiet', '장애 전의 줄은 안 센다');
  assert.equal(st([ladder, notFinal], 0), 'cycling', '끝 아닌 포기는 아직 재접속 중');
  assert.equal(st([ladder, bg, back], 0), 'quiet', '다시 붙으면 조용');
  assert.equal(st([ladder, bg, final], 0), 'final');
  assert.equal(st([ladder, final, laterLadder], 0), 'final', '끝 뒤의 사다리 줄은 끝을 안 바꾼다');
  assert.equal(st([final, back], 0), 'quiet');
});

test('늦은 복구 관찰 — 재접속 중일 때만 기다린다: 조용하면(침묵 부재 · GET 스트림 포기뿐) 바로 · 재접속 중이면 줄까지 · 끝 포기면 바로', async () => {
  const fast = async (ms: number): Promise<void> => void (await sleep(Math.min(ms, 20)));
  let slept = 0;
  const counting = async (ms: number): Promise<void> => {
    slept++;
    await fast(ms);
  };

  const a = ccWithDebug(); // 침묵 부재 — 장애 뒤 재접속 줄이 없다
  a.add('Reconnect attempt 1 did not connect (failed); next in 1000ms', 60_000); // 장애 전 줄은 안 센다
  const ra = await observeLate(a.live, now() - 1_000, now(), now() + 2_000, now, counting);
  assert.equal(ra.why, 'quiet');
  assert.equal(slept, 0, '조용하면 기다리지 않는다');

  // 아래 줄은 장애(1초 전)와 복구(지금) 사이 — 0.5초 전 시각으로 덧붙인다(줄 시각 환산의 1 ~ 2ms 오차에 안 걸리게)
  const b = ccWithDebug(); // AHW — GET 스트림만 포기하고 전송은 살려 둠
  const faultB = now() - 1_000;
  b.add('SSE GET-stream reconnection exhausted; leaving transport up (POST still works)', 500);
  const rb = await observeLate(b.live, faultB, now(), now() + 2_000, now, counting);
  assert.equal(rb.why, 'quiet');
  assert.equal(slept, 0);

  const c = ccWithDebug(); // 거절 부재 — 배경 재시도 중에 허브가 돌아옴
  const faultC = now() - 1_000;
  c.add('Background reconnect attempt 4/8', 500);
  const restoreC = now();
  setTimeout(() => c.add('Reconnected (attempt 9)'), 100);
  const rc = await observeLate(c.live, faultC, restoreC, now() + 3_000, now, fast);
  assert.equal(rc.why, 'reconnected');
  assert.ok(rc.at - restoreC >= 50, '줄이 올 때까지 기다렸다');

  const d = ccWithDebug(); // 재접속 중인데 기한까지 줄이 없다
  const faultD = now() - 1_000;
  d.add('Background reconnect attempt 2/8', 500);
  assert.equal((await observeLate(d.live, faultD, now(), now() + 200, now, fast)).why, 'timeout');

  const e = ccWithDebug(); // 복구 전에 끝 포기(AW)
  const faultE = now() - 1_000;
  e.add('Reconnect gave up after 13 attempts: failed', 500);
  const t1 = now();
  assert.equal((await observeLate(e.live, faultE, now(), now() + 5_000, now, fast)).why, 'gave-up');
  assert.ok(now() - t1 < 1_000, '끝 포기면 바로 돌아와야 한다');

  const f = ccWithDebug(); // 프로세스가 없으면 조용해도 종료로
  assert.equal(
    (await observeLate({ ...f.live, alive: () => false }, now(), now(), now() + 5_000, now, fast))
      .why,
    'exited',
  );
});
