// search_hub 의 메시지 · 엔트리(④ 3단계) — **격리 규칙**을 고정한다(소유자 10-19 · 설계 ④ 리뷰 5):
//   ① 메시지는 scope 와 상관없이 부른 쪽 워크스페이스 것만 — 그 워크스페이스 메시지 + 그곳이 오간 DM · 남의 메시지는 scope=all 이어도 안 나오고
//      other_workspaces 수에도 안 들어간다 · workspace 없이 부르면 메시지는 찾지 않는다(searched 에 없음) · 허브 알림은 없다
//   ② 엔트리는 컨텍스트 · 리포트와 같다 — scope=workspace 면 그곳 + 남은 수만 · scope=all 이면 전역
//   ③ open = 붙여 넣으면 열리는 호출 — get_message(msg_id, workspace) · get_entry(entry_id, workspace) — 실제로 연다
//   ④ searched · not_indexed — 메시지 · 엔트리가 찾은 곳에 · 안 찾은 곳은 feature_guides · tech
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db';
import { agents, projects, workspaces } from '../src/db/schema';
import { deliverMessage } from '../src/messaging/deliver';
import { deliverDirect } from '../src/messaging/direct';
import { TOOLS_SENDER, deliverSystem } from '../src/messaging/system';
import { NOT_INDEXED, searchHub } from '../src/search/store';
import { registerCreateEntry, registerGetEntry } from '../src/tools/entries';
import { registerGetMessage } from '../src/tools/get-message';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerCreateEntry, registerGetEntry, registerGetMessage]);
const ids: Record<string, number> = {};
const kinds = (q: string, opts: Parameters<typeof searchHub>[1]) =>
  searchHub(q, { limit: 50, ...opts }).hits.map((h) => `${h.kind}:${h.workspace}:${h.doc_id}`).sort();

test('준비 — 세 워크스페이스 · 메시지 · DM · 허브 알림 · 엔트리', async () => {
  db.insert(workspaces).values([{ id: 'sms-a', name: 'a' }, { id: 'sms-b', name: 'b' }, { id: 'sms-c', name: 'c' }]).run();
  db.insert(projects).values(['a', 'b', 'c'].map((x) => ({ id: `sms-p${x}`, workspaceId: `sms-${x}`, name: 'p' }))).run();
  db.insert(agents).values([
    { id: 'sms-a1', projectId: 'sms-pa', workspaceId: 'sms-a', status: 'online' },
    { id: 'sms-a2', projectId: 'sms-pa', workspaceId: 'sms-a', status: 'online' },
    { id: 'sms-b1', projectId: 'sms-pb', workspaceId: 'sms-b', status: 'online' },
    { id: 'sms-c1', projectId: 'sms-pc', workspaceId: 'sms-c', status: 'online' },
  ]).run();
  const m = deliverMessage({ fromAgentId: 'sms-a1', workspace: 'sms-a', content: 'cargotree 대신 메타데이터 — 워크스페이스 메시지', type: 'notify', targets: ['sms-a2'] });
  const d = deliverDirect({ fromAgentId: 'sms-a1', content: 'cargotree DM a→b', type: 'notify', targets: ['sms-b1'] });
  assert.ok(m.ok && d.ok);
  ids.m = m.ok ? m.msgId : 0;
  ids.d = d.ok ? d.msgId : 0;
  ids.sys = db.transaction((tx) => deliverSystem(tx, { sender: TOOLS_SENDER, to: 'sms-c1', title: 'cargotree 알림', body: 'cargotree', todo: '할 일' }, new Date().toISOString()), { behavior: 'immediate' }) as number;
  const e = await call('create_entry', { workspace: 'sms-a', kind: 'handoff', from_agent_id: 'sms-a1', to_role: 'maintainer', summary: 'cargotree 결정 인계' });
  ids.e = e.entry_id;
});

test('① 메시지 — 부른 쪽 워크스페이스 것만(scope 와 상관없이) · DM 은 두 곳 · 허브 알림 없음', () => {
  assert.deepEqual(kinds('cargotree', { workspace: 'sms-a' }), [`entry:sms-a:${ids.e}`, `message:sms-a:${ids.d}`, `message:sms-a:${ids.m}`].sort());
  assert.deepEqual(kinds('cargotree', { workspace: 'sms-b', scope: 'all' }), [`entry:sms-a:${ids.e}`, `message:sms-b:${ids.d}`], 'b 는 받은 DM 만 · a 의 워크스페이스 메시지는 scope=all 이어도 없다');
  assert.deepEqual(kinds('cargotree', { workspace: 'sms-c', scope: 'all' }), [`entry:sms-a:${ids.e}`], 'c 는 메시지 0(허브 알림은 색인 안 됨)');
  assert.deepEqual(kinds('cargotree', {}), [`entry:sms-a:${ids.e}`], 'workspace 없이 부르면 메시지는 찾지 않는다');
});

test('① other_workspaces 는 메시지를 세지 않는다 · total 도 같은 규칙', () => {
  const c = searchHub('cargotree', { workspace: 'sms-c', limit: 50 });
  assert.deepEqual([c.total, c.hits.length], [0, 0]);
  assert.deepEqual(c.other_workspaces, [{ workspace: 'sms-a', hits: 1 }], 'a 의 엔트리 하나만 — a 의 메시지 · b 의 DM 청크는 세지 않는다');
  const b = searchHub('cargotree', { workspace: 'sms-b', scope: 'all', limit: 50 });
  assert.equal(b.total, b.hits.length);
});

test('② 엔트리 — 컨텍스트 · 리포트와 같은 규칙', () => {
  assert.deepEqual(kinds('cargotree', { workspace: 'sms-b' }), [`message:sms-b:${ids.d}`], 'scope=workspace 면 b 것만(엔트리는 남의 수로)');
  assert.deepEqual(searchHub('cargotree', { workspace: 'sms-b' }).other_workspaces, [{ workspace: 'sms-a', hits: 1 }]);
});

test('③ open — 붙여 넣으면 열린다(get_message · get_entry)', async () => {
  const hits = searchHub('cargotree', { workspace: 'sms-b', scope: 'all', limit: 50 }).hits;
  const dm = hits.find((h) => h.kind === 'message')!;
  assert.equal(dm.open, `get_message(msg_id=${ids.d}, workspace="sms-b")`);
  const got = await call('get_message', { msg_id: ids.d, workspace: 'sms-b' });
  assert.equal(got.msg_id ?? got.id, ids.d, JSON.stringify(got).slice(0, 200));
  const en = hits.find((h) => h.kind === 'entry')!;
  assert.equal(en.open, `get_entry(entry_id=${ids.e}, workspace="sms-a")`);
  const ge = await call('get_entry', { entry_id: ids.e, workspace: 'sms-a' });
  assert.equal(ge.entry_id, ids.e);
});

test('④ searched · not_indexed', () => {
  const r = searchHub('cargotree', { workspace: 'sms-a' });
  assert.deepEqual(r.searched, ['context', 'reports', 'messages', 'entries']);
  assert.deepEqual(r.not_indexed, ['feature_guides', 'tech']);
  assert.deepEqual([...NOT_INDEXED], ['feature_guides', 'tech']);
  assert.deepEqual(searchHub('cargotree', {}).searched, ['context', 'reports', 'entries']);
});
