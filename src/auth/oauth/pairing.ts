// 2a-1 ⑥ 짝짓기 — 화면 없는 머신이 기기 토큰을 받는 길(docs/DESIGN-auth-2a-1.md 7 절 · 2a 2-7 · K8 · P2 메모리 · P8 번호).
//
//   그 머신: POST /pair { name, owner } → { id, number, secret, expiresAt, pollMs } — 번호를 크게 보이고 3초마다 GET /pair/:id(Bearer secret)
//   사람: 승인된 기기의 대시보드 → 기다리는 요청 "47 · <IP> · <이름>(자기신고)" → 번호 넣고 [허용] + TOTP 다시(⑤ REST POST /auth/pairings/:id)
//   그 머신: 다음 GET 이 approved + 기기 토큰(한 번 — 그 자리에서 device_tokens 한 줄을 만든다 · 30일 · bound_ip = 요청한 주소) · 두 번째부터 delivered
// 왜 메모리(P2): 로그인 없는 요청이 DB 에 쓰지 않는다 · 재기동이면 "처음부터 다시"(그 머신은 시간 초과 종료 코드로 끝난다).
// 지키는 것: 상한(열린 요청 20 · 한 주소의 열린 요청 3 · **한 주소** 1시간 20 — 넘으면 거절 · 경고 · 1시간 상한을 허브 전체로 두면 열린 20 이 늘 먼저
//   막혀 죽은 칸이 되고, 도는 스크립트 하나가 다른 머신의 짝짓기까지 막는다) · 받아 가기는 비밀 + **요청한 주소에서만** · 번호가 틀리면 그 요청 끝(P8) ·
//   토큰은 **받아 갈 때** 만든다(허용만 하고 안 받아 간 요청이 표에 쓰이지 않은 토큰을 남기지 않는다 · 원문을 메모리에 쥐지 않는다).
// ⛔ 비밀(짝짓기 secret · 토큰 · 번호)은 로그 · 기록에 싣지 않는다 — 메모리엔 secret 의 sha256 만. 결과 기록(auth_events)은 부르는 쪽이.
import { timingSafeEqual } from 'node:crypto';
import { normalizeIp } from '../../util/client-ip';
import { notifyAuthChanged } from '../auth-changes';
import { createDeviceToken } from './devices';
import { newId, newSecret, secretHash } from './secret';
import { decideByNumber, freeNumber } from './number-match';
import { HOUR_MS } from '../../util/time-units';

export const PAIR_MS = 10 * 60 * 1000;
export const PAIR_POLL_MS = 3000;
/** 열린(기다림 · 허용됨) 요청 — 허브 전체 */
export const MAX_PAIR_OPEN = 20;
/** 쥐는 요청 전부(끝난 것은 그 머신이 마지막 상태를 읽게 10분까지 둔다) — 메모리 상한 */
export const MAX_PAIR_KEEP = 200;
export const MAX_PAIR_PER_IP = 3;
/** 한 주소가 1시간에 낼 수 있는 요청 */
export const MAX_PAIR_PER_HOUR = 20;
/** 1시간 기록의 상한(주소를 바꿔 가며 쏟아도 메모리가 자라지 않게) */
const MAX_HISTORY = 2000;

export type PairState = 'waiting' | 'approved' | 'denied' | 'delivered';

export interface PairRequest {
  id: string;
  secretHash: string;
  /** 두 자리 '00' ~ '99' — 그 머신 화면에만(대시보드 목록엔 없다) */
  number: string;
  /** 머신이 밝힌 이름 · 주인(자기신고) */
  name: string;
  owner: string | null;
  ip: string;
  ua: string | null;
  createdAt: number;
  state: PairState;
  /** 허용 · 거절한 대시보드 세션(앞 12자) · 허용한 사람 */
  decidedBy: string | null;
  approvedUserId: string | null;
}

const requests = new Map<string, PairRequest>();
const history: Array<{ ip: string; at: number }> = [];

function prune(now: number): void {
  let dropped = 0;
  for (const [k, r] of requests)
    if (now - r.createdAt >= PAIR_MS) {
      requests.delete(k);
      dropped++;
    }
  while (history.length && now - history[0].at >= HOUR_MS) history.shift();
  if (dropped > 0) notifyAuthChanged();
}

const oneLine = (s: unknown, n: number): string | null => {
  if (typeof s !== 'string') return null;
  const t = s.replace(/\p{Cc}+/gu, ' ').trim().slice(0, n);
  return t.length ? t : null;
};

export type PairLimit = 'too_many_open' | 'too_many_from_ip' | 'too_many_per_hour';

/** 짝짓기 요청 하나 — secret 원문은 이 응답에 한 번뿐(메모리엔 sha256) · 상한이면 그 까닭 */
export function createPairing(
  p: { name: unknown; owner: unknown; ip: string; ua: string | null },
  now = Date.now(),
): { ok: true; req: PairRequest; secret: string } | { ok: false; reason: PairLimit | 'bad_name' } {
  prune(now);
  const name = oneLine(p.name, 100);
  if (!name) return { ok: false, reason: 'bad_name' };
  const ip = normalizeIp(p.ip);
  let open = 0;
  let fromIp = 0;
  for (const r of requests.values()) {
    if (r.state !== 'waiting' && r.state !== 'approved') continue;
    open++;
    if (r.ip === ip) fromIp++;
  }
  if (open >= MAX_PAIR_OPEN || requests.size >= MAX_PAIR_KEEP) return { ok: false, reason: 'too_many_open' };
  if (history.filter((h) => h.ip === ip).length >= MAX_PAIR_PER_HOUR) return { ok: false, reason: 'too_many_per_hour' };
  if (fromIp >= MAX_PAIR_PER_IP) return { ok: false, reason: 'too_many_from_ip' };
  const secret = newSecret();
  const req: PairRequest = {
    id: newId('pr_'),
    secretHash: secretHash(secret),
    number: freeNumber(requests.values()),
    name,
    owner: oneLine(p.owner, 100),
    ip,
    ua: p.ua ? p.ua.slice(0, 200) : null,
    createdAt: now,
    state: 'waiting',
    decidedBy: null,
    approvedUserId: null,
  };
  requests.set(req.id, req);
  history.push({ ip, at: now });
  if (history.length > MAX_HISTORY) history.shift();
  notifyAuthChanged();
  return { ok: true, req, secret };
}

export type PairPoll =
  | { kind: 'not_found' }
  | { kind: 'other_ip'; req: PairRequest }
  | { kind: 'pending' | 'denied' | 'delivered'; req: PairRequest }
  | { kind: 'expired' }
  | { kind: 'approved'; req: PairRequest; token: string; tokenId: string; expiresAt: string };

function secretOk(r: PairRequest, secret: unknown): boolean {
  if (typeof secret !== 'string' || secret.length === 0 || secret.length > 100) return false;
  const a = Buffer.from(secretHash(secret));
  const b = Buffer.from(r.secretHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 그 머신의 확인 — 비밀이 틀리거나 모르는 id 면 not_found(있는지 안 알린다) · 다른 주소면 other_ip · 허용됐으면 그때 토큰을 만들어 한 번 준다 */
export function pollPairing(id: unknown, secret: unknown, ip: string, now = Date.now()): PairPoll {
  if (typeof id !== 'string') return { kind: 'not_found' };
  const raw = requests.get(id);
  if (raw && now - raw.createdAt >= PAIR_MS && secretOk(raw, secret)) {
    prune(now);
    return { kind: 'expired' };
  }
  prune(now);
  const r = requests.get(id);
  if (!r || !secretOk(r, secret)) return { kind: 'not_found' };
  if (normalizeIp(ip) !== r.ip) return { kind: 'other_ip', req: r };
  if (r.state === 'waiting') return { kind: 'pending', req: r };
  if (r.state === 'denied' || r.state === 'delivered') return { kind: r.state, req: r };
  // approved — 받아 가는 자리에서 만든다(30일 · 요청한 주소에 묶음)
  const made = createDeviceToken({ userId: r.approvedUserId!, name: r.name, ownerLabel: r.owner, boundIp: r.ip, bySessionRef: r.decidedBy }, new Date(now));
  r.state = 'delivered';
  notifyAuthChanged();
  return { kind: 'approved', req: r, token: made.token, tokenId: made.row.id, expiresAt: made.row.expiresAt };
}

export type PairDecision = 'approved' | 'denied' | 'wrong_number' | 'not_found' | 'decided';

/** 대시보드 쪽 결정(⑤ REST · 세션 + 승인된 기기 + TOTP 다시는 거기서) — 번호가 틀리면 그 요청 끝(P8) */
export function decidePairing(id: string, d: { number: unknown; allow: boolean; userId: string; bySessionRef: string }, now = Date.now()): PairDecision {
  prune(now);
  const r = requests.get(id);
  if (!r) return 'not_found';
  const decided = decideByNumber(r, d); // 번호 맞추기 규칙 하나(number-match.ts — 새 브라우저와 같다)
  if (decided === 'approved') r.approvedUserId = d.userId;
  return decided;
}

/** 기다리는 짝짓기(대시보드 목록 · ⑤) — 번호 · 비밀 해시는 싣지 않는다 */
export function waitingPairings(now = Date.now()): Array<Omit<PairRequest, 'number' | 'secretHash'>> {
  prune(now);
  const out: Array<Omit<PairRequest, 'number' | 'secretHash'>> = [];
  for (const r of requests.values()) {
    if (r.state !== 'waiting') continue;
    const { number: _n, secretHash: _s, ...rest } = r;
    out.push(rest);
  }
  return out;
}

/** 시험용 */
export function clearPairingsForTest(): void {
  requests.clear();
  history.length = 0;
}
