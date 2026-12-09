// 엔트리 보관 — ① 지울 수 없고 본문이 안 바뀐다(drizzle/0027 트리거) ② 읽을 때 접는다(src/entries/fold.ts · REST /entries).
// 소유자 결정(2026-10-10): "삭제는 안 됩니다. 귀중한 자산이라서요" · 펼침 = 진행 중 + 최근 14일 + 최근 5건 · 달력 달로 자르지 않는다
// ("10월 1일에는 9월 30일 같은 경우 어제 것인데 월로 분리되면 불편함" — 그 장면을 그대로 시험한다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { foldEntries, entryTime, monthKey, windowStart, isMonthKey, type LightEntry } from '../src/entries/fold';
import { localDate } from '../src/util/local-time';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerCreateEntry, registerAckEntry, registerGetLatest } from '../src/tools/entries';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerCreateEntry, registerAckEntry, registerGetLatest]);
let app: FastifyInstance;

after(async () => {
  mock.timers.reset();
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

/** 현지 시각으로 만든 ISO 문자열 — 시험이 TZ 에 안 흔들리게(접기는 허브 프로세스의 현지 자정 기준). */
const local = (y: number, mo: number, d: number, h = 10) => new Date(y, mo - 1, d, h, 0, 0).toISOString();

const insertEntry = (ws: string, role: string, createdAt: string, status = 'acked', summary = 's') =>
  Number(
    sqlite
      .prepare('INSERT INTO entries (workspace_id, kind, to_role, summary, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ws, 'handoff', role, summary, status, createdAt).lastInsertRowid,
  );

describe('① 삭제 금지 · 본문 불변 (DB 트리거)', () => {
  let id = 0;
  before(async () => {
    const r = await call('register_agent', { workspace: 'eg', project: 'p', laptop: 'a', role: 'r1' });
    assert.ok(!r.error, `셋업: ${JSON.stringify(r)}`);
    id = insertEntry('eg', 'r1', local(2026, 9, 1), 'active');
  });

  test('DELETE 는 어떤 경로로도 거부된다', () => {
    assert.throws(() => sqlite.prepare('DELETE FROM entries WHERE id = ?').run(id), /entry_delete_forbidden/);
    assert.throws(() => sqlite.prepare('DELETE FROM entries').run(), /entry_delete_forbidden/);
    assert.ok(sqlite.prepare('SELECT 1 FROM entries WHERE id = ?').get(id), '행이 남아 있어야 한다');
  });

  test('본문 칸은 하나도 못 바꾼다', () => {
    const cases: Array<[string, unknown]> = [
      ['workspace_id', 'eg2'],
      ['kind', 'report'],
      ['from_agent_id', 'eg-p-a'],
      ['to_role', 'other'],
      ['summary', 'changed'],
      ['decided', '["x"]'],
      ['pending', '["x"]'],
      ['next_actions', '["x"]'],
      ['pointers', '{}'],
      ['supersedes_id', 1],
      ['created_at', '2020-01-01T00:00:00.000Z'],
      ['id', 999999],
    ];
    for (const [col, v] of cases) {
      assert.throws(
        () => sqlite.prepare(`UPDATE entries SET ${col} = ? WHERE id = ?`).run(v as never, id),
        /entry_body_immutable/,
        `${col} 변경이 거부되지 않았다`,
      );
    }
    // NULL → 값도 변경이다(IS NOT 비교 — = 이면 NULL 을 놓친다).
    assert.throws(() => sqlite.prepare('UPDATE entries SET decided = ? WHERE id = ?').run('["y"]', id), /entry_body_immutable/);
  });

  test('바뀌어도 되는 칸(status · acked_at · acked_by)은 바뀐다 — 같은 값으로의 UPDATE 도 통과', () => {
    sqlite.prepare('UPDATE entries SET status = ?, acked_at = ?, acked_by = ? WHERE id = ?').run('acked', '2026-10-10T00:00:00.000Z', 'eg-p-a', id);
    const row = sqlite.prepare('SELECT status, acked_by FROM entries WHERE id = ?').get(id) as { status: string; acked_by: string };
    assert.deepEqual(row, { status: 'acked', acked_by: 'eg-p-a' });
    sqlite.prepare('UPDATE entries SET summary = summary WHERE id = ?').run(id); // 무변경 대입은 거부 대상이 아니다
  });

  test('툴 경로는 그대로 돈다 — 만들기 → 정정(supersede) → 확인(ack)', async () => {
    await call('register_agent', { workspace: 'eg', project: 'p', laptop: 'b', role: 'r2' });
    const e1 = await call('create_entry', { workspace: 'eg', from_agent_id: 'eg-p-a', to_role: 'r2', kind: 'handoff', summary: '첫 판' });
    assert.ok(e1.entry_id, JSON.stringify(e1));
    const e2 = await call('create_entry', { workspace: 'eg', from_agent_id: 'eg-p-a', to_role: 'r2', kind: 'handoff', summary: '정정', supersedes: e1.entry_id });
    assert.ok(e2.entry_id, JSON.stringify(e2));
    assert.equal((sqlite.prepare('SELECT status FROM entries WHERE id = ?').get(e1.entry_id) as { status: string }).status, 'superseded');
    const ack = await call('ack_entry', { entry_id: e2.entry_id, by_agent_id: 'eg-p-b' });
    assert.ok(!ack.error, JSON.stringify(ack));
    assert.equal((sqlite.prepare('SELECT status FROM entries WHERE id = ?').get(e2.entry_id) as { status: string }).status, 'acked');
  });

  test('정적 게이트 — src 에 엔트리를 지우는 코드가 없다', () => {
    const SRC = join(__dirname, '..', 'src');
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
      });
    const hits = files(SRC).filter((p) => /\.delete\(\s*entries\s*\)|DELETE\s+FROM\s+[`"]?entries\b/i.test(readFileSync(p, 'utf8')));
    assert.deepEqual(hits, [], '엔트리 삭제 경로가 생겼다 — 트리거가 막지만 코드도 두지 않는다');
  });
});

describe('② 접기 규칙 (순수 함수)', () => {
  const NOW_OCT1 = new Date(2026, 9, 1, 9, 0).getTime(); // 10월 1일 오전 — 소유자가 걱정한 장면
  const row = (id: number, createdAt: string, status = 'acked'): LightEntry => ({ id, status, createdAt });

  test('⭐ 달이 바뀌어도 어제(9월 30일) 것은 펼쳐져 있다 — 달력 달로 자르지 않는다', () => {
    const rows = [
      row(1, local(2026, 8, 20)), // 오래됨 → 접힘
      row(2, local(2026, 8, 25)),
      row(3, local(2026, 9, 2)),
      row(4, local(2026, 9, 5)),
      row(5, local(2026, 9, 8)),
      row(6, local(2026, 9, 10)),
      row(7, local(2026, 9, 12)),
      row(8, local(2026, 9, 30, 23)), // 어제 밤
    ];
    const f = foldEntries(rows, { now: NOW_OCT1, minRecent: 0 });
    assert.ok(f.openIds.includes(8), '어제 것이 접혔다');
    assert.equal(f.since, '2026-09-17', '14일 창의 시작 = 오늘 자정에서 14일 전');
    assert.deepEqual(f.months.map((m) => m.month), ['2026-09', '2026-08']);
    assert.equal(f.months[0].count, 5); // 9/2 · 9/5 · 9/8 · 9/10 · 9/12
  });

  test('진행 중은 나이와 무관하게 펼친다', () => {
    const f = foldEntries([row(1, local(2026, 6, 1), 'active'), row(2, local(2026, 6, 2))], { now: NOW_OCT1, minRecent: 0 });
    assert.deepEqual(f.openIds, [1]);
    assert.deepEqual(f.months, [{ month: '2026-06', count: 1, acked: 1, superseded: 0 }]);
  });

  test('조용한 role 도 가장 최근 5건은 펼친다', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map((i) => row(i, local(2026, 7, i), i % 2 ? 'acked' : 'superseded'));
    const f = foldEntries(rows, { now: NOW_OCT1 });
    assert.deepEqual(f.openIds, [7, 6, 5, 4, 3], '최신 5건(id 기준)');
    assert.deepEqual(f.months, [{ month: '2026-07', count: 2, acked: 1, superseded: 1 }]);
  });

  test('들어온 순서와 무관하다(최신은 id 로 정한다)', () => {
    const rows = [row(3, local(2026, 7, 3)), row(1, local(2026, 7, 1)), row(2, local(2026, 7, 2))];
    assert.deepEqual(foldEntries(rows, { now: NOW_OCT1, minRecent: 2 }).openIds, [3, 2]);
  });

  test('시각을 못 읽는 행은 펼친다(모르면 숨기지 않는다)', () => {
    const f = foldEntries([row(1, 'not a date'), row(2, null as unknown as string)], { now: NOW_OCT1, minRecent: 0 });
    assert.deepEqual(f.openIds, [2, 1]);
    assert.deepEqual(f.months, []);
  });

  test('days=0 이면 오늘 것만 나이로 펼친다', () => {
    const f = foldEntries([row(1, local(2026, 9, 30)), row(2, local(2026, 10, 1, 8))], { now: NOW_OCT1, days: 0, minRecent: 0 });
    assert.deepEqual(f.openIds, [2]);
  });

  test('저장 시각 두 형식(ISO+Z · SQLite UTC)을 같은 순간으로 읽는다 · 달·날 키', () => {
    assert.equal(entryTime('2026-09-30 15:00:00'), Date.parse('2026-09-30T15:00:00Z'));
    assert.equal(entryTime('2026-09-30T15:00:00.000Z'), Date.parse('2026-09-30T15:00:00Z'));
    assert.equal(monthKey(new Date(2026, 8, 30, 12).getTime()), '2026-09');
    assert.equal(localDate(new Date(2026, 9, 1, 0, 5).getTime()), '2026-10-01');
    assert.equal(windowStart(NOW_OCT1, 1), new Date(2026, 8, 30, 0, 0).getTime());
    assert.ok(isMonthKey('2026-09') && !isMonthKey('2026-13') && !isMonthKey('2026-9') && !isMonthKey('x'));
  });
});

describe('③ REST /agents/:id/entries — 접어서 주고, 서랍은 열면 준다', () => {
  const NOW = new Date(2026, 9, 1, 9, 0).getTime();
  before(async () => {
    const r = await call('register_agent', { workspace: 'ef', project: 'p', laptop: 'a', role: 'rr' }); // ef-p-a
    assert.ok(!r.error, `셋업: ${JSON.stringify(r)}`);
    await call('register_agent', { workspace: 'ef', project: 'p', laptop: 'norole' }); // role 생략 → 'default'
    insertEntry('ef', 'rr', local(2026, 7, 10), 'acked', '7월');
    insertEntry('ef', 'rr', local(2026, 8, 5), 'superseded', '8월 a');
    insertEntry('ef', 'rr', local(2026, 8, 6), 'acked', '8월 b');
    insertEntry('ef', 'rr', local(2026, 8, 7), 'active', '8월 진행 중');
    for (let d = 1; d <= 6; d++) insertEntry('ef', 'rr', local(2026, 9, d), 'acked', `9월 ${d}`);
    insertEntry('ef', 'rr', local(2026, 9, 30, 22), 'acked', '어제');
    mock.timers.enable({ apis: ['Date'], now: NOW });
    app = await buildApiApp();
    await app.ready();
  });

  test('기본 = 진행 중 + 14일 + 최근 5건 본문 · 나머지는 달별 서랍', async () => {
    const res = await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries' });
    assert.equal(res.statusCode, 200);
    const j = res.json();
    assert.equal(j.view, 'folded');
    assert.equal(j.total, 11);
    const sums = j.entries.map((e: { summary: string }) => e.summary);
    assert.ok(sums.includes('어제'), '어제 것이 펼쳐져 있어야 한다');
    assert.ok(sums.includes('8월 진행 중'), '진행 중은 펼친다');
    assert.equal(j.count, j.entries.length);
    assert.equal(j.folded.count, j.total - j.count, '접힌 수 = 전체 - 펼친 수');
    assert.equal(j.folded.days, 14);
    assert.equal(j.folded.minRecent, 5);
    const folded = j.folded.months.reduce((s: number, m: { count: number }) => s + m.count, 0);
    assert.equal(folded, j.folded.count, '서랍 합 = 접힌 수');
    assert.equal(j.folded.months[0].month > j.folded.months.at(-1).month, true, '최신 달이 먼저');
  });

  test('?month= 는 그 달 전부(상태 무관 · 목록 줄 — 본문은 GET /entries/:id · 10-28)', async () => {
    const j = (await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?month=2026-08' })).json();
    assert.equal(j.view, 'month');
    assert.deepEqual(j.entries.map((e: { summary: string }) => e.summary).sort(), ['8월 a', '8월 b', '8월 진행 중'].sort());
    assert.equal(j.entries[0].decided, undefined, '목록 줄에 본문 칸을 싣지 않는다(test/entries-list-lite.test.ts)');
  });

  test('?all=1 은 예전처럼 전부 · status 필터는 접기 전에', async () => {
    const all = (await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?all=1' })).json();
    assert.equal(all.count, 11);
    assert.ok(all.entries[0].decided !== undefined, '?all=1 은 본문째');
    assert.equal(all.total, 11);
    const sup = (await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?status=superseded' })).json();
    assert.equal(sup.total, 1);
  });

  test('잘못된 month·days 는 400 · 엔트리가 없는 role 은 빈 목록', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?month=2026-13' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?days=-1' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries?days=1.5' })).statusCode, 400);
    // register_agent 는 role 을 안 주면 'default' 를 넣는다 — 그 role 앞으로 온 엔트리가 없으면 빈 목록.
    const nr = (await app.inject({ method: 'GET', url: '/agents/ef-p-norole/entries' })).json();
    assert.deepEqual([nr.role, nr.total, nr.entries.length, nr.folded.months.length], ['default', 0, 0, 0]);
  });

  test('⭐ 날이 바뀌면 같은 ETag 로도 304 가 아니다(14일 창이 움직인다) · 같은 날엔 304', async () => {
    const r1 = await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries' });
    const etag = r1.headers.etag as string;
    assert.ok(etag, 'ETag 가 있어야 한다');
    const same = await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries', headers: { 'if-none-match': etag } });
    assert.equal(same.statusCode, 304, '같은 날 · DB 그대로면 304');
    mock.timers.setTime(NOW + 86_400_000); // 다음 날
    const next = await app.inject({ method: 'GET', url: '/agents/ef-p-a/entries', headers: { 'if-none-match': etag } });
    assert.equal(next.statusCode, 200, '날이 바뀌었는데 어제의 접기를 304 로 줬다');
    mock.timers.setTime(NOW);
  });

  test('보기마다 ETag 가 다르다(기본 · 달 · 전부)', async () => {
    const tags = await Promise.all(
      ['', '?month=2026-08', '?all=1'].map(async (q) => (await app.inject({ method: 'GET', url: `/agents/ef-p-a/entries${q}` })).headers.etag),
    );
    assert.equal(new Set(tags).size, 3);
  });
});
