// K6 실행 시험(2a-1 남은 칸 · 설계 docs/DESIGN-auth-2a-1.md 11 절 ③) — 데스크톱 앱의 채팅 · 로컬 에이전트 모드가 허브에 붙는 다리
// mcp-remote(데스크톱 앱이 오늘 쓰는 판 · npx 캐시에서 경로로 못박음)를 MCP 로그인으로 옮길 수 있나 · 옮기면 사람이 무엇을 겪나.
// 격리 허브(4150 · 4151 · 빈 DB · 허브 인증서 · 라이브 무관) + 진짜 mcp-remote(설정 폴더 따로 = MCP_REMOTE_CONFIG_DIR) + 스크립트 브라우저
// (e2e-2a1 의 승인 화면 걷기). 브라우저 열기는 k6-no-browser.cjs 가 막는다 — 소유자 PC 브라우저가 안 뜨고, 막은 횟수 = 실제로 뜰 횟수.
// 차례: ① 머리 없음 = 2a-3(11-17) 부터 401 → 머리 없이도 로그인을 연다 ② 머리 X-Hub-Auth: oauth → 401 → 승인 주소 → 로그인 · 허용 → 툴 · oauth 로 셈
//   ③ 두 번째 mcp-remote(같은 설정 폴더 = 채팅 + 로컬 에이전트 모드) = 로그인 없이 · 같은 가족
//   ④ access 끝(흉내) → 두 프로세스 동시 툴 → 갱신 · 가족 그대로 · 재사용 0 ⑤ 허브 재기동 → 다시 붙나 · 401 0
//   ⑥ 가족 끝(흉내 = 하루 끝) → 무엇을 하나(새 승인 주소 · 브라우저 열기) → 다시 로그인 → 툴 · 두 번째는 로그인 없이
//   ⑧ 사람이 없을 때(아무도 승인 안 함) → 툴 · 프로세스 · 탭 수 → 돌아와 승인 ⑦ 대시보드 표시
//   ⑨ 쉬어서 끝 · 툴 호출 없이(11-13 06:18 · 11-14 08:55 허브 PC 의 실제 꼴) → 저절로 뜬 탭 · 그 콜백 자리 · 툴 한 번으로 회복 · 위생
// ⛔ 라이브(4000/4001 · hub.db · 사용자 ~/.mcp-auth · 데스크톱 앱 설정)는 안 건드린다 — 결과 폴더 results/e2e-k6/(gitignore).
// ⛔ 비밀(비밀번호 · 6자리 · 첫 기기 코드 · 토큰 · 승인 주소 · 콜백 주소)은 찍지 않는다 — 끝에 허브 로그 · mcp-remote 출력의 토큰 꼴을 센다.
//   npx tsx test/auth-client/e2e-k6.ts                 (인증서 = 그때 만든 시험 인증서 · test/tls-fixture.ts)
//   K6_ONLY=9 npx tsx test/auth-client/e2e-k6.ts       (② 첫 로그인 뒤 ⑨ 만 · 약 2분)
//   HUB_E2E_TLS_DIR=<인증서 폴더> NODE_EXTRA_CA_CERTS=<그 폴더>/ca.pem npx tsx …   (다른 인증서 · 읽기만)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { findMcpRemote } from '../reconnect/drivers';
import { fixtureTlsDir } from '../tls-fixture';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'e2e-k6');
// 인증서 = HUB_E2E_TLS_DIR › 그때 만든 시험 인증서(e2e-f2 와 같은 길) — 11-14 옛 고정 자리 join(REPO, '..', 'mcphub-tls') 는
// 저장소 안 worktree(.claude/worktrees/…)에서 빗나갔다 · 시험 인증서면 라이브 인증서 폴더를 읽지도 않는다
const OWN_TLS = !process.env.HUB_E2E_TLS_DIR;
const TLS_DIR = process.env.HUB_E2E_TLS_DIR ?? fixtureTlsDir();
const CA = join(TLS_DIR, 'ca.pem');
const PRELOAD = join(__dirname, 'k6-no-browser.cjs');
/** K6_ONLY=9 — ② 첫 로그인 뒤 ⑨ 만(①③④⑤⑥⑦⑧ 건너뜀) · 없으면 전부 */
const ONLY = process.env.K6_ONLY ?? '';
const OPENER_LOG = join(OUT, 'opener.log');
// 기본 = 허브 PC 데스크톱 앱 설정이 못박은 판(11-10 `mcp-remote@0.16.5` · 11-07 시험은 0.16.1) — 설정의 판을 바꾸면 여기도
const REMOTE_VERSION = process.env.K6_MCP_REMOTE_VERSION ?? '0.16.5';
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
async function waitFor(pred: () => boolean | Promise<boolean>, ms: number, every = 300): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(every);
  }
  return !!(await pred());
}

if (OWN_TLS) {
  // 그때 만든 CA — NODE_EXTRA_CA_CERTS 는 기동 때만 읽히므로 이 프로세스의 fetch 에는 기본 CA 목록에 더하고(Node 24.5+) ·
  // 자식(격리 허브 · mcp-remote)에는 환경으로 준다
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(CA, 'utf8')]);
  process.env.NODE_EXTRA_CA_CERTS = CA;
} else if (!process.env.NODE_EXTRA_CA_CERTS)
  throw new Error('HUB_E2E_TLS_DIR 를 주면 NODE_EXTRA_CA_CERTS=<그 폴더의 ca.pem> 도 준다(이 프로세스의 fetch 가 격리 허브를 믿게)');
if (!existsSync(join(TLS_DIR, 'hub.pem'))) throw new Error(`인증서 폴더가 없다: ${TLS_DIR}`);
const REMOTE = findMcpRemote(REMOTE_VERSION);
if (!REMOTE) throw new Error(`mcp-remote ${REMOTE_VERSION} 이 npx 캐시에 없다(MCP_REMOTE_PROXY_JS 로 경로를 줄 수 있다)`);

// ── 격리 허브(e2e-2a2.ts 그대로) ─────────────────────────────────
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
    HUB_TLS_DIR: TLS_DIR,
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
function killPid(pid: number | undefined | null): void {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else {
    try {
      process.kill(pid);
    } catch {
      /* 이미 없다 */
    }
  }
}
async function stopHub(): Promise<void> {
  const h = hub;
  hub = null;
  if (!h?.pid || h.exitCode !== null) return;
  const gone = new Promise((r) => h.once('exit', r));
  killPid(h.pid);
  await Promise.race([gone, sleep(10_000)]);
}
const hubLog = (n: number) => (existsSync(join(OUT, `hub-${n}.log`)) ? readFileSync(join(OUT, `hub-${n}.log`), 'utf8') : '');
const hubLogs = () => readdirSync(OUT).filter((f) => /^hub-\d+\.log$/.test(f)).sort().map((f) => readFileSync(join(OUT, f), 'utf8')).join('\n');

// ── 스크립트 브라우저(e2e-2a2.ts 그대로) ───────────────────────────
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
      // F2(11-09) — 로그인이 살아 있어도 새 승인은 6자리를 다시 받는다(sixDigitsOk · src/auth/oauth/approve.ts)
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
async function api(jar: Jar, path: string): Promise<{ status: number; j: any }> {
  const r = await fetch(`${API}${path}`, { headers: { cookie: jar.header() } });
  jar.take(r);
  const text = await r.text();
  try {
    return { status: r.status, j: JSON.parse(text) };
  } catch {
    return { status: r.status, j: null };
  }
}

// ── 진짜 mcp-remote(데스크톱 앱 자리 = 이 하네스의 MCP 클라이언트 → stdio → mcp-remote → 허브) ─────────
interface Bridge {
  name: string;
  client: Client;
  transport: StdioClientTransport;
  /** stderr 줄 — 주소는 [주소] 로 가려 담는다 */
  lines: string[];
  /** 찍은 승인 주소(찍지 않는다 · 걷기에만 쓴다) */
  authUrls: string[];
  ready: Promise<boolean>;
  closed: boolean;
}
const URL_RE = /https?:\/\/\S+/g;
function startBridge(name: string, configDir: string, withHeader: boolean): Bridge {
  mkdirSync(configDir, { recursive: true });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !STRIP.test(k)) env[k] = v;
  Object.assign(env, { MCP_REMOTE_CONFIG_DIR: configDir, NODE_EXTRA_CA_CERTS: CA, K6_OPENER_LOG: OPENER_LOG });
  // 데스크톱 앱 설정과 같은 꼴(npx mcp-remote <주소> [--header …]) — 판만 경로로 못박고 브라우저 열기 막기를 미리 싣는다
  const args = ['--require', PRELOAD, REMOTE!.proxyJs, `${MCP_ORIGIN}/mcp`, ...(withHeader ? ['--header', 'X-Hub-Auth: oauth'] : [])];
  const transport = new StdioClientTransport({ command: process.execPath, args, env, stderr: 'pipe' });
  const b: Bridge = { name, client: new Client({ name: `k6-${name}`, version: '1.0.0' }), transport, lines: [], authUrls: [], ready: Promise.resolve(false), closed: false };
  let buf = '';
  transport.stderr?.on('data', (chunk: Buffer | string) => {
    buf += chunk.toString();
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      for (const u of line.match(URL_RE) ?? []) if (u.startsWith(`${MCP_ORIGIN}/authorize?`)) b.authUrls.push(u);
      const shown = line.replace(URL_RE, '[주소]').trim();
      if (shown) b.lines.push(`${ts()} ${shown.slice(0, 300)}`);
    }
  });
  b.client.onclose = () => {
    b.closed = true;
  };
  b.ready = b.client.connect(transport, { timeout: 150_000 }).then(
    () => true,
    (e: unknown) => {
      b.lines.push(`${ts()} connect 실패: ${String((e as Error)?.message ?? e).replace(URL_RE, '[주소]').slice(0, 200)}`);
      return false;
    },
  );
  return b;
}
async function closeBridge(b: Bridge): Promise<void> {
  const pid = b.transport.pid;
  await Promise.race([b.client.close().catch(() => {}), sleep(5000)]);
  killPid(pid);
}
async function tool(b: Bridge, name: string, args: Record<string, unknown> = {}, ms = 90_000): Promise<{ ok: boolean; err: string; texts: string[]; ms: number }> {
  const s = Date.now();
  try {
    const r = await b.client.callTool({ name, arguments: args }, undefined, { timeout: ms });
    const texts = ((r.content as Array<{ text?: string }>) ?? []).map((c) => String(c?.text ?? ''));
    return { ok: !r.isError, err: r.isError ? (texts[0] ?? '').slice(0, 160) : '', texts, ms: Date.now() - s };
  } catch (e) {
    return { ok: false, err: String((e as Error)?.message ?? e).replace(URL_RE, '[주소]').slice(0, 200), texts: [], ms: Date.now() - s };
  }
}
/** mcp-remote 가 찍은 since 번째 뒤의 승인 주소를 스크립트 브라우저로 걷고, 콜백을 그 mcp-remote 의 받는 자리로 건넨다 */
async function completeLogin(b: Bridge, jar: Jar, since: number, ms = 60_000): Promise<{ ok: boolean; steps: string; waitedMs: number }> {
  const s = Date.now();
  if (!(await waitFor(() => b.authUrls.length > since, ms))) return { ok: false, steps: '승인 주소 안 옴', waitedMs: Date.now() - s };
  const waitedMs = Date.now() - s;
  const w = await walkApproval(jar, b.authUrls[b.authUrls.length - 1]);
  if (!w.callback) return { ok: false, steps: `${w.steps.join(' → ')} · 콜백 없음`, waitedMs };
  const cb = new URL(w.callback);
  let status: number;
  try {
    const r = await fetch(w.callback);
    status = r.status;
    await r.text();
  } catch {
    status = -1;
  }
  return { ok: status >= 200 && status < 400, steps: `${w.steps.join(' → ')} · 콜백(${cb.hostname}:${cb.port}${cb.pathname}) ${status}`, waitedMs };
}

// ── 격리 DB 만 ────────────────────────────────────────────────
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
const daily = () => Object.fromEntries(db<{ kind: string; n: number }>('SELECT kind, SUM(sessions) n FROM mcp_auth_daily GROUP BY kind').map((r) => [r.kind, r.n])) as Record<string, number>;
const FAMILY_IDLE_MS = 24 * 60 * 60 * 1000; // = src/auth/oauth/store.ts FAMILY_IDLE_MS(가져오면 src/db 가 DB 를 연다 — 숫자만 옮김)
// 산 가족 = F2 끝 계산 그대로(store.ts familyEndsAt — 쉬는 시계 출발점 + 24시간 · 상한 중 이른 것) · 11-14 옛 판은 absolute_at 만 봐서
// ⑨ 의 쉬어서 끝난 가족을 산 것으로 셌다
const liveFamilies = () =>
  db<{ id: string; client_id: string; started_at: string; last_call_at: string | null; extended_at: string | null; absolute_at: string }>(
    'SELECT id, client_id, started_at, last_call_at, extended_at, absolute_at FROM oauth_families WHERE ended_at IS NULL ORDER BY started_at',
  )
    .filter((f) => {
      const from = Math.max(Date.parse(f.started_at), f.last_call_at ? Date.parse(f.last_call_at) : 0, f.extended_at ? Date.parse(f.extended_at) : 0);
      return Date.now() < Math.min(from + FAMILY_IDLE_MS, Date.parse(f.absolute_at));
    })
    .map((f) => ({ id: f.id, client_id: f.client_id }));
const events = () => Object.fromEntries(db<{ kind: string; n: number }>('SELECT kind, COUNT(*) n FROM auth_events GROUP BY kind').map((r) => [r.kind, r.n])) as Record<string, number>;
const opened = () => (existsSync(OPENER_LOG) ? readFileSync(OPENER_LOG, 'utf8').split('\n').filter(Boolean).length : 0);
const TOKEN_SHAPE = /hub(at|rt|dev|st|sp)_[A-Za-z0-9_-]{12,}/g;
const shapes = (s: string) => (s.match(TOKEN_SHAPE) ?? []).length;
const fmt = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join(' ');

// ── ⑨ 쉬어서 끝 · 툴 호출 없이(11-14) ─────────────────────────────
// 11-13 06:18 · 11-14 08:55 허브 PC 데스크톱 앱(mcp-remote 0.16.5) 실제: 로그인이 쉬어서 끝나는 순간 허브가 그 access 끝에 GET 스트림을 닫는다
// (access = min(발급 + 1시간, 가족 끝) · 원칙 ①) → SDK 의 GET 다시 붙기가 401(oauth_family_ended · 그다음 login_required) → auth() 가 브라우저를
// 연다. 그런데 mcp-remote 는 콜백 자리(127.0.0.1:<포트>)를 기동 때와 **POST 401**(툴 호출 → reauthorize) 때만 연다 — 이 탭에서 [허용]하면
// 돌아갈 곳이 연결 거부(받는 쪽 없음 · 코드는 60초 뒤 버려진다). 재현: 허브를 내리고 격리 DB 에서 그 가족의 쉬는 시계를 "끝 IDLE_LEAD_S 초 전"으로 ·
// access 를 끝냄 → 허브를 다시 띄우고 툴이 아닌 요청(tools/list — last_call_at 을 안 민다)으로 새 토큰(끝 = 가족 끝) + 새 세션 + 새 GET 스트림 →
// 툴 호출 없이 가족 끝을 넘겨 기다린다(허브 기동은 tsx 라 몇 초 — LEAD 는 그것 + mcp-remote 의 미리 갱신 창 60초보다 길게).
const IDLE_LEAD_S = Number(process.env.K6_IDLE_LEAD_S) || 75;
/** 회복 탭을 이만큼 두었다가 허용(기본 0) — "다리의 콜백 자리가 60초쯤에 닫힌다" 가설 재기(11-14 · 실제 첫 시도 65초 실패 · 둘째 37초 성공) */
const RECOVER_WAIT_S = Number(process.env.K6_RECOVER_WAIT_S) || 0;
/** 그 허브 로그의 글자 자리 from 뒤 줄들(줄 수로 자르면 끝 줄바꿈 때문에 새 첫 줄을 건너뛴다 — 11-14 4차에 "access 끝" 이 그 줄이었다) */
const linesFrom = (run: number, from: number) => hubLog(run).slice(from).split('\n');
const countOf = (lines: string[], re: RegExp) => lines.filter((l) => re.test(l)).length;

/** 승인 주소의 돌아갈 곳(루프백 콜백)에 mcp-remote 가 듣고 있나 — 그 자리의 /.mcp-remote/id(mcp-remote 가 콜백 서버에 둔 자기소개) · 1.5초 */
async function callbackState(authUrl: string | undefined): Promise<{ where: string; state: string }> {
  if (!authUrl) return { where: '?', state: 'no_url' };
  let ru: URL;
  try {
    ru = new URL(new URL(authUrl).searchParams.get('redirect_uri') ?? '');
  } catch {
    return { where: '?', state: 'no_redirect_uri' };
  }
  const where = `${ru.hostname}:${ru.port}`;
  try {
    const r = await fetch(`http://${ru.host}/.mcp-remote/id`, { signal: AbortSignal.timeout(1500) });
    const j = (await r.json().catch(() => null)) as { mcpRemote?: boolean } | null;
    return { where, state: r.ok && j?.mcpRemote === true ? 'listening' : `http_${r.status}` };
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? 'error';
    return { where, state: code === 'ECONNREFUSED' ? 'refused' : code };
  }
}

async function stepIdleEnd(A: Bridge, jar: Jar): Promise<void> {
  const fam = liveFamilies().at(-1);
  if (!fam) {
    check('⑨ 준비 — 산 가족', false, '없음');
    return;
  }
  // 준비 — 허브를 내린 동안 격리 DB 만 고친다(라이브 DB 면 dbWrite 가 던진다)
  await stopHub();
  const from = new Date(Date.now() - FAMILY_IDLE_MS + IDLE_LEAD_S * 1000).toISOString();
  const endAt = Date.parse(from) + FAMILY_IDLE_MS;
  const set = dbWrite('UPDATE oauth_families SET started_at = ?, last_call_at = ?, extended_at = NULL WHERE id = ?', from, from, fam.id);
  const cut = dbWrite("UPDATE oauth_tokens SET expires_at = ? WHERE family_id = ? AND kind = 'access'", new Date(Date.now() - 1000).toISOString(), fam.id);
  const up = await startHub();
  const run = hubRun;
  const lt = await A.client.listTools(undefined, { timeout: 60_000 }).then(
    () => ({ ok: true, err: '' }),
    (e: unknown) => ({ ok: false, err: String((e as Error)?.message ?? e).replace(URL_RE, '[주소]').slice(0, 120) }),
  );
  await sleep(1500); // 다시 initialize 뒤 GET 스트림이 열릴 때까지
  const streams = countOf(linesFrom(run, 0), /GET stream opened/);
  const leftS = Math.round((endAt - Date.now()) / 1000);
  check(
    '⑨ 준비 — 그 가족의 끝을 앞으로 당김 · access 끝 · 허브 다시 · tools/list(툴 호출 아님 = 쉬는 시계 그대로) → 새 토큰 · 새 GET 스트림',
    set === 1 && cut >= 1 && up && lt.ok && streams >= 1 && leftS > 20,
    `가족 끝까지 ${leftS}초 · GET 스트림 열림 ${streams} · tools/list ${lt.ok ? 'ok' : lt.err}`,
  );

  // 쉬어서 끝 — 툴 호출 없이 가족 끝 + 12초까지 기다린다
  const before = { a: A.authUrls.length, opened: opened(), line: hubLog(run).length, bridge: A.lines.length };
  await sleep(Math.max(0, endAt - Date.now()) + 12_000);
  const lines = linesFrom(run, before.line);
  const said = A.lines.slice(before.bridge); // 다리 자기 글 — 허브의 거절 줄은 같은 주소 창마다 3 줄까지(로거 perWindow)라 GET 결과는 여기서 센다
  const obs = {
    streamEnd: countOf(lines, /access 끝/),
    post401: countOf(lines, /MCP 거절 401 .* POST /),
    grantEnded: countOf(lines, /토큰 요청 거절 사유=login_ended/),
    getUnauthorized: countOf(said, /Failed to reconnect SSE stream: Unauthorized/),
    getForbidden: countOf(said, /SdkHttpError: Failed to open SSE stream: Forbidden/),
    gaveUp: countOf(said, /Maximum reconnection attempts/),
    opened: opened() - before.opened,
    authUrls: A.authUrls.length - before.a,
  };
  const obsLine = `access 끝 ${obs.streamEnd} · 다리 GET 401 ${obs.getUnauthorized} · GET 403 ${obs.getForbidden} · 스트림 접음 ${obs.gaveUp} · POST 401 ${obs.post401} · 갱신 거절(login_ended) ${obs.grantEnded} · 브라우저 열기 +${obs.opened} · 승인 주소 +${obs.authUrls}`;
  check('⑨ 가족 끝에 허브가 GET 스트림을 닫는다(access 끝 = 가족 끝) · 툴 호출 없음(POST 401 0)', obs.streamEnd >= 1 && obs.post401 === 0, obsLine);

  // 저절로 뜬 탭이 있으면(0.16.5 · 고치기 전) — 그 돌아갈 곳이 듣나 · 사람이 그 탭으로 [허용]하면
  let tabNote = '저절로 뜬 탭 없음';
  if (obs.authUrls > 0) {
    const url = A.authUrls[A.authUrls.length - 1];
    const cb1 = await callbackState(url);
    await sleep(10_000); // 사람이 늦게 온다 — 그사이 듣기 시작하나
    const cb2 = await callbackState(url);
    const ev0 = events();
    const allowed0 = countOf(linesFrom(run, 0), /MCP 로그인 허용/);
    const l = await completeLogin(A, jar, before.a, 5_000);
    await sleep(2000);
    const ev1 = events();
    const allowed = countOf(linesFrom(run, 0), /MCP 로그인 허용/) - allowed0;
    const logins = (ev1.oauth_login ?? 0) - (ev0.oauth_login ?? 0);
    tabNote = `돌아갈 곳 ${cb1.where} = ${cb1.state} → 10초 뒤 ${cb2.state} · [허용] 걷기 ${l.steps} · 허용 ${allowed} · 새 로그인 ${logins} · 산 가족 ${liveFamilies().length} · 다리 살아 있음 ${!A.closed}`;
    check('⑨ (재현) 저절로 뜬 탭의 돌아갈 곳 = 듣지 않음 → [허용] 해도 연결 거부 · 허용은 기록되고 새 로그인 0',
      cb1.state === 'refused' && cb2.state === 'refused' && !l.ok && allowed === 1 && logins === 0, tabNote);
  }
  // 고친 허브의 기대 — 툴 호출 없이는 탭을 띄우지 않는다(받는 쪽 없는 탭 = 사람이 [허용]해도 연결 거부)
  check('⑨ 쉬어서 끝 — 툴 호출이 없으면 승인 탭을 띄우지 않는다(받는 쪽 없는 탭 0)', obs.opened === 0 && obs.authUrls === 0, `${obsLine} · ${tabNote}`);

  // 회복 — 그 앱에서 허브 툴을 한 번(POST 401 → reauthorize 가 콜백 자리를 연다) → 새 탭으로 허용
  const beforeR = { a: A.authUrls.length, opened: opened() };
  const callR = tool(A, 'list_agents', {}, 150_000);
  const gotUrl = await waitFor(() => A.authUrls.length > beforeR.a, 60_000);
  let cbR = await callbackState(A.authUrls[A.authUrls.length - 1]);
  for (let i = 0; gotUrl && i < 20 && cbR.state !== 'listening'; i++) {
    await sleep(500); // SDK 가 주소를 찍고(redirect) 곧이어 reauthorize 가 자리를 연다
    cbR = await callbackState(A.authUrls[A.authUrls.length - 1]);
  }
  let cbLate = cbR;
  if (gotUrl && RECOVER_WAIT_S > 0) {
    await sleep(RECOVER_WAIT_S * 1000); // 사람이 늦게 허용한다 — 그사이 다리가 자리를 닫나
    cbLate = await callbackState(A.authUrls[A.authUrls.length - 1]);
  }
  const lR = gotUrl ? await completeLogin(A, jar, beforeR.a, 5_000) : { ok: false, steps: '승인 주소 안 옴', waitedMs: 0 };
  const aR = await callR;
  check(
    `⑨ 회복 — 그 앱에서 툴 한 번 → POST 401 → 새 승인 탭 · 돌아갈 곳 듣는 중${RECOVER_WAIT_S ? `(${RECOVER_WAIT_S}초 뒤에도)` : ''} → 허용 → 그 툴이 기다렸다 됨 · 산 가족 1`,
    gotUrl && cbR.state === 'listening' && cbLate.state === 'listening' && lR.ok && aR.ok && liveFamilies().length === 1,
    `열기 +${opened() - beforeR.opened} · 돌아갈 곳 ${cbR.where} = ${cbR.state}${RECOVER_WAIT_S ? ` → ${RECOVER_WAIT_S}초 뒤 ${cbLate.state}` : ''} · ${lR.steps} · 툴 ${aR.ok ? 'ok' : aR.err} ${aR.ms}ms`,
  );
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  seed();
  cred = JSON.parse(readFileSync(join(OUT, 'cred.json'), 'utf8'));
  const jar = new Jar();
  const bridges: Bridge[] = [];
  const desk = join(OUT, 'mr-desktop');
  try {
    check('격리 허브가 떴다(4151 /health · 로그인 모드 session)', await startHub());
    note(`mcp-remote ${REMOTE!.version}(데스크톱 앱이 오늘 쓰는 판 · 경로로 못박음)`);

    // ① 머리 없음 — 2a-3(리포트 #2484) 부터 401 → 머리 없는 mcp-remote 도 기동 때 로그인을 연다(승인 주소 · 브라우저 열기 시도) · 인증 없음 세션 0
    if (!ONLY) {
      const N = startBridge('none', join(OUT, 'mr-none'), false);
      bridges.push(N);
      await waitFor(() => N.authUrls.length > 0, 60_000);
      check('① 머리 없는 mcp-remote = 401 → 승인 주소 · 브라우저 열기 시도(2a-3 — 머리 없이도 로그인을 연다) · 인증 없음 세션 0',
        N.authUrls.length >= 1 && opened() >= 1 && (daily().none ?? 0) === 0, `승인 주소 ${N.authUrls.length} · 열기 ${opened()} · ${fmt(daily())}`);
      await closeBridge(N);
    }
    const opened0 = opened(); // ② ③ 의 열기 수는 ① 뒤부터(① 도 연다 — 2a-3)

    // ② 머리 X-Hub-Auth: oauth → 401 → 승인 주소 → 로그인 · 허용
    const A = startBridge('A', desk, true);
    bridges.push(A);
    const la = await completeLogin(A, jar, 0);
    check('② 머리 있는 mcp-remote → 401 → 승인 주소를 찍는다 → 스크립트 브라우저 로그인 · 첫 기기 코드 · 허용 → 콜백', la.ok, `${la.steps} · 주소까지 ${la.waitedMs}ms`);
    check('② 브라우저 열기 시도 1(시험에선 막음 — 실제로는 허브 PC 브라우저가 뜬다) · "Could not open" 줄', opened() - opened0 === 1 && A.lines.some((l) => /Could not open a browser/.test(l)), `열기 +${opened() - opened0}`);
    const aOk = await A.ready;
    const a1 = aOk ? await tool(A, 'list_agents') : { ok: false, err: 'connect 실패', texts: [], ms: 0 };
    const fam1 = liveFamilies();
    const cname = db<{ client_name: string | null }>('SELECT client_name FROM oauth_clients WHERE client_id = ?', fam1[0]?.client_id ?? '')[0]?.client_name ?? '?';
    check('② 연결 · 툴 됨 · oauth 로 셈 · 산 가족 1', aOk && a1.ok && (daily().oauth ?? 0) >= 1 && fam1.length === 1, `${fmt(daily())} · DCR 이름 "${cname}" · ${a1.err}`);
    const store = join(desk, 'mcp-remote-v1');
    const tokFiles = existsSync(store) ? readdirSync(store).filter((f) => /_tokens\.json$/.test(f)) : [];
    const tokText = tokFiles.map((f) => readFileSync(join(store, f), 'utf8')).join('\n');
    check('② 토큰은 그 설정 폴더에(mcp-remote-v1/*_tokens.json · access hubat_ · refresh hubrt_ 꼴만 확인)', tokFiles.length === 1 && /"hubat_/.test(tokText) && /"hubrt_/.test(tokText), `파일 ${tokFiles.length}`);

    if (!ONLY) {
      // ③ 두 번째 mcp-remote(같은 설정 폴더 = 데스크톱 앱 채팅 + 로컬 에이전트 모드)
      const B = startBridge('B', desk, true);
      bridges.push(B);
      const bOk = await Promise.race([B.ready, sleep(60_000).then(() => false)]);
      const b1 = bOk ? await tool(B, 'list_agents') : { ok: false, err: 'connect 실패', texts: [], ms: 0 };
      check('③ 같은 설정 폴더의 두 번째 mcp-remote = 로그인 없이 붙음 · 승인 주소 0 · 열기 그대로 · 같은 가족', bOk && b1.ok && B.authUrls.length === 0 && opened() - opened0 === 1 && liveFamilies().length === 1,
        `열기 +${opened() - opened0} · 산 가족 ${liveFamilies().length} · ${b1.err}`);

      // ④ access 끝(흉내) → 두 프로세스 동시 툴 → 갱신
      const famId = fam1[0]?.id ?? '';
      const exp = dbWrite("UPDATE oauth_tokens SET expires_at = ? WHERE family_id = ? AND kind = 'access'", new Date(Date.now() - 1000).toISOString(), famId);
      const ev0 = events();
      const [a4, b4] = await Promise.all([tool(A, 'list_agents'), tool(B, 'list_agents')]);
      const ev1 = events();
      const reuse = (ev1.oauth_refresh_reuse ?? 0) - (ev0.oauth_refresh_reuse ?? 0);
      const famEnd = db<{ ended_at: string | null; end_reason: string | null }>('SELECT ended_at, end_reason FROM oauth_families WHERE id = ?', famId)[0];
      check('④ access 끝(흉내) → A · B 동시 툴 = 둘 다 됨 · 가족 그대로 · 재사용 0 · 승인 주소 0', a4.ok && b4.ok && !famEnd?.ended_at && reuse === 0 && A.authUrls.length === 1 && B.authUrls.length === 0,
        `끝낸 access ${exp} · A ${a4.ok ? 'ok' : a4.err} ${a4.ms}ms · B ${b4.ok ? 'ok' : b4.err} ${b4.ms}ms · 가족 끝 ${famEnd?.end_reason ?? '없음'} · 재사용 ${reuse} · 사건 ${fmt(ev1)}`);

      // ⑤ 허브 재기동 → 다시 붙나(머리 · 토큰 그대로)
      await stopHub();
      check('⑤ 허브가 다시 떴다(같은 DB · 같은 키 폴더)', await startHub());
      let a5 = await tool(A, 'list_agents', {}, 30_000);
      const tries5: string[] = [a5.ok ? 'ok' : a5.err.slice(0, 60)];
      for (let i = 0; i < 4 && !a5.ok; i++) {
        await sleep(5000);
        a5 = await tool(A, 'list_agents', {}, 30_000);
        tries5.push(a5.ok ? 'ok' : a5.err.slice(0, 60));
      }
      const r401 = (hubLog(2).match(/MCP 거절 401/g) ?? []).length;
      check('⑤ 재기동 뒤 A 툴 = 다시 됨 · 승인 주소 그대로 · 둘째 허브 로그 401 0', a5.ok && A.authUrls.length === 1 && r401 === 0, `시도 ${tries5.join(' / ')} · 401 ${r401} · A 닫힘 ${A.closed}`);

      // ⑥ 가족 끝(흉내 = 하루 끝) → 무엇을 하나 → 다시 로그인
      const famNow = liveFamilies()[0]?.id ?? famId;
      const ended = dbWrite('UPDATE oauth_families SET absolute_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), famNow);
      const before6 = { a: A.authUrls.length, b: B.authUrls.length, opened: opened() };
      const call6 = tool(A, 'list_agents', {}, 120_000);
      const l6 = await completeLogin(A, jar, before6.a, 60_000);
      const a6 = await call6;
      check('⑥ 하루 끝(흉내) → A 툴 → 새 승인 주소 → 다시 로그인(승인된 기기 = 첫 기기 코드 없음) → 그 툴이 기다렸다 됨',
        ended === 1 && l6.ok && a6.ok && !/device_code/.test(l6.steps.split('·')[0]),
        `${l6.steps} · 주소까지 ${l6.waitedMs}ms · 툴 ${a6.ok ? 'ok' : a6.err} ${a6.ms}ms`);
      await sleep(1500); // B 의 늦은 줄(열기 실패 줄)까지 받는다
      const b6 = await tool(B, 'list_agents', {}, 60_000);
      check('⑥ B(같은 설정 폴더) = 따로 걷지 않고 A 가 받은 새 토큰으로 툴 됨 · 산 가족 1(새 가족)', b6.ok && liveFamilies().length === 1 && liveFamilies()[0]?.id !== famNow,
        `B ${b6.ok ? 'ok' : b6.err} ${b6.ms}ms · 산 가족 ${liveFamilies().length}`);
      const opened6 = opened() - before6.opened;
      // 11-07 1 ~ 3차: +2 · +2 · +3 — 쉬던 프로세스도 SSE 다시 붙기가 401 을 받으면 따로 연다(횟수는 그때그때) · 상한 = mcp-remote 의
      // 폭주 막기(프로세스마다 30초에 5번) × 프로세스 2 · 실제로는 그만큼 허브 PC 에 탭이 뜨고 쓰는 것은 가장 늦은 하나
      check('⑥ 하루 끝의 브라우저 열기 시도 = 1 이상 · 폭주 막기 안(프로세스 2 × 5) — 횟수는 기록', opened6 >= 1 && opened6 <= 10,
        `열기 +${opened6} · 승인 주소 A +${A.authUrls.length - before6.a} · B +${B.authUrls.length - before6.b}`);

      // ⑦ 대시보드 표시(산 가족이 있을 때)
      const ov = await api(jar, '/auth/overview');
      const fams: Array<Record<string, unknown>> = Array.isArray(ov.j?.families) ? ov.j.families : [];
      const shown = fams.map((f) => `${String(f.clientName ?? '?')}·${String(f.clientKind ?? '')}`).join(' / ');
      check('⑦ 대시보드 개요(/auth/overview) = 200 · MCP 로그인 줄에 mcp-remote 가족이 보인다', ov.status === 200 && fams.length >= 1, `줄 ${fams.length} · ${shown.slice(0, 160)}`);

      // ⑧ 사람이 없을 때(하루 끝 뒤 아무도 승인하지 않음) — 툴 · 프로세스 · 브라우저 탭 → 돌아와 떠 있는 탭으로 승인하면 되나
      //   1차(11-07): mcp-remote 는 처음 시작한 로그인을 시간 제한 없이 기다리고, 그동안의 툴 호출은 새 주소 없이 걸려 있었다
      //   → 사람은 새 주소를 기다리지 않고 떠 있는 가장 늦은 탭으로 승인한다(아래 돌아와서).
      const fam8 = liveFamilies()[0]?.id ?? '';
      const ended8 = dbWrite('UPDATE oauth_families SET absolute_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), fam8);
      const before8 = { a: A.authUrls.length, b: B.authUrls.length, opened: opened() };
      const away1 = await tool(A, 'list_agents', {}, 45_000); // 승인 없이 — mcp-remote 의 기다림 기본값(30초)을 넘겨 본다
      const away2 = await tool(A, 'list_agents', {}, 45_000); // 사람이 아직 없다 — 한 번 더
      await sleep(1500);
      const opened8 = opened() - before8.opened;
      check('⑧ 사람이 없을 때 — 툴은 앱 쪽 제한 시간까지 걸려 있다(30초에 안 끝남) · 두 프로세스는 살아 있다 · 브라우저 열기 = 툴 호출마다 한두 번(폭주 없음)',
        ended8 === 1 && !away1.ok && !away2.ok && away1.ms >= 40_000 && !A.closed && !B.closed && opened8 >= 1 && opened8 <= 4,
        `툴 ① ${away1.ms}ms "${away1.err.slice(0, 60)}" · ② ${away2.ms}ms · 열기 +${opened8} · 승인 주소 A +${A.authUrls.length - before8.a} · B +${B.authUrls.length - before8.b}`);
      const l8 = await completeLogin(A, jar, A.authUrls.length - 1, 10_000);
      await sleep(1500);
      const a8 = await tool(A, 'list_agents', {}, 60_000);
      const b8 = await tool(B, 'list_agents', {}, 60_000);
      check('⑧ 사람이 돌아와 떠 있는 가장 늦은 탭으로 허용 → 다음 툴 A · B 다시 됨', l8.ok && a8.ok && b8.ok, `${l8.steps} · A ${a8.ok ? 'ok' : a8.err} ${a8.ms}ms · B ${b8.ok ? 'ok' : b8.err}`);
      await closeBridge(B); // ⑨ 는 프로세스 하나(허브 PC 실제 — 끝에 닫힌 GET 스트림이 하나였다)
    }

    // ⑨ 쉬어서 끝 · 툴 호출 없이
    await stepIdleEnd(A, jar);

    // 위생
    const logs = hubLogs();
    const bridgeOut = bridges.map((b) => b.lines.join('\n')).join('\n');
    check('비밀 — 허브 로그 · mcp-remote 출력에 토큰 꼴 0', shapes(logs) === 0 && shapes(bridgeOut) === 0, `허브 ${shapes(logs)} · mcp-remote ${shapes(bridgeOut)}`);
    writeFileSync(join(OUT, 'bridge-lines.txt'), bridges.map((b) => `== ${b.name}\n${b.lines.join('\n')}`).join('\n\n'));
  } finally {
    for (const b of bridges) await closeBridge(b);
    await stopHub();
    // 비밀이 든 것 — 시험 계정 · 키 폴더 · mcp-remote 토큰 폴더
    for (const p of ['cred.json', 'keys', 'mr-none', 'mr-desktop']) rmSync(join(OUT, p), { recursive: true, force: true });
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), mcpRemote: REMOTE!.version, pass, total: results.length, results }, null, 2));
    console.log(`\n${pass}/${results.length} PASS · ${Math.round((Date.now() - t0) / 1000)}초 · 결과 = ${join(OUT, 'results.json')}`);
    process.exitCode = pass === results.length ? 0 : 1;
  }
}

void main();
