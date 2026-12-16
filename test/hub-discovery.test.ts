// 진짜 허브 프로세스(src/index.ts)를 띄워 "에이전트가 스스로 찾는 자리" 를 끝까지 밟는다:
//   ① MCP initialize 응답의 instructions — **세션마다** 그 클라이언트가 붙은 호스트로 inbox 주소를 채운다
//   ② 4000(express)·4001(Fastify) 루트 색인이 같은 내용을 답한다(그동안 둘 다 404)
//   ③ 진짜 SDK 클라이언트로 read_messages 0건 → next_check 주소 → 그 inbox 가 개수를 답하고, 메시지가 오면 센다
//   ④ 5분 요약의 `[Proc]` 자원 줄 — **세션이 하나도 없을 때도** 찍힌다(요약 주기를 1초로 낮춰 띄운다)
// 단위 판정(무쓰기·404·touch 없음)은 test/inbox.test.ts. 이 파일은 **배선**을 지킨다 — createServer 에 안내문을
// 안 넘기거나 루트 라우트를 빼도 단위 테스트는 초록이다.
import { TEST_DB_PATH, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const PLACEHOLDER = '<내 에이전트 ID>';

async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

let hub: ChildProcess;
let log = '';
/** 기동 뒤 첫 `[Proc]` 줄 · 그때 세션이 하나도 없었나 — before 에서 테스트가 세션을 열기 전에 잡는다. */
let firstProc: string | undefined;
let procBeforeAnySession = false;
let MCP = 0;
let API = 0;
const filesDir = mkdtempSync(join(tmpdir(), 'hub-discovery-files-'));

/** Host 헤더를 마음대로 실어 initialize 한다(fetch 는 Host 를 못 바꾼다). 응답은 SSE 한 프레임. */
function initializeWithHost(
  host: string,
): Promise<{ sid: string; result: { instructions?: string } }> {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'discovery-test', version: '0' },
    },
  });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: MCP,
        path: '/mcp',
        method: 'POST',
        headers: {
          host,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'content-length': Buffer.byteLength(body),
        },
      },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          buf += c;
          const m = /^data: (.*)$/m.exec(buf);
          if (!m) return;
          res.destroy();
          resolve({ sid: String(res.headers['mcp-session-id']), result: JSON.parse(m[1]).result });
        });
        res.on('end', () =>
          reject(new Error(`initialize 응답에 data 줄이 없다: ${res.statusCode} ${buf}`)),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
const closeSession = (sid: string) =>
  fetch(`http://127.0.0.1:${MCP}/mcp`, { method: 'DELETE', headers: { 'mcp-session-id': sid } });

before(async () => {
  MCP = await freePort();
  API = await freePort();
  hub = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    env: {
      ...process.env,
      DB_PATH: TEST_DB_PATH,
      PORT_MCP: String(MCP),
      PORT_API: String(API),
      HUB_FILES_DIR: filesDir,
      // `[Proc]` 줄을 5분 기다리지 않게 — 운영에선 설정하지 않는다(src/index.ts 의 SUMMARY_INTERVAL_MS).
      MCP_SUMMARY_INTERVAL_MS: '1000',
      // 개발 폴더 옆에 허브 인증서(mcphub-tls/)가 있으면 HTTPS 로 뜬다(10-20) — 이 시험은 평문 http 로 붙는다
      HUB_TLS: 'off',
      // 평문 허브는 Host 를 본다(src/util/host-check.ts · 10-30) — 아래 "붙은 호스트" 시험이 쓰는 이름을 받게 한다
      HUB_ALLOWED_HOSTS: 'hub.test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  hub.stdout?.setEncoding('utf8');
  hub.stderr?.setEncoding('utf8');
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`허브가 60초 안에 안 떴다:\n${log}`)), 60_000);
    const onData = (c: string) => {
      log += c;
      if (log.includes('[REST API] Fastify server listening')) {
        clearTimeout(t);
        resolve();
      }
    };
    hub.stdout?.on('data', onData);
    hub.stderr?.on('data', (c: string) => (log += c));
    hub.on('exit', (code) =>
      reject(new Error(`허브가 떠 보기도 전에 죽었다(exit=${code}):\n${log}`)),
    );
  });
  // 테스트가 세션을 열기 **전에** 첫 `[Proc]` 줄을 받아 둔다 — 세션 0 에서 찍히는지가 계약이다.
  const deadline = Date.now() + 10_000;
  while (!log.includes('[Proc] ') && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 100));
  firstProc = /\[Proc\] .*/.exec(log)?.[0];
  procBeforeAnySession = firstProc !== undefined && !log.includes('Session initialized');
});

after(async () => {
  if (hub && hub.exitCode === null) {
    const gone = new Promise((r) => hub.once('exit', r));
    hub.kill();
    await gone;
  }
  for (const d of [filesDir, TEST_TMP_DIR]) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // best-effort (윈도우가 방금 닫힌 DB 를 잠깐 쥐고 있을 수 있다)
    }
  }
});

describe('진짜 허브 — 스스로 찾는 자리', () => {
  test('`[Proc]` 자원 줄이 세션 0 에서도 찍힌다 (추세가 끊기지 않게)', () => {
    assert.ok(firstProc, `10초 안에 [Proc] 줄이 없다:\n${log}`);
    assert.ok(
      procBeforeAnySession,
      '[Proc] 줄이 세션이 생긴 뒤에야 찍혔다 — 세션 0 이면 안 찍는 자리에 들어갔다',
    );
    assert.match(
      firstProc,
      /^\[Proc\] rss=\d+MB · heap=\d+\/\d+MB · ext=\d+MB\(ab=\d+MB\) · cpu=\d+\.\d% · (loop p99=\d+ms max=\d+ms · )?res=\d+\(tcp=\d+\) · up=\S+$/,
    );
  });

  test('⭐ initialize 의 instructions 가 **그 세션이 붙은 호스트**로 inbox 를 가리킨다', async () => {
    const a = await initializeWithHost(`hub.test:${MCP}`);
    const b = await initializeWithHost(`127.0.0.1:${MCP}`);
    try {
      assert.ok(
        a.result.instructions?.includes(`GET http://hub.test:${API}/agents/${PLACEHOLDER}/inbox`),
        `hub.test 로 붙은 세션의 안내문이 그 호스트를 안 가리킨다:\n${a.result.instructions}`,
      );
      assert.ok(
        b.result.instructions?.includes(`GET http://127.0.0.1:${API}/agents/${PLACEHOLDER}/inbox`),
        `127.0.0.1 로 붙은 세션의 안내문이 그 호스트를 안 가리킨다:\n${b.result.instructions}`,
      );
      // 대기 스크립트는 목록(GET /scripts)으로 찾는다 — 받는 명령은 11-14 부터 안내문에 없다(리포트 #2201 ② · 0건 next_check.script 는 그대로)
      assert.ok(
        a.result.instructions?.includes(`GET http://hub.test:${API}/scripts`),
        `안내문의 스크립트 목록 주소가 그 호스트를 안 가리킨다:\n${a.result.instructions}`,
      );
    } finally {
      await closeSession(a.sid);
      await closeSession(b.sid);
    }
  });

  test('4000 과 4001 의 GET / 가 같은 색인을 답한다', async () => {
    const m = await fetch(`http://127.0.0.1:${MCP}/`);
    const r = await fetch(`http://127.0.0.1:${API}/`);
    assert.equal(m.status, 200);
    assert.equal(r.status, 200);
    const mj = (await m.json()) as {
      mcp: string;
      inbox: { url: string };
      scripts: { url: string };
    };
    assert.deepEqual(mj, await r.json());
    assert.equal(mj.mcp, `http://127.0.0.1:${MCP}/mcp`);
    assert.equal(mj.inbox.url, `http://127.0.0.1:${API}/agents/${PLACEHOLDER}/inbox`);
    // 색인이 가리키는 추천 스크립트 목록이 진짜 허브에서 열리고, 그 항목 주소도 같은 호스트다
    assert.equal(mj.scripts.url, `http://127.0.0.1:${API}/scripts`);
    const list = (await (await fetch(mj.scripts.url)).json()) as {
      scripts: { file: string; url: string }[];
    };
    const wait = list.scripts.find((s) => s.file === 'wait-inbox.sh');
    assert.equal(wait?.url, `http://127.0.0.1:${API}/scripts/wait-inbox.sh`);
  });

  test('⭐ SDK 클라이언트: 안내문 → read_messages 0건의 next_check → inbox 가 개수를 답하고 메시지를 센다', async () => {
    const connect = async () => {
      const client = new Client({ name: 'discovery-test', version: '0' });
      const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${MCP}/mcp`));
      await client.connect(transport);
      const tool = async (name: string, args: Record<string, unknown>) => {
        const res = (await client.callTool({ name, arguments: args })) as {
          content: { text: string }[];
        };
        return JSON.parse(res.content[0].text);
      };
      return { client, transport, tool };
    };
    const { client, transport, tool } = await connect();
    const x = await connect(); // one connection works as one agent — x sends from its own
    try {
      assert.ok(
        client.getInstructions()?.includes(`/agents/${PLACEHOLDER}/inbox`),
        '안내문을 못 받았다',
      );

      for (const laptop of ['x', 'y']) {
        const r = await tool('register_agent', { workspace: 'disc', project: 'p', laptop });
        assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
      }
      const empty = await tool('read_messages', { agent_id: 'disc-p-y' });
      assert.equal(empty.count, 0);
      assert.equal(empty.next_check?.url, `http://127.0.0.1:${API}/agents/disc-p-y/inbox`);

      const idle = await (await fetch(empty.next_check.url)).json();
      assert.deepEqual(idle, { agentId: 'disc-p-y', pending: 0, latestMsgId: null });
      assert.equal(empty.next_check?.script, `http://127.0.0.1:${API}/scripts/wait-inbox.sh`);
      const script = await fetch(empty.next_check.script);
      assert.equal(script.status, 200);
      assert.ok((await script.text()).startsWith('#!/usr/bin/env bash\n'));

      const hello = {
        from_agent_id: 'disc-p-x',
        targets: ['disc-p-y'],
        content: 'hello',
        type: 'notify',
        workspace: 'disc',
      };
      // the connection of y cannot send as x (session identity · src/tools/caller-check.ts refuseOtherAgent)
      assert.equal((await tool('send_message', hello)).error, 'identity_mismatch');
      const sent = await x.tool('send_message', hello);
      const waiting = await (await fetch(empty.next_check.url)).json();
      assert.deepEqual(waiting, { agentId: 'disc-p-y', pending: 1, latestMsgId: sent.msg_id });

      const got = await tool('read_messages', { agent_id: 'disc-p-y' });
      assert.equal(got.count, 1);
      assert.equal('next_check' in got, false);
      const done = await (await fetch(empty.next_check.url)).json();
      assert.deepEqual(done, { agentId: 'disc-p-y', pending: 0, latestMsgId: sent.msg_id });
    } finally {
      await transport.terminateSession().catch(() => {});
      await client.close();
      await x.transport.terminateSession().catch(() => {});
      await x.client.close();
    }
  });
});
