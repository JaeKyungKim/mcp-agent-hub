// 컨텍스트 값 상한 1,000,000자 + 나눠 쓰기 안내(src/context/value-limit.ts · 소유자 10-29 "1M + 이름 규칙")
// 지키는 것: 경계(같음 = 통과) · set_context / patch_context 둘 다 막음 · 큰 깨진 JSON 은 파싱 전에 크기로 · 거절 문구와 툴 설명의 규칙
// 돌리기 = npm run mutate -- context-value-limit
import type { MutationBundle } from './types';

export default {
  about: '컨텍스트 값 상한 1,000,000자 + 나눠 쓰기 안내(src/context/value-limit.ts)',
  tests: ['test/context-value-limit.test.ts'],
  mutations: [
    {
      id: 'V1',
      name: 'set_context 가 상한을 검사하지 않음',
      edits: [{ file: 'src/tools/set-context.ts', from: '      if (tooLarge) {\n        log(EV.context.valueTooLarge', to: '      if (tooLarge && false) {\n        log(EV.context.valueTooLarge' }],
      expect: [/^①/, /^②/, /^④/, /^⑤/],
    },
    {
      id: 'V2',
      name: '경계가 하나 어긋남(정확히 한도도 거절)',
      edits: [{ file: 'src/context/value-limit.ts', from: 'if (size <= CONTEXT_VALUE_MAX_CHARS) return null;', to: 'if (size < CONTEXT_VALUE_MAX_CHARS) return null;' }],
      expect: [/^①/, /^③/],
    },
    {
      id: 'V3',
      name: 'patch_context 가 치환 결과의 크기를 검사하지 않음',
      edits: [{ file: 'src/tools/patch-context.ts', from: "if (tooLarge) return { kind: 'err', code: 'value_too_large'", to: "if (tooLarge && false) return { kind: 'err', code: 'value_too_large'" }],
      expect: [/^③/],
    },
    {
      id: 'V4',
      name: '값 계약(JSON.parse)이 크기 검사보다 먼저',
      edits: [
        {
          file: 'src/tools/set-context.ts',
          from: "const tooLarge = valueTooLarge(value.length, '값이');",
          to: "const tooLarge = valueContractViolation(value) ? null : valueTooLarge(value.length, '값이');",
        },
      ],
      expect: [/^④/],
    },
    {
      id: 'V5',
      name: '거절 문구에서 나눠 쓰는 법이 빠짐',
      edits: [{ file: 'src/context/value-limit.ts', from: '자를 넘어 아무것도 쓰지 않았습니다. ` +\n      contextSplitRule(),', to: '자를 넘어 아무것도 쓰지 않았습니다. ` +\n      \'\',' }],
      expect: [/^⑤/],
    },
    {
      id: 'V6',
      name: 'set_context 설명에서 나눠 쓰는 법이 빠짐',
      edits: [{ file: 'src/tools/set-context.ts', from: '그보다 큰 내용은 ` +\n        CONTEXT_SPLIT_RULE +', to: '그보다 큰 내용은 ` +\n        \'\' +' }],
      expect: [/^⑤/],
    },
  ],
} satisfies MutationBundle;
