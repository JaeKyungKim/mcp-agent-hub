// MCP list_entries 의 크기 상한 — 받을 수 있는 크기면 예전 그대로, 넘으면 목록 줄 + 이어 받기(src/entries/list.ts).
// 소유자 결정(2026-10-10): "C+B+커서 · 요약 160자". 근거(라이브 실측)는 src/entries/list.ts 머리.
//
// ⭐ "되던 호출은 그대로"를 지키는 방법: 옛 구현을 **이 파일 안에 그대로** 두고 응답 텍스트를 바이트로 대조한다
//    (test/principal.test.ts 가 옛 게이트를 남겨 전수 대조한 것과 같은 결).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import {
  shapeEntryList,
  entryRow,
  ENTRY_SUMMARY_HEAD,
  LIST_SAFE_CHARS,
  type FullEntry,
} from '../src/entries/list';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerListEntries } from '../src/tools/entries';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call, handlers } = makeToolHarness([registerRegisterAgent, registerListEntries]);

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

// ── 옛 구현(2026-10-10 전) — 바꾸지 말 것: 이것이 "예전 응답"의 정의다 ──────────────────────────
type Raw = Record<string, unknown> & { id: number };
const pj = (v: unknown) => {
  if (!v) return null;
  try {
    return JSON.parse(String(v));
  } catch {
    return v;
  }
};
const legacySerialize = (e: Raw) => ({
  entry_id: e.id,
  workspace: e.workspace_id,
  kind: e.kind,
  from_agent_id: e.from_agent_id,
  to_role: e.to_role,
  summary: e.summary,
  decided: pj(e.decided),
  pending: pj(e.pending),
  next_actions: pj(e.next_actions),
  pointers: pj(e.pointers),
  status: e.status,
  supersedes_id: e.supersedes_id,
  created_at: e.created_at,
  acked_at: e.acked_at,
  acked_by: e.acked_by,
});
function legacyText(ws: string, opts: { role?: string; limit?: number } = {}): string {
  const n = Math.min(Math.max(Math.trunc(Number(opts.limit)) || 50, 1), 200);
  const rows = (
    opts.role
      ? sqlite
          .prepare(
            'SELECT * FROM entries WHERE workspace_id = ? AND to_role = ? ORDER BY id DESC LIMIT ?',
          )
          .all(ws, opts.role, n)
      : sqlite
          .prepare('SELECT * FROM entries WHERE workspace_id = ? ORDER BY id DESC LIMIT ?')
          .all(ws, n)
  ) as Raw[];
  return JSON.stringify(
    { workspace: ws, count: rows.length, entries: rows.map(legacySerialize) },
    null,
    2,
  );
}
const rawText = async (args: Record<string, unknown>) =>
  ((await handlers['list_entries'](args)) as { content: { text: string }[] }).content[0].text;

let seq = 0;
const insert = (ws: string, role: string, summary: string, status = 'acked') =>
  Number(
    sqlite
      .prepare(
        `INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, decided, pointers, status, created_at)
         VALUES (?, 'handoff', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ws,
        `${ws}-p-a`,
        role,
        summary,
        JSON.stringify(['결정 하나', '결정 둘']),
        JSON.stringify({ commit: 'abc1234' }),
        status,
        new Date(Date.UTC(2026, 9, 1, 0, 0, seq++)).toISOString(),
      ).lastInsertRowid,
  );
const big = (i: number) => `큰 인계 ${i} — ` + '본문 '.repeat(2000); // 약 6k 자 — 라이브 본문 중앙값(4~9k) 근처

const fe = (id: number, summary = `s${id}`): FullEntry => ({
  entry_id: id,
  workspace: 'w',
  kind: 'handoff',
  from_agent_id: 'w-p-a',
  to_role: 'r',
  summary,
  decided: ['x'.repeat(3000)],
  status: 'acked',
  supersedes_id: null,
  created_at: '2026-10-01T00:00:00.000Z',
});

describe('① 순수 함수 shapeEntryList', () => {
  test('한도 안이면 예전 모양 그대로 — 칸을 하나도 더하지 않는다', () => {
    const full = [fe(3), fe(2), fe(1)];
    const s = shapeEntryList({ workspace: 'w', full, hasMore: true });
    assert.equal(s.mode, 'full');
    assert.deepEqual(Object.keys(s.payload), ['workspace', 'count', 'entries']);
    assert.equal(
      JSON.stringify(s.payload, null, 2),
      JSON.stringify({ workspace: 'w', count: 3, entries: full }, null, 2),
    );
  });

  test('넘으면 목록 줄 — 본문 칸이 없고 요약은 앞 160자 + …', () => {
    const full = Array.from({ length: 20 }, (_, i) => fe(100 - i, '가'.repeat(500)));
    const s = shapeEntryList({ workspace: 'w', full, hasMore: false });
    assert.equal(s.mode, 'rows');
    const p = s.payload as Record<string, any>;
    assert.equal(p.too_large, true);
    assert.equal(
      p.rendered_size,
      JSON.stringify({ workspace: 'w', count: 20, entries: full }, null, 2).length,
    );
    assert.ok(p.rendered_size > LIST_SAFE_CHARS);
    assert.equal(p.limit, LIST_SAFE_CHARS);
    assert.equal(p.count, 20);
    assert.equal(p.truncated, false);
    assert.equal(p.next_before_id, null, '자르지도 않았고 더 없으면 이어 받을 것이 없다');
    for (const r of p.entries) {
      assert.deepEqual(Object.keys(r), [
        'entry_id',
        'kind',
        'status',
        'to_role',
        'from_agent_id',
        'created_at',
        'supersedes_id',
        'summary',
      ]);
      assert.equal(r.summary, '가'.repeat(ENTRY_SUMMARY_HEAD) + '…');
    }
    assert.match(p.note, /get_entry\(entry_id=<번호>, workspace="w"\)/);
    assert.ok(s.size <= LIST_SAFE_CHARS);
  });

  test('limit 너머에 더 있으면 자르지 않았어도 next_before_id = 마지막 줄', () => {
    const full = Array.from({ length: 20 }, (_, i) => fe(100 - i));
    const p = shapeEntryList({ workspace: 'w', full, hasMore: true }).payload as Record<
      string,
      any
    >;
    assert.equal(p.truncated, false);
    assert.equal(p.next_before_id, 81);
    assert.match(p.note, /before_id=81/);
  });

  test('목록 줄도 넘치면 한도에서 자르고 말한다 — 한도 안에 드는 가장 많은 줄', () => {
    const full = Array.from({ length: 200 }, (_, i) => fe(1000 - i, '나'.repeat(400)));
    const safe = 20_000;
    const s = shapeEntryList({ workspace: 'w', full, hasMore: false, safeChars: safe });
    const p = s.payload as Record<string, any>;
    assert.equal(p.truncated, true);
    assert.ok(p.count < 200 && p.count > 1);
    assert.equal(p.next_before_id, p.entries[p.count - 1].entry_id);
    assert.ok(s.size <= safe, `${s.size} <= ${safe}`);
    // 한 줄만 더 넣으면 넘는다(= 가장 많은 줄)
    const plusOne = {
      ...p,
      count: p.count + 1,
      entries: full.slice(0, p.count + 1).map((e) => entryRow(e)),
    };
    assert.ok(JSON.stringify(plusOne, null, 2).length > safe);
  });

  test('한도가 터무니없이 작아도 최소 1줄 — 이어 받기가 제자리에서 돌지 않는다', () => {
    const full = [fe(5), fe(4)];
    const p = shapeEntryList({ workspace: 'w', full, hasMore: false, safeChars: 10 })
      .payload as Record<string, any>;
    assert.equal(p.count, 1);
    assert.equal(p.next_before_id, 5);
  });

  test('요약 자르기는 코드포인트 단위 — 이모지를 반으로 가르지 않는다', () => {
    const s = 'a'.repeat(ENTRY_SUMMARY_HEAD - 1) + '😀' + 'tail';
    const r = entryRow(fe(1, s));
    assert.equal(r.summary, 'a'.repeat(ENTRY_SUMMARY_HEAD - 1) + '😀…');
    assert.equal(
      entryRow(fe(2, null as unknown as string)).summary,
      null,
      'summary 가 null 이면 던지지 않고 null 그대로(없는 값을 지어내지 않는다)',
    );
  });
});

describe('② 툴 — 되던 호출은 바이트까지 그대로', () => {
  before(async () => {
    for (const ws of ['small', 'big', 'page']) {
      const r = await call('register_agent', {
        workspace: ws,
        project: 'p',
        laptop: 'a',
        role: 'r',
      });
      assert.ok(!r.error, `셋업: ${JSON.stringify(r)}`);
    }
    for (let i = 0; i < 6; i++)
      insert('small', i % 2 ? 'r1' : 'r2', `작은 인계 ${i}`, i === 5 ? 'active' : 'acked');
    for (let i = 0; i < 12; i++) insert('big', i % 3 ? 'r1' : 'r2', big(i));
    for (let i = 0; i < 260; i++) insert('page', i % 4 ? 'r1' : 'r2', big(i));
  });

  test('작은 워크스페이스 — 옛 구현과 응답 텍스트가 같다(필터·limit 조합)', async () => {
    assert.equal(await rawText({ workspace: 'small' }), legacyText('small'));
    assert.equal(
      await rawText({ workspace: 'small', role: 'r1' }),
      legacyText('small', { role: 'r1' }),
    );
    assert.equal(
      await rawText({ workspace: 'small', limit: 2 }),
      legacyText('small', { limit: 2 }),
    );
    assert.equal(
      await rawText({ workspace: 'small', limit: -1 }),
      legacyText('small', { limit: -1 }),
    );
    assert.equal(
      await rawText({ workspace: 'big', limit: 3 }),
      legacyText('big', { limit: 3 }),
      '큰 워크스페이스도 좁히면 본문째',
    );
  });

  test('큰 워크스페이스 — 목록 줄 · 전부 담김 · 이어 받을 것 없음', async () => {
    assert.ok(
      legacyText('big').length > LIST_SAFE_CHARS,
      '셋업: 옛 응답이 한도를 넘어야 시험이 된다',
    );
    const r = await call('list_entries', { workspace: 'big' });
    assert.equal(r.mode, 'rows');
    assert.equal(r.too_large, true);
    assert.equal(r.rendered_size, legacyText('big').length, '옛 응답 크기를 그대로 밝힌다');
    assert.equal(r.count, 12);
    assert.equal(r.next_before_id, null);
    const text = await rawText({ workspace: 'big' });
    assert.ok(text.length <= LIST_SAFE_CHARS, `${text.length}`);
  });

  test('이어 받기 — next_before_id 를 따라가면 전부를 정확히 한 번씩 최신순으로', async () => {
    const all = (
      sqlite
        .prepare("SELECT id FROM entries WHERE workspace_id = 'page' ORDER BY id DESC")
        .all() as { id: number }[]
    ).map((x) => x.id);
    const seen: number[] = [];
    let before: number | undefined;
    for (let guard = 0; guard < 50; guard++) {
      const r = await call('list_entries', {
        workspace: 'page',
        limit: 200,
        ...(before !== undefined ? { before_id: before } : {}),
      });
      assert.equal(r.mode, 'rows');
      assert.ok(
        (
          await rawText({
            workspace: 'page',
            limit: 200,
            ...(before !== undefined ? { before_id: before } : {}),
          })
        ).length <= LIST_SAFE_CHARS,
      );
      seen.push(...r.entries.map((e: { entry_id: number }) => e.entry_id));
      if (r.next_before_id === null) break;
      before = r.next_before_id;
    }
    assert.deepEqual(seen, all);
  });

  test('자르지 않았어도 limit 너머에 더 있으면 next_before_id 를 준다(limit+1 조회)', async () => {
    const top = (
      sqlite
        .prepare("SELECT id FROM entries WHERE workspace_id = 'page' ORDER BY id DESC LIMIT 8")
        .all() as { id: number }[]
    ).map((x) => x.id);
    const r = await call('list_entries', { workspace: 'page', limit: 7 });
    assert.equal(r.mode, 'rows', '셋업: 본문 7건이 한도를 넘어야 한다');
    assert.equal(r.truncated, false);
    assert.deepEqual(
      r.entries.map((e: { entry_id: number }) => e.entry_id),
      top.slice(0, 7),
    );
    assert.equal(r.next_before_id, top[6]);
  });

  test('본문째 이어 받기 — before_id = 받은 것 중 가장 작은 entry_id', async () => {
    const all = (
      sqlite
        .prepare("SELECT id FROM entries WHERE workspace_id = 'small' ORDER BY id DESC")
        .all() as { id: number }[]
    ).map((x) => x.id);
    const seen: number[] = [];
    let before: number | undefined;
    for (let guard = 0; guard < 10; guard++) {
      const r = await call('list_entries', {
        workspace: 'small',
        limit: 2,
        ...(before !== undefined ? { before_id: before } : {}),
      });
      if (r.count === 0) break;
      assert.equal(r.mode, undefined, '본문째 모드는 옛 모양 그대로(mode 칸 없음)');
      seen.push(...r.entries.map((e: { entry_id: number }) => e.entry_id));
      before = Math.min(...r.entries.map((e: { entry_id: number }) => e.entry_id));
    }
    assert.deepEqual(seen, all);
  });

  test('before_id 는 다른 필터와 함께 걸린다', async () => {
    const r2 = (
      sqlite
        .prepare(
          "SELECT id FROM entries WHERE workspace_id = 'page' AND to_role = 'r2' ORDER BY id DESC",
        )
        .all() as { id: number }[]
    ).map((x) => x.id);
    const pivot = r2[10];
    const r = await call('list_entries', {
      workspace: 'page',
      role: 'r2',
      before_id: pivot,
      limit: 5,
    });
    assert.deepEqual(
      r.entries.map((e: { entry_id: number }) => e.entry_id),
      r2.slice(11, 16),
    );
    assert.ok(r.entries.every((e: { to_role: string }) => e.to_role === 'r2'));
  });

  test('호출 한 줄 로그 — 인자·모드·크기·sid', async () => {
    const lines: string[] = [];
    const spy = mock.method(console, 'log', (...a: unknown[]) => lines.push(a.join(' ')));
    try {
      // 하네스의 Handler 타입은 인자 하나다 — 진짜 SDK 는 둘째 인자로 extra(sessionId 등)를 준다.
      const withExtra = handlers['list_entries'] as unknown as (
        a: unknown,
        extra: { sessionId: string },
      ) => Promise<unknown>;
      await withExtra({ workspace: 'big', role: 'r1' }, { sessionId: 'abcdef12-3456' });
      await handlers['list_entries']({ workspace: 'small', role: 'x\ny', limit: 3 });
    } finally {
      spy.mock.restore();
    }
    const got = lines.filter((l) => l.startsWith('[list_entries]'));
    assert.equal(got.length, 2, `로그 줄: ${JSON.stringify(lines)}`);
    assert.match(
      got[0],
      /^\[list_entries\] ws=big role=r1 kind=- status=- limit=50 before=- → rows 8건 · 본문 [\d,]+자 → [\d,]+자 · sid=abcdef12$/,
    );
    assert.ok(!got[1].includes('\n'), '인자에 줄바꿈이 있어도 한 줄');
    assert.match(
      got[1],
      /^\[list_entries\] ws=small role=x y kind=- status=- limit=3 before=- → full 0건 · [\d,]+자$/,
    );
  });
});
