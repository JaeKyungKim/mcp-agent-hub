// 영어 사전(../src/i18n/en · 다국어 기획 #2374 1단계 · D7 = 에이전트 초안) — 영역(사전 칸)마다:
//   ① 키 집합 = 한국어 사전(정본 — tsc 도 보지만 실행 중에도 대조한다) · 값 종류(글 · 함수)도 같다 ② 빈 값 없음
//   ③ 자리표 같음 — 글은 `{이름}` 집합 · 함수는 인자 대용(⟦0⟧ …)을 넣어 나온 글에 같은 대용이 모두 있다 ④ 한글 0
// 함수 인자는 글 · 수만(배열 · 객체는 부르는 쪽에서 글로 만들어 넘긴다) — 대용이 수로도(산술 · 비교) 글로도(템플릿) 쓰인다.
// 한 영역만: --test-name-pattern="en\.devices"
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ko } from '../src/i18n/ko';
import { en } from '../src/i18n/en';
import type { Dict } from '../src/i18n';
import { LOADERS } from '../src/i18n/langs';

type Area = keyof Dict;
const AREAS = Object.keys(ko) as Area[];
const HANGUL = /[가-힣ㄱ-ㆎ]/;

/** 함수 인자 대용 — 템플릿에선 ⟦i⟧ · 산술 · 비교에선 수 */
const probe = (i: number) => ({ valueOf: () => 7 + i, toString: () => `⟦${i}⟧` });
const probes = (n: number) => Array.from({ length: n }, (_, i) => probe(i));
const marks = (s: string) => new Set(s.match(/⟦\d+⟧/g) ?? []);
const slots = (s: string) => new Set(s.match(/\{\w+\}/g) ?? []);

/** 끝 값 — 경로 → 글 · 함수 */
function leaves(o: unknown, at: string, out = new Map<string, unknown>()): Map<string, unknown> {
  if (typeof o === 'string' || typeof o === 'function') out.set(at, o);
  else if (o && typeof o === 'object' && !Array.isArray(o))
    for (const [k, v] of Object.entries(o)) leaves(v, `${at}.${k}`, out);
  else out.set(at, o);
  return out;
}

/** 함수를 대용으로 불러 나온 글(던지면 그 사유) */
function call(f: unknown, n: number): string | Error {
  try {
    const r = (f as (...a: unknown[]) => unknown)(...probes(n));
    return typeof r === 'string' ? r : new Error(`글이 아닌 값: ${typeof r}`);
  } catch (e) {
    return e as Error;
  }
}

test('빈손 금지 — 영역을 실제로 읽었다', () => {
  assert.ok(AREAS.length >= 10, `영역 ${AREAS.join(', ')}`);
  assert.deepEqual(
    Object.keys(en).sort(),
    [...AREAS].sort(),
    '영어 사전의 영역 = 한국어 사전의 영역',
  );
});

test('⭐ 영어를 고를 때 받는 길(LOADERS.en) = 이 사전 — 처음 화면 묶음에 넣지 않고 따로 받는다', async () => {
  const load = LOADERS.en;
  assert.ok(load, '영어 사전을 받는 길이 없다 — 영어를 고를 수 없다');
  assert.equal(await load(), en);
});

for (const area of AREAS) {
  describe(`en.${area}`, () => {
    const k = leaves(ko[area], area);
    const e = leaves((en as Record<string, unknown>)[area], area);

    test('키 집합 = 한국어 사전 · 값 종류도 같다', () => {
      assert.deepEqual([...e.keys()].sort(), [...k.keys()].sort());
      for (const [at, v] of k) assert.equal(typeof e.get(at), typeof v, `${at}: 값 종류`);
    });

    test('빈 값 없음 · 함수는 대용 인자로 글을 낸다(한국어 · 영어 모두)', () => {
      for (const [at, v] of k) {
        const ev = e.get(at);
        if (typeof v === 'string') {
          assert.ok(v.trim(), `${at}: 한국어 빈 글`);
          assert.ok(typeof ev === 'string' && ev.trim(), `${at}: 영어 빈 글`);
        } else if (typeof v === 'function') {
          const n = Math.max(v.length, (ev as (...a: unknown[]) => unknown)?.length ?? 0);
          const ko1 = call(v, n);
          const en1 = call(ev, n);
          assert.ok(
            typeof ko1 === 'string',
            `${at}: 한국어 함수가 대용 인자로 던짐(인자는 글 · 수만) — ${String(ko1)}`,
          );
          assert.ok(
            typeof en1 === 'string',
            `${at}: 영어 함수가 대용 인자로 던짐 — ${String(en1)}`,
          );
          assert.ok(ko1.trim() && en1.trim(), `${at}: 빈 글`);
        }
      }
    });

    test('⭐ 자리표 같음 — 글의 {이름} · 함수의 인자', () => {
      for (const [at, v] of k) {
        const ev = e.get(at);
        if (typeof v === 'string' && typeof ev === 'string')
          assert.deepEqual(slots(ev), slots(v), `${at}: {자리표}`);
        else if (typeof v === 'function' && typeof ev === 'function') {
          assert.equal(ev.length, v.length, `${at}: 인자 수`);
          const n = v.length;
          const [ko1, en1] = [call(v, n), call(ev, n)];
          if (typeof ko1 === 'string' && typeof en1 === 'string') {
            assert.deepEqual(marks(en1), marks(ko1), `${at}: 인자 — 한국어 ${ko1} · 영어 ${en1}`);
            assert.deepEqual(slots(en1), slots(ko1), `${at}: 나온 글의 {자리표}`);
          }
        }
      }
    });

    test('⭐ 한글 0', () => {
      for (const [at, ev] of e) {
        const s = typeof ev === 'function' ? call(ev, ev.length) : ev;
        if (typeof s === 'string') assert.ok(!HANGUL.test(s), `${at}: 영어 사전에 한글 — ${s}`);
      }
    });
  });
}
