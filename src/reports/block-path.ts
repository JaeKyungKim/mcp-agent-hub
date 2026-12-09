// 블록 안 경로(순수) — get_report 의 글 칸 창 읽기(③-1)와 update_report_blocks 의 글 칸 고치기(③-2)가 같은 해석기를 쓴다
// (docs/DESIGN-anchor-requests-1019.md ③ · anchor #7610 ③).
//   문법 = 칸 이름(영문 · 숫자 · _)과 [번호]를 . 로 잇는다 — content · body[2] · items[3].detail · rows · blocks[1].content
//   · 자기 칸만 따라간다(프로토타입 칸 — __proto__ · constructor 등 — 은 없는 칸) · 번호는 0 이상 정수
//   · 해석 실패는 어디서 막혔는지(at)를 준다 — 조용히 undefined 로 넘어가지 않는다

export type PathSeg = string | number;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SEG = /^([A-Za-z_][A-Za-z0-9_]*)((?:\[\d+\])*)$/;

export function parsePath(s: string): PathSeg[] | null {
  if (typeof s !== 'string' || !s || s.length > 200) return null;
  const out: PathSeg[] = [];
  for (const part of s.split('.')) {
    const m = SEG.exec(part);
    if (!m || !NAME.test(m[1])) return null;
    out.push(m[1]);
    for (const idx of m[2].matchAll(/\[(\d+)\]/g)) {
      const n = Number(idx[1]);
      if (!Number.isSafeInteger(n)) return null;
      out.push(n);
    }
  }
  return out;
}

export function formatPath(path: readonly PathSeg[]): string {
  let s = '';
  for (const p of path) s += typeof p === 'number' ? `[${p}]` : s ? `.${p}` : p;
  return s;
}

export type Resolved = { ok: true; value: unknown } | { ok: false; at: string };

export function resolvePath(root: unknown, path: readonly PathSeg[]): Resolved {
  let cur: unknown = root;
  for (let k = 0; k < path.length; k++) {
    const p = path[k];
    if (typeof p === 'number') {
      if (!Array.isArray(cur) || p >= cur.length) return { ok: false, at: formatPath(path.slice(0, k + 1)) };
      cur = cur[p];
    } else {
      if (!cur || typeof cur !== 'object' || Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, p)) {
        return { ok: false, at: formatPath(path.slice(0, k + 1)) };
      }
      cur = (cur as Record<string, unknown>)[p];
    }
  }
  return { ok: true, value: cur };
}

/**
 * 못 찾은 경로의 **꼴** — 로그에만 싣는다(리포트 #2211 중-9 · 11-12 · `[Reports] field_not_found 꼴` → docs/claude/commands.md).
 * 의심: 리포트 경고(lint · 비밀)의 path 는 **뿌리 기준**(`blocks[i].content`)인데 창 읽기 · 칸 고치기의 field 는 **블록 기준**이라
 * 경고 path 를 그대로 넣으면 field_not_found — 그 전 로그(툴 × 코드)로는 원인을 못 가렸다. 그래서 값 · 칸 이름은 빼고 갈래와 수만:
 *   form   = root(`blocks[N]…` — 섹션 안 경로도 이 꼴이다 · stuck 으로 가린다) · bare(칸 이름 하나) · block(그 밖의 블록 기준 경로)
 *   depth  = 마디 수(칸 이름 · [번호] 하나하나) · stuck = 몇 번째 마디에서 막혔나(`at` 의 마디 수 · 1 = 첫 칸부터 없음)
 *   asRoot = root 꼴일 때만 — 앞의 `blocks[N]` 를 떼면: hit(N = 요청한 블록 · 나머지가 그 블록에 있다 = 뿌리 경로를 그대로 넣은 꼴) ·
 *            miss(N = 요청한 블록 · 나머지가 비었거나 없다) · other(N ≠ 요청한 블록) · 아니면 null
 * 순수 — path 는 parsePath 를 지난 것 · at 은 resolvePath 가 준 것 · block 은 요청한 블록(i 번).
 */
export interface FieldShape {
  form: 'root' | 'bare' | 'block';
  depth: number;
  stuck: number;
  asRoot: 'hit' | 'miss' | 'other' | null;
}

export function fieldShape(block: unknown, i: number, path: readonly PathSeg[], at: string): FieldShape {
  const root = path.length >= 2 && path[0] === 'blocks' && typeof path[1] === 'number';
  let asRoot: FieldShape['asRoot'] = null;
  if (root) {
    const rest = path.slice(2);
    asRoot = path[1] !== i ? 'other' : rest.length > 0 && resolvePath(block, rest).ok ? 'hit' : 'miss';
  }
  return { form: root ? 'root' : path.length === 1 ? 'bare' : 'block', depth: path.length, stuck: parsePath(at)?.length ?? 0, asRoot };
}

/**
 * 경로 자리의 값을 바꾼 **새** 뿌리(③-2 고치기) — 경로를 따라 지나는 객체 · 배열만 얕게 복사하고 나머지는 같은 참조.
 * 입력은 건드리지 않는다. 경로는 resolvePath 로 이미 확인된 것이어야 한다(없는 자리면 던진다). 칸 이름은 정의로 넣는다 —
 * "__proto__" 같은 자기 칸이어도 프로토타입을 바꾸지 않고 그 칸만 바뀐다.
 */
export function withPath(root: unknown, path: readonly PathSeg[], value: unknown): unknown {
  if (!path.length) return value;
  const [p, ...rest] = path;
  if (typeof p === 'number') {
    if (!Array.isArray(root) || p >= root.length) throw new Error(`withPath: 없는 자리 [${p}]`);
    const copy = root.slice();
    copy[p] = withPath(root[p], rest, value);
    return copy;
  }
  if (!root || typeof root !== 'object' || Array.isArray(root) || !Object.prototype.hasOwnProperty.call(root, p)) throw new Error(`withPath: 없는 칸 ${p}`);
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(root)) Object.defineProperty(copy, k, { value: v, enumerable: true, writable: true, configurable: true });
  Object.defineProperty(copy, p, { value: withPath((root as Record<string, unknown>)[p], rest, value), enumerable: true, writable: true, configurable: true });
  return copy;
}

export interface FieldInfo {
  path: string;
  /** text = 글(문자열 · 글자 창) · items = 배열(항목 창) */
  kind: 'text' | 'items';
  /** text = 글자 수 · items = 항목 수 */
  size: number;
  /** 대략의 무게(JSON 글자 수) — 큰 것부터 줄 세우는 데 쓴다 */
  weight: number;
}

/** 창으로 받을 만한 칸 — 무게가 minWeight 이상인 글 · 배열을 큰 것부터 max 개. 섹션 안 블록까지 내려간다(blocks[1].content). */
export function windowableFields(block: unknown, minWeight = 1_000, max = 10): FieldInfo[] {
  const out: FieldInfo[] = [];
  const walk = (v: unknown, path: PathSeg[]) => {
    if (typeof v === 'string') {
      if (path.length && v.length >= minWeight) out.push({ path: formatPath(path), kind: 'text', size: v.length, weight: v.length });
      return;
    }
    if (Array.isArray(v)) {
      const weight = JSON.stringify(v).length;
      if (path.length && weight >= minWeight && v.length > 1) out.push({ path: formatPath(path), kind: 'items', size: v.length, weight });
      v.forEach((x, i) => walk(x, [...path, i]));
      return;
    }
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) if (NAME.test(k)) walk(x, [...path, k]);
    }
  };
  walk(block, []);
  return out.sort((a, b) => b.weight - a.weight).slice(0, max);
}
