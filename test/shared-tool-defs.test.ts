// 툴 정의를 세션끼리 나눈다(registerAllTools · 2026-10-26 메모리 감축 · docs/PREVIEW-memory-reduction.md).
//   ① 두 세션(McpServer)이 같은 설정 · 스키마 · 핸들러 객체를 쓴다 — 세션마다 zod 스키마를 새로 만들지 않는다(세션당 heap 약 10MB → 0.1MB)
//   ② 알리는 목록(tools/list)은 세션마다 바이트까지 같고, 나누기 전 길(세션마다 TOOL_REGISTRARS)과도 같다
//   ③ 나눠도 되는 조건 — 툴 등록 함수는 server 를 registerTool 말고는 쓰지 않는다(소스 게이트: 세션마다 다른 것을 쥐면 첫 세션 것으로 굳는다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { TOOL_REGISTRARS, registerAllTools, withToolAnnotations } from '../src/tools/registry';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { withResponseBudget } from '../src/tools/response-budget';
import { withStrictArgs } from '../src/tools/unknown-args';
import { sqlite } from '../src/db';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

type Reg = Record<string, { inputSchema?: unknown; handler: unknown; description?: string }>;
const regOf = (s: McpServer) => (s as unknown as { _registeredTools: Reg })._registeredTools;
const mk = () =>
  new McpServer({ name: 'mcp-agent-hub', version: '1.0.0' }, { capabilities: { logging: {} } });
async function listText(s: McpServer): Promise<string> {
  const c = new Client({ name: 'c', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await s.connect(st);
  await c.connect(ct);
  const text = JSON.stringify(await c.listTools());
  await c.close();
  return text;
}

test('① 두 세션이 같은 스키마 · 핸들러 객체를 쓴다(세션마다 새로 만들지 않는다)', () => {
  const a = mk();
  const b = mk();
  registerAllTools(a);
  registerAllTools(b);
  const ra = regOf(a);
  const rb = regOf(b);
  assert.deepEqual(Object.keys(ra), Object.keys(rb));
  assert.equal(Object.keys(ra).length, TOOL_MANIFEST.length);
  for (const name of Object.keys(ra)) {
    assert.equal(ra[name].handler, rb[name].handler, `${name} 핸들러`);
    assert.equal(ra[name].description, rb[name].description, `${name} 설명`);
    if (ra[name].inputSchema !== undefined)
      assert.equal(ra[name].inputSchema, rb[name].inputSchema, `${name} 스키마`);
  }
});

test('② tools/list — 세션마다 바이트까지 같고 나누기 전 길(세션마다 등록 함수)과도 같다', async () => {
  const first = mk();
  registerAllTools(first);
  const second = mk();
  registerAllTools(second);
  const old = mk();
  // 설정을 바꾸는 겹(어노테이션 · 모르는 인자의 느슨한 파싱)은 옛 길에도 같다 — 알림 층은 tools/list 를 바꾸지 않는다
  const guarded = withToolAnnotations(withResponseBudget(withStrictArgs(old)));
  for (const register of TOOL_REGISTRARS) register(guarded);
  const [t1, t2, t0] = [await listText(first), await listText(second), await listText(old)];
  assert.equal(t1, t2);
  assert.equal(t1, t0);
});

test('③ 툴 등록 함수는 server 를 registerTool 말고는 쓰지 않는다(나눠도 되는 조건 · 소스 게이트)', () => {
  const dir = join(__dirname, '..', 'src', 'tools');
  // 등록 길 자체(감싸개 · 목록 · manifest)는 server 를 다룬다 — 그 밖의 툴 파일만 본다
  const skip = new Set(['registry.ts', 'manifest.ts', 'unknown-args.ts', 'response-budget.ts', 'notice-layer.ts', 'read-log-layer.ts']);
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.ts') && !skip.has(f)) files.push(p);
    }
  };
  walk(dir);
  assert.ok(files.length > 20, `툴 파일을 찾았다(${files.length})`);
  const bad: string[] = [];
  for (const f of files) {
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        const uses =
          /\bserver\s*[.[]/.test(code.replace(/\bserver\.registerTool\(/g, '')) ||
          /[(,]\s*server\s*[,)]/.test(code);
        if (uses) bad.push(`${f}:${i + 1}: ${line.trim()}`);
      });
  }
  assert.deepEqual(
    bad,
    [],
    '툴 핸들러 · 등록 함수가 server 를 쥐면 세션끼리 나눌 수 없다 — 세션별 상태는 핸들러의 extra 로',
  );
});
