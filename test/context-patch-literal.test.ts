// patch_context 의 리터럴 세기 · 치환이 선형이다(src/context/literal.ts · 2026-10-26 · 백로그 hub-backlog §07).
//   ① split/join 과 같은 값 — 무작위(한글 · 서로게이트 반쪽 · 주기적 바늘) · 네이티브 길(≤ NATIVE_NEEDLE_MAX)과 KMP 길 둘 다
//   ② 빈 바늘은 던진다 — 자식 프로세스에서 시간 상한을 두고 부른다(막는 줄이 빠지면 제자리에서 영원히 돌아 이 프로세스까지 멈춘다)
//   ③ 병적 입력이 선형 — 'a'×100만 값 · 'a'×5천+'b'+'a'×5천 바늘(옛 split 이면 세기 한 번이 1.9 ~ 4.5초)
//   ④ 라이브 길 — patch_context 핸들러가 같은 병적 입력을 빨리 끝내고(못 찾음 · 한 곳 성공) 값 · 응답이 예전 뜻 그대로
//   ⑤ 소스 관문 — patch-context.ts 가 old_text 를 split 으로 세거나 바꾸지 않는다
import './setup-testdb';
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { countLiteral, replaceLiteral, NATIVE_NEEDLE_MAX } from '../src/context/literal';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSetContext } from '../src/tools/set-context';
import { registerPatchContext } from '../src/tools/patch-context';
import { makeToolHarness } from './helpers';
import { db } from '../src/db';
import { sharedContext } from '../src/db/schema';
import { and, eq } from 'drizzle-orm';

// 병적 입력 — 값 전체가 'a' · 바늘은 가운데만 'b' 라 뒤 250자 표로는 한 칸씩밖에 못 민다
const PATH_HAY = 'a'.repeat(1_000_000);
const PATH_NEEDLE = 'a'.repeat(5000) + 'b' + 'a'.repeat(5000);
/** 넉넉한 상한 — 선형이면 수십 ms(2M 에서 25ms 실측) · 옛 split 이면 조용할 때도 1.9초. 전체 시험이 동시에 돌아도 가른다. */
const PATH_LIMIT_MS = 500;

describe('① split/join 과 같은 값', () => {
  test('무작위 — 한글 · 서로게이트 반쪽 · 주기적 바늘 · 네이티브 길과 KMP 길', () => {
    let seed = 20261026;
    // 32비트 곱(Math.imul) — 그냥 곱하면 2^53 을 넘어 아래 비트가 0 이 되고 rnd(2) 가 한쪽으로 쏠린다
    const rnd = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n;
    const pick = (alpha: string, len: number) =>
      Array.from({ length: len }, () => alpha[rnd(alpha.length)]).join('');
    const alphabets = ['ab', 'aab', 'a가b', 'ab😀']; // 마지막은 서로게이트 쌍 — pick 이 반쪽씩 고른다
    let cases = 0;
    for (let t = 0; t < 6000; t++) {
      const alpha = alphabets[t % alphabets.length];
      const hay = pick(alpha, 1 + rnd(400));
      // 셋 중 하나는 주기적 바늘(KMP 실패 함수가 가장 많이 물러나는 꼴) · 길이는 짧은 것과 NATIVE_NEEDLE_MAX 를 넘는 것을 섞는다
      const long = t % 2 === 0;
      const needle =
        t % 3 === 0
          ? 'ab'.repeat(long ? 33 + rnd(10) : 1 + rnd(4)) + 'a'
          : pick(alpha, long ? NATIVE_NEEDLE_MAX + 1 + rnd(40) : 1 + rnd(12));
      const want = hay.split(needle);
      assert.equal(
        countLiteral(hay, needle),
        want.length - 1,
        `세기 hay=${JSON.stringify(hay)} needle=${JSON.stringify(needle)}`,
      );
      assert.equal(replaceLiteral(hay, needle, '<R$&>'), want.join('<R$&>'), '치환');
      cases++;
    }
    assert.ok(cases === 6000);
  });

  test('긴 바늘이 실제로 맞는 경우 — 여러 곳 · 붙어 있는 곳 · 겹칠 수 있는 곳(겹치지 않게 왼쪽부터)', () => {
    const needle = 'x'.repeat(NATIVE_NEEDLE_MAX) + 'yz';
    const hay = `${needle}${needle}-${needle}x${needle}`;
    assert.equal(countLiteral(hay, needle), hay.split(needle).length - 1);
    assert.equal(replaceLiteral(hay, needle, '#'), hay.split(needle).join('#'));
    // 겹칠 수 있는 바늘: 'aa…a'(65자) 를 'a'×200 에서 — split 은 겹치지 않게 3곳(65 · 65 · 65 · 나머지 5)
    const aa = 'a'.repeat(NATIVE_NEEDLE_MAX + 1);
    const a200 = 'a'.repeat(200);
    assert.equal(countLiteral(a200, aa), 3);
    assert.equal(replaceLiteral(a200, aa, '#'), a200.split(aa).join('#'));
  });

  test('경계 — 바늘이 값보다 길다 · 값 전체와 같다 · 빈 값', () => {
    const long = 'q'.repeat(NATIVE_NEEDLE_MAX + 5);
    for (const [hay, needle] of [
      ['short', long],
      [long, long],
      ['', long],
      ['', 'ab'],
      ['ab', 'ab'],
    ] as const) {
      assert.equal(
        countLiteral(hay, needle),
        hay.split(needle).length - 1,
        `${hay.length}/${needle.length}`,
      );
      assert.equal(replaceLiteral(hay, needle, 'Z'), hay.split(needle).join('Z'));
    }
  });
});

describe('② 빈 바늘', () => {
  test('세기 · 치환 모두 던진다 — 자식 프로세스 · 시간 상한(빠지면 영원히 돈다)', () => {
    const mod = pathToFileURL(join(__dirname, '..', 'src', 'context', 'literal.ts')).href;
    const code =
      `const m = await import(${JSON.stringify(mod)});` +
      `const r = [];` +
      `for (const f of [() => m.countLiteral('abc', ''), () => m.replaceLiteral('abc', '', 'x')]) {` +
      `  try { f(); r.push('no-throw'); } catch (e) { r.push(e instanceof RangeError ? 'RangeError' : String(e)); }` +
      `}` +
      `console.log(JSON.stringify(r));`;
    const p = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(
      p.signal,
      null,
      `자식이 시간 상한에 걸렸다 — 빈 바늘에서 멈춘다(stderr: ${p.stderr})`,
    );
    assert.equal(p.status, 0, p.stderr);
    assert.deepEqual(JSON.parse(p.stdout.trim().split('\n').pop()!), ['RangeError', 'RangeError']);
  });
});

describe('③ 병적 입력이 선형', () => {
  test(`'a'×100만 값 · 10,001자 바늘 — 세기 · 치환 각각 ${PATH_LIMIT_MS}ms 안`, () => {
    let t = performance.now();
    assert.equal(countLiteral(PATH_HAY, PATH_NEEDLE), 0);
    const countMs = performance.now() - t;
    const hit = PATH_HAY.slice(0, 400_000) + PATH_NEEDLE + PATH_HAY.slice(0, 400_000);
    t = performance.now();
    const out = replaceLiteral(hit, PATH_NEEDLE, 'X');
    const replaceMs = performance.now() - t;
    assert.equal(out, 'a'.repeat(400_000) + 'X' + 'a'.repeat(400_000));
    assert.ok(countMs < PATH_LIMIT_MS, `세기 ${countMs.toFixed(0)}ms — 값 × 바늘로 커지고 있다`);
    assert.ok(
      replaceMs < PATH_LIMIT_MS,
      `치환 ${replaceMs.toFixed(0)}ms — 값 × 바늘로 커지고 있다`,
    );
  });
});

describe('④ 라이브 길(patch_context 핸들러)', () => {
  const { call } = makeToolHarness([
    registerRegisterAgent,
    registerSetContext,
    registerPatchContext,
  ]);
  const WS = 'plit';
  before(async () => {
    await call('register_agent', { workspace: WS, project: 'p', laptop: 'x' });
  });

  test('병적 입력 — 못 찾음도 한 곳 성공도 빨리 끝나고, 값은 예전 뜻 그대로', async () => {
    // 값 상한 1,000,000자(10-29 · src/context/value-limit.ts) 안에서 — 494,999 × 2 + 바늘 10,001 = 999,999자
    const half = 'a'.repeat(494_999);
    await call('set_context', { key: 'lit/miss', value: PATH_HAY, workspace: WS });
    await call('set_context', { key: 'lit/hit', value: half + PATH_NEEDLE + half, workspace: WS });

    let t = performance.now();
    const miss = await call('patch_context', {
      key: 'lit/miss',
      workspace: WS,
      old_text: PATH_NEEDLE,
      new_text: 'X',
      expected_count: 1,
    });
    const missMs = performance.now() - t;
    assert.equal(miss.error, 'patch_text_not_found');

    t = performance.now();
    const hit = await call('patch_context', {
      key: 'lit/hit',
      workspace: WS,
      old_text: PATH_NEEDLE,
      new_text: 'X',
      expected_count: 1,
    });
    const hitMs = performance.now() - t;
    assert.equal(hit.action, 'patched', `거부되면 안 된다(실제: ${hit.error})`);
    assert.equal(hit.replaced, 1);
    const row = db
      .select()
      .from(sharedContext)
      .where(and(eq(sharedContext.key, 'lit/hit'), eq(sharedContext.workspaceId, WS)))
      .get()!;
    assert.equal(row.value, half + 'X' + half);

    // 핸들러 전체(스냅샷 · UPDATE · 색인 · 못 찾음 후보 포함) — 옛 split 이면 세기 + 치환만으로 조용할 때 약 3.7초
    assert.ok(missMs < 3 * PATH_LIMIT_MS, `못 찾음 ${missMs.toFixed(0)}ms`);
    assert.ok(hitMs < 3 * PATH_LIMIT_MS, `한 곳 성공 ${hitMs.toFixed(0)}ms`);
  });

  test('개수 틀림 — 긴 바늘에서도 actual_count 를 정확히 준다(재호출 길)', async () => {
    const needle = 'k'.repeat(NATIVE_NEEDLE_MAX + 10);
    await call('set_context', {
      key: 'lit/count',
      value: `${needle}.${needle}.${needle}`,
      workspace: WS,
    });
    const res = await call('patch_context', {
      key: 'lit/count',
      workspace: WS,
      old_text: needle,
      new_text: 'Q',
      expected_count: 1,
    });
    assert.equal(res.error, 'patch_count_mismatch');
    assert.equal(res.actual_count, 3);
  });
});

describe('⑤ 소스 관문', () => {
  test('patch-context.ts 는 old_text 를 split 으로 세거나 바꾸지 않는다(literal.ts 를 쓴다)', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'tools', 'patch-context.ts'), 'utf8');
    const code = src
      .split('\n')
      .map((l) => l.replace(/\/\/.*$/, ''))
      .join('\n');
    assert.doesNotMatch(
      code,
      /\.split\(\s*old_text\s*\)/,
      '긴 old_text 면 값 × 바늘 길이로 커진다 — countLiteral · replaceLiteral 로',
    );
    assert.match(code, /countLiteral\(\s*before\s*,\s*old_text\s*\)/);
    assert.match(code, /replaceLiteral\(\s*before\s*,\s*old_text\s*,\s*new_text\s*\)/);
  });
});
