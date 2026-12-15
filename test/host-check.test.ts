// 요청 Host 검사(DNS rebinding 막기 · src/util/host-check.ts · 10-30 소유자 "루프백 검사")
//   ① Host 헤더 읽기 — IP · [v6] · 이름 · 포트 · 끝 점 · 대소문자 · 모양이 틀린 것
//   ② 받는 이름 — HTTPS 면 안 본다 · 이 PC 이름 · 받는 주소가 이름이면 · HUB_ALLOWED_HOSTS(포트 · 점 접두)
//   ③ REST(4001 · buildApiApp) — 평문이면 남의 이름은 403 · IP · localhost 는 통과 · 응답에 받은 Host 를 되싣지 않는다
//   ④ 진짜로 띄운다 — 평문 · 127.0.0.1 허브의 4000 /health · /mcp · 4001 이 남의 이름을 막고 경고 한 줄 · HUB_ALLOWED_HOSTS 로 연다
//   ⑤ 4000 · 4001 이 이 한 곳(host-check.ts)을 쓴다 — 자리마다 다시 짜지 않는다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import { describeHostPolicy, hostAllowed, hostPolicy, parseHostHeader } from '../src/util/host-check';

const REPO = path.resolve(__dirname, '..');
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const plain = (extra: Partial<Parameters<typeof hostPolicy>[0]> = {}) =>
  hostPolicy({ tls: false, bindHost: '127.0.0.1', env: {}, hostname: 'Office_Pc', ...extra });

// ─── ① ─────────────────────────────────────────────
test('① Host 헤더 — IP 는 그대로 통과 · 이름은 포트 · 끝 점 · 대소문자를 빼고 · 모양이 틀리면 막는다', () => {
  assert.deepEqual(parseHostHeader('127.0.0.1:4001'), { kind: 'ip' });
  assert.deepEqual(parseHostHeader('192.168.1.200'), { kind: 'ip' });
  assert.deepEqual(parseHostHeader('[::1]:4000'), { kind: 'ip' });
  assert.deepEqual(parseHostHeader('[fe80::1]'), { kind: 'ip' });
  assert.deepEqual(parseHostHeader('LocalHost.:4001'), { kind: 'name', name: 'localhost' });
  assert.deepEqual(parseHostHeader('evil.example:4001'), { kind: 'name', name: 'evil.example' });
  for (const bad of ['', ' ', '[::1', '[::1]x', '[nope]', 'a b:4001', 'evil$(touch x).test', "a'b", 'a:b:c', 'a:99999999']) {
    assert.equal(parseHostHeader(bad), null, JSON.stringify(bad));
  }

  const p = plain();
  for (const ok of ['127.0.0.1:4001', '[::1]:4000', '10.0.0.7:4001', 'localhost:4000', 'LOCALHOST', 'hub.localhost:5173', 'office_pc:4001']) {
    assert.equal(hostAllowed(ok, p), true, ok);
  }
  for (const no of ['evil.example', 'evil.example:4001', 'localhost.evil.example', 'evil-localhost', 'office_pc.evil.example', '', 'a b']) {
    assert.equal(hostAllowed(no, p), false, no);
  }
  assert.equal(hostAllowed(undefined, p), true, 'Host 없음 = 브라우저가 아니다');
  assert.equal(hostAllowed('evil.example', null), true, '정책이 없으면(HTTPS) 늘 받는다');
});

// ─── ② ─────────────────────────────────────────────
test('② 받는 이름 — HTTPS 면 안 본다 · 이 PC 이름 · 이름인 받는 주소 · HUB_ALLOWED_HOSTS', () => {
  assert.equal(hostPolicy({ tls: true, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'x' } }), null);

  const p = plain({ bindHost: 'hub.box', env: { HUB_ALLOWED_HOSTS: ' Hub.Lan:4001 , .corp.example,, ' } })!;
  assert.deepEqual([...p.names].sort(), ['hub.box', 'hub.lan', 'office_pc']);
  assert.deepEqual(p.suffixes, ['.corp.example']);
  assert.equal(hostAllowed('hub.lan:4001', p), true);
  assert.equal(hostAllowed('a.b.corp.example', p), true);
  assert.equal(hostAllowed('corp.example', p), true);
  assert.equal(hostAllowed('evilcorp.example', p), false, '점 접두는 그 아래 이름만');

  for (const bindHost of ['0.0.0.0', '127.0.0.1', '::1', '[::1]', '192.168.1.5']) {
    assert.deepEqual([...plain({ bindHost })!.names], ['office_pc'], `IP 받는 주소(${bindHost})는 담지 않는다`);
  }
  assert.match(describeHostPolicy(p), /^평문이라 본다 — IP · localhost · .*hub\.lan.*\*\.corp\.example/);
  assert.match(describeHostPolicy(null), /^HTTPS 라 보지 않는다/);
});

// ─── ③ ─────────────────────────────────────────────
test('③ REST — 평문이면 남의 이름은 403 · IP · localhost 는 통과 · 받은 Host 를 되싣지 않는다', async () => {
  const app = await buildApiApp(); // 시험은 tls 없이 = 평문 → 본다
  try {
    const evil = await app.inject({ method: 'GET', url: '/health', headers: { host: 'evil.example:4001' } });
    assert.equal(evil.statusCode, 403);
    assert.equal(evil.json().error, 'host_not_allowed');
    assert.equal(evil.body.includes('evil'), false, '받은 Host 를 응답에 되실었다');
    const post = await app.inject({ method: 'POST', url: '/entries', headers: { host: 'evil.example' }, payload: {} });
    assert.equal(post.statusCode, 403, '쓰기 경로도 라우트에 닿기 전에 막는다');
    for (const host of ['127.0.0.1:4001', 'localhost:4001', '[::1]:4001', '192.168.1.200:4001']) {
      const r = await app.inject({ method: 'GET', url: '/health', headers: { host } });
      assert.equal(r.statusCode, 200, host);
    }
  } finally {
    await app.close();
  }
  const open = await buildApiApp({ hostPolicy: null }); // HTTPS 와 같다 — 보지 않는다
  try {
    const r = await open.inject({ method: 'GET', url: '/health', headers: { host: 'evil.example' } });
    assert.equal(r.statusCode, 200);
  } finally {
    await open.close();
  }
});

// ─── ④ 진짜로 ─────────────────────────────────────
const freePort = async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((ok) => s.close(() => ok()));
  return port;
};
const reach = (port: number) =>
  new Promise<boolean>((ok) => {
    const s = connect(port, '127.0.0.1');
    s.setTimeout(1500, () => (s.destroy(), ok(false)));
    s.on('connect', () => (s.destroy(), ok(true)));
    s.on('error', () => ok(false));
  });
const ask = (port: number, method: string, p: string, host: string, body?: string) =>
  new Promise<{ status: number; body: string }>((ok, no) => {
    const r = http.request(
      { host: '127.0.0.1', port, method, path: p, timeout: 5000, headers: { host, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } },
      (res) => {
        let b = '';
        res.on('data', (d) => (b += d));
        res.on('end', () => ok({ status: res.statusCode ?? 0, body: b }));
      },
    );
    r.on('error', no);
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.end(body);
  });
async function bootHub(extra: Record<string, string>) {
  const T = mkdtempSync(path.join(tmpdir(), 'host-check-'));
  const data = path.join(T, 'data');
  mkdirSync(data);
  const db = new Database(path.join(data, 'hub.db'));
  for (const f of readdirSync(path.join(REPO, 'drizzle'))
    .filter((x) => /^0.*\.sql$/.test(x))
    .sort())
    db.exec(readFileSync(path.join(REPO, 'drizzle', f), 'utf8'));
  db.close();
  const [mcp, api] = [await freePort(), await freePort()];
  const kid = spawn(process.execPath, [path.join(REPO, 'start-server.js')], {
    cwd: REPO,
    env: { ...process.env, DB_PATH: '', HUB_DATA_DIR: data, HUB_TLS: 'off', HUB_HOST: '', HUB_ALLOWED_HOSTS: '', PORT_MCP: String(mcp), PORT_API: String(api), ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  kid.stdout.on('data', (d) => (out += d));
  kid.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 100 && !(await reach(api)); i++) await new Promise((r) => setTimeout(r, 200));
  const stop = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(kid.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else kid.kill('SIGTERM');
    rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { mcp, api, out: () => out, stop };
}
const INIT = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'host-check-test', version: '0' } },
});

test('④ 진짜로 — 평문 · 127.0.0.1 허브가 4000 · 4001 에서 남의 이름을 막고 경고 · HUB_ALLOWED_HOSTS 로 연다', { timeout: 120_000 }, async () => {
  const a = await bootHub({});
  try {
    assert.match(a.out(), /Host 검사: 평문이라 본다 — IP · localhost/, a.out());
    const h = await ask(a.mcp, 'GET', '/health', `evil.example:${a.mcp}`);
    assert.equal(h.status, 403, h.body);
    assert.equal(JSON.parse(h.body).error.code, -32000);
    assert.equal(h.body.includes('evil'), false);
    const m = await ask(a.mcp, 'POST', '/mcp', 'evil.example', INIT);
    assert.equal(m.status, 403, '/mcp 도 본문을 읽기 전에 막는다');
    assert.equal((await ask(a.api, 'GET', '/health', 'evil.example')).status, 403);
    assert.equal((await ask(a.mcp, 'GET', '/health', `localhost:${a.mcp}`)).status, 200);
    assert.equal((await ask(a.api, 'GET', '/health', `127.0.0.1:${a.api}`)).status, 200);
    const ok = await ask(a.mcp, 'POST', '/mcp', `127.0.0.1:${a.mcp}`, INIT);
    assert.equal(ok.status, 200, '루프백 이름의 MCP 는 그대로');
    await new Promise((r) => setTimeout(r, 300));
    assert.match(a.out(), /받지 않는 Host "evil\.example(:\d+)?" 로 온 요청을 막았다\(\d+ · GET \/health .*code=hub\.host_rejected/);
  } finally {
    a.stop();
  }
  const b = await bootHub({ HUB_ALLOWED_HOSTS: 'hub.lan' });
  try {
    assert.equal((await ask(b.mcp, 'GET', '/health', `hub.lan:${b.mcp}`)).status, 200);
    assert.equal((await ask(b.api, 'GET', '/health', 'hub.lan')).status, 200);
    assert.equal((await ask(b.api, 'GET', '/health', 'evil.example')).status, 403);
  } finally {
    b.stop();
  }
});

// ─── ⑤ ─────────────────────────────────────────────
test('⑤ 4000 · 4001 이 host-check.ts 한 곳을 쓴다', () => {
  const src = (f: string) => readFileSync(path.join(REPO, f), 'utf8');
  const mcp = src('src/index.ts');
  const rest = src('src/api/index.ts');
  assert.match(mcp, /from '\.\/util\/host-check'/);
  assert.match(rest, /from '\.\.\/util\/host-check'/);
  // 4000: 본문을 읽기 전에(mcpBodyParser 앞) · 정책은 TLS 를 안 뒤
  assert.ok(mcp.includes('app.use(mcpBodyParser('), 'the body parser is where this test looks for it');
  assert.ok(mcp.indexOf('hostAllowed(req.headers.host, HOST_POLICY)') < mcp.indexOf('app.use(mcpBodyParser('), 'Host 검사가 본문 읽기 뒤에 있다');
  assert.match(mcp, /HOST_POLICY = hostPolicy\(\{ tls: !!TLS, bindHost: BIND_HOST \}\)/);
  assert.match(rest, /hostPolicy\(\{ tls: !!opts\.tls, bindHost: BIND_HOST \}\)/);
});
