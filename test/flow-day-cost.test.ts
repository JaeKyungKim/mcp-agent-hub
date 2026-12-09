// Flow 탭 대화 줄기 — 앞 날을 열 때의 비용(리포트 #2211 파일-4 · 묶음 K · 2026-11-14 · src/flow/CLAUDE.md).
//   옛 판은 "그날 질문에 그날 뒤 답이 있나"를 보려고 그날 뒤 메시지 **전부**를 scopeMessages 로 읽었다 — 허브 전체의 받는 쪽 행 +
//   그 워크스페이스 머리 전부를 JS 로 옮겼다(앞 날일수록 · 허브가 클수록 비싸다). 이제 그날 **아직 답 없는 질문 번호**에 단 답만 찾는다
//   (덮는 색인 idx_messages_ws_meta 의 범위 안에서 ref 를 거른다 · 밖의 답은 맞는 몇 줄의 받는 쪽만 본다) · 볼 질문이 없으면 그날 뒤를 안 본다.
//   ① 같은 답 — 옛 셈(그날 뒤 전부)과 날마다 · 워크스페이스마다 줄기가 바이트까지 같다(밖에서 온 답 · 허브 알림 · 이 워크스페이스에 안 닿는 답)
//   ② 비용 — 그날 뒤에 메시지가 늘어도 JS 로 옮기는 줄 수가 그대로다(허브 전체 행에 비례하지 않는다)
//   ③ 빈 날 · 질문 없는 날 · 그날 다 답한 날 = 그날 뒤 문장을 아예 안 돌린다
//   ④ 실행 계획 — 새 문장은 덮는 색인 범위(본문 뒤 칸을 표에서 읽지 않는다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { dayRange } from '../src/flow/day';
import { dayThreads, groupThreads } from '../src/flow/threads';
import { SCOPE_SQL, scopeMessages } from '../src/flow/scope';
import { firstMessageIdAtOrAfter } from '../src/messaging/session-counts';

const A1 = 'ka-pa-a1';
const A2 = 'ka-pa-a2';
const B1 = 'kb-pb-b1';
const B2 = 'kb-pb-b2';
const C1 = 'kc-pc-c1';
const at = (day: number, h: number, m = 0, s = 0) => new Date(2026, 9, day, h, m, s).toISOString(); // 2026-10-<day> 허브 현지
const Q: Record<string, number> = {};

function msg(o: { from?: string; sys?: string; ws: string | null; to: string[]; type?: string; ref?: number; at: string; direct?: boolean }): number {
  const id = Number(
    sqlite
      .prepare('INSERT INTO messages (from_agent_id, workspace_id, content, type, ref_msg_id, is_direct, created_at, from_system) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(o.from ?? null, o.ws, `본문 ${'x'.repeat(40)}`, o.type ?? 'notify', o.ref ?? null, o.direct || o.sys ? 1 : 0, o.at, o.sys ?? null).lastInsertRowid,
  );
  for (const t of o.to) sqlite.prepare("INSERT INTO message_targets (message_id, to_agent_id, status) VALUES (?, ?, 'read')").run(id, t);
  return id;
}

/** 그날 뒤 채우개 — n 통씩(시각 순) · 워크스페이스 셋에 고르게 · 받는 쪽 한 줄씩 */
function filler(day: number, n: number) {
  for (let i = 0; i < n; i++) {
    const t = at(day, 6 + Math.floor(i / 60), i % 60);
    msg({ from: B1, ws: 'kb', to: [B2], at: t });
    if (i % 2 === 0) msg({ from: A1, ws: 'ka', to: [A2], at: t });
    if (i % 3 === 0) msg({ from: C1, ws: 'kc', to: [B1], direct: true, at: t });
  }
}

function seed() {
  const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a);
  for (const w of ['ka', 'kb', 'kc']) run('INSERT INTO workspaces (id, name) VALUES (?, ?)', w, w);
  run("INSERT INTO projects (id, workspace_id, name) VALUES ('pa', 'ka', 'pa'), ('pb', 'kb', 'pb'), ('pc', 'kc', 'pc')");
  for (const [id, ws, p] of [[A1, 'ka', 'pa'], [A2, 'ka', 'pa'], [B1, 'kb', 'pb'], [B2, 'kb', 'pb'], [C1, 'kc', 'pc']])
    run("INSERT INTO agents (id, project_id, workspace_id, status, last_seen, registered_at) VALUES (?, ?, ?, 'online', ?, ?)", id, p, ws, at(1, 0), at(1, 0));

  // 9-30 — kb 만(ka 에겐 빈 날)
  for (let i = 0; i < 5; i++) msg({ from: B1, ws: 'kb', to: [B2], at: new Date(2026, 8, 30, 10, i).toISOString() });
  // 10-01 — 그날
  Q.q1 = msg({ from: A1, ws: 'ka', to: [A2], type: 'question', at: at(1, 9) }); // 그날 뒤 ka 안의 답 → 닫힘
  Q.q2 = msg({ from: A1, ws: 'ka', to: [A2], type: 'question', at: at(1, 9, 5) }); // 끝내 답 없음 → 열림
  Q.q3 = msg({ from: B1, ws: 'kb', to: [A1], type: 'question', direct: true, at: at(1, 9, 10) }); // 밖에서 온 DM 질문 → ka 에서 DM 으로 답
  Q.q4 = msg({ from: A1, ws: 'ka', to: [B1], type: 'question', direct: true, at: at(1, 9, 15) }); // 밖으로 간 질문 → kb 에 놓인 DM 답(받는 쪽 A1)
  Q.q5 = msg({ from: A2, ws: 'ka', to: [A1], type: 'question', at: at(1, 9, 20) }); // 허브 알림이 단 답(옛 셈도 센다)
  Q.q6 = msg({ from: A1, ws: 'ka', to: [A2], type: 'question', at: at(1, 9, 25) }); // kb 안의 "답"이 ka 에 안 닿는다 → 열림
  Q.q7 = msg({ from: A1, ws: 'ka', to: [A2], type: 'question', at: at(1, 9, 30) }); // 그날 안에서 답
  msg({ from: A2, ws: 'ka', to: [A1], type: 'answer', ref: Q.q7, at: at(1, 9, 35) });
  msg({ from: A1, ws: 'ka', to: [A2], at: at(1, 9, 40) });
  Q.q8 = msg({ from: B1, ws: 'kb', to: [B2], type: 'question', at: at(1, 10) });
  Q.qc = msg({ from: C1, ws: 'kc', to: [B1], type: 'question', direct: true, at: at(1, 10, 5) });
  // 10-02 ~ 10-11 — 그날 뒤 채우개 + 답들(시각 순으로 넣는다 — id 는 시각 순 · 기간 = id 이분 탐색)
  for (let d = 2; d <= 11; d++) {
    filler(d, 30);
    const t = at(d, 12);
    if (d === 4) msg({ from: A2, ws: 'ka', to: [A1], type: 'answer', ref: Q.q1, at: t });
    if (d === 5) msg({ from: A1, ws: 'ka', to: [B1], type: 'answer', ref: Q.q3, direct: true, at: t });
    if (d === 6) msg({ from: B1, ws: 'kb', to: [A1], type: 'answer', ref: Q.q4, direct: true, at: t });
    if (d === 7) msg({ sys: 'hub:tools', ws: null, to: [A1], ref: Q.q5, at: t });
    if (d === 8) msg({ from: B1, ws: 'kb', to: [B2], type: 'answer', ref: Q.q6, at: t });
    if (d === 9) msg({ from: B2, ws: 'kb', to: [B1], type: 'answer', ref: Q.q8, at: t });
    if (d === 10) msg({ from: B1, ws: 'kb', to: [C1], type: 'answer', ref: Q.qc, direct: true, at: t });
  }
  // 10-21 — ka 질문 없는 날 · 10-23 — ka 그날 다 답한 날 · 사이사이 채우개
  for (let i = 0; i < 5; i++) msg({ from: A1, ws: 'ka', to: [A2], at: at(21, 9, i) });
  filler(22, 20);
  Q.q9 = msg({ from: A1, ws: 'ka', to: [A2], type: 'question', at: at(23, 9) });
  msg({ from: A2, ws: 'ka', to: [A1], type: 'answer', ref: Q.q9, at: at(23, 9, 30) });
  filler(24, 20);
}

/** 옛 셈 — 그날 뒤 메시지 전부를 scopeMessages 로 읽어 답 있음을 모은다(바꾸기 전 dayThreads 그대로) */
function oldDayThreads(ws: string, date: string) {
  const day = dayRange(date)!;
  const lo = firstMessageIdAtOrAfter(day.startMs).id;
  if (lo === null) return { messages: [], threads: [] };
  const hi = firstMessageIdAtOrAfter(day.endMs).id;
  const scope = scopeMessages(ws, lo, hi);
  const answered = new Set<number>();
  for (const m of scope.messages) if (m.ref !== null) answered.add(m.ref);
  if (hi !== null) for (const m of scopeMessages(ws, hi, null, scope.agents).messages) if (m.ref !== null) answered.add(m.ref);
  return { messages: scope.messages, threads: groupThreads(scope.messages, answered) };
}

/** 이 동안 준비한 문장 · JS 로 옮긴 줄 수(all 의 길이 + get 의 한 줄) */
function readsDuring(fn: () => void): { rows: number; sources: string[] } {
  let rows = 0;
  const sources: string[] = [];
  const original = sqlite.prepare;
  (sqlite as unknown as { prepare: typeof sqlite.prepare }).prepare = function (this: unknown, source: string) {
    const st = original.call(sqlite, source);
    sources.push(source);
    const all = st.all.bind(st) as (...a: unknown[]) => unknown[];
    const get = st.get.bind(st) as (...a: unknown[]) => unknown;
    (st as unknown as { all: typeof all }).all = (...a: unknown[]) => {
      const r = all(...a);
      rows += r.length;
      return r;
    };
    (st as unknown as { get: typeof get }).get = (...a: unknown[]) => {
      const r = get(...a);
      if (r !== undefined) rows += 1;
      return r;
    };
    return st;
  } as unknown as typeof sqlite.prepare;
  try {
    fn();
  } finally {
    delete (sqlite as unknown as { prepare?: typeof sqlite.prepare }).prepare;
  }
  return { rows, sources };
}

const LATER_SQL = (): readonly string[] => [SCOPE_SQL.repliesFrom, SCOPE_SQL.noWsRepliesFrom, SCOPE_SQL.otherWorkspaces];

before(() => seed());
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 같은 답 — 옛 셈(그날 뒤 전부 읽기)과 같다', () => {
  test('그날(10-01) ka — 열림 = 끝내 답 없는 q2 · ka 에 안 닿는 답만 받은 q6(밖에서 온 답 · 허브 알림 · 밖에 놓인 DM 답은 닫힘)', () => {
    const t = dayThreads('ka', dayRange('2026-10-01')!).threads;
    assert.deepEqual(t.flatMap((x) => x.openQuestions).sort((a, b) => a - b), [Q.q2, Q.q6]);
  });

  test('날마다(9-29 ~ 10-26) · 워크스페이스마다(셋 + 없는 것) 줄기가 바이트까지 같다', () => {
    let days = 0;
    let open = 0;
    for (const ws of ['ka', 'kb', 'kc', 'kz']) {
      for (let d = new Date(2026, 8, 29); d <= new Date(2026, 9, 26); d.setDate(d.getDate() + 1)) {
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const now = dayThreads(ws, dayRange(date)!);
        const old = oldDayThreads(ws, date);
        assert.equal(JSON.stringify(now.threads), JSON.stringify(old.threads), `${ws} ${date}`);
        assert.equal(JSON.stringify(now.messages), JSON.stringify(old.messages), `${ws} ${date} 메시지`);
        days++;
        open += now.threads.flatMap((x) => x.openQuestions).length;
      }
    }
    assert.ok(days >= 100 && open >= 2, `대조가 헛돌았다(${days}날 · 답 없는 질문 ${open})`);
  });
});

describe('② 비용 — 그날 뒤 행에 비례하지 않는다', () => {
  test('앞 날(10-01)을 열 때 JS 로 옮기는 줄 수 — 그날 뒤 메시지가 수백 통 늘어도 그대로(옛 판 = 그날 뒤 받는 쪽 행 전부)', () => {
    const day = dayRange('2026-10-01')!;
    const first = readsDuring(() => dayThreads('ka', day));
    // 그날 뒤에 더 쌓는다(앞 날이 될수록 옛 판이 읽던 것) — 답 없는 질문 번호에 단 것은 없다
    filler(25, 60);
    filler(26, 60);
    const second = readsDuring(() => dayThreads('ka', day));
    assert.ok(first.rows < 120, `줄 수 ${first.rows} — 그날 크기(메시지 · 받는 쪽 · 에이전트 · 경계 탐색) 정도여야 한다`);
    assert.ok(second.rows - first.rows <= 4, `그날 뒤 220통을 더하자 줄 수가 ${first.rows} → ${second.rows}(경계 탐색 몇 번 말고는 그대로여야 한다)`);
  });
});

describe('③ 볼 질문이 없으면 그날 뒤를 안 본다', () => {
  for (const [label, ws, date] of [
    ['빈 날(ka 의 9-30 — kb 만 있었다)', 'ka', '2026-09-30'],
    ['질문 없는 날(ka 의 10-21)', 'ka', '2026-10-21'],
    ['그날 다 답한 날(ka 의 10-23)', 'ka', '2026-10-23'],
  ] as const) {
    test(label, () => {
      const r = readsDuring(() => dayThreads(ws, dayRange(date)!));
      const later = LATER_SQL();
      assert.ok(later.every((s) => typeof s === 'string'), '그날 뒤 문장(SCOPE_SQL) 이 없다');
      assert.deepEqual(r.sources.filter((s) => later.includes(s)), [], '그날 뒤 문장을 돌렸다');
      assert.ok(r.rows < 60, `줄 수 ${r.rows} — 그날 뒤를 읽었다`);
    });
  }
});

describe('④ 실행 계획 — 그날 뒤 문장은 덮는 색인 범위', () => {
  test('repliesFrom · noWsRepliesFrom = idx_messages_ws_meta 범위(workspace_id · id) · 본문 뒤 칸을 표에서 읽지 않는다', () => {
    const plan = (s: string) =>
      (sqlite.prepare(`EXPLAIN QUERY PLAN ${s}`).all(...Array((s.match(/\?/g) ?? []).length).fill('[1]')) as Array<{ detail: string }>).map((p) => p.detail).join(' | ');
    for (const k of ['repliesFrom', 'noWsRepliesFrom'] as const) {
      const sql = (SCOPE_SQL as Record<string, string>)[k];
      assert.equal(typeof sql, 'string', `SCOPE_SQL.${k} 가 없다`);
      const p = plan(sql);
      assert.match(p, /SEARCH messages USING COVERING INDEX idx_messages_ws_meta \(workspace_id=\? AND id>\?\)/, `${k}: ${p}`);
      assert.doesNotMatch(p, /SCAN messages/, `${k}: ${p}`);
    }
  });
});
