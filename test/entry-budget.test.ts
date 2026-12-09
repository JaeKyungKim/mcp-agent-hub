// 엔트리 한 건의 크기(src/entries/fit.ts) — 2026-10-21 create_entry #873 실례: 저장은 됐는데 응답이 한도를 넘어
// 가드가 오류로 바꿨고(쓰기는 이미 된 뒤), 그 엔트리는 get_entry · get_latest 로도 못 읽었다.
//   A. create_entry 는 저장 전에 가장 큰 응답 꼴로 재서 넘으면 entry_too_large · 쓰기 0
//   B. 그래도 큰 엔트리(A 전에 저장된 것)를 돌려주는 get_entry · get_latest · ack_entry 는 줄여 싣는다
// 큰 엔트리는 실제로 만든다 — 한도는 운영과 같은 값(REPORT_SAFE_CHARS 기본 40,000).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerCreateEntry, registerGetLatest, registerGetEntry, registerAckEntry } from '../src/tools/entries';
import { registerAllTools } from '../src/tools/registry';
import { ENTRY_SAFE_CHARS, FIT_SUMMARY_HEAD, FIT_ITEM_HEAD } from '../src/entries/fit';
import { makeToolHarness } from './helpers';

const { call, handlers } = makeToolHarness([registerRegisterAgent, registerCreateEntry, registerGetLatest, registerGetEntry, registerAckEntry]);
const text = async (name: string, args: Record<string, unknown>) => (await handlers[name](args)).content[0].text;
const LIMIT = ENTRY_SAFE_CHARS;

const WS = 'eb';
const AUTHOR = 'eb-p-a';
// 인수자 — 라이브 최장(60자)에 가까운 긴 ID: 인수 확인 뒤에도 get_latest 가 한도 안이어야 한다
const ACKER_PROJECT = 'acker-' + 'q'.repeat(48);
const ACKER = `${WS}-${ACKER_PROJECT}-b`;

const countEntries = () => (sqlite.prepare('SELECT COUNT(*) c FROM entries').get() as { c: number }).c;
const statusOf = (id: number) => (sqlite.prepare('SELECT status FROM entries WHERE id = ?').get(id) as { status: string }).status;

/** 본문 칸이 고루 찬 엔트리 — pointers 를 n 자로(#873 은 pointers 가 32,974자였다) */
const bigArgs = (role: string, n: number, extra: Record<string, unknown> = {}) => ({
  workspace: WS,
  kind: 'handoff',
  from_agent_id: AUTHOR,
  to_role: role,
  summary: '요약 ' + '가'.repeat(1500),
  decided: Array.from({ length: 10 }, (_, i) => `결정 ${i} ` + '나'.repeat(200)),
  pending: Array.from({ length: 10 }, (_, i) => `남은 ${i} ` + '다'.repeat(250)),
  next_actions: Array.from({ length: 10 }, (_, i) => `다음 ${i} ` + '라'.repeat(450)),
  pointers: { notes: '마'.repeat(n), commit: 'abc1234' },
  ...extra,
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: ACKER_PROJECT, laptop: 'b' });
  assert.ok(ACKER.length >= 55, `시험 전제: 긴 인수자 ID(${ACKER.length}자)`);
});

describe('A. create_entry — 저장 전에 재서 받을 수 없는 엔트리는 만들지 않는다', () => {
  test('넘으면 entry_too_large · 쓰기 0(행 · 정정 대상 상태 그대로) · 가장 큰 칸을 짚는다', async () => {
    const first = await call('create_entry', bigArgs('r-over', 100));
    assert.equal(first.status, 'active');
    const before = countEntries();
    const out = await call('create_entry', bigArgs('r-over', 33_000, { supersedes: first.entry_id }));
    assert.equal(out.error, 'entry_too_large');
    assert.equal(out.written, false);
    assert.equal(out.limit, LIMIT);
    assert.ok(out.rendered_size > LIMIT);
    assert.ok(out.field_sizes.pointers > 33_000);
    assert.match(out.message, /가장 큰 칸 = pointers/);
    assert.match(out.message, /저장하지 않았습니다/);
    assert.ok(JSON.stringify(out).length < 2_000, '거절 응답 자체는 작다');
    assert.equal(countEntries(), before, '행이 늘지 않는다');
    assert.equal(statusOf(first.entry_id), 'active', '정정 대상도 그대로(대체되지 않는다)');
    // get_latest 는 여전히 앞 것을 준다
    const latest = await call('get_latest', { workspace: WS, role: 'r-over' });
    assert.equal(latest.entry.entry_id, first.entry_id);
  });

  test('받아들인 가장 큰 엔트리도 긴 ID 로 인수 확인한 뒤 get_latest · get_entry 가 한도 안 — 그리고 거절 경계는 한도에 가깝다', async () => {
    // pointers 길이로 경계를 찾는다(이분 탐색 · 성공하면 실제로 저장된다)
    let lo = 20_000;
    let hi = 40_000;
    let okId = 0;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const out = await call('create_entry', bigArgs(`r-edge-${mid}`, mid));
      if (out.error === undefined) {
        lo = mid;
        okId = out.entry_id;
      } else {
        assert.equal(out.error, 'entry_too_large');
        hi = mid - 1;
      }
    }
    assert.ok(okId > 0, '경계 아래 하나는 받아들여야 한다');
    const role = `r-edge-${lo}`;
    // 가장 크게 실리는 꼴로 만든다: 긴 ID 가 인수 확인(acked 는 대체돼도 acked 로 남는다 — 계보만 기록)
    await call('ack_entry', { entry_id: okId, by_agent_id: ACKER });
    assert.equal(statusOf(okId), 'acked');
    const entryText = await text('get_entry', { entry_id: okId, workspace: WS });
    assert.ok(entryText.length <= LIMIT, `get_entry ${entryText.length}`);
    // get_latest 는 active 만 준다 — 한 단 더 들여쓴 꼴은 같은 엔트리를 그 모양으로 다시 잰다
    const asLatest = JSON.stringify({ workspace: WS, role, kind: 'handoff', found: true, entry: JSON.parse(entryText) }, null, 2);
    assert.ok(asLatest.length <= LIMIT, `get_latest 꼴 ${asLatest.length}`);
    // 머리 공간(긴 번호 · 인수자 자리)은 한도의 1% 안 — 쓸 수 있는 엔트리를 크게 깎지 않는다
    assert.ok(LIMIT - asLatest.length < LIMIT * 0.01, `경계와 한도 사이 ${LIMIT - asLatest.length}자`);
  });

  test('한도 안이면 예전 응답 그대로(바이트) — 정정 안내 칸 포함', async () => {
    const a = await call('create_entry', { workspace: WS, kind: 'report', from_agent_id: AUTHOR, to_role: 'r-same', summary: 's1', decided: ['d'], pointers: { commit: 'x' } });
    await call('ack_entry', { entry_id: a.entry_id, by_agent_id: ACKER });
    const t = await text('create_entry', { workspace: WS, kind: 'report', from_agent_id: AUTHOR, to_role: 'r-same', summary: 's2', supersedes: a.entry_id });
    const id = JSON.parse(t).entry_id as number;
    const row = sqlite.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Record<string, unknown>;
    // 옛 구현(2026-10-23 전)의 응답 — 바꾸지 말 것
    const legacy = {
      entry_id: row.id, workspace: row.workspace_id, kind: row.kind, from_agent_id: row.from_agent_id, to_role: row.to_role,
      summary: row.summary, decided: null, pending: null, next_actions: null, pointers: null, status: row.status,
      supersedes_id: row.supersedes_id, created_at: row.created_at, acked_at: row.acked_at, acked_by: row.acked_by,
      supersede_note: `정정 대상 #${a.entry_id}는 이미 acked 상태였습니다 — 상태 전이 없이 계보만 기록했습니다.`,
      note: 'to_role 기반. 인수자는 get_latest(workspace, role, kind)로 수령.',
    };
    assert.equal(t, JSON.stringify(legacy, null, 2));
    const lt = await text('get_latest', { workspace: WS, role: 'r-same', kind: 'report' });
    const { supersede_note: _s, note: _n, ...entry } = legacy;
    assert.equal(lt, JSON.stringify({ workspace: WS, role: 'r-same', kind: 'report', found: true, entry }, null, 2));
    const lt2 = await text('get_latest', { workspace: WS, role: 'r-same' });
    assert.equal(lt2, JSON.stringify({ workspace: WS, role: 'r-same', kind: null, found: true, entry }, null, 2));
  });
});

// ── B ──────────────────────────────────────────────────────────────────────────────────────────
/** A 전에 저장된 꼴(#873) — 툴을 거치지 않고 행을 바로 넣는다 */
function insertLegacy(role: string, body: { summary: string; decided: string[]; pointers: Record<string, unknown> }): number {
  const r = sqlite
    .prepare(
      `INSERT INTO entries (workspace_id, kind, from_agent_id, to_role, summary, decided, pending, next_actions, pointers, status, created_at)
       VALUES (?, 'handoff', ?, ?, ?, ?, NULL, NULL, ?, 'active', '2026-10-21T07:41:42.000Z')`,
    )
    .run(WS, AUTHOR, role, body.summary, JSON.stringify(body.decided), JSON.stringify(body.pointers));
  return Number(r.lastInsertRowid);
}
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const cp = (s: string) => [...s].length;

/** 라이브와 같은 길(registerAllTools — 모르는 인자 거절 + 응답 예산 가드) */
function liveHarness() {
  const hs: Record<string, (a: unknown, e: unknown) => Promise<{ content: { text: string }[] }>> = {};
  registerAllTools({ registerTool: (n: string, _c: unknown, h: (typeof hs)[string]) => void (hs[n] = h) } as unknown as McpServer);
  return async (name: string, args: Record<string, unknown>) => (await hs[name](args, {})).content[0].text;
}

describe('B. 큰 엔트리를 돌려주는 툴 — 한도 안이면 예전 그대로 · 넘으면 칸마다 앞부분 + 크기', () => {
  let bigId = 0;
  before(() => {
    bigId = insertLegacy('r-legacy', {
      summary: '요약다' + '😀'.repeat(1200), // 홀수 칸 뒤 이모지 — UTF-16 으로 자르면 쌍 한가운데가 잘린다
      decided: Array.from({ length: 12 }, (_, i) => `결정 ${i} ` + '나'.repeat(400)),
      pointers: { notes: '마'.repeat(33_000), commit: 'abc1234', docs: ['a.md', 'b.md'] },
    });
  });

  test('get_entry — 칸마다 앞부분(요약 · 항목 · 포인터 열쇠마다) + too_large · rendered_size · field_sizes(원래 크기) · 메타 그대로', async () => {
    const t = await text('get_entry', { entry_id: bigId, workspace: WS });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const e = JSON.parse(t);
    assert.equal(e.too_large, true);
    assert.ok(e.rendered_size > LIMIT);
    assert.equal(e.limit, LIMIT);
    assert.ok(e.field_sizes.pointers > 33_000);
    assert.ok(e.field_sizes.decided > 4_800);
    assert.equal(e.entry_id, bigId);
    assert.equal(e.status, 'active');
    assert.equal(e.to_role, 'r-legacy');
    assert.equal(e.created_at, '2026-10-21T07:41:42.000Z');
    assert.equal(cp(e.summary), FIT_SUMMARY_HEAD + 1);
    assert.doesNotMatch(e.summary, loneSurrogate);
    assert.equal(e.decided.length, 12);
    for (const d of e.decided) assert.ok(cp(d) <= FIT_ITEM_HEAD + 1);
    assert.deepEqual(Object.keys(e.pointers), ['notes', 'commit', 'docs']);
    assert.equal(cp(e.pointers.notes), FIT_ITEM_HEAD + 1);
    assert.equal(e.pointers.commit, 'abc1234');
    assert.match(e.note, /대시보드/);
  });

  test('get_latest — 한 단 더 들여쓴 꼴로 재서 줄인다(found · 바깥 칸 그대로)', async () => {
    const t = await text('get_latest', { workspace: WS, role: 'r-legacy', kind: 'handoff' });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const o = JSON.parse(t);
    assert.equal(o.found, true);
    assert.equal(o.role, 'r-legacy');
    assert.equal(o.kind, 'handoff');
    assert.equal(o.entry.entry_id, bigId);
    assert.equal(o.entry.too_large, true);
  });

  test('라이브 길(registerAllTools)에서도 response_too_large 가 아니다', async () => {
    const live = liveHarness();
    const e = JSON.parse(await live('get_entry', { entry_id: bigId, workspace: WS }));
    assert.equal(e.error, undefined);
    assert.equal(e.too_large, true);
  });

  test('ack_entry — 인수 확인은 기록되고 응답도 받을 수 있다(오류로 안 보인다)', async () => {
    const id = insertLegacy('r-legacy-ack', { summary: 's', decided: [], pointers: { notes: '마'.repeat(41_000) } });
    const t = await text('ack_entry', { entry_id: id, by_agent_id: ACKER });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const e = JSON.parse(t);
    assert.equal(e.status, 'acked');
    assert.equal(e.acked_by, ACKER);
    assert.equal(e.too_large, true);
    assert.equal(statusOf(id), 'acked');
  });

  test('항목이 수천 개라 앞부분으로도 넘으면 본문 칸을 비우고 요약 앞부분과 크기만', async () => {
    const id = insertLegacy('r-legacy-many', { summary: '많다', decided: Array.from({ length: 3000 }, (_, i) => `항목 ${i} ` + '바'.repeat(60)), pointers: {} });
    const t = await text('get_entry', { entry_id: id, workspace: WS });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const e = JSON.parse(t);
    assert.equal(e.too_large, true);
    assert.equal(e.decided, null);
    assert.ok(e.field_sizes.decided > 190_000);
    assert.equal(e.summary, '많다');
    assert.match(e.note, /크기만/);
  });

  test('한도 안이면 get_entry · ack_entry 도 예전 응답 그대로(바이트)', async () => {
    const a = await call('create_entry', { workspace: WS, kind: 'handoff', from_agent_id: AUTHOR, to_role: 'r-small', summary: 's', next_actions: ['n'], pointers: { k: [1, 2] } });
    const legacyOf = (id: number) => {
      const row = sqlite.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Record<string, unknown>;
      const pj = (v: unknown) => (v ? JSON.parse(String(v)) : null);
      return JSON.stringify({
        entry_id: row.id, workspace: row.workspace_id, kind: row.kind, from_agent_id: row.from_agent_id, to_role: row.to_role,
        summary: row.summary, decided: pj(row.decided), pending: pj(row.pending), next_actions: pj(row.next_actions), pointers: pj(row.pointers),
        status: row.status, supersedes_id: row.supersedes_id, created_at: row.created_at, acked_at: row.acked_at, acked_by: row.acked_by,
      }, null, 2);
    };
    assert.equal(await text('get_entry', { entry_id: a.entry_id, workspace: WS }), legacyOf(a.entry_id));
    assert.equal(await text('ack_entry', { entry_id: a.entry_id, by_agent_id: ACKER }), legacyOf(a.entry_id));
  });
});
