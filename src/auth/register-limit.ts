// register_agent 속도 제한(2a-2 ④ · docs/DESIGN-auth-2a-2.md 9 절 · Q6 · 체크리스트 ⑤ · ZeroClaw ⑤ 의 속도 제한 몫).
//
// 키 = 기기 키(인증 — OAuth 클라이언트 · 기기 토큰 · 스크립트 토큰은 그 가족의 클라이언트) › 세션 주소(인증 없음 · 운영) ·
//   1시간 창에 **새 ID 10 · 같은 ID 다시 등록 30**(창 = 메모리 · src/util/rate-window.ts · 재기동이면 0).
// 넘으면 툴 오류 register_rate_limited(retry_after_s) — ⛔ 401 금지(Claude Code 가 OAuth 로 받아 서버를 failed 로 둔다 · #1964 §05) ·
//   경고 줄(키로 묶음) · 아무것도 쓰지 않는다(워크스페이스 · 프로젝트도).
// 허브 PC 직접(세션을 연 요청이 루프백 + 프록시 표시 없음 — hub-pc.ts · session-auth.ts 의 hubPc)은 **세기만**(1단계 늦춤 면제와 같은 결 ·
//   넘으면 정보 줄 하나) · 세션 없는 부름(시험이 핸들러를 바로 부름)은 대상 아님.
// 실측(11-06 · 로그 열넷 10-12 ~ 11-06): 모든 클라이언트를 합쳐 시간당 최대 4번 — 상한은 고장 난 루프 · 몰아치기만 잡는다.
// 세션의 로그인은 부르는 쪽이 신원 해석기(principal.ts)로 읽어 넘긴다(session-auth.ts 를 직접 읽지 않는다 · 정적 게이트).
import { deviceKeyOf, type SessionAuth } from '../mcp/session-auth';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { RateWindow } from '../util/rate-window';

export const REGISTER_WINDOW_MS = 60 * 60 * 1000;
export const REGISTER_NEW_PER_HOUR = 10;
export const REGISTER_AGAIN_PER_HOUR = 30;

/** new = 처음 보는 에이전트 ID · again = 이미 있는 ID 를 다시 등록(세션 id 새로) */
export type RegisterKind = 'new' | 'again';

export type RegisterTake = { ok: true } | { ok: false; kind: RegisterKind; limit: number; retryAfterS: number };

const windows: Record<RegisterKind, RateWindow> = {
  new: new RateWindow(REGISTER_WINDOW_MS),
  again: new RateWindow(REGISTER_WINDOW_MS),
};

const LIMITS: Record<RegisterKind, number> = { new: REGISTER_NEW_PER_HOUR, again: REGISTER_AGAIN_PER_HOUR };

/** 세는 키 — 기기 키가 있으면 그것(같은 머신의 Claude Code 들이 같이 쓴다) · 없으면 세션 주소(인증 없음 · 운영) */
export function registerKeyOf(login: SessionAuth): string {
  const k = deviceKeyOf(login);
  return k ? `${k.kind}:${k.ref}` : `ip:${login.ip}`;
}

/** 줄에 싣는 키 — 클라이언트 id 는 앞 12자 */
const shownKey = (key: string) => (key.startsWith('client:') ? key.slice(0, 'client:'.length + 12) : key);

/**
 * 등록 한 번을 센다 — 상한 안이면 세고 ok · 넘으면 세지 않고 거절(retry_after_s) · 허브 PC 직접은 넘어도 ok(정보 줄만) ·
 * 세션 로그인이 없으면(세션 없는 부름) 세지 않고 ok.
 */
export function takeRegister(login: SessionAuth | undefined, kind: RegisterKind, agentId: string, now = Date.now()): RegisterTake {
  if (!login) return { ok: true };
  const key = registerKeyOf(login);
  const limit = LIMITS[kind];
  const r = windows[kind].take(key, limit, now);
  if (r.ok) return r;
  const agent = agentId.slice(0, 200);
  if (login.hubPc) {
    log(EV.agents.registerLimitExempt, { kind, limit, key: shownKey(key), agent }, { group: key });
    return { ok: true };
  }
  const retryAfterS = Math.max(1, Math.ceil(r.retryAfterMs / 1000));
  log(EV.agents.registerLimited, { kind, limit, key: shownKey(key), agent, retryS: retryAfterS }, { group: key });
  return { ok: false, kind, limit, retryAfterS };
}

/** 모두 잊는다 — 재기동과 같은 상태(시험) */
export function resetRegisterLimits(): void {
  windows.new.reset();
  windows.again.reset();
}
