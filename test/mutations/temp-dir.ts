// Tests leave no folder behind (test/temp-dir.ts · test/setup-testdb.ts): removed at the end of the process, the hub's own database
// connection closed first (Windows keeps a folder with an open file), and one failed clean-up does not stop the next.
import type { MutationBundle } from './types';

const T = 'test/temp-dir.ts';

export default {
  about: 'Temporary folders of the tests — gone when the process ends',
  tests: ['test/temp-dir.test.ts'],
  mutations: [
    {
      id: 'TD1',
      name: 'the folders are not removed',
      edits: [{ file: T, from: '  for (const dir of dirs) quietly(', to: '  for (const dir of [] as string[]) quietly(' }],
      expect: [/a test database is gone/, /every folder with what is in it/],
    },
    {
      id: 'TD2',
      name: 'a clean-up that throws changes the result of the run',
      edits: [{ file: T, from: 'for (const close of closers) quietly(close);', to: 'for (const close of closers) close();' }],
      expect: [/one that cannot be closed does not change the result/],
    },
    {
      id: 'TD3',
      name: 'the hub connection stays open — caught on Windows only, where an open file keeps its folder',
      edits: [{ file: 'test/setup-testdb.ts', from: '  db?.exports.sqlite?.close();\n', to: '  void db;\n' }],
      expect: [/a test database is gone/],
    },
  ],
} satisfies MutationBundle;
