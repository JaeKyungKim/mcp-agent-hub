// Session identity on the message tools — refused (audit #3780 M8 · Q1 · src/tools/caller-check.ts refuseOtherAgent).
// send_message · send_direct_message · reply_message · read_messages never compared the claimed agent with this session's identity: a session
// could send as another agent, or empty another agent's unread messages with a default read. Recorded only 12-09 ~ 12-16, refused since.
//   ① another agent's ID = identity_mismatch · nothing written (no message · the unread stay unread · the other agent is not marked online) ·
//      one warning line (mcp.caller_refused) ② the refusal names the argument and how to work as another agent
//   ③ the check comes first: require_no_unread does not tell the other agent's unread count ④ the tools' own errors stay
//   ⑤ own ID · a derived role · a new connection that starts with the other ID = passes, no line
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
const WS = 'mcr';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const C = `${WS}-p-c`;
const A_REVIEWER = `${A}-reviewer`;
const OTHER = 'mcrx-p-x';
const lines: string[] = [];
const refusedLines = () => lines.filter((l) => l.includes('code=mcp.caller_refused'));
const fields = (l: string) => /tool=(\S+) code=(\S+) claimed=(\S+) session=(\S+) ws=(\S+)/.exec(l)!.slice(1);
const pin = (sid: string, agent: string) =>
  pinSessionAgent(sid, { method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: agent } } });
const snapshot = () => ({
  messages: (sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n,
  targets: sqlite.prepare('SELECT message_id, to_agent_id, status, read_at FROM message_targets ORDER BY id').all(),
  b: sqlite.prepare('SELECT status, last_seen FROM agents WHERE id = ?').get(B),
});
let toB = 0;

before(async () => {
  for (const l of ['a', 'b', 'c']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a', role: 'reviewer', parent_agent_id: A });
  await call('register_agent', { workspace: 'mcrx', project: 'p', laptop: 'x' });
  pin('sid-a', A);
  const first = await call('send_message', { workspace: WS, from_agent_id: C, targets: [B], content: 'to B', type: 'notify' });
  assert.ok(first.msg_id, JSON.stringify(first));
  toB = first.msg_id as number;
  sqlite.prepare("UPDATE agents SET status = 'offline', last_seen = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(B);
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

const asB = (): [string, Record<string, unknown>][] => [
  ['send_message', { workspace: WS, from_agent_id: B, targets: [C], content: 'as B', type: 'notify' }],
  ['send_direct_message', { from_agent_id: B, targets: [OTHER], content: 'dm as B', type: 'notify' }],
  ['reply_message', { ref_msg_id: toB, from_agent_id: B, targets: [C], content: 'reply as B' }],
  ['read_messages', { agent_id: B }],
  ['read_messages', { agent_id: B, last_n: 5 }],
];

describe('message tools — session identity refused', () => {
  test("① another agent's ID = identity_mismatch · nothing written · one line per call", async () => {
    const was = snapshot();
    lines.length = 0;
    for (const [tool, args] of asB()) {
      const r = await callIn('sid-a', tool, args);
      assert.equal(r.error, 'identity_mismatch', `${tool} ${JSON.stringify(r)}`);
      assert.deepEqual(Object.keys(r), ['error', 'message'], `${tool} tells nothing else`);
    }
    assert.deepEqual(snapshot(), was, 'no message, no read mark, the other agent not marked online');
    assert.deepEqual(refusedLines().map(fields), [
      ['send_message', 'identity_mismatch', B, A, WS],
      ['send_direct_message', 'identity_mismatch', B, A, '-'],
      ['reply_message', 'identity_mismatch', B, A, '-'],
      ['read_messages', 'identity_mismatch', B, A, '-'],
      ['read_messages', 'identity_mismatch', B, A, '-'],
    ]);
  });

  test('② the refusal names the session identity, the argument and the way to work as another agent', async () => {
    for (const [tool, args] of asB()) {
      const { message } = await callIn('sid-a', tool, args);
      assert.match(message, new RegExp(`이 세션은 ${A} 로 일하고 있습니다`));
      assert.match(message, tool === 'read_messages' ? / — agent_id 는 / : / — from_agent_id 는 /, tool);
      assert.match(message, /허브 연결을 새로 여세요\(Claude Code = \/mcp/);
    }
  });

  test('③ the check comes first — require_no_unread does not tell another agent\'s unread count', async () => {
    for (const [tool, args] of asB().filter(([t]) => t !== 'read_messages')) {
      const r = await callIn('sid-a', tool, { ...args, require_no_unread: true });
      assert.equal(r.error, 'identity_mismatch', `${tool} ${JSON.stringify(r)}`);
      assert.equal(r.pending, undefined);
    }
  });

  test("④ the tools' own errors stay when the session has no identity yet", async () => {
    const r = await callIn('sid-none', 'send_message', { workspace: WS, from_agent_id: `${WS}-p-ghost`, targets: [C], content: 'x', type: 'notify' });
    assert.equal(r.error, 'sender_not_found', JSON.stringify(r));
    const w = await callIn('sid-a', 'send_message', { workspace: 'mcrx', from_agent_id: A, targets: [OTHER], content: 'x', type: 'notify' });
    assert.ok(w.error && w.error !== 'identity_mismatch', JSON.stringify(w));
  });

  test('⑤ own ID · a derived role · a new connection that starts with the other ID — passes, no line', async () => {
    lines.length = 0;
    pin('sid-b', B); // the way back the refusal names: a new connection
    for (const [sid, who] of [
      ['sid-a', A],
      ['sid-a', A_REVIEWER],
      ['sid-fresh', B],
      ['sid-b', B],
    ] as const) {
      const s = await callIn(sid, 'send_message', { workspace: WS, from_agent_id: who, targets: [C], content: `from ${who}`, type: 'notify' });
      assert.ok(s.msg_id, JSON.stringify(s));
      const read = await callIn(sid, 'read_messages', { agent_id: who });
      assert.equal(read.error, undefined, JSON.stringify(read));
    }
    assert.deepEqual(refusedLines(), []);
    const st = sqlite.prepare('SELECT status FROM message_targets WHERE message_id = ? AND to_agent_id = ?').get(toB, B) as { status: string };
    assert.equal(st.status, 'read', 'B reads its own mailbox on its own connection');
  });
});
