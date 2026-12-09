// 메시지 · 엔트리 색인 쓰기 훅(④ 2단계) — 계약을 고정한다:
//   ① 워크스페이스 메시지(deliverMessage) → 그 워크스페이스에 바로 색인 · 번호 = msgId
//   ② DM(deliverDirect) → 보낸 쪽 + 받는 쪽 워크스페이스마다
//   ③ 허브 알림(deliverSystem)은 색인하지 않는다
//   ④ create_entry → 그 워크스페이스에 칸마다
//   ⑤ 훅은 각 쓰기 트랜잭션 **안**(소스 관문 — 본문과 색인이 같이 커밋 · 같이 롤백)
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { db, sqlite } from '../src/db';
import { agents, projects, workspaces } from '../src/db/schema';
import { deliverMessage } from '../src/messaging/deliver';
import { deliverDirect } from '../src/messaging/direct';
import { TOOLS_SENDER, deliverSystem } from '../src/messaging/system';
import { registerCreateEntry } from '../src/tools/entries';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerCreateEntry]);
const where = (kind: string, ref: string) =>
  (sqlite.prepare('SELECT DISTINCT workspace_id AS ws FROM search_chunks WHERE kind = ? AND ref = ? ORDER BY ws').all(kind, ref) as Array<{ ws: string }>).map((r) => r.ws);
const hits = (q: string) =>
  (sqlite.prepare('SELECT DISTINCT c.kind, c.workspace_id AS ws, c.ref FROM search_fts f JOIN search_chunks c ON c.id = f.rowid WHERE search_fts MATCH ? ORDER BY ws').all(q) as Array<{ kind: string; ws: string; ref: string }>);

test('준비', () => {
  db.insert(workspaces).values([{ id: 'smh-a', name: 'a' }, { id: 'smh-b', name: 'b' }]).run();
  db.insert(projects).values([{ id: 'smh-pa', workspaceId: 'smh-a', name: 'p' }, { id: 'smh-pb', workspaceId: 'smh-b', name: 'p' }]).run();
  db.insert(agents).values([
    { id: 'smh-a1', projectId: 'smh-pa', workspaceId: 'smh-a', status: 'online' },
    { id: 'smh-a2', projectId: 'smh-pa', workspaceId: 'smh-a', status: 'online' },
    { id: 'smh-b1', projectId: 'smh-pb', workspaceId: 'smh-b', status: 'online' },
  ]).run();
});

test('① 워크스페이스 메시지 → 그 워크스페이스에 바로', () => {
  const r = deliverMessage({ fromAgentId: 'smh-a1', workspace: 'smh-a', content: '보내기 훅 hookalpha 확인', type: 'notify', targets: ['smh-a2'] });
  assert.ok(r.ok);
  assert.deepEqual(where('message', `#${r.ok && r.msgId}`), ['smh-a']);
  assert.deepEqual(hits('hookalpha'), [{ kind: 'message', ws: 'smh-a', ref: `#${r.ok && r.msgId}` }]);
});

test('② DM → 보낸 쪽 + 받는 쪽 워크스페이스', () => {
  const r = deliverDirect({ fromAgentId: 'smh-a1', content: 'DM 훅 hookbeta 확인', type: 'notify', targets: ['smh-b1'] });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(where('message', `#${r.ok && r.msgId}`), ['smh-a', 'smh-b']);
});

test('③ 허브 알림은 색인하지 않는다', () => {
  const id = db.transaction((tx) => deliverSystem(tx, { sender: TOOLS_SENDER, to: 'smh-a1', title: '허브 알림 hookgamma', body: '본문 hookgamma', todo: '할 일' }, new Date().toISOString()), { behavior: 'immediate' });
  assert.ok(typeof id === 'number');
  assert.deepEqual(where('message', `#${id}`), []);
  assert.deepEqual(hits('hookgamma'), []);
});

test('④ create_entry → 그 워크스페이스에 칸마다', async () => {
  const r = await call('create_entry', { workspace: 'smh-a', kind: 'handoff', from_agent_id: 'smh-a1', to_role: 'maintainer', summary: '인계 hookdelta', decided: ['결정 hookepsilon'] });
  assert.ok(r.entry_id, JSON.stringify(r));
  assert.deepEqual(where('entry', `#${r.entry_id}`), ['smh-a']);
  assert.deepEqual(hits('hookepsilon').map((h) => [h.kind, h.ws]), [['entry', 'smh-a']]);
});

test('⑤ 훅은 각 쓰기 트랜잭션 안에 있다(소스)', () => {
  for (const [file, hook] of [['src/messaging/deliver.ts', 'indexMessage('], ['src/messaging/direct.ts', 'indexMessage('], ['src/tools/entries.ts', 'indexEntry(']] as const) {
    const src = readFileSync(join(__dirname, '..', file), 'utf8');
    const start = src.indexOf('db.transaction(');
    const end = src.indexOf("behavior: 'immediate'", start);
    const at = src.indexOf(hook); // import 줄은 `indexMessage }` 꼴이라 걸리지 않는다 — 부르는 자리만
    assert.ok(start > 0 && end > start, `${file}: 트랜잭션을 못 찾음`);
    assert.ok(at > start && at < end, `${file}: ${hook} 가 트랜잭션 밖(${at} ∉ ${start}~${end})`);
  }
});
