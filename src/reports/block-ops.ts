// 리포트 블록 단위 새 판 — 연산 적용(순수 · DB 를 모른다). 설계 docs/DESIGN-report-block-update.md 1~2 절.
// update_report_blocks 툴(src/tools/report-update.ts)이 바탕 판의 blocks · meta 를 읽어 이 함수에 넣고, 결과를
// register_report 와 같은 검증(reportDataSchema)과 같은 넣기(insertReportVersion)로 보낸다.
//   · 맨 위 블록 단위(replace · insert · remove) + 블록 안 칸 고치기(③-2 · docs/DESIGN-anchor-requests-1019.md ③):
//     edit_text = 글 칸의 [offset, offset + expect 길이) 를 insert 로 · replace_rows = 배열 칸의 [from, to) 를 rows 로.
//     칸 경로는 get_report 창 읽기와 같은 해석기(block-path.ts) · 글 위치도 창 읽기와 같은 단위(JS 글자 위치 — 창의 offset 그대로).
//   · 번호 · 위치는 모두 **바탕 판** 기준 — 연산을 적용하는 동안 밀리지 않는다(에이전트는 get_report 의 i · offset 을 그대로 쓴다)
//   · 안 바꾼 블록은 바탕 판의 것을 그대로 옮긴다(같은 참조 → 같은 바이트 · 다시 타이핑하지 않는다) · 고친 블록은 그 칸만 바뀐 사본
//   · 거절하면 아무것도 만들지 않는다 — 첫 거절 하나를 연산 번호(op_index)와 함께 준다
import { formatPath, parsePath, resolvePath, withPath, type PathSeg } from './block-path';
import { splitsPair } from '../util/surrogate';
import { tr } from '../i18n';

export const MAX_OPS = 200;

export type BlockOp =
  | { op: 'replace'; i: number; block: unknown; expect_type?: string }
  | { op: 'insert'; before: number; block: unknown }
  | { op: 'remove'; i: number; expect_type?: string }
  | { op: 'edit_text'; i: number; field: string; offset: number; expect: string; insert: string }
  | { op: 'replace_rows'; i: number; field: string; from: number; to: number; rows: unknown[] };

type EditOp = Extract<BlockOp, { op: 'edit_text' | 'replace_rows' }>;
const isEdit = (op: BlockOp): op is EditOp => op.op === 'edit_text' || op.op === 'replace_rows';

export interface Applied {
  replaced: number;
  inserted: number;
  removed: number;
  /** 있을 때만 — 글 칸 고치기 수 */
  text_edits?: number;
  /** 있을 때만 — 배열 칸 범위 바꾸기 수 */
  row_edits?: number;
}

export type BlockOpsResult =
  | {
      ok: true;
      blocks: unknown[];
      applied: Applied;
      /** 결과 블록마다 그것을 넣은(고친) 연산 번호 · 바탕 판에서 옮긴 것은 null — 검증 실패를 연산으로 되짚는 데 쓴다 */
      origin: (number | null)[];
      /** 결과 블록마다 "바탕 블록의 칸만 고친 것"인가 — 툴은 이것을 검증 결과로 다듬지 않고 그대로 저장한다 */
      edited: boolean[];
      /** 결과 blocks 가 바탕 판과 JSON 까지 같다(제목 · meta 비교는 툴 몫) */
      unchanged: boolean;
    }
  | { ok: false; code: string; message: string; op_index: number; [k: string]: unknown };

/** 연산마다 받는 칸 — 툴 인자는 한 꼴의 느슨한 객체로 받고 여기서 연산별로 가린다 */
const OP_FIELDS: Record<BlockOp['op'], { need: string[]; allow: string[] }> = {
  replace: { need: ['i', 'block'], allow: ['op', 'i', 'block', 'expect_type'] },
  insert: { need: ['before', 'block'], allow: ['op', 'before', 'block'] },
  remove: { need: ['i'], allow: ['op', 'i', 'expect_type'] },
  edit_text: { need: ['i', 'field', 'offset', 'expect', 'insert'], allow: ['op', 'i', 'field', 'offset', 'expect', 'insert'] },
  replace_rows: { need: ['i', 'field', 'from', 'to', 'rows'], allow: ['op', 'i', 'field', 'from', 'to', 'rows'] },
};
const OP_NAMES = Object.keys(OP_FIELDS).join(' · ');

/**
 * 툴 인자 → 연산. 받지 않는 칸은 조용히 버리지 않고 거절한다(remove 에 block 을 주면 무엇을 바라는지 모른다) —
 * 툴 인자 스키마는 한 꼴의 느슨한 객체라(클라이언트마다 anyOf 를 다르게 다룬다) 연산별 필수 칸은 여기서 본다.
 */
export function toBlockOps(raw: readonly Record<string, unknown>[]): { ok: true; ops: BlockOp[] } | Extract<BlockOpsResult, { ok: false }> {
  const ops: BlockOp[] = [];
  for (let k = 0; k < raw.length; k++) {
    const r = raw[k];
    const spec = typeof r.op === 'string' && Object.prototype.hasOwnProperty.call(OP_FIELDS, r.op) ? OP_FIELDS[r.op as BlockOp['op']] : null;
    if (!spec) return { ok: false, code: 'op_invalid', message: tr`연산 ${k}: op 는 ${OP_NAMES} 중 하나입니다(받은 값: ${String(r.op)})`, op_index: k };
    const given = Object.keys(r).filter((f) => r[f] !== undefined);
    const extra = given.filter((f) => !spec.allow.includes(f));
    if (extra.length) {
      return { ok: false, code: 'op_invalid', message: tr`연산 ${k}(${r.op}): 받지 않는 칸 ${extra.join(' · ')} — 받는 칸: ${spec.allow.join(' · ')}`, op_index: k, fields: extra };
    }
    const missing = spec.need.filter((f) => !given.includes(f));
    if (missing.length) {
      return { ok: false, code: 'op_invalid', message: tr`연산 ${k}(${r.op}): 반드시 줄 칸 ${missing.join(' · ')}`, op_index: k, fields: missing };
    }
    ops.push(r as unknown as BlockOp);
  }
  return { ok: true, ops };
}

/** get_report 부분 응답의 `{i, block}` 꼴 — 풀지 않고 넣으면 블록 자리에 감싼 것이 들어간다 */
export function isWrappedBlock(x: unknown): boolean {
  return !!x && typeof x === 'object' && !Array.isArray(x) && !('type' in x) && 'i' in x && 'block' in x;
}

const typeOf = (x: unknown): string | null =>
  x && typeof x === 'object' && typeof (x as { type?: unknown }).type === 'string' ? (x as { type: string }).type : null;

const head = (s: string, n = 200) => (s.length > n ? s.slice(0, splitsPair(s, n) ? n - 1 : n) + '…' : s);

/** 같은 칸 안 두 범위 [a1, b1) · [a2, b2) 가 겹치나 — 같은 점에서 시작하고 하나가 빈 범위(넣기)면 순서가 모호해 겹침으로 본다 */
const overlaps = (a1: number, b1: number, a2: number, b2: number) => (a1 < b2 && a2 < b1) || (a1 === a2 && (a1 === b1 || a2 === b2));
/** 한 경로가 다른 경로를 품나(같은 경로 포함) */
const nests = (p: readonly PathSeg[], q: readonly PathSeg[]) => {
  const n = Math.min(p.length, q.length);
  for (let k = 0; k < n; k++) if (p[k] !== q[k]) return false;
  return true;
};

interface PlannedEdit {
  k: number;
  path: PathSeg[];
  /** 바탕 칸에서 바꿀 범위 */
  from: number;
  to: number;
  /** 그 자리에 넣을 것 */
  put: string | unknown[];
}

export function applyBlockOps(base: readonly unknown[], ops: readonly BlockOp[]): BlockOpsResult {
  const n = base.length;
  const fail = (op_index: number, code: string, message: string, extra: Record<string, unknown> = {}): BlockOpsResult => ({
    ok: false, code, message, op_index, ...extra,
  });
  /** 바탕 판 번호 → 그 자리를 바꾸거나 빼는 연산 번호(한 자리에 하나만) */
  const target = new Map<number, number>();
  /** 바탕 판 번호 → 그 블록 안 칸 고치기들 */
  const edits = new Map<number, PlannedEdit[]>();
  /** 바탕 판 번호 p 앞에 넣을 연산 번호들(준 순서) · p = n 은 맨 끝 */
  const inserts: number[][] = Array.from({ length: n + 1 }, () => []);

  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op.op === 'insert') {
      if (!Number.isInteger(op.before) || op.before < 0 || op.before > n) {
        return fail(k, 'op_index_out_of_range', tr`연산 ${k}: before=${op.before} 는 0~${n} 이어야 합니다(바탕 판 블록 ${n} 개 · ${n} = 맨 끝)`, { index: op.before, blocks: n });
      }
      if (isWrappedBlock(op.block)) return wrapped(k);
      inserts[op.before].push(k);
      continue;
    }
    if (!Number.isInteger(op.i) || op.i < 0 || op.i >= n) {
      return fail(k, 'op_index_out_of_range', tr`연산 ${k}: i=${op.i} 는 0~${n - 1} 이어야 합니다(바탕 판 블록 ${n} 개)`, { index: op.i, blocks: n });
    }
    if (isEdit(op)) {
      const other = target.get(op.i);
      if (other !== undefined) return mixed(k, op.i, other);
      const planned = planEdit(k, op);
      if ('ok' in planned) return planned;
      const list = edits.get(op.i) ?? [];
      for (const e of list) {
        if (!nests(e.path, planned.path)) continue;
        const same = e.path.length === planned.path.length;
        if (!same || overlaps(e.from, e.to, planned.from, planned.to)) {
          return fail(k, 'op_conflict', tr`연산 ${k}: ${op.i} 번 블록의 ${formatPath(planned.path)} [${planned.from}, ${planned.to}) 이 연산 ${e.k} 의 ${formatPath(e.path)} [${e.from}, ${e.to}) 와 겹칩니다 — 위치는 모두 바탕 판 기준이니 겹치지 않게 나누거나 하나로 합치세요`, {
            index: op.i, other_op_index: e.k,
          });
        }
      }
      list.push(planned);
      edits.set(op.i, list);
      continue;
    }
    if (op.expect_type !== undefined && typeOf(base[op.i]) !== op.expect_type) {
      return fail(k, 'op_target_mismatch', tr`연산 ${k}: ${op.i} 번 블록은 ${typeOf(base[op.i])} 입니다(expect_type=${op.expect_type}) — 번호를 다시 세어 보세요`, {
        index: op.i, expected: op.expect_type, actual: typeOf(base[op.i]),
      });
    }
    const other = target.get(op.i);
    if (other !== undefined) {
      return fail(k, 'op_conflict', tr`연산 ${k}: ${op.i} 번 블록을 연산 ${other} 가 이미 ${ops[other].op} 합니다 — 한 자리에 replace · remove 는 하나만`, {
        index: op.i, other_op_index: other,
      });
    }
    const editing = edits.get(op.i);
    if (editing) return mixed(k, op.i, editing[0].k);
    if (op.op === 'replace' && isWrappedBlock(op.block)) return wrapped(k);
    target.set(op.i, k);
  }

  const blocks: unknown[] = [];
  const origin: (number | null)[] = [];
  const edited: boolean[] = [];
  const applied: Applied = { replaced: 0, inserted: 0, removed: 0 };
  let textEdits = 0;
  let rowEdits = 0;
  for (let p = 0; p <= n; p++) {
    for (const k of inserts[p]) {
      blocks.push((ops[k] as { block: unknown }).block);
      origin.push(k);
      edited.push(false);
      applied.inserted++;
    }
    if (p === n) break;
    const t = target.get(p);
    const es = edits.get(p);
    if (es) {
      blocks.push(applyEdits(base[p], es));
      origin.push(Math.min(...es.map((e) => e.k)));
      edited.push(true);
      for (const e of es) if (typeof e.put === 'string') textEdits++; else rowEdits++;
    } else if (t === undefined) {
      blocks.push(base[p]);
      origin.push(null);
      edited.push(false);
    } else if (ops[t].op === 'replace') {
      blocks.push((ops[t] as { block: unknown }).block);
      origin.push(t);
      edited.push(false);
      applied.replaced++;
    } else {
      applied.removed++;
    }
  }
  if (textEdits) applied.text_edits = textEdits;
  if (rowEdits) applied.row_edits = rowEdits;
  return { ok: true, blocks, applied, origin, edited, unchanged: JSON.stringify(blocks) === JSON.stringify(base) };

  function wrapped(k: number): BlockOpsResult {
    return fail(k, 'wrapped_block', tr`연산 ${k}: block 이 {i, block} 꼴입니다 — get_report 부분 응답의 감싼 것을 풀어 안쪽 block 만 넣으세요`);
  }

  function mixed(k: number, i: number, other: number): BlockOpsResult {
    return fail(k, 'op_conflict', tr`연산 ${k}: ${i} 번 블록을 연산 ${other} 가 이미 ${ops[other].op} 합니다 — 한 블록에 replace · remove 와 칸 고치기(edit_text · replace_rows)는 섞지 못합니다`, {
      index: i, other_op_index: other,
    });
  }

  /** 칸 고치기 하나를 바탕 블록에 대어 본다 — 경로 · 형 · 범위 · expect */
  function planEdit(k: number, op: EditOp): PlannedEdit | BlockOpsResult {
    const where = tr`연산 ${k}(${op.op}): ${op.i} 번 블록의 `;
    const path = typeof op.field === 'string' ? parsePath(op.field) : null;
    if (!path) return fail(k, 'field_invalid', tr`${where}field="${String(op.field)}" 는 경로가 아닙니다 — 칸 이름과 [번호]를 . 로 잇습니다(body[2] · items[3].detail · blocks[1].content)`, { index: op.i });
    const got = resolvePath(base[op.i], path);
    if (!got.ok) return fail(k, 'field_not_found', tr`${where}${op.field} 가 없습니다(${got.at} 에서 막힘) — get_report 색인의 fields 나 그 블록을 읽어 경로를 확인하세요`, { index: op.i, field: op.field, at: got.at });
    if (op.op === 'edit_text') {
      const s = got.value;
      if (typeof s !== 'string') return fail(k, 'field_not_text', tr`${where}${op.field} 는 글이 아닙니다(${Array.isArray(s) ? tr`배열 — replace_rows 로` : typeof s})`, { index: op.i, field: op.field });
      if (typeof op.expect !== 'string' || typeof op.insert !== 'string') return fail(k, 'op_invalid', tr`${where}expect · insert 는 글이어야 합니다`, { index: op.i });
      if (!Number.isInteger(op.offset) || op.offset < 0 || op.offset > s.length) {
        return fail(k, 'text_range_invalid', tr`${where}offset=${op.offset} 는 0~${s.length} 이어야 합니다(${op.field} 는 ${s.length}자 · 단위 = get_report 창 읽기의 offset)`, { index: op.i, field: op.field, size: s.length });
      }
      if (op.expect === '' && s !== '') {
        return fail(k, 'expect_required', tr`${where}expect 가 비었습니다 — 바꿀 자리의 지금 글을 expect 로 주세요(넣기만 할 때도 앞이나 뒤 글 몇 자를 expect 로 잡고 insert 에 그 글을 다시 넣습니다 · 위치 실수를 잡는 장치)`, { index: op.i, field: op.field });
      }
      const end = op.offset + op.expect.length;
      const actual = s.slice(op.offset, end);
      if (actual !== op.expect) {
        return fail(k, 'op_target_mismatch', tr`${where}${op.field} 의 offset ${op.offset} 자리 글이 expect 와 다릅니다 — 그 칸을 다시 읽고(get_report block · field 창) 위치를 맞추세요`, {
          index: op.i, field: op.field, offset: op.offset, size: s.length, actual: head(actual),
        });
      }
      if (splitsPair(s, op.offset) || splitsPair(s, end)) {
        return fail(k, 'text_range_invalid', tr`${where}[${op.offset}, ${end}) 가 서로게이트 쌍(이모지 등 한 글자)을 반으로 자릅니다 — 한 글자 앞이나 뒤로 옮기세요`, { index: op.i, field: op.field });
      }
      return { k, path, from: op.offset, to: end, put: op.insert };
    }
    const a = got.value;
    if (!Array.isArray(a)) return fail(k, 'field_not_array', tr`${where}${op.field} 는 배열이 아닙니다(${typeof a === 'string' ? tr`글 — edit_text 로` : typeof a})`, { index: op.i, field: op.field });
    if (!Array.isArray(op.rows)) return fail(k, 'op_invalid', tr`${where}rows 는 배열이어야 합니다(빈 배열 = 그 범위를 뺌)`, { index: op.i });
    if (!Number.isInteger(op.from) || !Number.isInteger(op.to) || op.from < 0 || op.from > op.to || op.to > a.length) {
      return fail(k, 'op_index_out_of_range', tr`${where}[from, to) = [${op.from}, ${op.to}) 는 0 ≤ from ≤ to ≤ ${a.length} 이어야 합니다(${op.field} 는 ${a.length} 개 · from = to 면 그 자리에 넣기)`, {
        index: op.i, field: op.field, size: a.length,
      });
    }
    return { k, path, from: op.from, to: op.to, put: op.rows };
  }
}

/** 한 블록에 칸 고치기들을 적용한 사본 — 같은 칸 안은 뒤쪽 범위부터(바탕 위치가 밀리지 않게) */
function applyEdits(block: unknown, es: readonly PlannedEdit[]): unknown {
  const byPath = new Map<string, PlannedEdit[]>();
  for (const e of es) {
    const key = formatPath(e.path);
    byPath.set(key, [...(byPath.get(key) ?? []), e]);
  }
  let out = block;
  for (const list of byPath.values()) {
    const path = list[0].path;
    const got = resolvePath(out, path);
    if (!got.ok) throw new Error(`applyEdits: 확인한 경로가 사라졌다 ${formatPath(path)}`);
    let v = got.value as string | unknown[];
    for (const e of [...list].sort((x, y) => y.from - x.from || y.to - x.to)) {
      v = typeof v === 'string' ? v.slice(0, e.from) + (e.put as string) + v.slice(e.to) : [...v.slice(0, e.from), ...(e.put as unknown[]), ...v.slice(e.to)];
    }
    out = withPath(out, path, v);
  }
  return out;
}

export type Meta = Record<string, unknown> | null;

/**
 * meta 얕은 합치기(결정 ⓑ) — 준 키만 바꾸고 값이 null 이면 그 키를 지운다 · 안 준 키는 바탕 판 그대로(자리도 그대로).
 * 실제로 바뀐 것이 없으면 바탕 판 meta 를 그대로 돌려준다(no_change 판정이 {} 와 null 의 차이로 흔들리지 않게) ·
 * 바뀌어서 키가 하나도 안 남으면 null(저장 꼴 = register_report 의 `meta ?? null`).
 */
export function mergeMeta(base: Meta | undefined, patch: Record<string, unknown> | undefined): Meta {
  const from = base ?? null;
  if (!patch) return from;
  const out: Record<string, unknown> = { ...(from ?? {}) };
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) {
      if (Object.prototype.hasOwnProperty.call(out, k)) {
        delete out[k];
        changed = true;
      }
    } else if (!Object.prototype.hasOwnProperty.call(out, k) || JSON.stringify(out[k]) !== JSON.stringify(v)) {
      // 대입이 아니라 정의 — 키 이름이 "__proto__" 여도 프로토타입을 바꾸지 않고 칸이 된다
      Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
      changed = true;
    }
  }
  if (!changed) return from;
  return Object.keys(out).length ? out : null;
}
