// 사람 로그인 3단계 ② B — HUB_TOKEN → 로그인(계획 리포트 #2584 04 절 · Q2 · Q3 · 11-23): 큐레이터 툴 = 세션 로그인 갈래 허용 목록(curatorLoginOk) ·
//   목록 밖 갈래는 빠짐 · 툴마다 문 · 접근 표 curator_login ↔ 핸들러 · HUB_TOKEN 을 읽는 코드 0 · 쇼케이스 공개.
// 돌리기 = npm run mutate -- auth-stage3-curator
import type { MutationBundle } from './types';

const P = 'src/auth/principal.ts';
const CUR = 'src/tools/tech/curate.ts';
const SHOW = 'src/api/routes/showcase.ts';
const PT = ['test/principal.test.ts'];
const G = ['test/access-gate.test.ts'];
const TT = ['test/tech.test.ts'];
const API = ['test/api.test.ts'];

export default {
  about: '3단계 ② B 큐레이터 = 로그인 — 허용 목록 · 목록 밖 빠짐 · 툴마다 문 · 표 ↔ 핸들러 · HUB_TOKEN 읽기 0 · 쇼케이스 공개',
  tests: [...PT, ...G, ...TT, ...API],
  mutations: [
    {
      id: 'C1',
      name: '허용 목록을 안 본다(어떤 갈래든 큐레이터 — 친구 연결도)',
      edits: [{ file: P, from: '  return !login || CURATOR_LOGIN_KINDS.has(login.kind);', to: '  return true || !login || CURATOR_LOGIN_KINDS.has(login.kind);' }],
      tests: [...PT, ...G, ...TT],
      expect: [/목록 밖 갈래/, /curator_login 툴/, /curator-gated|curator write gate|non-login kind/],
    },
    {
      id: 'C2',
      name: '세션 로그인을 모르면 거절(시험 하네스 · 문이 보증한 세션이 막힌다)',
      edits: [{ file: P, from: '  return !login || CURATOR_LOGIN_KINDS.has(login.kind);', to: '  return !!login && CURATOR_LOGIN_KINDS.has(login.kind);' }],
      tests: PT,
      expect: [/oauth · device · script · ops · none/],
    },
    {
      id: 'C3',
      name: 'none(문이 로그인을 요구하지 않은 허브)을 목록에서 뺀다 — 루프백 · 계정 0개 허브의 큐레이터 툴이 막힌다',
      edits: [{ file: P, from: "new Set(['oauth', 'device', 'script', 'ops', 'none'])", to: "new Set(['oauth', 'device', 'script', 'ops'])" }],
      tests: PT,
      expect: [/oauth · device · script · ops · none/],
    },
    {
      id: 'C4',
      name: 'set_tech 가 큐레이터 문을 안 건다',
      edits: [
        {
          file: CUR,
          from: "    async ({ tech_key, title, summary, rationale, tradeoffs, refs, categories, supersedes, from_agent_id }, extra) => {\n      if (!curatorLoginOk(extra?.sessionId)) return err('unauthorized', curatorGateMsg(), { status: 401 });\n",
          to: '    async ({ tech_key, title, summary, rationale, tradeoffs, refs, categories, supersedes, from_agent_id }, extra) => {\n      void extra;\n',
        },
      ],
      tests: [...G, ...TT],
      expect: [/큐레이터 문\(curator_login\)을 부풀리지도/, /curator write gate/],
    },
    {
      id: 'C5',
      name: 'HUB_TOKEN 을 다시 읽는다(쇼케이스를 키로 막는다)',
      edits: [
        {
          file: SHOW,
          from: "    '/workspaces/:ws/showcase-projects',\n    async (req) => {\n",
          to: "    '/workspaces/:ws/showcase-projects',\n    async (req, reply) => {\n      if (process.env.HUB_TOKEN && req.headers.authorization !== `Bearer ${process.env.HUB_TOKEN}`) { reply.status(401); return { error: 'unauthorized' }; }\n",
        },
      ],
      tests: [...PT, ...API],
      expect: [/HUB_TOKEN 을 읽는 코드 0/, /public read/],
    },
  ],
} satisfies MutationBundle;
