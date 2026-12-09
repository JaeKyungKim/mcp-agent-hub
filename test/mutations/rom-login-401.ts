// run-on-machine.sh 실행 중 연장 401(11-23 B안 · 백로그 #2974 §08 고침 6 · 소유자 "B안 + 안내") — 401 은 잠금을 잃은 게 아니다(허브엔 임대 끝까지
//   남는다): 명령을 두고 다시 연장하며 부를 때마다 토큰 파일을 다시 읽고, 임대 끝 − LOGIN_MARGIN_S 까지 못 이으면 그때 명령을 끝내고 6.
// 지키는 것: 401 만 가른다(그 밖의 4xx 는 바로 6) · 바로 끝내지 않는다 · 끝내는 때가 있다(임대 끝 − 여유) · 표준 오류는 처음 · 끝 한 줄씩 ·
//   이어지면 그 상태를 지운다 · 토큰 파일을 부를 때마다 다시 읽는다(그래서 다시 로그인하면 이어진다).
// 시험 = test/machine-scripts.test.ts(받은 스크립트를 진짜 HTTP 허브 앞 중계의 가짜 401 문에 대고 돌린다).
// 돌리기 = npm run mutate -- rom-login-401
import type { MutationBundle } from './types';

const SCRIPT = 'src/agent-scripts/run-on-machine.sh';
const T1 = /401 이 이어지면/;
const T2 = /토큰 파일이 바뀌면/;
const BRANCH_401 = '    401)\n      # 로그인 없음 · 끝남';

export default {
  about: 'run-on-machine.sh 실행 중 연장 401 — 명령을 두고 임대 끝 − 여유까지 다시 연장(토큰 파일 다시 읽기) · 못 이으면 6 · 그 밖의 4xx 는 바로 6',
  tests: ['test/machine-scripts.test.ts'],
  mutations: [
    {
      id: 'L1',
      name: '401 도 다른 4xx 처럼 바로 6(옛 동작)',
      edits: [{ file: SCRIPT, from: BRANCH_401, to: '    401-no)\n      # 로그인 없음 · 끝남' }],
      expect: [T1, T2],
    },
    {
      id: 'L2',
      name: '모든 4xx 를 401 처럼 기다린다(잠금이 정말 남의 것 · 없음인데도 명령을 둔다)',
      edits: [{ file: SCRIPT, from: BRANCH_401, to: '    4??)\n      # 로그인 없음 · 끝남' }],
      expect: [/잠금을 잃으면\(강제 해제\)/],
    },
    {
      id: 'L3',
      name: '끝내는 때가 없다(401 이 이어져도 명령을 끝까지 둔다)',
      edits: [
        { file: SCRIPT, from: '  [ "$AUTH_SINCE" = 0 ] || [ "$now" -lt "$STOP_AT" ] || login_lost\n', to: '' },
        { file: SCRIPT, from: '      [ "$(date +%s)" -lt "$STOP_AT" ] || login_lost\n', to: '' },
      ],
      expect: [T1],
    },
    {
      id: 'L4',
      name: '여유 없이 임대 끝에 끝낸다(잠금이 풀린 뒤에도 명령이 돈다)',
      edits: [{ file: SCRIPT, from: 'STOP_AT=$((last + LEASE * 60 - LOGIN_MARGIN))', to: 'STOP_AT=$((last + LEASE * 60))' }],
      expect: [T1],
    },
    {
      id: 'L5',
      name: '401 마다 LOGIN_REQUIRED 줄을 되풀이한다',
      edits: [
        {
          file: SCRIPT,
          from: '      if [ "$AUTH_SINCE" = 0 ]; then\n        AUTH_SINCE=$now',
          to: '      if :; then\n        AUTH_SINCE=$now',
        },
      ],
      expect: [T1, T2],
    },
    {
      id: 'L6',
      name: '이어진 뒤 401 상태를 안 지운다(성공마다 LOGIN_OK)',
      edits: [{ file: SCRIPT, from: '      AUTH_SINCE=0\n      last=$now\n', to: '      last=$now\n' }],
      expect: [T2],
    },
    {
      id: 'L7',
      name: '토큰 파일을 처음 한 번만 읽는다(다시 로그인해도 안 이어진다)',
      edits: [
        {
          file: SCRIPT,
          from: "    tok=$(tr -d '\\r\\n' < \"$f\")",
          to: "    tok=${TOK_ONCE:=$(tr -d '\\r\\n' < \"$f\")}",
        },
      ],
      expect: [T2],
    },
  ],
} satisfies MutationBundle;
