// A LAN hub on plain HTTP (login mode https_required) that has accounts is closed at every door — src/auth/mode.ts closedForHttps.
// Guards: the REST gate, /mcp, shell writes and the read routes all answer 401 https_required with the same body · no token is honoured
//   over plain HTTP · a hub without accounts stays open (as before) · a loopback-only hub (off) has no door · the refusals do not raise
//   "blocked connection" notices (the cause is the missing certificate, not a missing login) · /mcp sends no OAuth resource metadata.
// Before (audit #3780 M7) only the REST gate closed: a hub that lost its certificates looked locked in the dashboard while /mcp stayed open.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-https-closed-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { AUTH_START_HEADER, gateMcp, mcpGateVerdict } from '../src/auth/mcp-gate';
import { closedForHttps } from '../src/auth/mode';
import { originOf } from '../src/auth/oauth/router';
import { createOrResetOwner, newUserId } from '../src/auth/users';

const LAN = '192.168.0.51';
type FakeReq = Parameters<typeof mcpGateVerdict>[0];
const mcpReq = (headers: Record<string, string> = {}, method = 'POST'): FakeReq => ({ headers, method, socket: { remoteAddress: LAN } }) as unknown as FakeReq;
const verdictOf = (v: ReturnType<typeof mcpGateVerdict>) => (v.ok ? `passed ${v.auth.kind}` : `${v.status} ${v.reason}`);
/** One route per door: a session route (REST gate), a read route, a shell write */
const DOORS = [
  { door: 'rest', method: 'GET' as const, url: '/messages?workspace=w' },
  { door: 'read', method: 'GET' as const, url: '/machines' },
  { door: 'shell', method: 'POST' as const, url: '/machines/nobox/claims' },
];
const blockedNotices = () => sqlite.prepare("SELECT COUNT(*) FROM hub_notices WHERE kind = 'blocked_conn'").pluck().get() as number;

let plain: FastifyInstance;
let off: FastifyInstance;
let server: http.Server;
let base = '';

const hit = (app: FastifyInstance, d: (typeof DOORS)[number], headers: Record<string, string> = {}, ip = LAN) =>
  app.inject({
    method: d.method,
    url: d.url,
    remoteAddress: ip,
    headers: { 'content-type': 'application/json', ...headers },
    payload: d.method === 'GET' ? undefined : '{}',
  });

before(async () => {
  plain = await buildApiApp({ loginMode: 'https_required', hostPolicy: null });
  off = await buildApiApp({ loginMode: 'off', hostPolicy: null });
  await plain.ready();
  await off.ready();
  const app = express();
  app.use('/mcp', (rq, rs) => {
    const auth = gateMcp(rq, rs, 'https_required', originOf(rq, 'http'));
    if (auth) rs.json({ passed: auth.kind });
  });
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await plain?.close();
  await off?.close();
  server?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('closed for HTTPS', () => {
  test('① the verdict — only https_required with accounts', () => {
    assert.equal(closedForHttps('https_required', 1), true);
    assert.equal(closedForHttps('https_required', 0), false);
    assert.equal(closedForHttps('session', 3), false);
    assert.equal(closedForHttps('off', 3), false);
  });

  test('② no accounts — every door is open as before', async () => {
    assert.equal(verdictOf(mcpGateVerdict(mcpReq(), 'https_required')), 'passed none');
    for (const d of DOORS) assert.notEqual((await hit(plain, d)).statusCode, 401, d.door);
  });

  test('③ with an account — REST, read and shell doors answer 401 https_required with one body · no blocked-connection notice', async () => {
    createOrResetOwner({ id: newUserId(), login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    const before = blockedNotices();
    const bodies = new Set<string>();
    for (const d of DOORS) {
      const r = await hit(plain, d);
      assert.equal(r.statusCode, 401, d.door);
      const b = r.json() as { error: string; message: string };
      assert.equal(b.error, 'https_required', d.door);
      assert.ok(b.message.length > 0, d.door);
      bodies.add(b.message);
    }
    assert.equal(bodies.size, 1, 'one text for every door');
    // a token does not open a door over plain HTTP either
    for (const d of DOORS) assert.equal((await hit(plain, d, { authorization: 'Bearer hubst_x' })).statusCode, 401, `${d.door} with a token`);
    assert.equal(blockedNotices(), before, 'no blocked-connection notice — the cause is the certificate');
  });

  test('④ with an account — /mcp refuses every request, token or not', async () => {
    const heads: Array<Record<string, string>> = [{}, { authorization: 'Bearer junk' }, { [AUTH_START_HEADER]: 'oauth' }];
    for (const h of heads)
      for (const m of ['POST', 'GET', 'DELETE']) assert.equal(verdictOf(mcpGateVerdict(mcpReq(h, m), 'https_required')), '401 https_required', `${m} ${JSON.stringify(h)}`);
    const r = await fetch(base + '/mcp', { method: 'POST' });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('www-authenticate'), 'Bearer', 'no OAuth resource metadata — there is no login to start over plain HTTP');
    const b = (await r.json()) as { error: string; error_description: string };
    assert.equal(b.error, 'https_required');
    const rest = (await hit(plain, DOORS[0])).json() as { message: string };
    assert.equal(b.error_description, rest.message, 'the same text as the REST gate');
  });

  test('⑤ loopback-only hub (off) has no door, accounts or not', async () => {
    assert.equal(verdictOf(mcpGateVerdict(mcpReq(), 'off')), 'passed none');
    for (const d of DOORS) assert.notEqual((await hit(off, d, {}, '127.0.0.1')).statusCode, 401, d.door);
  });
});
