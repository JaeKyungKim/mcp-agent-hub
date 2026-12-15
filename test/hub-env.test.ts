// scripts/hub-env.cjs(pm2 가 허브에 줄 설정 · 2026-11-12 리포트 #2211 중-7 · 03 절) + ecosystem.config.js 머리의 실행 폴더 가드(중-6).
//   ① 자리 규칙 = src/util/data-dir.ts(hubDbPath · hubTlsDir) — env 표마다 같은 답(갈라지면 init.sh · 배포가 허브와 다른 DB · 인증서를 본다)
//   ② --shell = 셸 env 위에 ecosystem 의 앱 env(pm2 와 같은 순서) · DB_SHELL · SHELL_DB_SET · 포트 · 받는 주소 / 없으면 앱 env 만
//   ③ HUB_TOKEN = set|unset 만(값을 안 낸다) · --apps = 앱 설정 sha256(주석만 바뀌면 같다 · 값이 바뀌면 다르다 · 값을 안 낸다)
//   ④ 못 읽음 2 · mcp-hub 없음 3 · 사용법 1
//   ⑤ 가드 — 가짜 배포 구조(본체 · 옆 mcphub-live worktree · 다른 worktree)에서 pm2 자리의 가짜 입구로 읽으면 본체 · worktree 는 던지고,
//      실행 폴더 · 배포 구조 없는 저장소 · 이 저장소 worktree 가 아닌 mcphub-live · pm2 가 아닌 읽기는 그대로 · MCPHUB_LIVE_DIR 를 따른다
//   ⑥ 이 저장소 ecosystem 을 .env 와 함께 풀면 — .env 가 없으면 허브 기본 · 있으면 그 포트 · DB · 인증서 자리(배포 · init.sh 가 쓰는 그대로)
// ⛔ 진짜 pm2 를 부르지 않는다 — "pm2 가 읽는다" = node_modules/pm2/bin/pm2 자리에 둔 가짜 입구가 require 한다(가드는 require.main 으로 가른다).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join, resolve } from 'node:path';
import { hubDbPath, hubTlsDir, siblingDirsInUse } from '../src/util/data-dir';
import { DEFAULT_PORT_API, DEFAULT_PORT_MCP, DEFAULT_PORT_UI } from '../src/util/ports';

const REPO = resolve(__dirname, '..');
const HELPER = join(REPO, 'scripts', 'hub-env.cjs');
const ECO = join(REPO, 'ecosystem.config.js');
const fwd = (p: string) => p.replace(/\\/g, '/');
const T = mkdtempSync(join(tmpdir(), 'hub-env-'));
after(() => rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** 자리 · 포트 · 토큰 변수를 지운 env(부르는 쪽 셸 값이 새지 않게) + 덧붙일 것 */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const k of [
    'DB_PATH',
    'HUB_DATA_DIR',
    'HUB_TLS_DIR',
    'HUB_KEYS_DIR',
    'HUB_FILES_DIR',
    'FEATURE_GUIDE_CLONES_DIR',
    'PORT_MCP',
    'PORT_API',
    'PORT_UI',
    'HUB_HOST',
    'HUB_TOKEN',
    'MCPHUB_LIVE_DIR',
    'NODE_TEST_CONTEXT',
  ])
    delete e[k];
  return { ...e, ...extra };
}
function helper(args: string[], env: NodeJS.ProcessEnv = cleanEnv(), cwd = REPO) {
  const r = spawnSync(process.execPath, [HELPER, ...args], {
    env,
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  });
  const kv: Record<string, string> = {};
  for (const l of r.stdout.split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(l);
    if (m) kv[m[1]] = m[2];
  }
  return { status: r.status, out: `${r.stdout}${r.stderr}`, kv };
}
let n = 0;
/** 가짜 ecosystem — mcp-hub(+ hub-ui) 앱 env 를 그대로 */
function eco(
  hubEnv: Record<string, string>,
  opts: { cwd?: string; uiEnv?: Record<string, string>; noHub?: boolean } = {},
): string {
  const f = join(T, `eco-${++n}.cjs`);
  const hub = { name: 'mcp-hub', ...(opts.cwd ? { cwd: opts.cwd } : {}), env: hubEnv };
  const apps = [...(opts.noHub ? [] : [hub]), { name: 'hub-ui', env: opts.uiEnv ?? {} }];
  writeFileSync(f, `module.exports = ${JSON.stringify({ apps })};\n`);
  return f;
}
const abs = (p: string) => join(T, p);

describe('scripts/hub-env.cjs', () => {
  test('① 자리 규칙 = src/util/data-dir.ts — DB(DB_PATH › HUB_DATA_DIR/hub.db › cwd/hub.db) · 인증서(HUB_TLS_DIR › HUB_DATA_DIR/tls › 저장소 옆)', () => {
    const rows: { env: Record<string, string>; tls?: string }[] = [
      { env: {} },
      { env: { DB_PATH: 'rel/x.db' } },
      { env: { DB_PATH: abs('a.db') } },
      { env: { HUB_DATA_DIR: abs('data') } },
      { env: { HUB_DATA_DIR: abs('data') }, tls: abs('tls-over') },
      { env: { HUB_DATA_DIR: `  ${abs('data2')}  ` } },
      { env: { HUB_DATA_DIR: '   ' } },
      { env: { DB_PATH: abs('b.db'), HUB_DATA_DIR: abs('data3') } },
      { env: {}, tls: abs('tls-only') },
    ];
    for (const row of rows) {
      const r = helper(
        [eco(row.env, { cwd: REPO })],
        cleanEnv(row.tls ? { HUB_TLS_DIR: row.tls } : {}),
      );
      assert.equal(r.status, 0, r.out);
      const wantDb = fwd(path.resolve(REPO, hubDbPath(row.env as NodeJS.ProcessEnv, REPO)));
      const wantTls = fwd(
        path.resolve(
          hubTlsDir({
            ...row.env,
            ...(row.tls ? { HUB_TLS_DIR: row.tls } : {}),
          } as NodeJS.ProcessEnv),
        ),
      );
      assert.equal(r.kv.DB, wantDb, `DB · ${JSON.stringify(row)}`);
      assert.equal(r.kv.TLS, wantTls, `TLS · ${JSON.stringify(row)}`);
    }
    const r = helper([eco({ HUB_DATA_DIR: abs('d') }, { cwd: REPO })]);
    assert.equal(r.kv.DATA, fwd(abs('d')));
    assert.equal(r.kv.DB_FROM, 'HUB_DATA_DIR');
    assert.equal(helper([eco({ DB_PATH: abs('z.db') }, { cwd: REPO })]).kv.DB_FROM, 'DB_PATH');
    assert.equal(helper([eco({}, { cwd: REPO })]).kv.DB_FROM, '기본');
  });

  // audit #3780 A-6 — init.sh warns with this list; npm run dev uses siblingDirsInUse itself
  test('①-b SIBLINGS = the default folders next to the clone that stay in use and exist — the same answer as siblingDirsInUse', () => {
    const parent = abs('two-clones');
    const clone = join(parent, 'clone');
    for (const d of ['clone', 'mcphub-tls', 'mcphub-keys', 'mcphub-files']) mkdirSync(join(parent, d), { recursive: true });
    const here = (dir: string) => existsSync(join(parent, path.basename(dir)));
    const rows: [Record<string, string>, string][] = [
      [{}, 'mcphub-tls mcphub-keys mcphub-files'], // mcphub-repos does not exist yet
      [{ HUB_KEYS_DIR: abs('k') }, 'mcphub-tls mcphub-files'],
      [{ HUB_TLS_DIR: abs('t'), HUB_FILES_DIR: abs('f') }, 'mcphub-keys'],
      [{ HUB_DATA_DIR: abs('d') }, ''],
      [{ HUB_DATA_DIR: '  ' }, 'mcphub-tls mcphub-keys mcphub-files'],
    ];
    for (const [env, want] of rows) {
      const label = JSON.stringify(env);
      assert.equal(helper([eco({}, { cwd: clone }), '--shell'], cleanEnv(env)).kv.SIBLINGS, want, label);
      assert.equal(siblingDirsInUse(env as NodeJS.ProcessEnv, here).join(' '), want, `data-dir.ts · ${label}`);
    }
    assert.equal(helper([eco({ HUB_DATA_DIR: abs('d') }, { cwd: clone }), '--shell']).kv.SIBLINGS, '', 'set in .env');
  });

  test('② --shell — 셸 env 위에 앱 env(.env)를 덮는다 · DB_SHELL · SHELL_DB_SET · 포트 / --shell 없으면 셸 DB 를 안 본다', () => {
    const shellDb = abs('shell.db');
    const s1 = helper([eco({}), '--shell'], cleanEnv({ DB_PATH: shellDb }));
    assert.equal(s1.kv.DB, fwd(shellDb), 'pm2 는 셸 env 를 이어받는다(.env 에 없으면)');
    assert.equal(s1.kv.DB_SHELL, fwd(shellDb));
    assert.equal(s1.kv.SHELL_DB_SET, '1');
    const s2 = helper([eco({ DB_PATH: abs('env.db') }), '--shell'], cleanEnv({ DB_PATH: shellDb }));
    assert.equal(s2.kv.DB, fwd(abs('env.db')), '.env(앱 env)가 셸을 이긴다');
    assert.equal(s2.kv.DB_SHELL, fwd(shellDb));
    const s3 = helper([eco({ HUB_DATA_DIR: abs('dd') }), '--shell']);
    assert.equal(s3.kv.DB, fwd(join(abs('dd'), 'hub.db')));
    assert.equal(s3.kv.SHELL_DB_SET, '', '셸이 밝히지 않았다');
    assert.equal(s3.kv.DB_SHELL, fwd(join(REPO, 'hub.db')), '셸만으로는 지금 폴더의 hub.db');
    const s4 = helper([eco({}), '--shell'], cleanEnv({ HUB_DATA_DIR: '  ' }));
    assert.equal(s4.kv.SHELL_DB_SET, '', '빈 HUB_DATA_DIR 는 밝힌 것이 아니다');
    // 포트 · 받는 주소 — 앱 env › 셸 › 기본
    const p = helper(
      [eco({ PORT_API: '5001', HUB_HOST: '0.0.0.0' }, { uiEnv: { PORT_UI: '5999' } }), '--shell'],
      cleanEnv({ PORT_API: '6001', PORT_MCP: '6000' }),
    );
    assert.deepEqual(
      [p.kv.PORT_MCP, p.kv.PORT_API, p.kv.PORT_UI, p.kv.HUB_HOST],
      ['6000', '5001', '5999', '0.0.0.0'],
    );
    const d = helper([eco({})]);
    assert.deepEqual(
      [d.kv.PORT_MCP, d.kv.PORT_API, d.kv.PORT_UI, d.kv.HUB_HOST],
      [...[DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI].map(String), ''], // 허브 기본(src/util/ports.ts)과 같은 값
    );
    // --shell 없으면(배포) 셸 값은 안 본다 — 라이브 허브는 그때의 .env 로 떴다
    const dep = helper(
      [eco({}, { cwd: abs('live') })],
      cleanEnv({ DB_PATH: shellDb, PORT_API: '6001' }),
    );
    assert.equal(dep.kv.DB, fwd(join(abs('live'), 'hub.db')));
    assert.equal(dep.kv.PORT_API, String(DEFAULT_PORT_API));
    assert.equal(dep.kv.DB_SHELL, undefined);
  });

  test('③ HUB_TOKEN 은 set|unset 만(값을 안 낸다) · --apps 는 앱 설정 sha256 — 주석만 바뀌면 같고 값이 바뀌면 다르다', () => {
    const t = helper([eco({ HUB_TOKEN: 'tok-zz9' })]);
    assert.equal(t.kv.HUB_TOKEN, 'set');
    assert.doesNotMatch(t.out, /tok-zz9/);
    assert.equal(helper([eco({ HUB_TOKEN: '' })]).kv.HUB_TOKEN, 'unset');
    assert.equal(helper([eco({ HUB_TOKEN: '   ' })]).kv.HUB_TOKEN, 'unset');
    assert.equal(helper([eco({})]).kv.HUB_TOKEN, 'unset');
    const f = eco({ HUB_TOKEN: 'tok-zz9', PORT_API: '4001' });
    const h1 = helper(['--apps', f]);
    assert.equal(h1.status, 0, h1.out);
    assert.match(h1.out.trim(), /^[0-9a-f]{64}$/);
    assert.doesNotMatch(h1.out, /tok-zz9/);
    const src = readFileSync(f, 'utf8');
    writeFileSync(f, `// 주석만\n${src}`);
    assert.equal(helper(['--apps', f]).out, h1.out, '주석만 바뀌었는데 다르다');
    writeFileSync(f, src.replace('"4001"', '"4002"'));
    assert.notEqual(helper(['--apps', f]).out, h1.out, '값이 바뀌었는데 같다');
  });

  test('④ 못 읽음 2 · mcp-hub 없음 3 · 사용법 1', () => {
    const bad = join(T, 'bad.cjs');
    writeFileSync(bad, 'module.exports = {\n');
    assert.equal(helper([bad]).status, 2);
    assert.equal(helper([join(T, 'none.cjs')]).status, 2);
    assert.equal(helper(['--apps', bad]).status, 2);
    assert.equal(helper([eco({}, { noHub: true })]).status, 3);
    assert.equal(helper([]).status, 1);
    assert.equal(helper(['--shell']).status, 1);
  });

  test('⑥ 이 저장소 ecosystem 을 .env 와 함께 풀면 — 없으면 허브 기본 · 있으면 그 포트 · DB · 인증서 자리 · HUB_TOKEN', () => {
    const d0 = join(T, 'eco-real-0');
    mkdirSync(d0);
    copyFileSync(ECO, join(d0, 'ecosystem.config.js'));
    const r0 = helper([join(d0, 'ecosystem.config.js')]);
    assert.equal(r0.status, 0, r0.out);
    assert.deepEqual(
      [r0.kv.PORT_MCP, r0.kv.PORT_API, r0.kv.DB, r0.kv.TLS, r0.kv.HUB_TOKEN],
      ['4000', '4001', fwd(join(d0, 'hub.db')), fwd(join(T, 'mcphub-tls')), 'unset'],
    );
    const d1 = join(T, 'eco-real-1');
    mkdirSync(d1);
    copyFileSync(ECO, join(d1, 'ecosystem.config.js'));
    const data = join(T, 'real-data');
    writeFileSync(
      join(d1, '.env'),
      `PORT_MCP=5100\nPORT_API=5101\nHUB_DATA_DIR=${fwd(data)}\nHUB_TOKEN=xyz\nHUB_HOST=0.0.0.0\n`,
    );
    const r1 = helper([join(d1, 'ecosystem.config.js')]);
    assert.deepEqual(
      [r1.kv.PORT_MCP, r1.kv.PORT_API, r1.kv.DB, r1.kv.TLS, r1.kv.HUB_TOKEN, r1.kv.HUB_HOST],
      ['5100', '5101', fwd(join(data, 'hub.db')), fwd(join(data, 'tls')), 'set', '0.0.0.0'],
    );
    writeFileSync(join(d1, '.env'), `DB_PATH=${fwd(join(T, 'x', 'hub.db'))}\n`);
    assert.equal(helper([join(d1, 'ecosystem.config.js')]).kv.DB, fwd(join(T, 'x', 'hub.db')));
  });
});

describe('ecosystem.config.js — 실행 폴더 가드(리포트 #2211 중-6)', () => {
  const G = join(T, 'layout');
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...args], {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
    });
  const main = join(G, 'main');
  const live = join(G, 'mcphub-live');
  const other = join(G, 'wt-other');
  const lone = join(G, 'lone', 'repo'); // 배포 구조 없는 저장소(공개 저장소를 받은 PC)
  const alien = join(G, 'alien', 'repo'); // 옆 mcphub-live 가 이 저장소의 worktree 가 아니다
  // pm2 자리의 가짜 입구 — 진짜 pm2 처럼 bin/pm2 가 require.main 이고 거기서 ecosystem 을 require 한다
  const PM2_BIN = join(G, 'fake', 'node_modules', 'pm2', 'bin', 'pm2');
  const PM2_LIB = join(G, 'fake', 'node_modules', 'pm2', 'lib', 'binaries', 'CLI.js');
  const LOADER =
    "try { require(process.argv[2]); console.log('LOADED'); } catch (e) { console.log('THREW ' + e.message); }\n";
  const setup = () => {
    mkdirSync(main, { recursive: true });
    copyFileSync(ECO, join(main, 'ecosystem.config.js'));
    git(main, 'init', '-q', '-b', 'main');
    git(main, 'add', '.');
    git(main, 'commit', '-q', '-m', 'a');
    git(main, 'worktree', 'add', '-q', '--detach', fwd(live));
    git(main, 'worktree', 'add', '-q', '--detach', fwd(other));
    for (const r of [lone, alien]) {
      mkdirSync(r, { recursive: true });
      copyFileSync(ECO, join(r, 'ecosystem.config.js'));
      git(r, 'init', '-q');
    }
    const alienLive = join(G, 'alien', 'mcphub-live');
    mkdirSync(alienLive);
    copyFileSync(ECO, join(alienLive, 'ecosystem.config.js'));
    git(alienLive, 'init', '-q'); // 다른 저장소
    for (const f of [PM2_BIN, PM2_LIB]) {
      mkdirSync(resolve(f, '..'), { recursive: true });
      writeFileSync(f, LOADER);
    }
  };
  const load = (entry: string, dir: string, env: NodeJS.ProcessEnv = cleanEnv()) =>
    execFileSync(process.execPath, [entry, join(dir, 'ecosystem.config.js')], {
      env,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
  const plain = (dir: string) =>
    execFileSync(
      process.execPath,
      ['-e', "require(process.argv[1]); console.log('LOADED')", join(dir, 'ecosystem.config.js')],
      {
        env: cleanEnv(),
        encoding: 'utf8',
        windowsHide: true,
      },
    ).trim();

  test('⑤ pm2 가 읽으면 본체 · 다른 worktree 는 던지고 실행 폴더는 그대로 · 배포 구조가 없거나 남의 mcphub-live 면 그대로 · pm2 가 아닌 읽기는 그대로', () => {
    setup();
    const m = load(PM2_BIN, main);
    assert.match(
      m,
      /^THREW .*의 ecosystem\.config\.js 로 pm2 를 부르지 않는다 — 라이브는 실행 폴더 .*mcphub-live 의 것을 쓴다/,
      m,
    );
    assert.match(
      m,
      /pm2 delete mcp-hub → pm2 start ".*mcphub-live[\\/]ecosystem\.config\.js" --only mcp-hub → pm2 save/,
      m,
    );
    assert.match(load(PM2_LIB, main), /^THREW /, 'pm2 의 lib 입구로 읽어도');
    assert.match(load(PM2_BIN, other), /^THREW /, '다른 worktree');
    assert.equal(load(PM2_BIN, live), 'LOADED', '실행 폴더');
    assert.equal(load(PM2_BIN, lone), 'LOADED', '배포 구조 없음');
    assert.equal(
      load(PM2_BIN, alien),
      'LOADED',
      '옆 mcphub-live 가 이 저장소의 worktree 가 아니다',
    );
    for (const d of [main, other, live]) assert.equal(plain(d), 'LOADED', `pm2 가 아닌 읽기(${d})`);
    // MCPHUB_LIVE_DIR — 배포 스크립트와 같은 덮기: 그 자리가 실행 폴더
    const env = cleanEnv({ MCPHUB_LIVE_DIR: other });
    assert.equal(load(PM2_BIN, other, env), 'LOADED');
    assert.match(load(PM2_BIN, live, env), /^THREW .*wt-other 의 것을 쓴다/);
    assert.match(load(PM2_BIN, main, env), /^THREW /);
  });

  test('⑤-c 8.3 짧은 이름으로 읽어도 같은 폴더로 본다 — git 이 적은 gitdir 은 긴 이름(12-02 CI 러너의 TEMP = RUNNER~1 꼴)', (t) => {
    if (process.platform !== 'win32') return t.skip('Windows 만(8.3 이름)');
    if (!existsSync(join(main, '.git'))) setup();
    // 짧은 이름 = Windows 가 주는 그대로(FSO) — 이 시험의 임시 자리(hub-env-XXXXXX)는 8 자를 넘어 짧은 이름이 따로 있다
    const shortOf = (p: string) =>
      spawnSync('powershell.exe', ['-NoProfile', '-Command', `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${p.replace(/'/g, "''")}').ShortPath`], {
        encoding: 'utf8',
        windowsHide: true,
      }).stdout.trim();
    const [sMain, sLive] = [shortOf(main), shortOf(live)];
    if (!sMain || sMain.toLowerCase() === main.toLowerCase()) return t.skip('이 볼륨은 8.3 이름을 만들지 않는다');
    assert.match(load(PM2_BIN, sMain), /^THREW /, `짧은 이름(${sMain})으로 읽은 본체도 던진다`);
    assert.equal(load(PM2_BIN, sLive), 'LOADED', `짧은 이름(${sLive})으로 읽은 실행 폴더는 그대로`);
  });

  test('⑤-b 가드는 pm2 에 실릴 앱 설정을 바꾸지 않는다 — 실행 폴더에서 푼 값 = 가드 없는 판', () => {
    // 배포의 ecosystem 대조(scripts/hub-env.cjs --apps)가 가드만 바뀐 판을 같다고 보려면 가드가 module.exports 에 아무것도 안 더해야 한다
    const src = readFileSync(ECO, 'utf8');
    const start = src.indexOf('(function liveFolderOnly() {');
    const end = src.indexOf('})();', start);
    assert.ok(start > 0 && end > start, '가드 블록을 못 찾았다');
    // 같은 폴더(같은 __dirname · 같은 .env)에서 가드 뺀 판 → 원래 판을 차례로 푼다(배포의 대조와 같은 방법)
    const d = join(T, 'guard-cmp');
    mkdirSync(d);
    writeFileSync(join(d, '.env'), 'HUB_HOST=0.0.0.0\nDB_PATH=x.db\n');
    const f = join(d, 'ecosystem.config.js');
    writeFileSync(f, src.slice(0, start) + src.slice(end + '})();'.length));
    const without = helper(['--apps', f]);
    copyFileSync(ECO, f);
    const withGuard = helper(['--apps', f]);
    assert.equal(without.status, 0, without.out);
    assert.equal(withGuard.out, without.out);
  });
});
