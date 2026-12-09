// REST 요청량 집계 — **판정만** 순수 함수, 상태는 이 모듈이 소유한다.
//
// ── 왜 있나 (2026-09-18 측정) ──────────────────────────────────────────────
// `Fastify({ logger: false })` 라 REST 요청이 로그에 **한 줄도 안 남았다**. 그래서:
//   ① 대시보드가 몇 개 열려 있는지, 어느 탭인지 알 수단이 0
//   ② 폴링 부하를 줄이는 개선을 넣어도 **얼마나 줄었는지 확인할 방법이 없다**
// 실측된 부하: 실제 이벤트가 시간당 약 2건인데 대시보드는 시간당 2,160회 묻는다
// (720주기 × 3콜 · 한 주기 262KB 중 `messages` 가 250.9KB). 이걸 안 보이게 두면
// 고쳐도 고친 줄 모른다.
//
// ── 왜 전량 로깅이 아닌가 ─────────────────────────────────────────────────
// ⛔ `logger: true` 로 켜면 시간당 2,160줄 · 하루 5만 줄이라 **MCP 로그를 덮는다.**
// 이 저장소의 "로그는 churn 0" 원칙대로 5분 창으로 집계해 한 줄만 찍는다
// (MCP 쪽 `Calls(5m)` 와 같은 형태 — 포맷도 그 함수를 그대로 쓴다).

import { NOT_IP_SHAPE, forwardedClaim, resolveClientIp, trustedProxies } from '../util/client-ip';

/**
 * 집계 키. **경로 패턴**을 쓴다(`/reports/:id`), 원시 URL 이 아니라.
 *
 * ⚠️ 원시 URL 을 쓰면 `?workspace=...&limit=50` 과 `/reports/563` 같은 것이 **호출마다
 * 다른 키**가 되어 집계가 무의미해진다(키가 요청 수만큼 늘어 한 줄이 수천 자가 된다).
 * 패턴을 쓰면 "어느 엔드포인트가 몇 번"이라는 원래 질문에 정확히 답한다.
 *
 * `routeUrl` 이 없는 경우 = 매칭된 라우트가 없다(404). 그것도 **세어야** 한다 —
 * UI 가 없는 엔드포인트를 부르고 있다는 신호이고, 2026-09-09 에 실제로 그런 사고가 있었다
 * (백엔드보다 hub-ui 를 먼저 배포해 Search 탭이 404 를 받았다).
 */
export function requestKey(method: string, routeUrl: string | undefined): string {
  return `${method} ${routeUrl ?? '(no route)'}`;
}

/** 직전 창의 요청 수. `drainReqCounts()` 로만 비운다. */
const counts: Record<string, number> = {};

export function countRequest(method: string, routeUrl: string | undefined): void {
  const k = requestKey(method, routeUrl);
  counts[k] = (counts[k] ?? 0) + 1;
}

/**
 * 스냅샷을 돌려주고 **비운다**. 읽기와 비우기를 갈라 두면 호출자가 비우는 것을 잊어
 * 수가 영원히 누적되는 사고가 난다 — 한 번에 한다.
 */
export function drainReqCounts(): Record<string, number> {
  const snapshot = { ...counts };
  for (const k of Object.keys(counts)) delete counts[k];
  return snapshot;
}

// ── 무본문 304 (싼 변경 토큰이 실제로 듣고 있나) ──────────────────────────────
// ⚠️ (a) 에이전트용 `/sse` 가 **수신자 0인 채 몇 달을 돌았다**. 그 전례 때문에 새 기제를
// 넣을 때는 **세는 자리를 처음부터** 둔다(`/sse/monitor/status` 의 `monitors: N` 과 같은 결).
// 이 수가 0 인데 요청은 오고 있으면 판정이 안 듣는 것이다 — 예를 들어 옛 번들 탭이 조건부
// 요청을 안 보내거나(`If-None-Match` 없음), drizzle/0025 가 안 적용돼 fail-open 중이다.
let cheap304 = 0;

/** 본문을 만들지 않고 304 로 끝낸 요청. `src/api/change-token.ts` 만 부른다. */
export function countCheap304(): void {
  cheap304 += 1;
}

/** 스냅샷을 돌려주고 **비운다**(drainReqCounts 와 같은 규약 — 읽기와 비우기를 가르지 않는다). */
export function drainCheap304(): number {
  const n = cheap304;
  cheap304 = 0;
  return n;
}

// ── 누가 부르나 (2026-10-23 · docs/DESIGN-rest-lock.md §2-1 "IP별 기록") ──────────────────────
// 위 집계는 **경로만** 센다 — 어느 주소가 부르는지가 없어 CORS `*` 제거(G3) · 4000 `/sse` 닫기(G7) · LAN 허용 목록(G2)을
// 정할 근거가 없었다. 같은 5분 창에 한 줄 더(`[HTTP] Clients(5m)`) — 셋을 따로 센다:
//   ① 주소 = resolveClientIp(src/util/client-ip.ts)의 주소 — 소켓이 기본 · 다른 로그의 `ip=` · 사설망 검사와 **같은 값**
//   ② Origin = 브라우저가 붙인 출처(교차 출처 요청 = CORS 를 실제로 쓰는 쪽). ⚠️ 같은 출처라도 POST·PUT·PATCH·DELETE 엔
//      브라우저가 붙인다 — 대시보드 자기 출처(https://<허브>:5173)가 쓰기 경로에 보이는 것은 정상이다
//   ③ 자기신고 = **믿지 않은** X-Forwarded-For 의 주장(`주장←보낸 주소`). 대시보드 5173 프록시는 소켓이 루프백이라 ① 로는
//      누가 열었는지 안 보인다 → 프록시가 붙인(xfwd) 원래 주소를 여기서 본다. ⛔ 판정에 쓰지 않는다 — HUB_TRUSTED_PROXIES 의
//      앞단이 보낸 것이면 그 값은 이미 ① 이다(그땐 자기신고가 아니다)
// ⚠️ **요청이 들어올 때** 센다(onRequest) — 응답이 끝날 때는 클라이언트가 먼저 끊은 긴 요청(SSE · 대기 주소)의 소켓 주소가
//    이미 사라져 있다(Node: 끊긴 소켓의 remoteAddress = undefined · 10-23 확인). 그래서 total 이 Reqs(5m) 와 창 경계에서 조금 다를 수 있다.
// 요청마다 하는 일 = 맵 증가 셋까지. 키(주소 · 출처)는 헤더라 아무나 늘릴 수 있어 칸마다 키 수에 상한을 둔다(넘친 요청은 한 칸에).

/** 창 하나 — 키(주소 · 출처 · 자기신고) → 경로 패턴(requestKey) → 수. */
export type Tally = Record<string, Record<string, number>>;

export interface ClientSnapshot {
  clients: Tally;
  origins: Tally;
  forwarded: Tally;
}

/** 칸마다 창당 키 수 상한 — 넘친 요청은 OVERFLOW_KEY 한 칸에 모은다(메모리 상한 · 줄 상한은 아래 CLIENT_LINE_MAX). */
export const MAX_TRACKED_KEYS = 200;
/** 넘친 칸의 이름 — 한글이라 정리한 헤더 값(출력 가능한 ASCII 만)이나 주소와 겹칠 수 없다. */
export const OVERFLOW_KEY = '(상한 넘음)';
/** Origin 키 글자 상한. */
export const MAX_ORIGIN_CHARS = 100;

/** 한 줄에 싣는 수 — 주소 · 출처 · 자기신고 각각 상위 몇 개 + 키마다 경로 상위 몇 개(나머지는 `+K more`). */
export const CLIENT_LINE_MAX = { clients: 10, origins: 5, forwarded: 10, paths: 3 };

type TallyMap = Map<string, Map<string, number>>;
// Map 으로 둔다 — 키가 헤더 값이라 `__proto__` 같은 이름이 와도 객체 원형을 건드리지 않는다.
const clients: TallyMap = new Map();
const origins: TallyMap = new Map();
const forwarded: TallyMap = new Map();

function bump(t: TallyMap, key: string, path: string): void {
  let paths = t.get(key);
  if (!paths) {
    if (t.size >= MAX_TRACKED_KEYS && key !== OVERFLOW_KEY) return bump(t, OVERFLOW_KEY, path);
    paths = new Map();
    t.set(key, paths);
  }
  paths.set(path, (paths.get(path) ?? 0) + 1);
}

/**
 * Origin 헤더 → 키. 출력 가능한 ASCII 만 · 줄의 구분자(`,` `=` `(` `)`)도 `?` 로 — 헤더 값이 로그 줄을 깨거나 다른 칸을
 * 흉내 내지 않게(진짜 출처 `scheme://host:port` · `null` 엔 없는 글자다). 길이 상한(넘으면 끝에 `~`).
 */
export function originKey(origin: string | string[] | undefined): string | undefined {
  const v = Array.isArray(origin) ? origin[0] : origin;
  if (typeof v !== 'string' || !v) return undefined;
  const s = v.slice(0, MAX_ORIGIN_CHARS).replace(/[^\x21-\x7e]|[,=()]/g, '?');
  return v.length > MAX_ORIGIN_CHARS ? `${s}~` : s;
}

const NO_TRUST: ReadonlySet<string> = new Set();

/**
 * 요청 하나를 센다. `key` = requestKey(경로 패턴). `trusted` 는 X-Forwarded-For 가 있을 때만 읽는다(대부분의 요청은 헤더가 없다).
 * 어떤 입력에도 던지지 않는다(resolveClientIp · forwardedClaim 이 그렇다). 센 주소를 돌려준다 — 관리 탭 이용 통계(src/admin/stats.ts
 * noteRestClient)가 **같은 주소**로 센다.
 */
export function countClient(
  socket: string | undefined,
  forwardedFor: string | string[] | undefined,
  origin: string | string[] | undefined,
  key: string,
  trusted: () => ReadonlySet<string> = trustedProxies,
): string {
  const r = resolveClientIp(socket, forwardedFor, forwardedFor ? trusted() : NO_TRUST);
  bump(clients, r.ip, key);
  const o = originKey(origin);
  if (o !== undefined) bump(origins, o, key);
  if (r.forwarded === 'ignored')
    bump(forwarded, `${forwardedClaim(forwardedFor) ?? NOT_IP_SHAPE}←${r.ip}`, key);
  return r.ip;
}

const toTally = (t: TallyMap): Tally =>
  Object.fromEntries([...t].map(([k, paths]) => [k, Object.fromEntries(paths)]));

/** 스냅샷을 돌려주고 **셋 다 비운다**(drainReqCounts 와 같은 규약). */
export function drainClientCounts(): ClientSnapshot {
  const snap = {
    clients: toTally(clients),
    origins: toTally(origins),
    forwarded: toTally(forwarded),
  };
  clients.clear();
  origins.clear();
  forwarded.clear();
  return snap;
}

const sum = (paths: Record<string, number>) => Object.values(paths).reduce((n, c) => n + c, 0);
/** 수가 큰 순 · 같으면 이름순(formatCallCounts 와 같은 정렬). */
const byCount = (
  a: readonly [string, number, ...unknown[]],
  b: readonly [string, number, ...unknown[]],
) => b[1] - a[1] || a[0].localeCompare(b[0]);

function formatTally(t: Tally, maxKeys: number, maxPaths: number): string | null {
  const rows = Object.entries(t)
    .map(([k, paths]) => [k, sum(paths), paths] as [string, number, Record<string, number>])
    .sort(byCount);
  if (rows.length === 0) return null;
  const shown = rows.slice(0, maxKeys);
  const hidden = rows.slice(maxKeys);
  const one = ([k, n, paths]: [string, number, Record<string, number>]) => {
    const ps = Object.entries(paths).sort(byCount);
    const top = ps.slice(0, maxPaths).map(([p, c]) => `${p}=${c}`);
    if (ps.length > maxPaths) top.push(`+${ps.length - maxPaths} more`);
    return `${k}=${n}(${top.join(', ')})`;
  };
  return (
    shown.map(one).join(', ') +
    (hidden.length > 0
      ? `, +${hidden.length} more(${hidden.reduce((n, [, c]) => n + c, 0)} req)`
      : '')
  );
}

/**
 * `[HTTP] Clients(5m)` 의 본문. 요청이 0 이면 `null`(줄을 안 찍는다). 모양(값 꼴은 Reqs(5m) 에 맞췄다):
 *   `total=N — <주소>=<n>(<경로>=<n>, …, +K more), … · Origin: <출처>=<n>(…) · 자기신고 XFF: <주장>←<보낸 주소>=<n>(…)`
 * Origin · 자기신고 칸은 있을 때만. 줄 길이 상한 = CLIENT_LINE_MAX(키 · 경로 수) × 키 글자 상한(주소 45 · 출처 100).
 */
export function formatClientCounts(s: ClientSnapshot, max = CLIENT_LINE_MAX): string | null {
  const main = formatTally(s.clients, max.clients, max.paths);
  if (!main) return null;
  const total = Object.values(s.clients).reduce((n, paths) => n + sum(paths), 0);
  const parts = [`total=${total} — ${main}`];
  const o = formatTally(s.origins, max.origins, max.paths);
  if (o) parts.push(`Origin: ${o}`);
  const f = formatTally(s.forwarded, max.forwarded, max.paths);
  if (f) parts.push(`자기신고 XFF: ${f}`);
  return parts.join(' · ');
}
