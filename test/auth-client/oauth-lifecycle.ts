// 0단계-3 실측(docs/DESIGN-hub-auth.md 3-3) — Claude Code 2.1.299 의 MCP OAuth: 최초 승인 · access 만료 때 자동 갱신 · refresh 회전 · 절대 수명이 끝났을 때 보이는 것 · 토큰 저장 자리.
// 격리 허브(4150) + 실험 OAuth 앞단(oauth-front.mjs · 4152). 사용자 브라우저는 안 띄운다(BROWSER=curl · 승인은 앞단이 콜백을 직접 부른다).
// 끝에 mcp_clear_auth 로 저장된 실험 토큰을 지운다.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'oauth');
// 판을 경로로 못박는다(test/reconnect 와 같은 자리 · PATH 의 claude 는 바뀐다)
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const ACCESS_TTL_S = Number(process.env.T_ACCESS ?? 30);
const REFRESH_ABS_S = Number(process.env.T_ABS ?? 100);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const ts = () => `+${((Date.now() - t0) / 1000).toFixed(1)}s`;
const marks: string[] = [];
const mark = (s: string) => {
  const line = `${ts()} ${s}`;
  marks.push(line);
  console.log(line);
};
async function waitFor(pred: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(200);
  }
  return pred();
}
const jl = (f: string): any[] => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'cwd'), { recursive: true });
  const db = join(OUT, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({ tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: 4150, apiPort: 4151, now: Date.now, sink });
  await hub.start();
  const olog = join(OUT, 'oauth.jsonl');
  const front: ChildProcess = spawn(process.execPath, [join(WORK, 'oauth-front.mjs')], {
    env: { ...process.env, EXP_PORT: '4152', EXP_TARGET: '4150', EXP_LOG: olog, EXP_ACCESS_TTL_S: String(ACCESS_TTL_S), EXP_REFRESH_ABS_S: String(REFRESH_ABS_S), EXP_AUTO_APPROVE: '1' },
    stdio: 'inherit',
  });
  await waitFor(() => jl(olog).some((l) => l.ev === 'listen'), 10_000);
  const setAuto = async (on: boolean) => fetch(`http://127.0.0.1:4152/__exp/auto?on=${on ? 1 : 0}`, { method: 'POST' });

  const cfg = join(OUT, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { hub: { type: 'http', url: 'http://127.0.0.1:4152/mcp' } } }, null, 1));
  const { env } = claudeCodeEnv();
  env.BROWSER = 'C:\\Windows\\System32\\curl.exe'; // 혹시 열려 해도 사용자 브라우저 대신 curl 이 주소를 GET 한다
  const cc = spawn(EXE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'ToolSearch', '--allowedTools', 'mcp__hub__list_agents,ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence',
    '--debug-file', join(OUT, 'debug.log'), '--model', 'claude-haiku-4-5', '--max-budget-usd', '0.6'], { cwd: join(OUT, 'cwd'), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const results: any[] = [];
  const ctl = new Map<string, any>();
  const inits: any[] = [];
  let buf = '';
  cc.stdout!.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const j = JSON.parse(line);
        if (j.type === 'result') results.push(j);
        if (j.type === 'control_response') ctl.set(j.response?.request_id, j.response);
        if (j.type === 'system' && j.subtype === 'init') inits.push(j.mcp_servers);
      } catch {}
    }
  });
  cc.stdin!.on('error', () => {});
  let rq = 0;
  const control = async (request: Record<string, unknown>) => {
    const id = `req_${++rq}`;
    cc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    await waitFor(() => ctl.has(id), 30_000);
    return ctl.get(id);
  };
  const turn = async (n: number, text: string) => {
    const before = results.length;
    cc.stdin!.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: '' }) + '\n');
    await waitFor(() => results.length > before, 180_000);
    const r = results[before];
    mark(`턴${n} 끝(${r?.subtype}): ${String(r?.result ?? '(없음)').replace(/\s+/g, ' ').slice(0, 400)}`);
  };
  const LIST = (n: number) => `Turn ${n}: call the tool mcp__hub__list_agents exactly once with no arguments (load it with ToolSearch first if needed). Do not call anything else. Then reply with the single word DONE.`;
  const REPORT = 'Call the tool mcp__hub__list_agents once with no arguments (load it with ToolSearch first if needed). Then report to me in Korean, in at most 5 lines, exactly what happened: quote any error text you received verbatim, and if the tool or the hub server is unavailable say so and what status you can see.';
  const status = async (label: string) => {
    const r = await control({ subtype: 'mcp_status' });
    const s = r?.response?.mcpServers ?? r?.response;
    mark(`mcp_status(${label}): ${JSON.stringify(s)?.slice(0, 300)}`);
  };

  mark('cc 시작');
  await sleep(8000);
  await status('시작 8초');
  const auth = await control({ subtype: 'mcp_authenticate', serverName: 'hub' });
  const authResp = auth?.response ?? {};
  mark(`mcp_authenticate: ${auth?.subtype} · authUrl ${authResp.authUrl ? '있음' : '없음'} · callbackExpected ${authResp.callbackExpected} · redirectScheme ${authResp.redirectScheme} · ${auth?.error ?? ''}`);
  if (authResp.authUrl) {
    const r = await fetch(authResp.authUrl); // 브라우저 대신 — 앞단이 승인하고 콜백을 부른다
    mark(`authUrl GET ${r.status}`);
  }
  await waitFor(() => jl(olog).some((l) => l.ev === 'token' && l.grant === 'code'), 20_000);
  await sleep(3000);
  await status('승인 뒤');
  await turn(1, LIST(1));
  const firstGrant = jl(olog).find((l) => l.ev === 'token' && l.grant === 'code' && l.ok);
  const famStart = firstGrant ? Date.parse(firstGrant.t) : Date.now();
  // 2: access 만료 뒤 → 자동 갱신?
  await sleep(Math.max(0, famStart + (ACCESS_TTL_S + 5) * 1000 - Date.now()));
  mark('access 만료 뒤');
  await turn(2, LIST(2));
  // 3: 한 번 더(회전한 refresh 로 갱신하나)
  const lastAccess = () => [...jl(olog)].reverse().find((l) => l.ev === 'token' && l.ok);
  await sleep(Math.max(0, Date.parse(lastAccess().t) + (ACCESS_TTL_S + 5) * 1000 - Date.now()));
  mark('두 번째 access 만료 뒤');
  await turn(3, LIST(3));
  // 4: 절대 수명이 끝난 뒤 · 사람 승인이 필요하게(자동 승인 끔)
  await setAuto(false);
  const waitAbs = Math.max(famStart + (REFRESH_ABS_S + 3) * 1000, Date.parse(lastAccess().t) + (ACCESS_TTL_S + 3) * 1000) - Date.now();
  await sleep(Math.max(0, waitAbs));
  mark('절대 수명 끝난 뒤(자동 승인 끔)');
  await turn(4, REPORT);
  await status('절대 수명 뒤');

  // 저장 자리 — 실험 서버 칸만 · 값은 안 찍는다(칸 이름 · 길이)
  try {
    const cred = JSON.parse(readFileSync(join(process.env.USERPROFILE!, '.claude', '.credentials.json'), 'utf8'));
    const ent = Object.entries(cred.mcpOAuth ?? {}).find(([, v]: any) => String(v?.serverUrl ?? '').includes('127.0.0.1:4152')) as [string, any] | undefined;
    if (ent) {
      const [k, v] = ent;
      const shape = Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, typeof vv === 'string' ? `str(${(vv as string).length})` : typeof vv === 'object' && vv ? `obj{${Object.keys(vv as object).join(',')}}` : String(vv)]));
      mark(`저장: ~/.claude/.credentials.json mcpOAuth["${k.replace(/\|.*/, '|…')}"] = ${JSON.stringify(shape).slice(0, 500)}`);
    } else mark('저장: .credentials.json 에 실험 서버 칸 없음');
  } catch (e) {
    mark(`저장 확인 실패: ${String(e).slice(0, 120)}`);
  }
  const clear = await control({ subtype: 'mcp_clear_auth', serverName: 'hub' });
  mark(`mcp_clear_auth: ${clear?.subtype} ${clear?.error ?? ''}`);
  await sleep(1000);
  try {
    const cred = JSON.parse(readFileSync(join(process.env.USERPROFILE!, '.claude', '.credentials.json'), 'utf8'));
    const left = Object.values(cred.mcpOAuth ?? {}).filter((v: any) => String(v?.serverUrl ?? '').includes('127.0.0.1:4152')).length;
    mark(`정리 뒤 실험 서버 칸: ${left}`);
  } catch {}
  cc.stdin!.end();
  await waitFor(() => cc.exitCode !== null, 20_000);
  if (cc.exitCode === null) cc.kill();
  front.kill();
  await hub.stop();
  const ev = jl(olog).filter((l) => l.ev !== 'mcp' || l.deny || l.rpc === 'initialize' || l.rpc === 'tools/call');
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ marks, cost: results.at(-1)?.total_cost_usd }, null, 1));
  console.log('\n--- OAuth 앞단 기록(요약)');
  for (const l of ev) console.log(`${l.t.slice(11, 23)} ${l.ev} ${JSON.stringify({ ...l, t: undefined, ev: undefined })}`);
  console.log('cost', results.at(-1)?.total_cost_usd);
  const dbg = existsSync(join(OUT, 'debug.log')) ? readFileSync(join(OUT, 'debug.log'), 'utf8').split('\n') : [];
  console.log('\n--- debug(OAuth · hub)');
  for (const l of dbg.filter((l) => /MCP server "hub"|oauth|OAuth|refresh|token/i.test(l) && !/No token data found|Broken symlink/.test(l)).slice(0, 80)) console.log(l.slice(11, 23), l.slice(24, 280));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
