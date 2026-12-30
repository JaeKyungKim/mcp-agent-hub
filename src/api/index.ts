import Fastify, { type FastifyInstance, type RouteOptions } from 'fastify';
import { normalizeTimestamps } from './helpers';
import { registerWorkspaceRoutes } from './routes/workspaces';
import { registerAgentRoutes } from './routes/agents';
import { registerMessageRoutes } from './routes/messages';
import { registerContextRoutes } from './routes/context';
import { registerFlowRoutes } from './routes/flow';
import { registerShowcaseRoutes } from './routes/showcase';
import { registerReportRoutes } from './routes/reports';
import { registerImageRoutes } from './routes/images';
import { registerFeatureGuideRoutes } from './routes/feature-guides';
import { registerTechRoutes } from './routes/tech';
import { registerSearchRoutes } from './routes/search';
import { registerMiscRoutes } from './routes/misc';
import { registerAgentScriptRoutes } from './routes/agent-scripts';
import { registerSseMonitorRoutes } from './routes/sse-monitor';
import { fileRoutes, registerFileAdminRoutes } from './routes/files';
import { registerMachineRoutes } from './routes/machines';
import { registerKanbanRoutes } from './routes/kanban';
import { registerScenarioRoutes } from './routes/scenarios';
import { registerDeviceRoutes } from './routes/devices';
import { registerAuthRoutes } from './routes/auth';
import { registerAdminRoutes } from './routes/admin';
import { loginMode, type LoginMode } from '../auth/mode';
import { prepareSetupCode } from '../auth/setup';
import { prepareDeviceCode } from '../auth/oauth/device-code';
import { installAuthGate } from '../auth/gate';
import { rotateOpsToken } from '../auth/ops-token';
import { drainShellSummary } from '../auth/shell-auth';
import { prepareKeysDir } from '../auth/key-folder';
import { installAccessLog } from '../auth/access-log';
import {
  countRequest,
  drainReqCounts,
  drainCheap304,
  countClient,
  drainClientCounts,
  formatClientCounts,
  requestKey,
} from './req-log';
import { computeEtag, isNotModified } from './etag';
import { noteRestClient, noteRestRequest } from '../admin/stats';
// 포맷은 MCP 쪽 Calls(5m) 과 **같은 함수**를 쓴다 — 두 집계 줄이 다른 모양이면 읽는 사람이
// 매번 다시 배워야 하고, 로직이 갈라지면 어느 쪽이 맞는지 판정할 수단이 없다.
import { formatCallCounts } from '../mcp/session-log';
import { hubTls, hubScheme } from '../util/hub-tls';
import { hubBindHost } from '../util/bind-host';
import { hubApiPort, hubMcpPort } from '../util/ports';
import { hostPolicy, hostAllowed, hostForLog, HOST_REJECTED_MESSAGE, type HostPolicy } from '../util/host-check';
import http from 'node:http';
import type https from 'node:https';
import { keepAliveOnConnection, listenDual } from '../util/dual-port';
import { sinceNodeStart } from '../util/boot-timing';
import { createPlainRestGuide } from './plain-guide';
import { log, errorMessage, guardJob } from '../util/log';
import { requestLang } from './req-lang';
import { tr, withLang } from '../i18n';
import { EV } from '../util/log-events';

/** 오류 처리기가 이미 찍은 요청 — onResponse 가 같은 5xx 를 두 번 찍지 않게(WeakSet · 요청이 끝나면 사라진다) */
const serverErrorLogged = new WeakSet<object>();

const PORT_API = hubApiPort();
// 받는 주소 — MCP(4000)와 같은 HUB_HOST(기본 127.0.0.1 · src/util/bind-host.ts · 루프백 밖 경고는 src/index.ts 가 한 번)
const BIND_HOST = hubBindHost();

// Build the configured Fastify app WITHOUT listening.
// Exposed so tests can drive routes via app.inject() with no open socket.
// `onRoute` — 등록되는 경로를 **전부** 본다(플러그인 · 캡슐화된 파일 플러그인 안의 경로까지). 접근 등급 게이트
// (test/access-gate.test.ts)가 이걸로 실제 등록된 경로와 등급 표(src/auth/access.ts)를 대조한다 — 소스를 정규식으로
// 훑으면 여러 줄에 걸친 정의를 놓친다(실측). 그래서 다른 무엇보다 **먼저** 건다.
// `hostPolicy` — Host 검사(src/util/host-check.ts)를 바꿀 때만(시험). 안 주면 tls 로 정한다(평문이면 본다 · HTTPS 면 안 본다).
export async function buildApiApp(
  opts: {
    onRoute?: (route: RouteOptions) => void;
    tls?: { key: Buffer; cert: Buffer } | null;
    hostPolicy?: HostPolicy | null;
    /** 사람 로그인 모드(src/auth/mode.ts) — 시험만 준다 · 안 주면 tls · 받는 주소로 정한다(R3) */
    loginMode?: LoginMode;
  } = {},
): Promise<FastifyInstance> {
  const mode = opts.loginMode ?? loginMode({ tls: !!opts.tls, bindHost: BIND_HOST });
  // 인증서가 있으면 같은 포트를 HTTPS 로(src/util/hub-tls.ts — MCP 와 같은 값 · 시험은 tls 없이 = HTTP 그대로).
  // 타입: Fastify 는 https 옵션이 있으면 인스턴스 타입이 갈린다 — 라우트 쪽은 둘을 구분할 일이 없어 http 타입으로 다룬다.
  const app = (
    opts.tls ? Fastify({ logger: false, https: { key: opts.tls.key, cert: opts.tls.cert } }) : Fastify({ logger: false })
  ) as unknown as FastifyInstance;
  if (opts.onRoute) app.addHook('onRoute', opts.onRoute);
  // 공통 오류 처리기(10-28) — 그 전엔 Fastify 로거가 꺼져 던진 오류의 5xx 가 아무 데도 안 남았다 · 4xx(검증 실패 등)는 아래 onResponse 가 센다.
  // 5xx: the original error text (SQLite messages, absolute paths of the data, key or mirror folders) goes to the error log only; the
  // response keeps Fastify's shape { statusCode, error, message } with a generic message (audit #3780 B-4 · the MCP side already hides
  // it — src/mcp/transport-errors.ts). 4xx stay Fastify's default (reply.send(err) — validation messages help the caller).
  app.setErrorHandler((err, req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      serverErrorLogged.add(req);
      const route = req.routeOptions?.url ?? String(req.url).split('?')[0];
      log(EV.rest.serverError, { method: req.method, route, status, ip: req.ip, message: errorMessage(err) }, { err, group: `${req.method} ${route}` });
      return reply.code(status).send({
        statusCode: status,
        error: http.STATUS_CODES[status] ?? 'Internal Server Error',
        message: tr`허브 안에서 오류가 났습니다 — 자세한 내용은 허브 PC 의 error 로그에 있습니다`,
      });
    }
    reply.send(err);
  });
  // 누가 부르나(주소 · Origin · 자기신고 X-Forwarded-For — req-log.ts "누가 부르나"). ⚠️ **들어올 때** 센다 — 응답이 끝날 때는
  // 먼저 끊은 긴 요청(SSE · 대기 주소)의 소켓 주소가 이미 사라져 있다. 응답은 건드리지 않는다(읽기만).
  app.addHook('onRequest', async (req) => {
    const ip = countClient(
      req.socket.remoteAddress,
      req.headers['x-forwarded-for'],
      req.headers.origin,
      requestKey(req.method, req.routeOptions.url),
    );
    noteRestClient(ip); // 관리 탭 이용 통계 — 같은 주소(메모리 · 5분 창마다 한 번 DB 에 · src/admin/stats.ts)
  });
  // Host 검사(DNS rebinding · src/util/host-check.ts — MCP 4000 과 같은 함수) — 위에서 센 뒤 막는다(막힌 시도도 Clients 에 남게).
  // 글의 언어(다국어 2단계 · src/i18n · ./req-lang.ts) — 요청의 Accept-Language(없으면 허브 언어) 범위에서 그 요청의 훅 · 라우트 · 오류가
  // tr 을 고른다. 몸 읽기(POST 등) 뒤의 이어짐이 범위를 잃을 수 있어 preHandler 에서 한 번 더 건다(@fastify/request-context 와 같은 꼴).
  // ⛔ 이 범위는 사람의 응답 글만 — 에이전트에게 저장해 두는 글(허브 알림)은 만드는 쪽이 inHubLang 으로 허브 언어에 묶는다.
  app.addHook('onRequest', (req, _reply, done) => withLang(requestLang(req), done));
  app.addHook('preHandler', (req, _reply, done) => withLang(requestLang(req), done));
  const hostRule = opts.hostPolicy !== undefined ? opts.hostPolicy : hostPolicy({ tls: !!opts.tls, bindHost: BIND_HOST });
  app.addHook('onRequest', async (req, reply) => {
    if (hostAllowed(req.headers.host, hostRule)) return;
    const host = hostForLog(req.headers.host);
    const path = String(req.url).split('?')[0];
    log(EV.hub.hostRejected, { port: PORT_API, host, method: req.method, path, ip: req.ip }, { group: host });
    return reply.code(403).send({ error: 'host_not_allowed', message: HOST_REJECTED_MESSAGE });
  });
  // 사람 로그인 관문(1단계 · src/auth/gate.ts) — Host 검사 뒤 · 접근 표의 session 줄만 · 루프백 전용(off)이면 훅을 안 건다
  installAuthGate(app, mode);
  // 사람 열람 기록(G5 · src/auth/access-log.ts) — 접근 표의 read 줄을 세션으로 읽은 것만 · 응답 뒤
  installAccessLog(app, mode);
  // CORS 는 걸지 않는다(2026-10-26 · docs/DESIGN-rest-lock.md G3) — 옛 `@fastify/cors` `origin: '*'` 는 LAN 의 아무 브라우저에
  // 열린 웹페이지가 4001 응답(메시지 · 리포트 · 컨텍스트)을 읽어 가게 했다. 대시보드는 5173 `/api` 같은 출처 프록시라 필요 없고,
  // 에이전트 셸(curl · python)은 CORS 와 무관하다. 근거 = `[HTTP] Clients(5m)` 의 Origin 칸(10-23 ~ 10-26 · 대시보드 자기 출처뿐 ·
  // 사전 요청 0). 교차 출처 사전 요청(OPTIONS)은 이제 허용 헤더 없는 404 로 끝나고, 위 훅이 그 출처를 그대로 센다.
  // ⛔ 다시 걸지 마라 — 출처가 꼭 필요하면 그 출처 하나만(`*` 금지) · 그 경로만.

  // Raw-buffer body parser for image uploads (POST /images). Other routes are JSON,
  // so this only triggers for these content types. The actual format is decided by
  // magic-byte sniff in the route — NOT this Content-Type — so a mislabeled body is
  // still rejected. Body size is bounded by the route-level bodyLimit (8MB).
  app.addContentTypeParser(
    ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'],
    { parseAs: 'buffer' },
    (_req, body, done) => done(null, body),
  );

  // Normalize every JSON response's timestamp fields to ISO+Z (DB stores SQLite
  // CURRENT_TIMESTAMP without Z). Applied once here for all routes.
  app.addHook('preSerialization', async (_req, _reply, payload) => normalizeTimestamps(payload));

  // 조건부 GET — 안 바뀌었으면 304(본문 0바이트). 응답 **내용은 하나도 안 바꾼다**.
  // 근거는 etag.ts 주석: 폴링 720회 중 약 718회가 직전과 같은 바이트다.
  //
  // 304 가 되는 길은 **둘**이고, 프레임 마감은 아래 한 곳에서만 한다:
  //   ① 라우트가 **싼 변경 토큰**으로 미리 정했다 → 본문이 애초에 안 만들어졌다(5단계).
  //   ② 본문을 만들었는데 해시가 직전과 같다 → 여기서 304 로 바꾼다(3단계).
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method !== 'GET') return payload;
    // 글이 요청 언어를 따른다(다국어 2단계) — 캐시가 언어마다 따로 두게 · 라우트가 이미 단 값이면 그대로(화면 · 안내의 LANG_VARY)
    if (!reply.getHeader('vary')) reply.header('vary', 'Accept-Language');
    // 캐시하면 안 되는 응답(사람 로그인 화면 — TOTP 비밀이 실린다 · src/auth/setup.ts)은 ETag · no-cache 로 덮지 않는다
    if (reply.getHeader('cache-control') === 'no-store') return payload;

    // ⚠️ 문자열만 다룬다 — 이미지 라우트는 Buffer 를 보내고(`routes/images.ts`), 그건
    // content-addressed 라 애초에 폴링 대상이 아니다. 에러 응답도 캐시하지 않는다.
    if (reply.statusCode === 200 && typeof payload === 'string') {
      // ⛔ 라우트가 태그를 이미 달았으면(`change-token.ts`) **본문 해시를 계산하지 않는다** —
      // 그 계산이 바로 아끼려는 비용이고, 여기서 덮어쓰면 다음 요청의 If-None-Match 가
      // 토큰과 안 맞아 **절감이 조용히 0** 이 된다.
      if (typeof reply.getHeader('etag') !== 'string') {
        const etag = computeEtag(payload);
        reply.header('etag', etag);
        // `no-cache` = "캐시해도 되지만 **반드시 재검증**하라". 이게 없으면 브라우저가
        // 휴리스틱으로 낡은 판을 그냥 쓰거나, 반대로 조건부 요청을 아예 안 보낸다.
        reply.header('cache-control', 'no-cache');
        if (isNotModified(req.headers['if-none-match'], etag)) reply.code(304);
      }
    }

    if (reply.statusCode !== 304) return payload;
    // 304 는 본문을 가지지 않는다(RFC 9110). content-length 도 떼어야 한다.
    reply.removeHeader('content-length');
    // ⚠️ content-type 도 뗀다. 304 의 헤더는 브라우저가 **캐시해 둔 응답의 헤더를 갱신**하는
    // 데 쓰인다(RFC 9111 §4.3.4). 라우트가 빈 문자열을 반환하면 Fastify 가 text/plain 을
    // 달아서, JSON 본문에 text/plain 이 붙은 캐시 항목이 된다. RFC 9110 §15.4.5 의 "200 이면
    // 보냈을 헤더" 목록에 content-type 은 없다 — 떼는 쪽이 규격이고 안전하다.
    reply.removeHeader('content-type');
    return '';
  });

  // 요청량 집계(응답 완료 시점). ⚠️ **타이머는 여기 두지 않는다** — buildApiApp 은 테스트가
  // app.inject() 로 쓰는 자리라, 5분짜리 setInterval 을 걸면 테스트마다 타이머가 샌다.
  // 세는 것은 여기, 찍고 비우는 것은 startApiServer 에서.
  app.addHook('onResponse', async (req, reply) => {
    countRequest(req.method, req.routeOptions.url);
    noteRestRequest(requestKey(req.method, req.routeOptions.url)); // 관리 탭 이용 통계 — 같은 키(메모리 · src/admin/stats.ts)
    // 4xx 는 줄을 안 찍고 센다(경로 · 상태별 상위 셋이 [Log] Issues(5m) 에 · 10-28) · 라우트가 스스로 돌려준 5xx(던지지 않은 것)는 여기서 찍는다
    const st = reply.statusCode;
    if (st < 400) return;
    const route = req.routeOptions.url ?? '(없는 경로)';
    if (st < 500) log(EV.rest.clientError, { method: req.method, route, status: st }, { group: `${req.method} ${route} ${st}` });
    else if (!serverErrorLogged.delete(req))
      log(EV.rest.serverError, { method: req.method, route, status: st, ip: req.ip, message: '(라우트가 돌려준 상태 — 예외 없음)' }, { group: `${req.method} ${route}` });
  });

  // Resource route modules (split out of the former monolith).
  registerWorkspaceRoutes(app);
  registerAgentRoutes(app, mode);
  registerMessageRoutes(app);
  registerContextRoutes(app);
  registerFlowRoutes(app);
  registerShowcaseRoutes(app);
  registerReportRoutes(app);
  registerImageRoutes(app, mode);
  registerFeatureGuideRoutes(app);
  registerTechRoutes(app);
  registerSearchRoutes(app);
  registerSseMonitorRoutes(app);
  registerMiscRoutes(app, PORT_API, mode);
  // 허브가 권하는 스크립트(목록·본문) — 에이전트가 셸로 받아 쓴다(src/agent-scripts/catalog.ts).
  registerAgentScriptRoutes(app);
  // 파일 보관소 대시보드 라우트(목록·판 이력·삭제·소유자 변경) — JSON 본문이라 아래 플러그인 **밖**에.
  registerFileAdminRoutes(app);
  // 머신 잠금(목록·상세·대기 주소·잡기/연장/풀기·강제 해제) — MCP 툴과 같은 서비스(src/machines/store.ts).
  registerMachineRoutes(app, mode);
  registerKanbanRoutes(app, mode);
  registerScenarioRoutes(app);
  // 접속 기기(허브 메모리의 MCP 세션 · 보기 전용 — src/mcp/live-devices.ts)
  registerDeviceRoutes(app);
  // 사람 로그인(첫 등록 · 로그인 · 세션 — src/auth/ · docs/DESIGN-hub-auth.md 0-3)
  registerAuthRoutes(app, mode);
  // 관리 탭(허브 전체 · 읽기만 — src/admin/ · 기획 #2411 1단계 · 세션 목록은 위 /devices)
  registerAdminRoutes(app, PORT_API);
  // ⛔ 캡슐화된 플러그인으로 — 그 안에서만 본문을 스트림으로 넘긴다(전역 octet-stream 파서는 8MB 버퍼).
  await app.register(fileRoutes);

  return app;
}

/**
 * 5분 요약 줄들 — 찍을 줄을 돌려주고 집계를 **전부** 비운다. 요청이 0 이면 빈 배열(조용한 창에 줄을 만들지 않는다).
 * ⚠️ 셋을 **항상 같이 비운다** — 조건부로 비우면 조용한 창에서 수가 누적돼 다음 줄이 거짓이 된다.
 * `cheap304` = 본문을 안 만들고 끝낸 요청(싼 변경 토큰이 듣고 있다는 증거).
 */
export function drainHttpSummaryLines(): string[] {
  const counts = drainReqCounts();
  const cheap = drainCheap304();
  const clients = formatClientCounts(drainClientCounts());
  const shell = drainShellSummary(); // 2a-2 ③ 셸 쓰기 머리 갈래(src/auth/shell-auth.ts) — 같이 비운다
  const line = formatCallCounts(counts);
  const lines: string[] = [];
  if (line) lines.push(`[HTTP] Reqs(5m): ${line}${cheap > 0 ? ` · 무본문304=${cheap}` : ''}`);
  if (clients) lines.push(`[HTTP] Clients(5m): ${clients}`);
  if (shell) lines.push(shell);
  return lines;
}

/** 요청 집계를 찍는 주기. 격리 인스턴스에서 초 단위로 낮춰 끝까지 밟으라고 env 를 둔다. */
const REQ_SUMMARY_INTERVAL_MS = Number(process.env.API_SUMMARY_INTERVAL_MS) || 5 * 60 * 1000;

export async function startApiServer() {
  const tls = hubTls();
  const app = await buildApiApp({ tls });
  const mode = loginMode({ tls: !!tls, bindHost: BIND_HOST });
  if (mode === 'session') {
    // 키 폴더를 이 사용자만(폴더째 — 하위 파일이 물려받는다 · src/auth/key-folder.ts) → 일회용 코드 둘 · 운영 토큰(기동마다 새로 · C1)
    await prepareKeysDir();
    prepareSetupCode(mode);
    prepareDeviceCode(mode); // 2a-1 ③ 첫 기기 승인 코드(승인된 브라우저가 0 일 때 MCP 로그인 승인 화면이 묻는다)
    rotateOpsToken();
  }
  if (tls) {
    // HTTPS 면 같은 포트에서 첫 바이트로 가른다(src/util/dual-port.ts) — TLS 는 Fastify · 평문은 안내만(src/api/plain-guide.ts)
    await app.ready();
    const plain = http.createServer(
      createPlainRestGuide(() => ({
        mcpPort: hubMcpPort(),
        apiPort: PORT_API,
        fingerprint: tls.fingerprint256,
        caPem: tls.ca,
        crl: tls.crl,
      })),
    );
    await listenDual({ port: PORT_API, host: BIND_HOST, tls: app.server as unknown as https.Server, plain });
  } else {
    keepAliveOnConnection(app.server); // HTTPS 를 꺼도 같은 TCP keepalive(B5 · src/util/dual-port.ts)
    await app.listen({ port: PORT_API, host: BIND_HOST });
  }

  // 5분마다 한 줄. 요청이 0이면 줄 자체를 안 찍는다(조용한 창에 줄을 만들지 않는다).
  setInterval(guardJob('http-summary', () => {
    for (const line of drainHttpSummaryLines()) log(EV.rest.summary, { line });
  }, EV.job.failed), REQ_SUMMARY_INTERVAL_MS);
  log(EV.rest.listening, { port: PORT_API, since: sinceNodeStart() });
  log(EV.rest.url, { url: `${hubScheme()}://${BIND_HOST}:${PORT_API}/workspaces` });
  log(EV.rest.url, { url: `${hubScheme()}://${BIND_HOST}:${PORT_API}/flow-graph?workspace=<id>` });
}
