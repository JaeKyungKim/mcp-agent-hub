// 3차 점검 묶음 G3 — 시험이 시험 DB 없이 허브 DB(cwd/hub.db — 개발 폴더면 라이브 DB)를 열지 않는다(11-13 · 묶음 G2 가 찾음 · 따로 커밋의 짝).
// 시험 = test/test-db-guard.test.ts(import 그래프를 걸어 src/db 에 닿는 시험이 그보다 먼저 setup-testdb 를 부르나).
// 돌리기 = npm run mutate -- audit3-g3-testdb
import type { MutationBundle } from './types';

const NOTE =
  "// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)\nimport './setup-testdb';\n\n";

export default {
  about:
    '3차 점검 묶음 G3 — src/db 에 닿는 시험은 그보다 먼저 setup-testdb(빠짐 · 순서 뒤 · 걸음이 헛돎을 잡는다)',
  tests: ['test/test-db-guard.test.ts'],
  mutations: [
    {
      id: 'TD1',
      name: '고친 시험 하나(hub-tls)에서 setup-testdb 를 다시 뺌',
      edits: [{ file: 'test/hub-tls.test.ts', from: NOTE, to: '' }],
      expect: [/^② DB 에 닿는 시험/],
    },
    {
      id: 'TD2',
      name: 'setup-testdb 를 DB 에 닿는 import 뒤로(wal-checkpoint — 이미 열린 뒤)',
      edits: [
        { file: 'test/wal-checkpoint.test.ts', from: NOTE, to: '' },
        {
          file: 'test/wal-checkpoint.test.ts',
          from: "import { checkpointOnce } from '../src/db/checkpoint';\n",
          to: "import { checkpointOnce } from '../src/db/checkpoint';\nimport './setup-testdb';\n",
        },
      ],
      expect: [/^② DB 에 닿는 시험/],
    },
    {
      id: 'TD3',
      name: '걸음이 확장자 없는 경로를 못 찾음(헛돎 — 모든 시험이 "안 닿음")',
      edits: [
        {
          file: 'test/test-db-guard.test.ts',
          from: "  for (const c of [base, base + '.ts', join(base, 'index.ts'), base.replace(/\\.js$/, '.ts')]) {",
          to: "  for (const c of [base, join(base, 'index.ts')]) {",
        },
      ],
      expect: [/^① 걸음이 돌았다/],
    },
  ],
} satisfies MutationBundle;
