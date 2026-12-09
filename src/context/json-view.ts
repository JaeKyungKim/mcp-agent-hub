// 컨텍스트 값의 **구조 인식 읽기** — 통짜 문자열을 항목 단위로 들여다보게 한다.
//
// 왜 필요한가(실사용 보고): 59KB 컨텍스트를 통째로 요청하면 MCP 툴 결과 한도에 걸려 거부된다.
// 문자 창(offset/max_chars)으로 나눠 읽을 수는 있지만, **JSON 값에서는 잘린 조각이 파싱 불가**라
// 결국 전부 받아야 한다 — 비용이 그대로다. 실측상 컨텍스트의 79%가 JSON이고, 문제의 59KB는
// 최상위 키가 정확히 39개였다. 즉 "39개 항목"은 이미 구조로 존재하는데 허브가 못 보고 있었을 뿐이다.
//
//   · keys_only : 항목명 + 크기(+선택 필드)만 → 59,286자를 약 1,280자(2.2%)로 대체한다.
//                 목록에 크기가 함께 오므로 "이 4개 = 5KB만 받겠다"는 **예산 계획**이 가능해진다
//                 (지금은 조회해봐야 크다는 걸 아는 사후 통보).
//   · paths     : 고른 항목만 받는다. **못 찾은 경로는 반드시 unmatched로 돌려준다** —
//                 부재를 조용히 결과로 바꾸는 것이 이 저장소가 반복해 값을 치른 실패 형태다.

export interface ParsedValue {
  isJson: boolean;
  data: unknown;
}

export function parseValue(raw: string): ParsedValue {
  const t = raw.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) return { isJson: false, data: null };
  try {
    return { isJson: true, data: JSON.parse(t) };
  } catch {
    return { isJson: false, data: null };
  }
}

/** 색인 자체가 다시 한도를 넘지 않도록 하는 상한 — 항목 수 · 필드 발췌 길이. */
export const MAX_INDEX_ITEMS = 500;
export const MAX_FIELD_PREVIEW = 200;

export interface ItemInfo {
  name: string;
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  size: number; // 직렬화 길이 — 예산 계획의 근거
  /** fields로 요청한 필드값(있는 것만). 객체 항목이 아니면 미포함. 긴 값은 발췌 후 '…'. */
  fields?: Record<string, unknown>;
}

export interface IndexResult {
  items: ItemInfo[];
  totalItems: number;
  truncated: boolean; // 항목이 너무 많아 잘렸나(색인도 한도가 있다)
  /**
   * 색인된 어느 항목에서도 못 찾은 필드명 — **반드시 돌려준다**(pickPaths의 unmatched와 같은 원칙).
   * 없으면 출력이 fields를 안 준 호출과 바이트 단위로 같아져서, 호출자가
   * "그 필드가 아무 데도 없다"와 "필드명을 오타냈다"를 구분할 수 없다.
   */
  fieldsUnmatched: string[];
}

function typeOf(v: unknown): ItemInfo['type'] {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  const t = typeof v;
  return t === 'object' || t === 'string' || t === 'number' || t === 'boolean' ? t : 'string';
}

/**
 * 최상위 항목 색인. fields를 주면 각 객체 항목에서 그 필드만 발췌한다.
 * "첫 줄 미리보기"를 쓰지 않는 이유: JSON 키 순서는 임의라 도메인 객체의 첫 필드가 의미를 보장하지
 * 않는다. **호출자 지정**이면 작성자마다 필드명이 달라도 동작하고 허브가 축을 강제하지도 않는다.
 */
export function buildIndex(data: unknown, fields?: string[]): IndexResult {
  const names: string[] = Array.isArray(data)
    ? data.map((_, i) => String(i))
    : data && typeof data === 'object'
      ? Object.keys(data)
      : [];
  const valueAt = (name: string): unknown =>
    Array.isArray(data) ? data[Number(name)] : (data as Record<string, unknown>)[name];

  // 항목이 수천 개면 색인 자체가 다시 한도를 넘는다 — 잘라내되 totalItems로 사실을 알린다.
  const kept = names.slice(0, MAX_INDEX_ITEMS);
  const seenFields = new Set<string>();
  const items = kept.map((name) => {
    const v = valueAt(name);
    const info: ItemInfo = { name, type: typeOf(v), size: JSON.stringify(v ?? null).length };
    if (fields?.length && v && typeof v === 'object' && !Array.isArray(v)) {
      const picked: Record<string, unknown> = {};
      for (const f of fields) {
        if (!Object.prototype.hasOwnProperty.call(v, f)) continue;
        seenFields.add(f);
        const fv = (v as Record<string, unknown>)[f];
        // 발췌는 미리보기다 — 긴 필드가 색인을 부풀리지 않도록 자른다(잘림은 '…'로 표시).
        picked[f] =
          typeof fv === 'string' && fv.length > MAX_FIELD_PREVIEW ? `${fv.slice(0, MAX_FIELD_PREVIEW)}…` : fv;
      }
      if (Object.keys(picked).length) info.fields = picked;
    }
    return info;
  });

  return {
    items,
    totalItems: names.length,
    truncated: names.length > kept.length,
    fieldsUnmatched: [...new Set(fields ?? [])].filter((f) => !seenFields.has(f)),
  };
}

/** 점 경로 + 배열 인덱스: "a.b", "items.0.title", "items[0].title" 모두 허용. */
export function pathSegments(path: string): string[] {
  return String(path ?? '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const MISSING = Symbol('missing');

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 한 단계 내려가기 — 배열이면 정수 인덱스, 객체면 이름. 못 가면 MISSING. */
function stepInto(cur: unknown, seg: string): unknown | typeof MISSING {
  if (cur === null || typeof cur !== 'object') return MISSING;
  if (Array.isArray(cur)) {
    const i = Number(seg);
    if (!Number.isInteger(i) || i < 0 || i >= cur.length) return MISSING;
    return cur[i];
  }
  if (!Object.prototype.hasOwnProperty.call(cur, seg)) return MISSING;
  return (cur as Record<string, unknown>)[seg];
}

/** 기존 해석 — 세그먼트를 하나씩 그대로 내려간다. 이 경로의 동작은 **불변**이어야 한다. */
function walkStrict(data: unknown, segs: string[]): unknown | typeof MISSING {
  let cur: unknown = data;
  for (const seg of segs) {
    cur = stepInto(cur, seg);
    if (cur === MISSING) return MISSING;
  }
  return cur;
}

/**
 * 이름 하나가 삼킬 수 있는 최대 세그먼트 수 — 즉 "항목명 안의 점 개수" 상한.
 * 실사용 이름은 점이 1~2개다(`PLANNING.md`, `v6.2_25`). 상한이 없으면 아래 탐색이
 * 경로 길이의 제곱으로 커지고, 경로는 에이전트가 주는 문자열이라 길이에 사실상 제한이 없다.
 */
export const MAX_LITERAL_SEGMENTS = 16;

/**
 * 보완 해석 — 각 단계에서 **가장 긴 리터럴 이름부터** 맞춰본다. 중첩 항목의 이름에 점이 있는 경우
 * (`outer` 안의 `docs/PLANNING.md`)를 받기 위한 것.
 *
 * ⚠️ 비용을 두 겹으로 묶는다 — 값(최대 16MB)도 경로도 에이전트 입력이고, 허브는 **단일 Node
 * 프로세스라 느린 한 번의 호출이 전체 가용성**이다(backlog의 grep_context ReDoS와 같은 위험):
 *   · 되짚기(backtracking) 안 함 — 매 단계 모든 접두사가 키인 값을 만들면 되짚기는 2^n으로 터진다.
 *     각 단계가 한 번만 전진하므로 여기선 그럴 수 없다. 되짚기가 필요한 경우(`a.b`가 리터럴이면서
 *     `a`→`b` 중첩도 존재하고 리터럴 쪽이 막다른 길)는 walkStrict가 앞서 이미 시도한다.
 *   · 한 단계가 보는 후보를 MAX_LITERAL_SEGMENTS로 제한 — 없으면 점 10만 개짜리 경로 하나로
 *     O(n²)만큼의 문자열 조립이 발생한다. 상한이 있으면 전체가 경로 길이에 **선형**이다.
 */
function walkGreedy(data: unknown, segs: string[]): unknown | typeof MISSING {
  let cur: unknown = data;
  let i = 0;
  while (i < segs.length) {
    if (cur === null || typeof cur !== 'object') return MISSING;
    if (Array.isArray(cur)) {
      cur = stepInto(cur, segs[i]);
      if (cur === MISSING) return MISSING;
      i += 1;
      continue;
    }
    let taken = 0;
    for (let len = Math.min(segs.length - i, MAX_LITERAL_SEGMENTS); len >= 1; len--) {
      const name = segs.slice(i, i + len).join('.');
      if (!Object.prototype.hasOwnProperty.call(cur, name)) continue;
      cur = (cur as Record<string, unknown>)[name];
      taken = len;
      break;
    }
    if (taken === 0) return MISSING;
    i += taken;
  }
  return cur;
}

/**
 * 경로 해석 — 세 단계를 순서대로. 앞 단계가 성공하면 뒤는 보지 않는다.
 *
 *   ① 경로 전체가 그대로 최상위 항목명   → **keys_only가 보여준 이름이 이긴다**
 *   ② 기존 세그먼트 해석                → 기존 호출의 동작 불변(결과가 줄지 않는다)
 *   ③ 단계별 최장 리터럴 우선           → 중첩 항목명 안의 점을 보완
 *
 * 왜 ①이 최우선인가: 파일명·버전번호를 항목명으로 쓰는 건 흔한데(`docs/PLANNING.md`,
 * `trap_ledger_v6.2_25`) 점을 무조건 구분자로 쪼개면 keys_only가 보여준 **정확한 이름을 그대로
 * 복사해 넣어도 unmatched**가 되고, 안내문은 "keys_only로 실제 항목명을 확인하세요"라며 이미 맞는
 * 이름으로 되돌려보낸다 = 막다른 고리. 실측(라이브 hub.db): JSON 컨텍스트 118건 중 4건이 여기
 * 걸렸고, 그중 하나는 항목 10개가 전부 파일명이라 항목 단위 조회가 전면 불가능했다.
 * ①은 원문 문자열을 그대로 대조하므로 이름 안의 공백·대괄호까지 맞는다(②③의 세그먼트 분해는
 * trim을 하므로 `"a. b"` 같은 이름은 재조립으로 복원되지 않는다).
 */
function resolvePath(data: unknown, path: string): unknown | typeof MISSING {
  if (isPlainObject(data) && Object.prototype.hasOwnProperty.call(data, path)) {
    return data[path];
  }
  const segs = pathSegments(path);
  if (!segs.length) return MISSING;
  const strict = walkStrict(data, segs);
  if (strict !== MISSING) return strict;
  return walkGreedy(data, segs);
}

export interface PathPick {
  matched: Record<string, unknown>;
  /** 못 찾은 경로 — **반드시 호출자에게 돌려준다**(조용히 버리면 "다 봤다"는 오판을 만든다). */
  unmatched: string[];
  /** 예산을 넘겨 못 실은 경로 + 그 크기 — 역시 반드시 돌려준다(다시 나눠 요청할 근거). */
  tooLarge: { path: string; size: number }[];
  returnedSize: number;
}

/**
 * 고른 경로만 뽑되, 합계가 budget을 넘으면 넘는 것들을 실지 않고 tooLarge로 보고한다.
 * 통짜 조회를 피하려고 만든 기능이 다시 한도를 넘어 거부되면 의미가 없기 때문 —
 * 다만 **조용히 빠뜨리지는 않는다**(unmatched와 같은 원칙).
 */
export function pickPaths(data: unknown, paths: string[], budget = Infinity): PathPick {
  const matched: Record<string, unknown> = {};
  const unmatched: string[] = [];
  const tooLarge: { path: string; size: number }[] = [];
  let used = 0;
  for (const p of paths) {
    const v = resolvePath(data, p);
    if (v === MISSING) {
      unmatched.push(p);
      continue;
    }
    const size = JSON.stringify(v ?? null).length;
    if (used + size > budget) {
      tooLarge.push({ path: p, size });
      continue;
    }
    matched[p] = v;
    used += size;
  }
  return { matched, unmatched, tooLarge, returnedSize: used };
}
