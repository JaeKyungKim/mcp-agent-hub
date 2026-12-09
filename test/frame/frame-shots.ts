// 화면 틀(11-14 기획 "홈 화면 상·하단 UI 개편" · 소유자 결정 ① 그날 처음 ② AA · docs/claude/frame.md) 화면 그림 — 격리 허브(4170 · 4171 · 빈 DB · 시험 인증서) +
// 격리 대시보드(운영 서버 serve-ui.cjs 4172) + 헤드리스 Chrome(DevTools 4173 · 새 프로필). 라이브 무관(4000 · 4001 · 5173 호출 0 · 라이브 hub.db 무접촉).
// 자료(예시 · 실제 이름 아님): 첫 등록(계정 하나 · 이 브라우저 로그인) → MCP(인증 없는 세션 — 2a-3 전)로 워크스페이스 team_f 에 에이전트 다섯 ·
//   질문 · 인계 셋 · 결정 대기 리포트 · 꺼진 쪽에 쌓인 메시지 → 격리 DB 손질(질문 45분 전 · 셋 꺼짐) · 경고판 알림 둘(공지 있음 그림).
// 찍는 것: 1440 × 833 · 960 · 720 · 폰 390(옆 넘침만) · 공지 있음 / 없음 · ① 그날 처음(보임 · 언어를 바꿔도 그대로 · 같은 날 다시 = 다른 탭 → Flow ·
//   새로 열기 = 없음 · 다음 날 = 다시 보임 — 적어 둔 날을 고쳐 흉내) · ② AA(+ 확대) · 한국어 / 영어 · 다른 탭(상태 바) ·
//   ③ 허브를 끄고 켜며 상태 바가 바뀌기까지 잰다.
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 6자리 · 설정 코드 · 쿠키)은 찍지도 출력하지도 않는다 — 끝에 시험 계정 · 키 폴더 · Chrome 프로필을 지운다.
//   npx tsx test/frame/frame-shots.ts → test/frame/results/shots/*.png · results.json(git 무시)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import Database from 'better-sqlite3';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';
import { fixtureTlsDir } from '../tls-fixture';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results');
const SHOTS = join(OUT, 'shots');
const TLS = fixtureTlsDir();
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
/** 4150 대는 다른 세션의 하네스가 쓴다 */
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4170, 4171, 4172, 4173];
const MCP = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const UI = `https://localhost:${UI_PORT}`;
const [W, H] = [1440, 833];
const LOGIN = 'owner';
const WS = 'team_f';
const MIN = 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const note = (s: string) =>
  console.log(`+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s · ${s}`);
const results: Array<{ name: string; ok: boolean; extra: string }> = [];
const measured: Record<string, unknown> = {};
function check(name: string, ok: boolean, extra = ''): boolean {
  results.push({ name, ok, extra });
  note(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  return ok;
}
async function waitFor(
  pred: () => boolean | Promise<boolean>,
  ms: number,
  every = 300,
): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(every);
  }
  return !!(await pred());
}
tls.setDefaultCACertificates([
  ...tls.getCACertificates('default'),
  readFileSync(join(TLS, 'ca.pem'), 'utf8'),
]);
process.env.NODE_EXTRA_CA_CERTS = join(TLS, 'ca.pem');
if (!existsSync(CHROME)) throw new Error(`Chrome 이 없다: ${CHROME}`);

// ── 격리 허브 · 대시보드 ─────────────────────────────────────────
const STRIP =
  /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|FEATURE_GUIDE_CLONES_DIR$|PORT_MCP$|PORT_API$|PORT_UI$)/;
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && !STRIP.test(k)) env[k] = v;
  return env;
}
const dbPath = () => {
  const p = join(OUT, 'hub.db');
  if (resolve(p).toLowerCase() === resolve(REPO, 'hub.db').toLowerCase())
    throw new Error('라이브 DB');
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
    // 로그인 모드 session(= LAN + HTTPS) 이라야 세션 시간 · 사용자 칩 · 허브 공지가 그려진다(src/auth/mode.ts)
    HUB_HOST: '0.0.0.0',
    PORT_MCP: String(MCP_PORT),
    PORT_API: String(API_PORT),
    LOG_DIR: join(OUT, 'logs'),
    HUB_TLS_DIR: TLS,
  };
}
function migrate(): void {
  for (const d of ['keys', 'files', 'repos', 'logs', 'shots'])
    mkdirSync(join(OUT, d), { recursive: true });
  const names = [
    ...readFileSync(join(REPO, 'test', 'setup-testdb.ts'), 'utf8').matchAll(
      /^ {2}'(\d{4}_[a-z0-9_]+)',$/gm,
    ),
  ].map((m) => m[1]);
  if (names.length < 30) throw new Error(`마이그레이션 목록을 못 읽었다(${names.length})`);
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
const procs: ChildProcess[] = [];
function startLogged(
  cmd: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
  log: string,
): ChildProcess {
  const fd = openSync(join(OUT, log), 'a');
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  procs.push(p);
  return p;
}
function killTree(p: ChildProcess): void {
  if (!p.pid || p.exitCode !== null) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  else p.kill();
}
const up = (url: string, ms = 120_000) =>
  waitFor(
    async () => {
      try {
        return (await fetch(url)).ok;
      } catch {
        return false;
      }
    },
    ms,
    500,
  );
const startHub = () =>
  startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, hubEnv(), 'hub.log');

// ── Chrome DevTools ─────────────────────────────────────────────
type Msg = {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: { message: string };
  sessionId?: string;
};
class Cdp {
  private n = 0;
  private wait = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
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
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    const id = ++this.n;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((res, rej) => this.wait.set(id, { res, rej }));
  }
  close(): void {
    this.ws.close();
  }
}
class Tab {
  private constructor(
    private cdp: Cdp,
    private sid: string,
  ) {}
  static async open(cdp: Cdp): Promise<Tab> {
    const { browserContextId } = await cdp.send('Target.createBrowserContext', {
      disposeOnDetach: true,
    });
    const { targetId } = await cdp.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId);
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.metrics(W, H);
    return t;
  }
  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    return this.cdp.send(method, params, this.sid);
  }
  metrics(width: number, height: number, mobile = false): Promise<any> {
    return this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  }
  async eval<T>(expr: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails)
      throw new Error(
        `스크립트 오류 ${String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 160)}`,
      );
    return r.result.value as T;
  }
  async goto(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
    await sleep(300);
    await waitFor(
      async () => (await this.eval<string>('document.readyState').catch(() => '')) === 'complete',
      30_000,
      200,
    );
  }
  async text(): Promise<string> {
    return this.eval<string>('document.body ? document.body.innerText : ""').catch(() => '');
  }
  async waitText(text: string, ms = 30_000): Promise<boolean> {
    return waitFor(async () => (await this.text()).includes(text), ms, 300);
  }
  async waitSel(sel: string, ms = 30_000): Promise<void> {
    const ok = await waitFor(
      async () =>
        !!(await this.eval<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`).catch(
          () => false,
        )),
      ms,
      300,
    );
    if (!ok) throw new Error(`${sel} 가 안 보인다`);
  }
  async type(sel: string, text: string): Promise<void> {
    await this.eval(
      `(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ''; return true })()`,
    );
    await this.send('Input.insertText', { text });
  }
  async click(sel: string): Promise<void> {
    await this.eval(
      `(() => { document.querySelector(${JSON.stringify(sel)}).click(); return true })()`,
    );
  }
  async shot(
    file: string,
    clip?: { x: number; y: number; width: number; height: number; scale: number },
  ): Promise<void> {
    await sleep(600);
    const r = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
      ...(clip ? { clip } : {}),
    });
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

// ── MCP(인증 없는 세션 — 2a-3 전 · 자료 씨앗만) ──────────────────────────
let rpc = 0;
async function mcpPost(
  sid: string | null,
  body: unknown,
): Promise<{ sid: string | null; status: number; text: string }> {
  const r = await fetch(`${MCP}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(sid ? { 'mcp-session-id': sid } : {}),
    },
    body: JSON.stringify(body),
  });
  return { sid: r.headers.get('mcp-session-id') ?? sid, status: r.status, text: await r.text() };
}
/** 에이전트 하나의 세션 — 등록 뒤 그 에이전트로 툴을 부른다(신원 = 그 세션이 처음 밝힌 것) */
async function agentSession(project: string, laptop: string, role: string) {
  const init = await mcpPost(null, {
    jsonrpc: '2.0',
    id: ++rpc,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'frame-shots', version: '1.0' },
    },
  });
  if (!init.sid) throw new Error(`initialize 실패(${init.status})`);
  await mcpPost(init.sid, { jsonrpc: '2.0', method: 'notifications/initialized' });
  const id = `${WS}-${project}-${laptop}`;
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await mcpPost(init.sid, {
      jsonrpc: '2.0',
      id: ++rpc,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    if (r.status !== 200 || /"isError":true/.test(r.text))
      throw new Error(`${name} 실패(${r.status}): ${r.text.slice(0, 200)}`);
    return r.text;
  };
  await call('register_agent', {
    workspace: WS,
    project,
    laptop,
    role,
    name: `${project} ${laptop}`,
  });
  return { id, call };
}

async function seed(): Promise<void> {
  const pm = await agentSession('pm', 'win', 'pm');
  const web = await agentSession('dispatch-web', 'win', 'chatbot-web');
  const nep = await agentSession('neptune', 'win', 'developer');
  const nd = await agentSession('node-daemon', 'win', 'node-daemon');
  const tst = await agentSession('test', 'wsl', 'tester');
  await pm.call('send_message', {
    from_agent_id: pm.id,
    targets: [nep.id],
    type: 'question',
    content: '배포 순서를 확인해 주세요(예시).',
    workspace: WS,
  });
  await pm.call('send_message', {
    from_agent_id: pm.id,
    targets: [nd.id],
    type: 'notify',
    content: '예시 알림 1',
    workspace: WS,
  });
  await pm.call('send_message', {
    from_agent_id: pm.id,
    targets: [tst.id],
    type: 'notify',
    content: '예시 알림 2',
    workspace: WS,
  });
  await web.call('send_message', {
    from_agent_id: web.id,
    targets: [nep.id],
    type: 'notify',
    content: '예시 알림 3',
    workspace: WS,
  });
  for (const role of ['node-daemon', 'developer', 'tester'])
    await pm.call('create_entry', {
      workspace: WS,
      kind: 'handoff',
      from_agent_id: pm.id,
      to_role: role,
      summary: `${role} 인계(예시)`,
    });
  await pm.call('register_report', {
    workspace: WS,
    from_agent_id: pm.id,
    name: 'release-plan',
    title: '릴리스 계획(예시)',
    blocks: [{ type: 'callout', kind: 'info', text: '화면 그림용 예시 리포트' }],
    status: 'awaiting_decision',
    decider: 'user',
    status_reason: '소유자 확인(예시)',
  });
  // 격리 DB 손질 — 질문을 45분 전으로(30분 뒤부터 "지금 기다리는 것") · 셋을 꺼짐으로 · 경고판 알림 둘(열림 · high)
  withDb((d) => {
    const shift = (v: string, ms: number) => {
      const iso = v.includes('T') ? v : `${v.replace(' ', 'T')}Z`;
      const moved = new Date(Date.parse(iso) - ms).toISOString();
      return v.includes('T')
        ? v.endsWith('Z')
          ? moved
          : moved.replace('Z', '')
        : moved.slice(0, 19).replace('T', ' ');
    };
    const q = d
      .prepare(
        "SELECT id, created_at AS at FROM messages WHERE type = 'question' AND workspace_id = ?",
      )
      .get(WS) as { id: number; at: string };
    d.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(shift(q.at, 45 * MIN), q.id);
    for (const [id, ago] of [
      [nep.id, 90],
      [nd.id, 200],
      [tst.id, 330],
    ] as const) {
      const row = d.prepare('SELECT last_seen AS s FROM agents WHERE id = ?').get(id) as {
        s: string;
      };
      d.prepare("UPDATE agents SET status = 'offline', last_seen = ? WHERE id = ?").run(
        shift(row.s, ago * MIN),
        id,
      );
    }
    const ntc = d.prepare(
      'INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at, resolved_at, acked_at, acked_by) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)',
    );
    const now = Date.now();
    ntc.run(
      `ntc_${randomBytes(6).toString('hex')}`,
      'agent_two_devices',
      'agent',
      nep.id,
      'high',
      `${nep.id} 를 두 기기가 같이 썼습니다(예시).`,
      new Date(now - 25 * MIN).toISOString(),
    );
    ntc.run(
      `ntc_${randomBytes(6).toString('hex')}`,
      'reuse',
      'client',
      'client-example',
      'high',
      '로그인 토큰이 두 번 쓰였습니다(예시).',
      new Date(now - 70 * MIN).toISOString(),
    );
  });
  note(
    '씨앗 — 에이전트 다섯(꺼짐 셋) · 질문 45분 · 인계 셋 · 결정 대기 리포트 · 메시지 넷 · 경고판 알림 둘',
  );
}
const setNotices = (open: boolean) =>
  withDb((d) =>
    d
      .prepare(
        `UPDATE hub_notices SET acked_at = ${open ? 'NULL' : '?'}, acked_by = ${open ? 'NULL' : "'shots'"}`,
      )
      .run(...(open ? [] : [new Date().toISOString()])),
  );

// ── 화면 ────────────────────────────────────────────────────────
type Scene = {
  tab?: string;
  /** 배너(① 그날 처음) — fresh = 오늘 아직 안 보임(적어 둔 날을 지운다) · 날짜 = 그날 보였다고 적어 둔다 · 없음 = 그대로(같은 날 다시) */
  bannerDay?: string;
};
const sceneUrl = (s: Scene) => `${UI}/#/${s.tab ?? 'flow'}`;
/** 대시보드가 배너를 보인 로컬 날짜를 적는 자리(hub-ui/src/frame/frameOptions.ts BANNER_DAY_KEY) */
const BANNER_DAY_KEY = 'mcphub.dashboard.bannerDay';
/** 이 PC 의 로컬 날짜 YYYY-MM-DD(브라우저도 같은 시계 · 같은 시간대) */
const localDayOf = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** 틀 재기 — 높이 · h1 · 보이는 것 · 옆 넘침 · 채운 단추 · 상태 바 글 */
const MEASURE = `(() => {
  const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
  const h = (sel) => { const e = document.querySelector(sel); return vis(e) ? Math.round(e.getBoundingClientRect().height) : null };
  const header = document.querySelector('header');
  const sessionWrap = header && [...header.querySelectorAll('span')].find((s) => s.className === 'hidden over960:inline-flex');
  const kbd = header && header.querySelector('kbd');
  const ws = [...document.querySelectorAll('header label span')].find((s) => s.textContent === 'Workspace');
  const account = header && [...header.querySelectorAll('div')].find((d) => d.className.startsWith('hidden over720:flex'));
  const filled = [...document.querySelectorAll('button, a')].filter((b) => vis(b) && getComputedStyle(b).backgroundColor === 'rgb(211, 119, 9)').length;
  const nowHead = document.querySelector('section[aria-label] .text-amber-300');
  return {
    top: h('header'), notice: h('[data-hub-notice]'), banner: h('[data-brand-banner]'), status: h('[data-status-bar]'),
    h1: [...document.querySelectorAll('h1')].map((e) => e.textContent),
    session: vis(sessionWrap), kbd: vis(kbd), wsLabel: vis(ws), account: vis(account),
    art: vis(document.querySelector('[data-banner-art]')), right: vis(document.querySelector('[data-status-right]')),
    overflowX: document.documentElement.scrollWidth - window.innerWidth, filled,
    statusText: document.querySelector('[data-status-bar]')?.innerText ?? '',
    nowCount: nowHead ? Number(nowHead.textContent) : 0,
    offlineRows: [...document.querySelectorAll('aside [title]')].filter((e) => e.getAttribute('title')?.startsWith('offline')).length,
    selectBorder: document.querySelector('header select') ? getComputedStyle(document.querySelector('header select')).borderTopColor : null,
    noticeBtnColor: document.querySelector('[data-hub-notice] button') ? getComputedStyle(document.querySelector('[data-hub-notice] button')).color : null,
    statusClip: (() => { const f = document.querySelector('[data-status-bar]'); return f ? f.scrollWidth - f.clientWidth : null })(),
  };
})()`;
type Measure = {
  top: number | null;
  notice: number | null;
  banner: number | null;
  status: number | null;
  h1: string[];
  session: boolean;
  kbd: boolean;
  wsLabel: boolean;
  account: boolean;
  art: boolean;
  right: boolean;
  overflowX: number;
  filled: number;
  statusText: string;
  nowCount: number;
  offlineRows: number;
  selectBorder: string | null;
  noticeBtnColor: string | null;
  /** 상태 바 안에서 잘린 폭(px · 0 = 다 보인다) */
  statusClip: number | null;
};

/** 폰 = 390 × 844 · 모바일 흉내(아래 메뉴 막대가 나온다) */
const PHONE = { w: 390, h: 844 };

async function show(
  A: Tab,
  s: Scene,
  width = W,
  ready = '꺼진 에이전트',
  mobile = false,
): Promise<Measure> {
  await A.metrics(width, mobile ? PHONE.h : H, mobile);
  // 배너 날짜는 지금 대시보드 쪽 페이지(앞 장면)에서 고친다
  if (s.bannerDay === 'fresh')
    await A.eval(`(() => { localStorage.removeItem('${BANNER_DAY_KEY}'); return true })()`);
  else if (s.bannerDay)
    await A.eval(
      `(() => { localStorage.setItem('${BANNER_DAY_KEY}', ${JSON.stringify(s.bannerDay)}); return true })()`,
    );
  // 늘 새로 연다 — 같은 주소(또는 # 만 다른 주소)로 가면 Chrome 이 다시 읽지 않는다(배너 · 언어가 안 바뀐다 — 첫 실행에서 걸렸다)
  await A.goto('about:blank');
  await A.goto(sceneUrl(s));
  await A.waitText(ready, 30_000);
  await sleep(1200);
  return A.eval<Measure>(MEASURE);
}

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  migrate();
  const password = `FS-${randomBytes(15).toString('base64url')}`;
  let cdp: Cdp | null = null;
  try {
    let hub = startHub();
    if (!(await up(`${API}/health`))) throw new Error('격리 허브가 안 떴다');
    note(`격리 허브 ${MCP_PORT} · ${API_PORT}`);
    const uiEnv = {
      ...baseEnv(),
      PORT_UI: String(UI_PORT),
      PORT_API: String(API_PORT),
      HUB_TLS_DIR: TLS,
      VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true',
    };
    const vite = join(REPO, 'hub-ui', 'node_modules', 'vite', 'bin', 'vite.js');
    const b = spawnSync(process.execPath, [vite, 'build', '--configLoader', 'bundle'], {
      cwd: join(REPO, 'hub-ui'),
      env: uiEnv,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (b.status !== 0)
      throw new Error(`대시보드 빌드 실패: ${(b.stderr || b.stdout).slice(-300)}`);
    startLogged(
      process.execPath,
      [join(REPO, 'hub-ui', 'serve-ui.cjs')],
      join(REPO, 'hub-ui'),
      uiEnv,
      'ui.log',
    );
    if (!(await up(`${UI}/`))) throw new Error('격리 대시보드가 안 떴다');
    note(`격리 대시보드 ${UI_PORT}`);
    startLogged(
      CHROME,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--ignore-certificate-errors',
        '--lang=ko-KR',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${join(OUT, 'chrome')}`,
        `--window-size=${W},${H}`,
        'about:blank',
      ],
      OUT,
      baseEnv(),
      'chrome.log',
    );
    let wsUrl = '';
    await waitFor(
      async () => {
        try {
          wsUrl = String(
            (
              (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()) as {
                webSocketDebuggerUrl?: string;
              }
            ).webSocketDebuggerUrl ?? '',
          );
          return !!wsUrl;
        } catch {
          return false;
        }
      },
      30_000,
      300,
    );
    cdp = await Cdp.connect(wsUrl);

    // ① 첫 등록(허브 PC = localhost) — 그 세션이 이 브라우저의 대시보드 로그인
    const A = await Tab.open(cdp);
    await A.goto(`${API}/setup`);
    await A.waitSel('#code');
    await A.type('#code', keyFile('setup-code.txt'));
    await A.type('#login', LOGIN);
    await A.type('#pw', password);
    await A.type('#pw2', password);
    await A.click('button[type="submit"]');
    await A.waitSel('#totp');
    secret = base32Decode(
      (await A.eval<string>(`document.querySelector('.secret').textContent`)).replace(/\s+/g, ''),
    );
    await A.type('#totp', await freshTotp());
    await A.click('button[type="submit"]');
    check(
      '① 첫 등록',
      await waitFor(
        () =>
          withDb(
            (d) => (d.prepare('SELECT count(*) n FROM hub_users').get() as { n: number }).n === 1,
            true,
          ),
        20_000,
      ),
    );
    await seed();

    // 대시보드 — 로그인이 남아 있지 않으면 로그인 화면에서(ID · 비밀번호 · 6자리)
    await A.goto(`${UI}/#/flow`);
    await waitFor(async () => /허브 연결|로그인/.test(await A.text()), 30_000);
    if (
      await A.eval<boolean>(`!!document.querySelector('input[autocomplete="current-password"]')`)
    ) {
      await A.type('input[autocomplete="username"]', LOGIN);
      await A.type('input[autocomplete="current-password"]', password);
      await A.type('input[autocomplete="one-time-code"]', await freshTotp());
      await A.click('form button');
    }
    check('대시보드 로그인 · 상태 바', await A.waitText('허브 연결됨', 30_000));
    await A.eval(`(() => { localStorage.clear(); return true })()`);

    // ── 결정대로(① 그날 처음 · ② AA) — 기준 그림(1440 · 공지 있음 · 그날 처음 · 한국어) ──
    const base = await show(A, { bannerDay: 'fresh' });
    measured.base1440 = base;
    check(
      '위 막대 44 · 공지 36 이상 · 배너 96 · 상태 바 28',
      base.top === 44 && (base.notice ?? 0) >= 36 && base.banner === 96 && base.status === 28,
      JSON.stringify([base.top, base.notice, base.banner, base.status]),
    );
    check('h1 하나 = 화면 이름', base.h1.length === 1 && base.h1[0] === 'Flow', base.h1.join('|'));
    check(
      '1440 — 세션 · 힌트 · Workspace 글자 · 계정 · 배너 그림 · 상태 바 오른쪽 보임',
      base.session && base.kbd && base.wsLabel && base.account && base.art && base.right,
    );
    check('색을 채운 단추 = 공지 하나', base.filled === 1, String(base.filled));
    check(
      '② AA — 컨트롤 윤곽 #6b7281 · 공지 단추 글 #040711',
      base.selectBorder === 'rgb(107, 114, 129)' && base.noticeBtnColor === 'rgb(4, 7, 17)',
      JSON.stringify({ selectBorder: base.selectBorder, noticeBtnColor: base.noticeBtnColor }),
    );
    check(
      '상태 바 글 — 연결 · 대기 · 꺼진 에이전트 · 공지 · 워크스페이스 · 날짜',
      /허브 연결됨/.test(base.statusText) &&
        /대기 \d+건/.test(base.statusText) &&
        /꺼진 에이전트 3곳/.test(base.statusText) &&
        /허브 공지 2건/.test(base.statusText) &&
        base.statusText.includes(WS) &&
        /오늘/.test(base.statusText),
      base.statusText.replace(/\s+/g, ' '),
    );
    const waitingInBar = Number(/대기 (\d+)건/.exec(base.statusText)?.[1] ?? -1);
    check(
      '⭐ 대기 수 = "지금 기다리는 것" 칸의 수(같은 함수)',
      waitingInBar === base.nowCount && waitingInBar > 0,
      `${waitingInBar} · ${base.nowCount}`,
    );
    check(
      '⭐ 꺼진 에이전트 수 = 왼쪽 목록의 꺼진 줄',
      base.offlineRows === 3,
      String(base.offlineRows),
    );
    check('옆 넘침 0(1440)', base.overflowX <= 0, String(base.overflowX));
    check(
      '① 그날 처음 — 보이고 오늘 날짜를 적었다',
      (await A.eval<string>(`localStorage.getItem('${BANNER_DAY_KEY}') ?? ''`)) ===
        localDayOf(Date.now()),
    );
    await A.shot('01-flow-1440-first-of-day-ko.png');
    await A.shot('11-zoom-top-aa.png', {
      x: 0,
      y: 0,
      width: 1440,
      height: (base.top ?? 44) + (base.notice ?? 36),
      scale: 2,
    });
    await A.shot('12-zoom-agents-aa.png', {
      x: 64,
      y: (base.top ?? 44) + (base.notice ?? 36) + 96,
      width: 208,
      height: 340,
      scale: 2,
    });

    // ① 그날 처음 — Flow 에 있는 동안은 그대로(언어를 바꿔 화면 전체를 다시 그려도 같은 방문)
    await A.click('header button[aria-label^="화면 언어"]');
    await A.waitText('offline agents', 20_000);
    await sleep(800);
    check(
      '① 같은 방문 — 언어를 바꿔 다시 그려도 배너 그대로',
      (await A.eval<Measure>(MEASURE)).banner === 96,
    );
    await A.click('header button[aria-label^="Display language"]');
    await A.waitText('꺼진 에이전트', 20_000);

    // ① 같은 날 다시 — 다른 탭에 갔다 돌아와도(새로 읽지 않고) · 새로 열어도 없다
    const statusNow = () =>
      A.eval<string>(`document.querySelector('[data-status-bar]')?.innerText ?? ''`).catch(
        () => '',
      );
    await A.eval(`(() => { location.hash = '#/reports'; return true })()`);
    await waitFor(async () => !(await statusNow()).includes('꺼진 에이전트'), 15_000);
    await A.eval(`(() => { location.hash = '#/flow'; return true })()`);
    await waitFor(async () => (await statusNow()).includes('꺼진 에이전트'), 15_000);
    await sleep(800);
    check(
      '① 같은 날 다시(다른 탭 → Flow) — 배너 없음',
      (await A.eval<Measure>(MEASURE)).banner === null,
    );
    const again = await show(A, {});
    check('① 같은 날 다시(새로 열기) — 배너 없음', again.banner === null);
    await A.shot('02-flow-1440-same-day-again-ko.png');

    // ① 다음 날 — 어제 보였다고 적혀 있으면 다시 보이고 오늘로 고쳐 적는다
    const yesterday = localDayOf(Date.now() - 24 * 60 * MIN);
    const nextDay = await show(A, { bannerDay: yesterday });
    check(
      '① 다음 날 — 배너 다시 있음 · 오늘로 적음',
      nextDay.banner === 96 &&
        (await A.eval<string>(`localStorage.getItem('${BANNER_DAY_KEY}') ?? ''`)) ===
          localDayOf(Date.now()),
      yesterday,
    );
    await A.shot('03-flow-1440-next-day-ko.png');

    // 공지 없음 — 다 확인하면 줄째 없다
    setNotices(false);
    const quiet = await show(A, { bannerDay: 'fresh' });
    check(
      '공지 없음 — 줄째 없음 · 채운 단추 0 · 상태 바 공지 0건',
      quiet.notice === null && quiet.filled === 0 && /허브 공지 0건/.test(quiet.statusText),
      quiet.statusText.replace(/\s+/g, ' '),
    );
    await A.shot('04-flow-1440-nonotice-ko.png');
    setNotices(true);

    // 반응형 — 960 · 720
    const m960 = await show(A, { bannerDay: 'fresh' }, 960);
    check(
      '960 — 세션 · 힌트 · Workspace 글자 숨김 · 계정 · 그림 · 오른쪽 그룹 보임 · 옆 넘침 0',
      !m960.session &&
        !m960.kbd &&
        !m960.wsLabel &&
        m960.account &&
        m960.art &&
        m960.right &&
        m960.overflowX <= 0,
      JSON.stringify({
        s: m960.session,
        k: m960.kbd,
        w: m960.wsLabel,
        a: m960.account,
        art: m960.art,
        r: m960.right,
        o: m960.overflowX,
      }),
    );
    await A.shot('05-flow-960-ko.png');
    const m720 = await show(A, { bannerDay: 'fresh' }, 720);
    check(
      '720 — 계정 · 배너 그림 · 상태 바 오른쪽 숨김 · 옆 넘침 0',
      !m720.account && !m720.art && !m720.right && m720.overflowX <= 0,
      JSON.stringify({ a: m720.account, art: m720.art, r: m720.right, o: m720.overflowX }),
    );
    await A.shot('06-flow-720-ko.png');
    // 폰(기획 범위 밖 — 지금 대시보드가 폰을 받으니 틀이 화면을 옆으로 밀지 않는지만 본다)
    const phone = await show(A, { bannerDay: 'fresh' }, PHONE.w, '꺼진 에이전트', true);
    measured.phoneKo = {
      overflowX: phone.overflowX,
      statusClip: phone.statusClip,
      status: phone.status,
    };
    check(
      '폰 390 — 옆 넘침 0 · 상태 바 28',
      phone.overflowX <= 0 && phone.status === 28,
      JSON.stringify(measured.phoneKo),
    );
    await A.shot('07-flow-390-phone-ko.png');

    // 다른 탭 — 같은 틀(배너 없음 · 상태 바 = 연결 · 공지만)
    const reports = await show(A, { tab: 'reports' }, W, '허브 공지');
    check(
      '다른 탭 — 배너 없음 · 상태 바 = 연결 · 공지(Flow 자료 항목 없음)',
      reports.banner === null &&
        reports.status === 28 &&
        !/대기|꺼진 에이전트/.test(reports.statusText),
      reports.statusText.replace(/\s+/g, ' '),
    );
    await A.shot('08-reports-1440-ko.png');

    // 영어
    await A.eval(`(() => { localStorage.setItem('mcphub.dashboard.lang', 'en'); return true })()`);
    const en = await show(A, { bannerDay: 'fresh' }, W, 'offline agents');
    check(
      '영어 — 상태 바 · 배너 글',
      /Hub online/.test(en.statusText) &&
        /\d+ waiting/.test(en.statusText) &&
        /3 offline agents/.test(en.statusText) &&
        /2 hub notices/.test(en.statusText) &&
        /\(today\)/.test(en.statusText) &&
        (await A.text()).includes('Messages, handoffs and shared work between agents.'),
      en.statusText.replace(/\s+/g, ' '),
    );
    const frameKo = await A.eval<string>(
      `[...document.querySelectorAll('header, [data-hub-notice], [data-brand-banner], [data-status-bar]')].map((e) => e.innerText).join(' ').replace(/한국어/g, '')`,
    );
    check(
      '영어 — 틀(위 막대 · 공지 · 배너 · 상태 바)에 한글 0(언어 단추의 "한국어"만)',
      !/[가-힣]/.test(frameKo),
      frameKo.match(/[가-힣]+/)?.[0] ?? '',
    );
    await A.shot('09-flow-1440-en.png');
    await show(A, { bannerDay: 'fresh' }, 720, 'offline agents');
    await A.shot('10-flow-720-en.png');
    const phoneEn = await show(A, { bannerDay: 'fresh' }, PHONE.w, 'offline agents', true);
    measured.phoneEn = {
      overflowX: phoneEn.overflowX,
      statusClip: phoneEn.statusClip,
      status: phoneEn.status,
    };
    check(
      '폰 390(영어) — 옆 넘침 0 · 상태 바 28',
      phoneEn.overflowX <= 0 && phoneEn.status === 28,
      JSON.stringify(measured.phoneEn),
    );
    await A.shot('13-flow-390-phone-en.png');
    await A.eval(`(() => { localStorage.setItem('mcphub.dashboard.lang', 'ko'); return true })()`);

    // 결정 ③ — 허브를 끄고(창은 연 채) 상태 바가 "끊김"이 되기까지 · 다시 켜고 "연결됨"이 되기까지(새 요청 없이 이미 있는 신호만)
    await show(A, { bannerDay: 'fresh' });
    const link = () =>
      A.eval<string>(
        `document.querySelector('[data-status="link"]')?.getAttribute('data-link') ?? ''`,
      ).catch(() => '');
    check('③ 시작 — 연결됨', (await link()) === 'online');
    const downAt = Date.now();
    killTree(hub);
    const off = await waitFor(async () => (await link()) === 'offline', 150_000, 500);
    measured.offlineAfterMs = Date.now() - downAt;
    const offText = await A.eval<string>(
      `document.querySelector('[data-status="link"]')?.innerText ?? ''`,
    );
    check(
      '③ 허브를 끄면 상태 바 = 허브 끊김(회색 점 + 글)',
      off && offText.includes('허브 끊김'),
      `${Math.round((Date.now() - downAt) / 1000)}초 · ${offText}`,
    );
    await A.shot('14-status-offline-ko.png', {
      x: 0,
      y: H - 28 - 1,
      width: 1440,
      height: 29,
      scale: 2,
    });
    await A.shot('15-flow-1440-offline-ko.png');
    const backAt = Date.now();
    hub = startHub();
    await up(`${API}/health`);
    const on = await waitFor(async () => (await link()) === 'online', 150_000, 500);
    measured.onlineAfterMs = Date.now() - backAt;
    check(
      '③ 다시 켜면 상태 바 = 허브 연결됨',
      on,
      `${Math.round((Date.now() - backAt) / 1000)}초(허브 기동 포함)`,
    );
    await A.shot('16-status-online-ko.png', {
      x: 0,
      y: H - 28 - 1,
      width: 1440,
      height: 29,
      scale: 2,
    });
    const txt = await A.text();
    check('위생 — 화면에 비밀 꼴 없음', !txt.includes(password));
  } finally {
    cdp?.close();
    for (const p of procs.reverse()) killTree(p);
    await sleep(1500);
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(
      join(OUT, 'results.json'),
      JSON.stringify(
        {
          at: new Date().toISOString(),
          pass,
          total: results.length,
          results,
          measured,
          shots: existsSync(SHOTS) ? readdirSync(SHOTS).sort() : [],
        },
        null,
        2,
      ),
    );
    // Chrome 이 프로필을 잠깐 더 쥔다(첫 실행 EPERM) — 기다려 가며 지운다 · 못 지워도 결과는 이미 적었다
    for (const p of ['keys', 'chrome'])
      try {
        rmSync(join(OUT, p), { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
      } catch (e) {
        note(`⚠️ ${p} 를 못 지웠다(손으로 지운다): ${String((e as Error).message).slice(0, 80)}`);
      }
    note(`끝 — ${pass}/${results.length}`);
    if (pass !== results.length) process.exitCode = 1;
  }
}

main().catch((e: unknown) => {
  console.error(`실패: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  process.exitCode = 1;
});
