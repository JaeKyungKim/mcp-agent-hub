// Session identity on the message tools — recorded only, not refused yet (audit #3780 M8 · Q1 — owner 12-09 · src/tools/caller-check.ts
// noteCallerMismatch). send_message · send_direct_message · reply_message · read_messages never compared the claimed agent with this
// session's identity: a session could send as another agent, or empty another agent's unread messages with a default read.
//   ① another agent's ID → the call still works (record-only phase) · one warning line per call (mcp.caller_would_refuse · tool · claimed ·
//      session · workspace) ② own ID · a derived role · a session with no identity yet → no line
// After a week of records the four move to refuseCaller like the five tools (11-16 record → 11-21 refuse).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { setLogSinksForTest } from '../src/util/log';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { makeToolHarness, type ToolResult } from './helpers';

const { call, handlers } = makeToolHarness([registerRegisterAgent, registerSendMessage, registerSendDirectMessage, registerReplyMessage, registerReadMessages]);
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid })).content[0].text);
const WS = 'mcn';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const C = `${WS}-p-c`;
const A_REVIEWER = `${A}-reviewer`;
const OTHER = 'mcnx-p-x';
const lines: string[] = [];
const noted = () => lines.filter((l) => l.includes('code=mcp.caller_would_refuse'));
const fields = (l: string) => /tool=(\S+) claimed=(\S+) session=(\S+) ws=(\S+)/.exec(l)!.slice(1);

before(async () => {
  for (const l of ['a', 'b', 'c']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a', role: 'reviewer', parent_agent_id: A });
  await call('register_agent', { workspace: 'mcnx', project: 'p', laptop: 'x' });
  pinSessionAgent('sid-a', { method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: A } } });
});
const restoreSinks = setLogSinksForTest({ out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) });
after(() => {
  restoreSinks();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('message tools — session identity recorded', () => {
  test('① another agent\'s ID — the call still works · one line per tool (record-only phase)', async () => {
    const first = await call('send_message', { workspace: WS, from_agent_id: C, targets: [B], content: 'to B', type: 'notify' });
    assert.ok(first.msg_id, JSON.stringify(first));
    lines.length = 0;
    const s = await callIn('sid-a', 'send_message', { workspace: WS, from_agent_id: B, targets: [C], content: 'as B', type: 'notify' });
    assert.ok(s.msg_id, JSON.stringify(s));
    const d = await callIn('sid-a', 'send_direct_message', { from_agent_id: B, targets: [OTHER], content: 'dm as B', type: 'notify' });
    assert.ok(d.msg_id, JSON.stringify(d));
    const r = await callIn('sid-a', 'reply_message', { ref_msg_id: first.msg_id, from_agent_id: B, targets: [C], content: 'reply as B' });
    assert.ok(r.msg_id, JSON.stringify(r));
    const read = await callIn('sid-a', 'read_messages', { agent_id: B });
    assert.equal(read.error, undefined, JSON.stringify(read));
    assert.deepEqual(
      noted().map(fields),
      [
        ['send_message', B, A, WS],
        ['send_direct_message', B, A, '-'],
        ['reply_message', B, A, '-'],
        ['read_messages', B, A, '-'],
      ],
      noted().join('\n'),
    );
    assert.equal(lines.filter((l) => l.includes('code=mcp.caller_refused')).length, 0, 'not refused yet');
  });

  test('② own ID · a derived role · a session with no identity yet — no line', async () => {
    lines.length = 0;
    for (const [sid, who] of [
      ['sid-a', A],
      ['sid-a', A_REVIEWER],
      ['sid-fresh', B],
    ] as const) {
      const s = await callIn(sid, 'send_message', { workspace: WS, from_agent_id: who, targets: [C], content: `from ${who}`, type: 'notify' });
      assert.ok(s.msg_id, JSON.stringify(s));
      const read = await callIn(sid, 'read_messages', { agent_id: who });
      assert.equal(read.error, undefined, JSON.stringify(read));
    }
    assert.deepEqual(noted(), []);
  });
});
