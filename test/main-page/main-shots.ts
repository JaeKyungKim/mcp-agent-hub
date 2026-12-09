// 메인 화면(Flow 탭) 개편 ③ 실행 시험 — 라이브 DB 의 읽기 전용 사본 위에서 격리 허브 + 격리 대시보드 + 헤드리스 Chrome 으로
// 실제 화면을 밟고 그림을 찍는다(기획 hub-main-page-plan #2196 §06 ③ · 소유자 11-07 "추천대로").
//
// ⛔ 라이브를 건드리지 않는다: 라이브 hub.db 는 읽기 전용 연결(readonly · fileMustExist)에서 `VACUUM INTO` 로 **저장소 밖** 임시 폴더에
//    사본을 만들고(끝나면 지운다 · 커밋 0) · 격리 허브 = 4150 · 4151(HUB_HOST=127.0.0.1 · HUB_TLS=off → 로그인 모드 off — 사본 속 실제 계정으로
//    로그인하지 않는다) · 격리 대시보드 = 4152(운영 서버 serve-ui.cjs · 평문) · Chrome DevTools = 4153(새 프로필).
// ⛔ 그림의 메시지 · 인계 · 컨텍스트 본문은 찍기 전에 흐리게 한다(.md-body · 본문 칸) — 그림은 test/main-page/results/(git 무시) 에만.
// 사본에 0041 은 배포와 같은 길(scripts/apply-sql.ts)로 얹고 걸린 시간을 잰다(덮는 색인 만들기 = messages 한 번 끝까지).
//   npx tsx test/main-page/main-shots.ts [워크스페이스=mcp_hub] → results/shots/*.png · results/report.json
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results');
const SHOTS = join(OUT, 'shots');
/** 메인 체크아웃 = git 공용 폴더(.git)의 부모 — worktree 에서 돌려도 메인 체크아웃에서 돌려도 같은 자리(worktree 깊이에 기대지 않는다) */
function mainCheckout(): string | null {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: REPO, encoding: 'utf8', windowsHide: true });
  const common = r.status === 0 ? r.stdout.trim() : '';
  return common ? dirname(resolve(common)) : null;
}
const MAIN = mainCheckout();
/** 라이브 DB = 메인 체크아웃의 hub.db(실행 폴더의 DB_PATH 가 가리키는 자리) — 못 찾으면 MAIN_SHOTS_LIVE_DB 를 요구하며 멈춘다(추측하지 않는다) */
const LIVE_DB = process.env.MAIN_SHOTS_LIVE_DB ?? (MAIN && existsSync(join(MAIN, 'hub.db')) ? join(MAIN, 'hub.db') : '');
if (!LIVE_DB) throw new Error('라이브 DB 를 못 찾았다 — MAIN_SHOTS_LIVE_DB=<메인 체크아웃의 hub.db> 로 돌린다');
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WS = process.argv[2] ?? 'mcp_hub';
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4150, 4151, 4152, 4153];
const API = `http://127.0.0.1:${API_PORT}`;
const UI = `http://127.0.0.1:${UI_PORT}`;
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
if (!existsSync(CHROME)) throw new Error(`Chrome 이 없다: ${CHROME}`);
if (!existsSync(LIVE_DB)) throw new Error(`라이브 DB 가 없다: ${LIVE_DB}`);

const TMP = mkdtempSync(join(tmpdir(), 'mcphub-main-shots-'));
const COPY = join(TMP, 'hub.db');
const within = (p: string, dir: string) => resolve(p).toLowerCase().startsWith(resolve(dir).toLowerCase());
if (within(TMP, REPO) || (MAIN && within(TMP, MAIN))) throw new Error('사본은 저장소 밖에');

// ── 사본 · 0041 ───────────────────────────────────────────────────────
function copyLive(): void {
  const live = new Database(LIVE_DB, { readonly: true, fileMustExist: true });
  try {
    live.prepare('VACUUM INTO ?').run(COPY);
  } finally {
    live.close();
  }
  note(`사본(읽기 전용 연결에서 VACUUM INTO) → 저장소 밖 임시 폴더`);
}
function applyMigration(): number {
  const a = Date.now();
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/apply-sql.ts', 'drizzle/0041_main_page.sql'], {
    cwd: REPO,
    env: { ...baseEnv(), DB_PATH: COPY },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (r.status !== 0) throw new Error(`apply-sql 실패: ${(r.stderr || r.stdout).slice(-300)}`);
  const ms = Date.now() - a;
  note(`0041 적용(apply-sql · 사본) ${ms}ms — ${r.stdout.trim().split('\n').pop()}`);
  return ms;
}

const STRIP = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|FEATURE_GUIDE_CLONES_DIR$|PORT_MCP$|PORT_API$|PORT_UI$|NODE_EXTRA_CA_CERTS$)/;
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !STRIP.test(k)) env[k] = v;
  return env;
}
function hubEnv(): Record<string, string> {
  return {
    ...baseEnv(),
    DB_PATH: COPY,
    HUB_DATA_DIR: TMP,
    HUB_KEYS_DIR: join(TMP, 'keys'),
    HUB_FILES_DIR: join(TMP, 'files'),
    FEATURE_GUIDE_REPOS: '{}',
    FEATURE_GUIDE_CLONES_DIR: join(TMP, 'repos'),
    HUB_HOST: '127.0.0.1',
    HUB_TLS: 'off',
    PORT_MCP: String(MCP_PORT),
    PORT_API: String(API_PORT),
    LOG_DIR: join(TMP, 'logs'),
  };
}
const procs: ChildProcess[] = [];
function startLogged(cmd: string, args: string[], cwd: string, env: Record<string, string>, log: string): ChildProcess {
  const fd = openSync(join(TMP, log), 'w');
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

// ── Chrome DevTools ─────────────────────────────────────────────────
type Any = any;
type Msg = { id?: number; method?: string; result?: Any; error?: { message: string }; sessionId?: string };
class Cdp {
  private n = 0;
  private wait = new Map<number, { res: (v: Any) => void; rej: (e: Error) => void }>();
  private constructor(private ws: WebSocket) {
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Msg;
      if (m.id !== undefined && this.wait.has(m.id)) {
        const w = this.wait.get(m.id)!;
        this.wait.delete(m.id);
        if (m.error) w.rej(new Error(m.error.message));
        else w.res(m.result);
      }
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
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Any> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => this.wait.set(id, { res, rej }));
  }
  close(): void {
    this.ws.close();
  }
}
/** 본문 흐리기 — 찍기 직전 그 화면에서(메시지 markdown · 인계 · 컨텍스트 본문 칸) · 브라우저에서 도는 글(이 파일은 DOM 타입 없이 검사한다) */
const BLUR_BODIES = `(() => {
  let n = 0;
  const sel = '.md-body, [aria-label="누른 항목"] .whitespace-pre-wrap, [aria-label="누른 항목"] pre, [aria-label="누른 항목"] li';
  for (const e of Array.from(document.querySelectorAll(sel))) { e.style.filter = 'blur(5px)'; n++; }
  return n;
})()`;
class Tab {
  private constructor(
    private cdp: Cdp,
    private sid: string,
    private w: number,
    private h: number,
    private mobile: boolean,
  ) {}
  static async open(cdp: Cdp, w: number, h: number, mobile = false): Promise<Tab> {
    const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId, w, h, mobile);
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.size(h);
    return t;
  }
  send(method: string, params: Record<string, unknown> = {}): Promise<Any> {
    return this.cdp.send(method, params, this.sid);
  }
  size(height: number): Promise<Any> {
    return this.send('Emulation.setDeviceMetricsOverride', { width: this.w, height, deviceScaleFactor: this.mobile ? 2 : 1, mobile: this.mobile });
  }
  async eval<T>(expr: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`스크립트 오류 ${String(r.exceptionDetails.text).slice(0, 120)}`);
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
    if (!(await waitFor(() => this.has(text), ms, 300))) throw new Error(`"${text}" 가 안 보인다`);
  }
  async click(sel: string): Promise<void> {
    const ok = await this.eval<boolean>(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true })()`);
    if (!ok) throw new Error(`${sel} 가 없다`);
  }
  async shot(file: string, full = false): Promise<void> {
    const n = await this.eval<number>(BLUR_BODIES);
    if (full) {
      const docH = await this.eval<number>('Math.max(document.documentElement.scrollHeight, ...Array.from(document.querySelectorAll("*")).map((e) => e.scrollHeight))');
      await this.size(Math.min(4000, Math.max(this.h, docH)));
      await sleep(700);
      await this.eval<number>(BLUR_BODIES);
    }
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    if (full) await this.size(this.h);
    writeFileSync(join(SHOTS, file), Buffer.from(r.data, 'base64'));
    note(`찍음 ${file}(흐린 본문 칸 ${n})`);
  }
}

async function timed(url: string): Promise<{ ms: number; bytes: number; status: number; body: string }> {
  const a = performance.now();
  const r = await fetch(url);
  const body = await r.text();
  return { ms: Math.round((performance.now() - a) * 10) / 10, bytes: Buffer.byteLength(body), status: r.status, body };
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(SHOTS, { recursive: true });
  for (const d of ['keys', 'files', 'repos', 'logs']) mkdirSync(join(TMP, d), { recursive: true });
  const report: Record<string, unknown> = { workspace: WS, at: new Date().toISOString() };
  let cdp: Cdp | null = null;
  try {
    copyLive();
    report.migrateMs = applyMigration();
    startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, hubEnv(), 'hub.log');
    if (!(await up(`${API}/health`))) throw new Error('격리 허브가 안 떴다');
    note('격리 허브 4150 · 4151(평문 · 루프백 · 로그인 모드 off)');

    // 응답 — 크기 · 시간(두 번째 = 데운 뒤) · 본문 칸 없음 · 304
    const urls = {
      now: `${API}/workspaces/${WS}/now`,
      threads: `${API}/workspaces/${WS}/threads`,
      history: `${API}/workspaces/${WS}/history`,
    };
    const api: Record<string, unknown> = {};
    for (const [k, u] of Object.entries(urls)) {
      await timed(u);
      const r = await timed(u);
      if (r.status !== 200) throw new Error(`${k} → ${r.status}`);
      const j = JSON.parse(r.body);
      if (/"content"\s*:/.test(r.body)) throw new Error(`${k} 에 content 칸`);
      const tag = (await fetch(u)).headers.get('etag');
      const again = await fetch(u, { headers: tag ? { 'if-none-match': tag } : {} });
      api[k] = { ms: r.ms, bytes: r.bytes, notModified: again.status === 304, summary: summarize(k, j) };
    }
    report.api = api;
    note(`응답 ${JSON.stringify(api)}`);

    // 대시보드
    const uiEnv = { ...baseEnv(), PORT_UI: String(UI_PORT), PORT_API: String(API_PORT), HUB_TLS: 'off', HUB_HOST: '127.0.0.1', VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' };
    const vite = join(REPO, 'hub-ui', 'node_modules', 'vite', 'bin', 'vite.js');
    const b = spawnSync(process.execPath, [vite, 'build', '--configLoader', 'bundle'], { cwd: join(REPO, 'hub-ui'), env: uiEnv, encoding: 'utf8', windowsHide: true });
    if (b.status !== 0) throw new Error(`대시보드 빌드 실패: ${(b.stderr || b.stdout).slice(-300)}`);
    report.build = (b.stdout.match(/dist\/assets\/index-[^\s]+\.js\s+[\d.,]+ kB[^\n]*/) ?? [''])[0].replace(/\s+/g, ' ');
    startLogged(process.execPath, [join(REPO, 'hub-ui', 'serve-ui.cjs')], join(REPO, 'hub-ui'), uiEnv, 'ui.log');
    if (!(await up(`${UI}/`))) throw new Error('격리 대시보드가 안 떴다');
    note(`격리 대시보드 4152 · 빌드 ${report.build}`);

    startLogged(
      CHROME,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--lang=ko-KR', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${join(TMP, 'chrome')}`, 'about:blank'],
      TMP,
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
    note('헤드리스 Chrome 4153');

    const pick = `(() => { const s = document.querySelector('header select, select'); if (!s) return false; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(WS)}); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value === ${JSON.stringify(WS)} })()`;

    // ① 넓은 화면
    const D = await Tab.open(cdp, 1440, 900);
    await D.goto(`${UI}/#/flow`);
    await D.waitText('지금 기다리는 것');
    if (!(await D.eval<boolean>(pick))) throw new Error('워크스페이스를 못 골랐다');
    await waitFor(() => D.has('대화 줄기'), 10_000);
    await waitFor(async () => !(await D.has('불러오는 중…')), 20_000, 300);
    await sleep(800);
    await D.shot('01-desktop.png');
    report.consoleErrors = await D.eval<number>('0');
    // ② 기다리는 것 하나(질문이 있으면 질문 · 없으면 첫 줄) → 누른 항목
    const waitSel = (await D.eval<boolean>(`!!document.querySelector('[data-wait="question"]')`)) ? '[data-wait="question"]' : '[data-wait]';
    if (await D.eval<boolean>(`!!document.querySelector(${JSON.stringify(waitSel)})`)) {
      await D.click(waitSel);
      await sleep(1200);
      await D.shot('02-desktop-wait-item.png');
    }
    // ③ 대화 줄기 하나 → 줄기 본문
    if (await D.eval<boolean>(`!!document.querySelector('[data-thread]')`)) {
      await D.click('[data-thread]');
      await waitFor(async () => !(await D.has('불러오는 중…')), 10_000);
      await sleep(800);
      await D.shot('03-desktop-thread.png');
    }
    // ④ 히스토리 크게 보기 · ⑤ 앞 날
    await D.click('button[aria-label="닫기"]').catch(() => {});
    await D.eval<boolean>(`(() => { const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent === '크게 보기'); b?.click(); return !!b })()`);
    await sleep(800);
    await D.shot('04-desktop-history-wide.png');
    await D.click('button[aria-label="앞 날"]');
    await waitFor(async () => !(await D.has('불러오는 중…')), 10_000);
    await sleep(800);
    await D.shot('05-desktop-history-prev-day.png');

    // ⑥ 폰(390 × 844) — 기다림 → 줄기 → 히스토리로 쌓인다
    const P = await Tab.open(cdp, 390, 844, true);
    await P.goto(`${UI}/#/flow`);
    await P.waitText('지금 기다리는 것');
    await P.eval<boolean>(pick);
    await waitFor(async () => !(await P.has('불러오는 중…')), 20_000, 300);
    await sleep(800);
    await P.shot('06-phone-top.png');
    await P.shot('07-phone-full.png', true);
    const order = await P.eval<number[]>(`['지금 기다리는 것', '대화 줄기', '실행 히스토리'].map((l) => { const e = document.querySelector('[aria-label="' + l + '"]'); return e ? Math.round(e.getBoundingClientRect().top) : -1 })`);
    report.phoneOrder = order;
    if (!(order[0] < order[1] && order[1] < order[2])) throw new Error(`폰 쌓는 순서가 다르다: ${order}`);
    note(`폰 순서(위치) ${order.join(' < ')}`);
    writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  } finally {
    try {
      cdp?.close();
    } catch {
      // best-effort
    }
    for (const p of procs.reverse()) killTree(p);
    await sleep(800);
    rmSync(TMP, { recursive: true, force: true }); // 사본 · 키 · 프로필 · 로그 — 저장소 밖 임시 폴더째
    note(`임시 폴더(사본 포함) 지움: ${existsSync(TMP) ? '실패' : '끝'}`);
  }
}

/** 응답 요약 — 수만(본문 · 이름 없이) */
function summarize(k: string, j: Any): Record<string, unknown> {
  if (k === 'now')
    return { questions: j.questions.length, handoffs: j.handoffs.length, handoffsFolded: j.handoffsFolded, offline: j.offline.agents, offlineMessages: j.offline.messages, reports: j.reports.length };
  if (k === 'threads') return { messages: j.messages, threads: j.threads.length, open: j.threads.filter((t: Any) => t.open).length };
  return { lines: j.lines.length, counts: j.counts, skipped: j.skipped, truncated: j.truncated };
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
