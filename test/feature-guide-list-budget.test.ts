// list_feature_guides 응답 예산 — 좁히는 힌트(리포트 #2211 리포트-5 · 묶음 K · 2026-11-14 · src/tools/CLAUDE.md "응답 예산").
//   이 툴은 스스로 줄이지 않아 큰 워크스페이스에서 한도를 넘으면 가드가 막는데(11-14 사본: 가장 큰 워크스페이스 노드 35 = 32,245자 · 한도 40,000 의 81%),
//   그때 힌트가 일반 문구("workspace·project·limit 등")였다 — 이 툴엔 limit 이 없다(모르는 인자로 거절된다). → NARROW_HINTS 한 줄.
//   ① 라이브 길(registerAllTools) — 정말 넘는 목록이 response_too_large + 이 툴의 힌트(prefix · project)
//   ② 힌트가 말하는 인자는 이 툴이 받는 것뿐(limit 없음) · NFKC 로 안 바뀌는 글자
//   ③ 힌트대로 prefix 로 좁히면 한도 안에 들어온다(힌트가 실제로 통하는 길)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { sqlite } from '../src/db';
import { TOOL_REGISTRARS, registerAllTools } from '../src/tools/registry';
import { GENERIC_HINT, NARROW_HINTS, RESPONSE_SAFE_CHARS } from '../src/tools/response-budget';

type Handler = (args: Record<string, unknown>, extra?: unknown) => Promise<{ content: { text: string }[] }>;
const WS = 'fgbig';
const TOOL = 'list_feature_guides';

function harness(guarded: boolean) {
  const handlers: Record<string, Handler> = {};
  const configs: Record<string, { inputSchema?: Record<string, unknown> }> = {};
  const server = {
    registerTool: (n: string, c: { inputSchema?: Record<string, unknown> }, h: Handler) => {
      handlers[n] = h;
      configs[n] = c;
    },
  } as unknown as McpServer;
  if (guarded) registerAllTools(server);
  else for (const r of TOOL_REGISTRARS) r(server);
  const text = async (args: Record<string, unknown>) => (await handlers[TOOL](args, {})).content.map((c) => c.text).join('');
  return { handlers, configs, text };
}

before(() => {
  sqlite.prepare("INSERT INTO workspaces (id, name) VALUES (?, ?)").run(WS, WS);
  const ins = sqlite.prepare(
    "INSERT INTO feature_guides (id, workspace_id, parent_id, slug, title, kind, project, summary, key_files, related) VALUES (?, ?, ?, ?, ?, ?, 'p', ?, '[]', '[]')",
  );
  for (const top of ['alpha', 'beta', 'gamma']) {
    ins.run(`fg_${top}`, WS, null, top, null, 'folder', null);
    for (let i = 0; i < 20; i++) ins.run(`fg_${top}_${i}`, WS, `fg_${top}`, `g${i}`, `${top} 가이드 ${i}`, 'guide', `요약 ${'가'.repeat(700)}`);
  }
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('list_feature_guides — 한도를 넘으면 이 툴의 좁히는 힌트', () => {
  test('① 라이브 길 — 넘는 목록은 response_too_large + prefix · project 힌트(일반 문구 아님)', async () => {
    const rawText = await harness(false).text({ workspace: WS });
    assert.ok(rawText.length > RESPONSE_SAFE_CHARS, `시험 전제: 가드 없는 응답이 한도를 넘어야 한다(${rawText.length})`);
    const live = harness(true);
    const out = JSON.parse(await live.text({ workspace: WS }));
    assert.equal(out.error, 'response_too_large');
    assert.equal(out.rendered_size, rawText.length);
    // 힌트 표는 부를 때마다 고르는 글(다국어 2단계 · `() => tr\`…\``) — 부른 값과 견준다
    assert.notEqual(out.hint, GENERIC_HINT(), '일반 문구(limit 등 — 이 툴엔 없는 인자)를 줬다');
    assert.equal(out.hint, NARROW_HINTS[TOOL]?.());
    assert.match(out.hint, /prefix/);
    assert.match(out.hint, /project/);
    assert.match(out.message, /prefix/, '메시지 본문에도 실린다');
  });

  test('② 힌트가 말하는 인자는 이 툴이 받는 것뿐(limit · before_id 없음) · NFKC 로 안 바뀐다', () => {
    const pick = NARROW_HINTS[TOOL];
    assert.ok(pick, `NARROW_HINTS 에 ${TOOL} 가 없다`);
    const hint = pick();
    const accepted = Object.keys(harness(false).configs[TOOL].inputSchema ?? {});
    assert.deepEqual(accepted.sort(), ['prefix', 'project', 'workspace']);
    for (const arg of ['limit', 'before_id', 'since', 'last_n', 'offset']) assert.doesNotMatch(hint, new RegExp(`\\b${arg}\\b`), `이 툴엔 ${arg} 이 없다`);
    assert.equal(hint, hint.normalize('NFKC'), '응답 글도 NFKC 로 안 바뀌는 글자만');
  });

  test('③ 힌트대로 prefix 로 좁히면 한도 안 — 그 서브트리만(경로를 아는 줄) · 목록 모양 그대로', async () => {
    const live = harness(true);
    const r = JSON.parse(await live.text({ workspace: WS, prefix: 'alpha' }));
    assert.equal(r.error, undefined, `좁혀도 넘는다: ${r.error}`);
    assert.equal(r.count, 21, 'alpha 폴더 + 가이드 20');
    assert.ok(r.guides.every((g: { feature_key: string }) => g.feature_key === 'alpha' || g.feature_key.startsWith('alpha/')));
  });
});
