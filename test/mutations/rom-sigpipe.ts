// run-on-machine.sh 표준 오류를 읽던 쪽이 죽어도(11-23 SIGPIPE · 백로그 #3017 §08) — 스크립트를 띄운 쪽이 먼저 죽으면 멈추는 길의 첫 알림(say)에서
//   bash 가 SIGPIPE 로 죽어 stop_child 전에 끝났다(명령이 잠금 없이 남음 · Git Bash 실측). 고침 = 명령을 띄운 **뒤** trap '' PIPE.
// 지키는 것: 무시가 있다(멈추는 길 셋 — 잠금 잃음 4xx · 401 끝 · TERM — 이 끊긴 파이프에도 끝까지 돈다) · 무시는 명령을 띄운 뒤다(명령은 기본 SIGPIPE).
// 시험 = test/machine-scripts.test.ts "표준 오류를 읽던 쪽이 죽어도" 묶음(받은 스크립트를 진짜 HTTP 허브에 대고 · 표준 오류 파이프의 이쪽 끝을 닫는다).
// 돌리기 = npm run mutate -- rom-sigpipe
import type { MutationBundle } from './types';

const SCRIPT = 'src/agent-scripts/run-on-machine.sh';
const IGNORE = "trap '' PIPE\nlast=$(date +%s)";
const START = 'set -m 2>/dev/null\n"$@" &';

export default {
  about: 'run-on-machine.sh 표준 오류를 읽던 쪽이 죽어도 멈추는 길이 끝까지 돈다(trap \'\' PIPE) · 명령은 무시를 물려받지 않는다(띄운 뒤에 건다)',
  tests: ['test/machine-scripts.test.ts'],
  mutations: [
    {
      id: 'P1',
      name: 'SIGPIPE 무시가 없다(옛 동작 — 끊긴 파이프에 알림을 쓰다 죽는다)',
      edits: [{ file: SCRIPT, from: IGNORE, to: 'last=$(date +%s)' }],
      expect: [/읽던 쪽이 죽은 뒤 잠금을 잃으면/, /읽던 쪽이 죽은 뒤 401/, /읽던 쪽이 죽은 뒤 종료 신호/],
    },
    {
      id: 'P2',
      name: '무시를 명령을 띄우기 전에 건다(명령이 SIGPIPE 무시를 물려받는다)',
      edits: [
        { file: SCRIPT, from: IGNORE, to: 'last=$(date +%s)' },
        { file: SCRIPT, from: START, to: `trap '' PIPE\n${START}` },
      ],
      expect: [/무시를 물려받지 않는다/],
    },
  ],
} satisfies MutationBundle;
