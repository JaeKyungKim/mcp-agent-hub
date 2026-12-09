// C1 툴 정의 나눔(registry 가 한 번 만들어 세션끼리 나눈다 · 툴 파일이 server 를 쥐지 않는다)
// 옮김: 세션 임시 폴더의 mutate-c1.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- shared-tool-defs
import type { MutationBundle } from './types';

export default {
  about:
    'C1 툴 정의 나눔(registry 가 한 번 만들어 세션끼리 나눈다 · 툴 파일이 server 를 쥐지 않는다)',
  tests: ['test/shared-tool-defs.test.ts'],
  mutations: [
    {
      id: 'M1',
      name: '세션마다 등록하던 옛 길로 되돌림',
      edits: [
        {
          file: 'src/tools/registry.ts',
          from: 'const lang = hubLang();\n  const defs = (sharedDefs[lang] ??= buildToolDefs(lang));\n  for (const [name, config, handler] of defs)\n    server.registerTool(name, config as never, handler as never);',
          to: 'const guarded = withResponseBudget(withStrictArgs(server));\n  for (const register of TOOL_REGISTRARS) register(guarded);',
        },
      ],
      expect: [/^①/],
    },
    {
      id: 'M2',
      name: '툴 파일이 server 를 쥠',
      edits: [
        {
          file: 'src/tools/delete-agent.ts',
          from: '  server.registerTool(\n',
          to: '  void server.server;\n  server.registerTool(\n',
        },
      ],
      expect: [/^③/],
    },
  ],
} satisfies MutationBundle;
