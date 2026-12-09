// 메모리 상한 감시(10-28 · 소유자 "허브 안 감시만") — 시험이 "3번 잇따라 · 밑이면 다시 · 같으면 아님 · 기동 30분 안은 알리기만 ·
// 한 번만 · 배선 · 기본 400MB · 잘못된 값 알림"을 정말 가르는가. 돌리기 = npm run mutate -- memory-watchdog
import type { MutationBundle } from './types';

const FILE = 'src/util/memory-watchdog.ts';

export default {
  about:
    '메모리 상한 감시 — 판단 규칙 · env 기본값 · index.ts 배선(진짜 허브가 shutdown 으로 내려가나)',
  tests: ['test/memory-watchdog.test.ts'],
  mutations: [
    {
      id: 'W1',
      name: '한 번 넘기면 바로 내려감(3번 잇따름 없음)',
      edits: [{ file: FILE, from: 'if (over < cfg.need) {', to: 'if (over < 1) {' }],
      expect: [/3번 잇따라 넘으면 내려간다/],
    },
    {
      id: 'W2',
      name: '밑으로 와도 다시 세지 않음',
      edits: [{ file: FILE, from: '      over = 0;\n', to: '' }],
      expect: [/한 번이라도 밑으로 오면 다시 센다/],
    },
    {
      id: 'W3',
      name: '상한과 같아도 넘긴 것으로 셈',
      edits: [
        { file: FILE, from: 'if (rssMb <= cfg.limitMb) {', to: 'if (rssMb < cfg.limitMb) {' },
      ],
      expect: [/상한과 같으면 넘긴 것이 아니다/],
    },
    {
      id: 'W4',
      name: '기동 30분 안에도 내려감(되풀이 재기동)',
      edits: [{ file: FILE, from: 'if (up < cfg.graceMs) {', to: 'if (false) {' }],
      expect: [/기동 30분 안이면 내려가지 않고/],
    },
    {
      id: 'W5',
      name: '내려가는 동안 표본이 오면 또 부름',
      edits: [{ file: FILE, from: '    if (fired) return;\n', to: '' }],
      expect: [/내려가는 것은 한 번뿐/],
    },
    {
      id: 'W6',
      name: 'index.ts 배선 빠짐 — 감시가 안 돈다',
      edits: [
        {
          file: 'src/index.ts',
          from: "startMemoryWatchdog(() => void shutdown('memory-limit'));",
          to: '',
        },
      ],
      expect: [/상한 1MB · 150ms 마다/],
    },
    {
      id: 'W7',
      name: '기본 상한이 400MB 가 아님',
      edits: [
        {
          file: FILE,
          from: 'export const MEMORY_LIMIT_DEFAULT_MB = 400;',
          to: 'export const MEMORY_LIMIT_DEFAULT_MB = 800;',
        },
      ],
      expect: [/아무것도 없으면 400MB/],
    },
    {
      id: 'W8',
      name: '숫자가 아닌 값을 조용히 기본값으로(알림 없음)',
      edits: [{ file: FILE, from: '    ...(valid ? {} : { ignored: String(raw) }),\n', to: '' }],
      expect: [/숫자가 아니거나 음수면 기본값/],
    },
  ],
} satisfies MutationBundle;
