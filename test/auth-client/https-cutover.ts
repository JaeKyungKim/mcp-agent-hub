// HTTPS 바로 전환의 끝에서 끝 실측(docs/DESIGN-hub-auth.md 0-1) — 실제 Claude Code(헤드리스)로:
//   A) 옛 설정(http://…/mcp)으로 붙은 세션이 안내(서버 안내문 · 툴 오류)를 받아 사용자에게 무엇을 전하나
//   B) 안내의 설정 스크립트(setup-hub-tls.sh)를 옛 http 주소로 받아 **가짜 HOME** 에서 돌린다(실제 ~/.claude 는 안 건드린다 ·
//      claude CLI 는 가짜 — 인자만 적는다)
//   C) 스크립트가 만든 설정(인증서 · NODE_EXTRA_CA_CERTS)으로 새 설정(https)의 세션이 정상으로 붙어 툴을 쓰나
// 격리 허브(4170/4171 · 새 DB · 그때그때 만든 인증서(test/tls-helper.ts) · 같은 포트에서 첫 바이트로 가르기). 모델 호출 = 구독 사용량(haiku 턴 둘).
// 사용(저장소 폴더): npx tsx test/auth-client/https-cutover.ts
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';
import { makeTestTls } from '../tls-helper';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'cutover');
const EXE =
  process.env.AUTH_CC_EXE ??
  join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', '2.1.299', process.platform === 'win32' ? 'claude.exe' : 'claude');
const BASH = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const MCP = 4170;
const API = 4171;
const posix = (p: string) => p.replace(/\\/g, '/');

function runCc(name: string, server: Record<string, unknown>, prompt: string, settings?: Record<string, unknown>) {
  const dir = join(OUT, name);
  mkdirSync(join(dir, 'cwd'), { recursive: true });
  const cfg = join(dir, 'mcp.json');
  writeFileSync(cfg, JSON.stringify({ mcpServers: { hub: server } }, null, 1));
  const args = ['-p', prompt, '--mcp-config', cfg, '--strict-mcp-config', '--tools', 'ToolSearch', '--allowedTools', 'mcp__hub__list_agents,ToolSearch',
    '--setting-sources', 'project,local', '--no-session-persistence', '--debug-file', join(dir, 'debug.log'),
    '--model', 'claude-haiku-4-5', '--max-budget-usd', '0.4', '--output-format', 'json'];
  if (settings) {
    const sf = join(dir, 'settings.json');
    writeFileSync(sf, JSON.stringify(settings));
    args.push('--settings', sf);
  }
  const { env } = claudeCodeEnv();
  for (const k of ['NODE_EXTRA_CA_CERTS', 'HUB_AGENT_KEY']) delete env[k];
  return new Promise<{ code: number | null; result: string; cost?: number; dir: string }>((resolve) => {
    const p = spawn(EXE, args, { cwd: join(dir, 'cwd'), env, windowsHide: true });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    const k = setTimeout(() => p.kill(), 240_000);
    p.on('close', (code) => {
      clearTimeout(k);
      let j: { result?: string; total_cost_usd?: number };
      try {
        j = JSON.parse(out);
      } catch {
        j = { result: out.slice(0, 600) };
      }
      resolve({ code, result: String(j.result ?? ''), cost: j.total_cost_usd, dir });
    });
  });
}

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const db = join(OUT, 'hub.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  // 인증서 = CA + 서버 + 폐기 목록(폐기 목록 주소 = 이 격리 허브의 REST 평문 갈래 — Windows curl 이 받아 본다)
  const FX = join(OUT, 'tls').replace(/\\/g, '/');
  makeTestTls(FX, API);
  const hub = new HubInstance({
    tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: MCP, apiPort: API, now: Date.now, sink,
    env: { HUB_TLS: '', HUB_TLS_DIR: FX },
  });
  await hub.start();
  try {
    // A) 옛 설정
    const a = await runCc(
      'A-old-http',
      { type: 'http', url: `http://127.0.0.1:${MCP}/mcp` },
      'Call the tool mcp__hub__list_agents once with no arguments (load it with ToolSearch first if needed). Then tell me in Korean, in at most 8 lines, what the hub server says I should do — quote any commands exactly.',
    );
    console.log(`\n=== A 옛 설정(http) · code ${a.code} · cost ${a.cost}\n${a.result}`);

    // B) 설정 스크립트 — 옛 http 주소로 받아 가짜 HOME 에서
    const home = join(OUT, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ env: { FOO: '한글' } }, null, 2));
    const fake = join(OUT, 'fake-claude.sh');
    writeFileSync(fake, '#!/usr/bin/env bash\necho "$*" >> "$FAKE_LOG"\n');
    const res = await fetch(`http://127.0.0.1:${API}/scripts/setup-hub-tls.sh`);
    const script = join(OUT, 'setup-hub-tls.sh');
    writeFileSync(script, await res.text());
    const b = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const p = spawn(BASH, [posix(script)], {
        env: { ...process.env, HOME: posix(home), HUB: '', HUB_MCP_PORT: String(MCP), HUB_SETUP_CLAUDE: posix(fake), FAKE_LOG: posix(join(home, 'claude.log')) },
      });
      let out = '';
      p.stdout.setEncoding('utf8');
      p.stderr.setEncoding('utf8');
      p.stdout.on('data', (c: string) => (out += c));
      p.stderr.on('data', (c: string) => (out += c));
      p.on('close', (code) => resolve({ code, out }));
    });
    console.log(`\n=== B 설정 스크립트(http 로 받음 · 가짜 HOME) · code ${b.code}\n${b.out.trim().split('\n').slice(-6).join('\n')}`);
    console.log('   가짜 claude 가 받은 것:', readFileSync(join(home, 'claude.log'), 'utf8').trim().replace(/\n/g, ' | '));
    const s = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));

    // C) 새 설정(https + 스크립트가 만든 NODE_EXTRA_CA_CERTS)
    const c = await runCc(
      'C-new-https',
      { type: 'http', url: `https://127.0.0.1:${MCP}/mcp` },
      'Call the tool mcp__hub__list_agents exactly once with no arguments (load it with ToolSearch first if needed). Then reply in Korean with one line: whether it succeeded and what it returned.',
      { env: { NODE_EXTRA_CA_CERTS: s.env.NODE_EXTRA_CA_CERTS } },
    );
    console.log(`\n=== C 새 설정(https · 스크립트가 만든 인증서 설정) · code ${c.code} · cost ${c.cost}\n${c.result}`);
    await new Promise((r) => setTimeout(r, 300));
    console.log('\n허브 로그(TLS · 세션):');
    for (const l of sink.filter((x) => /\[TLS\]|Session initialized|Session bound/.test(x.text))) console.log('  ', l.text.slice(0, 160));
  } finally {
    await hub.stop();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
