// search_hub — 스니펫은 실을 줄에만(리포트 #2211 리포트-4 · 묶음 K · 2026-11-14 · src/search/CLAUDE.md).
//   옛 판: `ORDER BY bm25(search_fts) LIMIT n` — SQLite 가 적중을 자기 정렬기(임시 B-트리)로 고르며 **상위 n 에 드는 줄마다** snippet() 을
//   돌렸다(바이트코드: bm25 → 정렬기의 가장 나쁜 줄과 비교 → 들면 snippet → 넣기). 들어오는 차례가 나쁘면(뒤 줄일수록 점수가 좋으면) 적중 전부 —
//   snippet 은 본문(최대 4,000자)을 읽어 토큰으로 나누므로 한 줄이 비싸다(합성 1만 적중 최악 약 0.5초).
//   이제 `ORDER BY f.rank` — FTS5 가 순위(rank = 기본 bm25)대로 내주고 SQLite 는 거르개를 지난 앞 n 줄만 읽는다 → snippet 은 실는 n 줄에만.
//   ① 같은 답 — 동점이 많은 자료 · 범위 셋(workspace · all + 부른 쪽 · all) · limit 여럿 · 질의 여럿에서 옛 정렬(bm25)과 바이트까지 같다
//   ② 실행 계획 — 적중을 고르는 문장(snippet 이 든 것)에 임시 정렬기가 없다(FTS5 가 순위 차례로 내준다 = 읽는 줄 = 싣는 줄)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { MAX_SNIPPET_CHARS, searchHub } from '../src/search/store';

const BODIES = [
  '허브 배포 기록 zeppelin 검증',
  '허브 배포 기록 zeppelin 검증', // 같은 본문 = 같은 점수(동점)
  'zeppelin',
  'zeppelin zeppelin 허브',
  `${'긴 글 '.repeat(60)}zeppelin을 본다`,
  'drizzle/0021을 적용 zeppelin',
  '아무 상관 없는 글',
];

before(() => {
  const ins = sqlite.prepare('INSERT INTO search_chunks (kind, workspace_id, ref, item, doc_id, body) VALUES (?, ?, ?, ?, ?, ?)');
  sqlite.transaction(() => {
    for (let i = 0; i < 420; i++) ins.run(['message', 'context', 'report', 'entry'][i % 4], ['s1', 's2', 's3'][i % 3], `#${i}`, i % 5 ? `p${i % 7}` : '', String(i), BODIES[i % BODIES.length]);
    // 지웠다 다시 넣은 것(같은 본문 · 새 rowid) — 색인 교체(replaceChunks)가 실제로 하는 일
    sqlite.prepare('DELETE FROM search_chunks WHERE id % 13 = 0').run();
    for (let i = 0; i < 30; i++) ins.run('report', 's1', `#x${i}`, '', String(1000 + i), BODIES[i % BODIES.length]);
  })();
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

/** 옛 판의 적중 고르기 그대로(ORDER BY bm25) — 범위 거르개 · 인자는 searchHub 와 같다 */
function oldHits(q: string, wsFilter: string, wsArgs: string[], limit: number) {
  const rows = sqlite
    .prepare(
      `SELECT c.kind, c.workspace_id, c.ref, c.item, c.doc_id,
                snippet(search_fts, 0, '«', '»', '…', 16) AS snip
           FROM search_fts f
           JOIN search_chunks c ON c.id = f.rowid
          WHERE search_fts MATCH ?${wsFilter}
          ORDER BY bm25(search_fts)
          LIMIT ?`,
    )
    .all(q, ...wsArgs, limit) as Array<{ kind: string; workspace_id: string; ref: string; item: string; doc_id: string | null; snip: string }>;
  return rows.map((r) => [r.kind, r.workspace_id, r.ref, r.item, r.doc_id, (r.snip ?? '').slice(0, MAX_SNIPPET_CHARS)]);
}

describe('① 같은 답 — 옛 정렬(bm25)과 바이트까지 같다', () => {
  test('질의 · 범위 · limit 마다 적중 · 차례 · 스니펫이 같다(동점 · 다시 넣은 줄 포함)', () => {
    let cases = 0;
    let hits = 0;
    const scopes: Array<{ opts: { workspace?: string; scope?: 'workspace' | 'all' }; filter: string; args: string[] }> = [
      { opts: { workspace: 's1' }, filter: ' AND c.workspace_id = ?', args: ['s1'] },
      { opts: { workspace: 's2', scope: 'all' }, filter: " AND (c.kind <> 'message' OR c.workspace_id = ?)", args: ['s2'] },
      { opts: {}, filter: " AND c.kind <> 'message'", args: [] },
    ];
    for (const q of ['zeppelin', '허브', '"zeppelin"', '허브 zeppelin', 'drizzle/0021', '없는낱말qq']) {
      for (const s of scopes) {
        for (const limit of [1, 3, 10, 50, 500]) {
          const r = searchHub(q, { ...s.opts, limit });
          const used = r.query_used ?? q;
          const want = oldHits(used, s.filter, s.args, limit);
          const got = r.hits.map((h) => [h.kind, h.workspace, h.ref, h.item, h.doc_id, h.snippet]);
          assert.deepEqual(got, want, `${q} · ${JSON.stringify(s.opts)} · limit ${limit}`);
          cases++;
          hits += got.length;
        }
      }
    }
    assert.ok(cases === 90 && hits > 500, `대조가 헛돌았다(${cases}경우 · 적중 ${hits})`);
  });
});

describe('② 실행 계획 — 스니펫이 든 문장에 임시 정렬기가 없다', () => {
  test('FTS5 가 순위 차례로 내준다(USE TEMP B-TREE FOR ORDER BY 없음) — 범위 셋 모두', () => {
    const seen: string[] = [];
    const original = sqlite.prepare;
    (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
      seen.push(source);
      return original.call(sqlite, source);
    } as unknown as typeof sqlite.prepare;
    try {
      searchHub('zeppelin', { workspace: 's1' });
      searchHub('zeppelin', { workspace: 's1', scope: 'all' });
      searchHub('zeppelin', {});
    } finally {
      delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
    }
    const pick = [...new Set(seen.filter((s) => s.includes('snippet(')))];
    assert.equal(pick.length, 3, `스니펫 문장을 ${pick.length}개 봤다 — 범위마다 하나여야`);
    for (const s of pick) {
      const plan = (sqlite.prepare(`EXPLAIN QUERY PLAN ${s}`).all(...Array((s.match(/\?/g) ?? []).length).fill('zeppelin')) as Array<{ detail: string }>).map((p) => p.detail).join(' | ');
      assert.doesNotMatch(plan, /TEMP B-TREE/, `임시 정렬기 = 상위 n 에 드는 줄마다 snippet: ${plan}`);
      assert.match(plan, /SCAN f VIRTUAL TABLE/, plan);
    }
  });
});
