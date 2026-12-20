// setup-hub-tls.sh(src/agent-scripts) — **옛 http 주소로 받아** 시험 HTTPS 허브(같은 포트에 평문 안내)에 대고 돌린다.
// 가짜 HOME · 가짜 데스크톱 자리(APPDATA · LOCALAPPDATA) · 가짜 claude CLI(인자를 적기만) — 실제 사용자 설정(~/.claude ·
// ~/.claude.json · claude_desktop_config.json)은 건드리지 않는다. MCP 포트 = 시험용 평문 안내 MCP(+ 같은 포트 HTTPS).
//   ① 끝까지 — 인증서 · 지문 · settings.json 합치기(다른 칸 · 한글 그대로 · 백업) · claude mcp remove/add · 남은 옛 주소 없음 · 0
//   ② 지문이 허브가 알린 값과 다르면 4 — 아무것도 안 쓴다(HUB_EXPECT_FP · ②-b 기본값 — B15)
//   ③ 허브에 못 닿으면 3 · claude CLI 가 없으면 ~/.claude.json 에 직접(0 · 11-18 2a-3 09) · CLI 도 JSON 도구도 없으면 5(넣을 줄을 보여 준다)
//   ④ 파이썬이 없는 머신 — node 로
//   ⑤ 설정 뒤 https 확인이 안 되면 6
//   ⑥ PowerShell 판
//   ⑦ 남은 옛 주소(B3) — 데스크톱 앱 설정은 고친다(백업 · 허브 항목만 · 다른 칸 그대로) · 저장소 .mcp.json(승인 · 승인 전 = ⚠️ · 꺼짐 = ℹ️)
//      · local · user 의 다른 이름은 알려 주기만 · 허브 아닌 주소는 그대로 → 쓰이는 것이 남으면 5
//   ⑧ 파이썬 · node 가 같은 줄 · 같은 바이트
//   ⑨ --check — 끝난 머신 0 · 할 일 남은 머신 5 · 둘 다 아무것도 안 쓴다
//   ⑩ 데스크톱 설정만 남은 머신 — 고치고 0 · 두 번째는 안 쓴다 · 못 읽는 파일은 그대로
//   ⑪ PowerShell 판 — bash 판과 같은 줄 · 데스크톱 고침(node 같은 바이트 / 내장 같은 뜻) · -Check
//   ⑫ 승인 전 .mcp.json 만 남은 머신 — 5 · 저장소 파일을 고친 뒤 0 · 프로젝트 목록에 없는 폴더는 안 본다
//   ⑬ user 항목의 다른 칸(headers · oauth)을 옮긴다(B15-b) — 실제 CLI 처럼 ~/.claude.json 을 바꾸는 가짜 claude 로 · 파이썬 · node 같은 줄
//      · 모르는 칸 = 원래 항목을 남기고 5 · add-json 실패 = 직접 써서 0(2a-3 09) · 이미 그 주소면 claude 를 안 부른다 · 다른 칸 없는 항목은 예전 그대로
//   ⑭ PowerShell 판 — .exe 면 명령 줄을 직접 만들어 add-json(node 복사본 = C 런타임 규칙으로 인자를 푸는 진짜 .exe) · .cmd 면 주소만 + 알림
//   ⑰ claude CLI 없이 ~/.claude.json 에 직접(11-18 2a-3 09) — 그 항목만 · 다른 칸 · 다른 서버 그대로 · 파이썬 · node 같은 바이트 · 사본은 지운다 ·
//      못 쓰는 파일(읽기 전용)이면 넣을 줄 + 5 · PowerShell 판(node) 같은 뜻
//   ⑱ claude CLI 찾기 차례(PATH 밖) — ~/.local/bin/claude → ~/.claude/remote/ccd-cli 가장 새 판(데스크톱 앱 SSH 원격)
//   ⑲ 끝 줄 = 사람에게 전할 한 줄(2a-3 10) — 다시 시작하는 법은 부른 Claude Code 로(CLAUDECODE · CLAUDE_CODE_ENTRYPOINT · CLAUDE_CODE_EXECPATH) ·
//      모르면 넷 다 · 정확히 한 번 · PowerShell 판 같은 글
//   ⑳ python3 · node 없이 claude CLI 만 — 있던 항목은 지우지 않는다(다른 칸을 못 읽는다 · 넣을 명령 + 5) · 없으면 add 만 · 같은 주소면 그대로
//   ㉑ settings.json 의 UTF-8 BOM(파이썬 · node) · ㉒ 손으로 넣을 add-json 줄에 머리 값 0(파일로) · ㉓ 데스크톱 설정의 권한 · 링크(POSIX)
//   ㉔ PowerShell HasCa(묶음의 장마다) · HandJson · ㉕ PowerShell 판 못 닿으면 3(5.1) · ㉖ bash has_ca(묶음의 장마다)
//   ㉗ PowerShell version: ~/.claude.json with folders that differ only by case is read like any other · ㉘ a file it cannot read is left alone
// 시험 DB 먼저 — src/db 를 (거쳐) 부르므로 없으면 cwd/hub.db 를 연다(개발 폴더면 라이브 DB · test/test-db-guard.test.ts)
import './setup-testdb';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { createPlainMcpGuideApp } from '../src/mcp/plain-guide';
import { listenDual } from '../src/util/dual-port';
import { setHubTlsForTest, type HubTls } from '../src/util/hub-tls';
import { freePort, makeTestTls } from './tls-helper';

const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');
/** 파이썬 갈래의 이름 — Windows = python(python3 은 스토어로 보내는 가짜일 수 있다) · 그 밖 = python3(Ubuntu 엔 python 이 없다 · CI ubuntu 12-07) */
const PY = process.platform === 'win32' ? 'python' : 'python3';
const root = mkdtempSync(join(tmpdir(), 'setup-tls-test-'));
let tls: HubTls;
let app: FastifyInstance;
let dual: Server;
let mdual: Server;
let PORT = 0;
let MPORT = 0;
let script = '';
const fake = join(root, 'fake-claude.sh');
/** MCP 포트 HTTPS 쪽이 받은 요청 — https 찔러 보기는 경로 없이(/mcp 를 세션 없이 GET 하면 라이브 로그에 "GET stream rejected") */
const tlsPaths: string[] = [];

before(async () => {
  PORT = await freePort();
  MPORT = await freePort();
  tls = makeTestTls(join(root, 'tls'), PORT); // 폐기 목록 주소 = 이 시험 허브(Windows curl 이 받아 본다)
  setHubTlsForTest(tls);
  app = await buildApiApp({ tls });
  await app.ready();
  const plain = http.createServer(
    createPlainRestGuide(() => ({ mcpPort: MPORT, apiPort: PORT, fingerprint: tls.fingerprint256, caPem: tls.ca, crl: tls.crl })),
  );
  dual = await listenDual({ port: PORT, host: '127.0.0.1', tls: app.server as unknown as https.Server, plain });
  // MCP 포트 — 평문이면 진짜 안내 MCP(https_required) · TLS 면 시험 인증서로 400(세션 없음 흉내)
  const mcpTls = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    tlsPaths.push(`${req.method} ${req.url}`);
    res.statusCode = 400;
    res.end('{}');
  });
  const mcpPlain = http.createServer(createPlainMcpGuideApp(() => ({ mcpPort: MPORT, apiPort: PORT, fingerprint: tls.fingerprint256 })));
  mdual = await listenDual({ port: MPORT, host: '127.0.0.1', tls: mcpTls, plain: mcpPlain });
  // 에이전트가 하듯 옛 http 주소로 받는다
  const res = await fetch(`http://127.0.0.1:${PORT}/scripts/setup-hub-tls.sh`);
  assert.equal(res.status, 200, '설정 스크립트를 http 로 못 받았다');
  const text = await res.text();
  assert.ok(text.includes(`HUB="\${HUB:-https://127.0.0.1:${PORT}}"`), '받은 스크립트의 허브 주소 = https');
  assert.ok(text.includes(tls.fingerprint256), '허브가 알린 지문이 들어갔다');
  script = join(root, 'setup-hub-tls.sh');
  writeFileSync(script, text);
  writeFileSync(fake, '#!/usr/bin/env bash\necho "$*" >> "$FAKE_LOG"\n', { mode: 0o755 });
});
after(async () => {
  setHubTlsForTest(null);
  dual?.close();
  mdual?.close();
  await app?.close();
  rmSync(root, { recursive: true, force: true });
});

const json = (o: unknown) => JSON.stringify(o, null, 2);

/** 가짜 HOME — user 범위 허브 항목만 옛 주소(4) 가 바꾼다 · 그 밖에 옛 주소 없음). */
function home(name: string) {
  const h = join(root, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Roaming'), { recursive: true });
  mkdirSync(join(h, 'AppData', 'Local'), { recursive: true });
  writeFileSync(join(h, '.claude', 'settings.json'), json({ model: 'x', env: { FOO: '한글 값' } }));
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp` } } }));
  return h;
}

/** 옛 주소가 자리마다 남은 머신(B3) — 허브 PC 에서 본 모양을 본떴다. */
function leftovers(name: string) {
  const h = home(name);
  const M = MPORT;
  const p1 = join(h, 'proj1'); // 승인됨 · user 와 같은 이름 · localhost 로 적힘
  const p2 = join(h, 'proj2'); // 승인 전 · 허브 아닌 주소 · 다른 포트
  const p3 = join(h, 'proj3'); // 꺼짐(settings.local.json)
  for (const p of [p1, p2, join(p3, '.claude')]) mkdirSync(p, { recursive: true });
  writeFileSync(join(p1, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'url', url: `http://localhost:${M}/mcp` } } }));
  writeFileSync(
    join(p2, '.mcp.json'),
    json({
      mcpServers: {
        hubx: { type: 'http', url: `http://127.0.0.1:${M}/mcp` },
        nothub: { type: 'http', url: `http://127.0.0.2:${M}/mcp` },
        otherport: { type: 'http', url: 'http://127.0.0.1:9/mcp' },
      },
    }),
  );
  writeFileSync(join(p3, '.mcp.json'), json({ mcpServers: { hub3: { type: 'http', url: `http://127.0.0.1:${M}/mcp` } } }));
  writeFileSync(join(p3, '.claude', 'settings.local.json'), json({ disabledMcpjsonServers: ['hub3'] }));
  writeFileSync(
    join(h, '.claude.json'),
    json({
      mcpServers: {
        'mcp-agent-hub': { type: 'http', url: `http://127.0.0.1:${M}/mcp` },
        alias: { type: 'http', url: `http://localhost:${M}/mcp` },
        fine: { type: 'http', url: `https://127.0.0.1:${M}/mcp` },
      },
      projects: {
        [posix(p1)]: { enabledMcpjsonServers: ['mcp-agent-hub'] },
        [p2]: { enabledMcpjsonServers: [] }, // Windows 의 ~/.claude.json 처럼 백슬래시 키
        [posix(p3)]: {},
        [posix(join(h, 'local1'))]: { mcpServers: { hub2: { type: 'http', url: `http://127.0.0.1:${M}/mcp` } } },
      },
    }),
  );
  // 데스크톱 앱 설정 — 스토어판 자리(허브 PC 실측)에 옛 mcp-remote · 설치판 자리에 https 인데 CA 없음
  const d1 = join(h, 'AppData', 'Local', 'Claude-Data', 'claude_test', 'claude_desktop_config.json');
  const d2 = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(d1, '..'), { recursive: true });
  mkdirSync(join(d2, '..'), { recursive: true });
  writeFileSync(
    d1,
    json({
      mcpServers: {
        'mcp-agent-hub': { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `http://127.0.0.1:${M}/mcp`, '--allow-http'] },
        other: { command: 'node', args: ['x.js'] },
      },
      coworkUserFilesPath: 'C:\\Users\\x\\파일',
      preferences: { menuBarEnabled: false },
    }),
  );
  writeFileSync(d2, json({ mcpServers: { hubtls: { command: 'npx', args: ['mcp-remote', `https://127.0.0.1:${M}/mcp`] } } }));
  return { h, p1, p2, p3, d1, d2 };
}

/** 파일 전부(경로 → 내용) — "아무것도 안 썼다"를 바이트로 본다. */
function snapshot(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else m.set(p, readFileSync(p, 'latin1'));
    }
  };
  walk(dir);
  return m;
}

/** env 에 PATH 를 주면 process.env 의 Path · PATH(대소문자 갈래)를 먼저 뺀다 — Windows 는 두 칸이 같이 가면 어느 쪽이 쓰일지 모른다 */
function baseEnv(env: Record<string, string>) {
  const b: Record<string, string | undefined> = { ...process.env };
  if (env.PATH !== undefined) for (const k of Object.keys(b)) if (k.toUpperCase() === 'PATH') delete b[k];
  // 시험을 돌리는 쪽이 Claude Code 면 그 환경 변수가 끝 줄의 다시 시작하는 법을 바꾼다(2a-3 10) — 시험이 준 것만 남긴다
  for (const k of CLAUDE_ENV) if (!(k in env)) delete b[k];
  return b;
}
const CLAUDE_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH'];
/** 끝 줄의 다시 시작하는 법(스크립트 글 그대로 — 바뀌면 여기도) */
const HOW = {
  all: '터미널 CLI = claude 를 끝내고 다시 실행 · VS Code = 창 다시 열기 · 데스크톱 앱 = 트레이에서 완전히 종료 후 다시 · 데스크톱 앱 SSH 원격 = 이 서버로 새 세션(앱만 다시 열면 원격 프로세스가 남는다)',
  cli: '터미널의 claude 를 끝내고(/exit) 다시 실행한다',
  vscode: 'VS Code 창을 다시 연다(명령 팔레트 → Developer: Reload Window)',
  desktop: '데스크톱 앱을 트레이에서 완전히 종료한 뒤 다시 연다',
  remote: '데스크톱 앱에서 이 서버로 새 세션을 연다(앱만 다시 열면 원격의 Claude Code 프로세스가 옛 설정으로 남는다)',
};
/** 사람에게 전할 끝 줄(짝짓기 = 도우미 · 아니면 /mcp 인증 덧말) */
const endLine = (how: string, helper = false) =>
  `👉 사용자에게 전한다: 설정이 끝났습니다 — 이 기기의 Claude Code 를 다시 시작해 주세요: ${how} · 다시 시작한 뒤 허브 툴이 보이면 끝` +
  `${helper ? '' : '(안 보이면 /mcp → mcp-agent-hub → 인증 → 브라우저에서 허브 로그인 · [허용])'} · 허브 인증서 지문 ${tls.fingerprint256} 이 허브 PC 의 값과 같은지 확인`;
/** 출력에서 사람에게 전할 줄만 */
const relays = (out: string) => out.split('\n').filter((l) => l.startsWith('👉'));
/** PATH 에서 claude 가 든 자리를 뺀다 — CLI 찾기 시험이 이 PC 의 진짜 claude 를 부르지 않게(⑱) */
const pathNoClaude = () =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .filter((d) => d && !['claude', 'claude.exe', 'claude.cmd'].some((f) => existsSync(join(d, f))))
    .join(delimiter);

function run(h: string, env: Record<string, string> = {}, args: string[] = [], file = script) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const p = spawn(BASH, [posix(file), ...args], {
      cwd: h,
      env: {
        ...baseEnv(env),
        HOME: posix(h),
        // ⛔ 데스크톱 자리도 가짜로 — 실제 claude_desktop_config.json 을 읽거나 쓰지 않게
        APPDATA: join(h, 'AppData', 'Roaming'),
        LOCALAPPDATA: join(h, 'AppData', 'Local'),
        XDG_CONFIG_HOME: posix(join(h, '.config')),
        HUB: '',
        HUB_MCP_PORT: String(MPORT),
        HUB_SETUP_CLAUDE: posix(fake),
        FAKE_LOG: posix(join(h, 'claude.log')),
        ...env,
      },
    });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const k = setTimeout(() => p.kill(), 90_000);
    p.on('close', (code) => {
      clearTimeout(k);
      resolve({ code, out, err });
    });
  });
}

/** 출력의 5) 절만 */
const step5 = (out: string) => out.slice(out.indexOf('5) '), out.indexOf('6) '));

test('① 끝까지 — 인증서 · 지문 · settings 합치기 · claude mcp · 남은 옛 주소 없음 · 0', async () => {
  const h = home('ok');
  const r = await run(h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(r.out.includes(`허브 CA 지문(SHA-256): ${tls.fingerprint256}`), r.out);
  assert.deepEqual(relays(r.out), [endLine(HOW.all)], '끝 줄 = 사람에게 전할 한 줄 하나(시험은 Claude Code 밖 = 넷 다)');
  assert.equal(readFileSync(join(h, '.claude', 'mcphub-ca.pem'), 'utf8'), tls.ca.toString());
  const s = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
  assert.equal(s.model, 'x', '다른 칸 그대로');
  assert.equal(s.env.FOO, '한글 값', '한글 그대로');
  assert.match(s.env.NODE_EXTRA_CA_CERTS, /\/\.claude\/mcphub-ca\.pem$/);
  assert.ok(readdirSync(join(h, '.claude')).some((f) => f.startsWith('settings.json.bak-hubtls-')), '백업');
  const log = readFileSync(join(h, 'claude.log'), 'utf8');
  assert.match(log, /^mcp remove -s user mcp-agent-hub$/m);
  assert.equal(log.match(/^mcp add -s user --transport http mcp-agent-hub (\S+)$/m)?.[1], `https://127.0.0.1:${MPORT}/mcp`);
  assert.match(step5(r.out), /쓰이는 옛 주소 없음/, 'user 범위의 그 이름은 4) 가 맡는다 — 5) 에서 다시 세지 않는다');
  assert.match(step5(r.out), /저장소 \.mcp\.json 0곳.*데스크톱 앱 설정 0곳/);
});

test('② 지문이 다르면 4 — 아무것도 안 쓴다', async () => {
  const h = home('fp');
  const before = readFileSync(join(h, '.claude', 'settings.json'), 'utf8');
  const r = await run(h, { HUB_EXPECT_FP: '00:11:22' });
  assert.equal(r.code, 4, `${r.out}\n${r.err}`);
  assert.match(r.err, /지문이 허브가 알린 값과 다르다/);
  assert.equal(existsSync(join(h, '.claude', 'mcphub-ca.pem')), false);
  assert.equal(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'), before);
  assert.equal(existsSync(join(h, 'claude.log')), false, 'claude 를 부르지 않았다');
});

/** 허브가 알린 지문만 다른 값으로 바꾼 사본 = 받은 CA 가 허브가 알린 것과 다를 때(가는 길에 바꿔치기) — HUB_EXPECT_FP 없이 돌린다 */
const announcedOther = (text: string) => text.split(tls.fingerprint256).join(Array(32).fill('00').join(':'));

test('②-b 기본값(HUB_EXPECT_FP 없이)도 대조한다 — 받은 CA 가 허브가 알린 지문과 다르면 4(B15 · 비교식의 자리표시 글자까지 바뀌어 늘 건너뛰던 것)', async () => {
  const swapped = join(root, 'setup-hub-tls-other-fp.sh');
  writeFileSync(swapped, announcedOther(readFileSync(script, 'utf8')));
  const h = home('fp-default');
  const before = readFileSync(join(h, '.claude', 'settings.json'), 'utf8');
  const r = await run(h, {}, [], swapped);
  assert.equal(r.code, 4, `${r.out}\n${r.err}`);
  assert.match(r.err, /지문이 허브가 알린 값과 다르다/);
  assert.equal(existsSync(join(h, '.claude', 'mcphub-ca.pem')), false);
  assert.equal(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'), before);
  assert.equal(existsSync(join(h, 'claude.log')), false, 'claude 를 부르지 않았다');
});

test('③ 못 닿으면 3 · claude CLI 가 없으면 직접 써서 0 · CLI 도 JSON 도구도 없으면 5(넣을 줄)', async () => {
  const r3 = await run(home('down'), { HUB: 'https://127.0.0.1:1' });
  assert.equal(r3.code, 3, `${r3.out}\n${r3.err}`);
  // CLI 없음 · JSON 도구 있음 → ~/.claude.json 의 그 항목만 직접(11-18 2a-3 09 — 예전엔 넣을 줄만 보이고 5)
  const hn = home('nocli');
  const r0 = await run(hn, { HUB_SETUP_CLAUDE: 'none' });
  assert.equal(r0.code, 0, `${r0.out}\n${r0.err}`);
  assert.match(r0.out, /✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 없음\) — 그 항목만/);
  assert.deepEqual(JSON.parse(readFileSync(join(hn, '.claude.json'), 'utf8')), { mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` } } });
  assert.equal(existsSync(join(hn, 'claude.log')), false, 'claude 를 안 불렀다');
  // 둘 다 없음 → 넣을 줄 + 5(예전 그대로)
  const r5 = await run(home('nocli-nojson'), { HUB_SETUP_CLAUDE: 'none', HUB_SETUP_JSON_TOOL: 'none' });
  assert.equal(r5.code, 5, `${r5.out}\n${r5.err}`);
  assert.match(r5.err, /⚠️ claude CLI 를 못 찾았다\(python3 · node 도 없어 직접 쓰지도 못한다\)/);
  assert.ok(r5.err.includes(`claude mcp add -s user --transport http mcp-agent-hub https://127.0.0.1:${MPORT}/mcp`), r5.err);
});

test('④ 파이썬이 없는 머신 — node 로 합치기 · 찾기(HUB_SETUP_JSON_TOOL=node)', async () => {
  const h = home('node');
  const r = await run(h, { HUB_SETUP_JSON_TOOL: 'node' });
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  const s = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
  assert.equal(s.env.FOO, '한글 값');
  assert.match(s.env.NODE_EXTRA_CA_CERTS, /\/\.claude\/mcphub-ca\.pem$/);
  assert.match(step5(r.out), /쓰이는 옛 주소 없음/);
});

test('⑤ 설정 뒤 https 확인이 안 되면 6(허브가 HTTPS 가 아니라고 답함)', async () => {
  setHubTlsForTest(null); // /health 가 tls:false
  try {
    const r = await run(home('notls'));
    assert.equal(r.code, 6, `${r.out}\n${r.err}`);
    assert.match(r.err, /https 허브에 닿지 못했다/);
  } finally {
    setHubTlsForTest(tls);
  }
});

test('⑦ 남은 옛 주소 찾기 — 자리마다 · 찔러 본 허브만 · 쓰이는 것이 남으면 5 · 저장소 파일은 안 고친다', async () => {
  const f = leftovers('left');
  const before = snapshot(f.h);
  const r = await run(f.h);
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  const s5 = step5(r.out);
  const has = (re: RegExp, why: string) => assert.match(s5, re, `${why}\n${s5}`);
  const M = MPORT;
  has(new RegExp(`⚠️ user · alias · http://localhost:${M}/mcp — 같은 허브를 다른 이름으로`), 'user 의 다른 이름(localhost 로 적어도 잡는다)');
  assert.doesNotMatch(s5, /user · fine/, 'https 로 이미 닿는 항목은 말하지 않는다');
  assert.doesNotMatch(s5, /user · mcp-agent-hub/, '그 이름은 4) 가 맡는다');
  has(new RegExp(`⚠️ local\\(${posix(f.h)}/local1\\) · hub2 · .* claude mcp add -s local --transport http hub2 https://127\\.0\\.0\\.1:${M}/mcp`), 'local 범위 + 그 폴더에서 돌릴 명령');
  has(new RegExp(`⚠️ 저장소 ${posix(f.p1)}/\\.mcp\\.json · mcp-agent-hub · http://localhost:${M}/mcp — 이 폴더에서 쓰인다\\(승인됨\\)`), '승인된 저장소 항목');
  has(/\(이름이 user 의 mcp-agent-hub 과 같다/, '같은 이름이면 user 항목을 가린다고 알린다');
  has(new RegExp(`⚠️ 저장소 ${posix(f.p2)}/\\.mcp\\.json · hubx · .* 승인 전이어도 쓰일 수 있다`), '승인 전도 남은 옛 주소(백슬래시 키의 프로젝트도 찾는다)');
  has(new RegExp(`ℹ️ 저장소 ${posix(f.p3)}/\\.mcp\\.json · hub3 · .* 꺼져 있다`), '꺼진 항목');
  has(new RegExp(`ℹ️ project · nothub · http://127\\.0\\.0\\.2:${M}/mcp — ${M} 포트 http 지만 허브 안내가 안 왔다`), '허브 아닌 주소는 그대로');
  assert.doesNotMatch(s5, /otherport/, '다른 포트는 보지 않는다');
  has(/🔧 데스크톱 앱 설정 .*Claude-Data\/claude_test\/claude_desktop_config\.json · mcp-agent-hub · http:\/\/127\.0\.0\.1:\d+\/mcp — 옛 주소 → 고친다/, '스토어판 자리의 데스크톱 설정');
  has(/🔧 데스크톱 앱 설정 .*Roaming\/Claude\/claude_desktop_config\.json · hubtls · https:\/\/127\.0\.0\.1:\d+\/mcp — https 지만 CA 가 없다 → 고친다/, 'https 인데 CA 없는 데스크톱 항목');
  has(/✅ 데스크톱 앱 설정 고침 — .*Claude-Data\/claude_test\/claude_desktop_config\.json · 항목 mcp-agent-hub · 백업 claude_desktop_config\.json\.bak-hubtls-\d{14}/, '고친 줄');
  has(/✅ 데스크톱 앱 설정 고침 — .*Roaming\/Claude\/claude_desktop_config\.json · 항목 hubtls · 백업/, '고친 줄(https · CA 없음)');
  assert.doesNotMatch(s5, / · other · /, '허브 아닌 데스크톱 항목은 말하지 않는다');
  has(/저장소 \.mcp\.json 3곳.*데스크톱 앱 설정 2곳/, '본 자리를 센다');
  has(/⚠️ 표시가 쓰이는 옛 주소다/, '끝 줄 — 데스크톱은 고쳤지만 저장소 · local · user 다른 이름이 남았다');
  assert.match(r.err, /설정을 다 쓰지 못했다 — .* Claude Code 와 데스크톱 앱\(트레이에서 완전히 종료\)을 다시 시작한다/, '5 로 끝나도 데스크톱 앱 재시작을 말한다');
  // 저장소 · ~/.claude.json 은 바이트 그대로(알려 주기만)
  const after = snapshot(f.h);
  for (const p of [join(f.p1, '.mcp.json'), join(f.p2, '.mcp.json'), join(f.p3, '.mcp.json'), join(f.h, '.claude.json')]) {
    assert.equal(after.get(p), before.get(p), `${p} 를 바꿨다`);
  }
  // 데스크톱 설정 — 허브 항목만 · https 주소 · --allow-http 빠짐 · env CA · 다른 항목 · 다른 칸(한글) 그대로 · 백업 = 원본 바이트
  const pem = posix(join(f.h, '.claude', 'mcphub-ca.pem'));
  const d1 = JSON.parse(readFileSync(f.d1, 'utf8'));
  assert.deepEqual(d1, {
    mcpServers: {
      'mcp-agent-hub': { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `https://127.0.0.1:${M}/mcp`], env: { NODE_EXTRA_CA_CERTS: pem } },
      other: { command: 'node', args: ['x.js'] },
    },
    coworkUserFilesPath: 'C:\\Users\\x\\파일',
    preferences: { menuBarEnabled: false },
  });
  const d2 = JSON.parse(readFileSync(f.d2, 'utf8'));
  assert.deepEqual(d2.mcpServers.hubtls, { command: 'npx', args: ['mcp-remote', `https://127.0.0.1:${M}/mcp`], env: { NODE_EXTRA_CA_CERTS: pem } });
  for (const d of [f.d1, f.d2]) {
    const dir = join(d, '..');
    const bak = readdirSync(dir).filter((x) => x.startsWith('claude_desktop_config.json.bak-hubtls-'));
    assert.equal(bak.length, 1, `${dir} 백업 하나`);
    assert.equal(readFileSync(join(dir, bak[0]), 'latin1'), before.get(d), '백업 = 원본 바이트');
    assert.ok(!readdirSync(dir).some((x) => x.endsWith('.tmp-hubtls')), '임시 파일이 남지 않는다');
  }
});

test('⑩ 데스크톱 설정만 남은 머신 — 고치고 0 · 데스크톱 앱도 다시 시작하라고 · 두 번째는 바꿀 게 없어 안 쓴다 · 못 읽는 파일은 그대로', async () => {
  const h = home('desk');
  const d = join(h, 'AppData', 'Local', 'Packages', 'Claude_test', 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json');
  const bad = join(h, 'AppData', 'Local', 'Claude-Data', 'claude_bad', 'claude_desktop_config.json');
  mkdirSync(join(d, '..'), { recursive: true });
  mkdirSync(join(bad, '..'), { recursive: true });
  writeFileSync(d, json({ mcpServers: { hub: { command: 'npx', args: ['-y', 'mcp-remote', `http://localhost:${MPORT}/mcp`, '--allow-http'], env: { FOO: '1' } } } }));
  writeFileSync(bad, '{ 깨진 JSON');
  const r = await run(h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.deepEqual(relays(r.out), [endLine(`${HOW.all} · 데스크톱 앱(채팅)도 설정을 바꿨다 — 트레이에서 완전히 종료 후 다시`)], '데스크톱 설정을 고쳤으면 그것도');
  assert.match(step5(r.out), /⚠️ 못 읽음\(JSON 이 아닌가\?\) — .*claude_bad\/claude_desktop_config\.json/);
  assert.equal(readFileSync(bad, 'utf8'), '{ 깨진 JSON', '못 읽는 파일은 그대로');
  assert.equal(readdirSync(join(bad, '..')).length, 1, '못 읽는 파일엔 백업도 안 만든다');
  const j = JSON.parse(readFileSync(d, 'utf8'));
  assert.deepEqual(j.mcpServers.hub, {
    command: 'npx',
    args: ['-y', 'mcp-remote', `https://127.0.0.1:${MPORT}/mcp`],
    env: { FOO: '1', NODE_EXTRA_CA_CERTS: posix(join(h, '.claude', 'mcphub-ca.pem')) },
  });
  const bytes = readFileSync(d, 'latin1');
  const r2 = await run(h);
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.match(step5(r2.out), /✅ 데스크톱 앱 설정 · hub · https:\/\/127\.0\.0\.1:\d+\/mcp/);
  assert.doesNotMatch(r2.out, /데스크톱 앱\(트레이에서/, '안 바꿨으면 데스크톱 앱 재시작을 말하지 않는다');
  assert.equal(readFileSync(d, 'latin1'), bytes, '두 번째는 안 쓴다');
  assert.equal(readdirSync(join(d, '..')).filter((x) => x.includes('.bak-hubtls-')).length, 1, '백업도 더 안 만든다');
});

test('⑫ 승인 전 .mcp.json 만 남은 머신 — 5(소유자 10-20 · claude -p · Agent SDK 는 승인 없이 쓴다) · 저장소 파일을 고친 뒤 0', async () => {
  const h = home('pending');
  const p = join(h, 'repo');
  mkdirSync(p, { recursive: true });
  writeFileSync(join(p, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `http://localhost:${MPORT}/mcp` } } }));
  const r = await run(h, {}, []);
  // 지금 폴더(cwd = h)는 저장소가 아니다 — 프로젝트 목록으로만 찾게 ~/.claude.json 에 넣는다
  const cj = JSON.parse(readFileSync(join(h, '.claude.json'), 'utf8'));
  assert.equal(r.code, 0, '프로젝트 목록에 없으면 안 본다(디스크를 뒤지지 않는다)');
  cj.projects = { [posix(p)]: {} };
  writeFileSync(join(h, '.claude.json'), json(cj));
  const r5 = await run(h);
  assert.equal(r5.code, 5, `승인 전만 남았다 — ${r5.out}\n${r5.err}`);
  assert.match(step5(r5.out), /⚠️ 저장소 .*repo\/\.mcp\.json · mcp-agent-hub · .* 승인 전이어도 쓰일 수 있다/);
  if (process.platform === 'win32') assert.equal((await runPs(h)).code, 5, 'ps1 도 승인 전만 남으면 5');
  // 승인된 것만 남은 머신도 5
  cj.projects = { [posix(p)]: { enabledMcpjsonServers: ['mcp-agent-hub'] } };
  writeFileSync(join(h, '.claude.json'), json(cj));
  const ra = await run(h);
  assert.equal(ra.code, 5, `승인된 것만 남았다 — ${ra.out}\n${ra.err}`);
  assert.match(step5(ra.out), /⚠️ 저장소 .*repo\/\.mcp\.json · mcp-agent-hub · .* 이 폴더에서 쓰인다\(승인됨\)/);
  if (process.platform === 'win32') assert.equal((await runPs(h)).code, 5, 'ps1 도 승인된 것만 남으면 5');
  // 꺼진 것만 남은 머신은 0(ℹ️)
  cj.projects = { [posix(p)]: { disabledMcpjsonServers: ['mcp-agent-hub'] } };
  writeFileSync(join(h, '.claude.json'), json(cj));
  const rd = await run(h);
  assert.equal(rd.code, 0, `꺼진 것만 남았다 — ${rd.out}\n${rd.err}`);
  assert.match(step5(rd.out), /ℹ️ 저장소 .*repo\/\.mcp\.json · mcp-agent-hub · .* 꺼져 있다/);
  writeFileSync(join(p, '.mcp.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` } } }));
  const r0 = await run(h);
  assert.equal(r0.code, 0, `${r0.out}\n${r0.err}`);
});

/** 실제 CLI 처럼 ~/.claude.json(FAKE_CJ)의 user 항목을 바꾸는 가짜 claude — 같은 이름이 있으면 add · add-json 거절 · add-json 은
 *  모르는 칸을 버린다(10-22 실측) · 칸 순서는 정렬해 쓴다(다시 읽어 견주는 쪽이 순서에 기대지 않게) · 인자는 FAKE_LOG 에 JSON 한 줄씩.
 *  그냥 실행(bash 판 · .cmd) · node 복사본 + NODE_OPTIONS --require(.exe 판 — 첫 인자 mcp 를 node 가 실행할 파일로 읽기 전에 끝낸다) */
const STATE_FAKE = `const fs = require('fs'), path = require('path');
const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
function run(args) {
  if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');
  const cj = process.env.FAKE_CJ;
  let d = {};
  try { d = JSON.parse(fs.readFileSync(cj, 'utf8')); } catch (e) {}
  const s = d.mcpServers && typeof d.mcpServers === 'object' ? d.mcpServers : (d.mcpServers = {});
  const save = () => fs.writeFileSync(cj, JSON.stringify(d, null, 2));
  if (args[0] !== 'mcp') return 1;
  if (args[1] === 'remove') { if (!(args[4] in s)) return 1; delete s[args[4]]; save(); return 0; }
  if (args[1] === 'add') { if (args[6] in s) return 1; s[args[6]] = { type: 'http', url: args[7] }; save(); return 0; }
  if (args[1] === 'get') {
    // like the real CLI (12-10): 1 when missing · otherwise the scope, the address and the header values in plain text
    const e = s[args[2]];
    if (!e) { console.log('No MCP server named "' + args[2] + '".'); return 1; }
    const out = [args[2] + ':', '  Scope: User config (available in all your projects)', '  Type: ' + (e.type || 'http'), '  URL: ' + e.url];
    if (e.headers) { out.push('  Headers:'); for (const [k, v] of Object.entries(e.headers)) out.push('    ' + k + ': ' + v); }
    console.log(out.join('\\n'));
    return 0;
  }
  if (args[1] === 'add-json') {
    if (process.env.FAKE_FAIL_ADDJSON || args[4] in s) return 1;
    const j = JSON.parse(args[5]);
    s[args[4]] = sorted(Object.fromEntries(Object.entries(j).filter(([k]) => ['type', 'url', 'headers', 'headersHelper', 'oauth'].includes(k))));
    save();
    return 0;
  }
  return 1;
}
if (require.main === module) process.exit(run(process.argv.slice(2)));
else if (path.basename(process.argv[1] || '') === 'mcp') process.exit(run(['mcp', ...process.argv.slice(2)]));
`;
function stateFake() {
  const cjs = join(root, 'fake-claude-state.cjs');
  const sh = join(root, 'fake-claude-state.sh');
  if (!existsSync(cjs)) {
    writeFileSync(cjs, STATE_FAKE);
    writeFileSync(sh, `#!/usr/bin/env bash\nexec node "${posix(cjs)}" "$@"\n`, { mode: 0o755 });
  }
  return { cjs, sh };
}
/** 따옴표 · 역슬래시(끝에도) · 공백 · 한글 — 명령 줄을 지나며 깨지기 쉬운 것 */
const HDR = { Authorization: 'Bearer a b', 'X-Q': 'he said "hi" c:\\dir\\', 'X-K': '한글 값' };
const OAUTH = { clientId: 'cid', callbackPort: 8123 };
const OTHER = { command: 'x', args: ['y'] };
function homeEntry(name: string, entry: Record<string, unknown>) {
  const h = home(name);
  writeFileSync(join(h, '.claude.json'), json({ numStartups: 7, mcpServers: { 'mcp-agent-hub': entry, other: OTHER }, projects: {} }));
  return h;
}
const readCj = (h: string) => JSON.parse(readFileSync(join(h, '.claude.json'), 'utf8'));
const step4 = (out: string) => out.slice(out.indexOf('4) '), out.indexOf('5) '));
const baks = (h: string) => readdirSync(join(h, '.claude')).filter((f) => f.startsWith('mcp-user-'));
const calls = (h: string): string[][] =>
  existsSync(join(h, 'claude.log'))
    ? readFileSync(join(h, 'claude.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[])
    : [];

test('⑬ user 항목의 다른 칸을 옮긴다(B15-b) — add-json · 다시 읽어 칸마다 · 못 옮기면 원래 항목을 남기고 5 · 이미 그 주소면 안 건드린다', async () => {
  const sf = stateFake();
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR, oauth: OAUTH };
  const env = (h: string, more: Record<string, string> = {}) => ({ HUB_SETUP_CLAUDE: posix(sf.sh), FAKE_CJ: join(h, '.claude.json'), ...more });
  const lines: string[] = [];
  for (const tool of [PY, 'node']) {
    const h = homeEntry(`carry-${tool}`, old);
    const r = await run(h, env(h, { HUB_SETUP_JSON_TOOL: tool }));
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.match(step4(r.out), /✅ 다른 칸 그대로 옮김 — headers oauth/, tool);
    const cj = readCj(h);
    assert.deepEqual(cj.mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH }, `${tool} — 주소만 https · 다른 칸 그대로`);
    assert.equal(cj.numStartups, 7, '파일의 다른 칸 그대로');
    assert.deepEqual(cj.mcpServers.other, OTHER, '다른 항목 그대로');
    const c = calls(h);
    assert.deepEqual(c.map((x) => x[1]), ['remove', 'add-json'], `${tool} — add 로 주소만 다시 넣지 않았다`);
    assert.deepEqual(JSON.parse(c[1][5]), { type: 'http', url, headers: HDR, oauth: OAUTH }, `${tool} — 넘긴 JSON`);
    assert.deepEqual(baks(h), [], `${tool} — 다 옮겼으면 원래 항목 사본을 지운다(토큰이 있을 수 있다)`);
    lines.push(step4(r.out));
  }
  assert.equal(lines[1], lines[0], '파이썬 · node 같은 줄');

  // 모르는 칸 — CLI 가 버린다 → 그 칸만 알리고 5 · 원래 항목을 남긴다
  const hz = homeEntry('carry-unknown', { ...old, zz: 1 });
  const rz = await run(hz, env(hz));
  assert.equal(rz.code, 5, `${rz.out}\n${rz.err}`);
  assert.match(rz.err, /⚠️ 다른 칸 중 못 옮긴 것: zz — 원래 항목 .*\/\.claude\/mcp-user-mcp-agent-hub\.json\.bak-hubtls-\d{14}/);
  assert.deepEqual(readCj(hz).mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH });
  const bz = baks(hz);
  assert.equal(bz.length, 1, '원래 항목 사본 하나');
  assert.deepEqual(JSON.parse(readFileSync(join(hz, '.claude', bz[0]), 'utf8')), { ...old, zz: 1 }, '사본 = 원래 항목');

  // add-json 이 안 된다(remove 뒤라 항목이 없다) → ~/.claude.json 에 직접(11-18 2a-3 09 — 예전엔 주소만 넣고 5) · 다른 칸까지 · 사본은 지운다
  const hf = homeEntry('carry-fail', old);
  const rf = await run(hf, env(hf, { FAKE_FAIL_ADDJSON: '1' }));
  assert.equal(rf.code, 0, `${rf.out}\n${rf.err}`);
  assert.match(step4(rf.out), /✅ 다른 칸 그대로 옮김 — headers oauth\n {3}✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 가 그 항목을 못 넣음\)/);
  assert.deepEqual(calls(hf).map((x) => x[1]), ['remove', 'add-json'], '주소만 넣는 add 는 안 부른다');
  assert.deepEqual(readCj(hf).mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH }, '다른 칸까지');
  assert.deepEqual(readCj(hf).mcpServers.other, OTHER);
  assert.equal(readCj(hf).numStartups, 7);
  assert.deepEqual(baks(hf), [], '다 옮겼으면 원래 항목 사본을 지운다');

  // 이미 그 주소 — claude 를 안 부르고 파일도 그대로(다른 칸이 있어도)
  const hs = homeEntry('same', { type: 'http', url, headers: HDR });
  const bytes = readFileSync(join(hs, '.claude.json'), 'latin1');
  const rs = await run(hs, env(hs));
  assert.equal(rs.code, 0, `${rs.out}\n${rs.err}`);
  assert.match(step4(rs.out), /✅ 이미 이 주소다 — 그대로 둔다/);
  assert.deepEqual(calls(hs), [], 'claude 를 안 불렀다');
  assert.equal(readFileSync(join(hs, '.claude.json'), 'latin1'), bytes);

  // 다른 칸이 없는 옛 항목 — 예전 그대로(remove · add)
  const hp = home('plain-state');
  const rp = await run(hp, env(hp));
  assert.equal(rp.code, 0, `${rp.out}\n${rp.err}`);
  assert.deepEqual(calls(hp).map((x) => x[1]), ['remove', 'add']);
  assert.deepEqual(readCj(hp).mcpServers['mcp-agent-hub'], { type: 'http', url });
  assert.deepEqual(baks(hp), []);
});

/** 그 집에 남은 임시 파일(바꿔 넣기 전 · 짝짓기 확인용) */
const tmpLeft = (h: string) => readdirSync(h).filter((f) => f.includes('.tmp-hubtls') || f.includes('hubtls-probe'));

test('⑰ claude CLI 없이 ~/.claude.json 에 직접(2a-3 09) — 그 항목만 · 다른 칸 · 다른 서버 그대로 · 파이썬 · node 같은 바이트 · 못 쓰는 파일이면 5', async () => {
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR, oauth: OAUTH };
  const bytes: string[] = [];
  const lines: string[] = [];
  for (const tool of [PY, 'node']) {
    const h = homeEntry(`direct-${tool}`, old);
    const r = await run(h, { HUB_SETUP_CLAUDE: 'none', HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.match(step4(r.out), /✅ 다른 칸 그대로 옮김 — headers oauth\n {3}✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 없음\) — 그 항목만 · 다른 칸 · 다른 서버 그대로/);
    const cj = readCj(h);
    assert.deepEqual(cj.mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH }, `${tool} — 주소만 https · 다른 칸 그대로`);
    assert.deepEqual(cj.mcpServers.other, OTHER, '다른 서버 그대로');
    assert.equal(cj.numStartups, 7, '파일의 다른 칸 그대로');
    assert.deepEqual(cj.projects, {});
    assert.equal(existsSync(join(h, 'claude.log')), false, 'claude 를 안 불렀다');
    assert.deepEqual(baks(h), [], '다 옮겼으면 원래 항목 사본을 지운다');
    assert.deepEqual(tmpLeft(h), [], '임시 파일이 남지 않는다');
    bytes.push(readFileSync(join(h, '.claude.json'), 'utf8'));
    lines.push(step4(r.out));
  }
  assert.equal(bytes[1], bytes[0], '파이썬 · node 같은 바이트');
  assert.equal(lines[1], lines[0], '파이썬 · node 같은 줄');

  // 읽기 전용 ~/.claude.json — 쓸 길 없음 → 넣을 줄 + 5 · 파일 그대로
  const hr = homeEntry('direct-ro', old);
  const f = join(hr, '.claude.json');
  const before = readFileSync(f, 'latin1');
  chmodSync(f, 0o444);
  try {
    const r = await run(hr, { HUB_SETUP_CLAUDE: 'none' });
    assert.equal(r.code, 5, `${r.out}\n${r.err}`);
    assert.match(r.err, /⚠️ ~\/\.claude\.json 에 쓸 수 없다\(.*\) — 고친 뒤 다시 돌리거나 이 둘을:/);
    assert.match(r.err, /claude mcp remove -s user mcp-agent-hub/);
    assert.equal(readFileSync(f, 'latin1'), before, '파일 그대로');
    assert.deepEqual(tmpLeft(hr), []);
  } finally {
    chmodSync(f, 0o644);
  }
  if (process.platform !== 'win32') return;

  // PowerShell 판 — node 로 같은 일(같은 바이트)
  const hp = homeEntry('ps-direct', old);
  const rp = await runPs(hp, { HUB_SETUP_CLAUDE: 'none' });
  assert.equal(rp.code, 0, `${rp.out}\n${rp.err}`);
  assert.match(step4(rp.out), /✅ 다른 칸 그대로 옮김 — headers oauth\n {3}✅ ~\/\.claude\.json 에 직접 썼다\(claude CLI 없음\)/);
  assert.equal(readFileSync(join(hp, '.claude.json'), 'utf8'), bytes[0], 'ps1(node) = sh 와 같은 바이트');
  assert.deepEqual(baks(hp), []);
  assert.deepEqual(tmpLeft(hp), []);
  // node 도 없음(HUB_SETUP_NODE=none) → 넣을 줄 + 5
  const hq = homeEntry('ps-direct-nonode', old);
  const rq = await runPs(hq, { HUB_SETUP_CLAUDE: 'none', HUB_SETUP_NODE: 'none' });
  assert.equal(rq.code, 5, `${rq.out}\n${rq.err}`);
  assert.match(rq.err, /⚠️ claude CLI 를 못 찾았다\(node 도 없어 직접 쓰지도 못한다\)/);
});

test('⑱ claude CLI 찾기 차례(PATH 밖) — ~/.local/bin/claude 먼저 · 없으면 ~/.claude/remote/ccd-cli 가장 새 판 · 원격이면 끝 줄', async () => {
  const sf = stateFake();
  const fakeAt = (file: string, who: string) => {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, `#!/usr/bin/env bash\necho "${who}" >> "$FAKE_WHO"\nexec node "${posix(sf.cjs)}" "$@"\n`);
    chmodSync(file, 0o755);
  };
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR };
  const env = (h: string) => ({ HUB_SETUP_CLAUDE: '', PATH: pathNoClaude(), FAKE_CJ: join(h, '.claude.json'), FAKE_WHO: join(h, 'who.log') });
  // 원격 — 판 둘(2.1.9 · 2.1.10 — 글자 차례면 2.1.9 가 뒤) · 판이 폴더인 꼴(그 안의 claude)도
  const h = homeEntry('find-remote', old);
  fakeAt(join(h, '.claude', 'remote', 'ccd-cli', '2.1.9'), '2.1.9');
  fakeAt(join(h, '.claude', 'remote', 'ccd-cli', '2.1.10', 'claude'), '2.1.10');
  const r = await run(h, env(h));
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(step4(r.out), /ℹ️ claude CLI = .*\/\.claude\/remote\/ccd-cli\/2\.1\.10\/claude\(PATH 밖에서 찾음\)/);
  assert.deepEqual(readFileSync(join(h, 'who.log'), 'utf8').trim().split('\n'), ['2.1.10', '2.1.10'], '가장 새 판으로 remove · add-json');
  assert.match(step4(r.out), /✅ 다른 칸 그대로 옮김 — headers/);
  assert.deepEqual(relays(r.out), [endLine(HOW.all)], '끝 줄 하나(시험은 Claude Code 밖 = 넷 다 — 원격 칸 포함 · 09 의 원격 끝 줄은 이 줄로 합쳤다)');
  // ~/.local/bin/claude 가 있으면 그것 먼저(원격 판보다)
  const h2 = homeEntry('find-local', old);
  fakeAt(join(h2, '.local', 'bin', 'claude'), 'local-bin');
  fakeAt(join(h2, '.claude', 'remote', 'ccd-cli', '2.1.10'), '2.1.10');
  const r2 = await run(h2, env(h2));
  assert.equal(r2.code, 0, `${r2.out}\n${r2.err}`);
  assert.match(step4(r2.out), /ℹ️ claude CLI = .*\/\.local\/bin\/claude\(PATH 밖에서 찾음\)/);
  assert.deepEqual([...new Set(readFileSync(join(h2, 'who.log'), 'utf8').trim().split('\n'))], ['local-bin']);
  // PATH 밖에서 찾지 않았으면 그 줄이 없다
  const h3 = home('find-none');
  const r3 = await run(h3, { HUB_SETUP_CLAUDE: posix(fake) });
  assert.equal(r3.code, 0, `${r3.out}\n${r3.err}`);
  assert.doesNotMatch(r3.out, /PATH 밖에서 찾음|ccd-cli/);
});

test('⑲ 끝 줄 = 사람에게 전할 한 줄(2a-3 10) — 다시 시작하는 법은 부른 Claude Code 로 · 모르면 넷 다 · 정확히 한 번 · PowerShell 같은 글', async () => {
  const remoteExec = join(root, 'u', '.claude', 'remote', 'ccd-cli', '2.1.10', 'claude'); // Windows 면 역슬래시 — 스크립트가 / 로 맞춘다
  const cases: [string, Record<string, string>, string][] = [
    ['all', {}, HOW.all],
    ['cli', { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli' }, HOW.cli],
    ['vscode', { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'claude-vscode' }, HOW.vscode],
    ['desktop', { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' }, HOW.desktop],
    ['remote', { CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_EXECPATH: remoteExec }, HOW.remote],
    ['not-agent', { CLAUDE_CODE_ENTRYPOINT: 'cli' }, HOW.all], // CLAUDECODE 가 없으면 Claude Code 밖으로 본다
  ];
  for (const [name, env, how] of cases) {
    const r = await run(home(`end-${name}`), env);
    assert.equal(r.code, 0, `${name}\n${r.out}\n${r.err}`);
    assert.deepEqual(relays(r.out), [endLine(how)], name);
    assert.equal(r.out.trimEnd().split('\n').pop(), endLine(how), `${name} — 맨 끝 줄`);
  }
  if (process.platform !== 'win32') return;
  for (const [name, env, how] of [cases[0], cases[3], cases[4]]) {
    const r = await runPs(home(`ps-end-${name}`), env);
    assert.equal(r.code, 0, `ps ${name}\n${r.out}\n${r.err}`);
    assert.deepEqual(relays(r.out), [endLine(how)], `ps ${name} — sh 와 같은 글`);
  }
});

test('⑧ 파이썬 · node 가 같은 줄을 내고 데스크톱 설정을 같은 바이트로 고친다', async () => {
  const fa = leftovers('par-py');
  const fb = leftovers('par-node');
  const a = await run(fa.h, { HUB_SETUP_JSON_TOOL: PY });
  const b = await run(fb.h, { HUB_SETUP_JSON_TOOL: 'node' });
  const norm = (o: string) => o.replaceAll('par-py', 'X').replaceAll('par-node', 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T');
  assert.equal(a.code, 5, a.out + a.err);
  assert.equal(b.code, 5, b.out + b.err);
  assert.equal(norm(step5(b.out)), norm(step5(a.out)));
  for (const k of ['d1', 'd2'] as const) assert.equal(norm(readFileSync(fb[k], 'utf8')), norm(readFileSync(fa[k], 'utf8')), k);
});

test('⑨ --check — 끝난 머신 0 · 할 일 남은 머신 5 · 둘 다 아무것도 안 쓴다 · claude 를 안 부른다', async () => {
  // 끝난 머신: 인증서 · settings env · user 범위 https · 데스크톱 https + CA
  const h = home('chk-ok');
  const pem = join(h, '.claude', 'mcphub-ca.pem');
  writeFileSync(pem, tls.ca);
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: { NODE_EXTRA_CA_CERTS: posix(pem) } }));
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` } } }));
  const d = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(d, '..'), { recursive: true });
  writeFileSync(
    d,
    json({ mcpServers: { 'mcp-agent-hub': { command: 'npx', args: ['mcp-remote', `https://127.0.0.1:${MPORT}/mcp`], env: { NODE_EXTRA_CA_CERTS: posix(pem) } } } }),
  );
  const before = snapshot(h);
  const ok = await run(h, {}, ['--check']);
  assert.equal(ok.code, 0, `${ok.out}\n${ok.err}`);
  assert.match(ok.out, /✅ 이 머신의 허브 HTTPS 설정 끝 — 아무것도 안 바꿨다/);
  assert.match(ok.out, /4\) [^\n]*\n {3}✅ https:\/\/127\.0\.0\.1:\d+\/mcp/);
  assert.ok(tlsPaths.includes('GET /') && !tlsPaths.some((p) => p.includes('/mcp')), `https 찔러 보기는 경로 없이: ${tlsPaths.join(', ')}`);
  assert.match(step5(ok.out), /✅ 데스크톱 앱 설정 · mcp-agent-hub/);
  assert.deepEqual(snapshot(h), before, '아무것도 안 썼다');

  // 할 일 남은 머신: 인증서 없음 · settings env 없음 · user 옛 주소 · 옛 주소 여럿
  const f = leftovers('chk-left');
  const before2 = snapshot(f.h);
  const r = await run(f.h, {}, ['--check']);
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  assert.match(r.out, /2\) [^\n]*\n {3}⚠️ 없거나 이 허브 CA 가 아니다/);
  assert.match(r.out, /3\) [^\n]*\n {3}⚠️ 없거나 이 허브 CA 가 아니다/);
  assert.match(r.out, /⚠️ user 범위 mcp-agent-hub 이 이 허브의 https 주소가 아니다/);
  assert.match(step5(r.out), /⚠️ 데스크톱 앱 설정 .* · mcp-agent-hub · .* — 옛 주소 → 고칠 것/);
  assert.match(r.err, /할 일이 남았다/);
  assert.deepEqual(snapshot(f.h), before2, '아무것도 안 썼다(백업도 · 인증서도)');
});

const WIN = process.platform !== 'win32';
let ps1 = '';
/** 받은 ps1(옛 http 주소로 · BOM 그대로)과 가짜 claude.cmd — 한 번만 */
async function getPs1() {
  if (ps1) return ps1;
  const res = await fetch(`http://127.0.0.1:${PORT}/scripts/setup-hub-tls.ps1`);
  assert.equal(res.status, 200);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM(PowerShell 5.1 이 한글을 깨지 않게)');
  const p = join(root, 'setup-hub-tls.ps1');
  writeFileSync(p, bytes);
  writeFileSync(join(root, 'fake-claude.cmd'), '@echo %*>>"%FAKE_LOG%"\r\n');
  ps1 = p;
  return p;
}
async function runPs(h: string, env: Record<string, string> = {}, args: string[] = [], other?: string) {
  const file = other ?? (await getPs1());
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], {
      cwd: h,
      env: {
        ...baseEnv(env),
        HUB: '',
        HUB_SETUP_HOME: h,
        HUB_MCP_PORT: String(MPORT), // ⛔ 기본 4000 = 이 PC 의 라이브 허브 — 시험 MCP 포트만 찌른다
        // ⛔ 데스크톱 자리도 가짜로
        APPDATA: join(h, 'AppData', 'Roaming'),
        LOCALAPPDATA: join(h, 'AppData', 'Local'),
        HUB_SETUP_CLAUDE: join(root, 'fake-claude.cmd'),
        FAKE_LOG: join(h, 'claude.log'),
        ...env,
      },
    });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c: string) => (out += c));
    p.stderr.on('data', (c: string) => (err += c));
    const k = setTimeout(() => p.kill(), 120_000);
    p.on('close', (code) => {
      clearTimeout(k);
      resolve({ code, out: out.replace(/\r\n/g, '\n'), err: err.replace(/\r\n/g, '\n') });
    });
  });
}

test('⑥ Windows PowerShell 판 — BOM · 끝까지 0 · settings 는 BOM 없이 · 지문 다름 4', { skip: WIN }, async () => {
  const h = home('ps');
  const r = await runPs(h);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.ok(r.out.includes(`허브 CA 지문(SHA-256): ${tls.fingerprint256}`), r.out);
  assert.match(step5(r.out), /쓰이는 옛 주소 없음/);
  const raw = readFileSync(join(h, '.claude', 'settings.json'));
  assert.equal(raw[0], '{'.charCodeAt(0), 'settings.json 에 BOM 이 없다(Claude Code 가 읽게)');
  const s = JSON.parse(raw.toString('utf8'));
  assert.equal(s.model, 'x');
  assert.equal(s.env.FOO, '한글 값');
  assert.match(s.env.NODE_EXTRA_CA_CERTS, /\/\.claude\/mcphub-ca\.pem$/);
  assert.equal(readFileSync(join(h, '.claude', 'mcphub-ca.pem'), 'utf8').replace(/\r\n/g, '\n'), tls.ca.toString().replace(/\r\n/g, '\n'));
  const log = readFileSync(join(h, 'claude.log'), 'utf8');
  assert.match(log, /mcp remove -s user mcp-agent-hub/);
  assert.ok(log.includes(`mcp add -s user --transport http mcp-agent-hub https://127.0.0.1:${MPORT}/mcp`), log);
  const bad = await runPs(home('ps-fp'), { HUB_EXPECT_FP: '00:11' });
  assert.equal(bad.code, 4, `${bad.out}\n${bad.err}`);
  // 기본값도 대조한다(B15) — 허브가 알린 지문만 바꾼 사본(BOM 그대로)
  const swapped = join(root, 'setup-hub-tls-other-fp.ps1');
  writeFileSync(swapped, announcedOther(readFileSync(await getPs1(), 'utf8')));
  const h2 = home('ps-fp-default');
  const bad2 = await runPs(h2, {}, [], swapped);
  assert.equal(bad2.code, 4, `${bad2.out}\n${bad2.err}`);
  assert.match(bad2.err, /지문이 허브가 알린 값과 다르다/);
  assert.equal(existsSync(join(h2, '.claude', 'mcphub-ca.pem')), false);
});

test('⑪ PowerShell 판 — 남은 옛 주소 · bash 판과 같은 줄 · 데스크톱 고침(node · 같은 바이트 / 내장 · 같은 뜻) · -Check', { skip: WIN }, async () => {
  const norm = (o: string) => o.replace(/ps-left|sh-left/g, 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T');
  // bash(node) 와 PowerShell(node 로 고침) — 같은 모양의 머신
  const fs = leftovers('sh-left');
  const fp = leftovers('ps-left');
  const before = snapshot(fp.h);
  const a = await run(fs.h, { HUB_SETUP_JSON_TOOL: 'node' });
  const b = await runPs(fp.h);
  assert.equal(a.code, 5, a.out + a.err);
  assert.equal(b.code, 5, b.out + b.err);
  assert.match(b.err, /설정을 다 쓰지 못했다 — .* Claude Code 와 데스크톱 앱\(트레이에서 완전히 종료\)을 다시 시작한다/, 'ps1 도 5 로 끝날 때 데스크톱 앱 재시작을 말한다');
  assert.equal(norm(step5(b.out)), norm(step5(a.out)), '5) 의 줄이 bash 판과 같다');
  for (const k of ['d1', 'd2'] as const) assert.equal(norm(readFileSync(fp[k], 'utf8')), norm(readFileSync(fs[k], 'utf8')), `${k} 같은 바이트`);
  const after = snapshot(fp.h);
  for (const p of [join(fp.p1, '.mcp.json'), join(fp.p2, '.mcp.json'), join(fp.p3, '.mcp.json'), join(fp.h, '.claude.json')]) {
    assert.equal(after.get(p), before.get(p), `${p} 를 바꿨다`);
  }
  assert.ok(!readdirSync(join(fp.d1, '..')).some((x) => x.endsWith('.tmp-hubtls')), '임시 파일이 남지 않는다');

  // node 가 없는 머신 — PowerShell 내장으로(모양은 바뀌어도 뜻은 같다)
  const fn = leftovers('ps-nonode');
  const c = await runPs(fn.h, { HUB_SETUP_NODE: 'none' });
  assert.equal(c.code, 5, c.out + c.err);
  const pem = posix(join(fn.h, '.claude', 'mcphub-ca.pem'));
  assert.deepEqual(JSON.parse(readFileSync(fn.d1, 'utf8')), {
    mcpServers: {
      'mcp-agent-hub': { command: 'cmd', args: ['/c', 'npx', '-y', 'mcp-remote', `https://127.0.0.1:${MPORT}/mcp`], env: { NODE_EXTRA_CA_CERTS: pem } },
      other: { command: 'node', args: ['x.js'] },
    },
    coworkUserFilesPath: 'C:\\Users\\x\\파일',
    preferences: { menuBarEnabled: false },
  });
  assert.equal(readFileSync(fn.d1)[0], '{'.charCodeAt(0), 'BOM 없이');

  // -Check — 할 일 남은 머신 5 · 아무것도 안 쓴다
  const fc = leftovers('ps-chk');
  const beforeC = snapshot(fc.h);
  const d = await runPs(fc.h, {}, ['-Check']);
  assert.equal(d.code, 5, d.out + d.err);
  assert.match(step5(d.out), /⚠️ 데스크톱 앱 설정 .* — 옛 주소 → 고칠 것/);
  assert.deepEqual(snapshot(fc.h), beforeC, '-Check 는 아무것도 안 쓴다');
  // 고친 머신(위 ps-left 는 데스크톱 · settings · 인증서까지 됐다 — user 범위는 가짜 claude 라 그대로)를 -Check → 남은 것만 ⚠️
  const e = await runPs(fp.h, {}, ['-Check']);
  assert.equal(e.code, 5, e.out + e.err);
  assert.match(e.out, /2\) [^\n]*\n {3}✅ 있다/);
  assert.match(e.out, /3\) [^\n]*\n {3}✅ /);
  assert.match(step5(e.out), /✅ 데스크톱 앱 설정 · mcp-agent-hub/);
  assert.ok(!tlsPaths.some((p) => p.includes('/mcp')), `ps1 의 https 찔러 보기도 경로 없이: ${tlsPaths.join(', ')}`);
});

test('⑭ PowerShell 판 — 다른 칸 옮기기(B15-b) · .exe 면 명령 줄을 직접 만들어 add-json · .cmd 면 주소만 + 알림 · 이미 그 주소면 안 건드린다', { skip: WIN }, async () => {
  const sf = stateFake();
  // node 복사본 = 인자를 C 런타임 규칙으로 푸는 진짜 .exe(Program Files 의 node 는 하드링크가 막힌다 — 10-22 EPERM)
  const exe = join(root, 'fake-claude.exe');
  if (!existsSync(exe)) copyFileSync(process.execPath, exe);
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const old = { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR, oauth: OAUTH };
  const exeEnv = (h: string) => ({
    HUB_SETUP_CLAUDE: exe,
    FAKE_CJ: join(h, '.claude.json'),
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(sf.cjs)}"`.trim(),
  });

  const h = homeEntry('ps-carry', old);
  const r = await runPs(h, exeEnv(h));
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(step4(r.out), /✅ 다른 칸 그대로 옮김 — headers oauth/);
  assert.deepEqual(readCj(h).mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH }, '따옴표 · 끝 역슬래시 · 공백 · 한글이 명령 줄을 지나 그대로');
  assert.deepEqual(readCj(h).mcpServers.other, OTHER);
  const c = calls(h);
  assert.deepEqual(c.map((x) => x[1]), ['remove', 'add-json']);
  assert.deepEqual(JSON.parse(c[1][5]), { type: 'http', url, headers: HDR, oauth: OAUTH }, '받은 인자 = 넣을 JSON');
  assert.deepEqual(baks(h), []);

  // 모르는 칸 — 다시 읽어 칸마다 견준다(가짜는 칸 순서를 바꿔 쓴다 — 순서로는 안 가른다)
  const hz = homeEntry('ps-unknown', { ...old, zz: 1 });
  const rz = await runPs(hz, exeEnv(hz));
  assert.equal(rz.code, 5, `${rz.out}\n${rz.err}`);
  assert.match(rz.err, /⚠️ 다른 칸 중 못 옮긴 것: zz — 원래 항목 .*\/\.claude\/mcp-user-mcp-agent-hub\.json\.bak-hubtls-\d{14}/);
  const bz = baks(hz);
  assert.equal(bz.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(hz, '.claude', bz[0]), 'utf8')), { ...old, zz: 1 }, '사본 = 원래 항목');

  // .cmd — cmd.exe 가 인자 속 & 등을 명령으로 읽을 수 있어 add-json 을 안 넘긴다 → 주소만 · 못 옮긴 칸을 알리고 5
  const cmd = join(root, 'fake-claude-state.cmd');
  writeFileSync(cmd, `@node "${sf.cjs}" %*\r\n`);
  const hc = homeEntry('ps-cmd', old);
  const rc = await runPs(hc, { HUB_SETUP_CLAUDE: cmd, FAKE_CJ: join(hc, '.claude.json') });
  assert.equal(rc.code, 5, `${rc.out}\n${rc.err}`);
  assert.match(rc.err, /⚠️ claude 가 \.exe 가 아니라\(.*\) 그 항목의 다른 칸\(headers oauth\)을 못 옮겼다/);
  assert.deepEqual(calls(hc).map((x) => x[1]), ['remove', 'add']);
  assert.deepEqual(readCj(hc).mcpServers['mcp-agent-hub'], { type: 'http', url });
  const bc = baks(hc);
  assert.equal(bc.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(hc, '.claude', bc[0]), 'utf8')), old);

  // 이미 그 주소 — claude 를 안 부르고 파일도 그대로
  const hs = homeEntry('ps-same', { type: 'http', url, headers: HDR });
  const bytes = readFileSync(join(hs, '.claude.json'), 'latin1');
  const rs = await runPs(hs, exeEnv(hs));
  assert.equal(rs.code, 0, `${rs.out}\n${rs.err}`);
  assert.match(step4(rs.out), /✅ 이미 이 주소다 — 그대로 둔다/);
  assert.deepEqual(calls(hs), []);
  assert.equal(readFileSync(join(hs, '.claude.json'), 'latin1'), bytes);
});

// ⑮ · ⑯ 있던 NODE_EXTRA_CA_CERTS 는 덮지 않는다(11-13 리포트 #2211 하 8.6) — 이 env 는 파일 하나만 받아 덮으면 그 머신의 다른 CA(사내
//   프록시 등)를 잃는다. 다른 파일 = 그대로 두고 ⚠️ + 5(잇는 명령) · 데스크톱 항목도 그 항목은 건드리지 않는다 · 허브 CA 가 든 묶음 파일 = 끝.
/** 다른 CA(사내 CA 흉내 — 시험 허브의 서버 인증서)를 settings 와 데스크톱 옛 항목이 쥔 머신 */
function foreignCa(name: string) {
  const h = home(name);
  const other = join(h, 'corp-ca.pem');
  writeFileSync(other, tls.cert);
  writeFileSync(join(h, '.claude', 'settings.json'), json({ model: 'x', env: { FOO: '한글 값', NODE_EXTRA_CA_CERTS: posix(other) } }));
  const d = join(h, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  mkdirSync(join(d, '..'), { recursive: true });
  const desk = {
    mcpServers: {
      hubcorp: { command: 'npx', args: ['mcp-remote', `http://127.0.0.1:${MPORT}/mcp`, '--allow-http'], env: { NODE_EXTRA_CA_CERTS: posix(other) } },
      hubplain: { command: 'npx', args: ['mcp-remote', `http://localhost:${MPORT}/mcp`, '--allow-http'] },
    },
  };
  writeFileSync(d, json(desk));
  return { h, other, d, desk };
}
/** 허브 CA 가 든 묶음(다른 CA + 허브 CA)으로 끝낸 머신 — user 항목 https · 데스크톱 https + 묶음 */
function bundled(h: string, other: string, d: string) {
  const bundle = join(h, '.claude', 'mcphub-ca-bundle.pem');
  writeFileSync(bundle, `${readFileSync(other, 'utf8')}\n${tls.ca.toString()}`);
  writeFileSync(join(h, '.claude', 'settings.json'), json({ env: { NODE_EXTRA_CA_CERTS: posix(bundle) } }));
  writeFileSync(join(h, '.claude.json'), json({ mcpServers: { 'mcp-agent-hub': { type: 'http', url: `https://127.0.0.1:${MPORT}/mcp` } } }));
  writeFileSync(d, json({ mcpServers: { hubcorp: { command: 'npx', args: ['mcp-remote', `https://127.0.0.1:${MPORT}/mcp`], env: { NODE_EXTRA_CA_CERTS: posix(bundle) } } } }));
  return bundle;
}

test('⑮ 있던 NODE_EXTRA_CA_CERTS 를 덮지 않는다 — 다른 파일 = 그대로 + ⚠️ + 5 · 데스크톱 그 항목 그대로 · 허브 CA 가 든 묶음 = 끝(--check 0) · 파이썬 · node 같은 줄', async () => {
  const steps: string[] = [];
  for (const tool of [PY, 'node']) {
    const { h, other, d, desk } = foreignCa(`keepca-${tool}`);
    const r = await run(h, { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 5, `${tool}\n${r.out}\n${r.err}`);
    const s = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
    assert.equal(s.env.NODE_EXTRA_CA_CERTS, posix(other), `${tool}: 있던 값 그대로`);
    assert.equal(s.env.FOO, '한글 값');
    assert.match(r.err, /이미 다른 인증서 파일이 있다\(지금: .*corp-ca\.pem\) — 덮지 않았다/);
    assert.match(r.err, /mcphub-ca-bundle\.pem/, '잇는 명령을 알린다');
    const after = JSON.parse(readFileSync(d, 'utf8'));
    assert.deepEqual(after.mcpServers.hubcorp, desk.mcpServers.hubcorp, `${tool}: 다른 CA 를 쥔 데스크톱 항목은 그대로`);
    assert.equal(after.mcpServers.hubplain.env.NODE_EXTRA_CA_CERTS, posix(join(h, '.claude', 'mcphub-ca.pem')), `${tool}: CA 없던 항목은 예전처럼 고친다`);
    assert.match(step5(r.out), /⚠️ 데스크톱 앱 설정 .* · 항목 hubcorp — env 의 NODE_EXTRA_CA_CERTS 가 이미 다른 인증서 파일이라 그 항목은 건드리지 않았다/);
    assert.match(step5(r.out), /✅ 데스크톱 앱 설정 고침 — .* · 항목 hubplain · 백업/);
    steps.push(step5(r.out).replaceAll(`keepca-${tool}`, 'X').replace(/bak-hubtls-\d{14}/g, 'bak-hubtls-T'));
    // 묶음으로 끝낸 머신 — --check 0(첫 장이 다른 CA 여도 허브 CA 가 들었으면) · 다시 돌려도 그대로
    const bundle = bundled(h, other, d);
    const c = await run(h, { HUB_SETUP_JSON_TOOL: tool }, ['--check']);
    assert.equal(c.code, 0, `${tool} --check\n${c.out}\n${c.err}`);
    assert.ok(c.out.includes(`✅ ${posix(bundle)}`), c.out);
    const again = await run(h, { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(again.code, 0, `${tool} 다시\n${again.out}\n${again.err}`);
    assert.ok(again.out.includes(`✅ 이미 이 허브 CA 가 든 파일이다 — 그대로 둔다: ${posix(bundle)}`), again.out);
    assert.equal(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).env.NODE_EXTRA_CA_CERTS, posix(bundle));
  }
  assert.equal(steps[1], steps[0], '파이썬 · node 같은 줄');
});

test('⑯ PowerShell 판 — 있던 NODE_EXTRA_CA_CERTS 를 덮지 않는다(node · 내장 같은 뜻) · 묶음 = -Check 0 · 다시 = 그대로', { skip: WIN }, async () => {
  for (const node of ['', 'none']) {
    const { h, other, d, desk } = foreignCa(`ps-keepca${node ? '-builtin' : ''}`);
    const r = await runPs(h, node ? { HUB_SETUP_NODE: node } : {});
    assert.equal(r.code, 5, `${node}\n${r.out}\n${r.err}`);
    const s = JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
    assert.equal(s.env.NODE_EXTRA_CA_CERTS, posix(other), `${node}: 있던 값 그대로`);
    assert.match(r.err, /이미 다른 인증서 파일이 있다\(지금: .*corp-ca\.pem\) — 덮지 않았다/);
    const after = JSON.parse(readFileSync(d, 'utf8'));
    assert.deepEqual(after.mcpServers.hubcorp, desk.mcpServers.hubcorp, `${node}: 다른 CA 를 쥔 데스크톱 항목은 그대로`);
    assert.match(after.mcpServers.hubplain.env.NODE_EXTRA_CA_CERTS, /\/\.claude\/mcphub-ca\.pem$/, `${node}: CA 없던 항목은 예전처럼`);
    assert.match(step5(r.out), /⚠️ 데스크톱 앱 설정 .* · 항목 hubcorp — env 의 NODE_EXTRA_CA_CERTS 가 이미 다른 인증서 파일이라 그 항목은 건드리지 않았다/);
    const bundle = bundled(h, other, d);
    const c = await runPs(h, node ? { HUB_SETUP_NODE: node } : {}, ['-Check']);
    assert.equal(c.code, 0, `${node} -Check\n${c.out}\n${c.err}`);
    const again = await runPs(h, node ? { HUB_SETUP_NODE: node } : {});
    assert.equal(again.code, 0, `${node} 다시\n${again.out}\n${again.err}`);
    assert.ok(again.out.includes('✅ 이미 이 허브 CA 가 든 파일이다 — 그대로 둔다'), again.out);
    assert.equal(JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8')).env.NODE_EXTRA_CA_CERTS, posix(bundle));
  }
});

// ── bundle 4 (client scripts) — M12 · M13 · C2-7 · C2-11 ──────────────────────────────────────────────

test('⑳ python3 · node 없이 claude CLI 만 — 있던 항목은 지우지 않는다(다른 칸이 사라지지 않게 · 넣을 명령 + 5) · 없으면 add 만 · 이미 그 주소면 그대로 · 머리 값은 찍지 않는다', async () => {
  const sf = stateFake();
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const env = (h: string) => ({ HUB_SETUP_CLAUDE: posix(sf.sh), FAKE_CJ: join(h, '.claude.json'), HUB_SETUP_JSON_TOOL: 'none' });
  const cli = (h: string) => calls(h).map((x) => x[1]).filter((c) => c !== 'list');
  // an old-address entry with headers · oauth → left as is (remove + add would drop them without a copy)
  const h = homeEntry('nojson-keep', { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR, oauth: OAUTH });
  const before = readFileSync(join(h, '.claude.json'), 'utf8');
  const r = await run(h, env(h));
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  assert.equal(readFileSync(join(h, '.claude.json'), 'utf8'), before, '항목 · 파일 그대로');
  assert.deepEqual(cli(h), ['get'], '보기만 — remove · add 없음');
  assert.match(r.err, /⚠️ 이미 있는 항목 mcp-agent-hub 을 그대로 뒀다 — python3 · node 가 없어/);
  assert.ok(r.err.includes(`claude mcp add -s user --transport http mcp-agent-hub ${url}`), r.err);
  for (const v of ['Bearer a b', 'he said']) assert.ok(!(r.out + r.err).includes(v), `머리 값(${v})을 찍지 않는다`);
  // no entry → add only
  const h2 = home('nojson-new');
  writeFileSync(join(h2, '.claude.json'), json({ numStartups: 7, mcpServers: { other: OTHER } }));
  await run(h2, env(h2));
  assert.deepEqual(cli(h2), ['get', 'add']);
  assert.deepEqual(readCj(h2).mcpServers, { other: OTHER, 'mcp-agent-hub': { type: 'http', url } });
  // already this address (user scope) → left as is
  const h3 = homeEntry('nojson-same', { type: 'http', url, headers: HDR });
  const r3 = await run(h3, env(h3));
  assert.deepEqual(cli(h3), ['get']);
  assert.match(step4(r3.out), /✅ 이미 이 주소다 — 그대로 둔다/);
});

test('㉑ settings.json 에 UTF-8 BOM 이 있어도 합친다(파이썬 · node — 전엔 sh 만 "못 합쳤다")', async () => {
  for (const tool of [PY, 'node']) {
    const h = home(`bom-${tool}`);
    const p = join(h, '.claude', 'settings.json');
    writeFileSync(p, '\uFEFF' + json({ model: 'x', env: { FOO: '한글 값' } }));
    const r = await run(h, { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.doesNotMatch(r.err, /못 합쳤다/, tool);
    const s = JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    assert.equal(s.env.FOO, '한글 값', tool);
    assert.match(s.env.NODE_EXTRA_CA_CERTS, /\/\.claude\/mcphub-ca\.pem$/, tool);
  }
});

test('㉒ 손으로 넣을 add-json 줄에 머리 값을 찍지 않는다 — 그 JSON 은 나만 읽는 파일로 · 줄은 그 파일을 가리킨다(옛 고정 토큰)', async () => {
  // ~/.claude.json cannot be written → the by-hand lines; --oauth carries the other headers into the JSON to add
  const h = homeEntry('hand-json', { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR });
  const f = join(h, '.claude.json');
  chmodSync(f, 0o444);
  try {
    const r = await run(h, { HUB_SETUP_CLAUDE: 'none' }, ['--oauth']);
    assert.equal(r.code, 5, `${r.out}\n${r.err}`);
    for (const v of ['he said', 'Bearer a b']) assert.ok(!(r.out + r.err).includes(v), `머리 값(${v})을 찍지 않는다\n${r.err}`);
    const files = readdirSync(join(h, '.claude')).filter((x) => /^hubtls-add-json-mcp-agent-hub-\d{14}\.json$/.test(x));
    assert.equal(files.length, 1, readdirSync(join(h, '.claude')).join(' '));
    const want = join(h, '.claude', files[0]);
    assert.ok(r.err.includes(`claude mcp add-json -s user mcp-agent-hub '<${posix(want)} 의 JSON>'`), r.err);
    const j = JSON.parse(readFileSync(want, 'utf8'));
    assert.equal(j.url, `https://127.0.0.1:${MPORT}/mcp`);
    assert.equal(j.headers['X-Hub-Auth'], 'oauth');
    assert.equal(j.headers['X-Q'], HDR['X-Q'], '다른 머리는 그대로 옮긴다(파일 안에만)');
    if (process.platform !== 'win32') assert.equal(statSync(want).mode & 0o777, 0o600, '나만 읽는다');
  } finally {
    chmodSync(f, 0o644);
  }
});

test('㉓ 데스크톱 설정을 고칠 때 파일의 권한을 지키고 링크는 그 대상을 고친다(파이썬 · node)', { skip: process.platform === 'win32' }, async () => {
  for (const tool of [PY, 'node']) {
    const h = home(`desk-keep-${tool}`);
    const real = join(h, 'dotfiles', 'claude_desktop_config.json');
    const link = join(h, '.config', 'Claude', 'claude_desktop_config.json');
    mkdirSync(join(real, '..'), { recursive: true });
    mkdirSync(join(link, '..'), { recursive: true });
    writeFileSync(real, json({ mcpServers: { hub: { command: 'npx', args: ['-y', 'mcp-remote', `http://127.0.0.1:${MPORT}/mcp`, '--allow-http'] } } }));
    chmodSync(real, 0o600);
    symlinkSync(real, link);
    const r = await run(h, { HUB_SETUP_JSON_TOOL: tool });
    assert.equal(r.code, 0, `${tool}\n${r.out}\n${r.err}`);
    assert.ok(lstatSync(link).isSymbolicLink(), `${tool}: 링크 그대로`);
    assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')).mcpServers.hub.args, ['-y', 'mcp-remote', `https://127.0.0.1:${MPORT}/mcp`], `${tool}: 대상을 고쳤다`);
    assert.equal(statSync(real).mode & 0o777, 0o600, `${tool}: 권한 그대로`);
  }
});

/** Functions cut out of the ps1 (to run one rule on its own — the whole script needs a hub) */
function psFunctions(names: string[]) {
  const src = readFileSync(join(process.cwd(), 'src', 'agent-scripts', 'setup-hub-tls.ps1'), 'utf8');
  return names
    .map((n) => {
      // a one-line function first (its line ends in "}"), else up to the first "}" at the start of a line
      const m = new RegExp(`^function ${n}\\b[^\\n]*\\}[ \\t]*$`, 'm').exec(src) ?? new RegExp(`^function ${n}\\b[\\s\\S]*?^\\}`, 'm').exec(src);
      assert.ok(m, `ps1 has no function ${n}`);
      return m[0];
    })
    .join('\n');
}
let psCodeN = 0;
/** Runs a snippet as a .ps1 file (UTF-8 BOM — Windows PowerShell 5.1 reads Hangul right) */
function runPsCode(code: string) {
  const f = join(root, `ps-code-${++psCodeN}.ps1`);
  writeFileSync(f, '\uFEFF[Console]::OutputEncoding = [Text.Encoding]::UTF8\n' + code); // as the script's Main does
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { encoding: 'utf8' });
  return { code: r.status, out: (r.stdout ?? '').replace(/\r\n/g, '\n'), err: (r.stderr ?? '').replace(/\r\n/g, '\n') };
}

test('㉔ PowerShell 판 — HasCa 는 넣을 묶음의 장마다(첫 장만 아님 · sh has_ca 와 같은 뜻) · HandJson 은 머리 값을 찍지 않는다', { skip: WIN }, () => {
  const d = mkdtempSync(join(root, 'ps-fn-'));
  const cert = (b: string) => `-----BEGIN CERTIFICATE-----\n${b}\n-----END CERTIFICATE-----\n`;
  const [A, B2] = ['QUFBQUFBQUFBQUFBQUFBQQ==', 'QkJCQkJCQkJCQkJCQkJCQg=='];
  writeFileSync(join(d, 'a.pem'), cert(A));
  writeFileSync(join(d, 'ab.pem'), cert(A) + cert(B2));
  writeFileSync(join(d, 'corp-a.pem'), cert('Q09SUA==') + cert(A));
  const q = (p: string) => `'${p.replace(/'/g, "''")}'`;
  const has = runPsCode(
    `${psFunctions(['PemBodies', 'HasCa'])}\n` +
      `"$(HasCa ${q(join(d, 'corp-a.pem'))} ${q(join(d, 'ab.pem'))}) $(HasCa ${q(join(d, 'corp-a.pem'))} ${q(join(d, 'a.pem'))}) $(HasCa ${q(join(d, 'ab.pem'))} ${q(join(d, 'ab.pem'))})"`,
  );
  assert.equal(has.out.trim(), 'False True True', `A 만 든 파일에 A+B 묶음은 없다 · A 는 있다 · 같은 묶음은 있다\n${has.err}`);
  const hand = runPsCode(
    `$MsgLang = 'ko'; $Dir = ${q(d)}; $Name = 'mcp-agent-hub'; $McpUrl = 'https://127.0.0.1:1/mcp'\n${psFunctions(['Tx', 'Show', 'HandJson'])}\n` +
      `HandJson '{"type":"http","url":"https://127.0.0.1:1/mcp","headers":{"Authorization":"Bearer secret-x"}}'\nHandJson '{"type":"http","url":"https://127.0.0.1:1/mcp"}'`,
  );
  assert.ok(!(hand.out + hand.err).includes('secret-x'), `머리 값을 찍지 않는다\n${hand.err}`);
  const files = readdirSync(d).filter((x) => /^hubtls-add-json-mcp-agent-hub-\d{14}\.json$/.test(x));
  assert.equal(files.length, 1, readdirSync(d).join(' '));
  assert.ok(hand.err.includes(`'<${posix(join(d, files[0]))} 의 JSON>'`), hand.err);
  assert.ok(readFileSync(join(d, files[0]), 'utf8').includes('Bearer secret-x'), '값은 파일 안에만');
  assert.ok(hand.err.includes(`claude mcp add-json -s user mcp-agent-hub '{"type":"http","url":"https://127.0.0.1:1/mcp"}'`), '머리 없는 JSON 은 예전처럼 줄에');
});

test('㉕ PowerShell 판 — 허브에 못 닿으면 3(Windows PowerShell 5.1 에서 Stop 상태의 curl 오류 줄이 1 로 끝내지 않는다)', { skip: WIN }, async () => {
  const r = await runPs(home('ps-down'), { HUB: 'https://127.0.0.1:1' });
  assert.equal(r.code, 3, `${r.out}\n${r.err}`);
  assert.match(r.err, /허브에 못 닿았다/);
  assert.doesNotMatch(r.err, /NativeCommandError/);
});

test('㉖ bash 판 has_ca — 넣을 묶음의 장마다(여러 장이면 이어 붙인 본문은 파일에 없다 — 장 사이에 BEGIN · END 줄) · 한 장 · 없는 장', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'agent-scripts', 'setup-hub-tls.sh'), 'utf8');
  const cut = (n: string) => {
    const m = new RegExp(`^${n}\\(\\) \\{[^\\n]*\\}[ \\t]*$`, 'm').exec(src) ?? new RegExp(`^${n}\\(\\) \\{[\\s\\S]*?^\\}`, 'm').exec(src);
    assert.ok(m, `sh has no function ${n}`);
    return m[0];
  };
  const d = mkdtempSync(join(root, 'sh-fn-'));
  const cert = (b: string) => `-----BEGIN CERTIFICATE-----\n${b}\n-----END CERTIFICATE-----\n`;
  const [A, B2] = ['QUFBQUFBQUFBQUFBQUFBQQ==', 'QkJCQkJCQkJCQkJCQkJCQg=='];
  writeFileSync(join(d, 'a.pem'), cert(A));
  writeFileSync(join(d, 'ab.pem'), cert(A) + cert(B2));
  writeFileSync(join(d, 'corp-a.pem'), cert('Q09SUA==') + cert(A));
  writeFileSync(join(d, 'corp-ba.pem'), cert('Q09SUA==') + cert(B2) + cert(A).replace(/\n/g, '\r\n'));
  const p = (f: string) => posix(join(d, f));
  const code =
    `${cut('pem_bodies')}\n${cut('has_ca')}\n` +
    `for c in "corp-a.pem ab.pem" "corp-a.pem a.pem" "ab.pem ab.pem" "corp-ba.pem ab.pem" "a.pem none.pem"; do set -- $c; ` +
    `if has_ca "${posix(d)}/$1" "${posix(d)}/$2"; then printf 'T '; else printf 'F '; fi; done`;
  const r = spawnSync(BASH, ['-c', code], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), 'F T T T F', `${p('')}\n${r.stderr}`);
});

// Claude Code keeps one `projects` entry per spelling of a folder, so a folder opened as D:/x and as d:/x is there twice. That is valid
// JSON, but ConvertFrom-Json of Windows PowerShell 5.1 refuses an object with keys that differ only by case.
/** The same folder in two spellings (the drive letter's case) */
function twins(h: string): [string, string] {
  const p = posix(join(h, 'twin'));
  return [p[0].toUpperCase() + p.slice(1), p[0].toLowerCase() + p.slice(1)];
}

test('㉗ PowerShell version — folders that differ only by case: the entry keeps its other fields · -Check 0 · servers under both spellings are found', { skip: WIN }, async () => {
  const sf = stateFake();
  const exe = join(root, 'fake-claude.exe');
  if (!existsSync(exe)) copyFileSync(process.execPath, exe);
  const url = `https://127.0.0.1:${MPORT}/mcp`;
  const h = homeEntry('ps-twins', { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR, oauth: OAUTH });
  const env = {
    HUB_SETUP_CLAUDE: exe,
    FAKE_CJ: join(h, '.claude.json'),
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${posix(sf.cjs)}"`.trim(),
  };
  const [upper, lower] = twins(h);
  const projects = { [upper]: { allowedTools: ['one'] }, [lower]: { allowedTools: [] } };
  writeFileSync(join(h, '.claude.json'), json({ ...readCj(h), projects }));

  const r = await runPs(h, env);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.deepEqual(readCj(h).mcpServers['mcp-agent-hub'], { type: 'http', url, headers: HDR, oauth: OAUTH }, 'headers and oauth are still there');
  assert.match(step4(r.out), /✅ 다른 칸 그대로 옮김 — headers oauth/);
  assert.doesNotMatch(r.out, /못 읽음/);
  assert.deepEqual(readCj(h).projects, projects);

  const c = await runPs(h, env, ['-Check']);
  assert.equal(c.code, 0, `${c.out}\n${c.err}`);
  assert.match(step4(c.out), new RegExp(`✅ ${url}`));
  assert.match(step4(c.out), /인증 칸: X-Hub-Auth|인증 칸: Authorization/, 'the fields of the entry are read too');

  const local = (name: string) => ({ mcpServers: { [name]: { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp` } } });
  writeFileSync(join(h, '.claude.json'), json({ ...readCj(h), projects: { [upper]: local('hub-up'), [lower]: local('hub-low') } }));
  const l = await runPs(h, env, ['-Check']);
  assert.equal(l.code, 5, `${l.out}\n${l.err}`);
  for (const n of ['hub-up', 'hub-low']) assert.ok(step5(l.out).includes(n), `${n} is reported\n${l.out}`);
});

test('㉗-b FromJson — the same values as ConvertFrom-Json · both spellings kept · arrays of one and none stay arrays', { skip: WIN }, () => {
  const d = mkdtempSync(join(root, 'ps-json-'));
  const plain = { a: [1], b: [], c: null, d: { e: 'he said "hi" <한글> & c:\\x', f: [{ g: 1.5 }, 'x'] }, n: 12345678901, t: true };
  const twin = { ...plain, 'D:/x': { k: [['y']], '': 1 }, 'd:/x': { k: 'low', K: [{ z: [] }] }, list: [{ q: 1, Q: [2] }] };
  writeFileSync(join(d, 'plain.json'), JSON.stringify(plain));
  writeFileSync(join(d, 'twin.json'), JSON.stringify(twin));
  writeFileSync(join(d, 'broken.json'), '{"a": ');
  const code =
    `$ErrorActionPreference = 'Stop'\n${psFunctions(['CaseJson', 'FromJson', 'Prop', 'Entries'])}\n` +
    `foreach ($f in 'plain', 'twin') { $o = FromJson ([IO.File]::ReadAllText("${posix(d)}/$f.json")); ConvertTo-Json -InputObject $o -Depth 20 -Compress }\n` +
    `"$(Prop (Prop $o 'd:/x') 'k') $(@(Prop (Prop $o 'D:/x') 'k').Count) $(@(Entries $o | Where-Object { $_.Name -eq 'd:/x' }).Count)"\n` +
    `try { [void](FromJson ([IO.File]::ReadAllText("${posix(d)}/broken.json"))); 'read' } catch { 'refused' }`;
  const r = runPsCode(code);
  const [p, t, look, broken] = r.out.trim().split('\n');
  assert.deepEqual(JSON.parse(p), plain, r.err);
  assert.deepEqual(JSON.parse(t), twin, r.err);
  assert.equal(look, 'low 1 2');
  assert.equal(broken, 'refused');
});

test('㉘ PowerShell version — a ~/.claude.json it cannot read is left alone: claude is not called (remove + add would drop fields it never saw) · 5 and the line to run by hand', { skip: WIN }, async () => {
  const h = homeEntry('ps-broken', { type: 'http', url: `http://127.0.0.1:${MPORT}/mcp`, headers: HDR });
  const bytes = readFileSync(join(h, '.claude.json'), 'utf8').replace('"numStartups": 7,', '"numStartups": 7,,');
  writeFileSync(join(h, '.claude.json'), bytes);
  const r = await runPs(h);
  assert.equal(r.code, 5, `${r.out}\n${r.err}`);
  assert.ok(!existsSync(join(h, 'claude.log')), 'claude is not called');
  assert.equal(readFileSync(join(h, '.claude.json'), 'utf8'), bytes);
  assert.match(r.err, /⚠️ [^\n]*\.claude\.json 을 읽지 못해 mcp-agent-hub 항목을 그대로 뒀다/);
  assert.ok(r.err.includes(`claude mcp add -s user --transport http mcp-agent-hub https://127.0.0.1:${MPORT}/mcp`), r.err);
});
