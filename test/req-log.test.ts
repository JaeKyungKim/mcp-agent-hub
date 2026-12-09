// REST 요청량 집계 — 2026-09-18 측정이 드러낸 구멍을 고정한다.
//
// 구멍: `Fastify({ logger: false })` 라 REST 요청이 로그에 **한 줄도 안 남았다.**
// 그래서 대시보드 폴링이 실제 이벤트의 약 1,000배(시간당 2,160회 vs 2건)를 묻고 있는데도
// 그 사실을 서버에서 확인할 수 없었고, 줄이는 개선을 넣어도 **얼마나 줄었는지 알 수 없다.**
//
// 이 테스트가 지키는 것 둘:
//   ① 집계 키는 **경로 패턴**이다 — 원시 URL 이면 호출마다 키가 갈라져 집계가 무의미해진다
//   ② 훅이 실제로 **배선돼 있다** — 순수 함수만 초록인 채 아무것도 안 세는 상태를 막는다
//
// 2026-10-23 `[HTTP] Clients(5m)`(누가 부르나 · docs/DESIGN-rest-lock.md §2-1) — 아래 "누가 부르나" 절들:
//   ③ 주소(resolveClientIp 의 값) · Origin · 자기신고(믿지 않은 X-Forwarded-For) 를 따로 센다 · 자기신고는 판정에 안 쓴다
//   ④ 줄 꼴 · 줄 상한(상위 N + `+K more`) · 키 수 상한(헤더 값이 키라 아무나 늘린다) · 5분 창마다 전부 비운다
//   ⑤ 배선(진짜 요청 · 404 · 사전 요청) · 응답 바이트 무변화
import './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

import {
  requestKey,
  countRequest,
  drainReqCounts,
  countClient,
  drainClientCounts,
  formatClientCounts,
  originKey,
  MAX_TRACKED_KEYS,
  OVERFLOW_KEY,
  CLIENT_LINE_MAX,
} from '../src/api/req-log';
import { buildApiApp, drainHttpSummaryLines } from '../src/api/index';
import { clientIpOf } from '../src/util/client-ip';

describe('집계 키 — 경로 패턴을 쓴다', () => {
  test('⭐ 쿼리·id 가 달라도 같은 키가 된다 — 이게 아니면 집계가 안 된다', () => {
    assert.equal(requestKey('GET', '/messages'), 'GET /messages');
    assert.equal(requestKey('GET', '/reports/:id'), 'GET /reports/:id');
  });

  test('메서드가 다르면 다른 키 — GET 조회와 POST 업로드는 성격이 다르다', () => {
    assert.notEqual(requestKey('GET', '/images'), requestKey('POST', '/images'));
  });

  test('⭐ 매칭 안 된 요청(404)도 센다 — UI 가 없는 엔드포인트를 부르는 신호다', () => {
    assert.equal(requestKey('GET', undefined), 'GET (no route)');
  });
});

describe('집계 상태 — 읽기와 비우기는 한 번에', () => {
  test('센 만큼 나온다', () => {
    drainReqCounts();
    countRequest('GET', '/messages');
    countRequest('GET', '/messages');
    countRequest('GET', '/agents');
    assert.deepEqual(drainReqCounts(), { 'GET /messages': 2, 'GET /agents': 1 });
  });

  test('⭐ drain 은 비운다 — 안 비우면 수가 영원히 누적돼 "직전 창"이 거짓이 된다', () => {
    drainReqCounts();
    countRequest('GET', '/messages');
    drainReqCounts();
    assert.deepEqual(drainReqCounts(), {});
  });

  test('돌려준 스냅샷은 내부 상태와 분리돼 있다', () => {
    drainReqCounts();
    countRequest('GET', '/x');
    const snap = drainReqCounts();
    countRequest('GET', '/x');
    assert.equal(snap['GET /x'], 1, '나중 호출이 앞서 받은 스냅샷을 바꾸면 안 된다');
  });
});

describe('⭐ 배선 — 훅이 실제로 세는가 (순수 함수만 초록인 상태 방지)', () => {
  let app: FastifyInstance;

  before(async () => {
    app = await buildApiApp();
    await app.ready();
  });
  after(async () => {
    try {
      await app?.close();
    } catch {
      // best-effort
    }
  });

  test('실제 요청을 흘리면 경로 패턴으로 집계된다', async () => {
    drainReqCounts();
    await app.inject({ method: 'GET', url: '/workspaces' });
    await app.inject({ method: 'GET', url: '/workspaces' });
    await app.inject({ method: 'GET', url: '/tools' });
    const counts = drainReqCounts();
    assert.equal(counts['GET /workspaces'], 2, '같은 엔드포인트 2회가 한 키로 모여야 한다');
    assert.equal(counts['GET /tools'], 1);
  });

  test('⭐ 쿼리스트링이 키를 가르지 않는다 — 폴링 집계의 전제', async () => {
    drainReqCounts();
    await app.inject({ method: 'GET', url: '/messages?workspace=ws1&limit=50' });
    await app.inject({ method: 'GET', url: '/messages?workspace=ws2&limit=10' });
    const counts = drainReqCounts();
    assert.equal(counts['GET /messages'], 2, '쿼리가 달라도 한 키여야 한다');
  });

  test('없는 경로도 셈에 잡힌다', async () => {
    drainReqCounts();
    await app.inject({ method: 'GET', url: '/definitely-not-a-route' });
    assert.equal(drainReqCounts()['GET (no route)'], 1);
  });
});

// ── 누가 부르나(`[HTTP] Clients(5m)` · 2026-10-23) ──────────────────────────────────────────
const none = () => new Set<string>();
const proxyTrusted = () => new Set(['127.0.0.1']);
const reqSum = (t: Record<string, Record<string, number>>) =>
  Object.values(t).reduce((n, paths) => n + Object.values(paths).reduce((m, c) => m + c, 0), 0);

describe('누가 부르나 — 주소 · Origin · 자기신고를 따로 센다', () => {
  test('⭐ 주소별 · 경로별로 센다 — 대시보드(루프백)와 에이전트 셸(LAN)이 갈린다', () => {
    drainClientCounts();
    countClient('127.0.0.1', undefined, undefined, 'GET /agents', none);
    countClient('127.0.0.1', undefined, undefined, 'GET /agents', none);
    countClient('::ffff:192.168.0.5', undefined, undefined, 'GET /agents/:id/inbox', none);
    countClient('192.168.0.5', undefined, undefined, 'GET /scripts/:file', none);
    assert.deepEqual(drainClientCounts(), {
      clients: {
        '127.0.0.1': { 'GET /agents': 2 },
        '192.168.0.5': { 'GET /agents/:id/inbox': 1, 'GET /scripts/:file': 1 },
      },
      origins: {},
      forwarded: {},
    });
  });

  test('⭐ Origin 이 있는 요청만 출처별로 따로 센다 — CORS 를 실제로 쓰는 쪽', () => {
    drainClientCounts();
    countClient(
      '192.168.0.7',
      undefined,
      'https://showcase.example',
      'GET /workspaces/:ws/showcase-projects',
      none,
    );
    countClient('127.0.0.1', undefined, 'https://hub:5173', 'POST /reports/:id/status', none);
    countClient('127.0.0.1', undefined, undefined, 'GET /agents', none);
    const s = drainClientCounts();
    assert.deepEqual(s.origins, {
      'https://showcase.example': { 'GET /workspaces/:ws/showcase-projects': 1 },
      'https://hub:5173': { 'POST /reports/:id/status': 1 },
    });
    assert.equal(reqSum(s.clients), 3, 'Origin 이 있어도 주소 칸에는 그대로 센다');
  });

  test('⭐ 믿지 않은 X-Forwarded-For 는 자기신고로만 — 주소 칸은 소켓 그대로(판정과 같은 값)', () => {
    drainClientCounts();
    // 대시보드 5173 프록시(xfwd)가 붙인 모양 — 브라우저가 헤더를 안 보냈으면 브라우저 주소 하나
    countClient('127.0.0.1', '192.168.0.50', undefined, 'GET /agents', none);
    // 먼저 써 넣은 값 뒤에 프록시가 붙인다 — 오른쪽 끝이 프록시가 본 상대
    countClient('127.0.0.1', '10.9.9.9, 192.168.0.50', undefined, 'GET /flow-graph', none);
    // LAN 셸이 직접 헤더를 넣어도 주소 칸은 소켓
    countClient('192.168.0.5', '1.2.3.4', undefined, 'GET /agents/:id/inbox', none);
    // 모양이 아닌 값은 로그 줄에 그대로 싣지 않는다
    countClient('192.168.0.5', 'evil\nline', undefined, 'GET /agents/:id/inbox', none);
    const s = drainClientCounts();
    assert.deepEqual(s.clients, {
      '127.0.0.1': { 'GET /agents': 1, 'GET /flow-graph': 1 },
      '192.168.0.5': { 'GET /agents/:id/inbox': 2 },
    });
    assert.deepEqual(s.forwarded, {
      '192.168.0.50←127.0.0.1': { 'GET /agents': 1, 'GET /flow-graph': 1 },
      '1.2.3.4←192.168.0.5': { 'GET /agents/:id/inbox': 1 },
      '(모양 아님)←192.168.0.5': { 'GET /agents/:id/inbox': 1 },
    });
  });

  test('HUB_TRUSTED_PROXIES 의 앞단이 보낸 것은 자기신고가 아니다 — 주소 칸이 그 값(판정과 같은 값)', () => {
    drainClientCounts();
    countClient('127.0.0.1', '192.168.0.50', undefined, 'GET /agents', proxyTrusted);
    const s = drainClientCounts();
    assert.deepEqual(s.clients, { '192.168.0.50': { 'GET /agents': 1 } });
    assert.deepEqual(s.forwarded, {});
  });

  test('신뢰 목록은 X-Forwarded-For 가 있을 때만 읽는다 — 대부분의 요청에 하는 일은 맵 증가뿐', () => {
    drainClientCounts();
    let reads = 0;
    const counted = () => (reads++, new Set<string>());
    for (let i = 0; i < 5; i++)
      countClient('127.0.0.1', undefined, undefined, 'GET /agents', counted);
    assert.equal(reads, 0);
    countClient('127.0.0.1', '192.168.0.50', undefined, 'GET /agents', counted);
    assert.equal(reads, 1);
    drainClientCounts();
  });

  test('Origin 키는 출력 가능한 ASCII 만 · 길이 상한(넘으면 끝에 ~)', () => {
    assert.equal(originKey(undefined), undefined);
    assert.equal(originKey(''), undefined);
    assert.equal(originKey('https://a.example:5173'), 'https://a.example:5173');
    assert.equal(originKey('null'), 'null', '샌드박스 iframe · file:// 의 출처');
    assert.equal(originKey('https://a.example\u0007 x'), 'https://a.example??x');
    assert.equal(originKey('https://가.example'), 'https://?.example');
    // 줄의 구분자로 다른 칸(`a=1(GET /x=1), b=…`)을 흉내 내지 못한다
    assert.equal(originKey('https://a=9(GET /x=9), 10.0.0.1'), 'https://a?9?GET?/x?9???10.0.0.1');
    assert.equal(originKey('x'.repeat(150)), `${'x'.repeat(100)}~`);
    assert.equal(originKey(['https://a', 'https://b']), 'https://a');
  });

  test('⭐ 키 수 상한 — 헤더 값이 키라 아무나 늘린다 · 넘친 요청은 한 칸에(잃지 않는다)', () => {
    drainClientCounts();
    for (let i = 0; i < MAX_TRACKED_KEYS + 50; i++)
      countClient(
        '127.0.0.1',
        `10.0.${i >> 8}.${i & 255}`,
        `https://o${i}.example`,
        'GET /agents',
        none,
      );
    const s = drainClientCounts();
    for (const [name, t] of [
      ['origins', s.origins],
      ['forwarded', s.forwarded],
    ] as const) {
      assert.equal(Object.keys(t).length, MAX_TRACKED_KEYS + 1, `${name} — 상한 + 넘친 칸 하나`);
      assert.deepEqual(t[OVERFLOW_KEY], { 'GET /agents': 50 }, `${name} — 넘친 요청이 한 칸에`);
      assert.equal(reqSum(t), MAX_TRACKED_KEYS + 50, `${name} — 요청 수는 하나도 안 잃는다`);
    }
  });

  test('`__proto__` 같은 헤더 값도 그냥 키다 — 객체 원형을 건드리지 않는다', () => {
    drainClientCounts();
    countClient('127.0.0.1', undefined, '__proto__', 'GET /agents', none);
    const s = drainClientCounts();
    assert.deepEqual(Object.keys(s.origins), ['__proto__']);
    assert.equal(Object.getPrototypeOf(s.origins), Object.prototype);
    assert.equal(({} as Record<string, unknown>)['GET /agents'], undefined);
  });

  test('⭐ drain 은 셋 다 비운다 · 돌려준 스냅샷은 내부 상태와 분리돼 있다', () => {
    drainClientCounts();
    countClient('127.0.0.1', '192.168.0.50', 'https://a.example', 'GET /agents', none);
    const snap = drainClientCounts();
    assert.deepEqual(drainClientCounts(), { clients: {}, origins: {}, forwarded: {} });
    countClient('127.0.0.1', '192.168.0.50', 'https://a.example', 'GET /agents', none);
    assert.equal(
      snap.clients['127.0.0.1']['GET /agents'],
      1,
      '나중 호출이 앞서 받은 스냅샷을 바꾸면 안 된다',
    );
    assert.equal(snap.origins['https://a.example']['GET /agents'], 1);
    drainClientCounts();
  });
});

describe('누가 부르나 — 줄 꼴 · 줄 상한', () => {
  const empty = { clients: {}, origins: {}, forwarded: {} };

  test('요청이 0 이면 null — 조용한 창에 줄을 만들지 않는다', () => {
    assert.equal(formatClientCounts(empty), null);
  });

  test('⭐ 줄 꼴 — Reqs(5m) 와 같은 결(total=N — 키=수, … · 큰 순) · 칸은 " · " 로', () => {
    const line = formatClientCounts({
      clients: {
        '127.0.0.1': { 'GET /flow-graph': 3, 'GET /agents': 5 },
        '192.168.0.5': { 'GET /agents/:id/inbox': 9 },
      },
      origins: { 'https://hub:5173': { 'POST /reports/:id/status': 2 } },
      forwarded: { '192.168.0.50←127.0.0.1': { 'GET /agents': 5, 'GET /flow-graph': 3 } },
    });
    assert.equal(
      line,
      'total=17 — 192.168.0.5=9(GET /agents/:id/inbox=9), 127.0.0.1=8(GET /agents=5, GET /flow-graph=3)' +
        ' · Origin: https://hub:5173=2(POST /reports/:id/status=2)' +
        ' · 자기신고 XFF: 192.168.0.50←127.0.0.1=8(GET /agents=5, GET /flow-graph=3)',
    );
  });

  test('Origin · 자기신고 칸은 있을 때만', () => {
    assert.equal(
      formatClientCounts({ ...empty, clients: { '192.168.0.5': { 'GET /agents/:id/inbox': 1 } } }),
      'total=1 — 192.168.0.5=1(GET /agents/:id/inbox=1)',
    );
  });

  test('⭐ 상한 — 키는 상위 N 개 + `+K more(N req)` · 경로는 키마다 상위 M 개 + `+K more`', () => {
    const line = formatClientCounts(
      {
        clients: {
          a: { 'GET /x': 5, 'GET /y': 4, 'GET /z': 1 },
          b: { 'GET /x': 3 },
          c: { 'GET /x': 2 },
          d: { 'GET /x': 1 },
        },
        origins: { o1: { 'GET /x': 2 }, o2: { 'GET /x': 1 } },
        forwarded: { f1: { 'GET /x': 1 } },
      },
      { clients: 2, origins: 1, forwarded: 1, paths: 1 },
    );
    assert.equal(
      line,
      'total=16 — a=10(GET /x=5, +2 more), b=3(GET /x=3), +2 more(3 req)' +
        ' · Origin: o1=2(GET /x=2), +1 more(1 req) · 자기신고 XFF: f1=1(GET /x=1)',
    );
  });

  test('⭐ 줄 길이는 키가 늘어도 자라지 않는다 — 칸마다 키가 상한까지 차고 글자가 가장 길어도', () => {
    const big = (keys: number) => {
      const t = (mk: (i: number) => string) =>
        Object.fromEntries(
          Array.from({ length: keys }, (_, i) => [
            mk(i),
            Object.fromEntries(
              Array.from({ length: 40 }, (_, j) => [`GET /route-${j}/:with/:params`, 1000 + j]),
            ),
          ]),
        );
      return {
        clients: t((i) => `fe80:0000:0000:0000:0000:0000:${String(i).padStart(4, '0')}:0001`),
        origins: t((i) => `${'o'.repeat(96)}${String(i).padStart(4, '0')}~`),
        forwarded: t(
          (i) => `fe80:0000:0000:0000:0000:0000:${String(i).padStart(4, '0')}:0001←127.0.0.1`,
        ),
      };
    };
    const few = formatClientCounts(big(CLIENT_LINE_MAX.clients + 1))!;
    const many = formatClientCounts(big(MAX_TRACKED_KEYS + 1))!;
    assert.ok(
      many.length - few.length < 30,
      `키 수가 늘어도 줄은 숫자 몇 자만 달라야 한다 (${few.length} → ${many.length})`,
    );
    assert.ok(many.length < 8000, `줄 길이 상한 (${many.length})`);
  });
});

describe('5분 창 — 두 줄을 같이 찍고 전부 비운다', () => {
  test('⭐ Reqs · Clients 두 줄 · 다음 창은 빈 배열', () => {
    drainHttpSummaryLines();
    countRequest('GET', '/agents');
    countClient('127.0.0.1', undefined, undefined, 'GET /agents', none);
    assert.deepEqual(drainHttpSummaryLines(), [
      '[HTTP] Reqs(5m): total=1 — GET /agents=1',
      '[HTTP] Clients(5m): total=1 — 127.0.0.1=1(GET /agents=1)',
    ]);
    assert.deepEqual(
      drainHttpSummaryLines(),
      [],
      '찍은 창은 비워져야 한다 — 안 비우면 다음 줄이 거짓이 된다',
    );
  });

  test('Clients 집계만 남아 있어도 비운다 — 조용한 창에서 누적되지 않는다', () => {
    drainHttpSummaryLines();
    countClient('192.168.0.5', undefined, undefined, 'GET /agents/:id/inbox', none);
    assert.deepEqual(drainHttpSummaryLines(), [
      '[HTTP] Clients(5m): total=1 — 192.168.0.5=1(GET /agents/:id/inbox=1)',
    ]);
    assert.deepEqual(drainHttpSummaryLines(), []);
  });
});

describe('⭐ 배선 — 누가 부르나도 진짜 요청으로 센다 · 응답은 그대로', () => {
  let app: FastifyInstance;
  const saved = process.env.HUB_TRUSTED_PROXIES;

  before(async () => {
    delete process.env.HUB_TRUSTED_PROXIES; // 라이브와 같은 조건(비어 있음 = 아무도 안 믿는다)
    app = await buildApiApp();
    await app.ready();
  });
  after(async () => {
    if (saved === undefined) delete process.env.HUB_TRUSTED_PROXIES;
    else process.env.HUB_TRUSTED_PROXIES = saved;
    try {
      await app?.close();
    } catch {
      // best-effort
    }
  });

  test('소켓 주소 · Origin · 자기신고가 진짜 요청에서 잡힌다(404 도)', async () => {
    drainClientCounts();
    await app.inject({ method: 'GET', url: '/workspaces', remoteAddress: '192.168.0.5' });
    await app.inject({
      method: 'GET',
      url: '/workspaces?x=1',
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '192.168.0.50', origin: 'https://hub.example:5173' },
    });
    await app.inject({
      method: 'GET',
      url: '/definitely-not-a-route',
      remoteAddress: '192.168.0.5',
    });
    const s = drainClientCounts();
    assert.deepEqual(s.clients, {
      '192.168.0.5': { 'GET /workspaces': 1, 'GET (no route)': 1 },
      '127.0.0.1': { 'GET /workspaces': 1 },
    });
    assert.deepEqual(s.origins, { 'https://hub.example:5173': { 'GET /workspaces': 1 } });
    assert.deepEqual(s.forwarded, { '192.168.0.50←127.0.0.1': { 'GET /workspaces': 1 } });
  });

  test('⭐ HUB_TRUSTED_PROXIES 를 켜면 주소 칸 = 판정 주소(XFF 값) — 집계와 판정이 갈라지지 않는다(env 를 실제로 읽는다)', async () => {
    // 돌연변이로 확인: countClient 의 기본 신뢰 목록을 빈 집합으로 바꿔도 다른 시험은 초록이었다(env 를 지우고 돌거나 목록을 직접 넘긴다).
    process.env.HUB_TRUSTED_PROXIES = '127.0.0.1';
    try {
      drainClientCounts();
      const headers = { 'x-forwarded-for': '10.9.9.9, 192.168.0.50' };
      await app.inject({ method: 'GET', url: '/workspaces', remoteAddress: '127.0.0.1', headers });
      const judged = clientIpOf({ socket: { remoteAddress: '127.0.0.1' }, headers });
      assert.equal(judged, '192.168.0.50', '신뢰 앞단이면 판정 주소 = 그 앞단이 본 상대');
      const s = drainClientCounts();
      assert.deepEqual(s.clients, { [judged]: { 'GET /workspaces': 1 } });
      assert.deepEqual(s.forwarded, {}, '믿은 값은 자기신고가 아니다');
    } finally {
      delete process.env.HUB_TRUSTED_PROXIES; // before() 와 같은 조건으로 되돌린다
    }
  });

  test('G3 — 교차 출처 사전 요청(OPTIONS)은 허용 헤더 없이 끝나고, 출처는 그대로 잡힌다', async () => {
    // 10-26 CORS 를 뺐다(src/api/index.ts) — 옛 시험은 여기서 2xx 를 기대했다(@fastify/cors 가 답했다).
    drainClientCounts();
    drainReqCounts();
    const r = await app.inject({
      method: 'OPTIONS',
      url: '/workspaces',
      remoteAddress: '192.168.0.7',
      headers: { origin: 'https://other.example', 'access-control-request-method': 'POST' },
    });
    assert.ok(r.statusCode >= 400, `사전 요청이 받아들여지면 안 된다(응답 ${r.statusCode})`);
    assert.equal(r.headers['access-control-allow-origin'], undefined, '허용 출처 헤더가 없어야 한다');
    assert.equal(r.headers['access-control-allow-methods'], undefined, '허용 메서드 헤더가 없어야 한다');
    const s = drainClientCounts();
    const paths = s.origins['https://other.example'];
    assert.ok(paths, '사전 요청의 출처가 잡혀야 한다');
    const [key] = Object.keys(paths);
    assert.match(key, /^OPTIONS /);
    assert.equal(drainReqCounts()[key], 1, 'Reqs(5m) 와 같은 키');
  });

  test('G3 — 교차 출처 GET 의 응답에 Access-Control-Allow-Origin 이 없다(브라우저가 남의 페이지에 응답을 넘기지 않는다)', async () => {
    // 돌연변이로 확인: src/api/index.ts 에 허용 출처 '*'(옛 `@fastify/cors` 가 하던 것 · 10-28 의존성도 뺐다)를 되살리면 빨강.
    const r = await app.inject({
      method: 'GET',
      url: '/workspaces',
      remoteAddress: '192.168.0.7',
      headers: { origin: 'https://other.example' },
    });
    assert.equal(r.statusCode, 200, '요청 자체는 그대로 처리된다(curl · 같은 출처 프록시는 무관)');
    assert.equal(r.headers['access-control-allow-origin'], undefined);
    drainClientCounts();
    drainReqCounts();
  });

  test('⭐ 응답 바이트 무변화 — 주소 · Origin · X-Forwarded-For 가 달라도 본문 · 상태 · 헤더가 같다(CORS 헤더만 빼고)', async () => {
    const plain = await app.inject({
      method: 'GET',
      url: '/workspaces',
      remoteAddress: '127.0.0.1',
    });
    const marked = await app.inject({
      method: 'GET',
      url: '/workspaces',
      remoteAddress: '192.168.0.5',
      headers: { 'x-forwarded-for': '10.9.9.9, 192.168.0.50', origin: 'https://hub.example:5173' },
    });
    assert.equal(marked.statusCode, plain.statusCode);
    assert.equal(marked.body, plain.body);
    const comparable = (h: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(h).filter(
          ([k]) => !['date', 'vary'].includes(k) && !k.startsWith('access-control-'),
        ),
      );
    assert.deepEqual(comparable(marked.headers), comparable(plain.headers));
    drainClientCounts();
  });

  test('⭐ 세는 훅은 reply 를 받지 않는다 — 두 응답을 견주는 시험은 훅이 둘 다에 같은 헤더를 달면 못 본다(정적 게이트)', () => {
    // 돌연변이로 확인: 훅이 `reply.header(...)` 를 달아도 위 시험은 초록이었다(두 응답에 똑같이 붙는다).
    const src = readFileSync('src/api/index.ts', 'utf8');
    const hooks = [
      // 센 주소를 관리 탭 이용 통계에도 넘긴다(11-21 · `const ip = countClient(…)` → noteRestClient(ip)) — 훅의 인자는 그대로 req 하나
      ...src.matchAll(/app\.addHook\('onRequest', async \(([^)]*)\) => \{\s*(?:const ip = )?countClient\(/g),
    ];
    assert.equal(
      hooks.length,
      1,
      '누가 부르나 훅(countClient 를 부르는 onRequest)을 하나 찾아야 한다 — 0 이면 이 게이트가 고장',
    );
    assert.equal(hooks[0][1].trim(), 'req', '훅이 reply 를 받으면 응답을 바꿀 수 있다 — 읽기만');
  });
});
