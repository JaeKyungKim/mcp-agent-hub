// scripts/warm-boot.sh — 배포가 옛 허브를 멈추기 **전에** 새 코드를 옆 포트·DB 사본으로 띄워 보는 예행 기동.
//   ① 진짜 허브(이 저장소의 start-server.js)를 VACUUM INTO 사본으로 띄워 /health 가 HEAD 를 말하는지 보고 끈다
//      — 원본 DB 는 한 바이트도 안 바뀌고(-wal·-shm 도 안 생긴다) 임시 폴더는 지워진다
//   ①-e 라이브와 같은 session(LAN + HTTPS · 11-09 리포트 #2211 중-5) — 진짜 허브가 인증 기동 길로 뜨고 키는 예행 임시 폴더에만
//   ② 격리 계약: HUB_TOKEN · 부르는 쪽 HUB_HOST · HUB_DATA_DIR 는 넘기지 않는다 · DB 는 사본 · 보관소·미러·키 폴더는 임시(끝나면 지움)
//      · FEATURE_GUIDE_REPOS={}
//   ②-b 받는 주소 = ecosystem.config.js(그 .env)의 mcp-hub 값 · WARM_ENV_DIR · ②-c WARM_HUB_HOST 덮기 · 못 읽으면 넘기지 않고 까닭
//   ③ 실패는 전부 5 이고 **띄운 프로세스는 반드시 끈다**(다른 커밋 · 죽음 · 시간 초과) · 죽으면 시간 초과를 기다리지 않는다
//   ④ 준비 실패는 1 이고 아무것도 띄우지 않는다(포트가 쓰이는 중 · DB 원본 없음) · --check 는 포트만 본다
//   ⑤ deploy-live.sh 배선 — 예행 기동이 pm2 stop **앞**에 있고, 실패하면 실행 폴더를 옛 커밋으로 되돌리고 5 로 끝난다
//   ⑤-b --restart(인증서를 바꿨을 때) — 코드가 그대로여도 재기동 · 같은 커밋이면 백업 이름에 시각
//   ⑤-c 예행 기동 env = 실행 폴더(WARM_ENV_DIR="$LIVE") · 재기동 줄에 예행 모드
//   ⑧ 의존성(10-28) — lock 이 바뀌면 실행 폴더에서 npm ci 를 돌지 않는다(옆 폴더 → 예행 기동 그 폴더 → 멈춘 동안 바꿔 끼우기 · stage-deps.sh)
//   ⑨ 모드 줄 — 기동 로그의 MCP 로그인 길 줄(진짜 로거가 만든 그대로)에서 · ⑩ REST 기동 실패 줄이면 시간 초과 전에 5
//   ⑪ 확인 curl 의 CA 후보 ① = 띄우는 폴더 옆 mcphub-tls(띄운 허브의 기본 자리) · ⑪-b 후보 ② = 이 스크립트 저장소 옆(묶은 판의 자리)
// 왜 있나·근거(10-12 06:32 배포 기동 19초)는 스크립트 머리에.
import { TEST_DB_PATH } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { connect, createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { makeTestTls } from './tls-helper';
import { log, setLogSinksForTest, type LogDef } from '../src/util/log';
import { EV } from '../src/util/log-events';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'scripts', 'warm-boot.sh');
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');
/** 이 Windows 허브 PC 의 라이브 배포 길 — 스크립트가 netstat -ano · tasklist · taskkill · cygpath 를 쓴다 → Windows 만
 *  (Linux 허브는 설치 꾸러미 길 · PowerShell 내비게이터 시험과 같은 결 · CI ubuntu 12-07) */
const WIN_ONLY = process.platform !== 'win32' && 'Windows 만 — 이 PC 의 라이브 배포 길(netstat -ano · tasklist · taskkill · cygpath)';
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const HEAD = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: REPO,
  encoding: 'utf8',
}).stdout.trim();

interface Run {
  code: number | null;
  out: string;
  ms: number;
}
function runWarm(
  args: string[],
  env: Record<string, string> = {},
  killAfterMs = 180_000,
  script = SCRIPT,
): Promise<Run> {
  return new Promise((done, reject) => {
    const t0 = Date.now();
    const p = spawn(BASH, [posix(script), ...args], { env: { ...process.env, ...env } });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (out += c));
    const killer = setTimeout(() => p.kill(), killAfterMs);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      done({ code, out, ms: Date.now() - t0 });
    });
  });
}
const lastLine = (s: string) => s.trim().split(/\r?\n/).pop() ?? '';

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}
/** 그 포트에 붙는가 — 예행 프로세스를 정말 껐는지 본다. */
function canConnect(port: number): Promise<boolean> {
  return new Promise((r) => {
    const c = connect({ host: '127.0.0.1', port });
    c.once('connect', () => {
      c.destroy();
      r(true);
    });
    c.once('error', () => r(false));
  });
}

/** 진짜 허브가 그 사건에 찍는 줄 그대로 — 로거(src/util/log.ts)를 거쳐 만든다(태그 · 문구 · 경고 이상의 code= 꼬리까지).
 *  예행 기동은 기동 로그의 이 줄로 모드 · REST 실패를 읽는다 — 문구를 바꾸면 ⑨ · ⑩ 이 빨개져 warm-boot.sh 를 같이 고치게 된다. */
function hubLine<F>(d: LogDef<F>, f: F): { line: string; err: boolean } {
  const got: { line: string; err: boolean }[] = [];
  const undo = setLogSinksForTest({
    out: (line) => {
      got.push({ line, err: false });
    },
    err: (line) => {
      got.push({ line, err: true });
    },
  });
  try {
    log(d, f);
  } finally {
    undo();
  }
  assert.ok(got.length > 0, `${d.key} 줄을 못 만들었다`);
  return got[0];
}

// 문서용 주소(192.0.2.x) — 가짜 허브는 그 주소로 열지 않는다(받은 env 를 적기만 한다)
const ECO_HOST = '192.0.2.10';
const CALLER_HOST = '192.0.2.99';

// 가짜 start-server.js — 받은 env 를 적고, 모드대로 /health 를 답하거나·죽거나·영영 준비되지 않는다.
// FAKE_LINES = 진짜 허브의 기동 줄(hubLine 으로 만든 JSON) · FAKE_KEYS = session 길처럼 키 폴더에 쓴다(예행이 지우는지 본다).
const FAKE = `
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const e = process.env;
if (e.FAKE_MARK) fs.writeFileSync(e.FAKE_MARK, 'started');
if (e.FAKE_LINES) for (const l of JSON.parse(fs.readFileSync(e.FAKE_LINES, 'utf8'))) (l.err ? process.stderr : process.stdout).write(l.line + '\\n');
if (e.FAKE_KEYS && e.HUB_KEYS_DIR) { fs.mkdirSync(e.HUB_KEYS_DIR, { recursive: true }); fs.writeFileSync(path.join(e.HUB_KEYS_DIR, 'ops-token.txt'), 'fake'); }
const opt = (k) => (e[k] === undefined ? null : e[k]);
if (e.FAKE_DUMP) fs.writeFileSync(e.FAKE_DUMP, JSON.stringify({
  hubToken: opt('HUB_TOKEN'), hubHost: opt('HUB_HOST'), keysDir: opt('HUB_KEYS_DIR'), dataDir: opt('HUB_DATA_DIR'), tlsDir: opt('HUB_TLS_DIR'),
  db: e.DB_PATH, dbExists: fs.existsSync(e.DB_PATH), dbSize: fs.existsSync(e.DB_PATH) ? fs.statSync(e.DB_PATH).size : -1,
  files: e.HUB_FILES_DIR, repos: e.FEATURE_GUIDE_CLONES_DIR, guideRepos: e.FEATURE_GUIDE_REPOS,
  mcp: e.PORT_MCP, api: e.PORT_API, cwd: process.cwd(),
}));
if (e.FAKE_MODE === 'die') { console.log('boom before listen'); process.exit(3); }
if (e.FAKE_MODE === 'never') { http.createServer(() => {}).listen(Number(e.PORT_MCP)); return; }
const health = (q, s) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ status: 'ok', commit: e.FAKE_COMMIT })); };
// FAKE_HTTPS = 진짜 허브의 기본 자리처럼 제 폴더 옆 mcphub-tls 의 인증서로 HTTPS(src/util/data-dir.ts hubTlsDir)
//   · FAKE_TLS_DIR = 다른 자리(묶은 판이 묶은 소스 자리의 인증서를 읽는 꼴 — ⑪-b)
//   · HUB_TLS_DIR = 진짜 허브처럼 그 자리가 이긴다(⑪-c — 예행이 ecosystem 의 HUB_DATA_DIR/tls 를 준다)
const tls = (f) => fs.readFileSync(path.join(e.FAKE_TLS_DIR || e.HUB_TLS_DIR || path.join(__dirname, '..', 'mcphub-tls'), f));
const serve = () => {
  (e.FAKE_HTTPS ? require('node:https').createServer({ key: tls('hub.key'), cert: tls('hub.pem') }, health) : http.createServer(health))
    .listen(Number(e.PORT_API), () => { if (e.FAKE_LISTEN_MARK) fs.writeFileSync(e.FAKE_LISTEN_MARK, String(Date.now())); });
  http.createServer(() => {}).listen(Number(e.PORT_MCP));
};
if (e.FAKE_LISTEN_AFTER_MS) setTimeout(serve, Number(e.FAKE_LISTEN_AFTER_MS)); else serve();
`;

let work = '';
let fakeDir = '';
let ecoDir = '';
let noEnvDir = '';
let badEcoDir = '';
let srcDb = '';
let MCP = 0;
let API = 0;
let ports: Record<string, string> = {};

before(async () => {
  work = mkdtempSync(join(tmpdir(), 'warm-boot-test-'));
  // 가짜 폴더 넷 — ecosystem.config.js 없음(fake) · 이 저장소의 그것 + .env(eco) · .env 없이(no-env) · 못 읽는 것(bad-eco)
  const fake = (name: string) => {
    const d = join(work, name);
    mkdirSync(d);
    writeFileSync(join(d, 'start-server.js'), FAKE);
    return d;
  };
  fakeDir = fake('fake');
  ecoDir = fake('eco');
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(ecoDir, 'ecosystem.config.js'));
  writeFileSync(join(ecoDir, '.env'), `HUB_HOST=${ECO_HOST}\nHUB_DATA_DIR=D:/real-data\n`);
  noEnvDir = fake('no-env');
  copyFileSync(join(REPO, 'ecosystem.config.js'), join(noEnvDir, 'ecosystem.config.js'));
  badEcoDir = fake('bad-eco');
  writeFileSync(join(badEcoDir, 'ecosystem.config.js'), 'module.exports = {\n');
  // 진짜 배포와 같은 모양의 원본 — scripts/backup-db.ts 처럼 VACUUM INTO 로 만든 닫힌 사본
  srcDb = join(work, 'hub.db.pre-test');
  const db = new Database(TEST_DB_PATH);
  db.prepare('VACUUM INTO ?').run(srcDb);
  db.close();
  MCP = await freePort();
  API = await freePort();
  ports = { WARM_PORT_MCP: String(MCP), WARM_PORT_API: String(API) };
});
after(() => {
  try {
    rmSync(work, { recursive: true, force: true });
  } catch {
    // best-effort (윈도우가 방금 닫힌 파일을 잠깐 쥐고 있을 수 있다)
  }
});

describe('warm-boot.sh — 진짜 허브', { skip: WIN_ONLY }, () => {
  test('① 이 저장소 코드를 DB 사본으로 띄워 HEAD 를 확인하고 끈다 — 원본 DB 무변경 · 임시 폴더 지움', async () => {
    const before = sha256(srcDb);
    const tmp = mkdtempSync(join(work, 'mktemp-'));
    const r = await runWarm([posix(REPO), HEAD, posix(srcDb)], {
      ...ports,
      WARM_TIMEOUT_S: '150',
      TMPDIR: posix(tmp),
      HUB_TOKEN: 'must-not-reach-the-rehearsal',
      WARM_HUB_HOST: '', // 루프백 = off — 이 폴더 .env 에 무엇이 있든(session 은 ①-e)
    });
    assert.equal(r.code, 0, r.out);
    assert.match(lastLine(r.out), new RegExp(`^예행 기동: \\d+ms · ${HEAD}$`), r.out);
    // 개발 폴더(브랜치 HEAD)는 묶은 판이 있어도 tsx — 묶은 판 쪽은 test/live-bundle.test.ts ⑥
    assert.match(r.out, /^예행 기동 길: tsx$/m, r.out);
    assert.match(r.out, /^예행 기동 모드: off$/m, '진짜 허브의 MCP 로그인 길 줄(off)을 못 읽었다');
    assert.equal(await canConnect(API), false, '끈 뒤에도 API 포트가 열려 있다');
    assert.equal(await canConnect(MCP), false, '끈 뒤에도 MCP 포트가 열려 있다');
    assert.equal(sha256(srcDb), before, '원본 DB 가 바뀌었다 — 사본이 아니라 원본으로 띄웠다');
    assert.equal(existsSync(srcDb + '-wal'), false, '원본 옆에 -wal 이 생겼다');
    assert.equal(existsSync(srcDb + '-shm'), false, '원본 옆에 -shm 이 생겼다');
    assert.deepEqual(readdirSync(tmp), [], '임시 폴더(DB 사본·로그)가 남았다');
  });
});

describe('warm-boot.sh — 가짜 start-server.js', { skip: WIN_ONLY }, () => {
  test('② 격리: HUB_TOKEN · 부르는 쪽 HUB_HOST · HUB_DATA_DIR 안 넘김 · DB 는 같은 크기의 사본 · 보관소·미러·키 폴더는 임시(끝나면 지움) · FEATURE_GUIDE_REPOS={}', async () => {
    const dump = join(work, 'dump.json');
    // 부르는 쪽 키 폴더 = 이 시험의 폴더 — 예행이 이어받으면 가짜가 여기에 쓴다(진짜 키 폴더를 건드리지 않고 드러난다)
    const callerKeys = mkdtempSync(join(work, 'caller-keys-'));
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_COMMIT: 'abc1234',
      FAKE_DUMP: dump,
      FAKE_KEYS: '1',
      HUB_TOKEN: 'secret-from-parent',
      HUB_HOST: CALLER_HOST,
      HUB_KEYS_DIR: posix(callerKeys),
      HUB_DATA_DIR: 'D:/real-data',
      FEATURE_GUIDE_REPOS: '{"mcp_hub":"D:/somewhere"}',
      HUB_FILES_DIR: 'D:/real-files',
      FEATURE_GUIDE_CLONES_DIR: 'D:/real-repos',
      DB_PATH: 'D:/real/hub.db',
    });
    assert.equal(r.code, 0, r.out);
    const d = JSON.parse(readFileSync(dump, 'utf8'));
    assert.equal(d.hubToken, null, 'HUB_TOKEN 이 예행 기동에 넘어갔다');
    // 이 폴더엔 ecosystem.config.js 가 없다 → 받는 주소를 넘기지 않는다(루프백) · 까닭 한 줄
    assert.equal(d.hubHost, null, `부르는 쪽 HUB_HOST 를 이어받았다: ${d.hubHost}`);
    assert.match(r.out, /^예행 기동 받는 주소: 넘기지 않음.*ecosystem\.config\.js 가 없다$/m, r.out);
    assert.equal(d.dataDir, null, `HUB_DATA_DIR 를 비우지 않았다: ${d.dataDir}`);
    assert.equal(d.guideRepos, '{}');
    assert.equal(d.mcp, String(MCP));
    assert.equal(d.api, String(API));
    assert.equal(d.dbExists, true);
    assert.equal(d.dbSize, readFileSync(srcDb).length, 'DB 사본 크기가 원본과 다르다');
    const norm = (p: string) => posix(p).toLowerCase();
    assert.notEqual(norm(d.db), norm(srcDb), '원본 DB 로 직접 띄웠다');
    for (const k of ['db', 'files', 'repos', 'keysDir'] as const)
      assert.ok(!/^d:\/real/.test(norm(d[k])), `${k} 가 부모 env 를 그대로 썼다: ${d[k]}`);
    // 키 폴더 = 예행 임시 폴더 안(DB 사본 옆) · 부르는 쪽 값은 버린다 · 끝나면 임시 폴더째 지운다
    assert.ok(d.keysDir, '키 폴더(HUB_KEYS_DIR)를 주지 않았다');
    assert.equal(norm(dirname(d.keysDir)), norm(dirname(d.db)), `키 폴더가 예행 임시 폴더 안이 아니다: ${d.keysDir}`);
    assert.equal(basename(d.keysDir), 'keys');
    assert.deepEqual(readdirSync(callerKeys), [], '부르는 쪽 키 폴더에 썼다');
    assert.equal(existsSync(d.keysDir), false, '예행의 키 폴더(임시)가 남았다');
    assert.equal(norm(d.cwd), norm(fakeDir), '폴더 안에서 띄우지 않았다(pm2 와 같은 cwd)');
  });

  test('②-b 받는 주소 = ecosystem.config.js(이 저장소의 그 파일 · 옆 .env)의 mcp-hub 값 — 부르는 쪽 HUB_HOST · HUB_DATA_DIR 무시 · WARM_ENV_DIR(옆 폴더엔 .env 가 없다)', async () => {
    const dump = join(work, 'dump-eco.json');
    const caller = { HUB_HOST: CALLER_HOST, HUB_DATA_DIR: 'D:/caller-data' };
    const r = await runWarm([posix(ecoDir), 'abc1234', posix(srcDb)], {
      ...ports,
      ...caller,
      FAKE_COMMIT: 'abc1234',
      FAKE_DUMP: dump,
    });
    assert.equal(r.code, 0, r.out);
    let d = JSON.parse(readFileSync(dump, 'utf8'));
    assert.equal(d.hubHost, ECO_HOST, `받는 주소가 ecosystem(pm2 가 라이브에 줄 값)이 아니다: ${d.hubHost}`);
    assert.equal(d.dataDir, null, `HUB_DATA_DIR 를 비우지 않았다: ${d.dataDir}`);
    assert.match(r.out, /^예행 기동 받는 주소: 192\.0\.2\.10 — ecosystem\.config\.js 의 mcp-hub env/m, r.out);
    assert.match(r.out, /^예행 기동 인증서 자리: D:\/real-data\/tls — ecosystem 의 HUB_DATA_DIR/m, 'ecosystem 의 HUB_DATA_DIR 의 인증서 자리를 안 따른다');
    assert.equal(d.tlsDir, 'D:/real-data/tls', '띄운 허브에 그 인증서 자리를 안 줬다');
    // 의존성이 바뀐 배포 — 띄우는 옆 폴더(git worktree)엔 .env 가 없다 → deploy-live 가 실행 폴더를 WARM_ENV_DIR 로 준다
    const r2 = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      ...caller,
      FAKE_COMMIT: 'abc1234',
      FAKE_DUMP: dump,
      WARM_ENV_DIR: posix(ecoDir),
    });
    assert.equal(r2.code, 0, r2.out);
    d = JSON.parse(readFileSync(dump, 'utf8'));
    assert.equal(d.hubHost, ECO_HOST, `WARM_ENV_DIR 의 ecosystem 을 읽지 않았다: ${d.hubHost}`);
    assert.equal(posix(d.cwd).toLowerCase(), posix(fakeDir).toLowerCase(), '띄우는 폴더는 <폴더> 그대로여야 한다');
  });

  test('②-c WARM_HUB_HOST 가 ecosystem 을 덮는다(빈 값 = 넘기지 않음) · ecosystem 을 못 읽으면 넘기지 않고 까닭 · .env 가 없으면 알린다', async () => {
    const dump = join(work, 'dump-host.json');
    const host = async (dir: string, env: Record<string, string>, why: RegExp): Promise<string | null> => {
      const r = await runWarm([posix(dir), 'abc1234', posix(srcDb)], {
        ...ports,
        HUB_HOST: CALLER_HOST,
        FAKE_COMMIT: 'abc1234',
        FAKE_DUMP: dump,
        ...env,
      });
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, why, r.out);
      return JSON.parse(readFileSync(dump, 'utf8')).hubHost;
    };
    assert.equal(
      await host(ecoDir, { WARM_HUB_HOST: '192.0.2.20' }, /^예행 기동 받는 주소: 192\.0\.2\.20 — WARM_HUB_HOST$/m),
      '192.0.2.20',
    );
    assert.equal(await host(ecoDir, { WARM_HUB_HOST: '' }, /^예행 기동 받는 주소: 넘기지 않음.* — WARM_HUB_HOST 가 비었다$/m), null);
    assert.equal(await host(badEcoDir, {}, /^예행 기동 받는 주소: 넘기지 않음.*ecosystem\.config\.js 를 못 읽었다: \S/m), null);
    // .env 가 없으면 ecosystem 의 기본값(루프백) — 받는 주소는 넘기되 알린다
    assert.equal(await host(noEnvDir, {}, /— ecosystem 기본값이다$/m), '127.0.0.1');
  });

  test('③ /health 가 다른 커밋을 말하면 5 · 띄운 것은 끈다', async () => {
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_COMMIT: 'fff0000',
    });
    assert.equal(r.code, 5, r.out);
    assert.match(lastLine(r.out), /다른 커밋.*fff0000.*abc1234/, r.out);
    assert.equal(await canConnect(API), false, '실패한 뒤에도 예행 프로세스가 떠 있다');
  });

  test('③ 떠 보기도 전에 죽으면 시간 초과를 기다리지 않고 5 · 로그 꼬리를 보여 준다', async () => {
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_MODE: 'die',
      WARM_TIMEOUT_S: '60',
    });
    assert.equal(r.code, 5, r.out);
    assert.match(lastLine(r.out), /죽었다/, r.out);
    assert.match(r.out, /boom before listen/, '기동 로그 꼬리가 없다');
    assert.ok(r.ms < 20_000, `죽음을 늦게 알아챘다: ${r.ms}ms`);
  });

  test('③ 시간 안에 준비되지 않으면 5 · 띄운 것은 끈다(포트가 닫힌다)', async () => {
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_MODE: 'never',
      WARM_TIMEOUT_S: '2',
    });
    assert.equal(r.code, 5, r.out);
    assert.match(lastLine(r.out), /2초 안에/, r.out);
    assert.ok(r.ms < 15_000, `2초 시간 초과가 ${r.ms}ms 걸렸다`);
    assert.equal(await canConnect(MCP), false, '시간 초과 뒤에도 예행 프로세스가 떠 있다');
  });

  test('④ 포트가 쓰이는 중이면 1 · 아무것도 띄우지 않는다 · --check 도 같은 판정', async () => {
    const mark = join(work, 'started.mark');
    rmSync(mark, { force: true });
    const blocker: Server = createServer();
    await new Promise<void>((r) => blocker.listen(API, '0.0.0.0', r));
    try {
      const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
        ...ports,
        FAKE_COMMIT: 'abc1234',
        FAKE_MARK: mark,
      });
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, new RegExp(`예행 포트 ${API} 가 쓰이는 중`), r.out);
      assert.equal(existsSync(mark), false, '포트가 막혔는데 띄웠다');
      const c = await runWarm(['--check'], ports);
      assert.equal(c.code, 1, c.out);
    } finally {
      await new Promise<void>((r) => blocker.close(() => r()));
    }
    const c = await runWarm(['--check'], ports);
    assert.equal(c.code, 0, c.out);
    assert.match(lastLine(c.out), new RegExp(`예행 포트 ${MCP}/${API} 비어 있음`));
  });

  test('④ DB 원본이 없거나 인자가 모자라면 1', async () => {
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(join(work, 'no-such.db'))], ports);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /DB 원본 .* 없다/);
    const u = await runWarm([posix(fakeDir), 'abc1234'], ports);
    assert.equal(u.code, 1, u.out);
  });

  test('⑥ 포트가 열리기 전에는 curl 을 부르지 않는다 — 기동 시간이 확인 지연으로 부풀지 않는다', async () => {
    // 10-22 실측: 닫힌 포트에 curl 하면 이 PC 에서 한 번에 약 1.1초 · https → http 두 번이라 한 바퀴 약 2.4초 —
    // 예행 기동 · 배포 부재가 실제 기동보다 길게 찍혔다. 가짜 curl 이 부른 시각을 적고, 가짜 허브가 포트를 연 시각과 견준다.
    const wrapDir = mkdtempSync(join(work, 'curlwrap-'));
    const log = join(work, 'curl-calls.log');
    const listenMark = join(work, 'listen.mark');
    rmSync(log, { force: true });
    rmSync(listenMark, { force: true });
    const real = spawnSync(BASH, ['-c', 'command -v curl'], { encoding: 'utf8' }).stdout.trim();
    assert.ok(real, '진짜 curl 을 못 찾았다');
    writeFileSync(
      join(wrapDir, 'curl'),
      `#!/usr/bin/env bash\necho "$(date +%s%3N)" >> "${posix(log)}"\nexec "${real}" "$@"\n`,
    );
    // PATH 를 env 로 주면 Git 의 bash.exe 가 자기 폴더(mingw64/bin)를 앞에 끼워 진짜 curl 이 이긴다 —
    // 비대화형 bash 가 시작할 때 읽는 BASH_ENV 로 가짜 curl 폴더를 맨 앞에 넣는다(스크립트는 그대로).
    const wrapUnix =
      process.platform === 'win32'
        ? spawnSync(BASH, ['-c', `cygpath -u '${posix(wrapDir)}'`], { encoding: 'utf8' }).stdout.trim()
        : wrapDir;
    const bashEnv = join(work, 'curlwrap.env');
    writeFileSync(bashEnv, `PATH="${wrapUnix}:$PATH"\n`);
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_COMMIT: 'abc1234',
      FAKE_LISTEN_AFTER_MS: '2500',
      FAKE_LISTEN_MARK: listenMark,
      BASH_ENV: posix(bashEnv),
    });
    assert.equal(r.code, 0, r.out);
    const listenedAt = Number(readFileSync(listenMark, 'utf8'));
    const calls = readFileSync(log, 'utf8').trim().split(/\r?\n/).map(Number);
    assert.ok(calls.length > 0, '가짜 curl 이 한 번도 안 불렸다 — PATH 가 안 먹었다(시험이 헛돈다)');
    const early = calls.filter((t) => t < listenedAt);
    assert.deepEqual(early, [], `포트가 열리기 전에 curl 을 ${early.length}번 불렀다`);
    const ms = Number(/예행 기동: (\d+)ms/.exec(r.out)?.[1]);
    assert.ok(ms >= 2500, `기동 2.5초짜리가 ${ms}ms 로 찍혔다(실제 기동보다 짧다)`);
    // 부풂 = 포트가 열린 뒤 알아채기까지(마지막 curl = 성공한 /health). 찍힌 ms 전체로 재면 가짜 허브의 node 기동까지 들어가
    // 시험 부하에 흔들린다(10-28 전체 시험 중 4,058ms > 4,000ms 한 번 · 혼자는 통과) — 확인 지연만 따로 본다.
    const noticed = calls[calls.length - 1] - listenedAt;
    assert.ok(noticed < 1500, `포트가 열린 뒤 ${noticed}ms 지나서야 알아챘다(curl ${calls.length}번)`);
  });

  test('⑨ 모드 줄 — 기동 로그의 MCP 로그인 길 줄(진짜 로거가 만든 그대로)에서 · 성공 줄 바로 위 · 그 줄이 없으면 모름', async () => {
    // off 는 ① 이 진짜 허브로 본다 · session 은 ①-e 도
    const lines = join(work, 'lines-mode.json');
    const cases: [string, { line: string; err: boolean }[]][] = [
      ['session', [hubLine(EV.hub.oauthRoutes, { on: true, mode: 'session' })]],
      ['https_required', [hubLine(EV.hub.oauthRoutes, { on: false, mode: 'https_required' })]],
      ['모름', []],
    ];
    for (const [want, made] of cases) {
      writeFileSync(lines, JSON.stringify(made));
      const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
        ...ports,
        FAKE_COMMIT: 'abc1234',
        FAKE_LINES: lines,
      });
      assert.equal(r.code, 0, r.out);
      const out = r.out.trim().split(/\r?\n/);
      assert.equal(out[out.length - 2], `예행 기동 모드: ${want}`, r.out);
    }
  });

  test('⑩ REST 기동 실패 줄(진짜 로거)이 보이면 시간 초과를 기다리지 않고 5 · 로그 꼬리 · 모드 줄 · 띄운 것은 끈다', async () => {
    // src/index.ts 는 startApiServer 의 실패를 기록만 한다 — 프로세스는 MCP 로 살아 있고 /health 는 영영 안 온다(session 갈래가 던질 때)
    const lines = join(work, 'lines-rest.json');
    writeFileSync(
      lines,
      JSON.stringify([
        hubLine(EV.hub.oauthRoutes, { on: true, mode: 'session' }),
        hubLine(EV.rest.startFailed, { message: 'fake failure in the session branch' }),
      ]),
    );
    const r = await runWarm([posix(fakeDir), 'abc1234', posix(srcDb)], {
      ...ports,
      FAKE_MODE: 'never',
      FAKE_LINES: lines,
      WARM_TIMEOUT_S: '40',
    });
    assert.equal(r.code, 5, r.out);
    assert.match(lastLine(r.out), /^예행 기동 실패: REST 가 뜨지 못했다/, r.out);
    assert.match(r.out, /Failed to start: fake failure in the session branch · code=rest\.start_failed/, '기동 로그 꼬리가 없다');
    assert.match(r.out, /^예행 기동 모드: session$/m, '실패 때 모드 줄이 없다');
    assert.ok(r.ms < 20_000, `REST 기동 실패를 늦게 알아챘다: ${r.ms}ms`);
    assert.equal(await canConnect(MCP), false, '실패한 뒤에도 예행 프로세스가 떠 있다');
  });

  test('⑪ 확인 curl 의 CA 첫 후보 = 띄우는 폴더 옆 mcphub-tls(띄운 허브의 기본 자리) — HUB_TLS_DIR 가 없을 때 · 이 스크립트 저장소 옆에 CA 가 없어도', async () => {
    // 11-09 실측: 스크립트 자리 기준이던 때 worktree 의 스크립트로 실행 폴더를 띄우자 허브는 HTTPS 로 떴는데 curl 이 다른 자리의
    // CA 를 찾아 https 를 못 하고(평문은 안내만) 90초 시간 초과였다 — 배포는 둘이 형제 폴더라 드러나지 않았다
    const root = mkdtempSync(join(work, 'tls-root-'));
    mkdirSync(join(root, 'mcphub-tls'));
    makeTestTls(join(root, 'mcphub-tls'), API);
    const dir = join(root, 'fake-https');
    mkdirSync(dir);
    writeFileSync(join(dir, 'start-server.js'), FAKE);
    const r = await runWarm([posix(dir), 'abc1234', posix(srcDb)], {
      ...ports,
      HUB_TLS_DIR: '', // 기본 자리를 본다
      FAKE_COMMIT: 'abc1234',
      FAKE_HTTPS: '1',
      WARM_TIMEOUT_S: '20',
    });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^예행 기동 스킴: https$/m, r.out);
  });

  test('⑪-b CA 둘째 후보 = 이 스크립트 저장소 옆 mcphub-tls — 띄운 허브가 그 자리를 읽을 때(묶은 판 = 묶은 소스 자리 · test/live-bundle.test.ts ⑥ 의 꼴)', async () => {
    // 저장소 꼴 <root>/repo/scripts/warm-boot.sh(이 스크립트 사본) + <root>/mcphub-tls(시험 인증서) · 띄우는 폴더는 다른 곳(옆에 인증서 없음)
    // — live-bundle ⑥ 은 본 체크아웃(저장소 옆에 진짜 mcphub-tls)에서만 이 길을 밟는다 · 이 시험은 어디서나 밟는다
    const root = mkdtempSync(join(work, 'script-root-'));
    const copy = join(root, 'repo', 'scripts', 'warm-boot.sh');
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(SCRIPT, copy);
    const certs = join(root, 'mcphub-tls');
    mkdirSync(certs);
    makeTestTls(certs, API);
    const dir = join(mkdtempSync(join(work, 'elsewhere-')), 'fake-https');
    mkdirSync(dir);
    writeFileSync(join(dir, 'start-server.js'), FAKE);
    const r = await runWarm(
      [posix(dir), 'abc1234', posix(srcDb)],
      {
        ...ports,
        HUB_TLS_DIR: '',
        FAKE_COMMIT: 'abc1234',
        FAKE_HTTPS: '1',
        FAKE_TLS_DIR: certs,
        WARM_TIMEOUT_S: '20',
      },
      undefined,
      copy,
    );
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^예행 기동 스킴: https$/m, r.out);
  });

  test('⑪-c ecosystem 이 HUB_DATA_DIR 를 넘기면 인증서는 그 아래 tls/ — 띄운 허브(HUB_TLS_DIR)와 확인 curl 이 라이브와 같은 자리를 본다(11-13 리포트 #2211 묶음 E 남은 위험)', async () => {
    // 그 전엔 예행이 HUB_DATA_DIR 를 비우며 인증서 자리까지 잃었다 — 띄운 허브는 옆 mcphub-tls(없다)를 찾고 curl 도 그 자리만 봤다
    const root = mkdtempSync(join(work, 'eco-data-tls-'));
    const data = join(root, 'live-data');
    mkdirSync(join(data, 'tls'), { recursive: true });
    makeTestTls(join(data, 'tls'), API);
    const dir = join(root, 'live');
    mkdirSync(dir);
    writeFileSync(join(dir, 'start-server.js'), FAKE);
    copyFileSync(join(REPO, 'ecosystem.config.js'), join(dir, 'ecosystem.config.js'));
    writeFileSync(join(dir, '.env'), `HUB_DATA_DIR=${posix(data)}\n`);
    const dump = join(root, 'dump.json');
    const r = await runWarm([posix(dir), 'abc1234', posix(srcDb)], {
      ...ports,
      HUB_TLS_DIR: '',
      FAKE_COMMIT: 'abc1234',
      FAKE_HTTPS: '1',
      FAKE_DUMP: dump,
      WARM_TIMEOUT_S: '20',
    });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^예행 기동 스킴: https$/m, r.out);
    assert.ok(r.out.includes(`예행 기동 인증서 자리: ${posix(data)}/tls — ecosystem 의 HUB_DATA_DIR`), r.out);
    const d = JSON.parse(readFileSync(dump, 'utf8'));
    const same = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    assert.equal(same(String(d.tlsDir)), same(join(data, 'tls')), '띄운 허브에 그 인증서 자리를 안 줬다');
    assert.equal(d.dataDir, null, 'HUB_DATA_DIR 자체는 비운다');
  });
});

describe('deploy-live.sh 배선', () => {
  const src = readFileSync(join(REPO, 'scripts', 'deploy-live.sh'), 'utf8');
  test('⑤ 예행 기동은 pm2 stop 앞 · 실패하면 실행 폴더를 옛 커밋으로 되돌리고 5 · --dry-run 전에 포트 확인', () => {
    const warm = src.indexOf('warm-boot.sh" "$WARM_DIR" "$SHORT"');
    const stop = src.indexOf('pm2 stop mcp-hub');
    const check = src.indexOf('warm-boot.sh" --check');
    const dry = src.indexOf('--dry-run — 여기서 멈춘다');
    assert.ok(warm > 0 && stop > 0 && warm < stop, '예행 기동이 pm2 stop 앞에 없다');
    assert.match(src, /\nWARM_DIR="\$LIVE"\n/, '예행 기동 폴더의 기본이 실행 폴더가 아니다');
    assert.ok(check > 0 && dry > 0 && check < dry, '--dry-run 이 예행 포트를 확인하지 않는다');
    const branch = src.slice(warm, stop);
    assert.match(branch, /rollback_live/, '예행 기동 실패 뒤 실행 폴더를 되돌리지 않는다');
    assert.match(branch, /exit 5/, '예행 기동 실패의 종료 코드가 5 가 아니다');
    assert.match(
      src,
      /rollback_live\(\)[\s\S]*checkout --quiet --detach "\$OLD"/,
      '되돌리기가 옛 커밋 체크아웃이 아니다',
    );
  });

  test('⑤-b --restart — 코드가 그대로여도 재기동(인증서를 바꿨을 때) · 같은 커밋이면 백업 이름이 겹치지 않는다', () => {
    // 10-20: 허브는 기동 때만 인증서를 읽는다 — make-hub-tls --force · --renew-server 뒤에는 scripts 만 바뀐 커밋(재기동 필요=0)이나
    // 같은 커밋으로 다시 띄워야 한다. 그 길도 예행 기동 · 백업 · 쥔 잠금 확인을 똑같이 거친다.
    assert.match(src, /--restart\) FORCE_RESTART=1 ;;/, '--restart 를 읽지 않는다');
    const computed = src.indexOf('changed src start-server.js');
    const forced = src.indexOf('[ "$FORCE_RESTART" = 1 ] && NEED_RESTART=1');
    const firstUse = src.indexOf('if [ "$NEED_RESTART" = 1 ]; then');
    assert.ok(computed > 0 && forced > computed && forced < firstUse, '--restart 가 재기동 판단 뒤 · 첫 사용 앞에서 NEED_RESTART 를 켜지 않는다');
    assert.match(src, /npx tsx scripts\/backup-db\.ts "\$BACKUP"/, '백업이 $BACKUP 이름을 쓰지 않는다');
    assert.match(src, /warm-boot\.sh" "\$WARM_DIR" "\$SHORT" "\$REPO\/\$BACKUP"/, '예행 기동이 방금 만든 백업($BACKUP)을 쓰지 않는다');
    // 11-12(리포트 #2211 중-4): --restart 만이 아니라 실패한 배포를 같은 커밋으로 다시 돌릴 때도 이름이 이미 있다 — 있으면 늘 시각을 붙인다
    assert.match(
      src,
      /if \[ -e "\$REPO\/\$BACKUP" \]; then BACKUP="hub\.db\.pre-\$SHORT-r/,
      '같은 커밋을 다시 띄울 때(--restart · 실패한 배포 다시) 백업 이름이 겹쳐 backup-db 가 멈춘다',
    );
  });

  test('⑤-c 예행 기동 env = 실행 폴더(WARM_ENV_DIR="$LIVE" — 의존성 배포의 옆 폴더엔 .env 가 없다) · 재기동 줄에 예행 모드', () => {
    // 11-09 리포트 #2211 중-5: 예행이 라이브와 같은 로그인 모드로 뜨려면 받는 주소를 실행 폴더의 ecosystem(+ .env)에서 읽어야 한다
    const code = src
      .split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .join('\n');
    const calls = code.split('\n').filter((l) => /scripts\/warm-boot\.sh" "\$/.test(l));
    assert.equal(calls.length, 2, `예행 기동을 부르는 곳이 둘이 아니다(${calls.length}) — 시험을 같이 고친다`);
    for (const l of calls)
      assert.match(l, /WARM_ENV_DIR="\$LIVE" bash "\$REPO\/scripts\/warm-boot\.sh"/, `실행 폴더 env 를 안 준다: ${l.trim()}`);
    assert.match(code, /WARM_MODE=.*sed -n 's\/\^예행 기동 모드: \/\/p'/, '예행 기동이 찍은 모드를 읽지 않는다');
    assert.match(
      code,
      /재기동: 부재 약 \$\{ABSENT_MS\}ms · 기동 \$\{BOOT_KIND:-모름\} · 예행 모드 \$\{WARM_MODE:-모름\}/,
      '재기동 줄에 예행 모드가 없다',
    );
  });

  test('⑥-b 재기동 뒤 확인도 REST 포트가 열린 뒤에만 /health 를 묻는다(부재가 확인 지연으로 부풀지 않게)', () => {
    const start = src.indexOf('pm2 start mcp-hub');
    const end = src.indexOf('재기동: 부재 약');
    assert.ok(start > 0 && end > start, '재기동 확인 구간을 못 찾았다');
    const loop = src.slice(start, end);
    // 포트 = 실행 폴더 설정(scripts/hub-env.cjs · 11-12 리포트 #2211 03 절 — 예전엔 4001 글자) · 진짜로 도는지는 test/deploy-live.test.ts
    assert.match(
      loop,
      /grep -Eq ":\$PORT_API\\s\.\*LISTENING" && health 1 \|/,
      '포트를 보기 전에 /health 를 묻는다',
    );
    assert.doesNotMatch(loop, /seq 1 150/, '옛 반복 횟수 고리가 남았다');
  });

  test('⑦ 묶은 판: 체크아웃 뒤 · 예행 기동 앞에 묶는다 · 실패하면 지우고 잇는다 · --no-bundle · 되돌릴 때도', () => {
    // 10-22 기동 단축(src/boot/live-bundle.cjs) — 예행 기동이 묶은 판을 그대로 확인해야 하고(앞에서 묶는다),
    // 묶기 실패는 배포를 막지 않는다(tsx = 예전 길) · 낡은 판은 남기지 않는다.
    const fn = /bundle_live\(\) \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? '';
    assert.ok(fn, 'bundle_live 함수가 없다');
    assert.match(fn, /\[ -f "\$LIVE\/src\/boot\/live-bundle\.cjs" \] \|\| return 0/, '그 커밋에 묶기 모듈이 없을 때를 건너뛰지 않는다');
    assert.match(fn, /NO_BUNDLE" = 1[\s\S]*live-bundle\.cjs clear\)[\s\S]*return 0/, '--no-bundle 이 묶은 판을 지우지 않는다');
    assert.match(fn, /live-bundle\.cjs build\) && return 0[\s\S]*live-bundle\.cjs clear\)/, '묶기 실패 뒤 낡은 판을 지우지 않는다');
    assert.doesNotMatch(fn, /exit/, '묶기 실패가 배포를 멈춘다(tsx 로 이어야 한다)');
    const checkout = src.indexOf('checkout --quiet --detach "$FULL"');
    const call = src.indexOf('\n[ "$ROOT_DEPS" = 1 ] || bundle_live\n');
    const warm = src.indexOf('warm-boot.sh" "$WARM_DIR" "$SHORT"');
    assert.ok(checkout > 0 && call > checkout && call < warm, '묶기가 체크아웃 뒤 · 예행 기동 앞에 없다');
    assert.match(src, /--no-bundle\) NO_BUNDLE=1 ;;/, '--no-bundle 을 읽지 않는다');
    const rb = /rollback_live\(\) \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? '';
    assert.match(rb, /checkout --quiet --detach "\$OLD"[\s\S]*bundle_live/, '되돌린 뒤 옛 커밋으로 다시 묶지 않는다');
    assert.match(src, /재기동: 부재 약 \$\{ABSENT_MS\}ms · 기동 \$\{BOOT_KIND:-모름\}/, '재기동 줄에 어느 길로 떴는지가 없다');
  });

  test('⑧ 의존성 — 실행 폴더에서 npm ci 를 돌지 않는다 · 옆 폴더 준비(체크아웃 뒤 · 예행 기동 앞) · 바꿔 끼우기는 멈춘 동안 · hub-ui 는 그것을 멈춘 동안 · 끝에 치운다', () => {
    // 10-28 da26b38(@fastify/cors 를 뺀 · lock 이 바뀐 첫 배포): 라이브를 멈추기 전 실행 폴더 npm ci → 떠 있는 허브가 올린
    // better_sqlite3.node 를 Windows 가 못 지우게 해 EPERM · npm 이 그 사이 node_modules 를 반쯤 지웠다(최상위 16개만).
    const code = src
      .split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .join('\n');
    assert.doesNotMatch(code, /cd "\$LIVE(\/hub-ui)?" && npm ci/, '실행 폴더에서 npm ci 를 돈다');
    assert.match(code, /changed package-lock\.json && DEPS_PARTS\+=\(\.\)/, '루트 lock 변경을 안 본다');
    assert.match(code, /changed hub-ui\/package-lock\.json && DEPS_PARTS\+=\(hub-ui\)/, 'hub-ui lock 변경을 안 본다');
    assert.match(code, /\[ "\$ROOT_DEPS" = 1 \] && WARM_DIR="\$STAGE"/, '루트 의존성이 바뀌어도 예행 기동을 실행 폴더(옛 node_modules)로 한다');
    // 남은 옆 폴더는 --dry-run 에서도 멈춘다
    const leftover = code.indexOf('앞 배포가 남긴 옆 폴더가 있다');
    assert.ok(leftover > 0 && leftover < code.indexOf('--dry-run — 여기서 멈춘다'), '남은 옆 폴더를 --dry-run 앞에서 안 본다');
    const at = (needle: string, from = 0) => {
      const i = code.indexOf(needle, from);
      assert.ok(i > 0, `못 찾았다: ${needle}`);
      return i;
    };
    const checkout = at('checkout --quiet --detach "$FULL"');
    const prepare = at('stage-deps.sh" prepare "$REPO" "$FULL" "$STAGE" "${DEPS_PARTS[@]}"');
    const warm = at('warm-boot.sh" "$WARM_DIR" "$SHORT"');
    assert.ok(checkout < prepare && prepare < warm, '옆 폴더 준비가 체크아웃 뒤 · 예행 기동 앞이 아니다');
    assert.match(code.slice(prepare, warm), /checkout --quiet --detach "\$OLD"[\s\S]*exit 1/, '준비 실패 때 실행 폴더를 되돌리고 멈추지 않는다');
    const stop = at('pm2 stop mcp-hub');
    const swapRoot = at('stage-deps.sh" swap "$LIVE" "$STAGE" "$DEPS_OLD" .');
    const start = code.lastIndexOf('pm2 start mcp-hub');
    assert.ok(warm < stop && stop < swapRoot && swapRoot < start, '루트 바꿔 끼우기가 pm2 stop 과 start 사이가 아니다');
    assert.match(
      code.slice(swapRoot, start),
      /checkout --quiet --detach "\$OLD"[\s\S]*pm2 start mcp-hub[\s\S]*exit 4/,
      '바꿔 끼우기 실패 때 옛 커밋으로 되돌려 띄우지 않는다(새 코드를 옛 의존성으로 띄운다)',
    );
    // 묶은 판(의존성) — 바꿔 낀 뒤 실행 폴더에서 묶고 예행 기동으로 확인 · 안 되면 지운다
    const after = code.slice(start);
    assert.match(
      after,
      /if \[ "\$ROOT_DEPS" = 1 \]; then\n {2}bundle_live[\s\S]*warm-boot\.sh" "\$LIVE" "\$SHORT"[\s\S]*예행 기동 길: bundle[\s\S]*live-bundle\.cjs clear/,
      '바꿔 낀 뒤 묶은 판을 만들고 확인하지 않는다',
    );
    // hub-ui — 멈춘 동안 바꿔 끼우고 빌드 · 다시 띄운다
    const uiStop = at('pm2 stop hub-ui', start);
    const uiSwap = at('stage-deps.sh" swap "$LIVE" "$STAGE" "$DEPS_OLD" hub-ui', start);
    const uiBuild = at('npm --prefix "$LIVE/hub-ui" run build', uiSwap);
    const uiStart = code.lastIndexOf('pm2 start hub-ui');
    assert.ok(uiStop < uiSwap && uiSwap < uiBuild && uiBuild < uiStart, 'hub-ui 바꿔 끼우기가 hub-ui 를 멈춘 동안이 아니다');
    assert.match(code.slice(uiStop, uiSwap), /:\$\{PORT_UI:-5173\}\\s\.\*LISTENING/, 'hub-ui 가 포트를 놓았는지 안 본다');
    assert.match(code, /^PORT_UI=\$\(live_env PORT_UI\)$/m, 'the dashboard port does not come from the live settings (PORT_UI)');
    // 끝에 치운다 · 되돌리기는 npm ci 없이 옆 폴더만
    const drop = code.lastIndexOf('stage-deps.sh" drop "$REPO" "$STAGE" "$DEPS_OLD"');
    assert.ok(drop > uiStart, '끝에 옆 폴더 · 옛 것을 치우지 않는다');
    const rb = /rollback_live\(\) \{([\s\S]*?)\n\}/.exec(code)?.[1] ?? '';
    assert.doesNotMatch(rb, /npm ci/, '되돌리기가 실행 폴더에서 npm ci 를 돈다');
    assert.match(rb, /stage-deps\.sh" drop/, '되돌리기가 옆 폴더를 안 치운다');
  });
});

describe('warm-boot.sh — 진짜 허브 · HTTPS(인증서 자리 = 시험 인증서)', { skip: WIN_ONLY }, () => {
  test('①-b 인증서가 있으면 띄운 허브가 HTTPS 로 뜨고 예행 기동이 https 로 확인한다(전환 배포의 길)', async () => {
    const tmp = mkdtempSync(join(work, 'mktemp-tls-'));
    // 폐기 목록 주소 = 띄울 허브의 REST 포트(평문 갈래가 내준다 — Windows curl 이 받아 본다)
    const fxDir = mkdtempSync(join(work, 'tls-'));
    makeTestTls(fxDir, API);
    const fx = posix(fxDir);
    const r = await runWarm([posix(REPO), HEAD, posix(srcDb)], {
      ...ports,
      WARM_TIMEOUT_S: '150',
      TMPDIR: posix(tmp),
      HUB_TLS_DIR: fx,
    });
    assert.equal(r.code, 0, r.out);
    assert.match(lastLine(r.out), new RegExp(`^예행 기동: \\d+ms · ${HEAD}$`), r.out);
    assert.match(r.out, /예행 기동 스킴: https/, 'http 로 내려가 통과한 것이 아니다 — 띄운 허브가 HTTPS 로 떴다');
    assert.equal(await canConnect(API), false, '끈 뒤에도 API 포트가 열려 있다');
  });

  test('①-c 전환 배포 그 자체 — 폐기 목록 주소(4001)엔 아직 옛 HTTP 허브(404)여도 https 로 확인한다', async () => {
    // 10-20 라이브 전환 직전 실측: 예행 기동 때 서버 인증서의 폐기 목록 주소 = 옛 허브(목록 없음 → 404) →
    // Windows curl(Schannel) 이 "(60) revocation status unknown" 으로 실패했다. 자기 허브(루프백) 확인은 --ssl-no-revoke.
    const old = createHttpServer((_q, s) => {
      s.statusCode = 404;
      s.end('{"error":"not found"}');
    });
    await new Promise<void>((r) => old.listen(0, '127.0.0.1', r));
    const oldPort = (old.address() as AddressInfo).port;
    try {
      const tmp = mkdtempSync(join(work, 'mktemp-tls-'));
      const fxDir = mkdtempSync(join(work, 'tls-'));
      makeTestTls(fxDir, oldPort);
      const r = await runWarm([posix(REPO), HEAD, posix(srcDb)], {
        ...ports,
        WARM_TIMEOUT_S: '150',
        TMPDIR: posix(tmp),
        HUB_TLS_DIR: posix(fxDir),
      });
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /예행 기동 스킴: https/, r.out);
    } finally {
      old.close();
    }
  });

  test('①-e 라이브와 같은 session(LAN + HTTPS) — 받는 주소를 ecosystem(그 .env)에서 읽어 진짜 허브가 인증 기동 길로 뜬다 · 키는 예행 임시 폴더에만 · 끝나면 지운다', async () => {
    // 허브 PC 라이브의 꼴 = .env 의 HUB_HOST=0.0.0.0 + 인증서 → session(src/auth/mode.ts) — MCP 로그인 길 · 키 폴더 · 일회용 코드 둘 ·
    // 운영 토큰(src/api/index.ts startApiServer). 시험 포트가 몇 초 LAN 에 열린다(test/bind-host.test.ts ⑥ 선례 · 시험 DB 사본).
    const envDir = mkdtempSync(join(work, 'env-session-'));
    copyFileSync(join(REPO, 'ecosystem.config.js'), join(envDir, 'ecosystem.config.js'));
    writeFileSync(join(envDir, '.env'), 'HUB_HOST=0.0.0.0\n');
    const tmp = mkdtempSync(join(work, 'mktemp-session-'));
    // 부르는 쪽 셸의 값 — 예행이 버려야 한다. 키 폴더를 이어받으면 session 길이 운영 토큰 · 기기 코드를 여기에 쓴다(드러난다)
    const keys = mkdtempSync(join(work, 'caller-keys-'));
    const data = mkdtempSync(join(work, 'caller-data-'));
    const fxDir = mkdtempSync(join(work, 'tls-'));
    makeTestTls(fxDir, API);
    const r = await runWarm([posix(REPO), HEAD, posix(srcDb)], {
      ...ports,
      WARM_TIMEOUT_S: '150',
      TMPDIR: posix(tmp),
      HUB_TLS_DIR: posix(fxDir),
      WARM_ENV_DIR: posix(envDir),
      HUB_HOST: '127.0.0.1',
      HUB_KEYS_DIR: posix(keys),
      HUB_DATA_DIR: posix(data),
    });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^예행 기동 받는 주소: 0\.0\.0\.0 — ecosystem\.config\.js 의 mcp-hub env/m, r.out);
    assert.match(r.out, /^예행 기동 스킴: https$/m, r.out);
    assert.match(r.out, /^예행 기동 모드: session$/m, r.out);
    assert.match(lastLine(r.out), new RegExp(`^예행 기동: \\d+ms · ${HEAD}$`), r.out);
    assert.deepEqual(readdirSync(keys), [], '부르는 쪽 키 폴더에 썼다(진짜 키 폴더를 덮는 길)');
    assert.deepEqual(readdirSync(data), [], '부르는 쪽 자료 폴더에 썼다');
    assert.deepEqual(readdirSync(tmp), [], '예행 임시 폴더(키 폴더 · DB 사본 · 로그)가 남았다');
    assert.equal(await canConnect(API), false, '끈 뒤에도 API 포트가 열려 있다');
  });

  test('①-d 자기 허브를 https 로 묻는 곳(배포 · 예행 기동 · 쥔 잠금)은 모두 --ssl-no-revoke(소스 관문)', () => {
    for (const f of ['deploy-live.sh', 'warm-boot.sh', 'held-locks.sh']) {
      const lines = readFileSync(join(REPO, 'scripts', f), 'utf8')
        .split('\n')
        .filter((l) => /curl .*--cacert/.test(l));
      assert.ok(lines.length > 0, `${f}: https 로 묻는 curl 이 없다(관문이 헛돈다)`);
      for (const l of lines) assert.match(l, /--ssl-no-revoke/, `${f}: ${l.trim()}`);
    }
  });
});
