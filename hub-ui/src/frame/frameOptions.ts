// 화면 틀의 결정(소유자 11-14 · 기획 "홈 화면 상·하단 UI 개편" · docs/claude/frame.md) — 고르는 곳 = FRAME_OPTIONS 한 줄.
//   ① 브랜드 배너 노출(BannerMode) — first = 그날 처음(브라우저마다 그날(로컬 날짜) Flow 를 처음 열 때 보이고 · 같은 날 다시 열면 안 보이고 ·
//      날이 바뀌면 다시) · always = 늘 · collapse = 위 막대 단추로 접고 펴기(기억)
//   ② 대비 4곳(ContrastMode) — aa = 제안 색(WCAG 2.1 AA) · original = 원본 색(<html data-contrast="original"> · 값은 index.css 한 곳)
// 배너는 Flow 탭에만(BANNER_TABS).
import type { Tab } from '../nav/menu';

export type BannerMode = 'always' | 'first' | 'collapse';
export type ContrastMode = 'aa' | 'original';

export interface FrameOptions {
  banner: BannerMode;
  contrast: ContrastMode;
}

/** 소유자 결정(11-14) — ① 그날 처음 ② AA 수정. 바꾸려면 이 한 줄 */
export const FRAME_OPTIONS: FrameOptions = { banner: 'first', contrast: 'aa' };

/** 배너를 그리는 탭 — 홈(Flow)만 */
export const BANNER_TABS: readonly Tab[] = ['flow'];

/** 배너 요소 id — 접기 단추(collapse)의 aria-controls */
export const BANNER_ID = 'hub-brand-banner';

/** main.tsx 가 그리기 전에 한 번 — <html data-contrast> 를 단다(로그인 화면도 같은 색) */
export function initFrameOptions(): FrameOptions {
  if (typeof document !== 'undefined')
    document.documentElement.dataset.contrast = FRAME_OPTIONS.contrast;
  return FRAME_OPTIONS;
}

/** 이 화면에 배너를 그리나 — 순수(firstOfDay = 이번에 Flow 를 연 것이 그날 처음인가 · firstOfDayVisit) */
export function bannerShown(o: {
  mode: BannerMode;
  tab: Tab;
  firstOfDay: boolean;
  collapsed: boolean;
}): boolean {
  if (!BANNER_TABS.includes(o.tab)) return false;
  if (o.mode === 'first') return o.firstOfDay;
  if (o.mode === 'collapse') return !o.collapsed;
  return true;
}

// ── 이 브라우저에 기억하는 것(값 = 표시뿐 — 비밀이 아니다 · 읽기 · 쓰기 모두 try/catch — 막혀도 화면은 돈다) ──
/** first — 배너를 마지막으로 보인 로컬 날짜(YYYY-MM-DD) */
export const BANNER_DAY_KEY = 'mcphub.dashboard.bannerDay';
/** collapse — 접어 두었다 */
export const BANNER_COLLAPSED_KEY = 'mcphub.dashboard.bannerCollapsed';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 기억한 값 — 없거나 못 읽으면 null */
export function readItem(key: string, store: Store | null = browserStore()): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string, store: Store | null = browserStore()): void {
  try {
    store?.setItem(key, value);
  } catch {
    /* 사생활 모드 · 저장소 가득 · 막힘 — 못 쓰면 다음에 열 때도 처음처럼 */
  }
}

export const readFlag = (key: string, store: Store | null = browserStore()): boolean =>
  readItem(key, store) === '1';
export const writeFlag = (key: string, on: boolean, store: Store | null = browserStore()): void =>
  writeItem(key, on ? '1' : '0', store);

/** 이 브라우저 시계의 로컬 날짜 YYYY-MM-DD(날이 바뀌는 때 = 이 PC 의 자정) */
export function localDay(nowMs: number): string {
  const d = new Date(nowMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 지금 Flow 를 연 방문의 판정 — null = Flow 밖(다음에 열 때 다시 판정한다) */
let visit: boolean | null = null;

/**
 * first — 이번에 Flow 를 연 것이 그날 처음인가. 판정은 Flow 를 열 때 한 번 · Flow 에 있는 동안은 그대로(언어를 바꿔 다시 그려도) ·
 * Flow 를 떠나면 방문이 끝난다(같은 날 돌아오면 안 보인다). 못 읽으면(사생활 창 · 막힌 저장소) 처음으로 본다 = 보인다.
 */
export function firstOfDayVisit(
  tab: Tab,
  store: Store | null = browserStore(),
  nowMs: number = Date.now(),
): boolean {
  if (!BANNER_TABS.includes(tab)) {
    visit = null;
    return false;
  }
  visit ??= readItem(BANNER_DAY_KEY, store) !== localDay(nowMs);
  return visit;
}

/** first — 배너를 그렸다(그날을 적는다 · 못 쓰면 다음에 열 때도 보인다) */
export function markBannerShown(
  store: Store | null = browserStore(),
  nowMs: number = Date.now(),
): void {
  writeItem(BANNER_DAY_KEY, localDay(nowMs), store);
}

/** 시험용 — 창을 새로 연 것처럼(방문 판정을 비운다) */
export function resetBannerVisit(): void {
  visit = null;
}
