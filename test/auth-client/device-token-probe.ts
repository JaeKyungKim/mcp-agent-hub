// 2a-0 K8(docs/DESIGN-auth-2a.md 4 절) — 짝짓기 안(5 절 ⑧ · 11-04 소유자 "짝짓기안으로")의 전제:
// MCP 설정 머리에 고정 `Authorization: Bearer <기기 토큰>` 을 넣으면 Claude Code 가 그것을 그대로 보내 OAuth 없이 붙나 ·
// 그 토큰이 회수되면(거절 꼴 셋 — oauth · plain · forbidden) 상태가 무엇이 되고, 다시 살리면 스스로 돌아오나.
// 모델을 부르지 않는다(제어 요청 mcp_status · mcp_reconnect) · 따로 둔 설정 폴더 · 약 1분 · 토큰 원문은 찍지 않는다(sha256 앞 8자).
//   AUTH_CC_EXE=<claude.exe> npx tsx test/auth-client/device-token-probe.ts
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'device-token');
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const NAME = 'hubd';
const FRONT = 'http://127.0.0.1:4153';
const TOKEN = crypto.randomBytes(32).toString('base64url');
const H8 = crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 8);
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
    env: { ...process.env, EXP_PORT: '4153', EXP_TARGET: '4150', EXP_LOG: olog, EXP_ACCESS_TTL_S: '600', EXP_REFRESH_ABS_S: '900', EXP_AUTO_APPROVE: '0', EXP_DEVICE_TOKEN: TOKEN },
    stdio: 'inherit',
  });
  for (let i = 0; i < 50 && !jl(olog).some((l) => l.ev === 'listen'); i++) await sleep(200);
  const cfg = join(OUT, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url: `${FRONT}/mcp`, headers: { Authorization: `Bearer ${TOKEN}` } } } }, null, 1));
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
    const id = `d_${++rq}`;
    cc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    for (let i = 0; i < 150 && !ctl.has(id); i++) await sleep(200);
    return ctl.get(id);
  };
  // 상태 칸만 — 응답의 config 에는 머리(토큰)가 들어 있어 통째로 찍지 않는다
  const status = async () => {
    const r = await control({ subtype: 'mcp_status' });
    const x = (r?.response?.mcpServers ?? []).find((s: any) => s?.name === NAME) ?? {};
    const err = typeof x.error === 'string' ? x.error.replace(TOKEN, '<토큰>').slice(0, 200) : null;
    return { status: x.status ?? null, error: err, keys: Object.keys(x).filter((k) => k !== 'config').join(',') };
  };
  const device = (q: string) => fetch(`${FRONT}/__exp/device?${q}`, { method: 'POST' }).then((r) => r.json());
  let mark = 0;
  const since = () => {
    const all = jl(olog);
    const evs = all.slice(mark);
    mark = all.length;
    const mcp = evs.filter((e) => e.ev === 'mcp');
    return {
      mcp_ok_with_device_token: mcp.filter((e) => e.a === H8 && !e.deny).map((e) => `${e.m} ${e.rpc ?? ''}`.trim()),
      mcp_denied: mcp.filter((e) => e.deny).map((e) => `${e.m} ${e.rpc ?? ''} ${e.a === H8 ? 'dev' : e.a ?? 'none'}:${e.deny}`.trim()),
      other_token: mcp.filter((e) => e.a && e.a !== H8).length,
      oauth_steps: evs.filter((e) => ['prm', 'as_meta', 'register', 'authorize', 'token'].includes(e.ev)).map((e) => e.ev),
    };
  };
  const rows: Record<string, unknown>[] = [];
  const step = async (label: string, before?: () => Promise<unknown>, reconnect = true) => {
    if (before) await before();
    let rc: string | null = null;
    if (reconnect) {
      const r = await control({ subtype: 'mcp_reconnect', serverName: NAME });
      rc = `${r?.subtype ?? '응답 없음'}${r?.error ? ` · ${String(r.error).replace(TOKEN, '<토큰>').slice(0, 160)}` : ''}`;
      await sleep(2500);
    }
    const row = { label, reconnect: rc, ...(await status()), ...since() };
    rows.push(row);
    console.log(JSON.stringify(row));
  };

  await sleep(6000);
  await step('1 시작 — 설정 머리 Authorization: Bearer <기기 토큰>', undefined, false);
  await step('2 다시 붙기(살아 있음)');
  await step('3 회수 · 거절 oauth(401 + resource_metadata)', () => device('revoked=1&deny=oauth'));
  await step('4 되살림 → 다시 붙기', () => device('revoked=0'));
  await step('5 회수 · 거절 plain(401 · 안내 머리 없음)', () => device('revoked=1&deny=plain'));
  await step('6 되살림 → 다시 붙기', () => device('revoked=0'));
  await step('7 회수 · 거절 forbidden(403)', () => device('revoked=1&deny=forbidden'));
  await step('8 되살림 → 다시 붙기', () => device('revoked=0'));
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ exe: EXE, rows }, null, 1));
  cc.stdin!.end();
  await sleep(2000);
  if (cc.exitCode === null) cc.kill();
  front.kill();
  await hub.stop();
  rmSync(cfg, { force: true }); // 실험 토큰이 든 설정 — 남기지 않는다
  const dbg = join(OUT, 'debug.log'); // 클라이언트 디버그 기록이 머리를 찍었으면 지운다(실험 토큰이라도)
  if (existsSync(dbg)) {
    const t = readFileSync(dbg, 'utf8');
    if (t.includes(TOKEN)) writeFileSync(dbg, t.split(TOKEN).join('<토큰>'));
    console.log('디버그 기록에 토큰 원문:', t.includes(TOKEN) ? '있었다 → 지움' : '없음');
  }
  console.log('끝 — 요약', join(OUT, 'summary.json'));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
