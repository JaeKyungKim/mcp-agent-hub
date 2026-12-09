// Handler-level coverage for the most stateful / correctness-sensitive tools that
// previously had no test through their handlers (code-quality audit Tier 1):
//   reply_message (atomic writes + edge flip + deleted-target guard),
//   send_direct_message (is_direct, NO flow_edges, cross-workspace, self/deleted guards),
//   entries create→get_latest→supersede(role/kind guarded)→ack chain,
//   delete_agent soft-delete lifecycle, and the liveness sweeper invariant.
// Uses the duck-typed capturing fakeServer (same pattern as smoke/feature-guide tests)
// and asserts DB effects directly via sqlite where the tool response doesn't expose them.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerCreateEntry, registerGetLatest, registerGetEntry, registerListEntries, registerAckEntry } from '../src/tools/entries';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { registerDeleteAgent } from '../src/tools/delete-agent';
import { registerListAgents } from '../src/tools/list-agents';
import { sweepStaleAgentsOnce } from '../src/agents/liveness';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent, registerSendMessage, registerReplyMessage, registerReadMessages,
  registerSendDirectMessage, registerCreateEntry, registerGetLatest, registerGetEntry, registerListEntries,
  registerAckEntry, registerDeleteAgent, registerListAgents,
]);

// tiny sqlite helpers for asserting DB effects
const one = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) => sqlite.prepare(sql).get(...p) as T | undefined;
const count = (sql: string, ...p: unknown[]) => (sqlite.prepare(sql).get(...p) as { c: number }).c;

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

// ─── reply_message ─────────────────────────────────────────
describe('reply_message — threading, edge flip, atomicity, deleted-target guard', () => {
  before(async () => {
    await call('register_agent', { workspace: 'rw', project: 'p', laptop: 'a' }); // rw-p-a
    await call('register_agent', { workspace: 'rw', project: 'p', laptop: 'b' }); // rw-p-b
  });

  test('reply links via ref_msg_id and flips the original edge to replied', async () => {
    const sent = await call('send_message', { workspace: 'rw', from_agent_id: 'rw-p-a', targets: ['rw-p-b'], content: 'q', type: 'question' });
    const rep = await call('reply_message', { ref_msg_id: sent.msg_id, from_agent_id: 'rw-p-b', targets: ['rw-p-a'], content: 'ans', type: 'answer' });
    assert.equal(rep.ref_msg_id, sent.msg_id);
    assert.equal(one<{ ref_msg_id: number }>('SELECT ref_msg_id FROM messages WHERE id=?', rep.msg_id)?.ref_msg_id, sent.msg_id);
    // original message's edge → replied; reply's own edge + target → pending
    assert.equal(one<{ status: string }>('SELECT status FROM flow_edges WHERE message_id=?', sent.msg_id)?.status, 'replied');
    assert.equal(one<{ status: string }>('SELECT status FROM flow_edges WHERE message_id=?', rep.msg_id)?.status, 'pending');
    assert.equal(one<{ status: string }>('SELECT status FROM message_targets WHERE message_id=?', rep.msg_id)?.status, 'pending');
  });

  test('reply is atomic — the reply row and its target are committed together', async () => {
    const sent = await call('send_message', { workspace: 'rw', from_agent_id: 'rw-p-a', targets: ['rw-p-b'], content: 'q2' });
    const rep = await call('reply_message', { ref_msg_id: sent.msg_id, from_agent_id: 'rw-p-b', targets: ['rw-p-a'], content: 'a2' });
    assert.ok(one('SELECT 1 FROM messages WHERE id=?', rep.msg_id), 'reply message row present');
    assert.equal(count('SELECT COUNT(*) c FROM message_targets WHERE message_id=?', rep.msg_id), 1, 'target committed with the message (no partial visibility)');
  });

  test('reply to a soft-deleted target is rejected (no un-drainable pending row)', async () => {
    await call('register_agent', { workspace: 'rw', project: 'p', laptop: 'gone' }); // rw-p-gone
    const sent = await call('send_message', { workspace: 'rw', from_agent_id: 'rw-p-a', targets: ['rw-p-b'], content: 'q3' });
    await call('delete_agent', { agent_id: 'rw-p-gone' });
    const rep = await call('reply_message', { ref_msg_id: sent.msg_id, from_agent_id: 'rw-p-a', targets: ['rw-p-gone'], content: 'x' });
    assert.ok(rep.error, 'deleted target must be rejected, not left as a pending row');
  });

  test('send_message / reply_message from a soft-deleted sender are rejected', async () => {
    await call('register_agent', { workspace: 'rw', project: 'p', laptop: 'dead' }); // rw-p-dead
    const seed = await call('send_message', { workspace: 'rw', from_agent_id: 'rw-p-a', targets: ['rw-p-b'], content: 'seed' });
    await call('delete_agent', { agent_id: 'rw-p-dead' });
    const s = await call('send_message', { workspace: 'rw', from_agent_id: 'rw-p-dead', targets: ['rw-p-a'], content: 'x' });
    assert.ok(s.error, 'deleted sender cannot send');
    const r = await call('reply_message', { ref_msg_id: seed.msg_id, from_agent_id: 'rw-p-dead', targets: ['rw-p-a'], content: 'x' });
    assert.ok(r.error, 'deleted sender cannot reply');
  });
});

// ─── send_direct_message ───────────────────────────────────
describe('send_direct_message — is_direct, no edges, cross-ws, self/deleted guards', () => {
  before(async () => {
    await call('register_agent', { workspace: 'dmA', project: 'p', laptop: 'a' }); // dmA-p-a
    await call('register_agent', { workspace: 'dmB', project: 'p', laptop: 'a' }); // dmB-p-a (other workspace)
  });

  test('DM delivers cross-workspace, marks is_direct=1, creates NO flow_edges', async () => {
    const dm = await call('send_direct_message', { from_agent_id: 'dmA-p-a', targets: ['dmB-p-a'], content: 'hi', type: 'notify' });
    assert.equal(dm.is_direct, true);
    assert.equal(dm.cross_workspace, true);
    assert.equal(one<{ is_direct: number }>('SELECT is_direct FROM messages WHERE id=?', dm.msg_id)?.is_direct, 1);
    assert.equal(count('SELECT COUNT(*) c FROM flow_edges WHERE message_id=?', dm.msg_id), 0, 'DM must not pollute the flow graph');
    // receiving side reads it normally despite the workspace boundary
    const rd = await call('read_messages', { agent_id: 'dmB-p-a' });
    assert.ok(rd.count >= 1 && JSON.stringify(rd).includes('hi'), 'recipient received the DM');
  });

  test('DM to self is rejected', async () => {
    const r = await call('send_direct_message', { from_agent_id: 'dmA-p-a', targets: ['dmA-p-a'], content: 'x' });
    assert.ok(r.error);
  });

  test('DM to a deleted target is rejected', async () => {
    await call('register_agent', { workspace: 'dmB', project: 'p', laptop: 'z' }); // dmB-p-z
    await call('delete_agent', { agent_id: 'dmB-p-z' });
    const r = await call('send_direct_message', { from_agent_id: 'dmA-p-a', targets: ['dmB-p-z'], content: 'x' });
    assert.ok(r.error);
  });
});

// ─── entries chain ─────────────────────────────────────────
describe('entries — create → get_latest → supersede (role/kind guarded) → ack', () => {
  before(async () => {
    await call('register_agent', { workspace: 'ew', project: 'p', laptop: 'a' }); // ew-p-a
    await call('register_agent', { workspace: 'ew', project: 'p', laptop: 'b' }); // ew-p-b
  });

  test('create → get_latest by role; ack active→acked (idempotent already-branch)', async () => {
    const e1 = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'builder', summary: 'h1' });
    const latest = await call('get_latest', { workspace: 'ew', role: 'builder', kind: 'handoff' });
    assert.equal(latest.found, true);
    assert.equal(latest.entry.entry_id, e1.entry_id);
    const ack = await call('ack_entry', { entry_id: e1.entry_id, by_agent_id: 'ew-p-b' });
    assert.equal(ack.status, 'acked');
    const ack2 = await call('ack_entry', { entry_id: e1.entry_id, by_agent_id: 'ew-p-b' });
    assert.equal(ack2.already, true);
  });

  test('supersede of an ACKED same-role entry works (handoff chain) + signals no transition', async () => {
    const e1 = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'chain', summary: 'first' });
    await call('ack_entry', { entry_id: e1.entry_id, by_agent_id: 'ew-p-b' });
    const e2 = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'chain', summary: 'second', supersedes: e1.entry_id });
    assert.equal(e2.supersedes_id, e1.entry_id);
    assert.ok(e2.supersede_note, 'acked target → only lineage recorded, signalled to caller');
    // e1 stays acked (historical truth); get_latest returns the new active e2
    assert.equal(one<{ status: string }>('SELECT status FROM entries WHERE id=?', e1.entry_id)?.status, 'acked');
    const latest = await call('get_latest', { workspace: 'ew', role: 'chain', kind: 'handoff' });
    assert.equal(latest.entry.entry_id, e2.entry_id);
  });

  // A4 — get_entry. ⚠️ **원본(c9da7ae)의 테스트는 `get_latest.chain[0]`에 의존했는데 이 저장소에는
  //      계보 색인이 없다**(안 가져오기로 결정). 그래서 실재하는 경로인 `supersedes_id`로 다시 쓴다 —
  //      원본이 검증하던 네 성질(본문 도달 · 읽어도 상태 불변 · 워크스페이스 격리 · 부재 신고)은 그대로.
  test('get_entry — supersedes_id로 조상 본문에 도달하고, 읽어도 상태가 안 바뀐다', async () => {
    const g1 = await call('create_entry', {
      workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'readable',
      summary: '앞 세대', decided: ['A로 간다'],
    });
    await call('create_entry', {
      workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'readable',
      summary: '최신', supersedes: g1.entry_id,
    });

    // ⭐ 안내가 실행 가능해야 한다 — get_latest가 준 supersedes_id를 그대로 넣어 조상을 연다.
    const latest = await call('get_latest', { workspace: 'ew', role: 'readable', kind: 'handoff' });
    assert.equal(latest.entry.supersedes_id, g1.entry_id, 'get_latest가 앞 세대 id를 준다');
    const body = await call('get_entry', { entry_id: latest.entry.supersedes_id, workspace: 'ew' });
    assert.deepEqual(body.decided, ['A로 간다'], 'supersedes_id가 가리킨 본문에 실제로 도달한다');
    assert.equal(body.status, 'superseded', '읽는다고 상태가 바뀌지 않는다(읽기 전용)');

    // 상태가 정말 안 바뀌었는지 DB로도 확인한다 — 응답만 보면 툴이 거짓말할 여지가 남는다.
    assert.equal(
      one<{ status: string }>('SELECT status FROM entries WHERE id=?', g1.entry_id)?.status,
      'superseded',
    );
  });

  test('get_entry — 워크스페이스 격리 · 없는 id는 사실대로 실패', async () => {
    const e = await call('create_entry', {
      workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'isolated', summary: 'x',
    });
    const cross = await call('get_entry', { entry_id: e.entry_id, workspace: 'cw' });
    assert.equal(cross.error, 'entry_workspace_mismatch', '남의 워크스페이스 엔트리는 못 연다');
    const missing = await call('get_entry', { entry_id: 999999, workspace: 'ew' });
    assert.equal(missing.error, 'entry_not_found', '부재를 조용히 빈 결과로 바꾸지 않는다');
  });

  // ⭐ 설명이 **없는 기능을 지시하지 않는가.** 원본은 `get_latest`의 `chain`을 가리켰고 그건 이
  //    저장소에 없다. 문구가 규칙과 어긋나는 부류는 이 저장소가 이미 여러 번 값을 치렀다.
  test('get_entry 설명·스키마가 존재하지 않는 chain 색인을 가리키지 않는다', async () => {
    // ⚠️ 하네스가 아니라 **매니페스트**를 본다 — REST /tools 와 MCP listTools 가 실제로 내보내는
    //    바로 그 텍스트이므로, 호출자가 읽는 것과 같은 것을 검사하게 된다.
    const spec = TOOL_MANIFEST.find((t) => t.name === 'get_entry');
    assert.ok(spec, 'get_entry가 매니페스트에 있다(=클라이언트에 노출된다)');
    const text = (spec.description ?? '') + spec.params.map((p) => p.description ?? '').join(' ');
    assert.equal(/chain/i.test(text), false, `없는 기능(chain)을 지시한다: ${text.slice(0, 140)}`);
    assert.ok(/supersedes_id/.test(text), '대신 실재하는 supersedes_id 경로를 안내한다');
  });

  test('supersede of an ACTIVE same-role entry transitions it to superseded', async () => {
    const r1 = await call('create_entry', { workspace: 'ew', kind: 'report', from_agent_id: 'ew-p-a', to_role: 'rep', summary: 'r1' });
    const r2 = await call('create_entry', { workspace: 'ew', kind: 'report', from_agent_id: 'ew-p-a', to_role: 'rep', summary: 'r2', supersedes: r1.entry_id });
    assert.ok(!r2.supersede_note, 'active target transitions cleanly (no note)');
    assert.equal(one<{ status: string }>('SELECT status FROM entries WHERE id=?', r1.entry_id)?.status, 'superseded');
    const latest = await call('get_latest', { workspace: 'ew', role: 'rep', kind: 'report' });
    assert.equal(latest.entry.entry_id, r2.entry_id);
  });

  test('supersede across a different role is rejected (no orphaning of the other role)', async () => {
    const a = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'roleA', summary: 'a' });
    const bad = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'roleB', summary: 'b', supersedes: a.entry_id });
    assert.equal(bad.error, 'entry_role_mismatch');
    const latestA = await call('get_latest', { workspace: 'ew', role: 'roleA', kind: 'handoff' });
    assert.equal(latestA.found, true, "roleA's latest is untouched");
    assert.equal(latestA.entry.entry_id, a.entry_id);
  });

  test('supersede across a different kind is rejected', async () => {
    const h = await call('create_entry', { workspace: 'ew', kind: 'handoff', from_agent_id: 'ew-p-a', to_role: 'mixkind', summary: 'h' });
    const bad = await call('create_entry', { workspace: 'ew', kind: 'report', from_agent_id: 'ew-p-a', to_role: 'mixkind', summary: 'r', supersedes: h.entry_id });
    assert.equal(bad.error, 'entry_kind_mismatch');
  });

  test('list_entries clamps a negative limit (no unbounded LIMIT -1)', async () => {
    for (let i = 0; i < 3; i++) {
      await call('create_entry', { workspace: 'ew', kind: 'report', from_agent_id: 'ew-p-a', to_role: 'clamprole', summary: `c${i}` });
    }
    const listed = await call('list_entries', { workspace: 'ew', role: 'clamprole', limit: -1 });
    assert.equal(listed.entries.length, 1, 'negative limit clamped to 1, not unbounded');
  });
});

// ─── delete_agent lifecycle + liveness sweep ───────────────
describe('delete_agent soft-delete lifecycle + liveness sweeper invariant', () => {
  before(async () => {
    await call('register_agent', { workspace: 'lw', project: 'p', laptop: 'keep' }); // lw-p-keep
    await call('register_agent', { workspace: 'lw', project: 'p', laptop: 'del' }); // lw-p-del
  });

  test('soft delete hides from list_agents, blocks re-register, is idempotent', async () => {
    const before = await call('list_agents', { workspace: 'lw' });
    assert.ok(JSON.stringify(before).includes('lw-p-del'), 'listed before delete');
    const del = await call('delete_agent', { agent_id: 'lw-p-del' });
    assert.equal(del.status, 'deleted');
    assert.equal(one<{ status: string }>('SELECT status FROM agents WHERE id=?', 'lw-p-del')?.status, 'deleted');
    const after = await call('list_agents', { workspace: 'lw' });
    assert.ok(!JSON.stringify(after).includes('lw-p-del'), 'hidden from list_agents after delete');
    const re = await call('register_agent', { workspace: 'lw', project: 'p', laptop: 'del' });
    assert.ok(re.error, 'same id cannot be re-registered after soft delete');
    const del2 = await call('delete_agent', { agent_id: 'lw-p-del' });
    assert.equal(del2.already_deleted, true, 'idempotent second delete');
  });

  test('sweep flips a stale online agent to offline but leaves a deleted agent untouched', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000).toISOString(); // 2h ago > 1h threshold
    sqlite.prepare("UPDATE agents SET status='online', last_seen=? WHERE id=?").run(old, 'lw-p-keep');
    sqlite.prepare('UPDATE agents SET last_seen=? WHERE id=?').run(old, 'lw-p-del'); // deleted + stale
    sweepStaleAgentsOnce();
    assert.equal(one<{ status: string }>('SELECT status FROM agents WHERE id=?', 'lw-p-keep')?.status, 'offline', 'stale online → offline');
    assert.equal(one<{ status: string }>('SELECT status FROM agents WHERE id=?', 'lw-p-del')?.status, 'deleted', 'deleted agent not revived/altered');
  });
});

// ─── read_messages mark_read ───────────────────────────────
// 왜 이 축이 생겼나: last_n 조회는 상태를 안 바꾸는데, 에이전트가 "미읽 0건이 정말 0건인지"
// 교차 확인하려고 last_n 을 쓰면 **읽고 답까지 해도 다음 미읽 호출 때까지 그 target 이 pending 으로 남는다**
// (라이브 실측 창 71분 — 그 사이 status 는 적극적으로 거짓이다).
// 그러면 status 는 "봤는가"가 아니라 "기본 모드로 소비했는가"만 뜻하게 되고 보낸 쪽·그래프·UI 가
// 전부 미전달로 읽는다. 라이브 실사례(team_a sims-b 가 #4495 를 읽고 #4496 으로 답했는데
// 그 target 은 계속 pending)를 아래 첫 테스트가 그대로 재현한다.
describe('read_messages — mark_read (last_n 으로 읽은 것을 읽음으로 소비)', () => {
  before(async () => {
    await call('register_agent', { workspace: 'mr', project: 'p', laptop: 'x' });
    await call('register_agent', { workspace: 'mr', project: 'p', laptop: 'y' });
  });

  const send = (content: string) =>
    call('send_message', { from_agent_id: 'mr-p-x', targets: ['mr-p-y'], content, type: 'question', workspace: 'mr' });
  const statusOf = (content: string) =>
    one<{ status: string }>(
      'SELECT mt.status FROM message_targets mt JOIN messages m ON m.id=mt.message_id WHERE m.content=?',
      content,
    )?.status;

  test('⭐ 사고 재현 — last_n 만으로 읽으면 읽고도 pending 으로 남는다', async () => {
    await send('실사례-재현');
    const peek = await call('read_messages', { agent_id: 'mr-p-y', last_n: 5 });
    assert.ok(JSON.stringify(peek).includes('실사례-재현'), '조회에는 분명히 나온다');
    assert.equal(peek.marked_read, 0, 'mark_read 없이는 아무것도 소비하지 않는다');
    assert.equal(statusOf('실사례-재현'), 'pending', '읽었는데도 DB 는 여전히 미전달로 본다');
  });

  test('⭐ mark_read=true 가 그것을 풀어 준다 — 그 뒤 미읽은 0건', async () => {
    const marked = await call('read_messages', { agent_id: 'mr-p-y', last_n: 5, mark_read: true });
    assert.equal(marked.marked_read, 1, '남아 있던 pending 1건을 소비한다');
    assert.equal(statusOf('실사례-재현'), 'read');
    const pending = await call('read_messages', { agent_id: 'mr-p-y' });
    assert.equal(pending.count, 0, '소비했으므로 미읽 모드가 다시 주지 않는다');
  });

  test('응답의 status 가 DB 와 어긋나지 않는다 (조회 시점 값이 아니라 남긴 값)', async () => {
    await send('응답-일치');
    const r = await call('read_messages', { agent_id: 'mr-p-y', last_n: 1, mark_read: true });
    const row = r.messages.find((m: { content: string }) => m.content === '응답-일치');
    assert.equal(row.status, 'read', '방금 바꿔놓고 pending 이라고 보고하면 안 된다');
    assert.equal(statusOf('응답-일치'), 'read');
  });

  test('이미 read 인 것은 다시 세지 않는다 (marked_read 는 실제로 바꾼 수)', async () => {
    const again = await call('read_messages', { agent_id: 'mr-p-y', last_n: 5, mark_read: true });
    assert.equal(again.marked_read, 0);
  });

  test('⭐ flow_edges 도 같이 전이된다 — 기본 모드와 대칭(그래프가 갈라지면 안 된다)', async () => {
    await send('그래프-대칭');
    const mid = one<{ id: number }>('SELECT id FROM messages WHERE content=?', '그래프-대칭')?.id;
    assert.ok(mid, '셋업이 조용히 실패하지 않았다');
    assert.equal(count("SELECT COUNT(*) c FROM flow_edges WHERE message_id=? AND status='pending'", mid), 1);
    await call('read_messages', { agent_id: 'mr-p-y', last_n: 3, mark_read: true });
    assert.equal(count("SELECT COUNT(*) c FROM flow_edges WHERE message_id=? AND status='pending'", mid), 0, 'edge 가 pending 으로 남으면 Flow 탭이 거짓을 그린다');
  });

  test('marked_read 는 mark_read 를 안 켜도 항상 실린다 (옵션 부재와 무변경을 구분할 수 있어야)', async () => {
    const r = await call('read_messages', { agent_id: 'mr-p-y', last_n: 1 });
    assert.equal(r.marked_read, 0);
    assert.ok('marked_read' in r, '필드 자체가 있어야 호출자가 지원 여부를 안다');
  });

  test('⛔ last_n 없이 mark_read 를 주면 조용히 무시하지 않고 거부한다 (true·false 둘 다)', async () => {
    for (const v of [true, false]) {
      const r = await call('read_messages', { agent_id: 'mr-p-y', mark_read: v });
      assert.equal(r.error, 'mark_read_requires_last_n', `mark_read=${v} 도 거부되어야 한다`);
    }
  });

  test('남의 메시지는 건드리지 않는다 (수신자 격리)', async () => {
    await send('격리-확인');
    const before = statusOf('격리-확인');
    assert.equal(before, 'pending');
    await call('read_messages', { agent_id: 'mr-p-x', last_n: 0, mark_read: true });
    assert.equal(statusOf('격리-확인'), 'pending', 'x 가 읽어도 y 앞으로 온 것은 그대로다');
  });
});
