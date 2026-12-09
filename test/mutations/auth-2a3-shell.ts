// 사람 로그인 2a-3 ③ — 셸 쓰기 강제(src/auth/shell-auth.ts gateShellWrite · principal.ts shellAuthOf ops · login-guide.ts · 리포트 #2484 · Q2).
// 지키는 것: 로그인 모드 session + 계정 ≥ 1 이면 script · device · ops(허브 PC 직접) · 맞는 큐레이터 키만 · none · other = 401 login_required ·
//   invalid = 401 invalid_token · 판정 실패 = 503 · 계정 0개 · off = 기록만 · 거절도 센다 · 본문 = 할 일 · 표의 shell_token 은 실제로 막는다.
// 시험 = test/auth-2a3-shell.test.ts · test/access-gate.test.ts. 돌리기 = npm run mutate -- auth-2a3-shell
import type { MutationBundle } from './types';

const SHELL = 'src/auth/shell-auth.ts';
const PRIN = 'src/auth/principal.ts';
const GUIDE = 'src/auth/login-guide.ts';
const MACH = 'src/api/routes/machines.ts';
const T = ['test/auth-2a3-shell.test.ts'];

export default {
  about: '2a-3 셸 쓰기 강제 — 갈래 · 운영 토큰 · 큐레이터 키 · 503 · 모드 · 계정 0개 · 본문 · 거절도 셈(리포트 #2484)',
  tests: T,
  mutations: [
    {
      id: 'SH1',
      name: '머리 없음(none)도 받는다',
      edits: [{ file: SHELL, from: "  if (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops') return null;", to: "  if (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops' || a.kind === 'none') return null;" }],
      expect: [/계정이 생기면 머리 없음 = 401/],
    },
    {
      id: 'SH2',
      name: '허브 꼴 아닌 Bearer(other · 옛 큐레이터 키 자리)를 받는다 — 아무 Bearer 나 실으면 지나간다',
      // 11-23 3단계 ② B: 맞는 큐레이터 키 받기 줄을 걷어 받는 갈래 줄로(뜻 그대로) · 옛 SH3(HUB_TOKEN 꺼짐이면 other 받기)는 그 판정이 없어져 걷음
      edits: [
        {
          file: SHELL,
          from: "  if (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops') return null;",
          to: "  if (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops' || a.kind === 'other') return null;",
        },
      ],
      expect: [/허브 꼴 아닌 Bearer/, /큐레이터 키/],
    },
    {
      id: 'SH4',
      name: '맞지 않는 허브 토큰을 무인증 글(login_required)로',
      edits: [{ file: SHELL, from: "  return a.kind === 'invalid' ? { status: 401, body: shellInvalidTokenBody() } : { status: 401, body: shellLoginRequiredBody() };", to: '  return { status: 401, body: shellLoginRequiredBody() };' }],
      expect: [/거절 — 허브 꼴 아닌 Bearer/],
    },
    {
      id: 'SH5',
      name: '판정 실패를 401 로(감싸기가 명령을 죽인다)',
      edits: [{ file: SHELL, from: "  if (a.kind === 'invalid' && a.reason === 'check_failed')\n", to: "  if (a.kind === 'invalid' && a.reason === 'never')\n" }],
      expect: [/판정 실패\(DB\) = 503/],
    },
    {
      id: 'SH6',
      name: '계정 0개 허브도 막는다',
      edits: [{ file: SHELL, from: '    if (accountCount() === 0) return null;', to: '    if (accountCount() < 0) return null;' }],
      expect: [/계정 0개 허브는 지금과 같다/],
    },
    {
      id: 'SH7',
      name: '로그인 모드 off 에도 막는다',
      edits: [{ file: SHELL, from: "  if (mode === 'off') return null;\n  if (mode === 'https_required') {", to: "  if (mode === 'https_required') {" }],
      expect: [/로그인 모드 off 엔 문이 없다/],
    },
    {
      id: 'SH8',
      name: '운영 토큰을 허브 PC 밖(LAN · 프록시 경유)에서도 받는다',
      edits: [{ file: PRIN, from: '  if (hubPcDirect(req) && opsTokenOk(token)) return { kind: \'ops\' };', to: "  if (opsTokenOk(token)) return { kind: 'ops' };" }],
      expect: [/허브 PC 밖의 운영 토큰/],
    },
    {
      id: 'SH9',
      name: '운영 토큰 머리(x-hub-ops-token)를 안 본다 — 허브 PC 의 이미지 올리기가 401',
      edits: [{ file: PRIN, from: "  if (raw === undefined) return hubPcDirect(req) && opsTokenOk(req.headers[OPS_HEADER]) ? { kind: 'ops' } : { kind: 'none' };", to: "  if (raw === undefined) return { kind: 'none' };" }],
      expect: [/받는 것 — 스크립트 토큰 · 기기 토큰/],
    },
    {
      id: 'SH10',
      name: '거절한 요청은 세지 않는다(문을 기록 앞에)',
      edits: [{ file: SHELL, from: '  const a = noteShellAuth(req, route, now);\n  const r = shellRefusal(a, req, mode);', to: '  const a = shellAuthOf(req, now);\n  const r = shellRefusal(a, req, mode);\n  if (!r) noteShellAuth(req, route, now);' }],
      expect: [/거절도 shell_auth_daily 에 센다|거절도 센다/],
    },
    {
      id: 'SH11',
      name: '본문에 할 일(스크립트 토큰 길)이 없다',
      edits: [{ file: GUIDE, from: ' 로그인한 이 기기의 에이전트가 issue_script_token 으로 받은 ~/.claude/hub-script-token 을 머리 Authorization: Bearer 로 싣는다(허브 여럿에 붙은 기기에 나중에 더한 허브 = ~/.claude/mcphub-ca.d/<이름표>.script-token · 짝지은 기기 = ~/.claude/mcphub-device-token · 허브 PC = 운영 토큰 머리).', to: '' }],
      expect: [/계정이 생기면 머리 없음 = 401/],
    },
    {
      id: 'SH12',
      name: '잡기 경로가 문을 안 지난다(기록도 집행도 없음)',
      edits: [{ file: MACH, from: "      const refused = gateShellWrite(req, reply, 'claims', mode); // 2a-3 ③ 셸 쓰기 문 — 기록 + 로그인 모드 허브는 토큰 필수\n      if (refused) return refused;\n", to: '' }],
      tests: [...T, 'test/access-gate.test.ts'],
      expect: [/계정이 생기면 머리 없음 = 401/, /검사를 부풀리지도 줄이지도|shell_token/],
    },
  ],
} satisfies MutationBundle;
