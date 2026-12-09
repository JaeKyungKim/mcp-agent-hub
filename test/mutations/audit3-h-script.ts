// 3차 점검 묶음 H — 감싸기 스크립트(run-on-machine.sh)가 이 ID 로 이미 쥐었거나 줄 선 잠금 아래서 돌지도 · 그 잠금을 풀지도 않는다
// (리포트 #2211 중-2 · 11-13 · 동작이 바뀐 따로 커밋의 짝). 시험 = test/machine-scripts.test.ts(받은 스크립트를 진짜 HTTP 허브에 —
// MCP 로 먼저 쥔 잠금에 다른 모드 · 같은 모드 · 줄 선 잠금 · 같은 ID 의 다른 실행이 쥔 동안).
// 뺀 것(같은 뜻 — 잡을 수 없다): 모드 비교만 지우기 — 지금 허브는 같은 ID 의 잠금이 있으면 모드와 상관없이 늘 already 라 "already 만 보기"와
// 답이 같다(모드 비교는 서버가 바뀔 때의 방어).
// 돌리기 = npm run mutate -- audit3-h-script
import type { MutationBundle } from './types';

const SH = 'src/agent-scripts/run-on-machine.sh';
const COND = 'if [ "$ALREADY" = 1 ] || [ "$GOT" != "$MODE" ]; then';

export default {
  about:
    '3차 점검 묶음 H 중-2 — 감싸기 스크립트가 이미 쥔/줄 선 잠금(already · 다른 모드)이면 돌리지도 풀지도 않고 4 · 그 잠금은 그대로',
  tests: ['test/machine-scripts.test.ts'],
  mutations: [
    {
      id: 'S1',
      name: '옛 판 — 이미 쥔/줄 선 잠금을 안 본다(그 아래서 돌고 끝에 그 잠금을 푼다)',
      edits: [{ file: SH, from: COND, to: 'if false; then' }],
      expect: [/중-2/],
    },
    {
      id: 'S2',
      name: 'already 를 안 본다(모드만 비교 — 같은 모드면 남의 잠금 아래서 돈다)',
      edits: [{ file: SH, from: COND, to: 'if [ "$GOT" != "$MODE" ]; then' }],
      expect: [/중-2/],
    },
    {
      id: 'S3',
      name: 'already 를 못 읽는다(응답 꼴과 다른 글을 찾음)',
      edits: [
        {
          file: SH,
          from: `case "$BODY" in *'"already":true'*) ALREADY=1 ;; esac`,
          to: `case "$BODY" in *'"already": true'*) ALREADY=1 ;; esac`,
        },
      ],
      expect: [/중-2/],
    },
    {
      id: 'S4',
      name: '거절하며 그 잠금을 푼다(RELEASED 표시가 빠져 EXIT trap 이 남의 잠금을 푼다)',
      edits: [{ file: SH, from: `${COND}\n  RELEASED=1\n`, to: `${COND}\n` }],
      expect: [/중-2/],
    },
    {
      id: 'S5',
      name: '거절을 알리고도 계속 돈다(exit 4 빠짐)',
      edits: [
        {
          file: SH,
          // 11-24 다국어 3단계: 알림이 say 태그 '<한국어>' '<영어>' 가 됐다 — 영어 글(끝) 뒤의 exit 4 를 본다(뜻 그대로)
          from: 'Run again after that lock ends or is released (release_machine)"\n  exit 4\n',
          to: 'Run again after that lock ends or is released (release_machine)"\n',
        },
      ],
      expect: [/중-2/],
    },
  ],
} satisfies MutationBundle;
