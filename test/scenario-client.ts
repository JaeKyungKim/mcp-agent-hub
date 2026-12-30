// The hub's tools as an agent meets them: a real MCP client on the hub's own list of tools, with every layer around them — unknown arguments,
// the size of an answer, who may write. Not a test file; import ./setup-testdb first.
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAllTools } from '../src/tools/registry';
import { RESPONSE_SAFE_CHARS } from '../src/tools/response-budget';

export type Json = any;
export interface Answer {
  facts: Json;
  /** the texts and pictures behind the facts */
  texts: string[];
  images: Buffer[];
  isError: boolean;
}

export async function connect(): Promise<Client> {
  const server = new McpServer({ name: 'hub', version: '1' }, { capabilities: { logging: {} } });
  registerAllTools(server);
  const c = new Client({ name: 'an-agent', version: '1' });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await server.connect(there);
  await c.connect(here);
  return c;
}

/** An agent's calls in one workspace. `good` and `bad` say what the answer has to be. */
export function callsIn(ws: string) {
  let client: Client;
  const call = async (name: string, args: Json, from = client): Promise<Answer> => {
    const r = (await from.callTool({ name, arguments: { workspace: ws, ...args } })) as { content: { type: string; text: string; data: string; mimeType: string }[]; isError?: boolean };
    const texts = r.content.filter((c) => c.type === 'text').map((c) => c.text);
    const images = r.content.filter((c) => c.type === 'image');
    assert.ok(images.every((c) => c.mimeType === 'image/png'));
    assert.ok(texts.reduce((n, t) => n + t.length, 0) <= RESPONSE_SAFE_CHARS, `${name} answers more than fits`);
    return { facts: JSON.parse(texts[0]), texts: texts.slice(1), images: images.map((c) => Buffer.from(c.data, 'base64')), isError: r.isError === true };
  };
  return {
    open: async () => void (client = await connect()),
    close: () => client.close(),
    call,
    good: async (name: string, args: Json): Promise<Answer> => {
      const r = await call(name, args);
      assert.equal(r.isError, false, JSON.stringify(r.facts).slice(0, 600));
      return r;
    },
    bad: async (name: string, args: Json): Promise<Json> => {
      const r = await call(name, args);
      assert.equal(r.isError, true, 'it was not refused');
      return r.facts;
    },
  };
}
