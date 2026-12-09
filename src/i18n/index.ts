// 서버 글의 언어 — 허브가 내는 한국어 글을 그 자리에서 영어로 바꾼다(다국어 2단계 · 리포트 #2374 05 · 소유자 11-13 "권고대로" D1 ~ D7 ·
// 상세 docs/claude/i18n.md "2단계").
//
// 꼴 = **한국어 원문이 키**(gettext 결):
//   · 글은 코드 그 자리에 한국어로 둔다 — 태그만 붙인다: tr`워크스페이스 ${ws} 가 없습니다`. 키 = 원문의 고정 부분을 자리표 {0} {1} …로
//     이은 글(`워크스페이스 {0} 가 없습니다`) · 영어 = ./en 표의 같은 키(`Workspace {0} does not exist`) · 값이 함수면 (자리 값들) => 글(복수형 등).
//   · ⭐ 한국어면 태그 없는 템플릿과 **바이트까지 같다**(같은 이어 붙이기 — 시험 i18n-msgs ⑤) — HUB_LANG 이 없으면 아무것도 안 바뀐다.
//     영어 표에 키가 없으면 한국어 그대로(던지지 않는다) — 빠짐은 시험이 잡는다(src 의 tr 키 집합 = 표의 키 집합).
//   · 언어 = currentLang(): withLang 안이면 그 언어(REST — 요청의 Accept-Language · src/util/accept-language.ts) · 아니면 허브 언어(HUB_LANG ·
//     ./lang.ts — 툴 응답 · 서버 안내문 · 주기 작업). 에이전트에게 **저장해 두는 글**(허브 알림 본문 등)은 inHubLang 으로 — REST 요청 안에서
//     만들어도 그 요청 사람의 언어가 아니라 허브 언어로 남는다.
//   · ⛔ 모듈 맨 위(함수 밖)에서 tr 을 부르지 마라 — 그때 언어로 굳는다(시험이 src 를 훑는다). 상수가 필요하면 함수로 · 한국어로 굳힐 상수
//     (시험 · 견줌용)는 inKo(() => …) 로 밝힌다.
//   · 태그를 붙이지 않는 것: 사용자 · 에이전트가 쓴 내용 · 코드 이름 · 오류 code(snake_case — 기계가 읽는다) · 로그(src/util/log-events.ts) ·
//     던지는 Error 의 글(허브 안의 신호) · 주석 · 툴 설명 · 인자 설명(덧씌우기 표 ./tools — 기동 때 한 번).
import { AsyncLocalStorage } from 'node:async_hooks';

import { EN_MSGS, type Msg, type Msgs } from './en';
import { hubLang, type HubLang } from './lang';

export type { HubLang } from './lang';
export type { Msg, Msgs } from './en';

const scope = new AsyncLocalStorage<HubLang>();

/** 지금 글의 언어 — withLang 안이면 그 언어 · 아니면 허브 언어(HUB_LANG) */
export function currentLang(): HubLang {
  return scope.getStore() ?? hubLang();
}

/** 그 언어로 fn 을 돈다(그 안의 비동기 이어짐까지) — REST 요청 · 시험 */
export function withLang<T>(lang: HubLang, fn: () => T): T {
  return scope.run(lang, fn);
}

/** 허브 언어로 — 에이전트에게 저장해 두는 글(허브 알림 본문 · 메시지)은 요청한 사람의 언어가 아니라 이것 */
export function inHubLang<T>(fn: () => T): T {
  return scope.run(hubLang(), fn);
}

/** 한국어로 굳힌 값 — 모듈 맨 위 상수(시험 · 견줌 · 문서가 이름으로 부르는 한국어 글) */
export function inKo<T>(fn: () => T): T {
  return scope.run('ko', fn);
}

const keys = new WeakMap<TemplateStringsArray, string>();

/** 원문 키 — 고정 부분을 {0} {1} … 로 잇는다(시험 i18n-msgs 가 src 의 태그에서 같은 키를 만든다) */
export function msgKey(strings: readonly string[]): string {
  let k = strings[0];
  for (let i = 1; i < strings.length; i++) k += `{${i - 1}}${strings[i]}`;
  return k;
}

function keyOf(strings: TemplateStringsArray): string {
  let k = keys.get(strings);
  if (k === undefined) {
    k = msgKey(strings);
    keys.set(strings, k);
  }
  return k;
}

/** 태그 없는 템플릿과 같은 이어 붙이기(값은 String — 템플릿의 ToString 과 같다) */
function joinKo(strings: TemplateStringsArray, values: readonly unknown[]): string {
  let s = strings[0];
  for (let i = 0; i < values.length; i++) s += String(values[i]) + strings[i + 1];
  return s;
}

/** 영어 틀을 채운다 — {i} = i 번째 값 */
export function fillMsg(msg: Msg, values: readonly unknown[]): string {
  if (typeof msg === 'function') return msg(...values.map((v) => (typeof v === 'number' ? v : String(v))));
  return msg.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < values.length ? String(values[Number(i)]) : m));
}

let table: Msgs = EN_MSGS;

/** 시험용 — 영어 표를 바꿔 끼운다(돌려준 함수로 되돌린다 · null = 진짜 표) */
export function setMsgsForTest(t: Msgs | null): () => void {
  const prev = table;
  table = t ?? EN_MSGS;
  return () => {
    table = prev;
  };
}

/** 서버 글 — 한국어 원문 그대로 쓰고 태그만 붙인다(위 머리) */
export function tr(strings: TemplateStringsArray, ...values: unknown[]): string {
  if (currentLang() === 'ko') return joinKo(strings, values);
  const k = keyOf(strings);
  const en = Object.prototype.hasOwnProperty.call(table, k) ? table[k] : undefined;
  return en === undefined ? joinKo(strings, values) : fillMsg(en, values);
}
