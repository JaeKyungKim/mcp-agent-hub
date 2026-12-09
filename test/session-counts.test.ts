// 세션 요약의 수(src/messaging/session-counts.ts · ⑧) — 계약을 고정한다:
//   ① 전체 수 = 보낸 · 받은 · 미읽(손으로 센 것과 같다) — 남의 것 · 다른 상태는 안 센다
//   ② since 경계 = 그 시각 이후 첫 메시지 id — 빈 표 · 모두 앞 · 모두 뒤 · 같은 시각 · id 빈 곳 · 옛 꼴 시각(밀리초 없음) ·
//      선형 탐색과 같다(여러 시각) · 읽는 행은 log 수준
//   ③ since 뒤 수 — 보낸 쪽 id ≥ 경계 · 받은 쪽 message_id ≥ 경계 · 그 뒤 메시지가 없으면 0 · parseSince
//   ④ 실행 계획 — 모든 문장이 색인 · rowid 로 찾는다(messages 를 훑지 않는다 — 루트 규칙 · "SCAN 없음"만으로는 모자람)
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { db, sqlite } from '../src/db';
import { agents, messageTargets, messages, projects, workspaces } from '../src/db/schema';
import { SESSION_COUNT_SQL, firstMessageIdAtOrAfter, parseSince, sessionTotals } from '../src/messaging/session-counts';

const WS = 'scn-ws';
const A = 'scn-a';
const B = 'scn-b';
const C = 'scn-c';

test('② 빈 표 — 경계 없음 · 읽은 행 1', () => {
  assert.equal((sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get() as { n: number }).n, 0, '시험 전제 — 빈 표');
  assert.deepEqual(firstMessageIdAtOrAfter(0), { id: null, probes: 1 });
});

// 메시지: id 에 빈 곳 · 시각은 id 순(같은 시각 여럿) · 옛 꼴(밀리초 없음) 섞임
const BASE = Date.UTC(2026, 9, 1, 0, 0, 0);
const rows: Array<{ id: number; at: string; ms: number; from: string; to: string[]; pending: string[] }> = [];
{
  let id = 10;
  let t = BASE;
  for (let k = 0; k < 300; k++) {
    id += 1 + (k % 7 === 0 ? 5 : 0) + (k % 31 === 0 ? 40 : 0);
    t += k % 5 === 0 ? 0 : 1000 * (1 + (k % 3));
    const old = k < 60; // 옛 꼴
    const at = old ? new Date(t).toISOString().replace('.000Z', 'Z') : new Date(t).toISOString();
    const from = [A, B, C][k % 3];
    const to = k % 4 === 0 ? [B, C] : [k % 2 ? A : C];
    rows.push({ id, at, ms: t, from, to, pending: to.filter((_, j) => (k + j) % 5 === 0) });
  }
}

test('데이터 넣기', () => {
  db.insert(workspaces).values({ id: WS, name: 'scn' }).run();
  db.insert(projects).values({ id: 'scn-p', workspaceId: WS, name: 'p' }).run();
  for (const a of [A, B, C]) db.insert(agents).values({ id: a, projectId: 'scn-p', workspaceId: WS, status: 'offline' }).run();
  for (const r of rows) {
    db.insert(messages).values({ id: r.id, fromAgentId: r.from, workspaceId: WS, content: 'x'.repeat(5000), type: 'notify', createdAt: r.at }).run();
    for (const t of r.to) db.insert(messageTargets).values({ messageId: r.id, toAgentId: t, status: r.pending.includes(t) ? 'pending' : 'read' }).run();
  }
});

test('① 전체 수 — 손으로 센 것과 같다', () => {
  for (const a of [A, B, C, 'scn-nobody']) {
    const want = {
      sent: rows.filter((r) => r.from === a).length,
      received: rows.reduce((n, r) => n + r.to.filter((t) => t === a).length, 0),
      pending: rows.reduce((n, r) => n + r.pending.filter((t) => t === a).length, 0),
    };
    assert.deepEqual(sessionTotals(a), want, a);
  }
});

test('② 경계 — 모두 앞 · 모두 뒤 · 같은 시각 · 빈 곳 · 옛 꼴 · 선형 탐색과 같다 · 읽는 행은 log 수준', () => {
  const linear = (ms: number) => rows.find((r) => r.ms >= ms)?.id ?? null;
  const span = rows[rows.length - 1].id - rows[0].id + 1;
  const bound = 2 * Math.ceil(Math.log2(span + 1)) + 3;
  const probes: number[] = [];
  const cases = [BASE - 1, BASE + 10 ** 9, ...rows.map((r) => r.ms), ...rows.map((r) => r.ms + 1), ...rows.map((r) => r.ms - 1)];
  for (const ms of cases) {
    const got = firstMessageIdAtOrAfter(ms);
    assert.equal(got.id, linear(ms), `since=${new Date(ms).toISOString()}`);
    probes.push(got.probes);
  }
  assert.equal(firstMessageIdAtOrAfter(BASE - 1).id, rows[0].id);
  assert.equal(firstMessageIdAtOrAfter(BASE + 10 ** 9).id, null);
  assert.ok(Math.max(...probes) <= bound, `읽은 행 최대 ${Math.max(...probes)} > ${bound}`);
  // 옛 꼴(…:55Z)과 새 꼴(…:55.000Z) — 글자로 견주면 같은 초에서 어긋난다(Z > .) · 시각으로 견줘 맞다
  const old = rows[30];
  assert.ok(!old.at.includes('.'));
  assert.equal(firstMessageIdAtOrAfter(old.ms).id, linear(old.ms));
});

test('③ since 뒤 수 — 보낸 · 받은 · 그 뒤 메시지 없음 · parseSince', () => {
  for (const r of [rows[0], rows[100], rows[299]]) {
    for (const a of [A, B, C]) {
      const since = parseSince(new Date(r.ms).toISOString())!;
      const t = sessionTotals(a, since);
      const after = rows.filter((x) => x.ms >= r.ms);
      assert.deepEqual(
        [t.from_msg_id, t.sent_since, t.received_since],
        [after[0].id, after.filter((x) => x.from === a).length, after.reduce((n, x) => n + x.to.filter((y) => y === a).length, 0)],
        `${a} since #${r.id}`,
      );
      assert.equal(t.since, since.iso);
    }
  }
  const none = sessionTotals(A, parseSince('2099-01-01T00:00:00Z')!);
  assert.deepEqual([none.from_msg_id, none.sent_since, none.received_since], [null, 0, 0]);
  assert.equal(none.sent, rows.filter((r) => r.from === A).length, '전체 수는 그대로');
  assert.deepEqual(parseSince('2026-10-19T09:00:00+09:00'), { iso: '2026-10-19T00:00:00.000Z', ms: Date.UTC(2026, 9, 19) });
  for (const bad of ['', '   ', 'yesterday', '2026-13-45']) assert.equal(parseSince(bad), null, bad);
});

test('④ 실행 계획 — 모든 문장이 색인 · rowid 로 찾는다(messages · message_targets 를 훑지 않는다)', () => {
  for (const [name, source] of Object.entries(SESSION_COUNT_SQL)) {
    const n = (source.match(/\?/g) ?? []).length;
    const plan = (sqlite.prepare(`EXPLAIN QUERY PLAN ${source}`).all(...Array(n).fill(1)) as Array<{ detail: string }>).map((r) => r.detail);
    const lookups = plan.filter((d) => /^(SCAN|SEARCH)\b/.test(d));
    assert.ok(lookups.length > 0, `${name}: 계획이 비었다`);
    for (const d of lookups) assert.match(d, /^SEARCH\b.*\bUSING (COVERING INDEX|INDEX|INTEGER PRIMARY KEY)\b/, `${name}: ${d}`);
  }
});
