// 2a-0 — MCP 설정에 고정 머리(`X-Hub-Auth: oauth`)가 있어도 401 + resource_metadata 면 Claude Code 가 OAuth 로 가나 (docs/DESIGN-auth-2a.md 2-5 스위치의 전제)
// 그리고 그 머리가 토큰 요청 · MCP 요청에 실려 오나(앞단 기록에 머리 이름만). 모델을 부르지 않는다 · 약 30초.
//   AUTH_CC_EXE=<claude.exe> npx tsx test/auth-client/header-probe.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'header-probe');
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const NAME = 'hubh';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jl = (f: string): any[] => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'cwd'), { recursive: true });
  mkdirSync(join(OUT, 'config'), { recursive: true });
  const db = join(OUT, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({ tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: 4150, apiPort: 4151, now: Date.now, sink });
  await hub.start();
  const olog = join(OUT, 'oauth.jsonl');
  const front: ChildProcess = spawn(process.execPath, [join(WORK, 'oauth-front.mjs')], {
    env: { ...process.env, EXP_PORT: '4153', EXP_TARGET: '4154', EXP_LOG: olog, EXP_ACCESS_TTL_S: '600', EXP_REFRESH_ABS_S: '900', EXP_AUTO_APPROVE: '1' },
    stdio: 'inherit',
  });
  // 앞단(4153) → 머리 이름 기록용 사이 고리(4154) → 허브(4150): 머리 값은 안 남긴다
  const seen: string[] = [];
  const tap = http.createServer((req, res) => {
    seen.push(`${req.method} hub-auth=${req.headers['x-hub-auth'] ?? '-'}`);
    const up = http.request({ host: '127.0.0.1', port: 4150, method: req.method, path: req.url, headers: req.headers }, (ur) => {
      res.writeHead(ur.statusCode ?? 502, ur.headers);
      ur.pipe(res);
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  await new Promise<void>((r) => tap.listen(4154, '127.0.0.1', () => r()));
  for (let i = 0; i < 50 && !jl(olog).some((l) => l.ev === 'listen'); i++) await sleep(200);
  const cfg = join(OUT, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url: 'http://127.0.0.1:4153/mcp', headers: { 'X-Hub-Auth': 'oauth' } } } }, null, 1));
  const { env } = claudeCodeEnv();
  env.BROWSER = 'C:\\Windows\\System32\\curl.exe';
  env.CLAUDE_CONFIG_DIR = join(OUT, 'config'); // 사용자 `~/.claude` 를 안 건드린다(oauth-multi.ts 머리)
  const cc = spawn(EXE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence', '--debug-file', join(OUT, 'debug.log')],
    { cwd: join(OUT, 'cwd'), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const ctl = new Map<string, any>();
  let buf = '';
  cc.stdout!.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const j = JSON.parse(line);
        if (j.type === 'control_response') ctl.set(j.response?.request_id, j.response);
      } catch {}
    }
  });
  let rq = 0;
  const control = async (request: Record<string, unknown>) => {
    const id = `h_${++rq}`;
    cc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    for (let i = 0; i < 150 && !ctl.has(id); i++) await sleep(200);
    return ctl.get(id);
  };
  const status = async () => {
    const r = await control({ subtype: 'mcp_status' });
    return (r?.response?.mcpServers ?? []).find((x: any) => x?.name === NAME)?.status;
  };
  await sleep(6000);
  console.log('시작 상태(머리 있음 · 토큰 없음):', await status());
  const auth = await control({ subtype: 'mcp_authenticate', serverName: NAME });
  console.log('로그인 요청:', auth?.subtype, 'authUrl', auth?.response?.authUrl ? '있음' : '없음');
  if (auth?.response?.authUrl) await fetch(auth.response.authUrl);
  await sleep(4000);
  console.log('로그인 뒤 상태:', await status());
  console.log('허브까지 간 요청의 머리:', JSON.stringify([...new Set(seen)]));
  const clear = await control({ subtype: 'mcp_clear_auth', serverName: NAME });
  console.log('정리:', clear?.subtype);
  cc.stdin!.end();
  await sleep(2000);
  if (cc.exitCode === null) cc.kill();
  front.kill();
  tap.close();
  await hub.stop();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
