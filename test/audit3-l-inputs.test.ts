// SQLite 원문 오류가 입력으로 새지 않는다(리포트 #2211 메시지-9 · 묶음 L · 11-16) — 진짜 MCP 길(registerAllTools · SDK 의 인자 검사).
//   ① read_messages last_n = 0 이상 정수(옛 z.number() — 2.5 가 SQLite LIMIT 까지 가 원문 오류 · 음수는 조용히 "전체")
//   ② register_project 없는 워크스페이스 = workspace_not_found(옛 판 — FK 원문 예외) · 쓰기 0 · 있는 워크스페이스는 그대로
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { sqlite } from '../src/db';
import { registerAllTools } from '../src/tools/registry';

const server = new McpServer({ name: 'l-inputs', version: '1' });
registerAllTools(server);
const client = new Client({ name: 'c', version: '1' });
type R = { isError?: boolean; content: { text: string }[] };
const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as R;
const json = (r: R) => {
  try {
    return JSON.parse(r.content[0].text);
  } catch {
    return null;
  }
};

before(async () => {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  await call('register_agent', { workspace: 'li', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'li', project: 'p', laptop: 'b' });
  await call('send_message', { workspace: 'li', from_agent_id: 'li-p-a', targets: ['li-p-b'], content: 'one' });
  await call('send_message', { workspace: 'li', from_agent_id: 'li-p-a', targets: ['li-p-b'], content: 'two' });
});
after(async () => {
  try {
    await client.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① read_messages last_n 정수 검사', () => {
  test('⭐ 2.5 · -1 은 거절 — SQLite 원문(datatype mismatch) · 조용한 "전체"가 아니다', async () => {
    for (const last_n of [2.5, -1]) {
      const r = await call('read_messages', { agent_id: 'li-p-b', last_n });
      assert.equal(r.isError, true, `last_n=${last_n}`);
      assert.doesNotMatch(r.content[0].text, /datatype mismatch|SQLITE/i, '원문 오류가 새지 않는다');
    }
  });

  test('0 · 정수는 그대로(0 = 전체 · 1 = 최근 1건)', async () => {
    const all = json(await call('read_messages', { agent_id: 'li-p-b', last_n: 0 }));
    assert.equal(all.messages.length, 2);
    const one = json(await call('read_messages', { agent_id: 'li-p-b', last_n: 1 }));
    assert.equal(one.messages.length, 1);
  });

  test('tools/list 의 last_n = integer · minimum 0', async () => {
    const t = (await client.listTools()).tools.find((x) => x.name === 'read_messages')!;
    const p = (t.inputSchema as { properties: Record<string, { type?: string; minimum?: number }> }).properties.last_n;
    assert.equal(p.type, 'integer');
    assert.equal(p.minimum, 0);
  });
});

describe('② register_project 없는 워크스페이스', () => {
  const projects = () => (sqlite.prepare('SELECT COUNT(*) AS n FROM hub_projects').get() as { n: number }).n;

  test('⭐ workspace_not_found · 쓰기 0 · FK 원문이 아니다', async () => {
    const before = projects();
    const r = await call('register_project', { workspace: 'no-such-ws', project_key: 'k1', title: 'T', from_agent_id: 'li-p-a' });
    assert.equal(r.isError, true);
    assert.equal(json(r)?.error, 'workspace_not_found', r.content[0].text);
    assert.doesNotMatch(r.content[0].text, /FOREIGN KEY/);
    assert.equal(projects(), before);
  });

  test('있는 워크스페이스 = 예전 그대로(created → updated) · 발신자 없음 = agent_not_found 가 먼저', async () => {
    const a = json(await call('register_project', { workspace: 'li', project_key: 'k1', title: 'T', from_agent_id: 'li-p-a' }));
    assert.equal(a.action, 'created');
    const b = json(await call('register_project', { workspace: 'li', project_key: 'k1', title: 'T2', from_agent_id: 'li-p-a' }));
    assert.equal(b.action, 'updated');
    const c = json(await call('register_project', { workspace: 'no-such-ws', project_key: 'k1', title: 'T', from_agent_id: 'nobody' }));
    assert.equal(c.error, 'agent_not_found');
  });
});
