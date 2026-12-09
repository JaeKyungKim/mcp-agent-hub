// (11-14) 쉬어서 끝 · 툴 호출 없이 — 실제 Claude Code(헤드리스 · 모델 0 · 제어 요청만)의 MCP 상태가 언제 needs-auth("로그인 필요")가 되나.
// 끝난 로그인의 GET 스트림 = 403(src/auth/mcp-gate.ts ENDED_STREAM · 11-14) 이 Claude Code 의 표시를 늦추나를 고치기 전 · 뒤 같은 차례로 잰다
// (mcp-remote 쪽은 e2e-k6.ts ⑨). 조각은 e2e-2a2.ts(Claude Code 제어 · 로그인) · e2e-k6.ts(허브 · 6자리 다시 · 시험 인증서 · ⑨ 준비) 그대로.
// 차례: 로그인(mcp_authenticate → 스크립트 브라우저) = connected → 허브를 내리고 격리 DB 에서 그 가족의 끝을 LEAD 초 뒤로 · access 끝 →
//   허브 다시 → mcp_reconnect(새 토큰 = 가족 끝까지 · 새 GET 스트림 = 그 마감) → 툴 호출 없이 mcp_status 를 1초마다(끝 + OBSERVE 초까지) →
//   그다음 mcp_reconnect 한 번(다음 활동 = POST) 뒤 상태 · 허브 로그의 거절 줄 · 결과 = results/cc-idle-probe/results.json
// ⛔ 라이브(4000/4001 · hub.db · 사용자 ~/.claude)는 안 건드린다 — CLAUDE_CONFIG_DIR 따로 · 모델 호출 0(사용자 메시지를 안 보낸다) · 실제 브라우저 0.
// ⛔ 비밀(비밀번호 · 6자리 · 첫 기기 코드 · 토큰 · 승인 주소 · 콜백 주소)은 찍지 않는다 — 끝에 시험 계정 · 키 · Claude Code 설정 폴더 · 디버그 로그를 지운다.
//   npx tsx test/auth-client/cc-idle-probe.ts      (약 3분 · Claude Code = AUTH_CC_EXE › ~/.cache/mcphub-reconnect/claude-code/2.1.310 ·
//   포트 = CC_PROBE_MCP_PORT · CC_PROBE_API_PORT › 4150 · 4151 · 끝 앞 시간 CC_IDLE_LEAD_S(75) · 끝 뒤 지켜보기 CC_IDLE_OBSERVE_S(60))
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import Database from 'better-sqlite3';
import { claudeCodeEnv } from '../reconnect/drivers';
import { fixtureTlsDir } from '../tls-fixture';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'cc-idle-probe');
const OWN_TLS = !process.env.HUB_E2E_TLS_DIR;
const TLS_DIR = process.env.HUB_E2E_TLS_DIR ?? fixtureTlsDir();
const CA = join(TLS_DIR, 'ca.pem');
const HOMEDIR = process.env.USERPROFILE ?? process.env.HOME ?? '';
const EXE = process.env.AUTH_CC_EXE ?? join(HOMEDIR, '.cache', 'mcphub-reconnect', 'claude-code', '2.1.310', process.platform === 'win32' ? 'claude.exe' : 'claude');
// 기본 4150/4151(격리 허브 관례) · 다른 실험이 그 자리를 쓰면 CC_PROBE_MCP_PORT · CC_PROBE_API_PORT 로 옮긴다(시험 인증서는 포트를 안 묶는다)
const MCP_PORT = Number(process.env.CC_PROBE_MCP_PORT) || 4150;
const API_PORT = Number(process.env.CC_PROBE_API_PORT) || 4151;
const MCP_ORIGIN = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const SERVER = 'hubcc';
const FAMILY_IDLE_MS = 24 * 60 * 60 * 1000; // = src/auth/oauth/store.ts FAMILY_IDLE_MS(가져오면 src/db 가 DB 를 연다)
const LEAD_S = Number(process.env.CC_IDLE_LEAD_S) || 75;
const OBSERVE_S = Number(process.env.CC_IDLE_OBSERVE_S) || 60;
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
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(CA, 'utf8')]);
  process.env.NODE_EXTRA_CA_CERTS = CA;
} else if (!process.env.NODE_EXTRA_CA_CERTS) throw new Error('HUB_E2E_TLS_DIR 를 주면 NODE_EXTRA_CA_CERTS=<그 폴더의 ca.pem> 도 준다');
if (!existsSync(EXE)) throw new Error(`Claude Code 실행 파일이 없다: ${EXE}`);

// ── 격리 허브(e2e-k6.ts 그대로) ─────────────────────────────────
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
function killTree(pid: number | undefined): void {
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
  killTree(h.pid);
  await Promise.race([gone, sleep(10_000)]);
}
const hubLog = (n: number) => (existsSync(join(OUT, `hub-${n}.log`)) ? readFileSync(join(OUT, `hub-${n}.log`), 'utf8') : '');

// ── 스크립트 브라우저(e2e-k6.ts 그대로 — 6자리 다시 포함) ─────────────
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

// ── 실제 Claude Code(e2e-2a2.ts 그대로 · 제어 요청만 · 모델 0) ─────────
interface Cc {
  status(): Promise<string>;
  control(request: Record<string, unknown>): Promise<any>;
  pid: number | undefined;
}
function startCc(cfg: string, configDir: string): Cc {
  const { env } = claudeCodeEnv();
  env.CLAUDE_CONFIG_DIR = configDir;
  env.NODE_EXTRA_CA_CERTS = CA;
  if (process.platform === 'win32') env.BROWSER = 'C:\\Windows\\System32\\curl.exe';
  mkdirSync(configDir, { recursive: true });
  const cwd = join(OUT, 'cwd');
  mkdirSync(cwd, { recursive: true });
  const proc = spawn(
    EXE,
    ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
      '--tools', 'ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence', '--debug-file', join(OUT, 'debug-cc.log')],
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
    const id = `cc_${++rq}`;
    proc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    await waitFor(() => ctl.has(id), 30_000, 200);
    return ctl.get(id);
  };
  const status = async () => {
    const r = await control({ subtype: 'mcp_status' });
    const list = r?.response?.mcpServers ?? [];
    const me = Array.isArray(list) ? list.find((x: any) => x?.name === SERVER) : null;
    return String(me?.status ?? '없음');
  };
  return { status, control, pid: proc.pid };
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
const TOKEN_SHAPE = /hub(at|rt|dev|st|sp)_[A-Za-z0-9_-]{12,}/g;
const shapes = (s: string) => (s.match(TOKEN_SHAPE) ?? []).length;
const countOf = (text: string, re: RegExp) => text.split('\n').filter((l) => re.test(l)).length;

async function main(): Promise<void> {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  seed();
  cred = JSON.parse(readFileSync(join(OUT, 'cred.json'), 'utf8'));
  const jar = new Jar();
  const cfg = join(OUT, 'mcp-oauth.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: `${MCP_ORIGIN}/mcp`, headers: { 'X-Hub-Auth': 'oauth' } } } }));
  const timeline: Array<{ atS: number; status: string }> = [];
  let cc: Cc | null = null;
  let summary: Record<string, unknown> = {};
  try {
    check(`격리 허브가 떴다(${API_PORT} /health · 로그인 모드 session)`, await startHub());
    cc = startCc(cfg, join(OUT, 'cc'));
    const c = cc;
    // 로그인 — needs-auth → mcp_authenticate → 진짜 승인 화면 → 콜백 → connected
    const s0 = await waitStatus(c, (s) => s !== 'pending', 45_000);
    const auth = await c.control({ subtype: 'mcp_authenticate', serverName: SERVER });
    const authUrl: string = auth?.response?.authUrl ?? '';
    const w = authUrl.startsWith(`${MCP_ORIGIN}/authorize?`) ? await walkApproval(jar, authUrl) : { steps: ['승인 주소 없음'], callback: null };
    if (w.callback) await (await fetch(w.callback)).text();
    const s1 = await waitStatus(c, (s) => s === 'connected', 30_000);
    check(`Claude Code ${EXE.match(/(\d+\.\d+\.\d+)/)?.[1] ?? '?'} 로그인 = connected`, s1 === 'connected', `처음 ${s0} · ${w.steps.join(' → ')} · ${s1}`);
    const fam = db<{ id: string }>('SELECT id FROM oauth_families WHERE ended_at IS NULL ORDER BY started_at DESC')[0];
    if (!fam) throw new Error('가족 없음');

    // 준비 — 허브를 내린 동안 그 가족의 끝을 LEAD 초 뒤로 · access 끝 → 허브 다시 → mcp_reconnect(새 토큰 · 새 GET 스트림)
    await stopHub();
    const from = new Date(Date.now() - FAMILY_IDLE_MS + LEAD_S * 1000).toISOString();
    const endAt = Date.parse(from) + FAMILY_IDLE_MS;
    const set = dbWrite('UPDATE oauth_families SET started_at = ?, last_call_at = ?, extended_at = NULL WHERE id = ?', from, from, fam.id);
    const cut = dbWrite("UPDATE oauth_tokens SET expires_at = ? WHERE family_id = ? AND kind = 'access'", new Date(Date.now() - 1000).toISOString(), fam.id);
    const up = await startHub();
    const run = hubRun;
    let s2 = '';
    for (let i = 0; i < 6 && s2 !== 'connected'; i++) {
      await c.control({ subtype: 'mcp_reconnect', serverName: SERVER });
      s2 = await waitStatus(c, (s) => s === 'connected' || s === 'needs-auth' || s === 'failed', 15_000);
    }
    await sleep(1500);
    const streams = countOf(hubLog(run), /GET stream opened/);
    const leftS = Math.round((endAt - Date.now()) / 1000);
    check('준비 — 가족 끝을 앞으로 · access 끝 · 허브 다시 · mcp_reconnect → connected · GET 스트림 열림', set === 1 && cut >= 1 && up && s2 === 'connected' && streams >= 1 && leftS > 15,
      `가족 끝까지 ${leftS}초 · ${s2} · GET 스트림 ${streams}`);

    // 쉬어서 끝 — 툴 호출 없이 mcp_status 만 1초마다(끝 + OBSERVE_S 초까지)
    const mark = hubLog(run).length;
    let last = '';
    while (Date.now() < endAt + OBSERVE_S * 1000) {
      const s = await c.status();
      if (s !== last) {
        timeline.push({ atS: Math.round((Date.now() - endAt) / 100) / 10, status: s });
        note(`상태 ${s} (가족 끝 ${Date.now() >= endAt ? '+' : ''}${Math.round((Date.now() - endAt) / 1000)}초)`);
        last = s;
      }
      await sleep(1000);
    }
    const idleLog = hubLog(run).slice(mark);
    const firstNeeds = timeline.find((x) => x.status !== 'connected' && x.atS >= 0);
    // 다음 활동 — mcp_reconnect 한 번(POST initialize · Claude Code 가 툴을 부르는 것과 같은 POST 길)
    await c.control({ subtype: 'mcp_reconnect', serverName: SERVER });
    const sAfter = await waitStatus(c, (s) => s === 'needs-auth' || s === 'failed', 20_000);
    const afterLog = hubLog(run).slice(mark);
    summary = {
      claudeCode: EXE.match(/(\d+\.\d+\.\d+)/)?.[1] ?? '?',
      timeline,
      firstNotConnectedAfterEndS: firstNeeds?.atS ?? null,
      firstNotConnectedStatus: firstNeeds?.status ?? null,
      afterReconnect: sAfter,
      hubIdle: {
        streamEnd: countOf(idleLog, /access 끝/),
        get401: countOf(idleLog, /MCP 거절 401 .* GET /),
        get403: countOf(idleLog, /MCP 거절 403 .* GET /),
        post401: countOf(idleLog, /MCP 거절 401 .* POST /),
        grantEnded: countOf(idleLog, /토큰 요청 거절 사유=login_ended/),
        note: '거절 줄은 같은 주소 창마다 3 줄까지(로거 perWindow) — 0 이 곧 없음은 아니다',
      },
      hubAfterReconnect: { post401: countOf(afterLog, /MCP 거절 401 .* POST /), grantEnded: countOf(afterLog, /토큰 요청 거절 사유=login_ended/) },
    };
    check(`쉬어서 끝 — 툴 호출 없이 끝 + ${OBSERVE_S}초 안의 Claude Code 상태(기록)`, timeline.length > 0,
      `${timeline.map((x) => `${x.status}@${x.atS}s`).join(' → ')} · 다음 mcp_reconnect 뒤 ${sAfter}`);
    // 디버그 로그에서 그때의 인증 줄만(주소는 가림 · 토큰 꼴이 있으면 줄을 버린다)
    const dbg = existsSync(join(OUT, 'debug-cc.log')) ? readFileSync(join(OUT, 'debug-cc.log'), 'utf8') : '';
    const authLines = dbg
      .split('\n')
      .filter((l) => /needs.?auth|401|403|refresh|invalid_grant|Unauthorized|Forbidden|SSE|reconnect/i.test(l) && shapes(l) === 0)
      .map((l) => l.replace(/https?:\/\/\S+/g, '[주소]').slice(0, 240))
      .slice(-40);
    writeFileSync(join(OUT, 'cc-auth-lines.txt'), authLines.join('\n'));
    check('비밀 — 허브 로그에 토큰 꼴 0', shapes(hubLog(1) + hubLog(2)) === 0, `허브 ${shapes(hubLog(1) + hubLog(2))}`);
  } finally {
    killTree(cc?.pid);
    await stopHub();
    for (const p of ['cred.json', 'keys', 'cc', 'debug-cc.log']) rmSync(join(OUT, p), { recursive: true, force: true });
    const pass = results.filter((r) => r.ok).length;
    writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, summary }, null, 2));
    console.log(`\n${pass}/${results.length} PASS · ${Math.round((Date.now() - t0) / 1000)}초 · 결과 = ${join(OUT, 'results.json')}`);
    process.exitCode = pass === results.length ? 0 : 1;
  }
}

void main();
