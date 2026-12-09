// 배포 때 새 · 바뀐 도구 알림(src/tools/tool-changes.ts · drizzle/0032 · anchor #7610 ②) — 계약을 고정한다:
//   ① 첫 기동은 기억만(알림 0) · 같은 목록이면 쓰지도 않는다
//   ② 새 · 없어짐 · 인자 바뀜이면 hub:tools 알림 — 지워지지 않고 7일 안에 활동한 에이전트에게만 · 한 번만(기억이 바뀐다)
//   ③ 설명만 바뀐 것은 알리지 않고 기억만 바꾼다 · 다른 변화와 함께면 적는다
//   ④ 본문 = [허브 알림 · 도구 바뀜] + 줄별 목록 + 할 일 · src/index.ts 가 기동 때 부른다(실패해도 허브는 뜬다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { TOOL_STATE_KEY, announceToolChanges, diffTools, toolPrints, worthNotice } from '../src/tools/tool-changes';
import type { ToolMeta } from '../src/tools/manifest';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent]);
const NOW = new Date('2026-10-19T03:00:00.000Z');
const tool = (name: string, description = `${name} 설명`, params: ToolMeta['params'] = []): ToolMeta => ({ name, title: name, description, params });
const P = (name: string, required = false): ToolMeta['params'][number] => ({ name, type: 'string', description: null, required, default: null });
const BASE = [tool('a', 'A', [P('x', true)]), tool('b', 'B'), tool('c', 'C')];
const notices = () =>
  sqlite.prepare("SELECT m.id, m.content, t.to_agent_id AS to_ FROM messages m JOIN message_targets t ON t.message_id = m.id WHERE m.from_system = 'hub:tools' ORDER BY m.id").all() as { id: number; content: string; to_: string }[];

before(async () => {
  await call('register_agent', { workspace: 'tc', project: 'p', laptop: 'fresh' });
  await call('register_agent', { workspace: 'tc', project: 'p', laptop: 'stale' });
  await call('register_agent', { workspace: 'tc', project: 'p', laptop: 'gone' });
  sqlite.prepare("UPDATE agents SET last_seen = '2026-10-18T09:00:00.000Z' WHERE id = 'tc-p-fresh'").run();
  sqlite.prepare("UPDATE agents SET last_seen = '2026-10-01T09:00:00.000Z' WHERE id = 'tc-p-stale'").run();
  sqlite.prepare("UPDATE agents SET last_seen = '2026-10-18T09:00:00.000Z', status = 'deleted' WHERE id = 'tc-p-gone'").run();
  // 다른 시험 파일과 DB 를 나누지 않지만, 혹시 남은 에이전트가 있으면 7일 밖으로 민다(받는 쪽 셈을 고정)
  sqlite.prepare("UPDATE agents SET last_seen = '2026-09-01T00:00:00.000Z' WHERE id NOT LIKE 'tc-p-%'").run();
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

test('순수 — diffTools · worthNotice(설명만은 혼자 알리지 않음)', () => {
  const p0 = toolPrints(BASE);
  const d = diffTools(p0, toolPrints([tool('a', 'A 고침', [P('x', true)]), tool('b', 'B', [P('y')]), tool('d')]));
  assert.deepEqual(d, { added: ['d'], removed: ['c'], params: ['b'], described: ['a'] });
  assert.equal(worthNotice({ added: [], removed: [], params: [], described: ['a'] }), false);
  assert.equal(worthNotice(d), true);
});

test('① 첫 기동은 기억만 · ① 같은 목록이면 아무것도 안 쓴다', () => {
  const first = announceToolChanges({ manifest: BASE, commit: 'c0', now: NOW });
  assert.deepEqual(first, { first: true, diff: null, notified: 0 });
  assert.equal(notices().length, 0);
  const saved = sqlite.prepare('SELECT value, updated_at FROM hub_state WHERE key = ?').get(TOOL_STATE_KEY) as { value: string; updated_at: string };
  assert.equal(JSON.parse(saved.value).commit, 'c0');
  const same = announceToolChanges({ manifest: BASE, commit: 'c1', now: new Date('2026-10-19T04:00:00.000Z') });
  assert.equal(same.notified, 0);
  const after = sqlite.prepare('SELECT value, updated_at FROM hub_state WHERE key = ?').get(TOOL_STATE_KEY) as { value: string; updated_at: string };
  assert.equal(after.updated_at, saved.updated_at, '바뀐 것이 없으면 기억도 안 쓴다');
});

test('③ 설명만 바뀌면 알리지 않고 기억만 바꾼다', () => {
  const r = announceToolChanges({ manifest: [tool('a', 'A 설명 고침', [P('x', true)]), tool('b', 'B'), tool('c', 'C')], commit: 'c2', now: NOW });
  assert.deepEqual(r.diff?.described, ['a']);
  assert.equal(r.notified, 0);
  assert.equal(notices().length, 0);
  assert.equal(JSON.parse((sqlite.prepare('SELECT value FROM hub_state WHERE key = ?').get(TOOL_STATE_KEY) as { value: string }).value).commit, 'c2');
});

test('② 새 · 인자 바뀜 · 없어짐 → 활동한 에이전트에게만 hub:tools 한 건 · 다시 떠도 또 알리지 않는다 · ④ 본문 꼴', () => {
  const next = [tool('a', 'A 설명 고침', [P('x', true), P('z')]), tool('b', 'B 다시 고침'), tool('update_report_blocks', 'U')];
  const r = announceToolChanges({ manifest: next, commit: 'dc40bcd', now: NOW });
  assert.deepEqual(r.diff, { added: ['update_report_blocks'], removed: ['c'], params: ['a'], described: ['b'] });
  assert.equal(r.notified, 1);
  const n = notices();
  assert.deepEqual(n.map((x) => x.to_), ['tc-p-fresh'], '지워진 · 7일 넘게 안 온 에이전트에게는 안 간다');
  const body = n[0].content;
  assert.match(body, /^\[허브 알림 · 도구 바뀜\] 허브 도구가 바뀌었습니다\(dc40bcd\)/);
  assert.match(body, /새 도구: update_report_blocks/);
  assert.match(body, /인자가 바뀐 도구: a/);
  assert.match(body, /없어진 도구: c/);
  assert.match(body, /설명만 바뀐 도구: b/);
  assert.match(body, /할 일: .*다시 붙으며 새 목록/);
  const again = announceToolChanges({ manifest: next, commit: 'dc40bcd', now: NOW });
  assert.equal(again.notified, 0);
  assert.equal(notices().length, 1);
});

test('④ src/index.ts 가 기동 때 부르고, 실패해도 허브는 뜬다(try/catch)', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
  // 지문 = 세션이 받는 글(허브 언어의 manifest · 다국어 2단계 · test/i18n-tools.test.ts ⑤)
  const at = src.indexOf('announceToolChanges({ manifest: toolManifestFor(hubLangSetting().lang)');
  assert.ok(at > 0, 'index.ts 가 announceToolChanges 를 부르지 않는다');
  const tryAt = src.lastIndexOf('try {', at);
  assert.ok(tryAt > 0 && at - tryAt < 200, 'try 로 감싸야 한다 — 표가 없는 배포 창에서도 허브는 뜬다');
});
