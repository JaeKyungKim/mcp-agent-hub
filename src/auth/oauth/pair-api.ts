// 2a-1 ⑥ 짝짓기 REST — 그 머신이 부르는 두 줄(4001 · 열린 줄 · docs/DESIGN-auth-2a-1.md 7 절). 몸통은 pairing.ts(메모리).
//   POST /pair { name, owner }      → 201 { id, number, secret, expiresAt, pollMs, ip } · 상한 429 · 이름 없음 400
//     (ip = 허브가 본 요청 주소 = 대시보드 줄의 주소 — 설정 스크립트가 사람에게 전할 줄에 싣는다 · 11-18 2a-3 10)
//   GET  /pair/:id  Bearer <secret> → 200 { state: pending | denied | delivered } · approved = { state, token, tokenId, tokenExpiresAt } 한 번 ·
//                                     410 expired · 404(모르는 id · 틀린 비밀 — 있는지 안 알린다) · 403 other_ip(요청한 주소가 아니다)
// 로그인 모드 session(LAN + HTTPS)일 때만 — 평문이면 비밀 · 토큰이 그대로 흐른다(1단계 modeRefusal) · 계정이 0개면 허용할 사람이 없다(409).
// 주소 = clientIpOf(4000 /mcp 문이 기기 토큰의 묶인 주소와 견주는 것과 같은 함수 — src/auth/mcp-gate.ts).
// ⛔ 로그인 없는 요청은 DB 에 쓰지 않는다(P2) — 요청 · 상한은 로그만 · auth_events 는 비밀을 낸 쪽(다른 주소 · 받아 감)과 대시보드 결정만.
// ⛔ 비밀 · 토큰 · 번호를 로그에 싣지 않는다(응답에 한 번).
import { clientIpOf } from '../../util/client-ip';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { modeRefusal, type AuthReply } from '../login';
import { reqUa, type LoginMode } from '../mode';
import { accountCount, recordAuthEvent } from '../users';
import { createPairing, PAIR_MS, PAIR_POLL_MS, pollPairing } from './pairing';
import { bearerOf } from '../bearer';
import { noticeText, raiseNotice } from '../notices';
import { tr } from '../../i18n';

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}): AuthReply => ({ status, body: { error, message, ...extra } });

function open(mode: LoginMode): AuthReply | null {
  const refused = modeRefusal(mode);
  if (refused) return refused;
  if (accountCount() === 0) return err(409, 'no_account', tr`허브에 아직 계정이 없어 허용할 사람이 없습니다 — 허브 PC 에서 첫 등록을 먼저 하세요`);
  return null;
}

/** POST /pair — { name, owner }(머신이 밝힌 값 · 자기신고) */
export function pairStartRequest(req: Req, body: unknown, mode: LoginMode, now = Date.now()): AuthReply {
  const closed = open(mode);
  if (closed) return closed;
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const ip = clientIpOf(req);
  const r = createPairing({ name: b.name, owner: b.owner, ip, ua: reqUa(req) }, now);
  if (!r.ok) {
    if (r.reason === 'bad_name') return err(400, 'bad_name', tr`name(이 머신의 이름 · 100자까지)이 필요합니다`);
    log(EV.auth.pairLimited, { reason: r.reason, ip }, { group: ip });
    return {
      ...err(429, r.reason, tr`짝짓기 요청이 너무 많습니다(열린 요청 · 이 주소의 열린 요청 · 이 주소의 1시간 상한) — 잠시 뒤 다시`, { retryAfterS: 60 }),
      headers: { 'retry-after': '60' },
    };
  }
  log(EV.auth.pairRequested, { id: r.req.id, ip, name: r.req.name });
  return {
    status: 201,
    body: { id: r.req.id, number: r.req.number, secret: r.secret, expiresAt: new Date(r.req.createdAt + PAIR_MS).toISOString(), pollMs: PAIR_POLL_MS, ip: r.req.ip },
  };
}

/** GET /pair/:id — Authorization: Bearer <secret> · 요청한 주소에서만 */
export function pairPollRequest(req: Req, id: string, mode: LoginMode, now = Date.now()): AuthReply {
  const refused = modeRefusal(mode);
  if (refused) return refused;
  const ip = clientIpOf(req);
  const p = pollPairing(id, bearerOf(req.headers.authorization), ip, now);
  switch (p.kind) {
    case 'not_found':
      return err(404, 'not_found', tr`그 짝짓기 요청이 없습니다(끝났거나 허브가 다시 떴습니다) — 처음부터 다시 하세요`);
    case 'expired':
      return { status: 410, body: { state: 'expired', message: tr`10분이 지났습니다 — 처음부터 다시 하세요` } };
    case 'other_ip':
      recordAuthEvent({ kind: 'pair_other_ip', ip, ua: reqUa(req), detail: `${p.req.id} bound=${p.req.ip}` }, new Date(now));
      log(EV.auth.pairOtherIp, { id: p.req.id, bound: p.req.ip, ip });
      // 경고판 · 에이전트 경유 알림(2a-2 ⑤) — 비밀을 가진 쪽만 여기 온다(짝짓기 비밀이 샜다) · 대상 = 그 요청(기기 칸에 요청 id)
      raiseNotice({ kind: 'other_ip', target: { kind: 'device', ref: p.req.id }, text: noticeText.pairOtherIp(p.req.name, p.req.ip, ip) }, new Date(now));
      return err(403, 'other_ip', tr`짝짓기를 요청한 주소에서만 받아 갈 수 있습니다`);
    case 'pending':
      return { status: 200, body: { state: 'pending', expiresAt: new Date(p.req.createdAt + PAIR_MS).toISOString() } };
    case 'denied':
    case 'delivered':
      return { status: 200, body: { state: p.kind } };
    case 'approved':
      recordAuthEvent({ kind: 'device_paired', userId: p.req.approvedUserId, sessionRef: p.req.decidedBy, ip, ua: reqUa(req), detail: `${p.tokenId} name=${p.req.name}` }, new Date(now));
      log(EV.auth.devicePaired, { token: p.tokenId, ip, name: p.req.name });
      return { status: 200, body: { state: 'approved', token: p.token, tokenId: p.tokenId, tokenExpiresAt: p.expiresAt } };
  }
}
