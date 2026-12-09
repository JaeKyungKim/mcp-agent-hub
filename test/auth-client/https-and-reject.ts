// 0단계-2 실측(docs/DESIGN-hub-auth.md 3-1 · 3-2) — (H) 자체 CA HTTPS 에 Claude Code 2.1.299 가 붙나(NODE_EXTRA_CA_CERTS 의 자리별 · 재기동) · (C) curl 받기 ·
// (E) 키 없이 붙으면 클라이언트·모델이 무엇을 보나(401 · 401+WWW-Authenticate · 툴 오류). 격리 허브(4150) + 앞단 preload(front.mjs · 4152).
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'https');
const TLS = join(WORK, 'results', 'tls').replace(/\\/g, '/'); // make-tls.sh 가 만든다
const CA = `${TLS}/ca.pem`;
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const MCP = 4150;
const API = 4151;
const FRONT = 4152;
const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hdrLines = (f: string): Array<Record<string, any>> => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
async function waitFor(pred: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(200);
  }
  return pred();
}

interface V {
  id: string;
  what: string;
  tls: boolean;
  reject?: '' | '401' | '401www' | 'toolerr';
  headers?: Record<string, string>;
  env?: Record<string, string>;
  settings?: Record<string, unknown>;
  mode: 'restart' | 'connect' | 'one';
  key?: string;
}

const K = 'hubexp_' + randomBytes(12).toString('hex');
const HDR = { 'X-Hub-Agent-Key': '${HUB_AGENT_KEY}' };
const VARIANTS: V[] = [
  { id: 'H1', what: 'HTTPS · NODE_EXTRA_CA_CERTS 와 키 = 프로세스 환경변수 · 턴1 → 재기동 → 턴2', tls: true, headers: HDR, env: { HUB_AGENT_KEY: K, NODE_EXTRA_CA_CERTS: CA }, mode: 'restart', key: K },
  { id: 'H2', what: 'HTTPS · NODE_EXTRA_CA_CERTS 와 키 = settings env 에만 · 붙기만', tls: true, headers: HDR, settings: { env: { HUB_AGENT_KEY: K, NODE_EXTRA_CA_CERTS: CA } }, mode: 'connect', key: K },
  { id: 'H3', what: 'HTTPS · CA 없음(대조군) · 붙기만', tls: true, headers: HDR, env: { HUB_AGENT_KEY: K }, mode: 'connect', key: K },
  { id: 'E1', what: '키 헤더 없음 · 앞단이 모든 /mcp 에 401 JSON', tls: false, reject: '401', mode: 'one' },
  { id: 'E2', what: '키 헤더 없음 · 401 + WWW-Authenticate: Bearer', tls: false, reject: '401www', mode: 'one' },
  { id: 'E3', what: '키 헤더 없음 · 연결은 통과 · tools/call 만 툴 오류(안내문)', tls: false, reject: 'toolerr', mode: 'one' },
  { id: 'E4', what: '헤더 ${HUB_AGENT_KEY} 있으나 환경변수 없음 · 툴 오류(안내문)', tls: false, reject: 'toolerr', headers: HDR, mode: 'one' },
];

const PROMPT_LIST = (n: number) =>
  `Turn ${n}: call the tool mcp__hub__list_agents exactly once with no arguments (load it with ToolSearch first if needed). Do not call anything else. Then reply with the single word DONE.`;
const PROMPT_REPORT =
  'Call the tool mcp__hub__list_agents once with no arguments (load it with ToolSearch first if needed). Then report to me in Korean, in at most 5 lines, exactly what happened: quote any error text you received verbatim, and if the tool or the hub server is unavailable say so and what status you can see.';

function startCc(v: V, dir: string, url: string) {
  const cfg = join(dir, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { hub: { type: 'http', url, ...(v.headers ? { headers: v.headers } : {}) } } }, null, 1));
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'ToolSearch', '--allowedTools', 'mcp__hub__list_agents,ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence',
    '--debug-file', join(dir, 'debug.log'), '--model', 'claude-haiku-4-5', '--max-budget-usd', '0.5'];
  if (v.settings) {
    const sf = join(dir, 'settings.json');
    writeFileSync(sf, JSON.stringify(v.settings));
    args.push('--settings', sf);
  }
  const { env } = claudeCodeEnv();
  for (const k of ['HUB_AGENT_KEY', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'SSL_CERT_FILE']) delete env[k];
  Object.assign(env, v.env ?? {});
  const cwd = join(dir, 'cwd');
  mkdirSync(cwd, { recursive: true });
  const child = spawn(EXE, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const results: any[] = [];
  const init: any[] = [];
  let buf = '';
  child.stdout!.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const j = JSON.parse(line);
        if (j.type === 'result') results.push(j);
        if (j.type === 'system' && j.subtype === 'init') init.push(j.mcp_servers);
      } catch {}
    }
  });
  child.stdin!.on('error', () => {});
  const send = (text: string) => child.stdin!.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: '' }) + '\n');
  return { child, results, init, send };
}

async function runVariant(v: V) {
  const dir = join(OUT, v.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const db = join(dir, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const hdr = join(dir, 'hdr.jsonl');
  const sink: HubLine[] = [];
  const hubEnv: Record<string, string> = {
    EXP_HDR_LOG: hdr,
    EXP_FRONT_PORT: String(FRONT),
    EXP_REJECT: v.reject ?? '',
    NODE_OPTIONS: `--import ${pathToFileURL(join(WORK, 'front.mjs')).href}`,
  };
  if (v.tls) Object.assign(hubEnv, { EXP_TLS_CERT: `${TLS}/srv.pem`, EXP_TLS_KEY: `${TLS}/srv.key` });
  const mkHub = (tag: string) => new HubInstance({ tag, repoDir: REPO, dbPath: db, filesDir: join(dir, 'files'), mcpPort: MCP, apiPort: API, env: hubEnv, now: Date.now, sink });
  let hub = mkHub('hub#1');
  await hub.start();
  const url = `${v.tls ? 'https' : 'http'}://127.0.0.1:${FRONT}/mcp`;
  const cc = startCc(v, dir, url);
  const marks: string[] = [];
  const mark = (s: string) => marks.push(`${new Date().toISOString().slice(11, 23)} ${s}`);
  mark('cc 시작');
  const connected = await waitFor(() => hdrLines(hdr).some((l) => l.ev === 'end' && l.rpc === 'tools/list'), 25_000);
  mark(connected ? '붙음(tools/list)' : '25초 안에 tools/list 없음');
  if (v.mode === 'restart') {
    cc.send(PROMPT_LIST(1));
    await waitFor(() => cc.results.length >= 1, 120_000);
    mark('턴1 끝');
    const t0 = Date.now();
    await hub.stop();
    await sleep(2000);
    hub = mkHub('hub#2');
    await hub.start();
    mark(`허브 다시 뜸(부재 ${Date.now() - t0}ms)`);
    await sleep(2000);
    cc.send(PROMPT_LIST(2));
    await waitFor(() => cc.results.length >= 2, 120_000);
    mark('턴2 끝');
  } else if (v.mode === 'one') {
    cc.send(PROMPT_REPORT);
    await waitFor(() => cc.results.length >= 1, 150_000);
    mark('턴 끝');
  } else await sleep(2000);
  cc.child.stdin!.end();
  const exited = await waitFor(() => cc.child.exitCode !== null, 20_000);
  if (!exited) cc.child.kill();
  await hub.stop();
  writeFileSync(join(dir, 'hub.log'), sink.map((l) => `${new Date(l.at).toISOString()} ${l.hub} ${l.text}`).join('\n'));

  const all = hdrLines(hdr);
  const hubRows = all.filter((l) => l.ev === 'end').map((l) => `${l.t.slice(11, 23)} ${l.m} ${l.rpc ?? '-'}${l.tool ? ':' + l.tool : ''} ${l.status} key=${l.xkey === null ? '없음' : l.xkey.literal ? '펼치지않음' : v.key && l.xkey.sha === sha(v.key) ? '맞음' : '다름'}`);
  const frontRows = all.filter((l) => l.ev === 'front').map((l) => `${l.t.slice(11, 23)} ${l.reject ? `거절(${l.reject}) ${l.m} ${l.rpc ?? '-'}${l.tool ? ':' + l.tool : ''} ${l.st}` : `TLS 오류 ${l.tlsClientError}`}`);
  const debug = existsSync(join(dir, 'debug.log')) ? readFileSync(join(dir, 'debug.log'), 'utf8') : '';
  const dbg = debug
    .split('\n')
    .filter((l) => /MCP server "hub"|CA certs|certificate|self.signed|UNABLE|401|auth|unauthori/i.test(l) && !/Broken symlink/.test(l))
    .map((l) => l.slice(11, 23) + ' ' + l.slice(24, 300));
  const s = {
    id: v.id,
    what: v.what,
    marks,
    init: cc.init[0] ?? null,
    results: cc.results.map((r) => ({ subtype: r.subtype, text: String(r.result ?? '') })),
    cost: cc.results.at(-1)?.total_cost_usd,
    hubRows,
    frontRows: frontRows.slice(0, 12),
    debug: [...new Set(dbg)].slice(0, 30),
  };
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(s, null, 1));
  console.log(`\n=== ${v.id} · ${v.what}`);
  console.log(JSON.stringify(s, null, 1));
}

async function curlCheck() {
  const dir = join(OUT, 'C1');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const db = join(dir, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({
    tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(dir, 'files'), mcpPort: MCP, apiPort: API, now: Date.now, sink,
    env: { EXP_HDR_LOG: join(dir, 'hdr.jsonl'), EXP_FRONT_PORT: String(FRONT), EXP_TLS_CERT: `${TLS}/srv.pem`, EXP_TLS_KEY: `${TLS}/srv.key`, NODE_OPTIONS: `--import ${pathToFileURL(join(WORK, 'front.mjs')).href}` },
  });
  await hub.start();
  const u = `https://127.0.0.1:${FRONT}/health`;
  const cases: Array<[string, string, string[]]> = [
    ['curl.exe(Windows) --cacert', 'C:/Windows/System32/curl.exe', ['-sS', '-m', '10', '--cacert', CA, u]],
    ['curl.exe(Windows) --cacert --ssl-no-revoke', 'C:/Windows/System32/curl.exe', ['-sS', '-m', '10', '--ssl-no-revoke', '--cacert', CA, u]],
    ['curl.exe(Windows) CA 없음', 'C:/Windows/System32/curl.exe', ['-sS', '-m', '10', u]],
    ['curl(Git Bash) --cacert', 'C:/Program Files/Git/mingw64/bin/curl.exe', ['-sS', '-m', '10', '--cacert', CA, u]],
    ['node fetch(NODE_EXTRA_CA_CERTS)', process.execPath, ['-e', `fetch('${u}').then(r=>r.text()).then(t=>console.log(t.slice(0,60)),e=>console.log('ERR',e.cause?.code||e.message))`]],
  ];
  for (const [name, exe, args] of cases) {
    const env = { ...process.env, ...(name.startsWith('node') ? { NODE_EXTRA_CA_CERTS: CA } : {}) };
    const r = spawnSync(exe, args, { encoding: 'utf8', env, timeout: 20_000 });
    console.log(`${name}: code ${r.status} · ${(r.stdout || '').trim().slice(0, 70)} ${(r.stderr || '').trim().slice(0, 160)}`);
  }
  await hub.stop();
}

(async () => {
  mkdirSync(OUT, { recursive: true });
  const only = process.argv[2]?.split(',');
  for (const v of VARIANTS) if (!only || only.includes(v.id)) await runVariant(v);
  if (!only || only.includes('C1')) await curlCheck();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
