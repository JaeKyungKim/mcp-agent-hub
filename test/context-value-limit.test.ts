import './setup-testdb';

// 컨텍스트 값 상한 1,000,000자(소유자 10-29 · src/context/value-limit.ts) + 이름 규칙 나눠 쓰기.
// 지키는 것: 경계(정확히 한도 = 통과 · 한 글자 넘음 = 거절) · 거절은 아무것도 쓰지 않는다(값 · 스냅샷 · 검색 색인) ·
// patch_context 도 치환 결과로 같은 한도 · 큰 깨진 JSON 은 파싱 전에 크기로 거절 · 거절 문구와 툴 설명이 나눠 쓰는 법을 싣는다 ·
// 규칙대로 나눠 쓴 조각 · 목차가 지금 읽기 툴로 그대로 읽힌다(읽는 쪽 코드는 바꾸지 않았다).
// 돌연변이 = test/mutations/context-value-limit.ts
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerSearchHub } from '../src/tools/search-hub';
import { CONTEXT_SPLIT_RULE, CONTEXT_VALUE_MAX_CHARS } from '../src/context/value-limit';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerSetContext, registerGetContext, registerPatchContext, registerSearchHub]);
const WS = 'limitws';
const MAX = CONTEXT_VALUE_MAX_CHARS;

const snapshots = (key: string) =>
  (sqlite.prepare('SELECT COUNT(*) c FROM context_snapshots WHERE workspace_id = ? AND key = ?').get(WS, key) as { c: number }).c;
const chunks = (key: string) =>
  sqlite.prepare("SELECT item, body FROM search_chunks WHERE kind = 'context' AND workspace_id = ? AND ref = ? ORDER BY id").all(WS, key);
const stored = (key: string) =>
  (sqlite.prepare('SELECT value FROM shared_context WHERE workspace_id = ? AND key = ?').get(WS, key) as { value: string } | undefined)?.value;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});

describe('컨텍스트 값 상한 1,000,000자', () => {
  test('① set_context — 정확히 한도는 저장 · 한 글자 넘으면 value_too_large 이고 아무것도 안 쓴다', async () => {
    assert.equal(MAX, 1_000_000);
    const okRes = await call('set_context', { key: 'edge/at', value: 'a'.repeat(MAX), workspace: WS });
    assert.equal(okRes.action, 'created');
    assert.equal(okRes.size, MAX);

    const res = await call('set_context', { key: 'edge/over', value: 'a'.repeat(MAX + 1), workspace: WS });
    assert.equal(res.error, 'value_too_large');
    assert.equal(res.size, MAX + 1);
    assert.equal(res.limit, MAX);
    assert.equal(stored('edge/over'), undefined, '값 없음');
    assert.equal(chunks('edge/over').length, 0, '색인 없음');
    const got = await call('get_context', { key: 'edge/over', workspace: WS });
    assert.equal(got.found, false);
  });

  test('② set_context 덮어쓰기 거절 — 옛 값 · 스냅샷 · 색인이 그대로', async () => {
    await call('set_context', { key: 'keep', value: '{"a":"옛 값"}', workspace: WS });
    const snapBefore = snapshots('keep');
    const chunkBefore = JSON.stringify(chunks('keep'));
    const res = await call('set_context', { key: 'keep', value: 'b'.repeat(MAX + 10), workspace: WS });
    assert.equal(res.error, 'value_too_large');
    assert.equal(stored('keep'), '{"a":"옛 값"}');
    assert.equal(snapshots('keep'), snapBefore, '스냅샷 칸을 쓰지 않는다');
    assert.equal(JSON.stringify(chunks('keep')), chunkBefore, '색인 그대로');
  });

  test('③ patch_context — 치환 결과가 한도를 넘으면 value_too_large · 정확히 한도는 통과', async () => {
    const base = 'x'.repeat(MAX - 5) + 'TAIL';
    await call('set_context', { key: 'grow', value: base, workspace: WS });
    const snapBefore = snapshots('grow');
    const chunkBefore = JSON.stringify(chunks('grow'));

    const over = await call('patch_context', { key: 'grow', workspace: WS, old_text: 'TAIL', new_text: 'TAIL-xx', expected_count: 1 });
    assert.equal(over.error, 'value_too_large');
    assert.equal(over.size, MAX + 2);
    assert.equal(over.limit, MAX);
    assert.ok(over.message.startsWith('치환 결과가 1,000,002자로 '), over.message.slice(0, 40));
    assert.equal(stored('grow'), base, '값 그대로');
    assert.equal(snapshots('grow'), snapBefore, '스냅샷 그대로');
    assert.equal(JSON.stringify(chunks('grow')), chunkBefore, '색인 그대로');

    const at = await call('patch_context', { key: 'grow', workspace: WS, old_text: 'TAIL', new_text: 'TAIL-', expected_count: 1 });
    assert.equal(at.action, 'patched');
    assert.equal(at.new_size, MAX);
  });

  test('④ 큰 깨진 JSON 은 파싱 전에 크기로 거절(값 계약보다 먼저)', async () => {
    const res = await call('set_context', { key: 'big-broken', value: '{' + 'z'.repeat(MAX), workspace: WS });
    assert.equal(res.error, 'value_too_large');
  });

  test('⑤ 거절 문구 · 툴 설명이 나눠 쓰는 법을 싣는다', async () => {
    const res = await call('set_context', { key: 'msg', value: 'm'.repeat(MAX + 1), workspace: WS });
    assert.ok(res.message.includes(CONTEXT_SPLIT_RULE), '거절 문구 = 규칙 전문');
    assert.ok(res.message.startsWith('값이 1,000,001자로 '), res.message.slice(0, 40));
    for (const w of ['/v1/part-01', '목차', 'request_file_upload', '1,000,001자']) assert.ok(res.message.includes(w), `문구에 ${w}`);

    const desc = (name: string) => TOOL_MANIFEST.find((t) => t.name === name)?.description ?? '';
    assert.ok(desc('set_context').includes('1,000,000자') && desc('set_context').includes(CONTEXT_SPLIT_RULE), 'set_context 설명');
    assert.ok(desc('patch_context').includes('1,000,000자') && desc('patch_context').includes('value_too_large'), 'patch_context 설명');
    // 툴 설명은 전송 중 NFKC 로 정규화된다 — 규칙 글이 바뀌지 않아야 한다(루트 CLAUDE.local.md 규칙)
    assert.equal(CONTEXT_SPLIT_RULE.normalize('NFKC'), CONTEXT_SPLIT_RULE);
  });

  test('⑥ 이름 규칙대로 나눠 쓴 조각 · 목차가 지금 읽기 툴로 그대로 읽힌다', async () => {
    const parts = ['plan/v1/part-01', 'plan/v1/part-02'];
    await call('set_context', { key: parts[0], value: JSON.stringify({ 개요: '첫 조각', 일정: '11월' }), workspace: WS });
    await call('set_context', { key: parts[1], value: JSON.stringify({ 위험: '둘째 조각 zephyrine' }), workspace: WS });
    await call('set_context', { key: 'plan', value: JSON.stringify({ parts, total_chars: 60 }), workspace: WS });

    const toc = await call('get_context', { key: 'plan', workspace: WS, paths: ['parts'] });
    assert.deepEqual(toc.matched.parts, parts);
    const second = await call('get_context', { key: toc.matched.parts[1], workspace: WS, paths: ['위험'] });
    assert.equal(second.matched['위험'], '둘째 조각 zephyrine');

    // 검색: 조각 본문으로 찾으면 조각 키가 · 묶음 이름으로 찾으면 목차와 조각들이 걸린다
    const byBody = await call('search_hub', { query: 'zephyrine', workspace: WS });
    assert.ok(byBody.hits.some((h: { ref?: string; key?: string }) => (h.ref ?? h.key) === parts[1]), JSON.stringify(byBody.hits));
    const byName = await call('search_hub', { query: 'plan', workspace: WS, limit: 50 });
    const refs = new Set(byName.hits.map((h: { ref?: string; key?: string }) => h.ref ?? h.key));
    for (const k of ['plan', ...parts]) assert.ok(refs.has(k), `묶음 이름 검색에 ${k}`);
  });
});
