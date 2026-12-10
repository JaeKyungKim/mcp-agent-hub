// 3차 코드 점검 묶음 G1 "죽은 것 · 문서 어긋남 · 스크립트 거리"(리포트 #2211 · 11-13) — 동작이 바뀐 곳을 하나씩 되돌린다.
//   H = 쥔 잠금 확인(scripts/held-locks.sh — ID 속 \" · \\ 를 글째 읽기 · 못 읽은 잠금이 있으면 0 이 아니라 4 · 하 2.2) /
//   W = wait-inbox(간격 0 거절 · HTTPS 인데 인증서 파일 없음 = 1 · 하 8.5 · 8.7) /
//   R = run-on-machine(눈금 · 다시 시도 간격 검사 · 인증서 파일 없음 = 1 · 하 8.5 · 8.7) /
//   S = setup-hub-tls.sh(있던 NODE_EXTRA_CA_CERTS 를 덮지 않는다 — settings · 데스크톱 항목(파이썬 · node) · 허브 CA 가 든 묶음 · /pair 4xx = 7 · 하 8.5 · 8.6) /
//   P = setup-hub-tls.ps1(같은 것 — node 판 · 내장 판 · settings · /pair · Windows 에서만 도는 시험) /
//   I = init.sh(Windows 는 DB 자리의 대소문자를 가리지 않는다 · 묶음 E 남은 위험) / B = 예행 기동(ecosystem 의 HUB_DATA_DIR/tls · 묶음 E 남은 위험) /
//   M = 돌연변이 실행기(Ctrl+C 때 도는 시험 나무를 끈다 · 하 8.9) / D = 대시보드 갱신 배선(부르지 않는 flow-graph · messages · polled 모드 · 하 4.9).
//   (옛 A = GET /agents/:id/sessions — 11-16 묶음 L ⑨ 가 길째 걷어 이 돌연변이도 뺐다.)
//   손으로(JSX 라 이 실행기 밖 — dashboard-nav · main-page 와 같다): 왼쪽 에이전트 줄에 "SSE" 표를 되살리면 hub-ui/test/main-page.test.tsx
//   "에이전트 "SSE" 표가 없다" 가 빨개진다(11-13 확인).
// 돌리기 = npm run mutate -- audit3-g1(setup-hub-tls · warm-boot 시험이 길다 — 배경으로 · npm test 와 함께 돌리지 않는다)
import type { MutationBundle } from './types';

const HL = 'scripts/held-locks.sh';
const WI = 'src/agent-scripts/wait-inbox.sh';
const ROM = 'src/agent-scripts/run-on-machine.sh';
const SH = 'src/agent-scripts/setup-hub-tls.sh';
const PS = 'src/agent-scripts/setup-hub-tls.ps1';
const INIT = 'init.sh';
const WARM = 'scripts/warm-boot.sh';
const MUT = 'scripts/mutate.ts';

const T_HL = ['test/held-locks.test.ts'];
const T_AS = ['test/agent-scripts.test.ts'];
const T_MS = ['test/machine-scripts.test.ts'];
const T_TLS = ['test/setup-hub-tls.test.ts'];
const T_PAIR = ['test/setup-hub-tls-pair.test.ts'];

// 11-24 다국어 3단계: 알림이 note '<한국어>' '<영어>' 두 줄이 됐다 — 영어 줄(끝) 뒤의 exit 를 본다(뜻 그대로)
const CA_MISSING =
  '    "HTTPS hub but the hub certificate file is missing: $CA — get it (setup script) or set HUB_CA=<file>"\n  exit ';

export default {
  about:
    '3차 점검 묶음 G1 — held-locks 의 ID 이스케이프 · 셈 · 에이전트 스크립트의 종료 코드 · 간격 · setup-hub-tls 의 있던 CA · init · 예행 기동 인증서 · 실행기 Ctrl+C · 대시보드 갱신 배선',
  tests: T_HL,
  mutations: [
    // ── H: 쥔 잠금 확인 ──
    {
      id: 'H1',
      name: '글 칸을 옛 [^"]* 로 — ID 속 \\" 에서 끊겨 그 잠금을 안 센다',
      edits: [{ file: HL, from: String.raw`S='"([^"\\]|\\.)*"'`, to: `S='"[^"]*"'` }],
      expect: [/⭐ ID 속/],
    },
    {
      id: 'H2',
      name: '읽은 잠금 수와 응답의 "claimId": 수를 안 견준다(못 읽은 잠금 = 없음)',
      edits: [{ file: HL, from: 'if [ "$held" != "$keys" ]; then', to: 'if false; then' }],
      expect: [/⭐ ID 속/],
    },
    {
      id: 'H3',
      name: '에이전트 칸을 뒤 칸까지 통째로',
      edits: [
        { file: HL, from: '      agent=${rest%%\'","workspace":"\'*}', to: '      agent=$rest' },
      ],
      expect: [/⭐ ID 속/],
    },
    // ── W: wait-inbox ──
    {
      id: 'W1',
      name: '간격 0 을 받는다(쉬지 않고 허브를 친다)',
      edits: [{ file: WI, from: 'case "$INTERVAL" in *[1-9]*) ;; *) usage ;; esac', to: ':' }],
      tests: T_AS,
      expect: [/간격 0/],
    },
    {
      id: 'W2',
      name: 'HTTPS 인데 인증서 파일이 없으면 다시 3(허브 상태 확인)',
      edits: [{ file: WI, from: `${CA_MISSING}1`, to: `${CA_MISSING}3` }],
      tests: T_AS,
      expect: [/인증서 파일이 없으면 1/],
    },
    // ── R: run-on-machine ──
    {
      id: 'R1',
      name: '눈금 · 다시 시도 간격 0 을 받는다',
      edits: [{ file: ROM, from: '  case "$v" in *[1-9]*) ;; *) usage ;; esac', to: '  :' }],
      tests: T_MS,
      expect: [/눈금 · 다시 시도 간격이 0/],
    },
    {
      id: 'R2',
      name: '눈금 · 다시 시도 간격을 아예 안 본다(글자도)',
      edits: [{ file: ROM, from: 'for v in "$TICK" "$RETRY"; do', to: 'for v in; do' }],
      tests: T_MS,
      expect: [/눈금 · 다시 시도 간격이 0/],
    },
    {
      id: 'R3',
      name: 'HTTPS 인데 인증서 파일이 없으면 다시 3',
      edits: [{ file: ROM, from: `${CA_MISSING}1`, to: `${CA_MISSING}3` }],
      tests: T_MS,
      expect: [/눈금 · 다시 시도 간격이 0/],
    },
    // ── S: setup-hub-tls.sh ──
    {
      id: 'S1',
      name: 'settings 의 다른 인증서 파일을 덮는다(옛 길)',
      edits: [
        {
          file: SH,
          from: 'elif [ -n "$CUR" ] && ! same_path "$CUR" "$PEM_NATIVE"; then',
          to: 'elif false; then',
        },
      ],
      tests: T_TLS,
      expect: [/⑮ 있던 NODE_EXTRA_CA_CERTS/],
    },
    {
      id: 'S2',
      name: '허브 CA 가 든 묶음 파일을 못 알아본다(첫 장만 보던 옛 --check)',
      edits: [{ file: SH, from: `  have="$(tr -d ' \\r\\n\\t' < "$1" 2> /dev/null)"`, to: '  have=""' }],
      tests: T_TLS,
      expect: [/⑮ 있던 NODE_EXTRA_CA_CERTS/],
    },
    {
      id: 'S3',
      name: '파이썬 fix-desktop — 다른 CA 를 쥔 데스크톱 항목도 덮는다',
      edits: [{ file: SH, from: '    if cur and not same(cur):', to: '    if False:' }],
      tests: T_TLS,
      expect: [/⑮ 있던 NODE_EXTRA_CA_CERTS/],
    },
    {
      id: 'S4',
      name: 'node fix-desktop — 다른 CA 를 쥔 데스크톱 항목도 덮는다',
      edits: [{ file: SH, from: 'if(cur&&!same(cur)){kept.push(k);continue}', to: '' }],
      tests: T_TLS,
      expect: [/⑮ 있던 NODE_EXTRA_CA_CERTS/],
    },
    {
      id: 'S5',
      name: '/pair 요청 거절(4xx)도 3(못 닿음)',
      edits: [
        { file: SH, from: '  case "$CODE" in 4??) exit 7 ;; *) exit 3 ;; esac', to: '  exit 3' },
      ],
      tests: T_PAIR,
      expect: [/거절 · 틀린 번호 = 7/],
    },
    // ── P: setup-hub-tls.ps1(Windows 에서만 도는 시험) ──
    {
      id: 'P1',
      name: 'ps1 node 판 fix-desktop — 다른 CA 를 쥔 항목도 덮는다',
      edits: [{ file: PS, from: 'if(cur&&!same(cur)){kept.push(k);continue}', to: '' }],
      tests: T_TLS,
      expect: [/⑯ PowerShell 판 — 있던/],
    },
    {
      id: 'P2',
      name: 'ps1 내장 판 fix-desktop — 다른 CA 를 쥔 항목도 덮는다',
      edits: [
        {
          file: PS,
          from: '    if ($cur -and -not ($cur -is [string] -and (SamePath $cur $PemFwd))) { $kept += $e.Name; continue }',
          to: '',
        },
      ],
      tests: T_TLS,
      expect: [/⑯ PowerShell 판 — 있던/],
    },
    {
      id: 'P3',
      name: 'ps1 settings 의 다른 인증서 파일을 덮는다',
      edits: [
        {
          file: PS,
          from: '  } elseif ($cur -and -not (SamePath $cur $PemFwd)) {',
          to: '  } elseif ($false) {',
        },
      ],
      tests: T_TLS,
      expect: [/⑯ PowerShell 판 — 있던/],
    },
    {
      id: 'P4',
      name: 'ps1 /pair 요청 거절(4xx)도 3',
      edits: [
        {
          file: PS,
          from: "        if ($code -like '4??') { exit 7 } else { exit 3 }",
          to: '        exit 3',
        },
      ],
      tests: T_PAIR,
      expect: [/PowerShell -Pair — 요청을 허브가 안 받으면/],
    },
    // ── I: init.sh ──
    {
      id: 'I1',
      name: 'Windows 도 DB 자리를 글자 그대로 견준다(드라이브 글자만 달라도 3)',
      edits: [
        {
          file: INIT,
          from: `    MINGW* | MSYS* | CYGWIN*) [ "$(printf '%s' "$1" | tr 'A-Z' 'a-z')" = "$(printf '%s' "$2" | tr 'A-Z' 'a-z')" ] ;;`,
          to: '    MINGW* | MSYS* | CYGWIN*) [ "$1" = "$2" ] ;;',
        },
      ],
      tests: ['test/init-sh.test.ts'],
      expect: [/⑩-f Windows/],
    },
    // ── B: 예행 기동 ──
    {
      id: 'B1',
      name: '띄운 허브에 ecosystem 의 HUB_DATA_DIR/tls 를 안 준다(확인 curl 만)',
      edits: [
        {
          file: WARM,
          from: '  [ -z "$WARM_TLS" ] || export HUB_TLS_DIR="$(winpath "$WARM_TLS")"',
          to: '  :',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [/⑪-c/],
    },
    {
      id: 'B2',
      name: 'ecosystem 의 HUB_DATA_DIR 를 안 따른다(옛 길 — 인증서 자리를 잃는다)',
      edits: [
        {
          file: WARM,
          from: 'if [ -z "${HUB_TLS_DIR:-}" ] && [ -n "$ECO_DATA" ]; then',
          to: 'if false; then',
        },
      ],
      tests: ['test/warm-boot.test.ts'],
      expect: [/⑪-c/, /②-b/],
    },
    // ── M: 돌연변이 실행기 ──
    {
      id: 'M1',
      name: 'Ctrl+C · TERM 처리기가 도는 시험 나무를 안 끈다',
      edits: [{ file: MUT, from: '    if (RUNNING) killTree(RUNNING);\n', to: '' }],
      tests: ['test/mutate-runner.test.ts'],
      expect: [/④ Ctrl\+C/],
    },
    {
      id: 'M2',
      name: '띄운 시험 자식을 안 적는다',
      edits: [{ file: MUT, from: '    RUNNING = child.pid ?? null;\n', to: '' }],
      tests: ['test/mutate-runner.test.ts'],
      expect: [/④ Ctrl\+C/],
    },
    // ── D: 대시보드 갱신 배선 ──
    {
      id: 'D1',
      name: 'LIVE_DEPS 에 부르는 화면이 없는 flow-graph 를 되살린다',
      edits: [
        {
          file: 'hub-ui/src/live/changes.ts',
          from: "  context: ['shared_context'],\n",
          to: "  context: ['shared_context'],\n  'flow-graph': ['flow_nodes', 'flow_edges'],\n",
        },
      ],
      tests: ['hub-ui/test/live-policy.test.ts'],
      expect: [/NOT_ON_DASHBOARD/],
    },
    {
      id: 'D2',
      name: 'usePolledResource 의 live 를 다시 고를 수 있게(polled 모드)',
      edits: [
        {
          file: 'hub-ui/src/hooks/usePolledResource.ts',
          from: '    live: { workspace: string | null; tables: readonly WatchedTable[] };',
          to: '    live?: { workspace: string | null; tables: readonly WatchedTable[] };',
        },
      ],
      tests: ['hub-ui/test/live-policy.test.ts'],
      expect: [/usePolledResource 의 기본 백스톱/],
    },
  ],
} satisfies MutationBundle;
