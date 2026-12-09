// 3차 점검 묶음 J — 인증(리포트 #2211 인증-1 · 2 · 11-14): 4000 /health 도 4001 과 같은 축소(LAN = {status, tls}) · 503 에 원문 오류 없음 ·
// 로그인 확인은 주소마다 하나(동시에 쏟아 늦춤을 앞지르지 못하게 · 허브 PC 직접 면제).
// 시험 = test/mcp-health.test.ts · test/auth-gate.test.ts. 4001 쪽 판정(src/auth/health-view.ts)은 auth-gate 묶음 G22 ~ G24 가 본다.
// 돌리기 = npm run mutate -- audit3-j-auth
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const HEALTH = 'src/mcp/health.ts';
const INDEX = 'src/index.ts';
const SLOW = 'src/auth/slowdown.ts';
const LOGIN = 'src/auth/login.ts';
const T_HEALTH = ['test/mcp-health.test.ts'];
const T_LOGIN = ['test/auth-gate.test.ts'];

export default {
  about: '3차 점검 묶음 J 인증 — 4000 /health 축소 · 503 원문 오류 없음 · 주소마다 로그인 확인 하나(리포트 #2211 인증-1 · 2)',
  tests: [...T_HEALTH, ...T_LOGIN],
  mutations: [
    {
      id: 'A1',
      name: '4000 /health 가 LAN 에도 전부(옛 판 — commit · dirty · 툴 · 에이전트 수)',
      edits: [{ file: HEALTH, from: "  if (!full) return { status: 200, body: { status: 'ok', tls } };" + NL, to: '' }],
      tests: T_HEALTH,
      expect: [/계정이 생기면 LAN · 프록시 경유/],
    },
    {
      id: 'A1b',
      name: '503 몸에 원문 오류(옛 판)',
      edits: [
        {
          file: HEALTH,
          from: "    return { status: 503, body: full ? { status: 'degraded', version: BUILD.version } : { status: 'degraded', tls } };",
          to: "    return { status: 503, body: { status: 'degraded', version: BUILD.version, error: errorMessage(e) } };",
        },
      ],
      tests: T_HEALTH,
      expect: [/DB 를 못 읽으면 503/],
    },
    {
      id: 'A1c',
      name: 'index.ts 가 로그인 모드를 넘기지 않는다(늘 off — 줄이지 않는다)',
      edits: [
        {
          file: INDEX,
          from: '  const r = mcpHealth(req, MCP_LOGIN_MODE, { tools: TOOL_NAMES, startedAtMs: SERVER_START });',
          to: "  const r = mcpHealth(req, 'off', { tools: TOOL_NAMES, startedAtMs: SERVER_START });",
        },
      ],
      tests: T_HEALTH,
      expect: [/index\.ts 의 4000 \/health/],
    },
    {
      id: 'A2',
      name: '같은 주소의 확인이 도는 중에도 받는다(옛 판 — 동시에 보낸 N 개를 모두 확인)',
      edits: [{ file: SLOW, from: '    if (this.busy.has(key)) return false;' + NL, to: '' }],
      tests: T_LOGIN,
      expect: [/같은 주소에서 동시에 온 로그인/],
    },
    {
      id: 'A2b',
      name: '확인이 끝나도 진행 중 표시를 안 지운다(그 주소는 영영 429)',
      edits: [{ file: LOGIN, from: '    authSlowdown.end(ip, exempt);', to: '    void 0;' }],
      tests: T_LOGIN,
      expect: [/같은 주소에서 동시에 온 로그인/],
    },
    {
      id: 'A2c',
      name: '허브 PC 직접도 진행 중 하나로 묶는다(면제 빠짐)',
      edits: [
        {
          file: SLOW,
          from: '  begin(key: string, exempt: boolean): boolean {' + NL + '    if (exempt) return true;' + NL,
          to: '  begin(key: string, exempt: boolean): boolean {' + NL,
        },
      ],
      tests: T_LOGIN,
      expect: [/같은 주소에서 동시에 온 로그인/],
    },
  ],
} satisfies MutationBundle;
