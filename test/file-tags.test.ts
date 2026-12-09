// 관리 탭 3단계 — 파일 꼬리표 = 사람만 대시보드(11-21 · 기획 3판 #2721 09 절 D4 · src/files/tags.ts · drizzle/0048 · 라우트 src/api/routes/files.ts) · 돌연변이 = npm run mutate -- file-tags
// 지키는 것:
//   ① 글자 정리 · 검사(NFC · 앞뒤 공백 · 안 공백 한 칸 · 보이지 않는 글자 거절 · 1 ~ 32자 · 대소문자 그대로)
//   ② 달기 · 떼기(멱등 · 같은 것을 더하고 빼면 거절 · 파일당 10개 — 넘으면 아무것도 안 바뀐다 · 살아 있는 파일만 · 글자 차례)
//   ③ 워크스페이스 꼬리표 · 거르기(살아 있는 파일만 · 그 워크스페이스만 · 글자 그대로 같은 것)
//   ④ GET /files — 파일마다 tags · 워크스페이스 tags · ?tag= 는 limit 을 자르기 **전에** 거른다 · 잘못된 꼬리표 400 · 적용한 tag
//   ⑤ PATCH /files/:id/tags — 본문 검사 · 404 · 410 · 사설망 밖 403 · 바뀌면 admin 로그 한 줄(수만 · 꼬리표 글 없음) · 안 바뀌면 줄 없음
//   ⑥ ⛔ 에이전트 툴 무변경 — src/tools/files.ts 가 꼬리표를 모른다 · list_files 응답에 tags 칸 없음 · 툴 설명 · 인자에 꼬리표 0
import './setup-testdb';

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const FILES_DIR = mkdtempSync(path.join(tmpdir(), 'hub-file-tags-'));
process.env.HUB_FILES_DIR = FILES_DIR;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { getFileById } from '../src/files/store';
import { TAG_MAX_CHARS, TAG_MAX_PER_FILE, changeFileTags, fileIdsWithTag, normalizeTag, tagChangeOf, tagsOf, workspaceTags } from '../src/files/tags';
import { makeToolHarness } from './helpers';
import * as fileTools from '../src/tools/files';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { setLogSinksForTest } from '../src/util/log';

const ROOT = path.join(__dirname, '..');
const WS = 'tg';
const WS2 = 'tg2';
const A = 'tg-p-a';
const A2 = 'tg2-p-a';
const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
const at = (h: number) => new Date(Date.UTC(2026, 9, 1, h)).toISOString();

function file(id: string, ws: string, owner: string, h: number, status = 'active') {
  run('INSERT INTO hub_files (id, workspace_id, name, scope, owner_agent_id, created_by, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, ws, `${id}.txt`, 'workspace', owner, owner, status, at(h));
  run("INSERT INTO hub_file_versions (id, file_id, version, status, size, sha256, uploaded_by, created_at, completed_at) VALUES (?, ?, 1, 'ready', 5, 'ab', ?, ?, ?)", `fv_${id}`, id, owner, at(h), at(h));
}
const tagRows = (id: string) => (sqlite.prepare('SELECT tag FROM hub_file_tags WHERE file_id = ? ORDER BY tag').all(id) as { tag: string }[]).map((r) => r.tag);
const clearTags = () => run('DELETE FROM hub_file_tags');
const F = (id: string) => getFileById(id)!;

let app: FastifyInstance;
const { call } = makeToolHarness([registerRegisterAgent, fileTools.registerListFiles, fileTools.registerListFileVersions]);

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS2, project: 'p', laptop: 'a' });
  file('f_old', WS, A, 1); // 가장 옛 파일
  file('f_mid', WS, A, 2);
  file('f_new', WS, A, 3); // 가장 새 파일
  file('f_gone', WS, A, 4, 'deleted');
  file('f_other', WS2, A2, 5);
  app = await buildApiApp();
  await app.ready();
});
after(async () => {
  await app?.close();
  rmSync(FILES_DIR, { recursive: true, force: true });
});

describe('① 글자 정리 · 검사', () => {
  test('⭐ NFC · 탭 · 줄바꿈 = 공백 · 앞뒤 공백 자르기 · 안 공백 한 칸 · 대소문자 그대로', () => {
    assert.deepEqual(normalizeTag('  rig   스냅샷\t v2 '), { ok: true, tag: 'rig 스냅샷 v2' });
    assert.deepEqual(normalizeTag('a\r\nb'), { ok: true, tag: 'a b' });
    assert.deepEqual(normalizeTag('cafe\u0301'), { ok: true, tag: 'café' });
    assert.deepEqual(normalizeTag('ROS2'), { ok: true, tag: 'ROS2' });
    assert.notDeepEqual(normalizeTag('ROS2'), normalizeTag('ros2'), '대소문자를 접지 않는다');
  });
  test(`⭐ 길이 1 ~ ${TAG_MAX_CHARS}자(코드 포인트) · 빈 것 · 공백만 · 글 아님 거절`, () => {
    assert.equal(TAG_MAX_CHARS, 32);
    assert.equal(normalizeTag('가'.repeat(32)).ok, true);
    assert.equal(normalizeTag('😀'.repeat(32)).ok, true, '그림 글자도 한 자');
    const long = normalizeTag('가'.repeat(33));
    assert.ok(!long.ok && long.error === 'invalid_tag' && /32자까지입니다\(33자\)/.test(long.message));
    for (const bad of ['', '   ', '\t\n', 5, null, undefined, ['a']]) assert.equal(normalizeTag(bad).ok, false, JSON.stringify(bad));
  });
  test('⭐ 보이지 않는 글자(제어 · 방향 제어 · 줄 나눔)가 있으면 거절 — 조용히 빼지 않는다', () => {
    for (const cp of [0x07, 0x1b, 0x7f, 0x85, 0x061c, 0x200e, 0x202e, 0x2066, 0x2028, 0x2029]) {
      const r = normalizeTag(`a${String.fromCodePoint(cp)}b`);
      assert.ok(!r.ok && /보이지 않는 글자/.test(r.message), cp.toString(16));
    }
  });
  test('요청 본문 — add · remove 는 배열 · 둘 다 비면 거절 · 한 번에 20개까지', () => {
    assert.deepEqual(tagChangeOf({ add: ['a'] }), { add: ['a'], remove: [] });
    assert.deepEqual(tagChangeOf({ remove: ['a'] }), { add: [], remove: ['a'] });
    for (const bad of [{}, null, { add: [] }, { add: 'a' }, { remove: { a: 1 } }]) assert.ok('ok' in tagChangeOf(bad), JSON.stringify(bad));
    const many = tagChangeOf({ add: Array.from({ length: 21 }, (_, i) => `t${i}`) });
    assert.ok('ok' in many && many.error === 'too_many_tags');
  });
});

describe('② 달기 · 떼기', () => {
  beforeEach(clearTags);
  test('⭐ 달기 · 떼기 · 멱등(있는 것 더하기 · 없는 것 빼기 = 그냥 지나감) · 글자 차례 · 정리된 글로', () => {
    const r1 = changeFileTags(F('f_old'), ['zeta', ' alpha ', 'zeta'], []);
    assert.deepEqual(r1, { ok: true, tags: ['alpha', 'zeta'], added: ['zeta', 'alpha'], removed: [] });
    const r2 = changeFileTags(F('f_old'), ['alpha'], ['nope', 'zeta']);
    assert.deepEqual(r2, { ok: true, tags: ['alpha'], added: [], removed: ['zeta'] });
    assert.deepEqual(tagRows('f_old'), ['alpha']);
    const row = sqlite.prepare('SELECT created_at FROM hub_file_tags WHERE file_id = ?').get('f_old') as { created_at: string };
    assert.match(row.created_at, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  });
  test('같은 꼬리표를 더하고 빼면 거절 · 잘못된 꼬리표 하나면 전부 거절(아무것도 안 바뀐다)', () => {
    const both = changeFileTags(F('f_old'), ['x'], [' x ']);
    assert.ok(!both.ok && both.status === 400);
    const bad = changeFileTags(F('f_old'), ['ok', `b\u202ead`], []);
    assert.ok(!bad.ok && bad.error === 'invalid_tag');
    assert.deepEqual(tagRows('f_old'), []);
  });
  test(`⭐ 파일당 ${TAG_MAX_PER_FILE}개 — 넘으면 거절 · 아무것도 안 바뀐다 · 빼면서 더하면 끝 수로 판단`, () => {
    assert.equal(TAG_MAX_PER_FILE, 10);
    const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
    assert.equal(changeFileTags(F('f_mid'), ten, []).ok, true);
    const over = changeFileTags(F('f_mid'), ['t10'], []);
    assert.ok(!over.ok && over.error === 'too_many_tags' && /10개까지입니다\(바꾸면 11개\)/.test(over.message));
    assert.equal(tagRows('f_mid').length, 10);
    const swap = changeFileTags(F('f_mid'), ['t10'], ['t0']);
    assert.ok(swap.ok && swap.tags.length === 10 && swap.tags.includes('t10') && !swap.tags.includes('t0'));
  });
  test('살아 있는 파일만(지운 파일 = 410)', () => {
    const r = changeFileTags(F('f_gone'), ['a'], []);
    assert.ok(!r.ok && r.status === 410);
  });
});

describe('③ 워크스페이스 꼬리표 · 거르기', () => {
  before(() => {
    clearTags();
    changeFileTags(F('f_old'), ['rig', 'snap'], []);
    changeFileTags(F('f_new'), ['rig'], []);
    run("INSERT INTO hub_file_tags (file_id, tag, created_at) VALUES ('f_gone', 'rig', ?)", at(9)); // 지운 파일에 남은 꼬리표
    run("INSERT INTO hub_file_tags (file_id, tag, created_at) VALUES ('f_gone', 'only-gone', ?)", at(9));
    changeFileTags(F('f_other'), ['rig', 'other'], []);
  });
  after(clearTags);
  test('⭐ 워크스페이스 꼬리표 = 살아 있는 파일 · 그 워크스페이스만 · 수 · 글자 차례', () => {
    assert.deepEqual(workspaceTags(WS), [
      { tag: 'rig', count: 2 },
      { tag: 'snap', count: 1 },
    ]);
    assert.deepEqual(workspaceTags(WS2), [
      { tag: 'other', count: 1 },
      { tag: 'rig', count: 1 },
    ]);
  });
  test('⭐ 거르기 = 그 워크스페이스의 살아 있는 파일 중 글자 그대로 같은 꼬리표', () => {
    assert.deepEqual([...fileIdsWithTag(WS, 'rig')].sort(), ['f_new', 'f_old']);
    assert.deepEqual([...fileIdsWithTag(WS, 'only-gone')], []);
    assert.deepEqual([...fileIdsWithTag(WS, 'RIG')], []);
    assert.deepEqual([...fileIdsWithTag(WS, 'other')], [], '다른 워크스페이스');
    assert.deepEqual(Object.fromEntries(tagsOf(['f_old', 'f_mid'])), { f_old: ['rig', 'snap'], f_mid: [] });
  });
});

describe('④ GET /files', () => {
  before(() => {
    clearTags();
    changeFileTags(F('f_old'), ['rig'], []);
  });
  after(clearTags);
  type Body = { tag: string | null; tags: { tag: string; count: number }[]; files: { fileId: string; tags: string[] }[] };
  const get = async (q: string) => app.inject({ method: 'GET', url: `/files?workspace=${WS}${q}` });

  test('⭐ 파일마다 tags · 워크스페이스 tags · 거르지 않으면 tag = null', async () => {
    const b = (await get('')).json() as Body;
    assert.equal(b.tag, null);
    assert.deepEqual(b.tags, [{ tag: 'rig', count: 1 }]);
    assert.deepEqual(Object.fromEntries(b.files.map((f) => [f.fileId, f.tags])), { f_new: [], f_mid: [], f_old: ['rig'] });
  });
  test('⭐ ?tag= 는 limit 을 자르기 전에 거른다 — 가장 옛 파일만 달렸어도 limit=1 에 나온다 · 워크스페이스 tags 는 그대로', async () => {
    const b = (await get('&limit=1&tag=rig')).json() as Body;
    assert.deepEqual(b.files.map((f) => f.fileId), ['f_old']);
    assert.equal(b.tag, 'rig');
    assert.deepEqual(b.tags, [{ tag: 'rig', count: 1 }]);
    const none = (await get('&tag=nope')).json() as Body;
    assert.deepEqual([none.files, none.tag], [[], 'nope']);
  });
  test('거르개 글도 같은 정리 · 잘못된 꼬리표는 400(조용히 전부를 보이지 않는다)', async () => {
    const b = (await get(`&tag=${encodeURIComponent('  rig ')}`)).json() as Body;
    assert.deepEqual([b.tag, b.files.map((f) => f.fileId)], ['rig', ['f_old']]);
    const bad = await get(`&tag=${encodeURIComponent('a\u202eb')}`);
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.json().error, 'invalid_tag');
    assert.equal((await get('&tag=')).json().tag, null, '빈 tag = 거르지 않음');
  });
});

describe('⑤ PATCH /files/:id/tags', () => {
  const lines: string[] = [];
  let restore: () => void = () => {};
  before(() => {
    restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  });
  after(() => {
    restore();
    clearTags();
  });
  beforeEach(() => {
    clearTags();
    lines.length = 0;
  });
  const patch = (id: string, payload: unknown, remoteAddress = '192.168.1.20') =>
    app.inject({ method: 'PATCH', url: `/files/${id}/tags`, payload: payload as object, remoteAddress, headers: { 'user-agent': 'Mozilla/5.0 t' } });

  test('⭐ 달기 → 200 + 끝 꼬리표 · 떼기 · 바뀌면 admin 로그 한 줄(수만 · 꼬리표 글 없음)', async () => {
    const r = await patch('f_mid', { add: ['비밀 같은 글'] });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { ok: true, fileId: 'f_mid', tags: ['비밀 같은 글'], added: ['비밀 같은 글'], removed: [] });
    const got = lines.filter((l) => l.includes('admin tags'));
    assert.equal(got.length, 1);
    assert.match(got[0], /\[Files\] admin tags: f_mid \+1 -0 \(ws=tg, ip=192\.168\.1\.20, ua=Mozilla\/5\.0 t\)$/);
    assert.ok(!got[0].includes('비밀'), '꼬리표 글이 로그에');
    const d = await patch('f_mid', { remove: ['비밀 같은 글'] });
    assert.deepEqual(d.json().tags, []);
    assert.equal(lines.filter((l) => l.includes('admin tags')).length, 2);
  });
  test('안 바뀌면(있는 것 다시 · 없는 것 빼기) 200 · 로그 줄 없음', async () => {
    await patch('f_mid', { add: ['a'] });
    lines.length = 0;
    assert.equal((await patch('f_mid', { add: ['a'], remove: ['zz'] })).statusCode, 200);
    assert.equal(lines.filter((l) => l.includes('admin tags')).length, 0);
  });
  test('⭐ 거절 — 본문 400 · 잘못된 꼬리표 400(서버 글) · 없는 파일 404 · 지운 파일 410 · 사설망 밖 403', async () => {
    assert.equal((await patch('f_mid', {})).json().error, 'tags_required');
    assert.equal((await patch('f_mid', { add: 'a' })).statusCode, 400);
    const bad = await patch('f_mid', { add: ['가'.repeat(40)] });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.json().message, /32자까지/);
    assert.equal((await patch('f_nope', { add: ['a'] })).statusCode, 404);
    assert.equal((await patch('f_gone', { add: ['a'] })).statusCode, 410);
    const outside = await patch('f_mid', { add: ['a'] }, '8.8.8.8');
    assert.equal(outside.statusCode, 403);
    assert.deepEqual(tagRows('f_mid'), []);
  });
});

describe('⑥ ⛔ 에이전트 툴 무변경', () => {
  before(() => {
    clearTags();
    changeFileTags(F('f_old'), ['agent-must-not-see'], []);
  });
  after(clearTags);
  test('⭐ src/tools/ 는 꼬리표를 모른다(모듈 · 표 · 이름 0)', () => {
    const src = readFileSync(path.join(ROOT, 'src/tools/files.ts'), 'utf8');
    assert.ok(!/files\/tags|hub_file_tags|hubFileTags|onlyIds|\btags?\b/.test(src), (src.match(/files\/tags|hub_file_tags|hubFileTags|onlyIds|\btags?\b/) ?? [])[0]);
  });
  test('⭐ list_files · list_file_versions 응답에 tags 칸이 없고 꼬리표 글도 없다', async () => {
    const list = await call('list_files', { workspace: WS, from_agent_id: A });
    const item = list.files.find((f: { file_id: string }) => f.file_id === 'f_old');
    assert.ok(item, JSON.stringify(list).slice(0, 200));
    assert.ok(!('tags' in item));
    assert.ok(!JSON.stringify(list).includes('agent-must-not-see'));
    const vs = await call('list_file_versions', { workspace: WS, from_agent_id: A, file_id: 'f_old' });
    assert.ok(!JSON.stringify(vs).includes('agent-must-not-see') && !('tags' in vs), JSON.stringify(vs).slice(0, 200));
  });
  test('파일 툴의 설명 · 인자에 꼬리표 0(hub:tools 알림이 나지 않는 쪽 — 지문 대조는 커밋 전 손으로)', () => {
    const fileToolsInManifest = TOOL_MANIFEST.filter((t) => /file/.test(t.name));
    assert.ok(fileToolsInManifest.length >= 5, fileToolsInManifest.map((t) => t.name).join(','));
    for (const t of fileToolsInManifest) assert.ok(!/꼬리표|\btags?\b/i.test(JSON.stringify(t)), t.name);
  });
});
