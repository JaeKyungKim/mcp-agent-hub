// 2a-2 스크립트 토큰 받는 표(1회용 · docs/DESIGN-auth-2a-2.md 5-1 · 5-2 · Q1) — 메모리에만(2a-1 P2 결 · 재기동이면 툴을 다시).
//
// 툴(issue_script_token)은 토큰 대신 이 표를 주고, 받는 주소(POST /script-token · Bearer 표)가 표를 쓰는 순간 토큰을 만든다
// (script-tokens.ts createScriptToken) — 토큰 원문은 그 응답 바디에만 실려 곧바로 파일로 가고 대화 기록에는 표만 남는다(쓰면 끝).
// 규칙: 10분 · 한 번 · 표를 받은 세션의 주소에서만 · 상한 = 열린 표 100 · 한 가족 열린 3 · 한 주소 1시간 30(넘으면 툴이 거절).
//   다른 주소에서 온 표는 샜다고 보고 태운다(그 자리에서 지움 · 본래 머신은 툴을 다시 부르면 된다).
// ⛔ 표 원문은 쥐지 않는다(sha256 만 · 툴 응답에 한 번) · 이 파일은 로그를 찍지 않는다(찍는 일은 툴 · 받는 주소 쪽).
import { normalizeIp } from '../../util/client-ip';
import { RateWindow } from '../../util/rate-window';
import { hasShape, newSecret, PREFIX, secretHash } from './secret';
import { HOUR_MS } from '../../util/time-units';

export const PICKUP_MS = 10 * 60 * 1000;
export const MAX_PICKUP_OPEN = 100;
export const MAX_PICKUP_PER_FAMILY = 3;
export const MAX_PICKUP_PER_IP_HOUR = 30;

interface Pickup {
  familyId: string;
  ip: string;
  agent: string | null;
  note: string | null;
  createdAt: number;
}

/** sha256(표) → 표 */
const open = new Map<string, Pickup>();
const perIp = new RateWindow(HOUR_MS);

function prune(now: number): void {
  for (const [h, p] of open) if (now - p.createdAt >= PICKUP_MS || now < p.createdAt) open.delete(h);
}

export interface NewPickup {
  familyId: string;
  /** 표를 받는 세션의 주소(clientIpOf) — 받아 갈 때 같아야 한다 */
  ip: string;
  agent?: string | null;
  note?: string | null;
}

export type PickupIssue =
  | { ok: true; ticket: string; expiresAt: number }
  | { ok: false; reason: 'limit_open' | 'limit_family' | 'limit_ip'; retryAfterMs: number };

/** 표 하나 — 상한(열린 100 · 한 가족 열린 3 · 한 주소 1시간 30)을 넘으면 거절 · 원문을 한 번 돌려준다 */
export function issuePickup(n: NewPickup, now = Date.now()): PickupIssue {
  prune(now);
  if (open.size >= MAX_PICKUP_OPEN) return { ok: false, reason: 'limit_open', retryAfterMs: 60_000 };
  const mine = [...open.values()].filter((p) => p.familyId === n.familyId);
  if (mine.length >= MAX_PICKUP_PER_FAMILY) {
    const oldest = Math.min(...mine.map((p) => p.createdAt));
    return { ok: false, reason: 'limit_family', retryAfterMs: Math.max(1, oldest + PICKUP_MS - now) };
  }
  const ip = normalizeIp(n.ip);
  const t = perIp.take(ip, MAX_PICKUP_PER_IP_HOUR, now);
  if (!t.ok) return { ok: false, reason: 'limit_ip', retryAfterMs: t.retryAfterMs };
  const ticket = newSecret(PREFIX.pickup);
  open.set(secretHash(ticket), {
    familyId: n.familyId,
    ip,
    agent: n.agent ? n.agent.slice(0, 200) : null,
    note: n.note ? n.note.slice(0, 60) : null,
    createdAt: now,
  });
  return { ok: true, ticket, expiresAt: now + PICKUP_MS };
}

export type PickupClaim =
  | { ok: true; familyId: string; agent: string | null; note: string | null; ip: string }
  | { ok: false; reason: 'unknown' | 'expired' }
  | { ok: false; reason: 'other_ip'; boundIp: string; familyId: string };

/** 표를 쓴다 — 한 번(맞든 다른 주소든 쓰면 지운다) · 10분 · 표를 받은 세션의 주소에서만 */
export function claimPickup(ticket: unknown, ip: string, now = Date.now()): PickupClaim {
  if (!hasShape(ticket, PREFIX.pickup)) return { ok: false, reason: 'unknown' };
  const h = secretHash(ticket);
  const p = open.get(h);
  if (!p) return { ok: false, reason: 'unknown' };
  open.delete(h);
  if (now - p.createdAt >= PICKUP_MS || now < p.createdAt) return { ok: false, reason: 'expired' };
  if (normalizeIp(ip) !== p.ip) return { ok: false, reason: 'other_ip', boundIp: p.ip, familyId: p.familyId };
  return { ok: true, familyId: p.familyId, agent: p.agent, note: p.note, ip: p.ip };
}

/** 모두 잊는다 — 재기동과 같은 상태(시험) */
export function forgetPickups(): void {
  open.clear();
  perIp.reset();
}
