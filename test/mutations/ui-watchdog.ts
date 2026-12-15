// The dashboard tests end by themselves and lose no results (hub-ui/test/_watchdog.ts · hub-ui/test/watchdog.test.ts). Run = npm run mutate -- ui-watchdog
import type { MutationBundle } from './types';

export default {
  about: '대시보드 시험의 감시 타이머 — 열린 것이 남은 시험 프로세스는 이름을 대고 실패로 끝난다 · 강제 종료(결과가 잘린다)로 돌아가지 않는다',
  tests: ['hub-ui/test/watchdog.test.ts'],
  mutations: [
    {
      id: 'WD1',
      name: 'the watchdog lets a stuck test process live on',
      edits: [{ file: 'hub-ui/test/_watchdog.ts', from: '    process.exit(1)\n', to: '' }],
      expect: [/a process with something left open ends as a failure/],
    },
    {
      id: 'WD2',
      name: 'the test script forces the exit again',
      edits: [{ file: 'hub-ui/package.json', from: '--import ./test/_watchdog.ts --test test/', to: '--import ./test/_watchdog.ts --test --test-force-exit test/' }],
      expect: [/does not force the exit/],
    },
  ],
} satisfies MutationBundle;
