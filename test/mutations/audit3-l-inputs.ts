// 3차 점검 묶음 L — SQLite 원문 오류가 입력으로 새지 않는다(리포트 #2211 메시지-9 · 11-16): read_messages last_n = 0 이상 정수 ·
// register_project 없는 워크스페이스 = workspace_not_found(쓰기 0).
// 시험 = test/audit3-l-inputs.test.ts. 돌리기 = npm run mutate -- audit3-l-inputs
import type { MutationBundle } from './types';

const READ = 'src/tools/read-messages.ts';
const PROJ = 'src/tools/hub-projects.ts';
const T = ['test/audit3-l-inputs.test.ts'];

export default {
  about: '3차 점검 묶음 L 입력 검사 — last_n 정수 · 0 이상 · register_project workspace_not_found(리포트 #2211 메시지-9)',
  tests: T,
  mutations: [
    {
      id: 'LI1',
      name: 'last_n 이 아무 수(옛 판 — 2.5 가 SQLite LIMIT 까지)',
      edits: [{ file: READ, from: 'last_n: z.number().int().min(0).optional()', to: 'last_n: z.number().optional()' }],
      expect: [/2\.5 · -1 은 거절/],
    },
    {
      id: 'LI2',
      name: 'last_n 음수 허용(조용히 전체)',
      edits: [{ file: READ, from: 'last_n: z.number().int().min(0).optional()', to: 'last_n: z.number().int().optional()' }],
      expect: [/2\.5 · -1 은 거절/],
    },
    {
      id: 'LI3',
      name: 'register_project 가 워크스페이스를 안 본다(옛 판 — FK 원문 예외)',
      edits: [{ file: PROJ, from: 'if (!db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspace)).get())', to: 'if (false)' }],
      expect: [/workspace_not_found · 쓰기 0/],
    },
  ],
} satisfies MutationBundle;
