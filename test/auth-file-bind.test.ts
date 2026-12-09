// 2a-2 ④ 파일 1회용 주소 = 로그인에 묶기(docs/DESIGN-auth-2a-2.md 7 절 · src/files/store.ts 머리 · src/tools/files.ts issuedLogin)
// — 줄 때 그 세션의 로그인(가족 · 기기 토큰)을 적고, 쓸 때(이어받기 포함) 그 로그인이 끝났으면 **만료된 주소와 같은 응답**으로 거절한다
// (까닭 login_ended 는 로그에만). 인증 없음 · 운영 · 세션 없는 부름은 묶지 않는다(지금과 같다). 받는 쪽 주소는 안 묶는다(S4).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';

const FILES_DIR = mkdtempSync(join(tmpdir(), 'hub-files-bind-'));
process.env.HUB_FILES_DIR = FILES_DIR;

import { db, sqlite } from '../src/db';
import { agents, hubFileTokens, projects, workspaces } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness, type ToolResult } from './helpers';
import * as fileTools from '../src/tools/files';
import { consumeToken, createDownloadToken, createFileUpload, filesConfig, getFile, hashToken, latestVersion } from '../src/files/store';
import { forgetSessionAuth, loginRefOf, sessionAuthFrom, setSessionAuth } from '../src/mcp/session-auth';
import { endFamily, saveClient, startFamily } from '../src/auth/oauth/store';
import { createDeviceToken, revokeDeviceToken } from '../src/auth/oauth/devices';
import type { McpAuth } from '../src/auth/mcp-gate';
import { setLogSinksForTest } from '../src/util/log';

const WS = 'bind-ws';
const A = 'bind-a';

const { handlers } = makeToolHarness([
  fileTools.registerRequestFileUpload,
  fileTools.registerRequestFileUpdate,
  fileTools.registerRequestFileDownload,
]);
/** 세션 id 를 실어 부른다 — SDK 가 실제로 주는 `extra.sessionId` 자리(없으면 세션 없는 부름) */
const callIn = async (sid: string | undefined, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, sid ? { sessionId: sid } : undefined)).content[0].text,
  );

let app: FastifyInstance;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const tokenOf = (url: string) => url.split('/').pop() as string;
const put = (token: string, payload: Buffer) =>
  app.inject({ method: 'PUT', url: `/files/upload/${token}`, headers: { 'content-type': 'application/octet-stream' }, payload });
const get = (token: string, range?: string) =>
  app.inject({ method: 'GET', url: `/files/download/${token}`, headers: range ? { range } : {} });
const tokenRow = (token: string) => db.select().from(hubFileTokens).where(eq(hubFileTokens.tokenHash, hashToken(token))).get();

/** 흐름을 붙잡는다 — warn 이상은 err 로 간다 */
function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => void lines.push(l), err: (l) => void lines.push(l) });
  return { lines, restore };
}

let seq = 0;
function family() {
  const now = new Date();
  const c = saveClient({ clientId: `cli_bind_${++seq}`, clientName: 'claude-code (mcp-agent-hub)', redirectUris: ['http://localhost:51771/callback'] }, now);
  assert.ok(c, '셋업: 클라이언트가 저장돼야 한다');
  return startFamily({ userId: 'u_owner', clientId: c.clientId, ip: '10.0.0.5' }, now).family;
}
function session(auth: McpAuth, ip = '10.0.0.5', hubPc = false): string {
  const sid = `s-bind-${++seq}`;
  setSessionAuth(sid, sessionAuthFrom(auth, ip, hubPc));
  return sid;
}
const oauthAuth = (f: { id: string; clientId: string }): McpAuth => ({
  kind: 'oauth',
  familyId: f.id,
  userId: 'u_owner',
  clientId: f.clientId,
  expiresAt: Date.now() + 3600_000,
});

/** 묶이지 않은 ready 판 하나(받기 시험의 준비) */
async function readyFile(bytes = 4096) {
  const buf = randomBytes(bytes);
  const up = await callIn(undefined, 'request_file_upload', {
    workspace: WS,
    name: `ready-${++seq}.bin`,
    scope: 'workspace',
    from_agent_id: A,
    size: buf.length,
    sha256: sha(buf),
  });
  assert.ok(up.upload_url, JSON.stringify(up));
  const res = await put(tokenOf(up.upload_url), buf);
  assert.equal(res.statusCode, 200, res.body);
  return { fileId: up.file_id as string, buf };
}

/** 진짜로 만료된 주소의 응답(비교 기준) — 5분 TTL 보다 오래전에 만든 주소 */
async function expiredUploadReply() {
  const cfg = filesConfig();
  const { token } = createFileUpload({ workspace: WS, name: 'old.bin', scope: 'workspace', by: A }, cfg, Date.now() - cfg.tokenTtlMs - 60_000);
  return put(token, Buffer.from('x'));
}
async function expiredDownloadReply(fileId: string) {
  const cfg = filesConfig();
  const v = latestVersion(fileId);
  assert.ok(v, '셋업: ready 판');
  const { token } = createDownloadToken(v, A, cfg, Date.now() - cfg.tokenTtlMs - 60_000);
  return get(token);
}

before(async () => {
  const iso = new Date().toISOString();
  sqlite
    .prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_owner', 'owner', 'x', 'y', ?, ?)")
    .run(iso, iso);
  db.insert(workspaces).values({ id: WS, name: 'bind' }).onConflictDoNothing().run();
  db.insert(projects).values({ id: 'bind-p', workspaceId: WS, name: 'p' }).onConflictDoNothing().run();
  db.insert(agents).values({ id: A, projectId: 'bind-p', workspaceId: WS, status: 'online' }).onConflictDoNothing().run();
  app = await buildApiApp();
});
after(async () => {
  await app.close();
  rmSync(FILES_DIR, { recursive: true, force: true });
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('줄 때 — 세션의 로그인을 적는다', () => {
  test('loginRefOf — OAuth · 스크립트 = 가족 · 기기 = 그 토큰 · 인증 없음 · 운영 · 세션 없음 = 둘 다 없음', () => {
    const f = { id: 'fam_x', clientId: 'cli_x' };
    assert.deepEqual(loginRefOf(sessionAuthFrom(oauthAuth(f), '10.0.0.5')), { familyId: 'fam_x', deviceTokenId: null });
    assert.deepEqual(
      loginRefOf(
        sessionAuthFrom({ kind: 'script', tokenId: 'st_1', familyId: 'fam_y', userId: 'u', clientId: 'c', endsAt: 0, issuedIp: null }, '10.0.0.5'),
      ),
      { familyId: 'fam_y', deviceTokenId: null },
    );
    assert.deepEqual(loginRefOf(sessionAuthFrom({ kind: 'device', tokenId: 'dvt_1', userId: 'u', name: 'rig' }, '10.0.0.5')), {
      familyId: null,
      deviceTokenId: 'dvt_1',
    });
    assert.deepEqual(loginRefOf(sessionAuthFrom({ kind: 'none' }, '10.0.0.5')), { familyId: null, deviceTokenId: null });
    assert.deepEqual(loginRefOf(sessionAuthFrom({ kind: 'ops' }, '127.0.0.1', true)), { familyId: null, deviceTokenId: null });
    assert.deepEqual(loginRefOf(undefined), { familyId: null, deviceTokenId: null });
  });

  test('⭐ OAuth 세션이 받은 올리기 주소 = 그 가족에 묶인다 → 가족이 살아 있으면 올리기 200', async () => {
    const fam = family();
    const sid = session(oauthAuth(fam));
    const buf = randomBytes(256);
    const up = await callIn(sid, 'request_file_upload', { workspace: WS, name: 'o.bin', scope: 'workspace', from_agent_id: A, size: buf.length, sha256: sha(buf) });
    const row = tokenRow(tokenOf(up.upload_url));
    assert.equal(row?.familyId, fam.id, '가족이 적혀야 한다');
    assert.equal(row?.deviceTokenId, null);
    const res = await put(tokenOf(up.upload_url), buf);
    assert.equal(res.statusCode, 200, res.body);
    forgetSessionAuth(sid);
  });

  test('스크립트 토큰 세션 = 그 가족 · 새 판(request_file_update)도 묶인다', async () => {
    const { fileId } = await readyFile(64);
    const fam = family();
    const sid = session({ kind: 'script', tokenId: 'st_bind', familyId: fam.id, userId: 'u_owner', clientId: fam.clientId, endsAt: Date.now() + 3600_000, issuedIp: '10.0.0.5' });
    const up = await callIn(sid, 'request_file_update', { workspace: WS, file_id: fileId, base_version: 1, from_agent_id: A });
    assert.ok(up.upload_url, JSON.stringify(up));
    const row = tokenRow(tokenOf(up.upload_url));
    assert.equal(row?.familyId, fam.id);
    assert.equal(row?.deviceTokenId, null);
  });

  test('인증 없는 세션 · 운영 세션 · 세션 없는 부름 = 묶지 않는다(지금과 같다)', async () => {
    for (const sid of [session({ kind: 'none' }, '10.0.0.6'), session({ kind: 'ops' }, '127.0.0.1', true), undefined]) {
      const buf = randomBytes(32);
      const up = await callIn(sid, 'request_file_upload', { workspace: WS, name: 'n.bin', scope: 'workspace', from_agent_id: A, size: buf.length, sha256: sha(buf) });
      const row = tokenRow(tokenOf(up.upload_url));
      assert.equal(row?.familyId, null, `묶지 않는다(${sid ?? '세션 없음'})`);
      assert.equal(row?.deviceTokenId, null);
      assert.equal((await put(tokenOf(up.upload_url), buf)).statusCode, 200);
    }
  });
});

describe('쓸 때 — 로그인이 끝났으면 만료와 같은 응답', () => {
  test('⭐ 가족이 끝나면 이미 나간 올리기 주소도 거절 — 만료된 주소와 같은 응답 · 쓴 표시 없음 · 까닭 login_ended 는 로그에만', async () => {
    const fam = family();
    const sid = session(oauthAuth(fam));
    const buf = randomBytes(128);
    const up = await callIn(sid, 'request_file_upload', { workspace: WS, name: 'e.bin', scope: 'workspace', from_agent_id: A, size: buf.length, sha256: sha(buf) });
    const token = tokenOf(up.upload_url);
    assert.ok(endFamily(fam.id, 'test'), '셋업: 가족 끝');
    const cap = captureLogs();
    let mine;
    let expired;
    try {
      mine = await put(token, buf);
      expired = await expiredUploadReply();
    } finally {
      cap.restore();
    }
    assert.equal(mine.statusCode, 410);
    assert.equal(mine.statusCode, expired.statusCode, '상태가 만료와 같다');
    assert.deepEqual(mine.json(), expired.json(), '본문이 만료와 같다(클라이언트에겐 "툴을 다시")');
    assert.equal(tokenRow(token)?.usedAt, null, '거절은 쓴 표시를 안 찍는다');
    const why = cap.lines.filter((l) => l.includes('upload refused:') && l.includes('login_ended'));
    assert.equal(why.length, 1, `까닭 줄 하나(${cap.lines.join(' | ')})`);
    assert.ok(why[0].includes(up.file_id), '그 파일 id');
    assert.equal(cap.lines.filter((l) => l.includes('upload refused:')).length, 1, '진짜 만료는 줄이 없다(예전 그대로)');
    const direct = consumeToken(token, 'upload');
    assert.equal(direct.ok, false);
    assert.equal(!direct.ok && direct.why, 'login_ended');
    assert.equal(!direct.ok && direct.error, 'token_expired');
  });

  test('⭐ 기기 토큰 세션이 받은 받기 주소 — 기기 토큰을 회수하면 거절(만료와 같은 응답 · 줄 = download refused … login_ended)', async () => {
    const { fileId } = await readyFile(512);
    const dt = createDeviceToken({ userId: 'u_owner', name: 'rig', boundIp: '10.0.0.7' });
    const sid = session({ kind: 'device', tokenId: dt.row.id, userId: 'u_owner', name: 'rig' }, '10.0.0.7');
    const down = await callIn(sid, 'request_file_download', { workspace: WS, file_id: fileId, from_agent_id: A });
    const token = tokenOf(down.download_url);
    const row = tokenRow(token);
    assert.equal(row?.deviceTokenId, dt.row.id, '기기 토큰이 적혀야 한다');
    assert.equal(row?.familyId, null);
    assert.ok(revokeDeviceToken(dt.row.id, 'test'), '셋업: 회수');
    const cap = captureLogs();
    let mine;
    let expired;
    try {
      mine = await get(token);
      expired = await expiredDownloadReply(fileId);
    } finally {
      cap.restore();
    }
    assert.equal(mine.statusCode, 410);
    assert.deepEqual(mine.json(), expired.json(), '본문이 만료와 같다');
    assert.ok(cap.lines.some((l) => l.includes('download refused:') && l.includes('login_ended')), cap.lines.join(' | '));
  });

  test('⭐ 이어받기도 — 가족이 살아 있으면 206 · 끝나면 끊긴 받기를 이어받지 못한다(만료와 같은 응답)', async () => {
    const { fileId, buf } = await readyFile(4096);
    const fam = family();
    const sid = session(oauthAuth(fam));
    const down = await callIn(sid, 'request_file_download', { workspace: WS, file_id: fileId, from_agent_id: A });
    const token = tokenOf(down.download_url);
    const first = await get(token);
    assert.equal(first.statusCode, 200, first.body);
    const alive = await get(token, 'bytes=100-');
    assert.equal(alive.statusCode, 206, '살아 있는 동안은 이어받는다(예전 그대로)');
    assert.equal(alive.rawPayload.length, buf.length - 100);
    assert.ok(endFamily(fam.id, 'test'), '셋업: 가족 끝');
    const cap = captureLogs();
    let ended;
    let expired;
    try {
      ended = await get(token, 'bytes=200-');
      expired = await expiredDownloadReply(fileId);
    } finally {
      cap.restore();
    }
    assert.equal(ended.statusCode, 410, ended.body);
    assert.deepEqual(ended.json(), expired.json(), '본문이 만료와 같다');
    assert.ok(cap.lines.some((l) => l.includes('download refused:') && l.includes('login_ended')), cap.lines.join(' | '));
    assert.ok(getFile(WS, fileId), '파일은 그대로');
  });

  test('끝나지 않은 다른 가족의 주소는 그대로 — 가족마다 따로', async () => {
    const famA = family();
    const famB = family();
    const sa = session(oauthAuth(famA));
    const sb = session(oauthAuth(famB));
    const ba = randomBytes(40);
    const bb = randomBytes(41);
    const ua = await callIn(sa, 'request_file_upload', { workspace: WS, name: 'fa.bin', scope: 'workspace', from_agent_id: A, size: ba.length, sha256: sha(ba) });
    const ub = await callIn(sb, 'request_file_upload', { workspace: WS, name: 'fb.bin', scope: 'workspace', from_agent_id: A, size: bb.length, sha256: sha(bb) });
    assert.ok(endFamily(famA.id, 'test'));
    assert.equal((await put(tokenOf(ua.upload_url), ba)).statusCode, 410);
    assert.equal((await put(tokenOf(ub.upload_url), bb)).statusCode, 200, '다른 가족은 그대로');
  });
});
