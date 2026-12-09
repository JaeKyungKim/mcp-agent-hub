// get_report · register_report 의 길 안내(고칠 때는 바꾼 블록만 · base_id)
// 옮김: 세션 임시 폴더의 mutate-hints.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- report-get-hints
import type { MutationBundle } from './types';

export default {
  about: 'get_report · register_report 의 길 안내(고칠 때는 바꾼 블록만 · base_id)',
  tests: ['test/report-update.test.ts', 'test/reports.test.ts'],
  mutations: [
    {
      id: 'H1',
      name: 'name 없어도 안내',
      edits: [{ file: 'src/tools/report.ts', from: '  if (!r.name) return null;\n', to: '' }],
    },
    {
      id: 'H2',
      name: '통째 응답에도 note',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: '      return ok(json);\n    },\n  );\n}',
          to: '      return ok({ ...json, note: edit });\n    },\n  );\n}',
        },
      ],
    },
    {
      id: 'H3',
      name: '고른 블록 응답에 안내 없음',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: '              unmatched,\n              ...(edit ? { note: edit } : {}),',
          to: '              unmatched,',
        },
      ],
    },
    {
      id: 'H4',
      name: '색인(blocks_only) 응답에 안내 없음',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: 'block_index: indexWithFields(all), ...(edit ? { note: edit } : {}) }, selector));',
          to: 'block_index: indexWithFields(all) }, selector));',
        },
      ],
    },
    {
      id: 'H5',
      name: '한도 초과 색인 note 에 안내 없음',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: "            (edit ? ` ${edit}` : ''),",
          to: "            '',",
        },
      ],
    },
    {
      id: 'H6',
      name: 'register_report note 옛 문구',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: '고칠 때는 바꾼 블록만 update_report_blocks(workspace="${workspace}", name="${reportName}", base_id=${row.id}, ops=[...]) 로 보내면 됩니다',
          to: '업데이트하려면 같은 name="${reportName}"으로 다시 register_report 하세요',
        },
      ],
    },
    {
      id: 'H7',
      name: '안내의 base_id 를 틀리게',
      edits: [
        { file: 'src/tools/report.ts', from: 'base_id=${r.id}, ', to: 'base_id=${r.id - 1}, ' },
      ],
    },
    {
      id: 'H8',
      name: 'register_report note 의 base_id 를 틀리게',
      edits: [
        {
          file: 'src/tools/report.ts',
          from: 'base_id=${row.id}, ops=[...])',
          to: 'base_id=<id>, ops=[...])',
        },
      ],
    },
  ],
} satisfies MutationBundle;
