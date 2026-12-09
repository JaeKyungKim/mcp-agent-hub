// 예행 기동 = 라이브와 같은 로그인 모드(scripts/warm-boot.sh · 11-09 리포트 #2211 중-5 · 고칠 순서 0 단계) — 받는 주소는 pm2 가 라이브에
// 줄 값(ecosystem.config.js 의 mcp-hub env · WARM_ENV_DIR) · 부르는 쪽 셸의 HUB_HOST · HUB_DATA_DIR · 키 폴더는 안 이어받는다 · 키 폴더는
// 늘 임시 · 모드 줄(기동 로그의 MCP 로그인 길 줄) · REST 기동 실패 줄이면 시간 초과 전에 5 · 확인 curl 의 CA 후보 둘(띄우는 폴더 옆 · 이 스크립트 저장소 옆) ·
// deploy-live 가 실행 폴더 env 를 주고 재기동 줄에 예행 모드를 싣는다. 하나라도 빠지면 test/warm-boot.test.ts 가 빨개지는지 본다.
// 돌리기 = npm run mutate -- warm-boot-mode
import type { MutationBundle } from './types';

const W = 'scripts/warm-boot.sh';
const D = 'scripts/deploy-live.sh';
const ISOLATION = /^② 격리/;
const ECO = /^②-b /;
const SESSION = /^①-e /;
const MODE = /^⑨ /;
const REST = /^⑩ /;
const WIRING = /^⑤-c /;

export default {
  about:
    '예행 기동 = 라이브와 같은 로그인 모드 — 받는 주소(ecosystem) · 키 폴더 임시 · 모드 줄 · REST 실패 빨리 · deploy-live 배선',
  tests: ['test/warm-boot.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: '키 폴더(HUB_KEYS_DIR)를 임시로 주지 않는다 — session 길이 부르는 쪽(진짜) 키 폴더에 운영 토큰 · 기기 코드를 쓴다',
      edits: [{ file: W, from: 'HUB_KEYS_DIR="$(winpath "$WORK/keys")" ', to: '' }],
      expect: [ISOLATION, SESSION],
    },
    {
      id: 'M1',
      name: '성공할 때 모드 줄을 찍지 않는다',
      edits: [
        { file: W, from: 'echo "예행 기동 모드: $(login_mode)" # session', to: 'true # session' },
      ],
      expect: [MODE],
    },
    {
      id: 'M2',
      name: 'MCP 로그인 길 "켬" 줄을 못 읽는다(session 이 모름으로)',
      edits: [{ file: W, from: 'then echo session; return; fi', to: 'then :; fi' }],
      expect: [MODE, SESSION],
    },
    {
      id: 'F1',
      name: 'REST 기동 실패 줄을 보고도 시간 초과까지 기다린다',
      edits: [
        {
          file: W,
          from: '    fail "REST 가 뜨지 못했다(기동 로그 rest.start_failed) — /health 가 오지 않는다"\n',
          to: '    :\n',
        },
      ],
      expect: [REST],
    },
    {
      id: 'H1',
      name: 'ecosystem 대신 부르는 쪽 셸의 HUB_HOST 를 쓴다',
      edits: [
        {
          file: W,
          from: '{ IFS= read -r HOST; IFS= read -r ECO_DATA; } <<< "$ECO_OUT"',
          to: '{ IFS= read -r _H; IFS= read -r ECO_DATA; } <<< "$ECO_OUT"; HOST="${HUB_HOST:-}"',
        },
      ],
      expect: [ECO, SESSION],
    },
    {
      id: 'H2',
      name: '부르는 쪽 셸의 HUB_HOST 를 지우지 않는다(ecosystem 이 없을 때 새어 든다)',
      edits: [
        {
          file: W,
          from: '  unset HUB_TOKEN HUB_HOST HUB_DATA_DIR\n',
          to: '  unset HUB_TOKEN HUB_DATA_DIR\n',
        },
      ],
      expect: [ISOLATION],
    },
    {
      id: 'D1',
      name: '부르는 쪽 셸의 HUB_DATA_DIR 를 지우지 않는다',
      edits: [
        {
          file: W,
          from: '  unset HUB_TOKEN HUB_HOST HUB_DATA_DIR\n',
          to: '  unset HUB_TOKEN HUB_HOST\n',
        },
      ],
      expect: [ISOLATION],
    },
    {
      id: 'W1',
      name: 'WARM_ENV_DIR 를 무시하고 띄우는 폴더의 ecosystem 만 읽는다(의존성 배포의 옆 폴더엔 .env 가 없다)',
      edits: [{ file: W, from: 'ENV_DIR="${WARM_ENV_DIR:-$DIR}"', to: 'ENV_DIR="$DIR"' }],
      expect: [ECO, SESSION],
    },
    {
      id: 'C1',
      name: '확인 curl 의 CA 첫 후보(띄우는 폴더 옆)를 뺀다 — 스크립트 자리만 보던 예전 길(worktree 에서 실행 폴더를 띄우면 시간 초과)',
      edits: [
        {
          file: W,
          from: '  CAS=("$(cd "$DIR/.." && pwd)/mcphub-tls/ca.pem")\n',
          to: '  CAS=("$(cd "$(dirname "$0")/../.." && pwd)/mcphub-tls/ca.pem")\n',
        },
      ],
      expect: [/^⑪ /],
    },
    {
      id: 'C2',
      name: '확인 curl 의 CA 둘째 후보(이 스크립트 저장소 옆)를 뺀다 — 묶은 판이 묶은 소스 자리의 인증서로 뜨면 https 확인을 못 한다',
      edits: [{ file: W, from: '  [ "$CA_OLD" = "${CAS[0]}" ] || CAS+=("$CA_OLD")\n', to: '' }],
      expect: [/^⑪-b /],
    },
    {
      id: 'E1',
      name: 'deploy-live 가 첫 예행 기동에 실행 폴더 env(WARM_ENV_DIR)를 주지 않는다',
      edits: [
        {
          file: D,
          from: 'WARM_OUT=$(WARM_ENV_DIR="$LIVE" bash "$REPO/scripts/warm-boot.sh" "$WARM_DIR"',
          to: 'WARM_OUT=$(bash "$REPO/scripts/warm-boot.sh" "$WARM_DIR"',
        },
      ],
      expect: [WIRING],
    },
    {
      id: 'E2',
      name: 'deploy-live 재기동 줄에서 예행 모드를 뺀다',
      edits: [{ file: D, from: ' · 예행 모드 ${WARM_MODE:-모름}', to: '' }],
      expect: [WIRING],
    },
  ],
} satisfies MutationBundle;
