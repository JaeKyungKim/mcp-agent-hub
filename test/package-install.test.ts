// 설치 꾸러미의 설치 · pm2 설정(ADR-005 #3171 ③ · scripts/package/install.cjs · scripts/package/ecosystem.config.js)
//   ① 첫 설치(--skip-pm2) — .env · DB 표(tools/apply-sql.cjs · 원장 모두) · 인증서(tools/make-hub-tls.cjs · 127.0.0.1 만) · 자리 폴더
//   ② 다시 돌림 — 모두 그대로(.env · DB · 인증서 바이트) · 손으로 넣은 .env 칸은 남긴다
//   ③ 거절 — 꾸러미 파일이 도장과 다름 2 · Node ABI(옛 도장) 4 · 지원 목록 밖 4(12-05) · 키가 자료 안 · 자리가 꾸러미 안 3 · 모르는 인자 2
//   ④ openssl 없음 = 4 · 아무것도 안 썼다(.env · 자리 폴더 0) — Git for Windows 를 가리킨다
//   ⑤ 이미 있는 DB 에 안 들어간 SQL = 3(--upgrade-from 을 가리킨다 · 옛 폴더가 없을 때의 손 절차 = pm2 delete) · 원장 없는 DB = 3 · 셸의 DB_PATH 가 도구에 새지 않는다
//      (판 올리기 자체 = test/package-upgrade.test.ts)
//   ⑥ pm2(가짜 · PATH 맨 앞 · 진짜 pm2 없음): 첫 설치(데몬 띄움 줄이 jlist 앞에 — 12-05) = jlist → start 허브 → 포트 → start 대시보드 → 포트 → save ·
//      그대로 다시 = jlist 만 · .env 가 바뀌면 delete + start + save(restart 아님) · 다른 폴더의 앱 = 3(jlist 말고 아무것도 안 부른다) ·
//      띄울 포트에서 무엇이 받음 = 3 · pm2 없음 = 4(앞 단계는 끝냈다) · 앱의 node = 설치기의 node 실제 자리(pm2 를 부른 node 가 달라도 · 12-01)
//   ⑦ 꾸러미 ecosystem.config.js — 앱 둘(start.cjs · ui-server.cjs) · 허브에 자리 셋(HUB_DATA_DIR · HUB_KEYS_DIR · LOG_DIR) · 로그 = LOG_DIR ·
//      .env 없음 · 자리 규칙 어긋남 = 던진다(pm2 가 거절) · interpreter = 링크를 푼 실제 자리(HUB_INSTALL_NODE › 이 node · fnm 임시 링크 · 12-01)
//   ⑧ 끝 안내 — 127.0.0.1(로그인 꺼짐)이면 첫 계정(/setup — 404) 줄 대신 "로그인 꺼짐" · LAN 이면 첫 계정 · 설정 스크립트 · 방화벽(11-26 메인 손 확인)
//      · 계정 수(0 = 첫 계정 · 있으면 "이미 있다" · 모름) · 로그온 띄우기(Run 키 이름 · 없음 · 모름)마다 다른 줄(12-02 실기기 판 올리기)
//   ⑨ 끝 안내 = 지금 상태 — Run 키 규칙이 내비게이터 9 와 같다 · reg 출력 · HUB_NAV_RUN_FILE · 실제 설치(--lan)가 DB 의 계정 수 · Run 키(Windows) ·
//      systemd 단위(Linux · HUB_NAV_SYSTEMD_FILE)를 읽는다 · bootUnit(파일 · systemctl 답 · 모름)
//   ⑧ Linux 끝 안내(12-05 · #3452 P7) — 부팅 = pm2 startup 의 systemd 단위 · ufw · 화면 없는 PC 의 SSH 터널 · Windows 글(Run 키 · node.exe · 메모리 상한) 없음
//      (12-02: 계정이 있는데 "첫 계정 · 0 인 동안" · Run 키가 있는데 "로그온 띄우기는 따로"를 냈다)
//   ⑩ 글 언어(12-05 · 1c · #3466 P3) — en 첫 설치 = 한글 0 · .env HUB_LANG=en + 영어 주석 · CA 지문 = ca.pem · 다른 언어로 다시 돌려도 .env 바이트 그대로 ·
//      셸이 안 고르면 .env 의 HUB_LANG · --lang 이 글도 · HUB_SCRIPT_LANG 이 이긴다 · 거절 · 끝 안내도 en
//   ⑪ 12-08 리뷰 — 셸 env 걷기(I1: 설치기의 pm2 start · 손으로 pm2 start = 꾸러미 ecosystem 의 filter_env — 가짜 pm2 가 진짜 pm2 처럼 합친다) ·
//      자리 권한(I2: POSIX 면 자리 셋 0700 · TLS 개인 키 0600 · 헐거운 옛 폴더는 좁힌다) · WSL 의 /mnt(I3: Windows pm2 shim 을 안 잡는다)
// 글 언어는 ko 로 고정한다(자식 = package-kit childEnv · 이 프로세스에서 부르는 함수 = 아래 setLang) — 영어 PC 의 러너에서도 같은 글
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { nodeInfo } from '../scripts/build-package';
import { childEnv, cleanupKit, fakePm2, freePort, miniPackage, oldNode, restamp, type FakePm2 } from './package-kit';

const L = createRequire(__filename)('../scripts/package/start.cjs') as { setLang: (l: string) => void };
L.setLang('ko'); // 이 프로세스에서 부르는 finishNotes 등 — install.cjs 가 같은 start.cjs 를 쓴다
// 이 프로세스가 싣는 다른 사본(작은 꾸러미의 ecosystem.config.js → 그 폴더의 start.cjs)도 — setLang 은 그 사본에 안 닿는다(12-05 WSL: 표시 언어 en 이면 영어 글)
process.env.HUB_SCRIPT_LANG = 'ko';

let work = '';
before(() => {
  work = mkdtempSync(join(tmpdir(), 'package-install-test-'));
});
after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  cleanupKit();
});

/** 자리 셋(꾸러미 밖 · 시험 임시 자리) */
const places = (tag: string) => ({ data: join(work, `${tag}-data`), keys: join(work, `${tag}-keys`), logs: join(work, `${tag}-logs`) });
/**
 * 자식 env — PATH 를 주면 **그것 하나만** 남긴다. ⛔ Windows 의 process.env 를 펼치면 원래 `Path` 칸이 따로 남아 내가 준 `PATH` 와 둘이 된다 —
 * 그러면 자식이 원래 Path(진짜 pm2 가 있는 npm 전역 폴더)를 볼 수 있다. 진짜 pm2 는 이 PC 의 라이브 데몬이다(PM2_HOME 으로도 못 뗀다).
 */
function testEnv(extra: Record<string, string>): Record<string, string> {
  const e = childEnv(extra);
  if (extra.PATH !== undefined) for (const k of Object.keys(e)) if (k.toLowerCase() === 'path' && k !== 'PATH') delete e[k];
  return e;
}
const install = (dir: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [join(dir, 'install.cjs'), ...args], { cwd: dir, env: testEnv(env), encoding: 'utf8', windowsHide: true, timeout: 120_000 });
const placeArgs = (p: ReturnType<typeof places>) => ['--data', p.data, '--keys', p.keys, '--logs', p.logs];
async function ports() {
  return { mcp: String(await freePort()), api: String(await freePort()), ui: String(await freePort()) };
}
const portArgs = (p: { mcp: string; api: string; ui: string }) => ['--port-mcp', p.mcp, '--port-api', p.api, '--port-ui', p.ui];
const mtime = (f: string) => statSync(f).mtimeMs;
const NODE_EXE = process.platform === 'win32' ? 'node.exe' : 'node';

describe('① ② 첫 설치 · 다시 돌림', () => {
  test('① .env · DB 표 · 인증서 · 자리 폴더 → ② 다시 돌려도 그대로 · 손으로 넣은 칸은 남긴다', async () => {
    const { dir } = await miniPackage('first');
    const p = places('first');
    const pt = await ports();
    const r = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p), ...portArgs(pt)]);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    const fwd = (x: string) => x.replace(/\\/g, '/');
    for (const line of [`HUB_DATA_DIR=${fwd(p.data)}`, `HUB_KEYS_DIR=${fwd(p.keys)}`, `LOG_DIR=${fwd(p.logs)}`, 'HUB_HOST=127.0.0.1', `PORT_API=${pt.api}`, `PORT_UI=${pt.ui}`, 'HUB_LANG=ko'])
      assert.ok(env.split('\n').includes(line), `.env 에 ${line} 이 없다:\n${env}`); // HUB_LANG = 첫 설치의 글 언어(childEnv = ko · 12-05 1c)
    assert.ok(!/HUB_TOKEN|DB_PATH/.test(env), 'HUB_TOKEN · DB_PATH 는 쓰지 않는다');
    for (const d of [p.data, p.keys, p.logs]) assert.ok(statSync(d).isDirectory(), d);
    const db = new Database(join(p.data, 'hub.db'), { readonly: true });
    const done = (db.prepare('select name from _migrations').all() as { name: string }[]).map((x) => x.name).sort();
    const tables = (db.prepare("select count(*) n from sqlite_master where type='table'").get() as { n: number }).n;
    db.close();
    const want = readdirSync(join(dir, 'drizzle')).filter((f) => f.endsWith('.sql')).map((f) => f.replace(/\.sql$/, '')).sort();
    assert.deepEqual(done, want, '원장 = 꾸러미의 drizzle 모두');
    assert.ok(tables > 10, `표 ${tables}`);
    for (const f of ['ca.pem', 'ca.key', 'hub.pem', 'hub.key', 'ca.crl']) assert.ok(existsSync(join(p.data, 'tls', f)), `인증서 ${f}`);
    // 12-08 리뷰 I2 — POSIX 면 자리 셋 · tls 폴더 = 이 사용자만(0700) · 개인 키 0600(umask 022 아래에서도 — 내비게이터 sh · systemd 의 pm2)
    if (process.platform !== 'win32') {
      for (const d of [p.data, p.keys, p.logs, join(p.data, 'tls')]) assert.equal(statSync(d).mode & 0o777, 0o700, `${d} 권한`);
      for (const f of ['ca.key', 'hub.key']) assert.equal(statSync(join(p.data, 'tls', f)).mode & 0o777, 0o600, `${f} 권한`);
    }
    const { X509Certificate } = await import('node:crypto');
    const san = new X509Certificate(readFileSync(join(p.data, 'tls', 'hub.pem'))).subjectAltName ?? '';
    assert.equal(san, 'IP Address:127.0.0.1, DNS:localhost', '127.0.0.1 이면 --loopback-only');
    assert.match(r.stdout, /③ DB 표 — 만들었다/);
    assert.match(r.stdout, /④ 인증서 — 만든다/);
    assert.match(r.stdout, /⑤ pm2 — 건너뜀/);
    // 127.0.0.1 = 로그인 꺼짐(src/auth/mode.ts) → /setup 은 404 — 첫 계정 줄을 내지 않는다(11-26 메인 손 확인 · 끝 안내 줄은 아래 ⑧)
    assert.match(r.stdout, /로그인: 이 PC 안에서만 받는 설치/);
    assert.ok(!r.stdout.includes('/setup ·'), `--local 인데 첫 계정(/setup) 줄을 냈다:\n${r.stdout}`);
    assert.ok(!existsSync(join(dir, 'hub.db')) && !existsSync(join(dir, 'tls')), '꾸러미 폴더에 자료가 생겼다');

    // ② 다시 — 손으로 칸 하나 더한 뒤
    appendFileSync(join(dir, '.env'), 'HUB_TRUSTED_PROXIES=127.0.0.1\n');
    const before2 = { env: readFileSync(join(dir, '.env'), 'utf8'), db: mtime(join(p.data, 'hub.db')), ca: readFileSync(join(p.data, 'tls', 'ca.pem')) };
    const r2 = install(dir, ['--yes', '--skip-pm2']);
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    assert.match(r2.stdout, /③ DB 표 — 그대로/);
    assert.match(r2.stdout, /④ 인증서 — 그대로/);
    assert.equal(mtime(join(p.data, 'hub.db')), before2.db, 'DB 를 건드렸다');
    assert.ok(readFileSync(join(p.data, 'tls', 'ca.pem')).equals(before2.ca), 'CA 를 새로 만들었다(클라이언트가 다시 받아야 한다)');
    const env2 = readFileSync(join(dir, '.env'), 'utf8');
    assert.ok(env2.includes('HUB_TRUSTED_PROXIES=127.0.0.1'), '손으로 넣은 칸을 지웠다');
    assert.ok(env2.includes(`PORT_API=${pt.api}`), '지난 .env 의 값을 기본으로');
    const r3 = install(dir, ['--yes', '--skip-pm2']);
    assert.match(r3.stdout, /② 환경 파일 — 그대로/, '세 번째는 .env 도 그대로');
  });
});

describe('③ 거절', () => {
  test('③ 도장과 다른 파일 2 · Node ABI 4 · 지원 목록 밖 4 · 키가 자료 안 3 · 자리가 꾸러미 안 3 · 모르는 인자 2 — 거절이면 .env 를 안 쓴다', async () => {
    const { dir } = await miniPackage('refuse');
    const p = places('refuse');
    const base = ['--yes', '--skip-pm2'];
    const cases: [string, () => void, string[], number, RegExp][] = [
      ['키가 자료 안', () => {}, [...base, '--data', p.data, '--keys', join(p.data, 'keys'), '--logs', p.logs], 3, /키 자리.*다른 자리/],
      ['자료가 꾸러미 안', () => {}, [...base, '--data', join(dir, 'data'), '--keys', p.keys, '--logs', p.logs], 3, /HUB_DATA_DIR 가 꾸러미 폴더 안/],
      ['로그가 키 안', () => {}, [...base, '--data', p.data, '--keys', p.keys, '--logs', join(p.keys, 'logs')], 3, /로그 자리/],
      ['모르는 인자', () => {}, ['--nope'], 2, /모르는 인자/],
      ['포트 글자', () => {}, ['--port-api', 'x'], 2, /1 ~ 65535/],
      ['파일이 도장과 다름', () => appendFileSync(join(dir, 'tools', 'apply-sql.cjs'), '\n// 바꿈\n'), [...base, ...placeArgs(p)], 2, /tools\/apply-sql\.cjs — 내용이 도장과 다르다/],
      ['Node ABI(옛 도장)', () => restamp(dir, { node: oldNode({ version: 'v99.0.0', major: 99, abi: '1', napi: '1' }) }), [...base, ...placeArgs(p)], 4, /Node v99\.0\.0\(ABI 1\).*fnm exec --using=99 node install\.cjs --yes --skip-pm2 --data /], // 손으로 돌린 설치 — 그 큰 판으로 같은 명령(12-03)
      ['Node 판(지원 목록 밖)', () => restamp(dir, { node: { ...nodeInfo(), supported: [98, 99] } }), [...base, ...placeArgs(p)], 4, /Node 98\.x · 99\.x 에서 돈다.*fnm exec --using=99 node install\.cjs --yes --skip-pm2 --data .* · 98\.x 면 --using=98 · nvm 이면 nvm use 99 뒤 /], // 12-05 지원 목록
    ];
    for (const [name, prep, args, code, re] of cases) {
      prep();
      const r = install(dir, args);
      assert.equal(r.status, code, `${name}: ${r.stdout}\n${r.stderr}`);
      assert.match(r.stderr, re, name);
      assert.ok(!existsSync(join(dir, '.env')), `${name} — 거절인데 .env 를 썼다`);
    }
  });
});

describe('④ openssl 없음', () => {
  test('④ 인증서가 없고 openssl 도 없으면 4 — 아무것도 쓰기 전에(.env · 자리 폴더 0) · Git for Windows 를 가리킨다', async () => {
    const { dir } = await miniPackage('no-openssl');
    // 가짜 make-hub-tls — --check-openssl 이면 "없다"(2) · 그 밖은 표시를 남긴다 · 도장은 다시 쓴다(진짜 빌드와 같은 함수)
    const mark = join(work, 'tls-called.txt');
    writeFileSync(join(dir, 'tools', 'make-hub-tls.cjs'), `if (process.argv.includes('--check-openssl')) process.exit(2);\nrequire('fs').writeFileSync(${JSON.stringify(mark)}, 'x');\n`);
    restamp(dir);
    const p = places('no-openssl');
    const r = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p)]);
    assert.equal(r.status, 4, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /openssl 이 없다.*Git for Windows.*아직 아무것도 쓰지 않았다/);
    assert.ok(!existsSync(join(dir, '.env')) && !existsSync(p.data) && !existsSync(p.keys) && !existsSync(mark), '앞 조건이 없는데 무언가 썼다');
  });
});

describe('⑤ 이미 있는 DB', () => {
  test('⑤ 안 들어간 SQL = 3(--upgrade-from · 손 절차) · 원장 없는 DB = 3 · 셸의 DB_PATH 가 도구에 새지 않는다', async () => {
    const { dir } = await miniPackage('db');
    const p = places('db');
    const decoy = join(work, 'decoy', 'hub.db');
    const r = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p)], { DB_PATH: decoy, HUB_DATA_DIR: join(work, 'decoy') });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.ok(!existsSync(decoy), '셸의 DB_PATH 로 표를 깔았다(다른 허브의 DB)');
    assert.ok(existsSync(join(p.data, 'hub.db')));
    writeFileSync(join(dir, 'drizzle', '9999_next.sql'), 'CREATE TABLE IF NOT EXISTS next_t (x INTEGER);\n');
    restamp(dir);
    const before = mtime(join(p.data, 'hub.db'));
    const r2 = install(dir, ['--yes', '--skip-pm2']);
    assert.equal(r2.status, 3, `${r2.stdout}\n${r2.stderr}`);
    assert.match(r2.stderr, /아직 안 들어간 SQL 1개\(9999_next\.sql\).*node install\.cjs --upgrade-from <옛 꾸러미 폴더>.*pm2 delete hub-ui · pm2 delete mcp-hub.*backup-db\.cjs.*apply-sql\.cjs/);
    assert.equal(mtime(join(p.data, 'hub.db')), before, '판 올리기를 몰래 했다');
    const raw = join(work, 'raw-data');
    mkdirSync(raw, { recursive: true });
    const rawDb = new Database(join(raw, 'hub.db'));
    rawDb.exec('create table t (x int)');
    rawDb.close();
    const r3 = install(dir, ['--yes', '--skip-pm2', '--data', raw]);
    assert.equal(r3.status, 3, `${r3.stdout}\n${r3.stderr}`);
    assert.match(r3.stderr, /원장\(_migrations\)이 없다/);
  });
});

describe('⑥ pm2(가짜)', () => {
  let pm2: FakePm2 | undefined;
  let blocker: Server | undefined;
  after(() => {
    pm2?.killAll();
    blocker?.close();
  });

  test('⑥ 시험 전제 — 자식 env 의 길(PATH)은 하나 · 거기서 찾는 pm2 는 가짜뿐(진짜 pm2 = 라이브 데몬)', async () => {
    pm2 = fakePm2();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { onPath } = require('../scripts/package/install.cjs') as { onPath: (n: string, env: Record<string, string>) => string | null };
    const e = testEnv({ PATH: pm2.PATH, FAKE_PM2_STATE: pm2.state });
    assert.deepEqual(Object.keys(e).filter((k) => k.toLowerCase() === 'path'), ['PATH'], '길 칸이 둘이다(원래 Path 가 남았다)');
    assert.equal(onPath('pm2', e), join(pm2.bin, process.platform === 'win32' ? 'pm2.cmd' : 'pm2'));
    const noFake = { PATH: e.PATH.split(process.platform === 'win32' ? ';' : ':').slice(1).join(process.platform === 'win32' ? ';' : ':') };
    assert.equal(onPath('pm2', noFake), null, '가짜를 뺀 길에 진짜 pm2 가 있다 — 이 시험을 돌리면 안 된다');
  });

  test('⑥ 첫 설치 → 그대로 다시 → .env 바뀜 → 다른 폴더 · 포트 · pm2 없음', async () => {
    pm2 ??= fakePm2();
    const { dir } = await miniPackage('pm2');
    const p = places('pm2');
    const pt = await ports();
    // FAKE_PM2_EXEC — pm2 를 부른 node 가 설치기와 다른 자리(없는 자리)인 것 흉내 · 앱의 node 는 그래도 설치기의 것이어야 한다
    // 로그온(부팅) 띄우기 = 이 파일(내비게이터 · 시험의 자리 — 이 PC 의 진짜 Run 키 · systemctl 을 안 읽게) · Windows = Run 키 · Linux = systemd 단위
    const runFile = join(work, 'pm2-run.json');
    writeFileSync(runFile, JSON.stringify({ 'MCPHub-pm2-resurrect': `"powershell.exe" -NoProfile -Command "& 'C:\\x\\pm2.cmd' resurrect"` }));
    const unitFile = join(work, 'pm2-systemd.json');
    const unit = (require('../scripts/package/install.cjs') as { bootUnitName: () => string }).bootUnitName(); // eslint-disable-line @typescript-eslint/no-require-imports
    writeFileSync(unitFile, JSON.stringify({ [unit]: 'enabled' }));
    const env = { PATH: pm2.PATH, FAKE_PM2_STATE: pm2.state, FAKE_PM2_EXEC: join(work, 'cli-node', NODE_EXE), HUB_NAV_RUN_FILE: runFile, HUB_NAV_SYSTEMD_FILE: unitFile };
    // 전제를 여기서도 본다(앞 시험이 빨개도 이 시험은 돈다) — 진짜 pm2 에 닿을 수 있으면 아무것도 부르기 전에 멈춘다
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { onPath } = require('../scripts/package/install.cjs') as { onPath: (n: string, env: Record<string, string>) => string | null };
    const sep = process.platform === 'win32' ? ';' : ':';
    assert.equal(onPath('pm2', testEnv(env)), join(pm2.bin, process.platform === 'win32' ? 'pm2.cmd' : 'pm2'), '자식이 찾는 pm2 가 가짜가 아니다');
    assert.equal(onPath('pm2', { PATH: pm2.PATH.split(sep).slice(1).join(sep) }), null, '가짜를 뺀 길에 진짜 pm2 가 있다');
    const calls = () => pm2!.read().calls.map((c) => c.join(' '));
    const eco = join(dir, 'ecosystem.config.js');

    // 첫 설치 = 데몬이 없던 PC 의 첫 pm2 명령(jlist 앞에 데몬 띄움 줄 — 12-05 WSL 에서 "JSON 아님"으로 멈췄다)
    //   셸에 다른 허브의 DB · 평문 · 동작 값이 있다(12-08 리뷰 I1 — 전엔 pm2 start 가 셸 env 째 넘겨 앱 env 아래에 깔리고 dump 에 남았다)
    //   db_path = 소문자 — pm2 의 filter_env 는 대소문자를 가린다(꾸러미 ecosystem 만으로는 샌다) · Windows 의 env 는 안 가린다(허브가 DB_PATH 로 읽는다)
    //   → 설치기가 대소문자 없이 걷어야 한다
    const shellJunk = { db_path: join(work, 'pm2-decoy.db'), HUB_TLS: 'off', MCP_BODY_LIMIT: '1', FEATURE_GUIDE_REPOS: '{}' };
    const r = install(dir, ['--yes', ...placeArgs(p), ...portArgs(pt), '--wait-secs', '20'], { ...env, FAKE_PM2_BANNER: '1', ...shellJunk });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.deepEqual(calls(), ['jlist', `start ${eco} --only mcp-hub`, `start ${eco} --only hub-ui`, 'save'], '허브 → 대시보드 → save');
    for (const a of pm2.read().apps)
      for (const k of Object.keys(a.full ?? {})) assert.ok(!/^(DB_PATH|HUB_TLS|MCP_BODY_LIMIT|FEATURE_GUIDE_REPOS|HUB_INSTALL_NODE)$/i.test(k), `${a.name} 이 받는 env 에 셸의 ${k} 가 샜다`);
    assert.equal(pm2.read().apps.find((a) => a.name === 'mcp-hub')!.full?.HUB_DATA_DIR, p.data.replace(/\\/g, '/'), '허브의 자료 자리 = .env');
    assert.ok(!existsSync(shellJunk.db_path), '셸의 DB_PATH 에 DB 가 생겼다');
    assert.deepEqual(pm2.read().saved, ['mcp-hub', 'hub-ui']);
    const hub = pm2.read().apps.find((a) => a.name === 'mcp-hub')!;
    assert.equal(hub.env.HUB_KEYS_DIR, p.keys.replace(/\\/g, '/'), 'pm2 가 허브에 키 자리를 넘긴다');
    // 앱의 node = 설치기의 node(도장의 ABI 를 본 것)의 실제 자리 — pm2 를 부른 node 가 아니다(12-01 ④ 실기기 · fnm 임시 링크)
    for (const a of pm2.read().apps) assert.equal(a.interpreter, realpathSync.native(process.execPath), `${a.name} 의 node 가 설치기의 node 가 아니다`);
    assert.match(r.stdout, /mcp-hub 떴다/);
    if (process.platform === 'win32') assert.match(r.stdout, /로그온: 사용자 Run 키 MCPHub-pm2-resurrect 가 pm2 resurrect 를 건다/);
    else assert.ok(r.stdout.includes(`부팅: systemd 단위 ${unit} 가 pm2 resurrect 를 건다`), `systemd 단위가 켜졌는데:\n${r.stdout}`);
    assert.ok(!r.stdout.includes('로그온 때 띄우기는 따로') && !r.stdout.includes('부팅 때 띄우기'), `띄우기가 있는데 "따로 건다" · "없다":\n${r.stdout}`);

    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const r2 = install(dir, ['--yes'], env);
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    assert.deepEqual(calls(), ['jlist'], '바뀐 것이 없으면 그대로(save 도 안 한다)');

    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const ui2 = String(await freePort());
    const r3 = install(dir, ['--yes', '--port-ui', ui2, '--wait-secs', '20'], env);
    assert.equal(r3.status, 0, `${r3.stdout}\n${r3.stderr}`);
    assert.deepEqual(calls(), ['jlist', 'delete hub-ui', 'delete mcp-hub', `start ${eco} --only mcp-hub`, `start ${eco} --only hub-ui`, 'save'], '.env 가 바뀌면 delete + start(restart 아님) + save');
    assert.ok(!calls().some((c) => c.startsWith('restart')), 'pm2 restart 를 불렀다');

    // 다른 폴더의 허브 — 이 PC 의 라이브 같은 것 — 은 덮지 않는다
    pm2.killAll();
    pm2.seed([{ name: 'mcp-hub', cwd: join(work, 'someone-else') }]);
    const r4 = install(dir, ['--yes'], env);
    assert.equal(r4.status, 3, `${r4.stdout}\n${r4.stderr}`);
    assert.match(r4.stderr, /다른 폴더의 것이다/);
    assert.deepEqual(calls(), ['jlist'], '다른 폴더의 앱이 있으면 jlist 말고 아무것도 안 부른다');

    // 띄울 포트에서 무엇이 받는다
    pm2.seed([]);
    blocker = createServer().listen(Number(pt.api), '127.0.0.1');
    await new Promise((ok) => blocker!.once('listening', ok));
    const r5 = install(dir, ['--yes', '--relaunch'], env);
    assert.equal(r5.status, 3, `${r5.stdout}\n${r5.stderr}`);
    assert.match(r5.stderr, new RegExp(`포트 ${pt.api} 에서 무엇이 받고 있다`));
    assert.ok(!calls().some((c) => c.startsWith('start')), '포트가 차 있는데 띄웠다');
    blocker.close();

    // pm2 없음 — 앞 단계는 끝냈다
    const r6 = install(dir, ['--yes'], { PATH: pm2.PATH.split(sep).slice(1).join(sep) });
    assert.equal(r6.status, 4, `${r6.stdout}\n${r6.stderr}`);
    assert.match(r6.stderr, /pm2 가 없다 — npm install -g pm2/);
    assert.match(r6.stdout, /④ 인증서 — 그대로/);
  });

  test('⑥ pm2 jlist 읽기(parseJlist) — 데몬 띄움 줄이 앞에 · CRLF · 여러 줄 JSON · 빈 목록 = 읽는다 · 그 줄뿐 · 깨짐 · 배열 아님 = null(12-05 WSL)', () => {
    const { parseJlist } = createRequire(__filename)('../scripts/package/install.cjs') as { parseJlist: (out: string) => unknown[] | null };
    const banner = '[PM2] Spawning PM2 daemon with pm2_home=/h/.pm2\n[PM2] PM2 Successfully daemonized\n';
    assert.deepEqual(parseJlist(`${banner}[{"name":"mcp-hub"}]\n`), [{ name: 'mcp-hub' }], '첫 pm2 명령(데몬 띄움 줄도 [ 로 시작한다)');
    assert.deepEqual(parseJlist('[PM2] x\r\n[{"name":"hub-ui"}]\r\n'), [{ name: 'hub-ui' }], 'CRLF');
    assert.deepEqual(parseJlist('[\n  {"name":"a"}\n]\n'), [{ name: 'a' }], '여러 줄 JSON');
    assert.deepEqual(parseJlist('[]'), []);
    for (const bad of [banner, 'oops', '', '{"name":"a"}']) assert.equal(parseJlist(bad), null, JSON.stringify(bad));
  });
});

describe('⑦ 꾸러미 ecosystem.config.js', () => {
  test('⑦ 앱 둘 · 허브에 자리 셋 · 로그 = LOG_DIR · .env 없음 · 자리 규칙 어긋남 = 던진다', async () => {
    const { dir } = await miniPackage('eco');
    const load = () => {
      const f = join(dir, 'ecosystem.config.js');
      delete require.cache[require.resolve(f)];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(f) as { apps: { name: string; script: string; interpreter: string; cwd: string; env: Record<string, string>; out_file: string; error_file: string }[] };
    };
    assert.throws(load, /\.env 가 없다 — 먼저 이 폴더에서 node install\.cjs/);
    const p = places('eco');
    writeFileSync(join(dir, '.env'), `HUB_DATA_DIR=${p.data}\nHUB_KEYS_DIR=${p.keys}\nLOG_DIR=${p.logs}\nHUB_HOST=0.0.0.0\nPORT_API=4291\nHUB_LANG=en\nHUB_TOKEN=nope\n`);
    const c = load();
    assert.deepEqual(c.apps.map((a) => [a.name, a.script, a.cwd]), [['mcp-hub', './start.cjs', dir], ['hub-ui', './ui-server.cjs', dir]]);
    const [hub, ui] = c.apps;
    assert.deepEqual(
      { d: hub.env.HUB_DATA_DIR, k: hub.env.HUB_KEYS_DIR, l: hub.env.LOG_DIR, h: hub.env.HUB_HOST, a: hub.env.PORT_API, m: hub.env.PORT_MCP, lang: hub.env.HUB_LANG },
      { d: p.data, k: p.keys, l: p.logs, h: '0.0.0.0', a: '4291', m: '4000', lang: 'en' },
    );
    assert.equal(hub.env.HUB_TOKEN, undefined, 'HUB_TOKEN 은 넘기지 않는다(허브가 읽지 않는다)');
    assert.deepEqual({ d: ui.env.HUB_DATA_DIR, h: ui.env.HUB_HOST, a: ui.env.PORT_API, u: ui.env.PORT_UI }, { d: p.data, h: '0.0.0.0', a: '4291', u: '5173' });
    assert.equal(ui.env.HUB_KEYS_DIR, undefined, '대시보드 서버는 키를 안 본다');
    for (const a of c.apps) assert.ok(a.out_file.startsWith(p.logs) && a.error_file.startsWith(p.logs), `${a.name} 로그 = LOG_DIR`);
    // 앱의 node — 설치기가 준 자리가 없으면(손으로 pm2 start) 설정을 읽는 이 node · 주면 그 자리 · 둘 다 링크를 푼다(fnm 임시 링크 · 12-01 ④ 실기기)
    assert.equal(process.env.HUB_INSTALL_NODE, undefined, '시험 전제 — 셸에 HUB_INSTALL_NODE 가 없다');
    for (const a of c.apps) assert.equal(a.interpreter, realpathSync.native(process.execPath), `${a.name} — HUB_INSTALL_NODE 가 없으면 이 node`);
    // 링크는 시험이 만든 빈 폴더로만(⛔ node 설치 폴더로 링크를 걸지 않는다 — 지우기가 따라 들어가면 원본이 지워진다) · 자리만 보고 실행하지 않는다
    const realDir = join(work, 'eco-node-real');
    mkdirSync(realDir, { recursive: true });
    writeFileSync(join(realDir, NODE_EXE), '');
    const link = join(work, 'eco-node-link');
    symlinkSync(realDir, link, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      process.env.HUB_INSTALL_NODE = join(link, NODE_EXE);
      for (const a of load().apps) assert.equal(a.interpreter, realpathSync.native(join(realDir, NODE_EXE)), `${a.name} — 링크(셸마다 바뀌는 자리)를 그대로 적었다`);
    } finally {
      delete process.env.HUB_INSTALL_NODE;
      if (process.platform === 'win32') rmdirSync(link);
      else unlinkSync(link);
    }
    writeFileSync(join(dir, '.env'), `HUB_DATA_DIR=${p.data}\nHUB_KEYS_DIR=${join(p.data, 'k')}\nLOG_DIR=${p.logs}\n`);
    assert.throws(load, /다른 자리/);
    writeFileSync(join(dir, '.env'), `HUB_DATA_DIR=${p.data}\nHUB_KEYS_DIR=${p.keys}\n`);
    assert.throws(load, /LOG_DIR 가 없다/);
  });
});

describe('⑪ 12-08 리뷰 — 셸 env 걷기(I1) · 자리 권한(I2) · WSL 의 /mnt(I3)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const I = require('../scripts/package/install.cjs') as {
    toolEnv: (v: Record<string, string>, base?: Record<string, string>) => Record<string, string>;
    ownOnly: (d: string, platform?: string) => boolean;
    pathDirs: (e: Record<string, string>, platform: string, wsl?: boolean) => string[];
    isWsl: (e: Record<string, string>, platform: string) => boolean;
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { SHELL_DROP } = require('../scripts/package/start.cjs') as { SHELL_DROP: readonly string[] };

  test('⑪ I1 toolEnv — 셸의 허브 자리 · 동작 값(SHELL_DROP)을 대소문자 없이 걷고 .env 값만 · 빈 값은 안 넣는다 · 그 밖 칸은 그대로', () => {
    const base = { PATH: '/usr/bin', DB_PATH: '/x/hub.db', db_path: '/y/hub.db', HUB_TLS: 'off', MCP_BODY_LIMIT: '1', FEATURE_GUIDE_REPOS: '{}', NODE_OPTIONS: '--inspect', PORT_API: '1', LOG_DIR: '/l', KEEP: 'k' };
    assert.deepEqual(I.toolEnv({ HUB_DATA_DIR: '/d', LOG_DIR: '' }, base), { PATH: '/usr/bin', KEEP: 'k', HUB_DATA_DIR: '/d' });
  });

  test('⑪ I1 손으로 pm2 start 해도 셸의 허브 자리 · 동작 값이 앱에 안 샌다 — 꾸러미 ecosystem 의 filter_env = SHELL_DROP(가짜 pm2 = 진짜 pm2 의 합치기)', async () => {
    const { dir } = await miniPackage('eco-filter');
    const p = places('eco-filter');
    const pt = await ports();
    writeFileSync(join(dir, '.env'), `HUB_DATA_DIR=${p.data}\nHUB_KEYS_DIR=${p.keys}\nLOG_DIR=${p.logs}\nPORT_MCP=${pt.mcp}\nPORT_API=${pt.api}\nPORT_UI=${pt.ui}\n`);
    const f = fakePm2();
    try {
      const junk = { DB_PATH: join(work, 'eco-decoy.db'), HUB_TLS: 'off', MCP_BODY_LIMIT: '1', FEATURE_GUIDE_REPOS: '{}' };
      for (const app of ['mcp-hub', 'hub-ui']) {
        const r = spawnSync(process.execPath, [join(f.bin, 'fake-pm2.cjs'), 'start', join(dir, 'ecosystem.config.js'), '--only', app], {
          env: testEnv({ FAKE_PM2_STATE: f.state, ...junk, KEEP_ME: 'yes' }),
          encoding: 'utf8',
          windowsHide: true,
        });
        assert.equal(r.status, 0, r.stderr);
      }
      for (const a of f.read().apps) {
        for (const k of Object.keys(junk)) assert.equal(a.full?.[k], undefined, `${a.name} 에 셸의 ${k} 가 샜다`);
        assert.equal(a.full?.KEEP_ME, 'yes', `${a.name} — 그 밖 셸 칸은 그대로(pm2 기본)`);
        assert.equal(a.full?.HUB_DATA_DIR, p.data, `${a.name} — 자료 자리 = .env`);
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const c = require(join(dir, 'ecosystem.config.js')) as { apps: { name: string; filter_env: string[] }[] };
      for (const a of c.apps) assert.deepEqual(a.filter_env, [...SHELL_DROP], `${a.name} filter_env`);
    } finally {
      f.killAll();
    }
  });

  test('⑪ I2 ownOnly — 없으면 만든다 · POSIX 면 헐거운 폴더의 그룹 · 남 권한을 걷는다(걷었으면 true · 다시 = false) · Windows = 만들기만', () => {
    const fresh = join(work, 'own-fresh', 'a');
    assert.equal(I.ownOnly(fresh, 'win32'), false);
    assert.ok(statSync(fresh).isDirectory());
    if (process.platform === 'win32') return;
    const made = join(work, 'own-made', 'b');
    assert.equal(I.ownOnly(made), false, '새로 만든 폴더는 이미 0700');
    assert.equal(statSync(made).mode & 0o777, 0o700);
    const loose = join(work, 'own-loose');
    mkdirSync(loose);
    chmodSync(loose, 0o755);
    assert.equal(I.ownOnly(loose), true);
    assert.equal(statSync(loose).mode & 0o777, 0o700);
    assert.equal(I.ownOnly(loose), false, '다시 = 그대로');
  });

  test('⑪ I2 설치가 헐거운 옛 자리를 좁히고 한 줄로 알린다(POSIX)', { skip: process.platform === 'win32' }, async () => {
    const { dir } = await miniPackage('loose');
    const p = places('loose');
    for (const d of [p.data, p.keys, p.logs]) {
      mkdirSync(d, { recursive: true });
      chmodSync(d, 0o755);
    }
    const r = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p), ...portArgs(await ports())]);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    for (const d of [p.data, p.keys, p.logs]) assert.equal(statSync(d).mode & 0o777, 0o700, d);
    assert.match(r.stdout, /권한을 이 사용자만\(0700\)으로 좁혔다/);
  });

  test('⑪ I3 pathDirs — WSL 이면 /mnt/… 를 건너뛴다(Windows 의 npm · pm2 shim) · WSL 아님 · Windows 길(;)은 그대로 · isWsl = linux + WSL_DISTRO_NAME', () => {
    const env = { PATH: '/opt/x/bin:/mnt/c/npm:/usr/bin' };
    assert.deepEqual(I.pathDirs(env, 'linux', true), ['/opt/x/bin', '/usr/bin']);
    assert.deepEqual(I.pathDirs(env, 'linux', false), ['/opt/x/bin', '/mnt/c/npm', '/usr/bin']);
    assert.deepEqual(I.pathDirs({ Path: 'C:\\a;D:\\b' }, 'win32', false), ['C:\\a', 'D:\\b']);
    assert.equal(I.isWsl({ WSL_DISTRO_NAME: 'Ubuntu' }, 'linux'), true);
    assert.equal(I.isWsl({ WSL_DISTRO_NAME: 'Ubuntu' }, 'win32'), false);
  });
});

describe('⑧ 끝 안내', () => {
  test('⑧ 127.0.0.1 = 로그인 꺼짐(첫 계정 /setup 줄 없음 · 방화벽 줄 없음) · LAN = 첫 계정 /setup · 설정 스크립트 · 방화벽', () => {
    const { finishNotes } = createRequire(__filename)('../scripts/package/install.cjs') as {
      finishNotes: (o: { loopback: boolean; portMcp: string; portApi: string; portUi: string; keys: string; tlsDir: string; accounts?: number | null; logon?: string | null; platform?: string }) => string[];
    };
    const base = { portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls'), platform: 'win32' }; // Windows 글(Linux = 아래 ⑧ Linux)
    const local = finishNotes({ ...base, loopback: true }).join('\n');
    assert.match(local, /로그인: 이 PC 안에서만 받는 설치/);
    assert.ok(!local.includes('setup-code.txt'), `127.0.0.1 인데 첫 계정 줄:\n${local}`);
    assert.ok(!local.includes('방화벽'), '127.0.0.1 인데 방화벽 줄');
    assert.match(local, /MCP https:\/\/127\.0\.0\.1:4390\/mcp/);
    assert.match(local, /대시보드 https:\/\/127\.0\.0\.1:5393/, '이 PC 의 주소 이름 = 127.0.0.1(내비게이터 · 승인 기기 쿠키와 같은 이름)');
    assert.ok(!local.includes('localhost'), `이 PC 주소에 localhost(내비게이터는 127.0.0.1):\n${local}`);
    const lan = finishNotes({ ...base, loopback: false, accounts: 0 }).join('\n');
    assert.match(lan, /첫 계정: 이 PC 브라우저 https:\/\/127\.0\.0\.1:4391\/setup/);
    assert.ok(lan.includes(join(work, 'keys', 'setup-code.txt')), '일회용 코드 자리 = 키 자리');
    assert.match(lan, /설정 스크립트\(https:\/\/<이 PC 주소>:4391\/scripts/);
    assert.match(lan, /방화벽/);
    assert.ok(!lan.includes('로그인이 꺼져'), 'LAN 인데 로그인 꺼짐 줄');
  });

  test('⑧ 계정 수(0 · 있음 · 모름) · 로그온 띄우기(Run 키 이름 · 없음 · 모름)마다 다른 줄 — 12-02 실기기', () => {
    const { finishNotes } = createRequire(__filename)('../scripts/package/install.cjs') as {
      finishNotes: (o: { loopback: boolean; portMcp: string; portApi: string; portUi: string; keys: string; tlsDir: string; accounts?: number | null; logon?: string | null; platform?: string }) => string[];
    };
    const base = { loopback: false, portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls'), platform: 'win32' };
    const notes = (o: { accounts?: number | null; logon?: string | null }) => finishNotes({ ...base, ...o }).join('\n');
    // 계정
    const zero = notes({ accounts: 0 });
    assert.match(zero, /첫 계정: 이 PC 브라우저 https:\/\/127\.0\.0\.1:4391\/setup/);
    assert.match(zero, /계정이 0 인 동안은 인증이 없다 · 곧바로/);
    const some = notes({ accounts: 2 });
    assert.match(some, /계정: 이미 있다\(2\) — 첫 등록\(\/setup\)은 닫혔다/);
    assert.match(some, /다시 정하기\(https:\/\/127\.0\.0\.1:4391\/help\/login\)/);
    assert.ok(!/첫 계정|0 인 동안|setup-code\.txt/.test(some), `계정이 있는데 첫 계정 줄:\n${some}`);
    const unknown = notes({ accounts: null });
    assert.match(unknown, /첫 계정\(계정이 아직 없을 때만 — 계정 수를 못 읽었다\)/);
    assert.ok(unknown.includes(join(work, 'keys', 'setup-code.txt')));
    assert.equal(notes({}), unknown, '계정 수를 안 주면 = 모름');
    // 127.0.0.1 은 계정 수와 상관없이 로그인 꺼짐
    assert.match(finishNotes({ ...base, loopback: true, accounts: 3 }).join('\n'), /로그인: 이 PC 안에서만 받는 설치/);
    // 로그온 띄우기
    const on = notes({ logon: 'MCPHub-pm2-resurrect' });
    assert.match(on, /로그온: 사용자 Run 키 MCPHub-pm2-resurrect 가 pm2 resurrect 를 건다 — PC 를 다시 시작하면 로그온 뒤 허브가 다시 뜬다/);
    assert.ok(!on.includes('따로 건다') && !on.includes('로그온 띄우기가 없다'), `Run 키가 있는데 "따로 건다":\n${on}`);
    const off = notes({ logon: '' });
    assert.match(off, /⚠️ 로그온 띄우기가 없다 — PC 를 다시 시작하면 로그온 뒤에도 허브가 없다/);
    assert.match(off, /install-hub\.ps1 9/);
    const dunno = notes({ logon: null });
    assert.match(dunno, /로그온 때 띄우기는 따로 건다/);
    assert.equal(notes({}), dunno, '로그온을 안 주면 = 모름');
  });
});

describe('⑧ 끝 안내 — Linux', () => {
  test('⑧ Linux — 부팅 = systemd 단위(있음 · 없음 · 모름) · ufw · 화면 없는 PC 의 SSH 터널(LAN · 계정 0 · 모름) · Windows 글 없음 · macOS = 방화벽 줄 없음', () => {
    const { finishNotes } = createRequire(__filename)('../scripts/package/install.cjs') as {
      finishNotes: (o: { loopback: boolean; portMcp: string; portApi: string; portUi: string; keys: string; tlsDir: string; accounts?: number | null; logon?: string | null; platform?: string }) => string[];
    };
    const base = { loopback: false, portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls'), platform: 'linux' };
    const n = (o: { loopback?: boolean; accounts?: number | null; logon?: string | null; platform?: string }) => finishNotes({ ...base, ...o }).join('\n');
    const WIN_ONLY = /Run 키|node\.exe|Windows|max_memory_restart|pm2-windows-startup|install-hub\.ps1/;
    const on = n({ accounts: 0, logon: 'pm2-tester.service' });
    assert.match(on, /부팅: systemd 단위 pm2-tester\.service 가 pm2 resurrect 를 건다 — PC 를 다시 시작하면 로그온 없이 허브가 다시 뜬다/);
    // 그 PC 쪽 포트 = 허브 포트 + 10000(그 PC 에도 허브가 있으면 같은 번호는 겹친다 · 12-05 실기기)
    assert.match(on, /화면이 없는 PC 면: 다른 PC 에서 ssh -L 14391:127\.0\.0\.1:4391 <사용자>@<이 PC 주소> → 그 PC 브라우저 https:\/\/localhost:14391\/setup\(인증서 경고 = 이 허브 CA · 14391 = 그 PC 의 빈 포트 아무거나 — 그 PC 에도 허브가 있으면 같은 번호는 겹친다\)/);
    assert.match(n({ accounts: 0, portApi: '60001' } as never), /ssh -L 50001:127\.0\.0\.1:60001 /, '허브 포트 + 10000 이 65535 를 넘으면 − 10000');
    assert.ok(on.includes(`cat ${join(work, 'keys', 'setup-code.txt')}`), '코드 = 키 자리의 일회용 코드');
    assert.match(on, /방화벽\(ufw\)을 켰으면 포트를 연다: sudo ufw allow 4390,4391,5393\/tcp/);
    assert.ok(!WIN_ONLY.test(on), `Linux 인데 Windows 글:\n${on}`);
    const off = n({ accounts: 2, logon: '' });
    assert.match(off, /⚠️ 부팅 때 띄우기가 없다\(pm2-.+\.service 없음 · 꺼짐\) — PC 를 다시 시작하면 허브가 없다\. pm2 startup 이 찍는 sudo 명령을 한 번 돌리고 pm2 save/);
    assert.ok(!off.includes('ssh -L'), '계정이 있는데 터널 줄(첫 등록은 닫혔다)');
    const dunno = n({ accounts: null, logon: null });
    assert.match(dunno, /⚠️ 부팅 때 띄우기를 확인 못 했다/);
    assert.ok(dunno.includes('ssh -L'), '계정 수를 모르면 터널 줄도(첫 계정 줄과 같이)');
    const local = n({ loopback: true });
    assert.ok(!/ssh -L|ufw/.test(local), `127.0.0.1 인데 터널 · 방화벽 줄:\n${local}`);
    // macOS(꾸러미는 뒤) — ufw · 터널은 Linux 만 · 부팅 줄은 pm2 startup 쪽
    const mac = n({ accounts: 0, logon: null, platform: 'darwin' });
    assert.ok(!/ssh -L|ufw|node\.exe/.test(mac), `macOS 에 Linux · Windows 줄:\n${mac}`);
    // Windows 는 그대로
    const w = n({ accounts: 0, logon: '', platform: 'win32' });
    assert.match(w, /max_memory_restart/);
    assert.match(w, /node\.exe/);
    assert.ok(!/ssh -L|ufw|systemd/.test(w), `Windows 에 Linux 줄:\n${w}`);
  });
});

describe('⑨ 끝 안내 = 지금 상태', () => {
  type RunApi = {
    LOGON_PM2: RegExp;
    LOGON_START: RegExp;
    logonStartOf: (runs: Record<string, string>) => string;
    parseRegRun: (text: string) => Record<string, string>;
    readRunKey: (env?: Record<string, string | undefined>, platform?: string) => Record<string, string> | null;
    bootUnitName: (user?: string) => string;
    bootUnit: (env?: Record<string, string | undefined>, platform?: string, user?: string) => string | null;
    logonNow: (env?: Record<string, string | undefined>, platform?: string) => string | null;
    accountsIn: (dbPath: string) => number | null;
  };

  test('⑨ Run 키 규칙 = 내비게이터 9 · reg 출력 읽기 · HUB_NAV_RUN_FILE(없음 = 빈 것 · BOM · 깨짐 = 모름) · Windows 아님 = 모름', () => {
    const I = createRequire(__filename)('../scripts/package/install.cjs') as RunApi;
    // 내비게이터(install-hub.ps1 9 · $runHave)와 같은 규칙 — 한쪽만 바꾸면 9 는 ✅ 인데 끝 안내는 "없다"(또는 거꾸로)
    const ps1 = readFileSync(join(__dirname, '..', 'scripts', 'package', 'install-hub.ps1'), 'utf8');
    const m = /\$runHave = @\(\$runs\.Keys \| Where-Object \{ \$runs\[\$_\] -match '([^']+)' -and \$runs\[\$_\] -match '([^']+)' \}\)/.exec(ps1);
    assert.ok(m, 'install-hub.ps1 의 $runHave 줄을 못 찾았다(꼴이 바뀌었으면 이 시험도)');
    assert.deepEqual([I.LOGON_PM2.source, I.LOGON_START.source], [m[1], m[2]], 'install.cjs 와 내비게이터의 로그온 규칙이 다르다');
    assert.ok(I.LOGON_PM2.flags.includes('i') && I.LOGON_START.flags.includes('i'), 'PowerShell -match 는 대소문자를 안 가린다');
    // 꼴
    assert.equal(I.logonStartOf({ OneDrive: '"C:\\x\\OneDrive.exe" /background', 'MCPHub-pm2-resurrect': `powershell -Command "& 'C:\\x\\pm2.cmd' resurrect"` }), 'MCPHub-pm2-resurrect');
    assert.equal(I.logonStartOf({ PM2: 'wscript.exe "C:\\x\\invisible.vbs" "C:\\x\\pm2-windows-startup\\pm2_startup.bat"' }), 'PM2', '이 허브 PC 꼴(pm2-windows-startup)');
    assert.equal(I.logonStartOf({ Tool: 'C:\\x\\pm2.cmd list' }), '', 'pm2 지만 resurrect 가 아니다');
    assert.equal(I.logonStartOf({ Other: 'C:\\x\\resurrect.exe' }), '', 'resurrect 지만 pm2 가 아니다');
    assert.equal(I.logonStartOf({}), '');
    // reg query 출력(머리 줄 · 빈 줄 · 값 안의 공백)
    const reg = [
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      '    OneDrive    REG_SZ    "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background',
      '    MCPHub-pm2-resurrect    REG_EXPAND_SZ    "C:\\x\\powershell.exe" -NoProfile -Command "& \'C:\\x\\pm2.cmd\' resurrect"',
      '',
    ].join('\r\n');
    const runs = I.parseRegRun(reg);
    assert.deepEqual(Object.keys(runs), ['OneDrive', 'MCPHub-pm2-resurrect']);
    assert.equal(runs.OneDrive, '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background');
    assert.equal(I.logonStartOf(runs), 'MCPHub-pm2-resurrect');
    // HUB_NAV_RUN_FILE — 내비게이터 RunGet 과 같은 뜻(없으면 빈 것)
    const f = join(work, 'run-file-test.json');
    assert.deepEqual(I.readRunKey({ HUB_NAV_RUN_FILE: f }, 'win32'), {}, '파일이 없으면 = Run 키가 비었다');
    writeFileSync(f, '\uFEFF' + JSON.stringify({ PM2: 'pm2 resurrect' }));
    assert.deepEqual(I.readRunKey({ HUB_NAV_RUN_FILE: f }, 'linux'), { PM2: 'pm2 resurrect' }, 'BOM · 파일이 있으면 OS 와 상관없이 그 파일');
    writeFileSync(f, '{ broken');
    assert.equal(I.readRunKey({ HUB_NAV_RUN_FILE: f }, 'win32'), null, '깨진 파일 = 모름');
    assert.equal(I.readRunKey({}, 'linux'), null, 'Windows 아님 = 모름(Run 키가 없다)');
    // 계정 수를 못 읽으면 = 모름(저장소의 install.cjs 옆엔 better-sqlite3 가 없다 · 없는 DB)
    assert.equal(I.accountsIn(join(work, 'no-such.db')), null);
  });

  test('⑨ Linux 부팅 띄우기(bootUnit) — 단위 = pm2-<사용자>.service · HUB_NAV_SYSTEMD_FILE(켜짐 · 꺼짐 · 없음 · 다른 사용자 · 모르는 답 · 깨짐) · Linux 아님 = 모름 · logonNow = OS 마다 · systemctl 답(Linux · 가짜)', () => {
    const I = createRequire(__filename)('../scripts/package/install.cjs') as RunApi;
    const f = join(work, 'systemd-test.json');
    assert.equal(I.bootUnitName('tester'), 'pm2-tester.service', 'pm2 startup systemd 의 단위 이름');
    assert.equal(I.bootUnit({ HUB_NAV_SYSTEMD_FILE: f }, 'linux', 'tester'), '', '파일이 없으면 = 단위가 없다');
    writeFileSync(f, '\uFEFF' + JSON.stringify({ 'pm2-tester.service': 'enabled' }));
    assert.equal(I.bootUnit({ HUB_NAV_SYSTEMD_FILE: f }, 'win32', 'tester'), 'pm2-tester.service', 'BOM · 파일이 있으면 OS 와 상관없이 그 파일');
    for (const [state, want] of [['disabled', ''], ['not-found', ''], ['masked', ''], ['enabled-runtime', 'pm2-tester.service'], ['weird', null]] as const) {
      writeFileSync(f, JSON.stringify({ 'pm2-tester.service': state }));
      assert.equal(I.bootUnit({ HUB_NAV_SYSTEMD_FILE: f }, 'linux', 'tester'), want, state);
    }
    writeFileSync(f, JSON.stringify({ 'pm2-other.service': 'enabled' }));
    assert.equal(I.bootUnit({ HUB_NAV_SYSTEMD_FILE: f }, 'linux', 'tester'), '', '다른 사용자의 단위는 이 설치의 것이 아니다');
    writeFileSync(f, '{ broken');
    assert.equal(I.bootUnit({ HUB_NAV_SYSTEMD_FILE: f }, 'linux', 'tester'), null, '깨진 파일 = 모름');
    assert.equal(I.bootUnit({}, 'win32', 'tester'), null, 'Windows = 모름(systemd 없음)');
    assert.equal(I.bootUnit({}, 'darwin', 'tester'), null, 'macOS = 모름(launchd 는 뒤)');
    // logonNow — Windows = Run 키 · 그 밖 = systemd 단위
    const runF = join(work, 'logon-now-run.json');
    writeFileSync(runF, JSON.stringify({ 'MCPHub-pm2-resurrect': `powershell -Command "& 'C:\\x\\pm2.cmd' resurrect"` }));
    writeFileSync(f, JSON.stringify({ [I.bootUnitName()]: 'enabled' }));
    assert.equal(I.logonNow({ HUB_NAV_RUN_FILE: runF, HUB_NAV_SYSTEMD_FILE: f }, 'win32'), 'MCPHub-pm2-resurrect');
    assert.equal(I.logonNow({ HUB_NAV_RUN_FILE: runF, HUB_NAV_SYSTEMD_FILE: f }, 'linux'), I.bootUnitName());
    // systemctl 의 진짜 답 꼴(Linux 만 — 가짜 systemctl 을 env 의 PATH 로)
    if (process.platform === 'linux') {
      const bin = join(work, 'fake-systemctl');
      mkdirSync(bin, { recursive: true });
      const fake = (body: string) => writeFileSync(join(bin, 'systemctl'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      const ask = () => I.bootUnit({ PATH: `${bin}:/usr/bin:/bin` }, 'linux', 'tester');
      fake('[ "$1 $2" = "is-enabled pm2-tester.service" ] || exit 9\necho enabled');
      assert.equal(ask(), 'pm2-tester.service', 'is-enabled pm2-tester.service → enabled');
      fake('echo not-found; exit 1');
      assert.equal(ask(), '', 'not-found');
      fake('echo "Failed to get unit file state for pm2-tester.service: No such file or directory" >&2; exit 1');
      assert.equal(ask(), '', '옛 systemd(단위 없음 = stderr)');
      fake('echo "System has not been booted with systemd as init system (PID 1). Can\'t operate." >&2; exit 1');
      assert.equal(ask(), null, 'systemd 아님 = 모름');
      assert.equal(I.bootUnit({ PATH: join(work, 'no-such-bin') }, 'linux', 'tester'), null, 'systemctl 없음 = 모름');
    }
  });

  test('⑨ 실제 설치(--lan)의 끝 안내 = DB 의 계정 수 · Run 키 파일(Windows) · systemd 파일(Linux) — 0 이면 첫 계정 · 있으면 "이미 있다" · 로그온 · 부팅 띄우기 없음 · 있음', async () => {
    const { dir } = await miniPackage('state');
    const p = places('state');
    const pt = await ports();
    const WIN = process.platform === 'win32';
    const runFile = join(work, 'state-run.json');
    const unitFile = join(work, 'state-systemd.json');
    const stateEnv: Record<string, string> = WIN ? { HUB_NAV_RUN_FILE: runFile } : { HUB_NAV_SYSTEMD_FILE: unitFile }; // 진짜 Run 키 · systemctl 을 안 본다
    const r0 = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p), ...portArgs(pt)], stateEnv);
    assert.equal(r0.status, 0, `${r0.stdout}\n${r0.stderr}`);
    // LAN(로그인 켜짐) · 계정 0 · 로그온(부팅) 띄우기 없음
    const r1 = install(dir, ['--yes', '--skip-pm2', '--lan'], stateEnv);
    assert.equal(r1.status, 0, `${r1.stdout}\n${r1.stderr}`);
    assert.match(r1.stdout, new RegExp(`첫 계정: 이 PC 브라우저 https://127\\.0\\.0\\.1:${pt.api}/setup`));
    assert.match(r1.stdout, WIN ? /⚠️ 로그온 띄우기가 없다/ : /⚠️ 부팅 때 띄우기가 없다\(pm2-.+\.service 없음 · 꺼짐\)/);
    const lp = Number(pt.api) < 55536 ? Number(pt.api) + 10000 : Number(pt.api) - 10000;
    if (process.platform === 'linux') assert.match(r1.stdout, new RegExp(`화면이 없는 PC 면: 다른 PC 에서 ssh -L ${lp}:127\\.0\\.0\\.1:${pt.api} `));
    // 계정 하나 · Run 키 있음
    const db = new Database(join(p.data, 'hub.db'));
    db.prepare('insert into hub_users (id, login, password_hash, totp_box, created_at, updated_at) values (?, ?, ?, ?, ?, ?)').run('u_00000000000000aa', 'tester', 'x', 'x', '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z');
    db.close();
    writeFileSync(runFile, JSON.stringify({ 'MCPHub-pm2-resurrect': `"powershell.exe" -Command "& 'C:\\x\\pm2.cmd' resurrect"` }));
    const I = createRequire(__filename)('../scripts/package/install.cjs') as { bootUnitName: () => string };
    writeFileSync(unitFile, JSON.stringify({ [I.bootUnitName()]: 'enabled' })); // 자식 = 같은 사용자
    const r2 = install(dir, ['--yes', '--skip-pm2'], stateEnv);
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    assert.match(r2.stdout, /계정: 이미 있다\(1\) — 첫 등록\(\/setup\)은 닫혔다/);
    assert.ok(!/첫 계정|0 인 동안|setup-code\.txt/.test(r2.stdout), `계정이 있는데 첫 계정 줄:\n${r2.stdout}`);
    if (WIN) assert.match(r2.stdout, /로그온: 사용자 Run 키 MCPHub-pm2-resurrect 가 pm2 resurrect 를 건다/);
    else assert.ok(r2.stdout.includes(`부팅: systemd 단위 ${I.bootUnitName()} 가 pm2 resurrect 를 건다`), `systemd 단위가 켜졌는데:\n${r2.stdout}`);
    assert.ok(!r2.stdout.includes('따로 건다') && !r2.stdout.includes('ssh -L'), `띄우기가 있고 계정도 있는데 "따로 건다" · 터널 줄:\n${r2.stdout}`);
  });
});

describe('⑩ 글 언어', () => {
  const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
  const hangulLines = (s: string) => s.split('\n').filter((l) => HANGUL.test(l));

  test('⑩ en 첫 설치 — 한글 0 · .env HUB_LANG=en + 영어 주석 · CA 지문 = ca.pem → ko 로 다시 = .env 바이트 그대로 · 셸이 안 고르면 .env 의 HUB_LANG', async () => {
    const { dir } = await miniPackage('lang-en');
    const p = places('lang-en');
    const pt = await ports();
    const r = install(dir, ['--yes', '--skip-pm2', ...placeArgs(p), ...portArgs(pt)], { HUB_SCRIPT_LANG: 'en' });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.deepEqual(hangulLines(`${r.stdout}\n${r.stderr}`), [], 'en 인데 한글 줄');
    assert.match(r.stdout, /① Places — data /);
    assert.match(r.stdout, /③ DB tables — created /);
    assert.match(r.stdout, /④ Certificates — creating .* \(127\.0\.0\.1 · localhost only\)/);
    assert.match(r.stdout, /⑤ pm2 — skipped \(--skip-pm2\)/);
    // ④ 도구(make-hub-tls)의 한국어 출력 대신 요약 — 지문은 실제 ca.pem 의 것
    const { X509Certificate } = await import('node:crypto');
    const fp = new X509Certificate(readFileSync(join(p.data, 'tls', 'ca.pem'))).fingerprint256;
    assert.ok(r.stdout.includes(`CA fingerprint (SHA-256) ${fp}`), `CA 지문 줄:\n${r.stdout}`);
    assert.match(r.stdout, /Server SAN {2}IP Address:127\.0\.0\.1, DNS:localhost/);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    assert.ok(env.split('\n').includes('HUB_LANG=en'), `.env 에 HUB_LANG=en 이 없다:\n${env}`);
    assert.ok(!HANGUL.test(env), `en 인데 .env 주석이 한국어:\n${env}`);

    // 다른 글 언어로 다시 — .env 는 허브 언어(HUB_LANG)를 따르니 바이트 그대로(바뀌면 pm2 delete + start 였다)
    const r2 = install(dir, ['--yes', '--skip-pm2'], { HUB_SCRIPT_LANG: 'ko' });
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`);
    assert.match(r2.stdout, /② 환경 파일 — 그대로/, 'HUB_SCRIPT_LANG 이 .env 의 HUB_LANG 을 이긴다');
    assert.equal(readFileSync(join(dir, '.env'), 'utf8'), env, '글 언어를 바꿔 돌렸더니 .env 가 바뀌었다');
    // 셸이 안 고르면 이 폴더 .env 의 HUB_LANG
    const r3 = install(dir, ['--yes', '--skip-pm2'], { HUB_SCRIPT_LANG: '' });
    assert.equal(r3.status, 0, `${r3.stdout}\n${r3.stderr}`);
    assert.match(r3.stdout, /② Environment file — unchanged /);
    assert.match(r3.stdout, /④ Certificates — unchanged /);
    assert.deepEqual(hangulLines(r3.stdout), [], '.env 가 en 인데 한글 줄');
    // 거절도 en(인자 검사 전에 언어를 정한다) · 사용법 줄
    const r4 = install(dir, ['--nope'], { HUB_SCRIPT_LANG: '' });
    assert.equal(r4.status, 2, r4.stderr);
    assert.match(r4.stderr, /✗ Unknown argument: --nope/);
    assert.match(r4.stderr, /usage: node install\.cjs \[--data <dir>\]/);
    assert.deepEqual(hangulLines(r4.stderr), []);
  });

  test('⑩ --lang 이 글 언어도(.env 가 없을 때) · HUB_SCRIPT_LANG 이 이긴다 · 이상한 값은 글 언어로 안 쓴다', async () => {
    const { dir } = await miniPackage('lang-arg');
    const en = install(dir, ['--lang', 'en', '--nope'], { HUB_SCRIPT_LANG: '' });
    assert.equal(en.status, 2, en.stderr);
    assert.match(en.stderr, /✗ Unknown argument: --nope/);
    const ko = install(dir, ['--lang', 'ko', '--nope'], { HUB_SCRIPT_LANG: '' });
    assert.match(ko.stderr, /✗ 모르는 인자: --nope/);
    const wins = install(dir, ['--lang', 'en', '--nope'], { HUB_SCRIPT_LANG: 'ko' });
    assert.match(wins.stderr, /✗ 모르는 인자: --nope/, 'HUB_SCRIPT_LANG 이 --lang 을 이긴다');
    const odd = install(dir, ['--lang', 'fr', '--nope'], { HUB_SCRIPT_LANG: 'en' });
    assert.equal(odd.status, 2, odd.stderr);
    assert.match(odd.stderr, /✗ --lang is ko \| en/, '이상한 --lang 은 글 언어를 안 바꾼다(HUB_SCRIPT_LANG=en 그대로) · 인자 검사가 거절');
    assert.ok(!existsSync(join(dir, '.env')), '거절인데 .env 를 썼다');
  });

  test('⑩ 끝 안내(finishNotes) en — 한글 0 · 같은 주소 · 자리', () => {
    const { finishNotes } = createRequire(__filename)('../scripts/package/install.cjs') as {
      finishNotes: (o: { loopback: boolean; portMcp: string; portApi: string; portUi: string; keys: string; tlsDir: string; accounts?: number | null; logon?: string | null; platform?: string }) => string[];
    };
    const base = { portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls') };
    L.setLang('en');
    try {
      for (const o of [{ loopback: true }, { loopback: false, accounts: 0 }, { loopback: false, accounts: 2 }, { loopback: false, accounts: null }, { loopback: false, logon: 'MCPHub-pm2-resurrect' }, { loopback: false, logon: '' }]) {
        const s = finishNotes({ ...base, ...o }).join('\n');
        assert.deepEqual(hangulLines(s), [], `en 끝 안내에 한글(${JSON.stringify(o)})`);
        assert.match(s, /^\s*MCP https:\/\/(127\.0\.0\.1|<this PC address>):4390\/mcp · REST https:\/\/127\.0\.0\.1:4391\/health · dashboard https:\/\/127\.0\.0\.1:5393$/m, `MCP 주소(${JSON.stringify(o)}):\n${s}`);
      }
      assert.ok(finishNotes({ ...base, loopback: false, accounts: 0 }).join('\n').includes(join(work, 'keys', 'setup-code.txt')), '일회용 코드 자리 = 키 자리');
    } finally {
      L.setLang('ko');
    }
  });
});
