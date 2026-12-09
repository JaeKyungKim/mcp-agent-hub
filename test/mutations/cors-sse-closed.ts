// G3 CORS 제거 · G7 4000 GET /sse 닫기(REST 잠그기 · 10-26)
// 옮김: 세션 임시 폴더의 mutate-g3g7.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- cors-sse-closed
import type { MutationBundle } from './types';

export default {
  about: 'G3 CORS 제거 · G7 4000 GET /sse 닫기(REST 잠그기 · 10-26)',
  tests: ['test/req-log.test.ts', 'test/access-gate.test.ts'],
  mutations: [
    {
      id: 'M1',
      // 10-28 `@fastify/cors` 의존성을 뺐다 — 패키지 없이 옛 플러그인이 하던 것(모든 응답에 허용 출처 * · 사전 요청 204)을 손으로 되살린다
      name: 'CORS origin * 를 되살림(허용 헤더 · 사전 요청 응답)',
      edits: [
        {
          file: 'src/api/index.ts',
          from: '  // CORS 는 걸지 않는다(2026-10-26',
          to: "  app.addHook('onRequest', async (req, reply) => {\n    reply.header('access-control-allow-origin', '*');\n    if (req.method === 'OPTIONS') return reply.header('access-control-allow-methods', 'GET,HEAD,PUT,PATCH,POST,DELETE').code(204).send();\n  });\n  // CORS 는 걸지 않는다(2026-10-26",
        },
      ],
      tests: ['test/req-log.test.ts'],
      expect: [/^G3 /],
    },
    {
      id: 'M2',
      name: '4000 GET /sse 를 표와 함께 되살림',
      edits: [
        {
          file: 'src/index.ts',
          from: '// ─── 옛 에이전트용 GET /sse — 닫았다',
          to: "app.get('/sse', (_req: Request, res: Response) => { res.status(204).end(); });\n// ─── 옛 에이전트용 GET /sse — 닫았다",
        },
        {
          file: 'src/auth/access.ts',
          from: "  'GET /health': pub,\n  // 'GET /sse'",
          to: "  'GET /health': pub,\n  'GET /sse': pub,\n  // 'GET /sse'",
        },
      ],
      tests: ['test/access-gate.test.ts'],
      expect: [/4000 express/],
    },
  ],
} satisfies MutationBundle;
