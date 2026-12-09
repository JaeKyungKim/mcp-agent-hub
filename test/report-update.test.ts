// update_report_blocks(src/tools/report-update.ts · 설계 docs/DESIGN-report-block-update.md) — 계약을 고정한다:
//   ① 새 판 INSERT 하나(옛 판은 그대로 · 주소 불변) · 옮긴 블록은 바탕 판과 바이트까지 같다 · 저자 = from_agent_id · 템플릿 그대로
//   ② register_report 와 같은 길 — 검색 색인이 새 판으로 · 상태 풀림(status_lapsed) · 밝힌 상태는 새 판에 묶임
//   ③ 바탕 판 확인 — 최신본이 아니면 base_conflict(최신 판 번호 · 저자 · 시각) · 남의 이름의 판이면 base_not_found · 아무것도 안 씀
//   ④ 신원 — 그 워크스페이스 에이전트만 · 세션 신원과 같아야
//   ⑤ 거절은 쓰지 않는다 — wrapped_block · validation_failed(op_index) · op_invalid · no_change
//   ⑥ 큰 리포트(get_report 가 색인을 주는 판)의 블록 하나 고치기 · meta 얕은 합치기
//   ⑦ 바탕 판 확인과 넣기가 한 immediate 트랜잭션 안에 있다(소스 관문 — 동기 실행이라 끼어들기를 시험으로 만들 수 없다)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerGetReport, registerSetReportStatus } from '../src/tools/report';
import { registerUpdateReportBlocks, updateReportBlocksInputSchema } from '../src/tools/report-update';
import { z } from 'zod';
import { insertReportVersionInTx } from '../src/reports/register';
import { REPORT_SAFE_CHARS } from '../src/reports/store';
import { sqlite } from '../src/db';
import { pinSessionAgent } from '../src/mcp/session-identity';
import { searchHub } from '../src/search/store';
import { makeToolHarness, type ToolResult } from './helpers';

const { call, handlers } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerGetReport,
  registerSetReportStatus,
  registerUpdateReportBlocks,
]);
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse((await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid })).content[0].text);

const WS = 'rub';
const A = 'rub-p-a';
const B = 'rub-p-b';
const OTHER = 'rub-other-p-a';

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'b' });
  await call('register_agent', { workspace: 'rub-other', project: 'p', laptop: 'a' });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const BLOCKS = [
  { type: 'hero', title: '머리' },
  { type: 'section', num: '01', title: '배경', blocks: [{ type: 'bullets', items: [{ text: '하나' }] }] },
  { type: 'callout', kind: 'info', text: 'oldcalloutword 알림' },
  { type: 'table', columns: ['a', 'b'], rows: [['1', '2']] },
  { type: 'conclusion', title: '맺음', body: '끝' },
];
const reg = async (name: string, extra: Record<string, unknown> = {}) => {
  const r = await call('register_report', { workspace: WS, from_agent_id: A, name, title: `제목 ${name}`, template: 'design-report', meta: { tag: 't', date: 'd' }, blocks: BLOCKS, ...extra });
  assert.ok(r.id, JSON.stringify(r));
  return r as { id: number; version: number };
};
const upd = (args: Record<string, unknown>) => call('update_report_blocks', { workspace: WS, from_agent_id: A, ...args });
const row = (id: number) => sqlite.prepare('SELECT id, agent_id AS agentId, template, name, title, data FROM reports WHERE id = ?').get(id) as {
  id: number; agentId: string | null; template: string; name: string; title: string; data: string;
};
const versions = (name: string) => (sqlite.prepare('SELECT COUNT(*) AS c FROM reports WHERE workspace_id = ? AND name = ?').get(WS, name) as { c: number }).c;
const callout = (text: string) => ({ type: 'callout', kind: 'good', text });

describe('① 새 판 INSERT · 옛 판 그대로 · 옮긴 블록은 바이트까지', () => {
  test('replace 하나 — 새 id · version 2 · 저자 · 템플릿 · 제목 · 옛 판 data 그대로', async () => {
    const base = await reg('one', { template: 'tpl-one' });
    const before = row(base.id).data;
    const r = await call('update_report_blocks', { workspace: WS, from_agent_id: B, name: 'one', base_id: base.id, ops: [{ op: 'replace', i: 2, block: callout('바꿈') }] });
    assert.ok(r.id > base.id, JSON.stringify(r));
    assert.equal(r.version, 2);
    assert.equal(r.base_id, base.id);
    assert.equal(r.path, `/reports/${r.id}`);
    assert.deepEqual(r.applied, { replaced: 1, inserted: 0, removed: 0 });
    assert.equal(r.blocks, 5);
    assert.equal(r.readable_whole, true);
    assert.ok(r.rendered_size > 0 && r.rendered_size <= REPORT_SAFE_CHARS);
    assert.equal(row(base.id).data, before);
    const nw = row(r.id);
    assert.equal(nw.agentId, B);
    assert.equal(nw.template, 'tpl-one');
    assert.equal(nw.title, '제목 one');
    const a = JSON.parse(before);
    const b = JSON.parse(nw.data);
    for (const k of [0, 1, 3, 4]) assert.equal(JSON.stringify(b.blocks[k]), JSON.stringify(a.blocks[k]));
    assert.deepEqual(b.blocks[2], callout('바꿈'));
    assert.deepEqual(b.meta, a.meta);
  });

  test('섞기 — 번호는 바탕 판 기준 · get_report 가 같은 결과를 준다', async () => {
    const base = await reg('mix');
    const r = await upd({
      name: 'mix', base_id: base.id,
      ops: [
        { op: 'insert', before: 1, block: callout('넣음') },
        { op: 'remove', i: 0 },
        { op: 'replace', i: 3, block: callout('표 대신'), expect_type: 'table' },
        { op: 'insert', before: 5, block: callout('맨 끝') },
      ],
    });
    assert.deepEqual(r.applied, { replaced: 1, inserted: 2, removed: 1 });
    const g = await call('get_report', { workspace: WS, name: 'mix' });
    assert.equal(g.id, r.id);
    assert.deepEqual(g.blocks.map((x: { type: string; text?: string; title?: string }) => x.text ?? x.title), ['넣음', '배경', 'oldcalloutword 알림', '표 대신', '맺음', '맨 끝']);
  });

  test('옛 꼴 블록(지금 스키마에 없는 칸)도 옮길 때는 바탕 판 그대로 — 허브가 다시 다듬지 않는다', async () => {
    // 스키마가 칸을 줄이기 전에 저장된 판을 흉내 낸다(넣는 길은 같은 함수)
    const data = JSON.stringify({ meta: null, blocks: [{ type: 'callout', kind: 'info', text: '옛 블록', legacy: 1 }, { type: 'hero', title: '머리' }] });
    sqlite.transaction(() => insertReportVersionInTx({ workspace: WS, agentId: A, template: 'design-report', name: 'legacy', title: '옛 판', data, declared: null })).immediate();
    const base = sqlite.prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?').get(WS, 'legacy') as { id: number };
    const r = await upd({ name: 'legacy', base_id: base.id, ops: [{ op: 'replace', i: 1, block: { type: 'hero', title: '새 머리' } }] });
    assert.ok(r.id, JSON.stringify(r));
    assert.deepEqual(JSON.parse(row(r.id).data).blocks[0], { type: 'callout', kind: 'info', text: '옛 블록', legacy: 1 });
  });

  test('넣은 블록은 register_report 와 같은 꼴로 저장된다(검증 결과 — 섹션 blocks 기본값)', async () => {
    const base = await reg('norm');
    const r = await upd({ name: 'norm', base_id: base.id, ops: [{ op: 'insert', before: 0, block: { type: 'section', num: '00', title: '새 절' } }] });
    assert.deepEqual(JSON.parse(row(r.id).data).blocks[0], { type: 'section', num: '00', title: '새 절', blocks: [] });
  });
});

describe('② register_report 와 같은 길 — 색인 · 상태', () => {
  test('검색 색인이 새 판으로 옮겨 간다(뺀 블록의 말은 더 안 나온다)', async () => {
    const base = await reg('srch');
    assert.ok(searchHub('oldcalloutword', { workspace: WS }).hits.some((h) => h.ref === 'srch'));
    await upd({ name: 'srch', base_id: base.id, ops: [{ op: 'replace', i: 2, block: callout('newcalloutword 바뀐 알림') }] });
    assert.ok(searchHub('newcalloutword', { workspace: WS }).hits.some((h) => h.ref === 'srch'));
    assert.ok(!searchHub('oldcalloutword', { workspace: WS }).hits.some((h) => h.ref === 'srch'));
  });

  test('이전 판의 상태는 풀리고 status_lapsed 로 알린다 · 밝힌 상태는 새 판에 묶인다', async () => {
    const base = await reg('st');
    const s = await call('set_report_status', { workspace: WS, name: 'st', state: 'on_hold', reason: '기다림', from_agent_id: A });
    assert.equal(s.status?.state, 'on_hold', JSON.stringify(s));
    const r = await upd({ name: 'st', base_id: base.id, ops: [{ op: 'remove', i: 4 }] });
    assert.equal(r.status_lapsed?.state, 'on_hold', JSON.stringify(r));
    const r2 = await upd({ name: 'st', base_id: r.id, ops: [{ op: 'remove', i: 3 }], status: 'awaiting_decision', decider: 'user' });
    assert.equal(r2.status?.state, 'awaiting_decision', JSON.stringify(r2));
    const g = await call('get_report', { workspace: WS, name: 'st' });
    assert.equal(g.status?.state, 'awaiting_decision');
  });

  test('밝힌 상태가 틀리면 넣기 전에 거절(판이 쌓이지 않는다)', async () => {
    const base = await reg('st-bad');
    const r = await upd({ name: 'st-bad', base_id: base.id, ops: [{ op: 'remove', i: 0 }], status: 'awaiting_decision' });
    assert.ok(r.error, JSON.stringify(r));
    assert.equal(versions('st-bad'), 1);
  });
});

describe('③ 바탕 판 확인', () => {
  test('그 사이 남이 새 판을 올렸으면 base_conflict — 최신 판 번호 · 저자 · 시각 · 아무것도 안 씀', async () => {
    const base = await reg('race');
    const theirs = await call('update_report_blocks', { workspace: WS, from_agent_id: B, name: 'race', base_id: base.id, ops: [{ op: 'remove', i: 0 }] });
    assert.ok(theirs.id, JSON.stringify(theirs));
    const mine = await upd({ name: 'race', base_id: base.id, ops: [{ op: 'replace', i: 1, block: callout('내 것') }] });
    assert.equal(mine.error, 'base_conflict');
    assert.equal(mine.latest_id, theirs.id);
    assert.equal(mine.latest_agent, B);
    assert.ok(typeof mine.latest_at === 'string' && mine.latest_at.length > 0);
    assert.equal(versions('race'), 2);
    // register_report 로 올린 판도 같다
    const third = await reg('race');
    const again = await upd({ name: 'race', base_id: theirs.id, ops: [{ op: 'remove', i: 0 }] });
    assert.equal(again.error, 'base_conflict');
    assert.equal(again.latest_id, third.id);
  });

  test('base_id 가 그 이름의 판이 아니면 base_not_found · 이름이 없으면 report_not_found', async () => {
    const one = await reg('bn-a');
    const other = await reg('bn-b');
    const r = await upd({ name: 'bn-a', base_id: other.id, ops: [{ op: 'remove', i: 0 }] });
    assert.equal(r.error, 'base_not_found');
    assert.equal(r.latest_id, one.id);
    assert.equal((await upd({ name: 'bn-a', base_id: 999_999, ops: [{ op: 'remove', i: 0 }] })).error, 'base_not_found');
    assert.equal((await upd({ name: 'nope', base_id: one.id, ops: [{ op: 'remove', i: 0 }] })).error, 'report_not_found');
    assert.equal(versions('bn-a'), 1);
  });
});

describe('④ 신원', () => {
  test('다른 워크스페이스 · 없는 에이전트면 agent_not_in_workspace · 세션 신원과 다르면 identity_mismatch', async () => {
    const base = await reg('who');
    const op = [{ op: 'remove', i: 0 }];
    assert.equal((await upd({ name: 'who', base_id: base.id, ops: op, from_agent_id: OTHER })).error, 'agent_not_in_workspace');
    assert.equal((await upd({ name: 'who', base_id: base.id, ops: op, from_agent_id: 'nobody' })).error, 'agent_not_in_workspace');
    pinSessionAgent('sid-rub-b', { method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: B } } });
    const spoof = await callIn('sid-rub-b', 'update_report_blocks', { workspace: WS, name: 'who', base_id: base.id, ops: op, from_agent_id: A });
    assert.equal(spoof.error, 'identity_mismatch');
    assert.equal(versions('who'), 1);
    const own = await callIn('sid-rub-b', 'update_report_blocks', { workspace: WS, name: 'who', base_id: base.id, ops: op, from_agent_id: B });
    assert.ok(own.id, JSON.stringify(own));
  });
});

describe('⑤ 거절은 아무것도 쓰지 않는다', () => {
  test('get_report 부분 응답의 {i, block} 을 그대로 넣으면 wrapped_block', async () => {
    const base = await reg('wrap');
    const part = await call('get_report', { workspace: WS, name: 'wrap', blocks: [2] });
    const r = await upd({ name: 'wrap', base_id: base.id, ops: [{ op: 'replace', i: 2, block: part.blocks[0] }] });
    assert.equal(r.error, 'wrapped_block');
    assert.equal(r.op_index, 0);
    const ok = await upd({ name: 'wrap', base_id: base.id, ops: [{ op: 'replace', i: 2, block: { ...part.blocks[0].block, text: '풀어서 넣음' } }] });
    assert.ok(ok.id, JSON.stringify(ok));
  });

  test('validation_failed — 틀린 블록을 넣은 연산 번호(op_index) · meta 의 틀린 값', async () => {
    const base = await reg('val');
    const r = await upd({ name: 'val', base_id: base.id, ops: [{ op: 'remove', i: 0 }, { op: 'insert', before: 3, block: { type: 'callout', kind: 'nope', text: 'x' } }] });
    assert.equal(r.error, 'validation_failed', JSON.stringify(r));
    assert.equal(r.op_index, 1);
    assert.ok(r.issues.length > 0 && r.issues.every((x: { op_index?: number }) => x.op_index === 1));
    const m = await upd({ name: 'val', base_id: base.id, ops: [{ op: 'remove', i: 0 }], meta: { layout: 'wide' } });
    assert.equal(m.error, 'validation_failed');
    assert.equal(m.op_index, null);
    assert.equal(versions('val'), 1);
  });

  test('op_invalid — 연산에 받지 않는 칸 · 빠진 칸 · 모르는 op', async () => {
    const base = await reg('opi');
    const a = await upd({ name: 'opi', base_id: base.id, ops: [{ op: 'remove', i: 0, block: callout('?') }] });
    assert.equal(a.error, 'op_invalid');
    assert.deepEqual(a.fields, ['block']);
    const b = await upd({ name: 'opi', base_id: base.id, ops: [{ op: 'replace', i: 1 }] });
    assert.equal(b.error, 'op_invalid');
    assert.deepEqual(b.fields, ['block']);
    const c = await upd({ name: 'opi', base_id: base.id, ops: [{ op: 'remove', i: 0 }, { op: 'move', i: 1 }] });
    assert.equal(c.error, 'op_invalid');
    assert.equal(c.op_index, 1);
    assert.equal(versions('opi'), 1);
  });

  test('범위 · 충돌 · expect_type 은 block-ops 의 거절을 그대로(op_index 와 함께)', async () => {
    const base = await reg('rng');
    assert.equal((await upd({ name: 'rng', base_id: base.id, ops: [{ op: 'remove', i: 5 }] })).error, 'op_index_out_of_range');
    assert.equal((await upd({ name: 'rng', base_id: base.id, ops: [{ op: 'remove', i: 1 }, { op: 'remove', i: 1 }] })).error, 'op_conflict');
    const t = await upd({ name: 'rng', base_id: base.id, ops: [{ op: 'remove', i: 0, expect_type: 'table' }] });
    assert.equal(t.error, 'op_target_mismatch');
    assert.equal(t.actual, 'hero');
    assert.equal(versions('rng'), 1);
  });

  test('no_change — 같은 블록 · 같은 제목 · 같은 meta 면 판을 쌓지 않는다 · 제목이나 meta 만 바뀌어도 새 판', async () => {
    const base = await reg('same');
    const r = await upd({ name: 'same', base_id: base.id, ops: [{ op: 'replace', i: 3, block: BLOCKS[3] }], title: '제목 same', meta: { tag: 't', nope: null } });
    assert.equal(r.error, 'no_change', JSON.stringify(r));
    assert.equal(versions('same'), 1);
    const t = await upd({ name: 'same', base_id: base.id, ops: [{ op: 'replace', i: 3, block: BLOCKS[3] }], title: '새 제목' });
    assert.ok(t.id, JSON.stringify(t));
    assert.equal(row(t.id).title, '새 제목');
    const m = await upd({ name: 'same', base_id: t.id, ops: [{ op: 'replace', i: 3, block: BLOCKS[3] }], meta: { footer: 'f' } });
    assert.ok(m.id, JSON.stringify(m));
  });
});

describe('⑥ 큰 리포트 · meta', () => {
  test('읽기 한도를 넘는 판의 블록 하나 — 옮긴 블록은 바이트까지 · readable_whole=false', async () => {
    const big = Array.from({ length: 30 }, (_, k) => ({ type: 'callout', kind: 'info', text: `큰 블록 ${k} ` + '가나다라마바사 '.repeat(250) }));
    const base = await reg('big', { blocks: big });
    const g = await call('get_report', { workspace: WS, name: 'big' });
    assert.equal(g.too_large, true, '시험 전제 — 통째로는 못 읽는 판');
    const r = await upd({ name: 'big', base_id: g.id, ops: [{ op: 'replace', i: 17, block: callout('하나만 고침'), expect_type: 'callout' }] });
    assert.equal(r.readable_whole, false);
    assert.ok(r.rendered_size > REPORT_SAFE_CHARS);
    const oldData = row(base.id).data;
    const newData = row(r.id).data;
    const before17 = JSON.stringify(JSON.parse(oldData).blocks.slice(0, 17)).slice(1, -1);
    const after17 = JSON.stringify(JSON.parse(oldData).blocks.slice(18)).slice(1, -1);
    assert.ok(newData.includes(before17) && newData.includes(after17));
    assert.equal(JSON.parse(newData).blocks[17].text, '하나만 고침');
  });

  test('meta 얕은 합치기 — 준 키만 · null 은 지움 · 안 준 키 그대로', async () => {
    const base = await reg('meta');
    const r = await upd({ name: 'meta', base_id: base.id, ops: [{ op: 'remove', i: 4 }], meta: { date: null, footer: 'f' } });
    assert.deepEqual(JSON.parse(row(r.id).data).meta, { tag: 't', footer: 'f' });
    const r2 = await upd({ name: 'meta', base_id: r.id, ops: [{ op: 'remove', i: 3 }] });
    assert.deepEqual(JSON.parse(row(r2.id).data).meta, { tag: 't', footer: 'f' });
  });
});

describe('⑦ 바탕 판 확인과 넣기는 한 immediate 트랜잭션', () => {
  test('insertReportVersionInTx 는 트랜잭션 밖에서 던진다', () => {
    assert.throws(
      () => insertReportVersionInTx({ workspace: WS, agentId: A, template: 'design-report', name: 'x', title: 'x', data: '{"meta":null,"blocks":[]}', declared: null }),
      /트랜잭션 안에서만/,
    );
  });

  test('소스 — 최신본 조회 · 바탕 판 비교 · 넣기가 같은 db.transaction(…, immediate) 호출 안에 있다', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'tools', 'report-update.ts'), 'utf8');
    const at = src.indexOf('db.transaction(');
    assert.ok(at > 0, 'db.transaction 호출을 못 찾았다');
    assert.equal(src.indexOf('db.transaction(', at + 1), -1, '트랜잭션은 하나여야 한다');
    let depth = 0;
    let end = -1;
    for (let k = at + 'db.transaction('.length - 1; k < src.length; k++) {
      if (src[k] === '(') depth++;
      else if (src[k] === ')' && --depth === 0) { end = k; break; }
    }
    const tx = src.slice(at, end + 1);
    assert.match(tx, /behavior:\s*'immediate'/);
    for (const needle of ['ORDER BY id DESC LIMIT 1', 'latest.id !== base_id', 'insertReportVersionInTx(']) {
      assert.ok(tx.includes(needle), `트랜잭션 안에 ${needle} 가 없다`);
      assert.equal(src.split(needle).length - 1, 1, `${needle} 는 트랜잭션 안 한 곳에만`);
    }
  });
});

describe('⑧ 길 안내 — register_report · get_report 부분 응답의 note', () => {
  const baseIdOf = (note: string) => Number(/base_id=(\d+)/.exec(note)?.[1]);

  test('register_report(name 있음)의 note 가 update_report_blocks 와 이 판의 base_id 를 알려 준다 · name 없으면 말하지 않는다', async () => {
    const r = await reg('hint-reg');
    const note = (r as unknown as { note: string }).note;
    assert.ok(note.includes(`update_report_blocks(workspace="${WS}", name="hint-reg", base_id=${r.id}`), note);
    const anon = await call('register_report', { workspace: WS, from_agent_id: A, title: '이름 없음', blocks: BLOCKS });
    assert.ok(anon.id);
    assert.ok(!String(anon.note).includes('update_report_blocks'), anon.note);
  });

  test('부분 응답(고른 블록 · 색인)에 note — 적힌 base_id 로 그대로 고치면 된다(왕복)', async () => {
    const base = await reg('hint-get');
    const picked = await call('get_report', { workspace: WS, name: 'hint-get', blocks: [2] });
    assert.match(picked.note, /update_report_blocks\(workspace="rub", name="hint-get"/);
    assert.equal(baseIdOf(picked.note), base.id);
    const idx = await call('get_report', { workspace: WS, name: 'hint-get', blocks_only: true });
    assert.equal(baseIdOf(idx.note), base.id);
    const r = await upd({ name: 'hint-get', base_id: baseIdOf(picked.note), ops: [{ op: 'replace', i: picked.blocks[0].i, block: { ...picked.blocks[0].block, text: '안내대로 고침' } }] });
    assert.ok(r.id, JSON.stringify(r));
  });

  test('한도를 넘어 색인으로 갈아탄 응답의 note 에도 · 통째 응답에는 싣지 않는다(예전과 같은 응답)', async () => {
    const big = Array.from({ length: 30 }, (_, k) => ({ type: 'callout', kind: 'info', text: `큰 블록 ${k} ` + '가나다라마바사 '.repeat(250) }));
    const base = await reg('hint-big', { blocks: big });
    const g = await call('get_report', { workspace: WS, name: 'hint-big' });
    assert.equal(g.too_large, true);
    assert.match(g.note, /blocks=\[/);
    assert.equal(baseIdOf(g.note), base.id);
    const whole = await call('get_report', { workspace: WS, name: 'hint-reg' });
    assert.ok(Array.isArray(whole.blocks) && whole.partial === undefined);
    assert.equal('note' in whole, false);
  });

  test('name 없는 리포트의 부분 응답에는 고치는 길을 적지 않는다(이 툴로 못 고친다)', async () => {
    const anon = await call('register_report', { workspace: WS, from_agent_id: A, title: '이름 없음 2', blocks: BLOCKS });
    const p = await call('get_report', { id: anon.id, blocks: [0] });
    assert.equal('note' in p, false);
    const i = await call('get_report', { id: anon.id, blocks_only: true });
    assert.equal('note' in i, false);
  });
});

describe('⑨ 경고 — 검증은 지나가지만 화면에서 깨지는 것(src/reports/lint.ts)', () => {
  const mdTable = { type: 'callout', kind: 'info', text: '결과\n\n| 칸 | 예측 | 값 |\n| --- | --- | --- |\n| A1 | T | T |' };

  test('register_report — 걸리면 warnings(맨 위 번호 · 경로) · 판은 그대로 들어간다 · 깨끗하면 칸이 없다', async () => {
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'warn-reg', title: '경고 시험', blocks: [{ type: 'hero', title: '머리' }, mdTable] });
    assert.ok(r.id, JSON.stringify(r));
    assert.equal(versions('warn-reg'), 1);
    assert.deepEqual(r.warnings.map((w: { code: string; i: number; path: string }) => [w.code, w.i, w.path]), [['markdown_table_in_text', 1, 'blocks[1].text']]);
    assert.equal('warnings_total' in r, false);
    const clean = await reg('warn-clean');
    assert.equal('warnings' in clean, false);
  });

  test('register_report — 긴 제목 · 상한을 넘으면 warnings_total', async () => {
    const many = Array.from({ length: 25 }, () => ({ type: 'callout', kind: 'info', text: 'a<br>b' }));
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'warn-many', title: '가'.repeat(301), blocks: many });
    assert.equal(r.warnings.length, 20);
    assert.equal(r.warnings_total, 26);
    assert.equal(r.warnings[0].code, 'long_title');
  });

  test('update_report_blocks — 넣은 · 바꾼 블록만 본다(옮긴 블록의 옛 문제는 되풀이하지 않는다) · 번호는 결과 판 기준', async () => {
    const base = await call('register_report', { workspace: WS, from_agent_id: A, name: 'warn-upd', title: '가'.repeat(301), blocks: [mdTable, { type: 'hero', title: '머리' }] });
    assert.equal(base.warnings.length, 2);
    const clean = await upd({ name: 'warn-upd', base_id: base.id, ops: [{ op: 'replace', i: 1, block: { type: 'hero', title: '새 머리' } }] });
    assert.ok(clean.id, JSON.stringify(clean));
    assert.equal('warnings' in clean, false, '옮긴 블록 0 의 표 · 바꾸지 않은 긴 제목은 다시 알리지 않는다');
    const bad = await upd({ name: 'warn-upd', base_id: clean.id, ops: [{ op: 'insert', before: 0, block: mdTable }] });
    assert.deepEqual(bad.warnings.map((w: { code: string; i: number }) => [w.code, w.i]), [['markdown_table_in_text', 0]]);
    const title = await upd({ name: 'warn-upd', base_id: bad.id, ops: [{ op: 'remove', i: 0 }], title: '나'.repeat(301) });
    assert.deepEqual(title.warnings.map((w: { code: string }) => w.code), ['long_title']);
  });
});

describe('⑩ 칸 고치기(③-2) — edit_text · replace_rows 를 툴 길로', () => {
  // 큰 code 블록(옛 꼴 칸 legacy 포함) + 표 — 바탕은 DB 에 바로 넣는다(지금 스키마에 없는 칸을 남기려고)
  const BIG = Array.from({ length: 4000 }, (_, k) => `line ${k} 가나다라마바사아자차`).join('\n');
  const seed = (name: string) => {
    const data = JSON.stringify({ meta: null, blocks: [
      { type: 'hero', title: '머리' },
      { type: 'code', lang: 'txt', content: BIG, legacy: 1 },
      { type: 'table', columns: ['a'], rows: [['1'], ['2'], ['3']] },
      { type: 'callout', kind: 'info', text: '알림 글' },
    ] });
    sqlite.transaction(() => insertReportVersionInTx({ workspace: WS, agentId: A, template: 'design-report', name, title: `제목 ${name}`, data, declared: null })).immediate();
    return (sqlite.prepare('SELECT MAX(id) AS id FROM reports WHERE workspace_id = ? AND name = ?').get(WS, name) as { id: number }).id;
  };

  test('창으로 읽은 자리 그대로 edit_text — 그 칸만 바뀐다 · 옛 꼴 칸 그대로 · 나머지 블록 바이트까지 · text_edits · 보낸 글은 작다', async () => {
    const id = seed('edit-big');
    const at = BIG.indexOf('line 2500 ');
    const w = await call('get_report', { workspace: WS, name: 'edit-big', block: 1, field: 'content', offset: at, max_chars: 40 });
    assert.equal(w.mode, 'window', JSON.stringify(w).slice(0, 300));
    const expect = (w.text as string).slice(0, 'line 2500'.length);
    assert.equal(expect, 'line 2500');
    const ops = [{ op: 'edit_text', i: 1, field: 'content', offset: w.offset, expect, insert: 'LINE 2500 (고침)' }];
    const r = await upd({ name: 'edit-big', base_id: id, ops });
    assert.ok(r.id, JSON.stringify(r));
    assert.deepEqual(r.applied, { replaced: 0, inserted: 0, removed: 0, text_edits: 1 });
    assert.ok(JSON.stringify(ops).length < 200 && BIG.length > 50_000, `블록 통째(${BIG.length}자) 대신 200자 안`);
    const oldB = JSON.parse(row(id).data).blocks;
    const newB = JSON.parse(row(r.id).data).blocks;
    assert.deepEqual(newB[1], { ...oldB[1], content: BIG.slice(0, at) + 'LINE 2500 (고침)' + BIG.slice(at + 'line 2500'.length) });
    assert.equal(newB[1].legacy, 1, '칸만 고친 블록은 다듬지 않는다(옛 꼴 칸이 남는다)');
    for (const k of [0, 2, 3]) assert.equal(JSON.stringify(newB[k]), JSON.stringify(oldB[k]));
    const again = await call('get_report', { workspace: WS, name: 'edit-big', block: 1, field: 'content', offset: at, max_chars: 20 });
    assert.ok((again.text as string).startsWith('LINE 2500 (고침)'));
  });

  test('replace_rows · 같은 블록에 겹치지 않는 고치기 둘 · 다른 블록 edit_text 를 한 번에 — row_edits · text_edits', async () => {
    const id = seed('edit-rows');
    const r = await upd({ name: 'edit-rows', base_id: id, ops: [
      { op: 'replace_rows', i: 2, field: 'rows', from: 2, to: 3, rows: [['셋'], ['넷']] },
      { op: 'replace_rows', i: 2, field: 'rows', from: 0, to: 1, rows: [] },
      { op: 'edit_text', i: 3, field: 'text', offset: 3, expect: '글', insert: '문장' },
    ] });
    assert.ok(r.id, JSON.stringify(r));
    assert.deepEqual(r.applied, { replaced: 0, inserted: 0, removed: 0, text_edits: 1, row_edits: 2 });
    const b = JSON.parse(row(r.id).data).blocks;
    assert.deepEqual(b[2].rows, [['2'], ['셋'], ['넷']]);
    assert.equal(b[3].text, '알림 문장');
  });

  test('거절은 쓰지 않는다 — expect 다름(실제 글) · 고친 결과가 검증에 걸리면 validation_failed(op_index) · 섞기 op_conflict', async () => {
    const id = seed('edit-reject');
    const n = versions('edit-reject');
    const m = await upd({ name: 'edit-reject', base_id: id, ops: [{ op: 'edit_text', i: 3, field: 'text', offset: 0, expect: '공지', insert: 'x' }] });
    assert.deepEqual([m.error, m.op_index, m.actual], ['op_target_mismatch', 0, '알림']);
    const v = await upd({ name: 'edit-reject', base_id: id, ops: [{ op: 'remove', i: 0 }, { op: 'replace_rows', i: 2, field: 'rows', from: 0, to: 1, rows: [123] }] });
    assert.deepEqual([v.error, v.op_index], ['validation_failed', 1]);
    const c = await upd({ name: 'edit-reject', base_id: id, ops: [{ op: 'replace', i: 3, block: callout('x') }, { op: 'edit_text', i: 3, field: 'text', offset: 0, expect: '알림', insert: 'x' }] });
    assert.deepEqual([c.error, c.op_index], ['op_conflict', 1]);
    const d = await upd({ name: 'edit-reject', base_id: id, ops: [{ op: 'edit_text', i: 3, field: 'text', offset: 0, expect: '알림', insert: 'x', delete: 2 }] });
    assert.deepEqual([d.error, d.fields], ['op_invalid', ['delete']]);
    assert.equal(versions('edit-reject'), n);
  });

  test('인자 스키마(라이브는 SDK 가 이것으로 거른다 — 시험 하네스는 핸들러를 바로 부른다)가 두 연산을 받는다', () => {
    const schema = z.object(updateReportBlocksInputSchema);
    const base = { workspace: WS, name: 'x', from_agent_id: A, base_id: 1 };
    for (const op of [
      { op: 'edit_text', i: 1, field: 'content', offset: 0, expect: 'a', insert: 'b' },
      { op: 'replace_rows', i: 2, field: 'rows', from: 0, to: 1, rows: [['x']] },
    ]) {
      const r = schema.safeParse({ ...base, ops: [op] });
      assert.ok(r.success, JSON.stringify(r.error?.issues));
      assert.deepEqual(r.data!.ops[0], op);
    }
    assert.equal(schema.safeParse({ ...base, ops: [{ op: 'move', i: 0 }] }).success, false);
  });

  test('경고는 고친 블록도 본다 — edit_text 로 마크다운 표를 넣으면 warnings · 같은 글로 바꾸면 no_change', async () => {
    const id = seed('edit-warn');
    const r = await upd({ name: 'edit-warn', base_id: id, ops: [{ op: 'edit_text', i: 3, field: 'text', offset: 0, expect: '알림', insert: '| a | b |\n|---|---|\n| 1 | 2 |\n알림' }] });
    assert.deepEqual(r.warnings.map((w: { code: string; i: number }) => [w.code, w.i]), [['markdown_table_in_text', 3]]);
    const same = await upd({ name: 'edit-warn', base_id: r.id, ops: [{ op: 'edit_text', i: 3, field: 'text', offset: 0, expect: '|', insert: '|' }] });
    assert.equal(same.error, 'no_change');
  });
});
