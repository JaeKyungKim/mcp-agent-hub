// "대상에서 나온 글" 표식(src/reports/provenance.ts · 2026-10-22 · 1-2) — get_report 머리가 meta.provenance 를 읽어 안내를 싣는다.
//   ① untrustedOf — 표식이 있을 때만(untrusted_content === true) · source 없으면 unknown
//   ② get_report 의 모든 모드(통째 · 머리 · 색인 · 고른 블록 · 창)에 untrusted_content{source, notice} — 창 모드는 머리를 늘 줄여도 남는다
//   ③ 표식 없는 리포트는 칸이 없다(예전과 같은 응답)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerGetReport } from '../src/tools/report';
import { untrustedOf, UNTRUSTED_NOTICE } from '../src/reports/provenance';

/** 이미 DB 에 남은 리포트가 단 표식의 꼴(10-28 까지 증거 변환기가 달았다 — 그 변환기는 걷었다) */
const TARGET_PROVENANCE = { untrusted_content: true as const, source: 'analysis_target' as const };
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerGetReport]);
const WS = 'rprov';
const A = 'rprov-p-a';
const BLOCKS = [
  { type: 'hero', title: '머리' },
  { type: 'callout', kind: 'warn', text: '안내' },
  { type: 'section', num: '01', title: '절', blocks: [{ type: 'callout', kind: 'info', text: '본문' }] },
];

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  const a = await call('register_report', { workspace: WS, from_agent_id: A, name: 'marked', title: '표식 있음', meta: { tag: 't', provenance: { ...TARGET_PROVENANCE } }, blocks: BLOCKS });
  assert.ok(a.id, JSON.stringify(a));
  const b = await call('register_report', { workspace: WS, from_agent_id: A, name: 'plain', title: '표식 없음', meta: { tag: 't' }, blocks: BLOCKS });
  assert.ok(b.id, JSON.stringify(b));
});
after(() => {
  try {
    sqlite.close();
  } catch {
    /* 이미 닫힘 */
  }
  rmSync(TEST_TMP_DIR, { recursive: true, force: true });
});

describe('① untrustedOf', () => {
  test('표식이 있을 때만 · source 없으면 unknown', () => {
    assert.deepEqual(untrustedOf({ provenance: { untrusted_content: true, source: 'analysis_target' } }), { source: 'analysis_target', notice: UNTRUSTED_NOTICE });
    assert.deepEqual(untrustedOf({ provenance: { untrusted_content: true } }), { source: 'unknown', notice: UNTRUSTED_NOTICE });
    for (const m of [null, undefined, {}, { provenance: null }, { provenance: { untrusted_content: false } }, { provenance: { untrusted_content: 'true' } }, { provenance: 'x' }]) {
      assert.equal(untrustedOf(m), null, JSON.stringify(m));
    }
  });
});

describe('② get_report 머리 — 모든 모드', () => {
  const get = (args: Record<string, unknown>) => call('get_report', { workspace: WS, ...args });
  const MODES: [string, Record<string, unknown>][] = [
    ['통째', {}],
    ['머리', { head: true }],
    ['색인', { blocks_only: true }],
    ['고른 블록', { blocks: [1] }],
    ['창', { block: 1, field: 'text' }],
  ];
  for (const [label, args] of MODES) {
    test(`${label} — 표식 있는 판에 untrusted_content · 없는 판엔 칸이 없다`, async () => {
      const m = await get({ name: 'marked', ...args });
      assert.deepEqual(m.untrusted_content, { source: 'analysis_target', notice: UNTRUSTED_NOTICE }, JSON.stringify(m).slice(0, 300));
      const p = await get({ name: 'plain', ...args });
      assert.ok(!('untrusted_content' in p), `${label}: 표식 없는 판에 칸이 생겼다`);
    });
  }
});
