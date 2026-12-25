// 읽기 셋 머리 갈래 세기 · 문 — 사람 로그인 3단계 ①(2026-11-20 · 계획 리포트 #2584 Q1 "먼저 센다" · drizzle/0045 read_auth_daily) →
//   ②(11-23 강제 · 소유자 11-20 "23일로" · 다른 팀 알림 #10414 · #10415).
//
// 무엇: 1단계 때 검사 없이 열어 둔 비공개 REST 셋 — `GET /agents/:id/inbox`(에이전트 대기 루프 · 다른 팀에 열어 두기로 한 길 #9831) ·
//   `GET /machines` · `GET /machines/:name`(머신 상태 읽기 · 허브 PC 운영 예외) — 이 부를 때 무슨 머리를 실었는지를 날 · 경로 · 갈래 · 주소로 센다(①).
//   ② = **문**(gateRead · 셸 쓰기 문 shell-auth.ts gateShellWrite 와 같은 꼴): 로그인 모드 session + 계정 ≥ 1 이면 script · device · ops · session 만
//   받는다(머신 읽기 둘은 + hub_pc — 잠금 확인 · 배포 · 예행 기동의 운영 예외 · 계획 #2584 03 절) · 그 밖 = 401(본문 = 할 일 · none 이면 막힌 연결 알림) ·
//   판정 실패 = 503 · 그 밖의 모드 · 계정 0개 = 지금과 같다(세기만). 세기는 ② 에서도 그대로 — 막힌 쪽이 줄어드는지를 같은 표로 본다.
// 갈래(판정 = 신원 해석기 src/auth/principal.ts shellAuthOf 그대로 + 둘):
//   script · device · ops · invalid · other = 셸 쓰기와 같은 머리 판정 · session = 대시보드 쿠키(판정만 — 세션의 마지막 사용을 적지 않는다:
//   세기가 사람 세션을 늘리면 안 된다) · hub_pc = 허브 PC 직접(루프백 + 프록시 표시 없음) · 머리 없음(잠금 확인 · 배포 · 예행 기동의 운영 예외 —
//   ② 에서도 열어 둘 자리라 none 과 가른다) · none = 그 밖(머리 없음).
// 왜 메모리에 모으나: inbox 는 하루 수천 번(11-13 ~ 11-20 로그 = 8일 57,734) — 요청마다 DB 쓰기(트랜잭션)를 하지 않고 1분마다 한 번 더한다.
//   대시보드는 DB + 아직 안 쓴 수를 합쳐 본다(readDaily) · 허브가 끝날 때(shutdown) 남은 것을 쓴다 · 갑자기 죽으면 길어야 1분어치를 잃는다(세기라 괜찮다).
// ⛔ 어떤 실패도 응답을 바꾸지 않는다 — 판정 예외 = invalid 로 세고 error 로그 한 줄(같은 까닭은 5분 묶음) · 쓰기 예외 = 그 수를 다음 번에 다시.
import { clientIpOf } from '../util/client-ip';
import { localDate } from '../util/local-time';
import { errorMessage, guardJob, log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';
import { hubPcDirect } from './hub-pc';
import { shellAuthOf } from './principal';
import { liveSession, parseCookies, SESSION_COOKIE } from './web-session';
import { addReadAuthCounts, readDailyStored, type ReadAuthCount, type ReadAuthKind, type ReadRoute } from './oauth/store';
import { closedForHttps, type LoginMode } from './mode';
import { accountCount } from './users';
import { httpsRequiredBody, readLoginRequiredBody, shellInvalidTokenBody } from './login-guide';
import { blockedClientOf, noteBlockedConnection, resolveBlockedConnection } from './blocked-notice';

type Req = { socket: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> };

/** 모아 쓰는 간격 — 대시보드는 아직 안 쓴 수도 합쳐 보므로 늦어도 화면은 그대로다 */
export const READ_AUTH_FLUSH_MS = 60 * 1000;

const pending = new Map<string, ReadAuthCount>();

/** 판정만 — 머리 갈래(막지 않는다 · 세지도 않는다) */
export function readAuthOf(req: Req, now = new Date()): ReadAuthKind {
  const a = shellAuthOf(req, now);
  if (a.kind !== 'none') return a.kind;
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token && liveSession(token, now, { touch: false })) return 'session';
  if (hubPcDirect(req)) return 'hub_pc';
  return 'none';
}

/** 세기의 판정 — 갈래 + 판정이 실패했나(실패 = invalid 로 센다 · 문은 503) */
export interface ReadVerdict {
  kind: ReadAuthKind;
  failed: boolean;
}

/** 읽기 하나를 센다(메모리) · 판정을 돌려준다(막는 것은 gateRead) — 핸들러는 gateRead 만 부른다(test/access-gate.test.ts 가 핸들러 소스로 대조) */
export function noteReadAuth(req: Req, route: ReadRoute, now = new Date()): ReadVerdict {
  let kind: ReadAuthKind;
  let failed = false;
  const ip = clientIpOf(req);
  try {
    kind = readAuthOf(req, now);
  } catch (e) {
    log(EV.auth.readAuthFailed, { route, ip, message: errorMessage(e) }, { group: 'read-auth' });
    kind = 'invalid';
    failed = true;
  }
  const day = localDate(now);
  const k = `${day}\t${route}\t${kind}\t${ip}`;
  const cur = pending.get(k);
  if (cur) cur.requests += 1;
  else pending.set(k, { day, route, kind, ip, requests: 1 });
  return { kind, failed };
}

/** ② 문이 받는 갈래 — 셋 다 로그인한 갈래(스크립트 · 기기 · 허브 PC 운영 토큰 · 대시보드 세션) · 머신 읽기 둘만 허브 PC 직접(머리 없음)도
 *  — 잠금 확인(scripts/held-locks.sh) · 배포 · 예행 기동이 루프백으로 머리 없이 읽는다(계획 #2584 03 절 "허브 PC 운영 예외 그대로") */
const LOGGED_IN: readonly ReadAuthKind[] = ['script', 'device', 'ops', 'session'];
export const READ_ACCEPTS: Readonly<Record<ReadRoute, readonly ReadAuthKind[]>> = {
  inbox: LOGGED_IN,
  machines: [...LOGGED_IN, 'hub_pc'],
  machine: [...LOGGED_IN, 'hub_pc'],
  card_image: LOGGED_IN,
};

const unavailable = () => ({ status: 503 as const, body: { error: 'auth_unavailable', message: tr`허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요` } });

/** 거절 본문(401 · 503) — 받으면 null. 로그인 모드 session + 계정 ≥ 1 일 때 거절한다 · 평문 LAN + 계정 ≥ 1 은 모두 401 https_required(mode.ts closedForHttps · shell-auth.ts shellRefusal 과 같은 꼴) */
export function readRefusal(v: ReadVerdict, route: ReadRoute, mode: LoginMode, ip: string): { status: 401 | 503; body: Record<string, string> } | null {
  if (mode === 'off') return null;
  if (mode === 'https_required') {
    try {
      return closedForHttps(mode, accountCount()) ? { status: 401, body: httpsRequiredBody() } : null;
    } catch (e) {
      log(EV.auth.readAuthFailed, { route, ip, message: errorMessage(e) }, { group: 'read-auth' });
      return unavailable();
    }
  }
  if (READ_ACCEPTS[route].includes(v.kind)) return null;
  try {
    if (accountCount() === 0) return null;
  } catch (e) {
    log(EV.auth.readAuthFailed, { route, ip, message: errorMessage(e) }, { group: 'read-auth' });
    return unavailable();
  }
  if (v.failed) return unavailable();
  return { status: 401, body: v.kind === 'invalid' ? shellInvalidTokenBody() : readLoginRequiredBody() };
}

type Reply = { status(code: number): unknown; header(name: string, value: string): unknown };

/**
 * 읽기 셋 문(3단계 ②) — 세기(noteReadAuth) 뒤 판정 · 받으면 null · 거절이면 상태 · 머리를 걸고 본문을 돌려준다(핸들러는 `if (refused) return refused`).
 * 401 = WWW-Authenticate: Bearer · 503 = Retry-After 5 · 둘 다 no-store(셸 쓰기 문과 같다).
 * 막힌 연결 알림 = 머리 없는(none) 401 만 · 로그인한 토큰 갈래(script · device · ops)로 오면 그 (주소 · 클라이언트)의 열린 알림을 푼다(열린 줄이 있을 때만 쓴다).
 */
export function gateRead(req: Req, reply: Reply, route: ReadRoute, mode: LoginMode, now = new Date()): Record<string, string> | null {
  const v = noteReadAuth(req, route, now);
  const ip = clientIpOf(req);
  const r = readRefusal(v, route, mode, ip);
  if (!r) {
    if (mode === 'session' && (v.kind === 'script' || v.kind === 'device' || v.kind === 'ops')) resolveBlockedConnection(ip, blockedClientOf(undefined, req.headers['user-agent']), now);
    return null;
  }
  log(EV.auth.readRejected, { status: r.status, route, kind: v.kind, ip }, { group: ip });
  if (v.kind === 'none' && r.status === 401 && r.body.error !== 'https_required') noteBlockedConnection({ ip, client: blockedClientOf(undefined, req.headers['user-agent']), readRoute: route }, now);
  reply.status(r.status);
  reply.header('cache-control', 'no-store');
  if (r.status === 401) reply.header('www-authenticate', 'Bearer');
  else reply.header('retry-after', '5');
  return r.body;
}

/** 모은 것을 DB 에 더한다 — 실패하면 그 수를 다시 모아 둔다(다음 번에) · 쓴 줄 수 */
export function flushReadAuth(): number {
  if (pending.size === 0) return 0;
  const rows = [...pending.values()];
  pending.clear();
  try {
    addReadAuthCounts(rows);
    return rows.length;
  } catch (e) {
    for (const r of rows) {
      const k = `${r.day}\t${r.route}\t${r.kind}\t${r.ip}`;
      const cur = pending.get(k);
      if (cur) cur.requests += r.requests;
      else pending.set(k, { ...r });
    }
    log(EV.auth.readAuthFailed, { route: '-', ip: '-', message: errorMessage(e) }, { group: 'read-auth' });
    return 0;
  }
}

/** 1분마다 모은 것을 쓴다(unref — 이것 때문에 프로세스가 안 끝나지 않는다) · index.ts 가 기동 때 한 번 */
export function startReadAuthFlush(): void {
  setInterval(guardJob('read-auth-flush', () => void flushReadAuth(), EV.job.failed), Number(process.env.HUB_READ_AUTH_FLUSH_MS) || READ_AUTH_FLUSH_MS).unref();
}

/** 대시보드용 — DB 에 쓴 것 + 아직 모으는 중인 것(같은 줄은 더한다) · sinceDay 부터 */
export function readDaily(sinceDay: string): ReadAuthCount[] {
  const m = new Map<string, ReadAuthCount>();
  const add = (r: ReadAuthCount) => {
    if (r.day < sinceDay) return;
    const k = `${r.day}\t${r.route}\t${r.kind}\t${r.ip}`;
    const cur = m.get(k);
    if (cur) cur.requests += r.requests;
    else m.set(k, { ...r });
  };
  for (const r of readDailyStored(sinceDay)) add(r as ReadAuthCount);
  for (const r of pending.values()) add(r);
  return [...m.values()];
}

/** 시험용 — 모으는 중인 것을 버린다 */
export function resetReadAuthForTest(): void {
  pending.clear();
}
