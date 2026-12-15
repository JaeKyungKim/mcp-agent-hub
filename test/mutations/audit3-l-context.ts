// 3차 점검 묶음 L — list_context 응답 예산 · 좁히기(리포트 #2211 메시지-8 · 11-16): 인자 없이 = 예전 바이트 · size = JS length(SQL 에서 세도) ·
// prefix · limit · after_key(key 순) · 한도를 넘으면 key 순 앞부분 + next_after_key · limit 정수 검사(진짜 MCP 길).
// 시험 = test/list-context-budget.test.ts. 돌리기 = npm run mutate -- audit3-l-context
import type { MutationBundle } from './types';

const LC = 'src/tools/list-context.ts';
const ROWS = 'src/context/rows.ts';
const T = ['test/list-context-budget.test.ts'];

export default {
  about: '3차 점검 묶음 L list_context — 예전 바이트 · SQL 길이 = JS length · 접두 · key 순 이어 받기 · 한도 · 정수 검사(리포트 #2211 메시지-8)',
  tests: T,
  mutations: [
    {
      id: 'LC1',
      name: 'size 를 SQLite length() 로만 센다(BMP 밖 글자 값이 코드포인트 수)',
      edits: [{ file: ROWS, from: 'CASE WHEN value IS NULL THEN 0 WHEN value GLOB ? THEN -1 ELSE length(value) END AS size', to: 'CASE WHEN value IS NULL OR ? IS NULL THEN 0 ELSE length(value) END AS size' }],
      expect: [/옛 핸들러 글과 같다|UTF-16 수/],
    },
    {
      id: 'LC2',
      name: '인자 없이도 key 순(예전 순서 = rowid 가 아님)',
      edits: [{ file: LC, from: 'const listed = keyOrder ? rows : [...rows].sort((a, b) => a.rid - b.rid);', to: 'const listed = rows;' }],
      expect: [/옛 핸들러 글과 같다/],
    },
    {
      id: 'LC3',
      name: 'prefix 를 안 거른다',
      edits: [{ file: ROWS, from: "    where.push('substr(key, 1, length(?)) = ?');\n    args.push(prefix, prefix);", to: '' }],
      expect: [/prefix = 접두 거르기/],
    },
    {
      id: 'LC4',
      name: 'after_key 가 그 key 를 포함(겹침)',
      edits: [{ file: ROWS, from: "where.push('key > ?');", to: "where.push('key >= ?');" }],
      expect: [/이어 받으면 빠짐 · 겹침 0/],
    },
    {
      id: 'LC5',
      name: '줄인 응답의 next_after_key 가 실은 마지막 다음 줄(하나 건너뜀)',
      edits: [{ file: LC, from: 'const next = k < keyed.length ? keyed[k - 1].key :', to: 'const next = k < keyed.length ? keyed[k].key :' }],
      expect: [/이어 받기로 전부/],
    },
    {
      id: 'LC6',
      name: 'limit 정수 검사가 없다(1.5 · 0 이 SQLite · slice 까지)',
      edits: [{ file: LC, from: 'limit: z.number().int().min(1).max(LIST_CONTEXT_MAX_LIMIT).optional()', to: 'limit: z.number().optional()' }],
      expect: [/limit 은 1 ~ 500 정수/],
    },
    {
      id: 'LC7',
      name: '한도를 넘어도 summary 를 안 줄인다',
      edits: [{ file: LC, from: "contexts: keyed.slice(0, k).map((r) => ({ ...itemOf(r), summary: headText(r.summary) })),", to: 'contexts: keyed.slice(0, k).map(itemOf),' }],
      expect: [/summary 앞부분/],
    },
  ],
} satisfies MutationBundle;
