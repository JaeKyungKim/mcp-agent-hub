// 2a-1 ⑦ 로그인 안내 페이지 GET /help/login(src/auth/help-login.ts) · 모르는 등록 안내의 링크 · 서버 안내문 한 줄 — docs/DESIGN-auth-2a-1.md 9 절.
// 지키는 것: 열린 줄(계정이 있어도 로그인 없이) · 스크립트 0 CSP(form-action 'none') · no-store · 명령 줄의 허브 주소 = 이 요청의 Host(엄격한 모양만 —
//   아니면 자리표시 · 받은 글을 되싣지 않는다) · 갈래 넷(--oauth --trust-browser · --pair · --oauth-off · --check · PowerShell 꼴) · CA 지문 ·
//   ⚠️ IP 를 묶지 않는 CA · 로그인 모드 안내 · 모르는 등록 화면이 같은 호스트의 REST 포트로 잇는다 · 에이전트 안내문이 이 주소를 준다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import express from 'express';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-help-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { helpLoginHtml, helpLoginUrl, setupCommands } from '../src/auth/help-login';
import { KNOWN_CLIENT_NAMES } from '../src/auth/oauth/client-names';
import { oauthRouter } from '../src/auth/oauth/router';
import { serverInstructions } from '../src/mcp/instructions';
import { hubApiPort } from '../src/util/ports';

let app: FastifyInstance;
let server: http.Server;
let base = '';

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  createOrResetOwner({ id: newUserId(), login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  const ex = express();
  ex.use(express.json());
  ex.use(oauthRouter({ scheme: 'http', rateLimit: false }));
  server = http.createServer(ex);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const get = (host: string) => app.inject({ method: 'GET', url: '/help/login', remoteAddress: '192.0.2.120', headers: { host } });

describe('⭐ GET /help/login', () => {
  test('⭐ 열린 줄 — 계정이 있어도 로그인 없이 200 · 스크립트 0 CSP · no-store · 비밀 없음', async () => {
    const r = await get('hub.test:4001');
    assert.equal(r.statusCode, 200);
    const csp = String(r.headers['content-security-policy']);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /form-action 'none'/);
    assert.doesNotMatch(csp, /script-src/);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.doesNotMatch(r.body, /<script|<form/i);
  });

  test('⭐ 명령 줄 = 이 요청의 Host · 갈래 넷(로그인 + 브라우저 신뢰 · 짝짓기 · 되돌리기 · 점검) · PowerShell 꼴', async () => {
    const b = (await get('hub.test:4001')).body;
    assert.ok(b.includes('curl -fsS http://hub.test:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh &amp;&amp; bash setup-hub-tls.sh --oauth --trust-browser'));
    assert.ok(b.includes('bash setup-hub-tls.sh --pair'));
    assert.ok(b.includes('bash setup-hub-tls.sh --oauth-off'));
    assert.ok(b.includes('bash setup-hub-tls.sh --check'));
    assert.ok(b.includes('powershell -NoProfile -ExecutionPolicy Bypass -File .\\setup-hub-tls.ps1 -OAuth -TrustBrowser'));
    assert.ok(b.includes('setup-hub-tls.ps1 -Pair'));
    assert.match(b, /device-code\.txt/, '첫 기기 코드 자리');
    assert.match(b, /이 CA 는 IP 주소를 묶지 않는다/);
    assert.match(b, /허브가 모릅니다/, '낡은 등록(I14)');
    assert.match(b, /종료 7/);
    assert.match(b, /\[허용\] 뒤 <code>localhost:&lt;번호&gt;<\/code> 연결 오류<\/b> — 로그인을 연 Claude Code 가 그사이 기다리기를 멈췄다/, '늦은 승인(11-10)');
    assert.match(b, /<td>데스크톱 채팅 · 로컬 에이전트 모드\(mcp-remote\)<\/td><td>허브가 401 을 주면 다리가 스스로 로그인을 연다/, 'K6(11-10) · 2a-3 — 데스크톱 채팅도 로그인 길(401 이면 다리가 스스로)');
    assert.doesNotMatch(b, /실행 시험 뒤에 정한다/, 'K6 적용 전의 낡은 줄');
  });

  test('⭐ Host 가 엄격한 모양이 아니면 자리표시 — 받은 글을 명령 줄 · 화면에 되싣지 않는다', async () => {
    const r = await get('evil$(touch x).test:4001');
    assert.equal(r.statusCode, 200);
    assert.ok(!r.body.includes('touch x'), 'Host 의 글이 실렸다');
    assert.ok(r.body.includes('http://&lt;허브 주소&gt;:4001/scripts/setup-hub-tls.sh'));
  });

  test('지문 · 로그인 모드 안내(순수 함수)', () => {
    const on = helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4001, fingerprint: 'AA:BB', mode: 'session' });
    assert.ok(on.includes('<code>AA:BB</code>'));
    assert.doesNotMatch(on, /class="warn"/);
    assert.match(helpLoginHtml({ hostHeader: 'h', apiPort: 4001, fingerprint: null, mode: 'off' }), /이 PC 안에서만 받는다/);
    assert.match(helpLoginHtml({ hostHeader: 'h', apiPort: 4001, fingerprint: null, mode: 'https_required' }), /아직 HTTPS 가 아니다/);
    assert.match(helpLoginHtml({ hostHeader: 'h', apiPort: 4001, fingerprint: null, mode: 'session' }), /허브가 아직 인증서를 모른다/);
    assert.deepEqual(setupCommands('[::1]:4001', 4101, '--pair', '-Pair').bash, 'curl -fsS http://[::1]:4101/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh --pair');
  });

  test('⭐ 2a-3 — 로그인 없는 연결을 받지 않는다(머리 문단 · --oauth-off · 7 절 토큰 없으면 401) · 옛 "인증 없이(지금과 같다)" 글 없음 · ko · en', () => {
    const ko = helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4001, fingerprint: null, mode: 'session' });
    assert.ok(ko.includes('<b>로그인 없는 연결을 받지 않는다</b>') && ko.includes('막힌 연결') && ko.includes('<b>토큰이 없으면 401</b>'));
    assert.ok(!ko.includes('지금과 같다 · 머리를 넣지 않은 머신') && !ko.includes('되돌리기(인증 없이로)'));
    // 11-18(08): Claude Code 는 설정 스크립트를 다시 돌릴 필요가 없다 — 머리 문단 · 1 절 줄에 "--oauth 먼저" 단계가 없다
    assert.ok(ko.includes('<b>Claude Code 는 설정 스크립트를 다시 돌릴 필요가 없다</b>') && ko.includes('설정 스크립트 <code>--check</code>'));
    assert.ok(!ko.includes('아래 2 의 <code>--oauth</code> →') && !ko.includes('아래 2 의 <code>--oauth</code> 가'), '1 절 줄에 --oauth 먼저가 없다');
    const en = helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4001, fingerprint: null, mode: 'session', lang: 'en' });
    assert.ok(en.includes('<b>does not accept connections without a sign-in</b>') && en.includes('Blocked connection') && en.includes('<b>Without a token: 401</b>'));
    assert.ok(!en.includes('back to no authentication') && !en.includes('as today · machines without the header'));
    assert.ok(en.includes('<b>Claude Code does not need the setup script again</b>') && !en.includes('<code>--oauth</code> from section 2'), 'en 도 --oauth 먼저가 없다');
    // 11-18(09): 3 절 — PATH 에 claude 가 없어도 된다(ccd-cli · 직접 쓰기) · 쓸 수 없으면 허브에 요청하기 전에 멈춘다 · 원격 세션은 새로
    assert.ok(ko.includes('<code>~/.claude/remote/ccd-cli</code>') && ko.includes('허브에 요청하기 <b>전에</b> 멈춘다') && ko.includes('그 세션을 새로 연다'));
    assert.ok(en.includes('<code>~/.claude/remote/ccd-cli</code>') && en.includes('it stops <b>before</b> asking the hub') && en.includes('open a new session afterwards'));
    // 11-18(10): 3 절 "에이전트가 할 때" — 두 단계(--pair-start → --pair-finish) · "👉" 줄을 사람에게 그대로 · 허용 · 다시 시작은 사람
    assert.ok(ko.includes('<b>에이전트가 할 때</b>') && ko.includes('<code>bash setup-hub-tls.sh --pair-start</code>') && ko.includes('<code>bash setup-hub-tls.sh --pair-finish</code>'));
    assert.ok(ko.includes('"👉 사용자에게 전한다:" 줄을 사람에게 그대로') && ko.includes('다시 시작은 사람이 한다'));
    assert.ok(en.includes('<b>When an agent does it</b>') && en.includes('<code>bash setup-hub-tls.sh --pair-start</code>') && en.includes('<code>bash setup-hub-tls.sh --pair-finish</code>'));
    assert.ok(en.includes('restarting are done by the person'));
  });

  test('8 절 휴대폰 바뀜 · 분실(11-07) — 인증 앱 옮기기 · 허브 PC 다시 정하기(localhost /setup · 일회용 코드 파일) · 유출 의심 --all · 복구 코드 없음', () => {
    const html = helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4101, fingerprint: null, mode: 'session' });
    assert.match(html, /<h2 id="phone">8\. 휴대폰\(인증 앱\)을 바꾸거나 잃었을 때<\/h2>/);
    assert.match(html, /계정 옮기기/);
    assert.ok(html.includes('https://localhost:4101/setup'), '다시 정하기 화면 = 그 허브의 REST 포트 · localhost');
    assert.ok(html.includes('<code>setup-code.txt</code>'), '일회용 코드 파일 이름');
    assert.ok(html.includes('npx tsx scripts/auth-reset.ts &lt;ID&gt; --all'), '유출 의심 = --all');
    assert.match(html, /복구 코드는 없다/);
    assert.ok(html.indexOf('id="phone"') > html.indexOf('<h2>7.'), '7 절 뒤(앞 절 번호는 그대로)');
  });

  // 11-14 작은 고침 후속 ③ — 1 절 데스크톱 채팅 줄이 대시보드 줄 이름을 옛 등록 이름 "MCP CLI Proxy" 로 적었다(대시보드는 11-14 부터 알아볼 이름 +
  //   자기신고 이름 작은 글) → 알려진 다리 표 한 곳(client-names.ts — 대시보드 사전도 그 글 · hub-ui/test/auth-view.test.ts 가 대조)에서 가져온다
  test('⭐ 1 절 데스크톱 채팅 줄(11-14 후속 ③) — 대시보드 줄 이름 = 알려진 다리 표의 글(ko · en) + 자기신고 이름 · 옛 "MCP CLI Proxy" 줄 글 없음', () => {
    const bridge = KNOWN_CLIENT_NAMES.find((k) => k.key === 'mcp-remote');
    assert.ok(bridge, '셋업: 알려진 다리 표의 mcp-remote 줄');
    const row = (html: string, head: string) => html.split('\n').find((l) => l.startsWith(`<tr><td>${head}</td>`)) ?? '';
    const ko = row(helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4001, fingerprint: null, mode: 'session' }), '데스크톱 채팅 · 로컬 에이전트 모드(mcp-remote)');
    assert.ok(ko.includes(`(둘이 한 로그인을 나눈다 · 대시보드 접속 기기에 "${bridge.ko}" 줄 · 자기신고 이름 ${bridge.name})`), ko);
    assert.ok(!ko.includes('"MCP CLI Proxy" 줄'), `옛 글 — ${ko}`);
    const en = row(helpLoginHtml({ hostHeader: 'h:4001', apiPort: 4001, fingerprint: null, mode: 'session', lang: 'en' }), 'Desktop chat · local agent mode (mcp-remote)');
    assert.ok(en.includes(`(both share one sign-in · a "${bridge.en}" row in the dashboard's Devices tab · self-reported name ${bridge.name})`), en);
    assert.ok(!en.includes('"MCP CLI Proxy" row'), `옛 글 — ${en}`);
  });
});

describe('안내로 잇는 자리', () => {
  test('⭐ 모르는 등록 안내(4000) → 같은 호스트의 REST 포트 /help/login', async () => {
    assert.equal(helpLoginUrl('https://192.168.0.5:4000', 4001), 'https://192.168.0.5:4001/help/login');
    assert.equal(helpLoginUrl('not a url', 4001), null);
    const r = await fetch(`${base}/authorize?client_id=nobody&response_type=code`);
    assert.equal(r.status, 400);
    const t = await r.text();
    assert.match(t, /허브가 모릅니다/);
    assert.ok(t.includes(`href="http://127.0.0.1:${hubApiPort()}/help/login"`), t.slice(-300));
  });

  test('⭐ 에이전트 안내문 — 로그인이 필요해지면 사람이 한다 · 에이전트는 로그인 못 한다 · 안내 주소 (11-14 사실 꼴 · #2201 ②)', () => {
    const s = serverInstructions('https://hub.test:4001');
    assert.match(s, /허브 툴이 '로그인 필요'\(needs authentication\)나 failed 로 사라지면: MCP 로그인은 에이전트가 할 수 없고 사람이 그 머신에서 합니다/);
    assert.ok(s.includes('안내: https://hub.test:4001/help/login'));
    // 2a-3 10(11-18): 화면 없는 머신의 짝짓기는 에이전트가 두 단계로 할 수 있다(사실 꼴) · 허용 · 다시 시작은 사람
    assert.match(s, /짝짓기는 사람이 시키면 그 머신의 에이전트가 설정 스크립트 두 단계\(--pair-start · 사람이 대시보드에서 허용한 뒤 --pair-finish\)로 할 수 있습니다/);
    assert.ok(s.includes('허용 · 다시 시작은 사람이 합니다'));
    assert.equal(s.normalize('NFKC'), s, '전송 중 NFKC 로 바뀌는 글자가 없다');
  });
});
