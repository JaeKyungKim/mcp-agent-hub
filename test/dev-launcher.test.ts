// npm run dev(scripts/dev.cjs · 2026-10-29 소유자 "만들기") — 허브 → 포트 확인 → 대시보드 · 하나가 끝나면 둘 다 내린다
//   ① .env 에 HUB_LIVE_DATA 값 + DB 자리 안 줌 = 라이브 자료가 있는 폴더 → 거절(3) — 라이브 DB 를 열지 않는다
//   ② DB 에 표가 없으면 init.sh ③ 을 먼저(1) · ③ 포트를 무엇이 쓰면 거절(3)
//   ④ 진짜로 띄운다 — 허브 REST 가 열린 뒤에 대시보드 · 대시보드 /api 가 그 허브로 · "떴습니다"(::1 로 연 vite 도 본다) · 내리면 포트가 빈다
// ⛔ ① 은 늘 바쁜 포트를 같이 준다 — 거절이 빠진 판(돌연변이)이어도 DB 를 열기 전에 포트에서 멈춰 라이브 DB 로 허브를 띄우지 않게.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { siblingDirsInUse } from '../src/util/data-dir';

const REPO = resolve(__dirname, '..');
const SCRIPT = join(REPO, 'scripts', 'dev.cjs');
let T = '';
let busy: Server;
let busyPort = '';

const freePort = async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((ok) => s.close(() => ok()));
  return String(port);
};
const listening = (port: number, host: string) =>
  new Promise<boolean>((ok) => {
    const s = connect(port, host);
    s.setTimeout(1500, () => (s.destroy(), ok(false)));
    s.on('connect', () => (s.destroy(), ok(true)));
    s.on('error', () => ok(false));
  });
const base = (env: Record<string, string>) => ({
  ...process.env,
  DB_PATH: '',
  HUB_DATA_DIR: '',
  HUB_TLS: 'off',
  DEV_ENV_FILE: join(T, 'no.env'),
  ...env,
});
const runSync = (env: Record<string, string>) => {
  const r = spawnSync(process.execPath, [SCRIPT], {
    encoding: 'utf8',
    timeout: 60_000,
    env: base(env),
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
/** 표가 다 있는 자료 폴더 — drizzle/*.sql 을 차례로(init.sh ③ 과 같은 파일 · 같은 순서) */
const dataWithTables = (name: string) => {
  const d = join(T, name);
  mkdirSync(d, { recursive: true });
  const db = new Database(join(d, 'hub.db'));
  for (const f of readdirSync(join(REPO, 'drizzle'))
    .filter((x) => /^0.*\.sql$/.test(x))
    .sort())
    db.exec(readFileSync(join(REPO, 'drizzle', f), 'utf8'));
  db.close();
  return d;
};

before(async () => {
  T = mkdtempSync(join(tmpdir(), 'dev-launcher-'));
  busy = createServer((s) => s.destroy());
  await new Promise<void>((ok) => busy.listen(0, '127.0.0.1', ok));
  busyPort = String((busy.address() as AddressInfo).port);
});
after(async () => {
  await new Promise<void>((ok) => busy.close(() => ok()));
  rmSync(T, { recursive: true, force: true });
});

test('① .env 에 HUB_LIVE_DATA 값이 있고 DB 자리를 안 주면 거절(3) — 라이브 자료가 있는 폴더', () => {
  const envFile = join(T, 'dev.env');
  writeFileSync(envFile, '# 라이브 DB 가 있는 클론\nHUB_LIVE_DATA=1\n');
  const r = runSync({ DEV_ENV_FILE: envFile, PORT_API: busyPort });
  assert.equal(r.status, 3, r.out);
  assert.match(r.out, /HUB_LIVE_DATA 가 있습니다/);
});

// audit #3780 A-6 — whether the folders exist depends on this PC, so the expectation is the rule itself (test/hub-env.test.ts ①-b tests the rule)
test('①-b names the folders next to the clone it is about to share — silent when HUB_DATA_DIR keeps them apart', async () => {
  const ports = async () => ({ PORT_MCP: await freePort(), PORT_API: await freePort(), PORT_UI: await freePort() });
  const off = { HUB_TLS_DIR: '', HUB_KEYS_DIR: '', HUB_FILES_DIR: '', FEATURE_GUIDE_CLONES_DIR: '' };
  const want = siblingDirsInUse({});
  const r = runSync({ ...off, DB_PATH: join(T, 'no-such.db'), ...(await ports()) }); // no tables → stops (1) before the hub starts
  assert.equal(r.status, 1, r.out);
  if (want.length) assert.ok(r.out.includes(`이 클론 옆의 폴더를 씁니다: ${want.join(' ')} —`), r.out);
  else assert.doesNotMatch(r.out, /이 클론 옆의 폴더를 씁니다/);
  const own = runSync({ ...off, HUB_DATA_DIR: join(T, 'own'), ...(await ports()) });
  assert.equal(own.status, 1, own.out);
  assert.doesNotMatch(own.out, /이 클론 옆의 폴더를 씁니다/);
});

test('② DB 에 표가 없으면 init.sh ③ 을 먼저(1)', async () => {
  const empty = join(T, 'empty');
  mkdirSync(empty);
  const r = runSync({
    HUB_DATA_DIR: empty,
    PORT_MCP: await freePort(),
    PORT_API: await freePort(),
    PORT_UI: await freePort(),
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /표가 없습니다/);
});

test('③ 포트를 무엇이 쓰고 있으면 거절(3) — 겹쳐 띄우지 않는다', async () => {
  const r = runSync({
    HUB_DATA_DIR: join(T, 'empty'),
    PORT_MCP: await freePort(),
    PORT_API: busyPort,
    PORT_UI: await freePort(),
  });
  assert.equal(r.status, 3, r.out);
  assert.match(r.out, new RegExp(`포트 ${busyPort}`));
});

test('③-b ::1 로만 받는 것도 쓰는 중으로 본다 — HUB_HOST=localhost · ::1 이면 vite 가 IPv6 로만 연다(10-29 실측)', async (t) => {
  const v6 = createServer((s) => s.destroy());
  const ok = await new Promise<boolean>((done) => {
    v6.once('error', () => done(false));
    v6.listen(0, '::1', () => done(true));
  });
  if (!ok) return t.skip('이 기계에 IPv6 루프백이 없다');
  const port = String((v6.address() as AddressInfo).port);
  try {
    assert.equal(
      await listening(Number(port), '127.0.0.1'),
      false,
      '시험 준비: IPv4 로는 안 붙어야 한다',
    );
    const r = runSync({
      HUB_DATA_DIR: join(T, 'empty'),
      PORT_MCP: await freePort(),
      PORT_API: await freePort(),
      PORT_UI: port,
    });
    assert.equal(r.status, 3, r.out);
    assert.match(r.out, new RegExp(`포트 ${port}`));
  } finally {
    await new Promise<void>((done) => v6.close(() => done()));
  }
});

test(
  '④ 진짜로 띄운다 — 허브 REST 가 열린 뒤 대시보드 · /api 는 그 허브로 · 내리면 포트가 빈다',
  { timeout: 150_000 },
  async () => {
    const [mcp, api, ui] = [await freePort(), await freePort(), await freePort()];
    const data = dataWithTables('live');
    const kid = spawn(process.execPath, [SCRIPT], {
      env: base({
        HUB_DATA_DIR: data,
        PORT_MCP: mcp,
        PORT_API: api,
        PORT_UI: ui,
        DEV_STOP_ON_STDIN_END: '1',
      }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    kid.stdout.on('data', (d) => (out += d));
    kid.stderr.on('data', (d) => (out += d));
    const exited = new Promise<number | null>((ok) => kid.on('exit', (c) => ok(c)));
    // vite 의 색 코드(ESC[…m)를 걷고 본다
    // eslint-disable-next-line no-control-regex
    const plain = () => out.replace(/\x1b\[[0-9;]*m/g, '');
    try {
      // 대시보드가 답할 때까지
      let page = 0;
      for (let i = 0; i < 200 && page !== 200; i++) {
        page = await fetch(`http://localhost:${ui}/`).then(
          (r) => r.status,
          () => 0,
        );
        if (page !== 200) await new Promise((r) => setTimeout(r, 300));
      }
      assert.equal(page, 200, plain());
      const h = (await (await fetch(`http://localhost:${ui}/api/health`)).json()) as {
        port: number;
        tls: boolean;
      };
      assert.equal(h.port, Number(api), '대시보드 /api 가 다른 허브로 붙었다');
      assert.equal(h.tls, false);
      // 순서 — 허브 REST 가 열린 줄이 대시보드(vite)가 뜬 줄보다 먼저
      const rest = plain().indexOf(`Fastify server listening on port ${api}`);
      const vite = plain().search(/Local:\s+http/);
      assert.ok(
        rest >= 0 && vite >= 0 && rest < vite,
        `허브 → 대시보드 순서가 아니다:\n${plain()}`,
      );
      // "떴습니다" — vite 가 ::1 로만 열어도 확인이 본다
      for (let i = 0; i < 30 && !plain().includes('[dev] 떴습니다'); i++)
        await new Promise((r) => setTimeout(r, 300));
      assert.ok(plain().includes('[dev] 떴습니다'), plain());
    } finally {
      kid.stdin.end();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 30_000))]);
      if (kid.exitCode === null)
        spawnSync('taskkill', ['/PID', String(kid.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
    }
    for (const p of [mcp, api, ui])
      for (const host of ['127.0.0.1', '::1'])
        assert.equal(
          await listening(Number(p), host),
          false,
          `내린 뒤에도 ${host}:${p} 가 열려 있다`,
        );
  },
);
