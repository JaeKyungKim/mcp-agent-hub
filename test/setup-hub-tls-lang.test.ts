// 설정 스크립트 글 언어(다국어 3단계 둘째 묶음 · 11-24 · docs/claude/i18n.md "3단계") — setup-hub-tls.sh · .ps1 를 두 언어로 끝까지 돌려 본다.
//   ?lang=en 으로 받은 판 · HUB_SCRIPT_LANG 이 이김 · 허브에서 안 받은 사본 = 영어 · 사람에게 전할 줄의 머리 = "👉 Tell the user:"(소유자 "네, 바꾸기") ·
//   종료 코드 · 표시(✅ ⚠️ 🔴 ℹ️ 🔧 👉) · 단계 번호 · 지문 · 쓴 설정 · 요청 파일 · 토큰은 두 언어가 같다 · 영어 판 출력에 한글 0.
//   ⑳-a 평문 갈래 받기 ⑳-b 끝까지 ⑳-c 남은 옛 주소(B3) ⑳-d env 이김(같은 바이트) ⑳-e 원본 ⑳-f PowerShell · 짝짓기(sh 두 단계 · env · PowerShell).
// ⭐ 따로 둔 까닭: test/setup-hub-tls.test.ts · test/setup-hub-tls-pair.test.ts 는 돌연변이 묶음 여럿(audit3-g1 · auth-2a3-* · login-setup · pairing)이
//   기본 300초 안에 돌린다 — 이 시험들을 거기 더하면 둘 다 약 290 ~ 310초가 돼 그 묶음들이 "원본에서 실패(시간 초과)"로 멈춘다(11-24 실측).
// 한국어 기대는 그 두 파일이 그대로 지킨다. 허브 = 로그인 모드 session · 임시 DB · 시험 인증서(짝짓기 판과 같은 꼴) · 가짜 HOME · 가짜 데스크톱 자리 ·
// 가짜 claude — 실제 사용자 설정(~/.claude · ~/.claude.json · claude_desktop_config.json)은 건드리지 않는다.
// 돌연변이 = npm run mutate -- i18n-p3-setup
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

const root = mkdtempSync(join(tmpdir(), 'setup-lang-test-'));
process.env.HUB_KEYS_DIR = join(root, 'keys');

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { createPlainMcpGuideApp } from '../src/mcp/plain-guide';
import { listenDual } from '../src/util/dual-port';
import { setHubTlsForTest, type HubTls } from '../src/util/hub-tls';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { clearPairingsForTest, decidePairing, waitingPairings } from '../src/auth/oauth/pairing';
import { verifyDeviceToken } from '../src/auth/oauth/devices';
import { freePort, makeTestTls } from './tls-helper';

const BASH = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const WIN = process.platform !== 'win32';
const posix = (p: string) => p.replace(/\\/g, '/');
let tls: HubTls;
let app: FastifyInstance;
let dual: Server;
let mdual: Server;
let PORT = 0;
let MPORT = 0;
let ownerId = '';
/** 받은 판 — 한국어(머리 없음 = 허브 언어) · 영어(?lang=en) */
const S = { sh: '', shEn: '', ps1: '', ps1En: '' };
/** 인자를 적기만 하는 가짜 claude(⑳ 끝까지 · B3 — test/setup-hub-tls.test.ts 와 같은 꼴) */
const fakeEcho = join(root, 'fake-claude-echo.sh');
const fakeCmd = join(root, 'fake-claude.cmd');
/** ~/.claude.json 을 실제 CLI 처럼 바꾸고 `mcp list` 는 headersHelper 를 실제로 돌려 Connected 를 가리는 가짜(짝짓기 — test/setup-hub-tls-pair.test.ts 와 같은 꼴) */
const FAKE = `const fs = require('fs'), cp = require('child_process');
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
process.exit(run(process.argv.slice(2)));
`;
const fakeCjs = join(root, 'fake-claude.cjs');
const fakeSh = join(root, 'fake-claude.sh');

/** 옛 http 주소(평문 안내 갈래)로 받는다 — 에이전트가 하듯 */
async function download(file: string, q: string, name: string) {
  const res = await fetch(`http://127.0.0.1:${PORT}/scripts/${file}${q}`);
  assert.equal(res.status, 200, `${file}${q}`);
  const p = join(root, name);
  writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  return p;
}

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
  S.sh = await download('setup-hub-tls.sh', '', 'setup-hub-tls.sh');
  S.shEn = await download('setup-hub-tls.sh', '?lang=en', 'setup-hub-tls-en.sh');
  S.ps1 = await download('setup-hub-tls.ps1', '', 'setup-hub-tls.ps1');
  S.ps1En = await download('setup-hub-tls.ps1', '?lang=en', 'setup-hub-tls-en.ps1');
  writeFileSync(fakeEcho, '#!/usr/bin/env bash\necho "$*" >> "$FAKE_LOG"\n', { mode: 0o755 });
  writeFileSync(fakeCmd, '@echo %*>>"%FAKE_LOG%"\r\n');
  writeFileSync(fakeCjs, FAKE);
  writeFileSync(fakeSh, `#!/usr/bin/env bash\nexec node "${posix(fakeCjs)}" "$@"\n`, { mode: 0o755 });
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
const HANGUL = /[\uAC00-\uD7A3]/;
/** 줄마다 머리 — 공백 뒤 첫 토막이 표시나 단계 번호면 그것 · 빈 줄 = '' · 그 밖 = '·'(두 언어의 줄 꼴을 견준다) */
const MARK = /^\s*(✅|⚠️|🔴|ℹ️|🔧|👉|\d(?:-\d)?\))/u;
const marks = (s: string) => s.split('\n').map((l) => MARK.exec(l)?.[1] ?? (l.trim() ? '·' : ''));
/** 출력에서 사람에게 전할 줄만 */
const relays = (out: string) => out.split('\n').filter((l) => l.startsWith('👉'));
/** 출력의 5) 절만 */
const step5 = (out: string) => out.slice(out.indexOf('5) '), out.indexOf('6) '));
const HOW_EN_ALL =
  'terminal CLI = quit claude and run it again · VS Code = reload the window · desktop app = fully quit from the tray, then open again · desktop app SSH remote = a new session to this server (reopening only the app leaves the remote process)';
/** 영어 끝 줄(짝짓기 = 도우미라 /mcp 덧말 없음) */
const endLineEn = (helper = false) =>
  `👉 Tell the user: Setup is done — please restart Claude Code on this device: ${HOW_EN_ALL} · done when the hub tools show up after the restart` +
  `${helper ? '' : ' (if not, /mcp → mcp-agent-hub → Authenticate → sign in to the hub in the browser · [Allow])'} · check that the hub certificate fingerprint ${tls.fingerprint256} matches the value on the hub PC`;
/** 홈 경로를 지운 글(두 홈에 쓴 설정을 견준다) */
const unhome = (x: string, h: string) => x.split(posix(h)).join('<H>').split(h).join('<H>');

/** 가짜 HOME — user 범위 허브 항목만 옛 주소(test/setup-hub-tls.test.ts 의 home 과 같은 꼴) */
function home(name: string) {
  const h = join(root, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Local'), { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ model: 'x', env: { FOO: '한글 값' } }));
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp` } } }));
  return h;
}
/** 짝짓기 HOME — user 항목 = 이미 https(test/setup-hub-tls-pair.test.ts 의 home 과 같은 꼴) */
function pairHome(name: string) {
  const h = join(root, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Local'), { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: {} }));
  writeFileSync(join(h, '.claude.json'), json({ numStartups: 3, mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` }, other: { command: 'x' } } }));
  return h;
}
/** 옛 주소가 자리마다 남은 머신(B3 — test/setup-hub-tls.test.ts 의 leftovers 와 같은 꼴) */
function leftovers(name: string) {
  const h = home(name);
  const M = MPORT;
  const p1 = join(h, 'proj1');
  const p2 = join(h, 'proj2');
  const p3 = join(h, 'proj3');
  for (const p of [p1, p2, join(p3, '.claude')]) mkdirSync(p, { recursive: true });
  writeFileSync(join(p1, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'url', url: `http://localhost:${M}/mcp` } } }));
  writeFileSync(
    join(p2, '.mcp.json'),
    json({
      mcpServers: {
        hubx: { type: 'http', url: `http://127.0.0.1:${M}/mcp` },
        nothub: { type: 'http', url: `http://127.0.0.2:${M}/mcp` },
        otherport: { type: 'http', url: 'http://127.0.0.1:9/mcp' },
      },
    }),
  );
  writeFileSync(join(p3, '.mcp.json'), json({ mcpServers: { hub3: { type: 'http', url: `http://127.0.0.1:${M}/mcp` } } }));
  writeFileSync(join(p3, '.claude', 'settings.local.json'), json({ disabledMcpjsonServers: ['hub3'] }));
  writeFileSync(
    join(h, '.claude.json'),
    json({
      mcpServers: {
        'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${M}/mcp` },
        alias: { type: 'http', url: `http://localhost:${M}/mcp` },
        fine: { type: 'http', url: `https://127.0.0.1:${M}/mcp` },
      },
      projects: {
        [posix(p1)]: { enabledMcpjsonServers: ['mcp-agent-hub'] },
        [p2]: { enabledMcpjsonServers: [] },
        [posix(p3)]: {},
        [posix(join(h, 'local1'))]: { mcpServers: { hub2: { type: 'http', url: `http://127.0.0.1:${M}/mcp` } } },
      },
    }),
  );
  const d1 = join(h, 'AppData', 'Local', 'Claude-Data', 'claude_test', 'claude_desktop_config.json');
  const d2 = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(d1, '..'), { recursive: true });
  mkdirSync(join(d2, '..'), { recursive: true });
  writeFileSync(
    d1,
    json({
      mcpServers: {
        'mcp-agent-hub': { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `http://127.0.0.1:${M}/mcp`, '--allow-http'] },
        other: { command: 'node', args: ['x.js'] },
      },
      coworkUserFilesPath: 'C:\\Users\\x\\파일',
      preferences: { menuBarEnabled: false },
    }),
  );
  writeFileSync(d2, json({ mcpServers: { hubtls: { command: 'npx', args: ['mcp-remote', `https://127.0.0.1:${M}/mcp`] } } }));
  return { h, d1, d2 };
}

const CLAUDE_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH'];
/** 시험을 돌리는 쪽이 Claude Code 면 그 환경 변수가 끝 줄의 다시 시작하는 법을 바꾼다 — 시험이 준 것만 남긴다 · 받은 HUB_SCRIPT_LANG 도 뺀다 */
function baseEnv(env: Record<string, string>) {
  const b: Record<string, string | undefined> = { ...process.env };
  for (const k of [...CLAUDE_ENV, 'HUB_SCRIPT_LANG']) if (!(k in env)) delete b[k];
  return b;
}
type Out = { code: number | null; out: string; err: string };
/** Git for Windows 의 bin/bash.exe 는 껍데기라 Windows 는 나무째 */
function killTree(p: ChildProcess) {
  if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else p.kill();
}
function spawnOut(cmd: string, argv: string[], cwd: string, env: Record<string, string>) {
  return new Promise<Out>((resolve) => {
    const p = spawn(cmd, argv, { cwd, env: { ...baseEnv(env), ...env } });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const k = setTimeout(() => killTree(p), 120_000);
    p.on('close', (code) => {
      clearTimeout(k);
      resolve({ code, out: out.replace(/\r\n/g, '\n'), err: err.replace(/\r\n/g, '\n') });
    });
  });
}
/** sh 판 — ⛔ 데스크톱 자리도 가짜로 */
const run = (h: string, env: Record<string, string> = {}, args: string[] = [], file = S.sh) =>
  spawnOut(BASH, [posix(file), ...args], h, {
    HOME: posix(h),
    APPDATA: join(h, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(h, 'AppData', 'Local'),
    XDG_CONFIG_HOME: posix(join(h, '.config')),
    HUB: '',
    HUB_MCP_PORT: String(MPORT),
    HUB_SETUP_CLAUDE: posix(fakeEcho),
    FAKE_LOG: posix(join(h, 'claude.log')),
    ...env,
  });
/** PowerShell 판 — ⛔ HUB_MCP_PORT 기본 4000 = 이 PC 의 라이브 허브 · 시험 MCP 포트만 */
const runPs = (h: string, env: Record<string, string> = {}, args: string[] = [], file = S.ps1) =>
  spawnOut('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], h, {
    HUB: '',
    HUB_SETUP_HOME: h,
    HUB_MCP_PORT: String(MPORT),
    APPDATA: join(h, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(h, 'AppData', 'Local'),
    HUB_SETUP_CLAUDE: fakeCmd,
    FAKE_LOG: join(h, 'claude.log'),
    ...env,
  });
/** 짝짓기 sh 판(CLI = 실제처럼 바꾸는 가짜) */
const pairEnv = (h: string, pairName: string, more: Record<string, string> = {}) => ({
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
/** 짝짓기 PowerShell 판(CLI 없이 = node 로 직접) */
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
const PSTATE = (h: string) => join(h, '.claude', 'mcphub-pair-pending.json');
/** 영어 시작 출력의 번호로 그 요청을 허용 · 거절(시험이 사람 대신) */
function decideFromEn(out: string, pairName: string, allow: boolean) {
  const m = out.match(/Pairing number {2}▶ {2}(\d\d) {2}◀/);
  assert.ok(m, out);
  const w = waitingPairings().find((x) => x.name === pairName);
  assert.ok(w, '허브가 그 짝짓기 요청을 쥐고 있다');
  decidePairing(w!.id, { number: m![1], allow, userId: ownerId, bySessionRef: 'pair-test01' });
}
const startEn = (name: string) =>
  new RegExp(
    String.raw`^👉 Tell the user: Hub dashboard → Devices → Pending requests → in 'Pairing · ${name}' \(address 127\.0\.0\.1\) enter the number \d\d and \[Allow\] \(6-digit code again\) — within 10 minutes · before allowing, check that the name · address are this server$`,
  );

test('⑳-a 평문 갈래 받기: ?lang=en 이면 자리 = en · 없음 · 모르는 값 · Accept-Language = 허브 언어(ko) · 자리 말고는 같은 바이트(sh · ps1)', async () => {
  // 자리 줄 그대로(줄 앞뒤까지 — ps1 의 HUB_SCRIPT_LANG 줄에도 "$MsgLang = 'ko'" 가 있다)
  const pairs = [
    ['setup-hub-tls.sh', "\nMSG_LANG='ko'\n", "\nMSG_LANG='en'\n"],
    ['setup-hub-tls.ps1', "\n$MsgLang = 'ko'\n", "\n$MsgLang = 'en'\n"],
  ] as const;
  for (const [file, ko, en] of pairs) {
    const get = async (q: string, headers: Record<string, string> = {}) => {
      const r = await fetch(`http://127.0.0.1:${PORT}/scripts/${file}${q}`, { headers });
      assert.equal(r.status, 200, `${file}${q}`);
      return r.text();
    };
    const none = await get('');
    const e = await get('?lang=en');
    assert.ok(none.includes(ko) && !none.includes(en), `${file}: 머리 없음 = 허브 언어(ko)`);
    assert.ok(e.includes(en) && !e.includes(ko), `${file}: ?lang=en = en`);
    assert.equal(e.split(en).join(ko), none, `${file}: 자리 말고는 같은 바이트`);
    assert.equal(await get('?lang=EN'), e, '대문자도');
    assert.equal(await get('?lang=xx'), none, '모르는 값은 무시(허브 언어)');
    assert.equal(await get('', { 'accept-language': 'en' }), none, '본문은 Accept-Language 를 안 본다(curl 은 안 보낸다)');
    assert.equal(await get('?lang=ko', { 'accept-language': 'en' }), none);
    assert.ok(!/__HUB_[A-Z_]+__/.test(e), `${file}: 자리표가 남지 않는다`);
  }
});

test('⑳-b 끝까지 영어 판: 0 · 한글 0 · 끝 줄 "👉 Tell the user:" · 지문 줄 · 줄 꼴과 쓴 설정은 한국어 판과 같다', async () => {
  const hk = home('lang-ko');
  const he = home('lang-en');
  const a = await run(hk);
  const b = await run(he, {}, [], S.shEn);
  assert.equal(a.code, 0, `${a.out}\n${a.err}`);
  assert.equal(b.code, 0, `${b.out}\n${b.err}`);
  assert.ok(!HANGUL.test(b.out + b.err), `영어 판 출력에 한글 0\n${b.out}\n${b.err}`);
  assert.deepEqual(marks(b.out), marks(a.out), '줄 꼴(표시 · 단계 번호) = 한국어 판');
  assert.deepEqual(marks(b.err), marks(a.err));
  assert.deepEqual(relays(b.out), [endLineEn()], '끝 줄 = 영어 · 다시 시작하는 법 넷 다(시험은 Claude Code 밖)');
  assert.ok(b.out.includes(`Hub CA fingerprint (SHA-256): ${tls.fingerprint256}`), b.out);
  assert.match(step5(b.out), /No old address in use/);
  for (const f of [join('.claude', 'settings.json'), join('.claude', 'mcphub-ca.pem'), '.claude.json', 'claude.log']) {
    const x = existsSync(join(hk, f)) ? unhome(readFileSync(join(hk, f), 'utf8'), hk) : null;
    assert.equal(existsSync(join(he, f)) ? unhome(readFileSync(join(he, f), 'utf8'), he) : null, x, `${f} = 한국어 판이 쓴 것과 같다`);
  }
});

test('⑳-c 남은 옛 주소(B3) 영어 판: 같은 종료 코드(5) · 줄 꼴 같다 · 한글 0 · 데스크톱 설정은 같은 바이트', async () => {
  const norm = (o: string) => o.replace(/lang-left-ko|lang-left-en/g, 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T');
  const fk = leftovers('lang-left-ko');
  const fe = leftovers('lang-left-en');
  const a = await run(fk.h, { HUB_SETUP_JSON_TOOL: 'node' });
  const b = await run(fe.h, { HUB_SETUP_JSON_TOOL: 'node' }, [], S.shEn);
  assert.equal(a.code, 5, a.out + a.err);
  assert.equal(b.code, 5, b.out + b.err);
  assert.ok(!HANGUL.test(b.out + b.err), `영어 판 출력에 한글 0\n${b.out}\n${b.err}`);
  assert.deepEqual(marks(b.out), marks(a.out));
  assert.deepEqual(marks(b.err), marks(a.err));
  assert.match(b.err, /Not all settings were written — .* restart Claude Code and the desktop app \(fully quit from the tray\)/);
  for (const k of ['d1', 'd2'] as const) assert.equal(norm(readFileSync(fe[k], 'utf8')), norm(readFileSync(fk[k], 'utf8')), `${k} 같은 바이트`);
});

test('⑳-d HUB_SCRIPT_LANG 이 이긴다(--check): 한국어 판 + en = 영어 판 · 영어 판 + ko = 한국어 판(같은 바이트 · 표준 출력 · 오류) · 같은 종료 코드', async () => {
  const h = home('lang-env');
  // --check = 5(설정 전 머신) · 두 언어 같은 종료 코드 · ⚠️ 할 일 줄은 표준 오류
  const ko = await run(h, {}, ['--check']);
  const e = await run(h, {}, ['--check'], S.shEn);
  assert.equal(ko.code, 5, ko.out + ko.err);
  assert.equal(e.code, ko.code, e.out + e.err);
  assert.ok(!HANGUL.test(e.out + e.err), e.out + e.err);
  assert.notEqual(e.out, ko.out, '두 언어는 다른 글');
  assert.deepEqual(marks(e.out), marks(ko.out));
  assert.match(e.err, /⚠️ Work is left \(⚠️ lines above\)/);
  const koEn = await run(h, { HUB_SCRIPT_LANG: 'en' }, ['--check']);
  assert.equal(koEn.out, e.out, '한국어 판 + en = 영어 판');
  assert.equal(koEn.err, e.err);
  const enKo = await run(h, { HUB_SCRIPT_LANG: 'ko' }, ['--check'], S.shEn);
  assert.equal(enKo.out, ko.out, '영어 판 + ko = 한국어 판');
  assert.equal(enKo.err, ko.err);
});

test('⑳-e 허브에서 안 받은 사본(자리표 그대로 · 저장소 원본) = 영어 · HUB 를 주면 끝까지 0', async () => {
  const raw = join(process.cwd(), 'src', 'agent-scripts', 'setup-hub-tls.sh');
  assert.ok(readFileSync(raw, 'utf8').includes("\nMSG_LANG='__HUB_LANG__'\n"), '원본엔 자리표');
  const h = home('lang-raw');
  const r = await run(h, { HUB: `https://127.0.0.1:${PORT}` }, [], raw);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(!HANGUL.test(r.out + r.err), `${r.out}\n${r.err}`);
  assert.deepEqual(relays(r.out), [endLineEn()]);
});

test('⑳-f PowerShell 영어 판(BOM): 끝까지 0 · 한글 0 · 끝 줄 · 남은 옛 주소의 5) = bash 영어 판과 같은 줄 · -Check 줄 꼴 = 한국어 판', { skip: WIN }, async () => {
  const bytes = readFileSync(S.ps1En);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM 그대로');
  const h = home('ps-lang-en');
  const a = await runPs(h, {}, [], S.ps1En);
  assert.equal(a.code, 0, `${a.out}\n${a.err}`);
  assert.ok(!HANGUL.test(a.out + a.err), `${a.out}\n${a.err}`);
  assert.deepEqual(relays(a.out), [endLineEn()], 'sh 판과 같은 영어 끝 줄');
  assert.ok(a.out.includes(`Hub CA fingerprint (SHA-256): ${tls.fingerprint256}`), a.out);
  const norm = (o: string) => o.replace(/ps-lang-left|sh-lang-left/g, 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T');
  const fs = leftovers('sh-lang-left');
  const fp = leftovers('ps-lang-left');
  const s = await run(fs.h, { HUB_SETUP_JSON_TOOL: 'node' }, [], S.shEn);
  const p = await runPs(fp.h, {}, [], S.ps1En);
  assert.equal(s.code, 5, s.out + s.err);
  assert.equal(p.code, 5, p.out + p.err);
  assert.ok(!HANGUL.test(p.out + p.err), `${p.out}\n${p.err}`);
  assert.equal(norm(step5(p.out)), norm(step5(s.out)), '5) 의 줄이 bash 영어 판과 같다');
  const k = await runPs(fp.h, {}, ['-Check']);
  const e = await runPs(fp.h, {}, ['-Check'], S.ps1En);
  assert.equal(e.code, k.code, e.out + e.err);
  assert.ok(!HANGUL.test(e.out + e.err), `${e.out}\n${e.err}`);
  assert.deepEqual(marks(e.out), marks(k.out), '-Check 줄 꼴 = 한국어 판');
});

test('⑳-g 짝짓기 sh --pair-start → 허용 → --pair-finish 영어 판: "👉 Tell the user:" 줄 하나씩 · 한글 0 · 요청 파일 · 토큰 · 7) 같다', async () => {
  clearPairingsForTest(); // 이 주소(127.0.0.1)의 상한(열린 3 · 1시간 20)에 안 걸리게
  assert.ok(readFileSync(S.shEn, 'utf8').includes("\nMSG_LANG='en'\n"), '?lang=en 이면 자리 = en');
  const h = pairHome('en-two');
  const s = await spawnOut(BASH, [posix(S.shEn), '--pair-start'], h, pairEnv(h, 'en-two'));
  assert.equal(s.code, 0, `${s.out}\n${s.err}`);
  assert.ok(!HANGUL.test(s.out + s.err), `영어 판 출력에 한글 0\n${s.out}\n${s.err}`);
  assert.equal(relays(s.out).length, 1, '시작 줄 하나');
  assert.match(relays(s.out)[0], startEn('en-two'));
  assert.match(s.out, /Next: after a person allows it, bash setup-hub-tls\.sh --pair-finish/);
  const st = JSON.parse(readFileSync(PSTATE(h), 'utf8'));
  assert.deepEqual(Object.keys(st), ['hub', 'name', 'until', 'pollS', 'id', 'secret'], '요청 파일 꼴 = 한국어 판과 같다');
  assert.ok(!s.out.includes(st.secret) && !s.err.includes(st.secret), '비밀은 출력에 없다');
  decideFromEn(s.out, 'en-two', true);
  const f = await spawnOut(BASH, [posix(S.shEn), '--pair-finish'], h, pairEnv(h, 'unused'));
  assert.equal(f.code, 0, `${f.out}\n${f.err}`);
  assert.ok(!HANGUL.test(f.out + f.err), `영어 판 출력에 한글 0\n${f.out}\n${f.err}`);
  assert.deepEqual(relays(f.out), [endLineEn(true)], '끝 줄 = 영어 · 다시 시작하는 법 넷 다');
  const token = readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8').trim();
  assert.match(token, /^hubdev_[A-Za-z0-9_-]{43}$/);
  assert.ok(verifyDeviceToken(token, '127.0.0.1').ok);
  assert.ok(!f.out.includes(token) && !f.err.includes(token), '출력에 토큰 원문이 없다');
  assert.match(f.out, /7\) Connected with the device token\? — mcp-agent-hub in claude mcp list\n {3}✅ mcp-agent-hub: https:\/\/127\.0\.0\.1:\d+\/mcp \(HTTP\) - ✔ Connected/);
  assert.match(f.out, /✅ Pairing done/);
  assert.equal(existsSync(PSTATE(h)), false, '받았으면 요청 파일을 지운다');
});

test('⑳-h 짝짓기 — 한국어 판도 HUB_SCRIPT_LANG=en 이면 영어 시작 줄 · 영어 판도 HUB_SCRIPT_LANG=ko 면 "👉 사용자에게 전한다:"', async () => {
  clearPairingsForTest();
  const h1 = pairHome('env-en');
  const a = await spawnOut(BASH, [posix(S.sh), '--pair-start'], h1, pairEnv(h1, 'env-en', { HUB_SCRIPT_LANG: 'en' }));
  assert.equal(a.code, 0, `${a.out}\n${a.err}`);
  assert.match(relays(a.out)[0], startEn('env-en'));
  const h2 = pairHome('env-ko');
  const b = await spawnOut(BASH, [posix(S.shEn), '--pair-start'], h2, pairEnv(h2, 'env-ko', { HUB_SCRIPT_LANG: 'ko' }));
  assert.equal(b.code, 0, `${b.out}\n${b.err}`);
  assert.match(relays(b.out)[0], /^👉 사용자에게 전한다: 허브 대시보드 → 접속 기기 → 기다리는 요청 '짝짓기 · env-ko'\(주소 127\.0\.0\.1\) 에 번호 \d\d 을 넣고/);
  clearPairingsForTest(); // 열린 요청 둘은 여기서 끝
});

test('⑳-i 짝짓기 PowerShell -PairStart → 허용 → -PairFinish 영어 판 · sh 와 같은 영어 줄 · 한글 0', { skip: WIN }, async () => {
  clearPairingsForTest();
  assert.ok(readFileSync(S.ps1En, 'utf8').includes("\n$MsgLang = 'en'\n"), '?lang=en 이면 자리 = en');
  const h = pairHome('ps-en-two');
  const ps = (stage: string, name: string) =>
    spawnOut('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', S.ps1En, stage], h, psPairEnv(h, name));
  const s = await ps('-PairStart', 'ps-en-two');
  assert.equal(s.code, 0, `${s.out}\n${s.err}`);
  assert.ok(!HANGUL.test(s.out + s.err), `영어 판 출력에 한글 0\n${s.out}\n${s.err}`);
  assert.equal(relays(s.out).length, 1);
  assert.match(relays(s.out)[0], startEn('ps-en-two'), 'sh 판과 같은 영어 줄');
  decideFromEn(s.out, 'ps-en-two', true);
  const f = await ps('-PairFinish', 'unused');
  assert.equal(f.code, 0, `${f.out}\n${f.err}`);
  assert.ok(!HANGUL.test(f.out + f.err), `영어 판 출력에 한글 0\n${f.out}\n${f.err}`);
  assert.deepEqual(relays(f.out), [endLineEn(true)]);
  assert.match(f.out, /ℹ️ No claude CLI, so the connection was not checked — wrote ~\/\.claude\.json directly/);
  assert.match(readFileSync(join(h, '.claude', 'mcphub-device-token'), 'utf8').trim(), /^hubdev_/);
});
