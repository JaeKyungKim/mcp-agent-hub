// list_context 응답 예산 · 좁히기(리포트 #2211 메시지-8 · 묶음 L · 11-16)
//
// ■ 지키는 것
//   ① 인자 없이 부르면 **예전과 바이트까지 같다**(한도 안) — 옛 핸들러(drizzle · 값을 전부 읽어 JS length)를 여기 그대로 두고 대조한다.
//      BMP 밖 글자(이모지) · NULL · 빈 값 · 여러 워크스페이스 · 예전 순서(rowid).
//   ② size 는 SQL 에서 세지만 JS length(UTF-16 단위)와 같다 — SQLite length() 는 코드포인트라 이모지가 든 값이 다르다(그 값만 따로).
//   ③ prefix = 접두 거르기(순서 그대로) · limit · after_key = key 순 · total · next_after_key · 이어 받으면 빠짐 · 겹침 0.
//   ④ 한도를 넘으면 summary 앞 160자 · 그래도 넘으면 key 순 앞부분 + next_after_key — 이어 받기로 전부 모인다 · 늘 한도 안.
//   ⑤ 진짜 MCP 길 — limit 정수 검사(0 · 1.5 · 501 거절) · 새 인자가 tools/list 에 있다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { db, sqlite } from '../src/db';
import { sharedContext } from '../src/db/schema';
import { ok } from '../src/tools/_response';
import { registerListContext } from '../src/tools/list-context';
import { registerAllTools } from '../src/tools/registry';
import { RESPONSE_SAFE_CHARS, ROW_TEXT_HEAD, renderedSize } from '../src/tools/response-budget';
import { makeToolHarness } from './helpers';

const { handlers, call } = makeToolHarness([registerListContext]);
const rawText = async (args: Record<string, unknown>) => (await handlers.list_context(args)).content[0].text as string;

/** 옛 핸들러(묶음 L 전 · d9ca982 ~ db955ea) 그대로 — 바이트 대조의 기준 */
function oldListContext(workspace: string): string {
  const rows = db
    .select({
      key: sharedContext.key,
      summary: sharedContext.summary,
      summaryUpdatedAt: sharedContext.summaryUpdatedAt,
      value: sharedContext.value,
      ownerId: sharedContext.ownerId,
      updatedAt: sharedContext.updatedAt,
    })
    .from(sharedContext)
    .where(eq(sharedContext.workspaceId, workspace))
    .all();
  const items = rows.map((r) => ({
    key: r.key,
    summary: r.summary ?? null,
    summary_updated_at: r.summaryUpdatedAt ?? null,
    owner_id: r.ownerId,
    updated_at: r.updatedAt,
    size: r.value?.length ?? 0,
  }));
  return ok({ workspace, count: items.length, contexts: items }).content[0].text;
}

const WS = 'lcws';
const WS2 = 'lcws2';
const BIG = 'lcbig';
const EMOJI = String.fromCodePoint(0x1f600); // 😀 — BMP 밖(UTF-16 둘)

function put(ws: string, key: string, value: string | null, summary: string | null = null, at = '2026-11-16T00:00:00.000Z') {
  sqlite
    .prepare('INSERT INTO shared_context (key, workspace_id, value, owner_id, updated_at, summary, summary_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(key, ws, value, 'o-' + ws, at, summary, summary ? at : null);
}

before(() => {
  for (const ws of [WS, WS2, BIG]) sqlite.prepare('INSERT OR IGNORE INTO workspaces (id, name) VALUES (?, ?)').run(ws, ws);
  // rowid 순 ≠ key 순이 되게 거꾸로 넣는다
  put(WS, 'zeta', 'plain');
  put(WS, 'alpha/one', `emoji ${EMOJI}${EMOJI} 한글`, '요약 하나');
  put(WS, 'alpha/two', null);
  put(WS, 'beta', '');
  put(WS, '한글/키', '값'.repeat(30), '한글 요약');
  put(WS, 'alpha', EMOJI);
  put(WS, 'alphabet', 'x'.repeat(1234));
  put(WS2, 'alpha/one', 'other workspace');
  // 큰 워크스페이스 — 키 300 · 요약이 길다(응답이 한도의 몇 배)
  for (let i = 299; i >= 0; i--) put(BIG, `k/${String(i).padStart(3, '0')}`, 'v'.repeat(i), 'S'.repeat(400) + i);
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 인자 없이 = 예전과 바이트까지 같다', () => {
  test('⭐ 여러 워크스페이스 · 이모지 · NULL · 빈 값 · 순서(rowid) — 옛 핸들러 글과 같다', async () => {
    for (const ws of [WS, WS2, 'nope-ws']) assert.equal(await rawText({ workspace: ws }), oldListContext(ws), ws);
    const keys = (await call('list_context', { workspace: WS })).contexts.map((c: { key: string }) => c.key);
    assert.deepEqual(keys, ['zeta', 'alpha/one', 'alpha/two', 'beta', '한글/키', 'alpha', 'alphabet'], '예전 순서 = 넣은 순서(rowid)');
  });
});

describe('② size = JS length(UTF-16) — SQL 에서 세도', () => {
  test('⭐ 이모지가 든 값은 코드포인트 수가 아니라 UTF-16 수', async () => {
    const by = Object.fromEntries((await call('list_context', { workspace: WS })).contexts.map((c: { key: string; size: number }) => [c.key, c.size]));
    assert.equal(by['alpha/one'], `emoji ${EMOJI}${EMOJI} 한글`.length);
    assert.equal(by['alpha'], 2, '이모지 하나 = 2');
    assert.equal(by['alpha/two'], 0, 'NULL = 0');
    assert.equal(by['beta'], 0, '빈 값 = 0');
    assert.equal(by['alphabet'], 1234);
    const sqlLen = (sqlite.prepare("SELECT length(value) AS n FROM shared_context WHERE workspace_id = ? AND key = 'alpha'").get(WS) as { n: number }).n;
    assert.equal(sqlLen, 1, 'SQLite length() 는 다르다(이 시험이 그 차이를 지킨다)');
  });
});

describe('③ prefix · limit · after_key', () => {
  test('prefix = 접두 거르기 · 순서 그대로(rowid) · 다른 워크스페이스는 안 섞인다 · total · next_after_key=null', async () => {
    const r = await call('list_context', { workspace: WS, prefix: 'alpha' });
    assert.equal(r.prefix, 'alpha');
    assert.deepEqual(r.contexts.map((c: { key: string }) => c.key), ['alpha/one', 'alpha/two', 'alpha', 'alphabet']);
    assert.equal(r.count, 4);
    assert.equal(r.total, 4);
    assert.equal(r.next_after_key, null);
    assert.deepEqual((await call('list_context', { workspace: WS, prefix: '한글/' })).contexts.map((c: { key: string }) => c.key), ['한글/키']);
    assert.equal((await call('list_context', { workspace: WS, prefix: 'none/' })).count, 0);
    assert.equal((await call('list_context', { workspace: WS, prefix: '' })).count, 7, '빈 접두 = 전부');
  });

  test('⭐ limit · after_key = key 순 · 이어 받으면 빠짐 · 겹침 0 · total 은 커서와 무관', async () => {
    const seen: string[] = [];
    let after: string | null | undefined;
    for (let i = 0; i < 10; i++) {
      const r = await call('list_context', { workspace: WS, limit: 3, ...(after ? { after_key: after } : {}) });
      assert.equal(r.total, 7);
      assert.ok(r.count <= 3);
      seen.push(...r.contexts.map((c: { key: string }) => c.key));
      after = r.next_after_key;
      if (after === null) break;
      assert.equal(after, r.contexts[r.contexts.length - 1].key);
    }
    const all = (sqlite.prepare('SELECT key FROM shared_context WHERE workspace_id = ? ORDER BY key').all(WS) as { key: string }[]).map((x) => x.key);
    assert.deepEqual(seen, all, 'key 순(SQLite 바이트 순) 그대로 한 번씩');
  });

  test('prefix + limit + after_key 같이', async () => {
    const a = await call('list_context', { workspace: WS, prefix: 'alpha', limit: 2 });
    assert.deepEqual(a.contexts.map((c: { key: string }) => c.key), ['alpha', 'alpha/one']);
    assert.equal(a.next_after_key, 'alpha/one');
    const b = await call('list_context', { workspace: WS, prefix: 'alpha', limit: 2, after_key: a.next_after_key });
    assert.deepEqual(b.contexts.map((c: { key: string }) => c.key), ['alpha/two', 'alphabet']);
    assert.equal(b.next_after_key, null);
    assert.equal(b.total, 4);
  });
});

describe('④ 한도를 넘으면', () => {
  test('⭐ 인자 없이 — summary 앞부분 · key 순 앞부분 + next_after_key · 늘 한도 안 · 이어 받기로 전부', async () => {
    const full = oldListContext(BIG);
    assert.ok(full.length > RESPONSE_SAFE_CHARS * 2, `시험 자료가 한도를 넘어야 한다(${full.length})`);
    const text = await rawText({ workspace: BIG });
    assert.ok(text.length <= RESPONSE_SAFE_CHARS, `줄인 응답도 한도 안(${text.length})`);
    const r = JSON.parse(text);
    assert.equal(r.mode, 'rows');
    assert.equal(r.too_large, true);
    assert.equal(r.rendered_size, full.length);
    assert.equal(r.truncated, true);
    assert.equal(r.total, 300);
    assert.ok(r.count >= 1 && r.count < 300);
    for (const c of r.contexts) assert.ok([...c.summary].length <= ROW_TEXT_HEAD + 1, 'summary 앞 160자(+…)');
    assert.equal(r.contexts[0].key, 'k/000', 'key 순 앞부분');
    assert.match(r.note, /after_key=/);
    const seen = r.contexts.map((c: { key: string }) => c.key);
    let after = r.next_after_key;
    for (let i = 0; after && i < 100; i++) {
      const t = await rawText({ workspace: BIG, limit: r.count, after_key: after });
      assert.ok(t.length <= RESPONSE_SAFE_CHARS);
      const p = JSON.parse(t);
      seen.push(...p.contexts.map((c: { key: string }) => c.key));
      after = p.next_after_key;
    }
    assert.equal(seen.length, 300);
    assert.equal(new Set(seen).size, 300, '겹침 없음');
  });

  test('limit 과 함께 — 요약만 줄여도 들어가면 그 쪽 줄은 다 싣는다 · limit 너머가 있으면 truncated · next_after_key · 한도 안이면 줄이지 않는다', async () => {
    const r = await call('list_context', { workspace: BIG, limit: 100 });
    assert.ok(renderedSize(r) <= RESPONSE_SAFE_CHARS);
    assert.equal(r.too_large, true);
    assert.equal(r.count, 100);
    assert.equal(r.truncated, true, 'limit 너머가 있으니 잘린 것');
    assert.equal(r.next_after_key, 'k/099');
    const small = await call('list_context', { workspace: BIG, prefix: 'k/29' });
    assert.equal(small.too_large, undefined, '한도 안이면 줄이지 않는다');
    assert.equal(small.count, 10);
  });
});

describe('⑤ 진짜 MCP 길(registerAllTools)', () => {
  const server = new McpServer({ name: 'lc', version: '1' });
  registerAllTools(server);
  const client = new Client({ name: 'c', version: '1' });
  before(async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    await client.connect(ct);
  });
  after(async () => {
    await client.close();
  });

  test('⭐ limit 은 1 ~ 500 정수 — 0 · 1.5 · 501 · 음수는 거절(SQLite 까지 안 간다)', async () => {
    for (const limit of [0, 1.5, 501, -1]) {
      const r = (await client.callTool({ name: 'list_context', arguments: { workspace: WS, limit } })) as { isError?: boolean };
      assert.equal(r.isError, true, `limit=${limit}`);
    }
    const okR = (await client.callTool({ name: 'list_context', arguments: { workspace: WS, limit: 500 } })) as { isError?: boolean; content: { text: string }[] };
    assert.notEqual(okR.isError, true);
    assert.equal(JSON.parse(okR.content[0].text).count, 7);
  });

  test('tools/list 에 새 인자 셋 · limit 은 integer', async () => {
    const t = (await client.listTools()).tools.find((x) => x.name === 'list_context')!;
    const props = (t.inputSchema as { properties: Record<string, { type?: string; minimum?: number; maximum?: number }> }).properties;
    assert.deepEqual(Object.keys(props).sort(), ['after_key', 'limit', 'prefix', 'workspace']);
    assert.equal(props.limit.type, 'integer');
    assert.equal(props.limit.minimum, 1);
    assert.equal(props.limit.maximum, 500);
  });
});
