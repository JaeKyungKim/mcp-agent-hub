// scripts/deploy-live.sh 를 **진짜로 돌린다** — 임시 폴더의 가짜 저장소(개발 폴더) · 그 worktree(실행 폴더) · 가짜 pm2 · npm · npx · 가짜 허브
// (2026-11-12 · 리포트 #2211 묶음 E · 중-4 · 중-6 · 03 절).
//   ① 다시 돌리기 — 재기동이 실패(4)한 배포를 같은 커밋으로 다시 돌리면 허브를 띄우고 UI 를 빌드한다(진행 표 · 예전엔 "완료" · 허브는 내려간 채)
//   ② UI 빌드만 실패(1)한 배포를 다시 — 허브는 이미 목표라 재기동 없이 빌드만
//   ③ 멈춘 허브(pm2 stopped · pid 0) — 바뀐 것이 없어도 끌 것 없이 띄운다
//   ④ /health 가 코드가 다른 옛 커밋 — 실행 폴더 HEAD 가 목표여도 재기동 · ⑤ 문서만 바뀐 배포는 /health 가 옛 커밋이어도 재기동 없음
//   ⑥ 동시 배포 잠금 — 살아 있는 pid 면 1(아무것도 안 바꿈) · 죽은 pid 면 넘겨받는다 · 끝나면 지운다
//   ⑦ --migrated — 라이브 DB 원장에 새 drizzle 이 없으면 2(빠진 이름) · 있으면 잇는다 / 없이는 2(DB_PATH 를 밝힌 안내)
//   ⑧ 실행 폴더 .env 의 HUB_TOKEN 값 · ⑨ pm2 의 mcp-hub 가 실행 폴더가 아닌 곳 · env 에 HUB_TOKEN — 체크아웃 전에 1
//   ⑭ pm2 데몬이 없으면 pm2 를 부르기 전에 1(--dry-run 도) · 확인을 못 하면 경고하고 잇는다(12-07 배포 게이트 · 바탕 env 는 "있다")
//   ⑩ ecosystem 이 바뀌어도 pm2 에 실릴 앱 설정이 같으면(주석) 잇는다 · 값이 바뀌면 3
//   ⑪ 포트 · DB · 인증서 자리는 실행 폴더 설정(.env)에서 — held-locks · 백업 · /health · 포트 확인
//   ⑫ 예행 기동 실패(5) — 실행 폴더를 되돌리고 진행 표는 시작 때로
//   ⑬ 대시보드 운영 서버가 뜰 때만 읽는 파일(hub-ui/ui-server-files.txt · 11-26 D8)이 바뀌면 경고 한 줄 — --dry-run 에도 · 멈추지 않는다 ·
//      hub-ui 를 건드리지 않는다 · 목록 밖은 조용 · 넷 이상은 셋 + 외 N · hub-ui 의존성 배포는 그 말 · 목표에 목록이 없으면 바탕의 목록
//   ⑮ a lock that changed only in this package's own version is not a dependency change — no npm ci, no node_modules swap
//   ⑯ the scenario engine, the samples and what the two sides exchange are part of the dashboard too — a change there builds it as well as
//      restarting the hub · ⑰ whatever else the dashboard takes from src/ has to be in that list, and in the one of init.sh
// ⛔ 진짜 pm2 를 부르지 않는다(Windows 는 PM2_HOME 을 바꿔도 라이브 데몬에 닿는다) — PATH 맨 앞의 가짜 pm2 만. 허브 포트는 빈 포트를
//   실행 폴더 .env(PORT_MCP · PORT_API)로 준다 — 고친 스크립트는 4000 · 4001 을 글자로 보지 않는다.
// 예행 기동 · 쥔 잠금 확인 · 옆 폴더 npm ci 는 그 시험(warm-boot · held-locks · stage-deps)이 진짜로 돈다 — 여기선 부른 것만 적는 대역.
// 원본 대조(빨강 확인): DEPLOY_LIVE_UNDER_TEST=<옛 deploy-live.sh> 로 그 파일을 돌린다(옛 판은 4001 을 글자로 묻는다 — http_proxy 로 막고 돌린다).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { freePort } from './tls-helper';

const REAL = resolve(__dirname, '..');
const UNDER_TEST = process.env.DEPLOY_LIVE_UNDER_TEST || join(REAL, 'scripts', 'deploy-live.sh');
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';
const fwd = (p: string) => p.replace(/\\/g, '/');
/** 이 Windows 허브 PC 의 라이브 배포 길 — 스크립트가 netstat -ano · tasklist · taskkill · cygpath 를 쓴다 → Windows 만
 *  (Linux 허브는 설치 꾸러미 길 · PowerShell 내비게이터 시험과 같은 결 · CI ubuntu 12-07) */
const WIN_ONLY = process.platform !== 'win32' && 'Windows 만 — 이 PC 의 라이브 배포 길(netstat -ano · tasklist · taskkill · cygpath)';
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const ROOTS: string[] = [];
/** Each box's fake-hub REST port: hubs are stopped through it, never by pid (see the comment in after()) */
const HUB_PORTS: number[] = [];

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'user.name=t',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
    },
  ).trim();

// ─── 대역 ─────────────────────────────────────────────────────────────
const FAKE_PM2 = `
const fs = require('fs'), { spawn } = require('child_process');
const S = process.env.FAKE_PM2_STATE, LOG = process.env.FAKE_LOG;
const read = () => { try { return JSON.parse(fs.readFileSync(S, 'utf8')); } catch { return {}; } };
const write = (st) => fs.writeFileSync(S, JSON.stringify(st));
const [cmd, app] = process.argv.slice(2);
fs.appendFileSync(LOG, 'pm2 ' + cmd + (app ? ' ' + app : '') + '\\n');
const st = read();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Stop = ask the box's hub to exit through its port, not kill a recorded pid (Windows soon reuses the pid of an exited process)
const bye = () => fetch('http://127.0.0.1:' + process.env.FAKE_PORT_API + '/__exit').catch(() => {});
const down = () => new Promise((ok) => { const s = require('net').connect(Number(process.env.FAKE_PORT_API), '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(false); }); s.once('error', () => ok(true)); });
(async () => {
  if (cmd === 'jlist') {
    const list = Object.entries(st).map(([name, a]) => ({ name, pid: a.pid, pm2_env: { status: a.status, pm_cwd: a.cwd, env: { HUB_TOKEN: a.token || '' } } }));
    process.stdout.write(JSON.stringify(list));
    return;
  }
  if (cmd === 'pid') { const a = st[app]; if (a) process.stdout.write(String(a.status === 'online' ? a.pid : 0) + '\\n'); return; }
  const a = st[app];
  if (!a) process.exit(1);
  if (cmd === 'stop') {
    if (a.pid) { await bye(); for (let i = 0; i < 50 && !(await down()); i++) await sleep(100); }
    a.status = 'stopped'; a.pid = 0; write(st);
    return;
  }
  if (cmd === 'start') {
    if (app === 'mcp-hub') {
      if (process.env.FAKE_PM2_START === 'broken') { a.status = 'errored'; a.pid = 0; write(st); return; }
      const c = spawn(process.execPath, [process.env.FAKE_HUB_JS, a.cwd, process.env.FAKE_PORT_MCP, process.env.FAKE_PORT_API], { detached: true, stdio: 'ignore', windowsHide: true });
      c.unref();
      a.pid = c.pid;
    }
    a.status = 'online'; write(st);
    return;
  }
  process.exit(2);
})();
`;
/** 가짜 허브 — 띄운 자리(실행 폴더)의 HEAD 를 /health commit 으로(진짜 허브처럼 기동 때 한 번) · MCP · REST 두 포트 */
const FAKE_HUB = `
const http = require('http'), { execFileSync } = require('child_process');
const [dir, pm, pa] = process.argv.slice(2);
let commit = null;
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir, encoding: 'utf8', windowsHide: true }).trim(); } catch {}
const body = JSON.stringify({ status: 'ok', commit, dirty: false, boot: 'tsx' });
const h = (q, s) => { if (q.url === '/__exit') { s.end('{}', () => process.exit(0)); return; } s.setHeader('content-type', 'application/json'); s.end(q.url === '/health' ? body : '{}'); };
http.createServer(h).listen(Number(pm), '127.0.0.1');
http.createServer(h).listen(Number(pa), '127.0.0.1');
setTimeout(() => process.exit(0), 10 * 60 * 1000);
`;
const FAKE_NPM = `
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, 'npm ' + a.join(' ').replace(/\\\\/g, '/') + '\\n');
if (a.includes('build') && process.env.FAKE_NPM_BUILD === 'fail') process.exit(1);
`;
const FAKE_NPX = `
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, 'npx ' + a.join(' ') + ' DB_PATH=' + (process.env.DB_PATH || '') + '\\n');
if (a[0] === 'tsx' && /backup-db\\.ts$/.test(a[1] || '')) {
  if (fs.existsSync(a[2])) { console.error('이미 있다'); process.exit(1); }
  fs.writeFileSync(a[2], 'backup');
  process.exit(0);
}
process.exit(2);
`;
const STUB_WARM = `#!/usr/bin/env bash
[ "\${1:-}" = --check ] && exit 0
echo "warm $*" >> "$FAKE_LOG"
[ "\${FAKE_WARM:-}" = fail ] && { echo "예행 기동 실패: 가짜"; exit 5; }
echo "예행 기동 모드: off"
echo "예행 기동: 1ms · $2"
`;
const STUB_HELD = `#!/usr/bin/env bash
echo "held port=\${HELD_LOCKS_PORT:-} tls=\${HUB_TLS_DIR:-}" >> "$FAKE_LOG"
echo "쥔 잠금 없음"
`;
const STUB_STAGE = `#!/usr/bin/env bash
echo "stage $*" >> "$FAKE_LOG"
`;

interface Box {
  T: string;
  dev: string;
  live: string;
  log: string;
  state: string;
  lock: string;
  pm2State: string;
  db: string;
  api: number;
  mcp: number;
  /** 커밋 이름 → 짧은 해시 */
  c: Record<string, string>;
  env: Record<string, string>;
}

const wr = (f: string, s: string) => {
  mkdirSync(resolve(f, '..'), { recursive: true });
  writeFileSync(f, s);
};
function commit(b: Box, name: string, files: Record<string, string>): string {
  for (const [f, s] of Object.entries(files)) wr(join(b.dev, f), s);
  git(b.dev, 'add', '-A');
  git(b.dev, 'commit', '-q', '-m', name);
  b.c[name] = git(b.dev, 'rev-parse', '--short', 'HEAD');
  return b.c[name];
}
const lines = (f: string) =>
  existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : [];
/** 그 포트에 붙는가 */
const listening = (port: number) =>
  new Promise<boolean>((ok) => {
    const s = connect(port, '127.0.0.1');
    s.once('connect', () => (s.destroy(), ok(true)));
    s.once('error', () => ok(false));
  });
async function waitPort(port: number, up: boolean) {
  for (let i = 0; i < 100; i++) {
    if ((await listening(port)) === up) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`포트 ${port} 가 ${up ? '안 열렸다' : '안 닫혔다'}`);
}
async function health(b: Box): Promise<{ commit?: string } | null> {
  try {
    return (await (await fetch(`http://127.0.0.1:${b.api}/health`)).json()) as { commit?: string };
  } catch {
    return null;
  }
}
const pm2State = (b: Box) =>
  JSON.parse(readFileSync(b.pm2State, 'utf8')) as Record<
    string,
    { status: string; pid: number; cwd: string; token?: string }
  >;
const setPm2 = (
  b: Box,
  app: string,
  patch: Partial<{ status: string; pid: number; cwd: string; token: string }>,
) => {
  const st = pm2State(b);
  st[app] = { ...st[app], ...patch };
  writeFileSync(b.pm2State, JSON.stringify(st));
};

/** 가짜 저장소(A 커밋) · 실행 폴더(A) · 그 .env · 대역 · 가짜 허브(A 를 띄움)
 *  tlsFromLive = 부르는 쪽 HUB_TLS_DIR 를 안 준다(인증서 자리가 실행 폴더 .env 에서만 오게 — ⑪ · 기본은 빈 자리를 준다) */
async function box(envLines: string[] = [], opts: { tlsFromLive?: boolean } = {}): Promise<Box> {
  const T = mkdtempSync(join(tmpdir(), 'deploy-live-'));
  ROOTS.push(T);
  const dev = join(T, 'dev');
  const live = join(T, 'mcphub-live');
  const [mcp, api] = [await freePort(), await freePort()];
  HUB_PORTS.push(api);
  const b: Box = {
    T,
    dev,
    live,
    log: join(T, 'calls.log'),
    state: join(T, 'mcphub-live.deploy'),
    lock: join(T, 'mcphub-live.deploy.lock'),
    pm2State: join(T, 'pm2.json'),
    db: join(T, 'data', 'hub.db'),
    api,
    mcp,
    c: {},
    env: {},
  };
  mkdirSync(dev, { recursive: true });
  git(dev, 'init', '-q', '-b', 'main');
  const ownScript = readFileSync(UNDER_TEST, 'utf8');
  commit(b, 'A', {
    '.gitignore': '.env\nhub.db*\nnode_modules/\n',
    'ecosystem.config.js': readFileSync(join(REAL, 'ecosystem.config.js'), 'utf8'),
    'start-server.js': '// v1\n',
    'src/a.ts': 'export const v = 1;\n',
    'hub-ui/index.html': 'v1\n',
    'package.json': '{}\n',
    'package-lock.json': '{}\n',
    'drizzle/0001_a.sql': 'select 1;\n',
    'docs/x.md': 'v1\n',
    'scripts/deploy-live.sh': ownScript,
    'scripts/hub-env.cjs': readFileSync(join(REAL, 'scripts', 'hub-env.cjs'), 'utf8'),
    'scripts/warm-boot.sh': STUB_WARM,
    'scripts/held-locks.sh': STUB_HELD,
    'scripts/stage-deps.sh': STUB_STAGE,
  });
  git(dev, 'worktree', 'add', '-q', '--detach', fwd(live), b.c.A);
  mkdirSync(join(T, 'data'));
  const d = new Database(b.db);
  d.exec(
    "CREATE TABLE `_migrations` (`name` TEXT PRIMARY KEY, `applied_at` TEXT NOT NULL); INSERT INTO _migrations VALUES ('0001_a', 'x')",
  );
  d.close();
  writeFileSync(
    join(live, '.env'),
    [
      `DB_PATH=${fwd(b.db)}`,
      'HUB_HOST=127.0.0.1',
      `PORT_MCP=${mcp}`,
      `PORT_API=${api}`,
      ...envLines,
    ].join('\n') + '\n',
  );
  // 대역 — PATH 맨 앞
  const bin = join(T, 'bin');
  mkdirSync(bin);
  for (const [name, js] of [
    ['pm2', FAKE_PM2],
    ['npm', FAKE_NPM],
    ['npx', FAKE_NPX],
  ] as const) {
    writeFileSync(join(T, `fake-${name}.cjs`), js);
    writeFileSync(
      join(bin, name),
      `#!/usr/bin/env bash\nexec node "${fwd(join(T, `fake-${name}.cjs`))}" "$@"\n`,
    );
  }
  writeFileSync(join(T, 'fake-hub.cjs'), FAKE_HUB);
  writeFileSync(
    b.pm2State,
    JSON.stringify({
      'mcp-hub': { status: 'stopped', pid: 0, cwd: live },
      'hub-ui': { status: 'online', pid: 0, cwd: join(live, 'hub-ui') },
    }),
  );
  mkdirSync(join(T, 'no-tls'));
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    [PATH_KEY]: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env[PATH_KEY] ?? ''}`,
    FAKE_LOG: b.log,
    FAKE_PM2_STATE: b.pm2State,
    FAKE_HUB_JS: join(T, 'fake-hub.cjs'),
    FAKE_PORT_MCP: String(mcp),
    FAKE_PORT_API: String(api),
    HUB_TLS_DIR: fwd(join(T, 'no-tls')), // 인증서 없음 = http(이 PC 의 허브 인증서를 보지 않게)
    NODE_PATH: join(REAL, 'node_modules'), // 원장 확인(better-sqlite3) — 가짜 저장소엔 node_modules 가 없다
    DEPLOY_BOOT_TIMEOUT_S: '4',
    // pm2 데몬 = 있다(12-07 배포 게이트 — 이 PC 의 진짜 데몬 · CI 러너의 데몬 없음에 기대지 않는다 · 없음 = ⑭)
    HUB_DEPLOY_PM2_DAEMON_CMD: 'echo 1',
  };
  for (const k of [
    'MCPHUB_LIVE_DIR',
    'MCPHUB_DEPS_STAGE',
    'DEPLOY_HUB_REST',
    'HUB_CA',
    'DB_PATH',
    'HUB_DATA_DIR',
    'NODE_TEST_CONTEXT',
  ])
    delete env[k];
  if (opts.tlsFromLive) delete env.HUB_TLS_DIR;
  if (process.env.DEPLOY_LIVE_UNDER_TEST)
    Object.assign(env, {
      http_proxy: 'http://127.0.0.1:9',
      https_proxy: 'http://127.0.0.1:9',
      no_proxy: '',
      NO_PROXY: '',
    });
  b.env = env;
  // 라이브 허브 = A
  pm2(b, 'start', 'mcp-hub');
  await waitPort(api, true);
  writeFileSync(b.log, '');
  return b;
}
function pm2(b: Box, ...args: string[]) {
  const r = spawnSync(process.execPath, [join(b.T, 'fake-pm2.cjs'), ...args], {
    env: b.env,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
}
function deploy(
  b: Box,
  args: string[],
  extra: Record<string, string> = {},
): Promise<{ code: number | null; out: string; calls: string[] }> {
  writeFileSync(b.log, '');
  return new Promise((done, reject) => {
    const p = spawn(BASH, [fwd(join(b.dev, 'scripts', 'deploy-live.sh')), ...args], {
      env: { ...b.env, ...extra },
      windowsHide: true,
    });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (out += c));
    const killer = setTimeout(() => p.kill(), 120_000);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(killer);
      done({ code, out, calls: lines(b.log) });
    });
  });
}
const liveHead = (b: Box) => git(b.live, 'rev-parse', '--short', 'HEAD');

after(async () => {
  // End the fake hubs through each box's port, never by a recorded pid. A hub stopped earlier (pm2 stop) has exited, and
  // Windows soon hands its pid to another process: killing it ended an unrelated process with exit code 1 and no output,
  // such as a git child of a test file running in parallel or that test process itself. At most one hub runs per box.
  await Promise.all(HUB_PORTS.map((p) => fetch(`http://127.0.0.1:${p}/__exit`).catch(() => {})));
  for (const p of HUB_PORTS) for (let i = 0; i < 50 && (await listening(p)); i++) await new Promise((r) => setTimeout(r, 100));
  for (const T of ROOTS) {
    try {
      execFileSync(
        'git',
        ['-C', join(T, 'dev'), 'worktree', 'remove', '--force', join(T, 'mcphub-live')],
        { stdio: 'ignore', windowsHide: true },
      );
    } catch {
      // 지우기에서 다시
    }
    rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

describe('deploy-live.sh — 다시 돌리기(리포트 #2211 중-4)', { skip: WIN_ONLY }, () => {
  test('① 재기동이 실패(4)한 배포를 같은 커밋으로 다시 돌리면 허브를 띄우고 UI 를 빌드한다(진행 표)', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n', 'hub-ui/index.html': 'v2\n' });
    const r1 = await deploy(b, [B], { FAKE_PM2_START: 'broken' });
    assert.equal(r1.code, 4, r1.out);
    assert.equal(liveHead(b), B, '체크아웃은 됐다(그 뒤에서 실패)');
    const stateAfter1 = existsSync(b.state) ? readFileSync(b.state, 'utf8') : '';
    assert.equal(await health(b), null, '허브는 내려가 있다(가짜 pm2 start 가 실패)');

    const r2 = await deploy(b, [B]);
    assert.equal(r2.code, 0, r2.out);
    assert.equal(
      (await health(b))?.commit,
      B,
      `허브가 ${B} 로 떠야 한다 — 다시 돌린 배포가 "완료"라 하고 허브를 안 띄웠다\n${r2.out}`,
    );
    assert.ok(r2.calls.includes('pm2 start mcp-hub'), r2.calls.join('\n'));
    assert.ok(
      r2.calls.some((l) => /^npm --prefix .*hub-ui run build$/.test(l)),
      `UI 를 빌드하지 않았다\n${r2.calls.join('\n')}`,
    );
    assert.match(r2.out, /끝나지 않은 배포가 있다/);
    assert.match(
      stateAfter1,
      new RegExp(`^base=${git(b.dev, 'rev-parse', b.c.A)}$`, 'm'),
      `실패한 배포가 진행 표를 안 남겼다\n${r1.out}`,
    );
    assert.equal(existsSync(b.state), false, '끝까지 갔는데 진행 표가 남았다');
    assert.match(r2.out, new RegExp(`완료 — 실행 폴더 = ${B}`));
    // 백업 이름 — 첫 배포가 hub.db.pre-<B> 를 만들었다 → 다시 돌린 배포는 -r<시각>(같은 이름이면 backup-db 가 멈춘다)
    assert.ok(
      r2.calls.some((l) =>
        new RegExp(`backup-db\\.ts hub\\.db\\.pre-${B}-r\\d{8}-\\d{6} `).test(l),
      ),
      r2.calls.join('\n'),
    );
  });

  test('② UI 빌드만 실패(1)한 배포를 다시 — 허브는 이미 목표라 재기동 없이 빌드만', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n', 'hub-ui/index.html': 'v2\n' });
    const r1 = await deploy(b, [B], { FAKE_NPM_BUILD: 'fail' });
    assert.equal(r1.code, 1, r1.out);
    assert.equal((await health(b))?.commit, B, '재기동은 됐다');
    assert.ok(existsSync(b.state), '진행 표가 남지 않았다');
    const r2 = await deploy(b, [B]);
    assert.equal(r2.code, 0, r2.out);
    assert.match(r2.out, /허브는 이미 .* 를 돌린다/);
    assert.ok(
      !r2.calls.some((l) => /^pm2 (stop|start) mcp-hub$/.test(l)),
      `다시 재기동했다\n${r2.calls.join('\n')}`,
    );
    assert.ok(
      r2.calls.some((l) => /run build$/.test(l)),
      `UI 를 빌드하지 않았다\n${r2.calls.join('\n')}`,
    );
    assert.equal(existsSync(b.state), false);
  });

  test('③ 멈춘 허브(pm2 stopped · pid 0) — 바뀐 것이 없어도 끌 것 없이 띄운다', async () => {
    const b = await box();
    pm2(b, 'stop', 'mcp-hub');
    await waitPort(b.api, false);
    const r = await deploy(b, [b.c.A]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /허브가 멈춰 있다/);
    assert.ok(
      !r.calls.includes('pm2 stop mcp-hub'),
      `멈춘 허브를 끄려 했다\n${r.calls.join('\n')}`,
    );
    assert.ok(r.calls.includes('pm2 start mcp-hub'), r.calls.join('\n'));
    assert.equal((await health(b))?.commit, b.c.A);
  });

  test('③-b 멈춘 허브인데 그 포트를 다른 프로세스가 쥐었으면 띄우지 않는다(4)', async () => {
    const b = await box();
    setPm2(b, 'mcp-hub', { status: 'stopped', pid: 0 }); // 가짜 허브는 그대로 포트를 쥔다 = 다른 프로세스
    const r = await deploy(b, [b.c.A]);
    assert.equal(r.code, 4, r.out);
    assert.ok(!r.calls.includes('pm2 start mcp-hub'), r.calls.join('\n'));
  });

  test('④ /health 가 코드가 다른 옛 커밋 — 실행 폴더 HEAD 가 목표여도 재기동', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    git(b.live, 'checkout', '-q', '--detach', B); // 옛 판 배포가 체크아웃 뒤 실패한 흔적(진행 표 없음) — 허브는 A 그대로
    const r = await deploy(b, [B]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /허브가 돌리는 .* 과 코드가 다르다/);
    assert.equal((await health(b))?.commit, B, r.out);
  });

  test('⑤ 문서만 바뀐 배포 — /health 가 옛 커밋이어도 재기동하지 않는다(코드 같음 · 두 번째도)', async () => {
    const b = await box();
    const D = commit(b, 'D', { 'docs/x.md': 'v2\n' });
    for (const n of [1, 2]) {
      const r = await deploy(b, [D]);
      assert.equal(r.code, 0, `${n}번째\n${r.out}`);
      assert.ok(
        !r.calls.some((l) => /^pm2 (stop|start) mcp-hub$/.test(l)),
        `${n}번째에 재기동했다\n${r.calls.join('\n')}`,
      );
      assert.match(r.out, /재기동 필요=0/);
    }
    assert.equal((await health(b))?.commit, b.c.A, '허브는 A 그대로(다음 기동까지)');
    assert.equal(liveHead(b), D);
  });

  test('⑫ 예행 기동 실패(5) — 실행 폴더를 되돌리고 진행 표는 시작 때로(없었으면 없음 · 있었으면 그대로)', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    const r = await deploy(b, [B], { FAKE_WARM: 'fail' });
    assert.equal(r.code, 5, r.out);
    assert.equal(liveHead(b), b.c.A);
    assert.equal(existsSync(b.state), false, '되돌린 배포가 진행 표를 남겼다');
    // 끝나지 않은 배포가 있던 채로 예행 실패 — 진행 표는 그대로(그 배포는 여전히 안 끝났다)
    writeFileSync(b.state, `base=${git(b.dev, 'rev-parse', b.c.A)}\ntarget=x\nat=y\n`);
    const before = readFileSync(b.state, 'utf8');
    const r2 = await deploy(b, [B], { FAKE_WARM: 'fail' });
    assert.equal(r2.code, 5, r2.out);
    assert.equal(readFileSync(b.state, 'utf8'), before);
  });
});

describe('deploy-live.sh — 동시 배포 잠금', { skip: WIN_ONLY }, () => {
  test('⑥ 살아 있는 pid 가 잠금을 쥐면 1(아무것도 안 바꿈) · 죽은 pid 면 넘겨받는다 · 끝나면 지운다', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    // 다른 배포 = 살아 있는 bash(그 pid 를 잠금에 쓴다 — 배포 스크립트가 $$ 를 쓰는 것과 같다)
    mkdirSync(b.lock);
    // · stdio 를 잇지 않는다 — 이으면 bash 를 끈 뒤에도 손자 sleep 이 파이프를 쥐어 close 가 늦는다
    // · 마지막 명령을 반복문으로 — `…; sleep 30` 이면 bash 가 sleep 을 exec 해 $$(MSYS pid)가 sleep 으로 넘어가 bash 를 꺼도 살아 있다
    const holder = spawn(
      BASH,
      ['-c', `echo $$ > "${fwd(join(b.lock, 'pid'))}"; while :; do sleep 1; done`],
      { windowsHide: true, stdio: 'ignore' },
    );
    const closed = new Promise((res) => holder.once('exit', res));
    for (let i = 0; i < 50 && !existsSync(join(b.lock, 'pid')); i++)
      await new Promise((r) => setTimeout(r, 100));
    const r = await deploy(b, [B]);
    // 끄기 = MSYS kill — Git 의 bin/bash.exe 는 진짜 bash(usr/bin)를 띄우는 껍데기라 노드의 kill 은 껍데기만 죽인다(잠금 pid 는 산다)
    const lockPid = readFileSync(join(b.lock, 'pid'), 'utf8').trim();
    spawnSync(BASH, ['-c', `kill ${lockPid}`], { windowsHide: true });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /다른 배포\(pid \d+\)가 돌고 있다/);
    assert.equal(liveHead(b), b.c.A, '잠금이 있는데 체크아웃했다');
    assert.deepEqual(r.calls, [], `잠금이 있는데 무엇을 불렀다\n${r.calls.join('\n')}`);
    // 죽은 pid — 넘겨받는다(그 pid 가 MSYS 에서도 죽은 것을 확인한 뒤)
    await closed;
    for (let i = 0; i < 100; i++) {
      if (
        spawnSync(BASH, ['-c', `kill -0 ${lockPid} 2> /dev/null`], { windowsHide: true }).status !==
        0
      )
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const r2 = await deploy(b, [B]);
    assert.equal(r2.code, 0, r2.out);
    assert.match(r2.out, /남은 배포 잠금을 넘겨받는다/);
    assert.equal(existsSync(b.lock), false, '끝났는데 잠금이 남았다');
    assert.equal((await health(b))?.commit, B);
    // 실패해도 잠금은 지운다
    const C = commit(b, 'C', { 'src/a.ts': 'export const v = 3;\n' });
    const r3 = await deploy(b, [C], { FAKE_WARM: 'fail' });
    assert.equal(r3.code, 5, r3.out);
    assert.equal(existsSync(b.lock), false, '실패한 배포가 잠금을 남겼다');
  });
});

describe('deploy-live.sh — 실행 폴더 설정 · 원장 · HUB_TOKEN · pm2 · ecosystem', { skip: WIN_ONLY }, () => {
  test('⑦ --migrated — 라이브 DB 원장에 새 drizzle 이 없으면 2(빠진 이름) · 있으면 잇는다 · 없이는 2(DB_PATH 를 밝힌 안내)', async () => {
    const b = await box();
    const M = commit(b, 'M', {
      'drizzle/0002_b.sql': 'select 2;\n',
      'src/a.ts': 'export const v = 2;\n',
    });
    const r0 = await deploy(b, [M]);
    assert.equal(r0.code, 2, r0.out);
    assert.ok(r0.out.includes(`DB_PATH=${fwd(b.db)} npx tsx scripts/apply-sql.ts`), r0.out);
    const r1 = await deploy(b, [M, '--migrated']);
    assert.equal(r1.code, 2, r1.out);
    assert.match(r1.out, /원장\(_migrations\)에 없다: 0002_b/);
    assert.equal(liveHead(b), b.c.A, '원장에 없는데 체크아웃했다');
    const d = new Database(b.db);
    d.prepare("INSERT INTO _migrations VALUES ('0002_b', 'x')").run();
    d.close();
    const r2 = await deploy(b, [M, '--migrated']);
    assert.equal(r2.code, 0, r2.out);
    assert.match(r2.out, /원장 확인: 새 drizzle 1개 모두 라이브 DB/);
  });

  test('⑧ 실행 폴더 .env 의 HUB_TOKEN 값 — 체크아웃 전에 1 · 빈 값은 통과', async () => {
    const b = await box(['HUB_TOKEN=s3cr3t-value']);
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    const r = await deploy(b, [B]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /실행 폴더 \.env 에 HUB_TOKEN 값이 있다/);
    assert.doesNotMatch(r.out, /s3cr3t-value/, '값을 찍었다');
    assert.equal(liveHead(b), b.c.A);
    writeFileSync(
      join(b.live, '.env'),
      readFileSync(join(b.live, '.env'), 'utf8').replace('HUB_TOKEN=s3cr3t-value', 'HUB_TOKEN='),
    );
    const r2 = await deploy(b, [B]);
    assert.equal(r2.code, 0, r2.out);
  });

  test('⑨ pm2 의 mcp-hub 가 실행 폴더가 아닌 곳을 띄우거나 env 에 HUB_TOKEN — 체크아웃 전에 1(손 절차 안내)', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    setPm2(b, 'mcp-hub', { cwd: b.dev });
    const r = await deploy(b, [B, '--dry-run']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /pm2 의 mcp-hub 가 실행 폴더\(.*\)가 아닌 .* 를 띄운다/);
    assert.match(
      r.out,
      /pm2 delete mcp-hub → pm2 start ".*ecosystem\.config\.js" --only mcp-hub → pm2 save/,
    );
    setPm2(b, 'mcp-hub', { cwd: b.live, token: 'dev-token' });
    const r2 = await deploy(b, [B]);
    assert.equal(r2.code, 1, r2.out);
    assert.match(r2.out, /pm2 의 mcp-hub env 에 HUB_TOKEN 값이 실려 있다/);
    assert.equal(liveHead(b), b.c.A);
    assert.ok(!r2.calls.some((l) => /^pm2 (stop|start)/.test(l)), r2.calls.join('\n'));
  });

  test('⑭ pm2 데몬이 없으면 pm2 를 부르기 전에 1(로그온 명령 안내 · 라이브 무변경 · --dry-run 도) · 확인을 못 하면 경고하고 잇는다(12-07 배포 게이트)', async () => {
    const b = await box();
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    const r = await deploy(b, [B], { HUB_DEPLOY_PM2_DAEMON_CMD: 'echo 0' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /pm2 데몬이 없다 — 여기서 pm2 를 부르면 이 셸에 데몬이 새로 뜬다/);
    assert.match(r.out, /로그온 명령으로 데몬을 먼저 띄운 뒤 다시/);
    assert.ok(!r.calls.some((l) => l.startsWith('pm2 ')), `데몬이 없는데 pm2 를 불렀다:\n${r.calls.join('\n')}`);
    assert.equal(liveHead(b), b.c.A, '데몬이 없는데 체크아웃했다');
    const r2 = await deploy(b, [B, '--dry-run'], { HUB_DEPLOY_PM2_DAEMON_CMD: 'echo 0' });
    assert.equal(r2.code, 1, r2.out);
    assert.ok(!r2.calls.some((l) => l.startsWith('pm2 ')), '--dry-run 도 pm2 jlist 를 부른다 — 그 전에 멈춘다');
    const r3 = await deploy(b, [B], { HUB_DEPLOY_PM2_DAEMON_CMD: 'exit 1' });
    assert.equal(r3.code, 0, r3.out);
    assert.match(r3.out, /⚠️ pm2 데몬을 확인하지 못했다\(PowerShell\) — 잇는다/);
    assert.equal(liveHead(b), B);
  });

  test('⑩ ecosystem 이 바뀌어도 pm2 에 실릴 앱 설정이 같으면(주석) 잇는다 · 값이 바뀌면 3', async () => {
    const b = await box();
    const eco = readFileSync(join(b.dev, 'ecosystem.config.js'), 'utf8');
    const E1 = commit(b, 'E1', { 'ecosystem.config.js': `// 주석만 바뀐 판\n${eco}` });
    const r = await deploy(b, [E1]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /pm2 에 실릴 앱 설정은 같다/);
    const E2 = commit(b, 'E2', {
      'ecosystem.config.js': eco.replace('max_restarts: 10,', 'max_restarts: 11,'),
    });
    const r2 = await deploy(b, [E2]);
    assert.equal(r2.code, 3, r2.out);
    assert.equal(liveHead(b), E1);
  });

  test('⑪ 포트 · DB · 인증서 자리는 실행 폴더 설정(.env)에서 — held-locks · 백업 · 재기동 줄', async () => {
    // 인증서 자리 = 실행 폴더 .env 의 HUB_DATA_DIR/tls(부르는 쪽 HUB_TLS_DIR 없음) · DB = .env 의 DB_PATH(HUB_DATA_DIR 보다 앞)
    const b = await box([`HUB_DATA_DIR=${fwd(join(tmpdir(), 'never'))}`], { tlsFromLive: true });
    const data = fwd(join(b.T, 'data2'));
    writeFileSync(
      join(b.live, '.env'),
      readFileSync(join(b.live, '.env'), 'utf8').replace(
        /^HUB_DATA_DIR=.*$/m,
        `HUB_DATA_DIR=${data}`,
      ),
    );
    const B = commit(b, 'B', { 'src/a.ts': 'export const v = 2;\n' });
    const r = await deploy(b, [B]);
    assert.equal(r.code, 0, r.out);
    assert.ok(r.calls.includes(`held port=${b.api} tls=${data}/tls`), r.calls.join('\n'));
    assert.ok(
      r.calls.some((l) =>
        l.startsWith(`npx tsx scripts/backup-db.ts hub.db.pre-${B} DB_PATH=${fwd(b.db)}`),
      ),
      r.calls.join('\n'),
    );
    assert.match(r.out, new RegExp(`재기동: 부재 약 \\d+ms .* ${b.mcp} pid \\d+`));
    assert.equal((await health(b))?.commit, B);
  });
});

describe('deploy-live.sh — what counts as a dependency change', { skip: WIN_ONLY }, () => {
  test('⑮ a version-only lock change restarts without npm ci or a swap · any other lock difference still takes the dependency path', async () => {
    const b = await box();
    const lock = (version: string, patch: { range?: string; dep?: string } = {}) =>
      `${JSON.stringify(
        {
          name: 'x',
          version,
          lockfileVersion: 3,
          packages: {
            '': { name: 'x', version, dependencies: { dep: patch.range ?? '^1.0.0' } },
            'node_modules/dep': { version: patch.dep ?? '1.0.0' },
          },
        },
        null,
        2,
      )}\n`;
    const files = (version: string, patch = {}) => ({
      'package.json': `${JSON.stringify({ name: 'x', version })}\n`,
      'package-lock.json': lock(version, patch),
    });
    const stage = (calls: string[]) => calls.filter((l) => l.startsWith('stage '));
    const DEPS = /의존성 바뀜\(루트=(\d) · hub-ui=(\d)\)/;
    const VERSION_ONLY = /^(\S+) 은 판 번호만 바뀌었다/m;

    // the base lock is "{}" (nothing to compare) → a dependency change, as before
    const L1 = commit(b, 'L1', files('0.1.0'));
    const first = await deploy(b, [L1]);
    assert.equal(first.code, 0, first.out);
    assert.equal(DEPS.exec(first.out)?.[1], '1', first.out);
    assert.ok(stage(first.calls).some((l) => l.startsWith('stage swap ')), first.calls.join('\n'));

    // only the version → the normal path: restart, dry run in the live folder, nothing staged
    const L2 = commit(b, 'L2', files('0.1.1'));
    const bump = await deploy(b, [L2]);
    assert.equal(bump.code, 0, bump.out);
    assert.equal(VERSION_ONLY.exec(bump.out)?.[1], 'package-lock.json', bump.out);
    assert.doesNotMatch(bump.out, DEPS);
    assert.deepEqual(stage(bump.calls), [], 'a version-only lock change staged dependencies');
    assert.ok(bump.calls.some((l) => new RegExp(`^warm \\S*/mcphub-live ${L2} `).test(l)), bump.calls.join('\n'));
    assert.ok(bump.calls.includes('pm2 stop mcp-hub') && bump.calls.includes('pm2 start mcp-hub'), bump.calls.join('\n'));
    assert.equal((await health(b))?.commit, L2);

    // a version bump does not hide a real change beside it
    for (const [name, patch] of [
      ['range', { range: '^1.1.0' }],
      ['installed', { dep: '1.0.1' }],
    ] as const) {
      const c = commit(b, name, files('0.1.2', patch));
      const r = await deploy(b, [c, '--dry-run']);
      assert.equal(r.code, 0, r.out);
      assert.equal(DEPS.exec(r.out)?.[1], '1', `${name}: not seen as a dependency change\n${r.out}`);
      assert.doesNotMatch(r.out, VERSION_ONLY);
    }
  });
});

describe('deploy-live.sh — code the dashboard shares with the hub', { skip: WIN_ONLY }, () => {
  test('⑯ a change in the scenario engine, the samples or what the two sides exchange restarts the hub and builds the dashboard too · a CLAUDE.md does neither · other hub code does not build the dashboard', async () => {
    const b = await box();
    /** What a deploy of this one file would do: restart the hub · build the dashboard */
    const plan = async (file: string) => {
      git(b.dev, 'reset', '-q', '--hard', b.c.A); // each change by itself: a deploy compares with what is live
      const r = await deploy(b, [commit(b, file, { [file]: 'v1\n' }), '--dry-run']);
      assert.equal(r.code, 0, r.out);
      return /재기동 필요=(\d).* · UI 빌드 필요=(\d)/.exec(r.out)?.slice(1).join('');
    };
    const want = {
      'src/scenarios/engine/CLAUDE.md': '00',
      'src/scenarios/store.ts': '10',
      'src/scenarios/engine/game.ts': '11',
      'src/scenarios/samples/tiles.png': '11',
      'src/scenarios/wire.ts': '11',
    };
    const got: Record<string, string | undefined> = {};
    for (const file of Object.keys(want)) got[file] = await plan(file);
    assert.deepEqual(got, want);
  });
});

describe('what the dashboard is built from', () => {
  test('⑰ whatever hub-ui/src takes from the folder of the hub is in both lists — deploy-live.sh and init.sh', () => {
    const src = join(REAL, 'hub-ui', 'src');
    const taken = new Set<string>();
    for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(f)) continue;
      for (const [, to] of readFileSync(join(src, f), 'utf8').matchAll(/['"]((?:\.\.\/)+src\/[^'"]+)['"]/g)) {
        const path = fwd(relative(REAL, resolve(src, f, '..', to)));
        if (path.startsWith('src/')) taken.add(path);
      }
    }
    assert.ok(taken.has('src/scenarios/engine'), `the dashboard takes nothing from the engine any more? ${[...taken].join(' ')}`);
    for (const [script, list] of [['scripts/deploy-live.sh', /^changed hub-ui (.+) "\$NOT_CODE" && NEED_UI=1$/m], ['init.sh', /\$\(find hub-ui\/src (.+) -newer /]] as const) {
      const names = list.exec(readFileSync(join(REAL, script), 'utf8'))?.[1].split(' ') ?? [];
      const missing = [...taken].filter((t) => !names.some((n) => t === n || `${t}.ts` === n || t.startsWith(`${n}/`)));
      assert.deepEqual(missing, [], `${script} would keep an old dashboard when these change`);
    }
  });
});

describe('deploy-live.sh — 대시보드 운영 서버 파일 경고(11-26 ADR-005 D8)', { skip: WIN_ONLY }, () => {
  test('⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄(--dry-run 에도 · 멈추지 않는다 · hub-ui 를 안 건드린다) · 목록 밖은 조용 · 의존성 배포는 그 말 · 목록은 목표 › 바탕', async () => {
    const b = await box();
    const list = readFileSync(join(REAL, 'hub-ui', 'ui-server-files.txt'), 'utf8');
    const WARN = /⚠️ hub-ui 가 뜰 때만 읽는 파일 (\d+)개가 바뀌었다\(([^)]*)\) — 배포는 UI 만 빌드하고 hub-ui 를 다시 띄우지 않는다\. 실으려면: pm2 delete hub-ui → pm2 start "([^"]+)\/ecosystem\.config\.js" --only hub-ui → pm2 save\(⛔ pm2 restart 아님/;
    const hubUiTouched = (calls: string[]) => calls.filter((l) => /^pm2 (delete|start|stop|restart) hub-ui/.test(l));
    // B — 목록이 생기고(바탕 A 엔 없다 = 목표의 목록을 읽는다) 서버 파일 하나
    const B = commit(b, 'B', { 'hub-ui/ui-server-files.txt': list, 'hub-ui/ui-server.ts': '// v1\n' });
    const dry = await deploy(b, [B, '--dry-run']);
    assert.equal(dry.code, 0, dry.out);
    const m = WARN.exec(dry.out);
    assert.ok(m, `--dry-run 에 경고가 없다\n${dry.out}`);
    assert.equal(m[1], '1');
    assert.equal(m[2], 'hub-ui/ui-server.ts');
    assert.equal(fwd(m[3]).toLowerCase(), fwd(b.live).toLowerCase(), '실행 폴더의 ecosystem 으로');
    assert.equal(dry.out.match(/뜰 때만 읽는 파일/g)?.length, 1, '한 줄');
    const real = await deploy(b, [B]);
    assert.equal(real.code, 0, real.out);
    assert.match(real.out, WARN);
    assert.match(real.out, new RegExp(`완료 — 실행 폴더 = ${B}`), '경고만 — 멈추지 않는다');
    assert.deepEqual(hubUiTouched(real.calls), [], 'hub-ui 를 스스로 건드렸다(자동은 뒤로)');
    // C — 목록 밖(화면 소스)만 = 조용
    const C = commit(b, 'C', { 'hub-ui/src/App.tsx': 'v2\n' });
    const quiet = await deploy(b, [C, '--dry-run']);
    assert.equal(quiet.code, 0, quiet.out);
    assert.doesNotMatch(quiet.out, /뜰 때만 읽는 파일/);
    assert.match(quiet.out, /UI 빌드 필요=1/);
    // D — src 쪽 셋 + hub-ui 둘(허브는 재기동되지만 hub-ui 는 그대로 → 경고) · 넷 이상은 셋 + 외 N(이름 차례 = git)
    const D = commit(b, 'D', {
      'src/util/ports.ts': '// v1\n',
      'src/util/dual-port.ts': '// v1\n',
      'src/util/host-check.ts': '// v1\n',
      'hub-ui/hub-tls-config.ts': '// v1\n',
      'hub-ui/serve-ui.cjs': '// v1\n',
    });
    const many = await deploy(b, [D, '--dry-run']);
    assert.equal(many.code, 0, many.out);
    assert.match(many.out, /재기동 필요=1/);
    const m2 = WARN.exec(many.out);
    assert.ok(m2, many.out);
    assert.equal(m2[1], '5');
    assert.equal(m2[2], 'hub-ui/hub-tls-config.ts · hub-ui/serve-ui.cjs · src/util/dual-port.ts 외 2');
    // E — hub-ui 의존성도 바뀐 배포: 배포가 hub-ui 를 다시 띄우니 경고 대신 그 말
    const E = commit(b, 'E', { 'hub-ui/package-lock.json': '{}\n' });
    const deps = await deploy(b, [E, '--dry-run']);
    assert.equal(deps.code, 0, deps.out);
    assert.doesNotMatch(deps.out, WARN);
    assert.match(deps.out, /hub-ui 가 뜰 때만 읽는 파일 5개가 바뀌었다\([^)]*\) — 이번 배포는 hub-ui 의존성을 바꿔 끼우며 hub-ui 를 다시 띄우니 그때 실린다/);
    // F — 목표에서 목록이 없어졌다(되돌리기 꼴) → 바탕(B)의 목록으로 잰다(E 위라 의존성 꼴의 줄)
    git(b.dev, 'rm', '-q', 'hub-ui/ui-server-files.txt');
    const F = commit(b, 'F', { 'hub-ui/ui-server.ts': '// v2\n' });
    const back = await deploy(b, [F, '--dry-run']);
    assert.equal(back.code, 0, back.out);
    assert.match(back.out, /hub-ui 가 뜰 때만 읽는 파일 6개가 바뀌었다\(hub-ui\/hub-tls-config\.ts · hub-ui\/serve-ui\.cjs · hub-ui\/ui-server\.ts 외 3\)/);
  });
});
