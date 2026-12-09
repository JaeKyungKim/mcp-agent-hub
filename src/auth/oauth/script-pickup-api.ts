// 2a-2 ② 스크립트 토큰 받는 주소(POST /script-token · 4001 · 열린 줄 — 받는 표가 곧 자격 · docs/DESIGN-auth-2a-2.md 5-2).
//   Authorization: Bearer hubsp_<받는 표> → 200 text/plain 스크립트 토큰(한 번 · no-store · 끝 줄바꿈 없음 — 받는 명령이 곧바로 파일에 쓴다)
//                                         · 401 pickup_invalid(모름 · 썼음 · 10분 지남 · 다른 주소 — 어느 칸인지는 말하지 않는다 · 로그에만)
//                                         · 401 login_ended(그 사이 가족이 끝났다)
// 로그인 모드 session(LAN + HTTPS)일 때만 — 평문이면 토큰이 그대로 흐른다(1단계 modeRefusal).
// 주소 = clientIpOf — 표를 받은 MCP 세션의 주소(4000 /mcp 문과 같은 함수)와 견준다.
// 만들면 그 가족의 옛 스크립트 토큰은 replaced → 그 토큰으로 묶인 MCP 세션을 닫는다(원칙 ① · closeAuthSessions).
// ⛔ 받는 표 · 토큰을 로그 · 기록에 싣지 않는다(토큰 id · 가족 id 만 · I13).
import { clientIpOf } from '../../util/client-ip';
import { log } from '../../util/log';
import { EV } from '../../util/log-events';
import { notifyAuthChanged } from '../auth-changes';
import { modeRefusal, type AuthReply } from '../login';
import { closeAuthSessions } from '../mcp-gate';
import { reqUa, type LoginMode } from '../mode';
import { recordAuthEvent } from '../users';
import { claimPickup } from './script-pickup';
import { bearerOf } from '../bearer';
import { createScriptToken } from './script-tokens';
import { getFamily } from './store';
import { clientLabel, noticeText, raiseNotice } from '../notices';
import { tr } from '../../i18n';

type Req = {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

/** 성공 = 바디가 토큰 글자 그대로(text/plain) · 그 밖은 JSON(AuthReply) */
export type PickupReply = { status: 200; text: string } | AuthReply;

const refuse = (error: string, message: string): AuthReply => ({ status: 401, body: { error, message } });

/** POST /script-token — Authorization: Bearer <받는 표> · 표를 받은 세션의 주소에서만 · 한 번 */
export function scriptPickupRequest(req: Req, mode: LoginMode, now = new Date()): PickupReply {
  const refused = modeRefusal(mode);
  if (refused) return refused;
  const ip = clientIpOf(req);
  const c = claimPickup(bearerOf(req.headers.authorization), ip, now.getTime());
  if (!c.ok) {
    log(EV.auth.scriptPickupRejected, { reason: c.reason, ip }, { group: ip });
    if (c.reason === 'other_ip') {
      recordAuthEvent({ kind: 'script_pickup_other_ip', ip, ua: reqUa(req), detail: `bound=${c.boundIp}` }, now);
      // 경고판 · 에이전트 경유 알림(2a-2 ⑤) — 받는 표를 가진 쪽만 여기 온다(표가 샜다) · 대상 = 그 가족의 클라이언트
      const clientId = getFamily(c.familyId)?.clientId;
      if (clientId)
        raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: clientId }, text: noticeText.pickupOtherIp(clientLabel(clientId), c.boundIp, ip) }, now);
    }
    return refuse('pickup_invalid', tr`받는 명령이 맞지 않습니다(한 번 · 10분 · 표를 받은 머신에서만) — 에이전트가 issue_script_token 을 다시 부르세요`);
  }
  const r = createScriptToken({ familyId: c.familyId, note: c.note, agent: c.agent, ip }, now);
  if (!r.ok) {
    log(EV.auth.scriptPickupRejected, { reason: r.reason, ip }, { group: ip });
    return refuse('login_ended', tr`이 로그인이 끝났습니다 — Claude Code 에서 /mcp 로 다시 로그인한 뒤 issue_script_token 을 다시 부르세요`);
  }
  for (const id of r.replaced) closeAuthSessions({ scriptTokenId: id }, 'replaced');
  recordAuthEvent(
    { kind: 'script_token_issued', userId: r.userId, ip, ua: reqUa(req), detail: `${r.row.id} fam=${c.familyId} replaced=${r.replaced.length}` },
    now,
  );
  log(EV.auth.scriptTokenIssued, { token: r.row.id, family: c.familyId, ip, replaced: r.replaced.length });
  notifyAuthChanged();
  return { status: 200, text: r.token };
}
