// "허브 PC 에서 직접 온 요청인가" — 첫 등록(F8 · C1) · 허브 PC 운영 예외(C1) · 늦춤 면제의 판정 한 곳(docs/DESIGN-hub-auth.md 0-2 · 0-3).
//
// 판정 = **소켓 주소가 루프백(127.0.0.1 · ::1 — normalizeIp 뒤)이고 프록시 표시가 하나도 없다.**
// 왜 표시를 보나: 대시보드 5173 프록시가 `/api` 를 localhost:4001 로 대신 부른다 → 다른 PC 의 대시보드 요청도 소켓은 127.0.0.1 이다.
// 그 프록시는 `/api` 에 늘 X-Forwarded-* 를 붙이고(xfwd · hub-ui/hub-tls-config.ts) 다른 PC 는 그것을 지울 수 없다 → 표시 없음 = 직접.
// ⚠️ 이것만으로 사람(소유자)이라고 믿지 않는다(10-30 C1) — 허브 PC 의 터널 · 포트 전달 하나면 바깥 요청이 표시 없는 루프백이 된다.
//    그래서 첫 등록은 이 판정 + 일회용 코드(src/auth/setup-code.ts) · 운영 예외는 읽기 몇 개만(src/auth/gate.ts).
// 표시 목록은 넓게 잡는다(Forwarded · X-Forwarded-* · X-Real-IP · Via) — 넓으면 허브 PC 의 직접 요청이 "아님"으로 보일 뿐(닫힌 쪽) ·
// 브라우저 · curl 은 이것들을 스스로 붙이지 않는다.
import { normalizeIp, forwardedClaim, NOT_IP_SHAPE } from '../util/client-ip';

const PROXY_MARKS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-real-ip', 'via'];

type Req = { socket: { remoteAddress?: string }; headers: Record<string, string | string[] | undefined> };

export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = normalizeIp(addr);
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

export function hasProxyMarks(headers: Req['headers']): boolean {
  return PROXY_MARKS.some((h) => headers[h] !== undefined);
}

/** 허브 PC 에서 직접(루프백 소켓 + 프록시 표시 없음) */
export function hubPcDirect(req: Req): boolean {
  return isLoopbackAddress(req.socket.remoteAddress) && !hasProxyMarks(req.headers);
}

/**
 * 늦춤 · 기록에 쓰는 "보낸 쪽" — 소켓이 루프백이고 X-Forwarded-For 가 있으면(대시보드 프록시) 그 **오른쪽 끝**(프록시가 본 브라우저 소켓) ·
 * 아니면 소켓 주소. 왼쪽 값은 클라이언트가 써 넣을 수 있어 안 본다. 모양이 아니면 소켓 주소 + 표시.
 */
export function requesterAddress(req: Req): string {
  const sock = req.socket.remoteAddress ? normalizeIp(req.socket.remoteAddress) : 'unknown';
  if (!isLoopbackAddress(sock)) return sock;
  const claim = forwardedClaim(req.headers['x-forwarded-for']);
  if (claim === undefined) return sock;
  return claim === NOT_IP_SHAPE ? `${sock}(프록시 · 주소 모양 아님)` : claim;
}
