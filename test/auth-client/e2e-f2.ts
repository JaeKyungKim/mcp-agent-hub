// F2 실행 시험(11-07 다시 정함 · 리포트 hub-auth-f2-session-lifetime #2208 00 절 · 설계 docs/DESIGN-auth-2a.md 9-3) — 격리 허브(4150 · 4151 ·
// 빈 DB · 시험 인증서) + 격리 대시보드(운영 서버 serve-ui.cjs 4152) + 헤드리스 Chrome(DevTools 4153 · 새 프로필)으로 실제 화면을 밟는다. 라이브 무관.
// 차례: ① 첫 등록(시험 계정) ② 대시보드 로그인 → 머리줄의 흐르는 남은 시간 ③ 시계를 당겨 끝 5분 전 창 → [연장] = 사람 동작 한 번
//   ④ 0 → 허브에 묻고 로그인 화면 ⑤ 같은 브라우저의 탭 둘 — 한 탭의 [연장]이 다른 탭의 창을 닫는다 ⑥ MCP 로그인 · 다시 승인 = 6자리 다시
//   ⑦ 접속 기기 탭 — 흐르는 숫자 · 끝 1시간 안 풀이 · [연장](6자리 다시) · 옛 로그인 = 상한(단추 꺼짐) · [끊기]
// 시계 당기기 = 격리 DB 의 마지막 사용 · 가족 칸을 옮긴다 + 화면의 사람 입력 창(2분)을 넘긴 것처럼 그 페이지의 Date.now 를 민다
//   (허브 시계와의 차를 빼는 숫자라 브라우저 시계를 밀어도 숫자는 허브 시각 그대로 — 그것도 함께 본다).
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 6자리 · 일회용 코드 · 첫 기기 코드 · 쿠키 · 인가 코드 · 토큰)은 찍지도 출력하지도 않는다 —
//   화면의 QR · 비밀 글자 · 번호 · 넣은 6자리 칸은 찍기 전에 흐리게 · 끝에 시험 계정(cred.json) · 키 폴더 · Chrome 프로필을 지운다.
//   npx tsx test/auth-client/e2e-f2.ts → results/e2e-f2/shots/*.png · results.json
//   (인증서 = HUB_E2E_TLS_DIR(그때는 NODE_EXTRA_CA_CERTS=<그 폴더>/ca.pem 도) › 그때 만든 시험 인증서(test/tls-fixture.ts · 시험 전용 ·
//    127.0.0.1 · localhost · 이 프로세스가 끝나면 지운다 — 11-09 고정 키 폴더 test/fixtures/tls 를 걷은 뒤))
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import Database from 'better-sqlite3';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';
import { fixtureTlsDir } from '../tls-fixture';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'e2e-f2');
const SHOTS = join(OUT, 'shots');
/** HUB_E2E_TLS_DIR 를 안 주면 시험 인증서를 그때 만든다(test/tls-fixture.ts) */
const OWN_TLS = !process.env.HUB_E2E_TLS_DIR;
const TLS = process.env.HUB_E2E_TLS_DIR ?? fixtureTlsDir();
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4150, 4151, 4152, 4153];
const MCP = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const UI = `https://localhost:${UI_PORT}`;
const CALLBACK = 'http://localhost:51771/callback';
const [W, H] = [1280, 860];
const LOGIN = 'owner';
const MIN = 60_000;
const HOUR = 60 * MIN;
/** 그 페이지의 Date.now 를 밀 수 있게(사람 입력 2분 창을 넘긴 것처럼) — 페이지가 뜨기 전에 싣는다 */
const SKEW_SCRIPT = 'window.__f2skew = 0; (() => { const n = Date.now.bind(Date); Date.now = () => n() + window.__f2skew; })();';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const ts = () => `+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s`;
const note = (s: string) => console.log(`${ts()} · ${s}`);
const results: Array<{ name: string; ok: boolean; extra: string }> = [];
function check(name: string, ok: boolean, extra = ''): boolean {
  results.push({ name, ok, extra });
  console.log(`${ts()} ${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  return ok;
}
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
  // 자식(격리 허브 · 대시보드)에는 환경으로 준다(baseEnv 가 넘긴다)
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(join(TLS, 'ca.pem'), 'utf8')]);
  process.env.NODE_EXTRA_CA_CERTS = join(TLS, 'ca.pem');
} else if (!process.env.NODE_EXTRA_CA_CERTS)
  throw new Error('HUB_E2E_TLS_DIR 를 주면 NODE_EXTRA_CA_CERTS=<그 폴더의 ca.pem> 도 준다(이 프로세스의 fetch 가 격리 허브를 믿게)');
if (!existsSync(CHROME)) throw new Error(`Chrome 이 없다: ${CHROME}`);
if (!existsSync(join(TLS, 'hub.pem'))) throw new Error(`인증서 폴더가 없다: ${TLS}`);

// ── 격리 허브 · 대시보드 ─────────────────────────────────────────
const STRIP = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|FEATURE_GUIDE_CLONES_DIR$|PORT_MCP$|PORT_API$|PORT_UI$)/;
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !STRIP.test(k)) env[k] = v;
  return env;
}
function hubEnv(): Record<string, string> {
  return {
    ...baseEnv(),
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
    HUB_TLS_DIR: TLS,
    HUB_NOTICE_SWEEP_MS: '2000',
  };
}
const dbPath = () => {
  const p = join(OUT, 'hub.db');
  if (resolve(p).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  return p;
};
/** 표만(계정 0개 — 첫 등록부터) */
function migrate(): void {
  for (const d of ['keys', 'files', 'repos', 'logs', 'shots']) mkdirSync(join(OUT, d), { recursive: true });
  const names = [...readFileSync(join(REPO, 'test', 'setup-testdb.ts'), 'utf8').matchAll(/^ {2}'(\d{4}_[a-z0-9_]+)',$/gm)].map((m) => m[1]);
  if (names.length < 30 || !names.includes('0042_auth_f2_idle')) throw new Error(`마이그레이션 목록을 못 읽었다(${names.length})`);
  const mig = new Database(dbPath());
  mig.pragma('journal_mode = WAL');
  for (const n of names) mig.exec(readFileSync(join(REPO, 'drizzle', `${n}.sql`), 'utf8'));
  mig.close();
  note(`표 — 마이그레이션 ${names.length} · 계정 0`);
}
function dbWrite(sql: string, ...p: unknown[]): number {
  const d = new Database(dbPath(), { fileMustExist: true });
  try {
    return d.prepare(sql).run(...p).changes;
  } finally {
    d.close();
  }
}
function dbGet<T>(sql: string, ...p: unknown[]): T | undefined {
  const d = new Database(dbPath(), { fileMustExist: true, readonly: true });
  try {
    return d.prepare(sql).get(...p) as T | undefined;
  } finally {
    d.close();
  }
}
const latestSession = () => dbGet<{ id: string }>('SELECT id FROM hub_sessions WHERE revoked_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1')?.id ?? '';
const iso = (ms: number) => new Date(ms).toISOString();
const procs: ChildProcess[] = [];
function startLogged(cmd: string, args: string[], cwd: string, env: Record<string, string>, log: string): ChildProcess {
  const fd = openSync(join(OUT, log), 'w');
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  procs.push(p);
  return p;
}
function killTree(p: ChildProcess): void {
  if (!p.pid || p.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else p.kill();
}
const up = (url: string) =>
  waitFor(async () => {
    try {
      return (await fetch(url)).ok;
    } catch {
      return false;
    }
  }, 120_000, 500);

// ── Chrome DevTools(웹소켓 하나 · 맥락마다 탭) ─────────────────────
type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };
class Cdp {
  private n = 0;
  private wait = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
  private subs: Array<(m: Msg) => void> = [];
  private constructor(private ws: WebSocket) {
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Msg;
      if (m.id !== undefined && this.wait.has(m.id)) {
        const w = this.wait.get(m.id)!;
        this.wait.delete(m.id);
        if (m.error) w.rej(new Error(m.error.message));
        else w.res(m.result);
      } else for (const s of this.subs) s(m);
    };
  }
  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error('DevTools 연결 실패'));
    });
    return new Cdp(ws);
  }
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => this.wait.set(id, { res, rej }));
  }
  on(fn: (m: Msg) => void): void {
    this.subs.push(fn);
  }
  close(): void {
    this.ws.close();
  }
}
// 아래 maskSecrets 는 toString 으로 브라우저에 보내 거기서 돈다 — 시험 tsconfig 엔 DOM lib 이 없어 쓰는 만큼의 꼴만 밝힌다(guide-shots 결).
interface PageEl {
  style: { filter: string };
  value?: string;
}
declare const document: { querySelectorAll(selector: string): ArrayLike<PageEl> };

/** 비밀 가리기 — QR · 비밀 글자 · 두 자리 번호 · 넣은 6자리 칸(값이 있을 때) */
function maskSecrets(): number {
  let n = 0;
  for (const e of Array.from(document.querySelectorAll('.qr, .secret, .num'))) {
    e.style.filter = 'blur(18px)';
    n++;
  }
  for (const e of Array.from(document.querySelectorAll('input[autocomplete="one-time-code"], input[type="password"]'))) {
    if (e.value) {
      e.style.filter = 'blur(6px)';
      n++;
    }
  }
  return n;
}
class Tab {
  callbacks: string[] = [];
  private constructor(
    private cdp: Cdp,
    private sid: string,
    readonly name: string,
    readonly context: string,
  ) {}
  /** 새 맥락(새 쿠키 통 = 새 브라우저) 또는 같은 맥락의 새 탭(context) */
  static async open(cdp: Cdp, name: string, o: { intercept?: boolean; context?: string; skew?: boolean } = {}): Promise<Tab> {
    const browserContextId = o.context ?? (await cdp.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId, ...(o.context ? { newWindow: true } : {}) });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId, name, browserContextId);
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.metrics(H);
    if (o.skew) await t.send('Page.addScriptToEvaluateOnNewDocument', { source: SKEW_SCRIPT });
    if (o.intercept) {
      // OAuth 콜백(Claude Code 가 받는 자리) — 네트워크로 안 보내고 주소만 받아 둔다(인가 코드는 찍지 않는다)
      cdp.on((m) => {
        if (m.sessionId !== sessionId || m.method !== 'Fetch.requestPaused') return;
        t.callbacks.push(String(m.params.request.url));
        const body = Buffer.from('<!doctype html><meta charset="utf-8"><title>로그인 끝</title><p>Claude Code 로 돌아가세요.</p>').toString('base64');
        void t.send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body });
      });
      await t.send('Fetch.enable', { patterns: [{ urlPattern: `${CALLBACK}*`, requestStage: 'Request' }] });
    }
    return t;
  }
  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    return this.cdp.send(method, params, this.sid);
  }
  metrics(height: number): Promise<any> {
    return this.send('Emulation.setDeviceMetricsOverride', { width: W, height, deviceScaleFactor: 1, mobile: false });
  }
  async eval<T>(expr: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${this.name}: 스크립트 오류 ${String(r.exceptionDetails.text).slice(0, 80)}`);
    return r.result.value as T;
  }
  async goto(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
    await sleep(300);
    await waitFor(async () => (await this.eval<string>('document.readyState').catch(() => '')) === 'complete', 30_000, 200);
  }
  async text(): Promise<string> {
    return this.eval<string>('document.body ? document.body.innerText : ""').catch(() => '');
  }
  async has(text: string): Promise<boolean> {
    return (await this.text()).includes(text);
  }
  async waitText(text: string, ms = 30_000): Promise<boolean> {
    return waitFor(() => this.has(text), ms, 300);
  }
  async waitGone(text: string, ms = 30_000): Promise<boolean> {
    return waitFor(async () => !(await this.has(text)), ms, 300);
  }
  async waitSel(sel: string, ms = 30_000): Promise<void> {
    const ok = await waitFor(async () => !!(await this.eval<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`).catch(() => false)), ms, 300);
    if (!ok) throw new Error(`${this.name}: ${sel} 가 안 보인다`);
  }
  /** 칸에 글 넣기 — 초점 → 키 입력과 같은 길(React 칸도 받는다) · 글은 출력하지 않는다 */
  async type(sel: string, text: string): Promise<void> {
    await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ''; return true })()`);
    await this.send('Input.insertText', { text });
  }
  async click(sel: string): Promise<void> {
    await this.eval(`(() => { document.querySelector(${JSON.stringify(sel)}).click(); return true })()`);
  }
  /** 글이 그것인 단추를 누른다(within = 그 단추의 줄 글에 이 글이 있어야 — 줄 = 가장 가까운 [data-row] · 없으면 부모 · 11-09 접속 기기 탭 개편) — 누른 수 */
  async clickButton(label: string, within?: string): Promise<number> {
    return this.eval<number>(`(() => {
      const bs = Array.from(document.querySelectorAll('button')).filter((b) => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled
        && (${JSON.stringify(within ?? '')} === '' || ((b.closest('[data-row]') || b.parentElement) || { textContent: '' }).textContent.includes(${JSON.stringify(within ?? '')})));
      if (bs[0]) bs[0].click();
      return bs.length;
    })()`);
  }
  /** 사람이 2분 넘게 손대지 않은 것처럼(그 페이지의 시계를 민다 — 숫자는 허브 시계로 센다) · 화면이 한 번 다시 그릴 때까지(1초 틱) */
  async idle(ms = 130_000): Promise<void> {
    await this.eval(`(() => { window.__f2skew = (window.__f2skew || 0) + ${ms}; return true })()`);
    await sleep(1300);
  }
  /** 보이게 됐다는 신호 = 대시보드가 허브에 다시 묻는다(1분을 안 기다린다) */
  async poke(): Promise<void> {
    await this.eval(`(() => { document.dispatchEvent(new Event('visibilitychange')); return true })()`);
  }
  async headClock(): Promise<string> {
    return this.eval<string>(`(() => { const e = document.querySelector('[aria-label^="로그인 남은 시간"]'); return e ? e.textContent : '' })()`);
  }
  async dialogClock(): Promise<string> {
    return this.eval<string>(`(() => { const d = document.querySelector('[role="dialog"][aria-label="곧 로그아웃"]'); const p = d && d.querySelector('p.text-3xl'); return p ? p.textContent : '' })()`);
  }
  async shot(file: string, o: { full?: boolean } = {}): Promise<void> {
    await this.eval(`(${maskSecrets.toString()})()`);
    if (o.full) {
      const docH = await this.eval<number>('document.documentElement.scrollHeight');
      const extra = await this.eval<number>(
        `(() => { let m = 0; for (const e of document.querySelectorAll('*')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) m = Math.max(m, e.scrollHeight - e.clientHeight) } return m })()`,
      );
      await this.metrics(Math.min(3600, Math.max(H, docH, H + extra)));
      await sleep(700);
    }
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    if (o.full) await this.metrics(H);
    writeFileSync(join(SHOTS, file), Buffer.from(r.data, 'base64'));
    note(`찍음 ${file}`);
  }
}

// ── 비밀(파일 · 화면에서만 · 출력 0) ───────────────────────────────
let secret: Buffer | null = null;
let lastStep = 0;
async function freshTotp(): Promise<string> {
  while (totpStep(Date.now()) <= lastStep) await sleep(500);
  lastStep = totpStep(Date.now());
  return hotp(secret!, lastStep);
}
const keyFile = (name: string) => readFileSync(join(OUT, 'keys', name), 'utf8').trim();
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function oauthStart(): Promise<{ url: string; clientId: string; verifier: string }> {
  const reg = await fetch(`${MCP}/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'claude-code (mcp-agent-hub)', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
  const clientId = String(((await reg.json()) as { client_id?: string }).client_id ?? '');
  if (!clientId) throw new Error(`DCR 실패(${reg.status})`);
  const verifier = b64url(randomBytes(32));
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    state: b64url(randomBytes(8)),
    resource: `${MCP}/mcp`,
  });
  return { url: `${MCP}/authorize?${q}`, clientId, verifier };
}
/** 콜백 주소 → 토큰(가족 하나) · 토큰은 쓰지 않고 버린다 */
async function exchange(t: Tab, start: { clientId: string; verifier: string }, nth: number): Promise<void> {
  if (!(await waitFor(() => t.callbacks.length >= nth, 20_000))) throw new Error('콜백이 안 왔다');
  const code = new URL(t.callbacks[nth - 1]).searchParams.get('code') ?? '';
  const tok = await fetch(`${MCP}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: start.verifier, client_id: start.clientId, redirect_uri: CALLBACK, resource: `${MCP}/mcp` }).toString(),
  });
  await tok.text();
  if (tok.status !== 200) throw new Error(`토큰 교환 ${tok.status}`);
}
async function dashLogin(t: Tab, password: string): Promise<void> {
  await t.waitText('MCP Agent Hub — 로그인');
  await t.type('input[aria-label="ID"]', LOGIN);
  await t.type('input[aria-label="비밀번호"]', password);
  await t.type('input[aria-label="6자리"]', await freshTotp());
  await t.click('form[aria-label="로그인"] button');
  await t.waitSel('[aria-label^="로그인 남은 시간"]', 20_000);
}
const mmss = (s: string) => {
  const m = /(\d\d):(\d\d)/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  migrate();
  const password = `F2-${b64url(randomBytes(15))}`;
  writeFileSync(join(OUT, 'cred.json'), JSON.stringify({ login: LOGIN, password }));
  let cdp: Cdp | null = null;
  try {
    startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, hubEnv(), 'hub.log');
    if (!(await up(`${API}/health`))) throw new Error('격리 허브가 안 떴다');
    note(`격리 허브 ${MCP_PORT} · ${API_PORT}(인증서 ${OWN_TLS ? '그때 만든 시험 전용' : 'HUB_E2E_TLS_DIR'})`);
    const uiEnv = { ...baseEnv(), PORT_UI: String(UI_PORT), PORT_API: String(API_PORT), HUB_TLS_DIR: TLS, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' };
    const vite = join(REPO, 'hub-ui', 'node_modules', 'vite', 'bin', 'vite.js');
    const b = spawnSync(process.execPath, [vite, 'build', '--configLoader', 'bundle'], { cwd: join(REPO, 'hub-ui'), env: uiEnv, encoding: 'utf8', windowsHide: true });
    if (b.status !== 0) throw new Error(`대시보드 빌드 실패: ${(b.stderr || b.stdout).slice(-300)}`);
    startLogged(process.execPath, [join(REPO, 'hub-ui', 'serve-ui.cjs')], join(REPO, 'hub-ui'), uiEnv, 'ui.log');
    if (!(await up(`${UI}/`))) throw new Error('격리 대시보드가 안 떴다');
    note(`격리 대시보드 ${UI_PORT}`);
    startLogged(
      CHROME,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors', '--lang=ko-KR', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${join(OUT, 'chrome')}`, `--window-size=${W},${H}`, 'about:blank'],
      OUT,
      baseEnv(),
      'chrome.log',
    );
    let wsUrl = '';
    await waitFor(async () => {
      try {
        wsUrl = String(((await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()) as { webSocketDebuggerUrl?: string }).webSocketDebuggerUrl ?? '');
        return !!wsUrl;
      } catch {
        return false;
      }
    }, 30_000, 300);
    cdp = await Cdp.connect(wsUrl);
    note('헤드리스 Chrome');

    // ① 첫 등록(시험 계정)
    const A = await Tab.open(cdp, 'A');
    await A.goto(`${API}/setup`);
    await A.waitSel('#code');
    await A.type('#code', keyFile('setup-code.txt'));
    await A.type('#login', LOGIN);
    await A.type('#pw', password);
    await A.type('#pw2', password);
    await A.click('button[type="submit"]');
    await A.waitSel('#totp');
    secret = base32Decode((await A.eval<string>(`document.querySelector('.secret').textContent`)).replace(/\s+/g, ''));
    await A.type('#totp', await freshTotp());
    await A.click('button[type="submit"]');
    check('① 첫 등록(시험 계정)', await A.waitText('이 브라우저는 로그인된 상태입니다'));

    // ② 대시보드 로그인 → 머리줄의 흐르는 남은 시간
    const D = await Tab.open(cdp, 'D', { skew: true });
    await D.goto(`${UI}/`);
    await dashLogin(D, password);
    const dSession = latestSession();
    const c1 = await D.headClock();
    await sleep(2200);
    const c2 = await D.headClock();
    check('② 머리줄 = 로그인 남은 시간(쉬면 1시간)', /^로그인 (59:\d\d|60:00)$/.test(c1), c1);
    check('② 숫자가 흐른다(2초 뒤 줄었다)', mmss(c2) < mmss(c1), `${c1} → ${c2}`);
    await D.shot('01-header-clock.png');

    // ③ 시계를 당겨 끝 5분 전 창 → [연장]
    await D.idle(); // 사람이 2분 넘게 손대지 않은 것처럼 — 다시 묻기가 배경 요청이 된다(세션을 안 늘린다)
    dbWrite('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?', iso(Date.now() - 56 * MIN), dSession);
    await D.poke();
    const warned = await D.waitText('곧 로그아웃됩니다', 15_000);
    await sleep(1300);
    const dc = await D.dialogClock();
    check('③ 끝 5분 전 창 "곧 로그아웃됩니다"', warned, dc);
    check('③ 창의 숫자 ≈ 4분(브라우저 시계를 2분 넘게 밀어도 허브 시각으로 센다)', mmss(dc) > 200 && mmss(dc) <= 240, dc);
    const lastBefore = dbGet<{ t: string }>('SELECT last_used_at AS t FROM hub_sessions WHERE id = ?', dSession)?.t ?? '';
    check('③ 다시 묻기(배경)는 세션을 안 늘렸다', Date.now() - Date.parse(lastBefore) > 55 * MIN);
    await D.shot('02-warn-dialog.png');
    check('③ [연장] 단추', (await D.clickButton('연장')) === 1);
    check('③ [연장] 뒤 창이 닫힌다', await D.waitGone('곧 로그아웃됩니다', 10_000));
    await sleep(1300);
    const lastAfter = dbGet<{ t: string }>('SELECT last_used_at AS t FROM hub_sessions WHERE id = ?', dSession)?.t ?? '';
    check('③ [연장] = 사람 동작 한 번(허브의 마지막 사용 = 지금)', Date.now() - Date.parse(lastAfter) < 30_000);
    const c3 = await D.headClock();
    check('③ 머리줄이 다시 약 1시간', /^로그인 (59:\d\d|60:00)$/.test(c3), c3);
    await D.shot('03-after-extend.png');

    // ④ 0 → 허브에 묻고 로그인 화면
    await D.idle();
    dbWrite('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?', iso(Date.now() - HOUR + 8000), dSession);
    await D.poke();
    const near = await D.waitText('곧 로그아웃됩니다', 10_000);
    await sleep(1300);
    const nc = await D.dialogClock();
    check('④ 끝 8초 전 = 창 · 숫자 = 그 끝(허브 시각)', near && mmss(nc) <= 8, nc);
    check('④ 0 → 로그인 화면', await D.waitText('MCP Agent Hub — 로그인', 40_000));
    await D.shot('04-ended-login.png');

    // ⑤ 같은 브라우저의 탭 둘 — 한 탭의 [연장]이 다른 탭의 창을 닫는다(BroadcastChannel → 허브에 다시 묻기)
    await dashLogin(D, password);
    const dSession2 = latestSession();
    const D2 = await Tab.open(cdp, 'D2', { context: D.context, skew: true });
    await D2.goto(`${UI}/`);
    await D2.waitSel('[aria-label^="로그인 남은 시간"]', 20_000);
    check('⑤ 같은 맥락의 둘째 탭 = 같은 로그인(다시 로그인 안 함)', !(await D2.has('MCP Agent Hub — 로그인')));
    await D.idle();
    await D2.idle();
    dbWrite('UPDATE hub_sessions SET last_used_at = ? WHERE id = ?', iso(Date.now() - 56 * MIN), dSession2);
    await D.poke();
    await D2.poke();
    check('⑤ 두 탭 모두 5분 전 창', (await D.waitText('곧 로그아웃됩니다', 15_000)) && (await D2.waitText('곧 로그아웃됩니다', 15_000)));
    check('⑤ 둘째 탭에서 [연장]', (await D2.clickButton('연장')) === 1);
    const synced = await D.waitGone('곧 로그아웃됩니다', 10_000);
    check('⑤ 첫 탭의 창이 스스로 닫혔다(탭끼리 알림 → 허브에 다시 묻기)', synced);
    await sleep(1300);
    const c4 = await D.headClock();
    check('⑤ 첫 탭의 숫자도 약 1시간', /^로그인 (59:\d\d|60:00)$/.test(c4), c4);
    await D.shot('05-two-tabs-synced.png');

    // ⑥ MCP 로그인 — 첫 승인(로그인 + 첫 기기 코드) · 다시 승인 = 대시보드 로그인이 살아 있어도 6자리 다시
    const B = await Tab.open(cdp, 'B', { intercept: true });
    const f1 = await oauthStart();
    await B.goto(f1.url);
    await B.waitSel('#pw');
    await B.type('#login', LOGIN);
    await B.type('#pw', password);
    await B.type('#code', await freshTotp());
    await B.click('button[type="submit"]');
    await B.waitSel('#dc');
    await B.type('#dc', keyFile('device-code.txt'));
    await B.click('button[type="submit"]');
    await B.waitSel('button[value="allow"]');
    check('⑥ 첫 승인 = 로그인에 6자리가 들어 있어 다시 안 묻는다', !(await B.has('6자리 다시')));
    await B.shot('06-approve-consent-first.png');
    await B.click('button[value="allow"]');
    await exchange(B, f1, 1);
    const bSession = latestSession();
    const f2 = await oauthStart();
    await B.goto(f2.url);
    await B.waitSel('form[action="/approve/step-up"]');
    check('⑥ 다시 승인 = 비밀번호는 건너뛰고 6자리 다시', (await B.has('비밀번호는 건너뜁니다')) && !(await B.has('비밀번호\n')));
    await B.shot('07-approve-six-digits.png');
    await B.type('#code', await freshTotp());
    await B.click('button[type="submit"]');
    await B.waitSel('button[value="allow"]');
    check('⑥ 6자리 뒤 허용 화면 — 새 유지 글(쓰는 동안 · 24시간 · 상한)', await B.has('툴 호출이 24시간 없으면 끝(길어도'));
    await B.shot('08-approve-consent-again.png');
    await B.click('button[value="allow"]');
    await exchange(B, f2, 2);
    const fams = (() => {
      const d = new Database(dbPath(), { fileMustExist: true, readonly: true });
      try {
        return d.prepare('SELECT id, started_at, absolute_at FROM oauth_families ORDER BY started_at').all() as Array<{ id: string; started_at: string; absolute_at: string }>;
      } finally {
        d.close();
      }
    })();
    check('⑥ MCP 로그인 둘(가족 둘)', fams.length === 2, String(fams.length));
    const capLen = Date.parse(fams[0].absolute_at) - Date.parse(fams[0].started_at);
    check('⑥ 상한 = 로그인 + 13일 뒤 첫 04:00(13 ~ 14일 · 현지 04:00)', capLen >= 13 * 24 * HOUR && capLen < 14 * 24 * HOUR && new Date(fams[0].absolute_at).getHours() === 4, fams[0].absolute_at);

    // ⑦ 접속 기기 탭 — 흐르는 숫자 · [연장] · [끊기]
    await B.goto(`${UI}/#/devices`);
    check('⑦ MCP 로그인 칸', await B.waitText('머신의 Claude Code', 20_000));
    check('⑦ 줄마다 남은 시간(쉬면 24시간)', await B.waitText('남은 시간 23시간 59분', 20_000));
    await B.shot('09-devices-rows.png', { full: true });
    // 둘째 로그인을 툴 호출 없이 23시간 30분 쉰 것처럼(격리 DB)
    dbWrite('UPDATE oauth_families SET started_at = ? WHERE id = ?', iso(Date.now() - 23 * HOUR - 30 * MIN), fams[1].id);
    check('⑦ 끝 1시간 안 풀이(쉬어서 끝 = [연장] 안내)', await B.waitText('툴 호출이 24시간 없어 1시간 안에 끝납니다', 25_000));
    const left = await B.eval<string>(`(() => { const s = Array.from(document.querySelectorAll('span[title^="툴 호출이 24시간 없으면 끝"]')).map((e) => e.textContent); return s.join(' | ') })()`);
    check('⑦ 그 줄의 숫자가 30분 안쪽(분:초로 흐른다)', /(^| )(2\d|30):\d\d( |$)/.test(left), left);
    await B.shot('10-devices-ending-soon.png', { full: true });
    dbWrite('UPDATE hub_sessions SET step_up_at = NULL WHERE id = ?', bSession); // 승인 화면의 6자리(5분 창)를 지운다 — [연장]이 6자리를 다시 묻는지 본다
    check('⑦ [연장] 단추(그 줄)', (await B.clickButton('연장', '1시간 안에 끝납니다')) === 1);
    check('⑦ [연장] = 6자리 다시(대화창)', await B.waitText('영향이 큰 동작입니다', 10_000));
    await B.shot('11-devices-step-up.png');
    await B.type('[role="dialog"][aria-label="TOTP 다시"] input', await freshTotp());
    await B.click('[role="dialog"][aria-label="TOTP 다시"] button.bg-blue-600');
    check('⑦ 연장 끝 — 알림 글', await B.waitText('연장했습니다 — 끝', 15_000));
    const ext = dbGet<{ extended_at: string | null; last_call_at: string | null }>('SELECT extended_at, last_call_at FROM oauth_families WHERE id = ?', fams[1].id);
    check('⑦ 연장 칸이 지금 · 툴 호출 칸은 그대로', !!ext?.extended_at && Date.now() - Date.parse(ext.extended_at) < 60_000 && ext.last_call_at === null);
    const ev = dbGet<{ n: number }>("SELECT count(*) AS n FROM auth_events WHERE kind = 'oauth_extended'")?.n ?? 0;
    check('⑦ 기록 auth_events oauth_extended', ev === 1, String(ev));
    check('⑦ 그 줄이 다시 약 24시간', await B.waitGone('툴 호출이 24시간 없어 1시간 안에 끝납니다', 20_000));
    await B.shot('12-devices-extended.png', { full: true });
    // 옛 로그인(배포 전 — 로그인 + 24시간이 상한) = [연장] 꺼짐
    dbWrite('UPDATE oauth_families SET started_at = ?, absolute_at = ? WHERE id = ?', iso(Date.now() - 2 * HOUR), iso(Date.now() + 22 * HOUR), fams[0].id);
    check('⑦ 옛 로그인 = 그 줄에 (지금 끝 = 상한) 표시', await B.waitText('(지금 끝 = 상한)', 25_000));
    const disabled = await B.eval<number>(
      `Array.from(document.querySelectorAll('button')).filter((b) => b.textContent.trim() === '연장' && b.disabled && (b.title || '').includes('상한에 닿아')).length`,
    );
    check('⑦ 옛 로그인의 [연장] 단추는 꺼짐(까닭 = 상한)', disabled === 1, String(disabled));
    await B.shot('13-devices-legacy-cap.png', { full: true });
    check('⑦ [끊기]', (await B.clickButton('끊기', '(지금 끝 = 상한)')) === 1);
    check('⑦ 끊은 줄이 빠진다', await B.waitText('MCP 로그인을 끊었습니다', 15_000));
    const cut = dbGet<{ end_reason: string | null }>('SELECT end_reason FROM oauth_families WHERE id = ?', fams[0].id);
    check('⑦ 끊기 = 회수(revoked)', cut?.end_reason === 'revoked', String(cut?.end_reason));

    // 위생 — 허브 로그에 비밀번호 · 토큰 꼴이 없다
    const logs = readdirSync(join(OUT, 'logs')).map((f) => readFileSync(join(OUT, 'logs', f), 'utf8')).join('\n') + readFileSync(join(OUT, 'hub.log'), 'utf8');
    check('위생 — 허브 로그에 비밀번호 · 토큰 꼴 0', !logs.includes(password) && !/hub(at|rt)_[A-Za-z0-9_-]{20,}/.test(logs));
  } finally {
    cdp?.close();
    for (const p of procs.reverse()) killTree(p);
    await sleep(1500);
    for (const p of ['cred.json', 'keys', 'chrome']) rmSync(join(OUT, p), { recursive: true, force: true });
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, shots: existsSync(SHOTS) ? readdirSync(SHOTS).sort() : [] }, null, 2));
    note(`끝 — ${pass}/${results.length}`);
    if (pass !== results.length) process.exitCode = 1;
  }
}

main().catch((e: unknown) => {
  console.error(`실패: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  process.exitCode = 1;
});
