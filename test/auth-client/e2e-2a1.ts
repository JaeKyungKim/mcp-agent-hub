// 2a-1 실행 시험(docs/DESIGN-auth-2a-1.md 11 절 · 15 절) — 격리 허브 + 실제 Claude Code(헤드리스 · 모델 0) + 스크립트 브라우저 + 진짜 설정 스크립트.
// 격리 허브 = 이 저장소 src/index.ts · 4150/4151 · HUB_HOST 0.0.0.0 + 허브 인증서(저장소 옆 mcphub-tls 를 **읽기만** — 이 PC 의 신뢰 루트에 그 CA 가 있다 ·
//   다른 자리면 HUB_E2E_TLS_DIR — worktree(.claude/worktrees 아래)에서 돌리면 "저장소 옆"이 빗나간다 · e2e-f2.ts 와 같은 이름)
//   = 로그인 모드 session · 임시 DB · 임시 자료 폴더 · 임시 키 폴더(첫 기기 코드 · TOTP 상자) — results/e2e-2a1-<mode>/(gitignore).
// 스크립트 브라우저 = 쿠키를 담고 진짜 승인 화면(넘김 → 로그인 · 또는 로그인이 살아 있으면 6자리 다시(F2 /approve/step-up) → 첫 기기 코드 → 허용)을
//   양식 그대로 밟는다 — 실제 브라우저 칸(SameSite · CSP)은 serve 로 띄워 내장 브라우저로 본다.
// ⛔ 라이브(4000/4001 · hub.db · mcphub-keys · 사용자 ~/.claude · 데스크톱 설정 · 신뢰 저장소)는 안 건드린다 — 자식 Claude Code = CLAUDE_CONFIG_DIR 따로 ·
//    설정 스크립트 = 가짜 HOME · USERPROFILE · APPDATA · LOCALAPPDATA(Windows 의 claude 는 USERPROFILE 을 집으로 본다) · --trust-browser 는 안 돌린다.
// ⛔ 비밀(비밀번호 · 6자리 · 첫 기기 코드 · 토큰 · 짝짓기 비밀 · 콜백 주소)은 찍지 않는다 — 끝에 허브 로그 · 스크립트 출력에 토큰 꼴 · 비밀번호가 0 인지 센다.
//   (worktree 에서는 앞에 HUB_E2E_TLS_DIR=<허브 인증서 폴더> 를 붙이고 NODE_EXTRA_CA_CERTS 도 그 폴더의 ca.pem)
//   NODE_EXTRA_CA_CERTS=../mcphub-tls/ca.pem npx tsx test/auth-client/e2e-2a1.ts auto    # 자동 칸 전부(약 5 ~ 8분 · TOTP 칸을 기다린다)
//   NODE_EXTRA_CA_CERTS=../mcphub-tls/ca.pem npx tsx test/auth-client/e2e-2a1.ts serve   # 허브만 띄워 둔다(SERVE_MINUTES=60 · 시험 계정 = 그 폴더 cred.json)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { claudeCodeEnv } from '../reconnect/drivers';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const MODE = process.argv[2] ?? 'auto';
const REPO = join(__dirname, '..', '..');
// client = serve 로 띄운 허브에 붙는 Claude Code 하나(내장 브라우저 칸) — 같은 폴더를 쓴다
const OUT = join(__dirname, 'results', `e2e-2a1-${MODE === 'client' ? 'serve' : MODE}`);
/** 허브 인증서 폴더(읽기만) — HUB_E2E_TLS_DIR › 저장소 옆 mcphub-tls */
const LIVE_TLS = process.env.HUB_E2E_TLS_DIR ?? join(REPO, '..', 'mcphub-tls');
const CA = join(LIVE_TLS, 'ca.pem');
const HOMEDIR = process.env.USERPROFILE ?? process.env.HOME ?? '';
const EXE = process.env.AUTH_CC_EXE ?? join(HOMEDIR, '.cache', 'mcphub-reconnect', 'claude-code', '2.1.310', process.platform === 'win32' ? 'claude.exe' : 'claude');
const BASH = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const MCP_PORT = 4150;
const API_PORT = 4151;
const MCP_ORIGIN = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const ts = () => `+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s`;
const results: Array<{ name: string; ok: boolean; extra: string }> = [];
function check(name: string, ok: boolean, extra = ''): boolean {
  results.push({ name, ok, extra });
  console.log(`${ts()} ${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  return ok;
}
const note = (s: string) => console.log(`${ts()} · ${s}`);
const posix = (p: string) => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d: string) => `/${d.toLowerCase()}`);
async function waitFor(pred: () => boolean | Promise<boolean>, ms: number, every = 300): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(every);
  }
  return !!(await pred());
}

if (!process.env.NODE_EXTRA_CA_CERTS) throw new Error('NODE_EXTRA_CA_CERTS=<허브 CA> 로 돌린다(이 프로세스의 fetch 가 허브 인증서를 믿게)');
if (!existsSync(CA)) throw new Error(`허브 인증서가 없다: ${LIVE_TLS} — 저장소 옆 mcphub-tls 가 아니면 HUB_E2E_TLS_DIR=<그 폴더>`);
if (!existsSync(EXE)) throw new Error(`Claude Code 실행 파일이 없다: ${EXE}`);

// ── 격리 허브 ────────────────────────────────────────────────
const STRIP = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|FEATURE_GUIDE_CLONES_DIR$|PORT_MCP$|PORT_API$)/;
function hubEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !STRIP.test(k)) env[k] = v;
  return {
    ...env,
    DB_PATH: join(OUT, 'hub.db'),
    HUB_DATA_DIR: OUT,
    HUB_KEYS_DIR: join(OUT, 'keys'),
    HUB_FILES_DIR: join(OUT, 'files'),
    FEATURE_GUIDE_REPOS: '{}',
    FEATURE_GUIDE_CLONES_DIR: join(OUT, 'repos'),
    HUB_HOST: '0.0.0.0',
    PORT_MCP: String(MCP_PORT),
    PORT_API: String(API_PORT),
    LOG_DIR: join(OUT, 'logs'),
    HUB_TLS_DIR: LIVE_TLS,
  };
}
function seed(): void {
  for (const d of ['keys', 'files', 'repos', 'logs']) mkdirSync(join(OUT, d), { recursive: true });
  // 표 = test/setup-testdb.ts 의 MIGRATIONS 순서대로(라이브 DB 가 아닌지 먼저)
  const dbPath = join(OUT, 'hub.db');
  if (resolve(dbPath).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  const names = [...readFileSync(join(REPO, 'test', 'setup-testdb.ts'), 'utf8').matchAll(/^ {2}'(\d{4}_[a-z0-9_]+)',$/gm)].map((m) => m[1]);
  if (names.length < 30) throw new Error('마이그레이션 목록을 못 읽었다');
  const mig = new Database(dbPath);
  mig.pragma('journal_mode = WAL');
  for (const n of names) mig.exec(readFileSync(join(REPO, 'drizzle', `${n}.sql`), 'utf8'));
  mig.close();
  note(`표 — 마이그레이션 ${names.length}`);
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(__dirname, 'e2e-2a1-seed.ts'), OUT], { cwd: REPO, env: hubEnv(), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`씨앗 실패: ${r.stderr.slice(0, 400)}`);
  note(r.stdout.trim());
}
let hub: ChildProcess | null = null;
let hubRun = 0;
async function startHub(): Promise<boolean> {
  hubRun++;
  const fd = openSync(join(OUT, `hub-${hubRun}.log`), 'w');
  hub = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: REPO, env: hubEnv(), stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  return waitFor(async () => {
    try {
      return (await fetch(`${API}/health`)).ok;
    } catch {
      return false;
    }
  }, 90_000);
}
function killTree(p: ChildProcess | null): void {
  if (!p?.pid || p.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else p.kill();
}
async function stopHub(): Promise<void> {
  const h = hub;
  hub = null;
  if (!h) return;
  const gone = new Promise((r) => h.once('exit', r));
  killTree(h);
  await Promise.race([gone, sleep(10_000)]);
}
const hubLog = (n: number) => (existsSync(join(OUT, `hub-${n}.log`)) ? readFileSync(join(OUT, `hub-${n}.log`), 'utf8') : '');
const hubLogs = () => readdirSync(OUT).filter((f) => /^hub-\d+\.log$/.test(f)).sort().map((f) => readFileSync(join(OUT, f), 'utf8')).join('\n');

// ── 스크립트 브라우저(쿠키 · 양식) ──────────────────────────────
class Jar {
  private c = new Map<string, string>();
  take(r: Response): void {
    for (const sc of r.headers.getSetCookie()) {
      const [kv, ...attrs] = sc.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i).trim();
      const v = kv.slice(i + 1).trim();
      if (v === '' || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) this.c.delete(k);
      else this.c.set(k, v);
    }
  }
  header(): string {
    return [...this.c].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  has(k: string): boolean {
    return this.c.has(k);
  }
}
async function bget(jar: Jar, url: string) {
  const r = await fetch(url, { redirect: 'manual', headers: { cookie: jar.header() } });
  jar.take(r);
  return { r, text: await r.text() };
}
async function bpost(jar: Jar, url: string, form: Record<string, string>, origin: string) {
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: jar.header(), origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  jar.take(r);
  return { r, text: await r.text() };
}
const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

let cred: { login: string; password: string; secret: string } = { login: '', password: '', secret: '' };
let lastStep = 0;
async function freshTotp(): Promise<string> {
  while (totpStep(Date.now()) <= lastStep) await sleep(500);
  lastStep = totpStep(Date.now());
  return hotp(base32Decode(cred.secret), lastStep);
}

interface Walk {
  steps: string[];
  callback: string | null;
  consentCsp: string | null;
}
/** 승인 주소에서 시작해 화면이 묻는 대로 — 넘김 → (로그인 · 또는 6자리 다시) → (첫 기기 코드 · 번호) → 허용 */
async function walkApproval(jar: Jar, authUrl: string, label: string): Promise<Walk> {
  const origin = new URL(authUrl).origin;
  const w: Walk = { steps: [], callback: null, consentCsp: null };
  let { r, text } = await bget(jar, authUrl);
  const bounce = text.match(/<meta http-equiv="refresh" content="0;url=([^"]+)">/);
  check(`${label} authorize = 넘김 화면(200 · meta refresh 0 → /approve)`, r.status === 200 && !!bounce && unesc(bounce[1]).startsWith('/approve?id='), `status=${r.status}`);
  if (!bounce) return w;
  let url = origin + unesc(bounce[1]);
  for (let hop = 0; hop < 8; hop++) {
    ({ r, text } = await bget(jar, url));
    const id = unesc(text.match(/name="id" value="([^"]+)"/)?.[1] ?? '');
    const ft = unesc(text.match(/name="form_token" value="([^"]+)"/)?.[1] ?? '');
    let path: string;
    let form: Record<string, string>;
    if (/name="password"/.test(text)) {
      w.steps.push('login');
      path = '/approve/login';
      form = { id, form_token: ft, login: cred.login, password: cred.password, code: await freshTotp() };
    } else if (/action="\/approve\/step-up"/.test(text)) {
      // F2(11-09) — 로그인이 살아 있어도 새 승인은 6자리를 다시 받는다(sixDigitsOk · src/auth/oauth/approve.ts · e2e-k6.ts 6afb5e5 와 같은 칸)
      w.steps.push('six_digits');
      path = '/approve/step-up';
      form = { id, form_token: ft, code: await freshTotp() };
    } else if (/name="device_code"/.test(text)) {
      w.steps.push('device_code');
      path = '/approve/device-code';
      form = { id, form_token: ft, device_code: readFileSync(join(OUT, 'keys', 'device-code.txt'), 'utf8').trim() };
    } else if (/name="decision" value="allow"/.test(text)) {
      w.steps.push('consent');
      w.consentCsp = r.headers.get('content-security-policy');
      path = '/approve/decide';
      form = { id, form_token: ft, decision: 'allow' };
    } else if (/http-equiv="refresh"/.test(text)) {
      w.steps.push('number_wait');
      return w;
    } else {
      w.steps.push(`unknown(${r.status})`);
      return w;
    }
    const res = await bpost(jar, origin + path, form, origin);
    if (path === '/approve/decide') {
      w.callback = res.r.status === 302 ? res.r.headers.get('location') : null;
      if (!w.callback) w.steps.push(`decide=${res.r.status}`);
      return w;
    }
    if (res.r.status !== 303) {
      w.steps.push(`${path}=${res.r.status}`);
      return w;
    }
    url = new URL(res.r.headers.get('location') ?? '/', origin).toString();
  }
  return w;
}

// ── 대시보드 REST(같은 쿠키 · CSRF · TOTP 다시) ─────────────────
async function api(jar: Jar, path: string, method = 'GET', body?: unknown): Promise<{ status: number; j: any }> {
  let csrf = '';
  if (method !== 'GET') {
    const me = (await (await fetch(`${API}/auth/me`, { headers: { cookie: jar.header() } })).json()) as { csrf?: string };
    csrf = me?.csrf ?? '';
  }
  const headers: Record<string, string> = { cookie: jar.header() };
  if (csrf) headers['x-csrf-token'] = csrf;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  jar.take(r);
  const text = await r.text();
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    j = null;
  }
  return { status: r.status, j };
}
let stepUpAt = 0;
async function stepUp(jar: Jar): Promise<number> {
  const r = await api(jar, '/auth/step-up', 'POST', { code: await freshTotp() });
  if (r.status === 200) stepUpAt = Date.now();
  return r.status;
}
async function ensureStepUp(jar: Jar): Promise<void> {
  if (Date.now() - stepUpAt > 4 * 60_000) check('대시보드 TOTP 다시(step-up) = 200', (await stepUp(jar)) === 200);
}

// ── 실제 Claude Code(헤드리스 · 제어 요청만 · 모델 0) ───────────────
interface Cc {
  tag: string;
  status(): Promise<string>;
  touch(): Promise<string>;
  control(request: Record<string, unknown>): Promise<any>;
  kill(): void;
}
function startCc(tag: string, cfg: string, name: string, configDir: string): Cc {
  const { env } = claudeCodeEnv();
  env.CLAUDE_CONFIG_DIR = configDir;
  env.NODE_EXTRA_CA_CERTS = CA;
  if (process.platform === 'win32') env.BROWSER = 'C:\\Windows\\System32\\curl.exe';
  mkdirSync(configDir, { recursive: true });
  const cwd = join(OUT, `cwd-${tag}`);
  mkdirSync(cwd, { recursive: true });
  const proc = spawn(
    EXE,
    ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
      '--tools', 'ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence', '--debug-file', join(OUT, `debug-${tag}.log`)],
    { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
  );
  const ctl = new Map<string, any>();
  let buf = '';
  proc.stdout!.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const j = JSON.parse(line);
        if (j.type === 'control_response') ctl.set(j.response?.request_id, j.response);
      } catch {
        /* 다른 줄 */
      }
    }
  });
  proc.stderr!.on('data', () => {});
  proc.stdin!.on('error', () => {});
  let rq = 0;
  const control = async (request: Record<string, unknown>) => {
    const id = `${tag}_${++rq}`;
    proc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    await waitFor(() => ctl.has(id), 30_000, 200);
    return ctl.get(id);
  };
  const status = async () => {
    const r = await control({ subtype: 'mcp_status' });
    const list = r?.response?.mcpServers ?? [];
    const me = Array.isArray(list) ? list.find((x: any) => x?.name === name) : null;
    return String(me?.status ?? '없음');
  };
  const touch = async () => {
    await control({ subtype: 'mcp_reconnect', serverName: name });
    await sleep(1500);
    return status();
  };
  return { tag, status, touch, control, kill: () => killTree(proc) };
}
async function waitStatus(c: Cc, pred: (s: string) => boolean, ms: number): Promise<string> {
  let s = '';
  const end = Date.now() + ms;
  while (Date.now() < end) {
    s = await c.status();
    if (pred(s)) return s;
    await sleep(1000);
  }
  return s;
}
async function touchUntil(c: Cc, want: string, ms: number): Promise<string> {
  let s = '';
  const end = Date.now() + ms;
  while (Date.now() < end) {
    s = await c.touch();
    if (s === want) return s;
    await sleep(1500);
  }
  return s;
}
/** 허브 인증서 SAN 에 든 LAN 주소 — 192.168 · 10 · 172.16/12 순(가상 어댑터 172.x 보다 실제 LAN 을 먼저) */
function lanIp(): string | null {
  const all = Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  for (const re of [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./]) {
    const hit = all.find((a) => re.test(a));
    if (hit) return hit;
  }
  return null;
}
const leaks = (s: string) => (s.match(/hub(at|rt|dev)_[A-Za-z0-9_-]{12,}/g) ?? []).length;

// ── 자동 칸 ──────────────────────────────────────────────────
async function auto(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  seed();
  cred = JSON.parse(readFileSync(join(OUT, 'cred.json'), 'utf8'));
  const ccs: Cc[] = [];
  let scriptOut = '';
  try {
    check('격리 허브가 떴다(4151 /health)', await startHub());
    const me0 = (await (await fetch(`${API}/auth/me`)).json()) as { mode?: string; required?: boolean };
    check('로그인 모드 = session · 계정이 있어 로그인 필요', me0?.mode === 'session' && me0?.required === true, `mode=${me0?.mode} required=${me0?.required}`);
    check('기동 줄 "MCP 로그인(OAuth) 길: 켬" · 첫 기기 코드 파일 = 임시 키 폴더', /MCP 로그인\(OAuth\) 길: 켬/.test(hubLog(1)) && existsSync(join(OUT, 'keys', 'device-code.txt')));

    // ⑧ 메타 — openid-configuration 없이
    const as = await fetch(`${MCP_ORIGIN}/.well-known/oauth-authorization-server`);
    const asj = (await as.json().catch(() => null)) as { issuer?: string } | null;
    const prm = await fetch(`${MCP_ORIGIN}/.well-known/oauth-protected-resource/mcp`);
    await prm.text();
    const oidc = await fetch(`${MCP_ORIGIN}/.well-known/openid-configuration`);
    await oidc.text();
    check('⑧ 메타 — AS 200(issuer = 요청 원점) · PRM 200 · openid-configuration 없음', as.status === 200 && !!asj?.issuer?.startsWith(MCP_ORIGIN) && prm.status === 200 && oidc.status === 404, `as=${as.status} prm=${prm.status} openid=${oidc.status}`);

    // ⑥ 머리 없는 머신 — 2a-3(11-17 · 리포트 #2484)부터 401 → Claude Code 가 로그인을 묻는다(needs-auth · 머리 X-Hub-Auth 와 같은 길)
    const plainCfg = join(OUT, 'mcp-plain.json');
    writeFileSync(plainCfg, JSON.stringify({ mcpServers: { hubplain: { type: 'http', url: `${MCP_ORIGIN}/mcp` } } }));
    const P = startCc('P', plainCfg, 'hubplain', join(OUT, 'cc-plain'));
    ccs.push(P);
    const ps = await waitStatus(P, (s) => s !== 'pending', 45_000);
    check('⑥ 머리 없는 Claude Code = needs-auth(2a-3 — 401 · 로그인을 묻는다)', ps === 'needs-auth', `status=${ps}`);
    P.kill();

    // ② OAuth — 실제 Claude Code + 진짜 승인 화면
    const oauthCfg = join(OUT, 'mcp-oauth.json');
    writeFileSync(oauthCfg, JSON.stringify({ mcpServers: { hube2e: { type: 'http', url: `${MCP_ORIGIN}/mcp`, headers: { 'X-Hub-Auth': 'oauth' } } } }));
    const A = startCc('A', oauthCfg, 'hube2e', join(OUT, 'cc-oauth'));
    ccs.push(A);
    const a0 = await waitStatus(A, (s) => s !== 'pending', 45_000);
    check('② 머리 X-Hub-Auth: oauth · 토큰 없음 → needs-auth', a0 === 'needs-auth', `status=${a0}`);
    const auth = await A.control({ subtype: 'mcp_authenticate', serverName: 'hube2e' });
    const authUrl: string = auth?.response?.authUrl ?? '';
    check('② mcp_authenticate → 우리 /authorize(S256 · resource) — DCR · 메타 발견 끝', authUrl.startsWith(`${MCP_ORIGIN}/authorize?`) && /code_challenge_method=S256/.test(authUrl) && /[?&]resource=/.test(authUrl), authUrl ? '승인 주소 받음' : `응답 ${String(auth?.subtype)}`);
    const jar = new Jar();
    const w = await walkApproval(jar, authUrl, '②');
    check('② 승인 화면 = 로그인 → 첫 기기 코드 → 허용', w.steps.join(' → ') === 'login → device_code → consent', w.steps.join(' → '));
    check('② 허용 → 302 Claude Code 콜백(http://localhost:<포트>/callback)', !!w.callback && /^http:\/\/localhost:\d+\/callback\?/.test(w.callback), w.callback ? '콜백으로' : '302 아님');
    check("② 허용 화면 CSP form-action = 'self' + 그 콜백 원점", /form-action 'self' http:\/\/localhost:\d+/.test(w.consentCsp ?? ''), (w.consentCsp ?? '').match(/form-action[^;]*/)?.[0]?.replace(/:\d+/, ':<포트>') ?? '');
    check('② 쿠키 = 세션 + 승인된 기기', jar.has('__Host-hub_session') && jar.has('__Host-hub_device'));
    if (w.callback) {
      const cb = await fetch(w.callback);
      await cb.text();
      check('② 콜백을 Claude Code 가 받았다', cb.status === 200, `status=${cb.status}`);
    }
    const a1 = await waitStatus(A, (s) => s === 'connected', 30_000);
    check('② Claude Code = connected(토큰 교환 · Bearer 로 initialize)', a1 === 'connected', `status=${a1}`);
    check('② 허브 로그 — MCP 로그인 · 허용 줄', /MCP 로그인 허용/.test(hubLog(1)) && /\[Auth\] MCP 로그인 /.test(hubLog(1)));

    // ① 같은 머신 두 번째 세션
    const B = startCc('B', oauthCfg, 'hube2e', join(OUT, 'cc-oauth'));
    ccs.push(B);
    const b0 = await waitStatus(B, (s) => s !== 'pending', 45_000);
    check('① 두 번째 세션(같은 설정 폴더) = 로그인 없이 connected', b0 === 'connected', `status=${b0}`);
    const ov1 = await api(jar, '/auth/overview');
    const fam1 = ov1.j?.families?.[0];
    check('대시보드 overview — MCP 로그인 1 · 종류 cli · 열린 세션 2', ov1.status === 200 && ov1.j?.families?.length === 1 && fam1?.clientKind === 'cli' && fam1?.openSessions === 2, `status=${ov1.status} 가족=${ov1.j?.families?.length} 종류=${fam1?.clientKind} 열린=${fam1?.openSessions}`);

    // ⑦ 재기동 중 · 뒤 401 0
    await stopHub();
    const down = await A.touch();
    note(`허브가 내려간 동안 A 다시 붙기 → ${down}`);
    check('⑦ 허브가 다시 떴다(같은 DB · 같은 키 폴더)', await startHub());
    const a2 = await touchUntil(A, 'connected', 40_000);
    const b2 = await touchUntil(B, 'connected', 40_000);
    const r401 = (hubLog(2).match(/MCP 거절 401/g) ?? []).length;
    check('⑦ 재기동 뒤 A · B = connected · 둘째 허브 로그 401 0', a2 === 'connected' && b2 === 'connected' && r401 === 0, `A=${a2} B=${b2} 401=${r401} · 내려간 동안=${down}`);

    // 회수 → 그 가족의 세션 닫기 → 다시 로그인
    check('대시보드 TOTP 다시(step-up) = 200', (await stepUp(jar)) === 200);
    const ov2 = await api(jar, '/auth/overview');
    const famId: string = ov2.j?.families?.[0]?.id ?? '';
    // 재기동 뒤엔 Claude Code 가 스스로 다시 붙은 세션 + 우리가 다시 붙인 세션이 같이 남을 수 있다(11-05 첫 실행: A 둘 + B = 3) — 대시보드가 센 수와 견준다
    const openBefore: number = ov2.j?.families?.[0]?.openSessions ?? -1;
    const rv = await api(jar, `/auth/families/${encodeURIComponent(famId)}/revoke`, 'POST', {});
    check('회수(MCP 로그인) = 200', rv.status === 200, `status=${rv.status}`);
    let closed = '';
    await waitFor(() => {
      closed = hubLog(2).match(/로그인 끝\([^)]*\) — .* 의 MCP 세션 (\d+)개를 닫았다/)?.[1] ?? '';
      return closed !== '';
    }, 10_000);
    check('회수 → 그 로그인의 열린 MCP 세션을 모두 바로 닫았다(대시보드가 센 수 = 닫은 수)', openBefore >= 2 && Number(closed) === openBefore, `열린 ${openBefore} · 닫은 ${closed || '줄 없음'}`);
    const a3 = await waitStatus(A, (s) => s !== 'connected', 15_000).then(async (s) => (s === 'connected' ? A.touch() : s));
    const a3b = a3 === 'needs-auth' ? a3 : await A.touch();
    check('회수 뒤 A = needs-auth(다시 로그인해야)', a3b === 'needs-auth', `status=${a3b}`);
    A.kill();
    B.kill();

    // ⑤ 짝짓기 — 진짜 설정 스크립트(가짜 HOME) + 진짜 claude mcp list(headersHelper)
    const sres = await fetch(`http://127.0.0.1:${API_PORT}/scripts/setup-hub-tls.sh`);
    const shText = await sres.text();
    check('설정 스크립트를 평문으로 받았다(HTTPS 포트의 평문 안내)', sres.status === 200 && shText.includes('setup-hub-tls'), `status=${sres.status}`);
    writeFileSync(join(OUT, 'setup-hub-tls.sh'), shText);
    const ph = join(OUT, 'pair-home');
    for (const d of ['.claude', join('AppData', 'Roaming'), join('AppData', 'Local'), '.config']) mkdirSync(join(ph, d), { recursive: true });
    writeFileSync(join(ph, '.claude.json'), JSON.stringify({ numStartups: 1, mcpServers: {} }));
    writeFileSync(join(ph, '.claude', 'settings.json'), JSON.stringify({ env: {} }));
    const { env: senv0 } = claudeCodeEnv();
    const senv: Record<string, string> = {};
    for (const [k, v] of Object.entries(senv0)) if (!/^HUB/.test(k)) senv[k] = v;
    Object.assign(senv, {
      HOME: posix(ph),
      USERPROFILE: ph,
      APPDATA: join(ph, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(ph, 'AppData', 'Local'),
      XDG_CONFIG_HOME: posix(join(ph, '.config')),
      HUB_MCP_PORT: String(MCP_PORT),
      HUB_SETUP_NAME: 'hubpair',
      HUB_SETUP_CLAUDE: posix(EXE),
      HUB_PAIR_NAME: 'e2e-box',
      HUB_PAIR_WAIT_S: '180',
      NODE_EXTRA_CA_CERTS: CA,
    });
    await ensureStepUp(jar);
    const sp = spawn(BASH, [posix(join(OUT, 'setup-hub-tls.sh')), '--pair'], { cwd: ph, env: senv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    sp.stdout!.setEncoding('utf8');
    sp.stderr!.setEncoding('utf8');
    sp.stdout!.on('data', (c: string) => (scriptOut += c));
    sp.stderr!.on('data', (c: string) => (scriptOut += c));
    const spDone = new Promise<number | null>((r) => sp.on('close', (code) => r(code)));
    const NUM = /짝짓기 번호 {3}▶ {2}(\d\d) {2}◀/;
    await waitFor(() => NUM.test(scriptOut), 90_000);
    const number = scriptOut.match(NUM)?.[1] ?? '';
    check('⑤ 스크립트가 번호를 크게 찍고 기다린다(POST /pair)', number !== '');
    const ov3 = await api(jar, '/auth/overview');
    const wp = (ov3.j?.waiting ?? []).find((x: any) => x.kind === 'pair' && x.name === 'e2e-box');
    check('⑤ 대시보드 기다리는 요청에 짝짓기(이름 · 주소) · 목록엔 번호가 없다', !!wp && !('number' in wp), wp ? `주소=${wp.ip === '127.0.0.1' ? '루프백' : '다른 주소'}` : '없음');
    await ensureStepUp(jar);
    const dp = await api(jar, `/auth/pairings/${encodeURIComponent(wp?.id ?? 'none')}`, 'POST', { number, decision: 'allow' });
    check('⑤ 대시보드 허용(번호 · 승인된 기기 · TOTP 다시) = 200', dp.status === 200, `status=${dp.status} ${dp.j?.error ?? ''}`);
    const code = await Promise.race([spDone, sleep(240_000).then(() => 'timeout' as const)]);
    if (code === 'timeout') killTree(sp);
    writeFileSync(join(OUT, 'pair-script.out'), scriptOut);
    check('⑤ 스크립트 종료 0 · "7) 기기 토큰으로 붙는지" ✅ Connected', code === 0 && /7\) 기기 토큰으로 붙는지[\s\S]*✅ .*[Cc]onnected/.test(scriptOut), `종료=${code}`);
    const cj = existsSync(join(ph, '.claude.json')) ? readFileSync(join(ph, '.claude.json'), 'utf8') : '';
    const tokFile = join(ph, '.claude', 'mcphub-device-token');
    check('⑤ 토큰 파일 + headersHelper · ~/.claude.json 에 토큰 원문 없음', existsSync(tokFile) && /headersHelper/.test(cj) && leaks(cj) === 0);
    const ml = spawnSync(EXE, ['mcp', 'list'], { cwd: ph, env: senv, encoding: 'utf8', timeout: 120_000 });
    const mline = (ml.stdout ?? '').match(/^hubpair:.*$/m)?.[0] ?? '';
    check('⑤ 진짜 claude mcp list(가짜 HOME) — hubpair Connected', /[Cc]onnected/.test(mline), mline.replace(/https?:\/\/\S+/g, '<주소>'));
    check('⑤ 허브 로그 — 짝짓기 요청 · 짝짓기 끝 줄', /\[Auth\] 짝짓기 요청 /.test(hubLog(2)) && /\[Auth\] 짝짓기 끝 — 기기 토큰 /.test(hubLog(2)));

    // 기기 토큰 — 묶인 주소 밖 = 401
    const lan = lanIp();
    if (lan && existsSync(tokFile)) {
      const tok = readFileSync(tokFile, 'utf8').trim();
      let st = 0;
      let why = '';
      try {
        const r = await fetch(`https://${lan}:${MCP_PORT}/mcp`, {
          method: 'POST',
          headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e-other-ip', version: '1' } } }),
        });
        st = r.status;
        await r.text();
      } catch (e) {
        why = String((e as Error)?.cause ?? e).slice(0, 120);
      }
      await waitFor(() => /묶인 주소\(127\.0\.0\.1\) 밖에서 왔다/.test(hubLog(2)), 5_000);
      check('기기 토큰을 LAN 주소로(묶인 주소 = 루프백 밖) = 401 + 경고 줄', st === 401 && /묶인 주소\(127\.0\.0\.1\) 밖에서 왔다/.test(hubLog(2)), why || `status=${st}`);
    } else check('기기 토큰 다른 주소 칸', false, lan ? '토큰 파일 없음' : 'LAN 주소를 못 찾음');

    // 기기 토큰 회수 → 붙지 않는다
    await ensureStepUp(jar);
    const ov4 = await api(jar, '/auth/overview');
    const dt = (ov4.j?.deviceTokens ?? []).find((x: any) => x.name === 'e2e-box');
    check('대시보드 기기 토큰 줄(묶인 주소 루프백 · 살아 있음)', !!dt && dt.boundIp === '127.0.0.1' && !dt.expired);
    const rvd = await api(jar, `/auth/device-tokens/${encodeURIComponent(dt?.id ?? 'none')}/revoke`, 'POST', {});
    check('기기 토큰 회수 = 200', rvd.status === 200, `status=${rvd.status}`);
    const ml2 = spawnSync(EXE, ['mcp', 'list'], { cwd: ph, env: senv, encoding: 'utf8', timeout: 120_000 });
    const mline2 = (ml2.stdout ?? '').match(/^hubpair:.*$/m)?.[0] ?? '';
    check('회수 뒤 claude mcp list — hubpair 안 붙음', !!mline2 && !/[Cc]onnected/.test(mline2), mline2.replace(/https?:\/\/\S+/g, '<주소>'));

    // 위생
    const logs = hubLogs();
    check('허브 로그 · 스크립트 출력에 토큰 원문 · 비밀번호 · TOTP 비밀 0', leaks(logs) === 0 && leaks(scriptOut) === 0 && !logs.includes(cred.password) && !logs.includes(cred.secret) && !scriptOut.includes(cred.password), `로그 토큰 ${leaks(logs)} · 출력 토큰 ${leaks(scriptOut)}`);
    const errLines = logs.split('\n').filter((l) => /code=auth\.mcp_gate_failed|Tool exception|rest\.server_error/.test(l)).length;
    check('허브 로그 — 판정 실패(503) · 툴 예외 · 5xx 0', errLines === 0, `줄 ${errLines}`);
  } finally {
    for (const c of ccs) c.kill();
    await stopHub();
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
    console.log(`\n${pass}/${results.length} PASS · 결과 = ${OUT}`);
    // 비밀이 든 파일은 지운다(시험 계정 · 키 폴더 · 토큰 파일 · Claude Code 토큰 저장소)
    for (const p of ['cred.json', 'keys', join('pair-home', '.claude', 'mcphub-device-token'), 'cc-oauth']) rmSync(join(OUT, p), { recursive: true, force: true });
  }
}

// ── 띄워 두기(내장 브라우저 · 소유자 칸) ─────────────────────────
async function serve(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  seed();
  if (!(await startHub())) throw new Error('허브가 안 떴다');
  const minutes = Number(process.env.SERVE_MINUTES ?? 60);
  note(`격리 허브 — MCP ${MCP_ORIGIN}/mcp · REST ${API} · 시험 계정 = ${join(OUT, 'cred.json')}(찍지 않는다) · 첫 기기 코드 = ${join(OUT, 'keys', 'device-code.txt')} · ${minutes}분 뒤 내린다`);
  const end = Date.now() + minutes * 60_000;
  const stopFile = join(OUT, 'STOP');
  while (Date.now() < end && !existsSync(stopFile)) await sleep(2000);
  await stopHub();
  note('내렸다');
}

// ── 내장 브라우저 칸의 클라이언트 — 실제 Claude Code 가 승인 주소를 주고, 사람(또는 내장 브라우저)이 밟으면 connected 를 기다린다 ──
//   npx tsx test/auth-client/e2e-2a1.ts client <이름>   (serve 가 떠 있을 때) — 승인 주소 = serve 폴더 authurl-<이름>.txt ·
//   다른 사이트의 링크(크로스 사이트 최상위 이동 — SameSite=Strict 쿠키가 첫 요청엔 안 실린다) = http://127.0.0.1:4153/go
async function client(tag: string): Promise<void> {
  if (!existsSync(join(OUT, 'hub.db'))) throw new Error('serve 가 먼저 떠 있어야 한다');
  const cfg = join(OUT, `mcp-${tag}.json`);
  writeFileSync(cfg, JSON.stringify({ mcpServers: { hube2e: { type: 'http', url: `${MCP_ORIGIN}/mcp`, headers: { 'X-Hub-Auth': 'oauth' } } } }));
  const c = startCc(tag, cfg, 'hube2e', join(OUT, `cc-${tag}`));
  const s0 = await waitStatus(c, (s) => s !== 'pending', 45_000);
  note(`${tag} 시작 상태 = ${s0}`);
  const auth = await c.control({ subtype: 'mcp_authenticate', serverName: 'hube2e' });
  const authUrl: string = auth?.response?.authUrl ?? '';
  writeFileSync(join(OUT, `authurl-${tag}.txt`), authUrl);
  const attr = authUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const srv = createServer((req, res) => {
    if (req.url !== '/go') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>다른 사이트</title><body style="font-family:system-ui;margin:2rem"><p>다른 사이트(127.0.0.1:4153)의 링크 — 누르면 허브 승인 주소로 최상위 이동한다.</p><p><a id="go" href="${attr}">MCP 로그인 시작(${tag})</a></p></body></html>`);
  });
  srv.listen(4153, '127.0.0.1');
  note(`${tag} 승인 주소 ${authUrl ? '준비' : '없음'} — 파일 authurl-${tag}.txt · 다른 사이트 링크 http://127.0.0.1:4153/go`);
  const s1 = await waitStatus(c, (s) => s === 'connected', 15 * 60_000);
  note(`${tag} 끝 상태 = ${s1}`);
  srv.close();
  c.kill();
}

(MODE === 'serve' ? serve() : MODE === 'client' ? client(process.argv[3] ?? 'C1') : auto()).catch(async (e) => {
  console.error(e);
  await stopHub();
  process.exitCode = 1;
});
