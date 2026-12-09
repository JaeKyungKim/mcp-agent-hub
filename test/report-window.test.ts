// get_report 큰 리포트 읽기(③-1 · docs/DESIGN-anchor-requests-1019.md 리뷰 · 소유자 결정 "머리는 넘을 때만 줄임") — 계약을 고정한다:
//   ① 부분 응답(고른 블록 · 색인 · 한도 초과 색인)은 한도 안이면 머리를 그대로(예전과 같은 칸) · 넘을 때만 제목 앞 160자 + meta_keys
//   ② head=true = 블록 없이 머리 통째 · 다른 모드와 섞으면 conflicting_modes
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
const WS = 'rwin';
const A = 'rwin-p-a';
const BIG_TITLE = '제목 '.repeat(728); // 2,184자 — #1175(2,183자) 꼴
const BIG_META = { tag: 'evidence', evidence: 'x'.repeat(21_400), date: '2026-10-19' }; // meta 약 2.15만 자 — #1175(21,504자) 꼴
const mid = (k: number) => ({ type: 'callout', kind: 'info', text: `중간 블록 ${k} ` + '나'.repeat(9_000) });

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  const small = await call('register_report', { workspace: WS, from_agent_id: A, name: 'small', title: '작은 것', meta: { tag: 't' }, blocks: [{ type: 'hero', title: '머리' }, mid(0)] });
  assert.ok(small.id, JSON.stringify(small));
  const big = await call('register_report', { workspace: WS, from_agent_id: A, name: 'bighead', title: BIG_TITLE, meta: BIG_META, blocks: [{ type: 'hero', title: '머리' }, mid(1), mid(2), mid(3)] });
  assert.ok(big.id, JSON.stringify(big));
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 부분 응답 머리 — 넘을 때만 줄임', () => {
  test('한도 안이면 그대로 — 제목 · meta 통째 · head_trimmed 없음', async () => {
    for (const args of [{ blocks: [1] }, { blocks_only: true }]) {
      const r = await call('get_report', { workspace: WS, name: 'small', ...args });
      assert.equal(r.title, '작은 것');
      assert.deepEqual(r.meta, { tag: 't' });
      assert.equal('head_trimmed' in r, false);
      assert.equal('meta_keys' in r, false);
    }
    // 머리가 커도 응답이 한도 안이면 그대로(색인은 작다)
    const idx = await call('get_report', { workspace: WS, name: 'bighead', blocks_only: true });
    assert.equal(idx.title, BIG_TITLE);
    assert.equal('head_trimmed' in idx, false);
  });

  test('넘으면 제목 앞 160자 · meta 대신 meta_keys · head_note 에 head=true 길 · 응답은 한도 안', async () => {
    const r = await call('get_report', { workspace: WS, name: 'bighead', blocks: [1, 2] });
    assert.equal(r.head_trimmed, true);
    assert.equal([...r.title].length, 161, '160자 + …');
    assert.ok(BIG_TITLE.startsWith(r.title.slice(0, -1)));
    assert.equal('meta' in r, false);
    const stored = await call('get_report', { workspace: WS, name: 'bighead', head: true });
    assert.deepEqual(r.meta_keys.map((m: { key: string }) => m.key), Object.keys(stored.meta), '저장된 meta 의 칸 순서 그대로');
    assert.ok(r.meta_keys.find((m: { key: string; size: number }) => m.key === 'evidence').size > 21_000);
    assert.match(r.head_note, /head=true/);
    assert.equal(r.blocks.length, 2, '블록은 그대로');
    assert.ok(renderedSize(r) <= REPORT_SAFE_CHARS, `줄인 응답 ${renderedSize(r)}자`);
    // 칸 순서 — 제목 자리에 제목, meta 자리에 meta_keys
    const keys = Object.keys(r);
    assert.ok(keys.indexOf('title') < keys.indexOf('meta_keys') && keys.indexOf('meta_keys') < keys.indexOf('blocks'));
  });

  test('한도 초과 색인(기본 호출)도 넘을 때만 — 통째 응답이 아니면 같은 규칙', async () => {
    const r = await call('get_report', { workspace: WS, name: 'bighead' });
    assert.equal(r.too_large, true);
    // 색인 + 큰 머리 = 한도 안이면 그대로
    assert.equal(r.title, BIG_TITLE);
    assert.equal('head_trimmed' in r, false);
  });
});

describe('② head=true', () => {
  test('블록 없이 머리 통째 · mode head · total_blocks', async () => {
    const r = await call('get_report', { workspace: WS, name: 'bighead', head: true });
    assert.equal(r.mode, 'head');
    assert.equal(r.title, BIG_TITLE);
    assert.deepEqual(r.meta, BIG_META);
    assert.equal(r.total_blocks, 4);
    assert.equal('blocks' in r, false);
  });
  test('다른 모드와 섞으면 conflicting_modes', async () => {
    assert.equal((await call('get_report', { workspace: WS, name: 'bighead', head: true, blocks: [0] })).error, 'conflicting_modes');
    assert.equal((await call('get_report', { workspace: WS, name: 'bighead', head: true, blocks_only: true })).error, 'conflicting_modes');
  });
});

describe('③ 색인의 fields — blocks=[i] 로도 못 읽는 큰 블록의 줄에만', () => {
  test('큰 code 블록 줄에 fields(path · kind · size) · 나머지 줄은 예전 그대로', async () => {
    const giant = { type: 'code', lang: 'diff', content: '+ 줄 하나\n'.repeat(8_000) };
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'giant', title: '큰 블록', blocks: [{ type: 'hero', title: '머리' }, giant, mid(4)] });
    assert.ok(r.id, JSON.stringify(r));
    const idx = await call('get_report', { workspace: WS, name: 'giant', blocks_only: true });
    const [e0, e1, e2] = idx.block_index;
    assert.equal('fields' in e0, false);
    assert.equal('fields' in e2, false, '한도 안 블록은 예전 줄 그대로');
    assert.deepEqual(e1.fields[0], { path: 'content', kind: 'text', size: giant.content.length });
    assert.deepEqual(Object.keys(e1), ['i', 'type', 'size', 'label', 'fields']);
    const auto = await call('get_report', { workspace: WS, name: 'giant' });
    assert.equal(auto.too_large, true);
    assert.deepEqual(auto.block_index[1].fields[0].path, 'content');
  });
});
