// 2a-1 ④ /mcp 고르는 문(docs/DESIGN-auth-2a-1.md 6 절) — 4000 의 POST · GET · DELETE /mcp 가 맨 먼저 부른다(src/index.ts).
//
// Plain-HTTP LAN hub with accounts (https_required + accounts ≥ 1): every request is refused with 401 https_required — the same
// verdict as the REST gate (mode.ts closedForHttps · audit #3780 M7). Loopback-only hubs (off) have no door.
// 판정(로그인 모드 session = LAN + HTTPS):
//   Authorization 있음 → Bearer 만 · OAuth access(hubat_) · 기기 토큰(hubdev_ · 묶인 IP) · 스크립트 토큰(hubst_ · 2a-2 ② · 가족과 함께 끝 ·
//                         받아 간 주소 밖이면 기록 + 경고만) · 운영 토큰(허브 PC 직접만) 중 하나로 해석 —
//                         맞으면 통과 · **틀리면 401**(⛔ 틀린 키를 무인증으로 내리지 않는다 — principal.ts 머리 규칙 · invalid ≠ absent ·
//                         끝난 로그인의 GET 스트림만 403 — 아래 11-14)
//   없음 + X-Hub-Auth: oauth → 401 + WWW-Authenticate: Bearer resource_metadata="…"(토큰이 없을 땐 error 코드를 안 싣는다 — RFC 6750 3.1)
//   둘 다 없음 → **401**(2a-3 강제 · 리포트 #2484 · 11-17 소유자 "11-20 으로 진행") — 머리는 바로 위와 바이트까지 같다(Claude Code · mcp-remote 가 같은 길로
//                로그인을 연다) · 본문 = 할 일(login-guide.ts · 직접 짠 스크립트가 찍는다) · 막힌 연결은 경고판 알림으로(blocked-notice.ts) ·
//                **계정 0개 허브는 통과**(D3 결 · Q1 — 새로 깐 허브는 첫 등록 전까지 지금과 같다 · mcp_auth_daily 에 none) · 옛 판(2a-1 ~ 2a-2) = 통과 + none 기록
// 확실할 때만 401(I2 · I3): 해석 중 예외(DB) = 503 + Retry-After(클라이언트가 다시 시도) · 기동은 DB 를 연 뒤 listen(index.ts 가 ./db 를 머리에서 싣는다).
// 세션 묶기: initialize 때의 신원(boundOf)을 세션 칸에 · 그 뒤 요청은 **매번 다시 해석**하고 묶인 것과 다르면 그 세션은 없는 것으로(404 —
//   클라이언트가 지금 신원으로 다시 initialize) · 회수가 다음 요청에 듣는다(캐시 0).
// 회수 · 가족 끝 → 그 세션들을 닫는다(I8 · 원칙 ①): closeAuthSessions — index.ts 가 닫는 함수를 걸어 둔다(provider onFamilyEnded · ⑤ REST 회수).
// 스트림 수명 ≤ access(원칙 ①): OAuth 로 연 GET 스트림은 그 access 끝에 허브가 닫는다(streamDeadlineMs) — 기기 · 운영 토큰은 회수 때만.
// 끝난 로그인의 GET = 403(401 아님 · 11-14 · 까닭 = ENDED_STREAM 머리 글): GET 은 사람이 부른 것이 아니라 SDK 가 저절로 다시 붙는 스트림이다 —
//   401 이면 그 자리에서 브라우저 승인이 열리는데 데스크톱 앱 다리(mcp-remote 0.16.5)는 그때 돌아올 자리를 안 연다(허용해도 연결 거부).
// ⛔ 토큰 원문을 로그 · 기록 · 응답에 싣지 않는다 · 응답 머리(WWW-Authenticate)는 ASCII 만.
import type { Request, Response } from 'express';
import { clientIpOf } from '../util/client-ip';
import { errorMessage, log } from '../util/log';
import { EV } from '../util/log-events';
import { hubPcDirect } from './hub-pc';
import { bearerOf } from './bearer';
import { closedForHttps, reqUa, type LoginMode } from './mode';
import { opsTokenOk } from './ops-token';
import { accountCount, recordAuthEvent } from './users';
import { httpsRequiredBody, mcpLoginRequiredBody } from './login-guide';
import { blockedClientOf, noteBlockedConnection } from './blocked-notice';
import { verifyDeviceToken } from './oauth/devices';
import { verifyScriptToken } from './oauth/script-tokens';
import { hasShape, PREFIX } from './oauth/secret';
import { familyEndsAt, verifyAccess, type AuthKind } from './oauth/store';
import { noteScriptOtherIp } from './script-warn';
import { deviceLabel, noticeText, raiseNotice } from './notices';
import { tr } from '../i18n';

/** 로그인을 시작하라는 신호 머리 — 설정 스크립트 --oauth 가 user 범위 MCP 항목에 넣는다(⑦) */
export const AUTH_START_HEADER = 'x-hub-auth';

export type McpAuth =
  | { kind: 'none' }
  | { kind: 'oauth'; familyId: string; userId: string; clientId: string; expiresAt: number }
  | { kind: 'device'; tokenId: string; userId: string; name: string }
  /** 2a-2 ② 스크립트 토큰 — 그 가족의 사람 · 클라이언트 · 끝(= 가족 끝) · 받아 간 주소(다른 주소 경고용) */
  | { kind: 'script'; tokenId: string; familyId: string; userId: string; clientId: string; endsAt: number; issuedIp: string | null }
  | { kind: 'ops' };

const NONE: McpAuth = { kind: 'none' };

export type GateVerdict =
  | { ok: true; auth: McpAuth }
  /** headless = 머리도 토큰도 없이 온 요청(2a-3) — 본문에 할 일 · 막힌 연결 알림 거리 */
  | { ok: false; status: 401; reason: string; invalidToken: boolean; otherIp?: { tokenId: string; boundIp: string }; headless?: true; httpsRequired?: true }
  /** 끝난 로그인의 GET 스트림(11-14 · ENDED_STREAM) — 자격은 알아보지만 이 스트림은 다시 열지 않는다(로그인은 다음 요청이 연다) */
  | { ok: false; status: 403; reason: string }
  | { ok: false; status: 503; reason: string; message: string };

/** method 가 없으면(판정 표 시험) GET 이 아닌 것으로 — 401 그대로 */
type Req = Pick<Request, 'headers' | 'socket'> & { method?: string };

/**
 * 끝난 로그인(가족 끝 — 쉬어서 · 상한 · 회수 · 재사용 · 다시 정하기)의 access 로 온 **GET**(서버→클라이언트 스트림) = 403 + 이 글(11-14).
 * 까닭(11-13 06:18 · 11-14 08:55 허브 PC 데스크톱 앱 · 격리 재현 test/auth-client/e2e-k6.ts ⑨): 쉬어서 끝나는 순간 허브가 그 access 끝에
 *   GET 스트림을 닫으면(원칙 ①) SDK 가 저절로 다시 붙는다 → 401 이면 SDK 의 auth() 가 refresh(거절) 뒤 브라우저 승인을 연다. 그런데
 *   mcp-remote 0.16.5 는 돌아올 자리(127.0.0.1:<포트>)를 기동 때와 **POST 401**(툴 호출 → reauthorize) 때만 연다 — 쉬는 중에 저절로 뜬
 *   그 탭은 [허용]해도 연결 거부(코드는 60초 뒤 버려짐 · 새 로그인 0). 403 이면 SDK 는 스트림만 접고(두 번 해 보고 멈춤) 브라우저를 안 연다 →
 *   다음 툴 호출(POST)이 401 → mcp-remote 가 돌아올 자리를 열고 승인 탭을 띄운다(그 탭으로 허용하면 된다).
 * 그대로 401 인 것: POST · DELETE(사람의 요청 — 로그인을 여는 자리) · access 만 끝남(가족 산 — SDK 가 refresh 로 곧바로 잇는다) ·
 *   토큰 없음(login_required — mcp-remote 기동 탐지가 GET 401 을 본다) · 모르는 토큰.
 * WWW-Authenticate 는 싣지 않는다(insufficient_scope 가 아니면 SDK 는 403 에 인증을 시작하지 않는다 · 늘 글이 있는 거절 — 무인증으로 안 내린다).
 */
export const ENDED_STREAM = {
  error: 'login_ended',
  // 글은 읽는 순간의 언어(getter · tr — 다국어 2단계 · 허브 언어)
  get error_description() {
    return tr`이 MCP 로그인은 끝났습니다 — 이 스트림은 다시 열지 않습니다. 다음 툴 호출이 로그인을 다시 엽니다(Claude Code = /mcp · 데스크톱 앱 = 허브 툴을 한 번 부르면 승인 화면).`;
  },
} as const;

/** 판정만(부수 효과 = 기기 토큰 · 가족의 마지막 사용 칸뿐) — 응답 · 로그는 gateMcp */
export function mcpGateVerdict(req: Req, mode: LoginMode, now = new Date()): GateVerdict {
  if (mode === 'off') return { ok: true, auth: NONE };
  if (mode === 'https_required') {
    // Closed for HTTPS (mode.ts closedForHttps) — no token is honoured over plain HTTP; a hub without accounts stays open as before.
    try {
      if (!closedForHttps(mode, accountCount())) return { ok: true, auth: NONE };
    } catch (e) {
      return { ok: false, status: 503, reason: 'auth_unavailable', message: errorMessage(e) };
    }
    return { ok: false, status: 401, reason: 'https_required', invalidToken: false, httpsRequired: true };
  }
  const raw = req.headers.authorization;
  if (raw !== undefined) {
    const token = bearerOf(raw);
    if (token === null) return { ok: false, status: 401, reason: 'not_bearer', invalidToken: true };
    try {
      if (hasShape(token, PREFIX.access)) {
        const v = verifyAccess(token, now);
        if (!v.ok && v.reason === 'family_ended' && req.method === 'GET') return { ok: false, status: 403, reason: 'oauth_family_ended' };
        if (!v.ok) return { ok: false, status: 401, reason: `oauth_${v.reason}`, invalidToken: true };
        return { ok: true, auth: { kind: 'oauth', familyId: v.family.id, userId: v.family.userId, clientId: v.family.clientId, expiresAt: Date.parse(v.expiresAt) } };
      }
      if (hasShape(token, PREFIX.device)) {
        const d = verifyDeviceToken(token, clientIpOf(req), now);
        if (d.ok) return { ok: true, auth: { kind: 'device', tokenId: d.row.id, userId: d.row.userId, name: d.row.name } };
        return {
          ok: false,
          status: 401,
          reason: `device_${d.reason}`,
          invalidToken: true,
          ...(d.reason === 'other_ip' && d.row ? { otherIp: { tokenId: d.row.id, boundIp: d.row.boundIp } } : {}),
        };
      }
      if (hasShape(token, PREFIX.script)) {
        const s = verifyScriptToken(token, clientIpOf(req), now);
        if (!s.ok) return { ok: false, status: 401, reason: `script_${s.reason}`, invalidToken: true };
        return {
          ok: true,
          auth: {
            kind: 'script',
            tokenId: s.row.id,
            familyId: s.family.id,
            userId: s.family.userId,
            clientId: s.family.clientId,
            endsAt: Date.parse(familyEndsAt(s.family)),
            issuedIp: s.row.issuedIp,
          },
        };
      }
      if (hubPcDirect(req) && opsTokenOk(token)) return { ok: true, auth: { kind: 'ops' } };
      return { ok: false, status: 401, reason: 'unknown_token', invalidToken: true };
    } catch (e) {
      return { ok: false, status: 503, reason: 'auth_unavailable', message: errorMessage(e) };
    }
  }
  const start = req.headers[AUTH_START_HEADER];
  if (typeof start === 'string' && start.trim().toLowerCase() === 'oauth') return { ok: false, status: 401, reason: 'login_required', invalidToken: false };
  // 2a-3 강제 — 계정 0개 허브만 지금과 같다(D3 · Q1). 계정 수를 못 읽으면(DB) 503(확실할 때만 401 — I2 · I3)
  try {
    if (accountCount() === 0) return { ok: true, auth: NONE };
  } catch (e) {
    return { ok: false, status: 503, reason: 'auth_unavailable', message: errorMessage(e) };
  }
  return { ok: false, status: 401, reason: 'no_login', invalidToken: false, headless: true };
}

/** WWW-Authenticate — 토큰이 없으면 error 코드 없이(RFC 6750 3.1) · 있으면 invalid_token · 둘 다 보호 자원 메타 주소(RFC 9728) */
export function wwwAuthenticate(origin: string | null, invalidToken: boolean): string {
  const parts: string[] = [];
  if (invalidToken) parts.push('error="invalid_token"', 'error_description="token is not valid for this hub"');
  if (origin) parts.push(`resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`);
  return parts.length ? `Bearer ${parts.join(', ')}` : 'Bearer';
}

/**
 * 문 — 통과면 그 신원 · 아니면 응답을 쓰고 null. origin = 이 요청이 온 원점(https://<Host> · Host 꼴이 아니면 null).
 * ⛔ 401 은 확실할 때만 — 판정 중 예외는 503(Retry-After) · error 로그.
 */
export function gateMcp(req: Request, res: Response, mode: LoginMode, origin: string | null, now = new Date()): McpAuth | null {
  const v = mcpGateVerdict(req, mode, now);
  if (v.ok) {
    // 스크립트 토큰을 받아 간 주소 밖에서 쓰면 기록 + 경고(막지 않는다 — S4 · 같은 토큰 · 주소는 한 번)
    if (v.auth.kind === 'script')
      noteScriptOtherIp({ tokenId: v.auth.tokenId, issuedIp: v.auth.issuedIp, clientId: v.auth.clientId }, clientIpOf(req), reqUa(req), now);
    return v.auth;
  }
  const ip = clientIpOf(req);
  if (v.status === 503) {
    log(EV.auth.mcpGateFailed, { ip, method: req.method, message: v.message });
    res.status(503).set('retry-after', '5').json({ jsonrpc: '2.0', error: { code: -32000, message: tr`허브가 인증을 잠시 확인하지 못했습니다 — 곧 다시 시도하세요` }, id: null });
    return null;
  }
  log(EV.auth.mcpRejected, { status: v.status, reason: v.reason, method: req.method, ip }, { group: ip });
  if (v.status === 403) {
    res.status(403).json(ENDED_STREAM);
    return null;
  }
  if (v.httpsRequired) {
    // No resource metadata: there is no login to start over plain HTTP (a client would only loop on an OAuth flow that cannot finish).
    const b = httpsRequiredBody();
    res.status(401).set('www-authenticate', 'Bearer').json({ error: b.error, error_description: b.message });
    return null;
  }
  if (v.otherIp) {
    recordAuthEvent({ kind: 'device_token_other_ip', ip, ua: reqUa(req), detail: `${v.otherIp.tokenId} bound=${v.otherIp.boundIp}` }, now);
    log(EV.auth.deviceTokenOtherIp, { token: v.otherIp.tokenId, bound: v.otherIp.boundIp, ip });
    // 경고판 · 에이전트 경유 알림(2a-2 ⑤) — 대상 = 그 기기 토큰 · 열린 것 하나(같은 토큰의 되풀이 401 은 행을 안 늘린다)
    const tok = v.otherIp.tokenId;
    raiseNotice({ kind: 'other_ip', target: { kind: 'device', ref: tok }, text: noticeText.deviceOtherIp(deviceLabel(tok), v.otherIp.boundIp, ip) }, now);
  }
  // 2a-3 ④ 막힌 연결 알림 — 머리도 토큰도 없이 온 것만((주소 · 클라이언트) 하루 첫 번 · 메모리에서 먼저 거른다 · blocked-notice.ts)
  if (v.headless) noteBlockedConnection({ ip, client: blockedClientOf(req.body, req.headers['user-agent']) }, now);
  res
    .status(401)
    .set('www-authenticate', wwwAuthenticate(origin, v.invalidToken))
    .json(
      v.invalidToken
        ? { error: 'invalid_token', error_description: tr`이 허브에 맞는 토큰이 아닙니다(끝났거나 회수됐거나 다른 주소) — Claude Code 에서 /mcp 로 다시 로그인하세요` }
        : v.headless
          ? mcpLoginRequiredBody(origin)
          : { error: 'login_required', error_description: tr`이 머신은 MCP 로그인을 하기로 했습니다 — Claude Code 에서 /mcp → 로그인` },
    );
  return null;
}

// ── 세션 묶기 ──────────────────────────────────────────────────

/** 세션 칸에 두는 신원 — 갈래 + 그 가족 · 기기 토큰(OAuth 는 access 가 바뀌어도 가족이 같으면 같은 신원) ·
 *  스크립트 토큰은 그 토큰(새로 받으면 다른 신원 → 404 → 다시 initialize) + 가족(가족 끝에 같이 닫는다) */
export interface BoundAuth {
  kind: AuthKind;
  ref: string | null;
  family?: string;
}

export function boundOf(a: McpAuth): BoundAuth {
  if (a.kind === 'oauth') return { kind: 'oauth', ref: a.familyId };
  if (a.kind === 'device') return { kind: 'device', ref: a.tokenId };
  if (a.kind === 'script') return { kind: 'script', ref: a.tokenId, family: a.familyId };
  return { kind: a.kind, ref: null };
}

/** 이 요청의 신원이 세션이 묶인 것과 다른가 — 다르면 그 세션은 이 요청에 없는 것(404 · 다시 initialize) */
export function bindingMismatch(bound: BoundAuth, now: McpAuth): boolean {
  const b = boundOf(now);
  return b.kind !== bound.kind || b.ref !== bound.ref;
}

export interface AuthMatch {
  /** 그 가족의 OAuth 세션과 그 가족의 스크립트 토큰 세션 */
  familyId?: string;
  deviceTokenId?: string;
  /** 그 스크립트 토큰의 세션(회수 · 새로 받아 옛것이 됨) */
  scriptTokenId?: string;
}

/** 그 가족 · 기기 토큰 · 스크립트 토큰으로 묶인 세션들 */
export function sessionsMatching(metas: Record<string, { auth?: BoundAuth }>, match: AuthMatch): string[] {
  return Object.entries(metas)
    .filter(([, m]) =>
      m.auth !== undefined &&
      ((match.familyId !== undefined && m.auth.kind === 'oauth' && m.auth.ref === match.familyId) ||
        (match.familyId !== undefined && m.auth.kind === 'script' && m.auth.family === match.familyId) ||
        (match.scriptTokenId !== undefined && m.auth.kind === 'script' && m.auth.ref === match.scriptTokenId) ||
        (match.deviceTokenId !== undefined && m.auth.kind === 'device' && m.auth.ref === match.deviceTokenId)),
    )
    .map(([sid]) => sid);
}

/** 이 스트림을 허브가 닫을 때까지(ms) — OAuth = access 끝까지 · 스크립트 토큰 = 가족 끝까지(원칙 ① — access 가 없다) · 그 밖은 null(회수 때만) */
export function streamDeadlineMs(a: McpAuth, now = Date.now()): number | null {
  if (a.kind === 'oauth') return Math.max(0, a.expiresAt - now);
  if (a.kind === 'script') return Math.max(0, a.endsAt - now);
  return null;
}

// ── 회수 → 세션 닫기(index.ts 가 닫는 함수를 건다) ──────────────

type Closer = (match: AuthMatch, reason: string) => number;
let closer: Closer | null = null;

export function setAuthSessionCloser(fn: Closer | null): void {
  closer = fn;
}

/** 그 가족 · 기기 토큰의 MCP 세션 · 스트림을 닫는다 — 닫은 수(허브가 없거나 MCP 쪽이 아직 안 떴으면 0) */
export function closeAuthSessions(match: AuthMatch, reason: string): number {
  return closer ? closer(match, reason) : 0;
}
