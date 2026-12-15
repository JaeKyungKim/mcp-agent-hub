import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';

import { registerAllTools } from './tools/registry';
import { TOOL_MANIFEST, toolManifestFor } from './tools/manifest';
import { announceToolChanges } from './tools/tool-changes';
import { startLivenessSweeper } from './agents/liveness';
import { filesConfig, restBase, startFileSweeper } from './files/store';
import { startMachineSweeper } from './machines/store';
import { sqlite } from './db';
import { startWalCheckpointLoop } from './db/checkpoint';
import { startApiServer } from './api/index';
import { BUILD, SERVER_INFO } from './util/build-info';
import { monitorPingAll } from './sse/monitor';
import { pickStaleSessions, STALE_SESSION_MS } from './mcp/session-sweeper';
import {
  decideBind,
  fmtDuration,
  formatActiveSessions,
  formatCallCounts,
  pickHeldStreams,
  STREAM_CHURN_MS,
  streamClosedLine,
} from './mcp/session-log';
import { peekCall, peekSuffix, peekClient, clientSuffix, rpcMessages, type ClientPeek } from './mcp/call-peek';
import { noteDeviceSessionStart, noteDeviceSessionEnd, setLiveSessionSource } from './mcp/live-devices';
import { rejectPost, rejectGet, isDiscoverProbe, isGetProbe } from './mcp/session-reject';
import { clientErrorBody, httpErrorStatus, INTERNAL_ERROR_BODY, isClientSideTransportError } from './mcp/transport-errors';
import { knownSession, sessionTable } from './mcp/session-table';
import { pinSessionAgent, forgetSession, callerOf } from './mcp/session-identity';
import { forgetSessionAuth, sessionAuthFrom, setSessionAuth } from './mcp/session-auth';
import { forgetSessionNotices } from './auth/notices';
import { startNoticeSweeper } from './auth/notice-sweep';
import { startAuthRetention } from './auth/retention';
import { flushReadAuth, startReadAuthFlush } from './auth/read-auth';
import { noteAgentCaller } from './auth/agent-two-devices';
import { hubPcDirect } from './auth/hub-pc';
import { acceptedCallerOf, usageAgentOf } from './auth/principal';
import { flushStats, noteIssueWindow, noteToolCall, startStatsRetention } from './admin/stats';
import { blockedClientOf, resolveBlockedConnection } from './auth/blocked-notice';
import { noteBootCaller, noteBootSession, startBootReturnReport } from './mcp/boot-return';
import { readAliveAt, startAliveMark } from './mcp/alive-mark';
import { noteHubBoot } from './mcp/hub-boots';
import {
  noteSessionRequest,
  forgetSessionSignals,
  setOpenStreamSessions,
  noteStreamOpened,
  noteStreamClosed,
  streamPeerOf,
} from './machines/signals';
import { serverInstructions } from './mcp/instructions';
import { describeHubLang, hubLangSetting } from './i18n/lang';
import { mcpHealth } from './mcp/health';
import { mcpBodyParser } from './mcp/body-gate';
import { hubIndex } from './api/hub-index';
import { createProcSampler, formatProcStats, nodeProcSources } from './util/proc-stats';
import { startMemoryWatchdog } from './util/memory-watchdog';
// 로그의 `ip=` — 소켓 주소가 기본, X-Forwarded-For 는 HUB_TRUSTED_PROXIES 의 앞단이 넣은 것만(client-ip.ts 머리).
import { clientIpOf } from './util/client-ip';
import { startHubTls, describeHubTls, tlsExpiryWarnings, hubScheme, tlsDir, refreshTlsSan, TLS_SAN_RECHECK_MS } from './util/hub-tls';
import { hubBindHost, isLoopbackHost } from './util/bind-host';
import { hubApiPort, hubMcpPort } from './util/ports';
import { hostPolicy, hostAllowed, hostForLog, describeHostPolicy, HOST_REJECTED_MESSAGE, type HostPolicy } from './util/host-check';
import { keepAliveOnConnection, listenDual, tcpKeepAliveMs } from './util/dual-port';
import { sinceNodeStart } from './util/boot-timing';
import { log, errorMessage, guardJob, takeIssueCounts, formatIssueSummary } from './util/log';
import { EV } from './util/log-events';
import { createPlainMcpGuideApp } from './mcp/plain-guide';
import { loginMode } from './auth/mode';
import { oauthRouter, originOf } from './auth/oauth/router';
import { countAuthSession, noteFamilyCall } from './auth/oauth/store';
import { bindingMismatch, boundOf, closeAuthSessions, gateMcp, mcpGateVerdict, sessionsMatching, setAuthSessionCloser, streamDeadlineMs, type BoundAuth, type McpAuth } from './auth/mcp-gate';
import { tr } from './i18n';

const PORT_MCP = hubMcpPort();
const SERVER_START = Date.now();

// Derived from the manifest (built from TOOL_REGISTRARS) — single source of truth.
const TOOL_NAMES = TOOL_MANIFEST.map((t) => t.name);

// ─── MCP Server factory (세션별 독립 인스턴스) ────────────────
// 안내문(instructions)은 세션마다 다르다 — 그 클라이언트가 붙은 호스트로 주소를 채운다(src/mcp/instructions.ts).
function createServer(instructions: string): McpServer {
  const server = new McpServer(
    SERVER_INFO,
    { capabilities: { logging: {} }, instructions },
  );

  registerAllTools(server); // 응답 예산 가드 포함 — src/tools/response-budget.ts

  return server;
}

// ─── Transport 관리 ────────────────────────────────────────
// 두 표는 프로토타입 없는 표이고 머리 sid 로 찾는 곳은 모두 knownSession 을 거친다(M5 · src/mcp/session-table.ts) —
// 일반 객체면 sid `__proto__` · `constructor` 가 "있는 세션"으로 읽힌다.
const transports = sessionTable<StreamableHTTPServerTransport>();

// 세션 메타데이터: 진단 로그 + 수거 판정 (지속 시간, 마지막 활동 시각, 열린 스트림 수, IP)
interface SessionMeta {
  startedAt: number;
  /** 마지막 **활동** 시각 — POST 요청과 GET 스트림 열림 둘 다 갱신한다.
   *  옛 코드는 POST 만 셌고, 그래서 SSE 로 붙어 있는 세션이 "idle" 로 잡혔다(2026-08-14 사고). */
  lastReqAt: number;
  reqCount: number;
  /** 지금 열려 있는 GET(SSE) 스트림 수 — 0보다 크면 클라이언트가 듣고 있다. */
  openStreams: number;
  clientIp: string;
  /** 이 세션에서 마지막으로 관측한 에이전트 id(진단용). 옛 로그는 IP 뿐이라
   *  "어느 머신의 누가 끊겼나"를 알 수단이 없었다(2026-08-14 사고). */
  agentId?: string;
  /** `Session bound` 를 찍은 횟수 — 재결속이 잦은 세션이 로그를 밀어내지 못하게 한다. */
  bindLogs: number;
  /** 직전 5분 요약 시점의 reqCount — 요약이 "직전 창에 몇 번 불렀나"를 보이게 한다. */
  reqCountAtSummary: number;
  /** **가장 오래 쥐고 있는** GET 스트림이 열린 시각. idle 과 달리 재연결로 갱신되지 않는다. */
  streamOpenedAt?: number;
  /** 이미 경고한 스트림의 `streamOpenedAt` — 같은 스트림을 5분마다 다시 외치지 않는다. */
  churnWarnedAt?: number;
  /** 어떤 클라이언트인지(clientInfo · User-Agent — `Session initialized` 줄과 같은 값) — 접속 기기 화면(src/mcp/live-devices.ts) */
  client?: ClientPeek;
  /** initialize 때의 신원(2a-1 ④ · src/auth/mcp-gate.ts) — 그 뒤 요청은 매번 다시 해석하고 이것과 다르면 그 세션은 없는 것(404) */
  auth: BoundAuth;
}
const sessionMeta = sessionTable<SessionMeta>();
// 머신 잠금 생존 신호 자리 1b(11-02) — 1분 쓸기가 판정 직전에 열린 GET 스트림을 쥔 세션의 신호를 적는다(src/machines/signals.ts).
// 10-29 SDK 1.32.2 의 keep-alive 로 Claude Code 가 GET 을 6분마다 다시 열지 않게 되어, 다시 열기(아래 GET 핸들러)만으로는 쉬는 동안 신호가 없다.
setOpenStreamSessions(() => Object.keys(sessionMeta).filter((sid) => sessionMeta[sid].openStreams > 0));
// 접속 기기 화면(GET /devices · 11-03) — 지금 열린 세션 표를 읽기만 한다(src/mcp/live-devices.ts).
setLiveSessionSource(() =>
  Object.entries(sessionMeta).map(([sid, m]) => ({
    sid,
    ip: m.clientIp,
    startedAt: m.startedAt,
    lastReqAt: m.lastReqAt,
    reqCount: m.reqCount,
    openStreams: m.openStreams,
    agentId: m.agentId,
    client: m.client,
    auth: m.auth,
  })),
);

/**
 * 직전 5분 창에 **허브에 도달한** tools/call 의 툴별 횟수. 요약을 찍을 때 비운다.
 * 낱개로 안 찍는 이유·이 수가 무엇을 세는지는 session-log.ts 의 formatCallCounts 주석 참고.
 */
const callCounts: Record<string, number> = {};

/** 이 요청이 **클라이언트에게 보인** 주소 — Host 헤더로 만든다. SDK 가 툴 핸들러에 주는 `extra.requestInfo.url`
 *  도 같은 헤더에서 오므로, 안내문의 주소와 툴 응답(파일 보관소·read_messages)의 주소가 갈라지지 않는다. */
function requestUrlOf(req: Request): string {
  return `http://${req.headers.host ?? '127.0.0.1'}${req.originalUrl}`;
}

function cleanupSession(sid: string, reason: string): void {
  const meta = sessionMeta[sid];
  const dur = meta ? fmtDuration(Date.now() - meta.startedAt) : '?';
  const reqs = meta?.reqCount ?? 0;
  const ip = meta?.clientIp ?? '?';
  const who = meta?.agentId ? `, agent=${meta.agentId}` : '';
  if (meta) noteDeviceSessionEnd(meta.clientIp, meta.client, meta.lastReqAt);
  delete transports[sid];
  delete sessionMeta[sid];
  forgetSession(sid);
  forgetSessionAuth(sid);
  forgetSessionSignals(sid);
  forgetSessionNotices(sid); // 그 세션에 실은 허브 알림(2a-2 ⑤ · src/auth/notices.ts — 세션당 한 번의 기억)
  log(EV.mcp.sessionEnded, { sid, reason, dur, reqs, ip, who });
}

// 회수 · 가족 끝(재사용 · 클라이언트 회수 · ⑤ 대시보드 회수) → 그 가족 · 기기 토큰의 세션과 열린 스트림을 바로 닫는다(I8 · 원칙 ① · src/auth/mcp-gate.ts).
// 먼저 표에서 지우고(사유 auth_<까닭>) 전송을 닫는다 — onclose 는 표에 없으니 다시 지우지 않는다 · 열린 GET 스트림은 전송이 끝낸다.
setAuthSessionCloser((match, reason) => {
  const sids = sessionsMatching(sessionMeta, match);
  for (const sid of sids) {
    const t = transports[sid];
    cleanupSession(sid, `auth_${reason}`);
    t?.close().catch((err: unknown) => log(EV.mcp.closeError, { sid, message: errorMessage(err) }));
  }
  if (sids.length > 0) log(EV.auth.mcpSessionsClosed, { what: match.familyId ?? match.deviceTokenId ?? match.scriptTokenId ?? '?', reason, sessions: sids.length });
  return sids.length;
});

/** 묶인 신원과 다른 요청 — 그 세션은 이 요청에 없는 것(모르는 세션 id 와 같은 404 · 클라이언트가 지금 신원으로 다시 initialize) */
function logMismatch(req: Request): void {
  const ip = clientIpOf(req);
  log(EV.auth.mcpRejected, { status: 404, reason: 'session_auth_mismatch', method: req.method, ip }, { group: ip });
}

/** 실제 툴 호출만 가족의 마지막 호출로(원칙 ② · 분에 한 번 · 스크립트 토큰의 일도 그 가족의 실제 일 — 2a-2 6-1) — 실패해도 호출은 그대로 간다 */
function noteCall(auth: McpAuth): void {
  const familyId = auth.kind === 'oauth' || auth.kind === 'script' ? auth.familyId : null;
  if (!familyId) return;
  try {
    noteFamilyCall(familyId);
  } catch (e) {
    log(EV.auth.mcpGateFailed, { ip: '-', method: 'note_call', message: errorMessage(e) });
  }
}

// SDK의 createMcpExpressApp은 express.json()을 **기본 100KB 제한**으로 붙여, 100KB를 넘는 tool 요청
// (특히 큰 register_report의 blocks JSON)이 핸들러에 닿기 전에 413(PayloadTooLarge)으로 거부됐다.
// 리포트 블록은 수백 KB~수 MB가 될 수 있어 한도를 크게 잡는다(env MCP_BODY_LIMIT로 조정·기본 16MB).
// host='0.0.0.0'에서는 SDK가 DNS-rebinding 미들웨어를 붙이지 않고 경고만 하므로(SDK 소스 확인),
// 직접 express 구성으로 대체해도 잃는 보호는 없다. 루프백(HUB_HOST 기본 127.0.0.1 · 10-29)이면 SDK 가 붙였을 Host 검사는
// 아래 hostGuard 가 대신한다(10-30 · src/util/host-check.ts — 평문일 때만 · REST 4001 과 같은 함수).
const MCP_BODY_LIMIT = process.env.MCP_BODY_LIMIT || '16mb';
const app = express();
// Host 검사(DNS rebinding) — 본문을 읽기 전에. 정책은 서버 시작에서 TLS 를 안 뒤 정한다(그 전엔 요청이 올 수 없다 · listen 전).
let HOST_POLICY: HostPolicy | null = null;
app.use((req: Request, res: Response, next: NextFunction) => {
  if (hostAllowed(req.headers.host, HOST_POLICY)) return next();
  const host = hostForLog(req.headers.host);
  log(EV.hub.hostRejected, { port: PORT_MCP, host, method: req.method, path: req.path, ip: clientIpOf(req) }, { group: host });
  res.status(403).json({ jsonrpc: '2.0', error: { code: -32000, message: HOST_REJECTED_MESSAGE }, id: null });
});
// A large body is read only after the token check (src/mcp/body-gate.ts · audit #3780 B-3) — the routes still start with gateMcp.
app.use(mcpBodyParser(MCP_BODY_LIMIT, (req) => mcpGateVerdict(req, MCP_LOGIN_MODE).ok));
// 2a-1 MCP 로그인(OAuth) 길 — 메타 둘 · /authorize · /token · /register · /revoke(src/auth/oauth/router.ts · docs/DESIGN-auth-2a-1.md 4 절).
// LAN + HTTPS(로그인 모드 session)일 때만 붙는다 — 아래 서버 시작에서 TLS 를 안 뒤 정한다(그 전엔 요청이 올 수 없다 · listen 전).
// /mcp 의 고르는 문(④ · src/auth/mcp-gate.ts)이 이 길로 받은 토큰을 본다 — POST · GET · DELETE 셋 다 맨 먼저 gateMcp.
let OAUTH_HTTP: express.Router | null = null;
app.use((req: Request, res: Response, next: NextFunction) => (OAUTH_HTTP ? OAUTH_HTTP(req, res, next) : next()));

// POST /mcp — 클라이언트 요청 처리
app.post('/mcp', async (req, res) => {
  // 고르는 문(2a-1 ④) — 틀린 토큰 401 · 판정 예외 503 · 머리도 토큰도 없으면 401(2a-3 · 계정 0개 허브만 통과 · src/auth/mcp-gate.ts)
  const auth = gateMcp(req, res, MCP_LOGIN_MODE, originOf(req, 'https'));
  if (!auth) return;
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  let transport: StreamableHTTPServerTransport;

  if (knownSession(transports, sessionId) && knownSession(sessionMeta, sessionId) && bindingMismatch(sessionMeta[sessionId].auth, auth)) {
    logMismatch(req);
    const rejection = rejectPost(true);
    res.status(rejection.status).json(rejection.body);
    return;
  }
  if (knownSession(transports, sessionId)) {
    transport = transports[sessionId];
    const meta = sessionMeta[sessionId];
    if (meta) {
      meta.lastReqAt = Date.now();
      meta.reqCount++;
      // JSON-RPC 묶음(배열)이면 **원소마다** 엿본다(리포트 #2211 뼈대-9 · Q1 · call-peek.ts rpcMessages) — 옛 판은 묶음을 통째로 `{}` 로 읽어
      // 아래가 모두 빠졌다. 묶음이 아니면 본문 하나 = 예전과 같은 차례 · 같은 부름.
      for (const msg of rpcMessages(req.body)) {
        // 세션↔에이전트 매핑(진단용). **인자에서 id 필드 하나만** 꺼낸다 — call-peek.ts 참고.
        const peek = peekCall(msg);
        const agent = peek.agent;
        // 툴 호출이 **닿았다**는 사실만 센다(인자는 안 본다 — call-peek.ts 의 경계 그대로).
        if (peek.tool) callCounts[peek.tool] = (callCounts[peek.tool] ?? 0) + 1;
        // 같은 셈을 관리 탭 이용 통계(usage_daily · 메모리 → 5분 창마다 한 번 · src/admin/stats.ts)에 — 툴 × 에이전트 · 세션 주소. pinSessionAgent 앞이라
        // 이 호출이 첫 신원이면 그 호출자 칸(acceptedCallerOf)이 답한다.
        if (peek.tool) noteToolCall(peek.tool, usageAgentOf(sessionId, msg), meta.clientIp);
        if (peek.tool) noteCall(auth); // 로그인 가족의 마지막 호출 = tools/call 만(원칙 ② — initialize · 스트림 · refresh · tools/list 는 안 센다)
        // ⭐ **결속을 그 자리에서 찍는다.** 옛 코드는 `agentId` 를 조용히 담아 두기만 했고,
        // 로그에 나오는 건 **세션이 끝날 때**뿐이었다. 그래서 살아 있는 세션의 sid 를 사람으로
        // 번역할 방법이 없었고, SDK 가 내는 409 줄(`Transport error: <sid> — Conflict…`)이
        // **누구 것인지 끝내 알 수 없었다**(2026-09-17: 거부된 tools/call 11건 중 10건 판정불가).
        const bind = decideBind(agent, meta.agentId, meta.bindLogs);
        if (agent) meta.agentId = agent;
        // 세션의 **첫** 신원 고정(파일 보관소가 쓴다) — 핸들러보다 먼저. 진단용 peek 과 달리 호출자 자신을
        // 뜻하는 필드만 본다(session-identity.ts 머리).
        pinSessionAgent(sessionId, msg);
        // 머신 잠금의 생존 신호(메모리만 · src/machines/signals.ts) — 이 세션이 호출자 칸에 쓴 ID 중 세션 신원(또는 그 파생 역할)만
        // (리포트 #2211 머신-3 · 11-14 — 툴이 identity_mismatch 로 거절할 남의 ID 가 핸들러보다 먼저 들어가 남의 잠금을 상한까지 살렸다).
        noteSessionRequest(sessionId, acceptedCallerOf(sessionId, msg));
        noteBootCaller(callerOf(msg)); // 기동 뒤 돌아온 에이전트(메모리만 · 보고 뒤엔 안 모은다 · src/mcp/boot-return.ts)
        noteAgentCaller(sessionId, callerOf(msg)); // 에이전트 ID ↔ 기기(S1 · 2a-2 ④ · 기록 + 경고 · 막지 않는다 · src/auth/agent-two-devices.ts)
        if (bind) {
          meta.bindLogs++;
          log(EV.mcp.sessionBound, {
            sid: sessionId,
            agent: bind.agent,
            was: bind.was,
            ip: meta.clientIp,
          });
        }
      }
    }
  } else if (!sessionId && isInitializeRequest(req.body)) {
    const ip = clientIpOf(req);
    // **어떤 클라이언트인지**(clientInfo·User-Agent) — 세션당 한 번. 이게 없어서 진짜 클라이언트와
    // urllib 우회·mcp-remote 다리를 탐침 유무로 추정해야 했다(call-peek.ts 의 peekClient 참고).
    const clientPeek = peekClient(req.body, req.headers['user-agent']);
    const client = clientSuffix(clientPeek);
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        const now = Date.now();
        sessionMeta[sid] = {
          startedAt: now,
          lastReqAt: now,
          reqCount: 1,
          openStreams: 0,
          clientIp: ip,
          bindLogs: 0,
          reqCountAtSummary: 0,
          client: clientPeek,
          auth: boundOf(auth),
        };
        // 세션 → 로그인(2a-2 · src/mcp/session-auth.ts) — 툴 · 파일 주소 · 등록 제한 · 알림이 해석기(principal.ts)로 읽는다
        // · 허브 PC 직접(루프백 + 프록시 표시 없음)인지도 여기서 한 번(등록 속도 제한은 세기만 — ④)
        setSessionAuth(sid, sessionAuthFrom(auth, ip, hubPcDirect(req), clientPeek.name));
        // 2a-3 ④ — 로그인한 갈래로 붙었으면 그 (주소 · 클라이언트)의 열린 막힌 연결 알림을 푼다(열린 줄이 있을 때만 · src/auth/blocked-notice.ts)
        if (auth.kind !== 'none') resolveBlockedConnection(ip, blockedClientOf(req.body, req.headers['user-agent']));
        transports[sid] = transport;
        noteDeviceSessionStart(ip, clientPeek, now);
        try {
          countAuthSession({ kind: auth.kind, ip, client: clientPeek.name ?? null }); // 인증 갈래별 하루 세션 수(2a-3 "인증 없는 세션 사흘 0")
        } catch (e) {
          log(EV.auth.mcpGateFailed, { ip, method: 'count_session', message: errorMessage(e) });
        }
        log(EV.mcp.sessionInitialized, { sid, ip, client });
        noteBootSession(ip, clientPeek);
      },
    });

    // Transport-level lifecycle hooks: catch network drops, browser close, etc.
    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid && transports[sid]) cleanupSession(sid, 'transport_close');
    };
    transport.onerror = (err) => {
      const sid = transport.sessionId ?? 'unknown';
      const message = errorMessage(err);
      // 클라이언트 쪽 4xx(406 · 415 · 400 — 그 요청에 SDK 가 이미 답했다)는 경고 · 409 · 그 밖은 error 그대로(리포트 #2211 뼈대-6 · 문구 같다)
      log(isClientSideTransportError(message) ? EV.mcp.transportClientError : EV.mcp.transportError, { sid, message });
    };

    const server = createServer(serverInstructions(restBase(filesConfig(), requestUrlOf(req))));
    await server.connect(transport);

    try {
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      log(EV.mcp.initFailed, { ip, message: errorMessage(err) }, { err });
      if (err !== null && typeof err === 'object') loggedErrors.add(err); // 아래 오류 미들웨어가 같은 예외를 또 찍지 않게
      throw err;
    }
    return;
  } else {
    // 세션으로 이어지지 못했다 → **모르는 세션 id 는 404, 없으면 400**(`hadSid=true` 가 404 다).
    // 상태 코드가 곧 클라이언트의 복구 신호라 판정·문구·근거는 src/mcp/session-reject.ts 에 모았다
    // (⛔ 문구의 `No valid session ID` 를 지우지 마라 — 거기 이유가 있다).
    // (혼동 주의: 자동 재연결하는 것은 아래 GET /sse — EventSource 계층이고 MCP 세션이 아니다.)
    // 로그는 경고(stdout · code=) — 서버 결함이 아니라 클라이언트 상태라 error 로그는 진짜 고장 몫으로 남긴다.
    // 세션 없는 server/discover 탐침만 정보(isDiscoverProbe · 11-02) · IP 로 묶어 한 창에 IP 마다 셋까지(log-events.ts).
    // 대신 아래처럼 **거부 사실을 반드시 남긴다.**
    // **무엇이 거부됐는지** 남긴다. 이게 없어서 "send_message 가 실패한다"는 보고를 받고도
    // 로그에서 확인할 방법이 없었다(2026-08-14). 인자는 안 찍는다 — id 필드 하나뿐.
    // 옛 세션을 쥔 채 멈춘 클라이언트는 다시 initialize 하지 않는다 — **이 줄이 그 클라이언트의
    // 종류·버전을 볼 유일한 자리**라 User-Agent 도 싣는다(무엇이 막혔나 = 어떤 소프트웨어가 막혔나).
    const rejectedIp = clientIpOf(req);
    log(
      isDiscoverProbe(!!sessionId, peekCall(req.body).method) ? EV.mcp.discoverProbe : EV.mcp.postRejected,
      {
        ip: rejectedIp,
        hadSid: !!sessionId,
        suffix: `${peekSuffix(req.body)}${clientSuffix(peekClient(req.body, req.headers['user-agent']))}`,
      },
      { group: rejectedIp },
    );
    const rejection = rejectPost(!!sessionId);
    res.status(rejection.status).json(rejection.body);
    return;
  }

  try {
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    log(EV.mcp.requestFailed, { sid: String(sessionId), message: errorMessage(err) }, { err });
  }
});

// GET /mcp — SSE 스트림
app.get('/mcp', async (req, res) => {
  const auth = gateMcp(req, res, MCP_LOGIN_MODE, originOf(req, 'https'));
  if (!auth) return;
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (knownSession(transports, sessionId) && knownSession(sessionMeta, sessionId) && bindingMismatch(sessionMeta[sessionId].auth, auth)) {
    logMismatch(req);
    const rejection = rejectGet(true);
    res.status(rejection.status).send(rejection.text);
    return;
  }
  if (!knownSession(transports, sessionId)) {
    // POST 와 **같은 판정**이다 — 모르는 id 404 · 없음 400(src/mcp/session-reject.ts).
    // ⚠️ Claude Code 는 GET 스트림의 거부로는 재초기화하지 않는다(2번 시도 뒤 `leaving transport up`) —
    // 복구는 **다음 POST** 가 거부를 받을 때 일어난다(실험 D).
    // 로그는 경고(stdout) — 서버 결함이 아니라서 error 로그로는 안 간다 · IP 로 묶어 한 창에 IP 마다 셋까지(11-02).
    // 세션 없는 GET 은 mcp-remote 의 전송 탐침이라 정보(isGetProbe · 11-04) — 경고는 모르는 세션 id 를 실은 거절만.
    const rejectedIp = clientIpOf(req);
    log(isGetProbe(!!sessionId) ? EV.mcp.getProbe : EV.mcp.getRejected, { ip: rejectedIp, known: !!sessionId }, { group: rejectedIp });
    const rejection = rejectGet(!!sessionId);
    res.status(rejection.status).send(rejection.text);
    return;
  }
  // 스트림 열림도 **활동**이다. 이걸 안 세면 SSE 로 붙어 있는 세션이 "idle" 로 잡혀
  // 수거되고, 다음 tool 호출이 실패한다(2026-08-14 실사용 사고 — session-sweeper.ts 참고).
  const meta = sessionMeta[sessionId];
  if (meta) {
    const now = Date.now();
    meta.lastReqAt = now;
    // **가장 오래 쥐고 있는** 스트림의 나이를 남긴다 — 0→1 일 때만 찍는다.
    // ⚠️ 거부되는 재연결 GET 도 이 핸들러를 지나 1→2 가 되지만, 그때는 안 건드린다.
    // 그게 정확히 half-open 이 남아 있는 상황이라 **옛 스트림의 나이**를 지켜야 한다.
    if (meta.openStreams === 0) {
      meta.streamOpenedAt = now;
      meta.churnWarnedAt = undefined;
    }
    meta.openStreams++;
  }
  // 넘김(머신 잠금 생존 신호 자리 1c · 리포트 #2211 M1) — 재접속 직후 툴은 다른 세션으로 가고 그 세션의 스트림이 곧 끊기면, 같은 주소 ·
  // clientInfo · 로그인 신원(ⓑ 11-20 · 세션이 묶인 auth)으로 그 무렵 연 이 스트림이 그 ID 들의 신호를 잇는다(src/machines/signals.ts).
  // 열고 끊길 때 둘 다 알린다(아래 close · 같은 peer).
  const peer = streamPeerOf(meta);
  const signalOpenedAt = noteStreamOpened(sessionId, peer);
  // 새 GET 스트림도 그 세션의 생존 신호다. 쉬는 동안의 신호는 열려 있는 동안 1분 쓸기가 잇는다(setOpenStreamSessions 위 ·
  // 옛 Claude Code 6.0분 다시 열기는 10-29 SDK 1.32.2 keep-alive 뒤로 없다).
  noteSessionRequest(sessionId, undefined);
  const openedAt = Date.now(); // 이 스트림의 나이(닫힘 줄) — 세션 칸의 streamOpenedAt 은 가장 오래된 스트림이다
  log(EV.mcp.getStreamOpened, { sid: sessionId });
  // 닫힌 까닭(B5) — 소켓이 오류로 끊겼으면 그 코드(TCP keepalive 가 반쯤 열린 스트림을 끊으면 ETIMEDOUT 류) · 없으면 클라이언트가 닫음
  let sockErr: string | undefined;
  const onSockErr = (e: NodeJS.ErrnoException) => {
    sockErr ??= e.code ?? e.message;
  };
  req.socket.on('error', onSockErr);
  // 스트림 수명 ≤ access(원칙 ①) — OAuth 로 연 스트림은 그 access 끝에 허브가 닫는다 → 클라이언트가 새 토큰으로 다시 연다(그때 다시 검사)
  const deadline = streamDeadlineMs(auth);
  const expiry =
    deadline === null
      ? undefined
      : setTimeout(() => {
          log(EV.auth.mcpStreamExpired, { sid: sessionId });
          res.end();
        }, deadline);
  expiry?.unref();
  req.on('close', () => {
    req.socket.off('error', onSockErr);
    if (expiry) clearTimeout(expiry);
    const m = sessionMeta[sessionId];
    if (m) {
      m.openStreams = Math.max(0, m.openStreams - 1);
      if (m.openStreams === 0) {
        m.streamOpenedAt = undefined;
        m.churnWarnedAt = undefined;
      }
    }
    // 결속 뒤 곧 끊겼으면 그 ID 를 같은 클라이언트의 다른 스트림에 맡긴다(넘김 · 위) — 이 세션의 스트림이 모두 끊겼을 때만
    // (같은 세션의 두 번째 GET 은 SDK 가 409 로 거절해 곧 닫힌다 · 남은 스트림이 그 ID 의 신호다)
    if (m?.openStreams === 0) noteStreamClosed(sessionId, peer, signalOpenedAt);
    const code = sockErr ?? (req.socket.errored as NodeJS.ErrnoException | null | undefined)?.code;
    log(EV.mcp.getStreamClosed, { line: streamClosedLine(sessionId, code, Date.now() - openedAt) });
  });
  try {
    await transports[sessionId].handleRequest(req, res);
  } catch (err) {
    log(EV.mcp.getStreamError, { sid: sessionId, message: errorMessage(err) });
  }
});

// DELETE /mcp — 세션 종료
app.delete('/mcp', async (req, res) => {
  const auth = gateMcp(req, res, MCP_LOGIN_MODE, originOf(req, 'https'));
  if (!auth) return;
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (knownSession(transports, sessionId) && knownSession(sessionMeta, sessionId) && bindingMismatch(sessionMeta[sessionId].auth, auth)) {
    logMismatch(req);
    res.status(400).send('Invalid session ID');
    return;
  }
  if (knownSession(transports, sessionId)) {
    // 지우고 닫는다(리포트 #2211 뼈대-1 · 11-14 — setAuthSessionCloser 와 같은 순서). 옛 순서(닫고 지우기)는 close() → SDK onclose →
    // transport_close(진짜 값)를 먼저 찍고 그다음 client_delete(이미 지운 뒤라 duration=? · requests=0 · ip=?)를 또 찍었다 — 세션 끝 사유
    // 통계가 클라이언트 DELETE 를 transport_close 로 셌다. 표에서 먼저 빼면 onclose 는 표에 없는 세션이라 다시 지우지 않는다.
    const t = transports[sessionId];
    cleanupSession(sessionId, 'client_delete');
    try {
      await t.close();
    } catch (err) {
      log(EV.mcp.closeError, { sid: sessionId, message: errorMessage(err) });
    }
    res.status(200).send('Session closed');
  } else {
    // 이건 **진짜로 무해하다** — 이미 사라진 세션을 닫으려는 것이라 잃는 게 없다.
    // (POST/GET 의 거부와 다르다. 그쪽은 하려던 호출이 실패한 것이다.) info, not error.
    log(EV.mcp.deleteRejected, { sid: sessionId, ip: clientIpOf(req) });
    res.status(400).send('Invalid session ID');
  }
});

// 스트림 보유 경고 임계 — 기본값은 session-log.ts(실측 근거 포함), 덮어쓰기는 여기서.
// 순수 모듈에 env 를 들이면 테스트가 환경에 따라 흔들린다(스위퍼의 STALE_MS 와 같은 분업).
const CHURN_MS = Number(process.env.MCP_STREAM_CHURN_MS) || STREAM_CHURN_MS;

// 5분마다 활성 연결 요약 로그 (디버깅용).
// ⏱️ 주기도 env 로 낮출 수 있다 — 스위퍼의 MCP_SWEEP_INTERVAL_MS 와 같은 이유다.
// 이 요약이 P2~P4(호출 델타·툴 집계·스트림 나이·주기 이탈 경고)를 전부 싣고 나가는데,
// 5분을 기다려야만 볼 수 있으면 **끝까지 밟는 시험을 아무도 안 한다**. 운영에서는 설정하지
// 않으므로 동작이 바뀌지 않는다.
const SUMMARY_INTERVAL_MS = Number(process.env.MCP_SUMMARY_INTERVAL_MS) || 5 * 60 * 1000;
// 프로세스 자원(메모리·CPU·루프 지연·소켓) — 읽는 법·근거는 src/util/proc-stats.ts 머리.
const sampleProc = createProcSampler(nodeProcSources());
setInterval(guardJob('mcp-summary', () => {
  // ⛔ **세션이 0 이어도** 찍는다 — 아래 early return 보다 앞에 둔다. 추세가 끊기면 누수를 못 읽는다.
  log(EV.proc.stats, { line: formatProcStats(sampleProc()) });
  // 경고 이상 셈(src/util/log.ts) — 0 이면 줄이 없다 · 같은 5분 박자 · 세션 0 이어도(아래 early return 앞)
  const issueCounts = takeIssueCounts();
  const issues = formatIssueSummary(issueCounts);
  if (issues) log(EV.log.issues, { line: issues });
  // 관리 탭 2단계(src/admin/stats.ts · drizzle/0047) — 같은 창의 오류 · 경고 셈 + 모아 둔 이용 통계를 창마다 한 번 DB 에(immediate · 실패하면 다음 창에 ·
  // 던지지 않는다) · 세션 0 이어도(REST 셈 · 오류 셈은 세션과 무관)
  noteIssueWindow(issueCounts);
  flushStats();
  const sessions = Object.keys(transports).length;
  if (sessions === 0) return;
  const now = Date.now();
  // 스트림 상태를 함께 찍는다 — 옛 로그는 SSE 로 붙어 있는 세션도 그냥 "idle=24m" 으로 보여줘
  // 살아 있는 연결과 좀비를 구분할 수 없었다(그래서 사고 원인이 로그에서 안 보였다).
  // 조립은 session-log.ts 의 순수 함수가 한다(테스트 가능한 자리에 두려고).
  log(EV.mcp.activeSessions, { sessions, idle: formatActiveSessions(sessionMeta, now) });
  // ⚠️ 델타의 기준점 갱신은 **찍은 뒤에** 한다. 순수 함수는 상태를 안 건드린다.
  for (const m of Object.values(sessionMeta)) m.reqCountAtSummary = m.reqCount;
  // 툴별 집계 — 호출이 0 이면 줄 자체를 안 찍는다(조용한 창에 줄을 만들지 않는다).
  const calls = formatCallCounts(callCounts);
  if (calls) log(EV.mcp.calls, { calls });
  for (const k of Object.keys(callCounts)) delete callCounts[k];
  // 정상 교체 주기를 넘겨 쥐고 있는 스트림 — 세션당 한 번만 적는다.
  // ⚠️ **정보이지 결함 판정이 아니다**(11-02 경고 → 정보 · SDK 1.32.2 keep-alive 뒤엔 긴 스트림이 정상 — session-log.ts 의 STREAM_CHURN_MS).
  for (const h of pickHeldStreams(sessionMeta, now, CHURN_MS)) {
    log(EV.mcp.streamHeld, {
      sid: h.sid,
      agent: h.agentId,
      age: fmtDuration(h.ageMs),
      window: fmtDuration(CHURN_MS),
    });
    const m = sessionMeta[h.sid];
    if (m) m.churnWarnedAt = m.streamOpenedAt;
  }
}, EV.job.failed), SUMMARY_INTERVAL_MS);

// Stale 세션 sweeper: 좀비 transport 강제 종료(맵 누수 방지).
// **판정은 src/mcp/session-sweeper.ts 의 순수 함수가 한다** — 그 자리는 1시간 타이머와 실제
// 소켓 없이는 재현이 안 돼 테스트가 불가능했고, 그래서 "SSE 로 붙어 있는 세션을 idle 로 오인"하는
// 결함이 아무에게도 안 걸린 채 살아 있었다(2026-08-14 실사용 사고).
// close()는 transport.onclose를 트리거하므로 cleanupSession 로그가 자동으로 남음.
// ⏱️ 두 타이밍은 **env 로 낮출 수 있다**(기본값은 운영값 그대로: 1h / 10분).
// 이유는 이 사고의 교훈 그대로다 — 판정을 순수 함수로 뺐어도, **끝까지 밟는 시험**은
// 서버를 띄워야 하고 그때 1시간을 기다려야 하면 아무도 안 밟는다. 격리 인스턴스에서
// 임계를 초 단위로 낮추면 같은 코드 경로를 2분 만에 검증할 수 있다.
// (운영에서는 두 env 를 설정하지 않으므로 동작이 바뀌지 않는다.)
const STALE_MS = Number(process.env.MCP_STALE_SESSION_MS) || STALE_SESSION_MS;
const SWEEP_INTERVAL_MS = Number(process.env.MCP_SWEEP_INTERVAL_MS) || 10 * 60 * 1000;
setInterval(guardJob('mcp-stale-sweep', () => {
  const now = Date.now();
  const stale = pickStaleSessions(sessionMeta, now, STALE_MS);
  for (const { sid, reason } of stale) {
    const t = transports[sid];
    if (!t) continue;
    // 사유·스트림 수·IP 를 함께 남긴다. 옛 로그는 idle 시간만 찍어서, 살아 있는 세션을
    // 잘못 치우고 있다는 사실이 **로그에 있는데도 안 보였다**(2026-08-14 사고).
    const m = sessionMeta[sid];
    log(reason === 'half_open' ? EV.mcp.closingHalfOpen : EV.mcp.closingStale, {
      sid,
      reason,
      idle: fmtDuration(now - m.lastReqAt),
      streams: m.openStreams,
      requests: m.reqCount,
      ip: m.clientIp,
      agent: m.agentId,
    });
    t.close().catch((err: unknown) => {
      log(EV.mcp.staleCloseFailed, { sid, message: errorMessage(err) });
    });
    // 안전망: onclose가 못 잡았을 경우 강제 정리
    setTimeout(() => {
      if (transports[sid]) cleanupSession(sid, 'stale_timeout');
    }, 5000);
  }
}, EV.job.failed), SWEEP_INTERVAL_MS);

// ─── 루트 색인 ────────────────────────────────────────────
// curl 로 허브를 더듬는 에이전트가 처음 닿는 자리 — 그동안 404 였다. REST 포트와 같은 내용(src/api/hub-index.ts).
app.get('/', (req: Request, res: Response) => {
  res.json(hubIndex(requestUrlOf(req)));
});

// ─── Health Check 엔드포인트 ──────────────────────────────
// 몸 = src/mcp/health.ts — 관문이 켜진 허브에서 LAN 은 {status, tls} 만(4001 과 같은 판정 · 리포트 #2211 인증-1 · 11-14) · 503 에 원문 오류 없음.
app.get('/health', (req: Request, res: Response) => {
  const r = mcpHealth(req, MCP_LOGIN_MODE, { tools: TOOL_NAMES, startedAtMs: SERVER_START });
  res.status(r.status).json(r.body);
});

// ─── 옛 에이전트용 GET /sse — 닫았다(2026-10-26 · docs/DESIGN-rest-lock.md G7) ──────
// 받는 클라이언트가 처음부터 0이었다(src/sse/CLAUDE.md — MCP 표준 GET 스트림이 같은 일을 하고 에이전트는 임의 SSE 를 못 연다)
// · 10-20 이후 접속 0 · LAN 누구나 agent_id 만 대면 그 에이전트 이름으로 붙을 수 있는 열린 문이었다(CORS `*` 까지).
// 이제 이 경로는 express 기본 404 다. 쓰기 경로의 푸시 · 연결 맵(옛 src/sse/events.ts · connection-manager.ts)도 10-28 걷었다.
// ⛔ 다시 열지 마라 — 서버→에이전트 알림은 MCP 세션의 GET 스트림 몫이고, 대시보드는 4001 `/sse/monitor` 를 쓴다.

// 4000 앞단 오류 처리기 — 모든 오류를 JSON-RPC 몸(HTML 대신) + log(EV) 로. 라우트 뒤에 등록해야 에러 미들웨어로 인식된다.
//  · 413(express.json 본문 한도 MCP_BODY_LIMIT) — 클라이언트가 "왜 막혔는지"를 알 수 있게(과거엔 원인 불명 오버플로우로 보였음).
//  · 그 밖의 4xx(깨진 JSON · 문자 집합 · 끊김) = 경고 · 5xx(라우트 안 예외) = error(스택은 로거가 한 창에 한 번) — 리포트 #2211 뼈대-2 · 11-14:
//    그 전엔 413 밖은 Express 기본 처리기로 넘겨 HTML 오류 쪽 + console.error 스택(로거 밖 · 문구 · code 없음)이었다(깨진 JSON POST 하나 = 스택 한 덩이).
//  · 이미 보내기 시작했으면 더 쓸 수 없다 — 기록하고 연결을 끊는다(기본 처리기와 같은 끝).
// ⛔ next(err) 로 기본 처리기에 넘기지 않는다(console 스택 · HTML).
const loggedErrors = new WeakSet<object>(); // 라우트가 이미 찍은 예외(handleRequest(init) failed) — 여기서 또 찍지 않는다
app.use((err: Error & { type?: string; statusCode?: number }, req: Request, res: Response, _next: NextFunction) => {
  const status = httpErrorStatus(err);
  if (err && (err.type === 'entity.too.large' || status === 413)) {
    log(EV.mcp.bodyTooLarge, { limit: String(MCP_BODY_LIMIT) });
    res.status(413).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: tr`요청 본문이 한도(${MCP_BODY_LIMIT})를 초과했습니다. 서버 env MCP_BODY_LIMIT로 상향하거나, 큰 이미지는 리포트 image 블록(REST 업로드 → image_id 참조)을 사용하세요.`,
      },
      id: null,
    });
    return;
  }
  const ip = clientIpOf(req);
  const already = err !== null && typeof err === 'object' && loggedErrors.has(err);
  if (status < 500) {
    log(EV.mcp.badRequest, { method: req.method, path: req.path, status, type: err?.type ?? '-', ip }, { group: ip });
  } else if (!already) {
    log(EV.mcp.httpError, { method: req.method, path: req.path, status, ip, message: errorMessage(err) }, { err });
  }
  if (res.headersSent) {
    req.socket.destroy();
    return;
  }
  if (status < 500) res.status(status).json(clientErrorBody(err));
  else res.status(500).json(INTERNAL_ERROR_BODY);
});

// ─── 서버 시작 ────────────────────────────────────────────
// 인증서 파일이 있으면 같은 포트를 HTTPS 로(src/util/hub-tls.ts · 소유자 10-20 "https 로 바로 전환, http 를 닫고").
// 반쪽 설정이면 여기서 던져 기동이 멈춘다(조용히 HTTP 로 뜨지 않는다 — 배포 예행 기동이 먼저 잡는다). REST 도 같은 값을 쓴다.
const TLS = startHubTls();
log(EV.tls.describe, { line: describeHubTls(TLS, tlsDir()) });
// 받는 주소 — 기본 127.0.0.1(이 PC 안에서만) · LAN 허브는 HUB_HOST=0.0.0.0(src/util/bind-host.ts)
const BIND_HOST = hubBindHost();
log(EV.hub.bind, { host: BIND_HOST });
if (!isLoopbackHost(BIND_HOST)) log(EV.hub.lanOpen, { host: BIND_HOST });
HOST_POLICY = hostPolicy({ tls: !!TLS, bindHost: BIND_HOST }); // 평문이면 Host 를 본다 · HTTPS 면 null(src/util/host-check.ts)
log(EV.hub.hostCheck, { line: describeHostPolicy(HOST_POLICY) });
// 허브 언어(HUB_LANG · src/i18n/lang.ts) — 처음 읽은 값으로 고정(툴 정의 · 지문 · 응답이 같은 언어) · 모르는 값 = 경고 + 한국어
const HUB_LANG_SETTING = hubLangSetting();
log(EV.hub.lang, { line: describeHubLang(HUB_LANG_SETTING) });
if (HUB_LANG_SETTING.invalid && HUB_LANG_SETTING.raw !== null) log(EV.hub.langInvalid, { raw: HUB_LANG_SETTING.raw });
const MCP_LOGIN_MODE = loginMode({ tls: !!TLS, bindHost: BIND_HOST });
// 재사용 · 클라이언트 회수로 가족이 끝나면 그 가족의 세션 · 스트림을 바로 닫는다(④ · I8)
OAUTH_HTTP = MCP_LOGIN_MODE === 'session' ? oauthRouter({ scheme: 'https', onFamilyEnded: (familyId, why) => closeAuthSessions({ familyId }, why) }) : null;
log(EV.hub.oauthRoutes, { on: !!OAUTH_HTTP, mode: MCP_LOGIN_MODE });
for (const w of tlsExpiryWarnings(TLS)) log(EV.tls.expiryWarning, { line: w }); // 만료 60일 안 · 폐기 목록 날짜 못 읽음(경고 · out 로그 · code=tls.expiry_warning) — 지금 값은 REST /health 의 tls_expiry
// 이 PC 의 주소가 서버 인증서 SAN 에 있나(DHCP 로 바뀌면 다른 PC 가 TLS 이름 검사에서 거절 · 12-08 실기기) — 기동 때 · 10분마다 · 새로 빠진 주소만 경고 · 지금 값은 /health 의 tls_san
const checkTlsSan = () => refreshTlsSan(TLS, BIND_HOST).then((w) => { if (w) log(EV.tls.sanMissing, { line: w }); });
guardJob('tls-san', checkTlsSan, EV.job.failed)();
if (TLS) setInterval(guardJob('tls-san', checkTlsSan, EV.job.failed), TLS_SAN_RECHECK_MS).unref();
const mcpServer = TLS ? https.createServer({ key: TLS.key, cert: TLS.cert }, app) : http.createServer(app);
const onMcpListening = () => {
// 모니터(대시보드) keepalive. 에이전트 ping 과 분리한 이유: 그쪽은 연결이 0이면 일찍
// 반환해 DB 쓰기까지 건너뛰는데, 그 조건에 모니터가 걸리면 모니터만 ping 을 못 받는다.
setInterval(guardJob('monitor-ping', () => {
  const pruned = monitorPingAll();
  if (pruned > 0) log(EV.sse.monitorPruned, { pruned });
}, EV.job.failed), 30_000);
  // Activity 기반 online/offline 스윕 시작 (1시간 idle → offline)
  startLivenessSweeper();
  // 기동 10분 뒤 "내려가기 전 활동했는데 아직 안 돌아온 에이전트" 한 번(읽기만 · unref · src/mcp/boot-return.ts)
  // 내려간 때 = 지난 프로세스의 살아 있음 기록 — ⭐ **먼저 읽고 넘긴 뒤** 이번 프로세스의 기록을 시작한다(먼저 쓰면 지난 값이 지워진다 · src/mcp/alive-mark.ts)
  startBootReturnReport({ delayMs: Number(process.env.HUB_BOOT_RETURN_MS) || undefined, aliveAt: readAliveAt() });
  // 기동 기록 한 줄(src/mcp/hub-boots.ts · drizzle/0041) — 지난 살아 있음을 이번 기록 **전에** 읽어 "내려간 때"로 · 표가 없어도(배포 창) 허브는 뜬다
  noteHubBoot(BUILD, readAliveAt());
  startAliveMark();
  // WAL 주기 체크포인트 — 종료 훅이 안 뜨는 플랫폼에서 사본이 낡는 것을 막는 **실질 보장**
  startWalCheckpointLoop();
  // 파일 보관소 — 보관 기한 지난 파일·버려진 업로드 자리·오래된 토큰 정리(1시간마다)
  startFileSweeper();
  // 머신 잠금 — 1분마다 기한 만료·줄 시간 초과 정리 + 줄 재판정(기동 뒤 10분은 유예 · 설계 D8)
  startMachineSweeper();
  // 경고판 알림 — 1분마다 끝 임박 · 로그인 끝 · 새 기기 요청 · 기동 10분 뒤 안 돌아옴을 열고 풀림을 닫는다(2a-2 ⑤ · src/auth/notice-sweep.ts · unref)
  startNoticeSweeper();
  // 끝난 로그인 기록 — 끝난 지 30일 지난 OAuth 토큰 · 대시보드 세션을 하루 한 번 지운다(기동 5분 뒤 첫 번 · unref · src/auth/retention.ts · #2211 인증-4)
  startAuthRetention();
  // 읽기 셋(inbox · 머신 읽기 둘)의 머리 갈래 수 — 메모리에 모은 것을 1분마다 한 번 DB 에(3단계 ① · src/auth/read-auth.ts · unref · 끝날 때 shutdown 이 남은 것을)
  startReadAuthFlush();
  // 관리 탭 집계 정리 — 90일 지난 이용 통계 · 30일 지난 오류 · 경고 창을 하루 한 번(기동 5분 뒤 첫 번 · unref · src/admin/stats.ts · 기획 #2411 D3)
  startStatsRetention();
  // 도구가 지난 기동과 달라졌으면 hub:tools 알림(src/tools/tool-changes.ts) — 실패해도 허브는 그대로 뜬다(표가 없는 배포 창 등)
  // 지문은 세션이 받는 글로(허브 언어 · src/i18n/tools) — ko 면 예전과 같은 manifest · en 으로 바꾼 첫 기동은 설명 · 인자 설명이 바뀌어 알린다
  try {
    const t = announceToolChanges({ manifest: toolManifestFor(hubLangSetting().lang), commit: BUILD.commit });
    if (t.first) log(EV.tools.firstFingerprint, undefined);
    else if (t.diff && (t.diff.added.length || t.diff.removed.length || t.diff.params.length || t.diff.described.length)) {
      log(EV.tools.changed, {
        added: t.diff.added.length,
        params: t.diff.params.length,
        removed: t.diff.removed.length,
        described: t.diff.described.length,
        notified: t.notified,
      });
    }
  } catch (e) {
    log(EV.tools.notifySkipped, { message: errorMessage(e) }, { err: e });
  }
  log(EV.hub.mcpListening, { port: PORT_MCP, since: sinceNodeStart() });
  const ka = tcpKeepAliveMs();
  log(EV.hub.tcpKeepalive, { ka });
  log(EV.hub.mcpEndpoint, { url: `${hubScheme()}://${BIND_HOST}:${PORT_MCP}/mcp` });
  log(EV.hub.healthCheck, { url: `${hubScheme()}://${BIND_HOST}:${PORT_MCP}/health` });
  // REST API 서버 시작
  startApiServer().catch(err => {
    log(EV.rest.startFailed, { message: errorMessage(err) }, { err });
  });
};
// HTTPS 면 같은 포트에서 첫 바이트로 가른다(src/util/dual-port.ts) — TLS 는 위 앱 · 평문(옛 http 설정)은 안내만 주는 MCP
// (src/mcp/plain-guide.ts · 데이터 0). 포트를 못 열면 기동을 멈춘다(예전 app.listen 과 같은 결과 — 배포 예행 기동이 잡는다).
if (TLS) {
  const plainGuide = http.createServer(
    createPlainMcpGuideApp(() => ({
      mcpPort: PORT_MCP,
      apiPort: hubApiPort(),
      fingerprint: TLS.fingerprint256,
    })),
  );
  listenDual({ port: PORT_MCP, host: BIND_HOST, tls: mcpServer as https.Server, plain: plainGuide }).then(onMcpListening, (err) => {
    log(EV.hub.portFailed, { port: PORT_MCP, message: errorMessage(err) }, { err });
    process.exit(1);
  });
} else {
  keepAliveOnConnection(mcpServer); // HTTPS 를 꺼도 같은 TCP keepalive(B5 · src/util/dual-port.ts)
  mcpServer.listen(PORT_MCP, BIND_HOST, onMcpListening);
}

// ─── Graceful shutdown ────────────────────────────────────
// ⚠️ **sqlite 를 닫는 것이 이 핸들러의 핵심이다.** 예전엔 transport 만 닫고 process.exit(0)
// 로 직행했는데, 그러면 WAL 이 체크포인트되지 않아 **hub.db 파일 하나만 복사한 사본이
// 조용히 낡는다**(실측 피해: 사본에 messages 36건 누락). 최악인 점은 `PRAGMA integrity_check`
// 가 그 사본에 **ok 를 리턴**한다는 것이다 — 손상이 아니라 '덜 최신'이라 무결성 검사로는
// 절대 안 잡힌다. 백업 절차는 VACUUM INTO 로 우회했지만 근본 원인은 여기였다.
//
// ⚠️⚠️ **이 핸들러에만 의존하지 마라 — Windows 에서는 안 뜬다.** 2026-08-14 직접 측정:
// `process.kill(pid,'SIGTERM')` 도 `process.kill(pid,'SIGINT')` 도 프로세스는 죽이지만
// **핸들러를 호출하지 않는다**(TerminateProcess 로 매핑). 즉 pm2 restart/stop 경로에서는
// 이 코드가 돌 보장이 없다. 실제 보장은 `src/db/checkpoint.ts` 의 **주기 체크포인트**가 한다.
// 여기는 POSIX·실제 콘솔 Ctrl+C 에서만 도는 보너스 경로다(비용 0 이라 남겨 둔다).
let shuttingDown = false;
async function shutdown(signal: string, code = 0): Promise<void> {
  if (shuttingDown) return; // 중복 시그널에 close() 를 두 번 부르면 throw 한다
  shuttingDown = true;
  log(EV.hub.shuttingDown, { signal });

  for (const sid in transports) {
    try {
      await transports[sid].close();
    } catch (err) {
      log(EV.mcp.shutdownCloseFailed, { sid, message: errorMessage(err) });
    }
    delete transports[sid];
  }

  // 읽기 셋 머리 갈래 수 — 모아 둔 것(길어야 1분어치)을 닫기 전에 쓴다(3단계 ① · 실패는 그 함수가 로그만)
  flushReadAuth();
  // 관리 탭 집계 — 모아 둔 이용 통계 + 지금 창의 오류 · 경고(길어야 5분어치 · 실패는 그 함수가 로그만)
  noteIssueWindow(takeIssueCounts());
  flushStats();

  // WAL → 본 파일로 접고 닫는다. 실패해도 종료는 계속한다(멈춰 있는 것보다 낫다).
  try {
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
    sqlite.close();
    log(EV.hub.dbClosed, undefined);
  } catch (err) {
    log(EV.hub.dbCloseFailed, { message: errorMessage(err) }, { err });
  }

  process.exit(code);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// 죽는 예외(10-28) — 처리기가 없으면 Node 가 스택만 찍고 내려가 허브 로그엔 사건이 없었다. critical 로 남기고 같은 종료 길(세션 닫기 · WAL)로
// 내려간다 → pm2 autorestart 가 다시 띄운다(결과는 예전과 같다 · 기록이 더해진다). 종료 코드 1 — 정상 종료(0)와 가른다.
process.on('uncaughtException', (e) => {
  log(EV.proc.uncaught, { message: errorMessage(e) }, { err: e });
  void shutdown('uncaughtException', 1);
});
process.on('unhandledRejection', (e) => {
  log(EV.proc.unhandled, { message: errorMessage(e) }, { err: e });
  void shutdown('unhandledRejection', 1);
});
// 메모리 상한(10-28) — rss 가 상한을 잇따라 넘으면 위 shutdown 으로 스스로 끝나고 pm2 autorestart 가 다시 띄운다.
// pm2 의 max_memory_restart 는 이 PC 에서 메모리를 못 잰다(wmic 없음) · 규칙 · 까닭 = src/util/memory-watchdog.ts 머리.
startMemoryWatchdog(() => void shutdown('memory-limit'));
