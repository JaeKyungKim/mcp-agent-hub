// 3차 점검 묶음 J — MCP 뼈대(리포트 #2211 뼈대-1 · 2 · 4 · 6 · 11-14): DELETE /mcp 는 지우고 닫기("Session ended" 한 번 · 진짜 값) ·
// 4000 앞단 오류 = JSON-RPC 몸 + 로거(HTML · console 스택 0) · 모르는 인자 거절 = 앞 20 + 개수 · SDK 클라이언트 4xx = 경고(409 는 error 그대로).
// 시험 = test/mcp-http-edges.test.ts(진짜 허브 프로세스 · 임시 DB) · test/unknown-args.test.ts. 돌리기 = npm run mutate -- audit3-j-mcp
// (5xx 갈래 — 라우트 안 예외 — 는 진짜 허브에서 일으킬 자리가 없어 돌연변이를 두지 않았다 · 4xx 와 같은 미들웨어 · 같은 몸 함수)
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const INDEX = 'src/index.ts';
const UNKNOWN = 'src/tools/unknown-args.ts';
const TERR = 'src/mcp/transport-errors.ts';
const T_EDGES = ['test/mcp-http-edges.test.ts'];
const T_UNKNOWN = ['test/unknown-args.test.ts'];

export default {
  about: '3차 점검 묶음 J MCP 뼈대 — DELETE 한 줄 · 앞단 오류 JSON-RPC · 모르는 인자 상한 · SDK 4xx 수준(리포트 #2211 뼈대-1 · 2 · 4 · 6)',
  tests: [...T_EDGES, ...T_UNKNOWN],
  mutations: [
    {
      id: 'S1',
      name: 'DELETE 가 닫고 지운다(옛 판 — transport_close + 빈 client_delete 두 줄)',
      edits: [
        {
          file: INDEX,
          from:
            "    cleanupSession(sessionId, 'client_delete');" + NL +
            '    try {' + NL +
            '      await t.close();' + NL +
            '    } catch (err) {' + NL +
            '      log(EV.mcp.closeError, { sid: sessionId, message: errorMessage(err) });' + NL +
            '    }' + NL,
          to:
            '    try {' + NL +
            '      await t.close();' + NL +
            '    } catch (err) {' + NL +
            '      log(EV.mcp.closeError, { sid: sessionId, message: errorMessage(err) });' + NL +
            '    }' + NL +
            "    cleanupSession(sessionId, 'client_delete');" + NL,
        },
      ],
      tests: T_EDGES,
      expect: [/뼈대-1 DELETE \/mcp/],
    },
    {
      id: 'S2',
      name: '앞단 4xx 를 Express 기본 처리기로(옛 판 — HTML · console 스택)',
      edits: [{ file: INDEX, from: '  if (status < 500) res.status(status).json(clientErrorBody(err));', to: '  if (status < 500) return void _next(err);' }],
      tests: T_EDGES,
      expect: [/뼈대-2 깨진 JSON POST/],
    },
    {
      id: 'S4',
      name: '모르는 칸 이름을 다 싣는다(옛 판 — 키 3,000 → 15만 자)',
      edits: [{ file: UNKNOWN, from: '        const shown = unknown.slice(0, UNKNOWN_SHOW).map(shortName);', to: '        const shown = unknown;' }],
      tests: T_UNKNOWN,
      expect: [/모르는 칸이 아주 많거나/],
    },
    {
      id: 'S4b',
      name: '긴 칸 이름을 안 자른다',
      edits: [
        {
          file: UNKNOWN,
          from: "  return cps.length > UNKNOWN_NAME_MAX ? `${cps.slice(0, UNKNOWN_NAME_MAX).join('')}...` : k;",
          to: '  return k;',
        },
      ],
      tests: T_UNKNOWN,
      expect: [/모르는 칸이 아주 많거나/],
    },
    {
      id: 'S6',
      name: 'SDK 의 클라이언트 4xx 도 error(옛 판)',
      edits: [{ file: TERR, from: '  return CLIENT_SIDE.test(message);', to: '  return false;' }],
      tests: T_EDGES,
      expect: [/뼈대-6 SDK 의 406/],
    },
    {
      id: 'S6b',
      name: '409 Conflict 까지 경고로 내린다(세션 조사는 error 로그부터 — 409 가 거기서 사라진다)',
      edits: [
        {
          file: TERR,
          from: 'const CLIENT_SIDE = /^(Not Acceptable|Unsupported Media Type|Parse error|Invalid Request|Bad Request):/;',
          to: 'const CLIENT_SIDE = /^(Not Acceptable|Unsupported Media Type|Parse error|Invalid Request|Bad Request|Conflict):/;',
        },
      ],
      tests: T_EDGES,
      expect: [/뼈대-6 SDK 의 406/],
    },
  ],
} satisfies MutationBundle;
