// Port 4000 reads a large body only for a caller the hub knows (src/mcp/body-gate.ts · audit #3780 B-3). Real door (gateMcp), real HTTP.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import express from 'express';

import { sqlite } from '../src/db';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { gateMcp, mcpGateVerdict } from '../src/auth/mcp-gate';
import { mayBeLarge, mcpBodyParser, OPEN_BODY_BYTES } from '../src/mcp/body-gate';

let server: http.Server;
let port = 0;
let token = '';
/** What the route saw: was the body parsed? */
let parsed: boolean | null = null;

before(async () => {
  const id = newUserId();
  createOrResetOwner({ id, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  token = createDeviceToken({ userId: id, name: 'box', boundIp: '127.0.0.1' }).token;
  const app = express();
  app.use(mcpBodyParser('3mb', (req) => mcpGateVerdict(req, 'session').ok));
  app.post('/mcp', (req, res) => {
    parsed = req.body !== undefined;
    if (gateMcp(req, res, 'session', null)) res.json({ chars: JSON.stringify(req.body).length });
  });
  app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => void res.status(err.status ?? 500).json({}));
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  port = (server.address() as AddressInfo).port;
});

after(() => {
  server?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const bodyOf = (bytes: number) => Buffer.from(JSON.stringify({ pad: 'x'.repeat(bytes) }));

function post(body: Buffer, o: { known?: boolean; chunked?: boolean; encoding?: string } = {}): Promise<{ status: number; www: string | undefined }> {
  parsed = null;
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (!o.chunked) headers['content-length'] = String(body.length);
    if (o.known) headers.authorization = `Bearer ${token}`;
    if (o.encoding) headers['content-encoding'] = o.encoding;
    const req = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, www: res.headers['www-authenticate'] }));
    });
    req.on('error', reject);
    if (o.chunked) req.write(body.subarray(0, 10));
    req.end(o.chunked ? body.subarray(10) : body);
  });
}

test('a large body from an unknown caller is not parsed, and the answer is the same 401 as for a small one', async () => {
  const small = await post(bodyOf(10));
  assert.equal(small.status, 401);
  assert.equal(parsed, true, 'small bodies are read as before');
  const large = await post(bodyOf(2 * 1024 * 1024));
  assert.deepEqual(large, small);
  assert.equal(parsed, false);
});

test('an unknown caller cannot hide the size — chunked, or 64 KB of gzip that unpacks to megabytes', async () => {
  assert.equal((await post(bodyOf(2 * 1024 * 1024), { chunked: true })).status, 401);
  assert.equal(parsed, false, 'chunked');
  const bomb = gzipSync(bodyOf(2 * 1024 * 1024));
  assert.ok(bomb.length < OPEN_BODY_BYTES, 'the compressed body looks small');
  assert.equal((await post(bomb, { encoding: 'gzip' })).status, 401);
  assert.equal(parsed, false, 'gzip');
});

test('a known caller sends large bodies as before, up to the limit', async () => {
  for (const o of [{}, { chunked: true }]) assert.equal((await post(bodyOf(2 * 1024 * 1024), { known: true, ...o })).status, 200);
  assert.equal((await post(gzipSync(bodyOf(2 * 1024 * 1024)), { known: true, encoding: 'gzip' })).status, 200);
  assert.equal((await post(bodyOf(4 * 1024 * 1024), { known: true })).status, 413);
});

test('mayBeLarge — the boundary, no body, and a length that is not a number', () => {
  assert.equal(mayBeLarge({ 'content-length': String(OPEN_BODY_BYTES) }), false);
  assert.equal(mayBeLarge({ 'content-length': String(OPEN_BODY_BYTES + 1) }), true);
  assert.equal(mayBeLarge({}), false);
  assert.equal(mayBeLarge({ 'content-length': '5', 'content-encoding': 'identity' }), false);
  assert.equal(mayBeLarge({ 'content-length': 'abc' }), true);
});

test('src/index.ts uses it with the real token check, and nothing else reads bodies there', () => {
  const src = readFileSync(join(process.cwd(), 'src/index.ts'), 'utf8');
  assert.ok(src.includes('app.use(mcpBodyParser(MCP_BODY_LIMIT, (req) => mcpGateVerdict(req, MCP_LOGIN_MODE).ok));'));
  assert.doesNotMatch(src, /app\.use\(express\.json\(/);
});
