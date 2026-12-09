// 파일 보관소 받기 이어받기(10-28 · 소유자 "사무실엔 회색 지대 — 이어받기 · 끊김 · 다시 시도 · 완료 로그").
// 규칙 = src/files/store.ts consumeDownload · parseRange · downloadCommands 머리 · 라우트 = src/api/routes/files.ts.
//
// §1 Range 읽기(순수) · §2 라우트 — 206 · 416 · 쓴 주소는 이어받기만 · 로그 · §3 진짜 소켓 — 끊김 → 같은 주소로 이어받아 sha 같음 ·
// §4 진짜 curl — 툴이 주는 명령 그대로: 처음부터 · 조각에서 이어받기 · 다 받은 조각(416 = 이미 다 받음) · 중계가 연결을 조용히
// 멈춤 → 멈춤 감지 → 셸 고리가 curl 을 새로 띄워 같은 주소로 이어받기 · 끝내 실패 = 종료 ≠ 0 · PowerShell(curl.exe) 같은 꼴
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

// 응답이 안 오면(예: 416 본문을 Fastify 가 거부) 진짜 curl 이 끝없이 기다린다 — 실행기 300초 대신 여기서 실패한다.
const HANG = { timeout: 60_000 };

import { db } from '../src/db';
import { workspaces, projects, agents } from '../src/db/schema';
import { buildApiApp } from '../src/api/index';
import { makeToolHarness } from './helpers';
import * as fileTools from '../src/tools/files';
import {
  parseRange,
  rangeStartOf,
  isResumeRange,
  consumeDownload,
  forgetResumeGrantsForTest,
  downloadCommands,
  STALL_FLAGS,
} from '../src/files/store';

// Windows 에서 그냥 'bash' 는 WSL 이다(127.0.0.1 이 이 프로세스가 아니다) — 다른 시험처럼 Git Bash 를 이름으로
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';

/**
 * 툴이 주는 명령을 진짜 셸로 — ⛔ spawnSync 금지(허브가 이 프로세스 안이라 이벤트 루프를 막으면 curl 이 응답을 영영 못 받는다).
 * 시한을 넘으면 **나무째** 죽인다 — 셸만 죽이면 손자 curl 이 연결을 쥐고 남아 app.close() 가 끝나지 않는다(10-28 실측: 30분 남았다).
 */
function runShell(exe: string, args: string[], ms: number) {
  return new Promise<{ status: number | null; stderr: string }>((resolve) => {
    const win = process.platform === 'win32';
    const p = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: !win });
    let stderr = '';
    p.stderr.on('data', (c) => (stderr += c));
    const kill = setTimeout(() => {
      stderr += `\n[시험] ${ms}ms 안에 안 끝나 나무째 죽였다`;
      if (win) spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)]);
      else process.kill(-(p.pid as number), 'SIGKILL');
    }, ms);
    p.on('close', (status) => {
      clearTimeout(kill);
      resolve({ status, stderr });
    });
  });
}
const runBash = (cmd: string, ms = 20_000) => runShell(BASH, ['-c', cmd], ms);
const hasCurl = () => spawnSync(BASH, ['-c', 'curl --version'], { encoding: 'utf8' }).status === 0;
const FILES_DIR = mkdtempSync(join(tmpdir(), 'hub-files-range-'));
process.env.HUB_FILES_DIR = FILES_DIR;
const WS = 'frange';
const A = 'frange-p-a';
const { call } = makeToolHarness([
  fileTools.registerRequestFileUpload,
  fileTools.registerRequestFileDownload,
]);
let app: FastifyInstance;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const tokenOf = (url: string) => url.split('/').pop() as string;

// 로그 붙잡기 — 라우트가 console.log 로 남기는 [Files] 줄
const logs: string[] = [];
const realLog = console.log;
const files = () => logs.filter((l) => l.startsWith('[Files]'));

before(async () => {
  console.log = (...a: unknown[]) => {
    logs.push(a.map(String).join(' '));
  };
  db.insert(workspaces).values({ id: WS, name: 'range' }).onConflictDoNothing().run();
  db.insert(projects)
    .values({ id: 'frange-p', workspaceId: WS, name: 'p' })
    .onConflictDoNothing()
    .run();
  db.insert(agents)
    .values({ id: A, projectId: 'frange-p', workspaceId: WS, status: 'online' })
    .onConflictDoNothing()
    .run();
  app = await buildApiApp();
});
after(async () => {
  console.log = realLog;
  // 응답을 못 끝낸 연결(돌연변이 · 멈춘 받기)이 남아도 닫기가 기다리지 않게
  app.server.closeAllConnections();
  await app.close();
  rmSync(FILES_DIR, { recursive: true, force: true });
});

async function upload(buf: Buffer, name = 'range.bin') {
  const up = await call('request_file_upload', {
    workspace: WS,
    name,
    scope: 'workspace',
    from_agent_id: A,
    size: buf.length,
    sha256: sha(buf),
  });
  assert.ok(up.upload_url, JSON.stringify(up));
  const res = await app.inject({
    method: 'PUT',
    url: `/files/upload/${tokenOf(up.upload_url)}`,
    headers: { 'content-type': 'application/octet-stream' },
    payload: buf,
  });
  assert.equal(res.statusCode, 200, res.body);
  return up.file_id as string;
}
async function newToken(fileId: string) {
  const d = await call('request_file_download', {
    workspace: WS,
    file_id: fileId,
    from_agent_id: A,
  });
  assert.ok(d.download_url, JSON.stringify(d));
  return { token: tokenOf(d.download_url), d };
}
const get = (token: string, range?: string, ip?: string) =>
  app.inject({
    method: 'GET',
    url: `/files/download/${token}`,
    headers: range ? { range } : {},
    remoteAddress: ip,
  });

describe('§1 Range 읽기', () => {
  test('하나짜리만 — N- · N-M · -K / 끝을 넘으면 크기까지 / 거꾸로 · 여러 범위 · 못 읽음 = null(전체)', () => {
    assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
    assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
    assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=-30', 100), { start: 70, end: 99 });
    assert.deepEqual(parseRange('bytes=-300', 100), { start: 0, end: 99 });
    for (const h of [
      undefined,
      '',
      'bytes=20-10',
      'bytes=0-1,5-6',
      'items=0-5',
      'bytes=-',
      'bytes=a-',
    ])
      assert.equal(parseRange(h, 100), null, String(h));
  });
  test('⭐ 시작이 크기 이상 · 끝에서 0 = unsatisfiable(416)', () => {
    assert.equal(parseRange('bytes=100-', 100), 'unsatisfiable');
    assert.equal(parseRange('bytes=150-200', 100), 'unsatisfiable');
    assert.equal(parseRange('bytes=-0', 100), 'unsatisfiable');
  });
  test('이어받기 시작 — bytes=N-… 의 N · 끝에서 K 꼴은 이어받기가 아니다', () => {
    assert.equal(rangeStartOf('bytes=4096-'), 4096);
    assert.equal(rangeStartOf('bytes=0-'), 0);
    assert.equal(rangeStartOf('bytes=-100'), null);
    assert.equal(rangeStartOf(undefined), null);
  });
  // 중-1(리포트 #2211 "3차 코드 점검" 02 절 · 11-12) — 옛 판정은 rangeStartOf 만 봐서 거꾸로 된 `bytes=1-0`(시작 1)을 이어받기로
  // 받았는데, 라우트의 parseRange 는 그것을 무시해(null) 통째 200 을 보냈다 = 쓴 주소로 파일 전체를 다시 받았다.
  test('⭐ 이어받기 판정 = 라우트가 실제로 따르는 범위(parseRange)로 — 거꾸로 된 범위 · 무시되는 범위는 이어받기가 아니다 (중-1)', () => {
    assert.equal(isResumeRange('bytes=10-', 100), true);
    assert.equal(isResumeRange('bytes=10-19', 100), true);
    assert.equal(isResumeRange('bytes=10-500', 100), true, '끝이 크기를 넘어도 206(크기까지)');
    assert.equal(isResumeRange('bytes=100-', 100), true, '다 받은 조각 = 416(바이트 0) — 예전처럼 이어받기(curl 이 "이미 다 받음"으로 끝낸다)');
    for (const h of ['bytes=1-0', 'bytes=50-10', 'bytes=99-98']) assert.equal(isResumeRange(h, 100), false, `${h}: 거꾸로 → 전체 200`);
    for (const h of ['bytes=0-', 'bytes=0-9', 'bytes=-30', 'bytes=-99', 'bytes=1-2,5-6', 'items=5-', 'bytes=-', undefined])
      assert.equal(isResumeRange(h, 100), false, String(h));
  });
});

describe('§2 라우트 — 206 · 416 · 쓴 주소는 끊긴 받기를 이어받을 때만 · 로그', HANG, () => {
  const buf = randomBytes(300_000);
  let fileId = '';
  before(async () => {
    fileId = await upload(buf);
  });

  test('⭐ Range 없이 = 200 전체 + Accept-Ranges · ETag(sha) · 완료 줄(바이트 · ms · MB/s)', async () => {
    const { token } = await newToken(fileId);
    logs.length = 0;
    const r = await get(token);
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['accept-ranges'], 'bytes');
    assert.equal(r.headers.etag, `"${sha(buf)}"`);
    assert.equal(Number(r.headers['content-length']), buf.length);
    assert.ok(r.rawPayload.equals(buf));
    assert.ok(
      files().some((l) => /\[Files\] download: .* \(300000B.*try 1, ip=/.test(l)),
      files().join('\n'),
    );
    assert.ok(
      files().some((l) =>
        /\[Files\] download done: .* 300000B · \d+ms · [\d.]+MB\/s \(try 1/.test(l),
      ),
      files().join('\n'),
    );
  });

  test('⭐ 첫 사용에 Range = 206 + Content-Range · 그 조각만', async () => {
    const { token } = await newToken(fileId);
    const r = await get(token, 'bytes=100-');
    assert.equal(r.statusCode, 206);
    assert.equal(r.headers['content-range'], `bytes 100-${buf.length - 1}/${buf.length}`);
    assert.equal(Number(r.headers['content-length']), buf.length - 100);
    assert.ok(r.rawPayload.equals(buf.subarray(100)));
  });

  test('⭐ 두 조각(0 ~ N-1 · 그다음 같은 주소로 N-) 을 이으면 sha256 이 같다 — "download resumed" 줄(try 2)', async () => {
    const { token } = await newToken(fileId);
    const a = await get(token, 'bytes=0-99999');
    assert.equal(a.statusCode, 206);
    logs.length = 0;
    const b = await get(token, 'bytes=100000-');
    assert.equal(b.statusCode, 206, b.body);
    assert.equal(sha(Buffer.concat([a.rawPayload, b.rawPayload])), sha(buf));
    assert.ok(
      files().some((l) => /download resumed: .* from 100000 \(200000\/300000B, try 2, ip=/.test(l)),
      files().join('\n'),
    );
  });

  test('⭐ 쓴 주소를 Range 없이 · bytes=0- 로 다시 = 410 token_used(이어받기가 아니다) + 거절 줄(not_resume)', async () => {
    const { token } = await newToken(fileId);
    assert.equal((await get(token)).statusCode, 200);
    logs.length = 0;
    for (const range of [undefined, 'bytes=0-']) {
      const r = await get(token, range);
      assert.equal(r.statusCode, 410, String(range));
      assert.equal(r.json().error, 'token_used');
      assert.match(r.json().message, /같은 명령/);
    }
    assert.ok(
      files().some((l) => /download refused: .* \(token_used · not_resume, ip=/.test(l)),
      files().join('\n'),
    );
  });

  test('⭐ 쓴 주소 + 거꾸로 된 Range(bytes=1-0) = 410 token_used(not_resume) — 파일 전체를 다시 주지 않는다 (중-1)', async () => {
    const { token } = await newToken(fileId);
    assert.equal((await get(token, 'bytes=0-9')).statusCode, 206);
    logs.length = 0;
    for (const range of ['bytes=1-0', 'bytes=200000-100']) {
      const r = await get(token, range);
      assert.equal(r.statusCode, 410, `${range} → ${r.statusCode} · ${r.rawPayload.length}B 가 나갔다`);
      assert.equal(r.json().error, 'token_used');
    }
    assert.ok(
      files().some((l) => /download refused: .* \(token_used · not_resume, ip=/.test(l)),
      files().join('\n'),
    );
    const resumed = await get(token, 'bytes=10-');
    assert.equal(resumed.statusCode, 206, '같은 주소의 진짜 이어받기는 그대로');
    assert.ok(resumed.rawPayload.equals(buf.subarray(10)));
  });

  test('첫 사용의 거꾸로 된 Range 는 예전처럼 무시하고 200 전체(RFC 9110 — 처음 받는 것은 이어받기 판정이 없다)', async () => {
    const { token } = await newToken(fileId);
    const r = await get(token, 'bytes=1-0');
    assert.equal(r.statusCode, 200);
    assert.equal(r.rawPayload.length, buf.length);
  });

  test('⭐ 다른 주소(IP)에서 이어받기 = 410(other_ip)', async () => {
    const { token } = await newToken(fileId);
    assert.equal((await get(token, 'bytes=0-9', '192.168.1.1')).statusCode, 206);
    logs.length = 0;
    const r = await get(token, 'bytes=10-', '192.168.1.2');
    assert.equal(r.statusCode, 410);
    assert.ok(files().some((l) => /other_ip/.test(l)));
    assert.equal(
      (await get(token, 'bytes=10-', '192.168.1.1')).statusCode,
      206,
      '같은 주소면 된다',
    );
  });

  test('재기동(이어받기 기억 없음) 뒤 쓴 주소 = 410(no_grant) → 새 주소면 Range 그대로', async () => {
    const { token } = await newToken(fileId);
    assert.equal((await get(token, 'bytes=0-9')).statusCode, 206);
    forgetResumeGrantsForTest();
    logs.length = 0;
    assert.equal((await get(token, 'bytes=10-')).statusCode, 410);
    assert.ok(files().some((l) => /no_grant/.test(l)));
    const fresh = await newToken(fileId);
    assert.equal((await get(fresh.token, 'bytes=10-')).statusCode, 206);
  });

  test('⭐ 이어받기 창(첫 사용 뒤 resumeMs)이 지나면 410(window)', async () => {
    const { token } = await newToken(fileId);
    const now = Date.now();
    assert.equal(consumeDownload(token, '10.0.0.5', 'bytes=0-9', now, 30 * 60_000).ok, true);
    assert.equal(
      consumeDownload(token, '10.0.0.5', 'bytes=10-', now + 29 * 60_000, 30 * 60_000).ok,
      true,
      '창 안',
    );
    const late = consumeDownload(
      token,
      '10.0.0.5',
      'bytes=20-',
      now + 31 * 60_000,
      31 * 60_000 + 1,
    );
    assert.equal(late.ok, true, '창은 첫 사용부터 — 31분 창이면 31분째도 된다');
    const out = consumeDownload(token, '10.0.0.5', 'bytes=20-', now + 31 * 60_000, 30 * 60_000);
    assert.equal(out.ok, false);
    assert.equal(!out.ok && out.error, 'token_used');
    assert.equal(!out.ok && out.why, 'window', '창이 지났다 — 기억이 없다(no_grant)로 적지 않는다');
    const again = consumeDownload(token, '10.0.0.5', 'bytes=20-', now + 32 * 60_000, 30 * 60_000);
    assert.equal(!again.ok && again.why, 'no_grant', '창이 지난 기억은 한 번 거절한 뒤 치운다');
  });

  test('⭐ 시작이 크기 이상 = 416 + Content-Range: bytes */크기 + "complete already" 줄', async () => {
    const { token } = await newToken(fileId);
    logs.length = 0;
    const r = await get(token, `bytes=${buf.length}-`);
    assert.equal(r.statusCode, 416);
    assert.equal(r.headers['content-range'], `bytes */${buf.length}`);
    assert.ok(files().some((l) => /download complete already/.test(l)));
  });

  test('여러 범위 · 못 읽는 Range = 200 전체(무시)', async () => {
    const { token } = await newToken(fileId);
    const r = await get(token, 'bytes=0-1,5-6');
    assert.equal(r.statusCode, 200);
    assert.equal(r.rawPayload.length, buf.length);
  });
});

describe('§3 진짜 소켓 — 받다가 끊김 → "download aborted"(보낸/보낼) → 같은 주소로 이어받아 sha 같음', HANG, () => {
  test('⭐ 16MB 를 받다가 끊고 받은 만큼부터 이어받는다', async () => {
    const big = randomBytes(16 * 1024 * 1024);
    const fileId = await upload(big, 'big.bin');
    const { token } = await newToken(fileId);
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}/files/download/${token}`;
    logs.length = 0;
    // 받는 쪽이 멈춰 있으면(pause) 소켓 버퍼가 차서 서버가 다 못 보낸다 → 그때 끊는다
    const got: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      const req = http.get(url, (res) => {
        assert.equal(res.statusCode, 200);
        res.once('data', (c: Buffer) => {
          got.push(c);
          res.pause();
          setTimeout(() => {
            req.destroy();
            resolve();
          }, 300);
        });
      });
      req.on('error', () => resolve());
      setTimeout(() => reject(new Error('응답이 안 왔다')), 10_000);
    });
    const deadline = Date.now() + 5_000;
    while (!files().some((l) => /download aborted/.test(l)) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    const aborted = files().find((l) => /download aborted/.test(l)) ?? '';
    assert.match(
      aborted,
      /보낸 \d+\/16777216B · \d+ms \(try 1, ip=127\.0\.0\.1\)/,
      files().join('\n'),
    );
    assert.ok(!files().some((l) => /download done/.test(l)), '끊긴 받기를 완료로 적으면 안 된다');
    const have = Buffer.concat(got);
    const rest = await new Promise<Buffer>((resolve, reject) => {
      http
        .get(url, { headers: { range: `bytes=${have.length}-` } }, (res) => {
          if (res.statusCode !== 206) return reject(new Error(`206 이 아니다: ${res.statusCode}`));
          const parts: Buffer[] = [];
          res.on('data', (c: Buffer) => parts.push(c));
          res.on('end', () => resolve(Buffer.concat(parts)));
        })
        .on('error', reject);
    });
    assert.equal(sha(Buffer.concat([have, rest])), sha(big));
    const deadline2 = Date.now() + 3_000;
    while (!files().some((l) => /download done: .*try 2/.test(l)) && Date.now() < deadline2)
      await new Promise((r) => setTimeout(r, 50));
    assert.ok(
      files().some((l) => /download resumed: .* from \d+ .*try 2/.test(l)),
      files().join('\n'),
    );
    assert.ok(
      files().some((l) => /download done: .*try 2/.test(l)),
      files().join('\n'),
    );
  });
});

describe('§4 명령 — 조각 이름에 sha · 끝까지 받으면 이름 바꾸기 · 진짜 curl 로', HANG, () => {
  test('명령 꼴 — 셸 고리가 curl 을 새로 띄운다(-C - · 멈춤 감지 · curl 의 --retry 없음) · <FILE>.<sha8>.part → <FILE> · PowerShell = curl.exe', () => {
    const s = 'a'.repeat(8) + 'b'.repeat(56);
    const c = downloadCommands('https://192.168.0.9:4001/files/download/t', s);
    assert.match(
      c.curl,
      /^ok=1; for i in 1 2 3 4 5 6; do curl -fsS --cacert .* -C - --speed-limit 1 --speed-time 30 -o "<FILE>\.aaaaaaaa\.part" "https:[^"]+" && \{ mv -f "<FILE>\.aaaaaaaa\.part" "<FILE>"; ok=\$\?; break; \}; sleep 3; done; \[ \$ok = 0 \]$/,
    );
    assert.match(
      c.windows_curl,
      /^\$ok=\$false; foreach \(\$i in 1\.\.6\) \{ curl\.exe -fsS --cacert .* -C - --speed-limit 1 --speed-time 30 -o "<FILE>\.aaaaaaaa\.part" "https:[^"]+"; if \(\$LASTEXITCODE -eq 0\) \{ Move-Item -Force "<FILE>\.aaaaaaaa\.part" "<FILE>"; \$ok=\$true; break \}; Start-Sleep 3 \}; if \(-not \$ok\) \{ throw 'download failed' \}$/,
    );
    assert.equal(c.powershell, c.windows_curl);
    // ⛔ curl 안의 다시 시도는 받은 것을 버리고 Range 없이 처음부터 부른다(10-28 실측) → 쓴 주소라 410
    for (const k of ['curl', 'windows_curl'] as const) assert.doesNotMatch(c[k], /--retry/, k);
  });

  test('툴 응답의 명령은 그 판의 sha 를 조각 이름에 싣는다', async () => {
    const b = randomBytes(1000);
    const id = await upload(b, 'name.bin');
    const { d } = await newToken(id);
    assert.ok(d.commands.curl.includes(`"<FILE>.${sha(b).slice(0, 8)}.part"`), d.commands.curl);
    assert.match(d.note, /같은 명령/);
  });

  test('⭐ 진짜 curl — 처음부터 · 반만 있는 조각에서 이어받기 · 다 받은 조각(416)도 0 으로 끝나 이름이 바뀐다', async (t) => {
    if (!hasCurl()) return t.skip('bash · curl 없음');
    const buf = randomBytes(2 * 1024 * 1024);
    const id = await upload(buf, 'curl.bin');
    if (!app.server.listening) await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as AddressInfo).port;
    const dir = mkdtempSync(join(tmpdir(), 'curl-range-'));
    const target = join(dir, 'out.bin').replace(/\\/g, '/');
    const part = `${target}.${sha(buf).slice(0, 8)}.part`;
    const run = async () => {
      const { token } = await newToken(id);
      return runBash(
        downloadCommands(`http://127.0.0.1:${port}/files/download/${token}`, sha(buf)).curl.replaceAll(
          '<FILE>',
          target,
        ),
      );
    };
    try {
      // ① 처음부터
      let r = await run();
      assert.equal(r.status, 0, r.stderr);
      assert.equal(sha(readFileSync(target)), sha(buf));
      assert.ok(!existsSync(part), '끝까지 받으면 조각 이름은 남지 않는다');
      // ② 반만 받은 조각 → 새 주소 + 같은 명령 = 이어받기
      rmSync(target);
      writeFileSync(part, buf.subarray(0, 1_000_000));
      logs.length = 0;
      r = await run();
      assert.equal(r.status, 0, r.stderr);
      assert.equal(sha(readFileSync(target)), sha(buf));
      assert.ok(
        files().some((l) => /range=1000000-/.test(l)),
        files().join('\n'),
      );
      // ③ 다 받은 조각(이름만 못 바꾼 경우) → 416 → curl 은 0 → 이름이 바뀐다
      rmSync(target);
      writeFileSync(part, buf);
      r = await run();
      assert.equal(r.status, 0, r.stderr);
      assert.equal(sha(readFileSync(target)), sha(buf));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('⭐ 진짜 curl — 연결이 닫히지 않고 멈추면(회색 지대) 멈춤 감지로 끊고 고리가 같은 주소로 이어받는다(허브 resumed · try 2)', async (t) => {
    if (!hasCurl()) return t.skip('bash · curl 없음');
    const buf = randomBytes(16 * 1024 * 1024);
    const id = await upload(buf, 'stall.bin');
    if (!app.server.listening) await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as AddressInfo).port;
    // 사이에 끼운 중계: 첫 연결만 LIMIT 바이트를 넘긴 뒤 멈춘다(양쪽 연결은 열어 둔다 = 조용한 멈춤) · 그다음 연결은 그대로 잇는다
    const LIMIT = 300_000;
    const held: net.Socket[] = [];
    let first = true;
    const relay = net.createServer((c) => {
      const up = net.connect(port, '127.0.0.1');
      held.push(c, up);
      c.pipe(up);
      if (!first) return void up.pipe(c);
      first = false;
      let sent = 0;
      up.on('data', (d: Buffer) => {
        if (sent < LIMIT) {
          const take = d.subarray(0, LIMIT - sent);
          sent += take.length;
          c.write(take);
        }
        if (sent >= LIMIT) up.pause();
      });
    });
    await new Promise<void>((r) => relay.listen(0, '127.0.0.1', r));
    const rport = (relay.address() as AddressInfo).port;
    const dir = mkdtempSync(join(tmpdir(), 'curl-stall-'));
    const target = join(dir, 'out.bin').replace(/\\/g, '/');
    try {
      const { token } = await newToken(id);
      const cmd = downloadCommands(`http://127.0.0.1:${rport}/files/download/${token}`, sha(buf)).curl;
      assert.ok(cmd.includes(STALL_FLAGS), cmd);
      logs.length = 0;
      // 멈춤 감지 30초 → 2초(시험 시간만 줄인다 · 나머지는 툴이 주는 명령 그대로)
      const r = await runBash(
        cmd.replace(STALL_FLAGS, '--speed-limit 1 --speed-time 2').replaceAll('<FILE>', target),
        45_000,
      );
      assert.equal(r.status, 0, r.stderr);
      assert.equal(sha(readFileSync(target)), sha(buf));
      assert.match(r.stderr, /curl: \(28\)/, '첫 시도는 멈춤 감지로 끊겼다');
      assert.ok(
        files().some((l) => new RegExp(`download resumed: ${id} v1 from [1-9]\\d* .*try 2`).test(l)),
        files().join('\n'),
      );
    } finally {
      for (const s of held) s.destroy();
      relay.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('끝내 못 받으면 종료 코드 ≠ 0(여섯 번 시도) · 같은 경로의 옛 파일은 그대로 — 성공으로 속지 않는다', async (t) => {
    if (!hasCurl()) return t.skip('bash · curl 없음');
    if (!app.server.listening) await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as AddressInfo).port;
    const dir = mkdtempSync(join(tmpdir(), 'curl-fail-'));
    const target = join(dir, 'out.bin').replace(/\\/g, '/');
    writeFileSync(target, 'old');
    try {
      const cmd = downloadCommands(
        `http://127.0.0.1:${port}/files/download/${'x'.repeat(43)}`,
        'c'.repeat(64),
      ).curl;
      assert.ok(cmd.includes('sleep 3'), cmd);
      const r = await runBash(cmd.replace('sleep 3', 'sleep 0').replaceAll('<FILE>', target));
      assert.notEqual(r.status, 0, r.stderr);
      assert.equal((r.stderr.match(/curl: \(22\)/g) ?? []).length, 6, r.stderr);
      assert.equal(readFileSync(target, 'utf8'), 'old');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test(
    '⭐ PowerShell(curl.exe) — 반만 있는 조각에서 이어받기 · 끝내 못 받으면 throw(종료 ≠ 0) · 옛 파일 그대로',
    { skip: process.platform !== 'win32' && 'Windows 만' },
    async () => {
      const buf = randomBytes(1024 * 1024);
      const id = await upload(buf, 'ps.bin');
      if (!app.server.listening) await app.listen({ port: 0, host: '127.0.0.1' });
      const port = (app.server.address() as AddressInfo).port;
      const dir = mkdtempSync(join(tmpdir(), 'ps-range-'));
      const target = join(dir, 'out.bin');
      const part = `${target}.${sha(buf).slice(0, 8)}.part`;
      // 따옴표가 섞인 한 줄을 그대로 넘기려고 -EncodedCommand(UTF-16LE base64)
      const ps = (cmd: string) =>
        runShell(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(cmd, 'utf16le').toString('base64')],
          30_000,
        );
      try {
        writeFileSync(part, buf.subarray(0, 400_000));
        const { token } = await newToken(id);
        logs.length = 0;
        let r = await ps(
          downloadCommands(`http://127.0.0.1:${port}/files/download/${token}`, sha(buf)).windows_curl.replaceAll(
            '<FILE>',
            target,
          ),
        );
        assert.equal(r.status, 0, r.stderr);
        assert.equal(sha(readFileSync(target)), sha(buf));
        assert.ok(!existsSync(part), '끝까지 받으면 조각 이름은 남지 않는다');
        assert.ok(
          files().some((l) => /range=400000-/.test(l)),
          files().join('\n'),
        );
        const bad = downloadCommands(
          `http://127.0.0.1:${port}/files/download/${'x'.repeat(43)}`,
          sha(buf),
        ).windows_curl;
        assert.ok(bad.includes('Start-Sleep 3'), bad);
        r = await ps(bad.replace('Start-Sleep 3', 'Start-Sleep 0').replaceAll('<FILE>', target));
        assert.notEqual(r.status, 0, r.stderr);
        assert.match(r.stderr, /download failed/);
        assert.equal(sha(readFileSync(target)), sha(buf), '옛 파일 그대로');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
