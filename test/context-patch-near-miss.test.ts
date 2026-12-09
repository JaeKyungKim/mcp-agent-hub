// patch_context 못 찾음 — 비슷한 자리 후보(2026-10-23 · src/context/near-miss.ts · 백로그 hub-backlog #1435 §08).
//
// 고정하는 것:
//   A. 무엇이 달랐는지 한 단어로 — 공백 · 줄바꿈(CRLF 포함) · 이스케이프(양쪽) · 따옴표 · 대소문자 · 앞 일부 · 뒤 일부 · 후보 0 · 최대 3
//   B. 자리 — offset 으로 바로 읽힌다 · JSON 이면 path 가 get_context(paths) 로 열린다 · 창은 서로게이트 쌍을 가르지 않는다
//   C. 비용 상한 — 큰 값은 앞 NEAR_MISS_SCAN_CHARS 자만(candidates_scope) · 병적 입력(긴 old_text)도 덮는 양으로 묶인다
//      (시계를 끄고 잰다) · 시간 안전망(가짜 시계)
//   D. 툴 — 오류에만 싣고 아무것도 안 쓴다(값 · 스냅샷 그대로 = 자동 적용 없음) · 성공 · 다른 오류는 예전과 바이트까지 같다
//   E. 라이브 길(registerAllTools) — 큰 값에서도 response_too_large 가 아니다
// 판정 시험은 시계와 떼어 본다(GC 가 50ms 넘게 멈춰도 흔들리지 않게) — 파일 전체에 시간 안전망을 끄고(setNearMissLimitsForTest),
// 시간 안전망은 그것만 보는 시험이 가짜 시계로 본다.
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerGetContext } from '../src/tools/get-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { registerListContextSnapshots } from '../src/tools/context-snapshots';
import { registerAllTools } from '../src/tools/registry';
import { makeToolHarness } from './helpers';
import { sqlite } from '../src/db';
import {
  findNearMisses,
  nearMissFields,
  pathsAt,
  NEAR_MISS_MAX,
  NEAR_MISS_SCAN_CHARS,
  NEAR_MISS_TIME_MS,
  NEAR_MISS_NEEDLE_MAX,
  setNearMissLimitsForTest,
} from '../src/context/near-miss';
import { RESPONSE_SAFE_CHARS } from '../src/tools/response-budget';

const { handlers, call } = makeToolHarness([
  registerRegisterAgent,
  registerSetContext,
  registerGetContext,
  registerPatchContext,
  registerListContextSnapshots,
]);
const raw = async (name: string, args: Record<string, unknown>) =>
  ((await handlers[name](args)) as { content: { text: string }[] }).content[0].text;

const WS = 'nmws';
const BS = String.fromCharCode(92); // 역슬래시 한 글자(소스의 이스케이프 층을 줄이려고)
const isLowAt = (s: string, i: number) => s.charCodeAt(i) >= 0xdc00 && s.charCodeAt(i) <= 0xdfff;
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const NO_CLOCK = { timeMs: 1e9 };
before(async () => {
  setNearMissLimitsForTest(NO_CLOCK);
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
});
after(() => setNearMissLimitsForTest(null));

let n = 0;
const freshKey = async (value: string) => {
  const key = `nm/k${++n}`;
  await call('set_context', { key, value, workspace: WS });
  return key;
};
/** set_context 를 거치지 않고 큰 값을 넣는다(시험 DB) */
const putRaw = (key: string, value: string) =>
  sqlite
    .prepare(`INSERT INTO shared_context (key, workspace_id, value, updated_at) VALUES (?, ?, ?, '2026-10-23T00:00:00.000Z')`)
    .run(key, WS, value);

const one = (value: string, old: string) => {
  const r = findNearMisses(value, old, NO_CLOCK);
  assert.equal(r.scope, undefined, '작은 값은 다 본다');
  return r.candidates;
};

describe('A. 무엇이 달랐나 — 한 단어(diff) + 갈라지는 곳', () => {
  test('공백 · 줄바꿈 · 탭 — 빼고 보면 같다 · 갈라지는 곳 = old_text 의 4번째 글자', () => {
    const v = 'alpha  beta\n\tgamma delta';
    const [c, ...rest] = one(v, 'beta gamma');
    assert.equal(rest.length, 0);
    assert.equal(c.diff, 'whitespace');
    assert.equal(c.offset, v.indexOf('beta'));
    assert.equal(v.slice(c.offset, c.offset + c.length), 'beta\n\tgamma');
    assert.equal(c.old_text_diff_at, 4);
    assert.match(c.value_near, /beta\n\tgamma/);
    assert.equal(c.old_text_near, 'beta gamma');
  });

  test('줄바꿈 CRLF ↔ LF 도 공백 차이로 잡는다', () => {
    const v = 'line one\r\nline two\r\nline three';
    const [c] = one(v, 'line one\nline two');
    assert.equal(c.diff, 'whitespace');
    assert.equal(c.offset, 0);
    assert.equal(c.old_text_diff_at, 8);
  });

  test('있다가 없는 공백(들여쓴 JSON ↔ 압축 JSON)도 잡는다', () => {
    const v = '{"status": "draft", "n": 1}';
    const [c] = one(v, '"status":"draft"');
    assert.equal(c.diff, 'whitespace');
    assert.equal(c.offset, 1);
    assert.equal(c.old_text_diff_at, 9);
  });

  test('이스케이프 — 값엔 \\n 두 글자 · old_text 엔 실제 줄바꿈', () => {
    const v = '{"text":"첫 줄' + BS + 'n둘째 줄","n":1}';
    const [c] = one(v, '첫 줄\n둘째 줄');
    assert.equal(c.diff, 'escape');
    assert.match(c.hint, /두 글자/);
    assert.equal(c.offset, v.indexOf('첫'));
    assert.equal(c.path, 'text');
    assert.equal(c.old_text_diff_at, 3);
  });

  test('이스케이프 — 반대로 값엔 실제 줄바꿈 · old_text 엔 \\n 두 글자', () => {
    const v = 'line one\nline two';
    const [c] = one(v, 'one' + BS + 'nline');
    assert.equal(c.diff, 'escape');
    assert.match(c.hint, /실제 줄바꿈/);
    assert.equal(c.offset, 5);
  });

  test('따옴표 종류 — 굽은 ↔ 곧은 · 작은 ↔ 큰', () => {
    const v = 'he said “hello” to me';
    const [c] = one(v, 'said "hello" to');
    assert.equal(c.diff, 'quotes');
    assert.equal(c.offset, 3);
    assert.equal(c.old_text_diff_at, 5);
    assert.equal(one("x = 'draft' 상태", 'x = "draft"')[0].diff, 'quotes');
  });

  test('대소문자', () => {
    const [c] = one('Hello World again', 'hello world');
    assert.equal(c.diff, 'case');
    assert.equal(c.old_text_diff_at, 0);
  });

  test('공백 + 따옴표 + 대소문자가 함께 다르면 mixed', () => {
    const [c] = one('Status:  “Draft” done', 'status: "draft"');
    assert.equal(c.diff, 'mixed');
    assert.equal(c.offset, 0);
  });

  test('앞부분만 같다 — 앞 N자 · 갈라지는 곳 둘레', () => {
    const v = 'The quick brown fox jumps over the lazy dog';
    const [c] = one(v, 'The quick brown cat jumps');
    assert.equal(c.diff, 'prefix');
    assert.equal(c.offset, 0);
    assert.equal(c.old_text_diff_at, 16);
    assert.match(c.hint, /앞 16자/);
    assert.ok(c.value_near.includes('fox') && c.old_text_near.includes('cat'));
  });

  test('뒷부분만 같다 — 뒤 N자 · 그 앞이 다르다', () => {
    const v = 'The quick brown fox jumps over the lazy dog';
    const old = 'A slow brown fox jumps over the lazy dog';
    const [c] = one(v, old);
    assert.equal(c.diff, 'suffix');
    assert.equal(v.slice(c.offset, c.offset + c.length), ' brown fox jumps over the lazy dog');
    assert.equal(c.old_text_diff_at, old.indexOf(' brown') - 1);
    assert.match(c.hint, /뒤 34자/);
  });

  test('뒷부분만 같다 — 꼬리를 늘리다 쌍의 뒤쪽(낮은 서로게이트)에서 멈추면 그 반쪽은 빼고 센다', () => {
    // U+10000 = D800 DC00 · U+10400 = D801 DC00 — 뒤쪽 반은 같고 앞쪽 반이 다르다
    const v = 'XYZ\u{10000}abcdefghij 그리고 더';
    const old = 'QQQ\u{10400}abcdefghij';
    const [c] = one(v, old);
    assert.equal(c.diff, 'suffix');
    assert.equal(isLowAt(v, c.offset), false, 'offset 이 쌍 한가운데가 아니다');
    assert.equal(c.offset, v.indexOf('abcdefghij'));
    assert.equal(c.length, 10);
    assert.equal(c.old_text_diff_at, 3, '갈라지는 글자 = U+10400 의 시작');
    assert.doesNotMatch(c.value_near + c.old_text_near, loneSurrogate);
  });

  test('이스케이프 — JSON 문자열 안의 \r\n(값) ↔ 실제 줄바꿈(old_text)', () => {
    const v = '{"t":"line1' + BS + 'r' + BS + 'nline2","n":2}';
    const [c] = one(v, 'line1\nline2');
    assert.equal(c.diff, 'escape');
    assert.equal(c.offset, v.indexOf('line1'));
    assert.equal(c.path, 't');
  });

  test('후보 0 — 비슷한 것이 없으면 빈 배열(짧은 우연 일치는 후보가 아니다)', () => {
    assert.deepEqual(one('완전히 다른 내용입니다 status', 'xyz 전혀 없는 문구 123'), []);
    assert.deepEqual(one('draft', 'drafts'), [], '앞 5자 일치는 NEAR_MISS_PARTIAL_MIN 보다 짧다');
    assert.deepEqual(one('a b c', '   '), [], '공백뿐인 old_text 는 정규화하면 어디에나 맞는다 — 후보가 아니다');
  });

  test(`최대 ${NEAR_MISS_MAX}곳 · 겹치는 자리는 하나로`, () => {
    const v = Array.from({ length: 6 }, (_, i) => `줄${i}: 상태  draft 입니다`).join('\n');
    const cs = one(v, '상태 draft');
    assert.equal(cs.length, NEAR_MISS_MAX);
    assert.ok(cs.every((c) => c.diff === 'whitespace'));
    assert.deepEqual(
      cs.map((c) => c.offset),
      [...v.matchAll(/상태 {2}draft/g)].slice(0, NEAR_MISS_MAX).map((m) => m.index),
    );
  });
});

describe('B. 자리 — offset · path · 창', () => {
  test('pathsAt — 원본 바이트 위에서 센다(배열 번호 · 중첩 · 점이 든 열쇠 · 열쇠 안 · 뿌리)', () => {
    const j = '{"items":[{"title":"a"},{"title":"b"}],"x":{"y.z":"c"},"k":[1,[2,3]]}';
    const at = (s: string, nth = 0) => {
      let p = -1;
      for (let i = 0; i <= nth; i++) p = j.indexOf(s, p + 1);
      return p;
    };
    assert.deepEqual(
      pathsAt(j, [at('"b"'), at('"a"'), at('"c"'), at('3'), at('"title"', 1), 0]),
      ['items.1.title', 'items.0.title', 'x.y.z', 'k.1.1', 'items.1.title', null],
    );
  });

  test('JSON 값의 후보 path 는 get_context(paths) 로 열린다 · offset 은 get_context(offset) 로 그 자리다', async () => {
    const value = JSON.stringify({ items: [{ title: '첫째' }, { title: '상태  draft 입니다' }], 'a.b': { c: '상태  draft' } });
    const key = await freshKey(value);
    const res = await call('patch_context', { key, workspace: WS, old_text: '상태 draft', new_text: 'x', expected_count: 1 });
    assert.equal(res.error, 'patch_text_not_found');
    assert.deepEqual(res.candidates.map((c: { path: string }) => c.path), ['items.1.title', 'a.b.c']);
    for (const c of res.candidates) {
      const got = await call('get_context', { key, workspace: WS, paths: [c.path] });
      assert.deepEqual(got.unmatched, [], `${c.path} 가 열린다`);
      assert.match(JSON.stringify(got.matched[c.path]), /상태 {2}draft/);
      const win = await call('get_context', { key, workspace: WS, offset: c.offset, max_chars: c.length });
      assert.equal(win.value, '상태  draft');
    }
  });

  test('평문 값엔 path 가 없다', () => {
    const [c] = one('상태  draft', '상태 draft');
    assert.equal('path' in c, false);
  });

  test('창은 서로게이트 쌍을 가르지 않는다(이모지 둘레)', () => {
    const v = '😀'.repeat(40) + 'The quick brown fox' + '😀'.repeat(40);
    const [c] = one(v, 'The quick brown cat');
    assert.equal(c.diff, 'prefix');
    assert.doesNotMatch(c.value_near, loneSurrogate);
    const [d] = one('😀'.repeat(40) + 'abcdefghij', '😀'.repeat(40) + 'abcdefghXX');
    assert.equal(d.diff, 'prefix');
    assert.doesNotMatch(d.value_near, loneSurrogate);
    assert.doesNotMatch(d.old_text_near, loneSurrogate);
    // 창 시작이 쌍 한가운데(홀수 거리)에 떨어지는 경우 — 같은 앞부분이 15자(홀수)라 갈라지는 곳 - 30 이 낮은 서로게이트다
    const ve = '😀'.repeat(40) + 'The quick brown fox';
    const [e] = one(ve, 'The quick brownie');
    assert.equal(e.old_text_diff_at, 15);
    assert.ok(isLowAt(ve, e.offset + 15 - 30), '시험이 그 경계를 실제로 만든다');
    assert.doesNotMatch(e.value_near, loneSurrogate);
    // 창 끝이 쌍 한가운데에 떨어지는 경우
    const vf = 'The quick brown fo' + '😀'.repeat(40);
    const [f] = one(vf, 'The quick brownie');
    assert.ok(isLowAt(vf, f.offset + 15 + 30), '끝 경계도 실제로 만든다');
    assert.doesNotMatch(f.value_near, loneSurrogate);
  });

  test('아주 긴 열쇠 경로는 앞부분만(path_truncated)', () => {
    const longKey = 'k'.repeat(500);
    const [c] = one(JSON.stringify({ [longKey]: '상태  draft' }), '상태 draft');
    assert.equal(c.path_truncated, true);
    assert.equal(c.path!.length, 300);
  });
});

describe('C. 비용 상한', () => {
  test(`큰 값은 앞 ${NEAR_MISS_SCAN_CHARS.toLocaleString()}자만 본다 — candidates_scope 로 밝힌다 · 그 너머의 자리는 후보가 아니다`, () => {
    // 시간 안전망은 따로 본다(아래) — 여기서는 크기 상한만(부하가 걸린 기계에서 시간에 먼저 걸려 흔들리지 않게)
    const big = 'x'.repeat(NEAR_MISS_SCAN_CHARS * 3) + '상태  draft';
    const t = Date.now();
    const r = findNearMisses(big, '상태 draft', NO_CLOCK);
    const ms = Date.now() - t;
    assert.deepEqual(r.candidates, []);
    assert.deepEqual(r.scope, { value_chars: big.length, scanned_chars: NEAR_MISS_SCAN_CHARS, timed_out: false, work_capped: false });
    assert.ok(ms < 5_000, `${ms}ms — 상한이 빠지면 값 전체를 정규화한다`);
    // 같은 자리가 앞쪽이면 찾는다(상한이 "안 찾음"이 아니라 "앞만"이라는 것)
    const near = '상태  draft' + 'x'.repeat(NEAR_MISS_SCAN_CHARS * 3);
    assert.equal(findNearMisses(near, '상태 draft', NO_CLOCK).candidates[0].diff, 'whitespace');
  });

  test(`시간 상한(${NEAR_MISS_TIME_MS}ms) — 넘으면 거기서 멈추고 timed_out`, () => {
    let t = 0;
    const r = findNearMisses('The quick brown fox jumps', 'The quick brown cat', {
      timeMs: NEAR_MISS_TIME_MS,
      now: () => (t += NEAR_MISS_TIME_MS + 1),
    });
    assert.equal(r.scope?.timed_out, true);
    assert.equal(r.scope?.scanned_chars, r.scope?.value_chars, '크기 상한이 아니라 시간 상한');
    assert.deepEqual(r.candidates, [], '첫 단계 전에 시간이 다 됐다');
    // 시계가 멈춰 있으면 같은 입력에서 찾는다(위 빈 배열이 시간 상한 때문이라는 대조)
    assert.equal(
      findNearMisses('The quick brown fox jumps', 'The quick brown cat', { timeMs: NEAR_MISS_TIME_MS, now: () => 0 }).candidates[0].diff,
      'prefix',
    );
  });

  // 10-23 검토: 시간 상한이 단계 사이에서만 걸려, 긴 old_text 의 병적 입력에서 indexOf 한 번이 값 × 바늘 길이로 커졌다
  // (그때 실측 5천 자 3.3초 · 2만 자 12.3초 — 시간 상한을 끄면 16초 · 51초). 이제 바늘이 NEAR_MISS_NEEDLE_MAX 자를 넘지 않고
  // 확인 비용이 묶여 **시계를 끈 채로도** 빨리 끝나야 한다 — 시간 안전망이 아니라 덮는 양이 막는다는 것.
  for (const half of [5_000, 20_000]) {
    test(`병적 입력(값 'a'×100만 · old_text 'a'×${half.toLocaleString()}+'b'+'a'×${half.toLocaleString()}) — 시계를 끄고도 덮는 양으로 끝난다`, () => {
      const v = 'a'.repeat(1_000_000);
      const old = 'a'.repeat(half) + 'b' + 'a'.repeat(half);
      const t = performance.now();
      const r = findNearMisses(v, old, NO_CLOCK);
      const ms = performance.now() - t;
      assert.ok(ms < 1_500, `${ms.toFixed(0)}ms — 바늘 · 확인 비용 상한이 빠지면 수십 초`);
      assert.equal(r.scope?.timed_out, false, '시계가 아니라');
      assert.equal(r.scope?.work_capped, true, '확인 비용 상한에 걸렸다고 밝힌다');
      const [c] = r.candidates;
      assert.equal(c.diff, 'prefix');
      assert.equal(c.offset, 0);
      assert.equal(c.old_text_diff_at, half, '조각(64자)보다 길게 같은 만큼을 센다');
    });
  }

  test('확인 비용 상한 — 조각이 맞은 자리를 확인하는 비용이 work 를 넘으면 멈추고 work_capped(넉넉하면 다 본다)', () => {
    const v = 'a'.repeat(20_000);
    const old = 'a'.repeat(100) + 'b' + 'a'.repeat(100); // 조각 'a'×64 가 모든 자리에서 맞고 확인은 늘 실패한다
    const capped = findNearMisses(v, old, { ...NO_CLOCK, work: 10_000 });
    assert.equal(capped.scope?.work_capped, true);
    assert.equal(capped.scope?.timed_out, false);
    const roomy = findNearMisses(v, old, { ...NO_CLOCK, work: 1e12 });
    assert.equal(roomy.scope, undefined, '넉넉하면 다 본다');
    assert.equal(roomy.candidates[0].old_text_diff_at, 100);
  });

  test(`긴 old_text(> ${NEAR_MISS_NEEDLE_MAX}자)도 조각으로 찾고 전체를 확인한다 — 공백 차이 · 앞 일부는 실제 같은 길이로 고른다`, () => {
    const words = Array.from({ length: 40 }, (_, i) => `낱말${i}`);
    const v = '머리 ' + words.join('  ') + ' 꼬리';
    const [c] = one(v, words.join(' '));
    assert.equal(c.diff, 'whitespace');
    assert.equal(c.offset, 3);
    // 앞 64자가 여러 곳에 나와도(같은 머리) 실제로 더 길게 같은 자리를 먼저
    const head = 'x'.repeat(NEAR_MISS_NEEDLE_MAX + 10);
    const v2 = head + 'AAAA 다른 곳 / ' + head + 'BBBBBBBB 그다음 / ' + head + 'BB';
    const cs = one(v2, head + 'BBBBBBBB 그다음이 아님');
    assert.equal(cs[0].diff, 'prefix');
    assert.equal(cs[0].offset, v2.indexOf(head + 'BBBBBBBB'));
    assert.equal(cs[0].old_text_diff_at, head.length + 'BBBBBBBB 그다음'.length);
  });

  test('응답 예산 — 후보를 실어 한도를 넘으면 뒤 후보부터 뺀다(candidates_dropped)', () => {
    const v = Array.from({ length: 4 }, () => '상태  draft').join(' / ');
    const full = nearMissFields(v, '상태 draft', { error: 'patch_text_not_found', message: 'm' });
    assert.equal((full.candidates as unknown[]).length, 3);
    assert.equal('candidates_dropped' in full, false);
    const size = JSON.stringify({ error: 'patch_text_not_found', message: 'm', ...full }, null, 2).length;
    const cut = nearMissFields(v, '상태 draft', { error: 'patch_text_not_found', message: 'm' }, { limit: size - 1 });
    assert.equal((cut.candidates as unknown[]).length, 2);
    assert.equal(cut.candidates_dropped, 1);
  });
});

describe('D. 툴 — 오류에만 · 아무것도 안 쓴다 · 나머지는 예전과 바이트까지 같다', () => {
  test('못 찾음 + 후보 — 값 · 스냅샷 그대로(후보로 고치지 않는다)', async () => {
    const value = '상태: draft\n비고:  draft  유지';
    const key = await freshKey(value);
    const snaps = await call('list_context_snapshots', { key, workspace: WS });
    const res = await call('patch_context', { key, workspace: WS, old_text: '비고: draft 유지', new_text: '비고: final', expected_count: 1 });
    assert.equal(res.error, 'patch_text_not_found');
    assert.equal(
      res.message,
      `old_text를 "${key}" 값에서 찾지 못했습니다(공백·줄바꿈까지 정확히 일치해야 합니다). get_context로 현재 값을 다시 읽어 정확한 문구를 확인하세요.`,
      '문구는 예전 그대로',
    );
    assert.equal(res.candidates.length, 1);
    assert.equal(res.candidates[0].diff, 'whitespace');
    assert.match(res.candidates_note, /바꾸지 않았습니다/);
    assert.equal('candidates_scope' in res, false);
    const after = await call('get_context', { key, workspace: WS });
    assert.equal(after.value, value, '값 그대로');
    assert.equal((await call('list_context_snapshots', { key, workspace: WS })).count, snaps.count, '스냅샷 그대로');
  });

  test('후보는 쓰기 트랜잭션 밖에서 센다(소스 — 잠금을 쥔 채 값 크기만큼 돌지 않게)', () => {
    const src = readFileSync(join(process.cwd(), 'src', 'tools', 'patch-context.ts'), 'utf8');
    const txEnd = src.indexOf("}, { behavior: 'immediate' })");
    const calls = [...src.matchAll(/nearMissFields\(/g)].map((m) => m.index!);
    assert.ok(txEnd > 0, '트랜잭션 끝을 찾았다');
    assert.equal(calls.length, 1);
    assert.ok(calls[0] > txEnd, '트랜잭션이 닫힌 뒤에 부른다');
  });

  test('후보 0 이어도 candidates: [] 와 안내(없음과 안 찾음을 가른다)', async () => {
    const key = await freshKey('hello world');
    const res = await call('patch_context', { key, workspace: WS, old_text: '전혀 없는 문구 xyz', new_text: 'y', expected_count: 1 });
    assert.deepEqual(Object.keys(res), ['error', 'message', 'candidates', 'candidates_note']);
    assert.deepEqual(res.candidates, []);
    assert.match(res.candidates_note, /찾지 못했습니다/);
  });

  test('성공 응답은 예전과 바이트까지 같다', async () => {
    const key = await freshKey('a draft b draft');
    const t = await raw('patch_context', { key, workspace: WS, old_text: 'draft', new_text: 'final', expected_count: 2 });
    const o = JSON.parse(t);
    assert.equal(
      t,
      JSON.stringify(
        { key, workspace: WS, action: 'patched', replaced: 2, updated_at: o.updated_at, old_size: 15, new_size: 15 },
        null,
        2,
      ),
    );
  });

  test('다른 오류(개수 불일치 · 무변경 · 키 없음)도 예전과 바이트까지 같다 — 후보 칸이 없다', async () => {
    const key = await freshKey('a draft b draft');
    const mism = await raw('patch_context', { key, workspace: WS, old_text: 'draft', new_text: 'x', expected_count: 1 });
    assert.equal(
      mism,
      JSON.stringify(
        {
          error: 'patch_count_mismatch',
          message:
            'old_text는 2곳에 있습니다(요청한 개수 1곳). 아무것도 바꾸지 않았습니다. ' +
            '정말 2곳을 모두 바꿀 생각이면 expected_count=2로 다시 호출하고, 아니라면 get_context로 값을 확인하세요.',
          actual_count: 2,
          expected_count: 1,
        },
        null,
        2,
      ),
    );
    const noop = JSON.parse(await raw('patch_context', { key, workspace: WS, old_text: 'x', new_text: 'x', expected_count: 1 }));
    assert.deepEqual(Object.keys(noop), ['error', 'message']);
    const missing = await raw('patch_context', { key: 'nm/없는키', workspace: WS, old_text: 'x', new_text: 'y', expected_count: 1 });
    assert.equal(
      missing,
      JSON.stringify({ error: 'context_not_found', message: `컨텍스트 키 "nm/없는키"가 워크스페이스 ${WS}에 없습니다.` }, null, 2),
    );
  });
});

describe('E. 라이브 길(registerAllTools)', () => {
  function liveHarness() {
    const hs: Record<string, (a: unknown, e: unknown) => Promise<{ content: { text: string }[] }>> = {};
    registerAllTools({ registerTool: (nm: string, _c: unknown, h: (typeof hs)[string]) => void (hs[nm] = h) } as unknown as McpServer);
    return async (name: string, args: Record<string, unknown>) => (await hs[name](args, {})).content[0].text;
  }

  test('큰 값의 못 찾음 — 후보가 실리고 응답 한도 안(response_too_large 아님)', async () => {
    // 라이브 최대 값(10-23 86,947자)쯤 — 값이 응답 한도의 두 배여도 응답엔 후보 몇 곳만 실린다
    const key = 'nm/big';
    const unit = '{"title":"상태  draft 입니다","body":"' + '본문'.repeat(400) + '"}';
    const value = '[' + Array.from({ length: 100 }, () => unit).join(',') + ']';
    assert.ok(value.length > RESPONSE_SAFE_CHARS * 2);
    putRaw(key, value);
    const live = liveHarness();
    const t = await live('patch_context', { key, workspace: WS, old_text: '상태 draft 입니다', new_text: 'x', expected_count: 100 });
    assert.ok(t.length <= RESPONSE_SAFE_CHARS, `${t.length}`);
    const o = JSON.parse(t);
    assert.equal(o.error, 'patch_text_not_found');
    assert.deepEqual(o.candidates.map((c: { path: string }) => c.path), ['0.title', '1.title', '2.title']);
  });

  test('모르는 인자(occurrence 같은 n번째 고르기)는 여전히 거절 — 후보가 그 길을 열지 않는다', async () => {
    const key = await freshKey('상태  draft');
    const live = liveHarness();
    const o = JSON.parse(await live('patch_context', { key, workspace: WS, old_text: '상태 draft', new_text: 'x', expected_count: 1, occurrence: 1 }));
    assert.equal(o.error, 'unknown_arguments');
  });
});
