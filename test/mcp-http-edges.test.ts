// 4000(MCP) 가장자리 — 진짜 허브 프로세스(start-server.js → src/index.ts)를 임시 DB 로 띄워 진짜 HTTP 로(리포트 #2211 묶음 J · 11-14).
//   ① 뼈대-2 앞단 오류(깨진 JSON POST)는 HTML · console 스택이 아니라 JSON-RPC 몸(-32700) + 경고 한 줄(code=mcp.bad_request)
//   ② 뼈대-1 DELETE /mcp 는 "Session ended" 를 한 번 — reason=client_delete 에 진짜 값(요청 수 · 주소) · transport_close 로 세지 않는다
//   ③ 뼈대-6 SDK 의 클라이언트 쪽 4xx(406 Accept 없음)는 경고(out 로그) · 409(같은 세션의 두 번째 GET 스트림)는 error 그대로(error 로그)
// 수준 → 흐름: info · warn = stdout(out 로그) · error 이상 = stderr(error 로그) — src/util/log.ts. 그래서 둘을 따로 받는다.
// ⛔ 임시 DB(HUB_DATA_DIR · DB_PATH = 임시 폴더) · 평문 · 루프백 · 빈 포트 — 라이브 허브 · DB 무접촉.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const REPO = path.resolve(__dirname, '..');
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
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}
/** 요청 하나 — keepOpen 이면 머리가 오는 즉시 답하고 연결은 열어 둔다(GET 스트림) · close() 로 끊는다 */
function ask(
  port: number,
  method: string,
  p: string,
  headers: Record<string, string>,
  body?: string,
  keepOpen = false,
): Promise<Reply & { close: () => void }> {
  return new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, timeout: 10_000, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let b = '';
      const close = () => res.destroy();
      if (keepOpen) return ok({ status: res.statusCode ?? 0, headers: res.headers, body: '', close });
      res.on('data', (d) => (b += d));
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: b, close }));
    });
    r.on('error', no);
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.end(body);
  });
}

let kid: ChildProcess;
let T = '';
let MCP = 0;
let out = '';
let err = '';
before(
  async () => {
    T = mkdtempSync(path.join(tmpdir(), 'mcp-edges-'));
    const data = path.join(T, 'data');
    mkdirSync(data);
    const dbPath = path.join(data, 'hub.db');
    const db = new Database(dbPath);
    for (const f of readdirSync(path.join(REPO, 'drizzle'))
      .filter((x) => /^0.*\.sql$/.test(x))
      .sort())
      db.exec(readFileSync(path.join(REPO, 'drizzle', f), 'utf8'));
    db.close();
    const api = await freePort();
    MCP = await freePort();
    kid = spawn(process.execPath, [path.join(REPO, 'start-server.js')], {
      cwd: REPO,
      env: { ...process.env, NODE_TEST_CONTEXT: undefined, DB_PATH: dbPath, HUB_DATA_DIR: data, HUB_TLS: 'off', HUB_HOST: '', HUB_ALLOWED_HOSTS: '', PORT_MCP: String(MCP), PORT_API: String(api) },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    kid.stdout!.setEncoding('utf8');
    kid.stderr!.setEncoding('utf8');
    kid.stdout!.on('data', (d: string) => (out += d));
    kid.stderr!.on('data', (d: string) => (err += d));
    for (let i = 0; i < 150 && !(await reach(api)); i++) await new Promise((r) => setTimeout(r, 200));
    assert.ok(await reach(MCP), `허브가 뜨지 않았다:\n${out}\n${err}`);
  },
  { timeout: 60_000 },
);
after(() => {
  if (kid?.pid) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(kid.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else kid.kill('SIGTERM');
  }
  if (T) rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
async function waitFor(fn: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) return;
    await new Promise((r) => setTimeout(r, 25));
  }
}
async function initSession(): Promise<string> {
  const r = await ask(
    MCP,
    'POST',
    '/mcp',
    JSON_HEADERS,
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-edges-test', version: '0' } } }),
  );
  const sid = r.headers['mcp-session-id'];
  assert.equal(typeof sid, 'string', `initialize 실패: ${r.status} ${r.body}`);
  const n = await ask(MCP, 'POST', '/mcp', { ...JSON_HEADERS, 'mcp-session-id': sid as string }, JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.ok(n.status < 300, `initialized: ${n.status}`);
  return sid as string;
}
const linesWith = (text: string, needle: string) => text.split(/\r?\n/).filter((l) => l.includes(needle));

test('⭐ ① 뼈대-2 깨진 JSON POST — HTML · console 스택이 아니라 JSON-RPC -32700 + 경고 한 줄(code=mcp.bad_request)', { timeout: 30_000 }, async () => {
  const r = await ask(MCP, 'POST', '/mcp', JSON_HEADERS, '{"jsonrpc": "2.0", "method": ');
  assert.equal(r.status, 400, r.body);
  assert.match(String(r.headers['content-type']), /application\/json/, `HTML 이 아니다: ${r.body.slice(0, 200)}`);
  const b = JSON.parse(r.body);
  assert.equal(b.jsonrpc, '2.0');
  assert.equal(b.error.code, -32700);
  assert.equal(b.id, null);
  await waitFor(() => linesWith(out, 'code=mcp.bad_request').length > 0);
  assert.equal(linesWith(out, 'code=mcp.bad_request').length, 1, out.slice(-3000));
  assert.match(linesWith(out, 'code=mcp.bad_request')[0], /HTTP 400 — 요청 본문을 못 읽었다\(entity\.parse\.failed\) · POST \/mcp \(ip=127\.0\.0\.1\)/);
  assert.doesNotMatch(err + out, /SyntaxError|at JSON\.parse|body-parser/, `스택이 로거 밖으로 나갔다:\n${err.slice(-3000)}`);
});

test('⭐ ② 뼈대-1 DELETE /mcp — "Session ended" 한 번 · reason=client_delete · 진짜 요청 수 · 주소', { timeout: 30_000 }, async () => {
  const sid = await initSession();
  const d = await ask(MCP, 'DELETE', '/mcp', { 'mcp-session-id': sid });
  assert.equal(d.status, 200, d.body);
  await waitFor(() => linesWith(out, `Session ended: ${sid}`).length > 0);
  await new Promise((r) => setTimeout(r, 300)); // 늦게 오는 둘째 줄까지 기다린다
  const ended = linesWith(out, `Session ended: ${sid}`);
  assert.equal(ended.length, 1, `한 번만:\n${ended.join('\n')}`);
  assert.match(ended[0], /reason=client_delete, duration=[^?,]+, requests=[1-9]\d*, ip=127\.0\.0\.1/, ended[0]);
});

test('⭐ ③ 뼈대-6 SDK 의 406(GET 에 text/event-stream 없음)은 경고(out) · 409(두 번째 GET 스트림)는 error 그대로(err)', { timeout: 30_000 }, async () => {
  const sid = await initSession();
  const r406 = await ask(MCP, 'GET', '/mcp', { accept: 'application/json', 'mcp-session-id': sid });
  assert.equal(r406.status, 406, r406.body);
  await waitFor(() => linesWith(out, `Transport error: ${sid} — Not Acceptable`).length > 0);
  const warn = linesWith(out, `Transport error: ${sid} — Not Acceptable`);
  assert.equal(warn.length, 1, out.slice(-3000));
  assert.match(warn[0], / · code=mcp\.transport_client_error$/);
  assert.equal(linesWith(err, `Transport error: ${sid} — Not Acceptable`).length, 0, 'error 로그로 가지 않는다');

  const first = await ask(MCP, 'GET', '/mcp', { accept: 'text/event-stream', 'mcp-session-id': sid }, undefined, true);
  assert.equal(first.status, 200);
  const second = await ask(MCP, 'GET', '/mcp', { accept: 'text/event-stream', 'mcp-session-id': sid });
  assert.equal(second.status, 409, second.body);
  await waitFor(() => linesWith(err, `Transport error: ${sid} — Conflict`).length > 0);
  const conflict = linesWith(err, `Transport error: ${sid} — Conflict`);
  assert.equal(conflict.length, 1, `409 는 error 로그에(세션 조사는 error 로그부터):\n${err.slice(-3000)}`);
  assert.match(conflict[0], / · code=mcp\.transport_error$/);
  first.close();
});
