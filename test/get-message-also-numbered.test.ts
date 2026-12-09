// get_message 번호 겹침 힌트(리포트 #2211 중-10 · 11-13) — 번호는 메시지 · 리포트 · 엔트리가 따로 매겨 "#N" 이 셋 다일 수 있다.
// 리포트 · 엔트리 번호를 메시지 번호로 넣으면 관계없는 옛 메시지가 **조용히** 왔다 → 그 번호가 **이 워크스페이스**의 리포트 · 엔트리이기도
// 하면 also_numbered[{kind, open}] 를 싣는다.
// 지키는 것: ① 성공 · 거절(mismatch · 없음) 모두 · open 은 붙여 넣으면 열린다 ② ⛔ 남의 워크스페이스 리포트 · 엔트리는 흘리지 않는다
//   ③ 해당 없으면 칸이 없다(옛 응답과 같은 칸 · 같은 순서) ④ 긴 본문을 창으로 줄일 때도 힌트는 남고 응답은 한도 안
//   ⑤ 허브 알림에 답하면 주는 안내 get_message(…) 에 workspace(받는 쪽 자기 것)가 있어 그대로 부르면 열린다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { db, sqlite } from '../src/db';
import { deliverSystem, MACHINES_SENDER } from '../src/messaging/system';
import { REPORT_SAFE_CHARS } from '../src/reports/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReplyMessage } from '../src/tools/reply-message';
import { registerGetMessage } from '../src/tools/get-message';
import { registerGetReport } from '../src/tools/report';
import { registerGetEntry } from '../src/tools/entries';
import { makeToolHarness } from './helpers';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerSendMessage,
  registerReplyMessage,
  registerGetMessage,
  registerGetReport,
  registerGetEntry,
]);
const A1 = 'gna-p-a1';
const A2 = 'gna-p-a2';
const B1 = 'gnb-p-b1';
const B2 = 'gnb-p-b2';
/** 옛 응답의 칸 · 순서(성공) — 해당 없으면 이것 그대로 */
const KEYS = [
  'msg_id',
  'from',
  'from_workspace',
  'is_direct',
  'type',
  'ref_msg_id',
  'created_at',
  'created_at_local',
  'targets',
  'content',
  'content_size',
  'offset',
  'next_offset',
];

const report = (id: number, ws: string) =>
  sqlite
    .prepare(
      "INSERT INTO reports (id, workspace_id, template, title, data) VALUES (?, ?, 'design-report', ?, '{\"blocks\":[]}')",
    )
    .run(id, ws, `리포트 ${id}`);
const entry = (id: number, ws: string) =>
  sqlite
    .prepare(
      "INSERT INTO entries (id, workspace_id, kind, to_role, summary) VALUES (?, ?, 'handoff', 'maintainer', ?)",
    )
    .run(id, ws, `엔트리 ${id}`);
const send = async (ws: string, from: string, to: string, content = '본문') =>
  (await call('send_message', { workspace: ws, from_agent_id: from, targets: [to], content }))
    .msg_id as number;
/** 붙여 넣으면 열린다 — open 글을 툴 이름 · 인자로 */
async function openCall(open: string) {
  const m = /^(get_report|get_entry)\((.*)\)$/.exec(open);
  assert.ok(m, open);
  const args = Object.fromEntries(
    m[2].split(', ').map((kv) => {
      const [k, v] = kv.split('=');
      return [k, v.startsWith('"') ? JSON.parse(v) : Number(v)];
    }),
  );
  return call(m[1], args);
}

before(async () => {
  for (const [ws, l] of [
    ['gna', 'a1'],
    ['gna', 'a2'],
    ['gnb', 'b1'],
    ['gnb', 'b2'],
  ])
    await call('register_agent', { workspace: ws, project: 'p', laptop: l });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('also_numbered — 이 워크스페이스의 리포트 · 엔트리이기도 하면', () => {
  test('⭐ ① 성공 응답 — 리포트 · 엔트리 둘 다 · open 은 붙여 넣으면 그것이 열린다 · 메시지 칸은 그대로', async () => {
    const id = await send('gna', A1, A2, '관계없는 옛 메시지');
    report(id, 'gna');
    entry(id, 'gna');
    const g = await call('get_message', { msg_id: id, workspace: 'gna' });
    assert.equal(g.content, '관계없는 옛 메시지', '메시지는 그대로 준다(번호의 주인은 메시지 표)');
    assert.deepEqual(g.also_numbered, [
      { kind: 'report', open: `get_report(id=${id})` },
      { kind: 'entry', open: `get_entry(entry_id=${id}, workspace="gna")` },
    ]);
    assert.deepEqual(Object.keys(g), [...KEYS, 'also_numbered'], '힌트는 끝에 · 옛 칸 순서 그대로');
    const r = await openCall(g.also_numbered[0].open);
    assert.equal(r.id, id);
    assert.equal(r.title, `리포트 ${id}`);
    const e = await openCall(g.also_numbered[1].open);
    assert.equal(e.entry_id ?? e.id, id);
    assert.equal(e.summary, `엔트리 ${id}`);
  });

  test('⭐ ② 남의 워크스페이스 리포트 · 엔트리는 흘리지 않는다 — 칸 없음', async () => {
    const id = await send('gna', A1, A2);
    report(id, 'gnb');
    entry(id, 'gnb');
    const g = await call('get_message', { msg_id: id, workspace: 'gna' });
    assert.deepEqual(Object.keys(g), KEYS);
  });

  test('⭐ ③ 거절(message_workspace_mismatch)에도 — 이 워크스페이스의 리포트를 찾던 호출이 남의 메시지 번호에 걸렸다', async () => {
    const id = await send('gnb', B1, B2, '남의 메시지');
    report(id, 'gna');
    const g = await call('get_message', { msg_id: id, workspace: 'gna' });
    assert.equal(g.error, 'message_workspace_mismatch');
    assert.deepEqual(g.also_numbered, [{ kind: 'report', open: `get_report(id=${id})` }]);
    assert.ok(!JSON.stringify(g).includes('남의 메시지'), '본문은 여전히 안 준다');
    assert.ok(!g.message.includes('gnb'), `거절 글이 주인 워크스페이스 이름을 알려 준다(audit #3780 C1-6): ${g.message}`);
    // 그 워크스페이스(gnb)에서 부르면 리포트가 gna 것이라 힌트가 없다(격리)
    const own = await call('get_message', { msg_id: id, workspace: 'gnb' });
    assert.equal(own.content, '남의 메시지');
    assert.equal(own.also_numbered, undefined);
  });

  test('④ 없는 번호(message_not_found)에도 — 리포트 · 엔트리 번호가 메시지 번호보다 앞서 있을 때', async () => {
    const id = 9_000_001;
    entry(id, 'gna');
    const g = await call('get_message', { msg_id: id, workspace: 'gna' });
    assert.equal(g.error, 'message_not_found');
    assert.deepEqual(g.also_numbered, [
      { kind: 'entry', open: `get_entry(entry_id=${id}, workspace="gna")` },
    ]);
    const none = await call('get_message', { msg_id: id + 1, workspace: 'gna' });
    assert.deepEqual(Object.keys(none), ['error', 'message'], '해당 없으면 옛 거절 그대로');
  });

  test('⭐ ⑤ 해당 없으면 칸이 없다 — 옛 응답과 같은 칸 · 같은 순서(성공 · mismatch)', async () => {
    const id = await send('gna', A1, A2);
    assert.deepEqual(
      Object.keys(await call('get_message', { msg_id: id, workspace: 'gna' })),
      KEYS,
    );
    assert.deepEqual(Object.keys(await call('get_message', { msg_id: id, workspace: 'gnb' })), [
      'error',
      'message',
    ]);
  });

  test('⑥ 긴 본문을 창으로 줄여도 힌트는 남고 응답은 한도 안', async () => {
    const id = await send('gna', A1, A2, 'ㄱ'.repeat(REPORT_SAFE_CHARS + 5_000));
    report(id, 'gna');
    const raw = (await handlers.get_message({ msg_id: id, workspace: 'gna', max_chars: 100_000 }))
      .content[0].text as string;
    assert.ok(raw.length <= REPORT_SAFE_CHARS, `${raw.length}`);
    const g = JSON.parse(raw);
    assert.equal(g.too_large, true);
    assert.deepEqual(g.also_numbered, [{ kind: 'report', open: `get_report(id=${id})` }]);
  });
});

describe('허브 알림에 답하면 — 안내의 get_message 를 그대로 부르면 열린다', () => {
  test('⭐ ⑦ get_message(msg_id=N, workspace="<받은 쪽 자기 워크스페이스>") — 옛 안내는 workspace 가 없어 그대로 부르면 거절됐다', async () => {
    const n = db.transaction(
      (tx) =>
        deliverSystem(
          tx,
          {
            sender: MACHINES_SENDER,
            to: A1,
            title: '잠금이 만료됐습니다',
            body: '시험',
            todo: '다시 잡으세요',
          },
          new Date().toISOString(),
        ),
      { behavior: 'immediate' },
    );
    assert.ok(n);
    const r = await call('reply_message', {
      ref_msg_id: n,
      from_agent_id: A1,
      targets: [A2],
      content: '확인',
    });
    assert.equal(r.error, 'system_message_no_reply');
    const m = /get_message\(msg_id=(\d+), workspace="([^"]+)"\)/.exec(r.message);
    assert.ok(m, r.message);
    const g = await call('get_message', { msg_id: Number(m[1]), workspace: m[2] });
    assert.equal(g.from, MACHINES_SENDER);
    assert.match(g.content, /할 일: 다시 잡으세요/);
  });
});
