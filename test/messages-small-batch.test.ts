// 메시지 작은 묶음(2026-10-10 · team_a 에이전트 요청 검토 → 소유자 "작은 묶음 먼저"):
//   ② get_message — 번호로 한 건 · 읽음 처리 없음 · 워크스페이스 격리 · 창
//   ③ require_no_unread — 안 읽은 게 있으면 보내지 않음(아무것도 안 씀) · 세 보내기 툴 모두
//   ⑥a created_at_local — UTC 정본은 그대로 · 현지 시각 칸 덧붙임
//   ⑥b reply_message — 다른 워크스페이스에서 받은 DM 에 답하면 DM 으로(그동안은 반드시 sender_not_found)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { localIso, normalizeTs, utcOffset } from '../src/util/local-time';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerSendDirectMessage } from '../src/tools/send-direct-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { registerGetMessage } from '../src/tools/get-message';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSendMessage,
  registerReplyMessage,
  registerSendDirectMessage,
  registerReadMessages,
  registerGetMessage,
]);

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const one = <T>(sql: string, ...p: unknown[]) => sqlite.prepare(sql).get(...p) as T;
const msgCount = () => one<{ n: number }>('SELECT COUNT(*) n FROM messages').n;
const statusOf = (msgId: number, to: string) =>
  one<{ status: string }>(
    'SELECT status FROM message_targets WHERE message_id = ? AND to_agent_id = ?',
    msgId,
    to,
  )?.status;

// 에이전트: 워크스페이스 wa(a1·a2·a3) · wb(b1)
const A1 = 'wa-p-a1';
const A2 = 'wa-p-a2';
const A3 = 'wa-p-a3';
const B1 = 'wb-p-b1';
before(async () => {
  for (const [ws, laptop] of [
    ['wa', 'a1'],
    ['wa', 'a2'],
    ['wa', 'a3'],
    ['wb', 'b1'],
  ]) {
    const r = await call('register_agent', { workspace: ws, project: 'p', laptop });
    assert.ok(!r.error, `셋업: ${JSON.stringify(r)}`);
  }
});

describe('⑥a 현지 시각 칸', () => {
  test('같은 순간 · 오프셋을 싣는다 · 못 읽으면 null · SQLite 꼴도', () => {
    const iso = '2026-10-10T06:28:02.045Z';
    const local = localIso(iso)!;
    assert.match(local, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    assert.equal(Date.parse(local), Date.parse(iso), '같은 순간이어야 한다');
    assert.ok(local.endsWith(utcOffset(Date.parse(iso))));
    assert.equal(localIso(null), null);
    assert.equal(localIso('엉뚱한 값'), null, '못 읽는 값을 지어내지 않는다');
    assert.equal(
      Date.parse(localIso('2026-10-10 06:28:02')!),
      Date.parse('2026-10-10T06:28:02Z'),
      'SQLite UTC 꼴',
    );
    assert.equal(normalizeTs('2026-10-10 06:28:02'), '2026-10-10T06:28:02Z');
  });

  test('read_messages 두 모드 모두 created_at(UTC 그대로) + created_at_local', async () => {
    const s = await call('send_message', {
      workspace: 'wa',
      from_agent_id: A1,
      targets: [A3],
      content: '시각 확인',
    });
    const hist = await call('read_messages', { agent_id: A3, last_n: 1 });
    const h = hist.messages[0];
    assert.equal(h.msg_id, s.msg_id);
    assert.match(h.created_at, /Z$/, '정본은 UTC 그대로');
    assert.equal(h.created_at_local, localIso(h.created_at));
    const pend = await call('read_messages', { agent_id: A3 });
    const p = pend.messages.find((m: { msg_id: number }) => m.msg_id === s.msg_id);
    assert.equal(p.created_at_local, localIso(p.created_at));
  });
});

describe('② get_message — 번호로 한 건', () => {
  let id = 0;
  before(async () => {
    id = (
      await call('send_message', {
        workspace: 'wa',
        from_agent_id: A1,
        targets: [A2, A3],
        content: '본문 #1',
      })
    ).msg_id;
  });

  test('본문·대상별 상태를 주고 읽음 처리하지 않는다', async () => {
    const g = await call('get_message', { msg_id: id, workspace: 'wa' });
    assert.equal(g.content, '본문 #1');
    assert.equal(g.from, A1);
    assert.equal(g.is_direct, false);
    assert.equal(g.created_at_local, localIso(g.created_at));
    assert.deepEqual(
      g.targets.map((t: { agent_id: string; status: string }) => [t.agent_id, t.status]).sort(),
      [
        [A2, 'pending'],
        [A3, 'pending'],
      ],
    );
    assert.equal(g.content_size, 5);
    assert.equal(g.next_offset, null);
    assert.equal(statusOf(id, A2), 'pending', '읽음 처리하지 않는다');
    assert.equal(statusOf(id, A3), 'pending');
  });

  test('워크스페이스 격리 · 없는 번호', async () => {
    assert.equal(
      (await call('get_message', { msg_id: id, workspace: 'wb' })).error,
      'message_workspace_mismatch',
    );
    assert.equal(
      (await call('get_message', { msg_id: 99_999_999, workspace: 'wa' })).error,
      'message_not_found',
    );
  });

  test('DM 은 받는 쪽 워크스페이스에서도 열린다 · 남의 워크스페이스에선 안 열린다', async () => {
    const dm = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1],
      content: 'DM 본문',
    });
    assert.equal(
      (await call('get_message', { msg_id: dm.msg_id, workspace: 'wb' })).content,
      'DM 본문',
    );
    assert.equal(
      (await call('get_message', { msg_id: dm.msg_id, workspace: 'wa' })).content,
      'DM 본문',
    );
    assert.equal(
      (await call('get_message', { msg_id: dm.msg_id, workspace: 'wz' })).error,
      'message_workspace_mismatch',
    );
  });

  test('긴 본문은 창으로 — next_offset 으로 이어 읽으면 원문과 같다', async () => {
    const body = 'ㄱ'.repeat(25_000) + '끝';
    const m = (
      await call('send_message', {
        workspace: 'wa',
        from_agent_id: A1,
        targets: [A2],
        content: body,
      })
    ).msg_id;
    const first = await call('get_message', { msg_id: m, workspace: 'wa' });
    assert.equal(first.content_size, body.length);
    assert.equal(first.content.length, 20_000);
    assert.equal(first.next_offset, 20_000);
    const rest = await call('get_message', {
      msg_id: m,
      workspace: 'wa',
      offset: first.next_offset,
    });
    assert.equal(rest.next_offset, null);
    assert.equal(first.content + rest.content, body);
  });
});

describe('③ require_no_unread — 안 읽은 게 있으면 보내지 않는다', () => {
  test('세 보내기 툴 모두 거절 · 아무것도 쓰지 않는다(메시지 수·last_seen 그대로) · 끄면 예전대로', async () => {
    // A2 앞으로 미읽을 만든다
    const ref = (
      await call('send_message', {
        workspace: 'wa',
        from_agent_id: A1,
        targets: [A2],
        content: '먼저 온 것',
      })
    ).msg_id;
    const seen = () => one<{ s: string }>('SELECT last_seen s FROM agents WHERE id = ?', A2).s;
    const before = msgCount();
    const seenBefore = seen();
    const calls: [string, Record<string, unknown>][] = [
      [
        'send_message',
        {
          workspace: 'wa',
          from_agent_id: A2,
          targets: [A1],
          content: 'x',
          require_no_unread: true,
        },
      ],
      [
        'reply_message',
        {
          ref_msg_id: ref,
          from_agent_id: A2,
          targets: [A1],
          content: 'x',
          require_no_unread: true,
        },
      ],
      [
        'send_direct_message',
        { from_agent_id: A2, targets: [B1], content: 'x', require_no_unread: true },
      ],
    ];
    for (const [tool, args] of calls) {
      const r = await call(tool, args);
      assert.equal(r.error, 'unread_pending', tool);
      assert.ok(r.pending >= 1, tool);
      assert.equal(typeof r.latest_msg_id, 'number', tool);
    }
    assert.equal(msgCount(), before, '거절은 메시지를 쓰지 않는다');
    assert.equal(seen(), seenBefore, '거절은 touchAgent 도 하지 않는다');

    // 끄면(생략) 예전처럼 보낸다
    assert.ok(
      (
        await call('send_message', {
          workspace: 'wa',
          from_agent_id: A2,
          targets: [A1],
          content: '꺼짐',
        })
      ).msg_id,
    );
    // 다 읽으면 켜도 보낸다
    await call('read_messages', { agent_id: A2 });
    assert.ok(
      (
        await call('send_message', {
          workspace: 'wa',
          from_agent_id: A2,
          targets: [A1],
          content: '읽은 뒤',
          require_no_unread: true,
        })
      ).msg_id,
    );
  });

  test('없는 발신자는 미읽 검사로 가리지 않고 늘 하던 오류를 낸다', async () => {
    const r = await call('send_message', {
      workspace: 'wa',
      from_agent_id: 'wa-p-nobody',
      targets: [A1],
      content: 'x',
      require_no_unread: true,
    });
    assert.equal(r.error, 'sender_not_found');
  });
});

describe('⑥b reply_message — 다른 워크스페이스에서 받은 DM 에 답하기', () => {
  test('⭐ 받은 쪽이 답하면 DM 으로 · ref_msg_id 가 남는다 · 원 발신자가 받는다', async () => {
    const dm = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1],
      content: '질문 DM',
    });
    const r = await call('reply_message', {
      ref_msg_id: dm.msg_id,
      from_agent_id: B1,
      targets: [A1],
      content: '답 DM',
    });
    assert.ok(!r.error, JSON.stringify(r));
    assert.equal(r.is_direct, true);
    assert.equal(r.cross_workspace, true);
    assert.equal(r.workspace, 'wb', '기록 워크스페이스 = 답한 쪽(DM 규칙)');
    const row = one<{ ref: number; d: number }>(
      'SELECT ref_msg_id ref, is_direct d FROM messages WHERE id = ?',
      r.msg_id,
    );
    assert.deepEqual([row.ref, row.d], [dm.msg_id, 1]);
    const got = await call('read_messages', { agent_id: A1, last_n: 1 });
    assert.equal(got.messages[0].msg_id, r.msg_id);
    assert.equal(got.messages[0].ref_msg_id, dm.msg_id);
    assert.equal(
      one<{ n: number }>('SELECT COUNT(*) n FROM flow_edges WHERE message_id = ?', r.msg_id).n,
      0,
      'DM 은 flow_edge 를 만들지 않는다',
    );
  });

  test('원본을 받지도 보내지도 않은 다른 워크스페이스 에이전트는 거절', async () => {
    const r = await call('register_agent', { workspace: 'wb', project: 'p', laptop: 'b2' });
    assert.ok(!r.error);
    const dm = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1],
      content: 'b1 에게만',
    });
    const x = await call('reply_message', {
      ref_msg_id: dm.msg_id,
      from_agent_id: 'wb-p-b2',
      targets: [A1],
      content: '끼어들기',
    });
    assert.equal(x.error, 'ref_message_not_yours');
  });

  test('⭐ 내가 보낸 DM 에 이어 답해도 DM 으로(10-13 결함 — DM 은 보낸 쪽 워크스페이스로 저장돼 그동안 targets_not_found)', async () => {
    const dm = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1],
      content: '처음 DM',
    });
    assert.equal(
      one<{ w: string }>('SELECT workspace_id w FROM messages WHERE id = ?', dm.msg_id).w,
      'wa',
      '전제: DM 은 보낸 쪽 워크스페이스로 저장된다',
    );
    const r = await call('reply_message', {
      ref_msg_id: dm.msg_id,
      from_agent_id: A1,
      targets: [B1],
      content: '이어서 정정',
    });
    assert.ok(!r.error, JSON.stringify(r));
    assert.equal(r.is_direct, true);
    assert.equal(r.cross_workspace, true);
    const got = await call('read_messages', { agent_id: B1, last_n: 1 });
    assert.equal(got.messages[0].msg_id, r.msg_id);
    assert.equal(got.messages[0].ref_msg_id, dm.msg_id);
  });

  test('같은 워크스페이스 동료라도 그 DM 을 보내거나 받지 않았으면 거절(격리 배달로 새지 않는다)', async () => {
    const dm = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1],
      content: 'a1 → b1 만',
    });
    const before = one<{ n: number }>('SELECT COUNT(*) n FROM messages').n;
    const x = await call('reply_message', {
      ref_msg_id: dm.msg_id,
      from_agent_id: A2,
      targets: [A1],
      content: '같은 ws 동료가 끼어들기',
    });
    assert.equal(x.error, 'ref_message_not_yours');
    assert.match(x.message, /DM/);
    assert.equal(one<{ n: number }>('SELECT COUNT(*) n FROM messages').n, before, '아무것도 안 쓴다');
  });

  test('같은 워크스페이스 답장은 예전 그대로 — 응답 칸·flow_edge replied 전이', async () => {
    const m = (
      await call('send_message', {
        workspace: 'wa',
        from_agent_id: A1,
        targets: [A2],
        content: '같은 ws',
      })
    ).msg_id;
    const r = await call('reply_message', {
      ref_msg_id: m,
      from_agent_id: A2,
      targets: [A1],
      content: '답',
      type: 'answer',
    }); // 하네스는 zod 기본값을 안 채운다
    assert.deepEqual(Object.keys(r), [
      'msg_id',
      'ref_msg_id',
      'from',
      'target_count',
      'type',
      'workspace',
    ]);
    assert.equal(r.workspace, 'wa');
    assert.equal(
      one<{ s: string }>('SELECT status s FROM flow_edges WHERE message_id = ?', m).s,
      'replied',
    );
  });

  test('send_direct_message 응답 모양은 그대로', async () => {
    const r = await call('send_direct_message', {
      from_agent_id: A1,
      targets: [B1, B1],
      content: '중복 대상',
      type: 'notify',
    });
    assert.deepEqual(Object.keys(r), [
      'msg_id',
      'from',
      'from_workspace',
      'target_count',
      'targets',
      'type',
      'is_direct',
      'cross_workspace',
      'note',
    ]);
    assert.equal(r.target_count, 1, '중복 제거');
    assert.deepEqual(r.targets, [{ id: B1, workspace: 'wb' }]);
    assert.equal(
      (await call('send_direct_message', { from_agent_id: A1, targets: [A1], content: 'x' })).error,
      'self_target',
    );
  });
});
