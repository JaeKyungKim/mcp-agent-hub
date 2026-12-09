// list_files 응답 예산(A1 · 10-19 ros2_ubuntu 가 58,557자로 세 번 거절됨) — 계약을 고정한다:
//   ① 한도 안이면 예전과 바이트까지 같다(mode 칸 없음 · 칸 순서 그대로)
//   ② 넘으면 mode='rows' · too_large · 설명(note)은 앞 160자 · 앞에서 들어가는 만큼 · truncated · total · next_offset · 한도 안
//   ③ offset 으로 이어 받으면 빠짐 · 겹침 없이 전부(최근 갱신 순)
//   ④ offset 이 끝을 넘으면 빈 목록(예전 꼴)
import './setup-testdb';

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db';
import { agents, hubFileVersions, hubFiles, projects, workspaces } from '../src/db/schema';
import * as fileTools from '../src/tools/files';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([fileTools.registerListFiles]);
const WS = 'lfb-ws';
const A = 'lfb-a';
const N = 200; // 쪽마다 한도를 넘어 줄인 꼴로 오게(이어 받기 번호를 여러 번 쓰게)

before(() => {
  db.insert(workspaces).values({ id: WS, name: 'lfb' }).run();
  db.insert(projects).values({ id: 'lfb-p', workspaceId: WS, name: 'p' }).run();
  db.insert(agents).values({ id: A, projectId: 'lfb-p', workspaceId: WS, status: 'online' }).run();
  for (let k = 0; k < N; k++) {
    const id = `f_${k.toString(16).padStart(16, '0')}`;
    const at = new Date(Date.UTC(2026, 9, 1) + k * 60_000).toISOString();
    db.insert(hubFiles).values({ id, workspaceId: WS, name: `snapshot-${k}.tar.gz`, scope: 'workspace', ownerAgentId: A, createdBy: A, status: 'active', createdAt: at }).run();
    db.insert(hubFileVersions).values({ id: `fv_${k.toString(16).padStart(16, '0')}`, fileId: id, version: 1, status: 'ready', size: 1000 + k, sha256: 'a'.repeat(64), note: `판 ${k} 설명 ` + '가'.repeat(400), uploadedBy: A, createdAt: at, completedAt: at }).run();
  }
});

test('① 한도 안이면 예전 꼴 그대로(mode 칸 없음)', async () => {
  const r = await call('list_files', { workspace: WS, from_agent_id: A, limit: 5 });
  assert.deepEqual(Object.keys(r), ['workspace', 'viewer', 'count', 'files', 'storage']);
  assert.equal(r.count, 5);
  assert.equal(r.files[0].note.length, `판 ${N - 1} 설명 `.length + 400, '설명 전체');
  assert.equal(r.files[0].name, `snapshot-${N - 1}.tar.gz`, '최근 갱신 순');
});

test('② 넘으면 줄인 줄 — 설명 160자 · 들어가는 만큼 · total · next_offset · 한도 안', async () => {
  const r = await call('list_files', { workspace: WS, from_agent_id: A });
  assert.equal(r.mode, 'rows');
  assert.equal(r.too_large, true);
  assert.ok(r.rendered_size > 40_000);
  assert.ok(JSON.stringify(r, null, 2).length <= 40_000, `응답 ${JSON.stringify(r, null, 2).length}자`);
  assert.ok(r.files.every((f: { note: string }) => [...f.note].length <= 161));
  assert.equal(r.total, N);
  assert.equal(r.count, r.files.length);
  assert.equal(r.truncated, r.count < 50);
  assert.equal(r.next_offset, r.count);
  assert.ok(r.storage, 'storage 는 그대로');
});

test('③ offset 으로 이어 받으면 빠짐 · 겹침 없이 전부', async () => {
  const seen: string[] = [];
  let offset = 0;
  for (let i = 0; i < 40; i++) {
    const r = await call('list_files', { workspace: WS, from_agent_id: A, offset });
    seen.push(...r.files.map((f: { file_id: string }) => f.file_id));
    const next = r.next_offset ?? (r.count === 50 ? offset + 50 : null);
    if (next === null || next >= N) break;
    offset = next;
  }
  assert.equal(seen.length, N);
  assert.equal(new Set(seen).size, N);
});

test('④ offset 이 끝을 넘으면 빈 목록(예전 꼴)', async () => {
  const r = await call('list_files', { workspace: WS, from_agent_id: A, offset: N + 5 });
  assert.deepEqual([r.count, r.files, 'mode' in r], [0, [], false]);
});
