// 2a-1 ⑤ 대시보드 REST(docs/DESIGN-auth-2a-1.md 8 절) — 접속 기기 탭의 인증 목록 · 회수 · 연장 · 새 브라우저 허용. 4001 이 부른다(src/api/routes/auth.ts).
//
//   GET  /auth/overview                       세션 — 기다리는 요청 · MCP 로그인(가족) · 짝지은 머신(기기 토큰) · 승인된 브라우저 · 인증 갈래별 하루 세션 수
//   GET  /auth/attention                      세션 — 머리 띠 · 탭 배지의 수 둘(기다리는 요청 · 열린 high 알림 · 11-14 #2211 인증-6) — overview 와 같은 셈
//   POST /auth/families/:ref/revoke           세션 + step_up — 그 로그인 끝 + 그 가족의 MCP 세션 · 스트림 닫기(I8) · 화면의 [끊기]
//   POST /auth/families/:ref/extend           세션 + step_up — [연장](11-07 F2) 쉬는 시계를 지금으로 · 상한(absolute_at)은 못 넘는다
//   POST /auth/device-tokens/:ref/extend      세션 + step_up — 끝 = 지금 + 30일(토큰 그대로 · K8)
//   POST /auth/device-tokens/:ref/revoke      세션 + step_up — 회수 + 그 머신의 세션 닫기
//   POST /auth/devices/:ref/revoke            세션 + step_up — 승인된 브라우저 회수(이 브라우저면 쿠키도 지운다)
//   POST /auth/approvals/:id { number, decision }  세션 + step_up + **승인된 기기** — 새 브라우저 번호 허용 · 거절(P8 · 틀리면 그 요청 끝)
//   POST /auth/pairings/:id { number, decision }   같은 꼴 — 화면 없는 머신의 짝짓기(⑥ · pairing.ts — 토큰은 그 머신이 받아 갈 때 만든다)
//   POST /auth/notices/:id/ack                세션(+ CSRF) — 경고판 확인(2a-2 ⑤ · src/auth/notices.ts — 그 알림은 더 안 싣는다)
//   POST /auth/script-tokens/:ref/revoke      세션 + step_up — 스크립트 토큰 하나 회수 + 그 토큰의 세션 닫기(2a-2 ⑥ · 가족은 그대로)
// 세션 · CSRF · step_up 은 REST 관문 훅이 접근 표로 건다(src/auth/gate.ts) — 여기는 모드 · 세션을 한 번 더 보고 몸통만.
// 출처가 메모리(기다리는 요청 · 열린 세션)와 표가 섞여 변경 토큰을 걸지 않는다(`/devices` 와 같은 결) — 바뀌면 auth-changes.ts 가 알린다.
// ⛔ 비밀(쿠키 · 토큰 · 번호)은 응답 · 로그 · 기록에 없다 — 기다리는 요청 목록엔 번호를 싣지 않는다(새 브라우저 화면에만).
import { modeRefusal, type AuthReply } from '../login';
import { reqIp, reqUa, sessionOf, type LoginMode } from '../mode';
import { recordAuthEvent } from '../users';
import { parseCookies, sessionRef, type LiveSession } from '../web-session';
import { closeAuthSessions } from '../mcp-gate';
import { notifyAuthChanged } from '../auth-changes';
import { ackNotice, boardNotices, goesToAgents, localHm, openNotices } from '../notices';
import { liveSessions } from '../../mcp/live-devices';
import {
  DEVICE_COOKIE,
  deviceTokenEndingSoon,
  deviceTokensOf,
  devicesOf,
  extendDeviceToken,
  liveDevice,
  revokeDevice,
  revokeDeviceToken,
} from './devices';
import { decideBrowserRequest, waitingBrowserRequests } from './new-browser';
import { decidePairing, PAIR_MS, waitingPairings } from './pairing';
import { PENDING_MS } from './pending';
import { hashRef, secretHash } from './secret';
import { authDaily, endFamily, extendFamily, familyAtCap, familyEndsAt, getFamily, liveFamiliesOf, shellDaily } from './store';
import { readDaily } from '../read-auth';
import { knownClientName } from './client-names';
import { revokeScriptToken, scriptTokenById, scriptTokensOfFamily } from './script-tokens';
import { DAY_MS } from '../../util/time-units';
import { localDate } from '../../util/local-time';
import { tr } from '../../i18n';

/** 로그인이 끝나기 이만큼 전부터 띠(8 절 — 끝 1시간 전) */
export const FAMILY_WARN_MS = 60 * 60 * 1000;
/** 인증 없는 세션 숫자 — 오늘 · 어제 · 그제(2a-3 "사흘 0") */
export const DAILY_DAYS = 3;

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
  url?: string;
};

export interface WaitingView {
  id: string;
  kind: 'browser' | 'pair';
  ip: string;
  ua: string | null;
  /** 짝짓기만 — 머신이 밝힌 이름 · 주인(자기신고) */
  name: string | null;
  owner: string | null;
  createdAt: string;
  expiresAt: string;
}
/** 스크립트 토큰 한 줄(2a-2 ⑥ · MCP 로그인 줄 아래) — 원문 · 해시는 없다 · note · issuedAgent 는 자기신고 */
export interface ScriptTokenView {
  id: string;
  note: string | null;
  issuedAgent: string | null;
  issuedIp: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  lastIp: string | null;
  openSessions: number;
}
export interface FamilyView {
  id: string;
  clientName: string | null;
  /**
   * 자기신고 이름이 알려진 다리 이름과 같을 때만 그 키(client-names.ts — 'mcp-remote') · 아니면 칸 없음(응답이 예전과 같다) ·
   * 이름이 같을 뿐 허브가 확인한 것이 아니다(11-14)
   */
  clientNameMatch?: string;
  clientKind: string;
  startedAt: string;
  /** 끝 = min(쉬는 시계 출발점 + 24시간, 상한) — 화면은 이것을 흐르는 숫자로(11-07 F2) */
  endsAt: string;
  /** 상한(absolute_at) — [연장]이 못 넘는 선 · 옛 로그인(11-07 배포 전)은 로그인 + 24시간 */
  capAt: string;
  /** 끝이 상한이다 — [연장]으로 못 늘린다(그 기기에서 다시 로그인) */
  atCap: boolean;
  lastCallAt: string | null;
  /** 마지막 [연장](대시보드 · 사람) */
  extendedAt: string | null;
  lastRefreshAt: string | null;
  startIp: string | null;
  lastIp: string | null;
  openSessions: number;
  endingSoon: boolean;
  /** 그 로그인으로 받은 살아 있는 스크립트 토큰(가족과 함께 끝 · 새로 받으면 옛것 끝) */
  scriptTokens: ScriptTokenView[];
}
/** 셸 쓰기 하루 셈(2a-2 ③ · shell_auth_daily) — 경로 × 머리 갈래 × 주소 · 2a-3 "토큰 없는 셸 쓰기 사흘 0" */
export interface ShellDailyView {
  day: string;
  route: string;
  kind: string;
  ip: string;
  requests: number;
}
/** 읽기 셋 하루 셈(3단계 ① · read_auth_daily + 아직 모으는 중인 수) — 경로(inbox · machines · machine) × 머리 갈래 × 주소 · ② 강제 전에 0 을 본다 */
export type ReadDailyView = ShellDailyView;
export interface DeviceTokenView {
  id: string;
  name: string;
  ownerLabel: string | null;
  boundIp: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  lastIp: string | null;
  expired: boolean;
  endingSoon: boolean;
  openSessions: number;
}
export interface BrowserView {
  ref: string;
  label: string | null;
  approvedVia: string;
  approvedAt: string;
  lastSeenAt: string | null;
  ip: string | null;
  current: boolean;
}
export interface DailyView {
  day: string;
  kind: string;
  ip: string;
  client: string;
  sessions: number;
}
/** 경고판 한 줄(2a-2 ⑤ · src/auth/notices.ts) — open = 풀림 · 확인 전 · toAgents = agents are still to hear of it (goesToAgents) */
export interface NoticeView {
  id: string;
  kind: string;
  targetKind: string;
  targetRef: string;
  severity: string;
  text: string;
  createdAt: string;
  resolvedAt: string | null;
  ackedAt: string | null;
  ackedBy: string | null;
  open: boolean;
  toAgents: boolean;
}
export interface AuthOverview {
  now: string;
  thisBrowserApproved: boolean;
  /** 경고판 — 열린 것 전부 + 지난 하루에 닫힌 것(새것부터 · 50) */
  notices: NoticeView[];
  waiting: WaitingView[];
  families: FamilyView[];
  deviceTokens: DeviceTokenView[];
  browsers: BrowserView[];
  days: string[];
  daily: DailyView[];
  /** 셸 쓰기(머신 감싸기 · POST /images) — days 와 같은 사흘 */
  shellDaily: ShellDailyView[];
  /** 읽기 셋(inbox · GET /machines · GET /machines/:name · 3단계 ①) — days 와 같은 사흘 · 막지 않고 센다 */
  readDaily: ReadDailyView[];
}

const err = (status: number, error: string, message: string): AuthReply => ({ status, body: { error, message } });
const iso = (ms: number) => new Date(ms).toISOString();

function needSession(req: Req, mode: LoginMode): LiveSession | AuthReply {
  const refused = modeRefusal(mode);
  if (refused) return refused;
  return sessionOf(req) ?? err(401, 'login_required', tr`로그인이 필요합니다`);
}
const isReply = (x: unknown): x is AuthReply => !!x && typeof x === 'object' && 'status' in x && 'body' in x;

/** 지금 열린 MCP 세션 수 — 갈래 · id 별 */
function openCounts(): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of liveSessions()) {
    if (!s.auth?.ref) continue;
    const k = `${s.auth.kind}:${s.auth.ref}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** 지난 n 일(오늘 포함)의 현지 날짜 — 오늘 먼저 */
export function recentDays(now: Date, n = DAILY_DAYS): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(localDate(new Date(now.getTime() - i * DAY_MS)));
  return out;
}

/** GET /auth/overview */
export function overviewRequest(req: Req, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const userId = live.user.id;
  const t = new Date(now);
  const open = openCounts();
  const thisDevice = liveDevice(parseCookies(req.headers.cookie)[DEVICE_COOKIE], userId, t);
  const days = recentDays(t);
  const body: AuthOverview = {
    now: t.toISOString(),
    thisBrowserApproved: !!thisDevice,
    notices: boardNotices(t).map((n): NoticeView => {
      const open = !n.resolvedAt && !n.ackedAt;
      return { ...n, open, toAgents: open && goesToAgents(n) };
    }),
    waiting: [
      ...waitingBrowserRequests(userId, now).map((r): WaitingView => ({ id: r.id, kind: 'browser', ip: r.ip, ua: r.ua, name: null, owner: null, createdAt: iso(r.createdAt), expiresAt: iso(r.createdAt + PENDING_MS) })),
      ...waitingPairings(now).map((r): WaitingView => ({ id: r.id, kind: 'pair', ip: r.ip, ua: r.ua, name: r.name, owner: r.owner, createdAt: iso(r.createdAt), expiresAt: iso(r.createdAt + PAIR_MS) })),
    ].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    families: liveFamiliesOf(userId, t).map((f) => {
      const endsAt = familyEndsAt(f);
      const match = knownClientName(f.clientName)?.key;
      return {
        id: f.id,
        clientName: f.clientName,
        ...(match ? { clientNameMatch: match } : {}),
        clientKind: f.clientKind,
        startedAt: f.startedAt,
        endsAt,
        capAt: f.absoluteAt,
        atCap: familyAtCap(f),
        lastCallAt: f.lastCallAt,
        extendedAt: f.extendedAt,
        lastRefreshAt: f.lastRefreshAt,
        startIp: f.startIp,
        lastIp: f.lastIp,
        openSessions: open.get(`oauth:${f.id}`) ?? 0,
        endingSoon: Date.parse(endsAt) - now <= FAMILY_WARN_MS,
        scriptTokens: scriptTokensOfFamily(f.id)
          .filter((s) => !s.endedAt)
          .map((s) => ({
            id: s.id,
            note: s.note,
            issuedAgent: s.issuedAgent,
            issuedIp: s.issuedIp,
            createdAt: s.createdAt,
            lastUsedAt: s.lastUsedAt,
            lastIp: s.lastIp,
            openSessions: open.get(`script:${s.id}`) ?? 0,
          })),
      };
    }),
    deviceTokens: deviceTokensOf(userId).map((d) => ({
      id: d.id,
      name: d.name,
      ownerLabel: d.ownerLabel,
      boundIp: d.boundIp,
      createdAt: d.createdAt,
      expiresAt: d.expiresAt,
      lastUsedAt: d.lastUsedAt,
      lastIp: d.lastIp,
      expired: now >= Date.parse(d.expiresAt),
      endingSoon: deviceTokenEndingSoon(d, t),
      openSessions: open.get(`device:${d.id}`) ?? 0,
    })),
    browsers: devicesOf(userId).map((d) => ({
      ref: hashRef(d.id),
      label: d.label,
      approvedVia: d.approvedVia,
      approvedAt: d.approvedAt,
      lastSeenAt: d.lastSeenAt,
      ip: d.ip,
      current: d.id === thisDevice?.id,
    })),
    days,
    daily: authDaily(days[days.length - 1])
      .filter((r) => days.includes(r.day))
      .sort((a, b) => b.day.localeCompare(a.day) || a.kind.localeCompare(b.kind) || b.sessions - a.sessions)
      .map((r) => ({ day: r.day, kind: r.kind, ip: r.ip, client: r.client, sessions: r.sessions })),
    shellDaily: shellDaily(days[days.length - 1])
      .filter((r) => days.includes(r.day))
      .sort((a, b) => b.day.localeCompare(a.day) || a.route.localeCompare(b.route) || a.kind.localeCompare(b.kind) || b.requests - a.requests)
      .map((r) => ({ day: r.day, route: r.route, kind: r.kind, ip: r.ip, requests: r.requests })),
    readDaily: readDaily(days[days.length - 1])
      .filter((r) => days.includes(r.day))
      .sort((a, b) => b.day.localeCompare(a.day) || a.route.localeCompare(b.route) || a.kind.localeCompare(b.kind) || b.requests - a.requests)
      .map((r) => ({ day: r.day, route: r.route, kind: r.kind, ip: r.ip, requests: r.requests })),
  };
  return { status: 200, body: body as unknown as Record<string, unknown> };
}

/** 머리 띠 · 탭 배지의 수 둘(GET /auth/attention) */
export interface AuthAttention {
  /** 기다리는 요청 = overview 의 waiting.length(그 사람의 새 브라우저 요청 + 짝짓기) */
  waiting: number;
  /** 열린 high 알림 = overview 의 notices 중 open && severity high(화면 openNoticeCount) — 모든 종류를 센다(에이전트에게 싣는 대상은 종류마다 따로 · notices.ts DELIVER_RULE · 11-24) */
  notices: number;
}

/**
 * GET /auth/attention — 어느 탭에 있든 떠 있는 띠 · 배지가 수 둘을 위해 overview 전체(가족 · 기기 토큰 · 브라우저 · 하루 수 · 경고판 · 셸 쓰기)를
 * changed auth 마다 · 60초마다 받던 것을 가볍게(11-14 리포트 #2211 인증-6). 수는 overview 와 같은 셈 · 세션 · 모드 판정도 같은 needSession ·
 * 메모리(기다리는 요청)가 섞여 변경 토큰은 없다(overview 와 같은 결) · 수만 — 주소 · 이름 · 번호 · 글은 싣지 않는다.
 */
export function attentionRequest(req: Req, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const body: AuthAttention = {
    waiting: waitingBrowserRequests(live.user.id, now).length + waitingPairings(now).length,
    // boardNotices 의 open(풀림 · 확인 전) = openNotices 그대로 — 열린 것은 경고판에 늘 다 실린다(닫힌 것만 50 까지)
    notices: openNotices().filter((n) => n.severity === 'high').length,
  };
  return { status: 200, body: body as unknown as Record<string, unknown> };
}

function note(live: LiveSession, req: Req, kind: string, detail: string, now: number): void {
  recordAuthEvent({ kind, userId: live.user.id, sessionRef: sessionRef(live.session.id), ip: reqIp(req), ua: reqUa(req), detail }, new Date(now));
}

/** POST /auth/families/:ref/revoke — ref = 가족 id(fam_…) · 그 사람의 살아 있는 가족만 */
export function revokeFamilyRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const f = /^fam_[0-9a-f]{16}$/.test(ref) ? getFamily(ref) : undefined;
  if (!f || f.userId !== live.user.id) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);
  if (!endFamily(f.id, 'revoked', new Date(now))) return err(409, 'already_ended', tr`이미 끝난 로그인입니다`);
  const closed = closeAuthSessions({ familyId: f.id }, 'revoked');
  note(live, req, 'oauth_revoked', `${f.id} by=dashboard sessions=${closed}`, now);
  notifyAuthChanged();
  return { status: 200, body: { ok: true, revoked: f.id, closedSessions: closed } };
}

/**
 * POST /auth/families/:ref/extend — [연장](11-07 F2 · 리포트 #2208 00 절) · 쉬는 시계를 지금으로 · 상한은 못 넘는다 ·
 * 세션 + CSRF + step_up(관문 — 6자리 다시) · 그 사람의 살아 있는 가족만 · 기록 = auth_events oauth_extended.
 * 상한에 이미 닿았으면 409 at_cap(쓰지 않는다 — 옛 로그인도 여기) · 끝났으면 409 already_ended.
 */
export function extendFamilyRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const f = /^fam_[0-9a-f]{16}$/.test(ref) ? getFamily(ref) : undefined;
  if (!f || f.userId !== live.user.id) return err(404, 'no_login', tr`그 MCP 로그인이 없습니다`);
  const r = extendFamily(f.id, new Date(now));
  if (!r.ok) {
    if (r.reason === 'at_cap')
      return err(409, 'at_cap', tr`상한(${localHm(Date.parse(f.absoluteAt))})에 닿아 더 늘릴 수 없습니다 — 그 뒤엔 그 기기에서 /mcp 로 다시 로그인합니다`);
    return err(409, 'already_ended', tr`이미 끝난 로그인입니다 — 그 기기에서 /mcp 로 다시 로그인합니다`);
  }
  note(live, req, 'oauth_extended', `${f.id} until=${r.endsAt}${r.atCap ? ' cap' : ''}`, now);
  notifyAuthChanged();
  return { status: 200, body: { ok: true, id: f.id, endsAt: r.endsAt, capAt: f.absoluteAt, atCap: r.atCap } };
}

/**
 * POST /auth/script-tokens/:ref/revoke — 스크립트 토큰 하나 회수(2a-2 ⑥ · 설계 11 절) + 그 토큰으로 묶인 세션 닫기 · 가족(그 머신의
 * MCP 로그인)은 그대로(설계 16 절 ⑯ — 그 토큰 세션이 받은 파일 주소는 5분 만료까지) · 세션 + CSRF + step_up(관문).
 */
export function revokeScriptTokenRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const t = /^st_[0-9a-f]{16}$/.test(ref) ? scriptTokenById(ref) : undefined;
  if (!t || getFamily(t.familyId)?.userId !== live.user.id) return err(404, 'no_script_token', tr`그 스크립트 토큰이 없습니다`);
  if (!revokeScriptToken(ref, 'revoked', new Date(now))) return err(409, 'already_ended', tr`이미 끝난 스크립트 토큰입니다`);
  const closed = closeAuthSessions({ scriptTokenId: ref }, 'revoked');
  note(live, req, 'script_token_revoked', `${ref} sessions=${closed}`, now);
  notifyAuthChanged();
  return { status: 200, body: { ok: true, revoked: ref, closedSessions: closed } };
}

function ownToken(live: LiveSession, ref: string) {
  return /^dvt_[0-9a-f]{12}$/.test(ref) ? deviceTokensOf(live.user.id).find((d) => d.id === ref) : undefined;
}

/** POST /auth/device-tokens/:ref/extend — 끝 = 지금 + 30일(끝난 것도 되살린다 · 회수된 것은 안 된다) */
export function extendDeviceTokenRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!ownToken(live, ref)) return err(404, 'no_device_token', tr`그 기기 토큰이 없습니다(회수됐거나 다른 계정)`);
  const row = extendDeviceToken(ref, new Date(now));
  if (!row) return err(409, 'not_extended', tr`연장하지 못했습니다(그사이 회수됨)`);
  note(live, req, 'device_token_extended', `${ref} until=${row.expiresAt}`, now);
  notifyAuthChanged();
  return { status: 200, body: { ok: true, id: ref, expiresAt: row.expiresAt } };
}

/** POST /auth/device-tokens/:ref/revoke — 회수 + 그 머신의 MCP 세션 · 스트림 닫기 */
export function revokeDeviceTokenRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!ownToken(live, ref)) return err(404, 'no_device_token', tr`그 기기 토큰이 없습니다(회수됐거나 다른 계정)`);
  if (!revokeDeviceToken(ref, 'revoked', new Date(now))) return err(409, 'already_revoked', tr`이미 회수됐습니다`);
  const closed = closeAuthSessions({ deviceTokenId: ref }, 'revoked');
  note(live, req, 'device_token_revoked', `${ref} sessions=${closed}`, now);
  notifyAuthChanged();
  return { status: 200, body: { ok: true, revoked: ref, closedSessions: closed } };
}

/** POST /auth/devices/:ref/revoke — ref = 해시 앞 8자 · 그 사람의 승인된 브라우저 · 이 브라우저면 쿠키도 지운다 */
export function revokeBrowserRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!/^[0-9a-f]{8}$/.test(ref)) return err(400, 'bad_ref', tr`브라우저 이름(8자)이 아닙니다`);
  const hits = devicesOf(live.user.id).filter((d) => d.id.startsWith(ref));
  if (hits.length !== 1) return err(404, 'no_device', tr`그 승인된 브라우저가 없습니다`);
  const d = hits[0];
  if (!revokeDevice(d.id, 'revoked', new Date(now))) return err(409, 'already_revoked', tr`이미 회수됐습니다`);
  const cookie = parseCookies(req.headers.cookie)[DEVICE_COOKIE];
  const self = typeof cookie === 'string' && secretHash(cookie) === d.id;
  note(live, req, 'device_revoked', `${ref}${self ? ' self' : ''}`, now);
  notifyAuthChanged();
  return {
    status: 200,
    ...(self ? { setCookie: `${DEVICE_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0` } : {}),
    body: { ok: true, revoked: ref, self },
  };
}

/** 허용 · 거절 공통 — 승인된 기기 · decision 꼴. 통과면 { live, allow, number } */
function decisionOf(req: Req, body: unknown, mode: LoginMode, now: number): { live: LiveSession; allow: boolean; number: unknown } | AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!liveDevice(parseCookies(req.headers.cookie)[DEVICE_COOKIE], live.user.id, new Date(now)))
    return err(403, 'device_required', tr`이 브라우저는 승인된 기기가 아닙니다 — 이미 승인된 브라우저(MCP 로그인 승인 화면을 거친 것)의 대시보드에서 허용하세요`);
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (b.decision !== 'allow' && b.decision !== 'deny') return err(400, 'bad_decision', tr`decision 은 allow 또는 deny 입니다`);
  return { live, allow: b.decision === 'allow', number: b.number };
}

/** POST /auth/pairings/:id — { number, decision } · 승인된 기기에서만 · 틀린 번호 = 그 요청 끝(P8) · 토큰은 그 머신이 받아 갈 때 만든다 */
export function decidePairingRequest(req: Req, id: string, body: unknown, mode: LoginMode, now = Date.now()): AuthReply {
  const d = decisionOf(req, body, mode, now);
  if (isReply(d)) return d;
  if (!/^pr_[0-9a-f]{16}$/.test(id)) return err(404, 'no_request', tr`그 짝짓기 요청이 없습니다(끝났거나 시간이 지났습니다)`);
  const r = decidePairing(id, { number: d.number, allow: d.allow, userId: d.live.user.id, bySessionRef: sessionRef(d.live.session.id) }, now);
  if (r === 'not_found') return err(404, 'no_request', tr`그 짝짓기 요청이 없습니다(끝났거나 시간이 지났습니다)`);
  if (r === 'decided') return err(409, 'decided', tr`이미 정해진 요청입니다`);
  note(d.live, req, r === 'approved' ? 'pair_approved' : r === 'wrong_number' ? 'pair_wrong_number' : 'pair_denied', id, now);
  if (r === 'wrong_number') return err(409, 'wrong_number', tr`번호가 맞지 않아 그 요청을 끝냈습니다 — 그 머신에서 처음부터 다시 하게 하세요`);
  return { status: 200, body: { ok: true, result: r } };
}

/** POST /auth/approvals/:id — { number, decision: allow | deny } · 승인된 기기에서만(새 브라우저가 제 요청을 스스로 허용하지 못하게) */
export function decideApprovalRequest(req: Req, id: string, body: unknown, mode: LoginMode, now = Date.now()): AuthReply {
  const d = decisionOf(req, body, mode, now);
  if (isReply(d)) return d;
  const live = d.live;
  if (!/^br_[0-9a-f]{16}$/.test(id)) return err(404, 'no_request', tr`그 요청이 없습니다(끝났거나 시간이 지났습니다)`);
  const r = decideBrowserRequest(id, { number: d.number, allow: d.allow, userId: live.user.id, bySessionRef: sessionRef(live.session.id) }, now);
  if (r === 'not_found' || r === 'not_yours') return err(404, 'no_request', tr`그 요청이 없습니다(끝났거나 시간이 지났습니다)`);
  if (r === 'decided') return err(409, 'decided', tr`이미 정해진 요청입니다`);
  note(live, req, r === 'approved' ? 'browser_approved' : r === 'wrong_number' ? 'browser_wrong_number' : 'browser_denied', id, now);
  if (r === 'wrong_number') return err(409, 'wrong_number', tr`번호가 맞지 않아 그 요청을 끝냈습니다 — 새 브라우저에서 처음부터 다시 하게 하세요`);
  return { status: 200, body: { ok: true, result: r } };
}

/**
 * POST /auth/notices/:id/ack — 경고판 확인(2a-2 ⑤ · 설계 10 · 11 절) · 세션 + CSRF(관문) · TOTP 다시는 안 묻는다(되돌릴 게 없는 기록).
 * 확인 = 누가(대시보드 세션 id 앞 12자) · 언제 + auth_events notice_acked · 그 알림은 더 안 싣는다 · 풀렸거나 이미 확인했으면 409.
 */
export function ackNoticeRequest(req: Req, id: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!/^ntc_[0-9a-f]{12}$/.test(id)) return err(404, 'no_notice', tr`그 알림이 없습니다`);
  const r = ackNotice(id, sessionRef(live.session.id), new Date(now));
  if (!r.ok) return r.reason === 'not_found' ? err(404, 'no_notice', tr`그 알림이 없습니다`) : err(409, 'already_closed', tr`이미 풀렸거나 확인한 알림입니다`);
  note(live, req, 'notice_acked', `${id} kind=${r.notice.kind}`, now);
  return { status: 200, body: { ok: true, id, ackedAt: r.notice.ackedAt } };
}
