// 대시보드 화면 언어 고르기(../src/i18n · 다국어 기획 #2374 D3 · 1단계) — 돌연변이 = npm run mutate -- i18n-p1-lang
// 지키는 것: ① 기본 = 기억한 언어 › 브라우저 첫 언어(ko 로 시작하면 한국어 · 아니면 영어) › 한국어 ② 기억 = localStorage(읽기 · 쓰기 try/catch ·
//   못 쓰면 조용히) ③ 시험(Node)은 한국어로 시작한다 — 모듈을 읽을 때 고르지 않는다(Node 의 navigator.language 가 en-US 여도)
//   ④ 고르면 사전 · <html lang> · 날짜 로캘이 그 언어로 + 기억 · 바뀜 알림 ⑤ 처음 고르기(initLang)는 기억하지 않는다
//   ⑥ 배선 — main.tsx 가 그리기 전에 initLang · LangRoot 가 언어로 새로 그린다(key) · 위 막대에 토글(그려 보기 = i18n-smoke.test.tsx)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ③ — 모듈을 읽기 전에 Node 의 브라우저 언어를 영어로(머신마다 다르다) · window 는 없다(브라우저가 아니다)
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'en-US', languages: ['en-US', 'en'] },
  configurable: true,
});
/** 가짜 저장소 · 문서 — 이 시험 프로세스 안에서만 */
const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
};
Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
const doc = { documentElement: { lang: 'ko' } };
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });

const {
  availableLangs,
  detectLang,
  initLang,
  lang,
  LANG_KEY,
  loadLang,
  saveLang,
  setLang,
  subscribeLang,
  t,
} = await import('../src/i18n');
const { formatLocale, fmtDateTime } = await import('../src/i18n/format');

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('① 기본 언어 — 기억 › 브라우저 첫 언어 › 한국어', () => {
  const both = ['ko', 'en'] as const;
  const pick = (
    stored: string | null,
    languages: readonly string[] | null,
    available: readonly ('ko' | 'en')[] = both,
  ) => detectLang({ stored, languages, available });
  test('⭐ 브라우저 첫 언어 — ko 로 시작하면 한국어 · 아니면 영어', () => {
    assert.equal(pick(null, ['ko-KR', 'en-US']), 'ko');
    assert.equal(pick(null, ['ko']), 'ko');
    assert.equal(pick(null, ['KO-kr']), 'ko');
    assert.equal(pick(null, ['en-US', 'ko']), 'en', '첫 언어가 정한다');
    assert.equal(pick(null, ['ja-JP']), 'en', '다른 언어 = 영어');
    assert.equal(pick(null, ['kok']), 'en', 'kok(콘칸어)는 ko 로 "시작"해도 한국어가 아니다');
  });
  test('⭐ 브라우저 언어가 없으면 한국어(D1)', () => {
    assert.equal(pick(null, null), 'ko');
    assert.equal(pick(null, []), 'ko');
    assert.equal(pick(null, ['  ']), 'ko');
  });
  test('⭐ 기억한 언어가 브라우저보다 앞 · 고를 수 없는 기억은 버린다', () => {
    assert.equal(pick('en', ['ko-KR']), 'en');
    assert.equal(pick('ko', ['en-US']), 'ko');
    assert.equal(pick('fr', ['ko-KR']), 'ko');
    assert.equal(pick('fr', ['en-US']), 'en');
  });
  test('영어 사전이 없는 판이면 늘 한국어', () => {
    assert.equal(pick(null, ['en-US'], ['ko']), 'ko');
    assert.equal(pick('en', ['en-US'], ['ko']), 'ko');
  });
  test('고를 수 있는 언어 = 한국어 + 영어', () => {
    assert.deepEqual(availableLangs(), ['ko', 'en']);
  });
});

describe('② 기억 — 이 브라우저(localStorage) · 막혀도 화면은 돈다', () => {
  test('쓰고 읽는다', () => {
    const m = new Map<string, string>();
    const s = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    saveLang('en', s);
    assert.equal(m.get(LANG_KEY), 'en');
    assert.equal(loadLang(s), 'en');
    assert.equal(loadLang(null), null);
  });
  test('⭐ 저장소가 던지면 — 읽기 = 없음 · 쓰기 = 조용히', () => {
    const boom = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.equal(loadLang(boom), null);
    assert.doesNotThrow(() => saveLang('en', boom));
  });
});

describe('③ ~ ⑤ 지금 언어', () => {
  test('⭐ 시험은 한국어로 시작한다(Node 의 navigator 가 en-US 여도 — 모듈을 읽을 때 고르지 않는다)', () => {
    assert.equal(lang(), 'ko');
    assert.equal(t().nav.label.devices, '접속 기기');
    assert.equal(formatLocale(), 'ko-KR');
  });
  test('⭐ 처음 고르기 — 브라우저가 아니면 한국어 · 기억은 쓰지 않는다', async () => {
    mem.clear();
    assert.equal(await initLang(), 'ko');
    assert.equal(mem.size, 0, '처음 고른 것은 기억하지 않는다(사용자가 고를 때만)');
    assert.equal(doc.documentElement.lang, 'ko');
  });
  test('⭐ 고르면 사전 · <html lang> · 날짜 로캘 · 기억 · 알림이 그 언어로 — 되돌리면 그대로', async () => {
    let heard = 0;
    const off = subscribeLang(() => heard++);
    await setLang('en');
    assert.equal(lang(), 'en');
    assert.equal(t().nav.label.devices, 'Devices');
    assert.equal(t().nav.label.reports, 'Reports', '탭 이름(바깥 글이 부른다)은 그대로');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(mem.get(LANG_KEY), 'en');
    assert.equal(formatLocale(), 'en-US');
    assert.equal(
      fmtDateTime('2026-11-13T07:06:23Z'),
      new Date('2026-11-13T07:06:23Z').toLocaleString('en-US'),
    );
    await setLang('ko');
    off();
    assert.equal(heard, 2);
    assert.equal(lang(), 'ko');
    assert.equal(t().nav.label.devices, '접속 기기');
    assert.equal(doc.documentElement.lang, 'ko');
    assert.equal(mem.get(LANG_KEY), 'ko');
    assert.equal(formatLocale(), 'ko-KR');
  });
  test('⭐ 기억한 영어가 있으면 처음부터 영어(사전을 받은 뒤에)', async () => {
    mem.set(LANG_KEY, 'en');
    assert.equal(await initLang(), 'en');
    assert.equal(t().nav.more, 'More');
    await setLang('ko');
    mem.clear();
  });
});

describe('⑥ 배선', () => {
  test('⭐ main.tsx — 언어를 고른 뒤 그린다 · LangRoot 가 AuthGate · App 을 감싼다', () => {
    const main = read('../src/main.tsx');
    assert.match(main, /void initLang\(\)\.then\(\(\) =>\s*createRoot\(/);
    assert.match(main, /<LangRoot>\s*<AuthGate>\s*<App \/>\s*<\/AuthGate>\s*<\/LangRoot>/);
  });
  test('⭐ LangRoot — 언어가 바뀌면 화면 전체를 새로 그린다(key = 언어)', () => {
    assert.match(read('../src/i18n/LangRoot.tsx'), /<Fragment key=\{l\}>\{children\}<\/Fragment>/);
  });
  test('⭐ 로그인 화면에도 토글 — 위 막대는 로그인 뒤에 보인다', () => {
    assert.match(
      read('../src/auth/AuthGate.tsx'),
      /<div className="absolute top-3 right-3">\s*<LangToggle \/>/,
    );
  });
  test('⭐ 위 막대에 토글 · 토글은 다음 언어로 바꾸고 기억한다(setLang)', () => {
    assert.match(read('../src/nav/TopBar.tsx'), /<LangToggle \/>/);
    const toggle = read('../src/nav/LangToggle.tsx');
    assert.match(toggle, /onClick=\{\(\) => void setLang\(next\)\}/);
    assert.match(toggle, /if \(langs\.length < 2\) return null;/);
  });
});
