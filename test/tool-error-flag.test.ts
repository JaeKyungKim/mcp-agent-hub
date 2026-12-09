// 툴 오류 = isError(2026-11-07 · 소유자 "어노테이션 · isError 묶음부터" · 리포트 hub-directory-readiness 04 절 "에러" 줄 · src/tools/_response.ts err()).
//   ① err() = isError: true + 본문(첫 글 덩어리)은 예전(ok 로 감싸던 때)과 바이트까지 같다 · ok() 엔 isError 칸이 없다 · extra 는 본문 안의 칸일 뿐
//   ② 라이브 길(registerAllTools · 진짜 MCP 클라이언트) — 툴 오류 · 모르는 인자 거절이 isError · 성공은 칸 없음
//   ③ 가드 · 기록 — response_too_large(읽기 · 쓰기 툴) 가 isError · 툴 오류 로그는 예전처럼 한 줄(본문 머리로 판정)
//   (알림 층이 실패에 안 붙는 것 = test/auth-notices.test.ts — isError 없는 옛 꼴 봉투도 본다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { registerAllTools } from '../src/tools/registry';
import { ok, err } from '../src/tools/_response';
import { guardHandler, oversizeError, toolErrorCode } from '../src/tools/response-budget';
import { setLogSinksForTest } from '../src/util/log';
import { sqlite } from '../src/db';

type R = { content: { type: string; text: string }[]; isError?: boolean };

const server = new McpServer({ name: 'tool-error-flag-test', version: '1' });
registerAllTools(server);
const client = new Client({ name: 'c', version: '1' });
const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as R;

before(async () => {
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  await call('register_agent', { workspace: 'tef', project: 'p', laptop: 'a' });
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

describe('① err() · ok() 봉투', () => {
  test('err() = isError true + 본문은 예전(ok 로 감싸던 때)과 바이트까지 같다', () => {
    const extra = { status: 404, ids: [1, 2], nested: { a: '한글 · 이모지 😀', q: '"따옴표"\n줄바꿈' } };
    const e = err('thing_not_found', '없습니다 — "따옴표"\n줄바꿈', extra);
    assert.deepEqual(Object.keys(e), ['content', 'isError']);
    assert.equal(e.isError, true);
    const legacy = ok({ error: 'thing_not_found', message: '없습니다 — "따옴표"\n줄바꿈', ...extra });
    assert.deepEqual(e.content, legacy.content);
    assert.equal(e.content[0].text, JSON.stringify({ error: 'thing_not_found', message: '없습니다 — "따옴표"\n줄바꿈', ...extra }, null, 2));
    assert.equal(e.content.length, 1);
  });

  test('ok() 엔 isError 칸이 없다 — 머리가 error 여도 ok 는 성공(판정은 err() 만)', () => {
    assert.deepEqual(Object.keys(ok({ fine: 1 })), ['content']);
    assert.deepEqual(Object.keys(ok({ error: 'x' })), ['content']);
  });

  test('extra 는 본문 안의 칸일 뿐 — 봉투의 isError · content 를 덮지 못한다', () => {
    const e = err('c', 'm', { isError: false, content: 'x' });
    assert.equal(e.isError, true);
    assert.equal(e.content[0].type, 'text');
    const body = JSON.parse(e.content[0].text);
    assert.equal(body.isError, false);
    assert.equal(body.content, 'x');
  });
});

describe('② 라이브 길 — registerAllTools · 진짜 MCP 클라이언트', () => {
  test('툴 오류(err) → isError true · 본문 JSON 그대로(맨 앞 error 코드)', async () => {
    const r = await call('get_message', { msg_id: 987654, workspace: 'tef' });
    assert.equal(r.isError, true, JSON.stringify(r));
    const body = JSON.parse(r.content[0].text);
    assert.equal(body.error, 'message_not_found');
    assert.equal(toolErrorCode(r), 'message_not_found');
  });

  test('모르는 인자 거절 → isError true(unknown_arguments)', async () => {
    const r = await call('list_agents', { workspace: 'tef', limit_rows: 5 });
    assert.equal(r.isError, true, JSON.stringify(r));
    assert.equal(JSON.parse(r.content[0].text).error, 'unknown_arguments');
  });

  test('성공 → isError 칸 없음(예전 바이트 그대로)', async () => {
    const r = await call('list_agents', { workspace: 'tef' });
    assert.equal('isError' in r, false, JSON.stringify(r).slice(0, 200));
    assert.ok(Array.isArray(JSON.parse(r.content[0].text).agents));
  });
});

describe('③ 가드 · 기록 · 알림', () => {
  test('가드의 response_too_large → isError(읽기 · 쓰기 툴 둘 다 · 본문 칸은 예전 그대로)', async () => {
    for (const tool of ['list_agents', 'create_entry']) {
      const e = oversizeError(tool, 5000, 1000);
      assert.equal(e.isError, true, tool);
      const body = JSON.parse(e.content[0].text);
      assert.equal(body.error, 'response_too_large', tool);
      assert.equal(body.tool, tool);
    }
    const h = guardHandler('list_agents', async () => ok({ pad: 'x'.repeat(2000) }), true, 1000);
    const restore = setLogSinksForTest({ out: () => {}, err: () => {} });
    try {
      const r = (await h({}, {})) as R;
      assert.equal(r.isError, true, '가드가 바꾼 큰 응답도 실패로 나간다');
    } finally {
      restore();
    }
  });

  test('툴 오류 로그 = 예전처럼 한 줄(본문 머리로 판정) · 성공엔 없음', async () => {
    const out: string[] = [];
    const restore = setLogSinksForTest({ out: (l) => void out.push(l), err: (l) => void out.push(l) });
    try {
      await guardHandler('get_entry', async () => err('entry_not_found', '없다'), true)({ entry_id: 1 }, {});
      await guardHandler('get_entry', async () => ok({ found: true }), true)({ entry_id: 1 }, {});
    } finally {
      restore();
    }
    assert.deepEqual(out, ['[MCP] Tool error: tool=get_entry, error=entry_not_found · code=mcp.tool_error']);
  });
});
