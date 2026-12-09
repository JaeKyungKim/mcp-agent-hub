// 요청을 보낸 쪽의 주소 — **소켓 주소가 기본**이고, `X-Forwarded-For` 는 설정한 앞단이 넣은 것만 믿는다.
//
// 왜: 옛 `clientIpOf`(src/index.ts)는 **누가 보냈든** `X-Forwarded-For` 의 첫 값을 믿었다. 그 헤더는 아무 클라이언트나
// 넣을 수 있어서, LAN 의 누구든 허브 로그의 `ip=` 를 원하는 값으로 바꿀 수 있었다(2026-10-01 발견 · ZeroClaw 비교 ④ ·
// 리포트 #912). 그 값은 로그에만 쓰였지만, 로그가 곧 "어느 기계였나"를 가리는 유일한 근거다(장애는 실패한 그 하나부터).
// ZeroClaw 의 `trust_forwarded_headers` 와 같은 결 — 기본은 안 믿고, 믿을 앞단을 **명시**해야 믿는다.
//
// 설정: `HUB_TRUSTED_PROXIES` = 쉼표로 나눈 **앞단의 소켓 주소**(예: nginx 가 같은 기계면 `127.0.0.1,::1`).
//   부를 때마다 읽는다(files 설정과 같은 결 — 모듈 로드 때 얼리지 않는다).
// ⚠️ 앞단(nginx 등)을 두면 **반드시** 그 주소를 넣을 것 — 안 넣으면 모든 요청이 앞단 주소(대개 127.0.0.1)로 보여
//    로그가 한 주소로 뭉개지고, 사설망 검사(파일 보관소)가 **모두 통과**한다. 그 상태를 알리려고 신뢰 목록 밖에서 온
//    `X-Forwarded-For` 를 처음 볼 때 한 줄을 남긴다.
//
// ⛔ 믿을 때도 **오른쪽부터** 걷는다 — 왼쪽 첫 값은 클라이언트가 직접 써 넣은 값일 수 있다(nginx 의
//    `$proxy_add_x_forwarded_for` 는 받은 헤더 **뒤에** 소켓 주소를 붙인다). 오른쪽에서 처음 만나는 "신뢰 목록 밖"
//    주소가 우리 앞단이 직접 본 상대다.
import { log } from './log';
import { EV } from './log-events';

/** 주소 비교용 정규화 — 소문자 · IPv4-mapped IPv6(`::ffff:a.b.c.d`)를 IPv4 로. */
export function normalizeIp(ip: string): string {
  const a = ip.trim().toLowerCase();
  return a.startsWith('::ffff:') && a.includes('.') ? a.slice(7) : a;
}

/** 주소 모양만 — 이상한 헤더 값이 로그 줄에 그대로 실리지 않게(IPv4·IPv6 문자만 · 길이 상한). */
const IP_SHAPE = /^[0-9a-f:.]{2,45}$/i;

export type ForwardedUse = 'none' | 'used' | 'ignored';

export interface ClientIp {
  ip: string;
  /** none = 헤더 없음 · used = 신뢰 앞단의 헤더로 정함 · ignored = 헤더가 있었지만 신뢰 목록 밖에서 와서 버림 */
  forwarded: ForwardedUse;
}

/** 순수 함수 — 소켓 주소·헤더·신뢰 목록 → 주소. 어떤 입력에도 던지지 않는다. */
export function resolveClientIp(
  socket: string | undefined,
  forwardedFor: string | string[] | undefined,
  trusted: ReadonlySet<string>,
): ClientIp {
  const sock = socket ? normalizeIp(socket) : 'unknown';
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  if (typeof raw !== 'string' || !raw.trim()) return { ip: sock, forwarded: 'none' };
  if (!trusted.has(sock)) return { ip: sock, forwarded: 'ignored' };
  const hops = raw.split(',').map((h) => normalizeIp(h)).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) {
    const h = hops[i];
    if (trusted.has(h)) continue;
    // 모양이 아니면 그 너머는 못 믿는다 — 소켓 주소(= 신뢰 앞단)로 남긴다.
    return IP_SHAPE.test(h) ? { ip: h, forwarded: 'used' } : { ip: sock, forwarded: 'used' };
  }
  return { ip: sock, forwarded: 'used' };
}

/** 모양이 아닌 주장 — 헤더 값을 로그 줄에 그대로 싣지 않는다. */
export const NOT_IP_SHAPE = '(모양 아님)';

/**
 * `X-Forwarded-For` 가 **주장하는** 상대 = 오른쪽 끝 값(보낸 쪽이 "나에게 붙은 것은 이 주소"라고 적은 칸 — 대시보드 5173 프록시
 * (`hub-ui/hub-tls-config.ts` 의 xfwd)는 브라우저 소켓 주소를 여기에 붙인다).
 * ⛔ **판정에 쓰지 않는다** — 기록(`[HTTP] Clients(5m)` 의 자기신고)에만. 믿을 앞단이면 resolveClientIp 가 이미 그 값을 쓴다.
 * 헤더가 없으면 undefined · 모양이 아니면 NOT_IP_SHAPE.
 */
export function forwardedClaim(forwardedFor: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const hops = raw.split(',').map((h) => normalizeIp(h)).filter(Boolean);
  const last = hops[hops.length - 1];
  return last && IP_SHAPE.test(last) ? last : NOT_IP_SHAPE;
}

/** `HUB_TRUSTED_PROXIES` → 정규화한 집합(비어 있으면 아무도 안 믿는다). */
export function trustedProxies(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const v = env.HUB_TRUSTED_PROXIES;
  if (!v) return new Set();
  return new Set(
    v
      .split(',')
      .map((s) => normalizeIp(s))
      .filter(Boolean),
  );
}

let warnedIgnored = false;

/** express·Fastify 요청 공용 — 둘 다 `socket.remoteAddress` 와 `headers` 가 있다. */
export function clientIpOf(req: {
  socket: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
}): string {
  const r = resolveClientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedProxies());
  // ⚠️ 루프백에서 온 것은 **경고하지 않고 플래그도 안 쓴다**(10-23) — 대시보드 5173 프록시가 `/api` 에 늘 xfwd 로 붙여서, 한 개 플래그면
  //    재기동 뒤 대시보드가 먼저 플래그를 써 버려 그 뒤 LAN 기계가 4000(MCP · Clients(5m) 대상 아님)에 넣은 헤더의 흔적이 0 이 되고,
  //    정상인데도 재기동마다 error 쪽에 한 줄이 생긴다. 루프백의 주장은 `[HTTP] Clients(5m)` 의 자기신고 칸(`…←127.0.0.1`)에 남는다.
  //    대가: 같은 PC 의 nginx 를 신뢰 목록 없이 둔 경우도 이 줄로는 못 본다(대시보드 프록시와 가를 수 없다) — 그 칸으로 본다.
  const loopback = r.ip === '127.0.0.1' || r.ip === '::1';
  if (r.forwarded === 'ignored' && !loopback && !warnedIgnored) {
    warnedIgnored = true;
    log(EV.net.forwardedIgnored, { ip: r.ip });
  }
  return r.ip;
}
