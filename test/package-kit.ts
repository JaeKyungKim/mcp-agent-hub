// 설치 꾸러미 시험 도구(ADR-005 ③ · test/package-build.test.ts · test/package-install.test.ts) — 작은 꾸러미 만들기 · 가짜 pm2 · 빈 포트.
//
// 작은 꾸러미 = 진짜 꾸러미와 같은 꼴에서 필요한 것만: 이 저장소를 꾸러미 판으로 묶은 것(scripts/build-package.ts bundleAll — 진짜 그대로) ·
//   꾸러미 파일 셋(start.cjs · install.cjs · ecosystem.config.js) · drizzle/*.sql · 설정 스크립트 · package.json · 가지치기한 better-sqlite3
//   (bindings 없이 — D18 ③) · 도장. 대시보드 dist · sharp 는 싣지 않는다(쓰는 시험이 없다 · 진짜 꾸러미 전체는 손 확인 · 빌드의 띄워 보기).
//   자리는 OS 임시 폴더 — 저장소와 다른 자리라 묶은 판이 저장소 절대 경로를 품었으면 그 파일을 못 찾는다(상대 경로 판의 판별력).
//
// 가짜 pm2(⛔ 진짜 pm2 를 부르지 않는다 — Windows 에선 PM2_HOME 을 바꿔도 라이브 데몬에 붙는다 · 10-29 실측): PATH 맨 앞의 pm2.cmd(또는 pm2) →
//   상태 파일 하나(JSON)에 앱 목록 · 부른 명령을 적는다. jlist · start <eco> --only <앱>(그 ecosystem 을 require 해 앱 설정을 읽는다) ·
//   delete · save · startup(Linux 내비게이터 — 부팅 띄우기 상태 파일에 켜짐) · -v · ping(부른 명령 calls 엔 안 적는다 — 시각 .log 엔 적는다). start 는 mode 에 따라 그 앱 포트에서 받는 작은 프로세스(listen) 또는 그 앱 그대로(real)를 띄운다
//   (FAKE_PM2_MODE=real = 모두 · FAKE_PM2_REAL=mcp-hub = 그 앱만 — 내비게이터 시험은 허브만 진짜 · 대시보드는 listen · 진짜는 앱의 interpreter 로).
//   앱의 interpreter 를 상태에 적는다 · FAKE_PM2_EXEC = pm2 를 부른 node 가 설치기와 다른 자리인 것 흉내(12-01) ·
//   FAKE_PM2_BANNER = 데몬이 없던 첫 명령처럼 jlist 가 JSON 앞에 "[PM2] Spawning PM2 daemon …" 줄을 찍는다(12-05 WSL 첫 설치).
//   start 의 앱 env = 진짜 pm2 처럼 부른 셸의 env(filter_env 를 걷고) 아래에 앱 env — 상태의 full(12-08 리뷰 I1).
//   시험은 PATH 를 새로 만든다(가짜 · node · System32 만) — 진짜 pm2(npm 전역 폴더)가 PATH 에 남지 않게.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { bundleAll, cleanEnv, nodeInfo, SHIP, writeStamp, type Stamp } from '../scripts/build-package';
import { nativeClosure, nativePacks, OS_TARGETS, readLock, type OsTarget } from '../scripts/export-manifest';

export const REPO = resolve(__dirname, '..');
/** package.json's version — the version miniPackage · restamp stamp, so expectations follow it instead of a literal */
export const PKG_VERSION = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { version: string }).version;
/** the same, escaped for a RegExp */
export const PKG_VERSION_RE = PKG_VERSION.replace(/[.]/g, '\\.');
export const HERE_OS = `${process.platform}-${process.arch}` as OsTarget;
export const COMMIT = 'c'.repeat(40);

/** 이 도구가 만든 임시 자리 — 시험 파일의 after 에서 cleanupKit() 로 지운다 */
const made: string[] = [];
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
}
export function cleanupKit(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  bundled = null;
}

export async function freePort(): Promise<number> {
  return new Promise((ok, no) => {
    const s = createServer();
    s.once('error', no);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });
}

export function killPid(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // 이미 끝났다
    }
}

const copy = (from: string, to: string) => {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
};

/** 이 프로세스에서 한 번만 묶는다(약 1~2초) — 꾸러미 판 · 실제 이 저장소 */
let bundled: Promise<string> | null = null;
export function packageBundles(): Promise<string> {
  bundled ??= (async () => {
    const out = tempDir('pkg-bundles-');
    await bundleAll(REPO, out, { commit: COMMIT });
    return out;
  })();
  return bundled;
}

/** 작은 꾸러미 — 자리 = OS 임시 폴더(저장소 밖) · 도장까지 */
export async function miniPackage(name = 'pkg', o: { hub?: boolean } = {}): Promise<{ dir: string; stamp: Stamp }> {
  const b = await packageBundles();
  const dir = join(tempDir('pkg-mini-'), name);
  mkdirSync(dir, { recursive: true });
  for (const [to, from] of Object.entries(SHIP)) copy(join(REPO, from), join(dir, to));
  for (const f of ['tools/apply-sql.cjs', 'tools/backup-db.cjs', 'tools/make-hub-tls.cjs', 'tools/auth-reset.cjs', ...(o.hub ? ['hub.cjs', 'hub.cjs.map'] : [])])
    copy(join(b, f), join(dir, f));
  for (const f of readdirSync(join(REPO, 'drizzle')).filter((x) => x.endsWith('.sql'))) copy(join(REPO, 'drizzle', f), join(dir, 'drizzle', f));
  for (const f of readdirSync(join(REPO, 'src', 'agent-scripts')).filter((x) => /\.(sh|ps1)$/.test(x)))
    copy(join(REPO, 'src', 'agent-scripts', f), join(dir, 'src', 'agent-scripts', f));
  copy(join(REPO, 'package.json'), join(dir, 'package.json'));
  const { natives } = nativeClosure(readLock(REPO), OS_TARGETS[HERE_OS]);
  const { packs } = nativePacks(REPO, natives.filter((n) => n.name === 'better-sqlite3'), OS_TARGETS[HERE_OS]);
  for (const p of packs) for (const f of p.keep) copy(join(REPO, p.native.path, f), join(dir, p.native.path, f));
  return { dir, stamp: restamp(dir) };
}

/** 도장을 다시 쓴다(시험이 꾸러미 파일을 바꾼 뒤 — 진짜 빌드와 같은 함수) · patch 로 칸을 덮는다 */
export function restamp(dir: string, patch: Partial<Stamp> = {}): Stamp {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string };
  const s = writeStamp(dir, {
    name: pkg.name,
    version: pkg.version,
    commit: COMMIT,
    commitDate: '2026-11-26T00:00:00+09:00',
    dirty: false,
    os: HERE_OS,
    node: nodeInfo(),
  });
  if (Object.keys(patch).length === 0) return s;
  const t = { ...s, ...patch };
  writeFileSync(join(dir, 'stamp.json'), `${JSON.stringify(t, null, 1)}\n`);
  return t;
}

/** 옛 도장의 node 칸(12-05 전 — 지원 목록 · N-API 하한이 없다 → start.cjs 가 ABI 가 같아야로 본다) · restamp 의 patch 에 */
export const oldNode = (n: { version: string; major: number; abi: string; napi: string }): Stamp['node'] => n as Stamp['node'];

/** 자식 env — 허브 자리 · 포트 env 를 걷고(라이브 자리가 새지 않게) extra */
/** 글 언어는 ko 로 고정(12-05 · 1c — 꾸러미 글은 HUB_SCRIPT_LANG › … › 이 PC 표시 언어를 따른다 · 영어 러너에서도 같은 글) · 영어 시험은 extra 로 en */
export const childEnv = (extra: Record<string, string> = {}) => cleanEnv({ HUB_SCRIPT_LANG: 'ko', ...extra }) as Record<string, string>;

// ─── 가짜 pm2 ────────────────────────────────────────
const FAKE_PM2 = String.raw`'use strict';
const fs = require('fs'), path = require('path'), { spawn, spawnSync } = require('child_process');
const STATE = process.env.FAKE_PM2_STATE;
if (!STATE) { console.error('FAKE_PM2_STATE 없음'); process.exit(9); }
const st = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { apps: [], calls: [] };
const [cmd, ...rest] = process.argv.slice(2);
fs.appendFileSync(STATE + '.log', Date.now() + ' ' + [cmd, ...rest].join(' ') + '\n');
// ping 이 데몬을 처음 띄우는 것 흉내(설치 내비게이터 ⑥ · 12-01) — 떨어진 자식이 오래 산다 · 자식 번호는 파일로(시험이 끈다)
if (cmd === 'ping' && process.env.FAKE_PM2_PING_DAEMON_MS) { const d = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ' + Number(process.env.FAKE_PM2_PING_DAEMON_MS) + ')'], { detached: true, stdio: 'ignore', windowsHide: true }); if (process.env.FAKE_PM2_PING_PID) fs.writeFileSync(process.env.FAKE_PM2_PING_PID, String(d.pid)); d.unref(); }
if (cmd === '-v' || cmd === '--version' || cmd === 'ping') { if (cmd !== 'ping') console.log('5.4.3-fake'); process.exit(0); }
st.calls.push([cmd, ...rest]);
const save = () => fs.writeFileSync(STATE, JSON.stringify(st, null, 1));
const kill = (pid) => { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else try { process.kill(pid, 'SIGKILL'); } catch {} };
const LISTEN = "const net=require('net');for(const p of process.argv.slice(1))net.createServer((s)=>s.destroy()).listen(Number(p),'127.0.0.1');setTimeout(()=>process.exit(0),120000);";
// jlist — 진짜 pm2 처럼 앱 env 를 pm2_env 에 펼치고 pm2_env.env 에도 둔다(내비게이터가 지난 설정을 읽는다 · 12-01)
if (cmd === 'jlist') { save(); if (process.env.FAKE_PM2_BANNER) process.stdout.write('[PM2] Spawning PM2 daemon with pm2_home=/fake/.pm2\n[PM2] PM2 Successfully daemonized\n'); process.stdout.write(JSON.stringify(st.apps.map((a) => ({ name: a.name, pid: a.pid, pm2_env: { ...(a.env || {}), pm_cwd: a.cwd, status: a.status, env: a.env || {} } })))); process.exit(0); }
if (cmd === 'start') {
  const eco = path.resolve(rest[0]); const only = rest[rest.indexOf('--only') + 1];
  // FAKE_PM2_EXEC = pm2 를 부른 node 가 설치기와 다른 자리인 것 흉내(설정 파일을 읽는 동안만 process.execPath 를 바꾼다 · 12-01)
  const realExec = process.execPath;
  if (process.env.FAKE_PM2_EXEC) process.execPath = process.env.FAKE_PM2_EXEC;
  let cfg; try { cfg = require(eco); } catch (e) { save(); console.error('[PM2][ERROR] File ' + eco + ' malformated ' + e.message); process.exit(1); } finally { process.execPath = realExec; }
  const app = cfg.apps.find((a) => a.name === only);
  if (!app || st.apps.some((a) => a.name === only)) { save(); process.exit(1); }
  // 앱이 받는 env = 진짜 pm2 lib/Common.js prepareAppConf 그대로 — 부른 셸의 env(filter_env: true = 없음 · 글 = 그 이름 하나 빼고 · 배열 = 그 글이 이름에
  //   "들어 있는" 칸을 빼고) 아래에 앱 env 를 덮는다(12-08 리뷰 I1 — 셸의 DB_PATH · HUB_TLS 가 허브에 샜다)
  const fe = app.filter_env;
  let shell = { ...process.env };
  if (fe === true) shell = {};
  else if (typeof fe === 'string') delete shell[fe];
  else if (Array.isArray(fe) && fe.length) shell = Object.fromEntries(Object.entries(shell).filter(([k]) => !fe.some((x) => k.includes(x))));
  const full = Object.assign({}, shell, app.env || {});
  let child;
  if (process.env.FAKE_PM2_MODE === 'real' || (process.env.FAKE_PM2_REAL || '').split(',').includes(only)) {
    fs.mkdirSync(path.dirname(app.out_file), { recursive: true });
    const out = fs.openSync(app.out_file, 'a'), err = fs.openSync(app.error_file, 'a');
    child = spawn(app.interpreter || process.execPath, [path.resolve(app.cwd, app.script)], { cwd: app.cwd, env: full, detached: true, stdio: ['ignore', out, err], windowsHide: true });
  } else {
    const ports = only === 'mcp-hub' ? [app.env.PORT_MCP, app.env.PORT_API] : [app.env.PORT_UI];
    child = spawn(process.execPath, ['-e', LISTEN, ...ports], { detached: true, stdio: 'ignore', windowsHide: true });
  }
  child.unref();
  st.apps.push({ name: only, cwd: app.cwd, status: 'online', pid: child.pid, env: app.env, full, script: app.script, out_file: app.out_file, interpreter: app.interpreter });
  save(); process.exit(0);
}
if (cmd === 'delete') { const a = st.apps.find((x) => x.name === rest[0]); if (!a) { save(); process.exit(1); } kill(a.pid); st.apps = st.apps.filter((x) => x !== a); save(); process.exit(0); }
if (cmd === 'save') { st.saved = st.apps.map((a) => a.name); save(); process.exit(0); }
// startup systemd -u <사용자> — 진짜 pm2 는 단위를 쓰고 켠다(sudo) · 가짜는 부팅 띄우기 상태 파일(HUB_NAV_SYSTEMD_FILE · install.cjs bootUnit 이 읽는다)에 켜짐을 적는다(Linux 내비게이터 9)
if (cmd === 'startup') { const f = process.env.HUB_NAV_SYSTEMD_FILE; const u = rest[rest.indexOf('-u') + 1]; if (f && rest.indexOf('-u') >= 0) { const m = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; m['pm2-' + u + '.service'] = 'enabled'; fs.writeFileSync(f, JSON.stringify(m)); } save(); console.log('[PM2] Init System found: systemd'); process.exit(0); }
save(); process.exit(1);
`;

export interface FakePm2 {
  bin: string;
  state: string;
  /** PATH = 가짜 · node · System32 만 */
  PATH: string;
  /** apps[].full = 앱이 실제로 받는 env(진짜 pm2 처럼 셸 env − filter_env 아래에 앱 env · 12-08 I1) */
  read(): { apps: { name: string; cwd: string; pid: number; env: Record<string, string>; full?: Record<string, string>; out_file?: string; interpreter?: string }[]; calls: string[][]; saved?: string[] };
  /** 부른 명령마다 시각(ms) — 상태 파일과 따로 쌓인다(상태를 비워도 남는다 · 판 올리기 시험이 "옛 앱을 내린 뒤 백업"을 시각으로 본다) */
  log(): { t: number; call: string }[];
  /** 상태 파일을 정해 둔다(다른 폴더의 앱 흉내) */
  seed(apps: { name: string; cwd: string; status?: string; pid?: number; env?: Record<string, string> }[]): void;
  killAll(): void;
}

export function fakePm2(): FakePm2 {
  const bin = tempDir('pkg-fake-pm2-');
  const js = join(bin, 'fake-pm2.cjs');
  writeFileSync(js, FAKE_PM2);
  if (process.platform === 'win32') writeFileSync(join(bin, 'pm2.cmd'), `@"${process.execPath}" "${js}" %*\r\n`);
  else writeFileSync(join(bin, 'pm2'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  const state = join(bin, 'state.json');
  const sys = process.platform === 'win32' ? [join(process.env.SystemRoot || 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin'];
  // node 가 든 폴더 — Windows = node.exe 폴더 그대로(npm 전역은 %APPDATA%\npm) · Linux · macOS = node 하나만 든 폴더를 따로:
  //   공식 tar · nvm 판은 npm 전역 bin = node 옆이라 `npm i -g pm2` 한 PC 면 진짜 pm2 가 그 폴더에 있다(12-05 WSL — 전제 시험이 멈췄다)
  let nodeDir = dirname(process.execPath);
  if (process.platform !== 'win32') {
    nodeDir = join(bin, 'node-only');
    mkdirSync(nodeDir);
    symlinkSync(process.execPath, join(nodeDir, 'node'));
  }
  const PATH = [bin, nodeDir, ...sys].join(process.platform === 'win32' ? ';' : ':');
  const read = () => JSON.parse(readFileSync(state, 'utf8')) as ReturnType<FakePm2['read']>;
  return {
    bin,
    state,
    PATH,
    read,
    log() {
      let txt = '';
      try {
        txt = readFileSync(`${state}.log`, 'utf8');
      } catch {
        // 아직 부른 적 없음
      }
      return txt
        .split('\n')
        .filter(Boolean)
        .map((l) => ({ t: Number(l.slice(0, l.indexOf(' '))), call: l.slice(l.indexOf(' ') + 1) }));
    },
    seed(apps) {
      writeFileSync(state, JSON.stringify({ apps: apps.map((a) => ({ status: 'online', pid: 0, env: {}, ...a })), calls: [] }));
    },
    killAll() {
      try {
        for (const a of read().apps) killPid(a.pid);
      } catch {
        // 상태 파일 없음
      }
    },
  };
}
