// 대시보드 화면 언어의 상태 — 지금 언어 · 바뀜 알림 · 브라우저 언어(다국어 기획 #2374 D3 · 1단계).
// 사전은 ./index.ts(t · setLang · initLang) · 형식은 ./format.ts 가 여기서 읽는다(사전을 싣지 않는 작은 모듈 — 서로 물리지 않게).
// ⭐ 시험(Node)은 늘 한국어로 시작한다 — 브라우저 언어는 main.tsx 의 initLang 만 읽고, 모듈을 읽을 때는 아무것도 고르지 않는다.
import { DEFAULT_LANG, type Lang } from './langs';

let current: Lang = DEFAULT_LANG;
const listeners = new Set<() => void>();

/** 지금 화면 언어 */
export function lang(): Lang {
  return current;
}

/** 언어를 바꾼다 — ./index.ts 만 부른다(사전을 받은 뒤) */
export function setCurrentLang(l: Lang): void {
  if (l === current) return;
  current = l;
  for (const f of [...listeners]) f();
}

/** 언어가 바뀌면 — useLang · LangRoot 가 듣는다 */
export function subscribeLang(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** 브라우저 언어 목록(앞이 먼저) — 브라우저가 아니면(시험 · Node) null · 막히면 null */
export function browserLanguages(): readonly string[] | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  try {
    const list = navigator.languages?.length
      ? navigator.languages
      : navigator.language
        ? [navigator.language]
        : [];
    return list.length > 0 ? list : null;
  } catch {
    return null;
  }
}
