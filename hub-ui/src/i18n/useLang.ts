// 지금 화면 언어(React) — 바뀌면 다시 그린다(LangRoot · 언어 토글).
import { useSyncExternalStore } from 'react';
import { lang, subscribeLang } from './state';

export function useLang() {
  return useSyncExternalStore(subscribeLang, lang, lang);
}
