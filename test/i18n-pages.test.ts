// 서버가 내는 웹 화면의 언어(다국어 기획 #2374 1단계 · src/util/accept-language.ts) — 돌연변이 = npm run mutate -- i18n-p1-server
// 지키는 것: Accept-Language 가 영어면 영어 판(<html lang="en"> · 한글 0) · 머리가 없으면 한국어 그대로(<html lang="ko">) ·
//   언어가 갈리는 응답에 Vary: Accept-Language · CSP 그대로 · 이스케이프 그대로 ·
//   모델에게 가는 MCP 평문 갈래(POST /mcp 의 서버 안내문)는 한국어 그대로(툴 응답 = 2단계)
// 한국어 판의 바이트는 기존 시험(auth-setup · auth-approve · help-login · plain-*)이 지킨다.
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import express from 'express';

import { buildApiApp } from '../src/api/index';
import { createPlainRestGuide } from '../src/api/plain-guide';
import { createPlainMcpGuideApp } from '../src/mcp/plain-guide';
import { oauthRouter } from '../src/auth/oauth/router';
import { helpLoginHtml } from '../src/auth/help-login';
import { passwordProblem } from '../src/auth/password';
import { httpsGuide } from '../src/util/https-guide';
import { setHubLangForTest } from '../src/i18n/lang';

const EN = { 'accept-language': 'en-US,en;q=0.9' };
const KO = { 'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8' };
const HANGUL = /[가-힣]/;
const FP = 'AB:CD:EF';

let api: FastifyInstance;
const servers: http.Server[] = [];
async function serve(h: http.RequestListener): Promise<string> {
  const s = http.createServer(h);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
let oauth = '';
let plainRest = '';
let plainMcp = '';

before(async () => {
  api = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await api.ready();
  const ex = express();
  ex.use(express.json());
  ex.use(oauthRouter({ scheme: 'http', rateLimit: false }));
  oauth = await serve(ex);
  plainRest = await serve(
    createPlainRestGuide(() => ({
      mcpPort: 4000,
      apiPort: 4001,
      fingerprint: FP,
      caPem: null,
      crl: null,
    })),
  );
  plainMcp = await serve(
    createPlainMcpGuideApp(() => ({ mcpPort: 4000, apiPort: 4001, fingerprint: FP })),
  );
});
after(async () => {
  await api.close();
  for (const s of servers) s.close();
});

/** 영어 판 — lang="en" · 한글 0 */
function english(html: string, what: string) {
  assert.match(html, /<html lang="en">/, `${what}: lang="en"`);
  const m = HANGUL.exec(html);
  assert.equal(
    m,
    null,
    `${what}: 영어 판에 한글 — …${m ? html.slice(Math.max(0, m.index - 40), m.index + 40) : ''}…`,
  );
}
function korean(html: string, what: string) {
  assert.match(html, /<html lang="ko">/, `${what}: lang="ko"`);
  assert.ok(HANGUL.test(html), `${what}: 한국어 판`);
}

describe('⭐ /help/login — Accept-Language', () => {
  test('영어 머리 = 영어 판 · 머리 없음 · 한국어 = 한국어 판 · Vary · CSP 같음', async () => {
    const en = await api.inject({
      method: 'GET',
      url: '/help/login',
      headers: { host: '192.0.2.7:4001', ...EN },
    });
    const none = await api.inject({
      method: 'GET',
      url: '/help/login',
      headers: { host: '192.0.2.7:4001' },
    });
    const ko = await api.inject({
      method: 'GET',
      url: '/help/login',
      headers: { host: '192.0.2.7:4001', ...KO },
    });
    assert.equal(en.statusCode, 200);
    english(en.body, '/help/login');
    korean(none.body, '/help/login 머리 없음');
    korean(ko.body, '/help/login 한국어');
    assert.equal(en.headers.vary, 'Accept-Language');
    assert.equal(none.headers.vary, 'Accept-Language');
    assert.equal(en.headers['content-security-policy'], none.headers['content-security-policy']);
    // 명령 줄은 같은 꼴 — 영어 판의 받는 주소만 ?lang=en(허브 ko · 다국어 3단계 둘째 묶음 · zsh 글롭 때문에 따옴표)
    assert.match(
      en.body,
      /curl -fsS &quot;http:\/\/192\.0\.2\.7:4001\/scripts\/setup-hub-tls\.sh\?lang=en&quot; -o setup-hub-tls\.sh/,
      '영어 판 = ?lang=en',
    );
    assert.match(none.body, /curl -fsS http:\/\/192\.0\.2\.7:4001\/scripts\/setup-hub-tls\.sh -o setup-hub-tls\.sh/, '한국어 판 = 예전 그대로');
    assert.match(en.body, /<h2 id="phone">8\./, '8 절 닻(승인 화면 · 설정 스크립트가 가리킨다)');
  });
  test('영어 판도 이스케이프 · 나쁜 Host 는 영어 자리표시', () => {
    const html = helpLoginHtml({
      hostHeader: 'x$(id)',
      apiPort: 4001,
      fingerprint: '<b>fp</b>',
      mode: 'session',
      lang: 'en',
    });
    english(html, 'helpLoginHtml en');
    assert.ok(
      html.includes('&lt;b&gt;fp&lt;/b&gt;') && !html.includes('<b>fp</b>'),
      '지문 이스케이프',
    );
    assert.ok(
      html.includes('&lt;hub address&gt;') && !html.includes('$(id)'),
      '명령 줄의 자리표시',
    );
    for (const mode of ['off', 'https_required'] as const)
      english(
        helpLoginHtml({
          hostHeader: undefined,
          apiPort: 4001,
          fingerprint: null,
          mode,
          lang: 'en',
        }),
        `mode ${mode}`,
      );
  });
});

describe('⭐ /setup — 안내 · 양식', () => {
  test('다른 PC 에서 연 등록 = 안내(영어 · 한국어) · Vary', async () => {
    const en = await api.inject({
      method: 'GET',
      url: '/setup',
      remoteAddress: '192.0.2.10',
      headers: { host: 'hub.example:4001', ...EN },
    });
    const none = await api.inject({
      method: 'GET',
      url: '/setup',
      remoteAddress: '192.0.2.10',
      headers: { host: 'hub.example:4001' },
    });
    assert.equal(en.statusCode, 403);
    english(en.body, '/setup 안내');
    assert.match(en.body, /No account yet/);
    korean(none.body, '/setup 안내 머리 없음');
    assert.equal(en.headers.vary, 'Accept-Language');
  });
  test('허브 PC 에서 연 첫 양식 — 영어', async () => {
    const en = await api.inject({
      method: 'GET',
      url: '/setup',
      remoteAddress: '127.0.0.1',
      headers: { host: 'localhost:4001', ...EN },
    });
    assert.equal(en.statusCode, 200);
    english(en.body, '/setup 양식');
    assert.match(en.body, /name="form_token" value="[A-Za-z0-9_-]+"/, '같은 양식');
  });
});

describe('⭐ 승인 화면(4000) — 넘김 · 로그인 · 끝난 요청', () => {
  const b64url = (b: Buffer) =>
    b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function pendingId(lang: Record<string, string>): Promise<{ id: string; html: string }> {
    const reg = await fetch(`${oauth}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'claude-code (i18n)',
        redirect_uris: ['http://localhost:51771/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
      }),
    });
    const clientId = String(((await reg.json()) as Record<string, unknown>).client_id);
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'http://localhost:51771/callback',
      code_challenge: b64url(
        createHash('sha256')
          .update(b64url(randomBytes(32)))
          .digest(),
      ),
      code_challenge_method: 'S256',
      state: 's',
      resource: `${oauth}/mcp`,
    });
    const r = await fetch(`${oauth}/authorize?${q}`, { headers: lang, redirect: 'manual' });
    const html = await r.text();
    const id = /approve\?id=([^"&;]+)/.exec(html)?.[1] ?? '';
    assert.ok(id, '넘김 화면에 진행 id');
    return { id: decodeURIComponent(id), html };
  }
  test('넘김 화면 · 로그인 양식 — 영어 · 한국어 · Vary', async () => {
    const en = await pendingId(EN);
    english(en.html, '넘김 화면');
    const login = await fetch(`${oauth}/approve?id=${encodeURIComponent(en.id)}`, { headers: EN });
    const body = await login.text();
    english(body, '로그인 양식');
    assert.match(body, /<form method="post" action="\/approve\/login">/);
    assert.equal(login.headers.get('vary'), 'Accept-Language');
    const ko = await pendingId({});
    korean(ko.html, '넘김 화면 머리 없음');
    korean(
      await (await fetch(`${oauth}/approve?id=${encodeURIComponent(ko.id)}`)).text(),
      '로그인 양식 머리 없음',
    );
  });
  test('⭐ 로그인 거절 글도 그 화면의 언어(login.ts 의 거절 글 · REST 는 한국어 그대로)', async () => {
    const { id } = await pendingId(EN);
    const page = await (
      await fetch(`${oauth}/approve?id=${encodeURIComponent(id)}`, { headers: EN })
    ).text();
    const token = /name="form_token" value="([^"]+)"/.exec(page)?.[1] ?? '';
    assert.ok(token, '양식 토큰');
    const r = await fetch(`${oauth}/approve/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: oauth, ...EN },
      body: new URLSearchParams({
        id,
        form_token: token,
        login: 'nobody',
        password: 'x',
        code: '123456',
      }).toString(),
    });
    assert.equal(r.status, 409, '계정이 아직 없다(이 파일은 계정을 만들지 않는다)');
    const html = await r.text();
    english(html, '로그인 거절');
    assert.match(html, /<p class="err">No account yet/);
  });
  test('끝난 요청 — 경로마다 그 요청의 언어(GET · 넷의 POST)', async () => {
    const get = await fetch(`${oauth}/approve?id=nope`, { headers: EN });
    assert.equal(get.status, 410);
    english(await get.text(), 'GET /approve 끝남');
    for (const path of [
      '/approve/login',
      '/approve/step-up',
      '/approve/device-code',
      '/approve/decide',
    ]) {
      const r = await fetch(oauth + path, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', ...EN },
        body: 'id=nope',
      });
      assert.equal(r.status, 410, path);
      english(await r.text(), `POST ${path} 끝남`);
      const k = await fetch(oauth + path, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'id=nope',
      });
      korean(await k.text(), `POST ${path} 끝남 머리 없음`);
    }
  });
  test('모르는 등록 안내 — 영어 · Vary', async () => {
    const r = await fetch(
      `${oauth}/authorize?response_type=code&client_id=nope&code_challenge=x&code_challenge_method=S256`,
      { headers: EN },
    );
    assert.equal(r.status, 400);
    english(await r.text(), '모르는 등록');
    assert.equal(r.headers.get('vary'), 'Accept-Language');
    korean(
      await (
        await fetch(
          `${oauth}/authorize?response_type=code&client_id=nope&code_challenge=x&code_challenge_method=S256`,
        )
      ).text(),
      '모르는 등록 머리 없음',
    );
  });
});

describe('⭐ 옛 http 주소 안내(평문 갈래)', () => {
  test('REST 4001 — 영어 머리면 영어 안내 · 없으면 한국어 · Vary', async () => {
    const en = await fetch(`${plainRest}/`, { headers: EN });
    assert.equal(en.status, 426);
    assert.equal(en.headers.get('vary'), 'Accept-Language');
    const g = (await en.json()) as { message: string; text: string; setup: { bash: string } };
    assert.ok(!HANGUL.test(g.message) && !HANGUL.test(g.text), '영어 안내');
    assert.match(g.message, /moved to HTTPS/);
    const ko = (await (await fetch(`${plainRest}/`)).json()) as { message: string };
    assert.match(ko.message, /HTTPS 로 옮겼습니다/);
  });
  test('MCP 4000 — 브라우저가 여는 길(426 · 405)은 영어 · 모델에게 가는 POST /mcp 안내문은 한국어 그대로', async () => {
    const page = await fetch(`${plainMcp}/`, { headers: EN });
    assert.equal(page.status, 426);
    assert.equal(page.headers.get('vary'), 'Accept-Language');
    assert.ok(!HANGUL.test(((await page.json()) as { message: string }).message));
    const get = await fetch(`${plainMcp}/mcp`, { headers: EN });
    assert.equal(get.status, 405);
    assert.ok(!HANGUL.test(((await get.json()) as { message: string }).message));
    const init = await fetch(`${plainMcp}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...EN,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 't', version: '1' },
        },
      }),
    });
    const t = await init.text();
    const data = t.trim().startsWith('{')
      ? t
      : t
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5))
          .pop()!;
    const instructions = String(
      (JSON.parse(data) as { result: { instructions: string } }).result.instructions,
    );
    assert.match(
      instructions,
      /HTTPS 로 옮겼습니다/,
      '모델에게 가는 글 = 한국어 그대로(2단계 HUB_LANG)',
    );
  });
  test('MCP 4000 — 허브 언어(HUB_LANG)가 en 이면 POST /mcp 안내문 · 툴 설명 · 제목이 영어(Accept-Language 와 무관 · 2단계)', async () => {
    const rpc = async (method: string, params: unknown) => {
      const r = await fetch(`${plainMcp}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'accept-language': 'ko-KR,ko;q=0.9',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const t = await r.text();
      const data = t.trim().startsWith('{')
        ? t
        : t
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5))
            .pop()!;
      return (JSON.parse(data) as { result: Record<string, unknown> }).result;
    };
    const init = {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    };
    const restore = setHubLangForTest('en');
    try {
      const instructions = String((await rpc('initialize', init)).instructions);
      assert.match(instructions, /moved to HTTPS/);
      assert.ok(!HANGUL.test(instructions), instructions);
      const tools = (await rpc('tools/list', {})).tools as { name: string; title?: string; description?: string }[];
      assert.ok(tools.length > 60);
      assert.ok(tools.every((x) => x.description === tools[0].description && !HANGUL.test(String(x.description))));
      assert.equal(tools.find((x) => x.name === 'get_message')?.title, 'Get Message (one by number)');
    } finally {
      restore();
    }
    const ko = (await rpc('tools/list', {})).tools as { name: string; title?: string; description?: string }[];
    assert.match(String(ko[0].description), /HTTPS 로 옮겼습니다/, '되돌리면 한국어(부를 때마다 허브 언어를 읽는다)');
    assert.equal(ko.find((x) => x.name === 'get_message')?.title, 'Get Message (번호로 한 건)');
  });
  test('httpsGuide 영어 — 같은 명령 · 지문 · 영어 자리표시', () => {
    const ko = httpsGuide('192.0.2.9:4000', { mcpPort: 4000, apiPort: 4001, fingerprint: FP });
    const en = httpsGuide(
      '192.0.2.9:4000',
      { mcpPort: 4000, apiPort: 4001, fingerprint: FP },
      'en',
    );
    // 같은 명령 — 영어 판은 받는 주소만 ?lang=en(허브 ko · 따옴표 · 다국어 3단계 둘째 묶음)
    const base = 'http://192.0.2.9:4001/scripts/';
    assert.equal(en.setup.bash, ko.setup.bash.replace(`${base}setup-hub-tls.sh`, `"${base}setup-hub-tls.sh?lang=en"`));
    assert.equal(en.setup.powershell, ko.setup.powershell.replace(`${base}setup-hub-tls.ps1`, `"${base}setup-hub-tls.ps1?lang=en"`));
    assert.notEqual(en.setup.bash, ko.setup.bash);
    assert.equal(en.https_mcp, ko.https_mcp);
    assert.ok(en.text.includes(FP) && en.text.includes(en.setup.bash));
    assert.ok(!HANGUL.test(en.text) && !HANGUL.test(en.message));
    assert.ok(
      httpsGuide(
        'a b',
        { mcpPort: 4000, apiPort: 4001, fingerprint: null },
        'en',
      ).setup.bash.includes('<hub address>'),
    );
  });
});

test('비밀번호 사유 — 영어 · 같은 판정(한국어가 기본)', () => {
  const cases: [string, string?][] = [
    ['short'],
    ['aaaaaaaaaaaa'],
    ['1234567890'],
    ['Password123!'],
    ['owner-secret-99', 'owner'],
    ['Hub-correct-horse-77'],
  ];
  for (const [pw, login] of cases) {
    const ko = passwordProblem(pw, login);
    const en = passwordProblem(pw, login, 'en');
    assert.equal(en === null, ko === null, `${pw}: 판정이 같다`);
    if (en) assert.ok(!HANGUL.test(en) && HANGUL.test(ko!), `${pw}: ${en}`);
  }
  assert.equal(passwordProblem(undefined, undefined, 'en'), 'The password is missing');
});
