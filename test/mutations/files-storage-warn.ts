// 파일 보관소 용량 경고(src/tools/files.ts 의 storageWarnings) — 80% 를 넘으면 올리기 · 새 판 응답에 warnings · 그 아래면 칸이 없다 (10-28 · 백로그 #1670 §08)
// 돌리기 = npm run mutate -- files-storage-warn
import type { MutationBundle } from './types';

const WARN = /^⭐ 용량 경고/;

export default {
  about:
    '파일 보관소 용량 경고 — 80% 넘으면 warnings · 아래면 칸 없음 · 밝힌 크기 포함 · 새 판에도',
  tests: ['test/files.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: '경고 문턱을 90% 로 올림',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: 'export const STORAGE_WARN_RATIO = 0.8;',
          to: 'export const STORAGE_WARN_RATIO = 0.9;',
        },
      ],
      expect: [WARN],
    },
    {
      id: 'S2',
      name: '밝힌 크기를 세지 않음',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: '    const after = used + size;',
          to: '    const after = used;',
        },
      ],
      expect: [WARN],
    },
    {
      id: 'S3',
      name: '경고가 없어도 빈 warnings 칸을 실음(예전 응답과 달라짐)',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: '  return w.length ? { warnings: w } : {};',
          to: '  return { warnings: w };',
        },
      ],
      expect: [WARN],
    },
    {
      id: 'S4',
      name: '허브 전체 상한은 보지 않음',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: "    ['hub', tr`허브 전체`, st.hubUsed, st.hubLimit],\n",
          to: '',
        },
      ],
      expect: [WARN],
    },
    {
      id: 'S5',
      name: '새 판(request_file_update) 응답에는 싣지 않음',
      edits: [
        {
          file: 'src/tools/files.ts',
          from: '        note: uploadNote(),\n        ...warningsField(st, size),\n      });\n    },\n  );\n}\n\nexport function registerRequestFileDownload',
          to: '        note: uploadNote(),\n      });\n    },\n  );\n}\n\nexport function registerRequestFileDownload',
        },
      ],
      expect: [WARN],
    },
  ],
} satisfies MutationBundle;
