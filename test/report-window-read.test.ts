// get_report 블록 글 칸 창 읽기(③-1 3단계 · docs/DESIGN-anchor-requests-1019.md) — 계약을 고정한다:
//   ① 글 칸 = 글자 창 · next_offset 을 따라 이으면 원문과 글자까지 같다 · 응답마다 한도 안(머리가 커도 · 이스케이프가 많아도)
//   ② 서로게이트 쌍을 반으로 자르지 않는다 · max_chars 를 지킨다 · 끝을 넘은 offset 은 빈 창
//   ③ 배열 칸 = 항목 창(표 rows) · 섹션 안 경로(blocks[1].content)
//   ④ 거절 — 블록 없음 · 경로 꼴 · 칸 없음(쓸 수 있는 fields) · 글/배열 아님 · block 만 · 다른 모드와 섞기
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerGetReport } from '../src/tools/report';
import { REPORT_SAFE_CHARS, renderedSize } from '../src/reports/store';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerGetReport]);
const WS = 'rwr';
const A = 'rwr-p-a';
const BIG_TITLE = '제목 '.repeat(728);
const BIG_META = { tag: 'evidence', evidence: 'x'.repeat(21_400) };
// 따옴표 · 역슬래시 · 줄바꿈이 많은 diff — JSON 이스케이프로 응답이 원문보다 크게 부푼다
const DIFF = Array.from({ length: 4_000 }, (_, k) => `+ let s${k} = "a\\b\\"c"; // 줄 ${k}\n`).join('');
const EMOJI = '😀가'.repeat(30_000); // 서로게이트 쌍 + 한글
const ROWS = Array.from({ length: 900 }, (_, k) => [`행 ${k}`, 'ㅂ'.repeat(60)]);

const get = (args: Record<string, unknown>) => call('get_report', { workspace: WS, ...args });
/** next_offset 을 따라 끝까지 받아 잇는다 — 응답마다 한도 안인지도 본다 */
async function readAll(name: string, block: number, field: string, extra: Record<string, unknown> = {}) {
  let offset: number | null = 0;
  const parts: unknown[] = [];
  let calls = 0;
  while (offset !== null) {
    const r = await get({ name, block, field, offset, ...extra });
    assert.equal(r.mode, 'window', JSON.stringify(r).slice(0, 300));
    assert.ok(renderedSize(r) <= REPORT_SAFE_CHARS, `응답 ${renderedSize(r)}자 > 한도`);
    assert.equal(r.offset, offset);
    parts.push(r.kind === 'text' ? r.text : r.items);
    offset = r.next_offset;
    if (++calls > 200) throw new Error('끝나지 않는다');
  }
  return { parts, calls };
}

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  const blocks = [
    { type: 'hero', title: '머리' },
    { type: 'code', lang: 'diff', content: DIFF },
    { type: 'section', num: '01', title: '절', blocks: [{ type: 'callout', kind: 'info', text: '짧음' }, { type: 'code', content: EMOJI }] },
    { type: 'table', columns: ['a', 'b'], rows: ROWS },
  ];
  const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'big', title: BIG_TITLE, meta: BIG_META, blocks });
  assert.ok(r.id, JSON.stringify(r));
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 글 칸 창', () => {
  test('큰 머리 + 이스케이프 많은 diff — 이어 받으면 원문과 글자까지 같다 · 응답마다 한도 안 · 머리는 넘을 때만 줄임', async () => {
    const { parts, calls } = await readAll('big', 1, 'content');
    assert.equal(parts.join(''), DIFF);
    assert.ok(calls > 1, '한 번에 다 안 들어가야 시험이 된다');
    const first = await get({ name: 'big', block: 1, field: 'content' });
    assert.equal(first.head_trimmed, true, '머리 2.4만 자 + 창 → 넘으니 줄임');
    assert.equal(first.kind, 'text');
    assert.equal(first.size, DIFF.length);
    assert.equal(first.block_type, 'code');
    assert.equal(first.partial, true);
  });

  test('② 서로게이트 쌍을 자르지 않는다 · max_chars 를 지킨다 · 끝을 넘은 offset 은 빈 창', async () => {
    const { parts } = await readAll('big', 2, 'blocks[1].content', { max_chars: 7_777 });
    for (const p of parts as string[]) {
      assert.ok(p.length <= 7_777);
      assert.ok(!/[\uD800-\uDBFF]$/.test(p) && !/^[\uDC00-\uDFFF]/.test(p), '조각 끝 · 처음에 반쪽 서로게이트');
    }
    assert.equal((parts as string[]).join(''), EMOJI);
    const past = await get({ name: 'big', block: 1, field: 'content', offset: DIFF.length + 10 });
    assert.equal(past.returned, 0);
    assert.equal(past.next_offset, null);
    assert.equal(past.text, '');
  });
});

describe('③ 배열 칸 · 섹션 안', () => {
  test('표 rows = 항목 창 — 이으면 원래 줄 그대로', async () => {
    const { parts, calls } = await readAll('big', 3, 'rows');
    assert.deepEqual((parts as unknown[][]).flat(), ROWS);
    assert.ok(calls > 1);
    const one = await get({ name: 'big', block: 3, field: 'rows', offset: 5 });
    assert.equal(one.kind, 'items');
    assert.deepEqual(one.items[0], ROWS[5]);
  });
});

describe('①b 창 모드 머리는 늘 줄임(소유자 10-19 · anchor #7633) — 고른 블록 · 색인은 넘을 때만(report-window.test.ts)', () => {
  test('큰 머리 리포트 · max_chars 3000 — 머리 칸은 판 · 어디 · 상태만 · 응답이 작다(anchor 실측 27,210자 → )', async () => {
    const r = await get({ name: 'big', block: 1, field: 'content', max_chars: 3_000 });
    assert.deepEqual(Object.keys(r).slice(0, 10), ['id', 'workspaceId', 'name', 'createdAt', 'status', 'lapsedStatus', 'partial', 'total_blocks', 'head_trimmed', 'head_note']);
    for (const k of ['title', 'meta', 'meta_keys', 'agentId', 'template']) assert.equal(k in r, false, k);
    assert.match(r.head_note, /head=true/);
    assert.equal(r.returned, 3_000);
    assert.ok(renderedSize(r) < 4_500, `창 3,000자 응답이 ${renderedSize(r)}자`);
  });
  test('머리가 작아도 창 모드는 늘 줄인 머리', async () => {
    await call('register_report', { workspace: WS, from_agent_id: A, name: 'tiny', title: '작은 제목', meta: { tag: 't' }, blocks: [{ type: 'code', content: 'abc' }] });
    const r = await get({ name: 'tiny', block: 0, field: 'content' });
    assert.equal(r.text, 'abc');
    assert.equal(r.head_trimmed, true);
    assert.equal('title' in r, false);
    const full = await get({ name: 'tiny', head: true });
    assert.equal(full.title, '작은 제목', '전체 머리는 head=true');
  });
});

describe('③b 항목 하나가 혼자 한도를 넘을 때 — item_too_large(더 안쪽 경로 · 건너뛰기)', () => {
  test('섹션 안 큰 블록 — 앞 항목들은 받고, 큰 항목에서 fields(blocks[k].content) · next_offset', async () => {
    const huge = { type: 'code', content: 'z'.repeat(60_000) };
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'sect', title: '섹션', blocks: [{ type: 'section', title: '절', blocks: [{ type: 'callout', kind: 'info', text: '앞' }, huge, { type: 'callout', kind: 'info', text: '뒤' }] }] });
    assert.ok(r.id, JSON.stringify(r));
    const first = await get({ name: 'sect', block: 0, field: 'blocks' });
    assert.equal(first.returned, 1);
    assert.equal(first.next_offset, 1);
    const stuck = await get({ name: 'sect', block: 0, field: 'blocks', offset: 1 });
    assert.equal(stuck.error, 'item_too_large');
    assert.equal(stuck.at, 'blocks[1]');
    assert.deepEqual(stuck.fields[0], { path: 'blocks[1].content', kind: 'text', size: 60_000 });
    assert.equal(stuck.next_offset, 2);
    const deeper = await get({ name: 'sect', block: 0, field: stuck.fields[0].path });
    assert.equal(deeper.kind, 'text');
    const rest = await get({ name: 'sect', block: 0, field: 'blocks', offset: stuck.next_offset });
    assert.equal(rest.items[0].text, '뒤');
    // 글 항목 하나가 한도를 넘으면 그 항목 경로 자체를 글 창으로
    const r2 = await call('register_report', { workspace: WS, from_agent_id: A, name: 'longitem', title: '긴 항목', blocks: [{ type: 'conclusion', body: ['짧음', 'q'.repeat(60_000)] }] });
    assert.ok(r2.id);
    const s2 = await get({ name: 'longitem', block: 0, field: 'body', offset: 1 });
    assert.equal(s2.error, 'item_too_large');
    assert.deepEqual(s2.fields, [{ path: 'body[1]', kind: 'text', size: 60_000 }]);
    assert.equal(s2.next_offset, null);
  });
});

describe('④ 거절', () => {
  test('블록 없음 · 경로 꼴 · 칸 없음 · 글/배열 아님 · block 만 · 다른 모드와 섞기', async () => {
    assert.equal((await get({ name: 'big', block: 9, field: 'content' })).error, 'block_not_found');
    assert.equal((await get({ name: 'big', block: 1, field: 'a..b' })).error, 'field_invalid');
    const nf = await get({ name: 'big', block: 1, field: 'body' });
    assert.equal(nf.error, 'field_not_found');
    assert.equal(nf.at, 'body');
    assert.ok(nf.fields.some((f: { path: string }) => f.path === 'content'), '쓸 수 있는 칸을 알려 준다');
    assert.equal((await get({ name: 'big', block: 2, field: 'blocks[0].type' })).text, 'callout', '섹션 안 짧은 글도 창으로 받을 수 있다');
    assert.equal((await get({ name: 'big', block: 0, field: 'title' })).kind, 'text', '짧은 글도 창으로는 받을 수 있다');
    assert.equal((await get({ name: 'big', block: 1, field: 'lang', offset: 0 })).text, 'diff');
    assert.equal((await get({ name: 'big', block: 1 })).error, 'window_needs_block_and_field');
    assert.equal((await get({ name: 'big', field: 'content' })).error, 'window_needs_block_and_field');
    assert.equal((await get({ name: 'big', block: 1, field: 'content', blocks: [1] })).error, 'conflicting_modes');
    assert.equal((await get({ name: 'big', block: 1, field: 'content', head: true })).error, 'conflicting_modes');
    const num = await get({ name: 'big', block: 2, field: 'num' });
    assert.equal(num.kind, 'text');
  });

  test('글도 배열도 아닌 칸(객체 · 숫자) → field_not_windowable', async () => {
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'obj', title: '객체', blocks: [{ type: 'chart', kind: 'line', series: [{ name: 's', data: [1, 2] }], xLabels: ['a', 'b'], yAxis: { label: 'y' } }] });
    assert.ok(r.id, JSON.stringify(r));
    assert.equal((await get({ name: 'obj', block: 0, field: 'yAxis' })).error, 'field_not_windowable');
    assert.equal((await get({ name: 'obj', block: 0, field: 'series[0].data[0]' })).error, 'field_not_windowable');
  });
});
