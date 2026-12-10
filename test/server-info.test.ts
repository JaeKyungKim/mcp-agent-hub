import './setup-testdb';
// The version MCP clients see in initialize (serverInfo) is package.json's, the same as /health — the hub used to send a
// hard-coded '1.0.0' there while package.json moved on. Every McpServer under src/ takes SERVER_INFO.
// Mutation bundle = test/mutations/server-info.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SERVER_INFO } from '../src/util/build-info';

const ROOT = join(__dirname, '..');

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

test('MCP serverInfo 의 판 = package.json 의 판 · src 의 McpServer 는 모두 SERVER_INFO 로 만든다', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  assert.equal(SERVER_INFO.version, pkg.version);
  assert.equal(SERVER_INFO.name, 'mcp-agent-hub');
  const made: string[] = [];
  const literal: string[] = [];
  for (const f of tsFiles(join(ROOT, 'src'))) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/new McpServer\(\s*([^,)]+)/g)) {
      made.push(relative(ROOT, f));
      if (m[1].trim() !== 'SERVER_INFO') literal.push(`${relative(ROOT, f)}: ${m[1].trim().slice(0, 60)}`);
    }
  }
  assert.ok(made.length >= 2, `McpServer 를 만드는 곳 ${made.length} — 탐색기 고장?`);
  assert.deepEqual(literal, [], 'SERVER_INFO 말고 다른 값으로 만든 McpServer');
});
