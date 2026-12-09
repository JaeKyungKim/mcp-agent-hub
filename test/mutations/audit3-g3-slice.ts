// 3차 점검 묶음 G3 — 기본 글 창 sliceText 가 서로게이트 쌍을 가르지 않는다(리포트 #2211 하 7.5 · 11-13 · 동작이 바뀐 따로 커밋의 짝).
// 시험 = test/slice-text-surrogate.test.ts(경계를 쌍 가운데에 맞춘 글 · 이어 읽기 · 대조군 · get_context 툴 길).
// 돌리기 = npm run mutate -- audit3-g3-slice
import type { MutationBundle } from './types';

const LIMIT = 'src/util/limit.ts';

export default {
  about:
    '3차 점검 묶음 G3 — sliceText(get_context 기본 창 · 스냅샷 · get_message)가 쌍을 가르지 않고 · 비면 쌍을 통째로 · 쌍 밖은 예전 그대로',
  tests: ['test/slice-text-surrogate.test.ts'],
  mutations: [
    {
      id: 'SL1',
      name: '옛 판 — 창 끝이 쌍 가운데여도 그대로(앞쪽 반만 실림)',
      edits: [
        {
          file: LIMIT,
          from: '  if (splitsPair(full, end)) end = end - 1 > offset ? end - 1 : end + 1;\n',
          to: '',
        },
      ],
      expect: [/^① /, /^③ /, /^⑤ /],
    },
    {
      id: 'SL2',
      name: '늘 한 칸 당김 — max_chars 1 이 쌍 앞이면 빈 창(제자리)',
      edits: [
        { file: LIMIT, from: 'end = end - 1 > offset ? end - 1 : end + 1;', to: 'end = end - 1;' },
      ],
      expect: [/^② /, /^③ /],
    },
    {
      id: 'SL3',
      name: '쌍이 아니어도 끝을 당김',
      edits: [
        {
          file: LIMIT,
          from: '  if (splitsPair(full, end)) end = ',
          to: '  if (end < totalSize) end = ',
        },
      ],
      expect: [/^④ /],
    },
  ],
} satisfies MutationBundle;
