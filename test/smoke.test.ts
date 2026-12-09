// Backend smoke tests — exercise the real MCP tool handlers against an in-memory
// (temp-file) schema built from the actual drizzle migrations.
//
// `./setup-testdb` MUST be the first import: it binds the db singleton to a
// throwaway DB before `../src/db` is loaded transitively by the tool modules.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

// Capture tool handlers with a duck-typed fake server (see test/helpers.ts).
const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage, registerReadMessages]);

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort temp cleanup
  }
});

describe('hub backend smoke (real handlers + migrated temp DB)', () => {
  test('register_agent auto-creates hierarchy and returns ids', async () => {
    const a = await call('register_agent', { workspace: 'iso', project: 'p', laptop: 'a' });
    assert.equal(a.agent_id, 'iso-p-a');
    assert.equal(a.workspace, 'iso');
    assert.match(a.session_id, /^[0-9a-f-]{36}$/);
  });

  test('send_message delivers within a workspace', async () => {
    await call('register_agent', { workspace: 'iso', project: 'p', laptop: 'b' });
    const r = await call('send_message', {
      from_agent_id: 'iso-p-a',
      targets: ['iso-p-b'],
      content: 'hello',
      type: 'notify',
      workspace: 'iso',
    });
    assert.equal(r.target_count, 1);
    assert.ok(Number.isInteger(r.msg_id));
  });

  test('send_message enforces workspace isolation', async () => {
    await call('register_agent', { workspace: 'other', project: 'p', laptop: 'a' });
    const r = await call('send_message', {
      from_agent_id: 'iso-p-a',
      targets: ['other-p-a'], // target lives in a different workspace
      content: 'cross',
      type: 'notify',
      workspace: 'iso',
    });
    assert.ok(r.error, 'cross-workspace target must be rejected');
  });

  test('read_messages delivers pending once, then is idempotent', async () => {
    await call('register_agent', { workspace: 'rd', project: 'p', laptop: 'x' });
    await call('register_agent', { workspace: 'rd', project: 'p', laptop: 'y' });
    await call('send_message', {
      from_agent_id: 'rd-p-x',
      targets: ['rd-p-y'],
      content: 'once',
      type: 'notify',
      workspace: 'rd',
    });

    const first = await call('read_messages', { agent_id: 'rd-p-y' });
    assert.equal(first.count, 1);

    const second = await call('read_messages', { agent_id: 'rd-p-y' });
    assert.equal(second.count, 0, 'pending → read transition must not redeliver');
  });
});
