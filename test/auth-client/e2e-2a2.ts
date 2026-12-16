// 2a-2 실행 시험(docs/DESIGN-auth-2a-2.md 13 절 ① ~ ⑧) — 격리 허브(4150 · 4151 · 빈 DB · 허브 인증서 · 라이브 무관) + 실제 Claude Code(헤드리스 ·
// 모델 0) 로그인 + 그 로그인의 access 로 연 MCP 세션(= 그 머신의 Claude Code 세션 — 모델 0 이라 툴은 하네스가 부른다) + 진짜 bash · curl ·
// run-on-machine.sh. 2a-1 하네스(e2e-2a1.ts)의 조각(허브 · 씨앗 · 스크립트 브라우저 · Claude Code 제어)을 옮겨 왔다.
// 차례: ① 로그인 → issue_script_token → 받는 명령 ② 그 파일로 MCP 직접(세션 재사용 · DELETE) ③ 셸 쓰기(run-on-machine.sh + 네 경로 · 파일 없는 판)
//   ⑤ 두 클라이언트 · 같은 에이전트 ID(S1) ⑦ 알림(다른 가족 · 한 번 · 스크립트 · 인증 없음 제외 · 확인) ⑥ LAN 주소 register_agent 몰아치기
//   ⑤′ 같은 클라이언트 다시 로그인 = 0 ⑧ 머리 없는 머신 · 재기동 · 뒤 401 0 ④ 가족 끝(흉내) → /mcp 401 · 셸 쓰기 401(invalid) · 파일 주소 거절 · 끝 알림
// 11-17 2a-3(리포트 #2484): 머리 없는 머신 = needs-auth · 토큰 파일 없는 셸 쓰기 = 401(감싸기 종료 4) · 끝난 토큰의 셸 쓰기 = 401 — 세 칸의 기대를 바꿨다.
// ⛔ 라이브(4000/4001 · hub.db · 사용자 ~/.claude)는 안 건드린다 — 결과 폴더 results/e2e-2a2/(gitignore) · 가짜 HOME · CLAUDE_CONFIG_DIR 따로.
// ⛔ 비밀(비밀번호 · 6자리 · 첫 기기 코드 · 토큰 · 받는 표 · 콜백 주소)은 찍지 않는다 — 끝에 허브 로그 · 출력에 토큰 꼴이 0 인지 센다 ·
//   끝에(성공 · 실패 어느 길이든) 시험 계정 · 키 폴더 · 토큰 파일(Claude Code 설정 폴더 · 가짜 HOME)을 지운다(scrubSecrets · 11-14 후속 ④).
// 승인 화면 = 넘김 → 로그인 · 또는 로그인이 살아 있으면 6자리 다시(F2 /approve/step-up — B · ⑤′ 다시 로그인이 이 길) → 첫 기기 코드 → 허용.
// 허브 인증서 = HUB_E2E_TLS_DIR › 저장소 옆 mcphub-tls(읽기만 — worktree 에서 돌리면 "저장소 옆"이 빗나간다 · e2e-f2.ts 와 같은 이름).
//   NODE_EXTRA_CA_CERTS=../mcphub-tls/ca.pem npx tsx test/auth-client/e2e-2a2.ts
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { claudeCodeEnv } from '../reconnect/drivers';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'e2e-2a2');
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

// ── 격리 허브(e2e-2a1.ts 그대로 · 쓸기만 2초) ─────────────────────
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
    HUB_NOTICE_SWEEP_MS: '2000',
  };
}
function seed(): void {
  for (const d of ['keys', 'files', 'repos', 'logs']) mkdirSync(join(OUT, d), { recursive: true });
  const dbPath = join(OUT, 'hub.db');
  if (resolve(dbPath).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  const names = [...readFileSync(join(REPO, 'test', 'setup-testdb.ts'), 'utf8').matchAll(/^ {2}'(\d{4}_[a-z0-9_]+)',$/gm)].map((m) => m[1]);
  if (names.length < 30 || !names.includes('0040_auth_2a2')) throw new Error(`마이그레이션 목록을 못 읽었다(${names.length})`);
  const mig = new Database(dbPath);
  mig.pragma('journal_mode = WAL');
  for (const n of names) mig.exec(readFileSync(join(REPO, 'drizzle', `${n}.sql`), 'utf8'));
  mig.close();
  note(`표 — 마이그레이션 ${names.length}(0040 포함)`);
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

// ── 스크립트 브라우저(e2e-2a1.ts 그대로) ───────────────────────────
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
/** 승인 주소에서 시작해 화면이 묻는 대로 — 넘김 → (로그인 · 또는 6자리 다시) → (첫 기기 코드) → 허용 · 콜백 주소(찍지 않는다) */
async function walkApproval(jar: Jar, authUrl: string): Promise<{ steps: string[]; callback: string | null }> {
  const origin = new URL(authUrl).origin;
  const w = { steps: [] as string[], callback: null as string | null };
  let { text } = await bget(jar, authUrl);
  const bounce = text.match(/<meta http-equiv="refresh" content="0;url=([^"]+)">/);
  if (!bounce) return { ...w, steps: ['no_bounce'] };
  let url = origin + unesc(bounce[1]);
  for (let hop = 0; hop < 8; hop++) {
    let r: Response;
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
      path = '/approve/decide';
      form = { id, form_token: ft, decision: 'allow' };
    } else {
      w.steps.push(`unknown(${r.status})`);
      return w;
    }
    const res = await bpost(jar, origin + path, form, origin);
    if (path === '/approve/decide') {
      w.callback = res.r.status === 302 ? res.r.headers.get('location') : null;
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

// ── 실제 Claude Code(e2e-2a1.ts 그대로 · 제어 요청만 · 모델 0) ─────────
interface Cc {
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
  return { status, touch, control, kill: () => killTree(proc) };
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
/** needs-auth → mcp_authenticate → 진짜 승인 화면 → 콜백 → connected — 밟은 단계 */
async function login(c: Cc, jar: Jar, server: string): Promise<{ ok: boolean; steps: string }> {
  const s0 = await waitStatus(c, (s) => s !== 'pending', 45_000);
  if (s0 === 'connected') return { ok: true, steps: '이미 connected' };
  const auth = await c.control({ subtype: 'mcp_authenticate', serverName: server });
  const authUrl: string = auth?.response?.authUrl ?? '';
  if (!authUrl.startsWith(`${MCP_ORIGIN}/authorize?`)) return { ok: false, steps: `승인 주소 없음(${s0})` };
  const w = await walkApproval(jar, authUrl);
  if (w.callback) await (await fetch(w.callback)).text();
  const s1 = await waitStatus(c, (s) => s === 'connected', 30_000);
  return { ok: s1 === 'connected', steps: `${w.steps.join(' → ')} · ${s1}` };
}
/** Claude Code 가 그 설정 폴더에 둔 이 허브의 access(hubat_) — 꼴로만 고른다(값은 찍지 않는다) · 가장 늦게 끝나는 것 */
function ccAccess(configDir: string): string | null {
  const p = join(configDir, '.credentials.json');
  if (!existsSync(p)) return null;
  const found: Array<{ t: string; exp: number }> = [];
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    if (typeof r.accessToken === 'string' && r.accessToken.startsWith('hubat_')) found.push({ t: r.accessToken, exp: Number(r.expiresAt ?? 0) });
    for (const v of Object.values(r)) walk(v);
  };
  walk(JSON.parse(readFileSync(p, 'utf8')));
  found.sort((a, b) => b.exp - a.exp);
  return found[0]?.t ?? null;
}
function lanIp(): string | null {
  const all = Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  for (const re of [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./]) {
    const hit = all.find((a) => re.test(a));
    if (hit) return hit;
  }
  return null;
}

// ── MCP 를 직접(스크립트 꼴 — 세션 하나 재사용 · 끝에 DELETE) ─────────────
class Mcp {
  sid: string | null = null;
  private n = 0;
  constructor(
    private url: string,
    private headers: Record<string, string> = {},
  ) {}
  private async post(body: unknown): Promise<{ status: number; msg: any }> {
    const h: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...this.headers };
    if (this.sid) h['mcp-session-id'] = this.sid;
    const r = await fetch(this.url, { method: 'POST', headers: h, body: JSON.stringify(body) });
    if (!this.sid && r.status === 200) this.sid = r.headers.get('mcp-session-id');
    const t = (await r.text()).trim();
    let msg: any;
    try {
      msg = t.startsWith('{') ? JSON.parse(t) : JSON.parse(t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).pop() ?? 'null');
    } catch {
      msg = null;
    }
    return { status: r.status, msg };
  }
  async init(): Promise<number> {
    const r = await this.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e-2a2', version: '1' } } });
    if (r.status === 200 && this.sid) await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return r.status;
  }
  async call(name: string, args: Record<string, unknown> = {}): Promise<{ status: number; texts: string[]; json: any }> {
    const r = await this.post({ jsonrpc: '2.0', id: ++this.n, method: 'tools/call', params: { name, arguments: args } });
    const texts: string[] = (r.msg?.result?.content ?? []).map((c: any) => String(c?.text ?? ''));
    let json: any;
    try {
      json = JSON.parse(texts[0] ?? '');
    } catch {
      json = null;
    }
    return { status: r.status, texts, json };
  }
  async close(): Promise<void> {
    if (this.sid) await fetch(this.url, { method: 'DELETE', headers: { ...this.headers, 'mcp-session-id': this.sid } }).catch(() => {});
  }
}

// ── 셸(진짜 bash · 가짜 HOME) · DB(격리 DB 만) ───────────────────────
function bash(cmd: string, home: string): { code: number; out: string } {
  const { env: e0 } = claudeCodeEnv();
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(e0)) if (!/^HUB/.test(k)) env[k] = v;
  Object.assign(env, { HOME: posix(home), USERPROFILE: home, NODE_EXTRA_CA_CERTS: posix(CA), HUB: API });
  mkdirSync(home, { recursive: true });
  const r = spawnSync(BASH, ['-c', cmd], { cwd: OUT, env, encoding: 'utf8', timeout: 180_000, windowsHide: true });
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
/** 토큰 파일을 머리 파일로(명령 인자에 토큰을 안 싣는다) — run-on-machine.sh 와 같은 결 */
const withToken = (curlArgs: string) =>
  `printf 'Authorization: Bearer %s\\n' "$(cat "$HOME/.claude/hub-script-token")" | curl -sS --cacert "$NODE_EXTRA_CA_CERTS" -H @- -o /dev/null -w '%{http_code}' ${curlArgs}`;
function db<T>(sql: string, ...p: unknown[]): T[] {
  const d = new Database(join(OUT, 'hub.db'), { readonly: true, fileMustExist: true });
  try {
    return d.prepare(sql).all(...p) as T[];
  } finally {
    d.close();
  }
}
function dbWrite(sql: string, ...p: unknown[]): number {
  const path = join(OUT, 'hub.db');
  if (resolve(path).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  const d = new Database(path, { fileMustExist: true });
  try {
    return d.prepare(sql).run(...p).changes;
  } finally {
    d.close();
  }
}
/**
 * 비밀이 든 결과 폴더 항목 — 시험 계정(cred.json) · 키 폴더 · Claude Code 설정 폴더(cc-* · 격리 허브의 OAuth access · refresh) · 가짜 HOME
 * (home-* · 스크립트 토큰 파일). 남기는 것(조사용): DB(토큰은 sha256 · TOTP 는 지운 키 폴더의 키로 봉함) · 허브 로그 · Claude Code 디버그 로그
 * (토큰 꼴 0 — 11-14 남아 있던 결과 폴더로 셈) · 설정 json(머리 X-Hub-Auth 뿐) · results.json.
 */
const SECRET_ENTRIES = /^(cred\.json|keys|cc-.+|home-.+)$/;
/** 끝 정리(11-14 후속 ④) — 결과 폴더(OUT) 안의 비밀만 지운다 · 방금 내린 프로세스가 쥔 파일은 다시 시도 · 못 지운 이름을 돌려준다(확인 칸) · 던지지 않는다 */
function scrubSecrets(): string[] {
  if (!existsSync(OUT)) return [];
  for (const f of readdirSync(OUT).filter((n) => SECRET_ENTRIES.test(n))) {
    try {
      rmSync(join(OUT, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      // 남은 것은 아래에서 센다
    }
  }
  return readdirSync(OUT).filter((n) => SECRET_ENTRIES.test(n));
}
const TOKEN_SHAPE = /hub(at|rt|dev|st|sp)_[A-Za-z0-9_-]{12,}/g;
const shapes = (s: string) => (s.match(TOKEN_SHAPE) ?? []).length;
const blocks = (r: { texts: string[] }) => r.texts.length;

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const ccs: Cc[] = [];
  const outs: string[] = [];
  const jar = new Jar();
  const cfg = join(OUT, 'mcp-oauth.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { hube2e: { type: 'http', url: `${MCP_ORIGIN}/mcp`, headers: { 'X-Hub-Auth': 'oauth' } } } }));
  try {
    // 씨앗(시험 계정 · 키 폴더를 만든다)도 try 안 — 씨앗 · 계정 읽기가 실패해도 finally 가 지운다(11-14 후속 ④)
    seed();
    cred = JSON.parse(readFileSync(join(OUT, 'cred.json'), 'utf8'));
    check('격리 허브가 떴다(4151 /health · 로그인 모드 session)', await startHub());

    // ① 로그인 → issue_script_token → 받는 명령(진짜 bash · curl)
    const A = startCc('A', cfg, 'hube2e', join(OUT, 'cc-a'));
    ccs.push(A);
    const la = await login(A, jar, 'hube2e');
    check('① 실제 Claude Code A 로그인(진짜 승인 화면) = connected', la.ok, la.steps);
    const tokA = ccAccess(join(OUT, 'cc-a'));
    check('① A 설정 폴더에 이 허브의 access(꼴만 확인)', !!tokA);
    const sA = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${tokA}` });
    check('① 그 access 로 연 MCP 세션(= 그 머신의 Claude Code 세션) = 200', (await sA.init()) === 200);
    const it = await sA.call('issue_script_token', { from_agent_id: 'e2e-p-a', note: 'e2e-2a2' });
    const cmd: string = it.json?.pickup?.command ?? '';
    check('① issue_script_token → 받는 명령(받는 표만 · 스크립트 토큰 원문 0)', /hubsp_/.test(cmd) && !/hubst_/.test(it.texts.join('\n')), cmd ? '명령 받음' : `응답 ${it.json?.error ?? '?'}`);
    const homeA = join(OUT, 'home-a');
    const pk = bash(cmd, homeA);
    outs.push(pk.out);
    const tokFile = join(homeA, '.claude', 'hub-script-token');
    const st = existsSync(tokFile) ? readFileSync(tokFile, 'utf8').trim() : '';
    check('① 받는 명령 → ~/.claude/hub-script-token · "saved" · 출력에 토큰 꼴 0', pk.code === 0 && st.startsWith('hubst_') && /saved/.test(pk.out) && shapes(pk.out) === 0, `종료 ${pk.code}`);
    const mode = bash('stat -c %a "$HOME/.claude/hub-script-token"', homeA).out.trim();
    if (process.platform === 'win32') note(`① 파일 모드 = ${mode}(Windows Git Bash 는 NTFS 권한을 흉내만 — 0600 은 umask 077 명령 · 리눅스 · 맥에서 본다)`);
    else check('① 파일 0600', mode === '600', mode);
    check('① 같은 받는 명령 두 번째 = 거절(한 번)', bash(cmd, join(OUT, 'home-again')).code !== 0);

    // ② 그 파일로 MCP 를 직접(세션 재사용 · DELETE)
    const sS = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st}` });
    const s0 = await sS.init();
    const l1 = await sS.call('list_agents', {});
    const l2 = await sS.call('list_agents', {});
    await sS.close();
    const daily = db<{ kind: string; n: number }>('SELECT kind, SUM(sessions) n FROM mcp_auth_daily GROUP BY kind');
    check('② 스크립트 토큰 initialize 200 · 한 세션에 툴 둘 · DELETE → mcp_auth_daily script', s0 === 200 && l1.status === 200 && l2.status === 200 && daily.some((d) => d.kind === 'script' && d.n >= 1), daily.map((d) => `${d.kind}=${d.n}`).join(' '));

    // ③ 셸 쓰기 — 진짜 run-on-machine.sh + 네 경로 · 파일 없는 판
    const reg = await sA.call('register_agent', { workspace: 'e2e', project: 'p', laptop: 'a' });
    const jm = await sA.call('join_machine', { fingerprint: randomBytes(32).toString('hex'), name: 'e2e-box', from_agent_id: 'e2e-p-a' });
    check('③ 준비 — 에이전트 등록 · 머신 등록', reg.json?.agent_id === 'e2e-p-a' && !jm.json?.error, `등록 ${reg.json?.agent_id ?? reg.json?.error} · 머신 ${jm.json?.error ?? 'ok'}`);
    const script = await (await fetch(`${API}/scripts/run-on-machine.sh`)).text();
    writeFileSync(join(OUT, 'run-on-machine.sh'), script);
    const rom = bash(`bash "${posix(join(OUT, 'run-on-machine.sh'))}" e2e-p-a e2e-box exclusive 1 -- true`, homeA);
    outs.push(rom.out);
    check('③ run-on-machine.sh(토큰 파일 있음) = 종료 0 · 출력에 토큰 꼴 0', rom.code === 0 && shapes(rom.out) === 0, `종료 ${rom.code}`);
    const claimOut = bash(
      `printf 'Authorization: Bearer %s\\n' "$(cat "$HOME/.claude/hub-script-token")" | curl -sS --cacert "$NODE_EXTRA_CA_CERTS" -H @- -H 'content-type: application/json' -d '{"agentId":"e2e-p-a","mode":"exclusive","expectedMinutes":1}' ${API}/machines/e2e-box/claims`,
      homeA,
    ).out;
    const claimId = (claimOut.match(/"claimId"\s*:\s*"([^"]+)"/) ?? claimOut.match(/"id"\s*:\s*"(mc_[^"]+)"/))?.[1] ?? '';
    const ex = bash(withToken(`-H 'content-type: application/json' -d '{"agentId":"e2e-p-a"}' ${API}/machines/e2e-box/claims/${claimId}/extend`), homeA).out;
    const wt = bash(withToken(`"${API}/machines/e2e-box/wait?claim=${claimId}&known=held&position=0&timeout=1"`), homeA).out;
    const rl = bash(withToken(`-X DELETE "${API}/machines/e2e-box/claims/${claimId}?agentId=e2e-p-a"`), homeA).out;
    const shell = db<{ route: string; kind: string; n: number }>('SELECT route, kind, SUM(requests) n FROM shell_auth_daily GROUP BY route, kind');
    const scriptRoutes = new Set(shell.filter((r) => r.kind === 'script').map((r) => r.route));
    check('③ 네 경로(잡기 · 연장 · 대기 · 풀기)가 script 로 셈 · 응답은 그대로', ['claims', 'extend', 'wait', 'release'].every((r) => scriptRoutes.has(r)) && !!claimId,
      `잡기 ${claimId ? 'ok' : '없음'} · 연장 ${ex} · 대기 ${wt} · 풀기 ${rl} · ${shell.map((r) => `${r.route}/${r.kind}=${r.n}`).join(' ')}`);
    const homeN = join(OUT, 'home-none');
    const romN = bash(`bash "${posix(join(OUT, 'run-on-machine.sh'))}" e2e-p-a e2e-box exclusive 1 -- true`, homeN);
    const none = db<{ n: number }>("SELECT COALESCE(SUM(requests), 0) n FROM shell_auth_daily WHERE kind = 'none'")[0].n;
    check('③ 토큰 파일 없는 판 = 잡기 401 → 종료 4(명령은 안 돎 · 출력에 본문의 할 일) · none 으로 셈(2a-3)', romN.code === 4 && /\[401\]/.test(romN.out) && /issue_script_token/.test(romN.out) && none >= 1,
      `종료 ${romN.code} · none ${none}`);

    // ⑤ 두 설정 폴더(= 두 클라이언트) · 같은 에이전트 ID
    const B = startCc('B', cfg, 'hube2e', join(OUT, 'cc-b'));
    ccs.push(B);
    const lb = await login(B, jar, 'hube2e');
    check('⑤ 실제 Claude Code B(다른 설정 폴더 = 다른 클라이언트) 로그인 = connected', lb.ok, lb.steps);
    const sB = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-b'))}` });
    await sB.init();
    const SHARED = 'e2e-shared-x';
    // sA already works as e2e-p-a — one connection works as one agent (caller-check.ts refuseOtherAgent), so A opens another session for this ID
    const sAx = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${tokA}` });
    await sAx.init();
    const a1 = await sAx.call('read_messages', { agent_id: SHARED });
    const b1 = await sB.call('read_messages', { agent_id: SHARED });
    const two = () => db<{ n: number }>("SELECT COUNT(*) n FROM auth_events WHERE kind = 'agent_two_devices'")[0].n;
    check('⑤ 다른 클라이언트가 같은 ID → agent_two_devices 1 · 경고 줄 · 막지 않음', two() === 1 && /다른 기기가 24시간 안에 같이 쓴다/.test(hubLogs()) && a1.status === 200 && b1.status === 200, `기록 ${two()}`);
    // 알림이 생긴 뒤 A 의 첫 응답 = 아래 ⑦ 이 본다(이 호출이 실어 간다 — 11-07 첫 실행은 이 결과를 안 보고 다음 호출만 봐서 FAIL 로 셌다)
    const aNext = await sAx.call('read_messages', { agent_id: SHARED });
    const bNext = await sB.call('read_messages', { agent_id: SHARED });
    check('⑤ 겹친 동안 다시 = 0(기록 1 그대로)', two() === 1, `기록 ${two()}`);

    // ⑦ 알림 — 다른 가족의 세션에 한 번 · 스크립트 · 인증 없음 제외 · 확인
    const a2 = await sAx.call('list_agents', {});
    check('⑦ 알림(S1) — 다른 가족(A)의 다음 툴 응답에 둘째 덩어리 한 번 · 그다음엔 없음', blocks(aNext) === 2 && /\[허브 알림\]/.test(aNext.texts[1] ?? '') && blocks(a2) === 1, `블록 ${blocks(aNext)} → ${blocks(a2)}`);
    check('⑦ 알림을 일으킨 B 의 그 응답에 한 번(첫 덩어리 JSON 그대로) · B 의 다음 응답엔 없음', blocks(b1) === 2 && blocks(bNext) === 1 && (() => { try { JSON.parse(b1.texts[0]); return true; } catch { return false; } })(), `블록 ${blocks(b1)} → ${blocks(bNext)}`);
    const sS2 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st}` });
    await sS2.init();
    const sc = await sS2.call('list_agents', {});
    await sS2.close();
    const lan = lanIp();
    // 11-17 2a-3: 머리 없는 LAN 세션은 열리지 않는다(401) → ⑥ 몰아치기는 B 의 로그인(access)으로 LAN 주소에서(허브 PC 직접이 아닌 세션 · 키 = B 의 클라이언트 —
    //   B 는 아직 새 ID 를 등록하지 않았다) · 머리 없는 시도는 막힌 연결 알림을 연다(blocked_conn — 아래 개요 · 확인 칸이 그것까지 본다)
    const sN = new Mcp(`https://${lan}:${MCP_PORT}/mcp`);
    const nInit = lan ? await sN.init() : 0;
    const sL = new Mcp(`https://${lan}:${MCP_PORT}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-b'))}` });
    check('⑥ 준비 — LAN 주소로 로그인한 세션(B 의 access) = 200 · 머리 없는 세션 = 401(2a-3)', !!lan && (await sL.init()) === 200 && nInit === 401, lan ? `.${lan.split('.').pop()} · 머리 없음 ${nInit}` : 'LAN 주소 없음');
    check('⑦ 스크립트 세션엔 안 싣는다 · 인증 없는 세션은 열리지도 않는다(2a-3)', blocks(sc) === 1 && nInit === 401, `스크립트 ${blocks(sc)} · 머리 없음 ${nInit}`);
    const ov = await api(jar, '/auth/overview');
    const open = (ov.j?.notices ?? []).filter((n: any) => n.open);
    const twoOpen = open.filter((n: any) => n.kind === 'agent_two_devices');
    check('⑦ 대시보드 개요 notices[] — 열린 agent_two_devices 하나(그 밖 = 막힌 연결)', ov.status === 200 && twoOpen.length === 1 && open.every((n: any) => n.kind === 'agent_two_devices' || n.kind === 'blocked_conn'),
      `열린 ${open.length} · ${open.map((n: any) => n.kind).join(',')}`);
    const acks: number[] = [];
    for (const n of open) acks.push((await api(jar, `/auth/notices/${n.id}/ack`, 'POST', {})).status);
    const sB2 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-b'))}` });
    await sB2.init();
    const b2 = await sB2.call('list_agents', {});
    check('⑦ [확인](세션 + CSRF · TOTP 다시 없이) = 200 → 새 세션엔 더 안 싣는다', acks.length >= 1 && acks.every((s) => s === 200) && blocks(b2) === 1, `확인 ${acks.join('/')} · 블록 ${blocks(b2)}`);

    // ⑥ LAN 주소에서 register_agent 몰아치기
    const regs: Array<{ status: number; json: any }> = [];
    for (let i = 1; i <= 11; i++) regs.push(await sL.call('register_agent', { workspace: 'e2e-flood', project: 'p', laptop: `l${i}` }));
    const last = regs[10];
    check(
      '⑥ 새 ID 10 = 통과 · 11번째 = 툴 오류 register_rate_limited(retry_after_s · HTTP 200 — 401 아님)',
      regs.slice(0, 10).every((r) => !r.json?.error) && last.status === 200 && last.json?.error === 'register_rate_limited' && typeof last.json?.retry_after_s === 'number',
      `11번째 ${last.status} ${last.json?.error ?? 'ok'} · retry ${last.json?.retry_after_s}`,
    );
    check('⑥ 경고 줄 agents.register_limited', /code=agents\.register_limited/.test(hubLogs()));
    await sL.close();

    // ⑤′ 같은 클라이언트 다시 로그인(회수 → 새 가족) = 0
    const famA = db<{ id: string }>("SELECT f.id FROM oauth_families f WHERE f.ended_at IS NULL ORDER BY f.started_at LIMIT 1")[0]?.id ?? '';
    const stepCode = await freshTotp();
    const su = await api(jar, '/auth/step-up', 'POST', { code: stepCode });
    const rv = await api(jar, `/auth/families/${encodeURIComponent(famA)}/revoke`, 'POST', {});
    check('⑤′ 준비 — A 의 로그인 회수(TOTP 다시) = 200', su.status === 200 && rv.status === 200, `step-up ${su.status} · 회수 ${rv.status}`);
    const stA = await waitStatus(A, (s) => s !== 'connected', 15_000).then(async (s) => (s === 'connected' ? A.touch() : s));
    const la2 = await login(A, jar, 'hube2e');
    check('⑤′ A 다시 로그인(같은 설정 폴더 = 같은 클라이언트 · 새 가족) = connected', la2.ok, `${stA} → ${la2.steps}`);
    const sA2 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-a'))}` });
    await sA2.init();
    await sA2.call('read_messages', { agent_id: SHARED });
    check('⑤′ 같은 클라이언트의 새 가족 = 경고 0(기록 1 그대로)', two() === 1, `기록 ${two()}`);

    // ⑧ 머리 없는 머신 = needs-auth(2a-3) · 재기동 중 · 뒤 401 0(로그인한 쪽)
    const plainCfg = join(OUT, 'mcp-plain.json');
    writeFileSync(plainCfg, JSON.stringify({ mcpServers: { hubplain: { type: 'http', url: `${MCP_ORIGIN}/mcp` } } }));
    const P = startCc('P', plainCfg, 'hubplain', join(OUT, 'cc-plain'));
    ccs.push(P);
    check('⑧ 머리 없는 Claude Code = needs-auth(2a-3 — 401 · 로그인을 묻는다)', (await waitStatus(P, (s) => s !== 'pending', 45_000)) === 'needs-auth');
    P.kill();
    const it2 = await sA2.call('issue_script_token', { from_agent_id: 'e2e-p-a', note: 'e2e-2a2-after-relogin' });
    const homeA2 = join(OUT, 'home-a2');
    const pk2 = bash(String(it2.json?.pickup?.command ?? 'false'), homeA2);
    const st2 = existsSync(join(homeA2, '.claude', 'hub-script-token')) ? readFileSync(join(homeA2, '.claude', 'hub-script-token'), 'utf8').trim() : '';
    check('⑧ 준비 — 새 가족에서 스크립트 토큰 다시 받기', pk2.code === 0 && st2.startsWith('hubst_'), `종료 ${pk2.code}`);
    await stopHub();
    check('⑧ 허브가 다시 떴다(같은 DB · 같은 키 폴더)', await startHub());
    const sS3 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st2}` });
    const s3 = await sS3.init();
    await sS3.close();
    const bb = await touchUntil(B, 'connected', 40_000);
    const r401 = (hubLog(2).match(/MCP 거절 401/g) ?? []).length;
    check('⑧ 재기동 뒤 스크립트 토큰 initialize 200 · B = connected · 둘째 허브 로그 401 0', s3 === 200 && bb === 'connected' && r401 === 0, `스크립트 ${s3} · B ${bb} · 401 ${r401}`);

    // ④ 가족 끝(흉내) → /mcp 401 · 셸 쓰기 그대로(invalid) · 파일 주소 거절 · 끝 알림
    const sA3 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-a'))}` });
    await sA3.init();
    const up = await sA3.call('request_file_upload', { workspace: 'e2e', name: 'e2e.txt', scope: 'workspace', from_agent_id: 'e2e-p-a' });
    const uploadUrl: string = up.json?.upload_url ?? '';
    const fam2 = db<{ id: string }>('SELECT id FROM oauth_families WHERE ended_at IS NULL AND client_id = (SELECT client_id FROM oauth_families WHERE id = ?) ORDER BY started_at DESC LIMIT 1', famA)[0]?.id ?? '';
    const ended = dbWrite('UPDATE oauth_families SET absolute_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), fam2);
    check('④ 준비 — 파일 올리기 주소(그 로그인에 묶임) · 가족 끝을 흉내(absolute_at = 1초 전 · 격리 DB)', !!uploadUrl && ended === 1, uploadUrl ? '주소 받음' : `응답 ${up.json?.error ?? '?'}`);
    const sS4 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st2}` });
    const s4 = await sS4.init();
    const shBefore = db<{ n: number }>("SELECT COALESCE(SUM(requests), 0) n FROM shell_auth_daily WHERE kind = 'invalid'")[0].n;
    const shCode = bash(withToken(`-H 'content-type: application/json' -d '{"agentId":"e2e-p-a","mode":"exclusive","expectedMinutes":1}' ${API}/machines/e2e-box/claims`), homeA2).out.trim();
    const shAfter = db<{ n: number }>("SELECT COALESCE(SUM(requests), 0) n FROM shell_auth_daily WHERE kind = 'invalid'")[0].n;
    check('④ 끝난 가족의 스크립트 토큰 → /mcp 401', s4 === 401, `initialize ${s4}`);
    check('④ 셸 쓰기도 401(2a-3 — invalid_token) · invalid 로 셈', shCode === '401' && shAfter === shBefore + 1, `HTTP ${shCode} · invalid ${shBefore} → ${shAfter}`);
    const put = await fetch(uploadUrl, { method: 'PUT', body: 'hello' }).catch(() => null);
    const putBody = put ? await put.text() : '';
    check('④ 끝난 로그인이 받은 파일 올리기 주소 = 410(만료와 같은 응답) · 까닭은 로그에만', put?.status === 410 && !/login_ended/.test(putBody) && /upload refused: .*login_ended/.test(hubLogs()), `HTTP ${put?.status}`);
    const sB3 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ccAccess(join(OUT, 'cc-b'))}` });
    await sB3.init();
    // The ended party has no session left, and another device's session would only be confused — login_ended stays on the dashboard (notices.ts DELIVER_RULE)
    const endOpen = await waitFor(
      async () => db<{ n: number }>("SELECT COUNT(*) n FROM hub_notices WHERE kind = 'login_ended' AND resolved_at IS NULL")[0].n === 1,
      15_000,
      500,
    );
    const b3 = await sB3.call('list_agents', {});
    check('④ 쓸기가 login_ended 를 연다(경고판) · 다른 기기(B)의 세션에는 안 싣는다', endOpen && !b3.texts.some((t) => /허브 로그인이 .* 끝났습니다/.test(t)), `블록 ${blocks(b3)}`);
    await sS4.close();
    await sA3.close();
    await sB3.close();
    await sB2.close();
    await sB.close();
    await sA.close();
    await sAx.close();
    await sA2.close();

    // 비밀 — 허브 로그 · 셸 출력에 토큰 꼴 0
    const logs = hubLogs();
    check('비밀 — 허브 로그에 토큰 · 받는 표 꼴 0', shapes(logs) === 0, `${shapes(logs)}`);
    check('비밀 — 셸 출력(받는 명령 · run-on-machine.sh)에 토큰 꼴 0', outs.every((o) => shapes(o) === 0));
  } finally {
    for (const c of ccs) c.kill();
    await stopHub();
    // 비밀이 든 것 — 성공 · 실패 어느 길이든(11-14 후속 ④ — 옛 판은 다음 실행까지 결과 폴더에 남겼다)
    const left = scrubSecrets();
    check('위생 — 시험 계정 · 키 폴더 · 토큰 파일(Claude Code 설정 폴더 · 가짜 HOME)을 지웠다', left.length === 0, left.join(', '));
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 2));
    console.log(`\n${pass}/${results.length} PASS · ${Math.round((Date.now() - t0) / 1000)}초 · 결과 = ${join(OUT, 'results.json')}`);
    process.exitCode = pass === results.length ? 0 : 1;
  }
}

void main();
