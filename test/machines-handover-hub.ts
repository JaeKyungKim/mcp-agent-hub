// 머신 잠금 생존 신호 — 재접속 직후 "툴을 부른 세션 ≠ 스트림을 쥔 세션"(리포트 #2211 M1 · 묶음 C)의 **하네스**.
// test/machines-handover.test.ts 가 자식 프로세스로 띄운다(직접 돌리지 않는다 — `npm test` 의 글롭은 *.test.ts 만 본다).
//
// 왜 자식 프로세스 안에 진짜 허브를 띄우나:
//   · 신호 모듈을 직접 부르는 시험(machines-stage2 "쉬는 MCP 잠금")은 index.ts 배선이 빠져도 초록이다 — 여기서는 진짜 src/index.ts 의
//     POST /mcp(툴 호출 → 세션의 호출자 칸) · GET /mcp(스트림 열림 · 닫힘 · 세션 표) · 1분 쓸기(noteOpenStreams)를 진짜 HTTP 로 지난다.
//   · 11분을 기다릴 수 없다 → 머신 시계(setClockForTest)를 같은 프로세스에서 밀어야 한다. 시험 프로세스에 index.ts 를 띄우면 열린
//     서버 · 타이머 때문에 시험기가 끝나지 않는다(node --test 는 손잡이가 남으면 기다린다) → 그래서 자식 프로세스 하나에 띄우고 끝에 exit.
// 시계: 장면 안의 HTTP 는 시계를 안 민다(T 고정) — 창 밖 · 오래 산 스트림은 장면이 T 를 직접 민다. 1분 쓸기는 운영 타이머를 끄고
//   (MACHINES_SWEEP_INTERVAL_MS = 1시간) 장면이 sweepMachines() 를 1분마다 부른다.
// 주소: 앞단 신뢰(HUB_TRUSTED_PROXIES = 루프백)로 X-Forwarded-For 가 클라이언트 주소가 된다 — 장면마다 다른 주소라 서로 후보가 되지 않는다.
// 결과 = stdout 의 `RESULT <json>` 한 줄 · 허브 로그는 stderr(실패 때 부모가 붙인다).
// ⛔ 이 파일은 원래 코드에 있는 API 만 쓴다(넘김 모듈을 가져오지 않는다) — 고치기 전 코드에서 빨강을 그대로 재려고.
import { TEST_TMP_DIR } from './setup-testdb';

import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';

import { setClockForTest, sweepMachines } from '../src/machines/store';
import { setLogSinksForTest } from '../src/util/log';
import { sqlite } from '../src/db';

const MIN = 60_000;
const SEC = 1000;
let T = Date.parse('2026-11-07T10:49:52.000Z'); // 11-07 19:49:52 KST 기동(M1 이 일어난 재기동)
const tick = (ms: number) => (T += ms);

// ── 허브 로그 받기(stderr 로도) ───────────────────────────────
const lines: string[] = [];
const sink = (l: string) => {
  lines.push(l);
  process.stderr.write(`${l}\n`);
};
setLogSinksForTest({ out: sink, err: sink });
const count = (needle: string) => lines.filter((l) => l.includes(needle)).length;
async function waitCount(needle: string, n: number, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (count(needle) < n) {
    if (Date.now() > end) throw new Error(`로그를 ${ms}ms 안에 못 봤다: "${needle}" × ${n}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// ── MCP 를 진짜 HTTP 로 ─────────────────────────────────────
interface Peer {
  ip: string;
  name: string;
  version: string;
}
let MCP = 0;
const url = () => `http://127.0.0.1:${MCP}/mcp`;
let rid = 10;
const headers = (p: Peer, sid?: string): Record<string, string> => ({
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  'x-forwarded-for': p.ip,
  ...(sid ? { 'mcp-session-id': sid } : {}),
});

/** POST 응답(SSE 한 프레임 또는 JSON) → JSON-RPC 메시지 */
async function rpcOf(res: Response): Promise<any> {
  const text = await res.text();
  if ((res.headers.get('content-type') ?? '').includes('application/json')) return JSON.parse(text);
  const data = text
    .split(/\r?\n/)
    .filter((l) => l.startsWith('data: '))
    .map((l) => l.slice(6));
  if (!data.length) throw new Error(`응답에 data 줄이 없다: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(data[data.length - 1]);
}

async function initSession(p: Peer): Promise<string> {
  const res = await fetch(url(), {
    method: 'POST',
    headers: headers(p),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: ++rid,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: p.name, version: p.version },
      },
    }),
  });
  const sid = res.headers.get('mcp-session-id');
  await rpcOf(res);
  if (!sid) throw new Error(`initialize 에 세션 id 가 없다(${res.status})`);
  const n = await fetch(url(), {
    method: 'POST',
    headers: headers(p, sid),
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  await n.text();
  return sid;
}

/** 툴 호출 — 본문 JSON(ok/err 둘 다 같은 꼴의 텍스트 한 덩이) */
async function call(
  sid: string,
  p: Peer,
  name: string,
  args: Record<string, unknown>,
): Promise<any> {
  const res = await fetch(url(), {
    method: 'POST',
    headers: headers(p, sid),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: ++rid,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const msg = await rpcOf(res);
  const text = msg?.result?.content?.[0]?.text;
  if (typeof text !== 'string')
    throw new Error(`툴 응답 꼴이 아니다: ${JSON.stringify(msg).slice(0, 300)}`);
  return JSON.parse(text);
}

interface Stream {
  close: () => Promise<void>;
}
/** GET 스트림을 연다 — 허브가 "열림" 줄을 찍을 때까지 기다린다 · close = 끊고 "닫힘" 줄까지 기다린다. */
async function openStream(sid: string, p: Peer): Promise<Stream> {
  const opened = count(`GET stream opened: ${sid}`);
  const ac = new AbortController();
  void fetch(url(), {
    method: 'GET',
    headers: { accept: 'text/event-stream', 'x-forwarded-for': p.ip, 'mcp-session-id': sid },
    signal: ac.signal,
  })
    .then((r) => r.body?.pipeTo(new WritableStream()))
    .catch(() => {});
  await waitCount(`GET stream opened: ${sid}`, opened + 1);
  return {
    close: async () => {
      const closed = count(`GET stream closed: ${sid}`);
      ac.abort();
      await waitCount(`GET stream closed: ${sid}`, closed + 1);
    },
  };
}

async function endSession(sid: string): Promise<void> {
  const r = await fetch(url(), { method: 'DELETE', headers: { 'mcp-session-id': sid } });
  await r.text();
}

// ── 장면 준비 ───────────────────────────────────────────────
/** 준비 세션 — 장면마다 다른 주소(등록 속도 제한이 주소당 1시간 새 ID 10 · src/auth/register-limit.ts) */
const setupPeer = (): Peer => ({ ip: `10.255.${scene}.1`, name: 'handover-setup', version: '0' });
const fp = (machine: string) =>
  createHash('sha256').update(`handover-test:${machine}`, 'utf8').digest('hex');

/** 에이전트 하나를 등록하고 머신에 넣는다 — 준비 세션은 에이전트마다 따로(세션 첫 신원 고정 · identity_mismatch) · 다 쓰면 닫는다. */
async function agentOn(laptop: string, machine: string): Promise<string> {
  const SETUP = setupPeer();
  const sid = await initSession(SETUP);
  const r = await call(sid, SETUP, 'register_agent', { workspace: 'hov', project: 'p', laptop });
  const id = String(r.agent_id);
  const j = await call(sid, SETUP, 'join_machine', {
    fingerprint: fp(machine),
    name: machine,
    from_agent_id: id,
  });
  if (j.error) throw new Error(`join_machine 거절: ${JSON.stringify(j)}`);
  await endSession(sid);
  return id;
}

async function claim(sid: string, p: Peer, machine: string, agent: string): Promise<string> {
  const c = await call(sid, p, 'claim_machine', {
    machines: [machine],
    mode: 'exclusive',
    from_agent_id: agent,
  });
  if (c.status !== 'held') throw new Error(`잡히지 않았다: ${JSON.stringify(c)}`);
  return String(c.claim_id);
}

/** 1분마다 쓸기 — 운영 쓸기와 같은 함수(판정 직전에 열린 스트림 신호 · settle) */
function minutes(n: number): void {
  for (let i = 0; i < n; i++) {
    tick(MIN);
    sweepMachines();
  }
}

interface Outcome {
  status: string;
  endReason: string | null;
  extended: number;
  /** 이 장면의 세션이 나오는 넘김 줄 · 거둠 줄(고치기 전 코드엔 없다) */
  handoverLines: string[];
  revokeLines: string[];
}
function outcome(claimId: string, sids: string[], fromLine: number): Outcome {
  const row = sqlite
    .prepare('SELECT status, end_reason FROM machine_claims WHERE id = ?')
    .get(claimId) as {
    status: string;
    end_reason: string | null;
  };
  const extended = (
    sqlite
      .prepare("SELECT count(*) AS n FROM machine_events WHERE claim_id = ? AND kind = 'extended'")
      .get(claimId) as { n: number }
  ).n;
  const mine = lines.slice(fromLine).filter((l) => sids.some((s) => l.includes(s)));
  return {
    status: row.status,
    endReason: row.end_reason,
    extended,
    handoverLines: mine.filter((l) => l.includes('신호 넘김:')),
    revokeLines: mine.filter((l) => l.includes('신호 넘김 거둠:')),
  };
}

let scene = 0;
interface Ctx {
  /** 이 장면의 주소 · clientInfo(재접속한 Claude Code 하나) */
  P: Peer;
  A: string;
  B: string;
  machine: string;
}
type Scene = (c: Ctx) => Promise<{ claimId: string; sids: string[]; streams: Stream[] }>;

async function run(n: number, fn: Scene, opts: { bootAfterMs?: number } = {}): Promise<Outcome> {
  scene = n; // 장면 번호 = 목록 자리(1부터) — 에이전트 · 머신 · 주소 이름에 들어간다(HANDOVER_ONLY 로 골라 돌려도 같다)
  // 기동 시각 — 기본은 하루 전(유예 밖) · bootAfterMs 면 "기동 그만큼 뒤에 잡음"(유예 10분 안)
  setClockForTest({
    now: () => T,
    bootAt: opts.bootAfterMs === undefined ? T - 24 * 60 * MIN : T - opts.bootAfterMs,
  });
  const machine = `hov-m${scene}`;
  const ctx: Ctx = {
    P: { ip: `10.0.${scene}.1`, name: 'claude-code', version: '2.1.317' },
    A: await agentOn(`s${scene}a`, machine),
    B: await agentOn(`s${scene}b`, machine),
    machine,
  };
  const from = lines.length;
  const r = await fn(ctx);
  minutes(15);
  const o = outcome(r.claimId, r.sids, from);
  for (const s of r.streams) await s.close();
  for (const sid of r.sids) await endSession(sid);
  tick(60 * MIN); // 다음 장면과 창 · 신호가 섞이지 않게
  return o;
}

// ── 장면 ─────────────────────────────────────────────────────
/** X: 세션을 열고 스트림을 연 뒤 claim_machine(첫 툴 호출 = 결속) · 스트림이 곧 끊긴다(11-07 19:49:58 ~ 59 의 꼴) */
async function xClaimsThenDrops(c: Ctx, p: Peer = c.P): Promise<{ x: string; claimId: string }> {
  const x = await initSession(p);
  const s = await openStream(x, p);
  const claimId = await claim(x, p, c.machine, c.A);
  await s.close();
  return { x, claimId };
}

const SCENES: [string, Scene, { bootAfterMs?: number }?][] = [
  [
    'm1',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const y = await initSession(c.P); // 같은 주소 · 같은 clientInfo · 툴은 안 부른다
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'm1-grace',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
    { bootAfterMs: 6 * SEC }, // 11-07: 기동 6초 뒤 잡힘 — 유예 끝(기동 + 10분)이 임대 끝보다 먼저라 유예가 못 덮는다
  ],
  [
    'same-session',
    async (c) => {
      const x = await initSession(c.P);
      const s = await openStream(x, c.P);
      const claimId = await claim(x, c.P, c.machine, c.A);
      return { claimId, sids: [x], streams: [s] };
    },
  ],
  [
    'y-before',
    async (c) => {
      const x = await initSession(c.P);
      const xs = await openStream(x, c.P);
      const claimId = await claim(x, c.P, c.machine, c.A);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P); // Y 가 먼저 열고
      tick(2 * SEC);
      await xs.close(); // 2초 뒤 X 가 끊긴다
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'y-after-2s',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      tick(2 * SEC);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'other-ip',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const q = { ...c.P, ip: `10.1.${scene}.1` };
      const y = await initSession(q);
      const ys = await openStream(y, q);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'other-version',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const q = { ...c.P, version: '2.1.318' };
      const y = await initSession(q);
      const ys = await openStream(y, q);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'other-name',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const q = { ...c.P, name: 'claude-code-other' };
      const y = await initSession(q);
      const ys = await openStream(y, q);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'no-client-name',
    async (c) => {
      const p = { ...c.P, name: '', version: '' }; // clientInfo 이름이 없으면 같은 클라이언트인지 가를 열쇠가 없다
      const { x, claimId } = await xClaimsThenDrops(c, p);
      const y = await initSession(p);
      const ys = await openStream(y, p);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'late-6s',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      tick(6 * SEC); // 창(±5초) 밖
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'early-6s',
    async (c) => {
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      tick(6 * SEC); // Y 가 X 닫힘보다 6초 먼저 열었다(창 밖)
      const { x, claimId } = await xClaimsThenDrops(c);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'old-stream',
    async (c) => {
      const x = await initSession(c.P);
      const xs = await openStream(x, c.P);
      tick(MIN); // 1분 산 스트림
      const claimId = await claim(x, c.P, c.machine, c.A);
      await xs.close();
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'old-bind',
    async (c) => {
      const x = await initSession(c.P);
      const claimId = await claim(x, c.P, c.machine, c.A); // 결속 1분 뒤에
      tick(MIN);
      const xs = await openStream(x, c.P); // 새 스트림이 곧 끊긴다
      await xs.close();
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'y-is-other',
    async (c) => {
      const x = await initSession(c.P);
      const xs = await openStream(x, c.P);
      const claimId = await claim(x, c.P, c.machine, c.A);
      const y = await initSession(c.P); // 같은 기계의 다른 창 — 이미 B 로 일한다
      const ys = await openStream(y, c.P);
      await call(y, c.P, 'read_messages', { agent_id: c.B });
      await xs.close();
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'y-reveals-other',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      tick(MIN); // 넘겨받은 뒤 1분 — 그 창이 처음 밝힌 신원이 B(다른 창이었다)
      await call(y, c.P, 'read_messages', { agent_id: c.B });
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'y-confirms',
    async (c) => {
      const { x, claimId } = await xClaimsThenDrops(c);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      tick(MIN);
      await call(y, c.P, 'read_messages', { agent_id: c.A }); // 같은 창이었다
      return { claimId, sids: [x, y], streams: [ys] };
    },
  ],
  [
    'x-still-streaming',
    async (c) => {
      const x = await initSession(c.P);
      const xs = await openStream(x, c.P); // X 는 제 스트림을 쥔 채
      const claimId = await claim(x, c.P, c.machine, c.A);
      const closed = count(`GET stream closed: ${x}`);
      await openStream(x, c.P); // 같은 세션의 두 번째 GET — SDK 가 409 로 거절해 곧 닫힌다(결속 뒤 곧 · 나이 0)
      await waitCount(`GET stream closed: ${x}`, closed + 1);
      const y = await initSession(c.P);
      const ys = await openStream(y, c.P);
      return { claimId, sids: [x, y], streams: [xs, ys] };
    },
  ],
  [
    // 리포트 #2211 머신-3(묶음 J · 11-14) — 거절될 호출의 남의 ID 는 그 세션의 신호가 아니다. A 가 세션 X 로 잡고 X 는 끝났다(스트림 없음 ·
    // 넘김 후보 아님). 다른 주소의 세션 Z 는 B 로 일하며 스트림을 쥐고, A 의 ID 로 extend_claim 을 불러 identity_mismatch 로 거절된다.
    // 고치기 전: index.ts 가 핸들러보다 먼저 A 를 Z 의 신호 목록에 넣어 Z 의 스트림이 A 의 잠금을 상한까지 늘렸다(15분 뒤 held).
    'refused-other-id',
    async (c) => {
      const x = await initSession(c.P);
      const claimId = await claim(x, c.P, c.machine, c.A);
      await endSession(x);
      const q = { ...c.P, ip: `10.2.${scene}.1` };
      const z = await initSession(q);
      await call(z, q, 'read_messages', { agent_id: c.B });
      const zs = await openStream(z, q);
      const r = await call(z, q, 'extend_claim', { claim_id: claimId, from_agent_id: c.A });
      if (r.error !== 'identity_mismatch') throw new Error(`거절되지 않았다: ${JSON.stringify(r)}`);
      return { claimId, sids: [x, z], streams: [zs] };
    },
  ],
];

async function main(): Promise<void> {
  const dataDir = join(TEST_TMP_DIR, 'data');
  mkdirSync(dataDir, { recursive: true });
  MCP = await freePort();
  Object.assign(process.env, {
    PORT_MCP: String(MCP),
    PORT_API: String(await freePort()),
    HUB_TLS: 'off',
    HUB_DATA_DIR: dataDir,
    HUB_TRUSTED_PROXIES: '127.0.0.1,::1',
    MACHINES_SWEEP_INTERVAL_MS: String(60 * MIN), // 운영 1분 쓸기는 끈다 — 장면이 시계를 밀며 직접 부른다
  });
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  await import('../src/index.js'); // tsx 가 .ts 로 푼다 — 위 정적 가져오기와 같은 모듈(같은 시계 · 같은 신호 표)
  await waitCount('MCP server listening on port', 1, 60_000);
  const only = process.env.HANDOVER_ONLY?.split(',');
  const out: Record<string, Outcome> = {};
  for (const [i, [name, fn, opts]] of SCENES.entries()) {
    if (only && !only.includes(name)) continue;
    out[name] = await run(i + 1, fn, opts);
  }
  process.stdout.write(`RESULT ${JSON.stringify(out)}\n`);
  process.exit(0);
}

main().catch((e) => {
  process.stderr.write(
    `HARNESS FAILED: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`,
  );
  process.exit(1);
});
