// 셸 쓰기 기록 · 강제(2a-2 ③ · docs/DESIGN-auth-2a-2.md 6-2 · Q4 → 2a-3 ③ · 리포트 #2484) — 머신 감싸기 넷(wait · claims · extend · release) ·
// POST /images 의 머리를 갈래별로 센다(none · script · device · invalid · other · ops) · **2a-3 = 집행**: 로그인 모드 session + 계정 ≥ 1 이면
//   script · device · ops(허브 PC 직접 + 운영 토큰)만 받고(맞는 큐레이터 키 other 는 3단계 ② B 에서 걷음) none · other = 401 login_required ·
//   invalid = 401 invalid_token(본문 = login-guide.ts 의 할 일) · 판정 실패 = 503(다시 시도 — 확실할 때만 401) · 그 밖의 모드 · 계정 0개 = 지금과 같다(기록만).
// 판정은 신원 해석기 하나(principal.ts shellAuthOf) · 핸들러는 gateShellWrite(req, reply, '<경로>', mode) 한 줄(거절이면 그 본문을 돌려준다) — 접근 표의
//   today: [..., 'shell_token'] 과 핸들러 소스가 양방향으로 맞는지 test/access-gate.test.ts 가 본다(실제 요청으로 막히는지도).
// 기록: shell_auth_daily(날 · 경로 · 갈래 · 주소 — 2a-3 의 "토큰 없는 셸 쓰기 사흘 0") · 5분 줄 `[HTTP] Shell(5m)`(경로마다 갈래 수 —
//   src/api/index.ts drainHttpSummaryLines 가 Reqs · Clients 와 같이 비운다) · invalid = 경고(주소로 묶음) · 스크립트 토큰을 받아 간 주소 밖에서
//   쓰면 기록 + 경고 한 번(script-warn.ts).
// ⛔ 기록 실패는 셸 쓰기를 막지 않는다(error 로그 한 줄) · 판정 실패는 강제할 때만 503 + Retry-After(401 이 아니다 — 늘이기 4xx 면 감싸기 스크립트가 명령을 죽인다).
// ⛔ 토큰 원문은 싣지 않는다(토큰 id · 까닭만).
import { clientIpOf } from '../util/client-ip';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { closedForHttps, reqUa, type LoginMode } from './mode';
import { countShellAuth, type ShellAuthKind, type ShellRoute } from './oauth/store';
import { shellAuthOf, type ShellAuth } from './principal';
import { noteScriptOtherIp } from './script-warn';
import { accountCount } from './users';
import { httpsRequiredBody, shellInvalidTokenBody, shellLoginRequiredBody } from './login-guide';
import { blockedClientOf, noteBlockedConnection, resolveBlockedConnection } from './blocked-notice';
import { tr } from '../i18n';

type Req = { socket: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> };

const KINDS: readonly ShellAuthKind[] = ['none', 'script', 'device', 'invalid', 'other', 'ops'];
/** 5분 창 — `경로 갈래` → 수 */
const counts = new Map<string, number>();

/** 셸 쓰기 하나의 머리를 가르고 센다 — 판정을 돌려준다(막는 것은 gateShellWrite) */
export function noteShellAuth(req: Req, route: ShellRoute, now = new Date()): ShellAuth {
  const ip = clientIpOf(req);
  let a: ShellAuth;
  try {
    a = shellAuthOf(req, now);
  } catch (e) {
    log(EV.auth.shellAuthFailed, { route, ip, message: errorMessage(e) });
    a = { kind: 'invalid', reason: 'check_failed' };
  }
  try {
    countShellAuth({ route, kind: a.kind, ip }, now);
  } catch (e) {
    log(EV.auth.shellAuthFailed, { route, ip, message: errorMessage(e) });
  }
  const k = `${route} ${a.kind}`;
  counts.set(k, (counts.get(k) ?? 0) + 1);
  if (a.kind === 'invalid') log(EV.auth.shellTokenInvalid, { route, reason: a.reason, ip }, { group: ip });
  if (a.kind === 'script') {
    try {
      // 그 가족의 클라이언트를 넘긴다 — 없이 부르면 기록만 하고 "같은 토큰 · 주소 한 번" 기억을 채워, 같은 주소의 /mcp 길도
      // 경고판 알림을 영영 못 연다(11-13 리포트 #2211 중-8 · 셸이 먼저 쓰는 것이 감싸기 스크립트의 보통 순서다)
      noteScriptOtherIp({ tokenId: a.tokenId, issuedIp: a.issuedIp, clientId: a.clientId }, ip, reqUa(req), now);
    } catch (e) {
      log(EV.auth.shellAuthFailed, { route, ip, message: errorMessage(e) });
    }
  }
  return a;
}

type Reply = { status(code: number): unknown; header(name: string, value: string): unknown };
type GateReq = Req & { query?: unknown };

/** 거절 본문(401 · 503) — 받으면 null. 로그인 모드 session + 계정 ≥ 1 일 때 거절한다 · 평문 LAN + 계정 ≥ 1 은 모두 401 https_required(mode.ts closedForHttps) */
export function shellRefusal(a: ShellAuth, req: GateReq, mode: LoginMode): { status: 401 | 503; body: Record<string, string> } | null {
  if (mode === 'off') return null;
  if (mode === 'https_required') {
    try {
      return closedForHttps(mode, accountCount()) ? { status: 401, body: httpsRequiredBody() } : null;
    } catch (e) {
      log(EV.auth.shellAuthFailed, { route: '-', ip: clientIpOf(req), message: errorMessage(e) });
      return { status: 503, body: { error: 'auth_unavailable', message: tr`허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요` } };
    }
  }
  if (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops') return null;
  try {
    if (accountCount() === 0) return null;
  } catch (e) {
    log(EV.auth.shellAuthFailed, { route: '-', ip: clientIpOf(req), message: errorMessage(e) });
    return { status: 503, body: { error: 'auth_unavailable', message: tr`허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요` } };
  }
  if (a.kind === 'invalid' && a.reason === 'check_failed')
    return { status: 503, body: { error: 'auth_unavailable', message: tr`허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요` } };
  return a.kind === 'invalid' ? { status: 401, body: shellInvalidTokenBody() } : { status: 401, body: shellLoginRequiredBody() };
}

/**
 * 셸 쓰기 문(2a-3 ③) — 기록(noteShellAuth) 뒤 판정 · 받으면 null · 거절이면 상태 · 머리를 걸고 본문을 돌려준다(핸들러는 `if (refused) return refused`).
 * 401 = WWW-Authenticate: Bearer(REST 엔 보호 자원 메타가 없다 — 값 없는 꼴) · 503 = Retry-After 5 · 둘 다 no-store.
 */
export function gateShellWrite(req: GateReq, reply: Reply, route: ShellRoute, mode: LoginMode, now = new Date()): Record<string, string> | null {
  const a = noteShellAuth(req, route, now);
  const r = shellRefusal(a, req, mode);
  const ip = clientIpOf(req);
  if (!r) {
    // 2a-3 ④ — 로그인한 갈래로 온 셸 쓰기는 그 (주소 · 클라이언트)의 열린 막힌 연결 알림을 푼다(열린 줄이 있을 때만 쓴다)
    if (mode === 'session' && (a.kind === 'script' || a.kind === 'device' || a.kind === 'ops')) resolveBlockedConnection(ip, blockedClientOf(undefined, req.headers['user-agent']), now);
    return null;
  }
  log(EV.auth.shellRejected, { status: r.status, route, kind: a.kind, ip }, { group: ip });
  // 2a-3 ④ 막힌 연결 알림 — 머리 없는 셸 쓰기만((주소 · 클라이언트) 하루 첫 번 · blocked-notice.ts)
  if (a.kind === 'none' && r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection({ ip, client: blockedClientOf(undefined, req.headers['user-agent']), shellRoute: route }, now);
  reply.status(r.status);
  reply.header('cache-control', 'no-store');
  if (r.status === 401) reply.header('www-authenticate', 'Bearer');
  else reply.header('retry-after', '5');
  return r.body;
}

/** 5분 줄 — 경로마다 갈래 수(갈래 순서 고정) · 창을 비운다 · 셸 쓰기가 없었으면 null */
export function drainShellSummary(): string | null {
  if (counts.size === 0) return null;
  const routes = [...new Set([...counts.keys()].map((k) => k.split(' ')[0]))].sort();
  const parts = routes.map((r) => `${r} ${KINDS.filter((kind) => counts.has(`${r} ${kind}`)).map((kind) => `${kind}=${counts.get(`${r} ${kind}`)}`).join(' ')}`);
  counts.clear();
  return `[HTTP] Shell(5m): ${parts.join(' · ')}`;
}
