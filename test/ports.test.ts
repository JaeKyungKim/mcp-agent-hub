// 허브 포트 기본값 한곳(src/util/ports.ts · 리포트 #2211 §06 · 묶음 G2 · 2026-11-13)
//   ① 읽는 꼴 — 없음 · 빈 값 · 숫자 아님 · 0 이면 기본(옛 `Number(env.X) || 기본` 그대로) · 기본값 4000 · 4001 · 5173 자체도 고정
//      (바뀌면 클라이언트 설정 · 안내 · 북마크가 모두 틀린다 — 바꾸려면 이 시험과 함께)
//   ② 게이트 — src · scripts(.ts) · 대시보드 설정이 기본 포트를 숫자로 쓰지 않고 PORT_* env 를 직접 읽지 않는다(ports.ts 만) ·
//      부르는 곳이 실제로 부른다
//   ③ CommonJS 사본 셋(scripts/dev.cjs · scripts/hub-env.cjs · ecosystem.config.js — TS 를 못 부르는 까닭은 ports.ts 머리)이 정본과
//      같은 값 · 11-26 옛 hub-ui/start-ui.cjs(vite preview --port)의 사본은 운영 서버 ui-server.ts 로 바뀌며 없어졌다(그 파일은 ② 가 훑는다 ·
//      pm2 입구 serve-ui.cjs 에 사본이 다시 생기지 않는지 본다)
//   ④ make-hub-tls — PORT_API 가 빈 값이어도 폐기 목록 주소가 허브 REST 기본 포트(옛 `?? 4001` 꼴 = :0 · 맞추며 바뀐 동작)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import {
  DEFAULT_PORT_API,
  DEFAULT_PORT_MCP,
  DEFAULT_PORT_UI,
  hubApiPort,
  hubMcpPort,
  hubUiPort,
} from '../src/util/ports';

const REPO = path.resolve(__dirname, '..');
const rel = (f: string) => path.relative(REPO, f).replace(/\\/g, '/');
const src = (f: string) => readFileSync(path.join(REPO, f), 'utf8');
const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;

test('① 읽는 꼴 — 없음 · 빈 값 · 숫자 아님 · 0 이면 기본 · 기본값은 4000 · 4001 · 5173', () => {
  assert.deepEqual([DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI], [4000, 4001, 5173]);
  for (const [read, key, dflt] of [
    [hubMcpPort, 'PORT_MCP', DEFAULT_PORT_MCP],
    [hubApiPort, 'PORT_API', DEFAULT_PORT_API],
    [hubUiPort, 'PORT_UI', DEFAULT_PORT_UI],
  ] as const) {
    assert.equal(read(env({})), dflt, `${key} 없음`);
    for (const v of ['', '0', 'abc', '  '])
      assert.equal(read(env({ [key]: v })), dflt, `${key}=${JSON.stringify(v)}`);
    assert.equal(read(env({ [key]: '4123' })), 4123, `${key}=4123 은 그대로`);
  }
  // 다른 포트의 값을 읽지 않는다
  assert.equal(hubApiPort(env({ PORT_MCP: '4100', PORT_UI: '5100' })), DEFAULT_PORT_API);
});

const walk = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : walk(p, ext);
    return ext.test(n) ? [p] : [];
  });

test('② 게이트 — 기본 포트를 숫자로 쓰거나 PORT_* 를 직접 읽는 곳이 ports.ts 밖에 없다(src · scripts · 대시보드 설정)', () => {
  const files = [
    ...walk(path.join(REPO, 'src'), /\.ts$/),
    ...walk(path.join(REPO, 'scripts'), /\.ts$/),
    ...['vite.config.ts', 'preview-dual-port.ts', 'hub-tls-config.ts', 'ui-server.ts'].map((f) =>
      path.join(REPO, 'hub-ui', f),
    ),
  ].filter((f) => rel(f) !== 'src/util/ports.ts');
  assert.ok(files.length > 200, `훑은 파일이 ${files.length}개뿐`);
  // 숫자 그대로 쓴 꼴만(`4_000` 같은 크기 · 글자 수는 포트가 아니다 — search/chunk.ts 등)
  const PORTS = new Set([DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI].map(String));
  const ENV_KEYS = new Set(['PORT_MCP', 'PORT_API', 'PORT_UI']);
  const scan = (name: string, text: string) => {
    const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
      const at = () => `${name}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
      // 글(문자열 · 템플릿 글 · 주석)의 숫자는 노드가 아니다 — 코드의 숫자만 본다
      if (ts.isNumericLiteral(n) && PORTS.has(n.getText())) out.push(`${at()} 숫자 ${n.getText()}`);
      if (ts.isPropertyAccessExpression(n) && ENV_KEYS.has(n.name.text))
        out.push(`${at()} ${n.getText()}`);
      if (
        ts.isElementAccessExpression(n) &&
        ts.isStringLiteral(n.argumentExpression) &&
        ENV_KEYS.has(n.argumentExpression.text)
      )
        out.push(`${at()} ${n.getText()}`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  };
  // 스캐너가 아는 꼴은 잡는다(옛 자리들) · 글 속 숫자는 안 잡는다
  assert.deepEqual(
    scan(
      't.ts',
      "const a = Number(process.env.PORT_API) || 4001;\nconst b = `x ${env['PORT_MCP'] ?? 4000}`;\nconst c = 'REST :4001 · 4000';\n// 5173\n",
    ),
    [
      't.ts:1 process.env.PORT_API',
      't.ts:1 숫자 4001',
      "t.ts:2 env['PORT_MCP']",
      't.ts:2 숫자 4000',
    ],
  );
  const bad = files.flatMap((f) => scan(rel(f), readFileSync(f, 'utf8')));
  assert.deepEqual(
    bad,
    [],
    '기본 포트 · PORT_* 읽기는 src/util/ports.ts 의 DEFAULT_PORT_* · hub*Port() 로',
  );
  // 부르는 곳이 실제로 부른다(허브 리스너 · 루트 색인 · 평문 안내 · 로그인 안내 · 첫 등록 · 파일 주소 · 대시보드)
  assert.match(src('src/index.ts'), /const PORT_MCP = hubMcpPort\(\);/);
  assert.match(src('src/index.ts'), /apiPort: hubApiPort\(\),/);
  assert.match(src('src/api/index.ts'), /const PORT_API = hubApiPort\(\);/);
  assert.match(src('src/api/index.ts'), /mcpPort: hubMcpPort\(\),/);
  assert.match(src('src/api/hub-index.ts'), /const mcpPort = hubMcpPort\(env\);/);
  assert.match(src('src/api/routes/auth.ts'), /apiPort: hubApiPort\(\),/);
  assert.match(src('src/auth/help-login.ts'), /apiPort = hubApiPort\(\)\)/);
  assert.match(
    src('src/auth/setup.ts'),
    /SETUP_URL = `https:\/\/127\.0\.0\.1:\$\{hubApiPort\(\)\}\/setup`/,
  );
  assert.match(src('src/auth/setup.ts'), /localhost:\$\{hubUiPort\(\)\}/);
  assert.match(src('src/files/store.ts'), /apiPort: hubApiPort\(env\),/);
  assert.match(src('hub-ui/vite.config.ts'), /const apiPort = hubApiPort\(process\.env\)/);
  assert.match(src('hub-ui/vite.config.ts'), /const uiPort = hubUiPort\(process\.env\)/);
  assert.match(src('hub-ui/ui-server.ts'), /port: hubUiPort\(env\),/); // 운영 대시보드(11-26 옛 vite preview 자리)
  assert.match(src('hub-ui/ui-server.ts'), /apiPort: hubApiPort\(env\),/);
  assert.equal(
    (src('scripts/auth-reset.ts').match(/\$\{SETUP_URL\}/g) ?? []).length,
    4, // two notices, each in Korean and English
    'auth-reset 의 두 안내(한국어 · 영어) = 허브의 등록 주소',
  );
});

test('③ CommonJS 사본 셋이 정본과 같은 값 — dev.cjs(글) · hub-env.cjs · ecosystem.config.js(돌려 본다)', () => {
  // dev.cjs — 띄우면 포트를 실제로 잡아 보므로(떠 있는 허브와 겹친다) 글에서 읽는다
  const dev = src('scripts/dev.cjs');
  for (const [k, v] of [
    ['PORT_MCP', DEFAULT_PORT_MCP],
    ['PORT_API', DEFAULT_PORT_API],
    ['PORT_UI', DEFAULT_PORT_UI],
  ] as const) {
    const m = new RegExp(`const ${k} = Number\\(process\\.env\\.${k}\\) \\|\\| (\\d+);`).exec(dev);
    assert.ok(m, `dev.cjs 에서 ${k} 기본을 못 찾았다 — 시험을 고칠 것`);
    assert.equal(Number(m[1]), v, `dev.cjs 의 ${k} 기본`);
  }
  // pm2 의 대시보드 입구(serve-ui.cjs)는 포트를 글로 갖지 않는다 — 운영 서버(ui-server.ts)가 ports.ts 를 부른다(위 ②)
  assert.doesNotMatch(
    src('hub-ui/serve-ui.cjs').replace(/^\s*\/\/.*$/gm, ''),
    /PORT_UI|5173/,
    'serve-ui.cjs 에 포트 사본이 생겼다',
  );

  const T = mkdtempSync(path.join(tmpdir(), 'ports-'));
  try {
    // hub-env.cjs — 앱 env 에 포트가 없는 ecosystem 이면 제 기본값을 낸다(배포 · init.sh 가 보는 값)
    const eco = path.join(T, 'eco-empty.config.js');
    writeFileSync(
      eco,
      "module.exports = { apps: [{ name: 'mcp-hub', cwd: __dirname, env: {} }, { name: 'hub-ui', env: {} }] };\n",
    );
    const clean: NodeJS.ProcessEnv = { ...process.env };
    for (const k of ['PORT_MCP', 'PORT_API', 'PORT_UI']) delete clean[k];
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'hub-env.cjs'), eco], {
      encoding: 'utf8',
      env: clean,
    });
    assert.equal(r.status, 0, r.stderr);
    const kv = Object.fromEntries(
      r.stdout
        .trim()
        .split('\n')
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
    );
    assert.deepEqual(
      [kv.PORT_MCP, kv.PORT_API, kv.PORT_UI],
      [DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI].map(String),
      'hub-env.cjs 의 기본 포트',
    );
    // ecosystem.config.js — .env 없이 pm2 와 같은 require 로(test/bind-host.test.ts ④ 와 같은 길)
    copyFileSync(path.join(REPO, 'ecosystem.config.js'), path.join(T, 'ecosystem.config.js'));
    // ecosystem 은 CommonJS 설정 파일이다(pm2 가 require 한다) — 같은 길로 읽는다
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const eco2 = require(path.join(T, 'ecosystem.config.js')) as {
      apps: { name: string; env: Record<string, string> }[];
    };
    const apps = eco2.apps;
    const byName = Object.fromEntries(apps.map((a) => [a.name, a.env]));
    assert.deepEqual(
      [
        byName['mcp-hub'].PORT_MCP,
        byName['mcp-hub'].PORT_API,
        byName['hub-ui'].PORT_UI,
        byName['hub-ui'].PORT_API,
      ],
      [DEFAULT_PORT_MCP, DEFAULT_PORT_API, DEFAULT_PORT_UI, DEFAULT_PORT_API].map(String),
      'ecosystem.config.js 의 기본 포트',
    );
  } finally {
    rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('④ make-hub-tls — 폐기 목록 주소의 포트 = --crl-port › 허브 REST 포트 · PORT_API 가 빈 값이면 기본(옛 꼴은 :0)', (t) => {
  const tsx = path.join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const script = path.join(REPO, 'scripts', 'make-hub-tls.ts');
  const T = mkdtempSync(path.join(tmpdir(), 'ports-tls-'));
  try {
    const run = (dir: string, port: string) =>
      spawnSync(process.execPath, [tsx, script, '--loopback-only', '--days', '2'], {
        env: { ...process.env, HUB_TLS_DIR: path.join(T, dir), PORT_API: port },
        encoding: 'utf8',
      });
    const empty = run('empty', '');
    if (empty.status === 2) return t.skip('openssl 없음');
    assert.equal(empty.status, 0, empty.stderr);
    assert.match(
      empty.stdout,
      new RegExp(`http://127\\.0\\.0\\.1:${DEFAULT_PORT_API}/tls/ca\\.crl`),
      '빈 PORT_API = 허브 기본 REST 포트',
    );
    assert.doesNotMatch(empty.stdout, /:0\/tls\/ca\.crl/);
    const set = run('set', '4123');
    assert.equal(set.status, 0, set.stderr);
    assert.match(
      set.stdout,
      /http:\/\/127\.0\.0\.1:4123\/tls\/ca\.crl/,
      'PORT_API 는 그대로 따른다',
    );
  } finally {
    rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
