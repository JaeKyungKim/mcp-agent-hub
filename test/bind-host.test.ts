// 받는 주소(src/util/bind-host.ts · 2026-10-29 소유자 "기본 바인딩 127.0.0.1 · 루프백 밖은 명시 · 라이브는 env 로")
//   ① HUB_HOST 가 없으면 127.0.0.1 · ② 루프백 가르기 · ③ 게이트 — listen 주소를 글자로 쓰지 않는다(허브 · 대시보드)
//   ④ ecosystem 이 .env 의 HUB_HOST · 포트를 허브와 대시보드에 같이 넘긴다(없으면 127.0.0.1) · HUB_TOKEN 은 넘기지 않는다(허브가 안 읽는다 · 12-09)
//   ⑤ deploy-live 가 이 기능이 든 커밋인데 실행 폴더 .env 에 HUB_HOST 가 없으면 체크아웃 전에 멈춘다
//   ⑥ 진짜로 띄운다 — 없으면 LAN 주소로는 안 붙고 127.0.0.1 로만 · HUB_HOST=0.0.0.0 이면 LAN 으로도 붙고 경고 한 줄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DEFAULT_BIND_HOST, hubBindHost, isLoopbackHost } from '../src/util/bind-host';
import { DEFAULT_PORT_API, DEFAULT_PORT_MCP, DEFAULT_PORT_UI } from '../src/util/ports';

const REPO = path.resolve(__dirname, '..');
const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;

test('① HUB_HOST 가 없으면 127.0.0.1 — 이 PC 안에서만', () => {
  assert.equal(DEFAULT_BIND_HOST, '127.0.0.1');
  assert.equal(hubBindHost(env({})), '127.0.0.1');
  assert.equal(hubBindHost(env({ HUB_HOST: '  ' })), '127.0.0.1');
  assert.equal(hubBindHost(env({ HUB_HOST: ' 0.0.0.0 ' })), '0.0.0.0');
  assert.equal(hubBindHost(env({ HUB_HOST: '192.168.1.5' })), '192.168.1.5');
});

test('② 루프백 가르기 — 127.x · ::1 · localhost 만', () => {
  for (const h of [
    '127.0.0.1',
    '127.1.2.3',
    '::1',
    '[::1]',
    'localhost',
    'LOCALHOST',
    '0:0:0:0:0:0:0:1',
  ])
    assert.ok(isLoopbackHost(h), h);
  for (const h of ['0.0.0.0', '::', '192.168.1.210', '10.0.0.1', 'hub.lan', '127.0.0.1.evil'])
    assert.ok(!isLoopbackHost(h), h);
});

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|cjs|js)$/.test(n) ? [p] : [];
  });
test('③ 게이트 — listen 주소를 글자로 쓰지 않는다(허브 · 대시보드) · 부르는 곳이 실제로 부른다', () => {
  const files = [
    ...walk(path.join(REPO, 'src')),
    path.join(REPO, 'hub-ui', 'vite.config.ts'),
    path.join(REPO, 'hub-ui', 'serve-ui.cjs'),
    path.join(REPO, 'hub-ui', 'ui-server.ts'),
  ];
  assert.ok(files.length > 50, `훑은 파일이 ${files.length}개뿐`);
  const ALL = /['"](0\.0\.0\.0|::)['"]/;
  assert.match("listen(4000, '0.0.0.0')", ALL); // 스캐너가 아는 꼴은 잡는다
  const bad = files.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((line, i) => ({
        code: line.replace(/\/\/.*$/, ''),
        at: `${path.relative(REPO, f)}:${i + 1}`,
      }))
      .filter(({ code }) => ALL.test(code) || /--host['"]/.test(code))
      .map(({ at }) => at),
  );
  assert.deepEqual(bad, [], '받는 주소는 src/util/bind-host.ts 의 hubBindHost() 로');
  const src = (f: string) => readFileSync(path.join(REPO, f), 'utf8');
  assert.match(src('src/index.ts'), /listenDual\(\{ port: PORT_MCP, host: BIND_HOST,/);
  assert.match(src('src/index.ts'), /mcpServer\.listen\(PORT_MCP, BIND_HOST, onMcpListening\)/);
  assert.match(src('src/index.ts'), /const BIND_HOST = hubBindHost\(\);/);
  assert.match(src('src/api/index.ts'), /listenDual\(\{ port: PORT_API, host: BIND_HOST,/);
  assert.match(src('src/api/index.ts'), /app\.listen\(\{ port: PORT_API, host: BIND_HOST \}\)/);
  assert.match(src('hub-ui/vite.config.ts'), /const uiHost = hubBindHost\(process\.env\)/);
  assert.match(src('hub-ui/ui-server.ts'), /const host = hubBindHost\(env\)/); // 운영 대시보드(11-26 옛 vite preview 자리)
});

/** ecosystem 을 그 .env 와 함께 읽는다(파일을 옮겨 놓고 같은 로더로) */
const ecosystemWith = (dotenv: string | null) => {
  const d = mkdtempSync(path.join(tmpdir(), 'eco-'));
  try {
    copyFileSync(path.join(REPO, 'ecosystem.config.js'), path.join(d, 'ecosystem.config.js'));
    if (dotenv !== null) writeFileSync(path.join(d, '.env'), dotenv);
    const apps = (
      // ecosystem 은 CommonJS 설정 파일이다(pm2 가 require 한다) — 같은 길로 읽는다
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require(path.join(d, 'ecosystem.config.js')) as {
        apps: { name: string; env: Record<string, string> }[];
      }
    ).apps;
    return Object.fromEntries(apps.map((a) => [a.name, a.env]));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
test('④ ecosystem — .env 의 HUB_HOST · 포트를 허브와 대시보드에 같이 · 없으면 127.0.0.1 · HUB_TOKEN 은 넘기지 않는다', () => {
  const none = ecosystemWith(null);
  assert.equal(none['mcp-hub'].HUB_HOST, '127.0.0.1');
  assert.equal(none['hub-ui'].HUB_HOST, '127.0.0.1');
  assert.deepEqual(
    [none['mcp-hub'].PORT_MCP, none['mcp-hub'].PORT_API, none['hub-ui'].PORT_UI],
    [DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI].map(String), // 허브 기본(src/util/ports.ts)과 같은 값
  );
  assert.equal('HUB_TOKEN' in none['mcp-hub'], false);
  // 허브 PC 실행 폴더 꼴
  const live = ecosystemWith(
    'DB_PATH=D:/x/hub.db\nHUB_HOST=0.0.0.0\nPORT_API=4101\nPORT_UI=5180\nHUB_DATA_DIR=D:/data\n',
  );
  assert.equal(live['mcp-hub'].HUB_HOST, '0.0.0.0');
  assert.equal(live['hub-ui'].HUB_HOST, '0.0.0.0', '대시보드도 같은 받는 주소');
  assert.equal(live['mcp-hub'].PORT_API, '4101');
  assert.equal(live['hub-ui'].PORT_API, '4101', '대시보드 /api 프록시가 그 REST 포트로');
  assert.equal(live['hub-ui'].PORT_UI, '5180');
  assert.equal(live['mcp-hub'].DB_PATH, 'D:/x/hub.db');
  assert.equal(live['mcp-hub'].HUB_DATA_DIR, 'D:/data');
  assert.equal(live['hub-ui'].HUB_DATA_DIR, 'D:/data');
  assert.equal('HUB_TOKEN' in live['mcp-hub'], false);
});

test('⑤ deploy-live — 이 기능이 든 커밋인데 실행 폴더 .env 에 HUB_HOST 가 없으면 체크아웃 전에 멈춘다', () => {
  const s = readFileSync(path.join(REPO, 'scripts', 'deploy-live.sh'), 'utf8');
  const guard = s.indexOf(
    `git cat-file -e "$FULL:src/util/bind-host.ts" 2> /dev/null && ! grep -q '^HUB_HOST=' "$LIVE/.env"`,
  );
  assert.ok(guard > 0, 'HUB_HOST 확인이 없다');
  const checkout = s.indexOf('checkout --quiet --detach "$FULL"');
  assert.ok(checkout > 0 && guard < checkout, '확인이 체크아웃 뒤에 있다');
  assert.ok(guard < s.indexOf('pm2 stop mcp-hub'), '확인이 재기동 뒤에 있다');
  assert.match(s.slice(guard, guard + 400), /exit 1/);
});

// ─── ⑥ 진짜로 ─────────────────────────────────────
const lanIp = () =>
  Object.values(networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
const freePort = async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((ok) => s.close(() => ok()));
  return port;
};
const reach = (port: number, host: string) =>
  new Promise<boolean>((ok) => {
    const s = connect(port, host);
    s.setTimeout(1500, () => (s.destroy(), ok(false)));
    s.on('connect', () => (s.destroy(), ok(true)));
    s.on('error', () => ok(false));
  });
async function bootHub(extra: Record<string, string>) {
  const T = mkdtempSync(path.join(tmpdir(), 'bind-host-'));
  const data = path.join(T, 'data');
  mkdirSync(data);
  const db = new Database(path.join(data, 'hub.db'));
  for (const f of readdirSync(path.join(REPO, 'drizzle'))
    .filter((x) => /^0.*\.sql$/.test(x))
    .sort())
    db.exec(readFileSync(path.join(REPO, 'drizzle', f), 'utf8'));
  db.close();
  const [mcp, api] = [await freePort(), await freePort()];
  const kid = spawn(process.execPath, [path.join(REPO, 'start-server.js')], {
    cwd: REPO,
    env: {
      ...process.env,
      DB_PATH: '',
      HUB_DATA_DIR: data,
      HUB_TLS: 'off',
      HUB_HOST: '',
      PORT_MCP: String(mcp),
      PORT_API: String(api),
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  kid.stdout.on('data', (d) => (out += d));
  kid.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 100 && !(await reach(api, '127.0.0.1')); i++)
    await new Promise((r) => setTimeout(r, 200));
  const stop = () => {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(kid.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    else kid.kill('SIGTERM');
    rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { mcp, api, out: () => out, stop };
}

test(
  '⑥ 진짜로 — HUB_HOST 없으면 127.0.0.1 로만 · 0.0.0.0 이면 LAN 으로도 붙고 경고',
  { timeout: 120_000 },
  async () => {
    const lan = lanIp();
    const a = await bootHub({});
    try {
      assert.ok(await reach(a.api, '127.0.0.1'), a.out());
      assert.ok(await reach(a.mcp, '127.0.0.1'), a.out());
      if (lan) {
        assert.equal(await reach(a.api, lan), false, `기본인데 LAN(${lan})으로 붙었다`);
        assert.equal(await reach(a.mcp, lan), false, `기본인데 LAN(${lan})으로 붙었다`);
      }
      assert.match(a.out(), /받는 주소 127\.0\.0\.1/);
      assert.doesNotMatch(a.out(), /루프백이 아닌/);
    } finally {
      a.stop();
    }
    const b = await bootHub({ HUB_HOST: '0.0.0.0' });
    try {
      assert.ok(await reach(b.api, '127.0.0.1'), b.out());
      if (lan) assert.ok(await reach(b.api, lan), `0.0.0.0 인데 LAN(${lan})으로 안 붙었다`);
      assert.match(b.out(), /루프백이 아닌 0\.0\.0\.0 에서 받는다.*code=hub\.lan_open/);
      // 11-25: 3단계 ② 뒤 읽기도 로그인 — "늘 열림" 이 돌아오지 않게
      assert.match(b.out(), /inbox · 머신 상태 읽기\(3단계 ②/);
      assert.doesNotMatch(b.out(), /늘 열림/);
    } finally {
      b.stop();
    }
  },
);
