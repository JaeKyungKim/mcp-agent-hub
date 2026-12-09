// 첫 등록 · 다시 정하기 화면 `/setup`(F8 · F9 · C1 · D4 · docs/DESIGN-hub-auth.md 0-2 · 0-3) — 4001 이 직접 내준다(대시보드 프록시 경유 아님).
//
// 열리는 때 = 로그인 모드 session(LAN + HTTPS) · **허브 PC 에서 직접**(루프백 소켓 + 프록시 표시 없음 · src/auth/hub-pc.ts) · Host 가
// localhost · 127.0.0.1 · [::1] · 계정 0개 또는 다시 정하기 상태 · 그리고 **키 폴더의 일회용 코드**(src/auth/setup-code.ts — 터널 너머는 못 읽는다).
// 다른 곳에서 열면 안내만(등록 주소를 문구에 넣는다 · 0-2).
// 흐름(스크립트 없는 양식 셋 — 화면 CSP 가 스크립트를 막는다):
//   GET /setup → ① 코드 · ID · 비밀번호 → POST /setup → ② QR + 같은 비밀 글자 · 인증 앱 6자리 → POST /setup/finish → 계정 + 세션 쿠키.
//   ①과 ② 사이의 것(해시 · TOTP 비밀)은 **메모리에만**(10분) — 중간에 끊기면 아무것도 안 남는다(0-2). 계정은 ②에서 한 immediate 트랜잭션.
// 양식마다 1회용 양식 토큰 + Origin(그 루프백 주소만)을 본다(허브 PC 브라우저에 열린 다른 웹사이트가 몰래 보내는 요청 — CSRF).
// ⛔ 비밀(비밀번호 · TOTP 비밀 · 코드)은 로그 · 기록에 싣지 않는다 — ② 화면이 TOTP 비밀을 한 번 보여 주는 것만(그 응답은 no-store).
import { randomBytes } from 'node:crypto';
import { hashPassword, passwordProblem, PASSWORD_MIN } from './password';
import { base32Encode, newTotpSecret, otpauthUri, verifyTotp } from './totp';
import { seal, totpAad } from './secret-box';
import { checkSetupCode, clearSetupCode, rotateSetupCode, setupCodePath } from './setup-code';
import { createOrResetOwner, newUserId, recordAuthEvent, resetPendingUser, setupOpen, SetupClosedError } from './users';
import { createSession, revokeUserSessions, sessionCookie, sessionRef } from './web-session';
import { hubPcDirect } from './hub-pc';
import { qrSvg } from './qr-svg';
import type { LoginMode } from './mode';
import { RESET } from './reset-command';
import { TLS_CMD } from '../util/tls-command';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { hubApiPort, hubUiPort } from '../util/ports';
import { pickLang, type PageLang } from '../util/accept-language';

/** 등록 주소 — 허브 PC 의 브라우저가 여는 곳(REST 포트 = PORT_API · 기동 때 고정) */
// 127.0.0.1, not localhost: the login cookie belongs to the address name, and every install path prints the dashboard as
// 127.0.0.1 (init.sh · dev · install package) — signing up on one name and opening the dashboard on the other looked logged out (audit #3780 A-7).
export const SETUP_URL = `https://127.0.0.1:${hubApiPort()}/setup`;
/** ①(코드 · ID · 비밀번호) 뒤 ②(6자리)까지 메모리에 두는 시간 — OAuth 승인 진행의 PENDING_MS(oauth/pending.ts)와는 다른 것(이름이 같았다 · #2211 §06 G2) */
const SETUP_PENDING_MS = 10 * 60 * 1000;
const FORM_TOKEN_MS = 30 * 60 * 1000;
const MAX_TOTP_TRIES = 5;
const LOGIN_RE = /^[A-Za-z0-9._@-]{1,64}$/;

/** 이 화면들의 응답 머리 — 스크립트 0 · 남의 틀에 안 들어감 · 캐시 안 함(② 에 TOTP 비밀) */
export const SETUP_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'cache-control': 'no-store',
  // ⛔ no-referrer 금지 — 크롬은 그때 같은 출처 양식 POST 의 Origin 을 'null' 로 보내 아래 Origin 검사가 늘 거절한다(11-02 격리 허브 실측)
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  vary: 'Accept-Language',
};

interface Pending {
  userId: string;
  login: string;
  passwordHash: string;
  secret: Buffer;
  expires: number;
  tries: number;
}
const pendings = new Map<string, Pending>();
const formTokens = new Map<string, number>();

function sweep(now: number) {
  for (const [k, p] of pendings) if (p.expires <= now) pendings.delete(k);
  for (const [k, t] of formTokens) if (t <= now) formTokens.delete(k);
}

function issueFormToken(now: number): string {
  sweep(now);
  const t = randomBytes(24).toString('base64url');
  formTokens.set(t, now + FORM_TOKEN_MS);
  return t;
}

function consumeFormToken(t: unknown, now: number): boolean {
  if (typeof t !== 'string') return false;
  const exp = formTokens.get(t);
  formTokens.delete(t);
  return exp !== undefined && exp > now;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string, lang: PageLang = 'ko'): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — MCP Agent Hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#1d232b;background:#f7f8fa}
h1{font-size:1.3rem}label{display:block;margin:.8rem 0 .2rem;font-weight:600}input{width:100%;box-sizing:border-box;padding:.5rem;font-size:1rem;border:1px solid #9aa4b1;border-radius:6px}
button{margin-top:1.1rem;padding:.55rem 1.2rem;font-size:1rem;border:0;border-radius:6px;background:#0f6e5c;color:#fff}.err{background:#fde8e8;border:1px solid #e6a3a3;padding:.6rem;border-radius:6px}
.note{color:#4b5563;font-size:.92rem}code,.secret{font-family:ui-monospace,Consolas,monospace}.secret{font-size:1.05rem;letter-spacing:.06em;word-break:break-all;background:#fff;padding:.5rem;border:1px dashed #9aa4b1;border-radius:6px}
.qr{background:#fff;display:inline-block;padding:.4rem;border-radius:6px}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`;
}

const notice = (title: string, text: string, lang: PageLang = 'ko') => page(title, `<p>${text}</p>`, lang);

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

/** 화면 글(다국어 1단계) — ko = 옛 글 바이트 그대로(정본) · en 은 같은 꼴(tsc 가 맞춘다) · 언어 = Accept-Language(없으면 한국어) */
const SETUP_KO = {
  offTitle: '로그인이 꺼져 있습니다',
  offBody:
    '이 허브는 이 PC 안에서만 받습니다(<code>HUB_HOST</code> 가 루프백) — 같은 PC 안이라 사람 로그인을 쓰지 않습니다. 다른 PC 에서 쓰려면 <code>HUB_HOST</code> 를 열고 HTTPS 를 켭니다.',
  httpsTitle: 'HTTPS 를 먼저 켜세요',
  httpsBody:
    `다른 PC 에 열린 허브는 HTTPS 에서만 로그인할 수 있습니다(로그인 쿠키가 평문에서는 안전하지 않습니다). 허브 PC 에서 <code>${TLS_CMD.cmd}</code> 로 인증서를 만들고 허브를 다시 띄운 뒤 등록하세요.`,
  noAccountTitle: '계정이 아직 없습니다',
  noAccountBody: (url: string) => `서버 PC 의 브라우저에서 <code>${url}</code> 을 열어 등록한 뒤 다시 시도하세요. (등록은 허브 PC 에서 직접 연 화면에서만 됩니다.)`,
  hasAccountTitle: '이미 계정이 있습니다',
  hasAccountBody: '대시보드에서 로그인하세요.',
  closedBody: `등록은 닫혔습니다 — 대시보드에서 로그인하세요. 비밀번호 · TOTP 를 다시 정하려면 ${RESET.atKo} <code>${RESET.cmd} &lt;ID&gt;</code>.`,
  resetTitle: '비밀번호 · TOTP 다시 정하기',
  firstTitle: '첫 계정 등록',
  codeNote: (file: string) => `일회용 코드는 허브 PC 의 키 폴더 파일에 있습니다: <code>${file}</code> (허브를 다시 띄우면 새 코드)`,
  codeLabel: '일회용 코드',
  passwordLabel: (min: number) => `비밀번호 (${min}자 이상)`,
  password2Label: '비밀번호 다시',
  rulesNote:
    '받지 않는 것: 같은 글자 · 짧은 묶음 되풀이 · 1234 · abcd · qwerty 같은 이어진 글자 · 흔한 낱말(password · admin 등)에 숫자 · 기호만 붙인 것 · ID 가 들어간 것',
  nextButton: '다음 — TOTP 등록',
  totpTitle: 'TOTP 등록',
  totpIntro:
    '인증 앱(Google Authenticator · Microsoft Authenticator · 1Password 등)으로 QR 을 찍거나, 아래 글자를 직접 넣으세요. 그다음 앱에 뜬 6자리를 넣으면 계정이 생깁니다.',
  noQr: 'QR 을 못 찍으면 — 비밀(시간 기반 · 30초 · 6자리 · SHA1):',
  totpLabel: '인증 앱의 6자리',
  finishButton: '등록 끝내기',
  closeNote: '이 화면을 닫으면 아무것도 남지 않습니다(10분 안에 끝내세요).',
  formExpiredTitle: '양식이 만료됐습니다',
  formExpiredStart: '<a href="/setup">처음부터</a> 다시 하세요(이 주소에서 연 양식만 받습니다).',
  formExpiredFinish: '<a href="/setup">처음부터</a> 다시 하세요.',
  codeRotated: '틀린 코드가 여러 번이라 새 코드로 바꿨습니다 — 키 폴더 파일을 다시 여세요.',
  codeMissing: '일회용 코드 파일이 없습니다 — 허브를 다시 띄우면 새로 만듭니다.',
  codeWrong: '일회용 코드가 맞지 않습니다.',
  badLogin: 'ID 는 영문 · 숫자 · . _ @ - 로 64자까지입니다.',
  passwordsDiffer: '두 비밀번호가 다릅니다.',
  timeoutTitle: '시간이 지났습니다',
  timeoutBody: () => `<a href="/setup">처음부터</a> 다시 하세요(${SETUP_PENDING_MS / 60_000}분 안에).`,
  tooManyTitle: '6자리가 여러 번 틀렸습니다',
  tooManyBody: '<a href="/setup">처음부터</a> 다시 하세요(인증 앱 시계가 맞는지도 보세요).',
  totpWrong: '6자리가 맞지 않습니다 — 앱에 지금 뜬 숫자를 넣으세요.',
  doneTitle: '등록 끝',
  doneBody: (login: string, created: boolean) =>
    `<p>계정 <b>${login}</b> 이(가) ${created ? '생겼습니다' : '다시 정해졌습니다'}. 이 브라우저는 로그인된 상태입니다.</p><p>대시보드(같은 PC 면 <code>https://localhost:${hubUiPort()}</code>)를 여세요. 다른 PC 의 대시보드는 이제 로그인을 요구합니다.</p>`,
  raceBody:
    `그사이에 다른 등록이 끝났습니다 — 대시보드에서 로그인하세요. 내가 한 등록이 아니면 ${RESET.atKo} <code>${RESET.cmd} &lt;ID&gt;</code> 로 다시 정하세요.`,
};
const SETUP_TEXT: Record<PageLang, typeof SETUP_KO> = {
  ko: SETUP_KO,
  en: {
    offTitle: 'Sign-in is off',
    offBody:
      'This hub only accepts connections from this PC (<code>HUB_HOST</code> is loopback) — on the same PC, human sign-in is not used. To use it from other PCs, open <code>HUB_HOST</code> and turn on HTTPS.',
    httpsTitle: 'Turn on HTTPS first',
    httpsBody:
      `A hub open to other PCs only allows sign-in over HTTPS (the sign-in cookie is not safe over plain HTTP). On the hub PC, create a certificate with <code>${TLS_CMD.cmd}</code>, restart the hub, then register.`,
    noAccountTitle: 'No account yet',
    noAccountBody: (url) => `Open <code>${url}</code> in the browser on the server PC, register, then try again. (Registration only works on a page opened directly on the hub PC.)`,
    hasAccountTitle: 'An account already exists',
    hasAccountBody: 'Sign in from the dashboard.',
    closedBody: `Registration is closed — sign in from the dashboard. To reset the password · TOTP, run <code>${RESET.cmd} &lt;ID&gt;</code> ${RESET.atEn}.`,
    resetTitle: 'Reset password · TOTP',
    firstTitle: 'Register the first account',
    codeNote: (file) => `The one-time code is in a file in the hub PC's key folder: <code>${file}</code> (restarting the hub creates a new code)`,
    codeLabel: 'One-time code',
    passwordLabel: (min) => `Password (at least ${min} characters)`,
    password2Label: 'Password again',
    rulesNote:
      'Not accepted: the same character · a short pattern repeated · sequential characters like 1234 · abcd · qwerty · a common word (password · admin, etc.) with only digits or symbols added · anything containing the ID',
    nextButton: 'Next — register TOTP',
    totpTitle: 'Register TOTP',
    totpIntro:
      'Scan the QR code with an authenticator app (Google Authenticator · Microsoft Authenticator · 1Password, etc.), or type the characters below. Then enter the 6-digit code shown in the app to create the account.',
    noQr: "If you can't scan the QR code — secret (time-based · 30 seconds · 6 digits · SHA1):",
    totpLabel: '6-digit code from the authenticator app',
    finishButton: 'Finish registration',
    closeNote: 'Closing this page leaves nothing behind (finish within 10 minutes).',
    formExpiredTitle: 'The form has expired',
    formExpiredStart: '<a href="/setup">Start over</a> (only forms opened at this address are accepted).',
    formExpiredFinish: '<a href="/setup">Start over</a>.',
    codeRotated: 'Too many wrong codes, so a new code was created — open the key folder file again.',
    codeMissing: 'The one-time code file is missing — restarting the hub creates a new one.',
    codeWrong: 'The one-time code is incorrect.',
    badLogin: 'The ID may use letters · digits · . _ @ - and be up to 64 characters.',
    passwordsDiffer: 'The two passwords differ.',
    timeoutTitle: 'Time ran out',
    timeoutBody: () => `<a href="/setup">Start over</a> (within ${SETUP_PENDING_MS / 60_000} minutes).`,
    tooManyTitle: 'Too many wrong 6-digit codes',
    tooManyBody: '<a href="/setup">Start over</a> (also check that the authenticator app\'s clock is correct).',
    totpWrong: 'The 6-digit code is incorrect — enter the number the app shows now.',
    doneTitle: 'Registration complete',
    doneBody: (login, created) =>
      `<p>Account <b>${login}</b> has been ${created ? 'created' : 'reset'}. This browser is signed in.</p><p>Open the dashboard (on the same PC: <code>https://localhost:${hubUiPort()}</code>). Dashboards on other PCs now require sign-in.</p>`,
    raceBody:
      `Another registration finished in the meantime — sign in from the dashboard. If that registration was not yours, reset it ${RESET.atEn} with <code>${RESET.cmd} &lt;ID&gt;</code>.`,
  },
};
/** 이 요청의 화면 언어 */
const langOf = (req: Req): PageLang => pickLang(req.headers['accept-language']);

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Host 머리의 이름(포트 뺌) — [::1]:4001 → [::1] */
function hostName(host: string | undefined): string {
  if (!host) return '';
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.replace(/:\d+$/, '');
}

/** 양식을 받아도 되는 Origin — 있어야 하고, 루프백 이름이며 Host 와 같은 곳 */
function originOk(req: Req): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    const u = new URL(origin);
    return LOOPBACK_NAMES.has(u.hostname === '::1' ? '[::1]' : u.hostname.toLowerCase()) && u.host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

export type SetupGate = { ok: true } | { ok: false; status: number; html: string };

/** 이 요청에 등록 화면을 줘도 되나 — 아니면 안내 화면 */
export function setupGate(req: Req, mode: LoginMode): SetupGate {
  const lang = langOf(req);
  const T = SETUP_TEXT[lang];
  if (mode === 'off')
    return { ok: false, status: 404, html: notice(T.offTitle, T.offBody, lang) };
  if (mode === 'https_required')
    return { ok: false, status: 403, html: notice(T.httpsTitle, T.httpsBody, lang) };
  const open = setupOpen();
  if (!hubPcDirect(req) || !LOOPBACK_NAMES.has(hostName(req.headers.host as string | undefined)))
    return open
      ? { ok: false, status: 403, html: notice(T.noAccountTitle, T.noAccountBody(SETUP_URL), lang) }
      : { ok: false, status: 403, html: notice(T.hasAccountTitle, T.hasAccountBody, lang) };
  if (!open) return { ok: false, status: 409, html: notice(T.hasAccountTitle, T.closedBody, lang) };
  return { ok: true };
}

/** ① 코드 · ID · 비밀번호 양식 */
export function stepOneHtml(now: number, error?: string, loginValue?: string, lang: PageLang = 'ko'): string {
  const T = SETUP_TEXT[lang];
  const pending = resetPendingUser();
  const login = loginValue ?? pending?.login ?? '';
  const title = pending ? T.resetTitle : T.firstTitle;
  return page(
    title,
    `${error ? `<p class="err">${esc(error)}</p>` : ''}
<p class="note">${T.codeNote(esc(setupCodePath()))}</p>
<form method="post" action="/setup">
<input type="hidden" name="form_token" value="${issueFormToken(now)}">
<label for="code">${T.codeLabel}</label><input id="code" name="setup_code" autocomplete="off" required>
<label for="login">ID</label><input id="login" name="login" value="${esc(login)}" autocomplete="username" required maxlength="64">
<label for="pw">${T.passwordLabel(PASSWORD_MIN)}</label><input id="pw" name="password" type="password" autocomplete="new-password" required>
<label for="pw2">${T.password2Label}</label><input id="pw2" name="password2" type="password" autocomplete="new-password" required>
<p class="note">${T.rulesNote}</p>
<button type="submit">${T.nextButton}</button></form>`,
    lang,
  );
}

function stepTwoHtml(now: number, pendingToken: string, p: Pending, error: string | undefined, lang: PageLang): string {
  const T = SETUP_TEXT[lang];
  const uri = otpauthUri(p.secret, p.login);
  const b32 = base32Encode(p.secret).replace(/(.{4})/g, '$1 ').trim();
  return page(
    T.totpTitle,
    `${error ? `<p class="err">${esc(error)}</p>` : ''}
<p>${T.totpIntro}</p>
<div class="qr">${qrSvg(uri)}</div>
<p class="note">${T.noQr}</p><p class="secret">${b32}</p>
<form method="post" action="/setup/finish">
<input type="hidden" name="form_token" value="${issueFormToken(now)}"><input type="hidden" name="pending" value="${pendingToken}">
<label for="totp">${T.totpLabel}</label><input id="totp" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required>
<button type="submit">${T.finishButton}</button></form>
<p class="note">${T.closeNote}</p>`,
    lang,
  );
}

export type SetupResult = { status: number; html: string; setCookie?: string };

type Form = Record<string, string>;

/** POST /setup — 코드 · ID · 비밀번호를 받아 ② 화면 */
export async function setupStart(req: Req, form: Form, now = Date.now()): Promise<SetupResult> {
  const lang = langOf(req);
  const T = SETUP_TEXT[lang];
  // 양식 토큰은 Origin 이 틀려도 태운다(낸 토큰은 한 번뿐)
  const tokenOk = consumeFormToken(form.form_token, now);
  if (!originOk(req) || !tokenOk)
    return { status: 403, html: notice(T.formExpiredTitle, T.formExpiredStart, lang) };
  const code = checkSetupCode(form.setup_code);
  if (code !== 'ok') {
    recordAuthEvent({ kind: 'setup_code_fail', ip: '127.0.0.1', detail: code });
    const msg =
      code === 'rotated'
        ? T.codeRotated
        : code === 'missing'
          ? T.codeMissing
          : T.codeWrong;
    return { status: 400, html: stepOneHtml(now, msg, form.login, lang) };
  }
  const login = (form.login ?? '').trim();
  if (!LOGIN_RE.test(login)) return { status: 400, html: stepOneHtml(now, T.badLogin, login, lang) };
  const pwProblem = passwordProblem(form.password, login, lang);
  if (pwProblem) return { status: 400, html: stepOneHtml(now, pwProblem, login, lang) };
  if (form.password !== form.password2) return { status: 400, html: stepOneHtml(now, T.passwordsDiffer, login, lang) };
  const reset = resetPendingUser();
  const p: Pending = {
    userId: reset?.id ?? newUserId(),
    login,
    passwordHash: await hashPassword(form.password),
    secret: newTotpSecret(),
    expires: now + SETUP_PENDING_MS,
    tries: 0,
  };
  const token = randomBytes(24).toString('base64url');
  sweep(now);
  pendings.set(token, p);
  return { status: 200, html: stepTwoHtml(now, token, p, undefined, lang) };
}

/** POST /setup/finish — 6자리를 맞히면 계정(한 immediate 트랜잭션) + 세션 쿠키 */
export function setupFinish(req: Req, form: Form, ua: string | null, now = Date.now()): SetupResult {
  const lang = langOf(req);
  const T = SETUP_TEXT[lang];
  const tokenOk = consumeFormToken(form.form_token, now);
  if (!originOk(req) || !tokenOk) return { status: 403, html: notice(T.formExpiredTitle, T.formExpiredFinish, lang) };
  const p = typeof form.pending === 'string' ? pendings.get(form.pending) : undefined;
  if (!p || p.expires <= now) return { status: 400, html: notice(T.timeoutTitle, T.timeoutBody(), lang) };
  const step = verifyTotp(p.secret, form.code, now, null);
  if (step === null) {
    p.tries++;
    if (p.tries >= MAX_TOTP_TRIES) {
      pendings.delete(form.pending);
      return { status: 400, html: notice(T.tooManyTitle, T.tooManyBody, lang) };
    }
    return { status: 400, html: stepTwoHtml(now, form.pending, p, T.totpWrong, lang) };
  }
  try {
    const { user, mode } = createOrResetOwner(
      { id: p.userId, login: p.login, passwordHash: p.passwordHash, totpBox: seal(p.secret, totpAad(p.userId)), totpStep: step, ip: '127.0.0.1', ua: ua ?? undefined },
      new Date(now),
    );
    pendings.delete(form.pending);
    clearSetupCode();
    if (mode === 'reset') revokeUserSessions(user.id, 'reset', new Date(now));
    const s = createSession(user.id, '127.0.0.1', ua, new Date(now));
    recordAuthEvent({ kind: 'setup', userId: user.id, sessionRef: sessionRef(s.id), ip: '127.0.0.1', ua, detail: mode }, new Date(now));
    return {
      status: 200,
      setCookie: sessionCookie(s.token),
      html: page(T.doneTitle, T.doneBody(esc(user.login), mode === 'created'), lang),
    };
  } catch (e) {
    pendings.delete(form.pending);
    if (e instanceof SetupClosedError) return { status: 409, html: notice(T.hasAccountTitle, T.raceBody, lang) };
    throw e;
  }
}

/** 시험용 — 메모리 상태를 비운다 */
export function resetSetupStateForTest(): void {
  pendings.clear();
  formTokens.clear();
}

/**
 * 허브 기동 때 — 등록이 열려 있으면 새 일회용 코드(파일 자리만 로그) · 닫혀 있으면 옛 파일을 지운다(재기동마다 새로 · C1).
 * ⛔ 로그인 모드가 session 이 아니면 키 폴더를 건드리지 않는다 — 루프백으로 띄우는 시험 · 격리 허브가 기본 키 폴더(라이브와 같은 자리)의
 *    코드를 지우지 않게.
 */
export function prepareSetupCode(mode: LoginMode): void {
  if (mode !== 'session') return;
  if (setupOpen()) {
    const file = rotateSetupCode();
    log(EV.auth.setupCodeReady, { file, url: SETUP_URL, why: resetPendingUser() ? '다시 정하기 상태의 계정이 있다' : '계정이 아직 없다' });
  } else {
    clearSetupCode();
  }
}
