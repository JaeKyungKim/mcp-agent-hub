// 모르는 인자 거절(src/tools/unknown-args.ts · anchor #7610 ①) — 라이브와 같은 길(registerAllTools)을 진짜 MCP 클라이언트로 부른다:
//   ① 모르는 칸 = unknown_arguments(이름 · 받는 칸 · 아는 실수면 힌트) · 핸들러를 부르지 않는다(아무것도 쓰지 않는다)
//   ② 아는 칸만이면 예전 그대로 · 필수 칸 · 형 검사는 SDK 그대로
//   ③ 알리는 스키마(tools/list)는 거절 층 없이 등록한 것과 같다(additionalProperties: {} 만 붙는다 — 뜻은 같다: 지금도 여분 허용)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { TOOL_REGISTRARS, registerAllTools } from '../src/tools/registry';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { rejectUnknownArgs } from '../src/tools/unknown-args';
import { sqlite } from '../src/db';
import { setLogSinksForTest } from '../src/util/log';

const server = new McpServer({ name: 'unknown-args-test', version: '1' });
registerAllTools(server);
const client = new Client({ name: 'c', version: '1' });
/** 본문이 JSON 이면 읽는다 — err() 봉투는 isError 여도 JSON(11-07) · SDK 검증 오류는 평문이라 null */
const asJson = (t: string) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { raw: r, json: asJson(r.content[0].text) };
};
const messages = () => (sqlite.prepare('SELECT COUNT(*) AS c FROM messages').get() as { c: number }).c;

before(async () => {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  await call('register_agent', { workspace: 'ua', project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: 'ua', project: 'p', laptop: 'b' });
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

describe('모르는 인자 거절 — registerAllTools 길', () => {
  test('① send_message 에 ref_msg_id → unknown_arguments + reply_message 힌트 · 메시지를 쓰지 않는다', async () => {
    const before = messages();
    const r = await call('send_message', { workspace: 'ua', from_agent_id: 'ua-p-a', targets: ['ua-p-b'], content: '답장인 줄', ref_msg_id: 1 });
    assert.equal(r.json.error, 'unknown_arguments', JSON.stringify(r.json));
    assert.equal(r.raw.isError, true, '거절은 툴 실패로 나간다(err() · 11-07)');
    assert.deepEqual(r.json.unknown, ['ref_msg_id']);
    assert.ok(r.json.accepted.includes('content') && r.json.accepted.includes('targets'));
    assert.match(r.json.hint, /reply_message/);
    assert.match(r.json.message, /ref_msg_id/);
    assert.equal(messages(), before, '거절은 아무것도 쓰지 않는다');
  });

  test('① get_report 에 report_id → id 칸 힌트(10-19 라이브 실제 실수)', async () => {
    const r = await call('get_report', { report_id: 1 });
    assert.equal(r.json.error, 'unknown_arguments', JSON.stringify(r.json));
    assert.deepEqual(r.json.unknown, ['report_id']);
    assert.match(r.json.hint, /get_report\(id=/);
  });

  test('① list_reports 에 옛 이름 include_closed → include_hidden 힌트(12-18 스키마에서 뺌)', async () => {
    const r = await call('list_reports', { workspace: 'ua', include_closed: true });
    assert.equal(r.json.error, 'unknown_arguments', JSON.stringify(r.json));
    assert.deepEqual(r.json.unknown, ['include_closed']);
    assert.match(r.json.hint, /include_hidden/);
    assert.ok(r.json.accepted.includes('include_hidden'));
  });

  test('① 힌트가 없는 칸 · 여러 칸 — 이름을 모두 · hint 칸 없음', async () => {
    const r = await call('list_agents', { workspace: 'ua', limit_rows: 5, verbose: true });
    assert.equal(r.json.error, 'unknown_arguments');
    assert.deepEqual(r.json.unknown.sort(), ['limit_rows', 'verbose']);
    assert.equal('hint' in r.json, false);
  });

  test('② 아는 칸만이면 예전 그대로 · 필수 칸이 빠지면 SDK 검증 오류 그대로', async () => {
    const before = messages();
    const ok = await call('send_message', { workspace: 'ua', from_agent_id: 'ua-p-a', targets: ['ua-p-b'], content: '보통 메시지' });
    assert.ok(ok.json.msg_id, JSON.stringify(ok.json));
    assert.equal(messages(), before + 1);
    const missing = await call('send_message', { workspace: 'ua', from_agent_id: 'ua-p-a', targets: ['ua-p-b'] });
    assert.equal(missing.raw.isError, true);
    assert.match(missing.raw.content[0].text, /Input validation error/);
  });

  test('③ 알리는 스키마는 거절 층 없이 등록한 것과 같다(additionalProperties: {} 만 붙는다 · 모든 툴)', async () => {
    // 예전 길 — TOOL_REGISTRARS 를 그대로(raw shape 를 SDK 가 읽는다)
    const plain = new McpServer({ name: 'plain', version: '1' });
    for (const register of TOOL_REGISTRARS) register(plain);
    const c2 = new Client({ name: 'c2', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await plain.connect(b);
    await c2.connect(a);
    const before = new Map((await c2.listTools()).tools.map((t) => [t.name, t.inputSchema as Record<string, unknown>]));
    await c2.close();
    const { tools } = await client.listTools();
    assert.equal(tools.length, TOOL_MANIFEST.length);
    for (const t of tools) {
      const { additionalProperties, ...now } = t.inputSchema as Record<string, unknown>;
      assert.deepEqual(additionalProperties, {}, t.name);
      assert.deepEqual(now, before.get(t.name), t.name);
    }
  });
});

test('rejectUnknownArgs — 모르는 칸이면 핸들러를 부르지 않는다 · 인자 없는 호출은 그대로', async () => {
  let called = 0;
  const h = rejectUnknownArgs('t', ['a'], async () => { called++; return 'ok'; });
  const res = (await h({ a: 1, b: 2 }, {})) as { content: { text: string }[] };
  assert.equal(JSON.parse(res.content[0].text).error, 'unknown_arguments');
  assert.equal(called, 0);
  assert.equal(await h({ a: 1 }, {}), 'ok');
  assert.equal(await h(undefined, {}), 'ok');
  assert.equal(called, 2);
});

test('⭐ 모르는 칸이 아주 많거나 이름이 아주 길어도 거절 응답 · 로그 줄이 작다 — 앞 20개 + 개수(리포트 #2211 뼈대-4)', async () => {
  // 고치기 전: 키 3,000 → 응답 156,992자(클라이언트 문턱 5만 자를 넘어 파일로) · 로그 한 줄 64,967자
  const many: Record<string, unknown> = { workspace: 'ua' };
  for (let i = 0; i < 3000; i++) many[`junk_key_${i}`] = i;
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  let r: Awaited<ReturnType<typeof call>>;
  try {
    r = await call('list_agents', many);
  } finally {
    restore();
  }
  assert.equal(r.json.error, 'unknown_arguments');
  assert.equal(r.json.unknown.length, 20, '앞 20개만');
  assert.deepEqual(r.json.unknown.slice(0, 2), ['junk_key_0', 'junk_key_1'], '보낸 순서대로');
  assert.equal(r.json.unknown_count, 3000, '전체 수는 따로');
  assert.match(r.json.message, /외 2980개/);
  assert.ok(r.raw.content[0].text.length < 5_000, `응답 ${r.raw.content[0].text.length}자`);
  const line = lines.find((l) => l.includes('Unknown args: tool=list_agents'));
  assert.ok(line, lines.join('\n'));
  assert.ok(line!.length < 1_000, `로그 줄 ${line!.length}자`);
  assert.match(line!, /\(\+2980\)/, '나머지 수를 적는다');

  const long = await call('list_agents', { workspace: 'ua', ['x'.repeat(10_000)]: 1 });
  assert.equal(long.json.error, 'unknown_arguments');
  assert.ok(long.json.unknown[0].length <= 103, `이름 ${long.json.unknown[0].length}자`);
  assert.equal(long.json.unknown_count, 1);
  assert.ok(long.raw.content[0].text.length < 2_000);
});
