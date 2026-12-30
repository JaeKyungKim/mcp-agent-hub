// Screenshots for the user guide (docs/USER-GUIDE.md · docs/USER-GUIDE.ko.md) — the same screens in Korean and English.
//
// For each language: an empty database in a temporary folder → an isolated hub (4170 · 4171, test certificate) filled with the
// sample team of sample.ts → the first account, sign-in and approvals by real clicks → the dashboard (serve-ui.cjs, 4172) in a
// headless Chrome with a fresh profile → PNGs. The hub that runs on this PC is not touched.
//
// • Addresses on the screens are example LAN addresses (192.168.1.x): the isolated hub trusts this script and the dashboard
//   proxy as its front end (HUB_TRUSTED_PROXIES) and they send X-Forwarded-For.
// • ⛔ Nothing secret is printed or photographed. The password is random, codes are read from files and typed in; before a shot
//   the QR code and the secret under it are blurred, the approval number becomes 42 and the key folder's path a placeholder.
//   The temporary folder (database, keys, Chrome profile) is deleted at the end.
// • Numbers on the pictures: `marks` puts a numbered circle on an element, so the guide's text can point at it.
//
//   npx tsx test/user-guide/shots.ts [--package <unpacked install package>] [--lang ko|en] [--only flow,reports] [--out docs/images]
//   `--only scenarios` takes every picture of that section again (scenarios, scenarios-game, …).
//   Needs Chrome (GUIDE_CHROME) and git. Builds hub-ui/dist first (--no-build keeps the one that is there). --package runs the hub
//   of that package, so the Admin tab looks as it does after an install; without it the hub runs from this source tree.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { base32Decode, hotp, totpStep } from '../../src/auth/totp';
import { fixtureTlsDir } from '../tls-fixture';
import { SAMPLE, type Lang } from './sample';

const REPO = join(__dirname, '..', '..');
const argv = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv[i + 1];
};
const LANGS: Lang[] = opt('--lang') === 'ko' ? ['ko'] : opt('--lang') === 'en' ? ['en'] : ['ko', 'en'];
const ONLY = opt('--only')?.split(',').map((s) => s.trim());
const OUT = resolve(REPO, opt('--out') ?? 'docs/images');
const PKG = opt('--package') ? resolve(opt('--package')!) : undefined;
const TLS = fixtureTlsDir();
const CHROME = process.env.GUIDE_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [MCP_PORT, API_PORT, UI_PORT, CDP_PORT] = [4170, 4171, 4172, 4173];
const MCP = `https://localhost:${MCP_PORT}`;
const API = `https://localhost:${API_PORT}`;
const UI = `https://localhost:${UI_PORT}`;
const CALLBACK = 'http://localhost:51771/callback';
const [W, H, SCALE] = [1200, 750, 1.5];
const LOGIN = 'owner';
const WS = 'shop-app';
const MIN = 60_000;
const IP = { hub: '192.168.1.10', web: '192.168.1.21', qa: '192.168.1.22', server: '192.168.1.30' };
const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15',
  code: 'claude-code/2.1.330 (cli)',
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const note = (s: string) => console.log(`+${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s · ${s}`);
async function waitFor(pred: () => boolean | Promise<boolean>, ms: number, every = 250): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await sleep(every);
  }
  return !!(await pred());
}
if (!existsSync(CHROME)) throw new Error(`Chrome not found: ${CHROME} (set GUIDE_CHROME)`);
tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(join(TLS, 'ca.pem'), 'utf8')]);
process.env.NODE_EXTRA_CA_CERTS = join(TLS, 'ca.pem');

// ── the isolated hub and dashboard ──────────────────────────────
const STRIP = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_|PORT_MCP$|PORT_API$|PORT_UI$)/;
const baseEnv = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !STRIP.test(e[0])));
let DIR = '';
const dbPath = () => join(DIR, 'data', 'hub.db');
const hubEnv = (lang: Lang): Record<string, string> => ({
  ...baseEnv(),
  HUB_DATA_DIR: join(DIR, 'data'),
  HUB_KEYS_DIR: join(DIR, 'keys'),
  FEATURE_GUIDE_REPOS: JSON.stringify({ [WS]: join(DIR, 'shop-repo') }),
  HUB_HOST: '0.0.0.0',
  HUB_LANG: lang,
  PORT_MCP: String(MCP_PORT),
  PORT_API: String(API_PORT),
  LOG_DIR: join(DIR, 'logs'),
  HUB_TLS_DIR: TLS,
  HUB_TRUSTED_PROXIES: '127.0.0.1,::1',
});
const procs = new Set<ChildProcess>();
function startLogged(cmd: string, args: string[], cwd: string, env: Record<string, string>, log: string): ChildProcess {
  const fd = openSync(join(DIR, log), 'a');
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  procs.add(p);
  return p;
}
async function stop(p: ChildProcess): Promise<void> {
  procs.delete(p);
  if (!p.pid || p.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else p.kill();
  await waitFor(() => p.exitCode !== null || p.signalCode !== null, 10_000);
}
const up = (url: string) => waitFor(async () => fetch(url).then((r) => r.ok, () => false), 120_000, 400);
async function startHub(lang: Lang): Promise<ChildProcess> {
  const env = hubEnv(lang);
  const copy = join(DIR, 'package');
  if (PKG && !existsSync(copy)) {
    // A copy with the .env its installer would write — the Admin tab reads it
    cpSync(PKG, copy, { recursive: true });
    const keys = ['HUB_DATA_DIR', 'HUB_KEYS_DIR', 'LOG_DIR', 'HUB_HOST', 'HUB_LANG', 'PORT_MCP', 'PORT_API'];
    writeFileSync(join(copy, '.env'), `${keys.map((k) => `${k}=${env[k]}`).join('\n')}\nPORT_UI=${UI_PORT}\n`);
  }
  const p = PKG
    ? startLogged(process.execPath, [join(copy, 'start.cjs')], copy, env, 'hub.log')
    : startLogged(process.execPath, ['--import', 'tsx', 'src/index.ts'], REPO, env, 'hub.log');
  if (!(await up(`${API}/health`))) throw new Error('the isolated hub did not start');
  return p;
}
function withDb(fn: (d: Database.Database) => void): void {
  if (!resolve(dbPath()).startsWith(resolve(tmpdir()))) throw new Error('not a temporary database');
  const d = new Database(dbPath(), { fileMustExist: true });
  try {
    fn(d);
  } finally {
    d.close();
  }
}

// ── MCP — one session per agent ─────────────────────────────────
class Agent {
  private n = 0;
  private constructor(
    private h: Record<string, string>,
    readonly id: string,
  ) {}
  static async open(ip: string, project: string, laptop: string, o: { ws?: string; role: string; desc: string; bearer?: string }): Promise<Agent> {
    const h: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'user-agent': UA.code,
      'x-forwarded-for': ip,
      ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
    };
    const init = { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.330' } } };
    const r = await fetch(`${MCP}/mcp`, { method: 'POST', headers: h, body: JSON.stringify(init) });
    await r.text();
    const sid = r.headers.get('mcp-session-id');
    if (!sid) throw new Error(`initialize: HTTP ${r.status}`);
    const ws = o.ws ?? WS;
    const a = new Agent({ ...h, 'mcp-session-id': sid }, `${ws}-${project}-${laptop}`);
    await (await fetch(`${MCP}/mcp`, { method: 'POST', headers: a.h, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).text();
    await a.call('register_agent', { workspace: ws, project, laptop, name: a.id, role: o.role, role_desc: o.desc });
    return a;
  }
  async call(name: string, args: Record<string, unknown>): Promise<any> {
    const r = await fetch(`${MCP}/mcp`, { method: 'POST', headers: this.h, body: JSON.stringify({ jsonrpc: '2.0', id: ++this.n, method: 'tools/call', params: { name, arguments: args } }) });
    const t = await r.text();
    const m = JSON.parse(t.trimStart().startsWith('{') ? t : t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join(''));
    const text = String(m.result?.content?.[0]?.text ?? JSON.stringify(m.error));
    if (m.error || m.result?.isError) throw new Error(`${name}: ${text.slice(0, 400)}`);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  async close(): Promise<void> {
    await fetch(`${MCP}/mcp`, { method: 'DELETE', headers: this.h });
  }
}
async function put(url: string, ip: string, body: string): Promise<void> {
  const r = await fetch(url, { method: 'PUT', headers: { 'x-forwarded-for': ip }, body });
  if (!r.ok) throw new Error(`upload: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** The repository the feature guides point at: the orders guide stays valid, the checkout file changes after its guide was written. */
function makeRepo(): { anchor: string } {
  const dir = join(DIR, 'shop-repo');
  mkdirSync(join(dir, 'src', 'orders'), { recursive: true });
  mkdirSync(join(dir, 'src', 'checkout'), { recursive: true });
  const git = (...a: string[]): string => {
    const r = spawnSync('git', ['-C', dir, '-c', 'user.name=sample', '-c', 'user.email=sample@example.com', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'src', 'orders', 'list.ts'), 'export const MAX = 100;\n');
  writeFileSync(join(dir, 'src', 'orders', 'sort.ts'), 'export const sorts = [];\n');
  writeFileSync(join(dir, 'src', 'checkout', 'index.ts'), 'export function checkout() {}\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'orders and checkout');
  const anchor = git('rev-parse', 'HEAD');
  writeFileSync(join(dir, 'src', 'checkout', 'index.ts'), 'export function checkout() {\n  // 409 for removed products\n}\n');
  git('commit', '-q', '-am', 'checkout: 409 for removed products');
  return { anchor };
}

/** A made-up checkout screen for the images of a card: what the buyer sees when a payment fails, before and after. */
function checkoutScreen(s: { head: string; line: string; hint: string; button: string }, after: boolean): Promise<Buffer> {
  const text = (x: number, y: number, size: number, fill: string, value: string, more = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${more}>${value}</text>`;
  const row = (y: number, w: number) => `<rect x="60" y="${y}" width="${w}" height="16" rx="4" fill="#d8dee8"/><rect x="780" y="${y}" width="80" height="16" rx="4" fill="#d8dee8"/>`;
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="560" font-family="Malgun Gothic, Segoe UI, sans-serif"><rect width="920" height="560" fill="#f5f7fa"/>` +
        `<rect width="920" height="72" fill="#1f2a44"/>${text(60, 46, 26, '#ffffff', s.head, 'font-weight="700"')}${row(116, 300)}${row(156, 220)}${row(196, 260)}` +
        `<rect x="60" y="252" width="800" height="${after ? 136 : 96}" rx="10" fill="${after ? '#fff4e0' : '#fdecec'}" stroke="${after ? '#e0a030' : '#d9534f'}" stroke-width="2"/>` +
        `${text(92, 310, 28, '#22283a', s.line, 'font-weight="700"')}${after ? text(92, 354, 20, '#4a5268', s.hint) : ''}` +
        `<rect x="60" y="440" width="280" height="64" rx="10" fill="#2456d6"/>${text(200, 480, 22, '#ffffff', s.button, 'text-anchor="middle" font-weight="700"')}</svg>`,
    ),
  )
    .png()
    .toBuffer();
}

/** A small app that the help site's agent wrote as a scenario — the list of scenarios groups two workspaces with it. */
function refundApp(s: (typeof SAMPLE)['ko']['refund']): Record<string, unknown> {
  const order = ([what, when]: string[], i: number) => ({
    id: `order-${i + 1}`,
    row: [{ col: [{ text: what, bold: true, tone: 'strong' }, { text: when, size: 's', tone: 'muted' }], grow: 1, gap: 4 }, { tag: s.state }],
    align: 'middle', pad: 16, fill: 'surface', line: true, round: 8, tap: [{ go: 'why' }],
  });
  const screen = (id: string, name: string, col: unknown[]) => ({ id, name, body: { col, gap: 14, pad: 20 } });
  return {
    kind: 'app', title: s.title, about: s.about, device: 'phone', data: { why: '', sent: false }, start: 'pick',
    screens: [
      screen('pick', s.places[0], [{ text: s.head, size: 'xl', bold: true, tone: 'strong' }, { text: s.pick, tone: 'secondary' }, ...s.orders.map(order)]),
      screen('why', s.places[1], [{ text: s.ask, size: 'l', bold: true, tone: 'strong' }, { id: 'reason', input: s.hint, value: '{why}' }, { id: 'send', button: s.send, look: 'main', dim: { why: '' }, tap: [{ set: { sent: true } }, { go: 'done' }] }]),
      screen('done', s.places[2], [{ icon: 'check' }, { text: s.done, size: 'l', bold: true, tone: 'good' }, { text: s.next, tone: 'secondary' }]),
    ],
    goal: { sent: true },
    demo: ['tap order-1', `type reason ${s.why}`, 'tap send'],
  };
}

/** A daily report of the API agent, in the look a daily gets by itself. Returns its id. */
async function registerDaily(api: Agent, lang: Lang): Promise<number> {
  const D = SAMPLE[lang].report.daily;
  const [scope, settled, settledLabel, texts, limit, list] = D.points;
  const r = await api.call('register_report', {
    workspace: WS, from_agent_id: api.id, name: 'daily-12-18', template: 'daily-report', title: D.title,
    blocks: [
      { type: 'hero', eyebrow: D.eyebrow, title: D.h1, subtitle: D.sub, stats: [{ value: '3', label: D.stats[0] }, { value: '2', label: D.stats[1], tone: 'yellow' }, { value: '40 / 42', label: D.stats[2] }] },
      { type: 'track', title: D.track, steps: D.steps.map(([name, desc], i) => ({ name, ...(desc ? { desc } : {}), kind: i < 3 ? 'done' : i === 3 ? 'now' : 'next' })) },
      { type: 'section', num: '1', title: D.asks, blocks: [{ type: 'asks', items: [{ question: D.ask[0], reason: D.ask[1], who: D.ask[2], when: D.ask[3] }, { question: D.todo[0], who: D.todo[1], kind: 'do' }] }] },
      { type: 'section', num: '2', title: D.done, blocks: [
        { type: 'dayline', title: D.day, lanes: [
          { name: D.lanes[0], kind: 'tick', points: [{ at: '09:10', text: scope }, { at: '11:40', text: settled, label: settledLabel, kind: 'key' }] },
          { name: D.lanes[1], points: [{ at: '13:20', text: texts, label: '#121' }, { at: '14:45', text: limit, label: '#122' }, { at: '16:30', text: list, label: '#123' }] },
          { name: D.lanes[2], spans: [{ from: '15:00', to: '17:10', label: D.span }] },
        ] },
        { type: 'table', columns: D.cols, rows: D.rows.map(([what, how, state], i) => [what, how, ['#121 · #122', '#123', '#124'][i], { badge: { text: state, kind: i < 2 ? 'done' : 'wip' } }]) },
      ] },
    ],
  });
  return r.id as number;
}

/** The sample team at work: messages, a handoff, context, reports, files, guides and the tech list. Returns the design report's id. */
async function seed(lang: Lang, bearer: string): Promise<number> {
  const S = SAMPLE[lang];
  const { anchor } = makeRepo();
  const api = await Agent.open(IP.hub, 'api', 'a', { role: 'backend', desc: S.roles.api, bearer });
  const web = await Agent.open(IP.web, 'web', 'b', { role: 'frontend', desc: S.roles.web, bearer });
  const qa = await Agent.open(IP.qa, 'qa', 'c', { role: 'qa', desc: S.roles.qa, bearer });
  const doc = await Agent.open(IP.web, 'site', 'b', { ws: 'help-site', role: 'writer', desc: S.roles.writer, bearer });
  const [A, B, C] = [api.id, web.id, qa.id];

  const q1 = await web.call('send_message', { workspace: WS, from_agent_id: B, targets: [A], type: 'question', content: S.msg.q1 });
  await api.call('reply_message', { ref_msg_id: q1.msg_id, from_agent_id: A, targets: [B], content: S.msg.a1 });
  await web.call('read_messages', { agent_id: B });
  await web.call('send_message', { workspace: WS, from_agent_id: B, targets: [A], type: 'notify', content: S.msg.n1 });
  await api.call('read_messages', { agent_id: A });
  await api.call('send_message', { workspace: WS, from_agent_id: A, targets: [B, C], type: 'notify', content: S.msg.n2 });
  await qa.call('send_message', { workspace: WS, from_agent_id: C, targets: [A], type: 'question', content: S.msg.q2 });
  await doc.call('send_direct_message', { from_agent_id: doc.id, targets: [A], type: 'question', content: S.msg.dm });
  // the only scenario that is there from the start: no picture but the list of scenarios shows it (scenarios() below adds the others)
  await doc.call('create_scenario', { workspace: 'help-site', from_agent_id: doc.id, name: 'refund', scenario: refundApp(S.refund) });

  await api.call('set_context', { workspace: WS, key: 'api/orders-paging', owner_id: A, summary: S.context.paging, value: JSON.stringify({ style: 'cursor', limit_max: 100, next: 'next_cursor' }) });
  await api.call('set_context', { workspace: WS, key: 'env/staging', owner_id: A, summary: S.context.staging, value: JSON.stringify({ url: 'https://staging.example.com', deploy: '15:00' }) });
  await api.call('create_entry', {
    workspace: WS, kind: 'handoff', from_agent_id: A, to_role: 'backend', summary: S.handoff.summary,
    decided: S.handoff.decided, pending: S.handoff.pending, next_actions: S.handoff.next, pointers: { branch: 'checkout-v2' },
  });

  const bullet = (text: string) => [{ type: 'callout', kind: 'info', text }];
  await qa.call('register_report', { workspace: WS, from_agent_id: C, name: 'release-1-8', title: S.report.release.title, blocks: bullet(S.report.release.body) });
  await qa.call('register_report', { workspace: WS, from_agent_id: C, name: 'weekly-qa', title: S.report.qa.title, blocks: bullet(S.report.qa.body), status: 'draft' });
  const D = S.report.design;
  const body = (n: number) => ({
    workspace: WS, from_agent_id: A, name: 'checkout-v2-design', template: 'design-report', title: D.title,
    meta: { tag: `v${n}`, layout: 'full', theme: 'dark' },
    blocks: [
      { type: 'hero', eyebrow: D.eyebrow, title: D.h1, titleEm: D.em, subtitle: D.sub,
        stats: [{ value: '3', label: D.stats[0], tone: 'teal' }, { value: '1', label: D.stats[1], tone: 'yellow' }, { value: '100', label: D.stats[2], tone: 'teal' }] },
      { type: 'section', num: '01', title: D.s1, blocks: [{ type: 'table', columns: D.cols, rows: [
        ['`GET /orders`', D.rows[0][0], { badge: { text: D.rows[0][1], kind: 'done' } }],
        ['`POST /checkout`', D.rows[1][0], { badge: { text: D.rows[1][1], kind: 'pri-now' } }],
        ['`POST /payments`', D.rows[2][0], { badge: { text: D.rows[2][1], kind: 'pri-short' } }],
      ] }] },
      { type: 'section', num: '02', title: D.s2, blocks: [
        { type: 'railPipeline', steps: D.steps.map(([name, desc, badge], i) => ({ name, desc, tone: i < 2 ? 'accent' : 'neutral', ...(badge ? { badge: { text: badge, tone: 'accent' } } : {}) })) },
        { type: 'callout', kind: 'warn', text: D.warn },
      ] },
      { type: 'conclusion', title: D.end, body: [D.endBody] },
    ],
  });
  await api.call('register_report', body(1));
  const design = await api.call('register_report', body(2));
  await api.call('set_report_status', { workspace: WS, name: 'checkout-v2-design', state: 'awaiting_decision', decider: 'user', reason: S.report.decide, from_agent_id: A });

  // Kanban — two boards (plan v4): the API agent's release board with the web agent taking part, and QA's own regression
  // board; agents raise and work cards on them; the person's approve is a real click before the shot
  const K = S.kanban;
  const release = (await api.call('create_kanban_board', { workspace: WS, from_agent_id: A, ...K.boards.release, participants: [web.id] })).board.id as number;
  const regression = (await qa.call('create_kanban_board', { workspace: WS, from_agent_id: C, ...K.boards.regression })).board.id as number;
  const card = async (a: Agent, c: { title: string; why: string; list: string[] }, board = release): Promise<number> =>
    (await a.call('create_kanban_card', { workspace: WS, from_agent_id: a.id, board_id: board, title: c.title, why: c.why, checklist: c.list, images: 'none' })).card.id;
  const work = async (a: Agent, id: number, list: string[], done: number): Promise<void> => {
    await a.call('claim_kanban_card', { workspace: WS, from_agent_id: a.id, card_id: id });
    await a.call('update_kanban_card', { workspace: WS, from_agent_id: a.id, card_id: id, checklist: list.map((text, i) => ({ text, done: i < done })) });
  };
  // two screens on one card — uploaded the way an agent does it: with a script token, picked up once with the ticket of the tool
  const { pickup } = await api.call('issue_script_token', {});
  const got = await fetch(`${API}/script-token`, { method: 'POST', headers: { authorization: `Bearer ${/Bearer %s\\n' '([^']+)'/.exec(pickup.command)?.[1]}`, 'x-forwarded-for': IP.hub } });
  if (!got.ok) throw new Error(`script token: HTTP ${got.status}`);
  const scriptToken = (await got.text()).trim();
  const screens: { image_id: string; caption: string }[] = [];
  for (const [i, s] of K.codes.screens.entries()) {
    const r = await fetch(`${API}/images`, { method: 'POST', headers: { authorization: `Bearer ${scriptToken}`, 'content-type': 'image/png', 'x-forwarded-for': IP.hub }, body: new Uint8Array(await checkoutScreen(s, i > 0)) });
    if (!r.ok) throw new Error(`image: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    screens.push({ image_id: ((await r.json()) as { image_id: string }).image_id, caption: s.caption });
  }
  for (const c of [K.paging, K.codes]) {
    const id = await card(api, c);
    await work(api, id, c.list, c.list.length);
    await api.call('submit_kanban_card', { workspace: WS, from_agent_id: A, card_id: id, summary: c.summary, evidence: c.evidence, links: ['checkout-v2-design'], images: c === K.codes ? screens : 'none' });
  }
  await work(web, await card(web, K.scroll), K.scroll.list, 2);
  await work(qa, await card(qa, K.e2e, regression), K.e2e.list, 1);
  await card(api, K.csv);
  await card(web, K.widget);

  const f1 = await qa.call('request_file_upload', { workspace: WS, name: S.file.plan, scope: 'workspace', from_agent_id: C, note: S.file.v1 });
  await put(f1.upload_url, IP.qa, '# test plan\n'.repeat(40));
  const files = await qa.call('list_files', { workspace: WS, from_agent_id: C });
  const fileId = (files.files ?? files.items)[0].file_id;
  const f2 = await qa.call('request_file_update', { workspace: WS, file_id: fileId, base_version: 1, from_agent_id: C, note: S.file.v2 });
  await put(f2.upload_url, IP.qa, '# test plan\n'.repeat(60));
  const f3 = await web.call('request_file_upload', { workspace: WS, name: S.file.mock, scope: 'workspace', from_agent_id: B, note: S.file.v1 });
  await put(f3.upload_url, IP.web, 'order list\n'.repeat(20));

  await api.call('set_feature_guide', {
    workspace: WS, feature_key: 'orders/list', title: 'orders/list', summary: S.guide.orders, anchor_commit: anchor, from_agent_id: A,
    key_files: [{ path: 'src/orders/list.ts', role: S.guide.entry }, { path: 'src/orders/sort.ts' }], gotchas: [S.guide.gotcha], extend_here: S.guide.extend,
  });
  await api.call('set_feature_guide', {
    workspace: WS, feature_key: 'checkout/cart', title: 'checkout/cart', summary: S.guide.checkout, anchor_commit: anchor, from_agent_id: A,
    key_files: [{ path: 'src/checkout/index.ts' }],
  });

  const T = S.tech;
  for (const [k, title] of [['data', T.cat.data], ['client', T.cat.client], ['messaging', T.cat.messaging]]) await api.call('set_tech_category', { path: k, title, from_agent_id: A });
  for (const [key, title, cat, ring, text, who] of [
    ['kafka', 'Kafka', 'messaging', 'Assess', T.kafka, null],
    ['redis', 'Redis', 'data', 'Trial', T.redis, api],
    ['react', 'React', 'client', 'Adopt', T.react, web],
    ['postgresql', 'PostgreSQL', 'data', 'Adopt', T.postgres, api],
  ] as const) {
    await api.call('set_tech', { tech_key: key, title, summary: text[0], rationale: text[1], categories: [cat], from_agent_id: A });
    await api.call('set_tech_status', { tech_key: key, status: ring, from_agent_id: A });
    if (who) await who.call('set_tech_usage', { tech_key: key, from_agent_id: who.id });
  }
  for (const a of [api, web, qa, doc]) await a.close();
  note('sample team seeded');
  return Number(design.id);
}

/** The sample was written within seconds — spread the messages over the last hours. */
function settle(): void {
  withDb((d) => {
    const ids = (d.prepare('SELECT id FROM messages ORDER BY id').all() as Array<{ id: number }>).map((r) => r.id);
    const ago = [171, 168, 150, 96, 47, 38];
    const at = d.prepare('UPDATE messages SET created_at = ? WHERE id = ?');
    ids.forEach((id, i) => at.run(new Date(Date.now() - (ago[i] ?? 35) * MIN).toISOString(), id));
    d.prepare("UPDATE _migrations SET applied_at = '2026-12-01T09:00:00.000Z'").run();
  });
}

// ── Chrome DevTools ─────────────────────────────────────────────
type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };
class Cdp {
  private n = 0;
  private wait = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
  private subs: Array<(m: Msg) => void> = [];
  private constructor(private ws: WebSocket) {
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Msg;
      const w = m.id === undefined ? undefined : this.wait.get(m.id);
      if (!w) return this.subs.forEach((s) => s(m));
      this.wait.delete(m.id!);
      if (m.error) w.rej(new Error(m.error.message));
      else w.res(m.result);
    };
  }
  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      ws.onopen = () => res();
      ws.onerror = () => rej(new Error('DevTools connection failed'));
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

/** Where a numbered circle goes: a CSS selector, or the first element of `tag` whose text starts with `text`. */
type Mark = { sel: string; text?: string; dx?: number; dy?: number };
interface ShotOpts {
  width?: number;
  height?: number;
  /** Grow the window until no inner pane scrolls (up to this height) */
  full?: number;
  /** Cut to this element, `pad` pixels around it */
  clip?: string;
  pad?: number;
  /** …and no taller than this */
  clipHeight?: number;
  marks?: Mark[];
  /** File name without the language — the README pictures are not `guide-…` */
  as?: string;
}
/** Runs in the page: masks secrets, swaps texts that only this script causes (its ports, the working tree's state), and draws the
 *  numbered circles. */
const DRESS = `(marks, keyFolder, swaps) => {
  for (const e of document.querySelectorAll('.qr, .secret')) e.style.filter = 'blur(14px)';
  for (const e of document.querySelectorAll('.num')) e.textContent = '42';
  for (const c of document.querySelectorAll('code')) {
    const t = c.textContent || '';
    if (/^[A-Za-z]:[\\\\/]|[\\\\/]Users[\\\\/]|\\/(home|tmp)\\//.test(t)) {
      c.textContent = keyFolder + '/' + t.split(/[\\\\/]/).pop();
      c.style.fontFamily = 'inherit';
    }
  }
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) for (const [a, b] of swaps) if (n.data.includes(a)) n.data = n.data.split(a).join(b);
  document.querySelectorAll('[data-guide-mark]').forEach((e) => e.remove());
  const missing = [];
  marks.forEach((m, i) => {
    const all = Array.from(document.querySelectorAll(m.sel)).filter((e) => e.getClientRects().length);
    const el = m.text ? all.find((e) => (e.textContent || '').trim().startsWith(m.text)) : all[0];
    if (!el) return missing.push((i + 1) + ': ' + m.sel + (m.text ? ' "' + m.text + '"' : ''));
    const r = el.getBoundingClientRect();
    const b = document.createElement('div');
    b.setAttribute('data-guide-mark', '');
    b.textContent = String(i + 1);
    b.style.cssText = 'position:fixed;z-index:2147483647;width:24px;height:24px;border-radius:50%;background:#f59e0b;color:#111827;border:2px solid #fff;' +
      'font:700 13px/20px system-ui,sans-serif;text-align:center;box-sizing:border-box;box-shadow:0 1px 5px rgba(0,0,0,.6);' +
      'left:' + Math.max(2, r.left - 12 + (m.dx || 0)) + 'px;top:' + Math.max(2, r.top - 12 + (m.dy || 0)) + 'px';
    document.body.appendChild(b);
  });
  return missing;
}`;

class Tab {
  callbacks: string[] = [];
  private constructor(
    private cdp: Cdp,
    private sid: string,
    private lang: Lang,
    readonly context: string,
  ) {}
  /** A new context = a new browser (its own cookies) at an example address */
  static async open(cdp: Cdp, lang: Lang, o: { ua: string; ip?: string; intercept?: boolean }): Promise<Tab> {
    const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(cdp, sessionId, lang, browserContextId);
    for (const d of ['Page', 'Runtime', 'Network']) await t.send(`${d}.enable`);
    await t.send('Network.setUserAgentOverride', { userAgent: o.ua, acceptLanguage: lang === 'ko' ? 'ko-KR,ko' : 'en-US,en' });
    if (o.ip) await t.send('Network.setExtraHTTPHeaders', { headers: { 'X-Forwarded-For': o.ip } });
    await t.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('mcphub.dashboard.lang', '${lang}'); localStorage.setItem('mcphub.dashboard.lastWorkspace', '${WS}'); } catch {}`,
    });
    await t.metrics(H);
    if (o.intercept) {
      // The address Claude Code listens on — answered here, so the authorization code never leaves this script
      cdp.on((m) => {
        if (m.sessionId !== sessionId || m.method !== 'Fetch.requestPaused') return;
        t.callbacks.push(String(m.params.request.url));
        void t.send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, body: Buffer.from('ok').toString('base64') });
      });
      await t.send('Fetch.enable', { patterns: [{ urlPattern: `${CALLBACK}*`, requestStage: 'Request' }] });
    }
    return t;
  }
  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    return this.cdp.send(method, params, this.sid);
  }
  metrics(height: number, width = W): Promise<any> {
    return this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: false });
  }
  async eval<T>(expr: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`page script: ${String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 200)}`);
    return r.result.value as T;
  }
  async goto(url: string): Promise<void> {
    await this.send('Page.navigate', { url });
    await sleep(300);
    await waitFor(async () => (await this.eval<string>('document.readyState').catch(() => '')) === 'complete', 30_000, 200);
  }
  async waitText(text: string, ms = 20_000): Promise<void> {
    const ok = await waitFor(() => this.eval<boolean>(`!!document.body && document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`).catch(() => false), ms);
    if (!ok) throw new Error(`"${text}" is not on the page: ${(await this.eval<string>('document.body.innerText').catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  async waitSel(sel: string, ms = 20_000): Promise<void> {
    if (!(await waitFor(() => this.eval<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`).catch(() => false), ms))) throw new Error(`${sel} is not on the page`);
  }
  async type(sel: string, text: string): Promise<void> {
    await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ''; return true })()`);
    await this.send('Input.insertText', { text });
  }
  /** Click the first visible element (optionally: whose text contains `text`) */
  async click(sel: string, text?: string): Promise<void> {
    const ok = await this.eval<boolean>(
      `(() => { const e = Array.from(document.querySelectorAll(${JSON.stringify(sel)})).find((x) => x.getClientRects().length && ${text ? `(x.textContent || '').includes(${JSON.stringify(text)})` : 'true'}); if (!e) return false; e.click(); return true })()`,
    );
    if (!ok) throw new Error(`nothing to click: ${sel} ${text ?? ''}`);
  }
  /** Pick an option the way React notices */
  async select(sel: string, value: string): Promise<void> {
    await this.eval(
      `(() => { const e = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('change', { bubbles: true })); return true })()`,
    );
  }
  async shot(name: string, o: ShotOpts = {}): Promise<void> {
    if (ONLY && !ONLY.includes(name) && !(ONLY.includes('scenarios') && name.startsWith('scenarios-'))) return;
    let h = o.height ?? H;
    await this.metrics(h, o.width);
    await sleep(700);
    if (o.full) {
      const extra = await this.eval<number>(
        `(() => { let m = 0; for (const e of document.querySelectorAll('*')) { const s = getComputedStyle(e); if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) m = Math.max(m, e.scrollHeight - e.clientHeight) } return Math.max(m, document.documentElement.scrollHeight - innerHeight) })()`,
      );
      h = Math.min(o.full, h + extra);
      await this.metrics(h, o.width);
      await sleep(700);
    }
    const swaps = [[String(MCP_PORT), '4000'], [String(API_PORT), '4001'], [String(UI_PORT), '5173'], [' (uncommitted changes)', ''], ['(커밋 안 된 변경)', '']];
    const keyFolder = this.lang === 'ko' ? '<키 폴더>' : '<key folder>';
    const missing = await this.eval<string[]>(`(${DRESS})(${JSON.stringify(o.marks ?? [])}, ${JSON.stringify(keyFolder)}, ${JSON.stringify(swaps)})`);
    if (missing.length) throw new Error(`${name}: no element for mark ${missing.join(' · ')}`);
    const box = o.clip
      ? await this.eval<{ x: number; y: number; width: number; height: number }>(
          `(() => { const r = document.querySelector(${JSON.stringify(o.clip)}).getBoundingClientRect(); const p = ${o.pad ?? 0}, x = Math.max(0, r.left - p), y = Math.max(0, r.top - p); return { x, y, width: Math.min(innerWidth, r.right + p) - x, height: Math.min(innerHeight - y, r.bottom + p - y, ${o.clipHeight ?? 1e6}) } })()`,
        )
      : undefined;
    const r = await this.send('Page.captureScreenshot', { format: 'png', ...(box ? { clip: { ...box, scale: 1 } } : {}) });
    await this.eval(`document.querySelectorAll('[data-guide-mark]').forEach((e) => e.remove())`);
    const file = join(OUT, `${o.as ?? `guide-${name}`}-${this.lang}.png`);
    const png = await sharp(Buffer.from(r.data, 'base64')).png({ palette: true, quality: 90, effort: 10 }).toBuffer();
    writeFileSync(file, png);
    note(`${this.lang} ${name} · ${Math.round(png.length / 1024)} KB`);
  }
}

// ── secrets: read from files and pages, typed in, never printed ─
let secret: Buffer | null = null;
let lastStep = 0;
async function freshTotp(): Promise<string> {
  while (totpStep(Date.now()) <= lastStep) await sleep(400);
  lastStep = totpStep(Date.now());
  return hotp(secret!, lastStep);
}
const keyFile = (name: string) => readFileSync(join(DIR, 'keys', name), 'utf8').trim();
const b64url = (b: Buffer) => b.toString('base64url');
async function oauthStart(ip: string): Promise<{ url: string; clientId: string; verifier: string }> {
  const reg = await fetch(`${MCP}/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ client_name: 'claude-code (mcp-agent-hub)', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
  const clientId = String(((await reg.json()) as { client_id?: string }).client_id ?? '');
  if (!clientId) throw new Error(`client registration: HTTP ${reg.status}`);
  const verifier = b64url(randomBytes(32));
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256', state: b64url(randomBytes(8)), resource: `${MCP}/mcp`,
  });
  return { url: `${MCP}/authorize?${q}`, clientId, verifier };
}
async function exchange(t: Tab, s: { clientId: string; verifier: string }, ip: string): Promise<string> {
  if (!(await waitFor(() => t.callbacks.length > 0, 20_000))) throw new Error('no callback after the approval');
  const code = new URL(t.callbacks[0]).searchParams.get('code') ?? '';
  const r = await fetch(`${MCP}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': ip },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: s.verifier, client_id: s.clientId, redirect_uri: CALLBACK, resource: `${MCP}/mcp` }).toString(),
  });
  const token = ((await r.json()) as { access_token?: string }).access_token;
  if (!token) throw new Error(`token: HTTP ${r.status}`);
  return token;
}

// ── scenarios ───────────────────────────────────────────────────
/** The two samples of the dashboard, saved by two agents of the team the way any agent saves a scenario — so the pictures show stored ones,
 *  in the language of the guide. Then the list, with the one of the help site below them, the game, its map, the app and a capture. */
async function scenarios(cdp: Cdp, B: Tab, lang: Lang, api: Agent, web: Agent): Promise<void> {
  const samples = join(REPO, 'src', 'scenarios', 'samples');
  const read = (f: string) => JSON.parse(readFileSync(join(samples, f), 'utf8'));
  // the dashboard's own function for the English samples — loaded at run time, hub-ui is a project of its own
  const { reworded } = (await import(pathToFileURL(join(REPO, 'hub-ui', 'src', 'components', 'scenarios', 'samples.ts')).href)) as { reworded: <T>(v: T, words: Record<string, string>) => T };
  const said = <T>(v: T): T => (lang === 'ko' ? v : reworded(v, read('lang/en.json')));
  const game = said(read('our-game.json'));
  const app = said(read('our-app.json'));

  const { pickup } = await web.call('issue_script_token', {});
  const got = await fetch(`${API}/script-token`, { method: 'POST', headers: { authorization: `Bearer ${/Bearer %s\\n' '([^']+)'/.exec(pickup.command)?.[1]}`, 'x-forwarded-for': IP.web } });
  if (!got.ok) throw new Error(`script token: HTTP ${got.status}`);
  const sheet = await fetch(`${API}/images`, { method: 'POST', headers: { authorization: `Bearer ${(await got.text()).trim()}`, 'content-type': 'image/png', 'x-forwarded-for': IP.web }, body: new Uint8Array(readFileSync(join(samples, 'tiles.png'))) });
  if (!sheet.ok) throw new Error(`image: HTTP ${sheet.status} ${(await sheet.text()).slice(0, 200)}`);
  const { image_id } = (await sheet.json()) as { image_id: string };
  const objects = (game.objects as { how: string }[]).map((o) => (o.how === 'sheet' ? { ...o, image: image_id } : o));
  await web.call('put_scenario_objects', { workspace: WS, from_agent_id: web.id, objects });
  await web.call('create_scenario', { workspace: WS, from_agent_id: web.id, name: 'first-quest', scenario: game.scenario });
  await api.call('create_scenario', { workspace: WS, from_agent_id: api.id, name: 'two-decisions', scenario: app.scenario });

  // a capture is downloaded too — nothing is to be written on this PC
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: B.context });
  const open = async (hash: string, title: string): Promise<void> => {
    await B.goto('about:blank');
    await B.goto(`${UI}/#/scenarios${hash}`);
    await B.waitText(title);
    await sleep(1500);
  };
  await open('', game.scenario.title);
  await B.waitText(SAMPLE[lang].refund.title);
  await B.shot('scenarios', { height: 840 });

  await open(`/first-quest?ws=${WS}&way=map`, game.scenario.scenes[7].name);
  await B.shot('scenarios-map', { width: 1440, full: 1400, height: 760 });

  // The demo walks on by itself: waited for is the fight with the dragon, the liveliest scene
  await open(`/first-quest?ws=${WS}`, game.scenario.title);
  await B.metrics(1040, 1440);
  // The dragon speaks first — a longer line stays longer — and the fight begins when the words are gone. The capture is taken first:
  // the game stands still while its window is open and goes on from the same moment, so both pictures show the fight
  const speech = game.scenario.scenes[6].rules[0].do[0].say as string;
  await B.waitText(speech, 180_000);
  await sleep(1900 + speech.length * 45);
  await B.click('button', lang === 'ko' ? '캡처' : 'Capture');
  await B.click('dialog button', lang === 'ko' ? '내려받고 허브에 저장' : 'Download and keep at the hub');
  await B.waitText(lang === 'ko' ? '번호 복사' : 'Copy number');
  await B.shot('scenarios-capture', { width: 1200, height: 760, clip: 'dialog' });
  await B.metrics(1040, 1440);
  await B.click('dialog button', lang === 'ko' ? '닫기' : 'Close');
  await B.shot('scenarios-game', { width: 1440, height: 1040 });

  // The app's demo presses one thing after another: waited for is the card in front, before it is approved
  await open(`/two-decisions?ws=${WS}`, app.scenario.title);
  await B.metrics(1000, 1440);
  const asked = app.scenario.screens[2].body.row[1].col[7].text as string;
  const inApp = `(document.querySelector('[data-frame] [data-app]')?.shadowRoot?.textContent || '').includes(${JSON.stringify(asked)})`;
  if (!(await waitFor(() => B.eval<boolean>(inApp), 60_000, 100))) throw new Error('the card of the app did not open');
  await B.shot('scenarios-app', { width: 1440, height: 1000 });
}

// ── the tour ────────────────────────────────────────────────────
async function tour(cdp: Cdp, lang: Lang, hub: ChildProcess): Promise<void> {
  const S = SAMPLE[lang];
  const L = <T>(k: T, e: T): T => (lang === 'ko' ? k : e);
  const password = `Ug-${b64url(randomBytes(15))}`;
  const page: ShotOpts = { width: 700, height: 300, full: 1200 };

  // First account — in the hub PC's browser
  const A = await Tab.open(cdp, lang, { ua: UA.chrome });
  await A.goto(`${API}/setup`);
  await A.waitSel('#code');
  await A.shot('setup-form', page);
  await A.type('#code', keyFile('setup-code.txt'));
  await A.type('#login', LOGIN);
  await A.type('#pw', password);
  await A.type('#pw2', password);
  await A.click('button[type="submit"]');
  await A.waitSel('#totp');
  secret = base32Decode((await A.eval<string>(`document.querySelector('.secret').textContent`)).replace(/\s+/g, ''));
  await A.shot('setup-qr', page);
  await A.type('#totp', await freshTotp());
  await A.click('button[type="submit"]');
  await waitFor(async () => !(await A.eval<boolean>(`!!document.querySelector('#totp')`).catch(() => true)), 20_000);

  // Dashboard sign-in
  const D = await Tab.open(cdp, lang, { ua: UA.safari, ip: IP.web });
  await D.goto(`${UI}/`);
  await D.waitSel('form input[type="password"]');
  await D.shot('sign-in', { width: 900, height: 480 });

  // Claude Code's first sign-in: the approval pages (this browser becomes an approved device)
  const B = await Tab.open(cdp, lang, { ua: UA.chrome, ip: IP.hub, intercept: true });
  const s = await oauthStart(IP.hub);
  await B.goto(s.url);
  await B.waitSel('#pw');
  await B.type('#login', LOGIN);
  await B.type('#pw', password);
  await B.type('#code', await freshTotp());
  await B.click('button[type="submit"]');
  await B.waitSel('#dc');
  await B.type('#dc', keyFile('device-code.txt'));
  await B.click('button[type="submit"]');
  await B.waitSel('button[value="allow"]');
  await B.shot('approve', page);
  await B.click('button[value="allow"]');
  const bearer = await exchange(B, s, IP.hub);

  const open = async (tab: string, text?: string): Promise<void> => {
    await B.goto('about:blank');
    await B.goto(`${UI}/#/${tab}`);
    await B.waitSel('nav');
    if (text) await B.waitText(text);
    await sleep(900);
  };

  // Still an empty hub: the checklist opens by itself
  await open('flow');
  await B.waitSel('[role="dialog"]');
  await sleep(1500);
  await B.shot('get-started', { height: 1150, clip: '[role="dialog"]' });

  const design = await seed(lang, bearer);
  await stop(hub);
  settle();
  await startHub(lang);

  // The agents come back — two of them take the build machine
  const api = await Agent.open(IP.hub, 'api', 'a', { role: 'backend', desc: S.roles.api, bearer });
  const web = await Agent.open(IP.web, 'web', 'b', { role: 'frontend', desc: S.roles.web, bearer });
  const qa = await Agent.open(IP.qa, 'qa', 'c', { role: 'qa', desc: S.roles.qa, bearer });
  for (const [name, fp] of [['build-pc', 'a'], ['gpu-box', 'b']]) {
    const fingerprint = createHash('sha256').update(`sample-${fp}`).digest('hex');
    for (const a of name === 'build-pc' ? [api, web, qa] : [api]) await a.call('join_machine', { fingerprint, name, from_agent_id: a.id });
  }
  await api.call('set_machine_modes', { machine: 'build-pc', modes: ['exclusive', 'e2e', 'shared'], conflicts: [['e2e', 'e2e']], base_version: 1, reason: S.machine.reason, from_agent_id: api.id });
  await qa.call('claim_machine', { machines: ['build-pc'], mode: 'e2e', minutes: 60, expected_minutes: 40, note: S.machine.e2e, from_agent_id: qa.id });
  await web.call('claim_machine', { machines: ['build-pc'], mode: 'e2e', minutes: 30, expected_minutes: 10, note: S.machine.shared, from_agent_id: web.id });
  await api.call('claim_machine', { machines: ['gpu-box'], mode: 'shared', minutes: 30, expected_minutes: 5, from_agent_id: api.id }).then((r) => api.call('release_machine', { claim_id: r.claim_id, from_agent_id: api.id }));

  /** Explorer, Reports, Files and Guides start with the workspace cards */
  const pick = async (text: string): Promise<void> => {
    await B.waitText('help-site');
    await B.click('button,[role="button"],div.cursor-pointer', WS);
    await B.waitText(text);
    await sleep(900);
  };

  // The News tab before the others: opening it takes the dot off the menu, so the other pictures are without it
  await open('news', L('허브 공개일', 'Public since'));
  await B.shot('news', { width: 1440, height: 860 });
  await B.goto(`${UI}/#/news/0.4.0`);
  await B.waitText(L('올릴 때 할 일', 'When you upgrade'));
  await sleep(900);
  await B.shot('news-item', { width: 1440, height: 860 });

  await open('flow', WS);
  await B.waitSel('[data-thread]');
  await B.click('[data-thread]', L('첫 답', 'first reply'));
  await B.waitText(S.msg.a1.slice(0, 6));
  await B.shot('flow', {
    width: 1440,
    height: 860,
    marks: [
      { sel: 'button[aria-haspopup="listbox"]', dx: 160 },
      { sel: 'nav', dx: 63, dy: 84 },
      { sel: 'span.uppercase', text: 'Agents', dx: 74, dy: 4 },
      { sel: `section[aria-label="${L('내가 정할 것', 'Waiting for you')}"]` },
      { sel: `section[aria-label="${L('지금 기다리는 것', 'Waiting now')}"]` },
      { sel: `section[aria-label="${L('대화 줄기', 'Threads')}"]` },
      { sel: `section[aria-label="${L('누른 항목', 'Selected item')}"]` },
      { sel: `section[aria-label="${L('실행 히스토리', 'Activity history')}"]` },
      { sel: '[data-status-bar]', dx: 480, dy: 14 },
    ],
  });
  await B.shot('readme-flow', { width: 1440, height: 860, as: 'flow' });
  await open('kanban');
  // the workspace picker (top bar) → the board list of that workspace, and the open picker cut out on its own (it covers the
  // first board) → one board
  await B.click('button[aria-haspopup="listbox"]');
  await B.click('li[role="option"]', WS);
  await B.waitText(S.kanban.boards.release.name);
  await B.shot('kanban-boards', {
    width: 1440,
    height: 540,
    marks: [{ sel: 'button[aria-haspopup="listbox"]', dx: 160 }, { sel: 'a[data-board]', text: S.kanban.boards.release.name }, { sel: 'section button', text: L('새 보드', 'New board') }],
  });
  await B.click('button[aria-haspopup="listbox"]');
  await B.waitText(L('전체 워크스페이스', 'Every workspace'));
  await B.shot('workspace-picker', { width: 1440, height: 480, clip: 'div:has(> div > input[role="combobox"])', pad: 48 });
  await B.click('li[role="option"]', WS);
  await B.click('a[data-board]', S.kanban.boards.release.name);
  // the board opens on the cards in review
  await B.waitText(S.kanban.codes.title);
  await B.click('button[data-card]', S.kanban.paging.title);
  await B.waitText(S.kanban.paging.summary);
  await B.click('aside button', L('승인', 'Approve'));
  await B.waitText(L('— 지금 승인 완료', '— now Done'));
  await B.click('button[data-card]', S.kanban.codes.title);
  await B.waitText(S.kanban.codes.summary);
  await B.waitSel('aside [data-thumb] img');
  await B.shot('kanban', { width: 1440, height: 860 });
  // One of its images, large
  await B.click(`aside button[data-thumb][aria-label*="${S.kanban.codes.screens[1].caption}"]`);
  await B.waitText('2 / 2');
  await sleep(500);
  await B.shot('kanban-image', { width: 1440, height: 760 });
  await B.click(`[aria-modal="true"] button[aria-label="${L('닫기', 'Close')}"]`);
  // Taking the open card to QA's board: its agent takes no part there yet, so the window says it joins · closed without moving
  await B.click('[data-move]');
  await B.waitSel('[role="dialog"] input[type="radio"]');
  await B.click('[role="dialog"] label', S.kanban.boards.regression.name);
  await B.waitText(L('에이전트를 함께 넣습니다', 'added with the move'));
  await B.shot('kanban-move', { width: 1440, height: 760 });
  await B.click('[role="dialog"] button', L('닫기', 'Close'));
  // The live report of this board (never stored · read only), opened from the Kanban tab
  await B.click('a', L('리포트로 보기', 'View as report'));
  await B.waitText(L(`칸반 현황 — ${S.kanban.boards.release.name}`, `Kanban status — ${S.kanban.boards.release.name}`));
  await B.waitText(L('최근 14일', 'Last 14 days'));
  await sleep(900);
  await B.shot('kanban-report', { width: 1440, height: 900 });
  // A card nobody claimed is proposed for dropping → found by its number on the board list → its panel → dropped by a real
  // click, so the cards that wait are the same in the pictures after this one
  const { cards } = await web.call('list_kanban_cards', { workspace: WS, lane: 'todo' });
  const widget = (cards as { id: number; title: string }[]).find((c) => c.title === S.kanban.widget.title)!.id;
  await web.call('submit_kanban_card', { workspace: WS, from_agent_id: web.id, card_id: widget, propose_drop: true, summary: S.kanban.widget.drop, images: 'none' });
  await open('kanban', S.kanban.boards.release.name);
  await B.type('input[type="search"]', `K-${widget}`);
  await B.waitSel('a[data-found]');
  await B.shot('kanban-find', { width: 1440, height: 440 });
  await B.click('a[data-found]');
  await B.waitText(S.kanban.widget.drop);
  await B.shot('kanban-drop', { width: 1440, height: 760 });
  await B.click('aside button', L('폐기', 'Drop'));
  await B.waitText(L('— 지금 드랍/폐기', '— now Dropped'));

  await open('explorer');
  await pick('shop-app-qa-c');
  await B.shot('explorer', { height: 620 });
  await B.click('button,[role="button"],div.cursor-pointer', 'shop-app-api-a');
  await B.waitText('api/orders-paging', 8_000).catch(() => undefined);
  await sleep(900);
  await B.shot('explorer-agent', { height: 800 });

  await open('reports');
  await pick(S.report.qa.title);
  await B.shot('reports', {
    height: 560,
    marks: [{ sel: 'button', text: L('★ 즐겨찾기만', '★ Favorites only') }, { sel: 'input' }, { sel: 'main button', text: '☆', dx: 4, dy: -12 }, { sel: 'main button', text: L('상태', 'Status'), dx: L(34, 42), dy: 8 }],
  });
  // Only a person can confirm a report — the status form on its card
  await B.click('main button', L('상태', 'Status'));
  await B.waitSel('main select');
  await B.select('main select', 'confirmed');
  await B.eval(`document.querySelector('main select').closest('[class*="rounded-lg"]').id = 'guide-clip'`);
  await sleep(500);
  await B.shot('report-status', { height: 560, clip: '#guide-clip', pad: 10 });
  await B.goto(`${UI}/#/reports/${design}`);
  await B.waitText(S.report.design.end);
  await sleep(900);
  await B.shot('report', {
    height: 860,
    marks: [{ sel: 'button', text: L('🕘 판 이력', '🕘 Versions') }, { sel: 'button,a', text: L('⬇ HTML 다운로드', '⬇ Download HTML') }, { sel: '[class*="border-b"]', text: L('결정 대기', 'Awaiting decision') }, { sel: 'button', text: L('◀ 목차', '◀ Contents') }],
  });
  await B.shot('readme-report', { width: 1440, height: 860, as: 'report' });

  await open('files');
  await pick(S.file.plan);
  await B.click('button', S.file.plan);
  await B.waitText(S.file.v2);
  await B.shot('files', { height: 620 });

  await open('guides');
  await pick('cross-project');
  await B.click('button,[role="button"],div.cursor-pointer', 'cross-project');
  await B.waitText('checkout');
  await B.click('button,[role="button"],div.cursor-pointer', 'list');
  await B.waitText(S.guide.orders);
  await sleep(900);
  await B.shot('guides', { height: 820 });

  await open('machines', 'build-pc');
  await B.click('button,[role="button"],div.cursor-pointer', 'build-pc');
  await sleep(1200);
  await B.shot('machine', {
    height: 860,
    marks: [
      { sel: 'div.font-semibold', text: L('쥔 쪽', 'Holders'), dx: 74 },
      { sel: 'div.font-semibold', text: L('줄 ·', 'Queue'), dx: 70 },
      { sel: 'button', text: L('강제 해제', 'Force release'), dx: L(72, 88) },
      { sel: 'h2', text: L('규칙표', 'Rules'), dx: 60 },
    ],
  });

  await open('tech', 'PostgreSQL');
  await B.shot('tech', { height: 720 });

  await open('tools', 'register_agent');
  await B.shot('tools', { height: 720 });

  await open('search');
  await B.select('main select', WS);
  await B.type('main input', S.search);
  await B.click('main button', L('찾기', 'Search'));
  await sleep(1500);
  await B.shot('search', { height: 720 });

  await open('admin');
  await sleep(2500);
  await B.shot('admin', { height: 900 });

  // The look that opens with the conclusion — after the search, so that no other picture has this report in it
  await B.goto(`${UI}/#/reports/${await registerDaily(api, lang)}`);
  await B.waitSel('.report-root.brief .day');
  await sleep(900);
  await B.shot('report-daily', {
    height: 1180,
    marks: [{ sel: '.hero-sub strong', dx: -4 }, { sel: '.asks' }, { sel: '.day', dy: 10 }, { sel: 'button', text: L('밝게 보기', 'Light view') }],
  });

  // After the other tabs, so that no other picture has these scenarios and this captured file in it · before the requests below,
  // whose banner would be on top of every screen
  await scenarios(cdp, B, lang, api, web);

  // A new browser and a machine without a screen ask to be let in
  const C = await Tab.open(cdp, lang, { ua: UA.safari, ip: IP.web });
  const c = await oauthStart(IP.web);
  await C.goto(c.url);
  await C.waitSel('#pw');
  await C.type('#login', LOGIN);
  await C.type('#pw', password);
  await C.type('#code', await freshTotp());
  await C.click('button[type="submit"]');
  await C.waitSel('.num');
  await C.shot('new-browser', page);
  const pair = await fetch(`${API}/pair`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': IP.server }, body: JSON.stringify({ name: 'build-server', owner: 'ci@build-server' }) });
  await pair.text();
  if (pair.status !== 201) throw new Error(`pairing request: HTTP ${pair.status}`);
  await open('devices', 'build-server');
  await sleep(1200);
  const todo = `section[aria-label="${L('할 일', 'To do')}"] > div:last-child > *`;
  await B.shot('devices', { height: 600, marks: [{ sel: `${todo}:nth-child(1)` }, { sel: `${todo}:nth-child(2)` }] });
  await B.shot('devices-sign-ins', { full: 2600, clip: `section[aria-label="${L('로그인 · 자격', 'Sign-ins · credentials')}"]`, pad: 16, clipHeight: 650 });
  for (const a of [api, web, qa]) await a.close();
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  if (!argv.includes('--no-build')) {
    const vite = join(REPO, 'hub-ui', 'node_modules', 'vite', 'bin', 'vite.js');
    const b = spawnSync(process.execPath, [vite, 'build', '--configLoader', 'bundle'], { cwd: join(REPO, 'hub-ui'), env: { ...baseEnv(), VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' }, encoding: 'utf8', windowsHide: true });
    if (b.status !== 0) throw new Error(`dashboard build: ${(b.stderr || b.stdout).slice(-300)}`);
    note('dashboard built');
  }
  for (const lang of LANGS) {
    DIR = mkdtempSync(join(tmpdir(), 'mcphub-guide-'));
    for (const d of ['data', 'keys', 'logs']) mkdirSync(join(DIR, d));
    secret = null;
    let cdp: Cdp | null = null;
    try {
      const sql = readdirSync(join(REPO, 'drizzle')).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().map((f) => `drizzle/${f}`);
      const c = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/apply-sql.ts', '--create', ...sql], { cwd: REPO, env: { ...baseEnv(), HUB_DATA_DIR: join(DIR, 'data') }, encoding: 'utf8', windowsHide: true });
      if (c.status !== 0) throw new Error(`apply-sql: ${(c.stderr || c.stdout).slice(-300)}`);
      const hub = await startHub(lang);
      const uiEnv = { ...baseEnv(), PORT_UI: String(UI_PORT), PORT_API: String(API_PORT), HUB_HOST: '127.0.0.1', HUB_TLS_DIR: TLS };
      startLogged(process.execPath, [join(REPO, 'hub-ui', 'serve-ui.cjs')], join(REPO, 'hub-ui'), uiEnv, 'ui.log');
      if (!(await up(`${UI}/`))) throw new Error('the isolated dashboard did not start');
      startLogged(
        CHROME,
        ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors', `--lang=${lang}`, `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${join(DIR, 'chrome')}`, 'about:blank'],
        DIR, baseEnv(), 'chrome.log',
      );
      let url = '';
      await waitFor(async () => {
        url = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then(async (r) => String(((await r.json()) as { webSocketDebuggerUrl?: string }).webSocketDebuggerUrl ?? ''), () => '');
        return !!url;
      }, 30_000);
      cdp = await Cdp.connect(url);
      await tour(cdp, lang, hub);
    } finally {
      cdp?.close();
      for (const p of [...procs].reverse()) await stop(p);
      await sleep(1000);
      if (argv.includes('--keep')) note(`kept ${DIR}`);
      else
        try {
          rmSync(DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
        } catch (e) {
          // Windows keeps a file of a process that has just ended for a while — the next language is not to wait for it
          note(`not deleted: ${DIR} (${(e as Error).message.slice(0, 80)})`);
        }
    }
  }
}

main().catch((e: unknown) => {
  console.error(`failed: ${String((e as Error)?.message ?? e).slice(0, 600)}`);
  process.exitCode = 1;
});
