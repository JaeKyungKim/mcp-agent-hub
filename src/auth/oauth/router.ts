// 2a-1 4000 OAuth 길 — 메타 둘 · 모르는 client_id 안내 · SDK 핸들러 넷(authorize · token · register · revoke)(docs/DESIGN-auth-2a-1.md 4 절 · P1).
//
// 붙는 자리: src/index.ts — Host 검사 · 본문 해석 다음 · /mcp 앞 · 로그인 모드가 session(LAN + HTTPS)일 때만(그 밖엔 계정 · 승인 화면이 없다).
// issuer = 이 요청이 온 원점(https://<Host>) — 허브는 LAN 주소 · 이름 어느 것으로도 닿는다(I7). 그래서 메타는 SDK mcpAuthRouter 의 고정 문서
//   대신 요청마다 만든다(SDK 핸들러는 그대로 — 매개변수 해석 · S256 · 속도 제한). 원점은 요청 문맥(oauthCtx)으로 provider 까지.
// 모르는 client_id(I14 · 11-04 정함): SDK authorize 는 provider 전에 400 JSON 으로 끝낸다 — 브라우저 사람에게 안 읽힌다 → 그 앞에서 안내 HTML.
// 승인 화면(로그인 · 새 브라우저 · 허용)은 approve.ts(③) — authorize 는 넘김 화면을 그리고 /approve 가 이어받는다.
// ⛔ 경로를 더하면 OAUTH_HTTP_ROUTES 와 src/auth/access.ts MCP_HTTP_ACCESS 에 같이(test/access-gate.test.ts 가 대조한다).
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { authorizationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import { tokenHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/token.js';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { revocationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/revoke.js';
import { clientIpOf } from '../../util/client-ip';
import { getClient } from './store';
import { HubOAuthProvider, oauthCtx, type HubProviderOptions } from './provider';
import { APPROVE_ROUTES, approvalBounce, approveRoutes } from './approve';
import { helpLoginUrl } from '../help-login';
import { LANG_VARY, pickLang, type PageLang } from '../../util/accept-language';

/** 이 라우터가 받는 4000 경로 전부 — 접근 표(MCP_HTTP_ACCESS)와 짝 */
export const OAUTH_HTTP_ROUTES = [
  'GET /.well-known/oauth-authorization-server',
  'GET /.well-known/oauth-protected-resource',
  'GET /.well-known/oauth-protected-resource/mcp',
  'GET /authorize',
  'POST /authorize',
  'POST /token',
  'POST /register',
  'POST /revoke',
  ...APPROVE_ROUTES,
] as const;

const OAUTH_PATHS = ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/authorize', '/token', '/register', '/revoke', '/approve'];
const HOST_SHAPE = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

export interface OAuthRouterOptions extends HubProviderOptions {
  scheme: 'https' | 'http';
  /** SDK 속도 제한 — 기본 켬(IP 단위 · authorize 15분 100 · token 15분 50 · register 1시간 20) · 시험만 false */
  rateLimit?: false;
}

/** 요청이 온 원점 — Host 꼴이 아니면 null(400) */
export function originOf(req: Pick<Request, 'headers'>, scheme: 'https' | 'http'): string | null {
  const host = req.headers.host;
  if (typeof host !== 'string' || !HOST_SHAPE.test(host)) return null;
  return `${scheme}://${host}`;
}

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    revocation_endpoint: `${origin}/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    resource_name: 'MCP Agent Hub',
  };
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 모르는 client_id 안내(I14) — 스크립트 0 · 받은 값을 되싣지 않는다 · help = 로그인 안내 페이지(같은 호스트의 REST 포트)
 *  · 언어 = Accept-Language(다국어 1단계 · 없으면 한국어) */
export function unknownClientPage(help: string | null = null, lang: PageLang = 'ko'): string {
  if (lang === 'en') return unknownClientPageEn(help);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP 로그인 — 모르는 등록</title></head>
<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.6">
<h1 style="font-size:1.3rem">이 머신의 MCP 등록을 허브가 모릅니다</h1>
<p>이 머신의 Claude Code 가 예전에 받은 등록(client_id)을 다시 쓰고 있습니다. 허브가 다시 설치됐거나 DB 를 되돌린 뒤에 생깁니다.</p>
<ol>
<li>그 머신에서 허브 MCP 서버의 <b>이름을 바꿔</b> 다시 넣거나(<code>claude mcp remove</code> → <code>claude mcp add</code>),</li>
<li>그 머신의 <code>~/.claude/.credentials.json</code> 에서 이 허브 서버 칸(<code>mcpOAuth</code> 안)을 지운 뒤</li>
<li>Claude Code 에서 <code>/mcp</code> → 로그인을 다시 하세요.</li>
</ol>
<p>허브는 등록을 지우지 않습니다 — 이 화면이 다시 나오면 허브 관리자에게 알려 주세요.</p>
${help ? `<p>자세한 안내: <a href="${escHtml(help)}">${escHtml(help)}</a></p>` : ''}
</body></html>`;
}

function unknownClientPageEn(help: string | null): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP sign-in — unknown registration</title></head>
<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.6">
<h1 style="font-size:1.3rem">The hub does not know this machine's MCP registration</h1>
<p>Claude Code on this machine is reusing a registration (client_id) it received earlier. This happens after the hub is reinstalled or its DB is rolled back.</p>
<ol>
<li>On that machine, <b>add the hub MCP server again under a new name</b> (<code>claude mcp remove</code> → <code>claude mcp add</code>), or</li>
<li>on that machine, delete this hub server's entry (inside <code>mcpOAuth</code>) from <code>~/.claude/.credentials.json</code>, then</li>
<li>in Claude Code, run <code>/mcp</code> → sign in again.</li>
</ol>
<p>The hub does not delete registrations — if this page appears again, tell the hub administrator.</p>
${help ? `<p>More help: <a href="${escHtml(help)}">${escHtml(help)}</a></p>` : ''}
</body></html>`;
}

function contextMiddleware(scheme: 'https' | 'http') {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = originOf(req, scheme);
    if (!origin) {
      res.status(400).json({ error: 'invalid_request', error_description: 'Host 머리가 없거나 꼴이 아니다' });
      return;
    }
    const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
    oauthCtx.run({ ip: clientIpOf(req), ua, origin }, () => next());
  };
}

export function oauthRouter(o: OAuthRouterOptions): Router {
  const provider = new HubOAuthProvider({ ...o, renderApproval: o.renderApproval ?? approvalBounce });
  const rateLimit = o.rateLimit === false ? (false as const) : { validate: false };
  const r = express.Router();
  r.use(OAUTH_PATHS, contextMiddleware(o.scheme));

  r.get('/.well-known/oauth-authorization-server', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(authServerMetadata(oauthCtx.getStore()!.origin));
  });
  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(protectedResourceMetadata(oauthCtx.getStore()!.origin));
  });

  // 모르는 client_id 면 안내 HTML(I14) — 있으면 SDK 핸들러로
  r.get('/authorize', (req, res, next) => {
    const id = req.query.client_id;
    if (typeof id === 'string' && id.length > 0 && !getClient(id)) {
      res.status(400).setHeader('Cache-Control', 'no-store');
      res.set(LANG_VARY);
      const origin = oauthCtx.getStore()?.origin;
      const lang = pickLang(req.headers['accept-language']);
      res.type('text/html; charset=utf-8').send(unknownClientPage(origin ? helpLoginUrl(origin) : null, lang));
      return;
    }
    next();
  });

  r.use('/authorize', authorizationHandler({ provider, rateLimit }));
  r.use('/token', tokenHandler({ provider, rateLimit }));
  r.use('/register', clientRegistrationHandler({ clientsStore: provider.clientsStore, rateLimit }));
  r.use('/revoke', revocationHandler({ provider, rateLimit }));
  r.use(approveRoutes({ ...(o.now ? { now: o.now } : {}) }));
  return r;
}
