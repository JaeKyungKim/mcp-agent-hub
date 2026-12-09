// 서버 웹 화면의 언어 고르기(src/util/accept-language.ts · 다국어 기획 #2374 1단계) — 돌연변이 = npm run mutate -- i18n-p1-server
// 지키는 것: 머리 없음 · 빈 값 · `*` 뿐 = 한국어(기본 · 지금 그대로) · 한국어가 먼저 · 더 높은 q 면 한국어 · 아니면 영어 · 다른 언어만 = 영어 ·
//   ko 로 "시작"하는 다른 언어(kok = 콘칸어)는 한국어가 아니다 · q=0 은 받지 않음 · 대소문자 무시 ·
//   2단계(11-14 · 리포트 #2374): 고를 것이 없을 때의 기본 = fallback(허브 언어 · 기본 인자 hubLang())
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { LANG_VARY, pickLang } from '../src/util/accept-language';

describe('⭐ 기본 = 한국어(지금 사용자 그대로)', () => {
  test('머리 없음 · 빈 값 · 공백 · 꼴이 아닌 값', () => {
    assert.equal(pickLang(undefined), 'ko');
    assert.equal(pickLang(''), 'ko');
    assert.equal(pickLang('   '), 'ko');
    assert.equal(pickLang(';;,,'), 'ko');
  });
  test('⭐ `*` 뿐(undici · MCP 클라이언트) = 한국어', () => {
    assert.equal(pickLang('*'), 'ko');
    assert.equal(pickLang('*;q=0.5'), 'ko');
  });
});

describe('⭐ 한국어가 먼저 · 더 높으면 한국어 · 아니면 영어', () => {
  test('한국어 브라우저(크롬 · 엣지)', () => {
    assert.equal(pickLang('ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'), 'ko');
    assert.equal(pickLang('ko'), 'ko');
  });
  test('영어 브라우저', () => {
    assert.equal(pickLang('en-US,en;q=0.9'), 'en');
    assert.equal(pickLang('en-US,en;q=0.9,ko;q=0.8'), 'en');
    assert.equal(pickLang('en-GB'), 'en');
  });
  test('⭐ 같은 q 면 먼저 온 쪽', () => {
    assert.equal(pickLang('en, ko'), 'en');
    assert.equal(pickLang('ko, en'), 'ko');
  });
  test('⭐ q 가 순서보다 앞선다', () => {
    assert.equal(pickLang('en;q=0.5, ko;q=0.9'), 'ko');
    assert.equal(pickLang('ko;q=0.4, en;q=0.6'), 'en');
  });
  test('⭐ 다른 언어만 = 영어 · 한국어가 섞여 있으면 한국어', () => {
    assert.equal(pickLang('fr-FR,fr;q=0.9'), 'en');
    assert.equal(pickLang('ja'), 'en');
    assert.equal(pickLang('fr-FR,ko;q=0.5'), 'ko');
  });
  test('⭐ ko 로 시작하는 다른 언어(kok = 콘칸어)는 한국어가 아니다', () => {
    assert.equal(pickLang('kok'), 'en');
    assert.equal(pickLang('kok, ko;q=0.5'), 'ko');
  });
  test('대소문자 무시 · 배열 머리', () => {
    assert.equal(pickLang('KO-kr'), 'ko');
    assert.equal(pickLang(['en-US', 'ko;q=0.1']), 'en');
  });
});

describe('`*` · q=0', () => {
  test('`*` 는 따로 적히지 않은 언어', () => {
    assert.equal(pickLang('*;q=0.5, en'), 'en');
    assert.equal(pickLang('ko;q=0.5, *'), 'en'); // 영어는 `*` 로 q=1
    assert.equal(pickLang('en;q=0.5, *'), 'ko'); // 한국어는 `*` 로 q=1
  });
  test('q=0 = 받지 않음', () => {
    assert.equal(pickLang('ko;q=0, en'), 'en');
    assert.equal(pickLang('en;q=0, fr'), 'en'); // 다른 언어만 남음
    assert.equal(pickLang('ko;q=0, en;q=0'), 'ko'); // 받는 것이 없다 = 기본
    assert.equal(pickLang('ko;q=0, fr'), 'en'); // 한국어를 받지 않고 다른 언어만
  });
  test('꼴이 틀린 q = 1', () => {
    assert.equal(pickLang('ko;q=abc, en;q=0.9'), 'ko');
  });
});

test('2단계 — 고를 것이 없으면(머리 없음 · 빈 값 · `*` 뿐 · 받는 것 없음) fallback = 허브 언어 · 고를 것이 있으면 fallback 을 안 본다', () => {
  for (const h of [undefined, '', '   ', '*', '*;q=0.5', 'ko;q=0, en;q=0']) assert.equal(pickLang(h, 'en'), 'en', `en 허브 · ${String(h)}`);
  for (const h of [undefined, '*']) assert.equal(pickLang(h, 'ko'), 'ko', `ko 허브 · ${String(h)}`);
  assert.equal(pickLang('ko', 'en'), 'ko');
  assert.equal(pickLang('ko;q=0.5, *', 'ko'), 'en');
  assert.equal(pickLang('fr', 'ko'), 'en', '다른 언어만 = 영어(허브 언어가 아니다)');
});

test('응답 머리 = Vary: Accept-Language', () => {
  assert.deepEqual(LANG_VARY, { vary: 'Accept-Language' });
});
