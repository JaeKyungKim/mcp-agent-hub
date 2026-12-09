// 3차 점검 묶음 M — 운영 꼬리(리포트 #2211 · 11-14): 손으로 부르는 scripts/held-locks.sh 가 실행 폴더 설정(.env)을 안 읽던 것(잠복) ·
// 배포 길(deploy-live.sh 가 HELD_LOCKS_PORT · HUB_TLS_DIR 를 넘긴다)의 동작 · 종료 코드는 그대로.
// 시험 = test/held-locks-env.test.ts(망에 안 나간다 — 가짜 curl 함수 · 돌연변이 판이 4001 을 물어도). 진짜 허브 시험 = test/held-locks.test.ts
//   (그쪽 돌연변이는 audit3-g1 H*).
// 돌리기 = npm run mutate -- audit3-m-ops
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);
const HL = 'scripts/held-locks.sh';
const COND = '[ -z "${1:-}${HELD_LOCKS_PORT:-}" ] && LIVE_ENV=';
const TLS_PART = " && HUB_TLS_DIR=$(printf '%s" + BS + "n' \"$LIVE_ENV\" | sed -n 's/^TLS=//p')";
const BY_HAND = /^① 손으로/;
const BY_HAND_TLS = /^①-b 손으로/;
const DEPLOY = /^② 배포 길/;

export default {
  about: '3차 점검 묶음 M 운영 꼬리 — 손으로 부르는 held-locks.sh 가 실행 폴더 설정(포트 · 인증서 자리)을 읽는다 · 배포 길은 넘긴 값 · 종료 코드 그대로(리포트 #2211)',
  tests: ['test/held-locks-env.test.ts'],
  mutations: [
    {
      id: 'HL1',
      name: '손으로 부를 때 실행 폴더 설정을 안 읽는다(옛 판 — 4001 · 저장소 옆 mcphub-tls 글자)',
      edits: [{ file: HL, from: COND, to: 'false && LIVE_ENV=' }],
      expect: [BY_HAND, BY_HAND_TLS],
    },
    {
      id: 'HL2',
      name: '배포가 넘긴 HELD_LOCKS_PORT 위에도 실행 폴더 설정을 덮는다(배포 길이 바뀐다)',
      edits: [{ file: HL, from: COND, to: '[ -z "${1:-}" ] && LIVE_ENV=' }],
      expect: [DEPLOY],
    },
    {
      id: 'HL3',
      name: '실행 폴더 설정의 인증서 자리를 안 쓴다(포트만)',
      edits: [{ file: HL, from: TLS_PART, to: '' }],
      expect: [BY_HAND_TLS],
    },
    {
      id: 'HL4',
      name: '실행 폴더 설정에서 REST 가 아니라 MCP 포트를 읽는다',
      edits: [{ file: HL, from: "sed -n 's/^PORT_API=//p'", to: "sed -n 's/^PORT_MCP=//p'" }],
      expect: [BY_HAND],
    },
    {
      id: 'HL5',
      name: '쥔 잠금이 있어도 0(배포가 잇는다)',
      edits: [{ file: HL, from: '[ "$held" = 0 ] && { echo "쥔 잠금 없음"; exit 0; }' + NL + 'exit 6', to: '[ "$held" = 0 ] && { echo "쥔 잠금 없음"; exit 0; }' + NL + 'exit 0' }],
      expect: [DEPLOY],
    },
    {
      id: 'HL6',
      name: '허브 없음을 3 이 아니라 4 로(배포가 "확인 못 함"으로 멈춘다)',
      edits: [{ file: HL, from: '  exit 3' + NL + '}', to: '  exit 4' + NL + '}' }],
      expect: [DEPLOY, /^③ 실행 폴더를 못 읽으면/],
    },
    {
      id: 'HL7',
      name: '닿았지만 확인 못 함을 3(허브 없음)으로(배포가 잇는다 — 10-20 B1 옛 판)',
      edits: [{ file: HL, from: '  exit 4' + NL + '}', to: '  exit 3' + NL + '}' }],
      expect: [DEPLOY],
    },
  ],
} satisfies MutationBundle;
