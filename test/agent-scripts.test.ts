// 허브가 권하는 스크립트(src/agent-scripts/) — 목록 계약 + 내려주기 + **받은 스크립트를 진짜 HTTP 허브에 대고 돌린다**.
//   ① 목록 계약 — 모든 항목에 저절로 걸린다: 이름이 안전 · 파일을 읽었다 · CR 없음 · 자리표시가 남지 않는다 · bash -n ·
//      쓰는 법·필요한 것·종료 코드가 있다(새 스크립트를 더하면 행동 테스트만 쓰면 된다)
//   ② 내려주기 — 받은 호스트로 주소를 채운다 · 목록의 sha256·크기 = 받은 본문 · 없는 이름은 404 · 위험한 주소는 안 넣는다
//   ③ wait-inbox.sh — 새 메시지(0) · 시간 초과(2) · 없는 ID(4) · 일시 오류는 재시도(3 — 4 가 아니다) · 연결 실패(3) ·
//      공백·# 가 든 ID · 사용법(1) · 허브에서 안 받은 원본(1)
// ⚠️ 스크립트는 **비동기** spawn 으로 돌린다 — 허브가 이 프로세스 안에 떠 있어서 spawnSync 면 응답을 못 한다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { hostPolicy } from '../src/util/host-check';
import https from 'node:https';
import { setHubTlsForTest } from '../src/util/hub-tls';
import { listenDual } from '../src/util/dual-port';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { freePort as freeTlsPort, makeTestTls } from './tls-helper';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  AGENT_SCRIPTS,
  HUB_BASE_TOKEN,
  WAIT_INBOX_SCRIPT,
  availableScripts,
  isSafeBase,
  renderAgentScript,
} from '../src/agent-scripts/catalog';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { registerReadMessages } from '../src/tools/read-messages';
import { db, sqlite } from '../src/db';
import { agents } from '../src/db/schema';
import { makeToolHarness } from './helpers';
import { readDaily, resetReadAuthForTest } from '../src/auth/read-auth';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerSendMessage,
  registerReadMessages,
]);

const WS = 'scr';
const X = `${WS}-p-x`;
const Y = `${WS}-p-y`;
const ODD = 'scr odd#id';

/** 윈도우에서는 Git Bash 를 콕 집는다 — PATH 의 bash 가 WSL 이면 127.0.0.1 이 다른 기계다. */
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');

let app: FastifyInstance;
let PORT = 0;
let base = '';
const savedPortApi = process.env.PORT_API;
let waitScript = '';

interface Run {
  code: number | null;
  out: string;
  err: string;
  ms: number;
}
function runBash(file: string, args: string[], env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const p = spawn(BASH, [posix(file), ...args], { env: { ...process.env, HUB: '', ...env } });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const killer = setTimeout(() => p.kill(), 60_000);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      resolve({ code, out: out.trim(), err: err.trim(), ms: Date.now() - t0 });
    });
  });
}

async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

/** #1117 ⑦ 잘림 방지 모양 — 바깥 줄은 주석 · 빈 줄 · (ps1) param · 위치 인자 끄기 속성(아무것도 안 돈다) 뿐 · 감싸는 줄 · 끝에서 둘째 = 닫는 } · 끝 = 부르는 줄. */
function assertGuarded(file: string, text: string): void {
  const sh = file.endsWith('.sh');
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const open = sh ? 'main() {' : 'function Main {';
  const call = sh ? '{ main "$@"; }' : 'Main';
  assert.equal(
    lines[lines.length - 1],
    call,
    `맨 끝 줄이 ${call} 가 아니다 — 받다가 끊기면 앞부분만 돈다`,
  );
  assert.equal(lines[lines.length - 2], '}', '부르는 줄 바로 앞이 감싸기를 닫는 } 가 아니다');
  const at = lines.indexOf(open);
  assert.ok(at > 0, `${open} 줄이 없다`);
  for (let i = 0; i < at; i++) {
    const ok = /^\s*(#|$)/.test(lines[i]) || (!sh && (/^param\(/.test(lines[i]) || lines[i] === '[CmdletBinding(PositionalBinding = $false)]'));
    assert.ok(ok, `감싸기 밖에서 도는 줄 ${i + 1}: ${lines[i].slice(0, 60)}`);
  }
}

/** 끊을 자리 — 본문 곳곳(고르게) + 닫는 } 줄과 부르는 줄의 모든 앞부분(부르는 줄이 가장 위험하다 — `main` 만 남으면 인자 없이 돈다). */
function cutPoints(text: string, spread: number): number[] {
  const body = text.replace(/\n+$/, '');
  const callLine = body.lastIndexOf('\n') + 1;
  const closeLine = body.lastIndexOf('\n', callLine - 2) + 1;
  const pts = new Set<number>();
  for (let k = 1; k <= spread; k++) pts.add(Math.floor((closeLine * k) / (spread + 1)));
  for (let n = closeLine; n < body.length; n++) pts.add(n);
  return [...pts].filter((n) => n > 0 && n < body.length).sort((a, b) => a - b);
}

before(async () => {
  for (const laptop of ['x', 'y']) {
    const r = await call('register_agent', { workspace: WS, project: 'p', laptop });
    assert.ok(!r.error, `셋업 실패: ${JSON.stringify(r)}`);
  }
  db.insert(agents).values({ id: ODD, projectId: 'p', workspaceId: WS, status: 'online' }).run();

  // 목록 시험은 이름(hub.test)으로 온다 — 평문 허브는 Host 를 보므로(src/util/host-check.ts) 그 이름을 받게 한다
  app = await buildApiApp({ hostPolicy: hostPolicy({ tls: false, bindHost: '127.0.0.1', env: { HUB_ALLOWED_HOSTS: 'hub.test' } }) });
  await app.listen({ port: 0, host: '127.0.0.1' });
  PORT = (app.server.address() as AddressInfo).port;
  // 내려주는 스크립트의 허브 주소 = 요청 호스트 + PORT_API — 이 테스트의 허브가 듣는 포트로 맞춘다.
  process.env.PORT_API = String(PORT);
  base = `http://127.0.0.1:${PORT}`;

  // 에이전트가 하듯 HTTP 로 받아 파일로 둔다.
  const res = await fetch(`${base}/scripts/${WAIT_INBOX_SCRIPT}`);
  assert.equal(res.status, 200, '대기 스크립트를 못 받았다');
  waitScript = join(TEST_TMP_DIR, WAIT_INBOX_SCRIPT);
  writeFileSync(waitScript, await res.text());
});

after(async () => {
  if (savedPortApi === undefined) delete process.env.PORT_API;
  else process.env.PORT_API = savedPortApi;
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('① 목록 계약 — 모든 항목에', () => {
  test('항목이 있고, 전부 파일을 읽었다(빠진 것 없이)', () => {
    assert.ok(AGENT_SCRIPTS.length >= 1, '목록이 비었다 — 아래 검사가 아무것도 안 본다');
    assert.deepEqual(
      availableScripts().map((s) => s.file),
      AGENT_SCRIPTS.map((s) => s.file),
      '목록에 있는데 파일을 못 읽은 항목이 있다',
    );
  });

  for (const s of AGENT_SCRIPTS) {
    test(`${s.file} — 이름·줄바꿈·자리표시·bash -n·설명`, () => {
      assert.match(s.file, /^[a-z0-9][a-z0-9.-]*$/);
      const raw = readFileSync(join(process.cwd(), 'src', 'agent-scripts', s.file), 'utf8');
      assert.equal(raw.includes('\r'), false, 'CR 이 섞였다 — 맥·리눅스 bash 에서 깨진다');
      if (s.file.endsWith('.sh')) assert.ok(raw.startsWith('#!/usr/bin/env bash\n'), 'shebang');
      assert.ok(raw.includes(HUB_BASE_TOKEN), '허브 주소 자리표시가 없다');

      const text = renderAgentScript(s.file, 'http://192.168.1.200:4001');
      assert.ok(text, '본문을 못 만들었다');
      assert.equal(text.includes('__HUB_REST_BASE__'), false, '자리표시가 남았다');
      // 언어 자리(다국어 3단계 · __HUB_LANG__)를 쓰는 스크립트도 남기지 않는다(꼴 = 자리표시 이름 · `__HUB_*__` 같은 모양 검사 글은 빼고)
      assert.deepEqual(text.match(/__HUB_[A-Z_]+__/g) ?? [], [], '내려준 본문에 자리표시가 남았다');
      assert.ok(text.includes('http://192.168.1.200:4001'), '주소가 안 들어갔다');
      if (s.file.endsWith('.sh')) {
        const f = join(TEST_TMP_DIR, `syntax-${s.file}`);
        writeFileSync(f, text);
        const r = spawnSync(BASH, ['-n', posix(f)], { encoding: 'utf8' });
        assert.equal(r.status, 0, `bash -n 실패: ${r.stderr}`);
      }
      assertGuarded(s.file, text);
      assert.ok(s.summary && s.usage && s.feature, '설명이 비었다');
      assert.ok(s.requires.length > 0, '필요한 것이 비었다');
      assert.ok(s.exitCodes['0'], '종료 코드 0 의 뜻이 없다');
    });
  }
});

describe('② 내려주기 — GET /scripts · GET /scripts/:file', () => {
  test('목록 — 받은 호스트로 주소를 채우고, sha256·크기가 그 주소로 받은 본문과 같다', async () => {
    const host = `hub.test:${PORT}`;
    const res = await app.inject({ method: 'GET', url: '/scripts', headers: { host } });
    assert.equal(res.statusCode, 200);
    const idx = res.json() as {
      how: string;
      scripts: Array<{ file: string; url: string; sha256: string; bytes: number }>;
    };
    assert.ok(idx.how);
    assert.deepEqual(
      idx.scripts.map((s) => s.file),
      AGENT_SCRIPTS.map((s) => s.file),
    );
    for (const s of idx.scripts) {
      assert.equal(s.url, `http://hub.test:${PORT}/scripts/${s.file}`);
      const got = await app.inject({
        method: 'GET',
        url: new URL(s.url).pathname,
        headers: { host },
      });
      assert.equal(got.statusCode, 200);
      assert.equal(got.headers['content-type'], 'text/plain; charset=utf-8');
      assert.equal(got.headers['x-content-type-options'], 'nosniff');
      assert.equal(createHash('sha256').update(got.body, 'utf8').digest('hex'), s.sha256);
      assert.equal(Buffer.byteLength(got.body, 'utf8'), s.bytes);
    }
  });

  test('본문 — 허브 주소가 받은 호스트로 들어가 있다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/scripts/${WAIT_INBOX_SCRIPT}`,
      headers: { host: `10.0.0.7:${PORT}` },
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.includes(`HUB="\${HUB:-http://10.0.0.7:${PORT}}"`), res.body.slice(0, 400));
  });

  test('없는 이름은 404 — 무엇이 있는지 알려 준다 · 목록 밖 파일은 안 나간다', async () => {
    for (const url of ['/scripts/nope.sh', '/scripts/catalog.ts', '/scripts/..%2Fcatalog.ts']) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 404, url);
      assert.deepEqual(
        res.json().available,
        AGENT_SCRIPTS.map((s) => s.file),
      );
    }
  });

  test('⛔ 위험한 모양의 주소는 스크립트에 안 넣는다 (Host 헤더로 명령을 심지 못하게)', async () => {
    for (const bad of [
      'http://a$(touch x):4001',
      "http://a'b:4001",
      'http://a b:4001',
      'http://a;b',
      'http://x/`y`',
      'ftp://x',
    ]) {
      assert.equal(isSafeBase(bad), false, bad);
    }
    for (const good of [
      'http://192.168.1.200:4001',
      'http://hub.lan:8080',
      'http://[fe80::1]:4001',
      'https://hub.example.com/hub',
    ]) {
      assert.equal(isSafeBase(good), true, good);
    }
    // 평문 허브는 그런 Host 를 라우트 앞에서 막는다(403 · src/util/host-check.ts) — HTTPS 허브는 Host 를 안 보므로
    // 스크립트 쪽 거름(isSafeBase)은 검사 없이도 따로 본다
    for (const open of [false, true]) {
      const a = open ? await buildApiApp({ hostPolicy: null }) : app;
      try {
        const res = await a.inject({
          method: 'GET',
          url: `/scripts/${WAIT_INBOX_SCRIPT}`,
          headers: { host: 'evil$(touch pwned).test:4001' },
        });
        assert.ok((open ? [200, 400] : [403]).includes(res.statusCode), String(res.statusCode));
        assert.equal(res.body.includes('$(touch'), false, '명령이 스크립트에 들어갔다');
      } finally {
        if (a !== app) await a.close();
      }
    }
  });

  test('앞단 주소(HUB_FILES_PUBLIC_BASE) — 경로까지 쓰고, 이상한 모양이면 400', async () => {
    process.env.HUB_FILES_PUBLIC_BASE = 'http://hub.lan:8080/hub/';
    try {
      const ok = await app.inject({ method: 'GET', url: '/scripts' });
      assert.equal(
        ok.json().scripts[0].url,
        `http://hub.lan:8080/hub/scripts/${AGENT_SCRIPTS[0].file}`,
      );
      process.env.HUB_FILES_PUBLIC_BASE = 'http://hub.lan:8080/a b';
      const bad = await app.inject({ method: 'GET', url: `/scripts/${WAIT_INBOX_SCRIPT}` });
      assert.equal(bad.statusCode, 400);
      assert.equal(bad.body.includes('#!/usr/bin/env bash'), false);
    } finally {
      delete process.env.HUB_FILES_PUBLIC_BASE;
    }
  });
});

describe('③ wait-inbox.sh — 진짜 HTTP 허브에 대고 돈다', () => {
  test('새 메시지가 있으면 0 NEW — 받은 주소 그대로(HUB 없이)', async () => {
    const sent = await call('send_message', {
      from_agent_id: X,
      targets: [Y],
      content: 'hello',
      type: 'notify',
      workspace: WS,
    });
    assert.ok(sent.msg_id, `셋업 실패: ${JSON.stringify(sent)}`);
    const r = await runBash(waitScript, [Y, '0.2', '10']);
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.match(r.out, /^NEW \d\d:\d\d:\d\d \{"agentId":"scr-p-y","pending":1,/);
  });

  test('받고 나면 2 TIMEOUT — 다시 띄울 일만 남는다', async () => {
    const got = await call('read_messages', { agent_id: Y });
    assert.equal(got.count, 1, '셋업: 기본 모드로 받았다');
    const r = await runBash(waitScript, [Y, '0.2', '1']);
    assert.equal(r.code, 2, JSON.stringify(r));
    assert.match(r.out, /^TIMEOUT .*"pending":0/);
  });

  test('없는 ID 는 4 BAD_AGENT — 기다리지 않고 바로', async () => {
    const r = await runBash(waitScript, ['no-such-agent', '0.2', '30']);
    assert.equal(r.code, 4, JSON.stringify(r));
    assert.match(r.out, /^BAD_AGENT .*not found/);
    assert.ok(r.ms < 15_000, `바로 끝나야 하는데 ${r.ms}ms`);
  });

  test('로그인 머리 — 토큰 파일이 있으면 Authorization: Bearer 로 싣는다(허브는 지금 세기만 · 3단계 ①) · 출력에 토큰 0', async () => {
    const tokFile = join(TEST_TMP_DIR, 'wait-inbox-token');
    writeFileSync(tokFile, 'not-a-hub-token-wait-inbox\n');
    resetReadAuthForTest();
    const r = await runBash(waitScript, [Y, '0.2', '1'], { HUB_TOKEN_FILE: tokFile });
    assert.equal(r.code, 2, `막지 않는다 — 머리가 있어도 같은 답(TIMEOUT) · code=${r.code}`);
    assert.ok(!`${r.out}${r.err}`.includes('not-a-hub-token'), '출력에 토큰 0');
    const rows = readDaily('0000-00-00').filter((x) => x.route === 'inbox');
    assert.ok(rows.some((x) => x.kind === 'other' && x.requests >= 1), `허브가 본 갈래: ${rows.map((x) => x.kind).join(',')}`);
    assert.ok(!rows.some((x) => x.kind === 'none'), '머리 없이 부르지 않았다');
  });

  test('공백·# 가 든 ID 도 주소에 맞게 인코딩해서 받는다', async () => {
    const sent = await call('send_message', {
      from_agent_id: X,
      targets: [ODD],
      content: 'odd',
      type: 'notify',
      workspace: WS,
    });
    assert.ok(sent.msg_id, `셋업 실패: ${JSON.stringify(sent)}`);
    const r = await runBash(waitScript, [ODD, '0.2', '10']);
    assert.equal(r.code, 0, JSON.stringify(r));
    assert.ok(r.out.includes(`"agentId":"${ODD}"`), r.out);
  });

  test('⭐ 일시 오류(5xx)는 재시도한다 — 본문에 "error" 가 있어도 BAD_AGENT 가 아니다', async () => {
    const bad: Server = createServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          statusCode: 500,
          error: 'Internal Server Error',
          message: 'database is locked',
        }),
      );
    });
    await new Promise<void>((r) => bad.listen(0, '127.0.0.1', r));
    try {
      const port = (bad.address() as AddressInfo).port;
      const r = await runBash(waitScript, [Y, '0.1', '30'], {
        HUB: `http://127.0.0.1:${port}`,
        WAIT_INBOX_MAX_FAILS: '3',
      });
      assert.equal(r.code, 3, JSON.stringify(r));
      assert.match(r.out, /^HUB_UNREACHABLE .*last=\[500\] /);
    } finally {
      await new Promise<void>((r) => bad.close(() => r()));
    }
  });

  test('401 은 5 LOGIN_REQUIRED — 세지 않고 한 번에 끝난다(다시 해도 안 풀린다 · 3단계 ② 앞 · 할 일 본문 그대로)', async () => {
    let hits = 0;
    const gate: Server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'login_required', todo: '사람이 그 기기에서 /mcp 로 다시 로그인' }));
    });
    await new Promise<void>((r) => gate.listen(0, '127.0.0.1', r));
    try {
      const port = (gate.address() as AddressInfo).port;
      // 실패로 세면 50번(약 5초) 뒤 3 이 된다 — 한 번에 5 여야 한다
      const r = await runBash(waitScript, [Y, '0.1', '30'], {
        HUB: `http://127.0.0.1:${port}`,
        WAIT_INBOX_MAX_FAILS: '50',
      });
      assert.equal(r.code, 5, JSON.stringify(r));
      assert.match(r.out, /^LOGIN_REQUIRED \d\d:\d\d:\d\d \{"error":"login_required"/);
      assert.equal(hits, 1, `한 번 받고 끝나야 하는데 ${hits}번 불렀다`);
    } finally {
      await new Promise<void>((r) => gate.close(() => r()));
    }
  });

  test('426(HTTPS 허브를 http 주소로) 은 1 — 세지 않고 한 번에 끝난다 · https 주소를 알린다(다시 띄워도 안 된다)', async () => {
    let hits = 0;
    const guide: Server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(426, { 'content-type': 'application/json', upgrade: 'TLS/1.2, HTTP/1.1' });
      res.end(JSON.stringify({ error: 'https_required' }));
    });
    await new Promise<void>((r) => guide.listen(0, '127.0.0.1', r));
    try {
      const port = (guide.address() as AddressInfo).port;
      // counted as a transient failure it would take 50 tries (about 5 s) and end in 3
      const r = await runBash(waitScript, [Y, '0.1', '30'], {
        HUB: `http://127.0.0.1:${port}`,
        WAIT_INBOX_MAX_FAILS: '50',
      });
      assert.equal(r.code, 1, JSON.stringify(r));
      assert.equal(hits, 1, `한 번 받고 끝나야 하는데 ${hits}번 불렀다`);
      assert.ok(r.err.includes(`HUB=https://127.0.0.1:${port}`), r.err);
      assert.equal(r.out, '', '결과 태그 줄 없음(1 = 고칠 것 — 다른 1 과 같다)');
    } finally {
      await new Promise<void>((r) => guide.close(() => r()));
    }
  });

  test('허브에 닿지 않으면 3 HUB_UNREACHABLE — 연속 실패를 센다', async () => {
    const closed = await freePort();
    const r = await runBash(waitScript, [Y, '0.1', '60'], {
      HUB: `http://127.0.0.1:${closed}`,
      WAIT_INBOX_MAX_FAILS: '2',
    });
    assert.equal(r.code, 3, JSON.stringify(r));
    assert.match(r.out, /^HUB_UNREACHABLE .*last=\[000\]/);
  });

  test('사용법이 틀리면 1 — ID 없음 · 간격·최대초가 숫자가 아님 · 간격 0(쉬지 않고 허브를 친다 · 11-13 #2211 하 8.7)', async () => {
    // 최대초를 짧게 준다 — 검사가 빠지면 7000초를 돌지 않고 다른 코드로 금방 끝나 빨개지게
    for (const args of [[], [Y, 'abc', '3'], [Y, '1', 'x'], [Y, '0', '2'], [Y, '0.0', '2'], [Y, '00', '2']]) {
      const r = await runBash(waitScript, args);
      assert.equal(r.code, 1, `${JSON.stringify(args)} → ${JSON.stringify(r)}`);
      assert.ok(r.err.includes('사용:'), r.err);
    }
  });

  test('허브에서 안 받은 원본(자리표시 그대로)은 1 — 주소 없이 엉뚱한 곳을 부르지 않는다', async () => {
    const raw = join(TEST_TMP_DIR, 'raw-wait-inbox.sh');
    writeFileSync(
      raw,
      readFileSync(join(process.cwd(), 'src', 'agent-scripts', WAIT_INBOX_SCRIPT), 'utf8'),
    );
    // 안 받은 사본의 글은 영어(다국어 3단계 — 언어 자리가 그대로 · test/i18n-scripts.test.ts ④) · 한국어는 HUB_SCRIPT_LANG=ko
    const r = await runBash(raw, [Y, '0.2', '1']);
    assert.equal(r.code, 1, JSON.stringify(r));
    assert.ok(r.err.includes('No hub address'), r.err);
    const ko = await runBash(raw, [Y, '0.2', '1'], { HUB_SCRIPT_LANG: 'ko' });
    assert.equal(ko.code, 1, JSON.stringify(ko));
    assert.ok(ko.err.includes('허브 주소가 없다'), ko.err);
  });
});

describe('④ wait-inbox.sh — HTTPS 허브(CA · 폐기 목록 · 같은 포트에 평문 갈래)에 대고 돈다', () => {
  test('허브 CA 로 붙는다(HUB_CA) · 인증서 파일이 없으면 1(설정 — 3 은 "허브 상태 확인" · 11-13 #2211 하 8.5) — 기다리지 않고 이유를 말한다', async () => {
    const sport = await freeTlsPort();
    const fx = mkdtempSync(join(tmpdir(), 'wait-tls-'));
    const tls = makeTestTls(fx, sport); // 폐기 목록 주소 = 이 시험 허브(Windows curl 이 받아 본다)
    setHubTlsForTest(tls);
    const sapp = await buildApiApp({ tls });
    await sapp.ready();
    const plain = createServer(
      createPlainRestGuide(() => ({
        mcpPort: 4000,
        apiPort: sport,
        fingerprint: tls.fingerprint256,
        caPem: tls.ca,
        crl: tls.crl,
      })),
    );
    const dual = await listenDual({
      port: sport,
      host: '127.0.0.1',
      tls: sapp.server as unknown as import('node:https').Server,
      plain,
    });
    const saved = process.env.PORT_API;
    process.env.PORT_API = String(sport);
    try {
      const text = await new Promise<string>((resolve, reject) => {
        https
          .get(
            { host: '127.0.0.1', port: sport, path: `/scripts/${WAIT_INBOX_SCRIPT}`, ca: tls.ca },
            (res) => {
              let b = '';
              res.setEncoding('utf8');
              res.on('data', (d: string) => (b += d));
              res.on('end', () => resolve(b));
            },
          )
          .on('error', reject);
      });
      assert.ok(
        text.includes(`HUB="\${HUB:-https://127.0.0.1:${sport}}"`),
        '내려준 스크립트의 허브 주소가 https',
      );
      const file = join(TEST_TMP_DIR, 'wait-inbox-https.sh');
      writeFileSync(file, text);
      const ok = await runBash(file, ['no-such-agent', '0.2', '10'], {
        HUB_CA: posix(join(fx, 'ca.pem')),
      });
      assert.equal(ok.code, 4, `인증서로 TLS 를 넘어 허브 답(404)까지 — ${JSON.stringify(ok)}`);
      const noCa = await runBash(file, ['no-such-agent', '0.2', '10'], {
        HUB_CA: posix(join(fx, 'nope.pem')),
      });
      assert.equal(noCa.code, 1, JSON.stringify(noCa));
      assert.match(noCa.err, /인증서 파일이 없다/);
    } finally {
      if (saved === undefined) delete process.env.PORT_API;
      else process.env.PORT_API = saved;
      setHubTlsForTest(null);
      dual.close();
      await sapp.close();
    }
  });
});

// #1117 ⑦ — 받다가 끊긴 스크립트(앞부분만 받은 파일)를 돌려도 아무 명령도 안 돈다. 감싸기(①의 모양)가 빠지면 여기서 걸린다:
// .sh 는 bash -x 의 추적 줄(+)이 하나도 없어야 하고, .ps1 은 본문 첫 검사(HUB 모양)의 말이 나오면 안 된다.
const PS = 'powershell.exe';
const HAS_PS =
  process.platform === 'win32' && spawnSync(PS, ['-NoProfile', '-Command', 'exit 0']).status === 0;

describe('⑤ 잘림 방지 — 받다가 끊긴 파일은 아무것도 안 한다', () => {
  for (const s of AGENT_SCRIPTS.filter((x) => x.file.endsWith('.sh'))) {
    test(`${s.file} — 어디서 끊겨도 실행되는 명령 0(bash -x)`, () => {
      const text = renderAgentScript(s.file, 'http://192.168.1.200:4001');
      assert.ok(text, '본문을 못 만들었다');
      const cuts = cutPoints(text, 8);
      assert.ok(cuts.length >= 10, '끊을 자리가 너무 적다');
      for (const n of cuts) {
        const f = join(TEST_TMP_DIR, `cut-${n}-${s.file}`);
        writeFileSync(f, text.slice(0, n));
        const r = spawnSync(BASH, ['-x', posix(f)], {
          encoding: 'utf8',
          env: { ...process.env, HUB: '' },
          timeout: 30_000,
        });
        const traced = (r.stderr ?? '').split('\n').filter((l) => /^\++ /.test(l));
        assert.deepEqual(traced, [], `${n}자에서 끊긴 파일이 명령을 실행했다`);
        assert.equal(r.stdout, '', `${n}자에서 끊긴 파일이 무언가 찍었다`);
        assert.ok(r.status === 0 || r.status === 2, `${n}자: 종료 ${r.status} — ${r.stderr}`);
      }
    });
  }

  for (const s of AGENT_SCRIPTS.filter((x) => x.file.endsWith('.ps1'))) {
    test(
      `${s.file} — 끊긴 파일은 본문이 안 돈다(PowerShell)`,
      { skip: HAS_PS ? false : 'PowerShell 없음' },
      () => {
        const text = renderAgentScript(s.file, 'http://192.168.1.200:4001');
        assert.ok(text, '본문을 못 만들었다');
        // PowerShell 은 파일을 통째로 읽은 뒤 돌린다 — 블록 중간에서 끊긴 파일은 감싸기가 없어도 안 돈다. 위험한 것은 맨 바깥 문장
        // 사이에서 끊긴 파일이다 → 본문 첫 검사(HUB 모양) 줄 바로 뒤에서도 끊는다(감싸기가 없으면 거기까지가 온전한 스크립트다).
        const check = text.indexOf("if ($Hub -notmatch '^https://')");
        assert.ok(check > 0, 'HUB 검사 줄을 못 찾았다');
        const afterCheck = text.indexOf('\n', check) + 1;
        for (const n of [...cutPoints(text, 3), afterCheck]) {
          const f = join(TEST_TMP_DIR, `cut-${n}-${s.file}`);
          writeFileSync(f, text.slice(0, n));
          // HUB 를 https 가 아닌 값으로 — 본문이 돌면 첫 검사에서 "HUB 는 허브의 https REST 주소여야 한다" 를 찍고 끝난다
          const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], {
            encoding: 'utf8',
            env: { ...process.env, HUB: 'not-https' },
            timeout: 60_000,
          });
          const all = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
          assert.equal(
            all.includes('HUB 는 허브의'),
            false,
            `${n}자에서 끊긴 파일이 본문을 돌렸다`,
          );
          assert.equal(all.includes('✅'), false, `${n}자에서 끊긴 파일이 끝까지 돌았다`);
        }
      },
    );
  }
});
