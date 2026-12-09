// "replied" = 한 표 기준(리포트 #2211 메시지-2 · 결정 ④ · 묶음 L · 11-16) — 답한 쪽의 받는 쪽 행 한 줄 + 그 엣지만.
//   ① A → B · C 질문에 B 만 답하면 B 의 행 · A→B 엣지만 replied(옛 판 = 엣지 둘 다 · 받는 쪽 행은 그대로) · 읽은 때가 채워진다
//   ② C 도 답하면 둘 다 · GET /agents 의 마지막 보낸 메시지 상태 = replied(옛 판엔 받는 쪽 행이 replied 가 안 돼 영영 안 나왔다)
//   ③ 받는 쪽이 아닌 사람의 답(보낸 쪽의 덧붙임)은 아무것도 안 바꾼다 · ④ DM 에 답해도 그 받는 쪽 행 · ⑤ 옛 행은 채우지 않는다(백필 없음)
//   ⑥ 답 대상을 못 받은 상태(pending)에서 답해도 replied — 미읽 기본 호출이 다시 주지 않는다(답했으면 본 것)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage, registerReplyMessage, registerSendDirectMessage, registerReadMessages]);
const WS = 'rr';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const C = `${WS}-p-c`;
const X = 'rrx-p-x';
let app: FastifyInstance;

const targets = (msg: number) =>
  Object.fromEntries(
    (sqlite.prepare('SELECT to_agent_id AS t, status, read_at AS r FROM message_targets WHERE message_id = ?').all(msg) as Array<{ t: string; status: string; r: string | null }>).map((x) => [x.t, x.status]),
  );
const readAt = (msg: number, to: string) => (sqlite.prepare('SELECT read_at AS r FROM message_targets WHERE message_id = ? AND to_agent_id = ?').get(msg, to) as { r: string | null }).r;
const edges = (msg: number) =>
  Object.fromEntries(
    (
      sqlite
        .prepare('SELECT n.agent_id AS to_agent, e.status FROM flow_edges e JOIN flow_nodes n ON n.id = e.to_node_id WHERE e.message_id = ?')
        .all(msg) as Array<{ to_agent: string; status: string }>
    ).map((x) => [x.to_agent, x.status]),
  );

before(async () => {
  for (const l of ['a', 'b', 'c']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('register_agent', { workspace: 'rrx', project: 'p', laptop: 'x' });
  app = await buildApiApp();
  await app.ready();
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('replied 한 표', () => {
  let q: number;
  test('⭐ ① B 만 답하면 B 의 행 · A→B 엣지만 replied · C 는 그대로 · 읽은 때가 채워진다', async () => {
    q = (await call('send_message', { workspace: WS, from_agent_id: A, targets: [B, C], content: '질문', type: 'question' })).msg_id;
    await call('reply_message', { ref_msg_id: q, from_agent_id: B, targets: [A], content: '답 B', type: 'answer' });
    assert.deepEqual(targets(q), { [B]: 'replied', [C]: 'pending' });
    assert.deepEqual(edges(q), { [B]: 'replied', [C]: 'pending' });
    assert.ok(readAt(q, B), '답했으면 본 것 — 읽은 때가 생긴다');
    assert.equal(readAt(q, C), null);
  });

  test('①b 이미 읽은 뒤 답하면 읽은 때는 그대로 · read → replied', async () => {
    const m = (await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: '하나', type: 'question' })).msg_id;
    await call('read_messages', { agent_id: B });
    const rb = readAt(m, B);
    assert.ok(rb);
    assert.deepEqual([targets(m), edges(m)], [{ [B]: 'read' }, { [B]: 'read' }]);
    await call('reply_message', { ref_msg_id: m, from_agent_id: B, targets: [A], content: '답', type: 'answer' });
    assert.deepEqual([targets(m), edges(m)], [{ [B]: 'replied' }, { [B]: 'replied' }]);
    assert.equal(readAt(m, B), rb);
  });

  test('⭐ ② C 도 답하면 둘 다 · /agents 의 A 마지막 보낸 메시지 = replied', async () => {
    await call('reply_message', { ref_msg_id: q, from_agent_id: C, targets: [A], content: '답 C', type: 'answer' });
    assert.deepEqual(targets(q), { [B]: 'replied', [C]: 'replied' });
    assert.deepEqual(edges(q), { [B]: 'replied', [C]: 'replied' });
    assert.ok(readAt(q, C), '안 읽고 답해도 읽은 때가 생긴다');
    // A 가 새로 둘에게 보내고 둘 다 답하면 A 의 마지막 보낸 메시지가 replied 로 보인다(옛 판 = 받는 쪽 행이 read 라 영영 read)
    const q2 = (await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: '하나 더', type: 'question' })).msg_id;
    await call('reply_message', { ref_msg_id: q2, from_agent_id: B, targets: [C], content: '답', type: 'answer' }); // A 에게는 안 보낸다 — A 의 마지막은 q2(out)
    const a = ((await app.inject({ method: 'GET', url: `/agents?workspace=${WS}` })).json() as Array<{ id: string; lastMessageDirection: string; lastMessageStatus: string }>).find((x) => x.id === A)!;
    assert.equal(a.lastMessageDirection, 'out');
    assert.equal(a.lastMessageStatus, 'replied');
  });

  test('③ 받는 쪽이 아닌 사람의 답(보낸 쪽의 덧붙임)은 아무것도 안 바꾼다', async () => {
    const m = (await call('send_message', { workspace: WS, from_agent_id: A, targets: [B], content: '알림', type: 'notify' })).msg_id;
    await call('reply_message', { ref_msg_id: m, from_agent_id: A, targets: [B], content: '덧붙임', type: 'notify' });
    assert.deepEqual(targets(m), { [B]: 'pending' });
    assert.deepEqual(edges(m), { [B]: 'pending' }, '옛 판은 보낸 쪽이 덧붙여도 엣지가 replied');
  });

  test('④ DM 에 답해도 그 받는 쪽 행(엣지는 원래 없다)', async () => {
    const dm = (await call('send_direct_message', { from_agent_id: X, targets: [B], content: 'DM' })).msg_id;
    await call('reply_message', { ref_msg_id: dm, from_agent_id: B, targets: [X], content: 'DM 답' });
    assert.deepEqual(targets(dm), { [B]: 'replied' });
    assert.deepEqual(edges(dm), {});
  });

  test('⑤ 옛 행은 채우지 않는다 — 답 전의 행 · 엣지는 그대로', async () => {
    const m = (await call('send_message', { workspace: WS, from_agent_id: C, targets: [A, B], content: '옛 것' })).msg_id;
    assert.deepEqual(targets(m), { [A]: 'pending', [B]: 'pending' });
    assert.deepEqual(edges(m), { [A]: 'pending', [B]: 'pending' });
  });

  test('⑥ 못 읽은(pending) 채 답해도 replied — 미읽 기본 호출이 다시 주지 않는다', async () => {
    const m = (await call('send_message', { workspace: WS, from_agent_id: A, targets: [C], content: '바로 답', type: 'question' })).msg_id;
    await call('reply_message', { ref_msg_id: m, from_agent_id: C, targets: [A], content: '답' });
    const unread = await call('read_messages', { agent_id: C });
    assert.ok(!unread.messages.some((x: { id: number }) => x.id === m), '답한 질문은 미읽에 안 남는다');
  });
});
