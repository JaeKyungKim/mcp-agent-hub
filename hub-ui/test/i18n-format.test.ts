// 대시보드 날짜 · 시각 · 수 형식 = ../src/i18n/format.ts 한 곳(다국어 기획 #2374 04 · 1단계 첫 커밋)
// 지키는 것: ① 화면(src)이 toLocale* · Intl · 로캘 글자를 직접 부르지 않는다(언어를 붙일 자리가 하나)
//   ② 로캘 = 화면 언어 — 한국어 = ko-KR(한국어 브라우저의 옛 출력 그대로) · 영어 = en-US(브라우저가 아니면 · 영어 화면에 한국어 날짜가 섞이지 않게)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fmtDate, fmtDateTime, fmtNum, fmtTime, formatLocale } from '../src/i18n/format';
import { setLang } from '../src/i18n';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => /\.(ts|tsx)$/.test(f))
  .map((f) => f.split('\\').join('/'));

/** 주석을 뺀 소스 — 설명 글의 "toLocaleString()" 은 부르는 것이 아니다 */
const code = (rel: string) =>
  readFileSync(join(SRC, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

describe('⭐ 형식 = i18n/format.ts 한 곳', () => {
  test('빈손 금지 — 화면 소스를 실제로 읽었다', () => {
    assert.ok(files.length > 50, `src 파일 ${files.length}`);
    assert.ok(files.includes('i18n/format.ts'));
  });
  test('⭐ 화면이 toLocale* · Intl · 로캘 글자를 직접 쓰지 않는다', () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f.startsWith('i18n/')) continue;
      const s = code(f);
      for (const m of s.matchAll(
        /\.toLocale(?:Date|Time)?String\(|\bIntl\.|['"`](?:ko-KR|en-US)['"`]/g,
      ))
        bad.push(`${f}: ${m[0]}`);
    }
    assert.deepEqual(bad, [], `형식은 i18n/format.ts 의 함수로: ${bad.join(' · ')}`);
  });
  test('쓰는 곳이 실제로 형식 함수를 부른다(옮긴 열 파일)', () => {
    const users = files.filter(
      (f) => !f.startsWith('i18n/') && /\bfmt(?:DateTime|Date|Time|Num)\(/.test(code(f)),
    );
    assert.ok(users.length >= 10, `형식 함수를 부르는 파일 ${users.length}: ${users.join(' ')}`);
  });
});

describe('⭐ 로캘 = 화면 언어', () => {
  const at = '2026-11-13T07:06:23.000Z';
  test('한국어(기본) = ko-KR — 한국어 브라우저의 옛 toLocale*() 출력과 같다', () => {
    assert.equal(formatLocale(), 'ko-KR');
    assert.equal(fmtDateTime(at), new Date(at).toLocaleString('ko-KR'));
    assert.equal(fmtDate(at), new Date(at).toLocaleDateString('ko-KR'));
    assert.equal(fmtTime(at), new Date(at).toLocaleTimeString('ko-KR'));
    assert.equal(fmtNum(1234567), '1,234,567');
  });
  test('영어 = en-US(브라우저가 아니면) — 날짜에 한국어(오전 · 오후)가 없다', async () => {
    await setLang('en');
    try {
      assert.equal(formatLocale(), 'en-US');
      assert.equal(fmtDateTime(at), new Date(at).toLocaleString('en-US'));
      assert.ok(!/[가-힣]/.test(fmtDateTime(at) + fmtTime(at)), fmtDateTime(at));
      assert.equal(fmtNum(1234567), '1,234,567');
    } finally {
      await setLang('ko');
    }
    assert.equal(formatLocale(), 'ko-KR');
  });
});
