// 받는 쪽 목록 규칙 = 두 배달 길이 같다(리포트 #2211 메시지-5 · 결정 ⑤ · 묶음 L · 11-16) — 겹친 ID 는 한 번으로(성공) · 자기 자신은 격리 배달만 받는다.
//   ① send_message [b, b] → 성공 · target_count 1 · 받는 쪽 행 · 엣지 하나씩(옛 판 = 빈 목록의 targets_not_found)
//   ② [b, c, b] → 2 · 없는 ID 가 겹치면 그 이름을 한 번만 말한다 · ③ reply_message 도 같은 길 · ④ 자기 자신 = 그대로(격리) · DM 은 self_target
//   ⑤ DM 길과 같은 규칙(겹침 = 성공 · 한 번)
//   ⑥ ⑦ 두 배달 길의 거절 · 기록(M 이 미룬 deliver.ts · direct.ts 판별력 — 지운 발신자 · 지운 받는 쪽 · 다른 워크스페이스 · hub: 대상 · DM 칸)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage, registerReplyMessage, registerSendDirectMessage, registerDeleteAgent]);
const WS = 'dt';
const A = `${WS}-p-a`;
const B = `${WS}-p-b`;
const C = `${WS}-p-c`;
const rows = (msg: number) => (sqlite.prepare('SELECT to_agent_id AS t FROM message_targets WHERE message_id = ? ORDER BY id').all(msg) as { t: string }[]).map((r) => r.t);
const edgeCount = (msg: number) => (sqlite.prepare('SELECT COUNT(*) AS n FROM flow_edges WHERE message_id = ?').get(msg) as { n: number }).n;

before(async () => {
  for (const l of ['a', 'b', 'c', 'gone', 'gone2']) await call('register_agent', { workspace: WS, project: 'p', laptop: l });
  await call('delete_agent', { agent_id: `${WS}-p-gone` });
  await call('register_agent', { workspace: 'dtx', project: 'p', laptop: 'x' });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('받는 쪽 목록 — 겹침은 한 번', () => {
  test('⭐ ① [b, b] → 성공 · target_count 1 · 행 · 엣지 하나', async () => {
    const r = await call('send_message', { workspace: WS, from_agent_id: A, targets: [B, B], content: 'dup', type: 'notify' });
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.target_count, 1);
    assert.deepEqual(rows(r.msg_id), [B]);
    assert.equal(edgeCount(r.msg_id), 1);
  });

  test('② [b, c, b] → 2(처음 나온 차례) · 없는 ID 가 겹치면 이름은 한 번', async () => {
    const r = await call('send_message', { workspace: WS, from_agent_id: A, targets: [B, C, B], content: 'dup2', type: 'notify' });
    assert.equal(r.target_count, 2);
    assert.deepEqual(rows(r.msg_id), [B, C]);
    const bad = await call('send_message', { workspace: WS, from_agent_id: A, targets: [B, 'dt-p-zz', 'dt-p-zz'], content: 'x', type: 'notify' });
    assert.equal(bad.error, 'targets_not_found');
    assert.equal((bad.message.match(/dt-p-zz/g) ?? []).length, 1);
  });

  test('③ reply_message 도 같은 길', async () => {
    const q = (await call('send_message', { workspace: WS, from_agent_id: B, targets: [A], content: 'q', type: 'question' })).msg_id;
    const r = await call('reply_message', { ref_msg_id: q, from_agent_id: A, targets: [B, B, C], content: 'a', type: 'answer' });
    assert.equal(r.error, undefined, JSON.stringify(r));
    assert.equal(r.target_count, 2);
    assert.deepEqual(rows(r.msg_id), [B, C]);
  });

  test('④ 자기 자신 = 격리 배달은 그대로 받는다 · DM 은 self_target', async () => {
    const r = await call('send_message', { workspace: WS, from_agent_id: A, targets: [A, A], content: 'memo', type: 'notify' });
    assert.equal(r.target_count, 1);
    assert.deepEqual(rows(r.msg_id), [A]);
    const dm = await call('send_direct_message', { from_agent_id: A, targets: [A], content: 'self' });
    assert.equal(dm.error, 'self_target');
  });

  test('⑤ DM 길과 같은 규칙 — 겹침 = 성공 · 한 번', async () => {
    const dm = await call('send_direct_message', { from_agent_id: A, targets: ['dtx-p-x', 'dtx-p-x'], content: 'dm' });
    assert.equal(dm.target_count, 1);
    assert.deepEqual(rows(dm.msg_id), ['dtx-p-x']);
  });

  test('⑥ 격리 배달의 거절 — 다른 워크스페이스 발신자 · 지운 발신자 · 지운 받는 쪽 · hub: 대상 · 아무것도 안 쓴다', async () => {
    const before = (sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n;
    const send = (from: string, targets: string[]) => call('send_message', { workspace: WS, from_agent_id: from, targets, content: 'x', type: 'notify' });
    assert.equal((await send('dtx-p-x', [B])).error, 'sender_not_found');
    assert.equal((await send(`${WS}-p-gone`, [B])).error, 'sender_deleted');
    assert.equal((await send(A, [B, `${WS}-p-gone`])).error, 'targets_not_found');
    assert.equal((await send(A, ['hub:machines'])).error, 'system_message_no_reply');
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n, before);
  });

  test('⑦ DM 길 — 거절 넷 · is_direct=1 · 메시지 워크스페이스 = 보낸 쪽 · 엣지 0', async () => {
    const dm = (from: string, targets: string[]) => call('send_direct_message', { from_agent_id: from, targets, content: 'y' });
    assert.equal((await dm('nobody', [B])).error, 'sender_not_found');
    assert.equal((await dm(`${WS}-p-gone`, [B])).error, 'sender_deleted');
    assert.equal((await dm(A, [`${WS}-p-gone`])).error, 'targets_not_found');
    assert.equal((await dm(A, ['hub:tools'])).error, 'system_message_no_reply');
    const ok = await dm('dtx-p-x', [B, C]);
    const m = sqlite.prepare('SELECT is_direct AS d, workspace_id AS ws FROM messages WHERE id = ?').get(ok.msg_id) as { d: number; ws: string };
    assert.deepEqual(m, { d: 1, ws: 'dtx' });
    assert.equal(edgeCount(ok.msg_id), 0);
    assert.deepEqual(rows(ok.msg_id), [B, C]);
  });
});
