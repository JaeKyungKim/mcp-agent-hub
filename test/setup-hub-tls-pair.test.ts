// setup-hub-tls.sh --pair · setup-hub-tls.ps1 -Pair(2a-1 ⑥ · docs/DESIGN-auth-2a-1.md 7 · 9 절 · P9 = K9 headersHelper) — 진짜 허브 REST(로그인 모드
// session · 임시 DB · 시험 인증서)에 대고 끝까지 돌린다. 허용은 이 시험이 한다 — 스크립트가 찍은 번호를 읽어 허브 메모리의 그 요청에 decidePairing.
// 가짜 claude = ~/.claude.json 을 실제 CLI 처럼 바꾸고, `mcp list` 는 **그 항목의 headersHelper 명령을 기본 셸로 실제로 돌려**(Windows = cmd.exe)
// 머리 JSON 이 기기 토큰이면 Connected — 도우미 명령이 셸을 가리지 않는 꼴인지까지 본다.
// 지키는 것: 번호 → 허용 → 토큰 파일(그 주소의 /mcp 에서 통하는 토큰) · 도우미 → user 항목 headersHelper(토큰은 ~/.claude.json 에 없다 ·
//   옛 Authorization · X-Hub-Auth 머리는 빼고 다른 머리 · oauth 는 그대로) · 7) Connected · 0 / 거절 · 틀린 번호 = 7 / 시간 초과 = 8 /
//   파이썬 · node 같은 줄 · 같은 항목 / 출력에 토큰 원문 0 / PowerShell 판 같은 흐름.
// 2a-1 ⑦ 도 여기서(같은 시험 허브): --oauth = 머리 X-Hub-Auth: oauth(옛 Authorization · headersHelper 빼기 · 다른 칸 그대로 · 다시 = 그대로) ·
//   --oauth-off = 그 머리만 · 함께 못 쓰는 인자 = 1 · --trust-browser(⚠️ IP 를 묶지 않는 CA · 시험 명령으로 저장소 흉내 — 실제 신뢰 저장소는 안 건드린다) ·
//   --check 의 정보 줄(브라우저 CA 신뢰 · 인증 칸 이름 — 값은 안 찍는다 · 종료 코드에 안 센다) · PowerShell 판 같은 흐름.
// K6(11-07 F2 와 함께): --oauth · --oauth-off 가 데스크톱 앱(mcp-remote)의 허브 항목 args 끝에 --header X-Hub-Auth:oauth 를 넣고 뺀다
//   (옛 주소는 고치고 넣는다 · 다시 = 그대로 · 백업 한 번 · 다른 머리 · 칸 그대로 · 파이썬 · node 같은 바이트 · PowerShell node 판 · 내장 판).
// 2a-3 09(11-18): 쓸 길이 없으면(읽기 전용 ~/.claude.json) 허브에 짝짓기를 요청하기 전에 5(토큰을 버리지 않게) · CLI 없이(none) 짝지으면
//   ~/.claude.json 에 직접 headersHelper(다른 칸 · 다른 서버 그대로) · 7) = ℹ️ + 0 · PATH 밖 ~/.claude/remote/ccd-cli 가장 새 판으로 끝까지(Connected) ·
//   PowerShell 판 같은 뜻(node 로 직접).
// 2a-3 10(11-18): 두 단계 짝짓기 --pair-start(번호를 찍고 바로 끝 · 요청 파일 나만 읽게) → 허용 → --pair-finish(토큰 → 4) ~ 7) · 파일 지움) ·
//   없으면 1 · 거절 7 · 시간 초과 8(파일 지움) · 다른 허브 1 · "👉 사용자에게 전한다:" 줄 = 시작 · 끝 하나씩 · PowerShell -PairStart · -PairFinish.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { FastifyInstance } from 'fastify';

const root = mkdtempSync(join(tmpdir(), 'setup-pair-test-'));
process.env.HUB_KEYS_DIR = join(root, 'keys');

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { createPlainMcpGuideApp } from '../src/mcp/plain-guide';
import { listenDual } from '../src/util/dual-port';
import { setHubTlsForTest, type HubTls } from '../src/util/hub-tls';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { decidePairing, waitingPairings } from '../src/auth/oauth/pairing';
import { verifyDeviceToken } from '../src/auth/oauth/devices';
import { freePort, makeTestTls } from './tls-helper';

const BASH = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const WIN = process.platform !== 'win32';
const posix = (p: string) => p.replace(/\\/g, '/');
/** 파이썬 갈래의 이름 — Windows = python(python3 은 스토어로 보내는 가짜일 수 있다) · 그 밖 = python3(Ubuntu 엔 python 이 없다 · CI ubuntu 12-07) */
const PY = process.platform === 'win32' ? 'python' : 'python3';
let tls: HubTls;
let app: FastifyInstance;
let dual: Server;
let mdual: Server;
let PORT = 0;
let MPORT = 0;
let script = '';
let ps1 = '';
let ownerId = '';
const NAME = 'mcp-agent-hub';

/** ~/.claude.json 을 실제 CLI 처럼 바꾸는 가짜 claude — 출력은 동기로(Windows 파이프는 process.exit 전에 안 비워질 수 있다) */
const FAKE = `const fs = require('fs'), path = require('path'), cp = require('child_process');
const out = (s) => fs.writeSync(1, s + '\\n');
function run(args) {
  if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');
  const cj = process.env.FAKE_CJ;
  let d = {};
  try { d = JSON.parse(fs.readFileSync(cj, 'utf8')); } catch (e) {}
  const s = d.mcpServers && typeof d.mcpServers === 'object' ? d.mcpServers : (d.mcpServers = {});
  const save = () => fs.writeFileSync(cj, JSON.stringify(d, null, 2));
  if (args[0] !== 'mcp') return 1;
  if (args[1] === 'remove') { if (!(args[4] in s)) return 1; delete s[args[4]]; save(); return 0; }
  if (args[1] === 'add') { if (args[6] in s) return 1; s[args[6]] = { type: 'http', url: args[7] }; save(); return 0; }
  if (args[1] === 'add-json') {
    if (args[4] in s) return 1;
    const j = JSON.parse(args[5]);
    s[args[4]] = Object.fromEntries(Object.entries(j).filter(([k]) => ['type', 'url', 'headers', 'headersHelper', 'oauth'].includes(k)));
    save();
    return 0;
  }
  if (args[1] === 'list') {
    for (const [k, v] of Object.entries(s)) {
      let ok = false;
      if (v && v.headersHelper) {
        try {
          const o = JSON.parse(cp.execSync(v.headersHelper, { encoding: 'utf8', shell: true, stdio: ['ignore', 'pipe', 'ignore'] }));
          ok = /^Bearer hubdev_[A-Za-z0-9_-]{43}$/.test(o.Authorization || '') && Object.keys(o).length === 1;
        } catch (e) {}
      }
      out(k + ': ' + v.url + ' (HTTP) - ' + (ok ? '✔ Connected' : '✗ Failed to connect'));
    }
    return 0;
  }
  return 1;
}
if (require.main === module) process.exit(run(process.argv.slice(2)));
else if (path.basename(process.argv[1] || '') === 'mcp') process.exit(run(['mcp', ...process.argv.slice(2)]));
`;
const fakeCjs = join(root, 'fake-claude.cjs');
const fakeSh = join(root, 'fake-claude.sh');
const fakeExe = join(root, 'fake-claude.exe');
// 신뢰 저장소 흉내(2a-1 ⑦) — 넣기 = 인자(인증서 파일)를 적고 표시 파일을 만든다 · 보기 = 표시 파일이 있나 · ⛔ 실제 운영체제 저장소는 안 건드린다
const trustAddSh = join(root, 'trust-add.sh');
const trustCheckSh = join(root, 'trust-check.sh');
const trustAddCmd = join(root, 'trust-add.cmd');
const trustCheckCmd = join(root, 'trust-check.cmd');

before(async () => {
  PORT = await freePort();
  MPORT = await freePort();
  tls = makeTestTls(join(root, 'tls'), PORT);
  setHubTlsForTest(tls);
  app = await buildApiApp({ tls, loginMode: 'session', hostPolicy: null });
  await app.ready();
  const plain = http.createServer(createPlainRestGuide(() => ({ mcpPort: MPORT, apiPort: PORT, fingerprint: tls.fingerprint256, caPem: tls.ca, crl: tls.crl })));
  dual = await listenDual({ port: PORT, host: '127.0.0.1', tls: app.server as unknown as https.Server, plain });
  const mcpTls = https.createServer({ key: tls.key, cert: tls.cert }, (_req, res) => {
    res.statusCode = 400;
    res.end('{}');
  });
  const mcpPlain = http.createServer(createPlainMcpGuideApp(() => ({ mcpPort: MPORT, apiPort: PORT, fingerprint: tls.fingerprint256 })));
  mdual = await listenDual({ port: MPORT, host: '127.0.0.1', tls: mcpTls, plain: mcpPlain });
  const sh = await fetch(`http://127.0.0.1:${PORT}/scripts/setup-hub-tls.sh`);
  assert.equal(sh.status, 200);
  script = join(root, 'setup-hub-tls.sh');
  writeFileSync(script, await sh.text());
  const ps = await fetch(`http://127.0.0.1:${PORT}/scripts/setup-hub-tls.ps1`);
  ps1 = join(root, 'setup-hub-tls.ps1');
  writeFileSync(ps1, Buffer.from(await ps.arrayBuffer()));
  writeFileSync(fakeCjs, FAKE);
  writeFileSync(fakeSh, `#!/usr/bin/env bash\nexec node "${posix(fakeCjs)}" "$@"\n`, { mode: 0o755 });
  if (process.platform === 'win32') copyFileSync(process.execPath, fakeExe);
  writeFileSync(trustAddSh, '#!/usr/bin/env bash\nprintf "%s\\n" "$1" >> "$TRUST_LOG"\n[ -n "${TRUST_FAIL:-}" ] && exit 1\n: > "$TRUST_MARK"\n', { mode: 0o755 });
  writeFileSync(trustCheckSh, '#!/usr/bin/env bash\n[ -f "$TRUST_MARK" ]\n', { mode: 0o755 });
  writeFileSync(trustAddCmd, '@echo %~1>>"%TRUST_LOG%"\r\n@type nul > "%TRUST_MARK%"\r\n');
  writeFileSync(trustCheckCmd, '@if exist "%TRUST_MARK%" (exit /b 0) else (exit /b 1)\r\n');
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
});

after(async () => {
  setHubTlsForTest(null);
  dual?.close();
  mdual?.close();
  await app?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const json = (o: unknown) => JSON.stringify(o, null, 2);
function home(name: string, entry: Record<string, unknown> = { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` }) {
  const h = join(root, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Local'), { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: {} }));
  writeFileSync(join(h, '.claude.json'), json({ numStartups: 3, mcpServers: { [NAME]: entry, other: { command: 'x' } } }));
  return h;
}
const readCj = (h: string) => JSON.parse(readFileSync(join(h, '.claude.json'), 'utf8'));

type Decide = { allow: boolean; wrong?: boolean } | null;
/** Git for Windows 의 bin/bash.exe 는 진짜 bash 를 띄우는 껍데기라 p.kill() 은 껍데기만 죽이고 진짜 bash 는 관을 쥔 채 돈다
 *  (close 가 안 온다 — 11-05 돌연변이 L4 가 300초 나무째 죽임으로만 잡혔다) → Windows 는 나무째 */
function killTree(p: ChildProcess) {
  if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else p.kill();
}
/** env 에 PATH 를 주면 process.env 의 Path · PATH(대소문자 갈래)를 먼저 뺀다 — Windows 는 두 칸이 같이 가면 어느 쪽이 쓰일지 모른다 */
function baseEnv(env: Record<string, string>) {
  const b: Record<string, string | undefined> = { ...process.env };
  if (env.PATH !== undefined) for (const k of Object.keys(b)) if (k.toUpperCase() === 'PATH') delete b[k];
  // 시험을 돌리는 쪽이 Claude Code 면 그 환경 변수가 끝 줄의 다시 시작하는 법을 바꾼다(2a-3 10) — 시험이 준 것만 남긴다
  for (const k of CLAUDE_ENV) if (!(k in env)) delete b[k];
  return b;
}
const CLAUDE_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH'];
/** 끝 줄의 다시 시작하는 법(스크립트 글 그대로 — 바뀌면 여기도) */
const HOW = {
  all: '터미널 CLI = claude 를 끝내고 다시 실행 · VS Code = 창 다시 열기 · 데스크톱 앱 = 트레이에서 완전히 종료 후 다시 · 데스크톱 앱 SSH 원격 = 이 서버로 새 세션(앱만 다시 열면 원격 프로세스가 남는다)',
  cli: '터미널의 claude 를 끝내고(/exit) 다시 실행한다',
  vscode: 'VS Code 창을 다시 연다(명령 팔레트 → Developer: Reload Window)',
  desktop: '데스크톱 앱을 트레이에서 완전히 종료한 뒤 다시 연다',
  remote: '데스크톱 앱에서 이 서버로 새 세션을 연다(앱만 다시 열면 원격의 Claude Code 프로세스가 옛 설정으로 남는다)',
};
/** 사람에게 전할 끝 줄(짝짓기 = 도우미 · 아니면 /mcp 인증 덧말) */
const endLine = (how: string, helper = false) =>
  `👉 사용자에게 전한다: 설정이 끝났습니다 — 이 기기의 Claude Code 를 다시 시작해 주세요: ${how} · 다시 시작한 뒤 허브 툴이 보이면 끝` +
  `${helper ? '' : '(안 보이면 /mcp → mcp-agent-hub → 인증 → 브라우저에서 허브 로그인 · [허용])'} · 허브 인증서 지문 ${tls.fingerprint256} 이 허브 PC 의 값과 같은지 확인`;
/** 출력에서 사람에게 전할 줄만 */
const relays = (out: string) => out.split('\n').filter((l) => l.startsWith('👉'));
/** PATH 에서 claude 가 든 자리를 뺀다 — CLI 찾기 시험이 이 PC 의 진짜 claude 를 부르지 않게 */
const pathNoClaude = () =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .filter((d) => d && !['claude', 'claude.exe', 'claude.cmd'].some((f) => existsSync(join(d, f))))
    .join(delimiter);
/** 스크립트를 띄우고 번호가 찍히면 그 요청을 허용 · 거절(null = 그대로 둔다) */
function runPair(cmd: string, argv: string[], env: Record<string, string>, decide: Decide) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const p = spawn(cmd, argv, { cwd: env.HOME ?? env.HUB_SETUP_HOME, env: { ...baseEnv(env), ...env } });
    let out = '';
    let err = '';
    let decided = false;
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => {
      out += c;
      const m = out.match(/짝짓기 번호 {3}▶ {2}(\d\d) {2}◀/);
      if (m && !decided && decide) {
        decided = true;
        const w = waitingPairings().find((r) => r.name === env.HUB_PAIR_NAME);
        assert.ok(w, '허브가 그 짝짓기 요청을 쥐고 있다');
        const number = decide.wrong ? (m[1] === '00' ? '01' : '00') : m[1];
        decidePairing(w!.id, { number, allow: decide.allow, userId: ownerId, bySessionRef: 'pair-test01' });
      }
    });
    p.stderr.on('data', (c: string) => (err += c));
    const k = setTimeout(() => killTree(p), 120_000);
    p.on('close', (code) => {
      clearTimeout(k);
      resolve({ code, out: out.replace(/\r\n/g, '\n'), err: err.replace(/\r\n/g, '\n') });
    });
  });
}
const shEnv = (h: string, pairName: string, more: Record<string, string> = {}) => ({
  HOME: posix(h),
  APPDATA: join(h, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(h, 'AppData', 'Local'),
  XDG_CONFIG_HOME: posix(join(h, '.config')),
  HUB: '',
  HUB_MCP_PORT: String(MPORT),
  HUB_SETUP_CLAUDE: posix(fakeSh),
  FAKE_CJ: join(h, '.claude.json'),
  FAKE_LOG: join(h, 'claude.log'),
  HUB_PAIR_NAME: pairName,
  ...more,
});
const runSh = (h: string, pairName: string, decide: Decide, more: Record<string, string> = {}) => runPair(BASH, [posix(script), '--pair'], shEnv(h, pairName, more), decide);

/** 받은 기기 토큰 · 도우미 · 항목을 함께 본다 */
function checkPaired(h: string, r: { out: string; err: string }, pairName: string, helperFile: string, relayCount = 2) {
  assert.equal(relays(r.out).length, relayCount, `사람에게 전할 줄 = 시작 · 끝 하나씩(받기만이면 끝 하나)\n${relays(r.out).join('\n')}`);
  assert.equal(relays(r.out).at(-1), endLine(HOW.all, true), '끝 줄 = 다시 시작하는 법(시험은 Claude Code 밖 = 넷 다)');
  const token = readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8').trim();
  assert.match(token, /^hubdev_[A-Za-z0-9_-]{43}$/);
  assert.ok(verifyDeviceToken(token, '127.0.0.1').ok, '받은 토큰은 이 주소의 /mcp 에서 통한다');
  const row = sqlite.prepare('SELECT name, bound_ip, approved_by_session FROM device_tokens WHERE name = ?').get(pairName) as Record<string, string>;
  assert.deepEqual(row, { name: pairName, bound_ip: '127.0.0.1', approved_by_session: 'pair-test01' });
  const entry = readCj(h).mcpServers[NAME];
  assert.equal(entry.url, `https://127.0.0.1:${MPORT}/mcp`);
  assert.match(entry.headersHelper, new RegExp(`${helperFile.replace('.', '\\.')}"$`));
  assert.ok(!readFileSync(join(h, '.claude.json'), 'utf8').includes(token), '토큰은 ~/.claude.json 에 없다');
  const hdr = JSON.parse(execSync(entry.headersHelper, { encoding: 'utf8' }));
  assert.deepEqual(hdr, { Authorization: `Bearer ${token}` }, '도우미 = 머리 JSON 한 줄(기본 셸로 돌렸다)');
  assert.ok(!r.out.includes(token) && !r.err.includes(token), '출력에 토큰 원문이 없다');
  assert.match(r.out, /7\) 기기 토큰으로 붙는지 — claude mcp list 의 mcp-agent-hub\n {3}✅ mcp-agent-hub: https:\/\/127\.0\.0\.1:\d+\/mcp \(HTTP\) - ✔ Connected/);
  assert.match(r.out, /✅ 짝짓기 끝/);
  return { token, entry };
}

test('⭐ sh --pair — 번호 → 허용 → 토큰 파일 · 도우미 · headersHelper(옛 인증 머리는 빼고 다른 칸 그대로) · Connected · 0 · 파이썬 · node 같은 항목', async () => {
  const entries: unknown[] = [];
  const steps: string[] = [];
  for (const tool of [PY, 'node']) {
    const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { Authorization: 'Bearer old', 'x-hub-auth': 'oauth', 'X-Keep': '한글 값' }, oauth: { clientId: 'c' } };
    const h = home(`pair-${tool}`, old);
    const r = await runSh(h, `box-${tool}`, { allow: true }, { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.match(r.out, /3-1\) 짝짓기/);
    assert.match(r.out, /✅ 머리 도우미\(headersHelper\)를 넣었다 — 칸: headers oauth headersHelper/);
    const { entry } = checkPaired(h, r, `box-${tool}`, 'mcphub-auth-header.sh');
    assert.deepEqual(entry.headers, { 'X-Keep': '한글 값' }, '옛 Authorization · X-Hub-Auth 머리는 빼고 다른 머리는 그대로');
    assert.deepEqual(entry.oauth, { clientId: 'c' });
    assert.deepEqual(readCj(h).mcpServers.other, { command: 'x' });
    assert.equal(readCj(h).numStartups, 3);
    entries.push({ ...entry, headersHelper: String(entry.headersHelper).replace(`pair-${tool}`, 'X') });
    steps.push(r.out.slice(r.out.indexOf('4) '), r.out.indexOf('5) ')));
  }
  assert.deepEqual(entries[1], entries[0], '파이썬 · node 같은 항목');
  assert.equal(steps[1], steps[0], '파이썬 · node 같은 줄');
});

test('⭐ sh --pair — 이미 같은 도우미면 claude 를 안 부른다(다시 짝지어도 항목 그대로 · 토큰만 새로)', async () => {
  const h = home('pair-again');
  const r1 = await runSh(h, 'again', { allow: true });
  assert.equal(r1.code, 0, r1.out + r1.err);
  const first = readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8');
  rmSync(join(h, 'claude.log'), { force: true });
  const r2 = await runSh(h, 'again', { allow: true });
  assert.equal(r2.code, 0, r2.out + r2.err);
  assert.match(r2.out, /✅ 이미 이 주소다 — 그대로 둔다/);
  const calls = readFileSync(join(h, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)[1]);
  assert.deepEqual(calls, ['list'], '항목은 그대로 — 붙는지만 본다');
  assert.notEqual(readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8'), first, '토큰은 새로');
});

test('⭐ sh --pair — 거절 · 틀린 번호 = 7 · 아무것도 안 바꾼다 · 시간 초과 = 8', async () => {
  for (const [name, decide] of [['deny', { allow: false }], ['wrong', { allow: true, wrong: true }]] as const) {
    const h = home(`pair-${name}`);
    const before = readFileSync(join(h, '.claude.json'), 'utf8');
    const r = await runSh(h, `no-${name}`, decide);
    assert.equal(r.code, 7, `${name}\n${r.out}\n${r.err}`);
    assert.match(r.err, /🔴 거절됐다 — 번호가 틀렸거나 대시보드에서 거절했다/);
    assert.equal(existsSync(join(h, '.claude', 'mcphub-device-token')), false);
    assert.equal(readFileSync(join(h, '.claude.json'), 'utf8'), before, 'user 항목 그대로');
  }
  const ht = home('pair-timeout');
  const rt = await runSh(ht, 'no-answer', null, { HUB_PAIR_WAIT_S: '4' });
  assert.equal(rt.code, 8, `${rt.out}\n${rt.err}`);
  assert.match(rt.err, /🔴 10분 안에 허용되지 않았다/);
  // 요청 자체를 허브가 안 받으면(4xx — 공백뿐인 이름 = 400 bad_name · 긴 이름은 허브가 100자로 자른다) 거절 7 — 11-13 까지 "못 닿음" 3 이었다(리포트 #2211 하 8.5)
  const hb = home('pair-badname');
  const rb = await runSh(hb, ' ', null);
  assert.equal(rb.code, 7, `${rb.out}\n${rb.err}`);
  assert.match(rb.err, /🔴 짝짓기 요청이 안 됐다\(HTTP 400\)/);
  assert.equal(existsSync(join(hb, '.claude', 'mcphub-device-token')), false);
});

test('⭐ PowerShell -Pair — 요청을 허브가 안 받으면(4xx) 거절 7(리포트 #2211 하 8.5)', { skip: WIN }, async () => {
  const h = home('ps-pair-badname');
  const r = await runPair(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Pair'],
    {
      HUB: '',
      HUB_SETUP_HOME: h,
      HUB_MCP_PORT: String(MPORT),
      APPDATA: join(h, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(h, 'AppData', 'Local'),
      HUB_SETUP_CLAUDE: 'none',
      HUB_PAIR_NAME: ' ', // 공백뿐 = 400 bad_name
    },
    null,
  );
  assert.equal(r.code, 7, `${r.out}\n${r.err}`);
  assert.match(r.err, /🔴 짝짓기 요청이 안 됐다\(HTTP 400\)/);
});

test('⭐ PowerShell -Pair — 같은 흐름 · 도우미 = powershell -File(.ps1) · claude 가 .exe 면 add-json · 기본 셸(cmd)로 돌려도 머리 JSON', { skip: WIN }, async () => {
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { authorization: 'Bearer old', 'X-Keep': 'v' } };
  const h = home('ps-pair', old);
  const r = await runPair(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Pair'],
    {
      HUB: '',
      HUB_SETUP_HOME: h,
      HUB_MCP_PORT: String(MPORT),
      APPDATA: join(h, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(h, 'AppData', 'Local'),
      HUB_SETUP_CLAUDE: fakeExe,
      FAKE_CJ: join(h, '.claude.json'),
      FAKE_LOG: join(h, 'claude.log'),
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(fakeCjs)}"`.trim(),
      HUB_PAIR_NAME: 'ps-box',
    },
    { allow: true },
  );
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(r.out, /✅ 머리 도우미\(headersHelper\)를 넣었다 — 칸: headers headersHelper/);
  const { entry } = checkPaired(h, r, 'ps-box', 'mcphub-auth-header.ps1');
  assert.match(entry.headersHelper, /^"[^"]+\/powershell\.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "/);
  assert.deepEqual(entry.headers, { 'X-Keep': 'v' });
});

// ── 2a-3 09(11-18) — 쓸 길을 짝짓기 전에 · CLI 없이 직접 · PATH 밖 CLI ─────────────────
test('⭐ sh --pair — 쓸 길이 없으면(읽기 전용 ~/.claude.json) 허브에 요청하기 전에 5 · 토큰 0(2a-3 09)', async () => {
  const h = home('pair-nowrite');
  const f = join(h, '.claude.json');
  const before = readFileSync(f, 'latin1');
  chmodSync(f, 0o444);
  try {
    const r = await runSh(h, 'no-write', null, { HUB_SETUP_CLAUDE: 'none', HUB_PAIR_WAIT_S: '3' });
    assert.equal(r.code, 5, `${r.out}\n${r.err}`);
    assert.match(r.err, /🔴 짝짓기 전에 멈춘다 — ~\/\.claude\.json 에 쓸 길이 없다\(.*\) · 허브에 짝짓기를 요청하지 않았다/);
    assert.doesNotMatch(r.out, /3-1\) 짝짓기|짝짓기 번호/);
    assert.equal(waitingPairings().some((w) => w.name === 'no-write'), false, '허브에 짝짓기 요청 0');
    assert.equal(existsSync(join(h, '.claude', 'mcphub-device-token')), false);
    assert.equal(readFileSync(f, 'latin1'), before);
  } finally {
    chmodSync(f, 0o644);
  }
});

test('⭐ sh --pair — CLI 없이(none) = ~/.claude.json 에 직접 headersHelper · 다른 칸 · 다른 서버 그대로 · 7) ℹ️ · 0(2a-3 09)', async () => {
  const entries: unknown[] = [];
  for (const tool of [PY, 'node']) {
    const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { Authorization: 'Bearer old', 'X-Keep': '한글 값' }, oauth: { clientId: 'c' } };
    const h = home(`pair-direct-${tool}`, old);
    const r = await runSh(h, `box-direct-${tool}`, { allow: true }, { HUB_SETUP_CLAUDE: 'none', HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.match(r.out, /✅ 머리 도우미\(headersHelper\)를 넣었다 — 칸: headers oauth headersHelper\n {3}✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 없음\)/);
    assert.match(r.out, /7\) 기기 토큰으로 붙는지 — claude mcp list 의 mcp-agent-hub\n {3}ℹ️ claude CLI 가 없어 붙는지는 못 봤다 — ~\/\.claude\.json 에 직접 썼다/);
    assert.match(r.out, /✅ 짝짓기 끝/);
    const token = readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8').trim();
    assert.ok(verifyDeviceToken(token, '127.0.0.1').ok, '받은 토큰은 이 주소의 /mcp 에서 통한다');
    const cj = readCj(h);
    const entry = cj.mcpServers[NAME];
    assert.deepEqual(entry.headers, { 'X-Keep': '한글 값' }, '옛 Authorization 은 빼고 다른 머리 그대로');
    assert.deepEqual(entry.oauth, { clientId: 'c' });
    assert.deepEqual(JSON.parse(execSync(entry.headersHelper, { encoding: 'utf8' })), { Authorization: `Bearer ${token}` }, '도우미 = 머리 JSON 한 줄');
    assert.deepEqual(cj.mcpServers.other, { command: 'x' }, '다른 서버 그대로');
    assert.equal(cj.numStartups, 3, '파일의 다른 칸 그대로');
    assert.ok(!readFileSync(join(h, '.claude.json'), 'utf8').includes(token), '토큰은 ~/.claude.json 에 없다');
    assert.ok(!r.out.includes(token) && !r.err.includes(token), '출력에 토큰 원문이 없다');
    assert.equal(existsSync(join(h, 'claude.log')), false, 'claude 를 안 불렀다');
    assert.deepEqual(readdirSync(join(h, '.claude')).filter((x) => x.startsWith('mcp-user-')), [], '다 옮겼으면 원래 항목 사본을 지운다');
    entries.push({ ...entry, headersHelper: String(entry.headersHelper).replace(`pair-direct-${tool}`, 'X') });
  }
  assert.deepEqual(entries[1], entries[0], '파이썬 · node 같은 항목');
});

test('⭐ sh --pair — PATH 에 claude 가 없는 데스크톱 앱 SSH 원격 = ~/.claude/remote/ccd-cli 가장 새 판으로 끝까지(Connected) · 원격 끝 줄(2a-3 09)', async () => {
  const h = home('pair-remote');
  for (const v of ['2.1.9', '2.1.10']) {
    const f = join(h, '.claude', 'remote', 'ccd-cli', v);
    mkdirSync(join(f, '..'), { recursive: true });
    writeFileSync(f, `#!/usr/bin/env bash\necho ${v} >> "$FAKE_WHO"\nexec node "${posix(fakeCjs)}" "$@"\n`);
    chmodSync(f, 0o755);
  }
  const r = await runSh(h, 'box-remote', { allow: true }, { HUB_SETUP_CLAUDE: '', PATH: pathNoClaude(), FAKE_WHO: join(h, 'who.log') });
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(r.out, /ℹ️ claude CLI = .*\/\.claude\/remote\/ccd-cli\/2\.1\.10\(PATH 밖에서 찾음\)/);
  checkPaired(h, r, 'box-remote', 'mcphub-auth-header.sh');
  assert.deepEqual([...new Set(readFileSync(join(h, 'who.log'), 'utf8').trim().split('\n'))], ['2.1.10'], '가장 새 판만 불렀다(add-json · list)');
  assert.equal(r.out.trimEnd().split('\n').pop(), endLine(HOW.all, true), '맨 끝 줄 = 사람에게 전할 한 줄(원격 칸 포함 — 09 의 원격 끝 줄은 이 줄로)');
});

// ── 2a-3 10(11-18) — 두 단계 짝짓기(에이전트가 시작 · 사람이 허용 · 에이전트가 받기) ─────────────────
const PSTATE = (h: string) => join(h, '.claude', 'mcphub-pair-pending.json');
/** 시작 출력의 번호로 그 요청을 허용 · 거절(시험이 사람 대신) */
function decideFrom(out: string, pairName: string, allow: boolean) {
  const m = out.match(/짝짓기 번호 {3}▶ {2}(\d\d) {2}◀/);
  assert.ok(m, out);
  const w = waitingPairings().find((x) => x.name === pairName);
  assert.ok(w, '허브가 그 짝짓기 요청을 쥐고 있다');
  decidePairing(w!.id, { number: m![1], allow, userId: ownerId, bySessionRef: 'pair-test01' });
}

test('⭐ sh --pair-start → 허용 → --pair-finish — 번호를 찍고 바로 끝 · 요청 파일(나만 읽게 · 비밀은 출력에 없음) · 받기 = 토큰 · Connected · 파일 지움 · 사람에게 전할 줄 하나씩(2a-3 10)', async () => {
  const h = home('two-step');
  const s = await runPair(BASH, [posix(script), '--pair-start'], shEnv(h, 'two-step'), null);
  assert.equal(s.code, 0, `${s.out}\n${s.err}`);
  const start = relays(s.out);
  assert.equal(start.length, 1, '시작 줄 하나');
  assert.match(start[0], /^👉 사용자에게 전한다: 허브 대시보드 → 접속 기기 → 기다리는 요청 '짝짓기 · two-step'\(주소 127\.0\.0\.1\) 에 번호 \d\d 을 넣고 \[허용\]\(6자리 다시\) — 10분 안에 · 허용 전에 이름 · 주소가 이 서버인지 확인$/);
  assert.match(s.out, /다음: 사람이 허용한 뒤 bash setup-hub-tls\.sh --pair-finish/);
  assert.doesNotMatch(s.out, /4\) MCP 서버|7\) 기기 토큰/, '시작은 4) · 7) 전에 끝난다');
  const st = JSON.parse(readFileSync(PSTATE(h), 'utf8'));
  assert.deepEqual(Object.keys(st), ['hub', 'name', 'until', 'pollS', 'id', 'secret']);
  assert.equal(st.hub, `https://127.0.0.1:${PORT}`);
  assert.equal(st.name, 'two-step');
  assert.ok(st.until > Date.now() / 1000 && st.until <= Date.now() / 1000 + 600);
  assert.ok(!s.out.includes(st.secret) && !s.err.includes(st.secret), '비밀은 출력에 없다');
  if (process.platform !== 'win32') assert.equal(statSync(PSTATE(h)).mode & 0o777, 0o600, '요청 파일 = 나만 읽게');
  assert.equal(existsSync(join(h, '.claude', 'mcphub-device-token')), false, '토큰은 아직 없다');
  decideFrom(s.out, 'two-step', true);
  const f = await runPair(BASH, [posix(script), '--pair-finish'], shEnv(h, 'unused'), null);
  assert.equal(f.code, 0, `${f.out}\n${f.err}`);
  assert.match(f.out, /3-1\) 짝짓기 받기 — --pair-start 의 요청이 허용되기를 기다려/);
  checkPaired(h, f, 'two-step', 'mcphub-auth-header.sh', 1);
  assert.equal(existsSync(PSTATE(h)), false, '받았으면 요청 파일을 지운다');
  // 다시 받기 = 기다리는 짝짓기가 없다(1)
  const again = await runPair(BASH, [posix(script), '--pair-finish'], shEnv(h, 'unused'), null);
  assert.equal(again.code, 1, `${again.out}\n${again.err}`);
  assert.match(again.err, /🔴 기다리는 짝짓기가 없다\(.*mcphub-pair-pending\.json\) — 먼저: bash setup-hub-tls\.sh --pair-start/);
});

test('⭐ sh --pair-finish — 거절 = 7 · 시간 초과 = 8(요청 파일 지움) · 다른 허브의 요청 = 1(파일 그대로) · 다시 하는 명령 = --pair-start(2a-3 10)', async () => {
  // 거절
  const hd = home('two-deny');
  const sd = await runPair(BASH, [posix(script), '--pair-start'], shEnv(hd, 'two-deny'), null);
  assert.equal(sd.code, 0, `${sd.out}\n${sd.err}`);
  decideFrom(sd.out, 'two-deny', false);
  const fd = await runPair(BASH, [posix(script), '--pair-finish'], shEnv(hd, 'unused'), null);
  assert.equal(fd.code, 7, `${fd.out}\n${fd.err}`);
  assert.match(fd.err, /🔴 거절됐다 — 번호가 틀렸거나 대시보드에서 거절했다\. 처음부터: bash setup-hub-tls\.sh --pair-start/);
  assert.equal(existsSync(PSTATE(hd)), false, '거절이면 요청 파일을 지운다');
  assert.equal(existsSync(join(hd, '.claude', 'mcphub-device-token')), false);
  assert.deepEqual(relays(fd.out), [], '끝 줄 없음');
  // 시간 초과(끝 시각 = 시작 + 3초)
  const ht = home('two-timeout');
  const stt = await runPair(BASH, [posix(script), '--pair-start'], shEnv(ht, 'two-timeout', { HUB_PAIR_WAIT_S: '3' }), null);
  assert.equal(stt.code, 0, `${stt.out}\n${stt.err}`);
  await new Promise((r) => setTimeout(r, 4000));
  const ft = await runPair(BASH, [posix(script), '--pair-finish'], shEnv(ht, 'unused'), null);
  assert.equal(ft.code, 8, `${ft.out}\n${ft.err}`);
  assert.match(ft.err, /🔴 10분 안에 허용되지 않았다 — 처음부터 다시: bash setup-hub-tls\.sh --pair-start/);
  assert.equal(existsSync(PSTATE(ht)), false, '시간 초과면 요청 파일을 지운다');
  // 다른 허브의 요청 — 받지 않고 1 · 파일 그대로
  const ho = home('two-other');
  mkdirSync(join(ho, '.claude'), { recursive: true });
  const other = JSON.stringify({ hub: 'https://127.0.0.2:9', name: 'x', until: Math.floor(Date.now() / 1000) + 600, pollS: 3, id: 'pr_0', secret: 's' });
  writeFileSync(PSTATE(ho), other);
  const fo = await runPair(BASH, [posix(script), '--pair-finish'], shEnv(ho, 'unused'), null);
  assert.equal(fo.code, 1, `${fo.out}\n${fo.err}`);
  assert.match(fo.err, /🔴 그 짝짓기는 다른 허브\(https:\/\/127\.0\.0\.2:9\)에 한 요청이다/);
  assert.equal(readFileSync(PSTATE(ho), 'utf8'), other);
});

test('⭐ PowerShell -PairStart → 허용 → -PairFinish — sh 와 같은 흐름 · 같은 파일 · 사람에게 전할 줄 하나씩(2a-3 10)', { skip: WIN }, async () => {
  const h = home('ps-two', { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { 'X-Keep': 'v' } });
  const more = { HUB_SETUP_CLAUDE: fakeExe, FAKE_CJ: join(h, '.claude.json'), FAKE_LOG: join(h, 'claude.log'), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(fakeCjs)}"`.trim() };
  const s = await runPair('powershell.exe', [...PS_PAIR(ps1).slice(0, -1), '-PairStart'], psPairEnv(h, 'ps-two', more), null);
  assert.equal(s.code, 0, `${s.out}\n${s.err}`);
  assert.equal(relays(s.out).length, 1, '시작 줄 하나');
  assert.match(relays(s.out)[0], /^👉 사용자에게 전한다: 허브 대시보드 → 접속 기기 → 기다리는 요청 '짝짓기 · ps-two'\(주소 127\.0\.0\.1\) 에 번호 \d\d 을 넣고 \[허용\]/);
  const st = JSON.parse(readFileSync(PSTATE(h), 'utf8'));
  assert.deepEqual(Object.keys(st), ['hub', 'name', 'until', 'pollS', 'id', 'secret'], 'sh 와 같은 파일 꼴');
  assert.ok(!s.out.includes(st.secret), '비밀은 출력에 없다');
  decideFrom(s.out, 'ps-two', true);
  const f = await runPair('powershell.exe', [...PS_PAIR(ps1).slice(0, -1), '-PairFinish'], psPairEnv(h, 'unused', more), null);
  assert.equal(f.code, 0, `${f.out}\n${f.err}`);
  checkPaired(h, f, 'ps-two', 'mcphub-auth-header.ps1', 1);
  assert.equal(existsSync(PSTATE(h)), false, '받았으면 요청 파일을 지운다');
});

const psPairEnv = (h: string, pairName: string, more: Record<string, string> = {}) => ({
  HUB: '',
  HUB_SETUP_HOME: h,
  HUB_MCP_PORT: String(MPORT),
  APPDATA: join(h, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(h, 'AppData', 'Local'),
  HUB_SETUP_CLAUDE: 'none',
  HUB_PAIR_NAME: pairName,
  ...more,
});
const PS_PAIR = (file: string) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, '-Pair'];

test('⭐ PowerShell -Pair — 쓸 길이 없으면 허브에 요청하기 전에 5 · CLI 없이 = node 로 직접 headersHelper · 7) ℹ️ · 0(2a-3 09)', { skip: WIN }, async () => {
  const hn = home('ps-pair-nowrite');
  const f = join(hn, '.claude.json');
  chmodSync(f, 0o444);
  try {
    const r = await runPair('powershell.exe', PS_PAIR(ps1), psPairEnv(hn, 'ps-no-write', { HUB_PAIR_WAIT_S: '3' }), null);
    assert.equal(r.code, 5, `${r.out}\n${r.err}`);
    assert.match(r.err, /🔴 짝짓기 전에 멈춘다 — ~\/\.claude\.json 에 쓸 길이 없다/);
    assert.equal(waitingPairings().some((w) => w.name === 'ps-no-write'), false, '허브에 짝짓기 요청 0');
  } finally {
    chmodSync(f, 0o644);
  }

  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { authorization: 'Bearer old', 'X-Keep': 'v' } };
  const h = home('ps-pair-direct', old);
  const r = await runPair('powershell.exe', PS_PAIR(ps1), psPairEnv(h, 'ps-direct'), { allow: true });
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(r.out, /✅ 머리 도우미\(headersHelper\)를 넣었다 — 칸: headers headersHelper\n {3}✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 없음\)/);
  assert.match(r.out, /ℹ️ claude CLI 가 없어 붙는지는 못 봤다 — ~\/\.claude\.json 에 직접 썼다/);
  const token = readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8').trim();
  const cj = readCj(h);
  const entry = cj.mcpServers[NAME];
  assert.match(entry.headersHelper, /^"[^"]+\/powershell\.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "/, '따옴표가 든 명령이 그대로(넣을 JSON 은 파일로 넘긴다)');
  assert.deepEqual(JSON.parse(execSync(entry.headersHelper, { encoding: 'utf8' })), { Authorization: `Bearer ${token}` });
  assert.deepEqual(entry.headers, { 'X-Keep': 'v' });
  assert.deepEqual(cj.mcpServers.other, { command: 'x' });
  assert.equal(cj.numStartups, 3);
  assert.ok(!r.out.includes(token) && !r.err.includes(token), '출력에 토큰 원문이 없다');
});

// ── 2a-1 ⑦ ──────────────────────────────────────────────────────────────
// 짝짓기 기다림 3초 — 인자 검사가 무너져 --pair 가 돌아도 10분을 기다리지 않고 종료 8 로 끝난다(시험이 멈추지 않고 종료 코드로 실패)
const runFlags = (h: string, args: string[], more: Record<string, string> = {}) =>
  runPair(BASH, [posix(script), ...args], shEnv(h, 'unused', { HUB_PAIR_WAIT_S: '3', ...more }), null);
const step4 = (out: string) => out.slice(out.indexOf('4) '), out.indexOf('5) '));
const calls = (h: string): string[] =>
  existsSync(join(h, 'claude.log')) ? readFileSync(join(h, 'claude.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)[1]) : [];

test('⭐ sh --oauth — 로그인 머리 X-Hub-Auth: oauth · 옛 Authorization · headersHelper 는 빼고 다른 칸 그대로 · 다시 = 그대로 · --oauth-off = 그 머리만 · 파이썬 · node 같은 항목', async () => {
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const entries: unknown[] = [];
  const lines: string[] = [];
  for (const tool of [PY, 'node']) {
    const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { Authorization: 'Bearer SECRETVAL', 'X-Keep': 'v' }, headersHelper: '"sh" "x"', oauth: { clientId: 'c' } };
    const h = home(`oauth-${tool}`, old);
    const r = await runFlags(h, ['--oauth'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.match(step4(r.out), /✅ 로그인 머리\(X-Hub-Auth: oauth\)를 넣었다 — 칸: headers oauth/);
    const e = readCj(h).mcpServers[NAME];
    assert.deepEqual(e, { type: 'http', url, headers: { 'X-Keep': 'v', 'X-Hub-Auth': 'oauth' }, oauth: { clientId: 'c' } }, tool);
    assert.match(r.out, /✅ MCP 로그인으로 옮김 — 다시 시작한 뒤 Claude Code 에서 \/mcp → mcp-agent-hub → 인증/);
    assert.ok(r.out.includes(`ℹ️ 로그인 안내: https://127.0.0.1:${PORT}/help/login`));
    assert.ok(!r.out.includes('SECRETVAL') && !r.err.includes('SECRETVAL'), '옛 머리 값을 찍지 않는다');
    entries.push(e);
    lines.push(step4(r.out));

    rmSync(join(h, 'claude.log'), { force: true });
    const again = await runFlags(h, ['--oauth'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(again.code, 0, again.out + again.err);
    assert.match(step4(again.out), /✅ 이미 이 주소다 — 그대로 둔다/);
    assert.deepEqual(calls(h), [], '이미 그 꼴이면 claude 를 안 부른다');

    const off = await runFlags(h, ['--oauth-off'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(off.code, 0, off.out + off.err);
    assert.match(step4(off.out), /✅ 로그인 머리\(X-Hub-Auth\)를 뺐다 — 칸: headers oauth/);
    assert.deepEqual(readCj(h).mcpServers[NAME], { type: 'http', url, headers: { 'X-Keep': 'v' }, oauth: { clientId: 'c' } });
    assert.match(off.out, /✅ 로그인 머리를 뺐다 — 로그인이 켜진 허브\(HTTPS · 계정\)엔 그래도 로그인이 있어야 한다/);
  }
  assert.deepEqual(entries[1], entries[0], '파이썬 · node 같은 항목');
  assert.equal(lines[1], lines[0], '파이썬 · node 같은 줄');
  // 항목이 없던 머신 — 로그인 머리만 단 새 항목
  const hn = home('oauth-new');
  writeFileSync(join(hn, '.claude.json'), json({ mcpServers: {} }));
  const rn = await runFlags(hn, ['--oauth']);
  assert.equal(rn.code, 0, rn.out + rn.err);
  assert.deepEqual(readCj(hn).mcpServers[NAME], { type: 'http', url, headers: { 'X-Hub-Auth': 'oauth' } });
});

/** 데스크톱 앱 설정 둘 — 설치판 자리 = https + CA 인 mcp-remote(다른 머리 하나) · 스토어판 자리 = 옛 http + --allow-http */
function desktops(h: string) {
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const d1 = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  const d2 = join(h, 'AppData', 'Local', 'Claude-Data', 'claude_k6', 'claude_desktop_config.json');
  mkdirSync(join(d1, '..'), { recursive: true });
  mkdirSync(join(d2, '..'), { recursive: true });
  writeFileSync(
    d1,
    json({ mcpServers: { hub: { command: 'npx', args: ['mcp-remote', url, '--header', 'X-Keep: 1'], env: { NODE_EXTRA_CA_CERTS: 'C:/ca.pem' } }, other: { command: 'node', args: ['x.js'] } }, keep: '한글' }),
  );
  writeFileSync(d2, json({ mcpServers: { old: { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `http://127.0.0.1:${MPORT}/mcp`, '--allow-http'] } } }));
  return { url, d1, d2 };
}
const baks = (f: string) => readdirSync(join(f, '..')).filter((x) => x.includes('.bak-hubtls-'));
const argsOf = (f: string, k: string): string[] => JSON.parse(readFileSync(f, 'utf8')).mcpServers[k].args;

test('⭐ K6 sh --oauth — 데스크톱 앱(mcp-remote) 항목에도 로그인 머리 · 옛 주소는 고치고 넣는다 · 다시 = 그대로(백업 안 남김) · --oauth-off = 뺀다 · 파이썬 · node 같은 바이트', async () => {
  const bytes: string[] = [];
  for (const tool of [PY, 'node']) {
    const h = home(`k6-${tool}`);
    const { url, d1, d2 } = desktops(h);
    const r = await runFlags(h, ['--oauth'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    const s5 = r.out.slice(r.out.indexOf('5) '), r.out.indexOf('6) '));
    assert.match(s5, /✅ 데스크톱 앱 설정 — 로그인 머리\(--header X-Hub-Auth:oauth\)를 넣었다 — .*Roaming\/Claude\/claude_desktop_config\.json · 항목 hub · 백업 claude_desktop_config\.json\.bak-hubtls-\d{14}/);
    assert.match(s5, /✅ 데스크톱 앱 설정 고침 — .*claude_k6\/claude_desktop_config\.json · 항목 old/);
    assert.match(s5, /✅ 데스크톱 앱 설정 — 로그인 머리\(--header X-Hub-Auth:oauth\)를 넣었다 — .*claude_k6\/claude_desktop_config\.json · 항목 old/);
    assert.deepEqual(argsOf(d1, 'hub'), ['mcp-remote', url, '--header', 'X-Keep: 1', '--header', 'X-Hub-Auth:oauth'], `${tool} — 끝에 · 빈칸 없이 · 다른 머리 그대로`);
    const j1 = JSON.parse(readFileSync(d1, 'utf8'));
    assert.deepEqual(j1.mcpServers.other, { command: 'node', args: ['x.js'] }, '허브 아닌 항목은 그대로');
    assert.equal(j1.keep, '한글');
    assert.deepEqual(argsOf(d2, 'old'), ['/c', 'npx', '-y', 'mcp-remote', url, '--header', 'X-Hub-Auth:oauth'], '옛 주소 → https · --allow-http 빼기 · 머리');
    assert.equal(baks(d1).length, 1);
    assert.equal(baks(d2).length, 1, '고친 파일도 백업은 한 번');
    assert.match(readFileSync(join(d2, '..', baks(d2)[0]), 'utf8'), /--allow-http/, '그 백업 = 고치기 전 원본');
    assert.match(r.out, /데스크톱 앱\(채팅 · 로컬 에이전트 모드 — mcp-remote\)도 — 다시 시작하면 이 머신 브라우저에 허브 로그인이 뜬다/);
    // 끝 줄 = 사람에게 전할 한 줄 하나 · 데스크톱 설정을 고쳤으니 그것도(2a-3 10 — 옛 끝 줄 "Claude Code 와 데스크톱 앱(…)을 다시 시작" 을 이 꼴로)
    assert.deepEqual(relays(r.out), [endLine(`${HOW.all} · 데스크톱 앱(채팅)도 설정을 바꿨다 — 트레이에서 완전히 종료 후 다시`)]);
    bytes.push((readFileSync(d1, 'utf8') + readFileSync(d2, 'utf8')).split(`k6-${tool}`).join('k6-<도구>'));

    const again = await runFlags(h, ['--oauth'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(again.code, 0, again.out + again.err);
    assert.match(again.out, /✅ 데스크톱 앱 설정 · 로그인 머리 그대로\(이미 그 꼴\) — .*Roaming\/Claude\/claude_desktop_config\.json/);
    assert.equal(baks(d1).length, 1, '바꿀 게 없으면 새 백업을 안 남긴다');
    assert.equal(argsOf(d1, 'hub').filter((x) => x === '--header').length, 2, '두 번 안 넣는다');

    const off = await runFlags(h, ['--oauth-off'], { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(off.code, 0, off.out + off.err);
    assert.match(off.out, /✅ 데스크톱 앱 설정 — 로그인 머리\(--header X-Hub-Auth\)를 뺐다 — .*Roaming\/Claude\/claude_desktop_config\.json · 항목 hub/);
    assert.deepEqual(argsOf(d1, 'hub'), ['mcp-remote', url, '--header', 'X-Keep: 1']);
    assert.deepEqual(argsOf(d2, 'old'), ['/c', 'npx', '-y', 'mcp-remote', url]);
  }
  assert.equal(bytes[1], bytes[0], '파이썬 · node 같은 바이트');
  // --oauth 없이(그냥 · --pair 아님)는 데스크톱 항목의 머리를 건드리지 않는다
  const hp = home('k6-plain');
  const { d1 } = desktops(hp);
  const before = readFileSync(d1, 'utf8');
  const rp = await runFlags(hp, []);
  assert.equal(rp.code, 0, rp.out + rp.err);
  assert.equal(readFileSync(d1, 'utf8'), before);
  assert.doesNotMatch(rp.out, /로그인 머리\(--header/);
});

test('⭐ 함께 못 쓰는 인자 · 모르는 인자 = 1(아무것도 안 바꾼다)', async () => {
  const h = home('flags');
  const before = readFileSync(join(h, '.claude.json'), 'utf8');
  for (const args of [['--pair', '--oauth'], ['--oauth', '--oauth-off'], ['--check', '--oauth'], ['--check', '--trust-browser'], ['--pair-start', '--pair-finish'], ['--pair', '--pair-start'], ['--check', '--pair-finish'], ['--nope']]) {
    const r = await runFlags(h, args);
    assert.equal(r.code, 1, `${args.join(' ')}\n${r.out}\n${r.err}`);
    assert.match(r.err, /사용법: bash setup-hub-tls\.sh \[--check \| --pair \| --pair-start \| --pair-finish \| --oauth \| --oauth-off\] \[--trust-browser\]/);
  }
  assert.equal(readFileSync(join(h, '.claude.json'), 'utf8'), before);
  assert.equal(existsSync(join(h, '.claude', 'mcphub-ca.pem')), false, '인증서도 안 받았다');
});

test('⭐ sh --trust-browser — ⚠️ IP 를 묶지 않는 CA · 저장소에 넣는다(인자 = 인증서 파일) · 이미 있으면 그대로 · 못 넣으면 5 · --check 는 정보 줄만', async () => {
  const h = home('trust');
  const t = { HUB_TRUST_CMD: posix(trustAddSh), HUB_TRUST_CHECK_CMD: posix(trustCheckSh), TRUST_LOG: posix(join(h, 'trust.log')), TRUST_MARK: posix(join(h, 'trusted')) };
  const r = await runFlags(h, ['--trust-browser'], t);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /2-1\) 브라우저가 허브 인증서를 믿게 — 운영체제 신뢰 저장소에/);
  assert.match(r.out, /⚠️ 이 CA 는 IP 주소를 묶지 않는다 — 이름 제한은 허브 이름\(DNS\)만 묶어서/);
  assert.match(r.out, /✅ 넣었다/);
  const log = readFileSync(join(h, 'trust.log'), 'utf8').trim().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /\/\.claude\/mcphub-ca\.pem$/, '받은 인증서 파일을 넘겼다');
  const r2 = await runFlags(h, ['--trust-browser'], t);
  assert.match(r2.out, /✅ 이미 있다 — 그대로 둔다/);
  assert.equal(readFileSync(join(h, 'trust.log'), 'utf8').trim().split('\n').length, 1, '두 번 넣지 않는다');

  const c = await runFlags(h, ['--check'], t);
  assert.equal(c.code, 0, c.out + c.err);
  assert.match(c.out, /2\) [^\n]*\n {3}✅ 있다\(지문 같음\)\n {3}ℹ️ 브라우저 CA 신뢰\(운영체제 저장소\): 있다/);
  assert.match(c.out, /ℹ️ 인증 칸: 없다\(로그인이 켜진 허브\(HTTPS · 계정\)는 401/);
  rmSync(join(h, 'trusted'));
  const c2 = await runFlags(h, ['--check'], t);
  assert.equal(c2.code, 0, '정보 줄은 종료 코드에 안 센다');
  assert.match(c2.out, /ℹ️ 브라우저 CA 신뢰\(운영체제 저장소\): 없다 — MCP 로그인 승인 화면 · 대시보드가 경고를 띄운다/);

  const hf = home('trust-fail');
  const rf = await runFlags(hf, ['--trust-browser'], { ...t, TRUST_LOG: posix(join(hf, 'trust.log')), TRUST_MARK: posix(join(hf, 'trusted')), TRUST_FAIL: '1' });
  assert.equal(rf.code, 5, rf.out + rf.err);
  assert.match(rf.out, /⚠️ 신뢰 저장소에 못 넣었다 — 브라우저 설정 → 인증서 → 가져오기/);
});

test('⭐ sh --check — 인증 칸 이름만(값은 안 찍는다)', async () => {
  const h = home('check-auth', { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp`, headers: { Authorization: 'Bearer SECRETVAL', 'x-hub-auth': 'oauth' }, headersHelper: 'h' });
  await runFlags(h, []); // 설정을 마친 머신(인증서 · settings)
  const c = await runFlags(h, ['--check'], { HUB_TRUST_CHECK_CMD: posix(trustCheckSh), TRUST_MARK: posix(join(h, 'none')) });
  assert.match(c.out, /ℹ️ 인증 칸: X-Hub-Auth Authorization headersHelper\(값은 안 찍는다/);
  // 11-18 2a-3 08 — 낸 머리가 거절되면 Claude Code 는 로그인으로 안 넘어간다(failed) → 무엇을 하나(정보 줄 · 종료 코드 무변경)
  assert.match(c.out, /⚠️ 고정 Authorization 머리 — 허브가 거절하면 Claude Code 는 로그인으로 넘어가지 않는다\(failed\) → bash setup-hub-tls\.sh --oauth/);
  assert.match(c.out, /ℹ️ 짝짓기 기기 토큰이 끝났거나 회수됐으면 Claude Code 가 failed/);
  assert.ok(!c.out.includes('SECRETVAL') && !c.err.includes('SECRETVAL'));
});

test('⭐ PowerShell -OAuth · -OAuthOff · -TrustBrowser · -Check 정보 줄 · 함께 못 쓰는 인자', { skip: WIN }, async () => {
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: { authorization: 'Bearer SECRETVAL', 'X-Keep': 'v' }, headersHelper: 'h' };
  const h = home('ps-oauth', old);
  const t = { HUB_TRUST_CMD: trustAddCmd, HUB_TRUST_CHECK_CMD: trustCheckCmd, TRUST_LOG: join(h, 'trust.log'), TRUST_MARK: join(h, 'trusted') };
  const ps = (args: string[], more: Record<string, string> = {}) =>
    runPair(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, ...args],
      {
        HUB: '',
        HUB_SETUP_HOME: h,
        HUB_MCP_PORT: String(MPORT),
        APPDATA: join(h, 'AppData', 'Roaming'),
        LOCALAPPDATA: join(h, 'AppData', 'Local'),
        HUB_SETUP_CLAUDE: fakeExe,
        FAKE_CJ: join(h, '.claude.json'),
        FAKE_LOG: join(h, 'claude.log'),
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(fakeCjs)}"`.trim(),
        ...t,
        ...more,
      },
      null,
    );
  // 11-18 2a-3 08 — 처음 꼴(고정 authorization · headersHelper)의 -Check 정보 줄(종료 코드는 보지 않는다 — 아직 설정 전)
  const c0 = await ps(['-Check']);
  assert.match(c0.out, /⚠️ 고정 Authorization 머리 — 허브가 거절하면 Claude Code 는 로그인으로 넘어가지 않는다\(failed\) → -OAuth/);
  assert.match(c0.out, /ℹ️ 짝짓기 기기 토큰이 끝났거나 회수됐으면 Claude Code 가 failed/);
  assert.ok(!c0.out.includes('SECRETVAL') && !c0.err.includes('SECRETVAL'));
  const r = await ps(['-OAuth', '-TrustBrowser']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(r.out, /✅ 로그인 머리\(X-Hub-Auth: oauth\)를 넣었다 — 칸: headers/);
  assert.deepEqual(readCj(h).mcpServers[NAME], { type: 'http', url, headers: { 'X-Keep': 'v', 'X-Hub-Auth': 'oauth' } });
  assert.match(r.out, /⚠️ 이 CA 는 IP 주소를 묶지 않는다/);
  assert.match(r.out, /✅ 넣었다/);
  assert.match(readFileSync(join(h, 'trust.log'), 'utf8'), /mcphub-ca\.pem/);
  assert.ok(!r.out.includes('SECRETVAL') && !r.err.includes('SECRETVAL'));
  const again = await ps(['-OAuth']);
  assert.match(again.out, /✅ 이미 이 주소다 — 그대로 둔다/);
  const c = await ps(['-Check']);
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.match(c.out, /ℹ️ 브라우저 CA 신뢰\(운영체제 저장소\): 있다/);
  assert.match(c.out, /ℹ️ 인증 칸: X-Hub-Auth\(값은 안 찍는다/);
  const off = await ps(['-OAuthOff']);
  assert.equal(off.code, 0, `${off.out}\n${off.err}`);
  assert.match(off.out, /✅ 로그인 머리\(X-Hub-Auth\)를 뺐다 — 칸: headers/);
  assert.deepEqual(readCj(h).mcpServers[NAME], { type: 'http', url, headers: { 'X-Keep': 'v' } });
  const bad = await ps(['-Pair', '-OAuth']);
  assert.equal(bad.code, 1, bad.out + bad.err);
});

test('⭐ K6 PowerShell -OAuth — 데스크톱 앱(mcp-remote) 항목에도 로그인 머리 · node 판 · 내장 판(HUB_SETUP_NODE=none) 같은 뜻 · 다시 = 그대로 · -OAuthOff = 뺀다', { skip: WIN }, async () => {
  for (const node of ['', 'none']) {
    const h = home(`k6-ps-${node || 'node'}`);
    const { url, d1, d2 } = desktops(h);
    const ps = (args: string[]) =>
      runPair(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, ...args],
        {
          HUB: '',
          HUB_SETUP_HOME: h,
          HUB_MCP_PORT: String(MPORT),
          APPDATA: join(h, 'AppData', 'Roaming'),
          LOCALAPPDATA: join(h, 'AppData', 'Local'),
          HUB_SETUP_CLAUDE: fakeExe,
          FAKE_CJ: join(h, '.claude.json'),
          FAKE_LOG: join(h, 'claude.log'),
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(fakeCjs)}"`.trim(),
          ...(node ? { HUB_SETUP_NODE: node } : {}),
        },
        null,
      );
    const label = node || 'node';
    const r = await ps(['-OAuth']);
    assert.equal(r.code, 0, `${label}\n${r.out}\n${r.err}`);
    assert.match(r.out, /✅ 데스크톱 앱 설정 — 로그인 머리\(--header X-Hub-Auth:oauth\)를 넣었다 — .*Roaming\/Claude\/claude_desktop_config\.json · 항목 hub · 백업 claude_desktop_config\.json\.bak-hubtls-\d{14}/, label);
    assert.deepEqual(argsOf(d1, 'hub'), ['mcp-remote', url, '--header', 'X-Keep: 1', '--header', 'X-Hub-Auth:oauth'], label);
    assert.equal(JSON.parse(readFileSync(d1, 'utf8')).keep, '한글', label);
    assert.deepEqual(argsOf(d2, 'old'), ['/c', 'npx', '-y', 'mcp-remote', url, '--header', 'X-Hub-Auth:oauth'], label);
    assert.equal(baks(d2).length, 1, `${label} — 고친 파일도 백업은 한 번`);
    assert.match(r.out, /데스크톱 앱\(채팅 · 로컬 에이전트 모드 — mcp-remote\)도 — 다시 시작하면/);
    const again = await ps(['-OAuth']);
    assert.equal(again.code, 0, again.out + again.err);
    assert.match(again.out, /✅ 데스크톱 앱 설정 · 로그인 머리 그대로\(이미 그 꼴\)/, label);
    assert.equal(baks(d1).length, 1, `${label} — 바꿀 게 없으면 새 백업을 안 남긴다`);
    const off = await ps(['-OAuthOff']);
    assert.equal(off.code, 0, off.out + off.err);
    assert.match(off.out, /✅ 데스크톱 앱 설정 — 로그인 머리\(--header X-Hub-Auth\)를 뺐다/, label);
    assert.deepEqual(argsOf(d1, 'hub'), ['mcp-remote', url, '--header', 'X-Keep: 1'], label);
  }
});
