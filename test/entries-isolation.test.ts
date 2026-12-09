// 엔트리 워크스페이스 격리(M2 · 리포트 #2211 "3차 코드 점검" 01 절 · 11-12) — `get_entry` · `send_message` 는 막는데
// `ack_entry` · `create_entry` 는 소속을 안 봤다: 남의 워크스페이스 인계를 번호로 소비(acked)하고 본문까지 받았고
// (그 뒤 인수자의 get_latest 에서 인계가 조용히 사라졌다), 남의 워크스페이스에 인계를 쓸 수 있었다.
//
//   ① ack_entry — 다른 워크스페이스 에이전트 = entry_workspace_mismatch(get_entry · REST 와 같은 판정 src/entries/read.ts readEntry)
//      · 상태 · 인수 칸 그대로 · 본문 0 · 인계는 get_latest 에 남는다 / 지운 에이전트 = agent_deleted(create_entry 와 같은 말)
//      / 없는 번호 = 예전처럼 entry_not_found 가 먼저 / 같은 워크스페이스 인수는 예전 그대로
//   ② create_entry — 작성자 소속 ≠ 인자 workspace = agent_not_in_workspace(파일 보관소와 같은 말) · 없는 워크스페이스 =
//      workspace_not_found(그동안 FK 원문 예외) — 둘 다 쓰기 0 / 같은 워크스페이스 작성은 예전 그대로
// 툴 설명 · 인자는 바꾸지 않는다(툴 지문 무변경 → 기동 때 hub:tools 알림 없음) — 새 거절은 응답의 error · message 로만.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  registerAckEntry,
  registerCreateEntry,
  registerGetEntry,
  registerGetLatest,
} from '../src/tools/entries';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerCreateEntry,
  registerGetLatest,
  registerGetEntry,
  registerAckEntry,
]);

const A = 'wa-p-a'; // 작성자(wa)
const B = 'wa-p-b'; // 인수자(wa)
const Z = 'wa-p-z'; // 지운 에이전트(wa)
const X = 'wb-p-a'; // 다른 워크스페이스(wb)

const countEntries = () =>
  (sqlite.prepare('SELECT COUNT(*) c FROM entries').get() as { c: number }).c;
const rowOf = (id: number) =>
  sqlite.prepare('SELECT status, acked_at, acked_by FROM entries WHERE id = ?').get(id) as {
    status: string;
    acked_at: string | null;
    acked_by: string | null;
  };

let seq = 0;
async function handoff(role: string) {
  const e = await call('create_entry', {
    workspace: 'wa',
    kind: 'handoff',
    from_agent_id: A,
    to_role: role,
    summary: `인계 본문 ${++seq} — 남이 읽으면 안 되는 글`,
    decided: ['결정 하나'],
  });
  assert.ok(e.entry_id, `셋업 create_entry: ${JSON.stringify(e)}`);
  return e.entry_id as number;
}

before(async () => {
  for (const [ws, laptop] of [
    ['wa', 'a'],
    ['wa', 'b'],
    ['wa', 'z'],
    ['wb', 'a'],
  ]) {
    const r = await call('register_agent', { workspace: ws, project: 'p', laptop });
    assert.ok(!r.error, `셋업 register_agent: ${JSON.stringify(r)}`);
  }
  sqlite.prepare("UPDATE agents SET status = 'deleted' WHERE id = ?").run(Z);
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① ack_entry — 인수자의 워크스페이스 엔트리만', () => {
  test('⭐ 다른 워크스페이스 에이전트의 ack = entry_workspace_mismatch · 상태 그대로 · 본문 0 · 인계는 get_latest 에 남는다', async () => {
    const id = await handoff('r-cross');
    const out = await call('ack_entry', { entry_id: id, by_agent_id: X });
    assert.equal(out.error, 'entry_workspace_mismatch', JSON.stringify(out));
    assert.equal(out.summary, undefined, '거절 응답에 본문이 실렸다');
    assert.deepEqual(
      rowOf(id),
      { status: 'active', acked_at: null, acked_by: null },
      '남의 인계가 소비됐다',
    );
    const latest = await call('get_latest', { workspace: 'wa', role: 'r-cross' });
    assert.equal(latest.found, true, '인수자의 get_latest 에서 인계가 사라졌다');
    assert.equal(latest.entry.entry_id, id);
  });

  test('같은 판정 = get_entry(src/entries/read.ts) — 같은 번호 · 같은 워크스페이스로 같은 code · message 머리', async () => {
    const id = await handoff('r-same-rule');
    const viaGet = await call('get_entry', { entry_id: id, workspace: 'wb' });
    const viaAck = await call('ack_entry', { entry_id: id, by_agent_id: X });
    assert.equal(viaGet.error, 'entry_workspace_mismatch');
    assert.equal(viaAck.error, viaGet.error);
    assert.ok(!viaGet.message.includes(' wa'), `거절 글이 주인 워크스페이스 이름을 알려 준다(audit #3780 C1-6): ${viaGet.message}`);
    assert.ok(
      String(viaAck.message).startsWith(String(viaGet.message)),
      `${viaAck.message} / ${viaGet.message}`,
    );
  });

  test('이미 acked 인 남의 엔트리도 mismatch — 상태("already")를 흘리지 않는다', async () => {
    const id = await handoff('r-acked');
    assert.equal((await call('ack_entry', { entry_id: id, by_agent_id: B })).status, 'acked');
    const out = await call('ack_entry', { entry_id: id, by_agent_id: X });
    assert.equal(out.error, 'entry_workspace_mismatch', JSON.stringify(out));
    assert.equal(out.already, undefined);
  });

  test('⭐ 지운 에이전트의 ack = agent_deleted(create_entry 와 같은 말) · 상태 그대로', async () => {
    const id = await handoff('r-deleted');
    const out = await call('ack_entry', { entry_id: id, by_agent_id: Z });
    assert.equal(out.error, 'agent_deleted', JSON.stringify(out));
    assert.deepEqual(rowOf(id), { status: 'active', acked_at: null, acked_by: null });
  });

  test('없는 번호는 예전처럼 entry_not_found 가 먼저(에이전트도 없을 때) · 있는 번호 + 없는 에이전트 = agent_not_found', async () => {
    const none = await call('ack_entry', { entry_id: 999_999, by_agent_id: 'no-such-agent' });
    assert.equal(none.error, 'entry_not_found');
    const id = await handoff('r-noagent');
    const noAgent = await call('ack_entry', { entry_id: id, by_agent_id: 'no-such-agent' });
    assert.equal(noAgent.error, 'agent_not_found');
    assert.equal(rowOf(id).status, 'active');
  });

  test('같은 워크스페이스 인수는 예전 그대로 — acked + 본문 응답 · 두 번째는 already', async () => {
    const id = await handoff('r-ok');
    const out = await call('ack_entry', { entry_id: id, by_agent_id: B });
    assert.equal(out.status, 'acked');
    assert.equal(out.acked_by, B);
    assert.match(String(out.summary), /인계 본문/);
    const again = await call('ack_entry', { entry_id: id, by_agent_id: B });
    assert.equal(again.already, true);
    assert.equal(again.status, 'acked');
  });

  test('거절은 툴 오류(isError) — 응답 모양은 다른 거절과 같다({error, message})', async () => {
    const id = await handoff('r-shape');
    const r = await handlers.ack_entry({ entry_id: id, by_agent_id: X });
    assert.equal((r as { isError?: boolean }).isError, true);
    assert.deepEqual(Object.keys(JSON.parse(r.content[0].text)).sort(), ['error', 'message']);
  });
});

describe('② create_entry — 작성자의 워크스페이스에만', () => {
  test('⭐ 다른 워크스페이스 에이전트가 wa 에 쓰면 agent_not_in_workspace · 쓰기 0', async () => {
    const before = countEntries();
    const out = await call('create_entry', {
      workspace: 'wa',
      kind: 'handoff',
      from_agent_id: X,
      to_role: 'r-foreign',
      summary: '남의 워크스페이스에 쓰는 인계',
    });
    assert.equal(out.error, 'agent_not_in_workspace', JSON.stringify(out));
    assert.equal(countEntries(), before, '남의 워크스페이스에 엔트리가 생겼다');
    assert.equal((await call('get_latest', { workspace: 'wa', role: 'r-foreign' })).found, false);
  });

  test('⭐ 없는 워크스페이스 = workspace_not_found(FK 원문 예외 대신) · 쓰기 0', async () => {
    const before = countEntries();
    const out = await call('create_entry', {
      workspace: 'no-such-ws',
      kind: 'report',
      from_agent_id: A,
      to_role: 'r-nows',
      summary: '없는 워크스페이스',
    });
    assert.equal(out.error, 'workspace_not_found', JSON.stringify(out));
    assert.equal(countEntries(), before);
  });

  test('지운 작성자 · 없는 작성자는 예전 그대로(agent_deleted · agent_not_found 가 먼저)', async () => {
    const del = await call('create_entry', {
      workspace: 'wb',
      kind: 'handoff',
      from_agent_id: Z,
      to_role: 'r',
      summary: 's',
    });
    assert.equal(del.error, 'agent_deleted');
    const none = await call('create_entry', {
      workspace: 'no-such-ws',
      kind: 'handoff',
      from_agent_id: 'nobody',
      to_role: 'r',
      summary: 's',
    });
    assert.equal(none.error, 'agent_not_found');
  });

  test('같은 워크스페이스 작성 · 정정은 예전 그대로', async () => {
    const first = await handoff('r-chain');
    const second = await call('create_entry', {
      workspace: 'wa',
      kind: 'handoff',
      from_agent_id: B,
      to_role: 'r-chain',
      summary: '정정',
      supersedes: first,
    });
    assert.ok(second.entry_id, JSON.stringify(second));
    assert.equal(second.supersedes_id, first);
    assert.equal(rowOf(first).status, 'superseded');
  });
});
