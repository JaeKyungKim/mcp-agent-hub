// 언어 목록 · 사전 싣기(다국어 기획 #2374 D2 — ko · en 둘 · 구조는 셋째를 막지 않는다).
// ko 는 처음 화면 묶음에 들어 있다(정본 · 기본). 다른 언어 사전은 고를 때만 따로 받는다(처음 화면 묶음을 늘리지 않게).
import type { Dict } from '.';

export type Lang = 'ko' | 'en';

/** 기본 언어(D1 — 지금 사용자에겐 아무것도 안 바뀐다) */
export const DEFAULT_LANG: Lang = 'ko';

/** 언어 이름 — 그 언어로 적는다(어느 화면에서든 같은 글 · 자기 언어를 찾을 수 있게) */
export const LANG_NAMES: Record<Lang, string> = { ko: '한국어', en: 'English' };
/** 좁은 화면(폰)의 짧은 이름 */
export const LANG_SHORT: Record<Lang, string> = { ko: 'KO', en: 'EN' };

/** ko 밖 언어의 사전 싣기 — 없는 언어는 고를 수 없다 */
export const LOADERS: { [L in Exclude<Lang, 'ko'>]?: () => Promise<Dict> } = {
  en: () => import('./en').then((m) => m.en),
};
