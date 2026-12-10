// MCP serverInfo carries package.json's version (src/util/build-info.ts SERVER_INFO) — test/server-info.test.ts.
// Run = npm run mutate -- server-info
import type { MutationBundle } from './types';

export default {
  about: 'MCP serverInfo 의 판 = package.json(글자로 박지 않는다)',
  tests: ['test/server-info.test.ts'],
  mutations: [
    {
      id: 'V1',
      name: '허브 MCP 서버가 판을 다시 글자로 박는다',
      edits: [{ file: 'src/index.ts', from: '  const server = new McpServer(\n    SERVER_INFO,\n', to: "  const server = new McpServer(\n    { name: 'mcp-agent-hub', version: '1.0.0' },\n" }],
      expect: [/^MCP serverInfo 의 판/],
    },
  ],
} satisfies MutationBundle;
