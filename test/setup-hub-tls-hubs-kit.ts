// 여러 허브 시험(D17 · setup-hub-tls-hubs*.test.ts)의 공통 — 허브마다 따로 만든 CA · 임시 포트 둘(REST · MCP — 둘 다 같은 포트에 평문 안내 + HTTPS)
// · 그 허브가 내준 설정 스크립트(sh · ps1). 허브는 진짜 평문 안내(createPlainRestGuide · createPlainMcpGuideApp — https_required 의 CA 지문)와
// /health {"tls":true} 만 하는 HTTPS 쪽으로 만든다(허브 TLS 는 프로세스에 하나라 buildApiApp 을 둘 띄울 수 없다).
// ⛔ 라이브 허브(4000 · 4001) · 진짜 ~/.claude · 데스크톱 설정을 건드리지 않는다 — 가짜 HOME · APPDATA · LOCALAPPDATA · XDG_CONFIG_HOME ·
//    HUB_MCP_PORT 는 늘 시험 포트 · claude CLI 는 none(직접 쓰기) 이나 가짜.
import './setup-testdb';

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Server } from 'node:net';
import { join } from 'node:path';

import { renderAgentScript } from '../src/agent-scripts/catalog';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { createPlainMcpGuideApp } from '../src/mcp/plain-guide';
import { listenDual } from '../src/util/dual-port';
import { setHubTlsForTest, type HubTls } from '../src/util/hub-tls';
import { freePort, makeTestTls } from './tls-helper';

export const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
export const posix = (p: string) => p.replace(/\\/g, '/');
export const json = (o: unknown) => JSON.stringify(o, null, 2);
export const HANGUL = /[\uAC00-\uD7A3]/;

export interface FakeHub {
  tls: HubTls;
  rest: number;
  mcp: number;
  restUrl: string;
  mcpUrl: string;
  /** CA 지문 앞 8자(소문자) — 스크립트의 이름표 */
  label: string;
  /** 그 허브가 내준 스크립트(자기 주소 · 자기 지문) */
  sh: string;
  ps1: string;
  /** 그 허브가 내준 wait-inbox.sh · run-on-machine.sh(자기 주소 · 자기 지문 — 토큰 고르기 · D17 남은 것) */
  wait: string;
  rom: string;
  /** HTTPS REST 가 받은 요청(메서드 · 경로 · Authorization 머리 그대로) — 어느 토큰이 어느 허브로 갔나 */
  seen: { method: string; url: string; auth: string }[];
  /** 흉내 짝짓기(POST /pair → GET /pair/<id> = 바로 허용)가 주는 기기 토큰 · 받는 주소(POST /script-token)가 주는 스크립트 토큰 — 허브마다 다르다 */
  devToken: string;
  scriptToken: string;
  close(): Promise<void>;
}

let seq = 0;
/** 허브 하나 — ports 를 주면 그 포트로(같은 주소에 CA 만 바꾼 허브 = CA 를 새로 만든 허브) */
export async function startHub(root: string, ports?: { rest: number; mcp: number }): Promise<FakeHub> {
  const n = ++seq;
  const rest = ports?.rest ?? (await freePort());
  const mcp = ports?.mcp ?? (await freePort());
  const tls = makeTestTls(join(root, `tls-${n}`), rest); // 폐기 목록 주소 = 이 허브(Windows curl 이 받아 본다)
  const plain = http.createServer(
    createPlainRestGuide(() => ({ mcpPort: mcp, apiPort: rest, fingerprint: tls.fingerprint256, caPem: tls.ca, crl: tls.crl })),
  );
  // HTTPS 쪽 — /health 와 토큰 시험(D17 남은 것)의 흉내: 받은편지함(1건 · 머리 기록) · 짝짓기(바로 허용) · 스크립트 토큰 받기 · 그 밖 = 401
  //   (run-on-machine 의 잡기가 401 → 4 로 바로 끝난다) — 진짜 짝짓기 · 받는 주소는 setup-hub-tls-pair · auth-script-token 시험이 본다
  const seen: FakeHub['seen'] = [];
  const devToken = `hubdev_${`d${n}`.padEnd(43, 'D')}`;
  const scriptToken = `hubst_${`s${n}`.padEnd(43, 'S')}`;
  const restTls = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    req.resume();
    res.setHeader('content-type', 'application/json');
    seen.push({ method: req.method ?? '', url: req.url ?? '', auth: String(req.headers.authorization ?? '') });
    if (req.url === '/health') res.end(JSON.stringify({ ok: true, tls: true }));
    else if (req.method === 'GET' && /^\/agents\/[^/]+\/inbox$/.test(req.url ?? '')) res.end('{"pending":1,"latestMsgId":7}');
    else if (req.method === 'POST' && req.url === '/pair') {
      res.statusCode = 201;
      res.end(JSON.stringify({ id: `p${n}`, number: '42', pollMs: 1000, secret: `sec${n}`, ip: '127.0.0.1' }));
    } else if (req.method === 'GET' && req.url === `/pair/p${n}`) res.end(JSON.stringify({ state: 'approved', token: devToken, tokenExpiresAt: '2026-12-28T00:00:00.000Z' }));
    else if (req.method === 'POST' && req.url === '/script-token') res.end(scriptToken);
    else if (req.url === '/') {
      res.statusCode = 404;
      res.end('{}');
    } else {
      res.statusCode = 401;
      res.end('{"error":"login_required"}');
    }
  });
  const dual = await listenDual({ port: rest, host: '127.0.0.1', tls: restTls, plain });
  const mcpTls = https.createServer({ key: tls.key, cert: tls.cert }, (_req, res) => {
    res.statusCode = 400;
    res.end('{}');
  });
  const mcpPlain = http.createServer(createPlainMcpGuideApp(() => ({ mcpPort: mcp, apiPort: rest, fingerprint: tls.fingerprint256 })));
  const mdual = await listenDual({ port: mcp, host: '127.0.0.1', tls: mcpTls, plain: mcpPlain });
  // 그 허브가 내준 스크립트 — 렌더가 허브 TLS(프로세스에 하나)의 지문을 넣으므로 받는 동안만 이 허브로
  setHubTlsForTest(tls);
  let sh = '';
  let ps1 = '';
  let wait = '';
  let rom = '';
  try {
    for (const f of ['wait-inbox.sh', 'run-on-machine.sh']) {
      const p = join(root, `${n}-${f}`);
      writeFileSync(p, renderAgentScript(f, `https://127.0.0.1:${rest}`) ?? '');
      if (f === 'wait-inbox.sh') wait = p;
      else rom = p;
    }
    for (const f of ['setup-hub-tls.sh', 'setup-hub-tls.ps1']) {
      const res = await fetch(`http://127.0.0.1:${rest}/scripts/${f}`);
      if (res.status !== 200) throw new Error(`${f} 를 못 받았다(${res.status})`);
      const p = join(root, `${n}-${f}`);
      writeFileSync(p, Buffer.from(await res.arrayBuffer()));
      if (f.endsWith('.sh')) sh = p;
      else ps1 = p;
    }
  } finally {
    setHubTlsForTest(null);
  }
  const close = (s: Server) => new Promise<void>((r) => s.close(() => r()));
  return {
    tls,
    rest,
    mcp,
    restUrl: `https://127.0.0.1:${rest}`,
    mcpUrl: `https://127.0.0.1:${mcp}/mcp`,
    label: tls.fingerprint256.replace(/:/g, '').toLowerCase().slice(0, 8),
    sh,
    ps1,
    wait,
    rom,
    seen,
    devToken,
    scriptToken,
    close: async () => {
      await Promise.all([close(dual), close(mdual)]);
    },
  };
}

/** 다른 호스트(127.0.0.2)의 같은 포트에 허브 hub 의 옛 http 안내(그 허브의 CA 지문) — 실제는 두 허브 모두 MCP 4000 이라 5) 가 다른 허브의
 *  옛 주소도 본다(시험 허브는 포트가 달라 이것으로 흉내낸다). 127.0.0.2 를 못 열면(맥 기본) null. */
export async function plainOther(hub: FakeHub, port: number): Promise<{ url: string; close(): Promise<void> } | null> {
  const s = http.createServer(createPlainMcpGuideApp(() => ({ mcpPort: port, apiPort: hub.rest, fingerprint: hub.tls.fingerprint256 })));
  const ok = await new Promise<boolean>((r) => {
    s.once('error', () => r(false));
    s.listen(port, '127.0.0.2', () => r(true));
  });
  if (!ok) return null;
  return { url: `http://127.0.0.2:${port}/mcp`, close: () => new Promise<void>((r) => s.close(() => r())) };
}

/** 가짜 HOME — 설정 전 머신(user 항목 없음) */
export function home(root: string, name: string) {
  const h = join(root, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Local'), { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ model: 'x', env: { FOO: '한글 값' } }));
  writeFileSync(join(h, '.claude.json'), json({ numStartups: 3, mcpServers: {} }));
  return h;
}

/** 옛 판(허브별 자리 없음)으로 허브 hub 를 설정해 둔 머신 — CA 한 장 = 받은 바이트 · settings env · user 항목 https(옛 판이 만든 꼴) */
export function oldLayout(root: string, name: string, hub: FakeHub, mcpUrl = hub.mcpUrl) {
  const h = home(root, name);
  const pem = join(h, '.claude', 'mcphub-ca.pem');
  writeFileSync(pem, hub.tls.ca);
  writeFileSync(join(h, '.claude', 'settings.json'), json({ model: 'x', env: { FOO: '한글 값', NODE_EXTRA_CA_CERTS: posix(pem) } }));
  writeFileSync(join(h, '.claude.json'), json({ numStartups: 3, mcpServers: { 'mcp-agent-hub': { type: 'http', url: mcpUrl } } }));
  return h;
}

export const PEM = (h: string) => join(h, '.claude', 'mcphub-ca.pem');
export const CAD = (h: string) => join(h, '.claude', 'mcphub-ca.d');
export const readCj = (h: string) => JSON.parse(readFileSync(join(h, '.claude.json'), 'utf8'));
/** 허브별 자리의 파일(이름 → 바이트 latin1) */
export function cad(h: string): Record<string, string> {
  const d = CAD(h);
  if (!existsSync(d)) return {};
  return Object.fromEntries(readdirSync(d).sort().map((f) => [f, readFileSync(join(d, f), 'latin1')]));
}
/** 묶음이 되어야 할 바이트 — 이름표 차례로 이은 것(앞 파일 끝에 줄바꿈이 없으면 사이에 하나 — 시험 CA 는 줄바꿈으로 끝난다) */
export function bundleOf(...hubs: FakeHub[]): Buffer {
  const parts: Buffer[] = [];
  for (const x of [...hubs].sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))) {
    if (parts.length && parts[parts.length - 1][parts[parts.length - 1].length - 1] !== 10) parts.push(Buffer.from('\n'));
    parts.push(x.tls.ca);
  }
  return Buffer.concat(parts);
}
export const rec = (hub: FakeHub, name: string, rest = hub.restUrl, url = hub.mcpUrl) => `${rest}\t${url}\t${name}\n`;

/** 파일 전부(경로 → 바이트) — "아무것도 안 썼다"를 바이트로 */
export function snapshot(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else m.set(p, readFileSync(p, 'latin1'));
    }
  };
  walk(dir);
  return m;
}

/** 묶음(CA 파일)으로 그 허브 /health 에 node https — 200 이면 TLS 가 통한다 */
export function healthWith(hub: FakeHub, caFile: string): Promise<number | string> {
  return new Promise((resolve) => {
    https
      .get({ host: '127.0.0.1', port: hub.rest, path: '/health', ca: readFileSync(caFile), timeout: 5000 }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
      .on('error', (e) => resolve(e.message));
  });
}

const CLAUDE_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH'];
function baseEnv(env: Record<string, string>) {
  const b: Record<string, string | undefined> = { ...process.env };
  for (const k of CLAUDE_ENV) if (!(k in env)) delete b[k];
  delete b.HUB_SCRIPT_LANG;
  delete b.HUB_SETUP_NAME;
  delete b.NODE_EXTRA_CA_CERTS;
  return b;
}
function killTree(p: ChildProcess) {
  if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F']);
  else p.kill('SIGKILL');
}
export interface Run {
  code: number | null;
  out: string;
  err: string;
}
function spawnOut(cmd: string, argv: string[], cwd: string, env: Record<string, string | undefined>): Promise<Run> {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd, env });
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
/** bash 판 — 그 허브의 스크립트 · 가짜 HOME · claude CLI 없음(직접 쓰기) 이 기본 */
export function runSh(hub: FakeHub, h: string, env: Record<string, string> = {}, args: string[] = []) {
  return spawnOut(BASH, [posix(hub.sh), ...args], h, {
    ...baseEnv(env),
    HOME: posix(h),
    APPDATA: join(h, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(h, 'AppData', 'Local'),
    XDG_CONFIG_HOME: posix(join(h, '.config')),
    HUB: '',
    HUB_MCP_PORT: String(hub.mcp), // ⛔ 기본 4000 = 이 PC 의 라이브 허브 — 시험 MCP 포트만
    HUB_SETUP_CLAUDE: 'none',
    HUB_SCRIPT_LANG: 'ko',
    FAKE_LOG: posix(join(h, 'claude.log')),
    ...env,
  });
}
/** 가짜 HOME 에서 bash 로(그 허브가 내준 wait-inbox · run-on-machine · 받는 명령 — 토큰 고르기) · 허브 주소 · CA = 스크립트 기본(렌더된 주소 · ~/.claude/mcphub-ca.pem) */
export function runBash(h: string, argv: string[], env: Record<string, string> = {}) {
  return spawnOut(BASH, argv, h, { ...baseEnv(env), HOME: posix(h), HUB: '', HUB_TOKEN_FILE: '', HUB_SCRIPT_LANG: 'ko', ...env });
}
/** PowerShell 판 — 같은 가짜 HOME(HUB_SETUP_HOME) · claude CLI 없음 = node 로 직접 */
export function runPs(hub: FakeHub, h: string, env: Record<string, string> = {}, args: string[] = []) {
  return spawnOut('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', hub.ps1, ...args], h, {
    ...baseEnv(env),
    HUB: '',
    HUB_SETUP_HOME: h,
    HUB_MCP_PORT: String(hub.mcp),
    APPDATA: join(h, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(h, 'AppData', 'Local'),
    HUB_SETUP_CLAUDE: 'none',
    HUB_SCRIPT_LANG: 'ko',
    FAKE_LOG: join(h, 'claude.log'),
    ...env,
  });
}
/** 데스크톱 앱 설정(설치판 자리)에 그 허브의 옛 http mcp-remote 항목 */
export function oldDesktop(h: string, hub: FakeHub, key = 'hub-old') {
  const d = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(d, '..'), { recursive: true });
  writeFileSync(d, json({ mcpServers: { [key]: { command: 'npx', args: ['-y', 'mcp-remote', `http://127.0.0.1:${hub.mcp}/mcp`, '--allow-http'] } } }));
  return d;
}
