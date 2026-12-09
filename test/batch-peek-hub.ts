// JSON-RPC 묶음 = 원소마다 엿보기(리포트 #2211 뼈대-9 · Q1 · 묶음 L · 11-16)의 **하네스** — test/batch-peek.test.ts 가 자식 프로세스로 띄운다
// (직접 돌리지 않는다 — `npm test` 의 글롭은 *.test.ts 만 본다 · machines-handover-hub.ts 와 같은 까닭: 진짜 src/index.ts 의 POST /mcp 를 지나야
// 배선이 빠진 것을 잡는다 · 열린 서버 · 타이머 때문에 시험 프로세스엔 못 띄운다).
// 장면: ① 묶음 [read_messages(agent_id=X)] 뒤 남의 ID(Y)로 파일 툴 → 세션 첫 신원이 묶음에서 박혔나(identity_mismatch) · 결속 줄
//       ② 대조 — 같은 것을 묶음 없이(한 메시지) · ③ 묶음 두 원소 — 첫 원소에 호출자 없음 · 둘째에 X → 그래도 X
// 결과 = stdout 의 `RESULT <json>` 한 줄 · 허브 로그는 stderr.
import { TEST_TMP_DIR } from './setup-testdb';

import { mkdirSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';

import { setLogSinksForTest } from '../src/util/log';

const lines: string[] = [];
const sink = (l: string) => {
  lines.push(l);
  process.stderr.write(`${l}\n`);
};
setLogSinksForTest({ out: sink, err: sink });
async function waitFor(needle: string, ms = 60_000): Promise<void> {
  const end = Date.now() + ms;
  while (!lines.some((l) => l.includes(needle))) {
    if (Date.now() > end) throw new Error(`로그를 못 봤다: ${needle}`);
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

let MCP = 0;
let rid = 100;
const url = () => `http://127.0.0.1:${MCP}/mcp`;
const H = (sid?: string): Record<string, string> => ({
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  ...(sid ? { 'mcp-session-id': sid } : {}),
});
async function rpcOf(res: Response): Promise<unknown> {
  const text = await res.text();
  if ((res.headers.get('content-type') ?? '').includes('application/json')) return text ? JSON.parse(text) : null;
  const data = text.split(/\r?\n/).filter((l) => l.startsWith('data: ')).map((l) => l.slice(6));
  return data.length ? JSON.parse(data[data.length - 1]) : null;
}
async function initSession(): Promise<string> {
  const res = await fetch(url(), {
    method: 'POST',
    headers: H(),
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'batch-peek', version: '1' } } }),
  });
  const sid = res.headers.get('mcp-session-id');
  await rpcOf(res);
  if (!sid) throw new Error('세션 id 없음');
  await (await fetch(url(), { method: 'POST', headers: H(sid), body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).text();
  return sid;
}
const toolMsg = (name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: ++rid, method: 'tools/call', params: { name, arguments: args } });
async function post(sid: string, body: unknown): Promise<{ status: number }> {
  const res = await fetch(url(), { method: 'POST', headers: H(sid), body: JSON.stringify(body) });
  await res.text();
  return { status: res.status };
}
async function call(sid: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(url(), { method: 'POST', headers: H(sid), body: JSON.stringify(toolMsg(name, args)) });
  const msg = (await rpcOf(res)) as { result?: { content?: { text?: string }[] } };
  return JSON.parse(msg?.result?.content?.[0]?.text ?? 'null');
}

async function main(): Promise<void> {
  const dataDir = join(TEST_TMP_DIR, 'data');
  mkdirSync(dataDir, { recursive: true });
  MCP = await freePort();
  Object.assign(process.env, { PORT_MCP: String(MCP), PORT_API: String(await freePort()), HUB_TLS: 'off', HUB_DATA_DIR: dataDir });
  await import('../src/index.js');
  await waitFor('MCP server listening on port');

  const setup = await initSession();
  const X = String((await call(setup, 'register_agent', { workspace: 'bp', project: 'p', laptop: 'x' })).agent_id);
  const Y = String((await call(setup, 'register_agent', { workspace: 'bp', project: 'p', laptop: 'y' })).agent_id);

  const scene = async (body: (sid: string) => Promise<unknown>) => {
    const sid = await initSession();
    const from = lines.length;
    const sent = await body(sid);
    const after = await call(sid, 'list_files', { workspace: 'bp', from_agent_id: Y });
    return {
      sent,
      errorAfter: (after as { error?: string } | null)?.error ?? null,
      bound: lines.slice(from).filter((l) => l.includes(`Session bound: ${sid}`)),
    };
  };
  const out = {
    X,
    Y,
    batch: await scene((sid) => post(sid, [toolMsg('read_messages', { agent_id: X })])),
    single: await scene((sid) => post(sid, toolMsg('read_messages', { agent_id: X }))),
    batch2: await scene((sid) => post(sid, [toolMsg('list_report_templates', {}), toolMsg('read_messages', { agent_id: X })])),
  };
  process.stdout.write(`RESULT ${JSON.stringify(out)}\n`);
  process.exit(0);
}

main().catch((e) => {
  process.stderr.write(`HARNESS FAILED: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
  process.exit(1);
});
