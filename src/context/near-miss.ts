// patch_context 가 old_text 를 못 찾았을 때 — **비슷한 자리**를 알려 준다(2026-10-23 · 백로그 hub-backlog #1435 §08).
//
// 왜: 못 찾음 응답이 `patch_text_not_found` 한 줄뿐이라 에이전트는 무엇이 달랐는지(공백 · 줄바꿈 · 따옴표 · 이스케이프 ·
//   앞뒤 글) 모른 채 값을 다시 읽어야 했다 — 큰 값이면 창을 여러 번 넘기며 눈으로 찾는다.
// 무엇을: 오류 응답에만 `candidates`(최대 NEAR_MISS_MAX) — 자리(offset · length · JSON 이면 path) · 무엇이 달라 보이나(diff 한
//   단어 + hint) · 처음 갈라지는 곳 둘레의 값과 old_text(value_near · old_text_near · old_text_diff_at).
// ⛔ 고르지도 고치지도 않는다 — 후보는 **읽을 자리를 알려 줄 뿐**이다. 후보로 치환하면 허브가 "어느 것을 바꿀지"를 판단하는
//   것이고, 그게 2026-08-04 롤백의 시작이었다(patch-context.ts 상단 주석). 성공 경로 · 치환 규칙(전체 치환 · expected_count)은 그대로.
// 비용 — 시계가 아니라 **덮는 양**으로 묶는다(시간 상한은 그 위의 안전망):
//   · 값은 앞 NEAR_MISS_SCAN_CHARS 자만 본다(라이브 최대 값의 열 배 넘게).
//   · indexOf 에 넘기는 바늘은 NEAR_MISS_NEEDLE_MAX 자를 넘지 않는다 — 긴 old_text 는 앞 조각으로 찾고 맞은 자리마다 전체를
//     확인한다. 바늘이 길면 병적 입력('a'×100만 값 · 'a'×5천+'b'+'a'×5천)에서 indexOf 한 번이 값 × 바늘 길이로 커진다
//     (10-23 검토 실측: 2.2초 · 2만 자면 9.5초 — 이벤트 루프 정지). 조각 indexOf 는 이 PC 실측 100만 자에서 최악 약 4.5ms.
//   · 맞은 자리 확인 · 같은 길이 세기는 단계마다 NEAR_MISS_WORK 자(비교할 수 있는 글자 수의 합 — 확인은 비관적으로 바늘 길이로
//     센다)를 넘지 않는다.
//   ⇒ 단계 하나의 최대 비용 = 값 앞부분 한 번 훑기(정규화) + 조각 indexOf 몇 번 + NEAR_MISS_WORK 자 비교. 단계는 일곱이고 단계
//     사이 · 확인 고리 안에서 NEAR_MISS_TIME_MS 를 넘으면 멈춘다. 다 못 봤으면 `candidates_scope` 로 밝힌다(못 찾음과 안 찾음을 가른다).
//     이 PC 실측(10-23): 위 병적 입력 5천 · 2만 자 = 시계를 끄고도 약 20ms(work_capped) · 보통 글 100만 자 값 = 기본 설정 중앙 약 54ms
//     (시간 안전망 + 단계 하나) · 8.7만 자(라이브 최대 크기) = 모든 단계를 돌아 약 10ms.
//   부르는 쪽은 쓰기 트랜잭션 **밖**에서 부른다(아무것도 안 썼으니 잠금을 쥐고 셀 까닭이 없다).
//   (patch_context 의 출현 수 세기 `before.split(old_text)` 도 같은 병적 입력에서 느리다 — 이 파일 밖 · 따로 백로그)
// 순수 함수 — DB 도 트랜잭션도 모른다.
import { RESPONSE_SAFE_CHARS, renderedSize } from '../tools/response-budget';
import { isHighSurrogate, isLowSurrogate, splitsPair } from '../util/surrogate';
import { parseValue } from './json-view';
import { tr } from '../i18n';

export const NEAR_MISS_MAX = 3;
/** 값에서 보는 앞부분 길이(UTF-16 단위) — 라이브 최대 값 86,947자(10-23)의 열 배 넘게 */
export const NEAR_MISS_SCAN_CHARS = 1_000_000;
/** 시간 안전망 — 단계 사이 · 확인 고리 안에서 보고 넘으면 거기까지 찾은 것만 */
export const NEAR_MISS_TIME_MS = 50;
/** 앞 · 뒤 일부 일치로 칠 최소 길이 — 이보다 짧으면 우연히 맞는 글자다 */
export const NEAR_MISS_PARTIAL_MIN = 8;
/** indexOf 에 넘기는 바늘(찾기 조각)의 최대 길이 */
export const NEAR_MISS_NEEDLE_MAX = 64;
/** 단계 하나에서 확인 · 같은 길이 세기에 쓰는 비교 글자 수 상한 */
export const NEAR_MISS_WORK = 4_000_000;
/** 앞 · 뒤 일부 일치에서 견주어 볼 자리 수 */
const PARTIAL_HITS = 32;
/** 갈라지는 곳 앞뒤로 싣는 글자 수 */
const NEAR = 30;
/** 경로가 이보다 길면 앞부분만(path_truncated) */
const PATH_MAX = 300;

export type NearMissDiff = 'escape' | 'quotes' | 'case' | 'whitespace' | 'mixed' | 'prefix' | 'suffix';

export interface NearMissCandidate {
  /** 값에서 그 자리 시작 — get_context 의 offset 으로 바로 읽는다 */
  offset: number;
  /** 그 자리 길이(값 쪽 · prefix · suffix 는 같은 부분의 길이) */
  length: number;
  /** 값이 JSON 이면 그 자리의 경로 — get_context 의 paths 로 읽는다 */
  path?: string;
  path_truncated?: true;
  diff: NearMissDiff;
  hint: string;
  /** old_text 에서 처음 갈라지는 글자 위치(suffix 는 같은 꼬리 바로 앞 글자) */
  old_text_diff_at: number;
  /** 갈라지는 곳 둘레의 값 · old_text — 값 그대로(고치지 않는다) */
  value_near: string;
  old_text_near: string;
}

export interface NearMissResult {
  candidates: NearMissCandidate[];
  /** 다 못 봤을 때만 — 앞 scanned_chars 자만 봤거나 · 시간 안전망에 멈췄거나 · 확인 비용 상한에 걸렸다 */
  scope?: { value_chars: number; scanned_chars: number; timed_out: boolean; work_capped: boolean };
}

export interface NearMissOptions {
  max?: number;
  scanChars?: number;
  timeMs?: number;
  work?: number;
  /** 시험용 시계 */
  now?: () => number;
}

interface Limits {
  scanChars: number;
  timeMs: number;
  work: number;
}
const DEFAULT_LIMITS: Limits = { scanChars: NEAR_MISS_SCAN_CHARS, timeMs: NEAR_MISS_TIME_MS, work: NEAR_MISS_WORK };
let limits: Limits = DEFAULT_LIMITS;
/** 시험이 툴 길(patch_context)에서도 판정을 시계와 떼어 볼 수 있게(null = 기본으로) */
export function setNearMissLimitsForTest(over: Partial<Limits> | null): void {
  limits = over ? { ...DEFAULT_LIMITS, ...over } : DEFAULT_LIMITS;
}

const HINTS: Record<Exclude<NearMissDiff, 'prefix' | 'suffix'>, string> = {
  get escape() {
    return tr`이스케이프만 다르다`;
  },
  get quotes() {
    return tr`따옴표 종류만 다르다(곧은 · 굽은 · 작은 · 큰따옴표)`;
  },
  get case() {
    return tr`대소문자만 다르다`;
  },
  get whitespace() {
    return tr`공백 · 줄바꿈 · 탭을 빼고 보면 같다`;
  },
  get mixed() {
    return tr`공백 · 따옴표 · 대소문자를 함께 빼고 보면 같다`;
  },
};
const escapedInValue = (): string =>
  tr`이스케이프만 다르다 — 값에는 \\n · \\" 같은 두 글자 꼴로 들어 있다`;
const unescapedInValue = (): string =>
  tr`이스케이프만 다르다 — 값에는 실제 줄바꿈 · 따옴표로 들어 있다(old_text 의 \\n 은 두 글자다)`;

/** 서로게이트 쌍을 가르지 않는 slice — 경계가 쌍 한가운데면 바깥으로 민다 */
function safeSlice(s: string, a: number, b: number): string {
  let from = Math.max(0, a);
  let to = Math.min(s.length, b);
  if (splitsPair(s, from)) from--;
  if (splitsPair(s, to)) to++;
  return from < to ? s.slice(from, to) : '';
}
/** i 가 쌍의 뒤쪽(낮은 서로게이트)이면 그 글자의 시작(앞쪽)으로 */
const charStart = (s: string, i: number) => (splitsPair(s, i) ? i - 1 : i);

/** 정규화한 글 + 그 글자마다 원본 위치(map 이 없으면 길이가 같아 위치도 같다) */
interface View {
  text: string;
  map: Int32Array | null;
}

// 글자 그대로가 아니라 \u 로 적는다 — 묶은 판(src/boot/live-bundle.cjs)에 0xFF 넘는 글자가 하나라도 남으면 V8 이 소스 전체를
// 두 바이트로 쥔다(2026-10-26 · test/live-bundle.test.ts ④). 뜻은 같다: ' ` ´ ‘ ’ ‚ ‛ “ ” „ ‟ ′ ″ (U+2018 ~ U+201F 는 연달아 여덟).
const QUOTES = /['`\u00B4\u2018-\u201F\u2032\u2033]/g;
const unifyQuotes = (s: string) => s.replace(QUOTES, '"');
/** 길이가 바뀌면(İ 처럼 한 글자가 둘로) 위치가 어긋나므로 쓰지 않는다 */
function lowerSameLength(s: string): string | null {
  const l = s.toLowerCase();
  return l.length === s.length ? l : null;
}
/** 공백 문자를 모두 뺀다 — map[i] = 남은 i 번째 글자의 원본 위치 */
function dropWhitespace(s: string): View {
  const map = new Int32Array(s.length + 1);
  const parts: string[] = [];
  const re = /\s+/g;
  let last = 0;
  let n = 0;
  const keep = (from: number, to: number) => {
    parts.push(s.slice(from, to));
    for (let i = from; i < to; i++) map[n++] = i;
  };
  for (let m = re.exec(s); m; m = re.exec(s)) {
    keep(last, m.index);
    last = m.index + m[0].length;
  }
  keep(last, s.length);
  map[n] = s.length;
  return { text: parts.join(''), map: map.subarray(0, n + 1) };
}
/** \n · \" · \\ · \uXXXX 같은 이스케이프를 푼다(JSON 문자열 규칙) */
function unescapeJsonish(s: string): string {
  return s.replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/g, (_m, e: string) => {
    if (e[0] === 'u') return String.fromCharCode(parseInt(e.slice(1), 16));
    return ({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' } as Record<string, string>)[e];
  });
}
const jsonEscape = (s: string) => JSON.stringify(s).slice(1, -1);

/**
 * old_text 가 값에 없을 때 비슷한 자리를 찾는다(최대 max 곳 · 겹치는 자리는 하나로).
 * 순서 = 더 그럴듯한 것부터: 이스케이프 → 따옴표 → 대소문자 → 공백 → 셋을 함께 → 앞 일부 → 뒤 일부.
 */
export function findNearMisses(value: string, oldText: string, opts: NearMissOptions = {}): NearMissResult {
  const max = opts.max ?? NEAR_MISS_MAX;
  const scanChars = opts.scanChars ?? limits.scanChars;
  const timeMs = opts.timeMs ?? limits.timeMs;
  const workMax = opts.work ?? limits.work;
  const now = opts.now ?? Date.now;
  const t0 = now();
  let timedOut = false;
  let workCapped = false;
  const over = () => {
    if (!timedOut && now() - t0 > timeMs) timedOut = true;
    return timedOut;
  };
  /** 이 단계에서 쓴 비교 글자 수 — 단계마다 0 에서 */
  let work = 0;
  const spend = (n: number) => {
    if (work + n > workMax) {
      workCapped = true;
      return false;
    }
    work += n;
    return true;
  };

  const hay = value.length > scanChars ? safeSlice(value, 0, scanChars) : value;
  const old = oldText;
  const L = old.length;
  const out: NearMissCandidate[] = [];
  const spans: [number, number][] = [];
  const overlaps = (start: number, end: number) => spans.some(([a, b]) => start < b && a < end);

  /** 값 start 부터 old_text 앞에서부터 몇 자가 같은가 — 본 부분(hay) 안에서 끝까지 센다(한 번 ≤ 본 길이) · 센 만큼 단계 비용에 더한다 */
  const sameFrom = (start: number): number => {
    const lim = Math.min(L, hay.length - start);
    let d = 0;
    while (d < lim && hay.charCodeAt(start + d) === old.charCodeAt(d)) d++;
    work += d;
    return d;
  };

  /** 한 자리를 싣는다 — start..end 는 값 쪽 원본 구간 · d = 앞에서부터 같은 글자 수(없으면 센다) */
  const push = (diff: NearMissDiff, hint: string | ((d: number) => string), start: number, end: number, same?: number) => {
    if (out.length >= max || overlaps(start, end)) return;
    const d = charStart(old, same ?? sameFrom(start));
    spans.push([start, end]);
    out.push({
      offset: start,
      length: end - start,
      diff,
      hint: typeof hint === 'string' ? hint : hint(d),
      old_text_diff_at: d,
      value_near: safeSlice(value, start + d - NEAR, start + d + NEAR),
      old_text_near: safeSlice(old, d - NEAR, d + NEAR),
    });
  };

  /**
   * text 에서 needle 이 나오는 자리(겹치지 않게 · 앞에서부터 · 최대 want 곳).
   * 바늘이 NEAR_MISS_NEEDLE_MAX 보다 길면 앞 조각으로 찾고 맞은 자리마다 전체를 확인한다 — 확인은 바늘 길이만큼(비관적으로)
   * 단계 비용에서 깎고, 모자라면 멈춘다(work_capped). 시간 안전망은 고리 안에서도 본다.
   */
  const findAll = (text: string, needle: string, want: number): number[] => {
    const hits: number[] = [];
    if (needle.length === 0 || needle.length > text.length) return hits;
    const piece = needle.length > NEAR_MISS_NEEDLE_MAX ? needle.slice(0, NEAR_MISS_NEEDLE_MAX) : needle;
    let from = 0;
    for (let turn = 0; hits.length < want; turn++) {
      if ((turn & 63) === 0 && over()) break;
      const p = text.indexOf(piece, from);
      if (p < 0) break;
      if (piece === needle) {
        hits.push(p);
        from = p + needle.length;
        continue;
      }
      if (!spend(needle.length)) break;
      if (text.startsWith(needle, p)) {
        hits.push(p);
        from = p + needle.length;
      } else from = p + 1;
    }
    return hits;
  };

  /** 정규화한 값(view)에서 정규화한 old_text(needle)를 찾아 원본 위치로 되돌린다 */
  // (공백뿐인 old_text 는 공백 단계에서 빈 바늘이 되고 findAll 이 빈 바늘을 받지 않는다 — 다른 단계의 바꾸기는 공백을 만들지 않는다)
  const scan = (view: View, needle: string, diff: NearMissDiff, hint: string) => {
    for (const p of findAll(view.text, needle, max)) {
      const start = view.map ? view.map[p] : p;
      const end = view.map ? view.map[p + needle.length - 1] + 1 : p + needle.length;
      push(diff, hint, start, end);
    }
  };

  /** 0..hi 에서 fits 가 참인 가장 큰 k — 바늘이 hi(≤ NEAR_MISS_NEEDLE_MAX) 자를 넘지 않는다 · 시간 안전망에 걸리면 거기까지 맞은 값 */
  const longest = (hi: number, fits: (k: number) => boolean): number => {
    let lo = 0;
    while (lo < hi) {
      if (over()) break;
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  /** 뒤 일부 — 꼬리 조각이 맞은 자리 p(조각 길이 k)에서 같은 꼬리를 뒤에서부터 다시 센다(조각보다 길 수 있다) */
  const tailFrom = (p: number, k: number): number => {
    let e = k;
    while (e < L && p + k - 1 - e >= 0 && value.charCodeAt(p + k - 1 - e) === old.charCodeAt(L - 1 - e)) e++;
    work += e - k;
    // 꼬리 시작이 쌍의 뒤쪽(낮은 서로게이트)에 떨어지면 그 반쪽은 같은 글자가 아니다 — 한 칸 줄인다
    if (e > 0 && isLowSurrogate(value.charCodeAt(p + k - e))) e--;
    return e;
  };
  const pushTail = (p: number, k: number, e: number) => {
    if (out.length >= max) return;
    const start = p + k - e;
    const end = p + k;
    if (overlaps(start, end)) return;
    const d = charStart(old, Math.max(0, L - 1 - e)); // old_text 에서 같은 꼬리 바로 앞 글자
    spans.push([start, end]);
    out.push({
      offset: start,
      length: e,
      diff: 'suffix',
      hint: tr`뒤 ${e}자가 같고 그 앞이 다르다`,
      old_text_diff_at: d,
      value_near: safeSlice(value, start - 1 - NEAR, start - 1 + NEAR),
      old_text_near: safeSlice(old, d - NEAR, d + NEAR),
    });
  };

  const identity = (text: string): View => ({ text, map: null });
  let lowered: string | null | undefined;
  const lowerHay = () => (lowered === undefined ? (lowered = lowerSameLength(hay)) : lowered);

  const steps: (() => void)[] = [
    () => {
      // 값엔 이스케이프 꼴(\n · \" · \r\n)로 · 또는 이스케이프가 풀린 꼴로
      const escaped = new Set([jsonEscape(old), jsonEscape(old.replace(/\r?\n/g, '\n')), jsonEscape(old.replace(/\r?\n/g, '\r\n'))]);
      escaped.delete(old);
      for (const e of escaped) scan(identity(hay), e, 'escape', escapedInValue());
      const unescaped = unescapeJsonish(old);
      if (unescaped !== old) scan(identity(hay), unescaped, 'escape', unescapedInValue());
    },
    () => scan(identity(unifyQuotes(hay)), unifyQuotes(old), 'quotes', HINTS.quotes),
    () => {
      const lh = lowerHay();
      const lo = lowerSameLength(old);
      if (lh !== null && lo !== null) scan(identity(lh), lo, 'case', HINTS.case);
    },
    () => scan(dropWhitespace(hay), dropWhitespace(old).text, 'whitespace', HINTS.whitespace),
    () => {
      // 대소문자는 양쪽 다 길이가 그대로일 때만 함께 뺀다(한쪽만 낮추면 오히려 어긋난다)
      const unescaped = unescapeJsonish(old);
      const lower = lowerHay() !== null && lowerSameLength(old) !== null && lowerSameLength(unescaped) !== null;
      const norm = (s: string) => unifyQuotes(lower ? s.toLowerCase() : s);
      const view = dropWhitespace(unifyQuotes(lower ? (lowerHay() as string) : hay));
      scan(view, dropWhitespace(norm(old)).text, 'mixed', HINTS.mixed);
      if (unescaped !== old) scan(view, dropWhitespace(norm(unescaped)).text, 'mixed', HINTS.mixed);
    },
    () => {
      // 앞 일부 — 앞 k 자(k ≤ 조각 길이)가 값에 있는 가장 큰 k 를 이분 탐색(바늘 ≤ 조각 · 찾기 log 번) → 그 조각이 맞은
      // 자리마다 실제로 몇 자까지 같은지 세어 긴 것부터(조각보다 길게 같은 자리가 더 그럴듯하다)
      let k = longest(Math.min(L - 1, NEAR_MISS_NEEDLE_MAX), (k) => hay.includes(old.slice(0, k)));
      if (k > 0 && isHighSurrogate(old.charCodeAt(k - 1))) k--; // 쌍을 가르지 않게
      if (k < NEAR_MISS_PARTIAL_MIN) return;
      const ranked: { p: number; d: number }[] = [];
      for (const p of findAll(hay, old.slice(0, k), PARTIAL_HITS)) {
        if (over() || work >= workMax) {
          workCapped ||= work >= workMax;
          break;
        }
        ranked.push({ p, d: Math.max(k, sameFrom(p)) });
      }
      ranked.sort((a, b) => b.d - a.d || a.p - b.p);
      for (const { p, d } of ranked) push('prefix', (dd) => tr`앞 ${dd}자까지 같고 그 뒤가 다르다`, p, p + d, d);
    },
    () => {
      let k = longest(Math.min(L - 1, NEAR_MISS_NEEDLE_MAX), (k) => hay.includes(old.slice(L - k)));
      if (k > 0 && isLowSurrogate(old.charCodeAt(L - k))) k--;
      if (k < NEAR_MISS_PARTIAL_MIN) return;
      const ranked: { p: number; e: number }[] = [];
      for (const p of findAll(hay, old.slice(L - k), PARTIAL_HITS)) {
        if (over() || work >= workMax) {
          workCapped ||= work >= workMax;
          break;
        }
        ranked.push({ p, e: tailFrom(p, k) });
      }
      ranked.sort((a, b) => b.e - a.e || a.p - b.p);
      for (const { p, e } of ranked) pushTail(p, k, e);
    },
  ];

  for (const step of steps) {
    if (out.length >= max || over()) break;
    work = 0;
    step();
  }

  // 경로 — JSON 값이면 자리마다(값을 다 본 때만 — 그때 값은 NEAR_MISS_SCAN_CHARS 자 안이라 한 번 훑기로 묶인다)
  if (out.length > 0 && hay === value && parseValue(value).isJson) {
    const paths = pathsAt(value, out.map((c) => c.offset));
    out.forEach((c, i) => {
      const p = paths[i];
      if (!p) return;
      if (p.length > PATH_MAX) {
        c.path = safeSlice(p, 0, PATH_MAX);
        c.path_truncated = true;
      } else c.path = p;
    });
  }

  // 객체 칸 순서를 고정한다(path 를 나중에 넣어 순서가 뒤로 밀린 것을 앞으로)
  const candidates = out.map((c) => ({
    offset: c.offset,
    length: c.length,
    ...(c.path !== undefined ? { path: c.path } : {}),
    ...(c.path_truncated ? { path_truncated: true as const } : {}),
    diff: c.diff,
    hint: c.hint,
    old_text_diff_at: c.old_text_diff_at,
    value_near: c.value_near,
    old_text_near: c.old_text_near,
  }));
  const partial = hay.length < value.length || timedOut || workCapped;
  return {
    candidates,
    ...(partial
      ? { scope: { value_chars: value.length, scanned_chars: hay.length, timed_out: timedOut, work_capped: workCapped } }
      : {}),
  };
}

/**
 * 유효한 JSON 글에서 각 위치가 든 값의 경로("a.b" · "items.0.title" — get_context paths 와 같은 꼴).
 * 원본 바이트 위에서 센다(old_text 는 원본에 맞춰지므로 다시 직렬화한 글로 세면 위치가 어긋난다). 한 번 훑는다.
 */
export function pathsAt(json: string, offsets: number[]): (string | null)[] {
  type Frame = { arr: boolean; key: string | null; idx: number; expectKey: boolean };
  const stack: Frame[] = [];
  const order = offsets.map((o, i) => [o, i] as const).sort((a, b) => a[0] - b[0]);
  const out: (string | null)[] = offsets.map(() => null);
  const cur = () => {
    const segs: string[] = [];
    for (const f of stack) {
      if (f.arr) segs.push(String(f.idx));
      else if (f.key !== null) segs.push(f.key);
      else break;
    }
    return segs.length ? segs.join('.') : null;
  };
  let oi = 0;
  const mark = (upTo: number) => {
    while (oi < order.length && order[oi][0] <= upTo) out[order[oi++][1]] = cur();
  };
  const n = json.length;
  for (let i = 0; i < n && oi < order.length; i++) {
    const c = json.charCodeAt(i);
    if (c === 34) {
      let j = i + 1;
      while (j < n) {
        const d = json.charCodeAt(j);
        if (d === 92) j += 2;
        else if (d === 34) break;
        else j++;
      }
      const top = stack[stack.length - 1];
      if (top && !top.arr && top.expectKey) {
        try {
          top.key = JSON.parse(json.slice(i, j + 1));
        } catch {
          top.key = json.slice(i + 1, j);
        }
      }
      mark(j);
      i = j;
      continue;
    }
    mark(i);
    const top = stack[stack.length - 1];
    if (c === 123) stack.push({ arr: false, key: null, idx: 0, expectKey: true });
    else if (c === 91) stack.push({ arr: true, key: null, idx: 0, expectKey: false });
    else if (c === 125 || c === 93) stack.pop();
    else if (c === 44 && top) {
      if (top.arr) top.idx++;
      else {
        top.expectKey = true;
        top.key = null;
      }
    } else if (c === 58 && top && !top.arr) top.expectKey = false;
  }
  mark(Infinity);
  return out;
}

const noteFound = (): string =>
  tr`비슷한 자리입니다 — 허브는 이 후보로 바꾸지 않았습니다(아무것도 쓰지 않음). ` +
  tr`get_context 의 offset(또는 paths=[path])으로 그 자리를 읽고 old_text 를 값과 똑같이 맞춰 다시 부르세요 — expected_count 도 다시 세세요.`;
const noteNone = (): string =>
  tr`비슷한 자리도 찾지 못했습니다(이스케이프 · 따옴표 · 대소문자 · 공백 차이와 앞뒤 일부 일치까지 봤습니다). ` +
  tr`키 · 워크스페이스가 맞는지, 값이 바뀌었는지 get_context 로 확인하세요.`;

/**
 * patch_text_not_found 오류에 붙일 칸 — candidates(빈 배열이라도 늘) · candidates_note · 다 못 봤으면 candidates_scope.
 * base(오류 봉투의 나머지)와 합친 응답이 한도를 넘으면 뒤 후보부터 뺀다(뺀 수 = candidates_dropped) — 창 · 경로 길이가 정해져
 * 있어 실제로는 안 넘는다.
 */
export function nearMissFields(
  value: string,
  oldText: string,
  base: Record<string, unknown>,
  opts: NearMissOptions & { limit?: number } = {},
): Record<string, unknown> {
  const limit = opts.limit ?? RESPONSE_SAFE_CHARS;
  const r = findNearMisses(value, oldText, opts);
  const fields = (cands: NearMissCandidate[]) => ({
    candidates: cands,
    candidates_note: cands.length ? noteFound() : noteNone(),
    ...(r.scope ? { candidates_scope: r.scope } : {}),
    ...(cands.length < r.candidates.length ? { candidates_dropped: r.candidates.length - cands.length } : {}),
  });
  let cands = r.candidates;
  while (cands.length > 0 && renderedSize({ error: 'x', message: '', ...base, ...fields(cands) }) > limit) cands = cands.slice(0, -1);
  return fields(cands);
}
