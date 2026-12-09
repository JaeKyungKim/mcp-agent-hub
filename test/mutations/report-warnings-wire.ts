// 경고 연결(register_report · update_report_blocks 응답의 warnings)
// 옮김: 세션 임시 폴더의 mutate-warn-wire.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- report-warnings-wire
import type { MutationBundle } from './types';

export default {
  about: '경고 연결(register_report · update_report_blocks 응답의 warnings)',
  tests: ['test/report-update.test.ts', 'test/report-lint.test.ts', 'test/reports.test.ts'],
  mutations: [
    {
      id: 'W1',
      name: 'register_report 에 안 실음',
      edits: [
        { file: 'src/tools/report.ts', from: '        ...warningsField(lint, secrets),\n', to: '' },
      ],
    },
    {
      id: 'W2',
      name: 'update 가 옮긴 블록도 봄',
      edits: [
        { file: 'src/tools/report-update.ts', from: 'only: touched,', to: 'only: undefined,' },
      ],
    },
    {
      id: 'W3',
      name: 'update 가 안 바꾼 제목도 봄',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: 'title: newTitle !== latest.title ? newTitle : undefined,',
          to: 'title: newTitle,',
        },
      ],
    },
    {
      id: 'W4',
      name: 'update 넣은 · 바꾼 블록 뒤집기',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: '(o === null ? [] : [k])',
          to: '(o === null ? [k] : [])',
        },
      ],
    },
    {
      id: 'W5',
      name: '경고 없어도 빈 칸',
      edits: [{ file: 'src/reports/lint.ts', from: '  if (!total) return {};\n', to: '' }],
    },
    {
      id: 'W6',
      name: 'warnings_total 안 실음',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: '...(total > list.length ? { warnings_total: total } : {})',
          to: '',
        },
      ],
    },
    {
      id: 'W7',
      name: 'update 응답에 안 실음',
      edits: [
        {
          file: 'src/tools/report-update.ts',
          from: '        ...warningsField(r.lint, secrets),\n',
          to: '',
        },
      ],
    },
  ],
} satisfies MutationBundle;
