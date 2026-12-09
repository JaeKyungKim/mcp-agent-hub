// 로그인 · 로그아웃 · 나 · TOTP 다시 · 세션 목록 · 회수 — `/auth/*` 의 몸통(1단계 ⑥ · F1 · F2 · C2 · docs/DESIGN-hub-auth.md 0-3).
//
// 로그인 = ID + 비밀번호 + TOTP 6자리 한 번에(F1 · D2 — 1단계 웹은 이것만 · 새 머신 승인은 2a). 틀리면 **어느 것이 틀렸는지 말하지 않는다**
// (ID 가 있나 없나도 — 없는 ID 도 같은 시간이 걸리게 가짜 해시로 비교한다). 실패가 이어지면 그 주소를 늦춘다(src/auth/slowdown.ts ·
// 허브 PC 직접은 면제). 같은 30초 칸의 숫자는 두 번 안 받는다(로그인 · TOTP 다시가 같은 칸을 쓴다).
// 응답 꼴: 성공 = 200 JSON(+ 세션 쿠키) · 거절 = JSON { error, message } — 대시보드 공통 401 처리는 /auth/login 을 빼고 401 을 로그인 화면으로 보낸다.
// ⛔ 비밀(비밀번호 · 숫자 · 쿠키 · CSRF)은 로그 · 기록에 싣지 않는다 — 사유 · 주소 · 세션 앞 12자만.
import { hashPassword, verifyPassword } from './password';
import { verifyTotp } from './totp';
import { open, totpAad, BoxError } from './secret-box';
import { authSlowdown } from './slowdown';
import { hubPcDirect } from './hub-pc';
import { accountCount, acceptTotpStep, recordAuthEvent, userByLogin, type HubUser } from './users';
import {
  activeSessions,
  clearSessionCookie,
  createSession,
  csrfFor,
  markStepUp,
  revokeSession,
  sessionCookie,
  sessionIdleEndsAt,
  sessionRef,
  stepUpFresh,
  STEP_UP_MS,
  type LiveSession,
} from './web-session';
import { sessionOf, forgetSessionOf, reqIp, reqUa, type LoginMode } from './mode';
import { SETUP_URL } from './setup';
import { log } from '../util/log';
import type { PageLang } from '../util/accept-language';
import { EV } from '../util/log-events';
import { TLS_CMD } from '../util/tls-command';

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

export interface AuthReply {
  status: number;
  body: Record<string, unknown>;
  setCookie?: string;
  headers?: Record<string, string>;
  /** 로그인이 만든 세션 id — 안에서만(승인 화면이 "이 진행에서 6자리를 받았다"를 적는다 · 응답에 안 싣는다) */
  sessionId?: string;
}

const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): AuthReply => ({
  status,
  body: { error, message, ...extra },
});

/** 거절 글(message) — ko = 정본(대시보드 REST 응답 그대로) · en = MCP 로그인 승인 화면(4000)을 영어로 열었을 때만(다국어 1단계 ·
 *  REST 응답의 언어는 2단계). 오류 code 는 언어와 무관하다. */
const LOGIN_KO = {
  off: '이 허브는 이 PC 안에서만 받습니다(HUB_HOST 루프백) — 사람 로그인을 쓰지 않습니다',
  httpsRequired: `다른 PC 에 열린 허브는 HTTPS 에서만 로그인할 수 있습니다 — 허브 PC 에서 ${TLS_CMD.cmd} 로 인증서를 만들고 허브를 다시 띄우세요`,
  slowed: (waitS: number) => `실패가 이어져 잠시 늦춥니다 — ${waitS}초 뒤에 다시 하세요`,
  busy: '같은 주소의 다른 로그인을 아직 확인하고 있습니다 — 1초 뒤에 다시 하세요',
  noAccount: () => `계정이 아직 없습니다 — 서버 PC 의 브라우저에서 ${SETUP_URL} 을 열어 등록하세요`,
  invalid: 'ID · 비밀번호 · 6자리 중 맞지 않는 것이 있습니다',
  resetPending: () => `이 계정은 다시 정하기 상태입니다 — 서버 PC 의 브라우저에서 ${SETUP_URL} 로 새로 정하세요`,
  loginRequired: '로그인이 필요합니다',
  badCode: '6자리가 맞지 않습니다 — 인증 앱에 지금 뜬 숫자를 넣으세요',
  box: (e: BoxError) => e.message,
};
const LOGIN_TEXT: Record<PageLang, typeof LOGIN_KO> = {
  ko: LOGIN_KO,
  en: {
    off: 'This hub only accepts connections from this PC (HUB_HOST loopback) — human sign-in is not used',
    httpsRequired: `A hub open to other PCs only allows sign-in over HTTPS — on the hub PC, create a certificate with ${TLS_CMD.cmd} and restart the hub`,
    slowed: (waitS) => `Too many failures, so sign-in is slowed down — try again in ${waitS} s`,
    busy: 'Another sign-in from this address is still being checked — try again in 1 s',
    noAccount: () => `No account yet — open ${SETUP_URL} in the browser on the server PC to register`,
    invalid: 'The ID, password or 6-digit code is incorrect',
    resetPending: () => `This account is being reset — set it up again at ${SETUP_URL} in the browser on the server PC`,
    loginRequired: 'Sign-in required',
    badCode: 'The 6-digit code is incorrect — enter the number the authenticator app shows now',
    box: (e) =>
      e.code === 'box_key_missing'
        ? 'The TOTP box key is missing (key folder) — register TOTP again with a reset'
        : 'The TOTP box cannot be opened (different key or damaged box) — register TOTP again with a reset',
  },
};

/** 로그인 모드가 session 이 아니면 그 안내(아니면 null) */
export function modeRefusal(mode: LoginMode, lang: PageLang = 'ko'): AuthReply | null {
  if (mode === 'off') return err(404, 'login_off', LOGIN_TEXT[lang].off);
  if (mode === 'https_required')
    return err(403, 'https_required', LOGIN_TEXT[lang].httpsRequired);
  return null;
}

let dummyHash: Promise<string> | null = null;
/** 없는 ID 도 같은 시간이 걸리게 — 맞을 일이 없는 가짜 해시(프로세스당 한 번 만든다) */
const dummy = () => (dummyHash ??= hashPassword(`no-such-user-${Math.random()}`));

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

/** 주소 늦춤 — 기다려야 하면 429 */
function slowedReply(req: Req, route: string, now: number, lang: PageLang = 'ko'): AuthReply | null {
  const ip = reqIp(req);
  const wait = authSlowdown.waitMs(ip, now, hubPcDirect(req));
  if (wait <= 0) return null;
  const waitS = Math.ceil(wait / 1000);
  log(EV.auth.slowed, { ip, waitS, route });
  return { ...err(429, 'slowed', LOGIN_TEXT[lang].slowed(waitS), { retryAfterS: waitS }), headers: { 'retry-after': String(waitS) } };
}

function failed(req: Req, reason: string, now: number, userId?: string): void {
  const ip = reqIp(req);
  const fails = authSlowdown.fail(ip, now, hubPcDirect(req));
  recordAuthEvent({ kind: 'login_fail', userId: userId ?? null, ip, ua: reqUa(req), detail: reason }, new Date(now));
  log(EV.auth.loginFailed, { ip, reason, fails });
}

/** TOTP 비밀을 꺼낸다 — 상자를 못 열면 503(허브 쪽 문제 · 늦춤에 안 센다) */
function totpSecret(user: HubUser, lang: PageLang = 'ko'): Buffer | AuthReply {
  try {
    return open(user.totpBox, totpAad(user.id));
  } catch (e) {
    if (!(e instanceof BoxError)) throw e;
    log(EV.auth.boxUnreadable, { code: e.code });
    return err(503, e.code, LOGIN_TEXT[lang].box(e));
  }
}

/** POST /auth/login — { login, password, code } · lang = 거절 글의 언어(REST = 한국어 · 승인 화면 = 그 화면의 언어) */
export async function loginRequest(req: Req, body: unknown, mode: LoginMode, now = Date.now(), lang: PageLang = 'ko'): Promise<AuthReply> {
  const T = LOGIN_TEXT[lang];
  const refused = modeRefusal(mode, lang);
  if (refused) return refused;
  if (accountCount() === 0) return err(409, 'no_account', T.noAccount(), { setupUrl: SETUP_URL });
  const slowed = slowedReply(req, 'POST /auth/login', now, lang);
  if (slowed) return slowed;
  // 같은 주소의 확인이 이미 도는 중이면 돌려보낸다(리포트 #2211 인증-2 · 11-14) — 비밀번호 해시(scrypt)는 비동기라 그 사이 온 시도는 위 늦춤을
  // 모두 지났다(실패는 해시 뒤에 센다 → 동시에 보낸 N 개가 늦춤 없이 N 번 확인). 한 주소 = 확인 하나 · 허브 PC 직접은 면제(늦춤과 같다).
  // 응답은 늦춤과 같은 꼴(429 slowed · retryAfterS · retry-after) — 대시보드 · 승인 화면이 같은 길로 받는다.
  const ip = reqIp(req);
  const exempt = hubPcDirect(req);
  if (!authSlowdown.begin(ip, exempt)) {
    log(EV.auth.loginBusy, { ip });
    return { ...err(429, 'slowed', T.busy, { retryAfterS: 1 }), headers: { 'retry-after': '1' } };
  }
  try {
    return await checkLogin(req, body, now, lang);
  } finally {
    authSlowdown.end(ip, exempt);
  }
}

/** loginRequest 의 몸통 — 주소마다 하나씩만 돈다(위 begin/end) */
async function checkLogin(req: Req, body: unknown, now: number, lang: PageLang): Promise<AuthReply> {
  const T = LOGIN_TEXT[lang];
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const login = str(b.login, 64);
  const password = str(b.password, 256);
  const code = str(b.code, 16);
  const generic = () => err(401, 'invalid_credentials', T.invalid);
  if (!login || !password || !code) {
    failed(req, 'missing_field', now);
    return generic();
  }
  const user = userByLogin(login);
  const pwOk = user ? await verifyPassword(password, user.passwordHash) : (await verifyPassword(password, await dummy()), false);
  if (!user || !pwOk) {
    failed(req, user ? 'bad_password' : 'unknown_login', now, user?.id);
    return generic();
  }
  if (user.state !== 'active') {
    failed(req, 'reset_pending', now, user.id);
    return err(403, 'reset_pending', T.resetPending(), { setupUrl: SETUP_URL });
  }
  const secret = totpSecret(user, lang);
  if (!Buffer.isBuffer(secret)) return secret;
  const step = verifyTotp(secret, code, now, user.totpLastStep);
  if (step === null || !acceptTotpStep(user.id, step)) {
    failed(req, 'bad_code', now, user.id);
    return generic();
  }
  authSlowdown.success(reqIp(req));
  const s = createSession(user.id, reqIp(req), reqUa(req), new Date(now));
  recordAuthEvent({ kind: 'login_ok', userId: user.id, sessionRef: sessionRef(s.id), ip: reqIp(req), ua: reqUa(req) }, new Date(now));
  // idleEndsAt · now = 머리줄 시계(11-07 F2 — /auth/me 와 같은 칸 · 대시보드가 로그인 뒤 다시 묻지 않게)
  const idleEndsAt = sessionIdleEndsAt({ lastUsedAt: new Date(now).toISOString() });
  return {
    status: 200,
    setCookie: sessionCookie(s.token),
    sessionId: s.id,
    body: { ok: true, login: user.login, csrf: s.csrf, expiresAt: s.expiresAt, idleEndsAt, now: new Date(now).toISOString() },
  };
}

/** 세션이 있어야 하는 경로 — 없으면 401 login_required */
function needSession(req: Req, mode: LoginMode, lang: PageLang = 'ko'): LiveSession | AuthReply {
  const refused = modeRefusal(mode, lang);
  if (refused) return refused;
  const live = sessionOf(req);
  return live ?? err(401, 'login_required', LOGIN_TEXT[lang].loginRequired);
}

const isReply = (x: unknown): x is AuthReply => !!x && typeof x === 'object' && 'status' in x && 'body' in x;

/** GET /auth/me — 세션 없이도 부른다(대시보드가 로그인 화면을 띄울지 정한다).
 *  11-07 F2: 쉬는 끝(idleEndsAt = 마지막 사용 + 1시간) · 허브 시각(now — 화면이 제 시계와의 차를 뺀다)을 같이 준다 → 머리줄의 흐르는 남은
 *  시간 = min(expiresAt, idleEndsAt) · 끝 5분 전 창. 배경 머리 없이 부르면 사람 동작으로 센다(= 화면의 [연장] · 마지막 사용을 고친다). */
export function meRequest(req: Req, mode: LoginMode, now = Date.now()): AuthReply {
  const accounts = mode === 'off' ? 0 : accountCount();
  const live = mode === 'session' ? sessionOf(req) : null;
  // tlsCmd = 인증서 만들기 명령(꾸러미면 꾸러미 도구 · src/util/tls-command.ts) — 대시보드의 HTTPS 안내(AuthGate · SetupBanner · 시작하기 ①)가 그대로 싣는다
  const base = { mode, accounts: accounts > 0, required: mode !== 'off' && accounts > 0, setupUrl: SETUP_URL, tlsCmd: TLS_CMD.cmd };
  if (!live) return { status: 200, body: { ...base, authenticated: false } };
  return {
    status: 200,
    body: {
      ...base,
      authenticated: true,
      login: live.user.login,
      csrf: csrfFor(live.token),
      expiresAt: live.session.expiresAt,
      idleEndsAt: sessionIdleEndsAt(live.session),
      now: new Date(now).toISOString(),
      stepUpFresh: stepUpFresh(live.session, new Date(now)),
    },
  };
}

/** POST /auth/logout — 이 세션만 끊는다 */
export function logoutRequest(req: Req, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  revokeSession(live.session.id, 'logout', new Date(now));
  forgetSessionOf(req);
  recordAuthEvent({ kind: 'logout', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip: reqIp(req), ua: reqUa(req) }, new Date(now));
  return { status: 200, setCookie: clearSessionCookie(), body: { ok: true } };
}

/** POST /auth/step-up — { code } · 영향 큰 동작 전에 TOTP 를 다시(C2) · 5분 · lang = 거절 글의 언어(REST = 한국어) */
export function stepUpRequest(req: Req, body: unknown, mode: LoginMode, now = Date.now(), lang: PageLang = 'ko'): AuthReply {
  const live = needSession(req, mode, lang);
  if (isReply(live)) return live;
  const slowed = slowedReply(req, 'POST /auth/step-up', now, lang);
  if (slowed) return slowed;
  const code = str((body as Record<string, unknown> | null)?.code, 16);
  const secret = totpSecret(live.user, lang);
  if (!Buffer.isBuffer(secret)) return secret;
  const step = code ? verifyTotp(secret, code, now, live.user.totpLastStep) : null;
  if (step === null || !acceptTotpStep(live.user.id, step)) {
    const ip = reqIp(req);
    authSlowdown.fail(ip, now, hubPcDirect(req));
    recordAuthEvent({ kind: 'step_up_fail', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip, ua: reqUa(req) }, new Date(now));
    // 401 이 아니다 — 대시보드 공통 처리가 로그인 화면으로 보내지 않게(세션은 살아 있다)
    return err(403, 'bad_code', LOGIN_TEXT[lang].badCode);
  }
  authSlowdown.success(reqIp(req));
  markStepUp(live.session.id, new Date(now));
  forgetSessionOf(req);
  recordAuthEvent({ kind: 'step_up_ok', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip: reqIp(req), ua: reqUa(req) }, new Date(now));
  return { status: 200, body: { ok: true, stepUpUntil: new Date(now + STEP_UP_MS).toISOString() } };
}

/** GET /auth/sessions — 내 살아 있는 세션(회수 화면)
 *  11-09 접속 기기 탭 개편: 줄마다 쉬는 끝(idleEndsAt = 마지막 사용 + 1시간 · /auth/me 와 같은 함수) · 본문에 허브 시각(now) —
 *  화면의 남은 시간 = min(쉬는 끝, expiresAt) − 시계 차(머리줄 시계와 같은 규칙 · hub-ui sessionClock.ts). */
export function sessionsRequest(req: Req, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  const rows = activeSessions(live.user.id, new Date(now)).map((s) => ({
    ref: sessionRef(s.id),
    createdAt: s.createdAt,
    lastUsedAt: s.lastUsedAt,
    idleEndsAt: sessionIdleEndsAt(s),
    expiresAt: s.expiresAt,
    ip: s.ip,
    ua: s.ua,
    current: s.id === live.session.id,
  }));
  return { status: 200, body: { sessions: rows, now: new Date(now).toISOString() } };
}

/** DELETE /auth/sessions/:ref — 세션 하나 회수(TOTP 다시 5분 안 — 관문 훅이 step_up 으로 본다) */
export function revokeRequest(req: Req, ref: string, mode: LoginMode, now = Date.now()): AuthReply {
  const live = needSession(req, mode);
  if (isReply(live)) return live;
  if (!/^[0-9a-f]{12}$/.test(ref)) return err(400, 'bad_ref', '세션 이름(12자)이 아닙니다');
  const target = activeSessions(live.user.id, new Date(now)).find((s) => s.id.startsWith(ref));
  if (!target) return err(404, 'no_session', '살아 있는 그 세션이 없습니다');
  revokeSession(target.id, 'revoked', new Date(now));
  recordAuthEvent({ kind: 'revoke', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip: reqIp(req), ua: reqUa(req), detail: `세션 ${ref}` }, new Date(now));
  const self = target.id === live.session.id;
  if (self) forgetSessionOf(req);
  return { status: 200, ...(self ? { setCookie: clearSessionCookie() } : {}), body: { ok: true, revoked: ref, self } };
}
