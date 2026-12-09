// search_hub 인자 설명 = 동작(11-16 소유자 리뷰 → 리포트 #2211 묶음 L) — 옛 글("주면 그 안에서만 · 'all'이면 전 워크스페이스")은
// "workspace 를 빼면 넓다"로 읽혔다. 실제(src/search/store.ts searchHub):
//   workspace 없음        = 메시지 0 + 나머지(컨텍스트 · 리포트 · 엔트리) 전 워크스페이스
//   workspace 만          = 그 안 전부(메시지 포함) + 다른 워크스페이스는 적중 수만(other_workspaces · 메시지 빼고)
//   workspace + scope=all = 나머지 전 워크스페이스 + 그 워크스페이스 메시지(가장 넓다)
// 설명 글이 이 셋을 말하는지(tools/list 와 같은 manifest) · 동작이 그대로인지 둘 다 본다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerSetContext } from '../src/tools/set-context';
import { registerSearchHub } from '../src/tools/search-hub';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage, registerSetContext, registerSearchHub]);
const kinds = (r: { hits: { kind: string; workspace: string }[] }) => r.hits.map((h) => `${h.kind}@${h.workspace}`).sort();

before(async () => {
  for (const ws of ['sha', 'shb']) {
    await call('register_agent', { workspace: ws, project: 'p', laptop: 'a' });
    await call('register_agent', { workspace: ws, project: 'p', laptop: 'b' });
    await call('set_context', { workspace: ws, key: 'doc', value: 'zebrafinch notes', from_agent_id: `${ws}-p-a` });
  }
  await call('send_message', { workspace: 'sha', from_agent_id: 'sha-p-a', targets: ['sha-p-b'], content: 'zebrafinch message' });
  await call('send_message', { workspace: 'shb', from_agent_id: 'shb-p-a', targets: ['shb-p-b'], content: 'zebrafinch message' });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('search_hub workspace · scope', () => {
  test('⭐ 설명 글이 동작 셋을 말한다(빼면 메시지 없음 · 둘 다 주면 가장 넓다)', () => {
    const t = TOOL_MANIFEST.find((x) => x.name === 'search_hub')!;
    const p = Object.fromEntries(t.params.map((x) => [x.name, x.description ?? '']));
    assert.match(p.workspace, /없으면 메시지는 찾지 않습니다/);
    assert.match(p.workspace, /메시지\(그곳이 주고받은 DM 포함\)는 이 워크스페이스 것만/);
    assert.match(p.scope, /메시지는 workspace 를 준 그곳 것만/);
    assert.match(p.scope, /둘을 함께 주면 가장 넓다/);
  });

  test('workspace 없음 = 메시지 0 · 컨텍스트는 전 워크스페이스', async () => {
    const r = await call('search_hub', { query: 'zebrafinch' });
    assert.deepEqual(kinds(r), ['context@sha', 'context@shb']);
    assert.ok(!r.searched.includes('messages'));
  });

  test('workspace 만 = 그 안 전부(메시지 포함) + 남은 수', async () => {
    const r = await call('search_hub', { query: 'zebrafinch', workspace: 'sha' });
    assert.deepEqual(kinds(r), ['context@sha', 'message@sha']);
    assert.deepEqual(r.other_workspaces, [{ workspace: 'shb', hits: 1 }], '다른 워크스페이스는 수만 · 메시지는 안 센다');
  });

  test('⭐ workspace + scope="all" = 가장 넓다(나머지 전 워크스페이스 + 그 워크스페이스 메시지 · 남의 메시지는 없음)', async () => {
    const r = await call('search_hub', { query: 'zebrafinch', workspace: 'sha', scope: 'all' });
    assert.deepEqual(kinds(r), ['context@sha', 'context@shb', 'message@sha']);
    const none = await call('search_hub', { query: 'zebrafinch' });
    const only = await call('search_hub', { query: 'zebrafinch', workspace: 'sha' });
    for (const k of [...kinds(none), ...kinds(only)]) assert.ok(kinds(r).includes(k), `${k} 는 가장 넓은 쪽에도 있다`);
  });
});
