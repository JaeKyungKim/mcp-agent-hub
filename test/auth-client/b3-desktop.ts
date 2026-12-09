// B3 격리 실측 — 설정 스크립트가 고친 데스크톱 앱 설정(claude_desktop_config.json) **그대로** mcp-remote 가 HTTPS 허브에 붙나.
// 모델 호출 없음(mcp-remote 를 stdio 로 직접 몬다). 격리 허브(4182/4183 · 새 DB · 그때그때 만든 인증서(test/tls-helper.ts))
// · 가짜 HOME · APPDATA · LOCALAPPDATA — 실제 사용자 설정은 읽지도 쓰지도 않는다. 머신 모양은 10-20 허브 PC 의 HTTPS 전 모양을 본떴다:
//   데스크톱 설정 = %LOCALAPPDATA%\Claude-Data\claude_*\ (cmd /c npx -y mcp-remote http://…/mcp --allow-http · 앱의 다른 칸)
//   · 저장소 .mcp.json(같은 이름 · localhost · 승인 전 — ⚠️ · 5 · 스크립트는 안 고친다) · ~/.claude.json user 범위 http
//   ① 고치기 전 설정으로 mcp-remote → 안내 MCP(https_required)를 받는다
//   ② 옛 http 주소로 받은 setup-hub-tls.sh 를 돌린다(가짜 claude 는 ~/.claude.json 을 진짜처럼 고친다)
//   ③ 고친 설정 그대로 mcp-remote → 진짜 허브(instructions · tools 수 = /health)
//   ④ --check → 5 · 저장소 .mcp.json 을 손으로 고친 뒤 → 0(끝난 머신)
//   ⑤ (Windows) 같은 모양의 다른 HOME 에서 setup-hub-tls.ps1 → 5) 줄 · 고친 바이트가 sh 판과 같다
// 사용(저장소 폴더): npx tsx test/auth-client/b3-desktop.ts   — 결과 test/auth-client/results/b3/(git 제외)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { makeTestTls } from '../tls-helper';

const REPO = join(__dirname, '..', '..');
const OUT = join(__dirname, 'results', 'b3');
const BASH = process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const MCP = 4182;
const API = 4183;
const posix = (p: string) => p.replace(/\\/g, '/');
const json = (o: unknown) => JSON.stringify(o, null, 2);

/** 허브 PC 의 HTTPS 전 모양 */
function machine(name: string) {
  const h = join(OUT, name);
  const appdata = join(h, 'AppData', 'Roaming');
  const local = join(h, 'AppData', 'Local');
  const desk = join(local, 'Claude-Data', 'claude_pzs8sxrjxfjjc', 'claude_desktop_config.json');
  const repo = join(h, 'mcp-hub-testing');
  for (const d of [join(h, '.claude'), appdata, join(desk, '..'), repo]) mkdirSync(d, { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: { FOO: '한글' } }));
  writeFileSync(
    join(h, '.claude.json'),
    json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${MCP}/mcp` } }, projects: { [repo]: { enabledMcpjsonServers: [], disabledMcpjsonServers: [] } } }),
  );
  writeFileSync(join(repo, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'url', url: `http://localhost:${MCP}/mcp` } } }));
  writeFileSync(
    desk,
    json({
      mcpServers: { 'mcp-agent-hub': { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `http://127.0.0.1:${MCP}/mcp`, '--allow-http'] } },
      coworkUserFilesPath: 'C:\\Users\\x\\Documents\\Claude',
      preferences: { menuBarEnabled: false },
    }),
  );
  return { h, appdata, local, desk, repo };
}

/** 가짜 claude — 인자를 적고, mcp add/remove -s user 는 ~/.claude.json 을 진짜처럼 고친다 */
function fakeClaude() {
  const js = join(OUT, 'fake-claude.cjs');
  writeFileSync(
    js,
    [
      'const fs=require("fs");const [cj,...a]=process.argv.slice(2);',
      'fs.appendFileSync(process.env.FAKE_LOG,a.join(" ")+"\\n");',
      'const d=fs.existsSync(cj)?JSON.parse(fs.readFileSync(cj,"utf8")):{};d.mcpServers=d.mcpServers||{};',
      'if(a[0]==="mcp"&&a[1]==="remove")delete d.mcpServers[a[a.length-1]];',
      'if(a[0]==="mcp"&&a[1]==="add"){const n=a[a.length-2],u=a[a.length-1];d.mcpServers[n]={type:"http",url:u}}',
      'fs.writeFileSync(cj,JSON.stringify(d,null,2));',
    ].join('\n'),
  );
  const sh = join(OUT, 'fake-claude.sh');
  writeFileSync(sh, `#!/usr/bin/env bash\nnode "${posix(js)}" "$(cygpath -m "$HOME/.claude.json" 2>/dev/null || echo "$HOME/.claude.json")" "$@"\n`);
  const cmd = join(OUT, 'fake-claude.cmd');
  writeFileSync(cmd, `@node "${js}" "%HUB_SETUP_HOME%\\.claude.json" %*\r\n`);
  return { sh, cmd };
}

function run(exe: string, args: string[], env: Record<string, string | undefined>, cwd: string) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const p = spawn(exe, args, { env: env as NodeJS.ProcessEnv, cwd, windowsHide: true });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (out += c));
    p.on('close', (code) => resolve({ code, out: out.replace(/\r\n/g, '\n') }));
  });
}

/** 데스크톱 설정의 그 항목 그대로 mcp-remote 를 띄워 stdio 로 initialize → tools/list */
function desktopProbe(desk: string, base: NodeJS.ProcessEnv) {
  const cfg = JSON.parse(readFileSync(desk, 'utf8')).mcpServers['mcp-agent-hub'] as { command: string; args: string[]; env?: Record<string, string> };
  const env = { ...base, ...(cfg.env ?? {}), MCP_REMOTE_CONFIG_DIR: join(OUT, 'mcp-auth') };
  return new Promise<{ instructions: string; tools: number | null; err: string }>((resolve) => {
    const p = spawn(cfg.command, cfg.args, { env, windowsHide: true });
    let buf = '';
    let err = '';
    let instructions = '';
    const send = (o: unknown) => p.stdin.write(JSON.stringify(o) + '\n');
    const done = (tools: number | null) => {
      clearTimeout(k);
      p.stdin.end();
      setTimeout(() => p.kill(), 500);
      resolve({ instructions, tools, err: err.trim().split('\n').slice(-4).join('\n') });
    };
    const k = setTimeout(() => done(null), 120_000);
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (c: string) => (err += c));
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c: string) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let m: { id?: number; result?: { instructions?: string; tools?: unknown[] }; error?: unknown };
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (m.id === 1) {
          instructions = String(m.result?.instructions ?? JSON.stringify(m.error));
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
        } else if (m.id === 2) done(m.result?.tools?.length ?? null);
      }
    });
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'b3-desktop-probe', version: '0' } } });
  });
}

function healthTools(ca: Buffer) {
  return new Promise<number>((resolve, reject) => {
    https
      .get(`https://127.0.0.1:${API}/health`, { ca }, (res) => {
        let s = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (s += c));
        res.on('end', () => resolve(JSON.parse(s).tools));
      })
      .on('error', reject);
  });
}

const step5 = (out: string) => out.slice(out.indexOf('5) '), out.indexOf('6) '));

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const db = join(OUT, 'hub.db');
  makeFreshDb(db, join(REPO, 'drizzle'));
  const sink: HubLine[] = [];
  const FX = posix(join(OUT, 'tls'));
  const tls = makeTestTls(FX, API);
  const hub = new HubInstance({
    tag: 'hub', repoDir: REPO, dbPath: db, filesDir: join(OUT, 'files'), mcpPort: MCP, apiPort: API, now: Date.now, sink,
    env: { HUB_TLS: '', HUB_TLS_DIR: FX },
  });
  await hub.start();
  const base: NodeJS.ProcessEnv = { ...process.env };
  delete base.NODE_EXTRA_CA_CERTS; // 이 셸의 실제 허브 CA 가 끼지 않게
  let fail = 0;
  const check = (ok: boolean, what: string) => {
    console.log(`${ok ? '✅' : '🔴'} ${what}`);
    if (!ok) fail++;
  };
  try {
    const m = machine('pc');
    const fake = fakeClaude();
    const healthN = await healthTools(tls.ca);

    // ① 고치기 전
    const before = await desktopProbe(m.desk, base);
    console.log(`\n① 고치기 전 데스크톱 설정 → instructions 앞: ${before.instructions.slice(0, 50).replace(/\n/g, ' ')} · tools ${before.tools}`);
    check(before.instructions.includes('HTTPS 로 옮겼습니다'), '① 옛 설정의 mcp-remote 는 안내 MCP 를 받는다');

    // ② 옛 http 주소로 받은 sh
    const script = join(OUT, 'setup-hub-tls.sh');
    writeFileSync(script, await (await fetch(`http://127.0.0.1:${API}/scripts/setup-hub-tls.sh`)).text());
    const env = {
      ...base, HOME: posix(m.h), APPDATA: m.appdata, LOCALAPPDATA: m.local, XDG_CONFIG_HOME: posix(join(m.h, '.config')),
      HUB: '', HUB_MCP_PORT: String(MCP), HUB_SETUP_CLAUDE: posix(fake.sh), FAKE_LOG: posix(join(m.h, 'claude.log')),
    };
    const r = await run(BASH, [posix(script)], env, m.repo);
    console.log(`\n② setup-hub-tls.sh(지금 폴더 = mcp-hub-testing) · 종료 ${r.code}\n${step5(r.out)}${r.out.split('\n').slice(-3).join('\n')}`);
    check(r.code === 5 && step5(r.out).includes('⚠️ 저장소') && step5(r.out).includes('승인 전이어도 쓰일 수 있다'), '② 종료 5 — 승인 전 .mcp.json 도 남은 옛 주소(⚠️ · 저장소 파일은 안 고친다)');
    const d = JSON.parse(readFileSync(m.desk, 'utf8'));
    const e = d.mcpServers['mcp-agent-hub'];
    check(e.args.join(' ') === `/c npx -y mcp-remote https://127.0.0.1:${MCP}/mcp`, `② 데스크톱 args = ${e.args.join(' ')}`);
    check(e.env?.NODE_EXTRA_CA_CERTS === posix(join(m.h, '.claude', 'mcphub-ca.pem')), '② 데스크톱 env CA');
    check(d.coworkUserFilesPath === 'C:\\Users\\x\\Documents\\Claude' && d.preferences?.menuBarEnabled === false, '② 앱의 다른 칸 그대로');
    check(r.out.includes('데스크톱 앱(트레이에서 완전히 종료)을 다시 시작'), '② 5 로 끝나도 마지막 줄이 데스크톱 앱 재시작을 말한다');

    // ③ 고친 설정 그대로
    const after = await desktopProbe(m.desk, base);
    console.log(`\n③ 고친 데스크톱 설정 → instructions 앞: ${after.instructions.slice(0, 50).replace(/\n/g, ' ')} · tools ${after.tools}(/health ${healthN})`);
    check(!after.instructions.includes('HTTPS 로 옮겼습니다') && after.tools === healthN, '③ 고친 설정의 mcp-remote 가 진짜 허브에 붙는다(툴 수 = /health)');
    if (after.tools !== healthN) console.log('   mcp-remote stderr:', after.err);

    // ④ 사용자가 저장소 .mcp.json 을 https 로 고친 뒤 --check
    const c5 = await run(BASH, [posix(script), '--check'], env, m.repo);
    check(c5.code === 5, '④ 고치기 전 --check 5(저장소 .mcp.json)');
    writeFileSync(join(m.repo, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MCP}/mcp` } } }));
    const c = await run(BASH, [posix(script), '--check'], env, m.repo);
    console.log(`\n④ --check · 종료 ${c.code}\n${c.out.split('\n').slice(-2).join('\n')}`);
    check(c.code === 0, '④ 저장소 .mcp.json 을 고친 뒤 --check 0(끝난 머신)');

    // ⑤ ps1(같은 모양의 다른 HOME)
    if (process.platform === 'win32') {
      const m2 = machine('pc-ps');
      const ps1 = join(OUT, 'setup-hub-tls.ps1');
      writeFileSync(ps1, Buffer.from(await (await fetch(`http://127.0.0.1:${API}/scripts/setup-hub-tls.ps1`)).arrayBuffer()));
      const p = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], {
        ...base, HUB: '', HUB_SETUP_HOME: m2.h, APPDATA: m2.appdata, LOCALAPPDATA: m2.local, HUB_MCP_PORT: String(MCP),
        HUB_SETUP_CLAUDE: fake.cmd, FAKE_LOG: join(m2.h, 'claude.log'),
      }, m2.repo);
      const norm = (s: string) => s.replace(/pc-ps|pc/g, 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T');
      console.log(`\n⑤ setup-hub-tls.ps1 · 종료 ${p.code}`);
      check(p.code === 5, '⑤ ps1 종료 5(같은 모양 — 저장소 .mcp.json)');
      check(norm(step5(p.out)) === norm(step5(r.out)), '⑤ ps1 의 5) 줄 = sh');
      check(norm(readFileSync(m2.desk, 'utf8')) === norm(readFileSync(m.desk, 'utf8')), '⑤ ps1 이 고친 데스크톱 설정 = sh 와 같은 바이트');
    }
    await new Promise((res) => setTimeout(res, 300));
    console.log('\n허브 로그([TLS] · 세션):');
    for (const l of sink.filter((x) => /\[TLS\] 옛|Session initialized/.test(x.text))) console.log('  ', l.text.slice(0, 170));
  } finally {
    await hub.stop();
  }
  console.log(fail ? `\n🔴 ${fail}개 실패` : '\n✅ 모두 통과');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
