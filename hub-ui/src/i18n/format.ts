// 대시보드의 날짜 · 시각 · 수 형식 — 한 곳(다국어 기획 #2374 04 "형식 함수 하나" · 1단계 첫 커밋).
//
// 그 전엔 toLocaleString() · toLocaleDateString() · toLocaleTimeString() · toLocaleString('ko-KR') 가 화면 열 파일에 흩어져 있어
// 언어를 붙일 자리가 없었다. 로캘은 이 파일의 formatLocale() 하나가 정한다.
// ⛔ 화면(hub-ui/src)에서 toLocale* · Intl 을 직접 부르지 마라 — 여기 함수를 쓴다(시험 hub-ui/test/i18n-format.test.ts).
// 로캘 = 화면 언어(다국어 1단계 언어 고르기): 한국어 = ko-KR(한국어 브라우저의 옛 출력과 같다) · 영어 = 브라우저의 영어 로캘(en-GB …) ·
// 없으면 en-US — 영어 화면에 "오후" 같은 한국어 날짜가 섞이지 않게.
import { browserLanguages, lang } from './state';

type When = string | number | Date;

/** 형식 로캘 — 화면 언어를 따른다 */
export function formatLocale(): string {
  if (lang() === 'ko') return 'ko-KR';
  return browserLanguages()?.find((l) => /^en(-|$)/i.test(l)) ?? 'en-US';
}

/** 날짜 + 시각(옛 `new Date(x).toLocaleString()`) */
export function fmtDateTime(x: When): string {
  return new Date(x).toLocaleString(formatLocale());
}

/** 날짜만(옛 `toLocaleDateString()`) */
export function fmtDate(x: When): string {
  return new Date(x).toLocaleDateString(formatLocale());
}

/** A month and its year from `YYYY-MM` — no time zone moves it */
export function fmtMonth(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString(formatLocale(), { year: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** 시각만(옛 `toLocaleTimeString()`) */
export function fmtTime(x: When): string {
  return new Date(x).toLocaleTimeString(formatLocale());
}

/** 수 — 천 단위 묶음(옛 `n.toLocaleString()`) */
export function fmtNum(n: number): string {
  return n.toLocaleString(formatLocale());
}

/** The order of titles in the language of the page. Numbers count as numbers: part 2 of a story comes before part 10. */
export function byTitle<T extends { title: string }>(): (a: T, b: T) => number {
  const { compare } = new Intl.Collator(formatLocale(), { numeric: true });
  return (a, b) => compare(a.title, b.title);
}
