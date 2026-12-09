// 2a-0 · F2 최종(docs/DESIGN-auth-2a.md 9-2 절 "재연결 실측") — 허브가 재연결을 알아볼 수 있나.
//   격리 허브(4150) 앞에 엿보기(A 4153 · B 4154)를 두고 실제 Claude Code(모델 0 · 따로 둔 설정 폴더 — 사용자 ~/.claude 무관)가 보내는 것을 본다.
//   A: 붙기 → 손 재연결(mcp_reconnect) → 허브 재기동(옛 세션 id 가 사라짐) 뒤 45초 저절로 하는 것 → B: 같은 머신의 새 프로세스
//   머리는 이름 + 값 지문(sha256 앞 8자)만 · user-agent · 프로토콜 판 · 세션 id 앞 8자만 글자로 · 약 80초
//   AUTH_CC_EXE=<claude.exe> npx tsx test/auth-client/reconnect-probe.ts
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import crypto from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'reconnect-probe');
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const ts = () => `+${((Date.now() - t0) / 1000).toFixed(1)}s`;
const h8 = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
const SKIP = new Set(['host', 'content-length', 'connection', 'accept-encoding']);
const TEXT = new Set(['user-agent', 'mcp-protocol-version', 'accept', 'content-type']);

interface Rec { t: string; who: string; m: string; sid: string | null; rpc: string | null; info?: string; status?: number; newSid?: string | null; heads: Record<string, string> }
const recs: Rec[] = [];
const marks: string[] = [];
const mark = (s: string) => { const l = `${ts()} ${s}`; marks.push(l); console.log(l); };

function tap(port: number, who: string) {
  return http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      let rpc: string | null = null;
      let info: string | undefined;
      try {
        const j = JSON.parse(body.toString('utf8') || 'null');
        if (j && !Array.isArray(j)) {
          rpc = j.method ?? (j.result ? 'result' : null);
          if (j.method === 'initialize') info = `${j.params?.clientInfo?.name} ${j.params?.clientInfo?.version} · keys=${Object.keys(j.params ?? {}).join(',')}${j.params?._meta ? ' · _meta=' + Object.keys(j.params._meta).join(',') : ''}`;
        }
      } catch {}
      const heads: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (SKIP.has(k)) continue;
        const s = Array.isArray(v) ? v.join(',') : String(v);
        heads[k] = TEXT.has(k) ? s.slice(0, 80) : k === 'mcp-session-id' ? s.slice(0, 8) : `#${h8(s)}`;
      }
      const rec: Rec = { t: ts(), who, m: req.method ?? '?', sid: (req.headers['mcp-session-id'] as string | undefined)?.slice(0, 8) ?? null, rpc, info, heads };
      recs.push(rec);
      const up = http.request({ host: '127.0.0.1', port: 4150, method: req.method, path: req.url, headers: req.headers }, (ur) => {
        rec.status = ur.statusCode;
        rec.newSid = (ur.headers['mcp-session-id'] as string | undefined)?.slice(0, 8) ?? null;
        res.writeHead(ur.statusCode ?? 502, ur.headers);
        ur.on("error", () => res.destroy());
        ur.pipe(res);
      });
      up.on('error', () => {
        rec.status ??= 0;
        if (!res.headersSent) res.writeHead(502);
        res.destroy();
      });

      res.on('close', () => up.destroy());
      up.end(body);
    });
  }).listen(port, '127.0.0.1');
}

function startCc(tag: string, port: number) {
  const { env } = claudeCodeEnv();
  env.CLAUDE_CONFIG_DIR = join(OUT, `config-${tag}`); // 사용자 ~/.claude 무관
  mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
  const cwd = join(OUT, `cwd-${tag}`);
  mkdirSync(cwd, { recursive: true });
  const cfg = join(OUT, `mcp-${tag}.json`);
  writeFileSync(cfg, JSON.stringify({ mcpServers: { probe: { type: 'http', url: `http://127.0.0.1:${port}/mcp` } } }));
  const proc: ChildProcess = spawn(EXE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config',
    '--tools', 'ToolSearch', '--setting-sources', 'project,local', '--no-session-persistence'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const ctl = new Map<string, any>();
  let buf = '';
  proc.stdout!.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try { const j = JSON.parse(line); if (j.type === 'control_response') ctl.set(j.response?.request_id, j.response); } catch {}
    }
  });
  proc.stdin!.on('error', () => {});
  let n = 0;
  const control = async (request: Record<string, unknown>) => {
    const id = `${tag}_${++n}`;
    proc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\n');
    for (let i = 0; i < 150 && !ctl.has(id); i++) await sleep(200);
    return ctl.get(id);
  };
  const status = async (label: string) => {
    const r = await control({ subtype: 'mcp_status' });
    const me = (r?.response?.mcpServers ?? []).find((x: any) => x?.name === 'probe');
    mark(`${tag} 상태(${label}): ${me?.status ?? '?'}`);
  };
  return { proc, control, status };
}

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const db = join(OUT, 'exp.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const hub = new HubInstance({ tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: 4150, apiPort: 4151, now: Date.now, sink });
  await hub.start();
  tap(4153, 'A');
  tap(4154, 'B');
  const A = startCc('A', 4153);
  await sleep(8000);
  await A.status('시작');
  mark('A 손 재연결(mcp_reconnect)');
  await A.control({ subtype: 'mcp_reconnect', serverName: 'probe' });
  await sleep(3000);
  await A.status('손 재연결 뒤');
  mark('허브 재기동(옛 세션 id 사라짐)');
  await hub.stop();
  await sleep(4000);
  await hub.start();
  mark('허브 다시 뜸 — A 가 저절로 하는 것을 45초 본다');
  await sleep(45000);
  await A.status('재기동 45초 뒤');
  const B = startCc('B', 4154);
  await sleep(8000);
  await B.status('B 시작');
  A.proc.kill();
  B.proc.kill();
  await sleep(1500);
  await hub.stop();

  const base = new Set(Object.keys(recs[0]?.heads ?? {}));
  console.log('\n— 요청 —');
  for (const r of recs) {
    const extra = Object.keys(r.heads).filter((k) => !base.has(k));
    console.log(`${r.t} ${r.who} ${r.m} sid=${r.sid ?? '-'} rpc=${r.rpc ?? '-'} → ${r.status ?? '…'}${r.newSid ? ' 새sid=' + r.newSid : ''}${r.info ? ' · ' + r.info : ''}${extra.length ? ' · 머리+' + extra.join(',') : ''}`);
  }
  console.log('\n— 머리 이름(요청마다 합집합) —');
  const names = new Map<string, Set<string>>();
  for (const r of recs) for (const [k, v] of Object.entries(r.heads)) (names.get(k) ?? names.set(k, new Set()).get(k)!).add(`${r.who}:${v}`);
  for (const [k, vs] of names) console.log(`${k}: ${[...vs].slice(0, 6).join(' | ')}${vs.size > 6 ? ` … (${vs.size})` : ''}`);
  console.log('\n' + marks.join('\n'));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
