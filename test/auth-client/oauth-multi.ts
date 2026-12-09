// 2a-0 K2 · K3(docs/DESIGN-auth-2a.md 4 절) — 한 머신의 Claude Code 세션 둘(프로세스 A · B · 같은 사용자 프로필)이 MCP OAuth 로그인 하나를 어떻게 나눠 쓰나.
//   ① A 만 로그인 → 뒤에 뜬 B 는 로그인 없이 붙나
//   ② 미리 갱신 창(남은 300초 이하) 안에서 A · B 가 같이 다시 붙으면 갱신이 하나로 모이나(프로세스 사이 갱신 잠금) · 갈라지면 refresh 재사용 = 가족 폐기(C4 유예의 근거)
//   ③ 가족 절대 수명이 끝난 뒤 — access 가 아직 살아 있을 때 · 죽은 뒤 · A 만 다시 로그인했을 때 B 는?
// **모델을 부르지 않는다** — 요청 = 제어 요청 `mcp_reconnect`(다시 붙기 = initialize · 그때 토큰을 고르고 미리 갱신한다) · 상태 = `mcp_status`.
//   자식 둘은 **따로 둔 설정 폴더 하나**(CLAUDE_CONFIG_DIR = results/oauth-multi/config)를 같이 쓴다 — 한 머신의 사용자 프로필 흉내 · 사용자의 `~/.claude` 는 안 건드린다
//   (11-03: 사용자 프로필을 쓰면 자식이 낡은 구독 로그인 칸을 갱신하려다 거절당해 비웠다 — 가짜 API 키를 줘도 비웠다).
// 미리 갱신 = 남은 시간 300초 이하(2.1.309 코드 `n<=300`) → access 수명을 300초보다 길게 둬야 실제 1시간 토큰과 같은 모양이 된다.
// 격리 허브(4150) + 실험 OAuth 앞단(oauth-front.mjs · 4152) · 서버 이름 `hubm` · 사용자 브라우저는 안 띄운다 · 끝에 mcp_clear_auth.
//   AUTH_CC_EXE=<claude.exe> npx tsx test/auth-client/oauth-multi.ts      # T_ACCESS=310 T_ABS=60 (초) 기본 · 약 2분 · WAIT_ACCESS_DEATH=1 이면 access 가 죽을 때까지 더(약 6분)
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const OUT = join(WORK, 'results', 'oauth-multi');
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const ACCESS_TTL_S = Number(process.env.T_ACCESS ?? 310);
const REFRESH_ABS_S = Number(process.env.T_ABS ?? 60);
const NAME = 'hubm';
const CONFIG = join(OUT, 'config');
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
const until = (at: number) => sleep(Math.max(0, at - Date.now()));
const jl = (f: string): any[] => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

interface Cc {
  tag: string;
  proc: ChildProcess;
  control: (request: Record<string, unknown>) => Promise<any>;
  status: (label: string) => Promise<string>;
  touch: (label: string) => Promise<string>;
}

function startCc(tag: string, cfg: string): Cc {
  const { env } = claudeCodeEnv();
  env.BROWSER = 'C:\\Windows\\System32\\curl.exe';
  env.CLAUDE_CONFIG_DIR = CONFIG; // A · B 가 같은 저장소 · 사용자 프로필 무관
  const cwd = join(OUT, `cwd-${tag}`);
  mkdirSync(cwd, { recursive: true });
  const proc = spawn(EXE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence', '--debug-file', join(OUT, `debug-${tag}.log`)],
    { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
      } catch {}
    }
  });
  proc.stdin!.on('error', () => {});
  let rq = 0;
  const control = async (request: Record<string, unknown>) => {
    const id = `${tag}_${++rq}`;
    proc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    await waitFor(() => ctl.has(id), 30_000);
    return ctl.get(id);
  };
  const status = async (label: string) => {
    const r = await control({ subtype: 'mcp_status' });
    const list = r?.response?.mcpServers ?? [];
    const me = Array.isArray(list) ? list.find((x: any) => x?.name === NAME) : null;
    const s = `${tag} 상태(${label}): ${me ? me.status : JSON.stringify(r)?.slice(0, 200)}`;
    mark(s);
    return s;
  };
  const touch = async (label: string) => {
    const r = await control({ subtype: 'mcp_reconnect', serverName: NAME });
    mark(`${tag} 다시 붙기(${label}): ${r?.subtype ?? '응답 없음'}${r?.error ? ` · ${String(r.error).slice(0, 160)}` : ''}`);
    await sleep(1500);
    return status(`${label} 뒤`);
  };
  return { tag, proc, control, status, touch };
}

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(CONFIG, { recursive: true });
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
  const cfg = join(OUT, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url: 'http://127.0.0.1:4152/mcp' } } }, null, 1));
  const tokens = () => jl(olog).filter((l) => l.ev === 'token');
  const codes = () => tokens().filter((l) => l.grant === 'code' && l.ok);
  const authenticate = async (cc: Cc, label: string) => {
    const before = codes().length;
    const auth = await cc.control({ subtype: 'mcp_authenticate', serverName: NAME });
    const r = auth?.response ?? {};
    mark(`${cc.tag} 로그인(${label}): ${auth?.subtype} · authUrl ${r.authUrl ? '있음' : '없음'}${auth?.error ? ` · ${auth.error}` : ''}`);
    if (r.authUrl) await fetch(r.authUrl); // 브라우저 대신 — 앞단이 승인하고 콜백을 부른다
    await waitFor(() => codes().length > before, 20_000);
    await sleep(2500);
  };
  const window = async (label: string, fn: () => Promise<unknown>) => {
    const from = tokens().length;
    await fn();
    await sleep(1500);
    const got = tokens().slice(from).map((l) => `${l.grant}:${l.ok ? 'ok' : l.why}`);
    mark(`${label} — 그 사이 token 요청 ${JSON.stringify(got)}`);
    return got;
  };

  // ① A 로그인 → B 는?
  const A = startCc('A', cfg);
  await sleep(6000);
  await A.status('시작');
  await authenticate(A, '처음');
  await A.status('로그인 뒤');
  const famStart = Date.parse(codes()[0]?.t ?? new Date().toISOString());
  const B = startCc('B', cfg);
  await sleep(6000);
  await B.status('A 로그인 뒤 시작 · B 는 로그인 안 함');
  mark(`① 판정: 로그인(code 발급) ${codes().length}번 — 1 이고 B 가 connected 면 B 는 A 의 로그인을 그대로 쓴다`);

  // ② 미리 갱신 창 안에서 동시에
  await until(famStart + (ACCESS_TTL_S - 300 + 8) * 1000);
  mark('② 남은 시간 300초 이하 — A · B 동시 다시 붙기');
  await window('② 판정', () => Promise.all([A.touch('②'), B.touch('②')]));

  // ③ 가족 절대 수명 끝
  await until(famStart + (REFRESH_ABS_S + 5) * 1000);
  const lastAccess = () => [...tokens()].reverse().find((l) => l.ok);
  mark(`③-1 절대 수명 끝 · access 는 아직 살아 있음(마지막 발급 +${((Date.now() - Date.parse(lastAccess().t)) / 1000).toFixed(0)}s / ${ACCESS_TTL_S}s)`);
  await window('③-1 판정', () => A.touch('③-1'));
  // ③-2 A 가 공유 저장소의 토큰을 지운 뒤 B 가 다시 붙으면(B 의 메모리엔 아직 살아 있는 access)
  await window('③-2 판정 B', () => B.touch('③-2'));
  if (process.env.WAIT_ACCESS_DEATH === '1') {
    await until(Date.parse(lastAccess().t) + (ACCESS_TTL_S + 5) * 1000);
    mark('③-2b access 도 죽은 뒤');
    await window('③-2b 판정 A · B', () => Promise.all([A.touch('③-2b'), B.touch('③-2b')]));
  }
  // ③-3 A 만 다시 로그인 → B 는 저절로? 다시 붙으면?
  await authenticate(A, '다시');
  await A.status('③-3 A 다시 로그인 뒤');
  await B.status('③-3 · B 는 아무것도 안 함');
  await window('③-3 판정 B', () => B.touch('③-3'));
  const fams = () => [...new Set(jl(olog).filter((l) => l.ev === 'mcp' && l.fam != null).map((l) => l.fam))];
  mark(`MCP 요청에 쓰인 가족 ${JSON.stringify(fams())} · 마지막 B 요청 가족 = ${[...jl(olog)].reverse().find((l) => l.ev === 'mcp' && l.fam != null)?.fam ?? '-'}`);

  const clear = await A.control({ subtype: 'mcp_clear_auth', serverName: NAME });
  mark(`mcp_clear_auth: ${clear?.subtype} ${clear?.error ?? ''}`);
  await sleep(1000);
  try {
    const cred = JSON.parse(readFileSync(join(CONFIG, '.credentials.json'), 'utf8'));
    const ents = Object.values(cred.mcpOAuth ?? {}).filter((v: any) => String(v?.serverUrl ?? '').includes('127.0.0.1:4152')) as any[];
    mark(`정리 뒤 실험 서버 칸 ${ents.length} · 토큰 남음 ${ents.filter((v) => v.accessToken || v.refreshToken).length}`);
  } catch {}
  for (const cc of [A, B]) {
    cc.proc.stdin!.end();
    await waitFor(() => cc.proc.exitCode !== null, 20_000);
    if (cc.proc.exitCode === null) cc.proc.kill();
  }
  front.kill();
  await hub.stop();
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ marks }, null, 1));
  console.log('\n--- OAuth 앞단 token · 거절(요약)');
  for (const l of jl(olog).filter((l) => l.ev === 'token' || l.ev === 'register' || l.ev === 'authorize' || (l.ev === 'mcp' && l.deny && l.deny !== 'absent'))) {
    console.log(`${l.t.slice(11, 23)} ${l.ev} ${JSON.stringify({ ...l, t: undefined, ev: undefined })}`);
  }
  for (const tag of ['A', 'B']) {
    const f = join(OUT, `debug-${tag}.log`);
    const dbg = existsSync(f) ? readFileSync(f, 'utf8').split('\n') : [];
    console.log(`\n--- debug ${tag}(${NAME} · 토큰 · 잠금)`);
    for (const l of dbg.filter((l) => l.includes(`MCP server "${NAME}"`) && /token|refresh|lock|auth|Another process|expire|Skipping/i.test(l)).slice(0, 60)) console.log(l.slice(11, 23), l.slice(24, 240));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
