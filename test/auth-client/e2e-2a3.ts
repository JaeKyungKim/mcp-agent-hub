// 2a-3 실행 시험(리포트 #2484 05 · 05b · PLAN ⑧ — 강제 · 401 안내 · 막힌 연결 알림) — 격리 허브(4150 · 4151 · 빈 DB · 허브 인증서 · 로그인 모드 session ·
// 계정 1 · 라이브 무관) + 실제 Claude Code(헤드리스 · 모델 0 · **설정에 X-Hub-Auth 없음**) + 진짜 bash · curl · run-on-machine.sh.
// e2e-2a2.ts 의 조각(허브 · 씨앗 · 스크립트 브라우저 · Claude Code 제어 · MCP · 셸 · DB · 끝 정리)을 바이트 그대로 옮겨 왔다(main 만 새로).
// 차례: ① 머리 없는 /mcp = 401 · 머리 · 본문 · 막힌 연결 알림 하나 ② 머리 없는 Claude Code = needs-auth → 승인 → connected · 툴 목록 = /health
//   ⑦ 알림이 로그인한 세션의 첫 툴 응답에 한 번 ③ 스크립트 토큰 /mcp · 셸 통과 · 토큰 없는 감싸기 = 401 종료 4 · 막힌 셸 알림 ⑤ 기기 토큰 ⑥ 운영 토큰
//   ⑫ S1 재기(보고만 — 같은 에이전트 ID 를 cli 꼴 · app 꼴 두 등록이 쓰면) ⑧ 재기동 뒤 로그인한 쪽 401 0 · 비밀 · 위생.
// ⛔ 라이브(4000/4001 · hub.db · 사용자 ~/.claude)는 안 건드린다 — 결과 폴더 results/e2e-2a3/(gitignore) · 가짜 HOME · CLAUDE_CONFIG_DIR 따로.
// ⛔ 비밀(비밀번호 · 6자리 · 첫 기기 코드 · 토큰 · 받는 표 · 콜백 주소)은 찍지 않는다 — 끝에 허브 로그 · 출력에 토큰 꼴이 0 인지 센다 · 끝에 지운다(scrubSecrets).
// npm test 밖(무겁다 · 실행은 메인 "돌려" 뒤): NODE_EXTRA_CA_CERTS=<허브 CA> npx tsx test/auth-client/e2e-2a3.ts(인증서 = HUB_E2E_TLS_DIR › 저장소 옆 mcphub-tls)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { claudeCodeEnv } from '../reconnect/drivers';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'e2e-2a3');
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
    const r = await this.post({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e-2a3', version: '1' } } });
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
function db<T>(sql: string, ...p: unknown[]): T[] {
  const d = new Database(join(OUT, 'hub.db'), { readonly: true, fileMustExist: true });
  try {
    return d.prepare(sql).all(...p) as T[];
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

/** 머리 없는 /mcp 한 번(fetch 꼴 — 스크립트) — 상태 · WWW-Authenticate · 본문 */
async function bare(method: string, clientName: string | null): Promise<{ status: number; www: string; body: any }> {
  const init = clientName
    ? JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: clientName, version: '1' } } })
    : undefined;
  const r = await fetch(`${MCP_ORIGIN}/mcp`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: method === 'POST' ? init : undefined,
  });
  let body: any;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status, www: r.headers.get('www-authenticate') ?? '', body };
}
const b64url = (b: Buffer) => b.toString('base64url');

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const ccs: Cc[] = [];
  const outs: string[] = [];
  const jar = new Jar();
  // 머리 없는 설정(2a-3 의 주인공 — X-Hub-Auth 없이)
  const plainCfg = join(OUT, 'mcp-plain.json');
  writeFileSync(plainCfg, JSON.stringify({ mcpServers: { hubplain: { type: 'http', url: `${MCP_ORIGIN}/mcp` } } }));
  try {
    // 씨앗(시험 계정 · 키 폴더를 만든다)도 try 안 — 씨앗 · 계정 읽기가 실패해도 finally 가 지운다(e2e-2a2 와 같다)
    seed();
    cred = JSON.parse(readFileSync(join(OUT, 'cred.json'), 'utf8'));
    check('격리 허브가 떴다(4151 /health · 로그인 모드 session · 계정 1)', await startHub());
    // 4001 /health 의 tools = 툴 수(4000 /health 는 목록 + toolCount) · 허브 PC 직접이라 전체
    const health = (await (await fetch(`${API}/health`)).json()) as { tools?: unknown };
    const toolCount = typeof health.tools === 'number' ? health.tools : -1;

    // ① 머리 없는 /mcp(스크립트 꼴) = 401 · 머리 = X-Hub-Auth 길과 같다 · 본문 = 할 일 · 막힌 연결 알림 = 하나(되풀이해도)
    const want = `Bearer resource_metadata="${MCP_ORIGIN}/.well-known/oauth-protected-resource/mcp"`;
    const p1 = await bare('POST', 'e2e-headless');
    const g1 = await bare('GET', null);
    const d1 = await bare('DELETE', null);
    check('① 머리 없는 POST · GET · DELETE /mcp = 401 · WWW-Authenticate = 보호 자원 메타(error 코드 없음)', [p1, g1, d1].every((x) => x.status === 401 && x.www === want), `${p1.status}/${g1.status}/${d1.status} · ${p1.www}`);
    check('① 본문 = login_required + 할 일(/mcp → 이 허브 · 인증 · --check · --pair · issue_script_token · 사람에게 · --oauth 단계 없음 — 11-18 08) + error_uri(/help/login)',
      p1.body?.error === 'login_required' && ['/mcp → 이 허브', '인증', '--check', '--pair', 'issue_script_token', '사람에게'].every((w) => String(p1.body?.error_description ?? '').includes(w)) && !String(p1.body?.error_description ?? '').includes('--oauth') && p1.body?.error_uri === `https://localhost:${API_PORT}/help/login`,
      String(p1.body?.error_uri ?? '없음'));
    for (let i = 0; i < 20; i++) await bare('POST', 'e2e-headless');
    const blocked = () => db<{ target_ref: string; severity: string; resolved_at: string | null }>("SELECT target_ref, severity, resolved_at FROM hub_notices WHERE kind = 'blocked_conn'");
    const mine = blocked().filter((r) => r.target_ref.endsWith(' e2e-headless'));
    check('① 막힌 연결 알림 = (주소 · e2e-headless) 한 줄 · high — 401 ×23 이어도', mine.length === 1 && mine[0].severity === 'high', `줄 ${mine.length}`);
    const none0 = db<{ n: number }>("SELECT COALESCE(SUM(sessions), 0) n FROM mcp_auth_daily WHERE kind = 'none'")[0].n;
    check('① 인증 없는 세션 0(막힌 것은 세션이 안 된다)', none0 === 0, `none ${none0}`);

    // ② 머리 없는 실제 Claude Code = needs-auth → 진짜 승인 화면 → connected · 그 로그인의 access 로 툴 목록 = /health
    const P = startCc('P', plainCfg, 'hubplain', join(OUT, 'cc-plain'));
    ccs.push(P);
    const ps = await waitStatus(P, (s) => s !== 'pending', 45_000);
    check('② 머리 없는 Claude Code = needs-auth(401 → 로그인을 묻는다 · X-Hub-Auth 없이)', ps === 'needs-auth', `status=${ps}`);
    const lp = await login(P, jar, 'hubplain');
    check('② mcp_authenticate → 진짜 승인 화면(로그인 · 첫 기기 코드 · 허용) → connected', lp.ok, lp.steps);
    const tokP = ccAccess(join(OUT, 'cc-plain'));
    const sP = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${tokP}` });
    check('② 그 access 로 연 MCP 세션 = 200', (await sP.init()) === 200);
    const listed = await (async () => {
      const r = await fetch(`${MCP_ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tokP}`, 'mcp-session-id': sP.sid ?? '' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 900, method: 'tools/list', params: {} }),
      });
      const t = (await r.text()).trim();
      const line = t.startsWith('{') ? t : (t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).pop() ?? 'null');
      return ((JSON.parse(line) as any)?.result?.tools ?? []).length as number;
    })();
    check('② tools/list = /health 의 툴 수', listed === toolCount && toolCount > 0, `${listed} / ${toolCount}`);
    const resolvedCc = blocked().filter((r) => !r.target_ref.endsWith(' e2e-headless'));
    note(`② Claude Code 가 머리 없이 처음 붙을 때의 막힌 연결 줄 ${resolvedCc.length} · 풀림 ${resolvedCc.filter((r) => r.resolved_at).length}(로그인해 붙으면 풀린다)`);

    // ⑦ 막힌 연결 알림이 로그인한 세션의 툴 응답 둘째 덩어리에 한 번(그 순간 받을 세션이 없었다 — 메인 ②)
    const reg = await sP.call('register_agent', { workspace: 'e2e', project: 'p', laptop: 'a' });
    const sawBlocked = reg.texts.length === 2 && /e2e-headless/.test(reg.texts[1] ?? '') && /막혔|막힌/.test(reg.texts[1] ?? '');
    check('⑦ 막힌 연결 알림 → 로그인한 세션(P)의 첫 툴 응답 둘째 덩어리에(그때 로그인 세션 0 이었다) · 첫 덩어리 JSON 그대로', sawBlocked && reg.json?.agent_id === 'e2e-p-a', `덩어리 ${reg.texts.length}`);
    const again = await sP.call('list_agents', {});
    check('⑦ 같은 세션 두 번째 응답엔 없다(세션당 한 번)', !(again.texts[1] ?? '').includes('e2e-headless'));

    // ③ 스크립트 토큰 — 받기 → /mcp 200 · 그 세션엔 허브 알림이 안 실린다 · 셸 쓰기 통과 · 토큰 없는 감싸기 = 401 로 멈춤
    const it = await sP.call('issue_script_token', { from_agent_id: 'e2e-p-a', note: 'e2e-2a3' });
    const homeS = join(OUT, 'home-s');
    const pk = bash(String(it.json?.pickup?.command ?? 'false'), homeS);
    outs.push(pk.out);
    const st = existsSync(join(homeS, '.claude', 'hub-script-token')) ? readFileSync(join(homeS, '.claude', 'hub-script-token'), 'utf8').trim() : '';
    check('③ issue_script_token → 받는 명령 → ~/.claude/hub-script-token', pk.code === 0 && st.startsWith('hubst_'), `종료 ${pk.code}`);
    const sS = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st}` });
    const s0 = await sS.init();
    const sl = await sS.call('list_agents', {});
    check('③ 스크립트 토큰 /mcp = 200 · 그 세션엔 허브 알림이 안 실린다(Q7)', s0 === 200 && sl.status === 200 && sl.texts.length === 1, `init ${s0} · 덩어리 ${sl.texts.length}`);
    await sS.close();
    const jm = await sP.call('join_machine', { fingerprint: randomBytes(32).toString('hex'), name: 'e2e-box', from_agent_id: 'e2e-p-a' });
    check('③ 준비 — 머신 등록', !jm.json?.error, jm.json?.error ?? 'ok');
    const script = await (await fetch(`${API}/scripts/run-on-machine.sh`)).text();
    writeFileSync(join(OUT, 'run-on-machine.sh'), script);
    const rom = bash(`bash "${posix(join(OUT, 'run-on-machine.sh'))}" e2e-p-a e2e-box exclusive 1 -- true`, homeS);
    outs.push(rom.out);
    check('③ run-on-machine.sh(토큰 파일 있음) = 종료 0', rom.code === 0 && shapes(rom.out) === 0, `종료 ${rom.code}`);
    const homeN = join(OUT, 'home-none');
    const romN = bash(`bash "${posix(join(OUT, 'run-on-machine.sh'))}" e2e-p-a e2e-box exclusive 1 -- true`, homeN);
    outs.push(romN.out);
    check('③ 토큰 파일 없는 run-on-machine.sh = 잡기 401 → 종료 4 · 출력에 본문의 할 일(명령은 안 돎)', romN.code === 4 && /\[401\]/.test(romN.out) && /issue_script_token/.test(romN.out), `종료 ${romN.code}`);
    const curlNone = bash(`curl -sS --cacert "$NODE_EXTRA_CA_CERTS" -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"agentId":"e2e-p-a","mode":"exclusive"}' ${API}/machines/e2e-box/claims`, homeN).out.trim();
    check('③ 머리 없는 curl 잡기 = 401', curlNone === '401', curlNone);
    const shellRows = blocked().filter((r) => / curl\//.test(r.target_ref));
    check('③ 막힌 셸 쓰기도 알림(주소 · curl UA 한 줄)', shellRows.length === 1, `줄 ${shellRows.length}`);

    // ⑤ 기기 토큰(짝짓기 길은 e2e-2a1 — 여기선 격리 DB 에 바로 · LAN 주소에 묶음)
    const lan = lanIp();
    if (lan) {
      const homeD = join(OUT, 'home-dev');
      const devFile = join(homeD, '.claude', 'mcphub-device-token');
      const mk = spawnSync(process.execPath, ['--import', 'tsx', join(__dirname, 'e2e-2a3-device.ts'), devFile, lan], { cwd: REPO, env: hubEnv(), encoding: 'utf8' });
      const dev = existsSync(devFile) ? readFileSync(devFile, 'utf8').trim() : '';
      check('⑤ 준비 — 기기 토큰(LAN 주소에 묶음)', mk.status === 0 && dev.startsWith('hubdev_'), (mk.stdout ?? '').trim() || (mk.stderr ?? '').slice(0, 200));
      const sD = new Mcp(`https://${lan}:${MCP_PORT}/mcp`, { authorization: `Bearer ${dev}` });
      const dInit = await sD.init();
      await sD.close();
      const dShell = bash(`printf 'Authorization: Bearer %s\\n' "$(cat "$HOME/.claude/mcphub-device-token")" | curl -sS --cacert "$NODE_EXTRA_CA_CERTS" -H @- -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"agentId":"e2e-p-a","mode":"exclusive"}' https://${lan}:${API_PORT}/machines/e2e-box/claims`, homeD).out.trim();
      check('⑤ 기기 토큰 — /mcp 200 · 셸 잡기 401 아님(묶인 주소에서)', dInit === 200 && dShell !== '401', `init ${dInit} · 잡기 ${dShell}`);
      const dLoop = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${dev}` });
      check('⑤ 묶인 주소 밖(루프백)에서 같은 기기 토큰 = 401', (await dLoop.init()) === 401);
    } else note('⑤ LAN 주소가 없어 기기 토큰 칸을 건너뛴다');

    // ⑥ 운영 토큰(허브 PC 직접) — /mcp 200 · 이미지 올리기 401 아님 · LAN 주소에서는 401
    const ops = readFileSync(join(OUT, 'keys', 'ops-token.txt'), 'utf8').trim();
    const sO = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ops}` });
    const oInit = await sO.init();
    await sO.close();
    const img = await fetch(`${API}/images`, { method: 'POST', headers: { 'x-hub-ops-token': ops, 'content-type': 'image/png' }, body: '' });
    check('⑥ 운영 토큰(루프백) — /mcp 200 · POST /images 401 아님(빈 본문 400)', oInit === 200 && img.status !== 401, `init ${oInit} · images ${img.status}`);
    if (lan) {
      const oLan = new Mcp(`https://${lan}:${MCP_PORT}/mcp`, { authorization: `Bearer ${ops}` });
      const imgLan = await fetch(`https://${lan}:${API_PORT}/images`, { method: 'POST', headers: { 'x-hub-ops-token': ops, 'content-type': 'image/png' }, body: '' });
      check('⑥ 운영 토큰을 LAN 주소로 = /mcp 401 · 이미지 401(허브 PC 직접만)', (await oLan.init()) === 401 && imgLan.status === 401, `images ${imgLan.status}`);
    }

    // ⑫ S1 재기 — 같은 에이전트 ID 를 다른 OAuth 클라이언트(app 꼴 · claude:// 콜백 = 데스크톱 앱 Code 탭)가 쓰면 "두 기기" 알림이 나나(결과만 적는다 · 실패로 세지 않음)
    try {
      const regApp = await fetch(`${MCP_ORIGIN}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: 'Claude Code (hubplain)', redirect_uris: ['claude://callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
      });
      const appId = ((await regApp.json()) as any)?.client_id ?? '';
      const verifier = b64url(randomBytes(32));
      const challenge = b64url(createHash('sha256').update(verifier).digest());
      const q = new URLSearchParams({ response_type: 'code', client_id: appId, redirect_uri: 'claude://callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'e2e', resource: `${MCP_ORIGIN}/mcp` });
      const w = await walkApproval(jar, `${MCP_ORIGIN}/authorize?${q}`);
      const code = w.callback ? new URL(w.callback).searchParams.get('code') : null;
      const tk = code
        ? await fetch(`${MCP_ORIGIN}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'claude://callback', client_id: appId, code_verifier: verifier, resource: `${MCP_ORIGIN}/mcp` }).toString(),
          })
        : null;
      const appTok = tk ? (((await tk.json()) as any)?.access_token ?? '') : '';
      const sApp = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${appTok}` });
      const aInit = await sApp.init();
      await sApp.call('list_context', { workspace: 'e2e', from_agent_id: 'e2e-p-a' });
      await sApp.close();
      const kinds = db<{ kind: string }>("SELECT kind FROM oauth_clients ORDER BY created_at").map((r) => r.kind).join(',');
      const two = db<{ n: number }>("SELECT COUNT(*) n FROM hub_notices WHERE kind = 'agent_two_devices'")[0].n;
      note(`⑫ S1 재기(보고만) — 클라이언트 꼴 ${kinds} · app 꼴 로그인 ${w.steps.join(' → ')} · init ${aInit} · 같은 에이전트 ID 를 cli 꼴(P) · app 꼴이 썼을 때 agent_two_devices 알림 ${two}(${two > 0 ? '난다' : '안 난다'})`);
    } catch (e) {
      note(`⑫ S1 재기를 못 했다(실패로 세지 않음): ${e instanceof Error ? e.message : String(e)}`);
    }

    // ⑧ 재기동 — 로그인한 쪽(OAuth · 스크립트 · 운영)은 다시 붙고 둘째 허브 로그에 그들의 401 0 · 머리 없는 것만 401
    await stopHub();
    check('⑧ 허브가 다시 떴다(같은 DB · 같은 키 폴더)', await startHub());
    const ops2 = readFileSync(join(OUT, 'keys', 'ops-token.txt'), 'utf8').trim();
    const sS2 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${st}` });
    const sO2 = new Mcp(`${MCP_ORIGIN}/mcp`, { authorization: `Bearer ${ops2}` });
    const re = [await sS2.init(), await sO2.init()];
    await sS2.close();
    await sO2.close();
    const pc = await touchUntil(P, 'connected', 40_000);
    const log2 = hubLog(2);
    const r401 = (log2.match(/MCP 거절 401 사유=(?!no_login)/g) ?? []).length;
    check('⑧ 재기동 뒤 스크립트 · 운영 토큰 initialize 200 · Claude Code P = connected · 둘째 허브 로그의 로그인한 쪽 401 0', re.every((x) => x === 200) && pc === 'connected' && r401 === 0, `${re.join('/')} · P ${pc} · 401 ${r401}`);
    await sP.close();

    // 비밀 — 허브 로그 · 셸 출력에 토큰 꼴 0
    const logs = hubLogs();
    check('비밀 — 허브 로그에 토큰 · 받는 표 꼴 0', shapes(logs) === 0, `${shapes(logs)}`);
    check('비밀 — 셸 출력(받는 명령 · run-on-machine.sh)에 토큰 꼴 0', outs.every((o) => shapes(o) === 0));
  } finally {
    for (const c of ccs) c.kill();
    await stopHub();
    // 비밀이 든 것 — 성공 · 실패 어느 길이든(e2e-2a2 와 같다)
    const left = scrubSecrets();
    check('위생 — 시험 계정 · 키 폴더 · 토큰 파일(Claude Code 설정 폴더 · 가짜 HOME)을 지웠다', left.length === 0, left.join(', '));
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results }, null, 2));
    console.log(`\n${pass}/${results.length} PASS · ${Math.round((Date.now() - t0) / 1000)}초 · 결과 = ${join(OUT, 'results.json')}`);
    process.exitCode = pass === results.length ? 0 : 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
