// 허브 언어(HUB_LANG) — 모델에게 가는 글(툴 설명 · 인자 설명 · 서버 안내문 · 툴 응답 글)의 언어(다국어 2단계 · 리포트 #2374 05 ·
// 소유자 11-13 "권고대로" D1 ~ D7 · 상세 docs/claude/i18n.md).
//
// 규칙:
//   · 값 = `ko` | `en`(앞뒤 공백 · 대소문자 무시) · 없거나 비었으면 **ko**(D1 — 지금 사용자에겐 아무것도 안 바뀐다).
//   · 그 밖의 값(`en-US` · `english` · `jp` …)은 모르는 값 — 한국어로 뜨고 기동 로그에 경고 한 줄(EV.hub.langInvalid · code=hub.lang_invalid).
//     조용히 영어로 짐작하지 않는다: 영어는 툴 지문을 바꿔 `hub:tools` 알림을 낸다(src/tools/tool-changes.ts) — 밝힌 사람만 받는다.
//   · **기동 때 한 번 읽어 고정**(처음 부를 때 읽고 프로세스 수명 동안 그대로) — 툴 정의는 기동 때 한 번 만들어 세션끼리 나누고
//     (src/tools/registry.ts) 지문도 기동 때 한 번 잰다. 중간에 env 를 바꿔도 다음 기동까지 안 바뀐다(설명과 응답이 갈리지 않게).
//   · REST(대시보드 · 서버 웹 화면)는 요청의 Accept-Language 로 고른다(src/util/accept-language.ts) — 이것은 모델에게 가는 글만.
// 허브 프로세스에 닿는 길 = 실행 폴더 `.env` 의 `HUB_LANG=` → ecosystem.config.js 가 넘긴다(바꾸면 배포가 종료 3 = pm2 delete + start).
// ⛔ process.env.HUB_LANG 은 여기서만 읽는다(test/hub-lang.test.ts 가 src 를 훑는다).

export type HubLang = 'ko' | 'en';

/** 고를 수 있는 언어 — 첫째가 기본 */
export const HUB_LANGS: readonly HubLang[] = ['ko', 'en'];
export const DEFAULT_HUB_LANG: HubLang = 'ko';

export interface HubLangSetting {
  lang: HubLang;
  /** 받은 값(앞뒤 공백 뺀 것) — 없거나 비었으면 null */
  raw: string | null;
  /** 모르는 값이라 기본(ko)으로 떴다 */
  invalid: boolean;
}

/** 순수 — env 값 하나를 판정한다 */
export function parseHubLang(raw: string | undefined | null): HubLangSetting {
  const v = (raw ?? '').trim();
  if (v === '') return { lang: DEFAULT_HUB_LANG, raw: null, invalid: false };
  const low = v.toLowerCase();
  const hit = HUB_LANGS.find((l) => l === low);
  return hit ? { lang: hit, raw: v, invalid: false } : { lang: DEFAULT_HUB_LANG, raw: v, invalid: true };
}

let fixed: HubLangSetting | null = null;

/** 이 프로세스의 허브 언어 설정 — 처음 부를 때 env 를 읽고 그 뒤로는 그대로 */
export function hubLangSetting(): HubLangSetting {
  fixed ??= parseHubLang(process.env.HUB_LANG);
  return fixed;
}

/** 이 프로세스의 허브 언어 — 모델에게 가는 글을 고를 때 */
export function hubLang(): HubLang {
  return hubLangSetting().lang;
}

/** 기동 로그 한 줄의 본문(EV.hub.lang) */
export function describeHubLang(s: HubLangSetting = hubLangSetting()): string {
  if (s.invalid) return `${s.lang}(HUB_LANG 값을 몰라 기본)`;
  if (s.raw === null) return `${s.lang}(HUB_LANG 없음 = 기본)`;
  return `${s.lang}(HUB_LANG — 툴 설명 · 인자 설명 · 서버 안내문 · 툴 응답 글)`;
}

/**
 * 시험용 — 고정한 언어를 바꿔 끼운다(돌려준 함수로 되돌린다). null = 다음에 부를 때 env 를 다시 읽는다.
 * ⛔ 허브 코드에서 부르지 않는다 — 기동 뒤 언어가 바뀌면 이미 만든 툴 정의 · 지문과 응답이 갈린다.
 */
export function setHubLangForTest(lang: HubLang | null): () => void {
  const prev = fixed;
  fixed = lang === null ? null : { lang, raw: lang, invalid: false };
  return () => {
    fixed = prev;
  };
}
