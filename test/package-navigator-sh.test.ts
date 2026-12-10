// Linux 설치 내비게이터(scripts/package/install-hub.sh · 공개 계획 #3452 2단계 · P8 — Windows install-hub.ps1 과 같은 단계) — bash 로 진짜로 돌린다(Linux 만).
//   ⓪ 어디서나: 두 내비게이터의 검사 코드(NODE_JS ↔ $NodeJs)가 같은 글자 · 이름 자리 한 번 · navigatorShBytes(BOM · CR · 첫 줄 · 자리) · 만든 파일 0755 · bash -n(Linux)
//   ① 처음부터(이 PC 만 · node 있음 · 가짜 pm2 가 허브만 진짜로) 0 ~ 15 → 종료 0 · 기본 자리(가짜 HOME) · 부팅 띄우기(가짜 sudo → pm2 startup → 단위 켜짐 · pm2 save) ·
//      이 PC 의 Claude Code(가짜 HOME) · 로그 → 다시 = 모두 ✅(pm2 를 바꾸지 않는다) → --check = 0(로그 · .env · pm2 무변화 · 설치기 안 부름) →
//      판 올리기(둘째 꾸러미 · 커밋 다름 · SQL 하나 더) = 기본값 Y → --upgrade-from · 백업 · /health 새 커밋 · 옛 폴더 남음(12-07)
//   ② Node 없음 → 공식 판(가짜 dist · file://): libatomic 없음 → apt(가짜 sudo) → SHASUMS 의 같은 큰 판 최신 → sha256 대조 → 풀기 → ~/.bashrc 한 줄 ·
//      pm2 없음 → npm install -g pm2 · 받은 Node 의 sha256 이 다르면 1(풀지 않는다)
//   ③ 거절 · 앞 조건: sha256 다름 = 2(풀지 않음) · 다른 OS 꾸러미 = 4 · 같은 이름에 다른 도장 폴더 = 3 · pm2 의 허브가 다른 폴더 = 3 · --yes + sudo 비밀번호 = 4 ·
//      모르는 인자 · --lan 과 --local = 2 · -- check 는 아무것도 안 쓴다
//   ④ LAN 첫 계정 · 첫 기기 코드 — 사람 화면에만 크게 · /setup 을 연다 · 로그 · 요약엔 없다 · --yes 면 화면에도 없다(파일 자리 + SSH 터널 글) ·
//      브라우저를 못 열면 터널 글(그 PC 쪽 포트 = 허브 포트 ± 10000 · 12-05 실기기)
//   ⑤ pm2 의 허브가 옛 꾸러미 폴더인데 그 폴더가 지워졌다(도장 없음 · 폴더 없음) = 3 — 그 까닭 · 옛 앱 내리기 · pm2 가 쥔 지난 설정으로 다시 돌릴 줄 · 읽기만
//   ⑥ --lang en 처음부터 — 설치기 글까지 한글 0(HUB_SCRIPT_LANG 으로 넘긴다 · 셸의 HUB_SCRIPT_LANG=ko 보다 --lang) · .env HUB_LANG=en · 끝 목록 머리 →
//      --lang · HUB_SCRIPT_LANG 없이(로케일 ko) 다시 = 꾸러미 .env 의 HUB_LANG(en) · 판 올리기 = pm2 dump 가 가리키는 옛 꾸러미 .env · dump 없으면 로케일(12-07)
//   ④ ⑤ ⑥ = Windows 의 -guard ⑦ ⑩ · -flow ⑫ 와 같은 갈래(12-07 · 공개 계획 #3452 2단계 남은 것)
//   ⑦ pm2 목록이 비었는데 저장된 목록(dump.pm2)의 허브가 옛 꾸러미 = 판 올리기(12-08 리뷰 I4 · Windows -guard ⑬ 과 같은 갈래) · --check = ⚠️ 6 + 할 일 ·
//      읽기만 · 그 폴더에 도장이 없으면 옛 길(새 설치)
//   ⑧ LAN · 진짜 허브 · 서버 인증서 ↔ 이 PC 의 주소(12-08 실기기 · Windows -flow ⑭ 와 같은 갈래) — ✅ · 붙는 줄 = 이 PC 의 주소 → 인증서를 루프백만으로
//      갈면 14 ⚠️ · 남은 일 = 고치는 줄 · 붙는 줄 없음 → 그 고치는 줄 그대로 = ✅
// ⛔ 진짜를 부르지 않는다: pm2(가짜 · PATH 맨 앞) · sudo · apt-get · ldconfig · npm · 브라우저 · nodejs.org · ~/.bashrc · ~/.local/share/mcphub · ~/.claude ·
//   진짜 node 폴더(npm 전역 = 진짜 pm2 가 있을 수 있다 — node 하나만 든 폴더를 쓴다 · 12-05 WSL) — 자식 env 를 새로 만든다(HOME = 가짜 · PATH = 가짜 도구 ·
//   (있으면) 가짜 pm2 · node-only · /usr/bin · /bin). 시험이 그 전제를 먼저 단언한다.
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { NAVIGATOR, NAVIGATOR_SH, navigatorShBytes, packageName, sha256File, writeNavigatorSh } from '../scripts/build-package';
import { walkFiles } from '../scripts/hygiene-scan';
import { writeTarGz } from '../scripts/package/tar';
import { childEnv, cleanupKit, fakePm2, freePort, killPid, miniPackage, PKG_VERSION, REPO, restamp, type FakePm2 } from './package-kit';
import { routeAddress } from '../src/util/hub-tls';

const LINUX = process.platform === 'linux';
const SH_SRC = join(REPO, NAVIGATOR_SH);
const made: string[] = [];
const temp = (p: string) => {
  const d = mkdtempSync(join(tmpdir(), p));
  made.push(d);
  return d;
};
const pm2s: FakePm2[] = [];
const newPm2 = () => {
  const p = fakePm2();
  pm2s.push(p);
  return p;
};
// 진짜 기본 자리(~/.local/share/mcphub) — 시험 앞뒤로 같아야(가짜 HOME 이 새면 여기가 바뀐다)
const realDefault = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'mcphub');
const sig = () => (existsSync(realDefault) ? String(statSync(realDefault).mtimeMs) : 'none');
let realBefore = '';
before(() => {
  realBefore = sig();
});
after(() => {
  for (const p of pm2s.splice(0)) p.killAll();
  cleanupKit();
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  assert.equal(sig(), realBefore, `진짜 기본 자리 ${realDefault} 가 시험 중에 바뀌었다`);
});

/** 꾸러미 폴더 → 옮길 셋(<name>.tar.gz · .sha256 · install-hub.sh — 진짜 빌드와 같은 함수)을 at 에 */
function shipThreeSh(pkgDir: string, at: string, name: string) {
  mkdirSync(at, { recursive: true });
  const tgz = join(at, `${name}.tar.gz`);
  writeTarGz(
    tgz,
    walkFiles(pkgDir).files.map((f) => ({ name: `${name}/${f}`, file: join(pkgDir, f) })),
    new Date('2026-12-05T00:00:00Z'),
  );
  writeFileSync(`${tgz}.sha256`, `${sha256File(tgz)}  ${basename(tgz)}\n`);
  const nav = writeNavigatorSh(REPO, at, name);
  assert.ok(nav);
  return { tgz, sha: `${tgz}.sha256`, nav };
}
async function pkg(tag: string, patch: Parameters<typeof restamp>[1] = {}) {
  const { dir } = await miniPackage(tag, { hub: true });
  const stamp = Object.keys(patch).length ? restamp(dir, patch) : restamp(dir);
  return { dir, stamp, name: packageName(stamp) };
}

// 가짜 sudo · apt-get · ldconfig · npm · 브라우저 열기 · 신뢰 저장소 — 부른 인자를 줄마다 JSON 으로
const FAKE_TOOL = String.raw`'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const [tool, ...a] = process.argv.slice(2);
fs.appendFileSync(process.env.NAVFAKE_LOG, JSON.stringify([tool, ...a]) + '\n');
const mark = (n) => path.join(process.env.NAVFAKE_DIR, n);
if (tool === 'sudo') {
  const nopass = process.env.NAVFAKE_SUDO_NOPASS === '1';
  const args = a[0] === '-n' ? a.slice(1) : a;
  if (a[0] === '-n' && !nopass) { console.error('sudo: a password is required'); process.exit(1); }
  if (args[0] === 'true') process.exit(0);
  const r = spawnSync(args[0], args.slice(1), { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}
if (tool === 'apt-get') { if (a[0] === 'install') { for (const p of a.slice(1).filter((x) => !x.startsWith('-'))) fs.writeFileSync(mark('apt-' + p), 'x'); console.log('Setting up (fake)'); process.exit(0); } process.exit(1); }
if (tool === 'ldconfig') { if (process.env.NAVFAKE_LIBATOMIC === '1' || fs.existsSync(mark('apt-libatomic1'))) console.log('\tlibatomic.so.1 (libc6,x86-64) => /usr/lib/x86_64-linux-gnu/libatomic.so.1'); process.exit(0); }
if (tool === 'npm') { if (a.join(' ') === 'install -g pm2') { fs.copyFileSync(process.env.NAVFAKE_PM2_SRC, path.join(process.env.NAVFAKE_NPM_BIN, 'pm2')); fs.chmodSync(path.join(process.env.NAVFAKE_NPM_BIN, 'pm2'), 0o755); console.log('added 1 package'); process.exit(0); } process.exit(1); }
if (tool === 'open') { if (process.env.NAVFAKE_OPEN_DELETE) fs.rmSync(process.env.NAVFAKE_OPEN_DELETE, { force: true }); process.exit(0); }
if (tool === 'trust-add') { fs.writeFileSync(mark('trusted'), 'x'); process.exit(0); }
if (tool === 'trust-check') process.exit(fs.existsSync(mark('trusted')) ? 0 : 1);
process.exit(1);
`;

function navKitSh() {
  const root = temp('pkg-navsh-');
  const tools = join(root, 'fake-tools');
  const nodeOnly = join(root, 'node-only');
  const npmBin = join(root, 'npm-global');
  for (const d of [tools, nodeOnly, npmBin, join(root, 'home'), join(root, 'tmp'), join(root, 'marks')]) mkdirSync(d, { recursive: true });
  const js = join(tools, 'fake-tool.cjs');
  writeFileSync(js, FAKE_TOOL);
  for (const t of ['sudo', 'apt-get', 'ldconfig', 'npm', 'open', 'trust-add', 'trust-check'])
    writeFileSync(join(tools, t), `#!/bin/sh\nexec "${process.execPath}" "${js}" ${t} "$@"\n`, { mode: 0o755 });
  symlinkSync(process.execPath, join(nodeOnly, 'node'));
  const home = join(root, 'home');
  const log = join(root, 'tools.log');
  writeFileSync(log, '');
  return {
    root,
    tools,
    home,
    nodeOnly,
    npmBin,
    marks: join(root, 'marks'),
    systemdFile: join(root, 'systemd.json'),
    rc: join(home, '.bashrc'),
    calls: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as string[]),
    env(o: { pm2?: FakePm2; pm2OnPath?: boolean; nodeOnPath?: boolean; extra?: Record<string, string> }) {
      const PATH = [tools, ...(o.pm2 && o.pm2OnPath !== false ? [o.pm2.bin] : []), npmBin, ...(o.nodeOnPath !== false ? [nodeOnly] : []), '/usr/bin', '/bin'].join(':');
      const e = childEnv({
        PATH,
        HOME: home,
        TMPDIR: join(root, 'tmp'),
        HUB_SETUP_HOME: home,
        HUB_SETUP_CLAUDE: 'none',
        HUB_TRUST_CMD: join(tools, 'trust-add'),
        HUB_TRUST_CHECK_CMD: join(tools, 'trust-check'),
        HUB_NAV_OPEN: join(tools, 'open'),
        HUB_NAV_RC: join(home, '.bashrc'),
        HUB_NAV_NODE_HOME: join(root, 'opt'),
        HUB_NAV_SYSTEMD_FILE: join(root, 'systemd.json'),
        HUB_SCRIPT_LANG: 'ko',
        // 내비게이터가 글 언어를 정할 때 pm2 dump 를 파일로 읽는다(12-07) — 진짜 ~/.pm2 대신 시험 자리
        PM2_HOME: join(root, 'pm2home'),
        NAVFAKE_LOG: log,
        NAVFAKE_DIR: join(root, 'marks'),
        NAVFAKE_NPM_BIN: npmBin,
        NAVFAKE_PM2_SRC: o.pm2 ? join(o.pm2.bin, 'pm2') : '',
        NAVFAKE_LIBATOMIC: '1',
        NAVFAKE_SUDO_NOPASS: '1',
        ...(o.pm2 ? { FAKE_PM2_STATE: o.pm2.state } : {}),
        ...(o.extra ?? {}),
      });
      for (const k of ['XDG_DATA_HOME', 'HUB', 'HUB_EXPECT_FP', 'HUB_SETUP_NAME', 'NODE_EXTRA_CA_CERTS', 'HUB_NAV_TTY', 'DISPLAY', 'WAYLAND_DISPLAY', 'LC_ALL', 'LC_MESSAGES', 'LANG'])
        if (!(o.extra && k in o.extra)) delete e[k];
      return e;
    },
  };
}
interface NavRun {
  code: number | null;
  out: string;
  err: string;
}
/** 내비게이터를 bash 로 — stdin 에 답(줄마다 · 끝 = EOF = 기본값) · 시간 초과면 나무째 끈다 */
function runNavSh(nav: string, args: string[], env: Record<string, string>, input = '', timeoutMs = 240_000): Promise<NavRun> {
  return new Promise((resolve) => {
    const p = spawn('/bin/bash', [nav, ...args], { cwd: dirname(nav), env, detached: false });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8').on('data', (c: string) => (out += c));
    p.stderr.setEncoding('utf8').on('data', (c: string) => (err += c));
    p.stdin.end(input);
    const t = setTimeout(() => killPid(p.pid), timeoutMs);
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      p.stdout.destroy();
      p.stderr.destroy();
      resolve({ code, out, err });
    };
    p.on('close', (code) => finish(code));
    p.on('exit', (code) => setTimeout(() => finish(code), 800));
  });
}
const both = (r: NavRun) => `${r.out}\n${r.err}`;
function marks(out: string): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const line of out.split('\n')) {
    const x = /^(✅|➡️|⚠️|🔴)\s+(\d+) /u.exec(line);
    if (x) m.set(Number(x[2]), [...(m.get(Number(x[2])) ?? []), x[1]]);
  }
  return m;
}
const lastMarks = (out: string, upTo: number) => Array.from({ length: upTo + 1 }, (_, n) => [n, (marks(out).get(n) ?? ['(없음)']).at(-1)] as const);
async function portArgs(): Promise<string[]> {
  return ['--port-mcp', String(await freePort()), '--port-api', String(await freePort()), '--port-ui', String(await freePort())];
}
/** 길에서 처음 찾는 그 이름 */
const firstOnPath = (name: string, PATH: string) => PATH.split(':').map((d) => join(d, name)).find((f) => existsSync(f)) ?? null;

describe('⓪ 두 내비게이터 · 만들기(어느 OS 든)', () => {
  test('⓪ 검사 코드 = install-hub.ps1 의 $NodeJs 와 같은 글자 · 이름 자리 한 번 · navigatorShBytes(BOM · CR · 첫 줄 · 자리 · 이름 모양) · 만든 파일 0755(POSIX)', () => {
    const ps1 = readFileSync(join(REPO, NAVIGATOR), 'utf8').replace(/^\uFEFF/, '');
    const sh = readFileSync(SH_SRC, 'utf8');
    const a = /\n\$NodeJs = @'\n([\s\S]*?)\n'@\n/.exec(ps1);
    const b = /\nNODE_JS=\$\(cat <<'NAV_JS'\n([\s\S]*?)\nNAV_JS\n\)\n/.exec(sh);
    assert.ok(a && b, '두 파일의 검사 코드 블록을 못 찾았다(꼴이 바뀌었으면 이 시험도)');
    assert.equal(b[1], a[1], 'install-hub.sh 의 NODE_JS 가 install-hub.ps1 의 $NodeJs 와 다르다 — 고치면 둘 다');
    assert.equal(sh.split("'__HUB_PKG_NAME__'").length - 1, 1, '이름 자리 한 번');
    assert.ok(sh.startsWith('#!/usr/bin/env bash\n') && !sh.includes('\r') && sh.charCodeAt(0) !== 0xfeff, '첫 줄 · LF · BOM 없음');
    assert.match(sh, /\nmain "\$@"\n$/, '맨 끝 줄에서만 main 을 부른다(잘림 방지)');
    const out = navigatorShBytes(readFileSync(SH_SRC), 'mcphub-1.2.3-abcdef0-linux-x64').toString('utf8');
    assert.ok(out.includes("PKG_NAME='mcphub-1.2.3-abcdef0-linux-x64'"));
    assert.equal(out.length, sh.length - "'__HUB_PKG_NAME__'".length + "'mcphub-1.2.3-abcdef0-linux-x64'".length, '이름 자리 밖을 바꿨다');
    const src = readFileSync(SH_SRC);
    assert.throws(() => navigatorShBytes(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), src]), 'x'), /BOM/);
    assert.throws(() => navigatorShBytes(Buffer.from(sh.replace('\nmain() {\n', '\r\nmain() {\n')), 'x'), /CR/);
    assert.throws(() => navigatorShBytes(Buffer.from(sh.replace("'__HUB_PKG_NAME__'", "'x'")), 'x'), /자리가 0번/);
    assert.throws(() => navigatorShBytes(Buffer.from(`#!/bin/sh\n${sh.slice(sh.indexOf('\n') + 1)}`), 'x'), /첫 줄/);
    assert.throws(() => navigatorShBytes(src, 'bad name'), /이름이 이상하다/);
    const at = temp('navsh-write-');
    const f = writeNavigatorSh(REPO, at, 'mcphub-1.2.3-abcdef0-linux-x64');
    assert.ok(f && readFileSync(f, 'utf8').includes("PKG_NAME='mcphub-1.2.3-abcdef0-linux-x64'"));
    if (process.platform !== 'win32') assert.equal(statSync(f).mode & 0o777, 0o755, '실행 비트');
    if (LINUX) {
      const r = spawnSync('/bin/bash', ['-n', SH_SRC], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
    }
  });
});

describe('Linux 설치 내비게이터(install-hub.sh)', { skip: !LINUX && 'Linux 만(bash · tar · systemd 흉내)' }, () => {
  test('① 처음부터 → 다시(모두 ✅) → --check → 판 올리기 — 이 PC 만 · 진짜 허브 · 가짜 pm2 · 부팅 띄우기 · 이 PC 의 Claude Code', async () => {
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-first');
    const at = join(k.root, 'downloads');
    const t1 = shipThreeSh(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } });
    // 전제 — 자식이 찾는 pm2 · node 는 가짜 · node-only 뿐(진짜 node 폴더의 pm2 = 진짜 데몬)
    assert.equal(firstOnPath('pm2', env.PATH), join(pm2.bin, 'pm2'));
    assert.equal(firstOnPath('node', env.PATH), join(k.nodeOnly, 'node'));
    assert.equal(firstOnPath('pm2', env.PATH.split(':').filter((d) => d !== pm2.bin).join(':')), null, '가짜를 뺀 길에 진짜 pm2 가 있다');
    const ports = await portArgs();
    const calls = () => pm2.read().calls.map((c) => c.join(' '));
    const here = join(at, a.name);

    const r1 = await runNavSh(t1.nav, ports, env);
    assert.equal(r1.code, 0, both(r1));
    for (const [n, m] of lastMarks(r1.out, 14)) assert.equal(m, n === 6 || n === 13 ? '➡️' : '✅', `${n} 단계 = ${m}\n${r1.out}`);
    assert.match(r1.out, /✅ +1 대조 — sha256 [0-9a-f]{12}…/);
    assert.match(r1.out, /✅ +3 Node — v\d+\.\d+\.\d+\(ABI \d+\)/);
    assert.match(r1.out, /➡️ +8 설치 — node .*install\.cjs --yes --local --port-mcp/);
    assert.match(r1.out, /✅ +9 부팅 띄우기 — 넣었다 — systemd 단위 pm2-.+\.service · pm2 save/);
    assert.match(r1.out, /✅ +11 이 PC 의 Claude Code — 붙였다/);
    assert.match(r1.out, /✅ +14 확인 — \/health — 커밋 ccccccc · tls · boot package/);
    assert.match(r1.out, /남은 일 — 위 단계에서 모음:\n➡️ +13 첫 MCP 로그인/);
    const envText = readFileSync(join(here, '.env'), 'utf8');
    assert.match(envText, /^HUB_HOST=127\.0\.0\.1$/m, '기본값 = 이 PC 만');
    assert.ok(envText.includes(`HUB_DATA_DIR=${join(k.home, '.local', 'share', 'mcphub', 'data')}`), `기본 자리 = 가짜 HOME:\n${envText}`);
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [
      `start ${join(here, 'ecosystem.config.js')} --only mcp-hub`,
      `start ${join(here, 'ecosystem.config.js')} --only hub-ui`,
      'save',
      `startup systemd -u ${calls().find((c) => c.startsWith('startup'))?.split(' -u ')[1]}`,
      'save',
    ]);
    assert.ok(calls().some((c) => /^startup systemd -u \S+ --hp /.test(c)), 'pm2 startup systemd -u <사용자> --hp <집>');
    assert.ok(k.calls().some((c) => c[0] === 'sudo' && c.includes('startup')), 'pm2 startup 은 sudo 로');
    assert.ok(!calls().some((c) => c.startsWith('restart')), 'pm2 restart');
    const settings = JSON.parse(readFileSync(join(k.home, '.claude', 'settings.json'), 'utf8')) as { env: Record<string, string> };
    assert.match(settings.env.NODE_EXTRA_CA_CERTS, /mcphub-ca\.pem$/, '이 PC 의 Claude Code(가짜 HOME) 설정');
    assert.ok(!k.calls().some((c) => c[0] === 'apt-get' || c[0] === 'npm'), 'Node · pm2 · openssl · libatomic 이 있으면 apt · npm 을 부르지 않는다');
    const log = join(at, 'install-hub.log');
    assert.match(readFileSync(log, 'utf8'), /✅ 종료 0 — 끝/);
    assert.ok(!existsSync(k.rc), 'Node 를 안 깔았는데 ~/.bashrc 를 썼다');

    // 다시 — 모두 ✅ · pm2 무변화
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r2 = await runNavSh(t1.nav, ports, env);
    assert.equal(r2.code, 0, both(r2));
    for (const [n, m] of lastMarks(r2.out, 14)) assert.equal(m, '✅', `다시 돌리기 ${n} 단계 = ${m}\n${r2.out}`);
    assert.match(r2.out, /✅ +2 풀기 — 이미 풀었다/);
    assert.match(r2.out, /\? 다시 띄울까요\?.*\[y\/N\] → N/, '다시 띄우기 기본 = N');
    assert.match(r2.out, /✅ +9 부팅 띄우기 — 있다\(systemd 단위 pm2-/);
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [], `다시 돌리기가 pm2 를 바꿨다: ${calls().join(' / ')}`);

    // --check — 아무것도 안 바꾼다
    const logSize = statSync(log).size;
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r3 = await runNavSh(t1.nav, ['--check', ...ports], env);
    assert.equal(r3.code, 0, both(r3));
    assert.match(r3.out, /점검만/);
    assert.ok(!r3.out.includes('MCP Agent Hub 꾸러미 설치 —'), '--check 가 설치기를 불렀다');
    assert.equal(statSync(log).size, logSize, '--check 가 로그를 썼다');
    assert.equal(readFileSync(join(here, '.env'), 'utf8'), envText, '--check 가 .env 를 바꿨다');
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), []);

    // 판 올리기 — 둘째 꾸러미(커밋 다름 · SQL 하나 더)를 같은 자리로 옮겨 그 내비게이터를 돌린다(기본값 Y · 12-07)
    const { dir: bDir } = await miniPackage('sh-second', { hub: true });
    writeFileSync(join(bDir, 'drizzle', '9999_nav_up.sql'), 'CREATE TABLE IF NOT EXISTS nav_up (x INTEGER);\n');
    const bStamp = restamp(bDir, { commit: 'd'.repeat(40) });
    const bName = packageName(bStamp);
    const t2 = shipThreeSh(bDir, at, bName);
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r4 = await runNavSh(t2.nav, ports, env);
    assert.equal(r4.code, 0, both(r4));
    const there = join(at, bName);
    const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(r4.out, /✅ +2 풀기 — /);
    assert.match(r4.out, /\? 판 올리기로 갈까요\?.*\[Y\/n\] → Y/);
    assert.match(r4.out, new RegExp(`➡️ +8 설치 — node .*install\\.cjs --yes .*--upgrade-from ${reEsc(here)}$`, 'm'));
    assert.match(r4.out, /✅ +7 설치 꼴 — 건너뜀 — 옛 \.env 그대로/);
    assert.match(r4.out, /✅ +14 확인 — \/health — 커밋 ddddddd/);
    assert.match(r4.out, /➡️ +15 요약 — 판 올리기 · 이 PC 만/);
    assert.deepEqual(calls().filter((c) => !c.startsWith('jlist')), [
      'delete hub-ui',
      'delete mcp-hub',
      `start ${join(there, 'ecosystem.config.js')} --only mcp-hub`,
      `start ${join(there, 'ecosystem.config.js')} --only hub-ui`,
      'save',
    ]);
    assert.ok(pm2.read().apps.every((x) => x.cwd === there), '앱이 새 폴더로');
    assert.ok(existsSync(join(k.home, '.local', 'share', 'mcphub', 'data', 'backups', `hub.db.pre-${bStamp.version}-ddddddd`)), 'DB 백업(가짜 HOME 의 기본 자리)');
    assert.ok(existsSync(join(here, 'stamp.json')), '옛 폴더를 지웠다');
  });

  test('② Node 없음 → 공식 판(SHASUMS 의 같은 큰 판 최신 · sha256 · libatomic 없음 → apt · ~/.bashrc 한 줄) · pm2 없음 → npm · 받은 판 sha256 다름 = 1', async () => {
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-node');
    const at = join(k.root, 'downloads');
    const t1 = shipThreeSh(a.dir, at, a.name);
    // 가짜 공식 판 — bin/node = 이 시험의 node 로 넘기는 껍데기 · bin/npm = 가짜 npm(시스템 tar · xz 로 묶는다)
    const major = Number(process.versions.node.split('.')[0]);
    const ver = `v${major}.99.1`;
    const dist = join(k.root, 'dist');
    const stage = join(k.root, 'stage', `node-${ver}-linux-x64`, 'bin');
    mkdirSync(stage, { recursive: true });
    writeFileSync(join(stage, 'node'), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
    writeFileSync(join(stage, 'npm'), `#!/bin/sh\nexec "${join(k.tools, 'npm')}" "$@"\n`, { mode: 0o755 });
    mkdirSync(join(dist, ver), { recursive: true });
    mkdirSync(join(dist, `latest-v${major}.x`), { recursive: true });
    const file = `node-${ver}-linux-x64.tar.xz`;
    const tr = spawnSync('tar', ['-cJf', join(dist, ver, file), '-C', join(k.root, 'stage'), `node-${ver}-linux-x64`], { encoding: 'utf8' });
    assert.equal(tr.status, 0, tr.stderr);
    const sha = createHash('sha256').update(readFileSync(join(dist, ver, file))).digest('hex');
    writeFileSync(
      join(dist, `latest-v${major}.x`, 'SHASUMS256.txt'),
      [`${'0'.repeat(64)}  node-${ver}-darwin-arm64.tar.xz`, `${sha}  ${file}`, `${'1'.repeat(64)}  node-${ver}-linux-x64.tar.gz`, ''].join('\n'),
    );
    // npm 이 pm2 를 놓는 자리 = 받은 Node 의 bin(진짜 공식 판과 같다) — 가짜 npm 은 NAVFAKE_NPM_BIN 에 놓는다
    const env = k.env({
      pm2,
      pm2OnPath: false,
      nodeOnPath: false,
      extra: { HUB_NAV_NODE_DIST: `file://${dist}`, NAVFAKE_LIBATOMIC: '0', NAVFAKE_NPM_BIN: join(k.root, 'opt', `node-${ver}-linux-x64`, 'bin') },
    });
    assert.equal(firstOnPath('node', env.PATH), null, '전제: 길에 node 가 없다');
    const pa = await portArgs();
    // 답 = 풀기 · libatomic(apt) · Node 받기 · ~/.bashrc · pm2 = 기본(Y) · 9 부팅 띄우기 = n · 나머지 = 기본
    const r = await runNavSh(t1.nav, ['--local', ...pa], env, '\n\n\n\n\nn\n');
    assert.match(r.out, /➡️ +3 Node — Node 가 없다/, both(r));
    assert.ok(k.calls().some((c) => c.join(' ') === 'sudo -n apt-get install -y libatomic1'), `libatomic1 을 apt 로(sudo): ${JSON.stringify(k.calls())}`);
    assert.match(r.out, new RegExp(`\\? Node ${ver.replace(/\./g, '\\.')} 을 공식 판으로 받아 .* 에 풀까요\\?`));
    assert.match(r.out, /sha256 같음 · 풀었다/);
    assert.match(r.out, /✅ +3 Node — 깔았다 v/);
    assert.ok(existsSync(join(k.root, 'opt', `node-${ver}-linux-x64`, 'bin', 'node')), 'HUB_NAV_NODE_HOME 에 풀었다');
    assert.match(readFileSync(k.rc, 'utf8'), new RegExp(`export PATH="${join(k.root, 'opt', `node-${ver}-linux-x64`, 'bin').replace(/[.]/g, '\\.')}:\\$PATH"  # MCP Agent Hub — install-hub\\.sh`));
    assert.match(r.out, /✅ +5 pm2 — 깔았다 pm2/);
    assert.ok(k.calls().some((c) => c.join(' ') === 'npm install -g pm2'));
    assert.match(r.out, /✅ +8 설치 — 설치기 끝\(종료 0\)/);
    // 9 = n → 남은 일에 사람이 돌릴 sudo 줄 그대로(12-05 실기기 — 옛 판은 "부팅 띄우기" 만) · 그 줄의 PATH 에 받은 Node 자리는 한 번(옛 판은 둘)
    const ownBin = join(k.root, 'opt', `node-${ver}-linux-x64`, 'bin');
    assert.match(r.out, /\? PC 를 다시 켜도 뜨게 할까요\?.*\[Y\/n\] → N/, '답 n 이 9 에 갔다');
    assert.equal(r.code, 5, both(r));
    const left9 = /^⚠️ +9 부팅 띄우기 — 부팅 띄우기 — sudo env PATH=(\S+) (\S+) startup systemd -u \S+ --hp \S+ → pm2 save$/m.exec(r.out);
    assert.ok(left9, `남은 일 9 에 sudo 줄이 없다:\n${r.out}`);
    assert.equal(left9[2], join(ownBin, 'pm2'), '부팅 줄의 pm2 = 받은 Node 옆 pm2');
    assert.equal(left9[1].split(':').filter((d) => d === ownBin).length, 1, `부팅 줄 PATH 에 Node 자리가 한 번이 아니다: ${left9[1]}`);

    // 다시 — 길에 node 가 없어도(~/.bashrc 줄은 대화형 셸에만) 이 스크립트가 깐 자리를 찾는다(12-05 실기기 — 옛 판은 "Node 가 없다" · 또 받을지 물었다)
    const r3 = await runNavSh(t1.nav, ['--check', ...pa], env);
    // (판 = 껍데기가 넘기는 이 시험의 node 판 — 자리 이름의 .99.1 이 아니다)
    assert.match(r3.out, new RegExp(`✅ +3 Node — v\\d+\\.\\d+\\.\\d+\\(ABI \\d+\\) — ${join(ownBin, 'node').replace(/[.]/g, '\\.')} · PATH 밖 — 이 스크립트가 깐 자리`), both(r3));
    assert.match(r3.out, new RegExp(`✅ +5 pm2 — .* — ${join(ownBin, 'pm2').replace(/[.]/g, '\\.')}`));
    assert.ok(!r3.out.includes('Node 가 없다'), `다시 돌리기가 깐 Node 를 못 찾았다:\n${r3.out}`);

    // 다시 — 길에 다른 맞는 node(apt 의 시스템 Node 흉내)가 먼저 있어도 이 스크립트가 깐 자리를 먼저 쓴다 · pm2 도 그 옆
    //   (12-07 실기기 — 9e9e024 는 길의 apt Node 24 를 골라 pm2 를 못 찾고 npm -g 를 권했다)
    const envSys = k.env({ pm2, pm2OnPath: false, nodeOnPath: true, extra: { NAVFAKE_LIBATOMIC: '0' } });
    const sysNode = firstOnPath('node', envSys.PATH);
    assert.equal(sysNode, join(k.nodeOnly, 'node'), '전제: 길의 node = 시스템 node 흉내');
    assert.equal(firstOnPath('pm2', envSys.PATH), null, '전제: 길에 pm2 가 없다');
    const r4 = await runNavSh(t1.nav, ['--check', ...pa], envSys);
    const esc = (s: string) => s.replace(/[.]/g, '\\.');
    assert.match(r4.out, new RegExp(`✅ +3 Node — v\\d+\\.\\d+\\.\\d+\\(ABI \\d+\\) — ${esc(join(ownBin, 'node'))} · 이 스크립트가 깐 자리 — PATH 의 ${esc(sysNode)}\\(v\\d+\\.\\d+\\.\\d+\\)보다 먼저`), both(r4));
    assert.match(r4.out, new RegExp(`✅ +5 pm2 — .* — ${esc(join(ownBin, 'pm2'))}`), both(r4));
    assert.ok(!r4.out.includes('pm2 가 없다'), `길의 node 를 골라 pm2 를 못 찾았다:\n${r4.out}`);

    // 받은 판의 sha256 이 목록과 다르면 1 — 풀지 않는다
    const k2 = navKitSh();
    const b = await pkg('sh-node-bad');
    const t2 = shipThreeSh(b.dir, join(k2.root, 'downloads'), b.name);
    const bad = join(k2.root, 'dist');
    mkdirSync(join(bad, ver), { recursive: true });
    mkdirSync(join(bad, `latest-v${major}.x`), { recursive: true });
    writeFileSync(join(bad, ver, file), readFileSync(join(dist, ver, file)));
    writeFileSync(join(bad, `latest-v${major}.x`, 'SHASUMS256.txt'), `${'f'.repeat(64)}  ${file}\n`);
    const r2 = await runNavSh(t2.nav, ['--local'], k2.env({ nodeOnPath: false, extra: { HUB_NAV_NODE_DIST: `file://${bad}` } }));
    assert.equal(r2.code, 1, both(r2));
    assert.match(r2.out, /🔴 +3 Node — 받은 Node 의 sha256 이 목록과 다르다/);
    assert.ok(!existsSync(join(k2.root, 'opt', `node-${ver}-linux-x64`)), '다른 sha256 인데 풀었다');
  });

  test('③ 거절 · 앞 조건 — sha256 다름 2 · 다른 OS 4 · 다른 도장 폴더 3 · 다른 폴더의 허브 3 · --yes + sudo 비밀번호 4 · 인자 2', async () => {
    const k = navKitSh();
    const a = await pkg('sh-refuse');
    const at = join(k.root, 'downloads');
    const t = shipThreeSh(a.dir, at, a.name);
    const env = k.env({});
    // sha256 다름 — 풀지 않는다
    const good = readFileSync(t.sha, 'utf8');
    writeFileSync(t.sha, `${'0'.repeat(64)}  ${basename(t.tgz)}\n`);
    const r1 = await runNavSh(t.nav, [], env);
    assert.equal(r1.code, 2, both(r1));
    assert.match(r1.out, /🔴 +1 대조 — sha256 이 다르다/);
    assert.ok(!existsSync(join(at, a.name)), 'sha256 이 다른데 풀었다');
    writeFileSync(t.sha, good);
    // 모르는 인자 · --lan 과 --local
    const r2 = await runNavSh(t.nav, ['--nope'], env);
    assert.equal(r2.code, 2, both(r2));
    const r3 = await runNavSh(t.nav, ['--lan', '--local'], env);
    assert.equal(r3.code, 2, both(r3));
    // 같은 이름에 다른 도장 폴더 = 3(덮지 않음)
    mkdirSync(join(at, a.name), { recursive: true });
    writeFileSync(join(at, a.name, 'stamp.json'), '{}');
    const r4 = await runNavSh(t.nav, [], env);
    assert.equal(r4.code, 3, both(r4));
    assert.match(r4.out, /🔴 +2 풀기 — .* 가 이미 있는데 도장이 이 압축과 다르다/);
    rmSync(join(at, a.name), { recursive: true, force: true });
    // 다른 OS 꾸러미 = 4
    const w = await pkg('sh-win', { os: 'win32-x64' });
    const tw = shipThreeSh(w.dir, join(k.root, 'win'), w.name);
    const r5 = await runNavSh(tw.nav, [], env);
    assert.equal(r5.code, 4, both(r5));
    assert.match(r5.out, /🔴 +0 꾸러미 — 이 꾸러미는 win32-x64 용이다/);
    // pm2 의 허브가 다른 폴더(꾸러미 아님) = 3 · 읽기만
    const pm2 = newPm2();
    pm2.seed([{ name: 'mcp-hub', cwd: join(k.root, 'some-run-folder'), status: 'online' }]);
    const r6 = await runNavSh(t.nav, [], k.env({ pm2 }));
    assert.equal(r6.code, 3, both(r6));
    assert.match(r6.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 다른 폴더의 것이다/);
    assert.deepEqual(pm2.read().calls.filter((c) => c[0] !== 'jlist'), [], '거절인데 pm2 를 바꿨다');
    // --yes + 화면 없음 + sudo 비밀번호 = 4(libatomic1 · 사람이 돌릴 줄)
    const k3 = navKitSh();
    const c = await pkg('sh-sudo');
    const t3 = shipThreeSh(c.dir, join(k3.root, 'downloads'), c.name);
    const r7 = await runNavSh(t3.nav, ['--yes'], k3.env({ nodeOnPath: false, extra: { NAVFAKE_LIBATOMIC: '0', NAVFAKE_SUDO_NOPASS: '0', HUB_NAV_NODE_DIST: 'file:///nonexistent' } }));
    assert.equal(r7.code, 4, both(r7));
    assert.match(r7.out, /🔴 +3 Node — sudo 를 쓸 수 없다.*sudo apt-get install -y libatomic1/);
    assert.ok(!existsSync(join(k3.root, 'marks', 'apt-libatomic1')), 'sudo 가 안 되는데 깔았다');
  });

  test('④ LAN 첫 계정 · 첫 기기 코드 — 사람 화면에만 크게 · /setup 을 연다 · 로그 · 요약엔 없다 · --yes 면 화면에도 없다(파일 자리 + 터널 글) · 브라우저를 못 열면 터널 글', async () => {
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-lan');
    const at = join(k.root, 'downloads');
    const t = shipThreeSh(a.dir, at, a.name);
    // 키 자리 = 가짜 HOME 의 기본 자리 — 허브가 첫 기동 때 쓰는 두 코드 파일을 미리 둔다(가짜 pm2 는 허브를 안 띄운다)
    const keys = join(k.home, '.local', 'share', 'mcphub', 'keys');
    mkdirSync(keys, { recursive: true });
    const code = 'ABCDE-FGHJK';
    const dev = 'KMNPQ-RSTUV';
    writeFileSync(join(keys, 'setup-code.txt'), `${code}\n`);
    writeFileSync(join(keys, 'device-code.txt'), `${dev}\n`);
    const ports = await portArgs();
    const [mcp, api, ui] = [Number(ports[1]), Number(ports[3]), Number(ports[5])];
    const lp = api < 55536 ? api + 10000 : api - 10000;
    const tunnel = `ssh -L ${lp}:127.0.0.1:${api} ${userInfo().username}@<이 PC 주소> → 그 PC 브라우저 https://localhost:${lp}/setup`;
    const spaced = (c: string) => c.split('').join(' ');
    const secrets = [code, dev, spaced(code), spaced(dev), code.replace('-', ''), dev.replace('-', '')];
    // 가짜 "브라우저 열기" 가 등록을 끝낸 것처럼 setup-code.txt 를 지운다(허브가 등록 뒤 지우는 것과 같은 결과)
    const env = k.env({ pm2, extra: { HUB_NAV_TTY: '1', NAVFAKE_OPEN_DELETE: join(keys, 'setup-code.txt') } });
    // 답: 풀기 Y · LAN y · 부팅 Y · (12) Enter · (13) Enter
    const r = await runNavSh(t.nav, ports, env, '\ny\n\n\n\n');
    assert.match(r.out, /✅ +7 설치 꼴 — LAN\(0\.0\.0\.0\)/, both(r));
    assert.match(r.out, new RegExp(`➡️ +10 방화벽 — .*sudo ufw allow ${mcp},${api},${ui}/tcp`), '방화벽(ufw) 줄 = 이 허브의 세 포트');
    assert.ok(r.out.includes(spaced(code)), `첫 계정 코드를 화면에 안 보였다:\n${r.out}`);
    assert.ok(r.out.includes(spaced(dev)), '첫 기기 코드를 화면에 안 보였다');
    assert.match(r.out, /✅ +12 첫 계정 — 계정을 만들었다/);
    assert.match(r.out, /✅ +13 첫 MCP 로그인 — 사람이 끝냈다고 했다/);
    assert.deepEqual(k.calls().filter((c) => c[0] === 'open'), [['open', `https://127.0.0.1:${api}/setup`]], '/setup 을 이 PC 주소 이름(127.0.0.1)으로 연다');
    // (설치기 끝 안내에도 터널 글이 있다 — `<사용자>@` 꼴 · 내비게이터 글 = 이 사용자 이름이라 가른다)
    assert.ok(!r.out.includes(tunnel), '브라우저를 열었는데 내비게이터의 터널 글을 보였다');
    const log = readFileSync(join(at, 'install-hub.log'), 'utf8');
    for (const c of secrets) assert.ok(!log.includes(c), `로그에 코드(${c})가 있다`);
    const si = r.out.search(/➡️ +15 요약/);
    assert.ok(si >= 0, '요약 줄이 없다');
    for (const c of secrets) assert.ok(!r.out.slice(si).includes(c), `요약에 코드(${c})가 있다`);

    // --yes(에이전트) — 코드를 화면에도 안 싣는다 · 파일 자리 + 화면 없는 PC 의 터널 글 · 등록이 남았으면 ⚠️(5) · 브라우저 안 엶
    writeFileSync(join(keys, 'setup-code.txt'), `${code}\n`);
    const r2 = await runNavSh(t.nav, ['--yes', ...ports], env);
    assert.equal(r2.code, 5, both(r2));
    for (const c of secrets) assert.ok(!r2.out.includes(c), `--yes 인데 코드(${c})를 보였다:\n${r2.out}`);
    assert.match(r2.out, new RegExp(`⚠️ +12 첫 계정 — 계정이 아직 없다 — 사람이 이 PC 에서: 브라우저 https://127\\.0\\.0\\.1:${api}/setup · 일회용 코드 = .*setup-code\\.txt\\(이 화면엔 안 보인다\\)`));
    assert.ok(r2.out.includes(tunnel), `화면 없는 PC 의 터널 글이 없다(그 PC 쪽 포트 = ${lp}):\n${r2.out}`);
    assert.equal(k.calls().filter((c) => c[0] === 'open').length, 1, '--yes 인데 브라우저를 열었다');

    // 사람 화면인데 브라우저를 못 연다(화면 없는 PC — DISPLAY 없음 · 여는 도구 없음) — 코드는 보이고 터널 글 · 등록이 남았으면 ⚠️
    const r3 = await runNavSh(t.nav, ports, k.env({ pm2, extra: { HUB_NAV_TTY: '1', HUB_NAV_OPEN: '' } }));
    assert.equal(r3.code, 5, both(r3));
    assert.ok(r3.out.includes(spaced(code)), `사람 화면인데 코드를 안 보였다:\n${r3.out}`);
    assert.ok(r3.out.includes(tunnel), `브라우저를 못 열었는데 터널 글이 없다:\n${r3.out}`);
    assert.match(r3.out, /⚠️ +12 첫 계정 — 아직 등록이 끝나지 않았다/);
    assert.equal(k.calls().filter((c) => c[0] === 'open').length, 1, '여는 도구를 뺐는데 브라우저를 열었다');
  });

  test('⑤ pm2 의 허브가 옛 꾸러미 폴더인데 그 폴더가 지워졌다 = 3 — 도장 없음 · 폴더 없음을 그대로 · 옛 앱 내리기 · 지난 설정으로 다시 돌릴 줄 · 읽기만', async () => {
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-gone');
    const at = join(k.root, 'downloads');
    const t = shipThreeSh(a.dir, at, a.name);
    // 옛 꾸러미 폴더 = 새 것 옆 · 같은 이름 꼴(커밋만 다름) · 지우다 멈춘 찌꺼기(허브가 쥔 .node 만 남음 · 도장 · .env 없음)
    const old = join(at, packageName({ ...a.stamp, commit: 'abcdef0'.padEnd(40, '0') }));
    mkdirSync(join(old, 'node_modules', 'better-sqlite3', 'build', 'Release'), { recursive: true });
    writeFileSync(join(old, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'), 'x');
    const last = { HUB_HOST: '0.0.0.0', PORT_MCP: '4100', PORT_API: '4101', PORT_UI: '5200', HUB_DATA_DIR: '/srv/hub data/mcphub/data', HUB_KEYS_DIR: '/srv/hub data/mcphub/keys', LOG_DIR: '/srv/hub data/mcphub/logs' };
    pm2.seed([
      { name: 'mcp-hub', cwd: old, env: last },
      { name: 'hub-ui', cwd: old, env: { PORT_UI: '5200' } },
    ]);
    const env = k.env({ pm2 });
    const r = await runNavSh(t.nav, ['--yes'], env);
    assert.equal(r.code, 3, both(r));
    assert.match(r.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 옛 꾸러미 폴더\(.+\)의 것인데 그 폴더에 꾸러미 도장\(stamp\.json\)이 없다 — 지워졌거나 깨졌다/);
    assert.doesNotMatch(r.out, /같은 이름의 꾸러미 폴더가 아니다/, '옛 꾸러미 폴더를 "다른 폴더" 로 안내했다');
    assert.match(r.out, /➡️ +6 이미 깔렸나 — 사람이: pm2 delete hub-ui · pm2 delete mcp-hub/);
    const again = '--lan --port-mcp 4100 --port-api 4101 --port-ui 5200 --data "/srv/hub data/mcphub/data" --keys "/srv/hub data/mcphub/keys" --logs "/srv/hub data/mcphub/logs"';
    assert.ok(r.out.includes(`그다음 새 설치(pm2 가 쥔 지난 설정 그대로): bash install-hub.sh ${again}`), `지난 설정으로 다시 돌릴 줄이 없다:\n${r.out}`);
    assert.deepEqual(pm2.read().calls.filter((c) => c[0] !== 'jlist'), [], 'pm2 를 읽기 말고 불렀다');
    assert.ok(!existsSync(join(at, a.name, '.env')), '설치기를 불렀다');

    // 폴더째 없다 — 같은 안내 · 까닭만 "그 폴더가 없다"
    rmSync(old, { recursive: true, force: true });
    const r2 = await runNavSh(t.nav, ['--yes'], env);
    assert.equal(r2.code, 3, both(r2));
    assert.match(r2.out, /🔴 +6 이미 깔렸나 — pm2 의 mcp-hub 은 옛 꾸러미 폴더\(.+\)의 것인데 그 폴더가 없다 — 지워졌거나 깨졌다/);
    assert.ok(r2.out.includes(again), r2.out);
  });

  test('⑦ pm2 목록이 비었는데 저장된 목록(dump)의 허브가 옛 꾸러미 = 판 올리기(--check = ⚠️ 6 · 할 일 --upgrade-from · 읽기만) · 그 폴더에 도장이 없으면 새 설치 그대로(12-08 리뷰 I4)', async () => {
    const k = navKitSh();
    const pm2 = newPm2(); // 목록 = 빈 것(부팅 띄우기 없이 다시 켠 PC)
    const a = await pkg('sh-dump-new');
    const at = join(k.root, 'downloads');
    const t = shipThreeSh(a.dir, at, a.name);
    cpSync(a.dir, join(at, a.name), { recursive: true }); // 이미 풀었다(--check 는 풀지 않는다)
    const o = await pkg('sh-dump-old', { commit: 'abcdef0'.padEnd(40, '0') });
    writeFileSync(join(o.dir, '.env'), 'HUB_HOST=0.0.0.0\n');
    mkdirSync(join(k.root, 'pm2home'), { recursive: true });
    writeFileSync(join(k.root, 'pm2home', 'dump.pm2'), JSON.stringify([{ name: 'mcp-hub', pm_cwd: o.dir }, { name: 'hub-ui', pm_cwd: o.dir }]));
    const env = k.env({ pm2 });
    const r = await runNavSh(t.nav, ['--check'], env);
    assert.equal(r.code, 5, both(r));
    assert.match(r.out, /⚠️ +6 이미 깔렸나 — pm2 에 앱이 없다 · 저장된 pm2 목록\(dump\)의 허브는 옛 꾸러미 /, `저장된 목록을 안 봤다:\n${r.out}`);
    assert.ok(r.out.includes(`옛 꾸러미 ${o.dir}(${PKG_VERSION} · abcdef0)의 것이다`), r.out);
    assert.ok(r.out.includes(`--upgrade-from ${o.dir})`), `할 일에 판 올리기가 없다:\n${r.out}`);
    assert.match(r.out, /✅ +7 설치 꼴 — 건너뜀 — 옛 \.env 그대로\(받는 주소 0\.0\.0\.0\)/, '옛 .env 를 잇는다');
    assert.doesNotMatch(r.out, /새 설치 — pm2 에 허브가 없다/);
    assert.deepEqual(pm2.read().calls.filter((c) => c[0] !== 'jlist'), [], 'pm2 를 읽기 말고 불렀다');
    assert.ok(!existsSync(join(at, a.name, '.env')), '--check 가 설치기를 불렀다');

    // 저장된 목록의 폴더에 도장이 없다 — 옛 길(새 설치) 그대로
    rmSync(join(o.dir, 'stamp.json'));
    const r2 = await runNavSh(t.nav, ['--check'], env);
    assert.match(r2.out, /6 이미 깔렸나 — 새 설치 — pm2 에 허브가 없다 · 이 폴더에 설정이 없다/, both(r2));
  });

  test('⑥ --lang en 처음부터 — 설치기(install.cjs) 글까지 한글 0(HUB_SCRIPT_LANG 으로 넘긴다 · 셸의 ko 보다 --lang) · .env HUB_LANG=en · 끝 목록 머리', async () => {
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-lang-en');
    const at = join(k.root, 'downloads');
    const t1 = shipThreeSh(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } }); // HUB_SCRIPT_LANG=ko — --lang 이 이긴다
    assert.equal(env.HUB_SCRIPT_LANG, 'ko', '전제: 셸의 글 언어 = ko');
    const r = await runNavSh(t1.nav, ['--lang', 'en', ...(await portArgs())], env);
    assert.equal(r.code, 0, both(r));
    const HANGUL = /[ㄱ-ㆎ가-힣]/;
    assert.deepEqual(both(r).split('\n').filter((l) => HANGUL.test(l)), [], `--lang en 인데 한글 줄:\n${both(r)}`);
    assert.match(r.out, /MCP Agent Hub package install — /, '설치기 글 = en');
    assert.match(r.out, /CA fingerprint \(SHA-256\) [0-9A-F:]{95}/, '인증서 = 영어 요약(도구의 한국어 출력 대신)');
    assert.match(r.out, /✅ +9 Start at boot — Added — systemd unit pm2-.+\.service · pm2 save/);
    assert.match(r.out, /✅ +14 Check — \/health — commit ccccccc · tls · boot package/);
    assert.match(r.out, /Still to do — gathered from the steps above:\n➡️ /, `끝 목록 머리:\n${r.out}`);
    const envText = readFileSync(join(at, a.name, '.env'), 'utf8');
    assert.match(envText, /^HUB_LANG=en$/m, `허브 언어 = 설치 언어:\n${envText}`);
    assert.ok(!HANGUL.test(envText), `.env 주석이 한국어:\n${envText}`);

    // 깔린 허브의 언어(12-07 소유자 "설치 때 고른 언어") — --lang · HUB_SCRIPT_LANG 없이 로케일이 ko 여도 꾸러미 .env 의 HUB_LANG(en)을 따른다
    const envKo = k.env({ pm2, extra: { HUB_SCRIPT_LANG: '', LANG: 'ko_KR.UTF-8' } });
    const hangul = (s: string) => s.split('\n').filter((l) => HANGUL.test(l));
    const c1 = await runNavSh(t1.nav, ['--check'], envKo);
    assert.match(c1.out, /✅ +0 Package — /, `이 폴더 꾸러미 .env = en 인데:\n${c1.out}`);
    assert.deepEqual(hangul(c1.out), [], `이 폴더 꾸러미 .env = en 인데 한글:\n${c1.out}`);
    // 판 올리기 — 새 꾸러미 폴더엔 아직 .env 가 없다 → pm2 dump(PM2_HOME)가 가리키는 꾸러미 폴더(도장 있음)의 .env · dump 가 없으면 로케일
    const b = await pkg('sh-lang-next', { commit: 'e'.repeat(40) });
    const t2 = shipThreeSh(b.dir, join(k.root, 'next'), b.name);
    const c2 = await runNavSh(t2.nav, ['--check'], envKo);
    assert.match(c2.out, /✅ +0 꾸러미 — /, `pm2 dump 가 없으면 로케일(ko):\n${c2.out}`);
    mkdirSync(envKo.PM2_HOME, { recursive: true });
    writeFileSync(join(envKo.PM2_HOME, 'dump.pm2'), JSON.stringify([{ name: 'mcp-hub', pm_cwd: join(at, a.name) }, { name: 'hub-ui', pm_cwd: join(at, a.name) }]));
    const c3 = await runNavSh(t2.nav, ['--check'], envKo);
    assert.match(c3.out, /✅ +0 Package — /, `pm2 dump 의 옛 꾸러미 .env = en 인데:\n${c3.out}`);
    assert.deepEqual(hangul(c3.out), [], `pm2 dump 의 옛 꾸러미 .env = en 인데 한글:\n${c3.out}`);
  });

  test('⑧ LAN · 진짜 허브 · 서버 인증서 ↔ 이 PC 의 주소 — ✅ → 인증서에 없으면 14 ⚠️ · 남은 일 · 붙는 줄 없음 → 고치는 줄 그대로 = ✅ (12-08 실기기)', async (t) => {
    const route = await routeAddress();
    if (!route) return t.skip('기본 경로 없음 — 이 PC 의 주소를 못 잰다');
    const k = navKitSh();
    const pm2 = newPm2();
    const a = await pkg('sh-san');
    const at = join(k.root, 'downloads');
    const t1 = shipThreeSh(a.dir, at, a.name);
    const env = k.env({ pm2, extra: { FAKE_PM2_REAL: 'mcp-hub' } });
    const ports = await portArgs();
    const api = ports[3];
    const here = join(at, a.name);
    const ip = route.replace(/\./g, '\\.');
    const tool = (...args: string[]) => {
      const r = spawnSync(join(k.nodeOnly, 'node'), args, { cwd: here, env, encoding: 'utf8', timeout: 120_000 });
      assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`);
    };
    const certLine = (out: string) => out.split('\n').find((l) => / +14 확인 — 인증서 — /.test(l)) ?? '(없음)';

    // 처음 — LAN · --yes(첫 계정이 남아 5) · 설치가 만든 인증서엔 이 PC 의 주소가 있다
    const r1 = await runNavSh(t1.nav, ['--yes', '--lan', ...ports], env);
    assert.equal(r1.code, 5, both(r1));
    assert.match(certLine(r1.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r1));
    assert.match(r1.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), `붙는 줄 = 허브가 잰 이 PC 의 주소:\n${r1.out}`);

    // 주소가 바뀐 것처럼 — 서버 인증서 = 옛 주소(예시 대역) + 루프백(CA 그대로 · 12-08 = SAN 에 옛 주소만) · 다시 띄운다
    tool('tools/make-hub-tls.cjs', '--renew-server', '--loopback-only', '--ip', '192.0.2.10');
    tool('install.cjs', '--yes', '--relaunch');
    const r2 = await runNavSh(t1.nav, ['--check', ...ports], env);
    assert.equal(r2.code, 5, both(r2));
    assert.match(certLine(r2.out), new RegExp(`^⚠️ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 없다\\(주소가 바뀌었나 — DHCP\\)$`), both(r2));
    const fix = 'node tools/make-hub-tls.cjs --renew-server → node install.cjs --relaunch';
    assert.ok(r2.out.includes(`14 확인 — 인증서에 이 PC 의 주소 ${route} 넣기 — 꾸러미 폴더에서 ${fix}(CA 그대로 · 다른 PC 무변화)`), `남은 일에 고치는 줄:\n${r2.out}`);
    assert.ok(!r2.out.includes('다른 PC 를 붙이는 한 줄') && !r2.out.includes('192.0.2.10:'), `인증서의 옛 주소로 붙는 줄을 냈다(12-08):\n${r2.out}`);
    assert.ok(r2.out.includes(`다른 PC: 붙이는 줄을 내지 않는다 — 인증서에 이 PC 의 주소 ${route} 가 없다(위 14 인증서 ⚠️ 먼저)`), r2.out);

    // 남은 일의 고치는 줄 그대로(꾸러미 폴더에서) → ✅ · 붙는 줄이 돌아온다
    tool('tools/make-hub-tls.cjs', '--renew-server');
    tool('install.cjs', '--yes', '--relaunch');
    const r3 = await runNavSh(t1.nav, ['--check', ...ports], env);
    assert.match(certLine(r3.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r3));
    assert.match(r3.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), r3.out);

    // SAN 의 첫 LAN 주소가 이 PC 의 주소가 아닐 때(가상 어댑터 · 옛 주소가 앞) — 붙는 줄은 허브가 잰 주소로(SAN 첫 주소가 아니라)
    tool('tools/make-hub-tls.cjs', '--renew-server', '--loopback-only', '--ip', `192.0.2.10,${route}`);
    tool('install.cjs', '--yes', '--relaunch');
    const r4 = await runNavSh(t1.nav, ['--check', ...ports], env);
    assert.match(certLine(r4.out), new RegExp(`^✅ +14 확인 — 인증서 — 이 PC 의 주소 ${ip} 가 서버 인증서에 있다$`), both(r4));
    assert.match(r4.out, new RegExp(`bash · zsh: curl -fsS http://${ip}:${api}/scripts/setup-hub-tls\\.sh `), r4.out);
    assert.ok(!r4.out.includes('192.0.2.10:'), `붙는 줄이 SAN 의 첫 주소(이 PC 아님)를 썼다:\n${r4.out}`);
  });
});
