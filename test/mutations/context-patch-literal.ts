// patch_context 의 선형 찾기(src/context/literal.ts · KMP · 빈 바늘)
// 옮김: 세션 임시 폴더의 mutate-literal.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- context-patch-literal
import type { MutationBundle } from './types';

export default {
  about: 'patch_context 의 선형 찾기(src/context/literal.ts · KMP · 빈 바늘)',
  tests: ['test/context-patch-literal.test.ts'],
  mutations: [
    {
      id: 'M1',
      name: 'patch-context.ts 를 옛 split 으로 되돌림',
      edits: [
        {
          file: 'src/tools/patch-context.ts',
          from: 'const occurrences = countLiteral(before, old_text);',
          to: 'const occurrences = before.split(old_text).length - 1;',
        },
        {
          file: 'src/tools/patch-context.ts',
          from: 'const after = replaceLiteral(before, old_text, new_text);',
          to: 'const after = before.split(old_text).join(new_text);',
        },
        {
          file: 'src/tools/patch-context.ts',
          from: "import { countLiteral, replaceLiteral } from '../context/literal';\n",
          to: '',
        },
      ],
      expect: [/^④/, /^⑤/],
    },
    {
      id: 'M2',
      name: 'countLiteral 이 split 으로 셈(KMP 우회)',
      edits: [
        {
          file: 'src/context/literal.ts',
          from: '  return kmpScan(hay, needle, () => {});\n}',
          to: '  return hay.split(needle).length - 1;\n}',
        },
      ],
      expect: [/^③/],
    },
    {
      id: 'M3',
      name: '빈 바늘 막는 줄을 뺌',
      edits: [
        {
          file: 'src/context/literal.ts',
          from: '  if (needle.length === 0) {',
          to: '  if (needle.length < 0) {',
        },
      ],
      expect: [/^②/],
    },
    {
      id: 'M4',
      name: 'KMP 가 겹치게 셈(맞은 뒤 상태 0 대신 fail)',
      edits: [
        {
          file: 'src/context/literal.ts',
          from: '      onMatch(i - m + 1);\n      k = 0;',
          to: '      onMatch(i - m + 1);\n      k = fail[m - 1];',
        },
      ],
      expect: [/^①/],
    },
  ],
} satisfies MutationBundle;
