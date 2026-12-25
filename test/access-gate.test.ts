// 접근 등급 게이트 — 모든 MCP 툴·HTTP 경로가 등급(src/auth/access.ts)을 갖고, 그 표의 `today` 가 거짓이 아님을 고정한다.
//
// 왜(ZeroClaw 비교 ① · 리포트 #912): 새 경로는 등급 없이 태어나 조용히 열린 채 남는다. 인증 일괄 작업이 그때 가서
// 표면마다 정하면 빠지는 자리가 생긴다 → 등급을 **태어날 때** 받게 한다. 표는 아직 아무것도 집행하지 않는다(동작 무변경).
//
// 지키는 것:
//   ① 빠짐·남음 — 툴은 TOOL_MANIFEST, REST 는 Fastify 에 **실제로 등록된** 경로(onRoute), 4000 은 src/index.ts 의 정의 +
//      OAuth 하위 라우터는 **express 스택을 걸어 모은** 실제 경로(리포트 #2211 인증-5 · 아래 walkStack).
//   ② `today` 가 핸들러 소스와 **양방향으로** 맞는다 — 표가 검사를 부풀려도(있다고 적고 없음) 줄여도(없다고 적고 있음) 빨강.
//   ③ 표가 "검사한다"고 적은 자리는 **실제 요청으로** 막힌다(소스에 이름만 있고 안 막는 경우를 잡는다).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import express from 'express';
import type { FastifyInstance, RouteOptions } from 'fastify';

import { buildApiApp } from '../src/api/index';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { TOOL_REGISTRARS } from '../src/tools/registry';
import { TOOL_ACCESS, REST_ACCESS, MCP_HTTP_ACCESS, type Access, type Check } from '../src/auth/access';
import { OAUTH_HTTP_ROUTES, oauthRouter } from '../src/auth/oauth/router';
import { sqlite } from '../src/db';
import { makeToolHarness } from './helpers';
import { accountCount, createOrResetOwner, newUserId } from '../src/auth/users';
import { forgetSessionAuth, setSessionAuth, type SessionAuth } from '../src/mcp/session-auth';

const GRADES = new Set(['public', 'member', 'curator', 'admin', 'link']);
const CHECKS = new Set<Check>(['curator_login', 'lan_socket', 'link_token', 'session', 'step_up', 'mcp_auth', 'shell_token', 'read_token']);
/** 핸들러 소스로 대조하는 검사 — session · step_up 은 관문 훅 하나(src/auth/gate.ts)가 이 표를 읽어 건다 → 실제 요청 대조 = test/auth-gate.test.ts */
type MarkedCheck = 'lan_socket' | 'link_token' | 'shell_token' | 'read_token';
const MARKED: MarkedCheck[] = ['lan_socket', 'link_token', 'shell_token', 'read_token'];

/** 핸들러 소스에 이 이름 중 하나가 있으면 그 검사를 건다고 본다. tsx(esbuild)는 `(0, import_x.name)(…)` 로 바꿔도 이름은 남긴다.
 *  consumeDownload = 받기 주소 — 맨 먼저 consumeToken 을 부르고 쓴 주소는 끊긴 받기 이어받기만 다시(10-28 · src/files/store.ts). */
const MARKERS: Record<MarkedCheck, string[]> = {
  lan_socket: ['isPrivateAddress'],
  link_token: ['consumeToken', 'consumeDownload'],
  shell_token: ['gateShellWrite'], // 2a-3 ③ 셸 쓰기 문(2a-2 = 기록만 noteShellAuth · records 칸 → today)
  read_token: ['gateRead'], // 3단계 ② 읽기 셋 문(① = 기록만 noteReadAuth · records 칸 → today)
};
/** 큐레이터 툴의 문(3단계 ② B — 옛 hubTokenParamOk · hub_token → curatorLoginOk · curator_login) */
const TOOL_CURATOR_MARKER = 'curatorLoginOk';

const routes: { key: string; route: RouteOptions }[] = [];
let app: FastifyInstance;

before(async () => {
  app = await buildApiApp({
    onRoute: (r) => {
      const methods = Array.isArray(r.method) ? r.method : [r.method];
      for (const meth of methods) {
        // HEAD 는 Fastify 가 GET 마다 자동으로 만든다 — GET 의 등급을 따른다.
        if (meth === 'HEAD') continue;
        routes.push({ key: `${meth} ${r.url}`, route: r });
      }
    },
  });
  await app.ready();
});

after(async () => {
  delete process.env.HUB_TOKEN;
  delete process.env.HUB_TRUSTED_PROXIES;
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

function diff(actual: string[], table: Record<string, Access>) {
  const declared = Object.keys(table);
  return {
    missing: actual.filter((k) => !(k in table)),
    stale: declared.filter((k) => !actual.includes(k)),
  };
}

function wellFormed(where: string, table: Record<string, Access>) {
  for (const [k, a] of Object.entries(table)) {
    assert.ok(GRADES.has(a.grade), `${where} ${k}: 모르는 등급 ${a.grade}`);
    for (const c of a.today) assert.ok(CHECKS.has(c), `${where} ${k}: 모르는 검사 ${c}`);
    assert.equal(new Set(a.today).size, a.today.length, `${where} ${k}: today 중복`);
    // link 등급 = 1회용 주소가 곧 권한 — 둘은 함께 다닌다.
    assert.equal(a.grade === 'link', a.today.includes('link_token'), `${where} ${k}: link 등급과 link_token 은 짝`);
    if (a.question !== undefined) assert.ok(a.question.trim(), `${where} ${k}: 빈 question`);
    // TOTP 다시는 세션 위에서만 · 세션 · TOTP 다시는 REST 관문 훅만 건다(MCP 툴 · 4000 은 2a)
    if (a.today.includes('step_up')) assert.ok(a.today.includes('session'), `${where} ${k}: step_up 은 session 과 같이`);
    if (where !== 'rest') assert.ok(!a.today.includes('session') && !a.today.includes('step_up'), `${where} ${k}: session · step_up 은 REST 관문만(1단계)`);
    // 2a-1 ④ · 2a-3 — mcp_auth 는 4000 /mcp 셋과 **툴 전부**(툴은 /mcp 안에서만 불린다 — 고르는 문이 로그인을 요구한다 · 둘 다 반드시) · REST 엔 없다
    //   (판정과 손잡이 = test/auth-mcp-gate.test.ts · 머리 없음 401 = test/auth-2a3-gate.test.ts)
    const isMcp = (where === 'mcp-http' && / \/mcp$/.test(k)) || where === 'tool';
    if (where !== 'rest') assert.ok(!a.today.includes('shell_token'), `${where} ${k}: shell_token 은 REST 셸 쓰기만`);
    if (where !== 'rest') assert.ok(!a.today.includes('read_token'), `${where} ${k}: read_token 은 REST 읽기 셋만`);
    assert.equal(a.today.includes('mcp_auth'), isMcp, `${where} ${k}: mcp_auth 는 /mcp 셋과 툴 전부에만 · 그 둘은 반드시`);
  }
}

// ─── 4000 OAuth 하위 라우터 — express 스택을 걸어 실제로 받는 `METHOD 경로` 를 모은다(리포트 #2211 인증-5 · 11-14) ───
// 왜: 4000 대조가 목록(OAUTH_HTTP_ROUTES) ↔ 표만 봤다 — 목록 → 실제(404 아님)는 test/auth-oauth-router.test.ts 가 보지만 실제 → 목록은
//   아무도 안 봤다 → 라우터(router.ts · approve.ts)에 경로를 더하고 목록 · 표를 잊으면 등급 없는 4000 경로가 조용히 열렸다.
//   이제 걸어서 모은 것 = 목록 = 표(어느 쪽에만 있어도 빨강).
// router 2.x 의 층(Layer)은 붙인 경로 글을 남기지 않는다(맞추는 함수뿐) → 라우터를 만드는 동안 Router.prototype.use 를 감싸 층마다 적는다.
//   route 층 = route.path × route.methods(HEAD · OPTIONS 는 express 가 저절로 받는다 — REST 의 HEAD 처럼 그 경로의 등급을 따른다) ·
//   use 층 = 하위 라우터면 들어가 경로를 잇고 · 함수면 끝 핸들러가 아닌지 본다(그 경로나 그 아래에 route 가 있어야 — use 로 붙인 끝 핸들러는
//   표와 대조할 수 없다) · router.all(SDK authorize)은 층만으로는 받는 메서드를 모른다 → 실제 요청으로 가른다(404 · 405 가 아니면 받는다).
// 못 보는 것: use · all 로 붙여 조건(질의 값 등)에 따라서만 끝내는 핸들러 — 그 경로가 표에 있으면 등급은 그 줄을 따른다.
type ExpressLayer = { route?: { path: string | string[]; methods: Record<string, boolean> }; handle: unknown; slash?: boolean };
type ExpressStack = { stack: ExpressLayer[] };
const PROBE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const joinPath = (a: string, b: string) => (a === '/' ? '' : a) + (b === '/' ? '' : b) || '/';

/** build 가 만드는 라우터들의 use 층마다 붙인 경로(정규식 등 글이 아니면 null) */
function buildRecorded<T>(build: () => T): { value: T; mounts: Map<ExpressLayer, string[] | null> } {
  const proto = (express.Router as unknown as { prototype: { use: (...a: unknown[]) => unknown } }).prototype;
  const real = proto.use;
  const mounts = new Map<ExpressLayer, string[] | null>();
  proto.use = function (this: ExpressStack, ...args: unknown[]) {
    const before = this.stack.length;
    const out = real.apply(this, args);
    let first: unknown = args[0];
    while (Array.isArray(first) && first.length > 0) first = first[0];
    const head = args[0];
    const paths =
      typeof first === 'function'
        ? ['/']
        : typeof head === 'string'
          ? [head]
          : Array.isArray(head) && head.every((p) => typeof p === 'string')
            ? (head as string[])
            : null;
    for (const l of this.stack.slice(before)) mounts.set(l, paths);
    return out;
  };
  try {
    return { value: build(), mounts };
  } finally {
    proto.use = real;
  }
}

interface Walked {
  routes: string[];
  alls: string[];
  uses: string[];
  unknown: string[];
}
function walkStack(r: ExpressStack, mounts: Map<ExpressLayer, string[] | null>, prefix = '', out: Walked = { routes: [], alls: [], uses: [], unknown: [] }): Walked {
  for (const layer of r.stack) {
    if (layer.route) {
      for (const p of ([] as string[]).concat(layer.route.path)) {
        const full = joinPath(prefix, p);
        for (const m of Object.keys(layer.route.methods)) {
          if (m === '_all') out.alls.push(full);
          else out.routes.push(`${m.toUpperCase()} ${full}`);
        }
      }
      continue;
    }
    // 감싼 use 로 적은 층 — 못 적은 층(다른 express 판의 라우터 안)은 slash(= '/' 에 붙음)만 믿는다
    const paths = mounts.has(layer) ? mounts.get(layer)! : layer.slash ? ['/'] : null;
    if (!paths) {
      out.unknown.push(prefix || '/');
      continue;
    }
    const sub = layer.handle as Partial<ExpressStack>;
    for (const p of paths) {
      if (Array.isArray(sub.stack)) walkStack(sub as ExpressStack, mounts, joinPath(prefix, p), out);
      else out.uses.push(joinPath(prefix, p));
    }
  }
  return out;
}

let oauthWalk: Promise<Walked> | null = null;
/** OAuth 하위 라우터(운영과 같은 oauthRouter)를 걸어 모은 실제 경로 — router.all 은 실제 요청으로 메서드를 가른다 · 한 번만 */
function walkOAuthRouter(): Promise<Walked> {
  oauthWalk ??= (async () => {
    const { value: router, mounts } = buildRecorded(() => oauthRouter({ scheme: 'http', rateLimit: false }));
    const w = walkStack(router as unknown as ExpressStack, mounts);
    const routes = new Set(w.routes);
    if (w.alls.length > 0) {
      const a = express();
      a.use(express.json());
      a.use(router);
      a.use((_q, s) => void s.status(404).end());
      const srv = http.createServer(a);
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
      const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
      try {
        for (const p of new Set(w.alls))
          for (const m of PROBE_METHODS) {
            const res = await fetch(base + p, { method: m, redirect: 'manual' });
            await res.arrayBuffer();
            if (res.status !== 404 && res.status !== 405) routes.add(`${m} ${p}`);
          }
      } finally {
        srv.closeAllConnections();
        await new Promise((r) => srv.close(r));
      }
    }
    return { ...w, routes: [...routes].sort() };
  })();
  return oauthWalk;
}

describe('① 빠짐·남음 — 모든 표면이 등급을 갖는다', () => {
  test('⭐ MCP 툴 전부 — 등급 없는 툴이 생기면 빨강', () => {
    const names = TOOL_MANIFEST.map((t) => t.name);
    assert.ok(names.length >= 60, `툴 목록이 비정상적으로 작다(${names.length}) — 매니페스트가 비었다`);
    const { missing, stale } = diff(names, TOOL_ACCESS);
    assert.deepEqual(
      { missing, stale },
      { missing: [], stale: [] },
      `등급 없는 툴: [${missing.join(', ')}] / 표에만 있는 툴: [${stale.join(', ')}]\n` +
        '  새 툴이면 src/auth/access.ts 의 TOOL_ACCESS 에 등급을 적을 것(누구에게 열려야 하나 — 머리 주석의 등급 정의).',
    );
    wellFormed('tool', TOOL_ACCESS);
  });

  test('⭐ REST 경로 전부(실제 등록된 것) — 등급 없는 경로가 생기면 빨강', () => {
    const keys = routes.map((r) => r.key);
    assert.ok(keys.length >= 50, `onRoute 로 본 경로가 비정상적으로 적다(${keys.length}) — 훅이 안 걸렸다`);
    assert.equal(new Set(keys).size, keys.length, '같은 경로가 두 번 등록됐다');
    const { missing, stale } = diff(keys, REST_ACCESS);
    assert.deepEqual(
      { missing, stale },
      { missing: [], stale: [] },
      `등급 없는 경로: [${missing.join(', ')}] / 표에만 있는 경로: [${stale.join(', ')}]\n` +
        '  새 경로면 src/auth/access.ts 의 REST_ACCESS 에 `METHOD 패턴` 으로 등급을 적을 것.',
    );
    wellFormed('rest', REST_ACCESS);
  });

  test('⭐ 4000 express 경로 전부(src/index.ts + OAuth 하위 라우터 스택) — 등급 없는 경로 · 표에만 있는 경로가 생기면 빨강', async () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    const found = [...src.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)].map(
      (mm) => `${mm[1].toUpperCase()} ${mm[2]}`,
    );
    // 스캐너가 빈손으로 초록이 되지 않게 — 지금 5개(/mcp 셋·/·/health · 옛 /sse 는 10-26 닫힘).
    assert.ok(found.length >= 5, `src/index.ts 에서 찾은 경로가 ${found.length}개뿐 — 정의 모양이 바뀌었으면 이 정규식을 고칠 것`);
    // G7(2026-10-26) — 옛 에이전트용 GET /sse 는 닫았다. 표와 경로를 함께 되살려도 위 대조는 초록이라 따로 막는다.
    assert.ok(!found.includes('GET /sse'), '4000 GET /sse 는 닫혔다(G7) — 서버→에이전트 알림은 MCP GET 스트림 · 대시보드는 4001 /sse/monitor');
    // 여러 줄 정의(`app.get(\n '…'`)도 위 정규식이 잡는다(\s*). 그 밖의 모양(app.use·app.route)은 등급 대상이 아니다 —
    // 쓰이면 이 줄이 빨개진다.
    assert.doesNotMatch(src, /\bapp\.(all|route)\(/, 'app.all/app.route 는 이 스캐너가 모른다 — 등급 표와 대조할 수 없다');
    // 2a-1 OAuth 길은 라우터 모듈이 붙인다(app.use) — 그 라우터의 스택을 걸어 모은 **실제** 경로를 더한다(인증-5 · 옛 판은 내보낸 목록을
    // 더해 목록 → 표만 봤다 — 라우터에만 있는 경로는 초록이었다) · 목록이 실제와 같은지는 아래 시험 · 목록이 닿는지는 test/auth-oauth-router.test.ts
    const { routes: oauth } = await walkOAuthRouter();
    const { missing, stale } = diff([...found, ...oauth], MCP_HTTP_ACCESS);
    assert.deepEqual({ missing, stale }, { missing: [], stale: [] }, `등급 없는: [${missing}] / 표에만: [${stale}]`);
    wellFormed('mcp-http', MCP_HTTP_ACCESS);
  });

  test('⭐ 4000 OAuth 하위 라우터 — 스택을 걸어 모은 실제 경로 = OAUTH_HTTP_ROUTES(양방향 · 리포트 #2211 인증-5)', async () => {
    const w = await walkOAuthRouter();
    // 걷기가 빈손으로 초록이 되지 않게 — 목록이 비어도 같이 비면 같아진다
    assert.ok(w.routes.length >= 10, `걸어서 모은 경로가 ${w.routes.length}개뿐 — express 층 모양이 바뀌었으면 walkStack 을 고칠 것`);
    assert.ok(w.alls.length >= 1, 'router.all(SDK authorize)을 못 찾았다 — 실제 요청 가르기가 헛돈다');
    assert.deepEqual(w.unknown, [], 'use 로 붙인 층의 경로를 모른다(정규식 경로 등) — 표와 대조할 수 없다');
    const listed: string[] = [...OAUTH_HTTP_ROUTES].sort();
    assert.deepEqual(
      { routerOnly: w.routes.filter((k) => !listed.includes(k)), listOnly: listed.filter((k) => !w.routes.includes(k)) },
      { routerOnly: [], listOnly: [] },
      '라우터(src/auth/oauth/router.ts · approve.ts)와 OAUTH_HTTP_ROUTES 가 다르다 — 경로를 더하거나 뺐으면 목록과 src/auth/access.ts 표를 같이',
    );
    // use 로 붙인 함수(라우터 아님)는 끝 핸들러가 아니어야 — 그 경로나 그 아래에 route 가 있다
    const paths = w.routes.map((k) => k.slice(k.indexOf(' ') + 1));
    const bare = w.uses.filter((u) => u !== '/' && !paths.some((p) => p === u || p.startsWith(`${u}/`)));
    assert.deepEqual(bare, [], 'use 로 붙인 함수 아래에 route 가 없다 — 끝 핸들러를 use 로 붙이면 표와 대조할 수 없다(route 로 붙일 것)');
  });
});

describe('② today 는 핸들러 소스와 양방향으로 맞는다', () => {
  test('REST — 검사를 부풀리지도 줄이지도 않는다', () => {
    const wrong: string[] = [];
    for (const { key, route } of routes) {
      const a = REST_ACCESS[key];
      if (!a) continue; // ①이 따로 빨개진다
      const srcText = String(route.handler);
      for (const c of MARKED) {
        const inCode = MARKERS[c].some((m) => srcText.includes(m));
        if (inCode !== a.today.includes(c)) wrong.push(`${key}: ${c} 표=${a.today.includes(c)} 코드=${inCode}`);
      }
      // 1회용 주소 경로는 모양으로도 알 수 있다.
      assert.equal(route.url.includes(':token'), a.today.includes('link_token'), `${key}: :token 경로와 link_token 은 짝`);
    }
    assert.deepEqual(wrong, [], '표의 today 가 핸들러와 다르다 — 코드가 바뀌었으면 표를, 표가 틀렸으면 표를 고칠 것');
  });

  test('REST — 셸 쓰기 문(shell_token · 2a-3 ③)은 다섯 경로 · 핸들러가 옛 기록만 함수(noteShellAuth)를 직접 부르지 않는다', () => {
    const claimed = Object.entries(REST_ACCESS).filter(([, a]) => a.today.includes('shell_token'));
    assert.ok(claimed.length >= 5, `shell_token 을 거는 경로가 ${claimed.length}개 — 표가 비었다`);
    const bare = routes.filter(({ route }) => /\bnoteShellAuth\b/.test(String(route.handler))).map(({ key }) => key);
    assert.deepEqual(bare, [], '기록만 하고 막지 않는 셸 경로 — gateShellWrite 로');
  });

  test('REST — 읽기 셋 문(read_token · 3단계 ②)은 네 경로 · 핸들러가 옛 기록만 함수(noteReadAuth)를 직접 부르지 않는다', () => {
    const claimed = Object.entries(REST_ACCESS).filter(([, a]) => a.today.includes('read_token')).map(([k]) => k).sort();
    assert.deepEqual(claimed, ['GET /agents/:id/inbox', 'GET /machines', 'GET /machines/:name', 'GET /workspaces/:ws/kanban/cards/:id/images/:image'], '문을 거는 경로 = 1단계 때 검사 없이 열어 둔 읽기 셋 + 칸반 카드의 이미지(에이전트가 본다)');
    const bare = routes.filter(({ route }) => /\bnoteReadAuth\b/.test(String(route.handler))).map(({ key }) => key);
    assert.deepEqual(bare, [], '세기만 하고 막지 않는 읽기 경로 — gateRead 로');
  });

  test('MCP 툴 — 큐레이터 문(curator_login)을 부풀리지도 줄이지도 않는다 · REST 엔 없다', () => {
    const { handlers } = makeToolHarness(TOOL_REGISTRARS);
    const wrong: string[] = [];
    let gated = 0;
    for (const [name, a] of Object.entries(TOOL_ACCESS)) {
      const h = handlers[name];
      if (!h) continue; // ①이 따로 빨개진다
      const inCode = String(h).includes(TOOL_CURATOR_MARKER);
      if (inCode) gated++;
      if (inCode !== a.today.includes('curator_login')) wrong.push(`${name}: 표=${a.today.includes('curator_login')} 코드=${inCode}`);
      assert.equal(a.grade === 'curator', a.today.includes('curator_login'), `${name}: 큐레이터 등급 툴과 curator_login 은 짝`);
      // 툴에는 주소·1회용 토큰 검사가 없다(그건 REST 운반 경로의 몫).
      assert.ok(!a.today.includes('lan_socket') && !a.today.includes('link_token'), `${name}: 툴에 lan/link 검사는 없다`);
    }
    assert.ok(gated >= 1, '큐레이터 문을 거는 툴을 하나도 못 찾았다 — 표지 이름이 바뀌었으면 TOOL_CURATOR_MARKER 를 고칠 것');
    assert.deepEqual(wrong, []);
    for (const t of [REST_ACCESS, MCP_HTTP_ACCESS]) for (const [k, a] of Object.entries(t)) assert.ok(!a.today.includes('curator_login'), `${k}: curator_login 은 툴만`);
  });
});

/** 경로 패턴 → 실제로 칠 주소(매개변수는 없는 값 — 검사가 먼저 막는지만 본다). */
const urlOf = (pattern: string) => pattern.replace(/:[A-Za-z]+/g, 'acl-x').replace(/\*$/, 'acl-x');

describe('③ 표가 검사한다고 적은 자리는 실제 요청으로 막힌다', () => {
  test('옛 hub_token 자리(쇼케이스 · 카테고리 · repo · 이미지) — HUB_TOKEN 을 켜도 키 때문에 401 이 되지 않는다(3단계 ② B — 읽지 않는다)', async () => {
    process.env.HUB_TOKEN = 'acl-secret';
    try {
      const keys = [
        'GET /workspaces/:ws/showcase-projects',
        'GET /workspaces/:ws/showcase-projects/:projectKey',
        'POST /tech/categories',
        'PATCH /tech/categories',
        'DELETE /tech/categories',
        'POST /workspaces/:ws/feature-guide-repo',
        'PATCH /workspaces/:ws/feature-guide-repo/branch',
        'POST /images',
      ];
      for (const key of keys) {
        assert.ok(REST_ACCESS[key], `${key}: 표에 있다`);
        const [method, pattern] = key.split(' ') as [string, string];
        const r = await app.inject({ method: method as 'GET', url: urlOf(pattern), remoteAddress: '192.168.0.5', headers: { 'content-type': 'application/json' }, payload: method === 'GET' ? undefined : '{}' });
        assert.notEqual(r.statusCode, 401, `${key}: off 앱 + HUB_TOKEN 켬 = 키 없이도 401 아님(${r.statusCode})`);
      }
      assert.equal(REST_ACCESS['GET /workspaces/:ws/showcase-projects'].grade, 'public', '쇼케이스 = 공개 읽기(Q3)');
    } finally {
      delete process.env.HUB_TOKEN;
    }
  });

  test('lan_socket — 사설망 밖 주소는 403 lan_only, 사설망은 통과 · 전달 헤더로는 못 속인다(④)', async () => {
    const claimed = Object.entries(REST_ACCESS).filter(([, a]) => a.today.includes('lan_socket'));
    assert.ok(claimed.length >= 5, `lan_socket 을 거는 경로가 ${claimed.length}개 — 표가 비었다`);
    for (const [key] of claimed) {
      const [method, pattern] = key.split(' ') as [string, string];
      const url = urlOf(pattern);
      const outside = await app.inject({ method: method as 'GET', url, remoteAddress: '203.0.113.7' });
      assert.equal(outside.statusCode, 403, `${key}: 사설망 밖이면 403`);
      assert.equal(outside.json().error, 'lan_only', `${key}: 거부 이유는 lan_only`);
      // ④ — 사설망 밖 소켓이 X-Forwarded-For 에 사설 주소를 넣어도 안 믿는다(옛 clientIpOf 는 믿었다).
      const spoofed = await app.inject({
        method: method as 'GET',
        url,
        remoteAddress: '203.0.113.7',
        headers: { 'x-forwarded-for': '192.168.0.9' },
      });
      assert.equal(spoofed.statusCode, 403, `${key}: X-Forwarded-For 로 사설망인 척해도 403`);
      const inside = await app.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5' });
      assert.ok(
        !(inside.statusCode === 403 && inside.json().error === 'lan_only'),
        `${key}: 사설망이면 주소 검사는 통과해야`,
      );
    }
  });

  test('④ 신뢰 앞단(HUB_TRUSTED_PROXIES)이 넣은 헤더는 믿는다 — 앞단 뒤의 실제 상대로 사설망을 판정', async () => {
    const url = urlOf('/files/download/:token');
    process.env.HUB_TRUSTED_PROXIES = '203.0.113.7';
    try {
      // 앞단(203.0.113.7)이 사설망 밖 상대(198.51.100.4)를 전달 → 403
      const outside = await app.inject({
        method: 'GET',
        url,
        remoteAddress: '203.0.113.7',
        headers: { 'x-forwarded-for': '198.51.100.4' },
      });
      assert.equal(outside.statusCode, 403);
      // 앞단이 사설망 상대를 전달 → 주소 검사 통과(토큰이 없어서 다른 이유로 거부된다)
      const inside = await app.inject({
        method: 'GET',
        url,
        remoteAddress: '203.0.113.7',
        headers: { 'x-forwarded-for': '192.168.0.9' },
      });
      assert.notEqual(inside.statusCode, 403);
      // 클라이언트가 직접 써 넣은 왼쪽 값은 못 쓴다 — 오른쪽(앞단이 본 상대)이 사설망 밖이면 403
      const forged = await app.inject({
        method: 'GET',
        url,
        remoteAddress: '203.0.113.7',
        headers: { 'x-forwarded-for': '192.168.0.9, 198.51.100.4' },
      });
      assert.equal(forged.statusCode, 403);
    } finally {
      delete process.env.HUB_TRUSTED_PROXIES;
    }
  });

  test('MCP curator_login 툴 — 목록 밖 로그인 갈래(친구 연결 꼴) 세션은 unauthorized · 이 허브 로그인 세션은 아니다 · HUB_TOKEN 은 상관없다', async () => {
    const { handlers } = makeToolHarness(TOOL_REGISTRARS);
    const callAs = async (name: string, sid: string) =>
      JSON.parse((await (handlers[name] as (a: unknown, e: unknown) => Promise<{ content: Array<{ text: string }> }>)({}, { sessionId: sid })).content[0].text);
    setSessionAuth('acl-friend', { kind: 'friend' as SessionAuth['kind'], ip: '192.168.0.5' });
    setSessionAuth('acl-login', { kind: 'oauth', userId: 'u1', familyId: 'f1', clientId: 'c1', ip: '192.168.0.5' });
    process.env.HUB_TOKEN = 'acl-secret';
    try {
      const claimed = Object.entries(TOOL_ACCESS).filter(([, a]) => a.today.includes('curator_login'));
      assert.ok(claimed.length >= 5, `curator_login 을 거는 툴이 ${claimed.length}개 — 표가 비었다`);
      for (const [name] of claimed) {
        assert.equal((await callAs(name, 'acl-friend')).error, 'unauthorized', `${name}: 목록 밖 갈래`);
        assert.notEqual((await callAs(name, 'acl-login')).error, 'unauthorized', `${name}: 이 허브의 로그인(키 없이)`);
      }
    } finally {
      delete process.env.HUB_TOKEN;
      forgetSessionAuth('acl-friend');
      forgetSessionAuth('acl-login');
    }
  });
});

// 2a-3 ③ — shell_token 은 실제로 막는다(로그인 모드 session + 계정 ≥ 1 인 앱 · 그 밖의 모드는 기록만 — 이 파일의 다른 앱은 off).
// 맨 끝에 둔다: 계정을 만든다(off 앱의 관문엔 상관없다). 갈래마다의 판정 · 본문 · 운영 토큰 = test/auth-2a3-shell.test.ts.
describe('③ shell_token — 로그인 모드 허브의 셸 쓰기는 토큰 없이 401', () => {
  test('⭐ 표에 shell_token 인 경로마다: session + 계정 = 머리 없음 · 허브 꼴 아닌 Bearer 401 · off 앱은 401 이 아니다', async () => {
    createOrResetOwner({ id: newUserId(), login: 'acl-owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    const sess = await buildApiApp({ loginMode: 'session', hostPolicy: null });
    await sess.ready();
    try {
      const claimed = Object.entries(REST_ACCESS).filter(([, a]) => a.today.includes('shell_token'));
      assert.ok(claimed.length >= 5, `shell_token 을 거는 경로가 ${claimed.length}개 — 표가 비었다`);
      for (const [key] of claimed) {
        const [method, pattern] = key.split(' ') as [string, string];
        const url = urlOf(pattern);
        const none = await sess.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5' });
        assert.equal(none.statusCode, 401, `${key}: 머리 없이 401`);
        assert.equal(none.json().error, 'login_required', `${key}: login_required`);
        assert.equal(none.headers['www-authenticate'], 'Bearer', `${key}: WWW-Authenticate`);
        const other = await sess.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5', headers: { authorization: 'Bearer nope' } });
        assert.equal(other.statusCode, 401, `${key}: 허브 꼴 아닌 Bearer 도 401`);
        const off = await app.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5' });
        assert.notEqual(off.statusCode, 401, `${key}: off 앱은 기록만(401 아님)`);
      }
    } finally {
      await sess.close();
    }
  });
});

// 3단계 ② — read_token 도 실제로 막는다(위 shell_token 과 같은 자리 · 계정은 위 describe 가 만들었다). 갈래마다의 판정 · 본문 · 운영 예외 = test/auth-stage3-gate.test.ts.
describe('③ read_token — 로그인 모드 허브의 읽기 셋은 토큰 없이 401', () => {
  test('⭐ 표에 read_token 인 경로마다: session + 계정 = 머리 없음 · 허브 꼴 아닌 Bearer 401 · off 앱은 401 이 아니다', async () => {
    if (accountCount() === 0) createOrResetOwner({ id: newUserId(), login: 'acl-owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    const sess = await buildApiApp({ loginMode: 'session', hostPolicy: null });
    await sess.ready();
    try {
      const claimed = Object.entries(REST_ACCESS).filter(([, a]) => a.today.includes('read_token'));
      assert.equal(claimed.length, 4, `read_token 을 거는 경로가 ${claimed.length}개`);
      for (const [key] of claimed) {
        const [method, pattern] = key.split(' ') as [string, string];
        const url = urlOf(pattern);
        const none = await sess.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5' });
        assert.equal(none.statusCode, 401, `${key}: 머리 없이 401`);
        assert.equal(none.json().error, 'login_required', `${key}: login_required`);
        assert.equal(none.headers['www-authenticate'], 'Bearer', `${key}: WWW-Authenticate`);
        const other = await sess.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5', headers: { authorization: 'Bearer nope' } });
        assert.equal(other.statusCode, 401, `${key}: 허브 꼴 아닌 Bearer 도 401`);
        const off = await app.inject({ method: method as 'GET', url, remoteAddress: '192.168.0.5' });
        assert.notEqual(off.statusCode, 401, `${key}: off 앱은 세기만(401 아님)`);
      }
    } finally {
      await sess.close();
    }
  });
});
