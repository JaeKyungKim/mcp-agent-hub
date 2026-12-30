// 로그 사건 목록(2026-10-28 · src/util/log.ts 의 짝) — 허브가 찍는 줄의 **문구 · 수준 · 태그를 한 곳에**.
// 자리마다 템플릿을 새로 쓰지 않는다: 부르는 쪽은 `log(EV.files.downloadDone, {...})` 만. 문구는 예전 줄과 **바이트까지 같다**
// (경고 이상은 줄 끝에 ` · code=<키>` 만 붙는다) — 문서(docs/claude/commands.md) · grep · 문구를 붙잡는 시험이 그 모양에 기댄다.
// 태그가 빈 사건 = 형식 함수(그 모듈의 시험이 바이트로 붙잡는다)가 만든 줄을 그대로 싣는다.
// 수준을 고르는 기준: critical = 허브가 내려가거나 못 뜬다 · error = 허브 쪽 고장(누군가 고쳐야 한다) · warn = 거절 · 끊김 · 상한 · 클라이언트
// 쪽 문제(셀 가치가 있다) · info = 사건 기록. ⛔ 새 줄은 여기에 사건을 더하고 부른다(console.log · error · warn 직접 금지 — test/log.test.ts 게이트).
import { event } from './log';
import { RESET } from '../auth/reset-command';

type Err = { message: string };
/** 정보 줄의 값 칸(10-29 로거 2차) — 옛 console.log 템플릿이 받던 그대로 아무 값이나(문구가 `${}` 로 찍는다 · 꼴은 부르는 자리가 만든다) */
type V = unknown;

// 같은 문구를 정보 · 경고 두 사건이 나눠 쓴다(10-29 소유자 "여섯 다 올리기" — 문제인 경우만 경고로 셈 · 문구는 옛 줄 그대로)
type ClosingF = { sid: V; reason: V; idle: V; streams: V; requests: V; ip: V; agent: V };
const closingText = (f: ClosingF) =>
  `Closing stale session: ${f.sid} (reason=${f.reason}, idle=${f.idle}, streams=${f.streams}, requests=${f.requests}, ip=${f.ip}${f.agent ? `, agent=${f.agent}` : ''})`;
type RepoRegisteredF = { workspace: V; proj: V; url: V; result: V; branchApplied: V; b: V };
const repoRegisteredText = (f: RepoRegisteredF) =>
  `${f.workspace}${f.proj ? `/${f.proj}` : ''} → ${f.url} (${f.result})${f.branchApplied ? ` branch=${f.b}` : ''}`;
type RepoSyncedF = { workspace: V; proj: V; result: V };
const repoSyncedText = (f: RepoSyncedF) => `${f.workspace}${f.proj ? `/${f.proj}` : ''} ${f.result}`;
// POST 거절 — 세션 없는 server/discover 탐침만 정보(11-02 소음 조정 · 고르는 판정 = src/mcp/session-reject.ts 의 isDiscoverProbe)
type PostRejectedF = { ip: string; hadSid: boolean; suffix: string };
const postRejectedText = (f: PostRejectedF) => `POST rejected: missing/invalid session_id (ip=${f.ip}, hadSid=${f.hadSid}${f.suffix})`;
// GET 거절 — 세션 없는 GET(mcp-remote 의 전송 탐침)만 정보(11-04 소음 조정 · 고르는 판정 = src/mcp/session-reject.ts 의 isGetProbe)
type GetRejectedF = { ip: string; known: boolean };
const getRejectedText = (f: GetRejectedF) => `GET stream rejected: ${f.known ? 'unknown' : 'missing'} session_id (ip=${f.ip})`;

export const EV = {
  // ── 허브 기동 · 종료 ───────────────────────────────────
  hub: {
    mcpListening: event<{ port: number; since: string }>('hub.mcp_listening', 'info', 'MCP Agent Hub', (f) => `MCP server listening on port ${f.port} · ${f.since}`),
    tcpKeepalive: event<{ ka: number }>(
      'hub.tcp_keepalive',
      'info',
      'MCP Agent Hub',
      (f) => `TCP keepalive: ${f.ka > 0 ? `${f.ka}ms` : '끔'} (HUB_TCP_KEEPALIVE_MS · 4000·4001 받은 연결마다 — 반쯤 열린 GET 스트림을 커널이 확인해 끊는다)`,
    ),
    // 받는 주소(src/util/bind-host.ts · 10-29) — 루프백 밖이면 경고(평문이거나 계정 0개면 인증이 없어 같은 LAN 의 누구나 붙는다)
    bind: event<{ host: string }>('hub.bind', 'info', 'MCP Agent Hub', (f) => `받는 주소 ${f.host}(HUB_HOST · 기본 127.0.0.1 = 이 PC 안에서만)`),
    lanOpen: event<{ host: string }>(
      'hub.lan_open',
      'warn',
      'MCP Agent Hub',
      (f) => `루프백이 아닌 ${f.host} 에서 받는다 — HTTPS 에서 계정이 생기면 사람용 REST · 대시보드(사람 로그인 1단계) · MCP · 셸 쓰기(2a-3) · inbox · 머신 상태 읽기(3단계 ② · 머신 읽기만 허브 PC 직접 예외)는 로그인 · 토큰이 있어야 한다 · 평문이거나 계정 0개면 같은 LAN 의 누구나 붙는다 (이 PC 안에서만이면 HUB_HOST 를 비운다)`,
    ),
    // 요청 Host 검사(src/util/host-check.ts · 10-30) — 평문일 때만 · 막은 줄은 같은 Host 마다 한 창에 다섯 줄까지(그 뒤는 세기만)
    hostCheck: event<{ line: string }>('hub.host_check', 'info', 'MCP Agent Hub', (f) => `Host 검사: ${f.line}`),
    // 허브 언어(src/i18n/lang.ts · 다국어 2단계 · 11-14) — 모델에게 가는 글의 언어 · 모르는 값이면 경고 + 한국어(기본)
    lang: event<{ line: string }>('hub.lang', 'info', 'MCP Agent Hub', (f) => `허브 언어 ${f.line}`),
    langInvalid: event<{ raw: string }>(
      'hub.lang_invalid',
      'warn',
      'MCP Agent Hub',
      (f) => `HUB_LANG=${JSON.stringify(f.raw)} 는 모르는 값 — 한국어(ko)로 뜬다(고를 수 있는 값 = ko · en · 바꾸려면 실행 폴더 .env 를 고치고 배포 — 종료 3 = pm2 delete + start)`,
    ),
    oauthRoutes: event<{ on: boolean; mode: string }>('hub.oauth_routes', 'info', 'MCP Agent Hub', (f) =>
      f.on
        ? 'MCP 로그인(OAuth) 길: 켬 — 메타 둘 · /authorize · /token · /register · /revoke · 승인 화면 /approve · /mcp 고르는 문(LAN + HTTPS · 머리 없는 머신은 그대로)'
        : `MCP 로그인(OAuth) 길: 끔 — 로그인 모드 ${f.mode}(LAN + HTTPS 일 때만 켠다)`,
    ),
    hostRejected: event<{ port: number; host: string; method: string; path: string; ip: string }>(
      'hub.host_rejected',
      'warn',
      'MCP Agent Hub',
      (f) => `받지 않는 Host ${f.host} 로 온 요청을 막았다(${f.port} · ${f.method} ${f.path} · ip=${f.ip}) — DNS rebinding 막기 · 더 받을 이름 = HUB_ALLOWED_HOSTS`,
      5,
    ),
    mcpEndpoint: event<{ url: string }>('hub.mcp_endpoint', 'info', 'MCP Agent Hub', (f) => `MCP endpoint:  ${f.url}`),
    healthCheck: event<{ url: string }>('hub.health_check', 'info', 'MCP Agent Hub', (f) => `Health check: ${f.url}`),
    portFailed: event<{ port: number } & Err>('hub.port_failed', 'critical', 'MCP Agent Hub', (f) => `${f.port} 를 열지 못했다: ${f.message}`),
    shuttingDown: event<{ signal: string }>('hub.shutting_down', 'info', 'MCP Agent Hub', (f) => `Shutting down (${f.signal})...`),
    dbClosed: event('hub.db_closed', 'info', 'MCP Agent Hub', () => 'DB checkpointed and closed.'),
    dbCloseFailed: event<Err>('hub.db_close_failed', 'error', 'MCP Agent Hub', (f) => `DB close failed: ${f.message}`),
    // 기동 기록(src/mcp/hub-boots.ts · drizzle/0041) — 표가 없는 배포 창이면 이 줄 하나 · 허브는 그대로 뜬다
    bootRecordFailed: event<Err>('hub.boot_record_failed', 'error', 'MCP Agent Hub', (f) => `허브 기동 기록을 건너뛴다(허브는 그대로 뜬다): ${f.message}`),
  },
  // ── 프로세스 · 주기 작업 ─────────────────────────────────
  proc: {
    stats: event<{ line: string }>('proc.stats', 'info', 'Proc', (f) => f.line),
    uncaught: event<Err>('proc.uncaught', 'critical', 'Proc', (f) => `처리 안 된 예외 — 내려간다(pm2 가 다시 띄운다): ${f.message}`),
    unhandled: event<Err>('proc.unhandled', 'critical', 'Proc', (f) => `처리 안 된 Promise 거절 — 내려간다(pm2 가 다시 띄운다): ${f.message}`),
  },
  job: {
    failed: event<{ job: string } & Err>('job.failed', 'error', 'Jobs', (f) => `주기 작업 ${f.job} 실패 — 다음 차례에 다시 돈다: ${f.message}`, 3),
  },
  log: {
    issues: event<{ line: string }>('log.issues', 'info', 'Log', (f) => `Issues(5m): ${f.line}`),
  },
  // ── 관리 탭 2단계 집계(src/admin/stats.ts · drizzle/0047) ──
  stats: {
    flushFailed: event<{ usage: number; issues: number } & Err>(
      'stats.flush_failed',
      'error',
      'Stats',
      (f) => `관리 탭 집계 쓰기 실패 — 수는 메모리에 두고 다음 창에 다시 쓴다(이용 ${f.usage}줄 · 오류 · 경고 ${f.issues}줄 · drizzle/0047 적용 여부 확인): ${f.message}`,
      1,
    ),
    capped: event<{ kind: string; day: string; max: number }>(
      'stats.capped',
      'warn',
      'Stats',
      (f) => `이용 통계 ${f.kind} 의 ${f.day} 키가 상한 ${f.max} 에 닿았다 — 그 뒤 새 키는 '(상한 넘음)' 한 칸에 센다`,
      1,
    ),
    pruned: event<{ usage: number; issues: number; usageDays: number; issueDays: number }>(
      'stats.pruned',
      'info',
      'Stats',
      (f) => `관리 탭 집계 정리 — 이용 ${f.usage}줄(${f.usageDays}일 지남) · 오류 · 경고 ${f.issues}줄(${f.issueDays}일 지남)`,
    ),
  },
  // ── 관리 탭 3단계 백업 정리(src/admin/backups.ts · 대시보드 단추 하나 · 자동 지우기 없음) ──
  admin: {
    backupsPruned: event<{ n: number; bytes: number; skipped: number; failed: number; who: string }>(
      'admin.backups_pruned',
      'info',
      'Admin',
      (f) =>
        `백업 정리 — ${f.n}개 지움(${(f.bytes / 1024 ** 2).toFixed(1)}MB)${f.skipped ? ` · 건너뜀 ${f.skipped}(남길 것 · 이미 없음)` : ''}${f.failed ? ` · 실패 ${f.failed}` : ''} (${f.who})`,
    ),
    backupPruneFailed: event<{ n: number; codes: string }>(
      'admin.backup_prune_failed',
      'warn',
      'Admin',
      (f) => `백업 정리 중 ${f.n}개를 못 지웠다(${f.codes}) — 파일은 그대로 · 다시 누르면 다시 판정한다`,
    ),
  },
  // ── MCP(4000) ────────────────────────────────────────
  mcp: {
    // 다섯 툴(create_entry · ack_entry · set_tech_usage · register_report 저자 · verify_feature_guide)의 신원 대조 거절(리포트 #2211 리포트-6 ·
    // src/tools/caller-check.ts refuseCaller) · the four message tools (send_message · send_direct_message · reply_message · read_messages)
    // since 12-16 (audit #3780 M8 · Q1 · refuseOtherAgent). Both were recorded only for a few days first (mcp.caller_would_refuse in older logs).
    callerRefused: event<{ tool: V; code: V; claimed: V; session: V; ws: V }>(
      'mcp.caller_refused',
      'warn',
      'MCP',
      (f) => `신원 대조 거절: tool=${f.tool} code=${f.code} claimed=${f.claimed} session=${f.session} ws=${f.ws}`,
    ),
    transportError: event<{ sid: string } & Err>('mcp.transport_error', 'error', 'MCP', (f) => `Transport error: ${f.sid} — ${f.message}`),
    // 같은 문구 — 클라이언트 쪽 4xx(406 · 415 · 400 · SDK 가 그 요청에 이미 답했다)는 경고로 센다(리포트 #2211 뼈대-6 · 409 는 위 error 그대로)
    transportClientError: event<{ sid: string } & Err>('mcp.transport_client_error', 'warn', 'MCP', (f) => `Transport error: ${f.sid} — ${f.message}`, 5),
    // 4000 앞단 오류(src/index.ts 오류 미들웨어 · 리포트 #2211 뼈대-2) — 4xx = 본문을 못 읽었다(클라이언트) · 5xx = 라우트 안 예외(허브)
    badRequest: event<{ method: string; path: string; status: number; type: string; ip: string }>(
      'mcp.bad_request',
      'warn',
      'MCP',
      (f) => `HTTP ${f.status} — 요청 본문을 못 읽었다(${f.type}) · ${f.method} ${f.path} (ip=${f.ip})`,
      3,
    ),
    httpError: event<{ method: string; path: string; status: number; ip: string } & Err>(
      'mcp.http_error',
      'error',
      'MCP',
      (f) => `HTTP ${f.status} — ${f.method} ${f.path} 처리 중 예외(ip=${f.ip}): ${f.message}`,
    ),
    initFailed: event<{ ip: string } & Err>('mcp.init_failed', 'error', 'MCP', (f) => `handleRequest(init) failed (ip=${f.ip}): ${f.message}`),
    requestFailed: event<{ sid: string } & Err>('mcp.request_failed', 'error', 'MCP', (f) => `handleRequest failed: sid=${f.sid} — ${f.message}`),
    // 거절은 서버 결함이 아니라 클라이언트 상태(옛 세션 id) — 그래도 센다(10-21 ~ 28 POST 2,163 · GET 241줄)
    // 11-02 소음 조정(소유자): 재기동 · 수거 뒤엔 같은 IP 에서 한 번에 12 ~ 14줄이 몰린다 → IP 로 묶어 한 창에 IP 마다 셋까지(그 뒤는 세기만 ·
    // 요약에 `IP ×N`) · 세션 없는 server/discover 탐침(10-29 ~ 11-02 POST 거절 121 중 97 · Claude Code 가 먼저 묻고 거절되면 곧바로
    // initialize — 97 모두 이어서 붙었다)은 정보 사건 discoverProbe 로 — 문구는 같다
    postRejected: event<PostRejectedF>('mcp.post_rejected', 'warn', 'MCP', postRejectedText, 3),
    discoverProbe: event<PostRejectedF>('mcp.discover_probe', 'info', 'MCP', postRejectedText),
    // 11-04 소음 조정(소유자 "탐침도 내리고 닫기"): 세션 없는 GET 거절(10-07 ~ 11-04 124 중 123 이 5초 안에 같은 IP 의 initialize —
    // mcp-remote 가 전송을 고르는 탐침)은 정보 사건 getProbe 로 — 문구는 같다 · 모르는 세션 id 를 실은 GET 거절만 경고
    getRejected: event<GetRejectedF>('mcp.get_rejected', 'warn', 'MCP', getRejectedText, 3),
    getProbe: event<GetRejectedF>('mcp.get_probe', 'info', 'MCP', getRejectedText),
    getStreamError: event<{ sid: string } & Err>('mcp.get_stream_error', 'error', 'MCP', (f) => `GET stream error: sid=${f.sid} — ${f.message}`),
    closeError: event<{ sid: string } & Err>('mcp.close_error', 'error', 'MCP', (f) => `close() error: sid=${f.sid} — ${f.message}`),
    staleCloseFailed: event<{ sid: string } & Err>('mcp.stale_close_failed', 'error', 'MCP', (f) => `Stale close failed: ${f.sid} — ${f.message}`),
    shutdownCloseFailed: event<{ sid: string } & Err>('mcp.shutdown_close_failed', 'error', 'MCP', (f) => `shutdown close failed: ${f.sid} — ${f.message}`),
    bodyTooLarge: event<{ limit: string }>('mcp.body_too_large', 'warn', 'MCP', (f) => `Request body too large (limit=${f.limit})`),
    // 4000 /health 가 DB 를 못 읽었다(503 degraded) — 원문 오류는 응답 대신 여기에만(리포트 #2211 인증-1) · 배포 고리가 1초마다 물을 수 있어 한 창에 셋까지
    healthDegraded: event<Err>('mcp.health_degraded', 'error', 'MCP', (f) => `/health 503 — DB 를 읽지 못했다(응답엔 상태만): ${f.message}`, 3),
    unknownArgs: event<{ tool: string; keys: string; agent?: string | null }>(
      'mcp.unknown_args',
      'warn',
      'MCP',
      (f) => `Unknown args: tool=${f.tool}, keys=${f.keys}${f.agent ? `, agent=${f.agent}` : ''}`,
    ),
    overBudget: event<{ tool: string; size: number; limit: number; agent?: string | null; write: string }>(
      'mcp.over_budget',
      'warn',
      'MCP',
      (f) => `Response over budget: tool=${f.tool}, chars=${f.size}, limit=${f.limit}${f.agent ? `, agent=${f.agent}` : ''}${f.write}`,
    ),
    // 툴 오류 봉투(err(code, …)) — 10-28 전엔 어디에도 안 남았다 · 툴 × 코드마다 한 창에 셋까지 찍고 나머지는 센다
    toolError: event<{ tool: string; code: string; agent?: string | null }>(
      'mcp.tool_error',
      'warn',
      'MCP',
      (f) => `Tool error: tool=${f.tool}, error=${f.code}${f.agent ? `, agent=${f.agent}` : ''}`,
      3,
    ),
    // 툴 처리 중 던진 예외 — SDK 가 받는 쪽에 isError 로 돌려주지만 허브엔 안 남았다 · 다시 던진다(받는 쪽 동작 그대로)
    toolException: event<{ tool: string; agent?: string | null } & Err>(
      'mcp.tool_exception',
      'error',
      'MCP',
      (f) => `Tool exception: tool=${f.tool}${f.agent ? `, agent=${f.agent}` : ''} — ${f.message}`,
    ),
    sessionEnded: event<{ sid: V; reason: V; dur: V; reqs: V; ip: V; who: V }>(
      'mcp.session_ended',
      'info',
      'MCP',
      (f) => `Session ended: ${f.sid} (reason=${f.reason}, duration=${f.dur}, requests=${f.reqs}, ip=${f.ip}${f.who})`,
    ),
    sessionBound: event<{ sid: V; agent: V; was: V; ip: V }>(
      'mcp.session_bound',
      'info',
      'MCP',
      (f) => `Session bound: ${f.sid} -> ${f.agent}${f.was ? ` (rebind, was=${f.was})` : ''} (ip=${f.ip})`,
    ),
    sessionInitialized: event<{ sid: V; ip: V; client: V }>(
      'mcp.session_initialized',
      'info',
      'MCP',
      (f) => `Session initialized: ${f.sid} (ip=${f.ip}${f.client})`,
    ),
    getStreamOpened: event<{ sid: V }>(
      'mcp.get_stream_opened',
      'info',
      'MCP',
      (f) => `GET stream opened: ${f.sid}`,
    ),
    getStreamClosed: event<{ line: V }>('mcp.get_stream_closed', 'info', '', (f) => `${f.line}`),
    deleteRejected: event<{ sid: V; ip: V }>(
      'mcp.delete_rejected',
      'info',
      'MCP',
      (f) => `DELETE rejected: invalid session_id=${f.sid ?? 'missing'} (ip=${f.ip})`,
    ),
    activeSessions: event<{ sessions: V; idle: V }>(
      'mcp.active_sessions',
      'info',
      'MCP',
      (f) => `Active sessions: ${f.sessions} (idle: ${f.idle})`,
    ),
    calls: event<{ calls: V }>('mcp.calls', 'info', 'MCP', (f) => `Calls(5m): ${f.calls}`),
    // 정상 교체 주기를 넘겨 쥔 스트림 — 10-29 warn 으로 올렸다가 11-02 정보로 내림(소유자): 10-29 07:25 SDK 1.32.2 가 GET 스트림에 15초마다
    // keep-alive 를 써서 Claude Code 의 6분 교체가 사라졌다(닫힘 줄 하루 약 2,000 → 15) — 이제 이 줄은 건강한 긴 스트림마다 한 번(4일 83줄 ·
    // 몇 시간 뒤 정상으로 닫힘). 죽은 피어는 keep-alive 쓰기가 실패해 닫힌다(session-log.ts 의 STREAM_CHURN_MS)
    streamHeld: event<{ sid: V; agent: V; age: V; window: V }>(
      'mcp.stream_held',
      'info',
      'MCP',
      (f) => `Stream held beyond churn window: ${f.sid}${f.agent ? ` -> ${f.agent}` : ''}, age=${f.age} (window=${f.window})`,
    ),
    // 수거 — idle 은 정상(25일 5,841줄 · 정보) · half_open(스트림이 열린 채 상한을 넘김)만 경고(10-29 · 같은 기간 3줄)
    closingStale: event<ClosingF>('mcp.closing_stale', 'info', 'MCP', closingText),
    closingHalfOpen: event<ClosingF>('mcp.closing_half_open', 'warn', 'MCP', closingText),
  },
  // ── REST(4001) ───────────────────────────────────────
  rest: {
    listening: event<{ port: number; since: string }>('rest.listening', 'info', 'REST API', (f) => `Fastify server listening on port ${f.port} · ${f.since}`),
    url: event<{ url: string }>('rest.url', 'info', 'REST API', (f) => f.url),
    startFailed: event<Err>('rest.start_failed', 'critical', 'REST API', (f) => `Failed to start: ${f.message}`),
    // 10-28 전엔 Fastify 로거가 꺼져 있어 5xx 가 아무 데도 안 남았다
    serverError: event<{ method: string; route: string; status: number; ip: string } & Err>(
      'rest.server_error',
      'error',
      'HTTP',
      (f) => `${f.method} ${f.route} → ${f.status}: ${f.message} (ip=${f.ip})`,
    ),
    // 4xx 는 줄을 안 찍고 센다(요약에 경로 · 상태별 상위 셋) — 잘못된 요청 하나하나는 클라이언트 몫
    clientError: event<{ method: string; route: string; status: number }>(
      'rest.client_error',
      'warn',
      'HTTP',
      (f) => `${f.method} ${f.route} → ${f.status}`,
      0,
    ),
    tokenFailOpen: event<{ message: string }>('rest.token_fail_open', 'warn', 'HTTP', (f) => f.message),
    summary: event<{ line: string }>('rest.summary', 'info', '', (f) => f.line),
  },
  // ── 허브 HTTPS ───────────────────────────────────────
  tls: {
    describe: event<{ line: string }>('tls.describe', 'info', '', (f) => f.line),
    expiryWarning: event<{ line: string }>('tls.expiry_warning', 'warn', '', (f) => f.line),
    sanMissing: event<{ line: string }>('tls.san_missing', 'warn', '', (f) => f.line),
    healthExpirySkipped: event<Err>('tls.health_expiry_skipped', 'error', 'TLS', (f) => `/health 의 tls_expiry 를 뺀다 — 인증서 만료를 읽지 못했다: ${f.message}`),
    plainRest: event<{ ip: string; method: string; path: string }>(
      'tls.plain_rest',
      'info',
      'TLS',
      (f) => `옛 http 주소로 온 REST → 안내만 (ip=${f.ip}, ${f.method} ${f.path})`,
    ),
    plainMcp: event<{ ip: string; client: string; ua: string }>(
      'tls.plain_mcp',
      'info',
      'TLS',
      (f) => `옛 http 주소로 온 MCP → 안내만 (ip=${f.ip}${f.client}, ua=${f.ua})`,
    ),
  },
  net: {
    forwardedIgnored: event<{ ip: string }>(
      'net.forwarded_ignored',
      'warn',
      'Net',
      (f) =>
        `X-Forwarded-For 를 무시합니다 — 보낸 곳 ${f.ip} 가 HUB_TRUSTED_PROXIES 에 없습니다. ` +
        '앞단(nginx 등)이 있으면 그 주소를 넣으세요(없으면 누군가 헤더를 넣은 것 · 프로세스당 한 번만 찍습니다).',
    ),
  },
  // ── 기능별 ────────────────────────────────────────────
  tools: {
    changed: event<{ added: number; params: number; removed: number; described: number; notified: number }>(
      'tools.changed',
      'info',
      'Tools',
      (f) => `도구 바뀜: 새 ${f.added} · 인자 ${f.params} · 없어짐 ${f.removed} · 설명만 ${f.described} → 알림 ${f.notified}`,
    ),
    notifySkipped: event<Err>('tools.notify_skipped', 'error', 'Tools', (f) => `도구 바뀜 알림을 건너뛴다: ${f.message}`),
    firstFingerprint: event(
      'tools.first_fingerprint',
      'info',
      'Tools',
      () => `도구 지문을 처음 기억했다 — 알림 없음`,
    ),
  },
  scripts: {
    unsafeName: event<{ file: string }>('scripts.unsafe_name', 'warn', 'Scripts', (f) => `이름이 안전하지 않아 뺀다: ${f.file}`),
    readFailed: event<{ file: string } & Err>('scripts.read_failed', 'warn', 'Scripts', (f) => `${f.file} 를 못 읽어 뺀다: ${f.message}`),
  },
  images: {
    sharpFailed: event<Err>('images.sharp_failed', 'error', 'Images', (f) => `sharp 를 싣지 못했다 — 업로드를 처리할 수 없다: ${f.message}`),
    storageFull: event<{ used: number; image: number; limit: number }>(
      'images.storage_full',
      'warn',
      'Images',
      (f) => `storage_full: used=${f.used} image=${f.image} limit=${f.limit}`,
    ),
  },
  wal: {
    checkpointFailed: event<Err>('wal.checkpoint_failed', 'error', 'WAL', (f) => `checkpoint failed: ${f.message}`),
    // 10-29 warn — 읽는 쪽이 걸쳐 체크포인트가 끝까지 못 갔다(WAL 이 커지는 신호) · 11-13 부터 기다리지 않고 바로(#2211 중-12 — 다음 회차에 접는다)
    checkpointBusy: event<{ pages: V }>(
      'wal.checkpoint_busy',
      'warn',
      'WAL',
      (f) => `checkpoint busy — ${f.pages} page(s) still in WAL (리더가 걸쳐 있음)`,
    ),
    loopStarted: event<{ intervalS: V }>(
      'wal.loop_started',
      'info',
      'WAL',
      (f) => `Checkpoint loop started (every ${f.intervalS}s)`,
    ),
  },
  files: {
    sweepFailed: event<Err>('files.sweep_failed', 'error', 'Files', (f) => `sweep failed: ${f.message}`),
    swept: event<{ abandoned: number; emptyFiles: number; tokens: number }>(
      'files.swept',
      'info',
      'Files',
      (f) => `swept: abandoned=${f.abandoned} empty_files=${f.emptyFiles} tokens=${f.tokens}`,
    ),
    sweeperStarted: event<{ intervalS: number; dir: string }>('files.sweeper_started', 'info', 'Files', (f) => `Sweeper started (interval=${f.intervalS}s, dir=${f.dir})`),
    identityMismatch: event<{ tool: string; session: string | null; claimed: string; ws: string }>(
      'files.identity_mismatch',
      'warn',
      'Files',
      (f) => `identity mismatch: ${f.tool} (session=${f.session}, claimed=${f.claimed}, ws=${f.ws})`,
    ),
    uploadRequested: event<{ id: string; name: string; scope: string; ws: string; by: string }>(
      'files.upload_requested',
      'info',
      'Files',
      (f) => `upload requested: ${f.id} (${f.name}, scope=${f.scope}, ws=${f.ws}, by=${f.by})`,
    ),
    updateRequested: event<{ id: string; base: number; scope: string; ws: string; by: string }>(
      'files.update_requested',
      'info',
      'Files',
      (f) => `update requested: ${f.id} (base=v${f.base}, scope=${f.scope}, ws=${f.ws}, by=${f.by})`,
    ),
    downloadRequested: event<{ id: string; version: number | null; ws: string; by: string }>(
      'files.download_requested',
      'info',
      'Files',
      (f) => `download requested: ${f.id} v${f.version} (ws=${f.ws}, by=${f.by})`,
    ),
    uploadRefused: event<{ id: string; error: string }>('files.upload_refused', 'warn', 'Files', (f) => `upload refused: ${f.id} (${f.error})`),
    // 허브 쪽 고장(리포트 #2211 파일-6 · 파일-2) — 받은 바이트를 디스크에 못 썼다(조각 열기 · 쓰기 · 옮기기 · 폴더) · 판을 적다 던졌다(바이트는 버림)
    writeFailed: event<{ versionId: string; step: string; code: string } & Err>(
      'files.write_failed',
      'error',
      'Files',
      (f) => `write failed: ${f.versionId} (${f.step} · ${f.code} — ${f.message})`,
    ),
    readyFailed: event<{ id: string; versionId: string } & Err>(
      'files.ready_failed',
      'error',
      'Files',
      (f) => `ready failed: ${f.id} (판 ${f.versionId} 을 적지 못해 바이트를 버렸다 — ${f.message})`,
    ),
    baseDeleted: event<{ id: string; base: number | null; latest: number | string; by: string | null }>(
      'files.base_deleted',
      'warn',
      'Files',
      (f) => `update refused: ${f.id} (base=v${f.base} deleted by user, latest=v${f.latest}, by=${f.by})`,
    ),
    updateConflict: event<{ id: string; base: number | null; latest: number | string; by: string | null }>(
      'files.update_conflict',
      'warn',
      'Files',
      (f) => `update conflict: ${f.id} (base=v${f.base}, latest=v${f.latest}, by=${f.by})`,
    ),
    ready: event<{ id: string; version: number | null; name: string; size: number; scope: string; ws: string; by: string | null }>(
      'files.ready',
      'info',
      'Files',
      (f) => `ready: ${f.id} v${f.version} (${f.name}, ${f.size}B, scope=${f.scope}, ws=${f.ws}, by=${f.by})`,
    ),
    downloadRefused: event<{ versionId: string; error: string; why: string; ip: string }>(
      'files.download_refused',
      'warn',
      'Files',
      (f) => `download refused: ${f.versionId} (${f.error} · ${f.why}, ip=${f.ip})`,
    ),
    downloadCompleteAlready: event<{ who: string; size: number; range: string; tail: string }>(
      'files.download_complete_already',
      'info',
      'Files',
      (f) => `download complete already: ${f.who} (${f.size}B · ${f.range} · ${f.tail})`,
    ),
    downloadStart: event<{ who: string; size: number; ws: string; range: string; tail: string }>(
      'files.download_start',
      'info',
      'Files',
      (f) => `download: ${f.who} (${f.size}B, ws=${f.ws}${f.range}, ${f.tail})`,
    ),
    downloadResumed: event<{ who: string; start: number; want: number; size: number; tail: string }>(
      'files.download_resumed',
      'info',
      'Files',
      (f) => `download resumed: ${f.who} from ${f.start} (${f.want}/${f.size}B, ${f.tail})`,
    ),
    downloadDone: event<{ who: string; want: number; ms: number; rate: string; tail: string }>(
      'files.download_done',
      'info',
      'Files',
      (f) => `download done: ${f.who} ${f.want}B · ${f.ms}ms · ${f.rate}MB/s (${f.tail})`,
    ),
    downloadAborted: event<{ who: string; sent: number; want: number; ms: number; tail: string }>(
      'files.download_aborted',
      'warn',
      'Files',
      (f) => `download aborted: ${f.who} 보낸 ${f.sent}/${f.want}B · ${f.ms}ms (${f.tail})`,
    ),
    adminDeleteVersion: event<{ id: string; version: number; last: boolean; ws: string; who: string }>(
      'files.admin_delete_version',
      'info',
      'Files',
      (f) => `admin delete version: ${f.id} v${f.version}${f.last ? ' (last — file deleted)' : ''} (ws=${f.ws}, ${f.who})`,
    ),
    adminDeleteFile: event<{ id: string; versions: number; ws: string; who: string }>(
      'files.admin_delete_file',
      'info',
      'Files',
      (f) => `admin delete file: ${f.id} (${f.versions} versions, ws=${f.ws}, ${f.who})`,
    ),
    adminOwnerChange: event<{ id: string; previous: string; owner: string; ws: string; who: string }>(
      'files.admin_owner_change',
      'info',
      'Files',
      (f) => `admin owner change: ${f.id} ${f.previous} -> ${f.owner} (ws=${f.ws}, ${f.who})`,
    ),
    // 관리 탭 3단계 D4 — 꼬리표 달기 · 떼기(사람만 · 수만 · 꼬리표 글은 싣지 않는다 — 사람이 친 글이 로그 줄을 흔들지 않게)
    adminTags: event<{ id: string; added: number; removed: number; ws: string; who: string }>(
      'files.admin_tags',
      'info',
      'Files',
      (f) => `admin tags: ${f.id} +${f.added} -${f.removed} (ws=${f.ws}, ${f.who})`,
    ),
  },
  machines: {
    bootSummary: event<{ line: string }>('machines.boot_summary', 'info', '', (f) => f.line),
    bootSummaryFailed: event<Err>('machines.boot_summary_failed', 'error', 'Machines', (f) => `기동 요약 실패(drizzle/0028 적용 여부 확인): ${f.message}`),
    swept: event<{ expired: number; timedOut: number; granted: number; extended: number; notices: number; lost: number }>(
      'machines.swept',
      'info',
      'Machines',
      (f) => `쓸기: 만료 ${f.expired} · 줄 시간 초과 ${f.timedOut} · 잡아 줌 ${f.granted} · 자동 연장 ${f.extended} · 알림 ${f.notices}(잃음 ${f.lost})`,
    ),
    sweepFailed: event<Err>('machines.sweep_failed', 'error', 'Machines', (f) => `쓸기 실패: ${f.message}`),
    // 깨움(대기 주소) 리스너 하나가 던졌다 — 쓰기는 이미 커밋됐고 다른 리스너는 그대로 깨운다(리포트 #2211 머신-5)
    wakeFailed: event<{ machine: string } & Err>(
      'machines.wake_failed',
      'error',
      'Machines',
      (f) => `깨움 리스너 실패(쓰기는 커밋됐다 · 다른 리스너는 깨운다): 머신 ${f.machine} — ${f.message}`,
    ),
    claimRest: event<{ machine: V; mode: V; status: V; position: V; already: V; claimId: V; agent: V }>(
      'machines.claim_rest',
      'info',
      'Machines',
      (f) => `claim(REST): ${f.machine} ${f.mode} -> ${f.status}${f.position ? ` #${f.position}` : ''}${f.already ? ' (already)' : ''} (${f.claimId}, ${f.agent})`,
    ),
    // 11-16 #2211 머신-4 — delete_agent 가 그 에이전트의 쥔 · 줄 선 잠금을 끝냈다(있을 때만)
    // audit #3780 M9 — delete_agent refused to end another agent's machine locks (the MCP path around "no force-release tool")
    deleteAgentRefused: event<{ agent: V; session: V; claims: V }>(
      'machines.delete_agent_refused',
      'warn',
      'Machines',
      (f) => `남의 잠금을 쥔 에이전트 지우기 거절: ${f.agent} — 세션 ${f.session} · ${f.claims}`,
    ),
    deletedAgentClaims: event<{ agent: V; claims: V }>(
      'machines.deleted_agent_claims',
      'info',
      'Machines',
      (f) => `지운 에이전트의 잠금을 끝냄: ${f.agent} — ${f.claims}`,
    ),
    releaseRest: event<{ machine: V; claimId: V; status: V; agent: V }>(
      'machines.release_rest',
      'info',
      'Machines',
      (f) => `release(REST): ${f.machine} ${f.claimId} -> ${f.status} (${f.agent})`,
    ),
    adminForceRelease: event<{ machine: V; claimId: V; agent: V; mode: V; ip: V; ua: V }>(
      'machines.admin_force_release',
      'info',
      'Machines',
      (f) => `admin force-release: ${f.machine} ${f.claimId} (${f.agent} · ${f.mode}) (ip=${f.ip}, ua=${f.ua ?? '?'})`,
    ),
    woke: event<{ gapMin: V; graceMin: V; hhmm: V }>(
      'machines.woke',
      'info',
      'Machines',
      (f) => `깨어남: 멈춤 ${f.gapMin}분 — 쥔 잠금 · 줄 유예 ${f.graceMin}분(~${f.hhmm})`,
    ),
    // 생존 신호 넘김(리포트 #2211 M1 · 묶음 C · 11-12 · src/machines/signals.ts 신호 자리 1c) — 재접속 직후 툴을 부른 세션 X 의 스트림이 곧 끊기고
    // 같은 클라이언트(주소 · clientInfo)의 다른 세션 Y 가 그 무렵 스트림을 열면 X 의 ID 를 Y 에 맡긴다 · 거둠 = 맡은 Y 가 처음 밝힌 신원이 묶음 밖.
    // 정보(사건 기록 — 허브가 클라이언트의 세션 갈림을 메운 것 · 고칠 고장이 아니다 · 라이브 로그 10-17 ~ 11-12 에 이 꼴 X 101)
    // 로그인 = 두 세션이 같은 로그인 신원(넘김 열쇠의 login · M1 ⓑ 11-20)의 갈래 — oauth · device · script · ops · 없음(로그인 꺼짐) · 참조는 싣지 않는다
    handover: event<{ from: V; to: V; ids: V; ip: V; client: V; login: V; bound: V; age: V; skew: V }>(
      'machines.handover',
      'info',
      'Machines',
      (f) => `신호 넘김: ${f.from} → ${f.to} (ID ${f.ids} · 주소 ${f.ip} · ${f.client} · 로그인 ${f.login} · 결속 뒤 ${f.bound}초 · 스트림 ${f.age}초에 끊김 · 시차 ${f.skew}초)`,
    ),
    handoverRevoked: event<{ sid: V; ids: V; caller: V }>(
      'machines.handover_revoked',
      'info',
      'Machines',
      (f) => `신호 넘김 거둠: ${f.sid} (넘겨받은 ID ${f.ids} 대신 ${f.caller} 로 일한다 — 다른 창이었다)`,
    ),
    // 10-29 warn — 같은 꼴의 files.identity_mismatch 와 맞춤
    identityMismatch: event<{ tool: V; session: V; claimed: V }>(
      'machines.identity_mismatch',
      'warn',
      'Machines',
      (f) => `identity mismatch: ${f.tool} (session=${f.session}, claimed=${f.claimed})`,
    ),
    joined: event<{ machine: V; created: V; already: V; agent: V }>(
      'machines.joined',
      'info',
      'Machines',
      (f) => `join: ${f.machine}${f.created ? ' (created)' : ''}${f.already ? ' (already)' : ''} <- ${f.agent}`,
    ),
    left: event<{ machine: V; agent: V }>(
      'machines.left',
      'info',
      'Machines',
      (f) => `leave: ${f.machine} <- ${f.agent}`,
    ),
    rulesSet: event<{ machine: V; from: V; to: V; by: V }>(
      'machines.rules_set',
      'info',
      'Machines',
      (f) => `rules: ${f.machine} v${f.from}->v${f.to} by ${f.by}`,
    ),
    claim: event<{ machine: V; mode: V; status: V; position: V; already: V; claimId: V; agent: V }>(
      'machines.claim',
      'info',
      'Machines',
      (f) => `claim: ${f.machine} ${f.mode} -> ${f.status}${f.position ? ` #${f.position}` : ''}${f.already ? ' (already)' : ''} (${f.claimId}, ${f.agent})`,
    ),
    release: event<{ machine: V; claimId: V; status: V; agent: V }>(
      'machines.release',
      'info',
      'Machines',
      (f) => `release: ${f.machine} ${f.claimId} -> ${f.status} (${f.agent})`,
    ),
  },
  bootReturn: {
    line: event<{ line: string }>('return.line', 'info', '', (f) => f.line),
    skipped: event<Err>('return.skipped', 'error', 'Return', (f) => `안 돌아온 에이전트 보고를 건너뛴다: ${f.message}`),
    failed: event<Err>('return.failed', 'error', 'Return', (f) => `안 돌아온 에이전트 보고 실패: ${f.message}`),
  },
  mem: {
    line: event<{ line: string }>('mem.line', 'info', '', (f) => f.line),
    over: event<{ line: string }>('mem.over', 'warn', '', (f) => f.line),
    limit: event<{ line: string }>('mem.limit', 'critical', '', (f) => f.line),
  },
  sse: {
    monitorConnected: event<{ id: string; workspace: string; total: number }>(
      'sse.monitor_connected',
      'info',
      'SSE',
      (f) => `Monitor connected: ${f.id} (workspace=${f.workspace}, total=${f.total})`,
    ),
    monitorDisconnected: event<{ id: string; reason: string; workspace: string | null; secs: number; total: number }>(
      'sse.monitor_disconnected',
      'info',
      'SSE',
      (f) => `Monitor disconnected: ${f.id} (reason=${f.reason}, workspace=${f.workspace}, duration=${f.secs}s, total=${f.total})`,
    ),
    monitorPruned: event<{ pruned: number }>('sse.monitor_pruned', 'info', 'SSE', (f) => `Monitor ping cycle: pruned ${f.pruned} dead monitor(s)`),
  },
  // 사람 로그인(11-02 · src/auth/ · docs/DESIGN-hub-auth.md 0-3) — ⛔ 비밀(비밀번호 · TOTP · 쿠키 · 코드 · 토큰)은 어느 칸에도 싣지 않는다
  auth: {
    keyFileMade: event<{ file: string }>('auth.key_file_made', 'info', 'Auth', (f) => `키 폴더에 새 파일을 만들었다: ${f.file}`),
    setupCodeReady: event<{ file: string; url: string; why: string }>(
      'auth.setup_code_ready',
      'info',
      'Auth',
      (f) => `${f.why} — 허브 PC 의 브라우저에서 ${f.url} · 일회용 코드 = 이 파일: ${f.file}`,
    ),
    keyAclFailed: event<{ file: string; message: string }>(
      'auth.key_acl_failed',
      'warn',
      'Auth',
      (f) => `키 파일을 이 사용자만 읽게 좁히지 못했다: ${f.file} — ${f.message} (파일은 만들었다 · 폴더 권한을 손으로 확인)`,
      3,
    ),
    loginFailed: event<{ ip: string; reason: string; fails: number }>(
      'auth.login_failed',
      'warn',
      'Auth',
      (f) => `로그인 실패 ip=${f.ip} 사유=${f.reason} 연속=${f.fails}`,
      5,
    ),
    slowed: event<{ ip: string; waitS: number; route: string }>(
      'auth.slowed',
      'warn',
      'Auth',
      (f) => `늦춤 — ip=${f.ip} 는 ${f.waitS}초 뒤에 다시 할 수 있다(${f.route} · 실패가 이어짐)`,
      5,
    ),
    // 같은 주소의 로그인 확인이 도는 중에 온 시도(리포트 #2211 인증-2) — 동시에 쏟아 늦춤을 앞지르는 꼴 · 늦춤과 같은 429
    loginBusy: event<{ ip: string }>('auth.login_busy', 'warn', 'Auth', (f) => `동시 로그인 돌려보냄 — ip=${f.ip} 의 다른 로그인을 확인하는 중(POST /auth/login · 429)`, 5),
    readLogFailed: event<{ message: string }>(
      'auth.read_log_failed',
      'error',
      'Auth',
      (f) => `사람 열람 기록을 못 적었다 — ${f.message} (응답은 나갔다)`,
    ),
    agentReadFailed: event<{ what: string; message: string }>(
      'auth.agent_read_failed',
      'error',
      'Auth',
      (f) => `에이전트 열람 기록을 못 적었다: ${f.what} — ${f.message} (응답은 그대로)`,
    ),
    boxUnreadable: event<{ code: string }>(
      'auth.box_unreadable',
      'error',
      'Auth',
      (f) => `TOTP 비밀 상자를 열 수 없다(${f.code}) — 키 폴더의 totp-box.key 를 확인하거나 ${RESET.atKo} ${RESET.cmd} <ID> 로 다시 정한다`,
    ),
    // 2a-1 MCP OAuth(src/auth/oauth/provider.ts · docs/DESIGN-auth-2a-1.md 10 절) — 토큰 · 코드 원문은 싣지 않는다(id 는 비밀이 아니다 · 클라이언트는 앞 8자)
    oauthClientRegistered: event<{ client: string; kind: string; name: string; ip: string }>(
      'auth.oauth_client_registered',
      'info',
      'Auth',
      (f) => `MCP 클라이언트 등록 ${f.client} kind=${f.kind} name=${f.name} ip=${f.ip}`,
    ),
    oauthLogin: event<{ family: string; client: string; ip: string }>('auth.oauth_login', 'info', 'Auth', (f) => `MCP 로그인 ${f.family} client=${f.client} ip=${f.ip}`),
    oauthRefreshReuse: event<{ family: string; client: string; ip: string }>(
      'auth.oauth_refresh_reuse',
      'warn',
      'Auth',
      (f) => `refresh 재사용 — 로그인 ${f.family} 을 끝냈다(client=${f.client} ip=${f.ip} · 그 머신은 다시 로그인)`,
    ),
    oauthGrantRejected: event<{ reason: string; client: string; ip: string }>(
      'auth.oauth_grant_rejected',
      'warn',
      'Auth',
      (f) => `토큰 요청 거절 사유=${f.reason} client=${f.client} ip=${f.ip}`,
      5,
    ),
    // 2a-1 ③ 승인 화면(src/auth/oauth/approve.ts) — 코드 · 쿠키 원문은 싣지 않는다(기기는 해시 앞 8자)
    deviceCodeReady: event<{ file: string }>(
      'auth.device_code_ready',
      'info',
      'Auth',
      (f) => `첫 기기 승인 코드(승인된 브라우저가 0 일 때 MCP 로그인 승인 화면이 묻는다) = 이 파일: ${f.file}`,
    ),
    deviceCodeFailed: event<{ ip: string; result: string }>(
      'auth.device_code_failed',
      'warn',
      'Auth',
      (f) => `첫 기기 코드 거절 ip=${f.ip} 결과=${f.result}`,
      5,
    ),
    deviceApproved: event<{ device: string; via: string; ip: string }>('auth.device_approved', 'info', 'Auth', (f) => `브라우저를 기기로 승인 ${f.device} via=${f.via} ip=${f.ip}`),
    oauthApproved: event<{ client: string; ip: string }>('auth.oauth_approved', 'info', 'Auth', (f) => `MCP 로그인 허용 client=${f.client} ip=${f.ip}`),
    oauthDenied: event<{ client: string; ip: string; why: string }>('auth.oauth_denied', 'info', 'Auth', (f) => `MCP 로그인 거절 client=${f.client} ip=${f.ip} 사유=${f.why}`),
    // 2a-1 ④ /mcp 고르는 문(src/auth/mcp-gate.ts) — 토큰 원문은 싣지 않는다(가족 · 기기 토큰은 id)
    mcpRejected: event<{ status: number; reason: string; method: string; ip: string }>(
      'auth.mcp_rejected',
      'warn',
      'Auth',
      (f) => `MCP 거절 ${f.status} 사유=${f.reason} ${f.method} ip=${f.ip}`,
      3,
    ),
    mcpGateFailed: event<{ ip: string; method: string; message: string }>(
      'auth.mcp_gate_failed',
      'error',
      'Auth',
      (f) => `MCP 인증 판정 실패 — 503 으로 돌려보냈다(클라이언트가 다시 시도 · 401 아님) ${f.method} ip=${f.ip}: ${f.message}`,
    ),
    deviceTokenOtherIp: event<{ token: string; bound: string; ip: string }>(
      'auth.device_token_other_ip',
      'warn',
      'Auth',
      (f) => `기기 토큰 ${f.token} 이 묶인 주소(${f.bound}) 밖에서 왔다 ip=${f.ip} — 401 (유출이 아니면 그 머신을 다시 짝짓기)`,
    ),
    mcpStreamExpired: event<{ sid: string }>(
      'auth.mcp_stream_expired',
      'info',
      'Auth',
      (f) => `access 끝(스크립트 토큰은 가족 끝) — 로그인으로 연 GET 스트림을 닫는다 sid=${f.sid}(새 토큰으로 다시 연다)`,
    ),
    // 2a-1 ⑥ 짝짓기(src/auth/oauth/pair-api.ts) — 비밀 · 토큰 · 번호는 싣지 않는다(요청 id · 토큰 id 만)
    pairRequested: event<{ id: string; ip: string; name: string }>('auth.pair_requested', 'info', 'Auth', (f) => `짝짓기 요청 ${f.id} ip=${f.ip} name=${f.name}(자기신고) — 대시보드에서 번호를 넣고 허용`),
    pairLimited: event<{ reason: string; ip: string }>('auth.pair_limited', 'warn', 'Auth', (f) => `짝짓기 요청 거절 사유=${f.reason} ip=${f.ip}(상한 — 열린 20 · 한 주소 열린 3 · 한 주소 1시간 20)`, 3),
    pairOtherIp: event<{ id: string; bound: string; ip: string }>(
      'auth.pair_other_ip',
      'warn',
      'Auth',
      (f) => `짝짓기 ${f.id} 를 요청한 주소(${f.bound}) 밖에서 받으려 했다 ip=${f.ip} — 403`,
    ),
    devicePaired: event<{ token: string; ip: string; name: string }>('auth.device_paired', 'info', 'Auth', (f) => `짝짓기 끝 — 기기 토큰 ${f.token} 을 ${f.ip}(${f.name}) 에 줬다(30일 · 그 주소에 묶음)`),
    mcpSessionsClosed: event<{ what: string; reason: string; sessions: number }>(
      'auth.mcp_sessions_closed',
      'info',
      'Auth',
      (f) => `로그인 끝(${f.reason}) — ${f.what} 의 MCP 세션 ${f.sessions}개를 닫았다`,
    ),
    // 2a-2 ② 스크립트 토큰(src/tools/script-token.ts · src/auth/oauth/script-pickup-api.ts · src/auth/script-warn.ts) —
    // 받는 표 · 토큰 원문은 싣지 않는다(토큰 id · 가족 id 만)
    scriptPickupIssued: event<{ family: string; ip: string; agent: string }>(
      'auth.script_pickup_issued',
      'info',
      'Auth',
      (f) => `스크립트 토큰 받는 표를 줬다 fam=${f.family} ip=${f.ip} agent=${f.agent}(자기신고) — 10분 · 한 번 · 그 주소에서만`,
    ),
    scriptPickupLimited: event<{ reason: string; ip: string }>(
      'auth.script_pickup_limited',
      'warn',
      'Auth',
      (f) => `스크립트 토큰 받는 표 거절 사유=${f.reason} ip=${f.ip}(상한 — 열린 100 · 한 가족 열린 3 · 한 주소 1시간 30)`,
      3,
    ),
    scriptPickupRejected: event<{ reason: string; ip: string }>(
      'auth.script_pickup_rejected',
      'warn',
      'Auth',
      (f) => `스크립트 토큰 받기 거절 사유=${f.reason} ip=${f.ip} — 401(에이전트가 issue_script_token 을 다시)`,
      3,
    ),
    scriptTokenIssued: event<{ token: string; family: string; ip: string; replaced: number }>(
      'auth.script_token_issued',
      'info',
      'Auth',
      (f) => `스크립트 토큰 ${f.token} 을 ${f.ip} 에 줬다 fam=${f.family}(가족과 함께 끝)${f.replaced ? ` · 옛 토큰 ${f.replaced}개 끝` : ''}`,
    ),
    // 2a-2 ③ 셸 쓰기 기록(src/auth/shell-auth.ts) — 응답은 그대로 · 토큰 원문 없음(까닭 · 경로 · 주소만)
    shellTokenInvalid: event<{ route: string; reason: string; ip: string }>(
      'auth.shell_token_invalid',
      'warn',
      'Auth',
      (f) => `셸 쓰기(${f.route})에 맞지 않는 허브 토큰 사유=${f.reason} ip=${f.ip} — 로그인 모드 허브는 401(2a-3) · 그 밖은 기록만`,
      3,
    ),
    shellAuthFailed: event<{ route: string; ip: string; message: string }>(
      'auth.shell_auth_failed',
      'error',
      'Auth',
      (f) => `셸 쓰기 머리 기록 · 판정 실패(${f.route}) ip=${f.ip} — 기록 실패는 쓰기 그대로 · 판정 실패는 강제 때 503: ${f.message}`,
    ),
    // 3단계 ① 읽기 셋 세기(src/auth/read-auth.ts · inbox · 머신 읽기 둘) — 응답은 그대로 · 판정 실패 = invalid 로 셈 · 쓰기 실패 = 다음 번에 다시
    readAuthFailed: event<{ route: string; ip: string; message: string }>(
      'auth.read_auth_failed',
      'error',
      'Auth',
      (f) => `읽기 셋 머리 세기 실패(${f.route}) ip=${f.ip} — 응답 그대로 · 판정 실패는 invalid 로 셈 · 쓰기 실패는 다음 번에 다시: ${f.message}`,
      3,
    ),
    // 3단계 ② 읽기 셋 거절(src/auth/read-auth.ts gateRead) — 주소로 묶음(대기 루프는 30초마다 — 창마다 3줄 뒤 세기만) · 토큰 원문 없음
    readRejected: event<{ status: number; route: string; kind: string; ip: string }>(
      'auth.read_rejected',
      'warn',
      'Auth',
      (f) => `읽기 거절 ${f.status} ${f.route} 갈래=${f.kind} ip=${f.ip}(3단계 — 로그인한 기기의 토큰이 있어야)`,
      3,
    ),
    // 2a-3 ③ 셸 쓰기 거절(src/auth/shell-auth.ts gateShellWrite) — 주소로 묶음 · 토큰 원문 없음(갈래 · 경로 · 주소만)
    shellRejected: event<{ status: number; route: string; kind: string; ip: string }>(
      'auth.shell_rejected',
      'warn',
      'Auth',
      (f) => `셸 쓰기 거절 ${f.status} ${f.route} 갈래=${f.kind} ip=${f.ip}(2a-3 — 로그인한 기기의 토큰이 있어야)`,
      3,
    ),
    scriptTokenOtherIp: event<{ token: string; issued: string; ip: string }>(
      'auth.script_token_other_ip',
      'warn',
      'Auth',
      (f) => `스크립트 토큰 ${f.token} 을 받아 간 주소(${f.issued}) 밖에서 썼다 ip=${f.ip} — 막지 않는다(기록 · 같은 토큰 · 주소는 한 번)`,
    ),
    // 2a-2 ④ 에이전트 ID ↔ 기기(S1 · src/auth/agent-two-devices.ts) — 막지 않는다(기록 + 경고) · 같은 에이전트는 묶음
    agentTwoDevices: event<{ agent: string; device: string; ip: string; others: string }>(
      'auth.agent_two_devices',
      'warn',
      'Auth',
      (f) => `에이전트 ${f.agent} 를 다른 기기가 24시간 안에 같이 쓴다 — 지금 ${f.device} ip=${f.ip} · 앞서 ${f.others} — 막지 않는다(S1 기록 · 겹친 동안 한 번)`,
      5,
    ),
    agentSeenFailed: event<{ agent: string; message: string }>(
      'auth.agent_seen_failed',
      'error',
      'Auth',
      (f) => `에이전트 ↔ 기기 기록 실패(${f.agent}) — 그 호출은 그대로: ${f.message}`,
    ),
    // 2a-2 ⑤ 경고판 · 에이전트를 거치는 알림(src/auth/notices.ts · notice-sweep.ts · src/tools/notice-layer.ts) — 같은 종류 · 대상은 열린 것 하나
    noticeRaised: event<{ id: string; kind: string; target: string }>(
      'auth.notice_raised',
      'info',
      'Auth',
      (f) => `허브 알림 생김 ${f.id} ${f.kind} → ${f.target}(경고판 · 인증된 세션의 다음 툴 응답에 한 번)`,
    ),
    noticeResolved: event<{ kind: string; target: string; n: number }>(
      'auth.notice_resolved',
      'info',
      'Auth',
      (f) => `허브 알림 풀림 ${f.kind} → ${f.target}${f.n > 1 ? ` ×${f.n}` : ''}(더 안 싣는다)`,
    ),
    noticeAcked: event<{ id: string; kind: string; by: string }>(
      'auth.notice_acked',
      'info',
      'Auth',
      (f) => `허브 알림 확인 ${f.id} ${f.kind} by=${f.by}(대시보드 · 더 안 싣는다)`,
    ),
    noticeDelivered: event<{ sid: string; tool: string; ids: string }>(
      'auth.notice_delivered',
      'info',
      'Auth',
      (f) => `허브 알림 실음 sid=${f.sid} tool=${f.tool} ${f.ids}(툴 응답의 둘째 글 덩어리 · 세션당 한 번)`,
    ),
    // 11-16 #2211 인증-4 — 끝난 지 30일 지난 OAuth 토큰 · 대시보드 세션을 지웠다(src/auth/retention.ts · 지운 것이 있을 때만)
    pruned: event<{ tokens: number; sessions: number; reads: number; days: number }>(
      'auth.pruned',
      'info',
      'Auth',
      (f) => `끝난 로그인 기록 정리: OAuth 토큰 ${f.tokens} · 대시보드 세션 ${f.sessions} · 에이전트 열람 ${f.reads}(${f.days}일 지난 것)`,
    ),
    noticeFailed: event<{ what: string; message: string }>(
      'auth.notice_failed',
      'error',
      'Auth',
      (f) => `허브 알림 ${f.what} 실패 — 그 일은 그대로: ${f.message}`,
    ),
    // 2a-3 ④ 막힌 연결 알림의 하루 상한(src/auth/blocked-notice.ts) — 그날 한 번
    blockedNoticeCapped: event<{ ip: string; perIp: number; perDay: number }>(
      'auth.blocked_notice_capped',
      'info',
      'Auth',
      (f) => `막힌 연결 알림 하루 상한(주소마다 클라이언트 ${f.perIp} · 전체 ${f.perDay}) — 오늘은 더 열지 않는다(거절은 그대로) · 처음 넘은 주소 ip=${f.ip}`,
    ),
  },
  secrets: {
    found: event<{ tool: string; kinds: string; fields: string; ref: string; agent: string }>(
      'secrets.found',
      'warn',
      'Secrets',
      (f) => `tool=${f.tool} kinds=${f.kinds} fields=${f.fields} ref=${f.ref} agent=${f.agent}`,
    ),
    scanFailed: event<{ tool: string; ref: string; error: string }>(
      'secrets.scan_failed',
      'error',
      'Secrets',
      (f) => `scan failed: tool=${f.tool} ref=${f.ref} error=${f.error} — 경고 없이 응답한다(쓰기는 됐다)`,
    ),
  },
  git: {
    timeout: event<{ ms: number; sub: string }>('git.timeout', 'warn', 'Git', (f) => `local command timed out after ${f.ms}ms: git ${f.sub} — 판정 불가로 답한다`),
  },
  entries: {
    tooLarge: event<{ tool: string; id: unknown; mode: string; full: number; sent: number }>(
      'entries.too_large',
      'warn',
      '',
      (f) => `[${f.tool}] #${f.id} too_large ${f.mode} · 본문 ${f.full.toLocaleString()}자 → ${f.sent.toLocaleString()}자`,
    ),
    createRefused: event<{ from: string; role: string; ceiling: number; limit: number }>(
      'entries.create_refused',
      'warn',
      'create_entry',
      (f) => `거절 entry_too_large ${f.from} → role:${f.role} · ${f.ceiling}자 > ${f.limit}`,
    ),
    created: event<{ id: V; kind: V; from: V; role: V; supersedes: V }>(
      'entries.created',
      'info',
      'create_entry',
      (f) => `#${f.id} ${f.kind} ${f.from} → role:${f.role}${f.supersedes ? ` (supersedes #${f.supersedes})` : ''}`,
    ),
    // 응답 경고(src/entries/repeat.ts · 12-07) — 되풀이가 줄어드는지 로그로 잰다
    warned: event<{ id: V; repeat: V; near: V }>(
      'entries.warned',
      'info',
      'create_entry',
      (f) => `#${f.id} warnings${f.repeat ? ` repeats_previous ${f.repeat}` : ''}${f.near ? ` near_size_limit ${f.near}` : ''}`,
    ),
    warnFailed: event<{ id: V; error: V }>(
      'entries.warn_failed',
      'error',
      'create_entry',
      (f) => `warnings failed: ${f.error} — 경고 없이 응답한다(쓰기는 됐다)${f.id ? ` · #${f.id}` : ''}`,
    ),
    listed: event<{ ws: V; role: V; kind: V; status: V; limit: V; before: V; mode: V; count: V; body: V; size: V; sid: V }>(
      'entries.listed',
      'info',
      'list_entries',
      (f) => `ws=${f.ws} role=${f.role} kind=${f.kind} status=${f.status} limit=${f.limit} before=${f.before} → ${f.mode} ${f.count}건 · ${f.body}${f.size}자${f.sid ? ` · sid=${f.sid}` : ''}`,
    ),
    acked: event<{ id: V; by: V }>(
      'entries.acked',
      'info',
      'ack_entry',
      (f) => `#${f.id} acked by ${f.by}`,
    ),
  },
  context: {
    patchPostconditionFailed: event<{ detail: string; workspace: string; key: string }>(
      'context.patch_postcondition_failed',
      'error',
      'patch_context',
      (f) => `postcondition failed: ${f.detail} (${f.workspace}/${f.key})`,
    ),
    deleted: event<{ workspace: V; key: V; by: V }>(
      'context.deleted',
      'info',
      'delete_context',
      (f) => `${f.workspace}/${f.key} deleted by ${f.by ?? '(anon)'}`,
    ),
    patched: event<{ workspace: V; key: V; replaced: V; by: V }>(
      'context.patched',
      'info',
      'patch_context',
      (f) => `${f.workspace}/${f.key} ${f.replaced} replaced by ${f.by ?? '(anon)'}`,
    ),
    // 10-29 값 상한(src/context/value-limit.ts) — 거절이라 경고(셀 가치: 상한에 부딪힌 에이전트가 나눠 쓰기로 넘어갔나 본다)
    valueTooLarge: event<{ tool: V; workspace: V; key: V; size: V; by: V }>(
      'context.value_too_large',
      'warn',
      'Context',
      (f) => `${f.tool} 거절 — ${f.workspace}/${f.key} ${f.size}자 > 한도 · by ${f.by ?? '(anon)'}`,
    ),
  },
  agents: {
    nameNotApplied: event<{ id: string }>('agents.name_not_applied', 'warn', 'update_agent', (f) => `${f.id}: name 갱신이 적용되지 않았다 — flow_node 없음`),
    softDeleted: event<{ id: V; reason: V }>(
      'agents.soft_deleted',
      'info',
      'delete_agent',
      (f) => `Soft-deleted: ${f.id}${f.reason ? ` (reason="${f.reason}")` : ''}`,
    ),
    updated: event<{ id: V; fields: V }>(
      'agents.updated',
      'info',
      'update_agent',
      (f) => `${f.id}: updated=[${f.fields}]`,
    ),
    // 2a-2 ④ register_agent 속도 제한(src/auth/register-limit.ts) — 키 = 기기 키 › 세션 주소 · 키로 묶음
    registerLimited: event<{ kind: string; limit: number; key: string; agent: string; retryS: number }>(
      'agents.register_limited',
      'warn',
      'register_agent',
      (f) => `속도 제한 — ${f.kind === 'new' ? '새 ID' : '다시 등록'} 1시간 ${f.limit}번 넘음 key=${f.key} agent=${f.agent} → 툴 오류 register_rate_limited(${f.retryS}초 뒤)`,
      3,
    ),
    registerLimitExempt: event<{ kind: string; limit: number; key: string; agent: string }>(
      'agents.register_limit_exempt',
      'info',
      'register_agent',
      (f) => `속도 제한 — ${f.kind === 'new' ? '새 ID' : '다시 등록'} 1시간 ${f.limit}번 넘음 key=${f.key} agent=${f.agent} · 허브 PC 직접이라 막지 않는다(세기만)`,
      1,
    ),
    // 3차 점검 #2211 M3(src/agents/register-identity.ts) — 신원 규칙을 어겼지만 **거절하지 않은** 등록 한 줄(세기만 · 응답 그대로) · 줄 상한 없음
    // (등록 자체가 속도 제한에 묶인다). 1단계(11-12)는 모든 규칙을 셌다 · 2단계(11-20)부터 나머지는 거절이라 이 줄은 role_changed 의
    // → default 꼴(role 을 빼고 다시 등록)뿐 — 거절한 것은 툴 오류 줄(mcp.tool_error · error=agent_id_conflict · role_change_not_allowed ·
    // parent_*)로 센다. 세는 법(날짜는 줄 머리로 거른다):
    //   grep -h "code=agents.register_identity" logs/mcp-hub-out*.log | grep -oE "rule=[a-z_]+" | sort | uniq -c
    registerIdentity: event<{ rule: string; agent: V; ws: V; detail: string }>(
      'agents.register_identity',
      'warn',
      'register_agent',
      (f) => `신원 규칙 어김(세기만 — 등록은 그대로 됐다) rule=${f.rule} agent=${f.agent} ws=${f.ws}${f.detail ? ` ${f.detail}` : ''}`,
    ),
  },
  // ── 툴 · REST 의 기록 줄(10-29 · 로거 2차 — 옛 console.log 를 바이트 그대로 · 모두 info) ──
  liveness: {
    markedOffline: event<{ count: V }>(
      'liveness.marked_offline',
      'info',
      'Liveness',
      (f) => `Marked ${f.count} agent(s) offline (idle > 1h)`,
    ),
    sweeperStarted: event<{ intervalS: V }>(
      'liveness.sweeper_started',
      'info',
      'Liveness',
      (f) => `Sweeper started (threshold=1h, interval=${f.intervalS}s)`,
    ),
  },
  reports: {
    status: event<{ ws: V; name: V; before: V; after: V; latestId: V; via: V }>(
      'reports.status',
      'info',
      'Reports',
      (f) => `status: ${f.ws}/${f.name} ${f.before ?? 'active'} -> ${f.after ?? 'active'} @#${f.latestId} (${f.via})`,
    ),
    // 11-23 대분류 — 대시보드(사람만 · 소유자 A안)가 고르거나 지웠을 때 한 줄(상태 줄과 같은 꼴 · via = dashboard, ip, ua)
    category: event<{ ws: V; name: V; before: V; after: V; chosen: V; via: V }>(
      'reports.category',
      'info',
      'Reports',
      (f) => `category: ${f.ws}/${f.name} ${f.before} -> ${f.after}${f.chosen ? '' : ' (template default)'} (${f.via})`,
    ),
    // 10-29 warn — 같은 꼴의 files.identity_mismatch 와 맞춤
    identityMismatch: event<{ tool: V; session: V; claimed: V; ws: V }>(
      'reports.identity_mismatch',
      'warn',
      'Reports',
      (f) => `identity mismatch: ${f.tool} (session=${f.session}, claimed=${f.claimed}, ws=${f.ws})`,
    ),
    // 11-12 · #2211 중-9 — 창 읽기 · 칸 고치기의 field_not_found 에 경로의 꼴만(값 · 칸 이름 없음 · src/reports/block-path.ts fieldShape).
    // 가드의 Tool error 줄(툴 × 코드마다 한 창에 셋)로는 원인을 못 가렸다 · 정보(경고는 Tool error 가 이미 센다) · 툴 × 꼴마다 한 창에 스물까지
    fieldNotFound: event<{ tool: string; op: string | null; form: string; depth: number; stuck: number; asRoot: string | null }>(
      'reports.field_not_found',
      'info',
      'Reports',
      (f) => `field_not_found 꼴: tool=${f.tool}${f.op ? ` op=${f.op}` : ''} form=${f.form} depth=${f.depth} stuck=${f.stuck} as_root=${f.asRoot ?? '-'}`,
      20,
    ),
  },
  guides: {
    anchorSet: event<{ workspace: V; path: V; previous: V; anchor: V; by: V }>(
      'guides.anchor_set',
      'info',
      'set_feature_guide_anchor',
      (f) => `${f.workspace}/${f.path} ${f.previous ?? '(none)'}→${f.anchor} by ${f.by ?? '(anon)'}`,
    ),
    verified: event<{ workspace: V; path: V; at: V; by: V }>(
      'guides.verified',
      'info',
      'verify_feature_guide',
      (f) => `${f.workspace}/${f.path} verified @ ${f.at} by ${f.by}`,
    ),
    linked: event<{ workspace: V; path: V; mode: V; count: V }>(
      'guides.linked',
      'info',
      'link_feature_guide',
      (f) => `${f.workspace}/${f.path} ${f.mode} → ${f.count} link(s)`,
    ),
    moved: event<{ workspace: V; from: V; to: V }>(
      'guides.moved',
      'info',
      'move_feature_guide',
      (f) => `${f.workspace}: ${f.from} → ${f.to}`,
    ),
    deleted: event<{ workspace: V; key: V; count: V; cascade: V }>(
      'guides.deleted',
      'info',
      'delete_feature_guide',
      (f) => `${f.workspace}/${f.key} deleted ${f.count} node(s) (cascade=${f.cascade})`,
    ),
    set: event<{ workspace: V; path: V; action: V; by: V }>(
      'guides.set',
      'info',
      'set_feature_guide',
      (f) => `${f.workspace}/${f.path} ${f.action} by ${f.by ?? 'unknown'}`,
    ),
    // 등록 · 동기화 — 성공은 정보 · git 실패(clone failed · FAILED)만 경고(10-29)
    repoRegistered: event<RepoRegisteredF>('guides.repo_registered', 'info', 'register_feature_guide_repo', repoRegisteredText),
    repoCloneFailed: event<RepoRegisteredF>('guides.repo_clone_failed', 'warn', 'register_feature_guide_repo', repoRegisteredText),
    repoSynced: event<RepoSyncedF>('guides.repo_synced', 'info', 'sync_feature_guide_repo', repoSyncedText),
    repoSyncFailed: event<RepoSyncedF>('guides.repo_sync_failed', 'warn', 'sync_feature_guide_repo', repoSyncedText),
    repoBranchSet: event<{ workspace: V; proj: V; b: V }>(
      'guides.repo_branch_set',
      'info',
      'set_feature_guide_repo_branch',
      (f) => `${f.workspace}${f.proj ? `/${f.proj}` : ''} → branch=${f.b || '(기본 HEAD)'}`,
    ),
  },
  reads: {
    // 10-29 warn — 한 건 읽기를 한도에 맞춰 줄여 실었다(같은 꼴의 entries.too_large 와 맞춤 · 기준 "상한")
    tooLarge: event<{ tool: V; id: V; mode: V; full: V; sent: V }>(
      'reads.too_large',
      'warn',
      '',
      (f) => `[${f.tool}] ${f.id} too_large ${f.mode} · ${f.full}자 → ${f.sent}자`,
    ),
  },
  projects: {
    registered: event<{ workspace: V; key: V; action: V; by: V }>(
      'projects.registered',
      'info',
      'register_project',
      (f) => `${f.workspace}/${f.key} ${f.action} by ${f.by}`,
    ),
    deleted: event<{ workspace: V; key: V }>(
      'projects.deleted',
      'info',
      'delete_project',
      (f) => `${f.workspace}/${f.key} deleted`,
    ),
  },
  messages: {
    replied: event<{ id: V; from: V; targets: V; ref: V; cross: V }>(
      'messages.replied',
      'info',
      'reply_message',
      (f) => `#${f.id} ${f.from} → [${f.targets}] (DM · re #${f.ref} · cross_workspace=${f.cross})`,
    ),
    dmSent: event<{ id: V; from: V; targets: V; cross: V }>(
      'messages.dm_sent',
      'info',
      'send_direct_message',
      (f) => `#${f.id} ${f.from} → [${f.targets}] (cross_workspace=${f.cross})`,
    ),
  },
  tech: {
    categorySet: event<{ slug: V; action: V; by: V }>(
      'tech.category_set',
      'info',
      'set_tech_category',
      (f) => `${f.slug} ${f.action} by ${f.by ?? '(anon)'}`,
    ),
    categoryRenamed: event<{ from: V; to: V; by: V }>(
      'tech.category_renamed',
      'info',
      'rename_tech_category',
      (f) => `${f.from} → ${f.to} by ${f.by ?? '(anon)'}`,
    ),
    categoryDeleted: event<{ path: V; mode: V; by: V }>(
      'tech.category_deleted',
      'info',
      'delete_tech_category',
      (f) => `${f.path} ${f.mode} by ${f.by ?? '(anon)'}`,
    ),
    set: event<{ key: V; action: V; by: V }>(
      'tech.set',
      'info',
      'set_tech',
      (f) => `${f.key} ${f.action} by ${f.by ?? '(anon)'}`,
    ),
    deleted: event<{ key: V; id: V; by: V; links: V; usage: V; categories: V; supersededBy: V; relatedFrom: V }>(
      'tech.deleted',
      'info',
      'delete_tech',
      (f) => `${f.key} (id=${f.id}) deleted by ${f.by ?? '(anon)'} — links=${f.links} usage=${f.usage} categories=${f.categories} superseded_by=${f.supersededBy} related_from=${f.relatedFrom}`,
    ),
    renamed: event<{ from: V; to: V; id: V; by: V }>(
      'tech.renamed',
      'info',
      'rename_tech',
      (f) => `${f.from} → ${f.to} (id=${f.id}) by ${f.by ?? '(anon)'}`,
    ),
    linked: event<{ key: V; mode: V; count: V }>(
      'tech.linked',
      'info',
      'link_tech',
      (f) => `${f.key} ${f.mode} → ${f.count} related`,
    ),
  },
  // Kanban board (src/kanban · drizzle/0050) — agents work cards, a person decides on the dashboard
  kanban: {
    identityMismatch: event<{ tool: V; session: V; claimed: V; ws: V }>(
      'kanban.identity_mismatch',
      'warn',
      'Kanban',
      (f) => `identity mismatch: ${f.tool} (session=${f.session}, claimed=${f.claimed}, ws=${f.ws})`,
    ),
    // A person's move (approve · reject · drop · reopen · unstall) — who = ip · user agent of the dashboard request
    decided: event<{ ws: V; card: V; action: V; to: V; who: V }>(
      'kanban.decided',
      'info',
      'Kanban',
      (f) => `${f.ws} card #${f.card} ${f.action} → ${f.to} (${f.who})`,
    ),
    // A person took cards to another board — joined = the holders that became participants of it
    transferred: event<{ ws: V; cards: V; board: V; joined: V; who: V }>(
      'kanban.transferred',
      'info',
      'Kanban',
      (f) => `${f.ws} cards ${f.cards} → board #${f.board} (joined ${f.joined}, ${f.who})`,
    ),
    // The notice to the holder of a rejected card — sent=false when that agent is gone (deleted)
    rejectNotice: event<{ ws: V; card: V; to: V; sent: V }>(
      'kanban.reject_notice',
      'info',
      'Kanban',
      (f) => `${f.ws} card #${f.card} reject notice → ${f.to} (sent=${f.sent})`,
    ),
  },
  // Scenarios (src/scenarios · drizzle/0055) — agents write them, a person runs, captures and archives them on the dashboard
  scenarios: {
    identityMismatch: event<{ tool: V; session: V; claimed: V; ws: V }>(
      'scenarios.identity_mismatch',
      'warn',
      'Scenarios',
      (f) => `identity mismatch: ${f.tool} (session=${f.session}, claimed=${f.claimed}, ws=${f.ws})`,
    ),
    // ms = the checks and the demo together; the hub answers others in between
    saved: event<{ ws: V; name: V; version: V; kind: V; by: V; demo: V; ms: V }>(
      'scenarios.saved',
      'info',
      'Scenarios',
      (f) => `${f.ws}/${f.name} v${f.version} saved (${f.kind}, by=${f.by}, demo=${f.demo}, ${f.ms}ms)`,
    ),
    // it was saved (or read) all the same; only the picture or the description is missing from the answer
    notShown: event<{ ws: V; name: V; version: V; message: V }>(
      'scenarios.not_shown',
      'error',
      'Scenarios',
      (f) => `${f.ws}/${f.name} v${f.version}: no picture or description — ${f.message}`,
    ),
    // who = ip · user agent of the dashboard request
    archived: event<{ ws: V; name: V; what: V; who: V }>(
      'scenarios.archived',
      'info',
      'Scenarios',
      (f) => `${f.ws}/${f.name} ${f.what} (${f.who})`,
    ),
    // id = the hub file · who as above
    captured: event<{ ws: V; name: V; version: V; place: V; id: V; file: V; size: V; who: V }>(
      'scenarios.captured',
      'info',
      'Scenarios',
      (f) => `${f.ws}/${f.name} v${f.version} captured: ${f.place} → ${f.id} (${f.file}, ${f.size}B, ${f.who})`,
    ),
  },
} as const;
