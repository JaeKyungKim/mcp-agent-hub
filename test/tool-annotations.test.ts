// MCP 툴 어노테이션(2026-11-07 · 소유자 "어노테이션 · isError 묶음부터" · 리포트 hub-directory-readiness 04 · 06 절).
//   ① tools/list(진짜 MCP 클라이언트 · registerAllTools = 라이브와 같은 길)의 모든 툴에 어노테이션이 있고 표(tool-effects.ts)와 같다 —
//      기대값은 이 시험이 **따로** 만든다(read → readOnlyHint · append → destructiveHint false · change → true · 두 표 → 나머지 힌트)
//   ② 정한 것 고정 — read_messages = 바꾸기(#2197 06 절) · 덧붙이기 · 바꾸기 예(소유자 지시의 예) · 바깥과 닿는 것 = git clone · fetch 다섯
//   ③ 표의 위생 — 두 표의 이름은 등록된 툴 · 멱등은 쓰기에만 · 근거가 비지 않는다 · 이름이 말하는 갈래와 어긋나지 않는다
//   ④ 한 곳에서만 — 툴 파일은 annotations 를 쓰지 않는다 · 붙이는 겹은 설정 객체를 고치지 않는다 · 표에 없는 툴엔 힌트를 지어내지 않는다
// 분류 없는 새 툴은 ① 이 빨개진다(tools/list 에 어노테이션 없음) — 표에 한 줄을 넣는다(response-budget ⑤ 도 같이 본다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { TOOL_REGISTRARS, registerAllTools, withToolAnnotations } from '../src/tools/registry';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { IDEMPOTENT_TOOLS, OPEN_WORLD_TOOLS, TOOL_EFFECTS, toolAnnotations } from '../src/tools/tool-effects';
import { sqlite } from '../src/db';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

type Listed = { name: string; title?: string; annotations?: Record<string, unknown> };

async function listTools(): Promise<Listed[]> {
  const server = new McpServer({ name: 'mcp-agent-hub', version: '1.0.0' }, { capabilities: { logging: {} } });
  registerAllTools(server);
  const c = new Client({ name: 'annotations-test', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await c.connect(ct);
  const { tools } = await c.listTools();
  await c.close();
  return tools as Listed[];
}

/** 이 시험이 따로 만든 기대값 — 표의 갈래 → 힌트(구현의 toolAnnotations 를 부르지 않는다) */
function expected(name: string, title: string | undefined): Record<string, unknown> {
  const effect = TOOL_EFFECTS[name];
  const openWorldHint = Object.keys(OPEN_WORLD_TOOLS).includes(name);
  if (effect === 'read') return { title, readOnlyHint: true, openWorldHint };
  const out: Record<string, unknown> = { title, readOnlyHint: false, destructiveHint: effect === 'change' };
  if (Object.keys(IDEMPOTENT_TOOLS).includes(name)) out.idempotentHint = true;
  out.openWorldHint = openWorldHint;
  return out;
}

test('① tools/list — 모든 툴에 어노테이션 · 표와 같다(제목 = 툴 제목 그대로)', async () => {
  const tools = await listTools();
  assert.equal(tools.length, TOOL_MANIFEST.length, '등록된 툴을 다 받았다');
  assert.ok(tools.length > 50, `툴 ${tools.length}개 — 빈손으로 읽지 않았다`);
  const missing = tools.filter((t) => !t.annotations).map((t) => t.name);
  assert.deepEqual(missing, [], `어노테이션이 없는 툴(표 tool-effects.ts 에 한 줄을 넣을 것): ${missing.join(' · ')}`);
  for (const t of tools) {
    assert.ok(t.title, `${t.name}: 제목이 있다`);
    assert.deepEqual(t.annotations, expected(t.name, t.title), t.name);
  }
});

test('② 정한 것 — read_messages = 바꾸기 · 덧붙이기 / 바꾸기 예 · 바깥과 닿는 것', async () => {
  const by = new Map((await listTools()).map((t) => [t.name, t.annotations ?? {}]));
  const hint = (name: string) => {
    const a = by.get(name);
    assert.ok(a, `${name} 이 목록에 있다`);
    return a;
  };
  // #2197 06 절 "읽음 처리 툴의 힌트" — 읽음 처리는 바꾸는 쪽 · 확인 길(get_message)은 읽기
  assert.equal(hint('read_messages').readOnlyHint, false);
  assert.equal(hint('read_messages').destructiveHint, true);
  assert.equal(hint('get_message').readOnlyHint, true);
  // 덧붙이기만(새 행 · 새 판) → destructiveHint false
  for (const n of ['send_message', 'reply_message', 'send_direct_message', 'create_entry', 'register_report', 'update_report_blocks', 'request_file_upload']) {
    assert.equal(hint(n).readOnlyHint, false, n);
    assert.equal(hint(n).destructiveHint, false, n);
  }
  // 바꾸기 · 지우기 → destructiveHint true
  for (const n of ['delete_agent', 'delete_context', 'delete_project', 'delete_feature_guide', 'delete_tech', 'delete_tech_category', 'patch_context', 'set_context', 'update_agent', 'release_machine']) {
    assert.equal(hint(n).readOnlyHint, false, n);
    assert.equal(hint(n).destructiveHint, true, n);
  }
  // 허브 밖 = 등록된 원격 git 의 clone · fetch 뿐
  const open = [...by].filter(([, a]) => a.openWorldHint === true).map(([n]) => n).sort();
  assert.deepEqual(open, ['register_feature_guide_repo', 'set_feature_guide', 'set_feature_guide_anchor', 'sync_feature_guide_repo', 'verify_feature_guide']);
  for (const [n, a] of by) assert.equal(typeof a.openWorldHint, 'boolean', `${n}: openWorldHint 를 늘 밝힌다`);
  // 되풀이가 막힌 것(코드가 already · noop · 바탕 판 대조) — 매번 새 행을 만드는 툴엔 없다
  assert.equal(hint('ack_entry').idempotentHint, true);
  assert.equal(hint('claim_machine').idempotentHint, true);
  assert.equal(hint('update_report_blocks').idempotentHint, true);
  for (const n of ['send_message', 'create_entry', 'register_report', 'register_agent', 'read_messages', 'request_file_download'])
    assert.equal(hint(n).idempotentHint, undefined, n);
});

test('③ 표의 위생 — 두 표의 이름은 등록된 툴 · 멱등은 쓰기에만 · 근거가 있다 · 이름과 갈래가 어긋나지 않는다', () => {
  const names = new Set(TOOL_MANIFEST.map((t) => t.name));
  for (const [table, rec] of [['IDEMPOTENT_TOOLS', IDEMPOTENT_TOOLS], ['OPEN_WORLD_TOOLS', OPEN_WORLD_TOOLS]] as const) {
    for (const [n, why] of Object.entries(rec)) {
      assert.ok(names.has(n), `${table}.${n} — 등록되지 않은 툴(이름이 바뀌었나)`);
      assert.ok(why.trim().length > 0, `${table}.${n} — 근거가 비었다`);
    }
  }
  for (const n of Object.keys(IDEMPOTENT_TOOLS)) assert.notEqual(TOOL_EFFECTS[n], 'read', `${n}: idempotentHint 는 쓰기 툴에만 뜻이 있다(MCP 규약)`);
  for (const [n, e] of Object.entries(TOOL_EFFECTS)) {
    if (/^(delete|remove|patch|rename|move|leave|release|extend)_/.test(n)) assert.equal(e, 'change', `${n}: 지우거나 바꾸는 이름`);
    if (/^(send|reply)_/.test(n)) assert.equal(e, 'append', `${n}: 보내기는 새 행`);
  }
});

test('④ 한 곳에서만 — 툴 파일은 annotations 를 안 쓴다 · 겹은 설정 객체를 안 고친다 · 표에 없으면 힌트를 지어내지 않는다', () => {
  const configs: Array<[string, Record<string, unknown>]> = [];
  const capture = {
    registerTool: (name: string, config: Record<string, unknown>) => void configs.push([name, config]),
  } as unknown as McpServer;
  for (const register of TOOL_REGISTRARS) register(capture);
  const own = configs.filter(([, c]) => 'annotations' in c).map(([n]) => n);
  assert.deepEqual(own, [], `툴 파일이 annotations 를 직접 썼다 — 표(tool-effects.ts)로 옮길 것: ${own.join(' · ')}`);

  // 붙이는 겹: 새 설정 객체 · 받은 객체는 그대로 · 표에 없는 이름은 그대로 넘긴다
  const seen: Array<[string, Record<string, unknown>]> = [];
  const inner = {
    registerTool: (name: string, config: Record<string, unknown>) => void seen.push([name, config]),
  } as unknown as McpServer;
  const wrapped = withToolAnnotations(inner);
  const given = { title: 'Send Message', description: 'd' };
  const unknownCfg = { title: 'Brand New', description: 'd' };
  (wrapped.registerTool as unknown as (...a: unknown[]) => void)('send_message', given, () => null);
  (wrapped.registerTool as unknown as (...a: unknown[]) => void)('brand_new_tool', unknownCfg, () => null);
  assert.equal('annotations' in given, false, '등록 함수가 준 설정 객체를 고치지 않는다');
  assert.notEqual(seen[0][1], given);
  assert.deepEqual(seen[0][1].annotations, { title: 'Send Message', readOnlyHint: false, destructiveHint: false, openWorldHint: false });
  assert.equal(seen[1][1], unknownCfg, '표에 없는 툴은 설정 그대로(힌트 없음 = 클라이언트의 가장 조심스러운 기본값)');
  assert.equal(toolAnnotations('brand_new_tool', 'x'), undefined);
  assert.equal(toolAnnotations('toString', 'x'), undefined, '객체의 물려받은 이름을 툴로 읽지 않는다');
});
