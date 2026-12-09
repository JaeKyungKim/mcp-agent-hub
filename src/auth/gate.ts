// REST 관문 — 사람 로그인 1단계의 잠그기 훅 하나(R3 · D3 · C2 · docs/DESIGN-hub-auth.md 0-3 "1단계 잠그기").
//
// 무엇을 막나 = 접근 표(src/auth/access.ts)에서 `today` 에 `session` 이 있는 경로 — 표가 정본이고 이 훅은 그 표만 읽는다(경로마다 손으로
// 검사를 넣지 않는다 · 새 경로는 표에 줄이 생길 때 등급을 받는다). 세션 없이 여는 것(열린 목록 — 공개 9 · 1회용 주소 · inbox · 머신 셸 ·
// GET /machines · /machines/:name · POST /images · showcase 조회 · 로그인 경로)은 `session` 이 없는 줄이다.
//   로그인 모드 off(루프백 전용)            → 아무것도 안 막는다(지금과 같다)
//   계정 0개                               → 아무것도 안 막는다(D3 — 계정이 생기는 순간부터)
//   https_required(LAN 평문) + 계정 ≥ 1    → session 줄 = 401 https_required(인증서를 치운 허브가 열린 채 남지 않게 — 닫힌 쪽)
//   session(LAN HTTPS) + 계정 ≥ 1         → session 줄 = 세션 쿠키 필수(401 login_required) — 허브 PC 직접 + 운영 토큰 머리면 통과(C1) · 쓰기(POST · PUT · PATCH · DELETE)는
//                                           X-CSRF-Token 머리(403 csrf) · step_up 줄은 TOTP 5분 안(403 step_up_required)
// 표에 없는 경로(404 가 될 것 말고)는 세션 줄로 본다 — 닫힌 쪽(접근 표 게이트 시험이 빠진 줄을 먼저 잡는다).
// 거절은 JSON 401/403 — 대시보드의 공통 처리(axios 인터셉터)가 401 이면 로그인 화면으로 간다.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { REST_ACCESS, type Access } from './access';
import { accountCount } from './users';
import { csrfOk, stepUpFresh } from './web-session';
import { sessionOf, type LoginMode } from './mode';
import { hubPcDirect } from './hub-pc';
import { opsTokenOk, OPS_HEADER } from './ops-token';
import { tr } from '../i18n';
import { TLS_CMD } from '../util/tls-command';

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** 이 요청의 표 줄(HEAD 는 GET 을 따른다) · 경로가 없으면(404) undefined */
export function accessOf(req: FastifyRequest, table: Readonly<Record<string, Access>> = REST_ACCESS): Access | 'unrouted' | undefined {
  const url = req.routeOptions?.url;
  if (!url) return 'unrouted';
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  return table[`${method} ${url}`];
}

export type GateVerdict =
  | { pass: true; why: 'off' | 'no_account' | 'open' | 'unrouted' | 'session' | 'ops' }
  | { pass: false; status: number; error: string; message: string };

/** 판정만(순수에 가깝게 — 시험 · 열람 기록이 같이 쓴다) */
export function gateVerdict(req: FastifyRequest, mode: LoginMode, now = new Date()): GateVerdict {
  if (mode === 'off') return { pass: true, why: 'off' };
  const a = accessOf(req);
  if (a === 'unrouted') return { pass: true, why: 'unrouted' };
  if (a && !a.today.includes('session')) return { pass: true, why: 'open' };
  if (accountCount() === 0) return { pass: true, why: 'no_account' };
  if (mode === 'https_required')
    return {
      pass: false,
      status: 401,
      error: 'https_required',
      message: tr`이 허브는 사람 로그인이 켜졌지만 HTTPS 가 아니라 로그인할 수 없습니다 — 허브 PC 에서 인증서를 만들고(${TLS_CMD.cmd}) 다시 띄우세요`,
    };
  // 허브 PC 운영 스크립트 — 직접(루프백 + 프록시 표시 없음) + 키 폴더의 운영 토큰 머리(C1 · src/auth/ops-token.ts)
  if (hubPcDirect(req) && opsTokenOk(req.headers[OPS_HEADER])) return { pass: true, why: 'ops' };
  const live = sessionOf(req);
  if (!live) return { pass: false, status: 401, error: 'login_required', message: tr`로그인이 필요합니다 — 대시보드에서 로그인하세요` };
  if (UNSAFE.has(req.method) && !csrfOk(live.token, req.headers['x-csrf-token']))
    return { pass: false, status: 403, error: 'csrf', message: tr`요청 확인 글자(X-CSRF-Token)가 없거나 맞지 않습니다 — 대시보드를 새로 고치세요` };
  if (a?.today.includes('step_up') && !stepUpFresh(live.session, now))
    return { pass: false, status: 403, error: 'step_up_required', message: tr`영향이 큰 동작입니다 — 인증 앱의 6자리를 다시 넣으세요` };
  return { pass: true, why: 'session' };
}

export function installAuthGate(app: FastifyInstance, mode: LoginMode): void {
  if (mode === 'off') return;
  app.addHook('onRequest', async (req, reply) => {
    const v = gateVerdict(req, mode);
    if (v.pass) return;
    reply.header('cache-control', 'no-store');
    return reply.code(v.status).send({ error: v.error, message: v.message });
  });
}
