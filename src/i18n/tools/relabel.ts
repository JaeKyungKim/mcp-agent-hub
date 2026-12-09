// zod 스키마의 설명만 바꾼 새 스키마 — 툴 인자 설명을 영어로(다국어 2단계 · ./index.ts).
//
// 경로 = tools/list 의 JSON Schema 경로(test/i18n-exp/schema-walk.mjs · test/_i18n-tools.ts 와 같은 규칙): 칸 `a` · 안쪽 `a.b` · 배열 항목 `a[]`.
// 설명은 **그 경로의 설명을 실제로 쥔 마디**(감싼 겹 optional · default … 를 벗기며 바깥부터 처음 설명이 있는 마디)에서 바꾼다 —
// 그래야 JSON 칸 순서까지 한국어 판과 같고 설명 글만 다르다(시험 i18n-tools ③ 이 바이트로 본다).
// ⛔ 받은 스키마를 고치지 않는다 — 바뀐 마디만 새로 만들고(clone) 나머지는 같은 객체를 나눠 쓴다(툴 파일의 스키마 상수는 다른 데서도 쓴다).
//    새 마디는 원래 def 를 그대로 옮긴다(검사 checks · 기본값 getter 포함) — 파싱은 한국어 판과 같다.
// ⛔ 못 찾은 경로(그 자리에 설명이 없다 · 모르는 꼴) · 안 쓴 영어 칸은 던진다 — 기동 때 한 번 만드는 툴 정의라 시험이 먼저 잡는다.
import { z } from 'zod';

type Schema = z.ZodType;

/** 설명을 지나 안쪽으로 가는 감싼 겹(def.innerType) */
const WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'catch', 'nonoptional']);

const defOf = (s: Schema) => (s as unknown as { _zod: { def: Record<string, unknown> } })._zod.def;
const typeOf = (s: Schema) => String(defOf(s).type);

/** 이 마디가 설명을 쥐었나(제 것 · clone 의 부모에게 물려받은 것 모두 — tools/list 에 실리는 그 설명) */
function hasDescription(s: Schema): boolean {
  return typeof z.globalRegistry.get(s)?.description === 'string';
}

/** def 를 그대로 옮기고(getter 도) 몇 칸만 바꾼 새 마디 — 메타(설명 등)도 옮긴다 */
function cloneWith(s: Schema, patch: Record<string, unknown>): Schema {
  const old = defOf(s);
  const def = Object.defineProperties({}, Object.getOwnPropertyDescriptors(old)) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) Object.defineProperty(def, k, { value: v, enumerable: true, writable: true, configurable: true });
  const c = (s as unknown as { clone: (d: unknown) => Schema }).clone(def);
  const meta = z.globalRegistry.get(s);
  if (meta) {
    const { id: _id, ...rest } = meta as Record<string, unknown>;
    z.globalRegistry.add(c, rest);
  }
  return c;
}

export interface RelabelContext {
  /** 경로 → 영어 설명(없으면 그 경로는 원문 그대로) */
  text: Readonly<Record<string, string>>;
  /** 쓴 경로 — 다 돌고 안 쓴 영어 칸을 가린다 */
  used: Set<string>;
  /** 오류 글의 머리(툴 이름) */
  where: string;
}

/** 안쪽(배열 항목 · 묶음 칸)을 바꾼다 — 바뀐 것이 없으면 같은 객체 */
function relabelChildren(s: Schema, path: string, ctx: RelabelContext): Schema {
  const def = defOf(s);
  const type = typeOf(s);
  if (type === 'array') {
    const el = def.element as Schema;
    const el2 = relabelAt(el, `${path}[]`, ctx);
    return el2 === el ? s : cloneWith(s, { element: el2 });
  }
  if (type === 'object') {
    const shape = def.shape as Record<string, Schema>;
    let changed = false;
    const next: Record<string, Schema> = {};
    for (const [k, v] of Object.entries(shape)) {
      next[k] = relabelAt(v, path ? `${path}.${k}` : k, ctx);
      if (next[k] !== v) changed = true;
    }
    return changed ? cloneWith(s, { shape: next }) : s;
  }
  return s;
}

/** 경로 하나의 마디(감싼 겹 포함)를 바꾼다 — 그 경로에 영어가 있으면 설명을 쥔 마디에서 */
export function relabelAt(s: Schema, path: string, ctx: RelabelContext): Schema {
  const want = Object.prototype.hasOwnProperty.call(ctx.text, path) ? ctx.text[path] : undefined;
  return walk(s, path, want, ctx);
}

function walk(s: Schema, path: string, want: string | undefined, ctx: RelabelContext): Schema {
  if (want !== undefined && hasDescription(s)) {
    ctx.used.add(path);
    return rebuildCore(s, path, ctx).describe(want);
  }
  if (WRAPPERS.has(typeOf(s))) {
    const innerType = defOf(s).innerType as Schema;
    const inner2 = walk(innerType, path, want, ctx);
    return inner2 === innerType ? s : cloneWith(s, { innerType: inner2 });
  }
  if (want !== undefined) throw new Error(`${ctx.where}: 인자 경로 ${path} 에 설명이 없다(영어 표의 칸이 원문에 없다)`);
  return relabelChildren(s, path, ctx);
}

/** 설명을 쥔 마디 아래의 안쪽(배열 항목 · 묶음 칸)을 바꾼 같은 꼴 — 감싼 겹은 그대로 다시 감싼다 */
function rebuildCore(s: Schema, path: string, ctx: RelabelContext): Schema {
  if (WRAPPERS.has(typeOf(s))) {
    const innerType = defOf(s).innerType as Schema;
    const inner2 = rebuildCore(innerType, path, ctx);
    return inner2 === innerType ? s : cloneWith(s, { innerType: inner2 });
  }
  return relabelChildren(s, path, ctx);
}

/** 툴 인자(raw shape — 칸 이름 → 스키마)의 설명을 바꾼 새 shape · 안 쓴 영어 칸은 던진다 */
export function relabelShape(shape: Readonly<Record<string, Schema>>, text: Readonly<Record<string, string>>, where: string): Record<string, Schema> {
  const ctx: RelabelContext = { text, used: new Set(), where };
  const out: Record<string, Schema> = {};
  for (const [k, v] of Object.entries(shape)) out[k] = relabelAt(v, k, ctx);
  const unused = Object.keys(text).filter((p) => !ctx.used.has(p));
  if (unused.length) throw new Error(`${where}: 영어 표에 원문에 없는 인자 경로 ${unused.join(' · ')}`);
  return out;
}
