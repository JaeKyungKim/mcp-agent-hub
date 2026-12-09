// 검색 색인 되채우기(src/search/backfill.ts · A3) — 계약을 고정한다:
//   ① 원본에서 세운 색인 = 한 번 더 돌려도 같다(멱등) · 리포트는 name 별 최신본만
//   ② 망가진 색인(빠진 청크 · 원본에 없는 ref · 옛 판을 가리키는 리포트)을 고쳐 ① 과 같아진다 · 지운 고아 수를 알린다
//   ③ 짧은 트랜잭션 여러 개 — batch 개씩(리포트는 batch/10) · 가장 긴 트랜잭션 시간을 알린다(단계별도)
//   ④ kinds 로 고른 종류만 · rebuildFts 는 줄 때만
import './setup-testdb';

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

import { db, sqlite } from '../src/db';
import { agents, entries, messageTargets, messages, projects, reports, sharedContext, workspaces } from '../src/db/schema';
import { backfillSearchIndex } from '../src/search/backfill';

const ALL = new Set(['context', 'report', 'message', 'entry'] as const);
const snapshot = () =>
  (sqlite.prepare('SELECT kind, workspace_id AS ws, ref, item, doc_id AS doc, body FROM search_chunks').all() as Array<Record<string, string>>)
    .map((r) => JSON.stringify([r.kind, r.ws, r.ref, r.item, r.doc, r.body]))
    .sort();
const hits = (q: string) => (sqlite.prepare('SELECT COUNT(*) AS n FROM search_fts WHERE search_fts MATCH ?').get(q) as { n: number }).n;

before(() => {
  db.insert(workspaces).values({ id: 'sbf', name: 'sbf' }).run();
  db.insert(projects).values({ id: 'sbf-p', workspaceId: 'sbf', name: 'p' }).run();
  db.insert(agents).values([{ id: 'sbf-a', projectId: 'sbf-p', workspaceId: 'sbf', status: 'online' }, { id: 'sbf-b', projectId: 'sbf-p', workspaceId: 'sbf', status: 'online' }]).run();
  for (let k = 0; k < 5; k++) db.insert(sharedContext).values({ workspaceId: 'sbf', key: `key-${k}`, value: JSON.stringify({ note: `컨텍스트 값 ctxword${k}` }) }).run();
  // 같은 name 두 판(옛 판 oldword 는 색인에 없어야) + name 없는 리포트
  db.insert(reports).values({ workspaceId: 'sbf', name: 'plan', title: '계획', template: 'design-report', data: JSON.stringify({ blocks: [{ type: 'callout', kind: 'info', text: 'oldword 옛 판' }] }), createdAt: new Date().toISOString() }).run();
  db.insert(reports).values({ workspaceId: 'sbf', name: 'plan', title: '계획', template: 'design-report', data: JSON.stringify({ blocks: [{ type: 'callout', kind: 'info', text: 'newword 새 판' }] }), createdAt: new Date().toISOString() }).run();
  db.insert(reports).values({ workspaceId: 'sbf', name: null, title: '이름 없음', template: 'design-report', data: JSON.stringify({ blocks: [{ type: 'callout', kind: 'info', text: 'unnamedword' }] }), createdAt: new Date().toISOString() }).run();
  for (let k = 0; k < 3; k++) {
    const id = db.insert(messages).values({ fromAgentId: 'sbf-a', workspaceId: 'sbf', content: `메시지 msgword${k}`, type: 'notify', createdAt: new Date().toISOString() }).returning({ id: messages.id }).get().id;
    db.insert(messageTargets).values({ messageId: id, toAgentId: 'sbf-b', status: 'pending' }).run();
  }
  db.insert(entries).values({ workspaceId: 'sbf', kind: 'handoff', fromAgentId: 'sbf-a', toRole: 'r', summary: '인계 entryword', status: 'active', createdAt: new Date().toISOString() }).run();
});

let clean: string[] = [];

test('① 원본에서 세우기 · 멱등 · 리포트는 name 별 최신본만', () => {
  const r = backfillSearchIndex({ kinds: ALL });
  assert.deepEqual(r.docs, { context: 5, report: 2, message: 3, entry: 1 });
  clean = snapshot();
  assert.ok(hits('newword') > 0 && hits('oldword') === 0 && hits('unnamedword') > 0 && hits('msgword1') > 0 && hits('entryword') > 0);
  const again = backfillSearchIndex({ kinds: ALL });
  assert.deepEqual(snapshot(), clean);
  assert.deepEqual(again.orphans, { context: 0, report: 0 });
});

test('② 망가진 색인을 고친다 — 빠진 청크 · 원본에 없는 ref · 옛 판을 가리키는 리포트', () => {
  sqlite.prepare("DELETE FROM search_chunks WHERE kind = 'context' AND ref = 'key-2'").run();
  sqlite.prepare("DELETE FROM search_chunks WHERE kind = 'message' AND ref = (SELECT MIN(ref) FROM search_chunks WHERE kind = 'message')").run();
  const ins = sqlite.prepare('INSERT INTO search_chunks (kind, workspace_id, ref, item, doc_id, body) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('context', 'sbf', 'gone-key', '', null, 'goneword');
  ins.run('report', 'sbf', 'deleted-name', '', '999', 'goneword');
  ins.run('report', 'sbf', '#424242', '', '424242', 'goneword');
  assert.ok(hits('goneword') > 0);
  const r = backfillSearchIndex({ kinds: ALL });
  assert.deepEqual(snapshot(), clean);
  assert.deepEqual(r.orphans, { context: 1, report: 2 });
  assert.equal(hits('goneword'), 0, 'FTS 도 트리거로 같이 지워졌다');
});

test('③ 짧은 트랜잭션 — batch 개씩 · 리포트는 batch/10(최소 1) · 가장 긴 시간', () => {
  const r = backfillSearchIndex({ kinds: ALL, batch: 2 });
  // context 5 → 3 · report 2(batch 1) → 2 · message 3 → 2 · entry 1 → 1 · 고아 지우기(0 건이면 0)
  assert.equal(r.transactions, 3 + 2 + 2 + 1);
  assert.ok(r.maxTxMs >= 0 && r.maxTxMs < 5_000);
  assert.deepEqual(Object.keys(r.maxTxMsBy).sort(), ['context', 'entry', 'message', 'report']);
  assert.deepEqual(snapshot(), clean);
});

test('④ kinds 로 고른 것만 · rebuildFts 는 줄 때만', () => {
  sqlite.prepare("DELETE FROM search_chunks WHERE kind = 'entry'").run();
  sqlite.prepare("DELETE FROM search_chunks WHERE kind = 'context' AND ref = 'key-0'").run();
  const r = backfillSearchIndex({ kinds: new Set(['entry']) });
  assert.deepEqual(r.docs, { entry: 1 });
  assert.equal(r.rebuiltFts, false);
  assert.ok(hits('entryword') > 0);
  assert.equal(hits('ctxword0'), 0, '컨텍스트는 고르지 않아 그대로(빠진 채)');
  const f = backfillSearchIndex({ kinds: new Set(['context']), rebuildFts: true });
  assert.equal(f.rebuiltFts, true);
  assert.ok(hits('ctxword0') > 0);
  assert.deepEqual(snapshot(), clean);
});
