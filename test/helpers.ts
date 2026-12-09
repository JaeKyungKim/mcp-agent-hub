import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export type ToolResult = { content: { text: string }[] };
type Handler = (args: Record<string, unknown>) => Promise<ToolResult>;
type Registrar = (server: McpServer) => void;

// Duck-typed capturing MCP server for handler-level tests: run each tool registrar
// against a fake `server` that captures its handler, then use the returned map / call.
//   • handlers        — name → handler (for direct invocation or shape assertions)
//   • call(name,args) — invoke a handler and JSON-parse its text response body
// Replaces the identical fakeServer block every handler-level test file used to inline.
export function makeToolHarness(registrars: Registrar[]) {
  const handlers: Record<string, Handler> = {};
  const server = {
    registerTool(name: string, _cfg: unknown, handler: Handler) {
      handlers[name] = handler;
    },
  } as unknown as McpServer;
  for (const reg of registrars) reg(server);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    JSON.parse((await handlers[name](args)).content[0].text);
  return { handlers, call };
}
