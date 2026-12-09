// 2a-1 K9(docs/DESIGN-auth-2a-1.md 14 절 P9) — 짝지은 머신의 기기 토큰을 설정에 넣는 법 고르기:
//   ⓐ user 범위 MCP 항목의 `headersHelper`(파일에서 토큰을 읽어 머리 JSON 을 찍는 명령 — 토큰이 ~/.claude.json · 명령 인자에 안 남는다)
//   ⓑ `claude mcp add-json` 으로 고정 머리 `headers.Authorization`(K8 이 --mcp-config 로 붙는 것을 봤다 — 여기선 user 범위로)
// 실행 파일 문구: "headersHelper not run: this workspace has no persisted trust" — 그래서 **믿음을 준 적 없는 작업 폴더**에서 본다
//   (화면 없는 서버는 아무 폴더에서나 claude 를 띄운다). 두 길: `claude mcp list`(상태 점검) · `claude -p` 세션의 mcp_status.
// 격리: 허브 4150/4151 · 실험 앞단 4153(EXP_DEVICE_TOKEN — 그 토큰만 받는다) · 따로 둔 CLAUDE_CONFIG_DIR · 모델 0 · 토큰 원문은 찍지 않는다(sha256 앞 8자) ·
//   끝나면 토큰이 든 파일(설정 · 토큰 파일)을 지운다.
// AUTH_K9_HELPER = node(기본) · sh(설정 스크립트 --pair 의 꼴 — Git Bash sh.exe + .sh 도우미) · ps1(-Pair 의 꼴 — powershell.exe -File .ps1)
//   — sh · ps1 은 ⓐ 만(도우미 명령이 Claude Code 가 쓰는 셸에서 도는지 · 11-05).
//   AUTH_CC_EXE=<claude.exe> npx tsx test/auth-client/headers-helper-probe.ts
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubInstance, makeFreshDb, type HubLine } from '../reconnect/hub';
import { claudeCodeEnv } from '../reconnect/drivers';

const REPO = join(__dirname, '..', '..');
const WORK = __dirname.replace(/\\/g, '/');
const KIND = process.env.AUTH_K9_HELPER ?? 'node';
const OUT = join(WORK, 'results', `headers-helper-${process.env.AUTH_CC_VER ?? '2.1.310'}${KIND === 'node' ? '' : `-${KIND}`}`).replace(/\\/g, '/');
const VER = process.env.AUTH_CC_VER ?? '2.1.310';
const EXE = process.env.AUTH_CC_EXE ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.cache', 'mcphub-reconnect', 'claude-code', VER, process.platform === 'win32' ? 'claude.exe' : 'claude');
const NAME = 'hubk9';
const FRONT = 'http://127.0.0.1:4153';
const TOKEN = 'hubdev_' + crypto.randomBytes(32).toString('base64url');
const H8 = crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jl = (f: string): any[] => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const redact = (s: string) => s.split(TOKEN).join('<토큰>');

(async () => {
  rmSync(OUT, { recursive: true, force: true });
  for (const d of ['cwd', 'config', 'helper']) mkdirSync(join(OUT, d), { recursive: true });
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

  // 도우미 = 토큰 파일을 읽어 머리 JSON 한 줄(설정 스크립트가 둘 것과 같은 꼴)
  const tokenFile = join(OUT, 'helper', 'token');
  writeFileSync(tokenFile, TOKEN + '\n', { mode: 0o600 });
  let helperCmd: string;
  if (KIND === 'sh') {
    // setup-hub-tls.sh --pair 가 쓰는 꼴 그대로(MSYS sh 는 /c/... 도 C:/... 도 읽는다)
    const helper = join(OUT, 'helper', 'mcphub-auth-header.sh');
    writeFileSync(helper, `#!/bin/sh\nt=$(cat '${tokenFile.replace(/\\/g, '/')}' 2> /dev/null) || exit 1\n[ -n "$t" ] || exit 1\nprintf '{"Authorization":"Bearer %s"}' "$t"\n`);
    helperCmd = `"C:/Program Files/Git/usr/bin/sh.exe" "${helper}"`;
  } else if (KIND === 'ps1') {
    // setup-hub-tls.ps1 -Pair 가 쓰는 꼴 그대로
    const helper = join(OUT, 'helper', 'mcphub-auth-header.ps1');
    writeFileSync(
      helper,
      `\ufeff$t = ([IO.File]::ReadAllText('${tokenFile.replace(/\\/g, '/')}')).Trim()\r\nif (-not $t) { exit 1 }\r\n[Console]::Out.Write('{"Authorization":"Bearer ' + $t + '"}')\r\n`,
    );
    helperCmd = `"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${helper}"`;
  } else {
    const helper = join(OUT, 'helper', 'hub-auth-header.cjs');
    writeFileSync(
      helper,
      "const t = require('fs').readFileSync(require('path').join(__dirname, 'token'), 'utf8').trim();\nprocess.stdout.write(JSON.stringify({ Authorization: 'Bearer ' + t }));\n",
    );
    helperCmd = `"${process.execPath.replace(/\\/g, '/')}" "${helper}"`;
  }

  const { env } = claudeCodeEnv();
  env.BROWSER = 'C:\\Windows\\System32\\curl.exe';
  env.CLAUDE_CONFIG_DIR = join(OUT, 'config'); // 사용자 `~/.claude` 를 안 건드린다
  const cwd = join(OUT, 'cwd'); // 믿음을 준 적 없는 폴더
  const cli = (args: string[]) => {
    const r = spawnSync(EXE, args, { cwd, env, encoding: 'utf8', timeout: 90_000, windowsHide: true });
    return { code: r.status, out: redact(`${r.stdout ?? ''}${r.stderr ?? ''}`).trim() };
  };

  let mark = 0;
  const since = () => {
    const all = jl(olog);
    const evs = all.slice(mark);
    mark = all.length;
    const mcp = evs.filter((e) => e.ev === 'mcp');
    return {
      mcp_with_token: mcp.filter((e) => e.a === H8 && !e.deny).map((e) => `${e.m} ${e.rpc ?? ''}`.trim()),
      mcp_without_token: mcp.filter((e) => !e.a).map((e) => `${e.m} ${e.rpc ?? ''} ${e.deny ?? ''}`.trim()),
      oauth_steps: evs.filter((e) => ['prm', 'as_meta', 'register', 'authorize', 'token'].includes(e.ev)).map((e) => e.ev),
    };
  };
  const listLine = () => {
    const r = cli(['mcp', 'list']);
    return { code: r.code, line: r.out.split('\n').find((l) => l.includes(NAME)) ?? r.out.slice(0, 300) };
  };
  const session = async () => {
    const dbg = join(OUT, `debug-${Date.now()}.log`);
    const cc = spawn(EXE, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', 'ToolSearch', '--no-session-persistence', '--debug-file', dbg], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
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
    await sleep(7000);
    const id = `k9_${Date.now()}`;
    cc.stdin!.write(JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'mcp_status' } }) + '\n');
    for (let i = 0; i < 100 && !ctl.has(id); i++) await sleep(200);
    const x = (ctl.get(id)?.response?.mcpServers ?? []).find((s: any) => s?.name === NAME) ?? {};
    cc.stdin!.end();
    await sleep(1500);
    if (cc.exitCode === null) cc.kill();
    const t = existsSync(dbg) ? readFileSync(dbg, 'utf8') : '';
    const helperLines = t
      .split('\n')
      .filter((l) => /headersHelper|persisted trust/i.test(l))
      .map((l) => redact(l).replace(/^.*?\] /, '').slice(0, 220))
      .slice(0, 4);
    rmSync(dbg, { force: true }); // 머리를 찍었을 수 있다
    return { status: x.status ?? null, error: typeof x.error === 'string' ? redact(x.error).slice(0, 220) : null, debug: helperLines };
  };
  const tokenInConfig = () => {
    const f = join(OUT, 'config', '.claude.json');
    return existsSync(f) && readFileSync(f, 'utf8').includes(TOKEN);
  };

  const rows: Record<string, unknown>[] = [];
  const row = (label: string, o: Record<string, unknown>) => {
    const r = { label, ...o, ...since() };
    rows.push(r);
    console.log(JSON.stringify(r));
  };

  // ⓐ headersHelper(user 범위)
  const a = cli(['mcp', 'add-json', '-s', 'user', NAME, JSON.stringify({ type: 'http', url: `${FRONT}/mcp`, headersHelper: helperCmd })]);
  row('ⓐ0 add-json user · headersHelper', { code: a.code, out: a.out.slice(0, 200), token_in_config: tokenInConfig() });
  row('ⓐ1 mcp list(믿음 없는 폴더)', listLine());
  row('ⓐ2 -p 세션 mcp_status(믿음 없는 폴더)', await session());

  // ⓑ 고정 머리(user 범위 · add-json) — 도우미 꼴을 바꿔 보는 판(sh · ps1)엔 없다
  if (KIND === 'node') {
  cli(['mcp', 'remove', '-s', 'user', NAME]);
  const b = cli(['mcp', 'add-json', '-s', 'user', NAME, JSON.stringify({ type: 'http', url: `${FRONT}/mcp`, headers: { Authorization: `Bearer ${TOKEN}` } })]);
  row('ⓑ0 add-json user · headers.Authorization', { code: b.code, out: b.out.slice(0, 200), token_in_config: tokenInConfig() });
  row('ⓑ1 mcp list(믿음 없는 폴더)', listLine());
  row('ⓑ2 -p 세션 mcp_status(믿음 없는 폴더)', await session());
  }

  writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ exe: EXE.replace(/\\/g, '/').replace(/^.*claude-code\//, 'claude-code/'), helper: KIND, rows }, null, 1));
  front.kill();
  await hub.stop();
  // 토큰이 든 것은 남기지 않는다
  for (const f of [tokenFile, join(OUT, 'config', '.claude.json'), join(OUT, 'config', '.claude.json.backup')]) rmSync(f, { force: true });
  rmSync(join(OUT, 'config'), { recursive: true, force: true });
  console.log('끝 — 요약', join(OUT, 'summary.json'));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
