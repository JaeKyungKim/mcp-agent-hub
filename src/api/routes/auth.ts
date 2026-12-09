// 사람 로그인 경로(1단계 · docs/DESIGN-hub-auth.md 0-2 · 0-3) — 4001 이 직접 내준다.
//   /setup · /setup/finish — 첫 등록 · 다시 정하기(허브 PC 에서 직접 + 일회용 코드 · src/auth/setup.ts)
//   /auth/me · login · logout · step-up · sessions — 대시보드 로그인 · 세션(src/auth/login.ts)
//   /auth/overview · families · device-tokens · devices · approvals · pairings — 접속 기기 탭의 MCP 로그인 · 기기(2a-1 ⑤ ⑥ · src/auth/oauth/dashboard.ts)
//   /auth/notices/:id/ack — 경고판 확인(2a-2 ⑤ · 개요의 notices[] · src/auth/notices.ts)
//   /pair · /pair/:id — 화면 없는 머신의 짝짓기(열린 줄 · 2a-1 ⑥ · src/auth/oauth/pair-api.ts)
//   /script-token — 스크립트 토큰 받는 주소(열린 줄 · 받는 표가 곧 자격 · 2a-2 ② · src/auth/oauth/script-pickup-api.ts)
//   /help/login — 로그인 안내 페이지(열린 줄 · 정적 HTML · 2a-1 ⑦ · src/auth/help-login.ts)
// 경로마다 src/auth/access.ts 에 한 줄(test/access-gate.test.ts).
import type { FastifyInstance } from 'fastify';
import { setupGate, stepOneHtml, setupStart, setupFinish, SETUP_HEADERS } from '../../auth/setup';
import { reqUa, type LoginMode } from '../../auth/mode';
import { loginRequest, logoutRequest, meRequest, revokeRequest, sessionsRequest, stepUpRequest, type AuthReply } from '../../auth/login';
import type { FastifyReply } from 'fastify';
import { pairPollRequest, pairStartRequest } from '../../auth/oauth/pair-api';
import { scriptPickupRequest } from '../../auth/oauth/script-pickup-api';
import { HELP_HEADERS, HELP_LOGIN_PATH, helpLoginHtml } from '../../auth/help-login';
import { hubTls } from '../../util/hub-tls';
import { hubApiPort } from '../../util/ports';
import { pickLang } from '../../util/accept-language';
import {
  ackNoticeRequest,
  decideApprovalRequest,
  decidePairingRequest,
  extendDeviceTokenRequest,
  extendFamilyRequest,
  overviewRequest,
  attentionRequest,
  revokeBrowserRequest,
  revokeDeviceTokenRequest,
  revokeFamilyRequest,
  revokeScriptTokenRequest,
} from '../../auth/oauth/dashboard';

function send(reply: FastifyReply, r: AuthReply) {
  reply.header('cache-control', 'no-store');
  if (r.setCookie) reply.header('set-cookie', r.setCookie);
  if (r.headers) reply.headers(r.headers);
  return reply.code(r.status).send(r.body);
}

/** 양식 본문(application/x-www-form-urlencoded) → 글자 칸들 — /setup 양식만 쓴다(16KB 상한) */
function formOf(body: unknown): Record<string, string> {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, string>) : {};
}

export function registerAuthRoutes(app: FastifyInstance, mode: LoginMode) {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 16 * 1024 }, (_req, body, done) => {
    const out: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(String(body))) if (!(k in out)) out[k] = v;
    done(null, out);
  });

  app.get('/setup', async (req, reply) => {
    reply.headers(SETUP_HEADERS);
    const g = setupGate(req, mode);
    if (!g.ok) return reply.code(g.status).send(g.html);
    return reply.send(stepOneHtml(Date.now(), undefined, undefined, pickLang(req.headers['accept-language'])));
  });

  app.post('/setup', async (req, reply) => {
    reply.headers(SETUP_HEADERS);
    const g = setupGate(req, mode);
    if (!g.ok) return reply.code(g.status).send(g.html);
    const r = await setupStart(req, formOf(req.body));
    return reply.code(r.status).send(r.html);
  });

  app.post('/setup/finish', async (req, reply) => {
    reply.headers(SETUP_HEADERS);
    const g = setupGate(req, mode);
    if (!g.ok) return reply.code(g.status).send(g.html);
    const r = setupFinish(req, formOf(req.body), reqUa(req));
    if (r.setCookie) reply.header('set-cookie', r.setCookie);
    return reply.code(r.status).send(r.html);
  });

  app.get('/auth/me', async (req, reply) => send(reply, meRequest(req, mode)));
  app.post('/auth/login', async (req, reply) => send(reply, await loginRequest(req, req.body, mode)));
  app.post('/auth/logout', async (req, reply) => send(reply, logoutRequest(req, mode)));
  app.post('/auth/step-up', async (req, reply) => send(reply, stepUpRequest(req, req.body, mode)));
  app.get('/auth/sessions', async (req, reply) => send(reply, sessionsRequest(req, mode)));
  app.delete<{ Params: { ref: string } }>('/auth/sessions/:ref', async (req, reply) => send(reply, revokeRequest(req, req.params.ref, mode)));

  // 2a-1 ⑤ — 세션 · CSRF · step_up 은 관문 훅이 표로 건다 · 새 브라우저 허용은 승인된 기기까지(몸통)
  app.get('/auth/overview', async (req, reply) => send(reply, overviewRequest(req, mode)));
  // 머리 띠 · 탭 배지의 수 둘(11-14 #2211 인증-6) — overview 와 같은 셈 · 세션(관문 표)
  app.get('/auth/attention', async (req, reply) => send(reply, attentionRequest(req, mode)));
  app.post<{ Params: { ref: string } }>('/auth/families/:ref/revoke', async (req, reply) => send(reply, revokeFamilyRequest(req, req.params.ref, mode)));
  app.post<{ Params: { ref: string } }>('/auth/families/:ref/extend', async (req, reply) => send(reply, extendFamilyRequest(req, req.params.ref, mode)));
  app.post<{ Params: { ref: string } }>('/auth/device-tokens/:ref/extend', async (req, reply) => send(reply, extendDeviceTokenRequest(req, req.params.ref, mode)));
  app.post<{ Params: { ref: string } }>('/auth/device-tokens/:ref/revoke', async (req, reply) => send(reply, revokeDeviceTokenRequest(req, req.params.ref, mode)));
  app.post<{ Params: { ref: string } }>('/auth/devices/:ref/revoke', async (req, reply) => send(reply, revokeBrowserRequest(req, req.params.ref, mode)));
  app.post<{ Params: { id: string } }>('/auth/approvals/:id', async (req, reply) => send(reply, decideApprovalRequest(req, req.params.id, req.body, mode)));
  app.post<{ Params: { id: string } }>('/auth/pairings/:id', async (req, reply) => send(reply, decidePairingRequest(req, req.params.id, req.body, mode)));
  // 경고판 확인(2a-2 ⑤ · src/auth/notices.ts) — 세션 + CSRF(관문) · TOTP 다시는 안 묻는다
  app.post<{ Params: { id: string } }>('/auth/notices/:id/ack', async (req, reply) => send(reply, ackNoticeRequest(req, req.params.id, mode)));
  // 스크립트 토큰 하나 회수(2a-2 ⑥) — 세션 + CSRF + step_up(관문) · 가족은 그대로
  app.post<{ Params: { ref: string } }>('/auth/script-tokens/:ref/revoke', async (req, reply) => send(reply, revokeScriptTokenRequest(req, req.params.ref, mode)));

  // 2a-1 ⑥ 짝짓기 — 그 머신이 부른다(열린 줄 · 비밀 + 요청한 주소 · 로그인 모드 session 일 때만)
  app.post('/pair', async (req, reply) => send(reply, pairStartRequest(req, req.body, mode)));
  app.get<{ Params: { id: string } }>('/pair/:id', async (req, reply) => send(reply, pairPollRequest(req, req.params.id, mode)));

  // 2a-2 ② 스크립트 토큰 받는 주소 — 받는 표가 곧 자격(열린 줄 · src/auth/oauth/script-pickup-api.ts) · 성공은 토큰 글자 그대로(text/plain)
  app.post('/script-token', async (req, reply) => {
    const r = scriptPickupRequest(req, mode);
    if ('text' in r) return reply.header('cache-control', 'no-store').type('text/plain; charset=utf-8').code(200).send(r.text);
    return send(reply, r);
  });

  // 2a-1 ⑦ 로그인 안내 — 명령 줄의 허브 주소는 이 요청의 Host(엄격한 모양만) · 지문 = 허브 인증서의 CA
  app.get(HELP_LOGIN_PATH, async (req, reply) => {
    reply.headers(HELP_HEADERS);
    return reply.send(
      helpLoginHtml({ hostHeader: req.headers.host, apiPort: hubApiPort(), fingerprint: hubTls()?.fingerprint256 ?? null, mode, lang: pickLang(req.headers['accept-language']) }),
    );
  });
}
