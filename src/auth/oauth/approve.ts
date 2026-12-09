// 2a-1 ③ MCP 로그인 승인 화면(4000 · docs/DESIGN-auth-2a-1.md 5 절) — 정적 HTML · 스크립트 0 · 한 화면이 상태를 보고 다음을 그린다.
//
// 길: GET /authorize(SDK → provider.authorize → 승인 진행 · pending.ts) → **넘김 화면**(meta refresh 0 → GET /approve?id=…)
//       → ① 세션 없음 = 로그인 양식(POST /approve/login · login.ts loginRequest 그대로 — 늦추기 · 같은 칸 두 번 거절 · 어느 것이 틀렸는지 안 말함 · 같은 쿠키)
//         세션 있음(대시보드 로그인이 살아 있어 비밀번호를 건너뜀) = **6자리 다시**(POST /approve/step-up · login.ts stepUpRequest 그대로 —
//         11-07 F2 "다시 승인 = 6자리 다시" · 이 진행에서 로그인했거나 5분 안에 6자리를 다시 넣었으면 건너뜀 · 허용 · 첫 기기 코드도 다시 본다)
//       → ② 승인된 기기가 아님 = 승인된 기기 0 이면 첫 기기 코드(POST /approve/device-code · 키 폴더 device-code.txt · P3)
//                                  · 있으면 두 자리 번호 대기(5초마다 다시 그림 · new-browser.ts — 허용은 다른 승인된 기기의 대시보드 ⑤)
//       → ③ 허용 화면(POST /approve/decide) → 코드 → redirect_uri 로 302(거절이면 error=access_denied).
// 늦은 승인(11-10 · LATE_LOGIN_MS): 클라이언트는 허브(10분)보다 짧게 기다린다 — 번호 대기 화면은 시작한 지 몇 분인지와 "돌아갈 곳이 안 열려도
//   번호 허용은 끝내고 /mcp 다시"를 늘 말하고(3분부터 경고 꼴) · 허용 화면은 3분이 지났을 때만 경고 한 줄.
// 넘김 화면을 두는 까닭: Claude Code 가 바깥에서 연 브라우저의 첫 이동은 남의 사이트에서 온 것으로 보일 수 있다 — 그때 SameSite=Strict 인
//   대시보드 세션 쿠키(__Host-hub_session)가 안 실린다. 우리 화면이 스스로 하는 이동(meta refresh)부터는 같은 사이트라 실린다.
// 머리 = 1단계 /setup 과 같은 결(스크립트 0 CSP · Referrer-Policy same-origin(⛔ no-referrer 면 크롬이 Origin 을 'null' 로 보낸다) · no-store) ·
//   POST 는 Origin(이 원점) + 1회용 양식 토큰(그 진행에 묶임). 허용 화면만 form-action 에 그 진행의 redirect_uri 원점을 더한다 —
//   크롬은 양식 제출 뒤 302 의 목적지에도 form-action 을 걸어, 'self' 만이면 코드를 들고 앱으로 못 간다.
// GET 은 세션의 마지막 사용을 고치지 않는다(번호 대기 화면은 5초마다 저절로 다시 그린다 — 사람 동작이 아니다 · F2 원칙 ②).
// ⛔ 비밀(비밀번호 · 6자리 · 코드 · 쿠키 · 인가 코드)은 로그 · 기록 · 화면에 싣지 않는다 — 기기는 해시 앞 8자 · 클라이언트는 id 앞 8자.
import express, { type Request, type Response, type Router } from 'express';
import { randomBytes } from 'node:crypto';
import { loginRequest, stepUpRequest } from '../login';
import { authSlowdown } from '../slowdown';
import { hubPcDirect } from '../hub-pc';
import { recordAuthEvent } from '../users';
import { localHm } from '../notices';
import { liveSession, parseCookies, sessionRef, SESSION_COOKIE, stepUpFresh, type LiveSession } from '../web-session';
import { reqIp, reqUa, type LoginMode } from '../mode';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { approveDevice, approvedDeviceCount, DEVICE_COOKIE, deviceCookie, liveDevice, type HubDevice } from './devices';
import { checkDeviceCode, deviceCodePath, rotateDeviceCode } from './device-code';
import { browserRequestFor, dropBrowserRequests, takeApprovedBrowser, type BrowserRequest } from './new-browser';
import { denyRedirect, dropPending, getPending, issueCode, markSixDigits, PENDING_MS, type PendingAuth } from './pending';
import { hashRef } from './secret';
import { clientSeen, familyAbsoluteAt, getClient } from './store';
import { knownClientName } from './client-names';
import { oauthCtx, type RenderApproval } from './provider';
import { notifyAuthChanged } from '../auth-changes';
import { LANG_VARY, pickLang, type PageLang } from '../../util/accept-language';

/** 이 화면이 받는 4000 경로 — router.ts OAUTH_HTTP_ROUTES 에 이어 붙는다(접근 표와 짝) */
export const APPROVE_ROUTES = ['GET /approve', 'POST /approve/login', 'POST /approve/step-up', 'POST /approve/device-code', 'POST /approve/decide'] as const;

/** 번호 대기 화면을 다시 그리는 간격(초) */
export const NUMBER_REFRESH_S = 5;
/** 늦은 승인(11-10) — 로그인을 연 프로그램이 기다리기를 멈췄을 수 있는 때. 허브 진행은 10분(PENDING_MS)인데 Claude Code(CLI · Code 탭)는
 *  콜백을 그보다 짧게 기다린다(11-10 실측: 시작 7분 뒤 [허용] → 그 머신의 localhost 연결 오류 · 다시 /mcp 로 끝 · 정확한 값은 클라이언트 쪽이라
 *  실행 파일에서 못 읽었다) · mcp-remote 0.16.5 는 프로세스가 사는 동안 기다린다. 넘으면 번호 대기 화면은 경고 꼴 · 허용 화면은 경고 한 줄. */
export const LATE_LOGIN_MS = 3 * 60 * 1000;
const MAX_FORM_TOKENS = 1000;

export interface ApproveOptions {
  now?: () => number;
  /** 로그인 모드 — 이 길은 session 일 때만 붙는다(src/index.ts) · 시험이 바꾸지 않는다 */
  mode?: LoginMode;
}

const BASE_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

/** 이 화면들의 응답 머리 — form-action 만 화면마다(허용 화면 = 'self' + redirect_uri 원점) */
export function approveHeaders(formAction = "'self'"): Record<string, string> {
  return {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': `${BASE_CSP}; form-action ${formAction}`,
    'cache-control': 'no-store',
    'referrer-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    ...LANG_VARY,
  };
}

/** 허용 화면의 form-action — 'self' + 그 redirect_uri 의 원점(루프백 http)이나 스킴(claude:) · [::1] 은 CSP 가 못 적어 http: 로 */
export function formActionFor(redirectUri: string): string {
  const u = new URL(redirectUri);
  if (u.protocol === 'http:') return u.hostname.startsWith('[') ? "'self' http:" : `'self' http://${u.host}`;
  return `'self' ${u.protocol}`;
}

// ── 양식 토큰(1회 · 그 진행에 묶임 · 메모리 · 상한) ─────────────

const formTokens = new Map<string, { pendingId: string; exp: number }>();

function issueFormToken(pendingId: string, now: number): string {
  for (const [k, v] of formTokens) if (v.exp <= now) formTokens.delete(k);
  while (formTokens.size >= MAX_FORM_TOKENS) formTokens.delete(formTokens.keys().next().value as string);
  const t = randomBytes(24).toString('base64url');
  formTokens.set(t, { pendingId, exp: now + PENDING_MS });
  return t;
}

/** 쓰면 지운다(Origin 이 틀려도 — 낸 토큰은 한 번뿐) · 그 진행의 것이어야 */
function consumeFormToken(t: unknown, pendingId: unknown, now: number): boolean {
  if (typeof t !== 'string') return false;
  const v = formTokens.get(t);
  formTokens.delete(t);
  return v !== undefined && v.exp > now && v.pendingId === pendingId;
}

// ── 화면 ───────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string, refresh?: string, lang: PageLang = 'ko'): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${
    refresh ? `<meta http-equiv="refresh" content="${esc(refresh)}">` : ''
  }<title>${esc(title)} — MCP Agent Hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#1d232b;background:#f7f8fa}
h1{font-size:1.3rem}label{display:block;margin:.8rem 0 .2rem;font-weight:600}input{width:100%;box-sizing:border-box;padding:.5rem;font-size:1rem;border:1px solid #9aa4b1;border-radius:6px}
button{margin:1.1rem .5rem 0 0;padding:.55rem 1.2rem;font-size:1rem;border:0;border-radius:6px;background:#0f6e5c;color:#fff}button.no{background:#6b7280}
.err{background:#fde8e8;border:1px solid #e6a3a3;padding:.6rem;border-radius:6px}.warn{background:#fff4d6;border:1px solid #e3c06b;padding:.6rem;border-radius:6px;font-weight:600}
.note{color:#4b5563;font-size:.92rem}code{font-family:ui-monospace,Consolas,monospace}.num{font-size:4rem;font-weight:700;letter-spacing:.3rem;text-align:center;margin:1rem 0;font-family:ui-monospace,Consolas,monospace}
dl{display:grid;grid-template-columns:auto 1fr;gap:.2rem .8rem}dt{color:#4b5563}dd{margin:0}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`;
}

const notice = (title: string, text: string, lang: PageLang = 'ko') => page(title, `<p>${text}</p>`, undefined, lang);
const errLine = (msg?: string) => (msg ? `<p class="err">${esc(msg)}</p>` : '');
const hidden = (p: PendingAuth, now: number) =>
  `<input type="hidden" name="id" value="${esc(p.id)}"><input type="hidden" name="form_token" value="${issueFormToken(p.id, now)}">`;
/** 이 진행이 늦었나(LATE_LOGIN_MS) · 시작한 지 몇 분(진행 = authorize 를 받은 때) */
const isLate = (p: PendingAuth, now: number) => now - p.createdAt >= LATE_LOGIN_MS;
const minutesSince = (p: PendingAuth, now: number) => Math.floor((now - p.createdAt) / 60_000);

/** 화면 글(다국어 1단계) — ko = 옛 글 바이트 그대로(정본) · en 은 같은 꼴 · 언어 = Accept-Language(없으면 한국어) ·
 *  대시보드를 부를 때는 영어 대시보드의 이름(Devices · Pending requests)으로 */
const APPROVE_KO = {
  again: '그 머신의 Claude Code 에서 <code>/mcp</code> → 로그인을 처음부터 다시 하세요.',
  // 'cli' = 돌아갈 곳이 루프백 http — 터미널의 Claude Code 와 데스크톱 앱의 다리(mcp-remote)가 같은 꼴이라 가를 수 없다(11-14 — 옛 글 "CLI(터미널)" 은 단정)
  kind: (k: string): string => (k === 'app' ? '앱(데스크톱 Code 탭)' : k === 'cli' ? '로컬 앱(터미널 · 데스크톱 다리)' : '그 밖'),
  /** 알려진 다리 이름(client-names.ts)일 때 종류 뒤에 — raw = 등록한 이름(이스케이프한 것) */
  selfName: (raw: string) => `자기신고 이름 ${raw}`,
  since: (m: number) => (m < 1 ? '로그인을 시작한 지 1분 안' : `로그인을 시작한 지 ${m}분`),
  loginTitle: 'MCP 로그인 — 허브 계정',
  loginIntro: 'Claude Code 가 이 허브의 툴을 쓰려고 로그인을 요청했습니다. 대시보드와 같은 계정으로 로그인하세요.',
  password: '비밀번호',
  sixDigits: '인증 앱의 6자리',
  loginButton: '로그인',
  phoneNote: '휴대폰(인증 앱)을 바꾸거나 잃었으면 허브 PC 에서 다시 정합니다 — 안내: 허브 REST 포트의 <code>/help/login</code> 8 절.',
  sixTitle: 'MCP 로그인 — 6자리 다시',
  sixIntro: (login: string) =>
    `이 브라우저는 대시보드에 <b>${login}</b> 로 로그인돼 있어 비밀번호는 건너뜁니다. 그래도 MCP 로그인을 허용하려면 <b>인증 앱의 6자리</b>를 다시 넣으세요.`,
  confirm: '확인',
  sixNote: 'MCP 로그인은 쓰는 동안 이어지고 툴 호출이 24시간 없으면 끝납니다(길어도 14일째 새벽) — 그 뒤 다시 승인할 때마다 6자리를 받습니다.',
  deviceTitle: 'MCP 로그인 — 이 브라우저를 기기로',
  deviceIntro: '승인된 브라우저가 아직 없습니다. 이 브라우저를 첫 기기로 넣으려면 <b>허브 PC</b> 의 키 폴더 파일에 적힌 일회용 코드를 넣으세요.',
  deviceFile: (file: string) => `파일: <code>${file}</code> (허브를 다시 띄우거나 한 번 쓰면 새 코드)`,
  deviceLabel: '첫 기기 코드',
  deviceButton: '이 브라우저를 기기로',
  deviceNote: '그다음부터 새 브라우저는 이 브라우저의 대시보드에서 번호로 허용합니다.',
  numberTitle: 'MCP 로그인 — 새 브라우저',
  numberIntro:
    '이 브라우저는 아직 승인된 기기가 아닙니다. <b>이미 승인된 기기</b>(다른 브라우저 · 폰)의 대시보드 → 접속 기기 → 기다리는 요청에서 아래 번호를 넣고 [허용] 하세요.',
  numberLate: (since: string, returnTo: string) =>
    `${since} · 로그인을 연 프로그램(Claude Code 등)은 허브(10분)보다 짧게 기다릴 수 있습니다 — 늦어져 [허용] 뒤 <code>${returnTo}</code> 가 열리지 않아도 번호 허용은 끝내세요. 이 브라우저가 승인된 기기로 남아, 그 머신에서 <code>/mcp</code> → 다시 인증하면 번호 없이 지나갑니다.`,
  numberRefresh: (s: number) => `이 화면은 ${s}초마다 저절로 바뀝니다 · 10분 안에 허용하지 않으면 끝납니다 · 번호를 틀리게 넣으면 이 요청은 끝납니다.`,
  noName: '(이름 없음)',
  consentLate: (since: string, returnTo: string) =>
    `${since} — 로그인을 연 프로그램(Claude Code 등)이 그사이 기다리기를 멈췄을 수 있습니다. [허용] 뒤 <code>${returnTo}</code> 가 열리지 않으면 그 머신에서 <code>/mcp</code> → 다시 인증하세요(이 브라우저는 승인된 기기라 번호 없이 지나갑니다).`,
  consentTitle: 'MCP 로그인 — 허용할까요?',
  consentFirst: '처음 보는 등록입니다 — 내가 방금 그 머신에서 로그인을 시작한 것이 맞는지 확인하세요.',
  consentAsk: (name: string, kind: string, login: string, until: string) =>
    `<b>${name}</b>(${kind}) 를 허용할까요? 이 허용으로 그 머신의 Claude Code 가 <b>${login}</b> 로 허브 툴을 씁니다 — 쓰는 동안 이어지고 툴 호출이 24시간 없으면 끝(길어도 ${until} 까지 · 대시보드 접속 기기 탭에서 연장 · 끊기).`,
  dtClient: '등록',
  dtMachine: '등록한 머신',
  dtBrowser: '이 브라우저',
  dtReturn: '돌아갈 곳',
  allow: '허용',
  deny: '거절',
  endedTitle: '이 로그인 요청은 끝났습니다',
  endedBody: (again: string) => `시간이 지났거나(10분) 이미 끝났거나 허브가 다시 떴습니다. ${again}`,
  formExpiredTitle: '양식이 만료됐습니다',
  formExpiredBody: (href: string) => `<a href="${href}">이 화면을 다시 여세요</a>(이 주소에서 연 양식만 받습니다).`,
  bounceTitle: 'MCP 로그인',
  bounceBody: (href: string) => `<p>승인 화면으로 넘어갑니다… 넘어가지 않으면 <a href="${href}">여기</a>를 누르세요.</p>`,
  busyTitle: '기다리는 요청이 너무 많습니다',
  busyBody: (again: string) => `잠시 뒤 ${again}`,
  deniedTitle: '이 브라우저는 허용되지 않았습니다',
  deniedBody: (again: string) => `번호가 틀렸거나 대시보드에서 거절했습니다. ${again}`,
  loginFailed: '로그인하지 못했습니다',
  loginEnded: '로그인이 끝났습니다 — 다시 로그인하세요',
  sixFailed: '6자리를 확인하지 못했습니다',
  slowed: (waitS: number) => `실패가 이어져 잠시 늦춥니다 — ${waitS}초 뒤에 다시 하세요`,
  codeRotated: '틀린 코드가 여러 번이라 새 코드로 바꿨습니다 — 키 폴더 파일을 다시 여세요.',
  codeMissing: '첫 기기 코드 파일이 없습니다 — 허브를 다시 띄우면 새로 만듭니다.',
  codeWrong: '코드가 맞지 않습니다.',
};
const APPROVE_TEXT: Record<PageLang, typeof APPROVE_KO> = {
  ko: APPROVE_KO,
  en: {
    again: 'Start the sign-in over from the beginning in Claude Code on that machine: <code>/mcp</code> → sign in.',
    kind: (k) => (k === 'app' ? 'app (desktop Code tab)' : k === 'cli' ? 'local app (terminal · desktop bridge)' : 'other'),
    selfName: (raw) => `self-reported name ${raw}`,
    since: (m) => (m < 1 ? 'Sign-in started less than 1 minute ago' : `Sign-in started ${m} min ago`),
    loginTitle: 'MCP sign-in — hub account',
    loginIntro: 'Claude Code asked to sign in so it can use this hub\'s tools. Sign in with the same account as the dashboard.',
    password: 'Password',
    sixDigits: '6-digit code from the authenticator app',
    loginButton: 'Sign in',
    phoneNote: 'If you changed or lost your phone (authenticator app), reset it on the hub PC — see section 8 of <code>/help/login</code> on the hub REST port.',
    sixTitle: 'MCP sign-in — 6-digit code again',
    sixIntro: (login) =>
      `This browser is signed in to the dashboard as <b>${login}</b>, so the password is skipped. To allow the MCP sign-in, enter the <b>6-digit code from the authenticator app</b> again.`,
    confirm: 'Confirm',
    sixNote: 'An MCP sign-in continues while in use and ends after 24 hours without a tool call (at most until early morning of day 14) — every later approval asks for the 6-digit code again.',
    deviceTitle: 'MCP sign-in — make this browser a device',
    deviceIntro: 'There is no approved browser yet. To add this browser as the first device, enter the one-time code written in a file in the key folder on the <b>hub PC</b>.',
    deviceFile: (file) => `File: <code>${file}</code> (restarting the hub or using it once creates a new code)`,
    deviceLabel: 'First-device code',
    deviceButton: 'Make this browser a device',
    deviceNote: 'From then on, new browsers are allowed by number from this browser\'s dashboard.',
    numberTitle: 'MCP sign-in — new browser',
    numberIntro:
      'This browser is not an approved device yet. On an <b>already approved device</b> (another browser · phone), open the dashboard → Devices → Pending requests, enter the number below and [Allow].',
    numberLate: (since, returnTo) =>
      `${since} · The program that started the sign-in (Claude Code, etc.) may wait less than the hub (10 minutes) — even if <code>${returnTo}</code> does not open after [Allow] because it took too long, finish allowing the number. This browser stays an approved device, so authenticating again on that machine with <code>/mcp</code> goes through without a number.`,
    numberRefresh: (s) => `This page refreshes every ${s} seconds · it ends if not allowed within 10 minutes · entering a wrong number ends this request.`,
    noName: '(no name)',
    consentLate: (since, returnTo) =>
      `${since} — the program that started the sign-in (Claude Code, etc.) may have stopped waiting in the meantime. If <code>${returnTo}</code> does not open after [Allow], authenticate again on that machine with <code>/mcp</code> (this browser is an approved device, so it goes through without a number).`,
    consentTitle: 'MCP sign-in — allow?',
    consentFirst: 'This is a registration the hub has not seen before — check that you just started this sign-in on that machine.',
    consentAsk: (name, kind, login, until) =>
      `Allow <b>${name}</b> (${kind})? With this, Claude Code on that machine uses the hub tools as <b>${login}</b> — it continues while in use and ends after 24 hours without a tool call (at most until ${until} · extend or disconnect in the dashboard's Devices tab).`,
    dtClient: 'Registration',
    dtMachine: 'Registered from',
    dtBrowser: 'This browser',
    dtReturn: 'Returns to',
    allow: 'Allow',
    deny: 'Deny',
    endedTitle: 'This sign-in request has ended',
    endedBody: (again) => `It timed out (10 minutes), already finished, or the hub restarted. ${again}`,
    formExpiredTitle: 'The form has expired',
    formExpiredBody: (href) => `<a href="${href}">Open this page again</a> (only forms opened at this address are accepted).`,
    bounceTitle: 'MCP sign-in',
    bounceBody: (href) => `<p>Going to the approval page… If nothing happens, click <a href="${href}">here</a>.</p>`,
    busyTitle: 'Too many pending requests',
    busyBody: (again) => `Wait a moment, then: ${again}`,
    deniedTitle: 'This browser was not allowed',
    deniedBody: (again) => `The number was wrong or it was denied on the dashboard. ${again}`,
    loginFailed: 'Could not sign in',
    loginEnded: 'The sign-in has ended — sign in again',
    sixFailed: 'Could not check the 6-digit code',
    slowed: (waitS) => `Too many failures, so this is slowed down — try again in ${waitS} s`,
    codeRotated: 'Too many wrong codes, so a new code was created — open the key folder file again.',
    codeMissing: 'The first-device code file is missing — restarting the hub creates a new one.',
    codeWrong: 'The code is incorrect.',
  },
};
/** 이 요청의 화면 언어 */
const langOf = (req: Request): PageLang => pickLang(req.headers['accept-language']);

function loginPage(p: PendingAuth, now: number, lang: PageLang, msg?: string): string {
  const T = APPROVE_TEXT[lang];
  return page(
    T.loginTitle,
    `${errLine(msg)}<p>${T.loginIntro}</p>
<form method="post" action="/approve/login">${hidden(p, now)}
<label for="login">ID</label><input id="login" name="login" autocomplete="username" required maxlength="64">
<label for="pw">${T.password}</label><input id="pw" name="password" type="password" autocomplete="current-password" required>
<label for="code">${T.sixDigits}</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required>
<button type="submit">${T.loginButton}</button></form>
<p class="note">${T.phoneNote}</p>`,
    undefined,
    lang,
  );
}

/** 6자리 다시 — 대시보드 로그인이 살아 있어 비밀번호를 건너뛸 때(11-07 F2 "다시 승인 = 6자리 다시") */
function sixDigitsPage(p: PendingAuth, now: number, live: LiveSession, lang: PageLang, msg?: string): string {
  const T = APPROVE_TEXT[lang];
  return page(
    T.sixTitle,
    `${errLine(msg)}<p>${T.sixIntro(esc(live.user.login))}</p>
<form method="post" action="/approve/step-up">${hidden(p, now)}
<label for="code">${T.sixDigits}</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required autofocus>
<button type="submit">${T.confirm}</button></form>
<p class="note">${T.sixNote}</p>`,
    undefined,
    lang,
  );
}

function deviceCodePage(p: PendingAuth, now: number, lang: PageLang, msg?: string): string {
  const T = APPROVE_TEXT[lang];
  return page(
    T.deviceTitle,
    `${errLine(msg)}<p>${T.deviceIntro}</p>
<p class="note">${T.deviceFile(esc(deviceCodePath()))}</p>
<form method="post" action="/approve/device-code">${hidden(p, now)}
<label for="dc">${T.deviceLabel}</label><input id="dc" name="device_code" autocomplete="off" required maxlength="32">
<button type="submit">${T.deviceButton}</button></form>
<p class="note">${T.deviceNote}</p>`,
    undefined,
    lang,
  );
}

function numberPage(p: PendingAuth, br: BrowserRequest, now: number, lang: PageLang): string {
  const T = APPROVE_TEXT[lang];
  return page(
    T.numberTitle,
    `<p>${T.numberIntro}</p>
<p class="num">${esc(br.number)}</p>
<p class="${isLate(p, now) ? 'warn' : 'note'}">${T.numberLate(T.since(minutesSince(p, now)), esc(returnTo(p.redirectUri)))}</p>
<p class="note">${T.numberRefresh(NUMBER_REFRESH_S)}</p>`,
    String(NUMBER_REFRESH_S),
    lang,
  );
}

/** 돌아갈 곳을 사람이 알아보게 — http 는 원점 · 앱 프로토콜은 스킴(claude:) */
function returnTo(uri: string): string {
  const u = new URL(uri);
  return u.protocol === 'http:' ? u.origin : u.protocol;
}

function consentPage(p: PendingAuth, now: number, live: LiveSession, lang: PageLang): string {
  const T = APPROVE_TEXT[lang];
  // 알려진 다리 이름(11-14 · client-names.ts — "MCP CLI Proxy" = mcp-remote)이면 알아볼 이름 + 종류 뒤에 등록한 이름(자기신고 — 확인한 것처럼 읽히지 않게)
  const known = knownClientName(p.clientName);
  const name = known ? esc(known[lang]) : p.clientName ? esc(p.clientName) : T.noName;
  const kind = known && p.clientName ? `${T.kind(p.clientKind)} · ${T.selfName(esc(p.clientName))}` : T.kind(p.clientKind);
  const first = !clientSeen(p.clientId);
  const where = getClient(p.clientId)?.createdIp ?? '?';
  const late = isLate(p, now)
    ? `<p class="warn">${T.consentLate(T.since(minutesSince(p, now)), esc(returnTo(p.redirectUri)))}</p>\n`
    : '';
  return page(
    T.consentTitle,
    `${first ? `<p class="warn">${T.consentFirst}</p>` : ''}
<p>${T.consentAsk(name, kind, esc(live.user.login), esc(localHm(Date.parse(familyAbsoluteAt(new Date(now))))))}</p>
<dl><dt>${T.dtClient}</dt><dd><code>${esc(p.clientId.slice(0, 8))}</code></dd><dt>${T.dtMachine}</dt><dd><code>${esc(where)}</code></dd>
<dt>${T.dtBrowser}</dt><dd><code>${esc(p.ip)}</code></dd><dt>${T.dtReturn}</dt><dd><code>${esc(returnTo(p.redirectUri))}</code></dd></dl>
${late}<form method="post" action="/approve/decide">${hidden(p, now)}
<button type="submit" name="decision" value="allow">${T.allow}</button><button type="submit" name="decision" value="deny" class="no">${T.deny}</button></form>`,
    undefined,
    lang,
  );
}

const endedPage = (lang: PageLang) => notice(APPROVE_TEXT[lang].endedTitle, APPROVE_TEXT[lang].endedBody(APPROVE_TEXT[lang].again), lang);
const formExpiredPage = (p: PendingAuth, lang: PageLang) =>
  notice(APPROVE_TEXT[lang].formExpiredTitle, APPROVE_TEXT[lang].formExpiredBody(`/approve?id=${esc(encodeURIComponent(p.id))}`), lang);

/** authorize 가 부르는 첫 화면 — 우리 화면으로 넘긴다(meta refresh · 스크립트 0) */
export const approvalBounce: RenderApproval = (p, req, res) => {
  const to = `/approve?id=${encodeURIComponent(p.id)}`;
  const lang = langOf(req);
  res
    .status(200)
    .set(approveHeaders())
    .send(page(APPROVE_TEXT[lang].bounceTitle, APPROVE_TEXT[lang].bounceBody(esc(to)), `0;url=${to}`, lang));
};

// ── 경로 ───────────────────────────────────────────────────────

const send = (res: Response, status: number, html: string, formAction?: string) => res.status(status).set(approveHeaders(formAction)).send(html);
const seeOther = (res: Response, p: PendingAuth) =>
  res.status(303).set({ 'cache-control': 'no-store', 'referrer-policy': 'same-origin' }).location(`/approve?id=${encodeURIComponent(p.id)}`).end();

/** 양식을 받아도 되는 Origin — 있어야 하고 이 원점(https://<Host>)과 같다 */
function originOk(req: Request): boolean {
  const origin = req.headers.origin;
  const ctx = oauthCtx.getStore();
  return typeof origin === 'string' && !!ctx && origin.toLowerCase() === ctx.origin.toLowerCase();
}

const cookieOf = (req: Request, name: string) => parseCookies(req.headers.cookie)[name];
const field = (b: unknown, k: string): unknown => (b && typeof b === 'object' ? (b as Record<string, unknown>)[k] : undefined);

/** 이 승인에 6자리를 받았나 — 이 진행에서 그 세션이 로그인 · 6자리 다시를 거쳤거나, 5분 안에 6자리를 다시 넣었다(step_up 과 같은 창 · C2) */
export function sixDigitsOk(p: Pick<PendingAuth, 'sixDigitsBy'>, live: LiveSession, now: number): boolean {
  return p.sixDigitsBy === live.session.id || stepUpFresh(live.session, new Date(now));
}

export function approveRoutes(o: ApproveOptions = {}): Router {
  const clock = o.now ?? Date.now;
  const mode: LoginMode = o.mode ?? 'session';
  const formBody = express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 20 });
  const r = express.Router();

  /** 세션이 있은 뒤 — 기기면 허용 화면 · 아니면 첫 기기 코드 또는 번호 대기 */
  function afterLogin(req: Request, res: Response, p: PendingAuth, live: LiveSession, now: number) {
    const ip = reqIp(req);
    const ua = reqUa(req);
    const lang = langOf(req);
    const T = APPROVE_TEXT[lang];
    const device = liveDevice(cookieOf(req, DEVICE_COOKIE), live.user.id, new Date(now));
    if (device) return send(res, 200, consentPage(p, now, live, lang), formActionFor(p.redirectUri));
    if (approvedDeviceCount(live.user.id) === 0) return send(res, 200, deviceCodePage(p, now, lang));
    const br = browserRequestFor({ pendingId: p.id, sessionId: live.session.id, userId: live.user.id, ip, ua }, now);
    if (!br) return send(res, 503, notice(T.busyTitle, T.busyBody(T.again), lang));
    if (br.state === 'denied') {
      dropBrowserRequests(p.id);
      dropPending(p.id);
      recordAuthEvent({ kind: 'oauth_denied', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip, ua, detail: `client=${p.clientId.slice(0, 8)} why=browser_denied by=${br.decidedBy ?? '?'}` }, new Date(now));
      log(EV.auth.oauthDenied, { client: p.clientId.slice(0, 8), ip, why: 'browser_denied' });
      return send(res, 403, notice(T.deniedTitle, T.deniedBody(T.again), lang));
    }
    if (br.state === 'approved') {
      const taken = takeApprovedBrowser(br.id);
      if (taken) {
        const made = approveDevice({ userId: live.user.id, via: 'number', bySessionRef: taken.decidedBy, ip, ua }, new Date(now));
        noteDevice(made.device, 'number', live, ip, ua, now);
        res.append('Set-Cookie', deviceCookie(made.token));
        return send(res, 200, consentPage(p, now, live, lang), formActionFor(p.redirectUri));
      }
    }
    return send(res, 200, numberPage(p, br, now, lang));
  }

  function noteDevice(d: HubDevice, via: 'number' | 'code', live: LiveSession, ip: string, ua: string | null, now: number) {
    recordAuthEvent({ kind: 'device_approved', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip, ua, detail: `${hashRef(d.id)} via=${via}` }, new Date(now));
    log(EV.auth.deviceApproved, { device: hashRef(d.id), via, ip });
    notifyAuthChanged();
  }

  r.get('/approve', (req, res) => {
    const now = clock();
    const lang = langOf(req);
    const p = getPending(req.query.id, now);
    if (!p) return send(res, 410, endedPage(lang));
    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now), { touch: false });
    if (!live) return send(res, 200, loginPage(p, now, lang));
    if (!sixDigitsOk(p, live, now)) return send(res, 200, sixDigitsPage(p, now, live, lang));
    return afterLogin(req, res, p, live, now);
  });

  r.post('/approve/login', formBody, async (req, res) => {
    const now = clock();
    const lang = langOf(req);
    const id = field(req.body, 'id');
    const tokenOk = consumeFormToken(field(req.body, 'form_token'), id, now);
    const p = getPending(id, now);
    if (!p) return send(res, 410, endedPage(lang));
    if (!originOk(req) || !tokenOk) return send(res, 403, formExpiredPage(p, lang));
    const reply = await loginRequest(req, { login: field(req.body, 'login'), password: field(req.body, 'password'), code: field(req.body, 'code') }, mode, now, lang);
    if (reply.status !== 200 || !reply.setCookie) {
      if (reply.headers) res.set(reply.headers);
      const msg = typeof reply.body.message === 'string' ? reply.body.message : APPROVE_TEXT[lang].loginFailed;
      return send(res, reply.status === 200 ? 500 : reply.status, loginPage(p, now, lang, msg));
    }
    if (reply.sessionId) markSixDigits(p.id, reply.sessionId); // 로그인에 6자리가 들었다 — 이 진행은 다시 묻지 않는다
    res.append('Set-Cookie', reply.setCookie);
    return seeOther(res, p);
  });

  // 6자리 다시(11-07 F2) — 대시보드 로그인이 살아 있어 비밀번호를 건너뛴 경우 · 확인은 대시보드의 TOTP 다시와 같은 함수(늦춤 · 같은 칸 두 번 거절 · 기록)
  r.post('/approve/step-up', formBody, (req, res) => {
    const now = clock();
    const lang = langOf(req);
    const id = field(req.body, 'id');
    const tokenOk = consumeFormToken(field(req.body, 'form_token'), id, now);
    const p = getPending(id, now);
    if (!p) return send(res, 410, endedPage(lang));
    if (!originOk(req) || !tokenOk) return send(res, 403, formExpiredPage(p, lang));
    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now), { touch: false });
    if (!live) return send(res, 401, loginPage(p, now, lang, APPROVE_TEXT[lang].loginEnded));
    const reply = stepUpRequest(req, { code: field(req.body, 'code') }, mode, now, lang);
    if (reply.status !== 200) {
      if (reply.headers) res.set(reply.headers);
      const msg = typeof reply.body.message === 'string' ? reply.body.message : APPROVE_TEXT[lang].sixFailed;
      return send(res, reply.status, reply.status === 401 ? loginPage(p, now, lang, msg) : sixDigitsPage(p, now, live, lang, msg));
    }
    markSixDigits(p.id, live.session.id);
    return seeOther(res, p);
  });

  r.post('/approve/device-code', formBody, (req, res) => {
    const now = clock();
    const lang = langOf(req);
    const T = APPROVE_TEXT[lang];
    const id = field(req.body, 'id');
    const tokenOk = consumeFormToken(field(req.body, 'form_token'), id, now);
    const p = getPending(id, now);
    if (!p) return send(res, 410, endedPage(lang));
    if (!originOk(req) || !tokenOk) return send(res, 403, formExpiredPage(p, lang));
    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now));
    if (!live) return send(res, 401, loginPage(p, now, lang, T.loginEnded));
    if (!sixDigitsOk(p, live, now)) return seeOther(res, p); // 6자리 다시가 먼저(GET 이 그 화면)
    if (approvedDeviceCount(live.user.id) > 0) return seeOther(res, p); // 그사이 기기가 생겼다 — 이제 번호 길
    const ip = reqIp(req);
    const ua = reqUa(req);
    const direct = hubPcDirect(req);
    const wait = authSlowdown.waitMs(ip, now, direct);
    if (wait > 0) {
      const waitS = Math.ceil(wait / 1000);
      log(EV.auth.slowed, { ip, waitS, route: 'POST /approve/device-code' });
      res.set('retry-after', String(waitS));
      return send(res, 429, deviceCodePage(p, now, lang, T.slowed(waitS)));
    }
    const result = checkDeviceCode(field(req.body, 'device_code'));
    if (result !== 'ok') {
      authSlowdown.fail(ip, now, direct);
      recordAuthEvent({ kind: 'device_code_fail', userId: live.user.id, sessionRef: sessionRef(live.session.id), ip, ua, detail: result }, new Date(now));
      log(EV.auth.deviceCodeFailed, { ip, result }, { group: ip });
      const msg = result === 'rotated' ? T.codeRotated : result === 'missing' ? T.codeMissing : T.codeWrong;
      return send(res, 400, deviceCodePage(p, now, lang, msg));
    }
    authSlowdown.success(ip);
    rotateDeviceCode(); // 한 번 쓰면 새로(P3)
    const made = approveDevice({ userId: live.user.id, via: 'code', bySessionRef: sessionRef(live.session.id), ip, ua }, new Date(now));
    noteDevice(made.device, 'code', live, ip, ua, now);
    res.append('Set-Cookie', deviceCookie(made.token));
    return seeOther(res, p);
  });

  r.post('/approve/decide', formBody, (req, res) => {
    const now = clock();
    const lang = langOf(req);
    const id = field(req.body, 'id');
    const tokenOk = consumeFormToken(field(req.body, 'form_token'), id, now);
    const p = getPending(id, now);
    if (!p) return send(res, 410, endedPage(lang));
    if (!originOk(req) || !tokenOk) return send(res, 403, formExpiredPage(p, lang));
    const live = liveSession(cookieOf(req, SESSION_COOKIE), new Date(now));
    if (!live) return seeOther(res, p);
    const device = liveDevice(cookieOf(req, DEVICE_COOKIE), live.user.id, new Date(now));
    if (!device) return seeOther(res, p);
    const decision = field(req.body, 'decision');
    if (decision !== 'allow' && decision !== 'deny') return send(res, 400, consentPage(p, now, live, lang), formActionFor(p.redirectUri));
    if (decision === 'allow' && !sixDigitsOk(p, live, now)) return seeOther(res, p); // 허용은 6자리를 거친 진행만(거절은 언제나 된다)
    const ip = reqIp(req);
    const ua = reqUa(req);
    const client = p.clientId.slice(0, 8);
    const sref = sessionRef(live.session.id);
    let to: string;
    if (decision === 'allow') {
      to = issueCode(p, { userId: live.user.id, deviceId: device.id }, now).redirectTo;
      recordAuthEvent({ kind: 'oauth_approved', userId: live.user.id, sessionRef: sref, ip, ua, detail: `client=${client} kind=${p.clientKind} device=${hashRef(device.id)}` }, new Date(now));
      log(EV.auth.oauthApproved, { client, ip });
    } else {
      to = denyRedirect(p, 'access_denied', 'the user denied the request');
      recordAuthEvent({ kind: 'oauth_denied', userId: live.user.id, sessionRef: sref, ip, ua, detail: `client=${client} why=user` }, new Date(now));
      log(EV.auth.oauthDenied, { client, ip, why: 'user' });
    }
    dropBrowserRequests(p.id);
    return res.status(302).set({ 'cache-control': 'no-store', 'referrer-policy': 'same-origin' }).location(to).end();
  });

  return r;
}
