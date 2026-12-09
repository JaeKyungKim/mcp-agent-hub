// 메시지 · 엔트리 색인(④ 1단계 · src/search/chunk.ts · store.ts) — 계약을 고정한다:
//   ① chunkLongText — 상한 안이면 한 청크(item '') · 넘으면 part0… · 이으면 원문 · 서로게이트 쌍을 자르지 않는다 · 빈 글은 없음
//   ② chunkEntry — 칸마다(summary · decided · pending · next_actions · pointers) · 배열 JSON 은 줄글 · 못 읽는 JSON 은 글 그대로 · 긴 칸은 칸:part
//   ③ indexMessage — 보이는 워크스페이스마다 한 벌 · hub: 알림은 안 넣음 · 같은 번호를 다시 넣어도 같음(되채우기 멱등) · FTS 로 찾아진다
//   ④ messageWorkspaces — 워크스페이스 메시지 = 그곳 · DM = 보낸 쪽 + 받는 쪽 워크스페이스들
//   ⑤ indexEntry — 그 워크스페이스에 · FTS 로 찾아진다
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { db, sqlite } from '../src/db';
import { agents, messageTargets, messages, projects, workspaces } from '../src/db/schema';
import { MESSAGE_CHUNK_CHARS, chunkEntry, chunkLongText } from '../src/search/chunk';
import { indexEntry, indexMessage, messageWorkspaces } from '../src/search/store';

const chunksOf = (kind: string, ref: string) =>
  sqlite.prepare('SELECT workspace_id AS ws, item, doc_id AS doc, body FROM search_chunks WHERE kind = ? AND ref = ? ORDER BY workspace_id, id').all(kind, ref) as Array<{ ws: string; item: string; doc: string; body: string }>;
const found = (q: string, kind: string) =>
  (sqlite.prepare('SELECT DISTINCT c.workspace_id AS ws, c.ref FROM search_fts f JOIN search_chunks c ON c.id = f.rowid WHERE search_fts MATCH ? AND c.kind = ? ORDER BY ws').all(q, kind) as Array<{ ws: string; ref: string }>);

test('① chunkLongText — 한 청크 · 나눔 · 이으면 원문 · 서로게이트 · 빈 글', () => {
  assert.deepEqual(chunkLongText('짧은 글'), [{ item: '', body: '짧은 글' }]);
  assert.deepEqual(chunkLongText('   '), []);
  const long = 'ab'.repeat(5000);
  const parts = chunkLongText(long);
  assert.deepEqual(parts.map((p) => p.item), ['part0', 'part1', 'part2']);
  assert.ok(parts.every((p) => p.body.length <= MESSAGE_CHUNK_CHARS));
  assert.equal(parts.map((p) => p.body).join(''), long);
  const emoji = 'x'.repeat(MESSAGE_CHUNK_CHARS - 1) + '\u{1F600}' + 'y';
  const ep = chunkLongText(emoji);
  assert.equal(ep[0].body.length, MESSAGE_CHUNK_CHARS - 1, '쌍의 앞 반에서 끊지 않는다');
  assert.equal(ep.map((p) => p.body).join(''), emoji);
});

test('② chunkEntry — 칸마다 · 배열 JSON 은 줄글 · 못 읽는 JSON 은 그대로 · 긴 칸은 칸:part · 빈 칸은 없음', () => {
  const c = chunkEntry({ summary: '인계 요약', decided: JSON.stringify(['결정 하나', { a: 1 }]), pending: 'not json [', next_actions: '[]', pointers: JSON.stringify({ commit: 'abc1234', docs: ['d.md'] }) });
  assert.deepEqual(c, [
    { item: 'summary', body: '인계 요약' },
    { item: 'decided', body: '결정 하나\n{"a":1}' },
    { item: 'pending', body: 'not json [' },
    { item: 'pointers', body: 'abc1234\nd.md' },
  ]);
  const big = chunkEntry({ summary: 's', decided: JSON.stringify(['가'.repeat(MESSAGE_CHUNK_CHARS + 10)]) });
  assert.deepEqual(big.map((x) => x.item), ['summary', 'decided:part0', 'decided:part1']);
});

test('③ ④ indexMessage · messageWorkspaces — 보이는 곳마다 · hub: 제외 · 멱등 · FTS', () => {
  db.insert(workspaces).values([{ id: 'smi-a', name: 'a' }, { id: 'smi-b', name: 'b' }]).run();
  db.insert(projects).values([{ id: 'smi-pa', workspaceId: 'smi-a', name: 'p' }, { id: 'smi-pb', workspaceId: 'smi-b', name: 'p' }]).run();
  db.insert(agents).values([
    { id: 'smi-a1', projectId: 'smi-pa', workspaceId: 'smi-a', status: 'online' },
    { id: 'smi-a2', projectId: 'smi-pa', workspaceId: 'smi-a', status: 'online' },
    { id: 'smi-b1', projectId: 'smi-pb', workspaceId: 'smi-b', status: 'online' },
  ]).run();
  const add = (id: number, from: string, ws: string, content: string, isDirect: boolean, to: string[]) => {
    db.insert(messages).values({ id, fromAgentId: from, workspaceId: ws, content, type: 'notify', isDirect: isDirect ? 1 : 0, createdAt: new Date().toISOString() }).run();
    for (const t of to) db.insert(messageTargets).values({ messageId: id, toAgentId: t, status: 'pending' }).run();
  };
  add(501, 'smi-a1', 'smi-a', '워크스페이스 메시지 cargotreealpha', false, ['smi-a2']);
  add(502, 'smi-a1', 'smi-a', 'DM 본문 cargotreebeta', true, ['smi-b1']);
  add(503, 'smi-a1', 'smi-a', 'DM 같은 곳으로 cargotreegamma', true, ['smi-a2']);

  assert.deepEqual(messageWorkspaces({ id: 501, workspaceId: 'smi-a', isDirect: false }), ['smi-a']);
  assert.deepEqual(messageWorkspaces({ id: 502, workspaceId: 'smi-a', isDirect: true }).sort(), ['smi-a', 'smi-b']);
  assert.deepEqual(messageWorkspaces({ id: 503, workspaceId: 'smi-a', isDirect: 1 }), ['smi-a']);

  for (const id of [501, 502, 503]) {
    const row = sqlite.prepare('SELECT id, workspace_id AS workspaceId, content, is_direct AS isDirect FROM messages WHERE id = ?').get(id) as { id: number; workspaceId: string; content: string; isDirect: number };
    indexMessage(row, messageWorkspaces(row));
  }
  assert.deepEqual(chunksOf('message', '#502').map((c) => [c.ws, c.item, c.doc]), [['smi-a', '', '502'], ['smi-b', '', '502']]);
  assert.deepEqual(found('cargotreebeta', 'message'), [{ ws: 'smi-a', ref: '#502' }, { ws: 'smi-b', ref: '#502' }]);
  assert.deepEqual(found('cargotreealpha', 'message'), [{ ws: 'smi-a', ref: '#501' }]);

  // 멱등 — 다시 넣어도 같은 수 · 긴 본문은 나뉨
  const before = (sqlite.prepare("SELECT COUNT(*) AS n FROM search_chunks WHERE kind = 'message'").get() as { n: number }).n;
  indexMessage({ id: 502, content: 'DM 본문 cargotreebeta' }, ['smi-a', 'smi-b', 'smi-a', null]);
  assert.equal((sqlite.prepare("SELECT COUNT(*) AS n FROM search_chunks WHERE kind = 'message'").get() as { n: number }).n, before);
  indexMessage({ id: 504, content: '긴 '.repeat(3000) }, ['smi-a']);
  assert.deepEqual(chunksOf('message', '#504').map((c) => c.item), ['part0', 'part1']);

  // hub: 알림은 넣지 않는다
  indexMessage({ id: 505, content: '허브 알림 cargotreedelta', fromSystem: 'hub:tools' }, ['smi-a']);
  assert.deepEqual(chunksOf('message', '#505'), []);
  assert.deepEqual(found('cargotreedelta', 'message'), []);
});

test('⑤ indexEntry — 그 워크스페이스에 · 칸 item · FTS', () => {
  indexEntry({ id: 77, workspace: 'smi-a', summary: '인계 entrysummaryzeta', decided: JSON.stringify(['결정 entrydecidedeta']) });
  assert.deepEqual(chunksOf('entry', '#77').map((c) => [c.ws, c.item, c.doc]), [['smi-a', 'summary', '77'], ['smi-a', 'decided', '77']]);
  assert.deepEqual(found('entrydecidedeta', 'entry'), [{ ws: 'smi-a', ref: '#77' }]);
  indexEntry({ id: 77, workspace: 'smi-a', summary: '인계 entrysummaryzeta', decided: JSON.stringify(['결정 entrydecidedeta']) });
  assert.equal(chunksOf('entry', '#77').length, 2, '멱등');
});
