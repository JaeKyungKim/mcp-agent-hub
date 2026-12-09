// 리포트 경고(src/reports/lint.ts — 화면에서 깨지는 것 · 막지 않음)
// 옮김: 세션 임시 폴더의 mutate-lint.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- report-lint
import type { MutationBundle } from './types';

export default {
  about: '리포트 경고(src/reports/lint.ts — 화면에서 깨지는 것 · 막지 않음)',
  tests: ['test/report-lint.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: '인라인 코드 빼기 안 함',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: "const stripInlineCode = (s: string) => s.replace(/`[^`\\n]*`/g, '');",
          to: 'const stripInlineCode = (s: string) => s;',
        },
      ],
    },
    {
      id: 'L2',
      name: 'code · mermaid 본문도 봄',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: "(VERBATIM.has(type) && k === 'content')",
          to: 'false',
        },
      ],
    },
    {
      id: 'L3',
      name: '# 뒤 빈칸 안 봄',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'const MD_HEADING = /(^|\\n)#{1,4} \\S/;',
          to: 'const MD_HEADING = /(^|\\n|\\s)#{1,4}\\S/;',
        },
      ],
    },
    {
      id: 'L4',
      name: 'only 무시',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'if (input.only && !input.only.has(i)) return;',
          to: '',
        },
      ],
    },
    {
      id: 'L5',
      name: '상한 없음',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'warnings: out.slice(0, MAX_WARNINGS)',
          to: 'warnings: out',
        },
      ],
    },
    {
      id: 'L6',
      name: '표 칸 수 검사 빼기',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'if (Array.isArray(cells) && cells.length !== width) {',
          to: 'if (false) {',
        },
      ],
    },
    {
      id: 'L7',
      name: '긴 제목 경계 포함',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'input.title.length > LONG_TITLE_CHARS',
          to: 'input.title.length >= LONG_TITLE_CHARS',
        },
      ],
    },
    {
      id: 'L8',
      name: '섹션 안쪽 안 봄',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'v.forEach((child, c) => walkBlock(child, `${path}.blocks[${c}]`, i, add));',
          to: '',
        },
      ],
    },
    {
      id: 'L9',
      name: '블록 크기 검사 빼기',
      edits: [
        { file: 'src/reports/lint.ts', from: 'if (one > input.readLimit) {', to: 'if (false) {' },
      ],
    },
    {
      id: 'L10',
      name: '태그 대소문자 무시',
      edits: [
        { file: 'src/reports/lint.ts', from: '|img|a)\\b[^>]*>/;', to: '|img|a)\\b[^>]*>/i;' },
      ],
    },
    {
      id: 'L11',
      name: '{cells} 줄 꼴 안 봄',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: "row && typeof row === 'object' ? (row as { cells?: unknown }).cells : null",
          to: 'null',
        },
      ],
    },
    {
      id: 'L12',
      name: '표 칸 code 도 봄',
      edits: [{ file: 'src/reports/lint.ts', from: "'icon', 'code']);", to: "'icon']);" }],
    },
    {
      id: 'L13',
      name: '마크다운 표 검사 빼기',
      edits: [
        { file: 'src/reports/lint.ts', from: 'if (MD_TABLE_SEP.test(s)) {', to: 'if (false) {' },
      ],
    },
    {
      id: 'L14',
      name: 'total 을 실은 수로',
      edits: [
        {
          file: 'src/reports/lint.ts',
          from: 'total: out.length',
          to: 'total: Math.min(out.length, MAX_WARNINGS)',
        },
      ],
    },
  ],
} satisfies MutationBundle;
