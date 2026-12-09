// update_report_blocks 의 블록 연산(src/reports/block-ops.ts — 번호는 바탕 판 기준 · meta 합치기)
// 옮김: 세션 임시 폴더의 mutate-block-ops.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- report-block-ops
import type { MutationBundle } from './types';

export default {
  about:
    'update_report_blocks 의 블록 연산(src/reports/block-ops.ts — 번호는 바탕 판 기준 · meta 합치기)',
  tests: ['test/report-block-ops.test.ts'],
  mutations: [
    {
      id: 'M1',
      name: '번호를 적용 순서로 밀기(순차 splice)',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: /const blocks: unknown\[\] = \[\];[\s\S]*?(?= {2}return \{ ok: true)/,
          to: "const blocks: unknown[] = [...base];\n  const origin: (number | null)[] = base.map(() => null);\n  const applied: Applied = { replaced: 0, inserted: 0, removed: 0 };\n  for (let k = 0; k < ops.length; k++) {\n    const op = ops[k] as any;\n    if (op.op === 'insert') { blocks.splice(op.before, 0, op.block); origin.splice(op.before, 0, k); applied.inserted++; }\n    else if (op.op === 'replace') { blocks[op.i] = op.block; origin[op.i] = k; applied.replaced++; }\n    else { blocks.splice(op.i, 1); origin.splice(op.i, 1); applied.removed++; }\n  }\n",
        },
      ],
    },
    {
      id: 'M2',
      name: '한 자리 두 연산 검사 빼기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'if (other !== undefined) {',
          to: 'if (false) {',
        },
      ],
    },
    {
      id: 'M3',
      name: 'expect_type 검사 빼기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'if (op.expect_type !== undefined && typeOf',
          to: 'if (false && typeOf',
        },
      ],
    },
    {
      id: 'M4a',
      name: 'insert 맨 끝(before = n) 막기',
      edits: [{ file: 'src/reports/block-ops.ts', from: 'op.before > n)', to: 'op.before >= n)' }],
    },
    {
      id: 'M4b',
      name: 'insert n+1 허용',
      edits: [
        { file: 'src/reports/block-ops.ts', from: 'op.before > n)', to: 'op.before > n + 1)' },
      ],
    },
    {
      id: 'M4c',
      name: 'replace/remove i = n 허용',
      edits: [{ file: 'src/reports/block-ops.ts', from: 'op.i >= n)', to: 'op.i > n)' }],
    },
    {
      id: 'M4d',
      name: '음수 허용',
      edits: [{ file: 'src/reports/block-ops.ts', from: 'op.i < 0 ||', to: '' }],
    },
    {
      id: 'M5a',
      name: 'insert 감싼 꼴 검사 빼기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'if (isWrappedBlock(op.block)) return wrapped(k);',
          to: '',
        },
      ],
    },
    {
      id: 'M5b',
      name: 'replace 감싼 꼴 검사 빼기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: "if (op.op === 'replace' && isWrappedBlock(op.block)) return wrapped(k);",
          to: '',
        },
      ],
    },
    {
      id: 'M5c',
      name: '감싼 꼴 판정에서 type 확인 빼기',
      edits: [{ file: 'src/reports/block-ops.ts', from: "!('type' in x) && ", to: '' }],
    },
    {
      id: 'M6',
      name: '같은 자리 넣기 순서 뒤집기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'inserts[op.before].push(k)',
          to: 'inserts[op.before].unshift(k)',
        },
      ],
    },
    {
      id: 'M7',
      name: '안 바꾼 블록을 복사본으로',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'blocks.push(base[p]);',
          to: 'blocks.push(structuredClone(base[p]));',
        },
      ],
    },
    {
      id: 'M8',
      name: 'unchanged 늘 false',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'unchanged: JSON.stringify(blocks) === JSON.stringify(base)',
          to: 'unchanged: false',
        },
      ],
    },
    {
      id: 'M9',
      name: 'origin 에 replace 를 null 로',
      edits: [
        { file: 'src/reports/block-ops.ts', from: 'origin.push(t);', to: 'origin.push(null);' },
      ],
    },
    {
      id: 'M10',
      name: 'removed 세지 않기',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'applied.removed++;\n    }\n  }',
          to: '\n    }\n  }',
        },
      ],
    },
    {
      id: 'M11',
      name: 'meta 덮어쓰기(바탕 버림)',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'const out: Record<string, unknown> = { ...(from ?? {}) };',
          to: 'const out: Record<string, unknown> = {};',
        },
      ],
    },
    {
      id: 'M12',
      name: 'null 을 지우지 않고 null 로 둠',
      edits: [{ file: 'src/reports/block-ops.ts', from: 'if (v === null) {', to: 'if (false) {' }],
    },
    {
      id: 'M13',
      name: '안 바뀌어도 새 객체',
      edits: [{ file: 'src/reports/block-ops.ts', from: 'if (!changed) return from;', to: '' }],
    },
    {
      id: 'M14',
      name: 'defineProperty 대신 대입',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });',
          to: 'out[k] = v;',
        },
      ],
    },
    {
      id: 'M15',
      name: '다 지워도 {} 로 둠',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: 'return Object.keys(out).length ? out : null;',
          to: 'return out;',
        },
      ],
    },
    {
      id: 'M16',
      name: '같은 값도 바뀐 것으로',
      edits: [
        {
          file: 'src/reports/block-ops.ts',
          from: ' || JSON.stringify(out[k]) !== JSON.stringify(v)',
          to: ' || true',
        },
      ],
    },
  ],
} satisfies MutationBundle;
