// 대시보드 글 사전 — 자체 사전 · 의존성 0(다국어 기획 #2374 · 1단계 · 소유자 11-13 "권고대로" D1 ~ D7).
//
// 꼴
//   · 언어마다 사전 하나 — ko(./ko)가 **키의 정본**. 다른 언어는 Dict(= typeof ko)로 타입을 맞춘다 — 키가 빠지거나 남거나 함수 꼴이
//     다르면 tsc 가 통과하지 않는다(실행 중 대조 = 시험 i18n-dict).
//   · 값 = 글 · 숫자나 이름을 끼우면 함수(`(n: number) => string` — 복수형 같은 언어 차이는 그 함수 안에서) ·
//     글 안에 요소(<b> · <code> · 링크)를 끼우면 `{이름}` 자리표 글 + rich()(./rich.ts — 언어마다 자리 순서가 달라도 된다).
//   · 화면은 t() 로 지금 언어의 사전을 읽는다. ⛔ 모듈 맨 위(함수 밖)에서 t() 를 부르지 마라 — 언어를 바꾸면 그 값이 옛 언어로
//     남는다. 모듈 맨 위의 이름표는 liveTable()(읽을 때마다 지금 사전) · 시험 hub-ui/test/i18n-dict.test.ts 가 소스로 본다.
//   · 사전에 넣지 않는 것: 사용자 내용(리포트 · 메시지 · 엔트리 · 컨텍스트 · 가이드) · 서버가 준 글 · 코드 이름 · 로그 · 주석.
//   · 날짜 · 시각 · 수 형식은 ./format.ts 한 곳.
// 언어 고르기(D3): 이 브라우저에 기억한 언어 › 브라우저 언어(ko 로 시작하면 한국어 · 아니면 영어) › 한국어. 화면에서 바꾸면 기억한다
//   (localStorage · 읽기 · 쓰기 모두 try/catch — 막혀도 화면은 돈다). 바꾸면 LangRoot 가 화면 전체를 새로 그린다.
import { ko } from './ko';
import { DEFAULT_LANG, LOADERS, type Lang } from './langs';
import { browserLanguages, lang, setCurrentLang } from './state';
// 대시보드 새 판 판정(아무것도 import 하지 않는 파일 — 돌림 import 없다)
import { noteChunkError } from '../frame/newBuild';

export { lang, subscribeLang } from './state';

/** 사전의 꼴 — ko 가 정본 */
export type Dict = typeof ko;

/** 받은 사전 — 한국어는 처음 화면 묶음에 · 다른 언어는 고를 때 받는다(LOADERS) */
const dicts: { [L in Lang]?: Dict } = { ko };

/** 지금 언어의 사전 — 화면 · 순수 함수가 그릴 때마다 부른다 */
export function t(): Dict {
  return dicts[lang()] ?? ko;
}

/** 고를 수 있는 언어 — 한국어 + 사전을 받을 수 있는 언어 */
export function availableLangs(): Lang[] {
  return [DEFAULT_LANG, ...(Object.keys(LOADERS) as Lang[])];
}

/** 이 브라우저에 기억하는 자리(값 = 언어 이름뿐 — 비밀이 아니다) */
export const LANG_KEY = 'mcphub.dashboard.lang';

/** 순수 — 기억한 언어(고를 수 있는 것) › 브라우저 첫 언어(ko 로 시작하면 한국어 · 아니면 영어) › 기본(한국어) */
export function detectLang(o: {
  stored: string | null;
  languages: readonly string[] | null;
  available: readonly Lang[];
}): Lang {
  const can = (l: string | null | undefined): l is Lang =>
    !!l && (o.available as readonly string[]).includes(l);
  if (can(o.stored)) return o.stored;
  const first = o.languages?.find((x) => typeof x === 'string' && x.trim() !== '');
  if (!first) return DEFAULT_LANG;
  const want: Lang = /^ko(-|$)/i.test(first.trim()) ? 'ko' : 'en';
  return can(want) ? want : DEFAULT_LANG;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** 이 브라우저의 저장소 — 없거나 막혔으면(접근만으로 던지는 브라우저가 있다) null */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 기억한 언어 — 없거나 못 읽으면 null */
export function loadLang(store: Store | null = browserStore()): string | null {
  try {
    return store?.getItem(LANG_KEY) ?? null;
  } catch {
    return null;
  }
}

/** 고른 언어를 기억한다 — 못 쓰면 조용히(다음엔 브라우저 언어로 고른다) */
export function saveLang(l: Lang, store: Store | null = browserStore()): void {
  try {
    store?.setItem(LANG_KEY, l);
  } catch {
    /* 사생활 모드 · 저장소 가득 · 막힘 */
  }
}

/** 그 언어로 — 사전을 받고(못 받으면 false) 지금 언어 · 문서 언어(<html lang>)를 바꾼다 */
async function apply(l: Lang): Promise<boolean> {
  if (!dicts[l]) {
    const load = l === 'ko' ? undefined : LOADERS[l];
    if (!load) return false;
    try {
      dicts[l] = await load();
    } catch (e) {
      // 사전 조각을 못 불러옴 = 대시보드 새 판(띠 · frame/newBuild.ts) — 언어는 그대로(11-14 #2211 묶음 I 아홉째)
      noteChunkError(e, 'dict');
      return false;
    }
  }
  setCurrentLang(l);
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  return true;
}

/** 처음 언어 — main.tsx 가 화면을 그리기 전에 부른다(영어면 사전을 받은 뒤에 그린다 — 처음 그림에 한국어가 비치지 않게) · 기억은 안 쓴다 */
export async function initLang(): Promise<Lang> {
  const want = detectLang({
    stored: loadLang(),
    languages: browserLanguages(),
    available: availableLangs(),
  });
  if (!(await apply(want))) await apply(DEFAULT_LANG);
  return lang();
}

/** 화면에서 고른 언어 — 바꾸고 이 브라우저에 기억한다 */
export async function setLang(l: Lang): Promise<void> {
  if (await apply(l)) saveLang(l);
}

/**
 * 모듈 맨 위의 이름표(종류 → 이름 같은 표) — 읽을 때마다 지금 사전에서 고른다(모듈을 읽을 때 굳지 않게).
 * 꼴은 그 표 그대로라 `TABLE[k]` · `Object.keys` · `Object.entries` · `k in TABLE` 를 쓰는 곳은 고칠 것이 없다.
 */
export function liveTable<T extends object>(pick: (d: Dict) => T): T {
  const now = () => pick(t()) as Record<PropertyKey, unknown>;
  return new Proxy({} as T, {
    get: (_, k) => now()[k],
    has: (_, k) => k in now(),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(now(), k);
      return d && { ...d, configurable: true };
    },
  });
}
