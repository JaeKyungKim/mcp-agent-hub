// 접속 기기 탭 화면 그림(11-09 Claude Design 2차 시안 개편) — 격리 허브(4150 · 4151 · 빈 DB · 시험 인증서) + 격리 대시보드(운영 서버 serve-ui.cjs 4152) +
// 헤드리스 Chrome(DevTools 4153 · 새 프로필)으로 데스크톱 · 폰 화면을 찍는다. 라이브 무관.
// 자료: 실제 길 = 첫 등록 · MCP 로그인 승인(첫 기기 코드 → 이 브라우저가 승인된 기기) · 새 브라우저 번호 대기 · 짝짓기 요청 · MCP 세션(initialize ·
//   툴 호출로 결속) / 격리 DB 씨앗 = 로그인 둘 더(곧 끝 · 상한) · 스크립트 토큰 · 기기 토큰 셋(보통 · 곧 끝 · 끝남) · 승인된 브라우저 하나 · 알림 셋 ·
//   하루 셈(세션 · 셸) 사흘. 주소는 예시 사설 대역(192.168.1.x) — 격리 허브가 루프백 앞단을 믿게 하고(HUB_TRUSTED_PROXIES) X-Forwarded-For 로 싣는다.
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 6자리 · 일회용 코드 · 첫 기기 코드 · 쿠키 · 토큰)은 찍지도 출력하지도 않는다 — 찍는 것은 접속 기기 탭뿐 ·
//   끝에 시험 계정(cred.json) · 키 폴더 · Chrome 프로필을 지운다.
//   npx tsx test/auth-client/devices-shots.ts → results/devices-shots/shots/*.png · results.json
//   (인증서 = HUB_E2E_TLS_DIR(그때는 NODE_EXTRA_CA_CERTS=<그 폴더>/ca.pem 도) › 그때 만든 시험 인증서(test/tls-fixture.ts))
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import Database from 'better-sqlite3';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';
import { fixtureTlsDir } from '../tls-fixture';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'devices-shots');
const SHOTS = join(OUT, 'shots');
const OWN_TLS = !process.env.HUB_E2E_TLS_DIR;
const TLS = process.env.HUB_E2E_TLS_DIR ?? fixtureTlsDir();
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4150, 4151, 4152, 4153];
const MCP = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const UI = `https://localhost:${UI_PORT}`;
const CALLBACK = 'http://localhost:51771/callback';
const [W, H] = [1280, 900];
const [PW, PH] = [390, 844];
const LOGIN = 'owner';
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 예시 사설 대역(실제 망이 아니다 — 위생 게이트가 받는 대역) */
const IP = { mac: '192.168.1.115', hub: '192.168.1.210', newBrowser: '192.168.1.140', win: '192.168.1.110' };
const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15',
  codeTab: 'claude-code/2.1.317 (claude-desktop, agent-sdk/0.3.317)',
  cli: 'claude-code/2.1.317 (cli)',
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const note = (s: string) => console.log(`+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s · ${s}`);
const results: Array<{ name: string; ok: boolean; extra: string }> = [];
function check(name: string, ok: boolean, extra = ''): boolean {
  results.push({ name, ok, extra });
  note(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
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
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(join(TLS, 'ca.pem'), 'utf8')]);
  process.env.NODE_EXTRA_CA_CERTS = join(TLS, 'ca.pem');
} else if (!process.env.NODE_EXTRA_CA_CERTS) throw new Error('HUB_E2E_TLS_DIR 를 주면 NODE_EXTRA_CA_CERTS=<그 폴더의 ca.pem> 도 준다');
if (!existsSync(CHROME)) throw new Error(`Chrome 이 없다: ${CHROME}`);

// ── 격리 허브 · 대시보드 ─────────────────────────────────────────
const STRIP = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|FEATURE_GUIDE_CLONES_DIR$|PORT_MCP$|PORT_API$|PORT_UI$)/;
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !STRIP.test(k)) env[k] = v;
  return env;
}
const dbPath = () => {
  const p = join(OUT, 'hub.db');
  if (resolve(p).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  return p;
};
function hubEnv(): Record<string, string> {
  return {
    ...baseEnv(),
    DB_PATH: dbPath(),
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
    // 예시 주소를 싣는 길 — 루프백 앞단(이 스크립트 · 대시보드 프록시)의 X-Forwarded-For 를 믿는다(격리 허브만)
    HUB_TRUSTED_PROXIES: '127.0.0.1,::1',
  };
}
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
function withDb<T>(fn: (d: Database.Database) => T, readonly = false): T {
  const d = new Database(dbPath(), { fileMustExist: true, readonly });
  try {
    return fn(d);
  } finally {
    d.close();
  }
}
const iso = (ms: number) => new Date(ms).toISOString();
const hex = (n: number) => randomBytes(n).toString('hex');
const localDay = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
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

// ── Chrome DevTools ─────────────────────────────────────────────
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
class Tab {
  callbacks: string[] = [];
  private constructor(
    private cdp: Cdp,
    private sid: string,
    readonly name: string,
  ) {}
  /** 새 맥락(새 쿠키 통 = 새 브라우저) · User-Agent · 예시 주소(X-Forwarded-For) */
  static async open(cdp: Cdp, name: string, o: { ua: string; ip?: string; intercept?: boolean }): Promise<Tab> {
    const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId, name);
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.send('Network.enable');
    await t.send('Network.setUserAgentOverride', { userAgent: o.ua });
    if (o.ip) await t.send('Network.setExtraHTTPHeaders', { headers: { 'X-Forwarded-For': o.ip } });
    await t.metrics(W, H, false);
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
  metrics(width: number, height: number, mobile: boolean): Promise<any> {
    return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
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
  async waitText(text: string, ms = 30_000): Promise<boolean> {
    return waitFor(async () => (await this.text()).includes(text), ms, 300);
  }
  async waitSel(sel: string, ms = 30_000): Promise<void> {
    const ok = await waitFor(async () => !!(await this.eval<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`).catch(() => false)), ms, 300);
    if (!ok) throw new Error(`${this.name}: ${sel} 가 안 보인다`);
  }
  async type(sel: string, text: string): Promise<void> {
    await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ''; return true })()`);
    await this.send('Input.insertText', { text });
  }
  async click(sel: string): Promise<void> {
    await this.eval(`(() => { document.querySelector(${JSON.stringify(sel)}).click(); return true })()`);
  }
  /** 접속 기기 탭은 안쪽 칸이 스크롤한다 — 그 칸의 전체 높이로 늘려 찍는다 */
  async shot(file: string, width: number, height: number, mobile: boolean): Promise<void> {
    await this.metrics(width, height, mobile);
    await sleep(800);
    const extra = await this.eval<number>(
      `(() => { let m = 0; for (const e of document.querySelectorAll('*')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) m = Math.max(m, e.scrollHeight - e.clientHeight) } return m })()`,
    );
    await this.metrics(width, Math.min(9000, height + extra), mobile);
    await sleep(900);
    // 옆으로 넘침 — 탭의 스크롤 칸이 가로로 넘치면(카드가 화면 밖으로) 빨강
    const wide = await this.eval<number>(
      `(() => { let m = 0; for (const e of document.querySelectorAll('main *')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY)) m = Math.max(m, e.scrollWidth - e.clientWidth) } return m })()`,
    );
    check(`${file} — 옆으로 넘침 0`, wide <= 1, `${wide}px`);
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await this.metrics(W, H, false);
    writeFileSync(join(SHOTS, file), Buffer.from(r.data, 'base64'));
    note(`찍음 ${file}(${width}px)`);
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
/** 콜백 주소 → access 토큰(이 스크립트의 MCP 세션이 쓴다 · 출력하지 않는다) */
async function exchange(t: Tab, start: { clientId: string; verifier: string }): Promise<string> {
  if (!(await waitFor(() => t.callbacks.length >= 1, 20_000))) throw new Error('콜백이 안 왔다');
  const code = new URL(t.callbacks[0]).searchParams.get('code') ?? '';
  const tok = await fetch(`${MCP}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': IP.hub },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: start.verifier, client_id: start.clientId, redirect_uri: CALLBACK, resource: `${MCP}/mcp` }).toString(),
  });
  const body = (await tok.json()) as { access_token?: string };
  if (tok.status !== 200 || !body.access_token) throw new Error(`토큰 교환 ${tok.status}`);
  return body.access_token;
}

// ── MCP 세션(주소별 접속 카드의 재료 · 열어 둔다) ─────────────────────
interface McpOpen {
  ip?: string;
  ua: string;
  client: { name: string; version: string };
  bearer?: string;
}
async function mcpPost(sid: string | null, o: McpOpen, body: unknown): Promise<{ sid: string | null; status: number }> {
  const r = await fetch(`${MCP}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'user-agent': o.ua,
      ...(o.ip ? { 'x-forwarded-for': o.ip } : {}),
      ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
      ...(sid ? { 'mcp-session-id': sid } : {}),
    },
    body: JSON.stringify(body),
  });
  await r.text();
  return { sid: r.headers.get('mcp-session-id') ?? sid, status: r.status };
}
let rpc = 0;
/** initialize → initialized → (등록 · 결속 툴 호출) — 세션은 닫지 않는다(close = 기동 뒤 수에만 남긴다) */
async function mcpSession(o: McpOpen, agent?: { workspace: string; project: string; laptop: string }, close = false): Promise<void> {
  const init = await mcpPost(null, o, { jsonrpc: '2.0', id: ++rpc, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: o.client } });
  if (!init.sid) throw new Error(`initialize 실패(${init.status})`);
  await mcpPost(init.sid, o, { jsonrpc: '2.0', method: 'notifications/initialized' });
  if (agent) {
    await mcpPost(init.sid, o, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name: 'register_agent', arguments: { ...agent, name: `${agent.project} ${agent.laptop}` } } });
    await mcpPost(init.sid, o, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name: 'read_messages', arguments: { agent_id: `${agent.workspace}-${agent.project}-${agent.laptop}` } } });
  }
  if (close) {
    await fetch(`${MCP}/mcp`, { method: 'DELETE', headers: { 'mcp-session-id': init.sid, 'user-agent': o.ua, ...(o.ip ? { 'x-forwarded-for': o.ip } : {}), ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}) } });
  }
}

// ── 격리 DB 씨앗(화면에 시안과 같은 꼴의 줄이 보이게 · 값은 예시) ─────────
function seed(now: number): void {
  withDb((d) => {
    const userId = (d.prepare('SELECT id FROM hub_users LIMIT 1').get() as { id: string }).id;
    const client = (d.prepare('SELECT client_id AS c FROM oauth_clients ORDER BY created_at LIMIT 1').get() as { c: string }).c;
    const fam = d.prepare(
      'INSERT INTO oauth_families (id, user_id, client_id, started_at, absolute_at, last_refresh_at, last_call_at, extended_at, start_ip, last_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    // 곧 끝 — 툴 호출이 23시간 20분 없음(쉬는 끝 = [연장] 안내)
    fam.run(`fam_${hex(8)}`, userId, client, iso(now - 3 * DAY), iso(now + 10 * DAY), iso(now - 2 * HOUR), iso(now - 23 * HOUR - 20 * MIN), null, IP.mac, IP.mac);
    // 상한에 닿은 로그인(13일째 · 끝 = 상한 40분 뒤 → [연장] 꺼짐)
    const capped = `fam_${hex(8)}`;
    fam.run(capped, userId, client, iso(now - 13 * DAY), iso(now + 40 * MIN), iso(now - HOUR), iso(now - 30 * MIN), iso(now - 3 * HOUR), IP.win, IP.win);
    d.prepare('INSERT INTO script_tokens (id, hash, family_id, created_at, note, issued_agent, issued_ip, last_used_at, last_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      `st_${hex(8)}`,
      hex(32),
      capped,
      iso(now - 2 * DAY),
      'run-on-machine.sh',
      'team_a-sims-a',
      IP.win,
      iso(now - 12 * MIN),
      IP.win,
    );
    const dvt = d.prepare('INSERT INTO device_tokens (id, hash, user_id, name, owner_label, bound_ip, created_at, expires_at, last_used_at, last_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    dvt.run(`dvt_${hex(6)}`, hex(32), userId, 'build-box', 'ci@build-box', IP.mac, iso(now - 2 * DAY), iso(now + 28 * DAY), iso(now - 5 * MIN), IP.mac);
    dvt.run(`dvt_${hex(6)}`, hex(32), userId, 'lab-pi', 'jk@lab-pi', IP.mac, iso(now - 25 * DAY), iso(now + 4 * DAY), iso(now - DAY), IP.mac);
    dvt.run(`dvt_${hex(6)}`, hex(32), userId, 'old-runner', null, IP.win, iso(now - 40 * DAY), iso(now - DAY), iso(now - 12 * DAY), IP.win);
    d.prepare('INSERT INTO hub_devices (id, user_id, label, approved_at, approved_via, ip, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      createHash('sha256').update(hex(16)).digest('hex'),
      userId,
      UA.safariMac,
      iso(now - DAY),
      'number',
      IP.mac,
      iso(now - 3 * HOUR),
    );
    const ntc = d.prepare('INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at, resolved_at, acked_at, acked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    ntc.run(
      `ntc_${hex(6)}`,
      'agent_two_devices',
      'agent',
      'team_a-sims-b',
      'high',
      'team_a-sims-b 를 두 기기가 24시간 안에 같이 썼습니다(지금 client:… (…115) · 앞서 client:… (…110)) — 막지 않았습니다. 같은 ID 를 두 머신이 쓰면 메시지 · 잠금이 섞입니다 — 사람이 확인합니다.',
      iso(now - 25 * MIN),
      null,
      null,
      null,
    );
    ntc.run(`ntc_${hex(6)}`, 'reuse', 'client', client, 'high', 'claude-code (mcp-agent-hub)(…110) 의 로그인 토큰이 두 번 쓰였습니다(재사용 감지 — 허브가 그 로그인을 끝냈습니다).', iso(now - 5 * HOUR), null, iso(now - 4 * HOUR), 'abcdef012345');
    const days = [0, 1, 2].map((i) => localDay(now - i * DAY));
    const daily = d.prepare('INSERT INTO mcp_auth_daily (day, kind, ip, client, sessions) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET sessions = sessions + excluded.sessions');
    for (const [i, day] of days.entries()) {
      if (i === 0) daily.run(day, 'none', IP.mac, 'claude-code', 2);
      daily.run(day, 'oauth', IP.hub, 'claude-code', [8, 5, 6][i]);
      daily.run(day, 'device', IP.mac, 'hub_mcp.py', [2, 1, 1][i]);
      daily.run(day, 'ops', '127.0.0.1', 'mcp-call-script', 1);
      daily.run(day, 'script', IP.win, 'node', [4, 3, 3][i]);
    }
    const shell = d.prepare('INSERT INTO shell_auth_daily (day, route, kind, ip, requests) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET requests = requests + excluded.requests');
    shell.run(days[0], 'images', 'none', '127.0.0.1', 13);
    shell.run(days[0], 'extend', 'none', IP.mac, 6);
    shell.run(days[0], 'claims', 'none', IP.mac, 2);
    shell.run(days[0], 'release', 'none', IP.mac, 1);
    shell.run(days[0], 'wait', 'script', IP.win, 9);
    shell.run(days[1], 'wait', 'script', IP.win, 7);
  });
  note('씨앗 — 로그인 둘 · 스크립트 토큰 · 기기 토큰 셋 · 승인된 브라우저 · 알림 둘 · 하루 셈 사흘');
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  migrate();
  const password = `DS-${b64url(randomBytes(15))}`;
  writeFileSync(join(OUT, 'cred.json'), JSON.stringify({ login: LOGIN, password }));
  let cdp: Cdp | null = null;
  try {
    startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, hubEnv(), 'hub.log');
    if (!(await up(`${API}/health`))) throw new Error('격리 허브가 안 떴다');
    note(`격리 허브 ${MCP_PORT} · ${API_PORT}`);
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

    // ① 첫 등록(허브 PC 직접 · 예시 주소 없이) — 그 세션이 대시보드 로그인 하나(Safari · Mac)
    const A = await Tab.open(cdp, 'A', { ua: UA.safariMac });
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
    check('① 첫 등록', await waitFor(() => withDb((d) => (d.prepare('SELECT count(*) n FROM hub_users').get() as { n: number }).n === 1, true), 20_000));

    // ② MCP 로그인 승인(B · 첫 기기 코드 → 이 브라우저가 승인된 기기 · Chrome · Windows · 예시 주소)
    const B = await Tab.open(cdp, 'B', { ua: UA.chromeWin, ip: IP.hub, intercept: true });
    const fb = await oauthStart();
    await B.goto(fb.url);
    await B.waitSel('#pw');
    await B.type('#login', LOGIN);
    await B.type('#pw', password);
    await B.type('#code', await freshTotp());
    await B.click('button[type="submit"]');
    await B.waitSel('#dc');
    await B.type('#dc', keyFile('device-code.txt'));
    await B.click('button[type="submit"]');
    await B.waitSel('button[value="allow"]');
    await B.click('button[value="allow"]');
    const access = await exchange(B, fb);
    check('② MCP 로그인 하나(승인된 기기 B)', !!access);

    // ③ 새 브라우저(C · 번호 대기) · 짝짓기 요청(화면 없는 머신)
    const C = await Tab.open(cdp, 'C', { ua: UA.chromeWin, ip: IP.newBrowser });
    const fc = await oauthStart();
    await C.goto(fc.url);
    await C.waitSel('#pw');
    await C.type('#login', LOGIN);
    await C.type('#pw', password);
    await C.type('#code', await freshTotp());
    await C.click('button[type="submit"]');
    await C.waitSel('.num');
    const pr = await fetch(`${API}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': IP.mac },
      body: JSON.stringify({ name: 'sims-b', owner: 'jk@sims-b' }),
    });
    await pr.text();
    check('③ 새 브라우저 번호 대기 · 짝짓기 요청', pr.status === 201, String(pr.status));

    // ④ MCP 세션 — 한 주소에 노트북 이름 셋(경고) · 인증 없음 · MCP 로그인 섞임 · 스크립트 · mcp-remote · 허브 PC 운영 스크립트(루프백)
    const ws = 'team_a';
    for (const laptop of ['mac', 'a', 'b']) await mcpSession({ ip: IP.mac, ua: UA.codeTab, client: { name: 'claude-code', version: '2.1.317' } }, { workspace: ws, project: 'proj_x', laptop });
    await mcpSession({ ip: IP.mac, ua: 'python-urllib/3.12', client: { name: 'hub_mcp.py', version: '1.0' } }, undefined, true);
    await mcpSession({ ip: IP.hub, ua: UA.codeTab, client: { name: 'claude-code', version: '2.1.317' }, bearer: access }, { workspace: 'mcp_hub', project: 'hub_core', laptop: 'win' });
    await mcpSession({ ip: IP.hub, ua: UA.codeTab, client: { name: 'claude-code', version: '2.1.317' } });
    await mcpSession({ ip: IP.hub, ua: 'node', client: { name: 'local-agent-mode-mcp (via mcp-remote 0.16.1)', version: '0.16.1' }, bearer: access });
    await mcpSession({ ua: 'node', client: { name: 'mcp-call-script', version: '1.0' } });
    note('MCP 세션 — 주소 둘 + 루프백');

    seed(Date.now());

    // ⑤ 접속 기기 탭(승인된 기기 B — 승인 화면 로그인의 세션 그대로)
    await B.goto(`${UI}/#/devices`);
    check('⑤ 탭이 떴다(로그인 · 자격)', await B.waitText('로그인 · 자격', 30_000));
    check('⑤ 할 일(기다리는 요청 둘 · 경고판)', (await B.waitText('기다리는 요청', 20_000)) && (await B.waitText('경고판', 5_000)));
    check('⑤ 주소 카드 — 인증 배지 섞임', (await B.waitText('인증 없음', 20_000)) && (await B.waitText('MCP 로그인 1', 5_000)));
    check('⑤ MCP 로그인 셋 · 상한 줄', await B.waitText('(지금 끝 = 상한)', 20_000));
    check('⑤ 대시보드 로그인 — 남은 시간 · 먼저 닿는 끝', await B.waitText('에 먼저 닿음', 20_000));
    check('⑤ 지표 — 2a-3 준비', await B.waitText('2a-3 준비', 10_000));
    await sleep(1500);
    await B.shot('01-devices-desktop.png', W, H, false);
    await B.shot('02-devices-phone.png', PW, PH, true);
    const txt = await B.text();
    check('위생 — 화면에 비밀 꼴 없음', !txt.includes(password) && !/hub(at|rt|st|dev)_[A-Za-z0-9_-]{20,}/.test(txt));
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
