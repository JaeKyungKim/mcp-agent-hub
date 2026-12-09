// 로그인 기본값(10-30 R3 · docs/DESIGN-hub-auth.md 0-3 "1단계 잠그기") · 요청 하나의 세션 해석(한 번만).
//
//  off            = 받는 주소가 루프백(HUB_HOST 기본 127.0.0.1) — 같은 PC 의 프로그램은 hub.db 를 직접 읽는다 → 로그인 끔(지금과 같다)
//  https_required = LAN 에 열었는데 평문 — `__Host-` · Secure 쿠키가 안 된다 → 로그인 대신 "HTTPS 를 켜라"
//  session        = LAN + HTTPS — 계정이 생기는 순간 사람용 REST · 대시보드가 로그인 세션 필수(D3)
// 기동 때 정해지고 프로세스 수명 동안 고정(받는 주소 · 인증서는 기동 때만 읽는다).
import { isLoopbackHost } from '../util/bind-host';
import { requesterAddress } from './hub-pc';
import { BACKGROUND_HEADER, liveSession, parseCookies, SESSION_COOKIE, type LiveSession } from './web-session';

export type LoginMode = 'off' | 'https_required' | 'session';

export function loginMode(o: { tls: boolean; bindHost: string }): LoginMode {
  if (isLoopbackHost(o.bindHost)) return 'off';
  return o.tls ? 'session' : 'https_required';
}

/**
 * A LAN hub without HTTPS that has accounts: logging in cannot work there (cookies and tokens would travel in clear), so every door
 * refuses until certificates are back — the REST gate (gate.ts), /mcp (mcp-gate.ts), shell writes (shell-auth.ts) and reads
 * (read-auth.ts) all ask this one question. Before, only the REST gate closed, so a hub that lost its certificates looked locked in the
 * dashboard while /mcp stayed open (audit #3780 M7). The caller reads the account count (and answers 503 when it cannot).
 */
export const closedForHttps = (mode: LoginMode, accounts: number): boolean => mode === 'https_required' && accounts > 0;

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
  url?: string;
};

const resolved = new WeakMap<object, LiveSession | null>();

/** 사람 동작이 아닌 요청 — 대시보드가 단 배경 머리 · 대시보드 이벤트 스트림 열기(EventSource 는 머리를 못 단다 · 다시 열기도 저절로).
 *  판정(회수 · 만료 · 유휴)은 같고 마지막 사용만 안 고친다(11-03 H3 · docs/DESIGN-auth-2a.md 9-2 절 원칙 ②). */
export function isBackgroundRequest(req: Req): boolean {
  return req.headers[BACKGROUND_HEADER] === '1' || (req.url ?? '').split('?')[0] === '/sse/monitor';
}

/** 이 요청의 살아 있는 세션(쿠키) — 요청마다 한 번만 DB 를 본다(관문 훅 · 라우트 · 열람 기록이 같이 쓴다) */
export function sessionOf(req: Req): LiveSession | null {
  if (resolved.has(req)) return resolved.get(req) ?? null;
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const live = liveSession(token, new Date(), { touch: !isBackgroundRequest(req) });
  resolved.set(req, live);
  return live;
}

/** 세션을 바꾼 뒤(로그아웃 · TOTP 다시) 같은 요청 안에서 다시 읽게 */
export function forgetSessionOf(req: Req): void {
  resolved.delete(req);
}

export const reqIp = (req: Req): string => requesterAddress(req);
export const reqUa = (req: Req): string | null => {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 200) : null;
};
