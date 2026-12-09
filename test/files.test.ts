// 파일 보관소 (LAN 시제품) — 계약을 고정한다:
//   ① 바이트는 **툴을 지나지 않는다**(툴 인자에 내용 칸이 없다 · 툴은 주소만 준다)
//   ② 주소는 **1회용**이고 곧 만료된다 · 원문 토큰은 저장하지 않는다
//   ③ 받는 동안 **센다** — 파일당·워크스페이스·허브 상한과 선언 크기를 넘으면 끊고 흔적을 지운다 · sha256 대조
//   ④ 디스크 이름은 허브가 만든 판 id — 사용자가 준 이름은 경로에 안 들어간다
//   ⑤ 내려줄 때는 attachment · nosniff · no-store · 전송·관리 라우트는 사설망 주소만
//   ⑥ (소유자 결정 2026-10-01) 판 이력 — 판은 불변 · 번호는 ready 순간 · 새 판은 base_version 을 밝힌다
//   ⑦ 범위 — 공용은 워크스페이스 누구나 · 자신만은 소유자와 계보(부모·자식)만, 계보 밖엔 보이지도 않는다
//   ⑧ 신원 — 그 워크스페이스에 등록된 에이전트 · 같은 MCP 세션의 첫 신원(또는 그 자손)
//   ⑨ **에이전트 툴에 삭제가 없다** · 삭제·소유자 변경은 대시보드(사용자) · **자동 만료 없음**
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PassThrough } from 'node:stream';
import { eq } from 'drizzle-orm';

import { db, sqlite } from '../src/db';
import {
  workspaces,
  projects,
  agents,
  hubFiles,
  hubFileVersions,
  hubFileTokens,
} from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness, type ToolResult } from './helpers';
import * as fileTools from '../src/tools/files';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { pinSessionAgent, forgetSession, callerOf } from '../src/mcp/session-identity';
import {
  sanitizeFileName,
  isPrivateAddress,
  contentDisposition,
  restBase,
  filesConfig,
  sweepFilesOnce,
  isTokenShape,
  hashToken,
} from '../src/files/store';
import { setLogSinksForTest } from '../src/util/log';

// 설정은 부를 때마다 env 에서 읽는다(store.ts) — 여기서 정한 값이 모든 호출에 적용된다.
const FILES_DIR = mkdtempSync(join(tmpdir(), 'hub-files-test-'));
process.env.HUB_FILES_DIR = FILES_DIR;
const MAX = 64 * 1024;
process.env.HUB_FILES_MAX_BYTES = String(MAX);

const WS = 'files-ws';
// 계보: ROOT ─┬─ A ── A1      B 는 A 의 형제(계보 아님) · U 는 무관 · X 는 다른 워크스페이스
//             └─ B
const ROOT = 'fw-root';
const A = 'fw-a';
const A1 = 'fw-a-child';
const B = 'fw-b';
const U = 'fw-u';
const DEAD = 'fw-dead';
const X = 'ow-x';

const REGISTRARS = [
  fileTools.registerRequestFileUpload,
  fileTools.registerRequestFileUpdate,
  fileTools.registerRequestFileDownload,
  fileTools.registerListFiles,
  fileTools.registerListFileVersions,
];
const { call, handlers } = makeToolHarness(REGISTRARS);
/** 세션 id 를 실어 부른다 — SDK 가 실제로 주는 `extra.sessionId` 자리. */
const callIn = async (sid: string, name: string, args: Record<string, unknown>) =>
  JSON.parse(
    (
      await (handlers[name] as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, {
        sessionId: sid,
      })
    ).content[0].text,
  );
let app: FastifyInstance;

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const tokenOf = (url: string) => url.split('/').pop() as string;
const put = (token: string, payload: Buffer, opts: { ct?: boolean; ip?: string } = {}) =>
  app.inject({
    method: 'PUT',
    url: `/files/upload/${token}`,
    headers: opts.ct === false ? {} : { 'content-type': 'application/octet-stream' },
    payload,
    remoteAddress: opts.ip,
  });
const get = (token: string, ip?: string) =>
  app.inject({ method: 'GET', url: `/files/download/${token}`, remoteAddress: ip });
const fileRow = (id: string) => db.select().from(hubFiles).where(eq(hubFiles.id, id)).get();
const versionRows = (fileId: string) =>
  db.select().from(hubFileVersions).where(eq(hubFileVersions.fileId, fileId)).all();
const partsLeft = () =>
  existsSync(join(FILES_DIR, 'tmp')) ? readdirSync(join(FILES_DIR, 'tmp')) : [];

before(async () => {
  db.insert(workspaces).values({ id: WS, name: 'files test' }).onConflictDoNothing().run();
  db.insert(workspaces).values({ id: 'other-ws', name: 'other' }).onConflictDoNothing().run();
  db.insert(projects)
    .values({ id: 'files-p', workspaceId: WS, name: 'p' })
    .onConflictDoNothing()
    .run();
  db.insert(projects)
    .values({ id: 'other-p', workspaceId: 'other-ws', name: 'p' })
    .onConflictDoNothing()
    .run();
  const ag = (id: string, parent: string | null, ws = WS, status = 'online') =>
    db
      .insert(agents)
      .values({
        id,
        projectId: ws === WS ? 'files-p' : 'other-p',
        workspaceId: ws,
        status,
        parentAgentId: parent,
      })
      .onConflictDoNothing()
      .run();
  ag(ROOT, null);
  ag(A, ROOT);
  ag(A1, A);
  ag(B, ROOT);
  ag(U, null);
  ag(DEAD, null, WS, 'deleted');
  ag(X, null, 'other-ws');
  app = await buildApiApp();
});
after(async () => {
  await app.close();
  rmSync(FILES_DIR, { recursive: true, force: true });
});

/** 새 파일을 올리고 ready(v1) 까지 — 여러 테스트의 준비 단계. */
async function uploadNew(
  buf: Buffer,
  opts: { by?: string; scope?: 'workspace' | 'agent'; name?: string } = {},
) {
  const up = await call('request_file_upload', {
    workspace: WS,
    name: opts.name ?? 'data.bin',
    scope: opts.scope ?? 'workspace',
    from_agent_id: opts.by ?? A,
    size: buf.length,
    sha256: sha(buf),
  });
  assert.ok(up.upload_url, JSON.stringify(up)); // 준비가 조용히 실패하면 뒤 단언이 아무것도 안 잰다
  const res = await put(tokenOf(up.upload_url), buf);
  assert.equal(res.statusCode, 200, res.body);
  return { fileId: up.file_id as string, version: res.json().version as number };
}

/** 새 판을 올리고 ready 까지. */
async function uploadUpdate(fileId: string, base: number, buf: Buffer, by = A) {
  const up = await call('request_file_update', {
    workspace: WS,
    file_id: fileId,
    base_version: base,
    from_agent_id: by,
    sha256: sha(buf),
  });
  assert.ok(up.upload_url, JSON.stringify(up));
  const res = await put(tokenOf(up.upload_url), buf);
  assert.equal(res.statusCode, 200, res.body);
  return res.json().version as number;
}

async function downloadBytes(fileId: string, by: string, version?: number) {
  const d = await call('request_file_download', {
    workspace: WS,
    file_id: fileId,
    from_agent_id: by,
    ...(version !== undefined ? { version } : {}),
  });
  assert.ok(d.download_url, JSON.stringify(d));
  const g = await get(tokenOf(d.download_url));
  assert.equal(g.statusCode, 200, g.body);
  return { meta: d, bytes: g.rawPayload };
}

const listIds = async (by: string, extra: Record<string, unknown> = {}) =>
  (await call('list_files', { workspace: WS, from_agent_id: by, ...extra })).files.map(
    (f: { file_id: string }) => f.file_id,
  ) as string[];

describe('파일 보관소 — 순수 함수', () => {
  test('⭐ 이름 정제 — 경로 조각·제어문자·예약문자를 치우고 마지막 조각만 쓴다', () => {
    assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
    assert.equal(sanitizeFileName('C:\\Users\\a\\보고서.pdf'), '보고서.pdf');
    assert.equal(sanitizeFileName('a<b>c:"d|e?f*.txt'), 'a_b_c__d_e_f_.txt');
    assert.equal(sanitizeFileName('x\u0000y\u001f.log'), 'xy.log');
    assert.equal(sanitizeFileName('  이름.  '), '이름');
    assert.equal(sanitizeFileName('..'), 'file');
    assert.equal(sanitizeFileName(''), 'file');
    assert.equal(sanitizeFileName(undefined), 'file');
    assert.equal(sanitizeFileName('.env'), '.env'); // 앞의 점은 정당한 이름이다
    assert.equal(Array.from(sanitizeFileName('가'.repeat(250))).length, 200);
  });

  test('사설망 판정 — 소켓 주소 기준', () => {
    for (const ip of [
      '192.168.1.115',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '127.0.0.1',
      '169.254.1.1',
      '::1',
      '::ffff:192.168.0.9',
      'fe80::1',
      'fd00::1',
    ]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
    for (const ip of [
      '8.8.8.8',
      '172.32.0.1',
      '172.15.0.1',
      '11.0.0.1',
      '::ffff:8.8.8.8',
      '2001:db8::1',
      '',
      undefined,
    ]) {
      assert.equal(isPrivateAddress(ip as string), false, String(ip));
    }
  });

  test('내려받기 헤더 — 항상 attachment · 한글 이름은 RFC 5987 로 보존', () => {
    const name = "보고서 (최종)'s.pdf";
    const cd = contentDisposition(name);
    assert.match(cd, /^attachment; filename="[\x20-\x7e]*"; filename\*=UTF-8''/);
    assert.equal(decodeURIComponent(cd.split("UTF-8''")[1]), name);
  });

  test('REST 주소 — 클라이언트가 붙은 호스트 · 앞단 주소 우선 · IPv6 괄호', () => {
    const cfg = { ...filesConfig(), publicBase: '', apiPort: 4001 };
    assert.equal(
      restBase(cfg, new URL('http://192.168.1.210:4000/mcp')),
      'http://192.168.1.210:4001',
    );
    assert.equal(restBase(cfg, 'http://[fd00::5]:4000/mcp'), 'http://[fd00::5]:4001');
    assert.equal(restBase(cfg), 'http://127.0.0.1:4001');
    assert.equal(
      restBase({ ...cfg, publicBase: 'https://hub.lan' }, new URL('http://x:4000/')),
      'https://hub.lan',
    );
  });

  test('⭐ 세션 신원 추출 — 호출자 자신을 뜻하는 필드만(대상 에이전트로 고정되지 않는다)', () => {
    const tc = (name: string, args: unknown) => ({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    assert.equal(callerOf(tc('send_message', { from_agent_id: 'me' })), 'me');
    assert.equal(callerOf(tc('read_messages', { agent_id: 'me' })), 'me'); // 자기 수신함
    // 대상 에이전트 — 이걸로 고정하면 남의 신원이 세션에 박힌다
    assert.equal(callerOf(tc('get_session_summary', { agent_id: 'other' })), undefined);
    assert.equal(callerOf(tc('register_project', { owner_id: 'other' })), undefined);
    assert.equal(callerOf({ method: 'tools/list' }), undefined);
    for (const junk of [
      null,
      'x',
      42,
      [],
      { params: 1 },
      tc('x', null),
      tc('x', { from_agent_id: 7 }),
    ])
      assert.equal(callerOf(junk), undefined);
  });
});

describe('파일 보관소 — 게이트', () => {
  test('⭐ 업로드·새 판·다운로드 툴에는 내용을 싣는 인자가 없고, 설명이 셸로 옮기라고 말한다', () => {
    const cfgs: Record<string, { description: string; inputSchema: Record<string, unknown> }> = {};
    const server = {
      registerTool(
        name: string,
        cfg: { description: string; inputSchema: Record<string, unknown> },
      ) {
        cfgs[name] = cfg;
      },
    } as unknown as McpServer;
    for (const r of REGISTRARS) r(server);
    for (const name of ['request_file_upload', 'request_file_update', 'request_file_download']) {
      for (const k of Object.keys(cfgs[name].inputSchema)) {
        assert.doesNotMatch(
          k,
          /content|data|bytes|base64|body|blob/i,
          `${name}.${k} — 바이트를 툴로 실으면 모델을 거친다`,
        );
      }
      // 행동 지시(⛔ · 하지 마세요) 대신 계약을 적는다(12-03 툴 설명 감사 · tool-directives) — 바이트가 툴을 지나지 않는다는 말
      assert.match(cfgs[name].description, /주소만 발급|파일 내용을 돌려주지 않습니다/);
      assert.match(cfgs[name].description, /셸/);
    }
    // 범위를 고르라는 말이 툴 설명에 있다(기본값이 없다 — 틀린 기본값은 조용히 실패한다)
    assert.match(cfgs.request_file_upload.description, /`workspace`[\s\S]*`agent`/);
    assert.match(cfgs.request_file_update.description, /base_version/);
  });

  test('⭐ 에이전트 툴에 삭제가 없다 — 등록부 전체에서 파일을 지우는 툴 0 · 모듈에 삭제 등록기 0', () => {
    const names = TOOL_MANIFEST.map((t) => t.name);
    assert.ok(names.includes('request_file_upload'), '등록부를 실제로 훑었다'); // 빈손 초록 방지
    assert.deepEqual(
      names.filter((n) => /file/.test(n) && /delete|remove|purge|drop/.test(n)),
      [],
    );
    assert.deepEqual(
      Object.keys(fileTools).filter((k) => /delete|remove|purge/i.test(k)),
      [],
    );
  });
});

describe('파일 보관소 — 왕복과 판 이력', () => {
  test('⭐ 왕복 — 요청 → PUT → v1 → 목록 → 다운로드 주소 → GET 이 같은 바이트', async () => {
    const buf = randomBytes(10_000);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'hello.bin',
      scope: 'workspace',
      from_agent_id: A,
      size: buf.length,
      sha256: sha(buf),
    });
    assert.match(up.file_id, /^f_[0-9a-f]{16}$/);
    assert.equal(up.owner, A);
    assert.match(up.upload_url, /^http:\/\/127\.0\.0\.1:4001\/files\/upload\//);
    assert.ok(up.commands.curl.includes(up.upload_url));
    const token = tokenOf(up.upload_url);
    assert.ok(isTokenShape(token));
    const [v] = versionRows(up.file_id);
    // 원문 토큰은 어디에도 저장하지 않는다
    const stored = db.select().from(hubFileTokens).where(eq(hubFileTokens.versionId, v.id)).all();
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0].tokenHash, token);
    assert.equal(v.version, null); // 번호는 ready 순간에 매긴다

    const res = await put(token, buf);
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(body.version, 1);
    assert.equal(body.sha256, sha(buf));
    // 디스크 이름은 판 id — 사용자 이름은 경로에 없다
    assert.deepEqual(readFileSync(join(FILES_DIR, v.id)), buf);
    assert.ok(!readdirSync(FILES_DIR).includes('hello.bin'));

    // 공용 — 무관한 에이전트도 본다
    const list = await call('list_files', { workspace: WS, from_agent_id: U });
    const item = list.files.find((f: { file_id: string }) => f.file_id === up.file_id);
    assert.equal(item.latest_version, 1);
    assert.equal(item.scope, 'workspace');
    assert.equal(item.owner, A);
    assert.equal(item.sha256, sha(buf));

    const { meta, bytes } = await downloadBytes(up.file_id, U);
    assert.equal(meta.version, 1);
    assert.deepEqual(bytes, buf);
    const g2 = await call('request_file_download', {
      workspace: WS,
      file_id: up.file_id,
      from_agent_id: U,
    });
    const g = await get(tokenOf(g2.download_url));
    assert.match(String(g.headers['content-disposition']), /^attachment;/);
    assert.equal(g.headers['x-content-type-options'], 'nosniff');
    assert.equal(g.headers['cache-control'], 'no-store');
    assert.equal(g.headers['x-file-sha256'], sha(buf));
    assert.equal(g.headers['x-file-version'], '1');
  });

  test('⭐ 주소는 1회용 — 같은 주소로 두 번째 PUT·GET 은 410', async () => {
    const buf = randomBytes(2_000);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'once.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const token = tokenOf(up.upload_url);
    assert.equal((await put(token, buf)).statusCode, 200);
    const again = await put(token, buf);
    assert.equal(again.statusCode, 410);
    assert.equal(again.json().error, 'token_used');
    const down = await call('request_file_download', {
      workspace: WS,
      file_id: up.file_id,
      from_agent_id: A,
    });
    const dt = tokenOf(down.download_url);
    assert.equal((await get(dt)).statusCode, 200);
    assert.equal((await get(dt)).json().error, 'token_used');
  });

  test('Content-Type 없이 온 업로드도 받는다(curl -T 기본)', async () => {
    const buf = randomBytes(1_000);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'noct.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const res = await put(tokenOf(up.upload_url), buf, { ct: false });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().sha256, sha(buf));
  });

  test('⭐ 새 판 — 공용 파일은 워크스페이스 누구나 · 옛 판은 그대로 · 기본은 최신 · 판을 골라 받는다', async () => {
    const v1 = randomBytes(3_000);
    const v2 = randomBytes(3_100);
    const { fileId } = await uploadNew(v1, { by: A, name: 'shared.bin' });
    // B 는 A 의 형제(계보 아님)지만 공용이라 새 판을 올릴 수 있다(소유자 결정: 리포트 방식)
    assert.equal(await uploadUpdate(fileId, 1, v2, B), 2);

    assert.deepEqual((await downloadBytes(fileId, U)).bytes, v2); // 기본 = 최신
    assert.deepEqual((await downloadBytes(fileId, U, 1)).bytes, v1); // 옛 판 그대로

    const h = await call('list_file_versions', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: U,
    });
    assert.deepEqual(
      h.versions.map((v: { version: number; uploaded_by: string; base_version: number | null }) => [
        v.version,
        v.uploaded_by,
        v.base_version,
      ]),
      [
        [2, B, 1],
        [1, A, null],
      ],
    );
    assert.equal(h.owner, A); // 새 판을 올려도 소유자는 그대로
    const item = (await call('list_files', { workspace: WS, from_agent_id: U })).files.find(
      (f: { file_id: string }) => f.file_id === fileId,
    );
    assert.equal(item.latest_version, 2);
    assert.equal(item.versions, 2);
    assert.equal(item.uploaded_by, B);
  });

  test('⭐ 바탕 판이 최신이 아니면 요청부터 거부(version_conflict · 지금 최신을 알려 준다)', async () => {
    const { fileId } = await uploadNew(randomBytes(500), { name: 'c1.bin' });
    await uploadUpdate(fileId, 1, randomBytes(510));
    const stale = await call('request_file_update', {
      workspace: WS,
      file_id: fileId,
      base_version: 1,
      from_agent_id: B,
    });
    assert.equal(stale.error, 'version_conflict');
    assert.equal(stale.latest_version, 2);
  });

  test('⭐ 동시에 고치면 늦게 끝난 쪽이 409 — 조용히 덮이지 않는다 · 번호도 안 먹는다', async () => {
    const { fileId } = await uploadNew(randomBytes(500), { name: 'race.bin' });
    const first = await call('request_file_update', {
      workspace: WS,
      file_id: fileId,
      base_version: 1,
      from_agent_id: A,
    });
    const second = await call('request_file_update', {
      workspace: WS,
      file_id: fileId,
      base_version: 1,
      from_agent_id: B,
    });
    assert.ok(first.upload_url && second.upload_url); // 둘 다 v1 을 바탕으로 주소를 받았다
    assert.equal((await put(tokenOf(first.upload_url), randomBytes(600))).json().version, 2);
    const late = await put(tokenOf(second.upload_url), randomBytes(700));
    assert.equal(late.statusCode, 409);
    assert.equal(late.json().error, 'version_conflict');
    assert.equal(late.json().latest_version, 2);
    const rows = versionRows(fileId);
    assert.deepEqual(rows.map((r) => r.version).sort(), [1, 2, null]);
    const failed = rows.find((r) => r.status === 'failed')!;
    assert.ok(!existsSync(join(FILES_DIR, failed.id)), '판이 되지 못한 바이트는 남지 않는다');
    // 실패한 시도는 번호를 먹지 않는다 — 다음 판은 3
    assert.equal(await uploadUpdate(fileId, 2, randomBytes(800), B), 3);
  });
});

describe('파일 보관소 — 범위: 자신만(소유자·계보)', () => {
  test('⭐ 계보만 보고 받고 고친다 — 형제·무관한 에이전트에겐 있다는 것조차 안 보인다', async () => {
    const secret = randomBytes(1_200);
    const { fileId } = await uploadNew(secret, { by: A, scope: 'agent', name: 'mine.bin' });

    for (const who of [A, A1, ROOT]) assert.ok((await listIds(who)).includes(fileId), who);
    for (const who of [B, U]) assert.ok(!(await listIds(who)).includes(fileId), who);

    assert.deepEqual((await downloadBytes(fileId, A1)).bytes, secret); // 자식(이어받은 쪽)
    for (const who of [B, U]) {
      for (const [tool, extra] of [
        ['request_file_download', {}],
        ['list_file_versions', {}],
        ['request_file_update', { base_version: 1 }],
      ] as const) {
        const r = await call(tool, {
          workspace: WS,
          file_id: fileId,
          from_agent_id: who,
          ...extra,
        });
        assert.equal(r.error, 'file_not_found', `${who} ${tool}`);
      }
    }
    // 부모(돌려받은 쪽)는 새 판을 올릴 수 있다
    assert.equal(await uploadUpdate(fileId, 1, randomBytes(1_300), ROOT), 2);
  });
});

describe('파일 보관소 — 신원', () => {
  test('그 워크스페이스에 등록된 살아 있는 에이전트만 — 모르는 id · 다른 워크스페이스 · 삭제된 에이전트 거부', async () => {
    for (const who of ['nobody', X, DEAD]) {
      const r = await call('request_file_upload', {
        workspace: WS,
        name: 'a',
        scope: 'workspace',
        from_agent_id: who,
      });
      assert.equal(r.error, 'agent_not_in_workspace', who);
    }
    assert.equal(
      (await call('list_files', { workspace: WS })).error,
      'from_agent_id_required', // 스키마가 필수로 막지만 핸들러도 스스로 지킨다
    );
    assert.equal(
      (await call('list_files', { workspace: 'nope', from_agent_id: A })).error,
      'workspace_not_found',
    );
  });

  test('⭐ 같은 세션에서 남의 id 를 적으면 거부 — 세션의 첫 신원(또는 그 파생 역할)만', async () => {
    const { fileId } = await uploadNew(randomBytes(300), {
      by: A,
      scope: 'agent',
      name: 'pin.bin',
    });
    const rm = (agent: string) => ({
      method: 'tools/call',
      params: { name: 'read_messages', arguments: { agent_id: agent } },
    });
    // U 로 일하던 세션이 파일 툴에서만 A 라고 적는다
    pinSessionAgent('sid-u', rm(U));
    const spoof = await callIn('sid-u', 'request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: A,
    });
    assert.equal(spoof.error, 'identity_mismatch');
    // 자기 id 로는 (공용이 아니므로) 안 보일 뿐 — 거부 사유가 신원이 아니다
    const own = await callIn('sid-u', 'request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: U,
    });
    assert.equal(own.error, 'file_not_found');

    // A 의 세션 — 파생 역할(자손 A1)로는 일할 수 있고, 조상(ROOT)으로 올라가는 것은 안 된다
    pinSessionAgent('sid-a', rm(A));
    const child = await callIn('sid-a', 'request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: A1,
    });
    assert.ok(child.download_url, JSON.stringify(child));
    const up = await callIn('sid-a', 'request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: ROOT,
    });
    assert.equal(up.error, 'identity_mismatch');

    // 오타 등 실재하지 않는 id 로 고정된 세션은 막지 않는다(그걸로 정상 사용자를 가두지 않는다)
    pinSessionAgent('sid-typo', rm('no-such-agent'));
    const typo = await callIn('sid-typo', 'list_files', { workspace: WS, from_agent_id: A });
    assert.ok(Array.isArray(typo.files), JSON.stringify(typo));
    for (const s of ['sid-u', 'sid-a', 'sid-typo']) forgetSession(s);
  });

  test('워크스페이스 격리 — 다른 워크스페이스 이름으로는 못 찾는다', async () => {
    const { fileId } = await uploadNew(randomBytes(300), { name: 'iso.bin' });
    const r = await call('request_file_download', {
      workspace: 'other-ws',
      file_id: fileId,
      from_agent_id: X,
    });
    assert.equal(r.error, 'file_not_found');
  });
});

describe('파일 보관소 — 받는 동안 센다 · 용량', () => {
  test('⭐ 밝힌 sha256 과 다르면 422 · failed · 흔적 없음', async () => {
    const buf = randomBytes(3_000);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'x.bin',
      scope: 'workspace',
      from_agent_id: A,
      sha256: sha(randomBytes(8)),
    });
    const res = await put(tokenOf(up.upload_url), buf);
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error, 'sha256_mismatch');
    assert.equal(res.json().actual, sha(buf));
    const [v] = versionRows(up.file_id);
    assert.equal(v.status, 'failed');
    assert.ok(!existsSync(join(FILES_DIR, v.id)));
    assert.deepEqual(partsLeft(), []);
  });

  test('밝힌 크기보다 많이 오면 받는 도중에 끊는다(422 size_mismatch)', async () => {
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'x.bin',
      scope: 'workspace',
      from_agent_id: A,
      size: 1_000,
    });
    const res = await put(tokenOf(up.upload_url), randomBytes(5_000));
    assert.equal(res.statusCode, 422);
    assert.equal(res.json().error, 'size_mismatch');
    assert.deepEqual(partsLeft(), []);
  });

  test('⭐ 파일당 상한을 넘으면 413 — Content-Length 를 믿지 않고 센다', async () => {
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'big.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const res = await put(tokenOf(up.upload_url), randomBytes(MAX + 1));
    assert.equal(res.statusCode, 413);
    assert.equal(res.json().error, 'file_too_large');
    assert.equal(versionRows(up.file_id)[0].status, 'failed');
    assert.deepEqual(partsLeft(), []);
    const early = await call('request_file_upload', {
      workspace: WS,
      name: 'big.bin',
      scope: 'workspace',
      from_agent_id: A,
      size: MAX + 1,
    });
    assert.equal(early.error, 'file_too_large'); // 밝혔으면 주소부터 안 준다
  });

  test('기본 상한 = 워크스페이스 10GB · 허브 10GB(소유자 결정 2026-10-10 — 2GB·5GB 에서 올림) · env 가 있으면 env', () => {
    const GB = 1024 * 1024 * 1024;
    const d = filesConfig({});
    assert.equal(d.workspaceBytes, 10 * GB);
    assert.equal(d.totalBytes, 10 * GB);
    assert.equal(d.maxBytes, 500 * 1024 * 1024, '파일당 상한은 그대로');
    const e = filesConfig({ HUB_FILES_WORKSPACE_BYTES: '123', HUB_FILES_TOTAL_BYTES: '456' });
    assert.equal(e.workspaceBytes, 123);
    assert.equal(e.totalBytes, 456);
  });

  test('⭐ 워크스페이스 상한 · 허브 상한 — 옛 판도 자리를 차지한다', async () => {
    const storage = async () =>
      (await call('list_files', { workspace: WS, from_agent_id: A })).storage;
    const before = await storage();
    const { fileId } = await uploadNew(randomBytes(2_000), { name: 'q.bin' });
    await uploadUpdate(fileId, 1, randomBytes(2_500));
    const afterUp = await storage();
    assert.equal(afterUp.workspace_used_bytes - before.workspace_used_bytes, 4_500); // 두 판 모두
    assert.ok(afterUp.hub_used_bytes >= afterUp.workspace_used_bytes);

    for (const [env, scope] of [
      ['HUB_FILES_WORKSPACE_BYTES', 'workspace'],
      ['HUB_FILES_TOTAL_BYTES', 'hub'],
    ] as const) {
      const prev = process.env[env];
      const used = scope === 'workspace' ? afterUp.workspace_used_bytes : afterUp.hub_used_bytes;
      process.env[env] = String(used + 100);
      try {
        const early = await call('request_file_upload', {
          workspace: WS,
          name: 'q2.bin',
          scope: 'workspace',
          from_agent_id: A,
          size: 5_000,
        });
        assert.equal(early.error, 'storage_full', env);
        const up = await call('request_file_upload', {
          workspace: WS,
          name: 'q2.bin',
          scope: 'workspace',
          from_agent_id: A,
        });
        const res = await put(tokenOf(up.upload_url), randomBytes(5_000));
        assert.equal(res.statusCode, 507, env);
        assert.equal(res.json().error, 'storage_full');
        assert.equal(res.json().scope, scope);
        assert.match(res.json().message, /대시보드/); // 정리는 사용자 몫이라고 말한다
      } finally {
        if (prev === undefined) delete process.env[env];
        else process.env[env] = prev;
      }
    }
  });

  test('⭐ 용량 경고 — 80% 를 넘으면 올리기 · 새 판 응답에 warnings · 그 아래면 칸이 없다 · 밝힌 크기는 올린 뒤로 센다', async () => {
    const { fileId } = await uploadNew(randomBytes(1_000), { name: 'warn.bin' });
    const st = (await call('list_files', { workspace: WS, from_agent_id: A })).storage;
    const ask = (size?: number) =>
      call('request_file_upload', {
        workspace: WS,
        name: 'w2.bin',
        scope: 'workspace',
        from_agent_id: A,
        ...(size ? { size } : {}),
      });
    const askUpdate = () =>
      call('request_file_update', { workspace: WS, file_id: fileId, base_version: 1, from_agent_id: A });
    const withEnv = async (env: string, v: number, fn: () => Promise<void>) => {
      const prev = process.env[env];
      process.env[env] = String(v);
      try {
        await fn();
      } finally {
        if (prev === undefined) delete process.env[env];
        else process.env[env] = prev;
      }
    };
    // 넉넉하면(쓴 양이 상한의 절반) 예전 응답 그대로 — 칸 자체가 없다
    await withEnv('HUB_FILES_WORKSPACE_BYTES', st.workspace_used_bytes * 2, async () => {
      await withEnv('HUB_FILES_TOTAL_BYTES', st.hub_used_bytes * 2, async () => {
        assert.equal('warnings' in (await ask()), false);
        assert.equal('warnings' in (await askUpdate()), false);
        // 밝힌 크기로 올린 뒤가 80% 를 넘으면 지금 알린다
        const big = await ask(Math.ceil(st.workspace_used_bytes * 0.7));
        const w = big.warnings.find((x: { scope: string }) => x.scope === 'workspace');
        assert.ok(w, JSON.stringify(big.warnings));
        assert.match(w.message, /밝힌 크기 포함/);
      });
    });
    for (const [env, scope, used] of [
      ['HUB_FILES_WORKSPACE_BYTES', 'workspace', st.workspace_used_bytes],
      ['HUB_FILES_TOTAL_BYTES', 'hub', st.hub_used_bytes],
    ] as const) {
      // 쓴 양 = 상한의 약 85%
      await withEnv(env, Math.ceil(used / 0.85), async () => {
        for (const r of [await ask(), await askUpdate()]) {
          assert.ok(r.upload_url, '막지 않는다 — 주소는 그대로 준다');
          const w = r.warnings.find((x: { scope: string }) => x.scope === scope);
          assert.ok(w, `${env}: ${JSON.stringify(r.warnings)}`);
          assert.equal(w.code, 'storage_high');
          assert.equal(w.used_bytes, used);
          assert.ok(w.percent >= 80 && w.percent <= 85, String(w.percent));
          assert.match(w.message, /대시보드/); // 정리는 사용자 몫이라고 말한다
        }
      });
    }
  });

  test('빈 업로드는 400', async () => {
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'empty.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const res = await app.inject({
      method: 'PUT',
      url: `/files/upload/${tokenOf(up.upload_url)}`,
      headers: { 'content-type': 'application/octet-stream', 'content-length': '0' },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error, 'empty_upload');
  });
});

describe('파일 보관소 — 경계', () => {
  test('⭐ 사설망 밖 주소는 403 — 토큰을 쓰지 않으므로 LAN 에서 다시 쓸 수 있다', async () => {
    const buf = randomBytes(500);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'lan.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const token = tokenOf(up.upload_url);
    const out = await put(token, buf, { ip: '8.8.8.8' });
    assert.equal(out.statusCode, 403);
    assert.equal(out.json().error, 'lan_only');
    assert.equal((await put(token, buf, { ip: '192.168.1.115' })).statusCode, 200);
    const down = await call('request_file_download', {
      workspace: WS,
      file_id: up.file_id,
      from_agent_id: A,
    });
    assert.equal((await get(tokenOf(down.download_url), '203.0.113.9')).statusCode, 403);
  });

  test('만료된 주소 · 모양이 틀린 주소', async () => {
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'late.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const token = tokenOf(up.upload_url);
    const [v] = versionRows(up.file_id);
    db.update(hubFileTokens)
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(hubFileTokens.versionId, v.id))
      .run();
    const late = await put(token, randomBytes(10));
    assert.equal(late.statusCode, 410);
    assert.equal(late.json().error, 'token_expired');
    assert.equal((await put('not-a-token', randomBytes(10))).statusCode, 404);
    assert.equal((await get('../../hub.db')).statusCode, 404);
  });

  test('⭐ 1회용 주소는 5분 — 올리기 · 받기 둘 다(소유자 10-19)', async () => {
    assert.equal(filesConfig({}).tokenTtlMs, 5 * 60 * 1000);
    assert.equal(filesConfig({ HUB_FILE_TOKEN_TTL_MS: '60000' }).tokenTtlMs, 60000, 'env 는 여전히 듣는다(시험 · 비상용)');
    const near5m = (iso: string, t0: number) => {
      const left = Date.parse(iso) - t0;
      assert.ok(left > 5 * 60 * 1000 - 5000 && left <= 5 * 60 * 1000 + 5000, `만료까지 ${left}ms`);
    };
    const t0 = Date.now();
    const up = await call('request_file_upload', { workspace: WS, name: 'ttl.bin', scope: 'workspace', from_agent_id: A });
    near5m(up.expires_at, t0);
    const { fileId } = await uploadNew(randomBytes(32), { name: 'ttl-ready.bin' });
    const t1 = Date.now();
    const down = await call('request_file_download', { workspace: WS, file_id: fileId, from_agent_id: A });
    near5m(down.expires_at, t1);
  });
});

describe('파일 보관소 — 스위퍼(자동 만료 없음)', () => {
  test('⭐ ready 판은 아무리 오래돼도 지우지 않는다 · 끝내 안 온 업로드만 치운다', async () => {
    const old = randomBytes(700);
    const { fileId } = await uploadNew(old, { name: 'old.bin' });
    const [v] = versionRows(fileId);
    const longAgo = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
    db.update(hubFileVersions)
      .set({ createdAt: longAgo, completedAt: longAgo })
      .where(eq(hubFileVersions.id, v.id))
      .run();

    // 첫 판이 끝내 안 온 빈 자리
    const ghost = await call('request_file_upload', {
      workspace: WS,
      name: 'ghost.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const [gv] = versionRows(ghost.file_id);
    db.update(hubFileVersions)
      .set({ createdAt: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString() })
      .where(eq(hubFileVersions.id, gv.id))
      .run();

    const r = sweepFilesOnce();
    assert.ok(r.abandoned >= 1 && r.emptyFiles >= 1, JSON.stringify(r));
    assert.equal(versionRows(fileId)[0].status, 'ready');
    assert.ok(existsSync(join(FILES_DIR, v.id)), '400일 된 판의 바이트가 그대로');
    assert.deepEqual((await downloadBytes(fileId, U)).bytes, old);
    assert.equal(versionRows(ghost.file_id)[0].status, 'failed');
    assert.equal(fileRow(ghost.file_id)?.status, 'abandoned');
    assert.ok(!(await listIds(A, { include_pending: true })).includes(ghost.file_id));
  });
});

describe('파일 보관소 — 대시보드(사용자): 목록 · 삭제 · 소유자 변경', () => {
  const del = (url: string, ip?: string) =>
    app.inject({ method: 'DELETE', url, remoteAddress: ip });

  test('목록은 자신만 파일까지 전부 보인다(사용자) · 판 이력 · camelCase', async () => {
    const { fileId } = await uploadNew(randomBytes(400), { by: A, scope: 'agent', name: 'p.bin' });
    const r = await app.inject({ method: 'GET', url: `/files?workspace=${WS}` });
    assert.equal(r.statusCode, 200);
    const item = r.json().files.find((f: { fileId: string }) => f.fileId === fileId);
    assert.equal(item.scope, 'agent');
    assert.equal(item.owner, A);
    assert.equal(item.latestVersion, 1);
    assert.ok(typeof r.json().storage.workspaceUsedBytes === 'number');
    const h = await app.inject({ method: 'GET', url: `/files/${fileId}/versions` });
    assert.equal(h.json().versions[0].version, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/files' })).statusCode, 400);
  });

  test('⭐ 판 삭제 — 기록은 남고 바이트만 사라진다 · 최신이 앞 판으로 · 번호는 다시 안 쓴다', async () => {
    const v1 = randomBytes(900);
    const { fileId } = await uploadNew(v1, { name: 'h.bin' });
    await uploadUpdate(fileId, 1, randomBytes(950));
    const pending2 = await call('request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: U,
    });
    const v2row = versionRows(fileId).find((r) => r.version === 2)!;

    const r = await del(`/files/${fileId}/versions/2`);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().fileDeleted, false);
    assert.ok(!existsSync(join(FILES_DIR, v2row.id)));
    assert.equal(versionRows(fileId).find((x) => x.version === 2)?.status, 'deleted'); // 이력은 남는다
    assert.equal((await get(tokenOf(pending2.download_url))).statusCode, 410); // 발급된 주소도 죽는다

    const now = await downloadBytes(fileId, U);
    assert.equal(now.meta.version, 1);
    assert.deepEqual(now.bytes, v1);
    const gone = await call('request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: U,
      version: 2,
    });
    assert.equal(gone.error, 'version_deleted');
    // 다음 판은 3 — 지운 판의 번호를 다시 쓰지 않는다(옛 /files 참조가 다른 바이트를 가리키지 않게)
    assert.equal(await uploadUpdate(fileId, 1, randomBytes(990)), 3);
    const h = await call('list_file_versions', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: U,
    });
    assert.deepEqual(
      h.versions.map((v: { version: number; status: string }) => `${v.version}:${v.status}`),
      ['3:ready', '2:deleted', '1:ready'],
    );
  });

  test('⭐ 마지막 판을 지우면 파일도 지워진다 · 파일 통째 삭제 · 에이전트에겐 file_deleted', async () => {
    const { fileId: lone } = await uploadNew(randomBytes(300), { name: 'lone.bin' });
    const r = await del(`/files/${lone}/versions/1`);
    assert.equal(r.json().fileDeleted, true);
    assert.equal(fileRow(lone)?.status, 'deleted');
    assert.ok(!(await listIds(A)).includes(lone));

    const { fileId } = await uploadNew(randomBytes(300), { name: 'whole.bin' });
    await uploadUpdate(fileId, 1, randomBytes(310));
    const ids = versionRows(fileId).map((x) => x.id);
    const dd = await del(`/files/${fileId}`);
    assert.equal(dd.statusCode, 200, dd.body);
    assert.equal(dd.json().versionsDeleted, 2);
    for (const id of ids) assert.ok(!existsSync(join(FILES_DIR, id)));
    const after = await call('request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: A,
    });
    assert.equal(after.error, 'file_deleted');
    assert.equal((await del(`/files/${fileId}`)).statusCode, 410);
  });

  test('⭐ 소유자 변경 — 인계로 계보 밖 에이전트가 이어받는다 · 옛 소유자 계보는 더는 못 본다', async () => {
    const buf = randomBytes(600);
    const { fileId } = await uploadNew(buf, { by: A, scope: 'agent', name: 'handoff.bin' });
    const patch = (owner: unknown, ip?: string) =>
      app.inject({
        method: 'PATCH',
        url: `/files/${fileId}/owner`,
        payload: { ownerAgentId: owner },
        remoteAddress: ip,
      });
    assert.equal((await patch(X)).json().error, 'agent_not_in_workspace');
    assert.equal((await patch('')).statusCode, 400);
    const r = await patch(U);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().previous, A);
    assert.deepEqual((await downloadBytes(fileId, U)).bytes, buf);
    const old = await call('request_file_download', {
      workspace: WS,
      file_id: fileId,
      from_agent_id: A,
    });
    assert.equal(old.error, 'file_not_found');
    assert.equal(fileRow(fileId)?.createdBy, A); // 처음 만든 이는 그대로
  });

  test('바꾸는 관리 동작은 사설망 주소에서만', async () => {
    const { fileId } = await uploadNew(randomBytes(200), { name: 'pub.bin' });
    assert.equal((await del(`/files/${fileId}`, '8.8.8.8')).statusCode, 403);
    assert.equal((await del(`/files/${fileId}/versions/1`, '8.8.8.8')).statusCode, 403);
    const p = await app.inject({
      method: 'PATCH',
      url: `/files/${fileId}/owner`,
      payload: { ownerAgentId: U },
      remoteAddress: '8.8.8.8',
    });
    assert.equal(p.statusCode, 403);
    assert.equal(fileRow(fileId)?.status, 'active');
  });
});

// ─── 3차 점검 묶음 J(리포트 #2211 파일-1 · 2 · 5 · 6 · 11-14) ─────────────────────────────
describe('파일 보관소 — 묶음 J: 이름 정제 · 동시 상한 · 판 적기 실패 · 디스크 쓰기 오류 · 지운 바탕 판', () => {
  /** 이 파일의 pending 판(주소를 받고 아직 안 올린 것) */
  const pendingOf = (fileId: string) => versionRows(fileId).find((r) => r.status === 'pending')!;
  /** 허브 로그 줄을 받는다(시험 동안만) */
  function captureLog() {
    const lines: string[] = [];
    const restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
    return { lines, restore };
  }

  test('⭐ 파일-5 이름 정제 — C1 제어 · 방향 제어(bidi) · 줄 나눔 글자를 빼고 Windows 예약 이름은 앞에 _', () => {
    // C1(U+0080 ~ U+009F) — U+0085(NEL)는 줄바꿈으로 읽는 도구가 있다
    assert.equal(sanitizeFileName('a\u0085b.txt'), 'ab.txt');
    assert.equal(sanitizeFileName('x\u0080\u009b\u009f.log'), 'x.log');
    // 방향 제어 — U+202E(RLO)는 "report\u202etxt.exe" 를 화면에 reportexe.txt 처럼 보이게 한다
    assert.equal(sanitizeFileName('report\u202etxt.exe'), 'reporttxt.exe');
    for (const c of [
      '\u061c',
      '\u200e',
      '\u200f',
      '\u202a',
      '\u202b',
      '\u202c',
      '\u202d',
      '\u2066',
      '\u2067',
      '\u2068',
      '\u2069',
      '\u2028',
      '\u2029',
    ]) {
      assert.equal(sanitizeFileName(`a${c}b.txt`), 'ab.txt', `U+${c.charCodeAt(0).toString(16)}`);
    }
    // Windows 예약 이름 — 확장자가 붙어도(NUL.txt = NUL) · 대소문자 무관 · 위 첨자 숫자도
    for (const [raw, want] of [
      ['CON', '_CON'],
      ['nul.txt', '_nul.txt'],
      ['COM1.log', '_COM1.log'],
      ['lpt9.tar.gz', '_lpt9.tar.gz'],
      ['Aux', '_Aux'],
      ['PRN.', '_PRN'], // 끝 점을 치운 뒤에도 예약 이름
      ['con .txt', '_con .txt'], // 확장자 앞 공백도 Windows 는 같은 이름으로 읽는다
      ['COM\u00b9.txt', '_COM\u00b9.txt'],
      ['LPT\u00b3', '_LPT\u00b3'],
      ['COM0', '_COM0'],
      ['conin$', '_conin$'],
      ['CONOUT$.txt', '_CONOUT$.txt'],
    ] as const) {
      assert.equal(sanitizeFileName(raw), want, raw);
    }
    // 예약 이름이 아닌 것은 그대로
    for (const keep of [
      'console.log',
      'COM10.txt',
      'nul_.txt',
      'my-con.txt',
      'lpt.txt',
      'conx',
      '.con',
      'a.con',
    ]) {
      assert.equal(sanitizeFileName(keep), keep, keep);
    }
    // 빼고 나니 빈 이름이면 'file'(예전 규칙 그대로)
    assert.equal(sanitizeFileName('\u202e\u0085'), 'file');
  });

  test('파일-5 — 정제한 이름이 목록 · 받는 이름에 그대로 실린다(새 파일만 — 옛 행은 그대로)', async () => {
    const { fileId } = await uploadNew(randomBytes(120), { name: 'nul\u202e.txt' });
    assert.equal(fileRow(fileId)?.name, '_nul.txt');
  });

  test('⭐ 파일-1 동시에 올리면 상한을 함께 넘지 않는다 — 끝나는 순간 다시 재어 늦은 쪽은 507 · 판 · 바이트 없음(워크스페이스 · 허브)', async () => {
    for (const [env, scope] of [
      ['HUB_FILES_WORKSPACE_BYTES', 'workspace'],
      ['HUB_FILES_TOTAL_BYTES', 'hub'],
    ] as const) {
      const st0 = (await call('list_files', { workspace: WS, from_agent_id: A })).storage;
      const used = (
        scope === 'workspace' ? st0.workspace_used_bytes : st0.hub_used_bytes
      ) as number;
      const prev = process.env[env];
      process.env[env] = String(used + 100); // 남은 100B 에 80B 둘
      try {
        const ups: { upload_url: string; file_id: string }[] = [];
        for (const name of [`both-${scope}-1.bin`, `both-${scope}-2.bin`]) {
          const u = await call('request_file_upload', {
            workspace: WS,
            name,
            scope: 'workspace',
            from_agent_id: A,
            size: 80,
          });
          assert.ok(u.upload_url, JSON.stringify(u)); // 요청 때는 둘 다 남은 100B 안이다
          ups.push(u);
        }
        const streams = [new PassThrough(), new PassThrough()];
        const reqs = ups.map((u, i) =>
          app.inject({
            method: 'PUT',
            url: `/files/upload/${tokenOf(u.upload_url)}`,
            headers: { 'content-type': 'application/octet-stream' },
            payload: streams[i],
          }),
        );
        // 둘 다 받기를 시작했다(주소를 썼다 = 그 자리에서 남은 용량을 쟀다) — 그 뒤에야 바이트를 끝낸다
        const used2 = () =>
          ups.every(
            (u) =>
              !!db
                .select()
                .from(hubFileTokens)
                .where(eq(hubFileTokens.tokenHash, hashToken(tokenOf(u.upload_url))))
                .get()?.usedAt,
          );
        for (let i = 0; i < 200 && !used2(); i++) await new Promise((r) => setTimeout(r, 10));
        assert.ok(used2(), '두 업로드가 모두 받기를 시작하지 못했다');
        for (const s of streams) s.end(randomBytes(80));
        const res = await Promise.all(reqs);
        assert.deepEqual(
          res.map((r) => r.statusCode).sort(),
          [200, 507],
          res.map((r) => r.body).join('\n'),
        );
        const full = res.find((r) => r.statusCode === 507)!.json();
        assert.equal(full.error, 'storage_full');
        assert.equal(full.scope, scope);
        assert.match(full.message, /대시보드/);
        const st1 = (await call('list_files', { workspace: WS, from_agent_id: A })).storage;
        assert.equal(
          scope === 'workspace' ? st1.workspace_used_bytes : st1.hub_used_bytes,
          used + 80,
          `${scope}: 상한 안 = 한 판만 들어갔다`,
        );
        const late = ups[res.findIndex((r) => r.statusCode === 507)];
        const [row] = versionRows(late.file_id);
        assert.equal(row.status, 'failed');
        assert.equal(row.version, null, '번호도 안 먹는다');
        assert.ok(!existsSync(join(FILES_DIR, row.id)), '판이 되지 못한 바이트는 남지 않는다');
      } finally {
        if (prev === undefined) delete process.env[env];
        else process.env[env] = prev;
      }
    }
  });

  test('⭐ 파일-2 판을 적다 실패하면(DB 예외) 바이트를 버리고 판은 failed · 원문 오류 대신 upload_not_saved · 오류 줄', async () => {
    const buf = randomBytes(300);
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'boom.bin',
      scope: 'workspace',
      from_agent_id: A,
      sha256: sha(buf),
    });
    const v = pendingOf(up.file_id);
    // ready 로 바꾸는 쓰기만 막는 임시 트리거(같은 연결) — markReady 가 던진다(디스크 · 잠금 오류와 같은 꼴)
    sqlite.exec(
      "CREATE TEMP TRIGGER j_ready_boom BEFORE UPDATE OF status ON hub_file_versions WHEN NEW.status = 'ready' BEGIN SELECT RAISE(ABORT, 'j boom'); END;",
    );
    const log = captureLog();
    try {
      const res = await put(tokenOf(up.upload_url), buf);
      assert.equal(res.statusCode, 500, res.body);
      assert.equal(res.json().error, 'upload_not_saved');
      assert.ok(!res.body.includes('j boom'), '원문 오류를 응답에 싣지 않는다');
      assert.ok(!existsSync(join(FILES_DIR, v.id)), '최종 자리의 바이트를 지웠다(고아 바이트 0)');
      assert.equal(versionRows(up.file_id)[0].status, 'failed');
      assert.ok(
        log.lines.some((l) => /^\[Files\] .*j boom.* · code=files\.ready_failed$/.test(l)),
        log.lines.join('\n'),
      );
    } finally {
      log.restore();
      sqlite.exec('DROP TRIGGER IF EXISTS j_ready_boom');
    }
  });

  test('파일-2 스위퍼 — 오래 안 채운 자리를 failed 로 바꿀 때 최종 자리에 남은 바이트도 지운다(이름을 옮긴 뒤 허브가 죽은 꼴)', async () => {
    const up = await call('request_file_upload', {
      workspace: WS,
      name: 'crash.bin',
      scope: 'workspace',
      from_agent_id: A,
    });
    const v = pendingOf(up.file_id);
    const finalPath = join(FILES_DIR, v.id);
    writeFileSync(finalPath, randomBytes(64)); // 옮기고 나서 판을 적기 전에 멈췄다
    db.update(hubFileVersions)
      .set({ createdAt: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString() })
      .where(eq(hubFileVersions.id, v.id))
      .run();
    sweepFilesOnce();
    assert.equal(versionRows(up.file_id)[0].status, 'failed');
    assert.ok(!existsSync(finalPath), 'DB 가 판으로 가리키지 않는 바이트는 남지 않는다');
  });

  test('⭐ 파일-6 디스크에 못 쓰면(조각 · 최종 자리) "다시 보내세요"(400) 가 아니라 storage_write_failed(500) · 오류 줄 · 흔적 없음', async () => {
    for (const where of ['part', 'final'] as const) {
      const buf = randomBytes(256);
      const up = await call('request_file_upload', {
        workspace: WS,
        name: `disk-${where}.bin`,
        scope: 'workspace',
        from_agent_id: A,
      });
      const v = pendingOf(up.file_id);
      // 그 자리에 폴더를 세워 둔다 — 조각 = 열기 실패 · 최종 = 이름 옮기기 실패(디스크 · 권한 오류와 같은 꼴)
      const blocker =
        where === 'part' ? join(FILES_DIR, 'tmp', `${v.id}.part`) : join(FILES_DIR, v.id);
      mkdirSync(blocker, { recursive: true });
      const log = captureLog();
      try {
        const res = await put(tokenOf(up.upload_url), buf);
        assert.equal(res.statusCode, 500, `${where}: ${res.body}`);
        assert.equal(res.json().error, 'storage_write_failed', where);
        assert.equal(res.headers.connection, 'close', `${where}: 남은 본문을 받아 버리지 않고 끊는다(상한 거절과 같다)`);
        assert.doesNotMatch(res.json().message, /다시 보내세요/, where);
        assert.equal(versionRows(up.file_id)[0].status, 'failed', where);
        assert.ok(
          log.lines.some((l) =>
            new RegExp(`^\\[Files\\] write failed: ${v.id} .* · code=files\\.write_failed$`).test(
              l,
            ),
          ),
          `${where}:\n${log.lines.join('\n')}`,
        );
        if (where === 'final')
          assert.ok(!partsLeft().includes(`${v.id}.part`), '조각을 남기지 않는다');
      } finally {
        log.restore();
        rmSync(blocker, { recursive: true, force: true });
      }
    }
  });

  test('⭐ 파일-6 바탕 판을 사용자가 지웠으면 "다른 판이 먼저"(version_conflict) 가 아니라 base_version_deleted', async () => {
    const { fileId } = await uploadNew(randomBytes(400), { name: 'base-gone.bin' });
    await uploadUpdate(fileId, 1, randomBytes(410));
    const up = await call('request_file_update', {
      workspace: WS,
      file_id: fileId,
      base_version: 2,
      from_agent_id: A,
    });
    assert.ok(up.upload_url, JSON.stringify(up));
    const d = await app.inject({ method: 'DELETE', url: `/files/${fileId}/versions/2` }); // 받기 전에 사용자가 v2 를 지웠다
    assert.equal(d.statusCode, 200, d.body);
    const res = await put(tokenOf(up.upload_url), randomBytes(420));
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().error, 'base_version_deleted');
    assert.doesNotMatch(res.json().message, /먼저 올라왔습니다/);
    assert.match(res.json().message, /v2/);
    assert.equal(res.json().latest_version, 1);
    // 진짜 경합(남이 먼저 올림)은 예전 그대로 version_conflict — 위 "동시에 고치면" 시험
    assert.equal(pendingOf(fileId), undefined, '판이 되지 못한 자리는 failed');
  });
});
