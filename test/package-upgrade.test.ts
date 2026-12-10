// 설치 꾸러미의 판 올리기(ADR-005 #3171 D10 · scripts/package/install.cjs --upgrade-from · 11-27 소유자 정함)
//   ① --skip-pm2: 옛 꾸러미 설치 → 새 꾸러미(커밋 다름 · drizzle 둘 더)에서 --upgrade-from → .env = 옛 값(손으로 넣은 칸까지) ·
//      백업 = <자료>/backups/hub.db.pre-<판>-<짧은 커밋>(VACUUM INTO · 옛 원장 그대로) · 원장 다 참 · 인증서 · 옛 폴더 그대로 ·
//      끝 안내(옛 폴더 · 백업 · 되돌리기) → 다시 올림 = 3(백업 이름 있음) → --upgrade-from 없이 = 0(모두 그대로)
//   ② 거절 — 아무것도 안 바꾼다(새 .env · 백업 폴더 0 · DB 그대로): 옛 폴더 없음 · 이 폴더 · 이 폴더 안 · 도장 없음 · 다른 이름 = 2 /
//      설치 안 한 옛 폴더 · 옛 .env 에 자리 없음 · 자리 인자 다름 · 포트 인자 다름 · 자리가 옛 폴더 안 · DB 없음 · 내리기(원장이 더 새것) ·
//      백업 이름 있음 · 포트가 차 있음(--skip-pm2) = 3
//   ③ pm2(가짜 · 진짜 pm2 없음): 옛 앱(옛 폴더 · 포트를 쥔다) → jlist · delete hub-ui · delete mcp-hub · (백업 · SQL) · jlist · start 허브 ·
//      start 대시보드 · save — 백업 · SQL 은 옛 앱을 내린 뒤 · 새 앱 앞(시각) · 새 앱 = 이 폴더 / 셋째 폴더 = 3 · 이미 이 폴더 = 3(jlist 만) · pm2 없음 = 4
//   ④ 실패와 되돌리기: 빠진 SQL 둘 중 둘째가 깨짐 → 1 · 되돌리는 손 절차(옛 폴더 --relaunch · 첫 SQL 이 들어갔다 · "사람이 정한다") ·
//      옛 폴더 · 백업 남음 · 그 안내대로 옛 폴더 --relaunch = 0(새 SQL 이 든 DB 로 옛 앱이 다시 뜬다 — 옛 install.cjs 는 원장의 남는 이름을 안 본다)
//   ⑤ 안내 글 — rollbackNotes(SQL 들어감 · 없음 · 백업 전) · finishNotes 의 판 올리기 줄 · en 이면 한글 0
//   ⑥ 글 언어(12-05 · 1c) — 옛 폴더를 en 으로 깔았으면 셸이 안 골라도 판 올리기 글 = en(옛 .env 의 HUB_LANG) · 새 .env = 옛 .env 바이트 그대로
// ⛔ 기본 자리(%LOCALAPPDATA%\mcphub)에 닿지 않게 자식 env 의 LOCALAPPDATA 를 시험 임시 자리로 준다(고장 난 판 올리기가 기본 자리로 가도 이 PC 의 것을 안 본다).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { childEnv, cleanupKit, fakePm2, freePort, miniPackage, PKG_VERSION_RE, restamp, type FakePm2 } from './package-kit';

const req = createRequire(__filename);
const S = req('../scripts/package/start.cjs') as { loadEnv: (f: string) => Record<string, string> | null; setLang: (l: string) => void };
S.setLang('ko'); // 이 프로세스에서 부르는 rollbackNotes · finishNotes — 영어 PC 의 러너에서도 같은 글(자식 = package-kit childEnv · 12-05 1c)
process.env.HUB_SCRIPT_LANG = 'ko'; // 이 프로세스가 싣는 다른 사본(작은 꾸러미의 start.cjs)도
const I = req('../scripts/package/install.cjs') as {
  onPath: (n: string, env: Record<string, string>) => string | null;
  rollbackNotes: (o: { from: string; backup: string; backupMade: boolean; applied: string[] }) => string[];
  finishNotes: (o: { loopback: boolean; portMcp: string; portApi: string; portUi: string; keys: string; tlsDir: string; upgraded?: { from: string; backup: string; applied: number } | null }) => string[];
};

const HANGUL = /[ㄱ-ㆎ가-힣]/;

let work = '';
before(() => {
  work = mkdtempSync(join(tmpdir(), 'package-upgrade-test-'));
});
after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  cleanupKit();
});

const NEW_COMMIT = 'd'.repeat(40);
const UP_SQL: Record<string, string> = {
  '9998_up_a.sql': 'CREATE TABLE IF NOT EXISTS up_a (x INTEGER);\n',
  '9999_up_b.sql': 'CREATE TABLE IF NOT EXISTS up_b (y INTEGER);\n',
};
const places = (tag: string) => ({ data: join(work, `${tag}-data`), keys: join(work, `${tag}-keys`), logs: join(work, `${tag}-logs`) });
const placeArgs = (p: ReturnType<typeof places>) => ['--data', p.data, '--keys', p.keys, '--logs', p.logs];
const portArgs = (p: { mcp: string; api: string; ui: string }) => ['--port-mcp', p.mcp, '--port-api', p.api, '--port-ui', p.ui];
async function ports() {
  return { mcp: String(await freePort()), api: String(await freePort()), ui: String(await freePort()) };
}
/** 자식 env — 길(PATH)은 하나만(test/package-install.test.ts testEnv 와 같은 까닭) · 기본 자리는 시험 임시 자리 */
function testEnv(extra: Record<string, string>): Record<string, string> {
  const e = childEnv({ LOCALAPPDATA: join(work, 'localappdata'), ...extra });
  if (extra.PATH !== undefined) for (const k of Object.keys(e)) if (k.toLowerCase() === 'path' && k !== 'PATH') delete e[k];
  return e;
}
const install = (dir: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [join(dir, 'install.cjs'), ...args], { cwd: dir, env: testEnv(env), encoding: 'utf8', windowsHide: true, timeout: 120_000 });
const out = (r: ReturnType<typeof install>) => `${r.stdout}\n${r.stderr}`;
const mtime = (f: string) => statSync(f).mtimeMs;
const names = (dbFile: string) => {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    return (db.prepare('select name from _migrations order by name').all() as { name: string }[]).map((x) => x.name);
  } finally {
    db.close();
  }
};
const hasTable = (dbFile: string, t: string) => {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    return !!db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(t);
  } finally {
    db.close();
  }
};

/** 옛 꾸러미(설치까지) + 새 꾸러미(커밋 NEW_COMMIT · drizzle 에 sql 을 더함 · 설치 안 함) */
async function pair(tag: string, o: { sql?: Record<string, string>; env?: Record<string, string>; skipPm2?: boolean } = {}) {
  const old = await miniPackage(`${tag}-old`);
  const neu = await miniPackage(`${tag}-new`);
  for (const [f, s] of Object.entries(o.sql ?? UP_SQL)) writeFileSync(join(neu.dir, 'drizzle', f), s);
  const stamp = restamp(neu.dir, { commit: NEW_COMMIT });
  const p = places(tag);
  const pt = await ports();
  const r = install(old.dir, ['--yes', ...(o.skipPm2 === false ? ['--wait-secs', '20'] : ['--skip-pm2']), ...placeArgs(p), ...portArgs(pt)], o.env);
  assert.equal(r.status, 0, `옛 꾸러미 설치: ${out(r)}`);
  const backup = join(p.data, 'backups', `hub.db.pre-${stamp.version}-${NEW_COMMIT.slice(0, 7)}`);
  return { old: old.dir, neu: neu.dir, p, pt, db: join(p.data, 'hub.db'), backup };
}

describe('① 판 올리기(--skip-pm2)', () => {
  test('① .env = 옛 값 · 백업(옛 원장) · 빠진 SQL 만 · 원장 다 참 · 옛 폴더 그대로 → 다시 = 3 · --upgrade-from 없이 = 0', async () => {
    const x = await pair('happy');
    appendFileSync(join(x.old, '.env'), 'HUB_TRUSTED_PROXIES=127.0.0.1\n');
    const oldEnvText = readFileSync(join(x.old, '.env'), 'utf8');
    const oldStamp = readFileSync(join(x.old, 'stamp.json'), 'utf8');
    const oldNames = names(x.db);
    const ca = readFileSync(join(x.p.data, 'tls', 'ca.pem'));

    // 옛 값과 같은 인자는 받는다(다른 것만 거절)
    const r = install(x.neu, ['--yes', '--skip-pm2', '--upgrade-from', x.old, '--data', x.p.data, '--port-api', x.pt.api]);
    assert.equal(r.status, 0, out(r));
    assert.match(r.stdout, /MCP Agent Hub 꾸러미 판 올리기/);
    assert.match(r.stdout, /⓪ 옛 꾸러미 .* · cccccc/);
    assert.match(r.stdout, /① 자리 — 옛 \.env 그대로/);
    assert.match(r.stdout, /③ 옛 앱 내리기 — 건너뜀\(--skip-pm2/);
    assert.match(r.stdout, new RegExp(`③ DB 백업 — .*hub\\.db\\.pre-${PKG_VERSION_RE}-ddddddd\\(VACUUM INTO`));
    assert.match(r.stdout, /③ DB 표 — 빠진 SQL 2개 적용\(9998_up_a\.sql · 9999_up_b\.sql\)/);
    assert.match(r.stdout, /④ 인증서 — 그대로/);
    assert.match(r.stdout, /⑤ pm2 — 건너뜀/);
    assert.match(r.stdout, /판 올리기: 옛 폴더 .* 는 지우지 않았다 — 새 판을 확인한 뒤 지워도 된다/);
    assert.match(r.stdout, /되돌리기\(옛 판으로\): pm2 delete hub-ui · pm2 delete mcp-hub → 옛 폴더에서 node install\.cjs --relaunch · 새 SQL 이 들어간 DB/);

    // .env — 옛 값 그대로(손으로 넣은 칸까지 · 해석한 값이 같다)
    assert.deepEqual(S.loadEnv(join(x.neu, '.env')), S.loadEnv(join(x.old, '.env')), '새 .env 의 값이 옛 .env 와 다르다');
    assert.ok(readFileSync(join(x.neu, '.env'), 'utf8').includes('HUB_TRUSTED_PROXIES=127.0.0.1'), '손으로 넣은 칸을 안 옮겼다');
    // 백업 = 판 올리기 앞(옛 원장 · 새 표 없음) · DB = 원장 다 참 · 새 표
    assert.ok(existsSync(x.backup), `백업 ${x.backup} 이 없다`);
    assert.deepEqual(names(x.backup), oldNames, '백업이 판 올리기 앞의 DB 가 아니다');
    assert.ok(!hasTable(x.backup, 'up_a'), '백업에 새 표가 있다');
    const bk = new Database(x.backup, { readonly: true });
    assert.equal((bk.prepare('pragma integrity_check').get() as Record<string, string>).integrity_check, 'ok');
    bk.close();
    assert.deepEqual(names(x.db), [...oldNames, '9998_up_a', '9999_up_b'].sort(), '원장이 다 차지 않았다');
    assert.ok(hasTable(x.db, 'up_a') && hasTable(x.db, 'up_b'), '빠진 SQL 을 안 넣었다');
    // 인증서 그대로 · 옛 폴더 그대로 · 새 폴더에 자료 없음
    assert.ok(readFileSync(join(x.p.data, 'tls', 'ca.pem')).equals(ca), 'CA 를 새로 만들었다');
    assert.equal(readFileSync(join(x.old, '.env'), 'utf8'), oldEnvText, '옛 .env 를 건드렸다');
    assert.equal(readFileSync(join(x.old, 'stamp.json'), 'utf8'), oldStamp, '옛 폴더를 건드렸다');
    assert.ok(existsSync(join(x.old, 'install.cjs')), '옛 폴더를 지웠다');
    assert.ok(!existsSync(join(x.neu, 'hub.db')) && !existsSync(join(x.neu, 'tls')), '새 꾸러미 폴더에 자료가 생겼다');

    // 다시 올림 = 3(백업 이름이 있다 — 덮지 않는다) · 그 사이 아무것도 안 바뀐다
    const before2 = { db: mtime(x.db), bk: mtime(x.backup) };
    const r2 = install(x.neu, ['--yes', '--skip-pm2', '--upgrade-from', x.old]);
    assert.equal(r2.status, 3, out(r2));
    assert.match(r2.stderr, new RegExp(`백업 .*hub\\.db\\.pre-${PKG_VERSION_RE}-ddddddd 가 이미 있다 — 이 판으로 올린 적이 있다\\(덮지 않는다\\)`));
    assert.deepEqual({ db: mtime(x.db), bk: mtime(x.backup) }, before2, '거절인데 DB · 백업을 건드렸다');

    // --upgrade-from 없이 = 그대로(빠진 SQL 없음)
    const r3 = install(x.neu, ['--yes', '--skip-pm2']);
    assert.equal(r3.status, 0, out(r3));
    assert.match(r3.stdout, /② 환경 파일 — 그대로/);
    assert.match(r3.stdout, /③ DB 표 — 그대로/);
  });
});

describe('② 거절', () => {
  test('② 옛 폴더 · 설정 · DB · 백업 이름 · 포트 — 아무것도 안 바꾼다(새 .env · 백업 폴더 0 · DB 그대로)', async () => {
    const x = await pair('refuse');
    const base = ['--yes', '--skip-pm2'];
    const empty = join(work, 'not-a-package');
    mkdirSync(empty, { recursive: true });
    const never = (await miniPackage('refuse-never')).dir; // 설치 안 한 꾸러미(.env 없음)
    const nolog = (await miniPackage('refuse-nolog')).dir; // .env 에 LOG_DIR 없음
    writeFileSync(join(nolog, '.env'), `HUB_DATA_DIR=${x.p.data}\nHUB_KEYS_DIR=${x.p.keys}\n`);
    const inOld = (await miniPackage('refuse-inold')).dir; // 로그 자리가 옛 꾸러미 안
    writeFileSync(join(inOld, '.env'), `HUB_DATA_DIR=${x.p.data}\nHUB_KEYS_DIR=${x.p.keys}\nLOG_DIR=${join(inOld, 'logs')}\n`);
    const noDb = (await miniPackage('refuse-nodb')).dir; // 자료 자리에 DB 가 없다
    writeFileSync(join(noDb, '.env'), `HUB_DATA_DIR=${join(work, 'refuse-empty-data')}\nHUB_KEYS_DIR=${x.p.keys}\nLOG_DIR=${x.p.logs}\n`);
    const otherName = (await miniPackage('refuse-name')).dir;
    restamp(otherName, { name: 'someone-elses-hub' });
    let blocker: Server | undefined;
    const otherPort = x.pt.api === '4999' ? '4998' : '4999';
    const ledgerRow = (sql: string) => {
      const db = new Database(x.db);
      db.prepare(sql).run();
      db.close();
    };
    const cases: [string, () => Promise<void> | void, string[], number, RegExp, (() => Promise<void> | void)?][] = [
      ['옛 폴더 없음', () => {}, ['--upgrade-from', join(work, 'nope')], 2, /옛 꾸러미 폴더가 없다/],
      ['이 폴더', () => {}, ['--upgrade-from', x.neu], 2, /이 꾸러미.*와 다른 폴더여야 한다/],
      ['이 폴더 안', () => {}, ['--upgrade-from', join(x.neu, 'tools')], 2, /다른 폴더여야 한다/],
      ['도장 없음', () => {}, ['--upgrade-from', empty], 2, /꾸러미 폴더가 아니다\(도장 stamp\.json/],
      ['다른 이름', () => {}, ['--upgrade-from', otherName], 2, /다른 꾸러미다\(someone-elses-hub/],
      ['설치 안 한 옛 폴더', () => {}, ['--upgrade-from', never], 3, /\.env 가 없다 — 설치된 적이 없는 폴더다/],
      ['옛 .env 에 자리 없음', () => {}, ['--upgrade-from', nolog], 3, /옛 꾸러미의 \.env 에 LOG_DIR 가 없다/],
      ['자리 인자 다름', () => {}, ['--upgrade-from', x.old, '--data', join(work, 'elsewhere')], 3, /옛 \.env 의 설정을 그대로 잇는다 — --data .*elsewhere\(옛 값 .*refuse-data\)/],
      ['포트 인자 다름', () => {}, ['--upgrade-from', x.old, '--port-api', otherPort], 3, new RegExp(`--port-api ${otherPort}\\(옛 값 ${x.pt.api}\\)`)],
      ['자리가 옛 폴더 안', () => {}, ['--upgrade-from', inOld], 3, /LOG_DIR\(.*\)가 옛 꾸러미 폴더 안이다/],
      ['DB 없음', () => {}, ['--upgrade-from', noDb], 3, /옛 설치의 DB 가 없다/],
      [
        '내리기(원장이 더 새것)',
        () => ledgerRow("insert into _migrations (name, applied_at) values ('99990_future', 'x')"),
        ['--upgrade-from', x.old],
        3,
        /DB 가 이 꾸러미보다 새 판이다 — 원장에 이 꾸러미의 drizzle 에 없는 것 1개\(99990_future\)/,
        () => ledgerRow("delete from _migrations where name = '99990_future'"),
      ],
      [
        '백업 이름 있음',
        () => {
          mkdirSync(join(x.p.data, 'backups'), { recursive: true });
          writeFileSync(x.backup, 'x');
        },
        ['--upgrade-from', x.old],
        3,
        /가 이미 있다 — 이 판으로 올린 적이 있다/,
        () => rmSync(join(x.p.data, 'backups'), { recursive: true, force: true }),
      ],
      [
        '포트가 차 있음',
        async () => {
          blocker = createServer().listen(Number(x.pt.api), '127.0.0.1');
          await new Promise((ok) => blocker!.once('listening', ok));
        },
        ['--upgrade-from', x.old],
        3,
        new RegExp(`포트 ${x.pt.api} 에서 무엇이 받고 있다 — 허브가 떠 있는 채로 DB 를 백업 · 고치지 않는다\\(--skip-pm2 면 옛 앱을 먼저 손으로 내린다`),
        () => new Promise<void>((ok) => blocker!.close(() => ok())),
      ],
    ];
    for (const [name, prep, args, code, re, undo] of cases) {
      await prep();
      const before = mtime(x.db);
      const r = install(x.neu, [...base, ...args]);
      assert.equal(r.status, code, `${name}: ${out(r)}`);
      assert.match(r.stderr, re, name);
      if (code === 3) assert.match(r.stderr, /아무것도 바꾸지 않았다/, `${name} — 거절 글에 "아무것도 바꾸지 않았다"가 없다`);
      assert.ok(!existsSync(join(x.neu, '.env')), `${name} — 거절인데 새 .env 를 썼다`);
      assert.ok(name === '백업 이름 있음' || !existsSync(join(x.p.data, 'backups')), `${name} — 거절인데 백업을 만들었다`);
      assert.equal(mtime(x.db), before, `${name} — 거절인데 DB 를 건드렸다`);
      await undo?.();
    }
    assert.deepEqual(names(x.db).filter((n) => n.startsWith('999')), [], '거절인데 빠진 SQL 을 넣었다');
  });
});

describe('③ pm2(가짜)', () => {
  let pm2: FakePm2 | undefined;
  after(() => pm2?.killAll());

  test('③ 옛 앱 delete → 백업 · SQL → 새 앱 start · save · 셋째 폴더 = 3 · 이미 이 폴더 = 3 · pm2 없음 = 4', async () => {
    pm2 = fakePm2();
    const env = { PATH: pm2.PATH, FAKE_PM2_STATE: pm2.state };
    // 전제 — 자식이 찾는 pm2 는 가짜뿐(진짜 pm2 = 이 PC 의 라이브 데몬 · PM2_HOME 으로도 못 뗀다)
    const sep = process.platform === 'win32' ? ';' : ':';
    assert.equal(I.onPath('pm2', testEnv(env)), join(pm2.bin, process.platform === 'win32' ? 'pm2.cmd' : 'pm2'), '자식이 찾는 pm2 가 가짜가 아니다');
    assert.equal(I.onPath('pm2', { PATH: pm2.PATH.split(sep).slice(1).join(sep) }), null, '가짜를 뺀 길에 진짜 pm2 가 있다 — 이 시험을 돌리면 안 된다');
    const x = await pair('pm2', { env, skipPm2: false });
    assert.deepEqual(pm2.read().apps.map((a) => [a.name, a.cwd]), [['mcp-hub', x.old], ['hub-ui', x.old]], '옛 앱이 옛 폴더로 떠 있어야 한다');
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const calls = () => pm2!.read().calls.map((c) => c.join(' '));
    const eco = join(x.neu, 'ecosystem.config.js');

    const r = install(x.neu, ['--yes', '--upgrade-from', x.old, '--wait-secs', '20'], env);
    assert.equal(r.status, 0, out(r));
    assert.deepEqual(calls(), ['jlist', 'delete hub-ui', 'delete mcp-hub', 'jlist', `start ${eco} --only mcp-hub`, `start ${eco} --only hub-ui`, 'save']);
    assert.match(r.stdout, /③ 옛 앱 내리기 — pm2 delete hub-ui · mcp-hub\(옛 폴더\) · 포트 놓임/);
    assert.deepEqual(pm2.read().apps.map((a) => [a.name, a.cwd]), [['mcp-hub', x.neu], ['hub-ui', x.neu]], '새 앱이 이 폴더로 떠야 한다');
    assert.deepEqual(pm2.read().saved, ['mcp-hub', 'hub-ui']);
    assert.ok(!calls().some((c) => c.startsWith('restart')), 'pm2 restart 를 불렀다');
    // 백업 · SQL = 옛 앱을 내린 뒤 · 새 앱 앞(가짜 pm2 의 시각 기록 · 백업 파일 시각)
    const log = pm2.log();
    const at = (call: string) => log.filter((l) => l.call === call).at(-1)!.t;
    const tBackup = mtime(x.backup);
    assert.ok(at('delete mcp-hub') <= tBackup, `백업(${tBackup})이 옛 허브를 내리기(${at('delete mcp-hub')}) 앞이다`);
    assert.ok(tBackup <= at(`start ${eco} --only mcp-hub`), '새 허브를 백업 앞에 띄웠다');
    assert.deepEqual(names(x.db).filter((n) => n.startsWith('999')), ['9998_up_a', '9999_up_b']);

    // 셋째 폴더의 앱 — 덮지 않는다(jlist 말고 아무것도 안 부른다)
    pm2.killAll();
    pm2.seed([{ name: 'mcp-hub', cwd: join(work, 'someone-else') }]);
    const r2 = install(x.neu, ['--yes', '--upgrade-from', x.old], env);
    assert.equal(r2.status, 3, out(r2));
    assert.match(r2.stderr, /pm2 의 mcp-hub 은 셋째 폴더\(.*someone-else\)의 것이다/);
    assert.deepEqual(calls(), ['jlist']);

    // 이미 이 폴더의 앱 — 판 올리기를 다시 하지 않는다
    pm2.seed([{ name: 'mcp-hub', cwd: x.neu }]);
    const r3 = install(x.neu, ['--yes', '--upgrade-from', x.old], env);
    assert.equal(r3.status, 3, out(r3));
    assert.match(r3.stderr, /이미 이 폴더의 것이다 — 판 올리기가 끝났거나 중간에 멈췄다/);
    assert.deepEqual(calls(), ['jlist']);

    // pm2 없음 = 4 · 아무것도 안 바꾼다
    pm2.seed([]);
    const r4 = install(x.neu, ['--yes', '--upgrade-from', x.old], { PATH: pm2.PATH.split(sep).slice(1).join(sep) });
    assert.equal(r4.status, 4, out(r4));
    assert.match(r4.stderr, /pm2 가 없다 — 판 올리기는 옛 앱을 pm2 로 내리고/);
  });
});

describe('④ 실패와 되돌리기', () => {
  let pm2: FakePm2 | undefined;
  after(() => pm2?.killAll());

  test('④ 둘째 SQL 이 깨짐 → 1 · 되돌리는 손 절차(SQL 이 들어갔다 · 사람이 정한다) · 옛 폴더 · 백업 남음 → 안내대로 옛 폴더 --relaunch = 0', async () => {
    pm2 = fakePm2();
    const env = { PATH: pm2.PATH, FAKE_PM2_STATE: pm2.state };
    const sep = process.platform === 'win32' ? ';' : ':';
    assert.equal(I.onPath('pm2', { PATH: pm2.PATH.split(sep).slice(1).join(sep) }), null, '가짜를 뺀 길에 진짜 pm2 가 있다 — 이 시험을 돌리면 안 된다');
    const x = await pair('fail', { env, skipPm2: false, sql: { '9998_up_a.sql': UP_SQL['9998_up_a.sql'], '9999_up_b.sql': 'CREATE TABLE broken (;\n' } });
    writeFileSync(pm2.state, JSON.stringify({ ...pm2.read(), calls: [] }));
    const calls = () => pm2!.read().calls.map((c) => c.join(' '));

    const r = install(x.neu, ['--yes', '--upgrade-from', x.old, '--wait-secs', '20'], env);
    assert.equal(r.status, 1, out(r));
    assert.match(r.stderr, /빠진 SQL 적용 실패\(tools\/apply-sql\.cjs 종료 1\)/);
    assert.match(r.stderr, /되돌리기\(옛 판으로 · 손으로\):/);
    assert.ok(r.stderr.includes(`옛 폴더 ${x.old} 에서 node install.cjs --relaunch`), `되돌리기 글에 옛 폴더가 없다:\n${r.stderr}`);
    assert.match(
      r.stderr,
      new RegExp(`DB 에 새 SQL 이 이미 들어갔다\\(9998_up_a\\.sql\\) — .*DB 를 백업\\(.*hub\\.db\\.pre-${PKG_VERSION_RE}-ddddddd\\)으로 되돌릴지는 사람이 정한다`),
    );
    assert.match(r.stderr, /옛 폴더 · 백업은 지우지 않았다/);
    assert.deepEqual(calls(), ['jlist', 'delete hub-ui', 'delete mcp-hub'], '실패 뒤 새 앱을 띄우거나 save 했다');
    assert.ok(existsSync(x.backup) && existsSync(join(x.old, 'install.cjs')), '옛 폴더 · 백업을 지웠다');
    assert.ok(names(x.db).includes('9998_up_a') && !names(x.db).includes('9999_up_b'));

    // 안내대로 — 옛 폴더에서 --relaunch(옛 drizzle 에 없는 9998 이 원장에 있어도 옛 판은 그대로 뜬다)
    const back = install(x.old, ['--yes', '--relaunch', '--wait-secs', '20'], env);
    assert.equal(back.status, 0, out(back));
    assert.deepEqual(pm2.read().apps.map((a) => [a.name, a.cwd]), [['mcp-hub', x.old], ['hub-ui', x.old]], '옛 앱이 다시 떠야 한다');
  });
});

describe('⑤ 안내 글', () => {
  test('⑤ rollbackNotes(SQL 들어감 · 없음 · 백업 전) · finishNotes 의 판 올리기 줄', () => {
    const from = join(work, 'old-pkg');
    const backup = join(work, 'data', 'backups', 'hub.db.pre-1.0.0-ddddddd');
    const applied = I.rollbackNotes({ from, backup, backupMade: true, applied: ['9998_up_a.sql'] }).join('\n');
    assert.ok(applied.includes(`옛 폴더 ${from} 에서 node install.cjs --relaunch`));
    assert.match(applied, /pm2 delete hub-ui · pm2 delete mcp-hub/);
    assert.match(applied, /DB 에 새 SQL 이 이미 들어갔다\(9998_up_a\.sql\)/);
    assert.ok(applied.includes(`DB 를 백업(${backup})으로 되돌릴지는 사람이 정한다`));
    assert.match(applied, /백업을 다른 이름으로 옮기고/);
    const none = I.rollbackNotes({ from, backup, backupMade: true, applied: [] }).join('\n');
    assert.ok(!none.includes('사람이 정한다'), 'SQL 이 안 들어갔는데 DB 되돌리기를 묻는다');
    assert.ok(none.includes(`DB 는 그대로다(새 SQL 0 · 백업 = ${backup})`));
    const early = I.rollbackNotes({ from, backup, backupMade: false, applied: [] }).join('\n');
    assert.match(early, /백업 전에 멈췄다/);
    assert.ok(!early.includes('백업을 다른 이름으로'), '백업이 없는데 옮기라고 한다');

    const base = { loopback: true, portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls') };
    assert.ok(!I.finishNotes(base).join('\n').includes('판 올리기'), '판 올리기가 아닌데 그 줄');
    const up = I.finishNotes({ ...base, upgraded: { from, backup, applied: 0 } }).join('\n');
    assert.ok(up.includes(`옛 폴더 ${from} 는 지우지 않았다`) && up.includes(`DB 백업 = ${backup}`));
    assert.ok(!up.includes('사람이 정한다'), '새 SQL 이 없는데 DB 되돌리기를 묻는다');
    assert.match(I.finishNotes({ ...base, upgraded: { from, backup, applied: 2 } }).join('\n'), /백업으로 되돌릴지는 사람이 정한다/);
  });

  test('⑤ en — rollbackNotes · finishNotes 의 판 올리기 줄에 한글 0 · 같은 자리', () => {
    const from = join(work, 'old-pkg');
    const backup = join(work, 'data', 'backups', 'hub.db.pre-1.0.0-ddddddd');
    const base = { loopback: true, portMcp: '4390', portApi: '4391', portUi: '5393', keys: join(work, 'keys'), tlsDir: join(work, 'data', 'tls') };
    S.setLang('en');
    try {
      for (const [name, s] of [
        ['SQL 들어감', I.rollbackNotes({ from, backup, backupMade: true, applied: ['9998_up_a.sql'] })],
        ['SQL 없음', I.rollbackNotes({ from, backup, backupMade: true, applied: [] })],
        ['백업 전', I.rollbackNotes({ from, backup, backupMade: false, applied: [] })],
        ['끝 안내', I.finishNotes({ ...base, upgraded: { from, backup, applied: 2 } })],
      ] as const) {
        const text = s.join('\n');
        assert.ok(!HANGUL.test(text), `${name} — en 인데 한글:\n${text}`);
        assert.ok(text.includes(from), `${name} — 옛 폴더 자리`);
      }
      assert.ok(I.rollbackNotes({ from, backup, backupMade: true, applied: ['9998_up_a.sql'] }).join('\n').includes(backup), '백업 자리');
    } finally {
      S.setLang('ko');
    }
  });
});

describe('⑥ 글 언어(12-05 · 1c)', () => {
  test('⑥ 옛 폴더를 en 으로 깔았으면 — 셸이 안 골라도 판 올리기 글 = en(새 폴더엔 아직 .env 가 없다 · 옛 .env 의 HUB_LANG) · 새 .env = 옛 값 그대로(HUB_LANG=en · 영어 주석)', async () => {
    const x = await pair('lang', { env: { HUB_SCRIPT_LANG: 'en' } });
    const oldEnv = readFileSync(join(x.old, '.env'), 'utf8');
    assert.ok(oldEnv.split('\n').includes('HUB_LANG=en'), oldEnv);
    const r = install(x.neu, ['--yes', '--skip-pm2', '--upgrade-from', x.old], { HUB_SCRIPT_LANG: '' });
    assert.equal(r.status, 0, out(r));
    const bad = out(r).split('\n').filter((l) => HANGUL.test(l));
    assert.deepEqual(bad, [], 'en 인데 한글 줄');
    assert.match(r.stdout, /MCP Agent Hub package upgrade — /);
    assert.match(r.stdout, /③ DB backup — /);
    assert.ok(existsSync(x.backup), '백업이 없다');
    assert.equal(readFileSync(join(x.neu, '.env'), 'utf8'), oldEnv, '새 .env = 옛 .env 그대로(주석까지 — 같은 허브 언어)');
  });
});
