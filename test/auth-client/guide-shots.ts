// 사람 로그인 사용자 가이드(리포트 hub-auth-user-guide)의 화면 — 격리 허브(4150 · 4151 · 빈 DB · 허브 인증서) + 격리 대시보드(운영 서버 serve-ui.cjs
// 4152) + 헤드리스 Chrome(DevTools 4153 · 새 프로필)으로 실제 화면을 차례로 밟으며 PNG 를 찍는다. 라이브는 안 건드린다 — 마지막 한 장
// (/help/login 8 절)만 라이브의 열린 안내 페이지를 localhost 로 읽는다(새 브라우저 맥락 · 쿠키 0 · 그 절만 잘라 찍는다).
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 6자리 · 일회용 코드 · 첫 기기 코드 · 번호 · 쿠키 · 인가 코드 · 토큰)은 찍지도 출력하지도 않는다 —
//   스크립트가 파일 · 화면에서 읽어 넣고, 화면의 QR · 비밀 글자 · 두 자리 번호는 찍기 전에 흐리게, 키 폴더 경로는 자리표시로 바꾼다.
//   끝에 시험 계정(cred.json) · 키 폴더 · Chrome 프로필을 지운다.
//   NODE_EXTRA_CA_CERTS=<허브 CA> npx tsx test/auth-client/guide-shots.ts → results/guide/shots/*.png · reset-*.txt · manifest.json
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'guide');
const SHOTS = join(OUT, 'shots');
const LIVE_TLS = join(REPO, '..', 'mcphub-tls');
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4150, 4151, 4152, 4153];
const MCP = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const UI = `https://localhost:${UI_PORT}`;
const LIVE_HELP = 'https://localhost:4001/help/login';
const CALLBACK = 'http://localhost:51771/callback';
const [W, H] = [1280, 860];
const LOGIN = 'owner';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const note = (s: string) => console.log(`+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s · ${s}`);
async function waitFor(pred: () => boolean | Promise<boolean>, ms: number, every = 300): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(every);
  }
  return !!(await pred());
}
if (!process.env.NODE_EXTRA_CA_CERTS) throw new Error('NODE_EXTRA_CA_CERTS=<허브 CA> 로 돌린다');
if (!existsSync(CHROME)) throw new Error(`Chrome 이 없다: ${CHROME}`);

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
    HUB_TLS_DIR: LIVE_TLS,
    HUB_NOTICE_SWEEP_MS: '2000',
  };
}
/** 표만(계정 0개 — 첫 등록 화면부터 찍는다) */
function migrate(): void {
  for (const d of ['keys', 'files', 'repos', 'logs', 'shots']) mkdirSync(join(OUT, d), { recursive: true });
  const dbPath = join(OUT, 'hub.db');
  if (resolve(dbPath).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase()) throw new Error('라이브 DB');
  const names = [...readFileSync(join(REPO, 'test', 'setup-testdb.ts'), 'utf8').matchAll(/^ {2}'(\d{4}_[a-z0-9_]+)',$/gm)].map((m) => m[1]);
  if (names.length < 30) throw new Error(`마이그레이션 목록을 못 읽었다(${names.length})`);
  const mig = new Database(dbPath);
  mig.pragma('journal_mode = WAL');
  for (const n of names) mig.exec(readFileSync(join(REPO, 'drizzle', `${n}.sql`), 'utf8'));
  mig.close();
  note(`표 — 마이그레이션 ${names.length} · 계정 0`);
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

// ── Chrome DevTools(웹소켓 하나 · 맥락마다 탭 하나) ─────────────────────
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
// 아래 maskSecrets 는 toString 으로 브라우저에 보내 거기서 돈다 — 그 안의 `document` 는 브라우저 것이다. 시험 tsconfig 엔 DOM lib 이
// 없으므로(전역 lib 를 바꾸면 다른 파일의 타입이 흔들린다) 이 파일 안에서만(모듈 범위) 쓰는 만큼의 꼴을 밝힌다.
interface PageEl {
  style: { filter: string };
  textContent: string | null;
}
declare const document: { querySelectorAll(selector: string): ArrayLike<PageEl> };

/** 비밀 가리기 — 찍기 직전에 그 화면에서(화면의 글을 바꾸는 것은 이것뿐) */
function maskSecrets(): number {
  let n = 0;
  for (const e of Array.from(document.querySelectorAll('.qr, .secret, .num'))) {
    e.style.filter = 'blur(18px)';
    n++;
  }
  for (const c of Array.from(document.querySelectorAll('code'))) {
    const t = c.textContent ?? '';
    if (/^[A-Za-z]:[\\/]|[\\/]Users[\\/]|\/home\//.test(t)) {
      c.textContent = '<허브 PC 키 폴더>\\' + (t.split(/[\\/]/).pop() ?? '');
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
  ) {}
  static async open(cdp: Cdp, name: string, intercept = false): Promise<Tab> {
    const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId, name);
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.metrics(H);
    if (intercept) {
      // OAuth 콜백(Claude Code 가 받는 자리) — 네트워크로 안 보내고 주소만 받아 둔다(인가 코드는 찍지 않는다)
      cdp.on((m) => {
        if (m.sessionId !== sessionId || m.method !== 'Fetch.requestPaused') return;
        t.callbacks.push(String(m.params.request.url));
        const body = Buffer.from('<!doctype html><meta charset="utf-8"><title>로그인 끝</title><p>Claude Code 로 돌아가세요 — 이 창은 닫아도 됩니다.</p>').toString('base64');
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
  async has(text: string): Promise<boolean> {
    return this.eval<boolean>(`!!document.body && document.body.innerText.includes(${JSON.stringify(text)})`).catch(() => false);
  }
  async waitText(text: string, ms = 30_000): Promise<void> {
    if (!(await waitFor(() => this.has(text), ms, 300))) throw new Error(`${this.name}: "${text}" 가 안 보인다`);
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
  async mask(): Promise<number> {
    return this.eval<number>(`(${maskSecrets.toString()})()`);
  }
  /** 찍기 — full = 안쪽 스크롤 칸까지 펼쳐서 · from = 그 요소 위부터 끝까지 · 가린 화면이면 그사이 다시 그려지지 않았나 본다 */
  async shot(file: string, o: { full?: boolean; from?: string; masked?: boolean } = {}): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const origin = await this.eval<number>('performance.timeOrigin');
      if (o.masked) await this.mask();
      let clip: Record<string, number> | undefined;
      if (o.full) {
        const extra = await this.eval<number>(
          `(() => { let m = 0; for (const e of document.querySelectorAll('*')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) m = Math.max(m, e.scrollHeight - e.clientHeight) } return m })()`,
        );
        const docH = await this.eval<number>('document.documentElement.scrollHeight');
        await this.metrics(Math.min(3600, Math.max(H, docH, H + extra)));
        await sleep(900);
      }
      if (o.from) {
        const top = await this.eval<number>(`Math.max(0, document.querySelector(${JSON.stringify(o.from)}).getBoundingClientRect().top + scrollY - 12)`);
        const docH = await this.eval<number>('document.documentElement.scrollHeight');
        clip = { x: 0, y: top, width: W, height: Math.min(3000, docH - top), scale: 1 };
      }
      const r = await this.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
      if (o.full) await this.metrics(H);
      const same = (await this.eval<number>('performance.timeOrigin')) === origin;
      const still = !o.masked || (await this.eval<boolean>(`Array.from(document.querySelectorAll('.qr, .secret, .num')).every((e) => e.style.filter.includes('blur'))`));
      if (same && still) {
        writeFileSync(join(SHOTS, file), Buffer.from(r.data, 'base64'));
        note(`찍음 ${file}`);
        return;
      }
      note(`${file} — 찍는 사이 화면이 다시 그려졌다 · 다시`);
    }
    throw new Error(`${file}: 가린 채로 못 찍었다`);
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
/** 승인 화면 로그인 칸 — ID · 비밀번호 · 6자리 */
async function approveLogin(t: Tab, password: string): Promise<void> {
  await t.type('#login', LOGIN);
  await t.type('#pw', password);
  await t.type('#code', await freshTotp());
  await t.click('button[type="submit"]');
}
/** 대시보드 로그인 칸 */
async function dashLogin(t: Tab, password: string): Promise<void> {
  await t.type('input[aria-label="ID"]', LOGIN);
  await t.type('input[aria-label="비밀번호"]', password);
  await t.type('input[aria-label="6자리"]', await freshTotp());
  await t.click('form[aria-label="로그인"] button');
}
/** 다시 정하기 출력 — 경로 · 격리 포트를 자리표시로(그대로 보여 줄 수 있게) */
function cleanOut(s: string): string {
  const outs = [OUT, OUT.replace(/\\/g, '/')];
  let r = s;
  for (const o of outs) r = r.split(o).join('<허브 폴더>');
  return r
    .replace(/<허브 폴더>[\\/]keys[\\/]/g, '<허브 PC 키 폴더>\\')
    .replace(/<허브 폴더>[\\/]hub\.db/g, '<허브 DB>')
    .replace(new RegExp(`localhost:${API_PORT}`, 'g'), 'localhost:4001')
    .replace(/(^|\s)[A-Za-z]:[\\/][^\s]*/g, '$1<경로>'); // 드라이브 경로만(https:// 의 "s:/" 는 앞이 빈칸이 아니다)
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  migrate();
  const password = `Gd-${b64url(randomBytes(15))}`;
  writeFileSync(join(OUT, 'cred.json'), JSON.stringify({ login: LOGIN, password }));
  let cdp: Cdp | null = null;
  try {
    startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, hubEnv(), 'hub.log');
    if (!(await up(`${API}/health`))) throw new Error('격리 허브가 안 떴다');
    note('격리 허브 4150 · 4151');
    const uiEnv = { ...baseEnv(), PORT_UI: String(UI_PORT), PORT_API: String(API_PORT), HUB_TLS_DIR: LIVE_TLS, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' };
    const vite = join(REPO, 'hub-ui', 'node_modules', 'vite', 'bin', 'vite.js');
    const b = spawnSync(process.execPath, [vite, 'build', '--configLoader', 'bundle'], { cwd: join(REPO, 'hub-ui'), env: uiEnv, encoding: 'utf8', windowsHide: true });
    if (b.status !== 0) throw new Error(`대시보드 빌드 실패: ${(b.stderr || b.stdout).slice(-300)}`);
    startLogged(process.execPath, [join(REPO, 'hub-ui', 'serve-ui.cjs')], join(REPO, 'hub-ui'), uiEnv, 'ui.log');
    if (!(await up(`${UI}/`))) throw new Error('격리 대시보드가 안 떴다');
    note('격리 대시보드 4152');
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

    // ① 첫 등록(허브 PC 의 브라우저 = A)
    const A = await Tab.open(cdp, 'A');
    await A.goto(`${API}/setup`);
    await A.waitSel('#code');
    await A.shot('01-setup-form.png', { masked: true });
    await A.type('#code', keyFile('setup-code.txt'));
    await A.type('#login', LOGIN);
    await A.type('#pw', password);
    await A.type('#pw2', password);
    await A.click('button[type="submit"]');
    await A.waitSel('#totp');
    secret = base32Decode((await A.eval<string>(`document.querySelector('.secret').textContent`)).replace(/\s+/g, ''));
    await A.shot('02-setup-qr.png', { masked: true });
    await A.type('#totp', await freshTotp());
    await A.click('button[type="submit"]');
    await A.waitText('이 브라우저는 로그인된 상태입니다');
    await A.shot('03-setup-done.png');

    // ② 대시보드 로그인 화면(새 브라우저 = D)
    const D = await Tab.open(cdp, 'D');
    await D.goto(`${UI}/`);
    await D.waitText('MCP Agent Hub — 로그인');
    await sleep(500);
    await D.shot('04-dashboard-login.png');

    // ③ MCP 로그인 승인 화면(첫 기기가 될 브라우저 = B · 콜백은 가로챈다)
    const B = await Tab.open(cdp, 'B', true);
    const fb = await oauthStart();
    await B.goto(fb.url);
    await B.waitSel('#pw');
    await sleep(300);
    await B.shot('05-approve-login.png');
    await approveLogin(B, password);
    await B.waitSel('#dc');
    await B.shot('06-approve-device-code.png', { masked: true });
    await B.type('#dc', keyFile('device-code.txt'));
    await B.click('button[type="submit"]');
    await B.waitSel('button[value="allow"], input[value="allow"]');
    await B.shot('07-approve-consent.png');
    await B.click('button[value="allow"]');
    if (!(await waitFor(() => B.callbacks.length > 0, 20_000))) throw new Error('콜백이 안 왔다');
    const code = new URL(B.callbacks[0]).searchParams.get('code') ?? '';
    const tok = await fetch(`${MCP}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: fb.verifier, client_id: fb.clientId, redirect_uri: CALLBACK, resource: `${MCP}/mcp` }).toString(),
    });
    await tok.text();
    if (tok.status !== 200) throw new Error(`토큰 교환 ${tok.status}`);
    note('MCP 로그인 하나(가족 1)');

    // ④ 새 브라우저(C) — 번호 대기 화면
    const C = await Tab.open(cdp, 'C', true);
    const fc = await oauthStart();
    await C.goto(fc.url);
    await C.waitSel('#pw');
    await approveLogin(C, password);
    await C.waitSel('.num');
    await C.shot('08-new-browser-number.png', { masked: true });

    // ⑤ 화면 없는 머신의 짝짓기 요청 · 끝 임박 알림(가족 끝을 40분 뒤로 · 격리 DB)
    const pr = await fetch(`${API}/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'build-server', owner: 'ci@build-server' }) });
    await pr.text();
    if (pr.status !== 201) throw new Error(`짝짓기 요청 ${pr.status}`);
    const moved = dbWrite('UPDATE oauth_families SET absolute_at = ? WHERE ended_at IS NULL', new Date(Date.now() + 40 * 60_000).toISOString());
    note(`짝짓기 요청 1 · 가족 끝 당김 ${moved}`);
    await sleep(4500);

    // ⑥ 접속 기기 탭(승인된 기기 B 의 대시보드 — 승인 화면 로그인의 세션 그대로)
    await B.goto(`${UI}/#/devices`);
    await B.waitText('로그인 · 자격'); // 11-09 개편 — 경고판은 알림이 있을 때만(할 일)
    await B.waitText('build-server');
    await sleep(1500);
    await B.shot('09-devices-tab.png', { full: true });

    // ⑦ 다시 정하기(허브 PC 명령) — 기본 · --all 의 출력(경로는 자리표시)
    for (const [file, args] of [
      ['reset-plain.txt', ['owner']],
      ['reset-all.txt', ['owner', '--all']],
    ] as const) {
      const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/auth-reset.ts', ...args], { cwd: REPO, env: hubEnv(), encoding: 'utf8', windowsHide: true });
      writeFileSync(join(SHOTS, file), cleanOut(`${r.stdout}${r.stderr}`));
      note(`다시 정하기 ${args.join(' ')} — 종료 ${r.status}`);
    }
    await D.goto(`${UI}/`);
    await D.waitText('MCP Agent Hub — 로그인');
    await dashLogin(D, password);
    await D.waitSel('[role="alert"]');
    await sleep(300);
    await D.shot('10-login-reset-pending.png');
    await A.goto(`${API}/setup`);
    await A.waitText('비밀번호 · TOTP 다시 정하기');
    await A.shot('11-reset-setup.png', { masked: true });

    // ⑧ 휴대폰 안내(라이브의 열린 안내 페이지 · 새 브라우저 맥락 · 8 절만)
    const E = await Tab.open(cdp, 'E');
    await E.goto(LIVE_HELP);
    await E.waitSel('#phone');
    await E.shot('12-help-phone.png', { from: '#phone' });

    const files = readdirSync(SHOTS).sort();
    writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({ at: new Date().toISOString(), files }, null, 2));
    note(`끝 — ${files.length} 파일`);
  } finally {
    cdp?.close();
    for (const p of procs.reverse()) killTree(p);
    await sleep(1500);
    for (const p of ['cred.json', 'keys', 'chrome']) rmSync(join(OUT, p), { recursive: true, force: true });
  }
}

main().catch((e: unknown) => {
  console.error(`실패: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  process.exitCode = 1;
});
