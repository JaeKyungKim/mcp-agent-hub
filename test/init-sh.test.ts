// init.sh — 새로 받은 소스 준비 · 띄우기(2026-10-29 소유자 "init.sh · 단계마다 (Y/n) · DB 는 복사하지 말고 표를 새로 만든다"
//   → "설치 한 번으로 바로 실행 · 정해진 시작 순서(pm2) · 설치할 때 로컬 CA · 데이터 폴더를 환경변수로")
//   ① 단계마다 묻는다 — n 이면 그 단계를 안 한다 · 엔터 = 기본(npm ci 둘 · DB 표 · 빌드 · pm2 = Y / 인증서 = N)
//   ② 만든 DB 의 스키마 = 시험 DB(test/setup-testdb.ts 의 MIGRATIONS)와 같다 — 새 drizzle/*.sql 을 한쪽에만 더하면 여기서 걸린다
//   ③ 이미 표가 있는 DB 는 기본(엔터) 그대로 · ④ 초기화 y 라도 포트에서 무엇이 받으면 거절(3) · ⑤ 비어 있으면 옛 파일을 옮기고 새로
//   ⑥ HUB_DATA_DIR 하나로 DB · 인증서 자리 · ⑦ pm2 는 허브 → 포트 → 대시보드 순서 · 거절 셋(.env HUB_LIVE_DATA · 이미 있는 앱 · 쓰는 포트)
//   ⑧ 인증서 y = 로컬 CA(--loopback-only) — 그 뒤 안내가 https
//   ⑩ DB 자리 = pm2 가 허브에 줄 값(11-12 리포트 #2211 중-7 — ecosystem 이 읽는 .env › 셸) · 셸과 다르면 멈춤(3) · ③ 의 포트 확인은 pm2 포트도
// npm · pm2 는 가짜(INIT_NPM · INIT_PM2) — 진짜 npm ci 는 이 저장소의 node_modules 를 갈아엎고, 진짜 pm2 는 이 PC 의 라이브 허브다.
// ecosystem · .env · 빌드 자리도 시험 것(INIT_ECOSYSTEM · INIT_ENV_FILE · INIT_UI_DIST). DB 단계 · 인증서는 진짜 스크립트를 돈다.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { MIGRATIONS, TEST_DB_PATH } from './setup-testdb';
import { freePort as freePortNumber } from './free-port';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'init.sh');
const fwd = (p: string) => p.replace(/\\/g, '/');
const OLD = new Date('2000-01-01T00:00:00Z');

let T = '';
let fakeNpm = '';
let fakePm2 = '';
let npmLog = '';
let pm2Log = '';
let noTls = '';
let dist = '';
let noEnv = '';

const lines = (f: string) =>
  existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : [];
const run = (answers: string, env: Record<string, string>, opts: { ecoGivesDb?: boolean; args?: string[] } = {}) => {
  for (const f of [npmLog, pm2Log]) if (existsSync(f)) rmSync(f);
  // ⛔ DB 자리를 늘 준다 — 비우면 init.sh 는 저장소의 ./hub.db(허브 PC 개발 폴더 = 라이브 DB)를 본다
  //    ecoGivesDb = 시험 ecosystem(INIT_ECOSYSTEM — .env 대신)이 DB_PATH · HUB_DATA_DIR 를 준다(⑩ · 그 시험은 ③ 에 y 를 안 한다)
  if (!env.DB_PATH && !env.HUB_DATA_DIR && !opts.ecoGivesDb) throw new Error('시험은 DB_PATH 나 HUB_DATA_DIR 를 준다');
  const r = spawnSync('bash', [SCRIPT, ...(opts.args ?? [])], {
    input: answers,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      DB_PATH: '', // setup-testdb 가 이 프로세스에 건 시험 DB 를 물려주지 않는다
      HUB_DATA_DIR: '',
      INIT_NPM: `node ${fwd(fakeNpm)}`,
      INIT_PM2: `node ${fwd(fakePm2)}`,
      INIT_FAKE_LOG: npmLog,
      FAKE_PM2_LOG: pm2Log,
      INIT_FAKE_REPO: REPO,
      INIT_ENV_FILE: noEnv,
      INIT_UI_DIST: dist,
      // ① ② 가 "깔려 있나"를 볼 자리 — 기본은 없는 자리(처음 설치) · 다시 돌리기 시험이 바꾼다
      INIT_ROOT_MODULES: fwd(join(T, 'no-root-modules')),
      INIT_UI_MODULES: fwd(join(T, 'no-ui-modules')),
      HUB_TLS_DIR: noTls, // 이 PC 의 저장소 옆 mcphub-tls(라이브 인증서)를 보지 않게 — 빈 자리
      // Korean output by default — these tests match the Korean lines (English = test/init-sh-lang.test.ts)
      HUB_SCRIPT_LANG: 'ko',
      ...env,
    },
  });
  return {
    status: r.status,
    out: `${r.stdout}${r.stderr}`,
    calls: lines(npmLog),
    pm2: lines(pm2Log),
  };
};
/** 답 — 단계 순서대로(①②③ … ⑥) · 사이에 끼는 물음(초기화 · LAN)은 부르는 쪽이 넣는다 */
const say = (...a: string[]) => a.map((x) => `${x}\n`).join('');

/** 스키마 — 원장(_migrations · apply-sql 만 만든다)과 sqlite 내부 색인은 뺀다 */
const schema = (p: string) => {
  const db = new Database(p, { readonly: true, fileMustExist: true });
  try {
    return db
      .prepare(
        "select type, name, tbl_name, sql from sqlite_master where name not like 'sqlite_autoindex%' and name != '_migrations' order by type, name",
      )
      .all();
  } finally {
    db.close();
  }
};
const marker = (p: string) => {
  const db = new Database(p, { readonly: true, fileMustExist: true });
  try {
    return db.prepare("select count(*) n from workspaces where id = 'init-marker'").get() as {
      n: number;
    };
  } finally {
    db.close();
  }
};
const putMarker = (p: string) => {
  const db = new Database(p);
  db.prepare("insert into workspaces (id, name) values ('init-marker', 'm')").run();
  db.close();
};
/** 지금 비어 있는 포트 하나 */
const freePort = async () => String(await freePortNumber());
/** 시험 ecosystem — 허브 포트(+ .env 에서 왔을 자리 칸)를 담는다(init.sh 가 scripts/hub-env.cjs 로 읽는 칸) */
const ecosystem = (mcp: string, api: string, more: Record<string, string> = {}) => {
  const f = join(T, `eco-${mcp}-${api}${Object.keys(more).length ? `-${Object.keys(more).join('-')}-${Date.now()}` : ''}.cjs`);
  const env = { PORT_MCP: mcp, PORT_API: api, ...more };
  writeFileSync(f, `module.exports = { apps: [{ name: 'mcp-hub', env: ${JSON.stringify(env)} }, { name: 'hub-ui', env: {} }] };\n`);
  return fwd(f);
};

before(() => {
  T = mkdtempSync(join(tmpdir(), 'init-sh-'));
  npmLog = join(T, 'npm.log');
  pm2Log = join(T, 'pm2.log');
  noTls = fwd(join(T, 'no-tls'));
  noEnv = fwd(join(T, 'no.env'));
  dist = join(T, 'dist');
  mkdirSync(dist);
  writeFileSync(join(dist, 'index.html'), '<!doctype html>');
  // 옛 빌드(소스보다 오래됨) — ⑤ 의 기본이 Y 다. 다시 돌리기 시험은 지금 시각으로 바꾼다
  utimesSync(join(dist, 'index.html'), OLD, OLD);
  dist = fwd(dist);
  // 가짜 npm — `ci`(조용히 · 오류만) · `run build` 만 · 부른 자리(저장소 기준)와 명령을 한 줄씩
  fakeNpm = join(T, 'fake-npm.cjs');
  writeFileSync(
    fakeNpm,
    [
      "const fs = require('fs'), path = require('path');",
      'let a = process.argv.slice(2).join(" ");',
      "if (a === 'ci --no-fund --no-audit --loglevel=error') a = 'ci';",
      "if (a !== 'ci' && a !== 'run build') process.exit(2);",
      "if (a === 'run build' && process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING !== 'true') process.exit(3);",
      "fs.appendFileSync(process.env.INIT_FAKE_LOG, a + ' ' + (path.relative(process.env.INIT_FAKE_REPO, process.cwd()) || '.') + '\\n');",
    ].join('\n'),
  );
  // 가짜 pm2 — jlist(FAKE_PM2_JLIST · 없으면 빈 목록) · describe(FAKE_PM2_HAVE 에 있으면 0) · delete ·
  // start --only <앱>(ecosystem) · start <앱>(이름 = 멈춘 앱 다시) — 그 앱의 포트를 15초 듣는 자식을 남긴다(떠 있는 척)
  fakePm2 = join(T, 'fake-pm2.cjs');
  writeFileSync(
    fakePm2,
    [
      "const fs = require('fs'), { spawn } = require('child_process');",
      'const [cmd, ...rest] = process.argv.slice(2);',
      "const byName = cmd === 'start' && !rest.includes('--only');",
      "const app = cmd === 'start' && !byName ? rest[rest.indexOf('--only') + 1] : rest[0];",
      "fs.appendFileSync(process.env.FAKE_PM2_LOG, cmd + (app ? ' ' + app : '') + (byName ? ' (이름)' : '') + '\\n');",
      "if (cmd === 'jlist') { process.stdout.write(process.env.FAKE_PM2_JLIST || '[]'); process.exit(0); }",
      "if (cmd === 'describe') process.exit((process.env.FAKE_PM2_HAVE || '').split(',').includes(app) ? 0 : 1);",
      "if (cmd === 'delete') process.exit(0);",
      "if (cmd !== 'start') process.exit(2);",
      'const port = JSON.parse(process.env.FAKE_PM2_PORTS)[app];',
      "const code = `require('net').createServer((s) => s.destroy()).listen(${port}, '127.0.0.1'); setTimeout(() => process.exit(0), 15000);`;",
      "spawn(process.execPath, ['-e', code], { detached: true, stdio: 'ignore' }).unref();",
    ].join('\n'),
  );
});
after(() => rmSync(T, { recursive: true, force: true }));

describe('init.sh', () => {
  test('① 단계마다 묻는다 — 모두 n 이면 npm 도 DB 도 pm2 도 안 한다', () => {
    const db = fwd(join(T, 'none.db'));
    const r = run(say('n', 'n', 'n', 'n', 'n', 'n'), { DB_PATH: db });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.calls, []);
    assert.deepEqual(r.pm2, ['jlist'], '목록 읽기(어디서 도나)만 — 띄우지 · 지우지 않는다');
    assert.equal(existsSync(db), false, 'DB 파일이 생겼다');
    assert.match(r.out, /\[Y\/n\]/);
    assert.match(r.out, /표가 없습니다/); // 띄우기 전에 알린다
    assert.match(r.out, /앞에서 띄우기\(http\)/);
    // 평문 허브는 로그인이 없다 — 첫 계정 안내를 싣지 않는다(11-25 · 백로그 96판 §08)
    assert.match(r.out, /평문 = 인증이 없다 · 로그인은 HTTPS 허브만/);
    assert.doesNotMatch(r.out, /\/setup(?![-\w])/);
  });

  // audit #3780 A-6 — the folders next to the clone (certificates · sign-in keys · files · git mirrors) are shared with another hub's clone there
  test('folders already next to the clone are named before the DB step · not when HUB_DATA_DIR keeps them apart', () => {
    const parent = join(T, 'two-clones');
    for (const d of ['clone', 'mcphub-keys', 'mcphub-files']) mkdirSync(join(parent, d), { recursive: true });
    const eco = join(parent, 'eco.cjs');
    writeFileSync(eco, `module.exports = { apps: [{ name: 'mcp-hub', cwd: ${JSON.stringify(join(parent, 'clone'))}, env: {} }, { name: 'hub-ui', env: {} }] };\n`);
    const apart = { HUB_KEYS_DIR: '', HUB_FILES_DIR: '', FEATURE_GUIDE_CLONES_DIR: '', INIT_ECOSYSTEM: fwd(eco) };
    const shared = run(say('n', 'n', 'n', 'n', 'n', 'n'), { DB_PATH: fwd(join(T, 'none-sib.db')), ...apart });
    assert.equal(shared.status, 0, shared.out);
    const at = shared.out.indexOf('이미 있는 폴더를 씁니다: mcphub-keys mcphub-files\n');
    assert.ok(at > 0 && at < shared.out.indexOf('③ DB 표 만들기'), shared.out);
    assert.match(shared.out, /HUB_DATA_DIR 를 주세요/);
    const own = run(say('n', 'n', 'n', 'n', 'n', 'n'), { HUB_DATA_DIR: fwd(join(T, 'own-data')), ...apart });
    assert.equal(own.status, 0, own.out);
    assert.doesNotMatch(own.out, /이미 있는 폴더를 씁니다/);
  });

  test('⭐ Node below package.json engines — warns and asks · default = stop before any step · y = go on (audit #3780 A-4)', () => {
    const db = fwd(join(T, 'none-node.db'));
    const pkg = join(T, 'pkg-node99.json');
    writeFileSync(pkg, JSON.stringify({ engines: { node: '>=99' } }));
    const stop = run('\n', { DB_PATH: db, INIT_PACKAGE_JSON: fwd(pkg) });
    assert.equal(stop.status, 1, stop.out);
    assert.match(stop.out, /Node 99 이상이 필요합니다\(package\.json engines\)/);
    assert.doesNotMatch(stop.out, /① 서버 의존성/, 'stops before the first step');
    const go = run(say('y', 'n', 'n', 'n', 'n', 'n', 'n'), { DB_PATH: db, INIT_PACKAGE_JSON: fwd(pkg) });
    assert.equal(go.status, 0, go.out);
    assert.match(go.out, /① 서버 의존성/);
    const real = run(say('n', 'n', 'n', 'n', 'n', 'n'), { DB_PATH: db });
    assert.doesNotMatch(real.out, /이상이 필요합니다/, "this repo's own engines — no warning on the Node running the tests");
  });

  test('① 엔터(기본) — npm ci 둘 · DB 표 · 인증서는 안 만듦 · 빌드 · pm2 로 허브 → 대시보드', async () => {
    const db = fwd(join(T, 'enter.db'));
    const [mcp, api, ui] = [await freePort(), await freePort(), await freePort()];
    const r = run(say('', '', '', '', '', ''), {
      DB_PATH: db,
      INIT_ECOSYSTEM: ecosystem(mcp, api),
      PORT_UI: ui,
      FAKE_PM2_PORTS: JSON.stringify({ 'mcp-hub': Number(api), 'hub-ui': Number(ui) }),
    });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.calls, ['ci .', 'ci hub-ui', 'run build hub-ui']);
    assert.deepEqual(r.pm2, ['jlist', 'start mcp-hub', 'start hub-ui']);
    assert.ok(existsSync(db), r.out);
    assert.equal(existsSync(join(noTls, 'ca.pem')), false, '기본 n 인데 인증서가 생겼다');
    assert.match(r.out, /떴습니다\(pm2\)/);
  });

  test('② 만든 DB 의 스키마 = 시험 DB 와 같다(복사 아님 · drizzle/*.sql 전부 · 같은 순서)', () => {
    const files = readdirSync(join(REPO, 'drizzle'))
      .filter((f) => /^0.*\.sql$/.test(f))
      .map((f) => f.replace(/\.sql$/, ''))
      .sort();
    assert.deepEqual(
      files,
      MIGRATIONS,
      'drizzle/*.sql 과 test/setup-testdb.ts 의 MIGRATIONS 가 다르다 — 둘 다 고친다',
    );
    const db = fwd(join(T, 'schema.db'));
    const r = run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(schema(db), schema(TEST_DB_PATH));
    const d = new Database(db, { readonly: true });
    const done = (
      d.prepare('select name from _migrations order by name').all() as { name: string }[]
    ).map((x) => x.name);
    const rows = (
      d.prepare("select count(*) n from sqlite_master where type = 'trigger'").get() as {
        n: number;
      }
    ).n;
    d.close();
    assert.deepEqual(done, files);
    assert.ok(rows > 0, '트리거가 없다');
    assert.match(r.out, new RegExp(`적용 ${files.length}/${files.length}`));
  });

  test('③ 이미 표가 있으면 기본(엔터)은 그대로 둔다', () => {
    const db = fwd(join(T, 'keep.db'));
    assert.equal(run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db }).status, 0);
    putMarker(db);
    const r = run(say('n', 'n', 'y', '', 'n', 'n', 'n'), { DB_PATH: db });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /\[y\/N\]/);
    assert.match(r.out, /그대로 둠/);
    assert.equal(marker(db).n, 1, '기존 행이 사라졌다');
    assert.deepEqual(
      readdirSync(T).filter((f) => f.startsWith('keep.db.before-init-')),
      [],
    );
  });

  describe('초기화(y)', () => {
    let srv: Server;
    let busy = '';
    before(async () => {
      srv = createServer((s) => s.destroy());
      await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
      busy = String((srv.address() as AddressInfo).port);
    });
    after(() => new Promise<void>((ok) => srv.close(() => ok())));

    test('④ 포트에서 무엇이 받으면 거절(3) — 파일은 그대로', async () => {
      const db = fwd(join(T, 'busy.db'));
      assert.equal(run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db }).status, 0);
      putMarker(db);
      const r = run(say('n', 'n', 'y', 'y'), {
        DB_PATH: db,
        PORT_MCP: await freePort(),
        PORT_API: busy,
      });
      assert.equal(r.status, 3, r.out);
      assert.match(r.out, new RegExp(`포트 ${busy}`));
      assert.equal(marker(db).n, 1);
      assert.deepEqual(
        readdirSync(T).filter((f) => f.startsWith('busy.db.before-init-')),
        [],
      );
    });

    test('⑤ 비어 있으면 옛 파일을 옮기고(지우지 않음) 새로 만든다', async () => {
      const db = fwd(join(T, 'reset.db'));
      assert.equal(run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db }).status, 0);
      putMarker(db);
      // pm2 포트(ecosystem · 11-12 중-7 — 이제 그것도 본다)도 빈 포트로 — 저장소 ecosystem 의 기본 4000 · 4001 은 이 PC 라이브가 쥐고 있을 수 있다
      const r = run(say('n', 'n', 'y', 'y', 'n', 'n', 'n'), {
        DB_PATH: db,
        PORT_MCP: await freePort(),
        PORT_API: await freePort(),
        INIT_ECOSYSTEM: ecosystem(await freePort(), await freePort()),
      });
      assert.equal(r.status, 0, r.out);
      const moved = readdirSync(T).filter((f) => /^reset\.db\.before-init-[0-9-]+$/.test(f));
      assert.equal(moved.length, 1, r.out);
      assert.equal(marker(join(T, moved[0])).n, 1, '옛 파일에 기존 행이 없다');
      assert.equal(marker(db).n, 0, '새 DB 에 옛 행이 있다');
      assert.deepEqual(schema(db), schema(TEST_DB_PATH));
    });
  });

  test('⑥ HUB_DATA_DIR 하나로 — DB 는 그 아래 hub.db(폴더를 만든다) · 인증서 자리는 그 아래 tls', () => {
    const data = fwd(join(T, 'data', 'nested'));
    const r = run(say('n', 'n', 'y', 'n', 'n', 'n'), { HUB_DATA_DIR: data, HUB_TLS_DIR: '' });
    assert.equal(r.status, 0, r.out);
    assert.ok(existsSync(join(data, 'hub.db')), r.out);
    assert.deepEqual(schema(join(data, 'hub.db')), schema(TEST_DB_PATH));
    assert.ok(r.out.includes(`${data}/tls`), r.out); // ④ 의 물음이 그 자리를 말한다
    assert.ok(r.out.includes(`HUB_DATA_DIR=${data} `), r.out); // 띄우는 명령에도 실린다
  });

  describe('⑦ pm2 거절', () => {
    let db = '';
    before(() => {
      db = fwd(join(T, 'pm2.db'));
      assert.equal(run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db }).status, 0);
    });
    const go = async (env: Record<string, string>) => {
      const [mcp, api] = [await freePort(), await freePort()];
      return run(say('n', 'n', 'n', 'n', 'n', 'y'), {
        DB_PATH: db,
        INIT_ECOSYSTEM: ecosystem(mcp, api),
        PORT_UI: await freePort(),
        FAKE_PM2_PORTS: '{}',
        ...env,
      });
    };
    const other = JSON.stringify([{ name: 'mcp-hub', pm2_env: { pm_cwd: fwd(join(T, 'elsewhere')), status: 'online' } }]);
    test('⑦ .env 에 HUB_LIVE_DATA 값 = 라이브 자료가 있는 폴더 — 띄우지 않는다(3)', async () => {
      const envFile = join(T, 'dev.env');
      writeFileSync(envFile, '# x\nHUB_LIVE_DATA=1\n');
      const r = await go({ INIT_ENV_FILE: fwd(envFile) });
      assert.equal(r.status, 3, r.out);
      assert.match(r.out, /HUB_LIVE_DATA 가 있습니다/);
      assert.deepEqual(r.pm2, ['jlist'], '어디서 도는지 읽기만 했다');
    });
    test('⑦ 빈 HUB_LIVE_DATA · 주석 · 걷힌 HUB_TOKEN 은 거절하지 않는다', async () => {
      const envFile = join(T, 'empty.env');
      writeFileSync(envFile, '# HUB_LIVE_DATA=1\nHUB_LIVE_DATA=\nHUB_TOKEN=abc\n');
      const r = await go({ INIT_ENV_FILE: fwd(envFile), FAKE_PM2_JLIST: other });
      assert.equal(r.status, 3, r.out); // 다음 거절(다른 폴더의 앱)까지 간다
      assert.match(r.out, /다른 폴더의 것입니다/);
      assert.doesNotMatch(r.out, /HUB_LIVE_DATA|HUB_TOKEN/);
    });
    test('⑦ pm2 의 mcp-hub 가 다른 폴더의 것이면 덮지 않는다(3)', async () => {
      const r = await go({ FAKE_PM2_JLIST: other });
      assert.equal(r.status, 3, r.out);
      assert.match(r.out, /다른 폴더의 것입니다/);
      assert.deepEqual(r.pm2, ['jlist']);
    });
    test('⑦ pm2 목록을 못 읽었는데 그 이름이 있으면 덮지 않는다(3)', async () => {
      const r = await go({ FAKE_PM2_JLIST: 'oops', FAKE_PM2_HAVE: 'mcp-hub' });
      assert.equal(r.status, 3, r.out);
      assert.match(r.out, /어느 폴더 것인지 못 읽었습니다/);
      assert.deepEqual(r.pm2, ['jlist', 'describe mcp-hub']);
    });
    test('⑦ 허브 포트에서 무엇이 받으면 겹쳐 띄우지 않는다(3)', async () => {
      const srv = createServer((s) => s.destroy());
      await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
      const busy = String((srv.address() as AddressInfo).port);
      try {
        const r = await go({ INIT_ECOSYSTEM: ecosystem(await freePort(), busy) });
        assert.equal(r.status, 3, r.out);
        assert.match(r.out, new RegExp(`포트 ${busy}`));
        assert.deepEqual(r.pm2, ['jlist']);
      } finally {
        await new Promise<void>((ok) => srv.close(() => ok()));
      }
    });
    test('⑦ ::1 로만 받는 대시보드 포트도 쓰는 중으로 본다(3) — vite 는 IPv6 로만 열 때가 있다', async (t) => {
      const v6 = createServer((s) => s.destroy());
      const up = await new Promise<boolean>((ok) => {
        v6.once('error', () => ok(false));
        v6.listen(0, '::1', () => ok(true));
      });
      if (!up) return t.skip('이 기계에 IPv6 루프백이 없다');
      const busy = String((v6.address() as AddressInfo).port);
      try {
        const r = await go({ PORT_UI: busy });
        assert.equal(r.status, 3, r.out);
        assert.match(r.out, new RegExp(`포트 ${busy}`));
      } finally {
        await new Promise<void>((ok) => v6.close(() => ok()));
      }
    });
  });

  // 11-12 리포트 #2211 중-7: init.sh 는 DB 자리를 셸 env 에서, pm2 허브는 .env(ecosystem)에서 읽었다 — .env 에 HUB_DATA_DIR 를 두면 ③ 은
  // ./hub.db 에 표를 깔고 ⑥ 허브는 빈 DB 로 "떴습니다". 시험의 ecosystem(INIT_ECOSYSTEM)이 .env 에서 읽었을 칸을 그대로 준다.
  describe('⑩ DB 자리 = pm2 가 허브에 줄 값(.env) — 셸과 다르면 멈춘다', () => {
    /** 표를 깐 DB(apply-sql --create — init.sh ③ 과 같은 길) */
    const tables = (p: string) => {
      const a = spawnSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/apply-sql.ts', '--create', ...MIGRATIONS.map((m) => `drizzle/${m}.sql`)],
        { cwd: REPO, env: { ...process.env, DB_PATH: p }, encoding: 'utf8' },
      );
      assert.equal(a.status, 0, `${a.stdout}${a.stderr}`);
    };

    test('⑩-a .env 가 HUB_DATA_DIR 를 주고 셸은 안 주면 — ③ · ⑥ 이 그 자리를 본다(./hub.db 아님) · 표가 있으면 pm2 로 띄운다', async () => {
      const data = fwd(join(T, 'eco-data'));
      mkdirSync(data, { recursive: true });
      tables(`${data}/hub.db`);
      const [mcp, api, ui] = [await freePort(), await freePort(), await freePort()];
      const r = run(
        say('n', 'n', 'n', 'n', 'n', 'y'),
        {
          INIT_ECOSYSTEM: ecosystem(mcp, api, { HUB_DATA_DIR: data }),
          PORT_UI: ui,
          FAKE_PM2_PORTS: JSON.stringify({ 'mcp-hub': Number(api), 'hub-ui': Number(ui) }),
        },
        { ecoGivesDb: true },
      );
      assert.equal(r.status, 0, r.out);
      assert.ok(r.out.includes(`③ DB 표 만들기 — ${data}/hub.db 에`), r.out);
      assert.ok(r.out.includes(`자료 폴더(HUB_DATA_DIR) = ${data}`), r.out);
      assert.deepEqual(r.pm2, ['jlist', 'start mcp-hub', 'start hub-ui']);
      assert.match(r.out, /떴습니다\(pm2\)/);
    });

    test('⑩-b 셸 DB_PATH 와 .env 의 DB_PATH 가 다르면 멈춘다(3) — 아무것도 안 한다', async () => {
      const shellDb = fwd(join(T, 'shell-side.db'));
      const envDb = fwd(join(T, 'env-side.db'));
      const [mcp, api] = [await freePort(), await freePort()];
      const r = run(say('y', 'y', 'y', 'n', 'y', 'y'), { DB_PATH: shellDb, INIT_ECOSYSTEM: ecosystem(mcp, api, { DB_PATH: envDb }) });
      assert.equal(r.status, 3, r.out);
      assert.ok(r.out.includes(shellDb) && r.out.includes(envDb), r.out);
      assert.match(r.out, /하나로 맞추고 다시/);
      assert.deepEqual(r.calls, [], 'npm 을 불렀다');
      assert.deepEqual(r.pm2, [], 'pm2 를 불렀다');
      assert.equal(existsSync(shellDb), false, '셸 쪽 DB 를 만들었다');
      assert.equal(existsSync(envDb), false);
    });

    test(
      '⑩-f Windows — 셸 · .env 의 DB 자리가 대소문자만 다르면(드라이브 글자) 같은 자리다 · 멈추지 않고 그 자리에 표를 깐다(11-13 리포트 #2211 묶음 E 남은 위험)',
      { skip: process.platform !== 'win32' && 'Windows 만 — 다른 OS 는 대소문자가 다르면 다른 파일' },
      async () => {
        const envDb = fwd(join(T, 'case-side.db'));
        const flip = (p: string) => (p[0] === p[0].toUpperCase() ? p[0].toLowerCase() : p[0].toUpperCase()) + p.slice(1);
        const shellDb = flip(envDb);
        assert.notEqual(shellDb, envDb, '드라이브 글자의 대소문자를 바꿨다');
        const [mcp, api] = [await freePort(), await freePort()];
        const r = run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: shellDb, INIT_ECOSYSTEM: ecosystem(mcp, api, { DB_PATH: envDb }) });
        assert.equal(r.status, 0, r.out);
        assert.doesNotMatch(r.out, /하나로 맞추고 다시/);
        assert.deepEqual(schema(envDb), schema(TEST_DB_PATH));
      },
    );

    test('⑩-c 셸 · .env 가 같은 자리면 그대로 — 그 자리에 표를 깐다', async () => {
      const data = fwd(join(T, 'same-data'));
      const [mcp, api] = [await freePort(), await freePort()];
      const r = run(say('n', 'n', 'y', 'n', 'n', 'n'), { HUB_DATA_DIR: data, INIT_ECOSYSTEM: ecosystem(mcp, api, { HUB_DATA_DIR: data }) });
      assert.equal(r.status, 0, r.out);
      assert.deepEqual(schema(join(data, 'hub.db')), schema(TEST_DB_PATH));
    });

    test('⑩-e 앞에서 띄우는 명령에 .env 의 DB_PATH 가 실린다(허브는 .env 를 안 읽는다)', async () => {
      const envDb = fwd(join(T, 'front.db'));
      const [mcp, api] = [await freePort(), await freePort()];
      const r = run(say('n', 'n', 'n', 'n', 'n', 'n'), { INIT_ECOSYSTEM: ecosystem(mcp, api, { DB_PATH: envDb }) }, { ecoGivesDb: true });
      assert.equal(r.status, 0, r.out);
      assert.ok(r.out.includes(`DB_PATH=${envDb} `), r.out);
      assert.ok(r.out.includes(`③ DB 표 만들기 — ${envDb} 에`), r.out);
    });

    test('⑩-d ③ 초기화 · 빠진 drizzle 넣기의 "허브가 떠 있나"는 pm2 포트(.env)도 본다', async () => {
      const db = fwd(join(T, 'eco-port.db'));
      tables(db);
      putMarker(db);
      const srv = createServer((x) => x.destroy());
      await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
      const busy = String((srv.address() as AddressInfo).port);
      try {
        // 셸 포트는 비었고 pm2 포트(.env 의 PORT_API)에서 허브가 받는다 — 초기화(y)는 거절(3) · 옮기지 않는다
        const r = run(say('n', 'n', 'y', 'y'), {
          DB_PATH: db,
          PORT_MCP: await freePort(),
          PORT_API: await freePort(),
          INIT_ECOSYSTEM: ecosystem(await freePort(), busy),
        });
        assert.equal(r.status, 3, r.out);
        assert.match(r.out, new RegExp(`포트 ${busy}`));
        assert.equal(marker(db).n, 1);
        assert.deepEqual(readdirSync(T).filter((x) => x.startsWith('eco-port.db.before-init-')), []);
      } finally {
        await new Promise<void>((ok) => srv.close(() => ok()));
      }
    });
  });

  test('⑧ 인증서 y — 로컬 CA(127.0.0.1 · localhost 만) · 그 뒤 안내가 https', () => {
    const tls = fwd(join(T, 'tls'));
    const r = run(say('n', 'n', 'n', 'y', '', 'n', 'n'), {
      DB_PATH: fwd(join(T, 'tls.db')),
      HUB_TLS_DIR: tls,
    });
    assert.equal(r.status, 0, r.out);
    for (const f of ['ca.pem', 'ca.key', 'hub.pem', 'hub.key', 'ca.crl'])
      assert.ok(existsSync(join(tls, f)), `${f} 없음 · ${r.out}`);
    // 기본(LAN? n) = 루프백만 — 서버 인증서에 LAN 주소가 없다
    const san = new X509Certificate(readFileSync(join(tls, 'hub.pem'))).subjectAltName ?? '';
    const ips = [...san.matchAll(/IP Address:([^,\s]+)/g)].map((m) => m[1]);
    assert.ok(ips.length > 0, san);
    assert.deepEqual(
      ips.filter((ip) => !/^(127\.|0:0:0:0:0:0:0:1$|::1$)/.test(ip)),
      [],
      `LAN 주소가 들어갔다: ${san}`,
    );
    assert.match(r.out, /앞에서 띄우기\(https\)/);
    assert.match(r.out, /ca\.pem 을 믿어야/);
    // 11-25 #3096 · 백로그 96판 §08: HTTPS 허브의 다음 할 일 = 첫 계정(계정이 0 인 동안은 인증이 없다)
    // 127.0.0.1 = the same address name as the dashboard line and the hub's SETUP_URL (login cookie per name · audit #3780 A-7)
    assert.match(r.out, /첫 계정: 이 PC 브라우저 https:\/\/127\.0\.0\.1:\d+\/setup/);
    assert.match(r.out, /계정이 아직 없다/);
    assert.doesNotMatch(r.out, /평문 = 인증이 없다/);
    // 다시 돌리면 묻지 않고 그대로 쓴다
    const again = run(say('n', 'n', 'n', 'n', 'n'), {
      DB_PATH: fwd(join(T, 'tls.db')),
      HUB_TLS_DIR: tls,
    });
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /이미 있습니다\(그대로 씀/);
  });

  // 10-30 소유자 "설치된 상태에서 다시 실행하면 오류 같은 것이 나온다 — 매끄럽게"
  describe('⑨ 다시 돌리기 — 이미 된 단계는 알아보고 기본 n', () => {
    /** npm 이 설치 때 남기는 숨은 lock(node_modules/.package-lock.json) — stale 이면 판 하나를 바꾼다 */
    const mods = (name: string, lockDir: string, stale = false) => {
      const d = join(T, name);
      mkdirSync(d, { recursive: true });
      const { packages } = JSON.parse(readFileSync(join(lockDir, 'package-lock.json'), 'utf8'));
      delete packages[''];
      if (stale) {
        const k = Object.keys(packages)[0];
        packages[k] = { ...packages[k], version: '0.0.0-stale' };
      }
      writeFileSync(join(d, '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages }));
      return fwd(d);
    };
    const UI = join(REPO, 'hub-ui');
    const jlist = (hub?: string, ui?: string) =>
      JSON.stringify([
        ...(hub ? [{ name: 'mcp-hub', pm2_env: { pm_cwd: REPO, status: hub } }] : []),
        ...(ui ? [{ name: 'hub-ui', pm2_env: { pm_cwd: UI, status: ui } }] : []),
      ]);
    let db = '';
    before(() => {
      db = fwd(join(T, 're.db'));
      assert.equal(run(say('n', 'n', 'y', 'n', 'n', 'n'), { DB_PATH: db }).status, 0);
    });
    const ports = async () => {
      const [mcp, api, ui] = [await freePort(), await freePort(), await freePort()];
      return {
        DB_PATH: db,
        INIT_ECOSYSTEM: ecosystem(mcp, api),
        PORT_MCP: mcp,
        PORT_API: api,
        PORT_UI: ui,
        FAKE_PM2_PORTS: JSON.stringify({ 'mcp-hub': Number(api), 'hub-ui': Number(ui) }),
      };
    };

    test('⑨ ① ② 깔린 것이 lock 과 같으면 엔터 = 안 깐다 · 다르면 엔터 = 다시 깐다', async () => {
      const env = await ports();
      const same = run(say('', '', 'n', 'n', 'n', 'n'), {
        ...env,
        INIT_ROOT_MODULES: mods('m-root', REPO),
        INIT_UI_MODULES: mods('m-ui', UI),
      });
      assert.equal(same.status, 0, same.out);
      assert.deepEqual(same.calls, []);
      assert.match(same.out, /① 서버 의존성 — 이미 깔려 있습니다/);
      assert.match(same.out, /② 대시보드 의존성 — 이미 깔려 있습니다/);
      const diff = run(say('', '', 'n', 'n', 'n', 'n'), {
        ...env,
        INIT_ROOT_MODULES: mods('m-root-stale', REPO, true),
        INIT_UI_MODULES: mods('m-ui', UI),
      });
      assert.equal(diff.status, 0, diff.out);
      assert.deepEqual(diff.calls, ['ci .']);
      assert.match(diff.out, /① 서버 의존성 — 깔린 것이 package-lock\.json 과 다릅니다/);
    });

    test('⑨ 이 폴더의 앱이 pm2 로 떠 있으면 npm ci 를 하지 않는다(Windows EPERM) · ⑥ 은 그대로 둔다', async () => {
      const r = run(say('', '', 'n', 'n', 'n', ''), {
        ...(await ports()),
        INIT_ROOT_MODULES: mods('m-root-stale', REPO, true),
        INIT_UI_MODULES: mods('m-ui-stale', UI, true),
        FAKE_PM2_JLIST: jlist('online', 'online'),
      });
      assert.equal(r.status, 0, r.out);
      assert.deepEqual(r.calls, [], 'npm ci 를 했다');
      assert.match(r.out, /이 폴더의 mcp-hub 이 pm2 로 떠 있어 하지 않습니다/);
      assert.match(r.out, /이 폴더의 hub-ui 이 pm2 로 떠 있어 하지 않습니다/);
      assert.match(r.out, /⑥ pm2 — 이 폴더의 허브\(mcp-hub\)와 대시보드\(hub-ui\)가 이미 떠 있습니다/);
      assert.deepEqual(r.pm2, ['jlist'], '떠 있는 것을 건드렸다');
      assert.match(r.out, /떴습니다\(pm2\)/);
      assert.doesNotMatch(r.out, /✗/);
    });

    test('⑨ ⑥ 하나만 떠 있으면 나머지만 · 멈춰 있으면 이름으로 다시 · 다시 띄우기(y) = delete + start', async () => {
      const one = run(say('n', 'n', 'n', 'n', 'n', ''), { ...(await ports()), FAKE_PM2_JLIST: jlist('online') });
      assert.equal(one.status, 0, one.out);
      assert.deepEqual(one.pm2, ['jlist', 'start hub-ui']);
      assert.match(one.out, /mcp-hub — 이미 떠 있습니다\(그대로\)/);

      const stopped = run(say('n', 'n', 'n', 'n', 'n', ''), { ...(await ports()), FAKE_PM2_JLIST: jlist('stopped', 'stopped') });
      assert.equal(stopped.status, 0, stopped.out);
      assert.deepEqual(stopped.pm2, ['jlist', 'start mcp-hub (이름)', 'start hub-ui (이름)']);

      const again = run(say('n', 'n', 'n', 'n', 'n', 'y'), { ...(await ports()), FAKE_PM2_JLIST: jlist('online', 'online') });
      assert.equal(again.status, 0, again.out);
      assert.deepEqual(again.pm2, ['jlist', 'delete hub-ui', 'delete mcp-hub', 'start mcp-hub', 'start hub-ui']);

      const envFile = join(T, 'dev2.env');
      writeFileSync(envFile, 'HUB_LIVE_DATA=1\n');
      const dev = run(say('n', 'n', 'n', 'n', 'n', 'y'), {
        ...(await ports()),
        FAKE_PM2_JLIST: jlist('online', 'online'),
        INIT_ENV_FILE: fwd(envFile),
      });
      assert.equal(dev.status, 3, dev.out);
      assert.deepEqual(dev.pm2, ['jlist'], '라이브 자료가 있는 폴더인데 지웠다');
    });

    test('⑨ ⑤ 빌드가 대시보드 소스보다 새것이면 엔터 = 다시 안 빌드', async () => {
      const f = join(T, 'dist', 'index.html');
      utimesSync(f, new Date(), new Date());
      try {
        const r = run(say('n', 'n', 'n', 'n', '', 'n'), await ports());
        assert.equal(r.status, 0, r.out);
        assert.deepEqual(r.calls, []);
        assert.match(r.out, /⑤ 대시보드 빌드 — 이미 있습니다\(대시보드 소스보다 새것\)/);
      } finally {
        utimesSync(f, OLD, OLD);
      }
    });

    test('⑨ ⑤ what the dashboard shares with the hub counts as a source of it — the scenario engine, the samples, the contract: a build older than any of them is stale', () => {
      // the function itself, in a small tree of its own: the files of this repository keep their times
      const root = join(T, 'built');
      const files = {
        ui: join(root, 'hub-ui', 'src', 'App.tsx'),
        engine: join(root, 'src', 'scenarios', 'engine', 'game.ts'),
        samples: join(root, 'src', 'scenarios', 'samples', 'tiles.png'),
        wire: join(root, 'src', 'scenarios', 'wire.ts'),
        store: join(root, 'src', 'scenarios', 'store.ts'),
        dist: join(root, 'dist', 'index.html'),
      };
      for (const f of Object.values(files)) {
        mkdirSync(join(f, '..'), { recursive: true });
        writeFileSync(f, '');
      }
      for (const f of Object.values(files)) utimesSync(join(f, '..'), OLD, OLD); // find looks at the folders too
      const fn = /^ui_built\(\) \{[\s\S]*?^\}/m.exec(readFileSync(SCRIPT, 'utf8'))?.[0];
      assert.ok(fn, 'ui_built is not in init.sh any more');
      const fresh = (newer: keyof typeof files) => {
        for (const [k, f] of Object.entries(files)) utimesSync(f, OLD, k === newer ? new Date('2001-01-01T00:00:00Z') : OLD);
        return spawnSync('bash', ['-c', `${fn}\nUI_DIST=dist\nui_built`], { cwd: root, encoding: 'utf8' }).status === 0;
      };
      const got = Object.fromEntries((Object.keys(files) as (keyof typeof files)[]).map((k) => [k, fresh(k)]));
      assert.deepEqual(got, { ui: false, engine: false, samples: false, wire: false, store: true, dist: true });
    });

    describe('③ 새로 생긴 drizzle 파일', () => {
      const files = readdirSync(join(REPO, 'drizzle'))
        .filter((f) => /^0.*\.sql$/.test(f))
        .sort();
      /** 마지막 파일만 빠진 DB(소스를 새로 받기 전) + 표식 한 줄 */
      const older = (name: string) => {
        const p = fwd(join(T, name));
        const a = spawnSync(
          process.execPath,
          ['--import', 'tsx', 'scripts/apply-sql.ts', '--create', ...files.slice(0, -1).map((f) => `drizzle/${f}`)],
          { cwd: REPO, env: { ...process.env, DB_PATH: p }, encoding: 'utf8' },
        );
        assert.equal(a.status, 0, `${a.stdout}${a.stderr}`);
        putMarker(p);
        return p;
      };
      const applied = (p: string) => {
        const d = new Database(p, { readonly: true });
        try {
          return (d.prepare('select count(*) n from _migrations').get() as { n: number }).n;
        } finally {
          d.close();
        }
      };

      test('⑨ ③ 표가 있으면 그대로 두고 빠진 파일만 백업 뒤 넣는다', async () => {
        const p = older('pending.db');
        const r = run(say('n', 'n', 'y', '', '', 'n', 'n', 'n'), { ...(await ports()), DB_PATH: p });
        assert.equal(r.status, 0, r.out);
        assert.match(r.out, new RegExp(`아직 안 들어간 파일 1개.*${files.at(-1)}`));
        assert.match(r.out, new RegExp(`적용 ${files.length}/${files.length}`));
        assert.equal(marker(p).n, 1, '기존 행이 사라졌다');
        assert.deepEqual(schema(p), schema(TEST_DB_PATH));
        const bak = readdirSync(T).filter((f) => /^pending\.db\.pre-init-[0-9-]+$/.test(f));
        assert.equal(bak.length, 1, r.out);
        assert.equal(applied(join(T, bak[0])), files.length - 1, '백업은 넣기 전 것이다');
        const again = run(say('n', 'n', 'y', '', 'n', 'n', 'n'), { ...(await ports()), DB_PATH: p });
        assert.match(again.out, /drizzle\/\*\.sql 은 모두 들어가 있습니다/);
      });

      test('⑨ ③ 허브가 떠 있거나 라이브 자료가 있는 폴더면 알리기만', async () => {
        const srv = createServer((s) => s.destroy());
        await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
        const busy = String((srv.address() as AddressInfo).port);
        try {
          const p = older('pending-busy.db');
          const r = run(say('n', 'n', 'y', '', 'n', 'n', 'n'), { ...(await ports()), DB_PATH: p, PORT_API: busy });
          assert.equal(r.status, 0, r.out);
          assert.match(r.out, new RegExp(`포트 ${busy} 에서 허브가 받고 있어 넣지 않습니다`));
          assert.equal(applied(p), files.length - 1);
        } finally {
          await new Promise<void>((ok) => srv.close(() => ok()));
        }
        // pm2 포트(.env 의 PORT_API)에서 허브가 받아도 — 셸 포트는 비었다(11-12 중-7)
        const srv2 = createServer((x) => x.destroy());
        await new Promise<void>((ok) => srv2.listen(0, '127.0.0.1', ok));
        const busy2 = String((srv2.address() as AddressInfo).port);
        try {
          const p2 = older('pending-eco.db');
          const r2 = run(say('n', 'n', 'y', '', 'n', 'n', 'n'), { ...(await ports()), DB_PATH: p2, INIT_ECOSYSTEM: ecosystem(await freePort(), busy2) });
          assert.equal(r2.status, 0, r2.out);
          assert.match(r2.out, new RegExp(`포트 ${busy2} 에서 허브가 받고 있어 넣지 않습니다`));
          assert.equal(applied(p2), files.length - 1);
        } finally {
          await new Promise<void>((ok) => srv2.close(() => ok()));
        }
        const envFile = join(T, 'dev3.env');
        writeFileSync(envFile, 'HUB_LIVE_DATA=1\n');
        const p = older('pending-dev.db');
        const r = run(say('n', 'n', 'y', '', 'n', 'n', 'n'), { ...(await ports()), DB_PATH: p, INIT_ENV_FILE: fwd(envFile) });
        assert.equal(r.status, 0, r.out);
        assert.match(r.out, /라이브 자료가 있는 폴더입니다\(\.env HUB_LIVE_DATA\) — 라이브 DB 는 배포가 넣습니다/);
        assert.equal(applied(p), files.length - 1);
      });
    });
  });
});

// Output language (audit #3780 M3 · Q2): --lang › HUB_SCRIPT_LANG › HUB_LANG in .env › locale (ko* = Korean · else English).
//   ⓛ① every printed Korean line in init.sh is a T/M pair (static) · ⓛ② a whole default run in English has no Korean ·
//   ⓛ③ the order of the language sources · a bad --lang = usage (2)
describe('init.sh — output language', () => {
  const HANGUL = /[\uac00-\ud7a3]/;
  /** env with no language source but the ones given (the runner's default is HUB_SCRIPT_LANG=ko) */
  const langEnv = (more: Record<string, string>) => ({ HUB_SCRIPT_LANG: '', LC_ALL: '', LC_MESSAGES: '', LANG: '', ...more });
  const allNo = say('n', 'n', 'n', 'n', 'n', 'n');
  const KO = /앞에서 띄우기\(http\)/;
  const EN = /Run in the foreground \(http\)/;

  test('ⓛ① every line that prints Korean is a T/M pair (Korean · English) — comments aside', () => {
    const bad: string[] = [];
    readFileSync(SCRIPT, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*#/.test(line)) return;
        const code = line.replace(/\s#\s[^"']*$/, ''); // a trailing comment without quotes
        if (HANGUL.test(code) && !/(^|[^\w])[TM] "|\ben \?/.test(code)) bad.push(`${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    assert.deepEqual(bad, [], 'Korean output without an English pair');
  });

  test('ⓛ② a default run in English (HUB_SCRIPT_LANG=en) prints no Korean — steps, table check, pm2 and the end notes', async () => {
    const db = fwd(join(T, 'enter-en.db'));
    const [mcp, api, ui] = [await freePort(), await freePort(), await freePort()];
    const r = run(say('', '', '', '', '', ''), {
      ...langEnv({ HUB_SCRIPT_LANG: 'en' }),
      DB_PATH: db,
      INIT_ECOSYSTEM: ecosystem(mcp, api),
      PORT_UI: ui,
      FAKE_PM2_PORTS: JSON.stringify({ 'mcp-hub': Number(api), 'hub-ui': Number(ui) }),
    });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.pm2, ['jlist', 'start mcp-hub', 'start hub-ui']);
    const korean = r.out.split('\n').filter((l) => HANGUL.test(l));
    assert.deepEqual(korean, [], 'Korean lines in an English run');
    assert.match(r.out, /① Server dependencies — install \(npm ci\)/);
    assert.match(r.out, /③ Create the DB tables/);
    assert.match(r.out, /tables \d+ · triggers \d+ · indexes \d+ · applied (\d+)\/\1/);
    assert.match(r.out, /Running \(pm2\)/);
    assert.match(r.out, /Listens on 127\.0\.0\.1 by default/);
  });

  test('ⓛ③ --lang › HUB_SCRIPT_LANG › HUB_LANG in .env › locale · English when nothing says · bad --lang = 2', () => {
    const db = fwd(join(T, 'none-lang.db'));
    const envFile = (v: string) => {
      const f = join(T, `lang-${v}.env`);
      writeFileSync(f, `HUB_LANG=${v}\n`);
      return fwd(f);
    };
    const go = (env: Record<string, string>, args: string[] = []) => run(allNo, { ...langEnv(env), DB_PATH: db }, { args });
    const cases: Array<[string, Record<string, string>, string[], RegExp]> = [
      ['nothing set', {}, [], EN],
      ['LANG=ko_KR.UTF-8', { LANG: 'ko_KR.UTF-8' }, [], KO],
      ['LC_ALL beats LANG', { LC_ALL: 'ko_KR.UTF-8', LANG: 'en_US.UTF-8' }, [], KO],
      ['.env HUB_LANG=ko beats the locale', { INIT_ENV_FILE: envFile('ko'), LANG: 'en_US.UTF-8' }, [], KO],
      ['.env HUB_LANG=en', { INIT_ENV_FILE: envFile('en'), LANG: 'ko_KR.UTF-8' }, [], EN],
      ['HUB_SCRIPT_LANG beats .env', { HUB_SCRIPT_LANG: 'EN', INIT_ENV_FILE: envFile('ko') }, [], EN],
      ['--lang beats HUB_SCRIPT_LANG', { HUB_SCRIPT_LANG: 'en' }, ['--lang', 'ko'], KO],
      ['--lang=en form', { LANG: 'ko_KR.UTF-8' }, ['--lang=en'], EN],
    ];
    for (const [what, env, args, want] of cases) {
      const r = go(env, args);
      assert.equal(r.status, 0, `${what}: ${r.out}`);
      assert.match(r.out, want, what);
    }
    const bad = go({}, ['--lang', 'xx']);
    assert.equal(bad.status, 2, bad.out);
    assert.deepEqual(bad.pm2, [], 'a bad --lang stops before anything runs');
    assert.equal(go({}, ['--what']).status, 2);
  });
});
