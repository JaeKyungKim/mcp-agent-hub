// 설치 내비게이터 시험 도구(scripts/package/install-hub.ps1 · test/package-navigator.test.ts) — 옮길 셋(zip · sha256 · 내비게이터) · 가짜 winget · npm ·
// 브라우저 열기 · 신뢰 저장소 · 레지스트리 PATH · Run 키 · 격리 env.
//
// ⛔ 진짜를 부르지 않는다: pm2(라이브 데몬 — test/package-kit.ts fakePm2) · winget · npm 전역 · 사용자 Run 키 · 신뢰 저장소(certutil) · 브라우저 ·
//   %LOCALAPPDATA%\mcphub · ~/.claude · 데스크톱 설정 — 자식 env 를 새로 만든다(길 칸 하나 · LOCALAPPDATA · APPDATA · TEMP = 시험 자리 ·
//   HUB_SETUP_HOME = 가짜 HOME · HUB_SETUP_CLAUDE=none · HUB_TRUST_* = 가짜 · HUB_NAV_* = 파일 · 가짜 명령).
//   길(PATH) = 가짜 도구 · (있으면) 가짜 pm2 · (있으면) node 폴더 · System32 — 진짜 winget(WindowsApps) · 진짜 pm2(npm 전역 폴더)가 없다(시험이 먼저 단언).
//   node 폴더의 진짜 npm.cmd 는 가짜 도구 폴더의 npm.cmd 가 앞에서 가린다(그것도 단언).
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { NAVIGATOR, navigatorBytes, packageName, sha256File } from '../scripts/build-package';
import { walkFiles } from '../scripts/hygiene-scan';
import { writeZip } from '../scripts/package/zip';
import { childEnv, cleanupKit, fakePm2, freePort, killPid, miniPackage, REPO, restamp, type FakePm2 } from './package-kit';

export const NAV_SRC = join(REPO, NAVIGATOR);
const SYS = process.env.SystemRoot || 'C:\\Windows';
export const SYS32 = join(SYS, 'System32');
export const POWERSHELL = join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const NODE_DIR = dirname(process.execPath);

const made: string[] = [];
export function navTemp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
}
export function cleanupNav(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** 꾸러미 폴더 → 옮길 셋(<name>.zip · .zip.sha256 · install-hub.ps1 — 진짜 빌드와 같은 함수로 이름을 넣는다)을 at 에 */
export function shipThree(pkgDir: string, at: string, name: string): { zip: string; sha: string; nav: string } {
  mkdirSync(at, { recursive: true });
  const zip = join(at, `${name}.zip`);
  writeZip(
    zip,
    walkFiles(pkgDir).files.map((f) => ({ name: `${name}/${f}`, file: join(pkgDir, f) })),
    new Date('2026-11-28T00:00:00Z'),
  );
  writeFileSync(`${zip}.sha256`, `${sha256File(zip)}  ${basename(zip)}\n`);
  const nav = join(at, 'install-hub.ps1');
  writeFileSync(nav, navigatorBytes(readFileSync(NAV_SRC), name));
  return { zip, sha: `${zip}.sha256`, nav };
}

/** 꾸러미의 openssl 검사를 가짜로 — 표시 파일이 있으면 "있다"(0) · 없으면 2 · 그 밖은 진짜 도구에 넘긴다(인증서는 진짜로 만든다) · 도장 다시 */
export function fakeOpensslCheck(pkgDir: string, mark: string): void {
  const tool = join(pkgDir, 'tools', 'make-hub-tls.cjs');
  renameSync(tool, join(pkgDir, 'tools', 'make-hub-tls-real.cjs'));
  writeFileSync(
    tool,
    `if (process.argv.includes('--check-openssl')) { if (require('fs').existsSync(${JSON.stringify(mark)})) { console.log('openssl: (가짜) Git for Windows'); process.exit(0); } console.error('🔴 openssl 없음(가짜)'); process.exit(2); }\nrequire('./make-hub-tls-real.cjs');\n`,
  );
  restamp(pkgDir);
}

// 가짜 winget · npm · 브라우저 열기 — 부른 인자를 줄마다 JSON 으로 적는다 · 깐 것은 "레지스트리 PATH"(HUB_NAV_PATH_FILE)에 폴더를 더한다
const FAKE_TOOL = String.raw`'use strict';
const fs = require('fs');
const [tool, ...a] = process.argv.slice(2);
fs.appendFileSync(process.env.NAVFAKE_LOG, JSON.stringify([tool, ...a]) + '\n');
const addPath = (d) => { const f = process.env.HUB_NAV_PATH_FILE; fs.writeFileSync(f, fs.readFileSync(f, 'utf8').trim() + ';' + d); };
if (tool === 'winget') {
  const id = a[a.indexOf('--id') + 1];
  const ids = (process.env.NAVFAKE_WINGET_IDS || '').split(',').filter(Boolean);
  if (a[0] === 'show') {
    if (!ids.includes(id)) { console.log('No package found matching input criteria.'); process.exit(1); }
    console.log('Found Node.js [' + id + ']'); console.log('Version'); console.log('-------');
    for (const v of (process.env.NAVFAKE_WINGET_VERSIONS || '').split(',').filter(Boolean)) console.log(v);
    process.exit(0);
  }
  if (a[0] === 'install' && /^OpenJS\.NodeJS/.test(id)) { if (process.env.NAVFAKE_NODE_DIR) addPath(process.env.NAVFAKE_NODE_DIR); console.log('Successfully installed'); process.exit(0); }
  if (a[0] === 'install' && id === 'Git.Git') { fs.writeFileSync(process.env.NAVFAKE_OPENSSL_MARK, 'x'); console.log('Successfully installed'); process.exit(0); }
  process.exit(1);
}
if (tool === 'npm') {
  if (a.join(' ') === 'install -g pm2') { addPath(process.env.NAVFAKE_PM2_DIR); console.log('added 1 package'); process.exit(0); }
  process.exit(1);
}
if (tool === 'open') { if (process.env.NAVFAKE_OPEN_DELETE) fs.rmSync(process.env.NAVFAKE_OPEN_DELETE, { force: true }); process.exit(0); }
process.exit(1);
`;

export interface NavKit {
  /** 가짜 도구 폴더(winget.cmd · npm.cmd · open.cmd · 신뢰 저장소 둘) */
  tools: string;
  /** 시험 자리(LOCALAPPDATA · APPDATA · TEMP · 가짜 HOME) */
  root: string;
  home: string;
  localAppData: string;
  pathFile: string;
  runFile: string;
  toolLog: string;
  opensslMark: string;
  /** 가짜 도구가 불린 차례(인자째) */
  calls(): string[][];
  /** 자식 env — 길 칸 하나 · 시험 자리 · 가짜 명령 */
  env(o: { pm2?: FakePm2; pm2OnPath?: boolean; nodeOnPath?: boolean; extra?: Record<string, string> }): Record<string, string>;
  /** PATH 로 쓸 폴더(차례대로) */
  pathDirs(o: { pm2?: FakePm2; pm2OnPath?: boolean; nodeOnPath?: boolean }): string[];
}

export function navKit(): NavKit {
  const root = navTemp('pkg-nav-');
  const tools = join(root, 'fake-tools');
  mkdirSync(tools, { recursive: true });
  const js = join(tools, 'fake-tool.cjs');
  writeFileSync(js, FAKE_TOOL);
  for (const t of ['winget', 'npm', 'open']) writeFileSync(join(tools, `${t}.cmd`), `@"${process.execPath}" "${js}" ${t} %*\r\n`);
  writeFileSync(join(tools, 'trust-add.cmd'), '@echo %~1>>"%TRUST_LOG%"\r\n@type nul > "%TRUST_MARK%"\r\n');
  writeFileSync(join(tools, 'trust-check.cmd'), '@if exist "%TRUST_MARK%" (exit /b 0) else (exit /b 1)\r\n');
  const home = join(root, 'home');
  const localAppData = join(home, 'AppData', 'Local');
  for (const d of [join(home, '.claude'), localAppData, join(home, 'AppData', 'Roaming'), join(root, 'temp')]) mkdirSync(d, { recursive: true });
  const toolLog = join(root, 'tools.log');
  writeFileSync(toolLog, '');
  const k: NavKit = {
    tools,
    root,
    home,
    localAppData,
    pathFile: join(root, 'registry-path.txt'),
    runFile: join(root, 'run-key.json'),
    toolLog,
    opensslMark: join(root, 'openssl-installed'),
    calls: () =>
      readFileSync(toolLog, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as string[]),
    pathDirs: (o) => [tools, ...(o.pm2 && o.pm2OnPath !== false ? [o.pm2.bin] : []), ...(o.nodeOnPath !== false ? [NODE_DIR] : []), SYS32],
    env(o) {
      const PATH = k.pathDirs(o).join(';');
      writeFileSync(k.pathFile, PATH); // "레지스트리 PATH" = 처음엔 지금 길과 같다 — 가짜 설치가 폴더를 더한다
      const e = childEnv({
        PATH,
        LOCALAPPDATA: localAppData,
        APPDATA: join(home, 'AppData', 'Roaming'),
        TEMP: join(root, 'temp'),
        TMP: join(root, 'temp'),
        HUB_SETUP_HOME: home,
        HUB_SETUP_CLAUDE: 'none',
        HUB_TRUST_CMD: join(tools, 'trust-add.cmd'),
        HUB_TRUST_CHECK_CMD: join(tools, 'trust-check.cmd'),
        TRUST_LOG: join(root, 'trust.log'),
        TRUST_MARK: join(root, 'trusted'),
        HUB_NAV_PATH_FILE: k.pathFile,
        HUB_NAV_RUN_FILE: k.runFile,
        HUB_NAV_OPEN: join(tools, 'open.cmd'),
        HUB_SCRIPT_LANG: 'ko',
        // 내비게이터가 글 언어를 정할 때 pm2 dump 를 파일로 읽는다(12-07) — 이 PC 의 진짜 ~/.pm2(라이브 dump) 대신 시험 자리
        PM2_HOME: join(root, 'pm2home'),
        NAVFAKE_LOG: toolLog,
        NAVFAKE_NODE_DIR: NODE_DIR,
        NAVFAKE_PM2_DIR: o.pm2 ? o.pm2.bin : '',
        NAVFAKE_OPENSSL_MARK: k.opensslMark,
        NAVFAKE_WINGET_IDS: 'OpenJS.NodeJS.LTS,Git.Git',
        NAVFAKE_WINGET_VERSIONS: process.versions.node,
        ...(o.pm2 ? { FAKE_PM2_STATE: o.pm2.state } : {}),
        ...(o.extra ?? {}),
      });
      for (const key of Object.keys(e)) if (key.toLowerCase() === 'path' && key !== 'PATH') delete e[key];
      for (const key of ['HUB', 'HUB_EXPECT_FP', 'HUB_SETUP_NAME', 'NODE_EXTRA_CA_CERTS', 'HUB_NAV_TTY']) if (!(o.extra && key in o.extra)) delete e[key];
      return e;
    },
  };
  return k;
}

export interface NavRun {
  code: number | null;
  out: string;
  err: string;
}
/** 내비게이터를 PowerShell 5.1 로 — stdin 에 답(줄마다 · 끝 = EOF = 기본값) · 시간 초과면 나무째 끈다 */
export function runNav(nav: string, args: string[], env: Record<string, string>, input = '', timeoutMs = 240_000): Promise<NavRun> {
  return new Promise((resolve) => {
    const p = spawn(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', nav, ...args], { cwd: dirname(nav), env, windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8').on('data', (c: string) => (out += c));
    p.stderr.setEncoding('utf8').on('data', (c: string) => (err += c));
    p.stdin.end(input);
    const t = setTimeout(() => killPid(p.pid), timeoutMs);
    // 'close' 만 기다리지 않는다 — 가짜 pm2 가 띄운 진짜 허브(분리된 손자)가 Windows 핸들 상속으로 이 파이프를 쥐어 끝이 안 온다 → 끝난 뒤 조금 더 읽고 놓는다
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      p.stdout.destroy();
      p.stderr.destroy();
      resolve({ code, out: out.replace(/\r\n/g, '\n'), err: err.replace(/\r\n/g, '\n') });
    };
    p.on('close', (code) => finish(code));
    p.on('exit', (code) => setTimeout(() => finish(code), 800));
  });
}

/** 단계 머리 줄(✅ ➡️ ⚠️ 🔴 + 번호) — "n 번 단계의 표시" 를 본다 */
export function marks(out: string): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const line of out.split('\n')) {
    const x = /^(✅|➡️|⚠️|🔴)\s+(\d+) /u.exec(line);
    if (x) m.set(Number(x[2]), [...(m.get(Number(x[2])) ?? []), x[1]]);
  }
  return m;
}

// ─── 시험 파일이 같이 쓰는 것(test/package-navigator*.test.ts) ───
export const WIN = process.platform === 'win32';
const pm2s: FakePm2[] = [];
/** 시험 파일 머리에서 한 번 — 끝나면 가짜 pm2 가 띄운 것 · 임시 자리를 치우고, 진짜 기본 자리(%LOCALAPPDATA%\mcphub)가 앞뒤로 같은지 본다 */
export function navHooks(): void {
  const realDefault = join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local'), 'mcphub');
  let had = false;
  before(() => {
    had = existsSync(realDefault);
  });
  after(() => {
    for (const p of pm2s.splice(0)) p.killAll();
    cleanupKit();
    cleanupNav();
    assert.equal(existsSync(realDefault), had, `진짜 기본 자리 ${realDefault} 가 시험 중에 생겼거나 사라졌다`);
  });
}
/** 가짜 pm2 — 끝나면 navHooks 가 그 앱을 끈다 */
export function newPm2(): FakePm2 {
  const p = fakePm2();
  pm2s.push(p);
  return p;
}
export async function portArgs(): Promise<string[]> {
  return ['-PortMcp', String(await freePort()), '-PortApi', String(await freePort()), '-PortUi', String(await freePort())];
}
export const both = (r: { out: string; err: string }): string => `${r.out}\n${r.err}`;
/** 길에서 처음 찾는 그 이름(.cmd · .exe · .bat) */
export function firstOnPath(name: string, PATH: string): string | null {
  for (const d of PATH.split(';').filter(Boolean)) for (const e of ['.cmd', '.exe', '.bat']) if (existsSync(join(d, name + e))) return join(d, name + e);
  return null;
}
/** 0 ~ n 단계마다 마지막 표시 */
export const lastMarks = (out: string, upTo: number) => Array.from({ length: upTo + 1 }, (_, n) => [n, (marks(out).get(n) ?? ['(없음)']).at(-1)] as const);
/** 작은 꾸러미(허브까지) + 그 이름 */
export async function pkg(tag: string, patch: Parameters<typeof restamp>[1] = {}) {
  const { dir } = await miniPackage(tag, { hub: true });
  const stamp = Object.keys(patch).length ? restamp(dir, patch) : restamp(dir);
  return { dir, stamp, name: packageName(stamp) };
}
